import { execFileSync } from 'node:child_process'
import { chmod, mkdtemp, readdir, rm, stat, unlink, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ArtifactIntegrityError,
  ArtifactStore,
  executeOrphanArtifactCleanup,
  ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
  previewOrphanArtifactCleanup,
  type ArtifactOrphanCandidate,
} from '../../packages/host/src/infrastructure/artifacts/index.ts'

/** Fixed store clock: orphan aging never depends on the wall clock. */
const NOW = new Date('2026-01-02T00:00:00.000Z')

/** Modification time older than every orphan threshold used here. */
const AGED = new Date('2026-01-01T00:00:00.000Z')

const roots: string[] = []

const fsFaults = vi.hoisted(() => ({
  lstat: new Map<string, () => Promise<void>>(),
  readdir: new Map<string, () => Promise<void>>(),
  unlink: new Map<string, () => Promise<void>>(),
}))

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  const faultAt = (operation: keyof typeof fsFaults) => async (path: string, ...args: unknown[]) => {
    await fsFaults[operation].get(path)?.()
    return Reflect.apply(fs[operation], undefined, [path, ...args])
  }
  return { ...fs, lstat: faultAt('lstat'), readdir: faultAt('readdir'), unlink: faultAt('unlink') }
})

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'fusion-artifact-coverage-'))
  roots.push(root)
  return root
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function absolutePath(root: string, relativePath: string): string {
  return join(root, ...relativePath.split('/'))
}

async function artifactErrorCode(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ArtifactIntegrityError) return error.code
    throw error
  }
  throw new Error('expected an ArtifactIntegrityError')
}

function deny(operation: keyof typeof fsFaults, path: string): void {
  fsFaults[operation].set(path, async () => {
    throw Object.assign(new Error('fixture access denied'), { code: 'EACCES' })
  })
}

/**
 * A store whose inspection reports one candidate that a concurrent collector
 * already removed: deletion must treat the vanished file as gone, not corrupt.
 */
class VanishingOrphanStore extends ArtifactStore {
  private readonly staleCandidate: ArtifactOrphanCandidate

  constructor(root: string, staleCandidate: ArtifactOrphanCandidate) {
    super({ root, now: () => NOW })
    this.staleCandidate = staleCandidate
  }

  override async inspectOrphans(): Promise<readonly ArtifactOrphanCandidate[]> {
    return [this.staleCandidate]
  }
}

afterEach(async () => {
  for (const operation of Object.values(fsFaults)) operation.clear()
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }
})

describe('artifact store filesystem failures', () => {
  it('reports an unremovable orphan as an io failure and leaves the bytes in place', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    const agedPath = absolutePath(root, aged.relativePath)
    await utimes(agedPath, AGED, AGED)
    deny('unlink', agedPath)

    expect(await artifactErrorCode(() => store.collectOrphans([], 60_000))).toBe('io')
    expect((await stat(agedPath)).size).toBe(encode('aged orphan').byteLength)
  })

  it('treats an orphan that vanished after inspection as already collected', async () => {
    const root = join(await tempRoot(), 'store')
    const stale: ArtifactOrphanCandidate = {
      relativePath: 'sha256/aa/' + 'a'.repeat(64) + '.bin',
      bytes: 7,
      modifiedAt: AGED.toISOString(),
    }
    const store = new VanishingOrphanStore(root, stale)
    await expect(store.collectOrphans([], 0)).resolves.toEqual([])
  })

  it('reports an uninspectable previewed orphan as an io failure', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('unreadable orphan'), 'text/plain')
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    const [candidate] = await store.inspectOrphans([], 60_000)
    expect(candidate).toBeDefined()
    deny('lstat', absolutePath(root, aged.relativePath))

    expect(await artifactErrorCode(() => store.deleteOrphanCandidate(candidate as ArtifactOrphanCandidate))).toBe('io')
  })

  it('reports an undeletable previewed orphan as an io failure', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('protected orphan'), 'text/plain')
    const agedPath = absolutePath(root, aged.relativePath)
    await utimes(agedPath, AGED, AGED)
    const [candidate] = await store.inspectOrphans([], 60_000)
    expect(candidate).toBeDefined()
    deny('unlink', agedPath)

    expect(await artifactErrorCode(() => store.deleteOrphanCandidate(candidate as ArtifactOrphanCandidate))).toBe('io')
    expect((await stat(agedPath)).size).toBe(encode('protected orphan').byteLength)
  })

  it('reports an uninspectable object tree as an io failure', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('nested orphan'), 'text/plain')
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    const objectDirectory = join(root, 'sha256', aged.contentHash.slice(0, 2))
    deny('readdir', objectDirectory)

    expect(await artifactErrorCode(() => store.inspectOrphans([], 60_000))).toBe('io')
  })

  it('reports missing when another collector deletes an orphan after its stat', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const stored = await store.put(encode('racing deletion'), 'text/plain')
    const path = absolutePath(root, stored.relativePath)
    await utimes(path, AGED, AGED)
    const [candidate] = await store.inspectOrphans([], 60_000)
    expect(candidate).toBeDefined()
    fsFaults.unlink.set(path, async () => {
      fsFaults.unlink.delete(path)
      await unlink(path)
    })
    await expect(store.deleteOrphanCandidate(candidate!)).resolves.toBe('missing')
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('hardens the private root, object directory and published file', async () => {
    const root = await tempRoot()
    if (process.platform === 'win32') {
      const store = new ArtifactStore({ root })
      const stored = await store.put(encode('{"private":true}'), 'application/json')
      const file = absolutePath(root, stored.relativePath)
      const paths = [root, join(root, 'sha256'), join(root, 'sha256', stored.contentHash.slice(0, 2)), file]
      const script = String.raw`
$ErrorActionPreference = 'Stop'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
foreach ($path in ($env:FUSION_TEST_ACL_PATHS | ConvertFrom-Json)) {
  $acl = Get-Acl -LiteralPath $path
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if (-not $acl.AreAccessRulesProtected -or $rules.Count -ne 1) { throw "Unexpected DACL on $path" }
  $rule = $rules[0]
  if ($rule.IsInherited -or $rule.IdentityReference.Value -ne $sid -or
      $rule.FileSystemRights -ne 'FullControl' -or $rule.AccessControlType -ne 'Allow') {
    throw "Unexpected access rule on $path"
  }
}
Write-Output 'verified'
`
      const encoded = Buffer.from(script, 'utf16le').toString('base64')
      const result = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        encoding: 'utf8',
        env: { ...process.env, FUSION_TEST_ACL_PATHS: JSON.stringify(paths) },
      })
      expect(result.trim()).toBe('verified')
      return
    }
    // Widen the root first so the assertion proves the store hardened it.
    await chmod(root, 0o777)
    const store = new ArtifactStore({ root })
    const stored = await store.put(encode('{"private":true}'), 'application/json')
    expect((await stat(root)).mode & 0o777).toBe(0o700)
    expect((await stat(join(root, 'sha256'))).mode & 0o777).toBe(0o700)
    const objectDirectory = join(root, 'sha256', stored.contentHash.slice(0, 2))
    expect((await stat(objectDirectory)).mode & 0o777).toBe(0o700)
    expect((await stat(absolutePath(root, stored.relativePath))).mode & 0o777).toBe(0o600)
  })
})

describe('orphan artifact cleanup policy edges', () => {
  it('rejects a negative or non-finite age threshold', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    expect(await artifactErrorCode(() => previewOrphanArtifactCleanup(store, [], -1))).toBe('io')
    expect(await artifactErrorCode(() => previewOrphanArtifactCleanup(store, [], Number.NaN))).toBe('io')
  })

  it('stamps a preview with the current clock when no clock is injected', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const before = Date.now()
    const preview = await previewOrphanArtifactCleanup(store, [], 60_000)
    expect(preview.kind).toBe('orphan-artifact-cleanup-preview')
    expect(preview.previewVersion).toBe(1)
    expect(preview.olderThanMs).toBe(60_000)
    expect(preview.candidates).toEqual([])
    expect(Date.parse(preview.createdAt)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(preview.createdAt)).toBeLessThanOrEqual(Date.now() + 1000)
    // The digest binds the defaulted timestamp: a preview rebuilt with an
    // injected clock differs, so the audit fact is not silently interchangeable.
    const fixed = await previewOrphanArtifactCleanup(store, [], 60_000, () => NOW)
    expect(fixed.previewDigest).not.toBe(preview.previewDigest)
  })

  it('stamps an execution with the current clock when no clock is injected', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    const preview = await previewOrphanArtifactCleanup(store, [], 60_000, () => NOW)
    const before = Date.now()
    const result = await executeOrphanArtifactCleanup({
      store,
      preview,
      referencedRelativePaths: [],
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
    })
    expect(result.previewDigest).toBe(preview.previewDigest)
    expect(result.summary).toEqual({ deleted: 1, missing: 0, changed: 0, protected: 0 })
    expect(Date.parse(result.completedAt)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(result.completedAt)).toBeLessThanOrEqual(Date.now() + 1000)
    expect(await readdir(root).then(entries => entries.includes('sha256'))).toBe(true)
  })
})
