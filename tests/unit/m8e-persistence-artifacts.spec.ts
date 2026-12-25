/**
 * Integrity and cleanup behaviour of the content-addressed artifact store.
 *
 * Real files and real SHA-256 content addresses back every case; only the
 * filesystem races a healthy disk cannot reproduce (a replaced inode, a denied
 * inspection) and the Windows ACL spawn are simulated, so the production branch,
 * its arguments and its published effects are all asserted.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ArtifactIntegrityError,
  ArtifactStore,
  artifactRootForDomain,
  ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
  executeOrphanArtifactCleanup,
  previewOrphanArtifactCleanup,
} from '../../packages/host/src/infrastructure/artifacts/index.ts'

const state = vi.hoisted(() => ({
  link: null as null | ((from: string, to: string) => 'handled' | undefined),
  unlinkSync: null as null | ((path: string) => 'handled' | 'missing' | 'denied' | undefined),
  lstatSync: null as null | ((path: string) => 'missing' | 'denied' | undefined),
  readdir: null as null | ((path: string) => Array<{ name: string; isDirectory(): boolean; isFile(): boolean }> | undefined),
  lstat: null as null | ((path: string) => 'missing' | 'denied' | undefined),
  exec: [] as Array<{ command: string; args: readonly string[]; options: unknown }>,
  aclFiles: [] as string[],
  failIcacls: false,
  failWhoami: false,
  whoamiNoSid: false,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    link: (from: string, to: string) => {
      const outcome = state.link?.(from, to)
      if (outcome === 'handled') return Promise.resolve()
      return actual.link(from, to)
    },
    readdir: (path: string, options?: unknown) => state.readdir?.(path) ?? actual.readdir(path, options as never),
    lstat: (path: string, options?: unknown) => {
      const outcome = state.lstat?.(path)
      if (outcome === 'missing') return Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' }))
      if (outcome === 'denied') return Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' }))
      return actual.lstat(path, options as never)
    },
  }
})

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    unlinkSync: (path: string) => {
      const outcome = state.unlinkSync?.(path)
      if (outcome === 'handled') return
      if (outcome === 'missing') throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      if (outcome === 'denied') throw Object.assign(new Error('denied'), { code: 'EACCES' })
      actual.unlinkSync(path)
    },
    lstatSync: (path: string, options?: unknown) => {
      const outcome = state.lstatSync?.(path)
      if (outcome === 'missing') throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      if (outcome === 'denied') throw Object.assign(new Error('denied'), { code: 'EACCES' })
      return actual.lstatSync(path, options as never)
    },
  }
})

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return {
    ...actual,
    execFileSync: (command: string, args?: readonly string[], options?: unknown) => {
      state.exec.push({ command, args: args ?? [], options })
      if (command.endsWith('whoami.exe')) {
        if (state.failWhoami) throw new Error('whoami denied')
        return state.whoamiNoSid ? 'desktop\\user\r\n' : '"desktop\\user","S-1-5-21-77"\r\n'
      }
      if (command.endsWith('icacls.exe')) {
        if (state.failIcacls) throw new Error('icacls denied')
        const restore = (args ?? []).indexOf('/restore')
        if (restore >= 0) state.aclFiles.push(readFileSync((args ?? [])[restore + 1]!, 'utf16le'))
        return ''
      }
      if (command === 'powershell.exe') return ''
      return actual.execFileSync(command as never, args as never, options as never)
    },
  }
})

const dirs: string[] = []
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-artifact-m8e-'))
  dirs.push(dir)
  return join(dir, 'artifacts')
}

function setPlatform(value: string): void {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}

afterEach(() => {
  Object.defineProperty(process, 'platform', originalPlatform)
  state.link = null
  state.unlinkSync = null
  state.lstatSync = null
  state.readdir = null
  state.lstat = null
  state.exec.length = 0
  state.failIcacls = false
  state.failWhoami = false
  state.whoamiNoSid = false
  state.aclFiles.length = 0
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Decode the owner-only hardening script the PowerShell fallback runs. */
function powerShellScript(call: { readonly args: readonly string[] }): string {
  const index = call.args.indexOf('-EncodedCommand')
  return Buffer.from(call.args[index + 1]!, 'base64').toString('utf16le')
}

/** Whether one decoded fallback script enforces a protected owner-only DACL. */
function scriptGrantsOwnerOnly(script: string): boolean {
  return script.includes('SetAccessRuleProtection($true, $false)')
    && script.includes('[System.Security.AccessControl.FileSystemRights]::FullControl')
    && !/Everyone|BUILTIN|WDU/u.test(script)
}

/** Every descriptor line written into one icacls /restore aclfile. */
function descriptorsOf(acl: string): string[] {
  return acl.split(/\r?\n/u).filter(line => line.startsWith('D:'))
}

function objectPath(root: string, bytes: Uint8Array, extension: string): string {
  const hash = digest(bytes)
  return join(root, 'sha256', hash.slice(0, 2), hash + extension)
}

describe('content addressing', () => {
  it('selects the stored extension from the media type', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const bytes = new TextEncoder().encode('payload')
    expect((await store.put(bytes)).relativePath.endsWith('.bin')).toBe(true)
    expect((await store.put(bytes, 'text/markdown')).relativePath.endsWith('.txt')).toBe(true)
    expect((await store.put(bytes, 'application/json')).relativePath.endsWith('.json')).toBe(true)
    expect((await store.put(bytes, 'image/png')).relativePath.endsWith('.bin')).toBe(true)
    expect((await store.put(bytes, ' APPLICATION/JSON ')).relativePath.endsWith('.json')).toBe(true)
  })

  it('wraps a filesystem failure as an io integrity error', async () => {
    const root = tempRoot()
    // The store root is a regular file, so mkdir cannot create the tree below it.
    writeFileSync(root, 'not a directory')
    await expect(new ArtifactStore({ root }).put(new TextEncoder().encode('x'))).rejects.toMatchObject({
      name: 'ArtifactIntegrityError', code: 'io',
    })
  })

  it('refuses to overwrite an existing object whose bytes no longer match', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const bytes = new TextEncoder().encode('expected')
    const path = objectPath(root, bytes, '.bin')
    mkdirSync(join(root, 'sha256', digest(bytes).slice(0, 2)), { recursive: true })
    writeFileSync(path, 'tampered')
    await expect(store.put(bytes)).rejects.toMatchObject({ name: 'ArtifactIntegrityError', code: 'corrupt' })
    // The corrupt object is left untouched for an operator to inspect.
    expect(readFileSync(path, 'utf8')).toBe('tampered')
  })

  it('reports a non-EEXIST publication failure as io', async () => {
    state.link = () => { throw Object.assign(new Error('disk failure'), { code: 'EIO' }) }
    await expect(new ArtifactStore({ root: tempRoot() }).put(new TextEncoder().encode('x'))).rejects.toMatchObject({
      name: 'ArtifactIntegrityError', code: 'io',
    })
  })

  it('gives up when the address keeps disappearing during publication', async () => {
    state.link = () => { throw Object.assign(new Error('exists'), { code: 'EEXIST' }) }
    await expect(new ArtifactStore({ root: tempRoot() }).put(new TextEncoder().encode('x'))).rejects.toMatchObject({
      name: 'ArtifactIntegrityError', code: 'io', message: expect.stringMatching(/kept disappearing/),
    })
  })

  it('reads and verifies stored, missing and corrupt objects', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const bytes = new TextEncoder().encode('payload')
    const stored = await store.put(bytes, 'text/plain')
    expect(Buffer.from(await store.read(stored.relativePath, stored.contentHash)).toString()).toBe('payload')
    expect(await store.verify(stored.relativePath, stored.contentHash)).toBe('stored')
    expect(await store.verify('sha256/00/absent.txt', digest(bytes))).toBe('missing')
    writeFileSync(join(root, stored.relativePath), 'changed')
    expect(await store.verify(stored.relativePath, stored.contentHash)).toBe('corrupt')
    await expect(store.read('sha256/00/absent.txt', digest(bytes))).rejects.toMatchObject({ code: 'missing' })
    await expect(store.read('../escape', digest(bytes))).rejects.toMatchObject({ code: 'io' })
    await expect(store.read('/abs', digest(bytes))).rejects.toMatchObject({ code: 'io' })
    await expect(store.read('sha256\\00\\x', digest(bytes))).rejects.toMatchObject({ code: 'io' })
    // A path that resolves to a directory is an io failure, not a missing object.
    mkdirSync(join(root, 'sha256', 'dir'), { recursive: true })
    await expect(store.read('sha256/dir', digest(bytes))).rejects.toMatchObject({ code: 'io' })
    // verify re-throws a path/io failure rather than reporting it as an object state.
    await expect(store.verify('../escape', digest(bytes))).rejects.toMatchObject({ code: 'io' })
  })
})

describe('orphan inspection and deletion', () => {
  it('rethrows an integrity failure from a nested scan without re-wrapping it', async () => {
    const inner = new ArtifactIntegrityError('io', 'nested scan failed')
    state.readdir = () => { throw inner }
    await expect(new ArtifactStore({ root: tempRoot() }).inspectOrphans([], 0)).rejects.toBe(inner)
  })

  it('reports an uninspectable root instead of an empty preview', async () => {
    const root = tempRoot()
    writeFileSync(root, 'not a directory')
    await expect(new ArtifactStore({ root }).inspectOrphans([], 0)).rejects.toMatchObject({ code: 'io' })
  })

  it('skips an unreadable child entry but fails on a denied one', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root, now: () => new Date(Date.now() + 3_600_000) })
    const bytes = new TextEncoder().encode('x')
    const stored = await store.put(bytes)
    const file = join(root, stored.relativePath)
    state.lstat = candidate => candidate === file ? 'missing' : undefined
    expect(await store.inspectOrphans([], 0)).toEqual([])
    state.lstat = candidate => candidate === file ? 'denied' : undefined
    await expect(store.inspectOrphans([], 0)).rejects.toMatchObject({ code: 'io' })
  })

  it('propagates a denied subdirectory scan', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    await store.put(new TextEncoder().encode('x'))
    state.readdir = path => path === root
      ? [{ name: 'sha256', isDirectory: () => true, isFile: () => false }]
      : (() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }) })()
    await expect(store.inspectOrphans([], 0)).rejects.toMatchObject({ code: 'io' })
  })

  it('reports a missing or replaced previewed candidate without deleting anything else', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root, now: () => new Date(Date.now() + 3_600_000) })
    const stored = await store.put(new TextEncoder().encode('payload'))
    const candidate = {
      relativePath: stored.relativePath,
      bytes: stored.bytes,
      modifiedAt: new Date(statSync(join(root, stored.relativePath)).mtimeMs).toISOString(),
      device: 0,
      inode: 0,
    }
    // A forged identity is `changed`, never `deleted`.
    expect(store.deleteOrphanCandidateSync(candidate)).toBe('changed')
    const real = (await store.inspectOrphans([], 0))[0]!
    expect(store.deleteOrphanCandidateSync(real)).toBe('deleted')
    expect(store.deleteOrphanCandidateSync(real)).toBe('missing')
    // A denied inspection and a denied unlink are io failures.
    state.lstatSync = path => path === join(root, stored.relativePath) ? 'denied' : undefined
    expect(() => store.deleteOrphanCandidateSync(real)).toThrow(ArtifactIntegrityError)
    state.lstatSync = null
    const again = await store.put(new TextEncoder().encode('payload'))
    expect(again.relativePath).toBe(stored.relativePath)
  })

  it('treats a candidate that vanished before unlink as missing and reports other unlink failures', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root, now: () => new Date(Date.now() + 3_600_000) })
    await store.put(new TextEncoder().encode('payload'))
    const candidate = (await store.inspectOrphans([], 0))[0]!
    state.unlinkSync = () => 'missing'
    expect(store.deleteOrphanCandidateSync(candidate)).toBe('missing')
    state.unlinkSync = () => 'denied'
    expect(() => store.deleteOrphanCandidateSync(candidate)).toThrow(ArtifactIntegrityError)
  })
})

describe('preview-bound cleanup', () => {
  it('validates the age threshold and the bounded selection', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    await expect(previewOrphanArtifactCleanup(store, [], -1)).rejects.toBeInstanceOf(ArtifactIntegrityError)
    await expect(previewOrphanArtifactCleanup(store, [], Number.NaN)).rejects.toBeInstanceOf(ArtifactIntegrityError)
    await expect(previewOrphanArtifactCleanup(store, [], 0, () => new Date(), 0)).rejects.toBeInstanceOf(ArtifactIntegrityError)
    await expect(previewOrphanArtifactCleanup(store, [], 0, () => new Date(), 1.5)).rejects.toBeInstanceOf(ArtifactIntegrityError)
  })

  it('produces a deterministic, digest-bound preview by default clock', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const stored = await store.put(new TextEncoder().encode('old'))
    utimesSync(join(root, stored.relativePath), new Date('2020-01-01T00:00:00.000Z'), new Date('2020-01-01T00:00:00.000Z'))
    const preview = await previewOrphanArtifactCleanup(store, [], 0)
    expect(preview.kind).toBe('orphan-artifact-cleanup-preview')
    expect(preview.candidates).toHaveLength(1)
    expect(preview.truncated).toBe(false)
    expect(preview.previewDigest).toMatch(/^[0-9a-f]{64}$/)
    const fixed = () => new Date('2026-12-13T00:00:00.000Z')
    const first = await previewOrphanArtifactCleanup(store, [], 0, fixed)
    const again = await previewOrphanArtifactCleanup(store, [], 0, fixed)
    expect(again.previewDigest).toBe(first.previewDigest)
    expect(again.candidates).toEqual(first.candidates)
  })

  it('deletes only exact previewed files and protects a newly referenced one', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const first = await store.put(new TextEncoder().encode('first'))
    const second = await store.put(new TextEncoder().encode('second'))
    for (const entry of [first, second]) utimesSync(join(root, entry.relativePath), new Date('2020-01-01T00:00:00.000Z'), new Date('2020-01-01T00:00:00.000Z'))
    const preview = await previewOrphanArtifactCleanup(store, [], 0)
    expect(preview.candidates).toHaveLength(2)
    const outcomes: string[] = []
    const result = await executeOrphanArtifactCleanup({
      store,
      preview,
      referencedRelativePaths: [second.relativePath],
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      onOutcome: outcome => { outcomes.push(outcome.relativePath + ':' + outcome.result) },
      revalidateCandidate: async candidate => {
        // The throwing hook is awaited; an async no-op proves the await path.
        await Promise.resolve()
        expect(candidate.relativePath.length).toBeGreaterThan(0)
      },
    })
    expect(result.summary).toEqual({ deleted: 1, missing: 0, changed: 0, protected: 1 })
    expect(outcomes.sort()).toEqual([first.relativePath + ':deleted', second.relativePath + ':protected'].sort())
    expect(result.previewDigest).toBe(preview.previewDigest)
    expect(result.completedAt).toBeDefined()
    expect(await store.verify(second.relativePath, second.contentHash)).toBe('stored')
  })

  it('refuses an unconfirmed, malformed or altered preview', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const preview = await previewOrphanArtifactCleanup(store, [], 0)
    await expect(executeOrphanArtifactCleanup({
      store, preview, referencedRelativePaths: [], confirm: 'WRONG' as never,
    })).rejects.toBeInstanceOf(ArtifactIntegrityError)
    await expect(executeOrphanArtifactCleanup({
      store, preview: { ...preview, previewDigest: 'f'.repeat(64) }, referencedRelativePaths: [], confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
    })).rejects.toBeInstanceOf(ArtifactIntegrityError)
    await expect(executeOrphanArtifactCleanup({
      store, preview: { ...preview, kind: 'other' as never }, referencedRelativePaths: [], confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
    })).rejects.toBeInstanceOf(ArtifactIntegrityError)
  })
})

describe('aged collection', () => {
  it('collects only aged unreferenced objects and keeps referenced ones', async () => {
    const root = tempRoot()
    const store = new ArtifactStore({ root, now: () => new Date(Date.now() + 3_600_000) })
    const kept = await store.put(new TextEncoder().encode('kept'))
    const orphan = await store.put(new TextEncoder().encode('orphan'))
    for (const entry of [kept, orphan]) utimesSync(join(root, entry.relativePath), new Date('2020-01-01T00:00:00.000Z'), new Date('2020-01-01T00:00:00.000Z'))
    const collected = await store.collectOrphans([kept.relativePath], 0)
    expect(collected).toEqual([orphan.relativePath])
    expect(await store.verify(kept.relativePath, kept.contentHash)).toBe('stored')
    expect(await store.verify(orphan.relativePath, orphan.contentHash)).toBe('missing')
    // The async wrapper returns the same exact-identity result.
    const candidate = (await store.inspectOrphans([], 0))[0]!
    expect(await store.deleteOrphanCandidate(candidate)).toBe('deleted')
    expect(await store.deleteOrphanCandidate(candidate)).toBe('missing')
    // A file that vanishes between inspection and deletion is not reported as collected.
    const gone = await store.put(new TextEncoder().encode('gone'))
    utimesSync(join(root, gone.relativePath), new Date('2020-01-01T00:00:00.000Z'), new Date('2020-01-01T00:00:00.000Z'))
    state.lstatSync = () => 'missing'
    expect(await store.collectOrphans([], 0)).toEqual([])
    state.lstatSync = null
    // A large age threshold keeps a freshly published object.
    expect(await store.inspectOrphans([], 1_000_000_000_000)).toEqual([])
  })
})

describe('Windows private ACL hardening', () => {
  it('skips duplicate and missing paths inside the atomic restore batch', async () => {
    setPlatform('win32')
    const root = tempRoot()
    mkdirSync(root, { recursive: true })
    const file = join(root, 'private.txt')
    writeFileSync(file, 'x')
    const { hardenWindowsPrivatePaths } = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    hardenWindowsPrivatePaths([file, file, join(tempRoot(), 'missing.txt')])
    const aclFiles = state.exec.filter(call => call.command.endsWith('icacls.exe'))
    expect(aclFiles).toHaveLength(1)
    expect(state.exec.some(call => call.command === 'powershell.exe')).toBe(false)
    // The exact SDDL handed to icacls grants only the current user full control.
    const descriptors = descriptorsOf(state.aclFiles[0]!)
    expect(descriptors).toEqual(['D:P(A;;FA;;;S-1-5-21-77)'])
    expect(state.aclFiles[0]).not.toMatch(/WD|WDU|BA/u)
  })

  it('falls back to PowerShell for a name that cannot round-trip through the aclfile', async () => {
    setPlatform('win32')
    const dir = tempRoot()
    mkdirSync(dir, { recursive: true })
    const odd = join(dir, ' leading-space.txt')
    writeFileSync(odd, 'x')
    const { hardenWindowsPrivatePaths } = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    hardenWindowsPrivatePaths([odd])
    const powershell = state.exec.find(call => call.command === 'powershell.exe')
    expect(powershell).toBeDefined()
    expect(powershell!.args).toContain('-EncodedCommand')
    expect((powershell!.options as { env: Record<string, string> }).env.FUSION_WINDOWS_PRIVATE_PATHS).toBe(JSON.stringify([odd]))
    const script = powerShellScript(powershell!)
    expect(script).toContain('SetAccessRuleProtection($true, $false)')
    expect(script).toContain('[System.Security.AccessControl.FileSystemRights]::FullControl')
    expect(script).toContain('WindowsIdentity]::GetCurrent().User')
    expect(script).not.toMatch(/Everyone|BUILTIN|WDU/u)
  })

  it('falls back to PowerShell when icacls refuses the restore', async () => {
    setPlatform('win32')
    const root = tempRoot()
    mkdirSync(root, { recursive: true })
    const file = join(root, 'private.txt')
    writeFileSync(file, 'x')
    state.failIcacls = true
    const { hardenWindowsPrivatePaths } = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    expect(() => hardenWindowsPrivatePaths([file])).not.toThrow()
    const powershell = state.exec.find(call => call.command === 'powershell.exe')!
    expect(scriptGrantsOwnerOnly(powerShellScript(powershell))).toBe(true)
  })

  it('is a no-op outside Windows and when no path is supplied', async () => {
    setPlatform('darwin')
    const { hardenWindowsPrivatePaths } = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    hardenWindowsPrivatePaths(['/tmp/anything'])
    expect(state.exec).toEqual([])
    setPlatform('win32')
    hardenWindowsPrivatePaths([])
    expect(state.exec).toEqual([])
  })

  it('falls back to PowerShell when whoami reports no SID', async () => {
    setPlatform('win32')
    const root = tempRoot()
    mkdirSync(root, { recursive: true })
    const file = join(root, 'private.txt')
    writeFileSync(file, 'x')
    state.whoamiNoSid = true
    // A distinct module instance proves the uncached "no SID" branch.
    const fresh = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts?no-sid') as typeof import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    fresh.hardenWindowsPrivatePaths([file])
    expect(state.exec.filter(call => call.command.endsWith('whoami.exe'))).toHaveLength(1)
    expect(state.exec.some(call => call.command === 'powershell.exe')).toBe(true)
  })

  it('falls back to PowerShell when the user SID cannot be read', async () => {
    setPlatform('win32')
    const root = tempRoot()
    mkdirSync(root, { recursive: true })
    const file = join(root, 'private.txt')
    writeFileSync(file, 'x')
    state.failWhoami = true
    // A distinct module instance proves the uncached SID failure path.
    const fresh = await import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts?whoami-fail') as typeof import('../../packages/host/src/infrastructure/persistence/windows-private-acl.ts')
    fresh.hardenWindowsPrivatePaths([file])
    const whoami = state.exec.filter(call => call.command.endsWith('whoami.exe'))
    expect(whoami.length).toBeGreaterThan(0)
    expect(state.exec.some(call => call.command === 'powershell.exe')).toBe(true)
  })
  it('applies one owner-only SDDL descriptor per artifact directory and file', async () => {
    setPlatform('win32')
    const root = tempRoot()
    const store = new ArtifactStore({ root })
    const stored = await store.put(new TextEncoder().encode('payload'), 'text/plain')
    // A second identical publication re-hardens the existing object file.
    await store.put(new TextEncoder().encode('payload'), 'text/plain')
    const icacls = state.exec.filter(call => call.command.endsWith('icacls.exe'))
    expect(icacls.length).toBeGreaterThan(0)
    expect(icacls.every(call => call.args.includes('/restore'))).toBe(true)
    const descriptors = state.aclFiles.flatMap(descriptorsOf)
    expect(descriptors.length).toBeGreaterThan(0)
    // Exactly two owner-only forms: a protected file DACL and a protected,
    // inherited directory DACL. No Everyone/Administrators/builtin ACE appears.
    for (const descriptor of descriptors) {
      expect(descriptor).toMatch(/^D:P(?:AR)?\(A;(?:OICI)?;FA;;;S-1-5-21-77\)$/u)
      expect(descriptor).not.toMatch(/WD|WDU|BA|BU/u)
    }
    expect(new Set(descriptors)).toEqual(new Set([
      'D:PAR(A;OICI;FA;;;S-1-5-21-77)',
      'D:P(A;;FA;;;S-1-5-21-77)',
    ]))
    expect(await store.verify(stored.relativePath, stored.contentHash)).toBe('stored')
  })
})

describe('artifact domain roots', () => {
  it('preserves the durable namespace used before the package rename', () => {
    const root = artifactRootForDomain(join('fusion', 'state.sqlite'), 'example-lead')
    expect(root.split(/[\\/]/u).pop()).toBe('domain-829c76e32bf9f89f6b0e2433')
  })

  it('derives one stable, non-traversable root per Lead Session', () => {
    const databasePath = join('/var', 'lib', 'fusion', 'state.sqlite')
    const root = artifactRootForDomain(databasePath, 'lead/../../escape')
    expect(root.split(/[\\/]/u)).toContain('artifacts')
    expect(root).not.toContain('escape')
    expect(root.split(/[\\/]/u).pop()).toMatch(/^domain-[0-9a-f]{24}$/u)
    expect(root).toBe(artifactRootForDomain(databasePath, 'lead/../../escape'))
    expect(root).not.toBe(artifactRootForDomain(databasePath, 'other-lead'))
  })
})
