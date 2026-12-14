/**
 * Source change evidence between two candidate identities.
 *
 * Changed-code coverage and cross-version anti-regression both need the same
 * facts: which files were added, modified, renamed or deleted, which lines are
 * new in the candidate, and how an unchanged base line maps into the candidate.
 * Guessing those from file mtimes or from an aggregate diff is not acceptable;
 * this module reads the real Git diff and keeps the hunk structure.
 *
 * The candidate may be the working tree (the default), so uncommitted work is
 * covered without inventing a commit. Renames are detected by Git, and an
 * untracked non-ignored file counts as an added file with every line new.
 *
 * @module scripts/coverage/source-diff
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Repository root, derived from this module's location. */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** The literal candidate identity that means "the current working tree". */
export const WORKTREE = 'worktree'

/**
 * Run one Git command and return its stdout.
 * @param repoRoot - repository root.
 * @param args - Git arguments.
 * @returns the trimmed stdout.
 */
function git(repoRoot, args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trimEnd()
}

/**
 * Resolve one revision to its full commit id.
 * @param repoRoot - repository root.
 * @param revision - revision expression.
 * @returns the commit id.
 */
export function resolveCommit(repoRoot, revision) {
  return execFileSync('git', ['rev-parse', '--verify', revision + '^{commit}'], { cwd: repoRoot, encoding: 'utf8' }).trim()
}

/**
 * Parse `git diff --name-status -M` output into per-file status entries.
 * @param output - raw name-status output.
 * @returns a map from candidate path to `{status, basePath}`.
 */
export function parseNameStatus(output) {
  const files = new Map()
  for (const line of output.split('\n')) {
    if (line.length === 0) continue
    const parts = line.split('\t')
    // A non-empty line always has a first tab-delimited field.
    const code = parts[0]
    if (code.startsWith('R') || code.startsWith('C')) {
      const basePath = parts[1]
      const candidatePath = parts[2]
      if (basePath === undefined || candidatePath === undefined) continue
      files.set(candidatePath, { status: code.startsWith('R') ? 'renamed' : 'copied', basePath })
      continue
    }
    const path = parts[1]
    if (path === undefined) continue
    if (code === 'A') files.set(path, { status: 'added', basePath: null })
    else if (code === 'D') files.set(path, { status: 'deleted', basePath: null })
    else if (code === 'M' || code === 'T') files.set(path, { status: 'modified', basePath: null })
  }
  return files
}

/**
 * Parse unified diff hunks into added and deleted line sets.
 *
 * Added lines are in candidate coordinates, deleted lines in base coordinates.
 * @param diffText - one `git diff --unified=0` output.
 * @returns a map from candidate path to `{addedLines, deletedLines, hunks, basePath}`.
 */
export function parseUnifiedHunks(diffText) {
  const files = new Map()
  let current = null
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = null
      continue
    }
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).trim()
      if (path === '/dev/null') {
        current = null
        continue
      }
      const relative = path.startsWith('b/') ? path.slice(2) : path
      const existing = files.get(relative) ?? { addedLines: new Set(), deletedLines: new Set(), hunks: [], basePath: null }
      files.set(relative, existing)
      current = existing
      continue
    }
    if (line.startsWith('--- ')) {
      const path = line.slice(4).trim()
      if (current !== null && path !== '/dev/null') current.basePath = path.startsWith('a/') ? path.slice(2) : path
      continue
    }
    if (current === null) continue
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(line)
    if (hunk === null) continue
    const oldStart = Number(hunk[1])
    const oldCount = hunk[2] === undefined ? 1 : Number(hunk[2])
    const newStart = Number(hunk[3])
    const newCount = hunk[4] === undefined ? 1 : Number(hunk[4])
    current.hunks.push({ oldStart, oldCount, newStart, newCount })
    for (let index = 0; index < oldCount; index += 1) current.deletedLines.add(oldStart + index)
    for (let index = 0; index < newCount; index += 1) current.addedLines.add(newStart + index)
  }
  return files
}

/**
 * Map a base line number into candidate coordinates through the hunks.
 *
 * A line inside a non-empty hunk is either modified or deleted and has no
 * reliable candidate position. A zero-count hunk inserts after its old-start
 * line, so that line stays put and later lines shift by the insertion size.
 * @param hunks - the file's hunks in reading order.
 * @param baseLine - the base line number.
 * @returns the candidate line number, or null when the line cannot be mapped.
 */
export function mapBaseLineToCandidate(hunks, baseLine) {
  let offset = 0
  for (const hunk of hunks) {
    if (baseLine < hunk.oldStart) return baseLine + offset
    if (hunk.oldCount === 0) {
      if (baseLine === hunk.oldStart) return baseLine + offset
      offset += hunk.newCount
      continue
    }
    if (baseLine < hunk.oldStart + hunk.oldCount) return null
    offset += hunk.newCount - hunk.oldCount
  }
  return baseLine + offset
}

/** Count the lines of one file; a trailing empty line is not content. */
function countLines(text) {
  if (text.length === 0) return 0
  const lines = text.split('\n')
  return text.endsWith('\n') ? lines.length - 1 : lines.length
}

/**
 * Collect the source changes between one base and one candidate.
 *
 * @param options - change inputs.
 * @param options.repoRoot - repository root.
 * @param options.base - base revision (commit or ref).
 * @param options.candidate - candidate revision, or {@link WORKTREE}.
 * @param options.includeUntracked - whether untracked non-ignored files count as added.
 * @returns the base commit, candidate identity and per-file change evidence.
 */
export function collectSourceChanges({ repoRoot = REPO_ROOT, base, candidate = WORKTREE, includeUntracked = true } = {}) {
  if (typeof base !== 'string' || base.length === 0) throw new Error('a base revision is required')
  const baseCommit = resolveCommit(repoRoot, base)
  const candidateIsWorktree = candidate === WORKTREE
  const candidateCommit = candidateIsWorktree ? null : resolveCommit(repoRoot, candidate)
  const range = candidateIsWorktree ? [baseCommit] : [baseCommit, candidateCommit]
  const nameStatus = git(repoRoot, ['diff', '--name-status', '-M', ...range, '--'])
  const unified = git(repoRoot, ['diff', '--unified=0', '-M', ...range, '--'])
  const statuses = parseNameStatus(nameStatus)
  const hunks = parseUnifiedHunks(unified)
  const files = new Map()
  for (const [file, status] of statuses) {
    const hunkEntry = hunks.get(file)
    const entry = {
      file,
      status: status.status,
      basePath: status.basePath ?? hunkEntry?.basePath ?? null,
      addedLines: new Set(hunkEntry?.addedLines ?? []),
      deletedLines: new Set(hunkEntry?.deletedLines ?? []),
      hunks: hunkEntry?.hunks ?? [],
    }
    if (entry.status === 'added' && entry.addedLines.size === 0 && candidateIsWorktree) {
      const absolute = join(repoRoot, file)
      if (existsSync(absolute)) {
        const total = countLines(readFileSync(absolute, 'utf8'))
        for (let line = 1; line <= total; line += 1) entry.addedLines.add(line)
      }
    }
    files.set(file, entry)
  }
  if (candidateIsWorktree && includeUntracked) {
    const untracked = git(repoRoot, ['ls-files', '--others', '--exclude-standard'])
    for (const file of untracked.split('\n')) {
      if (file.length === 0 || files.has(file)) continue
      const absolute = join(repoRoot, file)
      if (!existsSync(absolute)) continue
      const total = countLines(readFileSync(absolute, 'utf8'))
      const addedLines = new Set()
      for (let line = 1; line <= total; line += 1) addedLines.add(line)
      files.set(file, { file, status: 'added', basePath: null, addedLines, deletedLines: new Set(), hunks: [] })
    }
  }
  return {
    base: baseCommit,
    candidate: candidateIsWorktree ? WORKTREE : candidateCommit,
    files,
  }
}

/**
 * Turn the per-file change map into the shape object comparison consumes.
 *
 * @param changes - result of {@link collectSourceChanges}.
 * @returns a map from candidate path to `{status, basePath, addedLines}`.
 */
export function compareChanges(changes) {
  const map = new Map()
  for (const [file, entry] of changes.files) {
    map.set(file, { status: entry.status, basePath: entry.basePath, addedLines: entry.addedLines })
  }
  return map
}

/**
 * Build the per-file added-line map used by object comparison.
 * @param changes - result of {@link collectSourceChanges}.
 * @returns a map from candidate path to the changed line set.
 */
export function addedLinesByFile(changes) {
  const map = new Map()
  for (const [file, entry] of changes.files) {
    if (entry.status === 'deleted') continue
    if (entry.addedLines.size > 0) map.set(file, entry.addedLines)
  }
  return map
}
