/**
 * Coverage scope resolution.
 *
 * The manifest (`scripts/coverage/scope.manifest.json`) is the single authority
 * for which files a coverage number is allowed to describe. This module turns
 * that manifest into a concrete, auditable classification of every file under
 * the declared roots, so that a missing file is a hard report rather than a
 * silently smaller denominator.
 *
 * Every executable file under a declared root ends in exactly one place: a
 * statistical domain, a reasoned exclusion, or a reported problem. Every
 * non-executable file must be declared as out-of-language work or as
 * non-source content. There is no quietly-ignored outcome.
 *
 * @module scripts/coverage/scope
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Repository root, derived from this module's location. */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** Default manifest location. */
export const MANIFEST_PATH = join(REPO_ROOT, 'scripts', 'coverage', 'scope.manifest.json')

/** File extensions treated as executable JavaScript or TypeScript. */
export const EXECUTABLE_EXTENSIONS = ['.ts', '.tsx', '.mjs', '.cjs', '.js', '.jsx']

/** Directories never walked while classifying the scope. */
const SKIPPED_DIRECTORIES = new Set(['.git', '.pnpm-store', 'node_modules'])

/**
 * Read and parse the scope manifest.
 * @param path - manifest path; defaults to the repository manifest.
 * @returns the parsed manifest.
 */
export function loadManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** Escape one literal glob character for use inside a regular expression. */
function escapeLiteral(text) {
  return text.replace(/[.+^${}()|[\]\\]/g, '\\$&')
}

/**
 * Translate one repository-relative glob into a regular expression.
 *
 * Supported syntax: a doubled star spans any number of path segments
 * (including none), a single star matches within one segment, `?` matches one
 * character, and a brace group matches any listed alternative.
 * @param glob - repository-relative glob pattern.
 * @returns an anchored regular expression over posix paths.
 */
export function globToRegExp(glob) {
  return new RegExp('^' + convert(glob) + '$')
}

/** Convert one glob pattern body into a regular-expression body. */
function convert(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i]
    if (char === '*') {
      if (glob[i + 1] === '*') {
        const followedBySlash = glob[i + 2] === '/'
        out += followedBySlash ? '(?:.*/)?' : '.*'
        i += followedBySlash ? 2 : 1
      } else {
        out += '[^/]*'
      }
      continue
    }
    if (char === '?') {
      out += '[^/]'
      continue
    }
    if (char === '{') {
      const end = glob.indexOf('}', i)
      if (end === -1) {
        out += '\\{'
        continue
      }
      out += '(?:' + glob.slice(i + 1, end).split(',').map(escapeLiteral).join('|') + ')'
      i = end
      continue
    }
    out += escapeLiteral(char)
  }
  return out
}

/**
 * Walk a directory tree and return repository-relative posix file paths.
 * @param rootAbsolute - absolute directory to walk.
 * @param repoRoot - repository root used to relativize results.
 * @returns sorted repository-relative paths.
 */
export function walkFiles(rootAbsolute, repoRoot = REPO_ROOT) {
  const found = []
  const visit = (directory) => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue
        visit(join(directory, entry.name))
        continue
      }
      if (!entry.isFile()) continue
      found.push(toRepoRelative(join(directory, entry.name), repoRoot))
    }
  }
  visit(rootAbsolute)
  found.sort()
  return found
}

/**
 * Convert an absolute path to the repository-relative posix form used in reports.
 * @param absolutePath - path to convert.
 * @param repoRoot - repository root; defaults to {@link REPO_ROOT}.
 * @returns the repository-relative posix path.
 */
export function toRepoRelative(absolutePath, repoRoot = REPO_ROOT) {
  return relative(repoRoot, absolutePath).split(sep).join(posix.sep)
}

/** Whether a path carries an executable JavaScript or TypeScript extension. */
export function isExecutable(file) {
  return EXECUTABLE_EXTENSIONS.some(extension => file.endsWith(extension))
}

/** Whether a repository-relative path sits under a declared root. */
function underRoot(file, root) {
  return file === root || file.startsWith(root + '/')
}

/**
 * Classify every file under the manifest roots.
 *
 * @param options - classification inputs.
 * @param options.manifest - parsed manifest.
 * @param options.repoRoot - repository root; defaults to {@link REPO_ROOT}.
 * @returns the classification report:
 *   domains (included/excluded per domain), outOfLanguage, nonSource,
 *   candidates (every file under a root) and problems.
 */
export function resolveScope({ manifest, repoRoot = REPO_ROOT }) {
  const problems = []
  const roots = [...new Set(manifest.domains.flatMap(domain => domain.roots))]
  const candidates = [...new Set(roots.flatMap(root => walkFiles(join(repoRoot, root), repoRoot)))].sort()

  const compiled = manifest.domains.map(domain => ({
    id: domain.id,
    label: domain.label,
    roots: domain.roots,
    includes: domain.includes.map(pattern => ({ pattern, regExp: globToRegExp(pattern), hits: 0 })),
    excludes: (domain.excludes ?? []).map(entry => ({
      pattern: entry.pattern,
      reason: entry.reason,
      regExp: globToRegExp(entry.pattern),
      hits: 0,
    })),
    included: [],
    excluded: [],
  }))

  const language = (manifest.outOfLanguageScope ?? []).map(entry => ({
    pattern: entry.pattern,
    language: entry.language,
    reason: entry.reason,
    regExp: globToRegExp(entry.pattern),
    hits: 0,
  }))
  const nonSource = (manifest.nonSourceContent ?? []).map(entry => ({
    pattern: entry.pattern,
    reason: entry.reason,
    regExp: globToRegExp(entry.pattern),
    hits: 0,
  }))
  const outOfLanguage = []
  const nonSourceFiles = []

  for (const file of candidates) {
    const owners = compiled.filter(domain => domain.roots.some(root => underRoot(file, root)))
    if (owners.length === 0) continue
    if (owners.length > 1) {
      problems.push({ kind: 'domain-overlap', file, domains: owners.map(domain => domain.id) })
      continue
    }
    const domain = owners[0]
    if (!isExecutable(file)) {
      const languageHit = language.find(entry => entry.regExp.test(file))
      const nonSourceHit = nonSource.find(entry => entry.regExp.test(file))
      if (languageHit === undefined && nonSourceHit === undefined) {
        problems.push({ kind: 'undeclared-content', domain: domain.id, file })
        continue
      }
      if (languageHit !== undefined) {
        languageHit.hits += 1
        outOfLanguage.push({ file, language: languageHit.language, reason: languageHit.reason })
      }
      if (nonSourceHit !== undefined) {
        nonSourceHit.hits += 1
        nonSourceFiles.push({ file, reason: nonSourceHit.reason })
      }
      continue
    }
    const excludeHit = domain.excludes.find(entry => entry.regExp.test(file))
    if (excludeHit !== undefined) {
      excludeHit.hits += 1
      domain.excluded.push({ file, pattern: excludeHit.pattern, reason: excludeHit.reason })
      continue
    }
    const includeHit = domain.includes.find(entry => entry.regExp.test(file))
    if (includeHit === undefined) {
      problems.push({ kind: 'unclassified', domain: domain.id, file })
      continue
    }
    includeHit.hits += 1
    domain.included.push(file)
  }

  for (const domain of compiled) {
    for (const entry of domain.includes) {
      if (entry.hits === 0) problems.push({ kind: 'stale-include', domain: domain.id, pattern: entry.pattern })
    }
    for (const entry of domain.excludes) {
      if (entry.hits === 0) problems.push({ kind: 'stale-exclude', domain: domain.id, pattern: entry.pattern })
    }
  }
  for (const entry of language) {
    if (entry.hits === 0) problems.push({ kind: 'stale-out-of-language', pattern: entry.pattern })
  }
  for (const entry of nonSource) {
    if (entry.hits === 0) problems.push({ kind: 'stale-non-source', pattern: entry.pattern })
  }

  return {
    domains: compiled.map(domain => ({
      id: domain.id,
      label: domain.label,
      included: domain.included,
      excluded: domain.excluded,
    })),
    outOfLanguage,
    nonSource: nonSourceFiles,
    candidates,
    problems,
  }
}

/**
 * Test whether one repository-relative path belongs to a domain, honouring excludes.
 * @param manifest - parsed manifest.
 * @param domainId - domain identifier.
 * @param file - repository-relative posix path.
 * @returns true when the path is inside the domain's reported scope.
 */
export function isInDomain(manifest, domainId, file) {
  const domain = manifest.domains.find(candidate => candidate.id === domainId)
  if (domain === undefined) throw new Error('unknown coverage domain: ' + domainId)
  if (!domain.includes.some(pattern => globToRegExp(pattern).test(file))) return false
  return !(domain.excludes ?? []).some(entry => globToRegExp(entry.pattern).test(file))
}
