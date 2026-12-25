/**
 * Content-addressed artifact store for payloads too large for the private SQLite database.
 *
 * Every object is addressed by the SHA-256 of its exact bytes and lives under
 * `<root>/sha256/<xx>/<hash><extension>`, so the database only records the hash
 * and a store-relative path. Bytes are written to a private temporary file in
 * the destination directory, fsynced, and then published under the content
 * address with an exclusive hard link: a partially written temporary file can
 * never become visible, and concurrent writers of identical bytes converge on
 * one object. An object that already exists is verified, never overwritten.
 *
 * Relative paths always use `/` separators because callers persist them; they
 * must stay stable across platforms. Reads never repair or delete an object:
 * a hash mismatch is reported as corruption.
 *
 * @module @dsh-fusion-preset/host/infrastructure/artifacts/artifact-store
 */

import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, unlinkSync } from 'node:fs'
import { chmod, link, lstat, mkdir, open, readdir, readFile, unlink } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { ArtifactState } from '@dsh-fusion-preset/contracts'
import { hardenWindowsPrivatePaths } from '../persistence/windows-private-acl.ts'

/** Directory of the content-addressed tree under the store root. */
const OBJECT_DIRECTORY = 'sha256'

/** Prefix of a private temporary publication file. */
const TEMPORARY_PREFIX = '.tmp-'

/** Media type whose objects carry the `.json` extension. */
const JSON_MEDIA_TYPE = 'application/json'

/** Media type prefix whose objects carry the `.txt` extension. */
const TEXT_MEDIA_TYPE_PREFIX = 'text/'

/** Extension of objects with no text or JSON media type. */
const BINARY_EXTENSION = '.bin'

/** Bounded retries that let a publication survive a concurrently collected object. */
const PUBLICATION_ATTEMPTS = 3

/** Options of one artifact store. */
export interface ArtifactStoreOptions {
  /** Absolute store root; one collaboration domain owns one root. */
  readonly root: string
  /** Clock used to age orphan candidates; defaults to the system clock. */
  readonly now?: () => Date
}

/** One object published by the store. */
export interface StoredArtifact {
  /** Artifact identity; equal to the content hash because content addressing is the identity. */
  readonly artifactId: string
  /** SHA-256 of the exact stored bytes, as lowercase hex. */
  readonly contentHash: string
  /** Stored byte length. */
  readonly bytes: number
  /** Store-relative path with `/` separators. */
  readonly relativePath: string
  /** Media type the object was stored with, when one was supplied. */
  readonly mediaType: string | null
  /** State of a published object; always `stored`. */
  readonly state: 'stored'
}

/** Coded integrity failure of one artifact operation. */
export class ArtifactIntegrityError extends Error {
  /** Why the operation failed: absent object, hash mismatch, or filesystem failure. */
  readonly code: 'missing' | 'corrupt' | 'io'

  /**
   * Create one integrity failure.
   * @param code - failure category.
   * @param message - operator-facing explanation.
   * @param options - original error, when one caused the failure.
   */
  constructor(code: 'missing' | 'corrupt' | 'io', message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ArtifactIntegrityError'
    this.code = code
  }
}

/** Compute the lowercase SHA-256 hex digest of exact bytes. */
function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Select the file extension for one media type.
 * @param mediaType - stored media type, or null when unknown.
 * @returns `.json` for application/json, `.txt` for text/*, otherwise `.bin`.
 */
function extensionOf(mediaType: string | null): string {
  if (mediaType === null) return BINARY_EXTENSION
  const normalized = mediaType.trim().toLowerCase()
  if (normalized === JSON_MEDIA_TYPE) return '.json'
  if (normalized.startsWith(TEXT_MEDIA_TYPE_PREFIX)) return '.txt'
  return BINARY_EXTENSION
}

/**
 * Build the store-relative path of one content address.
 * @param contentHash - lowercase SHA-256 hex digest.
 * @param mediaType - stored media type, or null when unknown.
 * @returns the path with `/` separators.
 */
function relativePathOf(contentHash: string, mediaType: string | null): string {
  return OBJECT_DIRECTORY + '/' + contentHash.slice(0, 2) + '/' + contentHash + extensionOf(mediaType)
}

/**
 * Reject a path that could leave the store root.
 * @param relativePath - caller-supplied or persisted store-relative path.
 * @throws {ArtifactIntegrityError} with `io` for absolute paths, backslashes, or `..` segments.
 */
function assertStoreRelativePath(relativePath: string): void {
  if (isAbsolute(relativePath) || relativePath.includes('\\') || relativePath.includes('..')) {
    throw new ArtifactIntegrityError('io', 'artifact path must be store-relative and must not traverse: ' + relativePath)
  }
}

/** One aged unreferenced regular file visible in a cleanup preview. */
export interface ArtifactOrphanCandidate {
  /** Store-relative path with `/` separators. */
  readonly relativePath: string
  /** File byte length at inspection time. */
  readonly bytes: number
  /** UTC modification time at inspection time. */
  readonly modifiedAt: string
  /**
   * Device identifier of the inspected object. Unlike `bytes`/`modifiedAt`,
   * the (device, inode) pair changes when a file is deleted and recreated, so
   * a forged size or timestamp cannot pass a replacement off as the previewed
   * file.
   */
  readonly device: number
  /** Inode / file index of the inspected object; see {@link device}. */
  readonly inode: number
}

/**
 * One content-addressed object tree below a private root.
 *
 * The store never trusts bytes on disk: {@link read} and {@link verify}
 * recompute the SHA-256 and report a mismatch as `corrupt`.
 */
export class ArtifactStore {
  private readonly root: string

  private readonly now: () => Date

  /**
   * Create one store over a private root directory.
   * @param options - store root and optional clock.
   */
  constructor(options: ArtifactStoreOptions) {
    this.root = resolve(options.root)
    this.now = options.now ?? (() => new Date())
  }

  /**
   * Publish a payload under its SHA-256 content address.
   *
   * The returned identity is the content hash, so storing identical bytes twice
   * yields one artifact and one object. An existing object is verified instead
   * of replaced; a mismatch is reported as corruption and left untouched.
   * @param bytes - exact payload to store.
   * @param mediaType - IANA media type used to select the file extension.
   * @returns the published artifact.
   * @throws {ArtifactIntegrityError} with `io` for filesystem failures, and with
   * `corrupt` when an existing object no longer matches its content address.
   */
  async put(bytes: Uint8Array, mediaType?: string): Promise<StoredArtifact> {
    const contentHash = digest(bytes)
    const storedMediaType = mediaType ?? null
    const relativePath = relativePathOf(contentHash, storedMediaType)
    const absolutePath = this.absolutePathOf(relativePath)
    const artifact: StoredArtifact = {
      artifactId: contentHash,
      contentHash,
      bytes: bytes.byteLength,
      relativePath,
      mediaType: storedMediaType,
      state: 'stored',
    }
    try {
      const objectRoot = join(this.root, OBJECT_DIRECTORY)
      const directory = join(objectRoot, contentHash.slice(0, 2))
      await mkdir(directory, { recursive: true, mode: 0o700 })
      await hardenArtifactDirectories([this.root, objectRoot, directory])
      const temporaryPath = join(directory, TEMPORARY_PREFIX + randomUUID())
      try {
        await writeTemporary(temporaryPath, bytes)
        for (let attempt = 0; attempt < PUBLICATION_ATTEMPTS; attempt += 1) {
          try {
            await link(temporaryPath, absolutePath)
            return artifact
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
            const state = await this.verify(relativePath, contentHash)
            if (state === 'stored') {
              hardenArtifactFile(absolutePath)
              return artifact
            }
            if (state === 'corrupt') {
              throw new ArtifactIntegrityError('corrupt', 'the existing artifact ' + relativePath + ' no longer matches its recorded SHA-256')
            }
          }
        }
        throw new ArtifactIntegrityError('io', 'the existing artifact ' + relativePath + ' kept disappearing during publication')
      } finally {
        try {
          await unlink(temporaryPath)
        } catch {
          // The private temporary name was already removed or never created;
          // the published object never depends on it.
        }
      }
    } catch (error) {
      if (error instanceof ArtifactIntegrityError) throw error
      throw new ArtifactIntegrityError('io', 'could not store artifact ' + relativePath, { cause: error })
    }
  }

  /**
   * Read one object and verify it against its recorded content hash.
   * @param relativePath - store-relative path returned by {@link put}.
   * @param expectedHash - SHA-256 recorded for the object.
   * @returns the exact stored bytes.
   * @throws {ArtifactIntegrityError} with `missing` when the object is absent,
   * `corrupt` when its bytes no longer match, and `io` when the path is not
   * store-relative or the object cannot be read.
   */
  async read(relativePath: string, expectedHash: string): Promise<Uint8Array> {
    const absolutePath = this.absolutePathOf(relativePath)
    let data: Uint8Array
    try {
      data = await readFile(absolutePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ArtifactIntegrityError('missing', 'artifact ' + relativePath + ' is missing', { cause: error })
      }
      throw new ArtifactIntegrityError('io', 'artifact ' + relativePath + ' could not be read', { cause: error })
    }
    const actualHash = digest(data)
    if (actualHash !== expectedHash) {
      throw new ArtifactIntegrityError(
        'corrupt',
        'artifact ' + relativePath + ' is corrupt: recorded SHA-256 ' + expectedHash + ', on-disk SHA-256 ' + actualHash,
      )
    }
    return data
  }

  /**
   * Verify one object without returning its bytes.
   * @param relativePath - store-relative path returned by {@link put}.
   * @param expectedHash - SHA-256 recorded for the object.
   * @returns `stored` when the bytes match, `missing` when the file is absent,
   * and `corrupt` when the on-disk bytes no longer match.
   * @throws {ArtifactIntegrityError} with `io` when the path is not
   * store-relative or the object cannot be inspected.
   */
  async verify(relativePath: string, expectedHash: string): Promise<ArtifactState> {
    try {
      await this.read(relativePath, expectedHash)
      return 'stored'
    } catch (error) {
      if (error instanceof ArtifactIntegrityError && (error.code === 'missing' || error.code === 'corrupt')) return error.code
      throw error
    }
  }

  /**
   * Delete aged objects that no recorded reference names.
   *
   * Only regular files below the store root are considered; directories and
   * symbolic links are never followed or removed. A missing root is empty.
   * @param referencedRelativePaths - exact store-relative paths still referenced.
   * @param olderThanMs - minimum age in milliseconds; younger files are kept.
   * @returns the store-relative paths that were deleted, sorted.
   * @throws {ArtifactIntegrityError} with `io` when the tree cannot be
   * inspected or a file cannot be removed.
   */
  async collectOrphans(referencedRelativePaths: readonly string[], olderThanMs: number): Promise<readonly string[]> {
    const candidates = await this.inspectOrphans(referencedRelativePaths, olderThanMs)
    const collected: string[] = []
    for (const candidate of candidates) {
      // Re-verify the exact inspected file identity before unlinking, just like
      // the preview-bound deletion: a replaced file must not be collected under
      // the old candidate's identity.
      const result = this.deleteOrphanCandidateSync(candidate)
      if (result === 'deleted') collected.push(candidate.relativePath)
    }
    return collected
  }

  /**
   * Delete exactly one previewed orphan when its file identity still matches.
   *
   * The path, byte length and modification timestamp must be unchanged. A
   * missing or changed object is reported rather than treated as deleted, so a
   * caller cannot claim that a preview consumed a different file.
   * @param candidate - exact candidate returned by {@link inspectOrphans}.
   * @returns `deleted`, `missing` or `changed`.
   */
  deleteOrphanCandidateSync(candidate: ArtifactOrphanCandidate): 'deleted' | 'missing' | 'changed' {
    const absolutePath = this.absolutePathOf(candidate.relativePath)
    let fileStat
    try {
      fileStat = lstatSync(absolutePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
      throw new ArtifactIntegrityError('io', 'could not inspect previewed orphan artifact ' + candidate.relativePath, { cause: error })
    }
    if (!fileStat.isFile() || fileStat.dev !== candidate.device || fileStat.ino !== candidate.inode
      || fileStat.size !== candidate.bytes || new Date(fileStat.mtimeMs).toISOString() !== candidate.modifiedAt) return 'changed'
    try {
      unlinkSync(absolutePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
      throw new ArtifactIntegrityError('io', 'could not delete previewed orphan artifact ' + candidate.relativePath, { cause: error })
    }
    return 'deleted'
  }

  /**
   * Async compatibility wrapper around the synchronous exact deletion primitive.
   * New cleanup execution uses the synchronous form so authoritative
   * revalidation and unlink cannot be interleaved by another Host event.
   */
  async deleteOrphanCandidate(candidate: ArtifactOrphanCandidate): Promise<'deleted' | 'missing' | 'changed'> {
    return this.deleteOrphanCandidateSync(candidate)
  }

  /**
   * Inspect aged objects that no recorded reference names without deleting them.
   *
   * This is the dry-run/preview half of the M8-D cleanup contract. The caller
   * must bind any later deletion to an exact preview and must hold the storage
   * authority across reference computation and deletion; this primitive alone
   * does not make deletion authorized.
   * @param referencedRelativePaths - exact store-relative paths still referenced.
   * @param olderThanMs - minimum age in milliseconds; younger files are kept.
   * @returns the sorted cleanup candidates visible at inspection time.
   */
  async inspectOrphans(referencedRelativePaths: readonly string[], olderThanMs: number): Promise<readonly ArtifactOrphanCandidate[]> {
    const referenced = new Set(referencedRelativePaths)
    const nowMs = this.now().getTime()
    const candidates: ArtifactOrphanCandidate[] = []
    try {
      await this.inspectUnder(this.root, '', referenced, nowMs, olderThanMs, candidates)
    } catch (error) {
      if (error instanceof ArtifactIntegrityError) throw error
      throw new ArtifactIntegrityError('io', 'could not inspect orphaned artifacts under ' + this.root, { cause: error })
    }
    candidates.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    return candidates
  }

  /**
   * Resolve a validated store-relative path below the root.
   * @param relativePath - store-relative path with `/` separators.
   * @returns the platform absolute path.
   * @throws {ArtifactIntegrityError} with `io` when the path could escape the root.
   */
  private absolutePathOf(relativePath: string): string {
    assertStoreRelativePath(relativePath)
    const segments = relativePath.split('/').filter(segment => segment.length > 0 && segment !== '.')
    return join(this.root, ...segments)
  }

  /**
   * Inspect one directory level and recurse into child directories.
   * @param directory - absolute directory to inspect.
   * @param prefix - store-relative path of that directory, empty at the root.
   * @param referenced - store-relative paths that must survive.
   * @param nowMs - clock reading used for the age comparison.
   * @param olderThanMs - minimum age in milliseconds.
   * @param candidates - accumulator of cleanup candidates.
   */
  private async inspectUnder(
    directory: string,
    prefix: string,
    referenced: ReadonlySet<string>,
    nowMs: number,
    olderThanMs: number,
    candidates: ArtifactOrphanCandidate[],
  ): Promise<void> {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (prefix.length === 0 && (error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    for (const entry of entries) {
      const relativePath = prefix.length === 0 ? entry.name : prefix + '/' + entry.name
      const absolutePath = join(directory, entry.name)
      if (entry.isDirectory()) {
        await this.inspectUnder(absolutePath, relativePath, referenced, nowMs, olderThanMs, candidates)
        continue
      }
      if (!entry.isFile() || referenced.has(relativePath)) continue
      let fileStat
      try {
        fileStat = await lstat(absolutePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw error
      }
      if (!fileStat.isFile() || nowMs - fileStat.mtimeMs <= olderThanMs) continue
      candidates.push({
        relativePath,
        bytes: fileStat.size,
        modifiedAt: new Date(fileStat.mtimeMs).toISOString(),
        device: fileStat.dev,
        inode: fileStat.ino,
      })
    }
  }
}

/** Harden artifact directories in one platform batch on every publication. */
async function hardenArtifactDirectories(paths: readonly string[]): Promise<void> {
  if (process.platform === 'win32') {
    // No per-process cache: a path-keyed cache stays stale when a directory is
    // deleted and recreated (new inode) or its DACL is changed afterwards,
    // and each re-harden is a single atomic icacls /restore per parent.
    hardenWindowsPrivatePaths(paths)
    return
  }
  for (const path of paths) await chmod(path, 0o700)
}

/** Harden one artifact file according to the platform privacy contract. */
function hardenArtifactFile(path: string): void {
  if (process.platform === 'win32') hardenWindowsPrivatePaths([path])
}

/**
 * Write one byte payload into a private temporary file and fsync it.
 * @param path - absolute temporary path that must not exist yet.
 * @param bytes - exact payload.
 */
async function writeTemporary(path: string, bytes: Uint8Array): Promise<void> {
  const handle = await open(path, 'wx', 0o600)
  try {
    await handle.chmod(0o600)
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }
  hardenArtifactFile(path)
}
