import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ArtifactIntegrityError,
  ArtifactStore,
  executeOrphanArtifactCleanup,
  ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
  previewOrphanArtifactCleanup,
  type StoredArtifact,
} from '../../packages/host/src/infrastructure/artifacts/index.ts'

/** Fixed store clock: orphan aging never depends on the wall clock. */
const NOW = new Date('2026-01-02T00:00:00.000Z')

/** Modification time older than the orphan threshold. */
const AGED = new Date('2026-01-01T00:00:00.000Z')

/** Modification time younger than the orphan threshold. */
const RECENT = new Date('2026-01-01T23:59:30.000Z')

const roots: string[] = []

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'fusion-artifacts-'))
  roots.push(root)
  return root
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

function absolutePath(root: string, relativePath: string): string {
  return join(root, ...relativePath.split('/'))
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    // A missing path is the expected outcome after collection.
    return false
  }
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

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }
})

describe('content-addressed artifact store (M4)', () => {
  it('round-trips bytes under their SHA-256 content address', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const payload = encode('{"type":"tool-result","body":"durable evidence"}')
    const stored: StoredArtifact = await store.put(payload, 'application/json')
    expect(stored.artifactId).toBe(stored.contentHash)
    expect(stored.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(stored.bytes).toBe(payload.byteLength)
    expect(stored.mediaType).toBe('application/json')
    expect(stored.state).toBe('stored')
    expect(stored.relativePath).toBe('sha256/' + stored.contentHash.slice(0, 2) + '/' + stored.contentHash + '.json')
    const received = await store.read(stored.relativePath, stored.contentHash)
    expect(received.byteLength).toBe(payload.byteLength)
    expect(decode(received)).toBe(decode(payload))
    expect(await store.verify(stored.relativePath, stored.contentHash)).toBe('stored')
    expect(await exists(absolutePath(root, stored.relativePath))).toBe(true)
  })

  it('selects the stored extension from the media type', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const json = await store.put(encode('{"a":1}'), 'application/json')
    const text = await store.put(encode('plain text'), 'text/plain')
    const binary = await store.put(Uint8Array.from([0, 1, 2, 255]))
    expect(json.relativePath.endsWith('.json')).toBe(true)
    expect(text.relativePath.endsWith('.txt')).toBe(true)
    expect(binary.relativePath.endsWith('.bin')).toBe(true)
    expect(binary.mediaType).toBeNull()
  })

  it('stores identical bytes as one deterministic object', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const payload = encode('one durable payload')
    const first = await store.put(payload, 'text/plain')
    const second = await store.put(payload, 'text/plain')
    expect(second).toEqual(first)
    const directory = join(root, 'sha256', first.contentHash.slice(0, 2))
    // The second publication converged on the first object: no extra file and
    // no private temporary file left behind.
    expect(await readdir(directory)).toEqual([first.contentHash + '.txt'])
    const restarted = new ArtifactStore({ root })
    expect((await restarted.put(payload, 'text/plain')).relativePath).toBe(first.relativePath)
  })

  it('reports a tampered object as corrupt and never deletes it', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const stored = await store.put(encode('trusted bytes'), 'text/plain')
    const path = absolutePath(root, stored.relativePath)
    await writeFile(path, 'tampered bytes')
    expect(await store.verify(stored.relativePath, stored.contentHash)).toBe('corrupt')
    expect(await artifactErrorCode(() => store.read(stored.relativePath, stored.contentHash))).toBe('corrupt')
    expect(await readFile(path, 'utf8')).toBe('tampered bytes')
    // Publishing the original bytes verifies the existing object instead of
    // replacing it, so the corrupt object stays visible for recovery.
    expect(await artifactErrorCode(() => store.put(encode('trusted bytes'), 'text/plain'))).toBe('corrupt')
    expect(await readFile(path, 'utf8')).toBe('tampered bytes')
  })

  it('reports a missing object as missing', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const hash = 'a'.repeat(64)
    const relativePath = 'sha256/aa/' + hash + '.bin'
    expect(await store.verify(relativePath, hash)).toBe('missing')
    expect(await artifactErrorCode(() => store.read(relativePath, hash))).toBe('missing')
  })

  it('rejects relative paths that are absolute or traverse the root', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const hash = 'b'.repeat(64)
    const unsafe = ['/etc/passwd', '../outside.bin', 'sha256/../../outside.bin', 'sha256/aa/object..bin', 'sha256\\aa\\object.bin', 'C:\\outside.bin']
    for (const relativePath of unsafe) {
      expect(await artifactErrorCode(() => store.read(relativePath, hash))).toBe('io')
      expect(await artifactErrorCode(() => store.verify(relativePath, hash))).toBe('io')
    }
  })

  it('collects only aged unreferenced regular files', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const referenced = await store.put(encode('still referenced'), 'text/plain')
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    const agedJson = await store.put(encode('{"orphan":true}'), 'application/json')
    const recent = await store.put(encode('recent orphan'), 'text/plain')
    await utimes(absolutePath(root, referenced.relativePath), AGED, AGED)
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    await utimes(absolutePath(root, agedJson.relativePath), AGED, AGED)
    await utimes(absolutePath(root, recent.relativePath), RECENT, RECENT)
    const collected = await store.collectOrphans([referenced.relativePath], 60_000)
    expect(collected).toEqual([aged.relativePath, agedJson.relativePath].sort())
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(false)
    expect(await exists(absolutePath(root, agedJson.relativePath))).toBe(false)
    expect(decode(await readFile(absolutePath(root, referenced.relativePath)))).toBe('still referenced')
    expect(decode(await readFile(absolutePath(root, recent.relativePath)))).toBe('recent orphan')
  })

  it('previews aged unreferenced files without deleting them', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const referenced = await store.put(encode('still referenced'), 'text/plain')
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    const recent = await store.put(encode('recent orphan'), 'text/plain')
    await utimes(absolutePath(root, referenced.relativePath), AGED, AGED)
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    await utimes(absolutePath(root, recent.relativePath), RECENT, RECENT)
    const preview = await store.inspectOrphans([referenced.relativePath], 60_000)
    expect(preview.map(candidate => candidate.relativePath)).toEqual([aged.relativePath])
    expect(preview[0]?.bytes).toBe(encode('aged orphan').byteLength)
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(true)
    expect(await exists(absolutePath(root, referenced.relativePath))).toBe(true)
    expect(await exists(absolutePath(root, recent.relativePath))).toBe(true)
  })

  it('executes only the exact previewed orphan set after explicit confirmation', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const referenced = await store.put(encode('still referenced'), 'text/plain')
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    await utimes(absolutePath(root, referenced.relativePath), AGED, AGED)
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    const preview = await previewOrphanArtifactCleanup(store, [referenced.relativePath], 60_000, () => NOW)
    expect(preview.candidates.map(candidate => candidate.relativePath)).toEqual([aged.relativePath])
    expect(preview.previewDigest).toMatch(/^[0-9a-f]{64}$/)
    await expect(executeOrphanArtifactCleanup({
      store,
      preview,
      referencedRelativePaths: [referenced.relativePath],
      confirm: 'wrong' as never,
    })).rejects.toBeInstanceOf(ArtifactIntegrityError)
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(true)
    const result = await executeOrphanArtifactCleanup({
      store,
      preview,
      referencedRelativePaths: [referenced.relativePath],
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      now: () => NOW,
    })
    expect(result.summary).toEqual({ deleted: 1, missing: 0, changed: 0, protected: 0 })
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(false)
    expect(await exists(absolutePath(root, referenced.relativePath))).toBe(true)
  })

  it('protects newly referenced or changed files instead of deleting them', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    const changed = await store.put(encode('changed orphan'), 'text/plain')
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    await utimes(absolutePath(root, changed.relativePath), AGED, AGED)
    const preview = await previewOrphanArtifactCleanup(store, [], 60_000, () => NOW)
    await writeFile(absolutePath(root, changed.relativePath), 'different bytes')
    const result = await executeOrphanArtifactCleanup({
      store,
      preview,
      referencedRelativePaths: [aged.relativePath],
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
      now: () => NOW,
    })
    expect(result.outcomes).toEqual(preview.candidates.map(candidate => ({
      relativePath: candidate.relativePath,
      result: candidate.relativePath === aged.relativePath ? 'protected' : 'changed',
    })))
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(true)
    expect(await readFile(absolutePath(root, changed.relativePath), 'utf8')).toBe('different bytes')
  })

  it('rejects a tampered cleanup preview digest before deleting anything', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const aged = await store.put(encode('aged orphan'), 'text/plain')
    await utimes(absolutePath(root, aged.relativePath), AGED, AGED)
    const preview = await previewOrphanArtifactCleanup(store, [], 60_000, () => NOW)
    const tampered = { ...preview, candidates: [] }
    await expect(executeOrphanArtifactCleanup({
      store,
      preview: tampered,
      referencedRelativePaths: [],
      confirm: ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION,
    })).rejects.toBeInstanceOf(ArtifactIntegrityError)
    expect(await exists(absolutePath(root, aged.relativePath))).toBe(true)
  })

  it('rejects stale orphan previews when an object disappears or becomes a directory', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root, now: () => NOW })
    const vanished = await store.put(encode('vanished orphan'), 'text/plain')
    const replaced = await store.put(encode('replaced orphan'), 'text/plain')
    const vanishedPath = absolutePath(root, vanished.relativePath)
    const replacedPath = absolutePath(root, replaced.relativePath)
    await utimes(vanishedPath, AGED, AGED)
    await utimes(replacedPath, AGED, AGED)
    const preview = await store.inspectOrphans([], 60_000)
    const missing = preview.find(candidate => candidate.relativePath === vanished.relativePath)!
    const directory = preview.find(candidate => candidate.relativePath === replaced.relativePath)!

    await rm(vanishedPath)
    await rm(replacedPath)
    await mkdir(replacedPath)
    const protectedChild = join(replacedPath, 'keep.txt')
    await writeFile(protectedChild, 'keep')

    await expect(store.deleteOrphanCandidate(missing)).resolves.toBe('missing')
    await expect(store.deleteOrphanCandidate(directory)).resolves.toBe('changed')
    expect(await readFile(protectedChild, 'utf8')).toBe('keep')
  })

  it('treats a missing store root as empty', async () => {
    const root = join(await tempRoot(), 'not-created')
    const store = new ArtifactStore({ root, now: () => NOW })
    expect(await store.collectOrphans([], 0)).toEqual([])
    expect(await exists(root)).toBe(false)
  })

  it('leaves no private temporary file behind when the destination cannot be published', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const payload = encode('occupied content address')
    const contentHash = createHash('sha256').update(payload).digest('hex')
    const objectDirectory = join(root, 'sha256', contentHash.slice(0, 2))
    await mkdir(join(objectDirectory, contentHash + '.bin'), { recursive: true })

    expect(await artifactErrorCode(() => store.put(payload))).toBe('io')
    // Publication is all-or-nothing: no private temporary name survives, and the
    // occupying path was not overwritten.
    const remaining = await readdir(objectDirectory)
    expect(remaining.filter(name => name.startsWith('.tmp-'))).toEqual([])
    expect(remaining).toContain(contentHash + '.bin')
    expect((await stat(join(objectDirectory, contentHash + '.bin'))).isDirectory()).toBe(true)
  })

  it('converges concurrent publications of identical bytes on one object', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const payload = encode('concurrently published payload')
    const published = await Promise.all([store.put(payload, 'text/plain'), store.put(payload, 'text/plain'), store.put(payload, 'text/plain')])
    expect(published[1]).toEqual(published[0])
    expect(published[2]).toEqual(published[0])
    const objectDirectory = join(root, 'sha256', published[0]!.contentHash.slice(0, 2))
    expect(await readdir(objectDirectory)).toEqual([published[0]!.contentHash + '.txt'])
  })

  it.skipIf(process.platform === 'win32')('creates private directories and files', async () => {
    const root = await tempRoot()
    const store = new ArtifactStore({ root })
    const stored = await store.put(Uint8Array.from([1, 2, 3]))
    const objectDirectory = join(root, 'sha256', stored.contentHash.slice(0, 2))
    expect((await stat(join(root, 'sha256'))).mode & 0o777).toBe(0o700)
    expect((await stat(objectDirectory)).mode & 0o777).toBe(0o700)
    expect((await stat(absolutePath(root, stored.relativePath))).mode & 0o777).toBe(0o600)
  })
})
