/**
 * Coverage scope resolution, whole-repository executable-file auditing and
 * comment-aware coverage-ignore directive scanning.
 *
 * The manifest (scripts/coverage/scope.manifest.json) is the single authority
 * for which files a coverage number is allowed to describe. This module turns
 * that manifest into a concrete, auditable classification of every file under
 * the declared roots, so that a missing file is a hard report rather than a
 * silently smaller denominator.
 *
 * It also classifies every executable file in the repository, not only the
 * declared roots: the input is the union of Git-tracked files and untracked
 * files that Git does not ignore. Each executable file must land in exactly one
 * category or a reasoned exclusion, so a new package, script directory,
 * executable configuration or file extension cannot leave the statistical scope
 * silently. A categorized source file outside its statistical domain is a
 * problem, never a smaller denominator.
 *
 * Finally, scanIgnoreDirectivesInText and scanIgnoreDirectives find coverage
 * ignore directives only when they appear inside line or block comments.
 * String, template, regular-expression and JSX text literals are skipped using
 * the TypeScript parser, so a documented or quoted "v8 ignore" never becomes a
 * finding, and prose that mentions the phrase away from the start of a comment
 * does not match either.
 *
 * Usage:
 *   node scripts/coverage/scope.mjs [--audit] [--json]
 *
 * The command prints the whole-repository audit and the declared-domain scope
 * problems; it exits non-zero when either reports a problem.
 *
 * @module scripts/coverage/scope
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, posix, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Repository root, derived from this module's location. */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** Default manifest location. */
export const MANIFEST_PATH = join(REPO_ROOT, 'scripts', 'coverage', 'scope.manifest.json')

/** File extensions treated as executable JavaScript or TypeScript. */
export const EXECUTABLE_EXTENSIONS = ['.ts', '.tsx', '.mjs', '.cjs', '.js', '.jsx']

/**
 * Executable file extensions recognized by the whole-repository audit.
 *
 * The JavaScript/TypeScript family is what the Product and Engineering
 * statistical domains measure. The remaining entries are languages that are
 * executable engineering artefacts: .py and shell scripts stay in the quality
 * scope as other-language engineering, and every other executable language is
 * listed so that such a file is reported as unclassified instead of being
 * hidden by the non-executable data fallback.
 */
export const REPOSITORY_EXECUTABLE_EXTENSIONS = [
  '.ts', '.tsx', '.mts', '.cts',
  '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
  '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.php', '.pl', '.lua',
  '.cs', '.c', '.cc', '.cpp', '.h', '.hpp',
]

/** Coverage ignore directive phrases recognized by the supported providers. */
export const DEFAULT_IGNORE_DIRECTIVE_PATTERNS = ['v8 ignore', 'istanbul ignore', 'c8 ignore']

/** Directories never walked while classifying the declared scope. */
const SKIPPED_DIRECTORIES = new Set(['.git', '.pnpm-store', 'node_modules'])

/** Extensions the ignore scanner understands as JavaScript or TypeScript. */
const SCANNABLE_SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])

/** Cached TypeScript module; loaded lazily so importing this module stays light. */
let typescriptModule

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
  return text.replace(/[.+^$(){}|[\]\\]/g, '\\$&')
}

/**
 * Translate one repository-relative glob into a regular expression.
 *
 * Supported syntax: a doubled star spans any number of path segments
 * (including none), a single star matches within one segment, a question mark
 * matches one character, and a brace group matches any listed alternative.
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
 * List the repository content a scope classification may see.
 *
 * Returns null when the root is not a Git worktree, so synthetic trees keep
 * working with a plain directory walk; otherwise the set is exactly Git's
 * tracked files plus untracked non-ignored files.
 * @param repoRoot - repository root.
 * @returns the repository-relative file set, or null outside a worktree.
 */
function repositoryFileSet(repoRoot) {
  // A plain directory (a synthetic fixture) has no worktree to query, so the
  // scope falls back to walking it directly. A real worktree whose Git query
  // fails is a different situation: degrading it to a directory walk would
  // silently include ignored local files or miss tracked content, so the real
  // failure propagates instead.
  if (!existsSync(join(repoRoot, '.git'))) return null
  return new Set(listRepositoryFiles({ repoRoot }))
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
 * Index the planned scope declarations by kind, domain and pattern.
 *
 * A planned declaration is a pattern that is already authoritative for the
 * statistical scope but whose files do not exist yet. It is compiled exactly
 * like any other entry; only the zero-hit stale report is suppressed.
 * @param manifest - parsed manifest.
 * @returns a set of lookup keys.
 */
function plannedScopeIndex(manifest) {
  const index = new Set()
  for (const entry of manifest.plannedScopeDeclarations ?? []) {
    index.add([entry.kind, entry.domain ?? '', entry.pattern].join(':'))
  }
  return index
}

/** Whether one declared scope entry is a planned entry. */
function isPlannedScopeEntry(index, kind, domain, pattern) {
  // Call sites pass either a domain id or the empty string for language and
  // non-source entries, matching how plannedScopeIndex builds the key.
  return index.has([kind, domain, pattern].join(':'))
}

/** Plain scope entry kinds that planned declarations may refer to. */
const PLANNED_SCOPE_KINDS = new Set(['include', 'exclude', 'out-of-language', 'non-source'])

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
  const planned = plannedScopeIndex(manifest)
  const roots = [...new Set(manifest.domains.flatMap(domain => domain.roots))]
  // The declared-root view must classify the same repository content the
  // whole-repository audit sees: tracked files plus untracked files Git does
  // not ignore. A local ignored artefact (for example a gitignored log) is not
  // repository content and must never need a manifest entry; keeping the two
  // views aligned also makes a clean checkout behave exactly like a dirty one.
  const repositoryFiles = repositoryFileSet(repoRoot)
  const candidates = [...new Set(roots.flatMap(root => walkFiles(join(repoRoot, root), repoRoot)))]
    .filter(file => repositoryFiles === null || repositoryFiles.has(file))
    .sort()

  const compiled = manifest.domains.map(domain => ({
    id: domain.id,
    label: domain.label,
    roots: domain.roots,
    includes: domain.includes.map(pattern => ({
      pattern,
      regExp: globToRegExp(pattern),
      hits: 0,
      planned: isPlannedScopeEntry(planned, 'include', domain.id, pattern),
    })),
    excludes: (domain.excludes ?? []).map(entry => ({
      pattern: entry.pattern,
      reason: entry.reason,
      regExp: globToRegExp(entry.pattern),
      hits: 0,
      planned: isPlannedScopeEntry(planned, 'exclude', domain.id, entry.pattern),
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
    planned: isPlannedScopeEntry(planned, 'out-of-language', '', entry.pattern),
  }))
  const nonSource = (manifest.nonSourceContent ?? []).map(entry => ({
    pattern: entry.pattern,
    reason: entry.reason,
    regExp: globToRegExp(entry.pattern),
    hits: 0,
    planned: isPlannedScopeEntry(planned, 'non-source', '', entry.pattern),
  }))
  const outOfLanguage = []
  const nonSourceFiles = []

  for (const file of candidates) {
    const owners = compiled.filter(domain => domain.roots.some(root => underRoot(file, root)))
    // Roots are exact prefixes: a root declared with a trailing slash (for
    // example "src/") does not prefix-match "src/a.ts". walkFiles still walks
    // it, so such a file has no owner and is skipped rather than crashing.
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

  const declaredPlanned = new Set()
  for (const domain of compiled) {
    for (const entry of domain.includes) {
      declaredPlanned.add(['include', domain.id, entry.pattern].join(':'))
      if (entry.hits === 0 && !entry.planned) problems.push({ kind: 'stale-include', domain: domain.id, pattern: entry.pattern })
    }
    for (const entry of domain.excludes) {
      declaredPlanned.add(['exclude', domain.id, entry.pattern].join(':'))
      if (entry.hits === 0 && !entry.planned) problems.push({ kind: 'stale-exclude', domain: domain.id, pattern: entry.pattern })
    }
  }
  for (const entry of language) {
    declaredPlanned.add(['out-of-language', '', entry.pattern].join(':'))
    if (entry.hits === 0 && !entry.planned) problems.push({ kind: 'stale-out-of-language', pattern: entry.pattern })
  }
  for (const entry of nonSource) {
    declaredPlanned.add(['non-source', '', entry.pattern].join(':'))
    if (entry.hits === 0 && !entry.planned) problems.push({ kind: 'stale-non-source', pattern: entry.pattern })
  }
  for (const declaration of manifest.plannedScopeDeclarations ?? []) {
    if (!PLANNED_SCOPE_KINDS.has(declaration.kind)) {
      problems.push({ kind: 'invalid-planned-declaration', declaration })
      continue
    }
    const key = [declaration.kind, declaration.domain ?? '', declaration.pattern].join(':')
    if (!declaredPlanned.has(key)) {
      problems.push({ kind: 'stale-planned-declaration', declarationKind: declaration.kind, pattern: declaration.pattern })
    }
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

/** Load the TypeScript module once, on first use. */
function loadTypeScript() {
  if (typescriptModule === undefined) {
    typescriptModule = createRequire(import.meta.url)('typescript')
  }
  return typescriptModule
}

/** Return the offset of the start of every line in one text. */
function lineStarts(text) {
  const starts = [0]
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1)
  }
  return starts
}

/** Return the 1-based line number of one character offset. */
function lineNumberAt(starts, offset) {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (starts[middle] <= offset) low = middle
    else high = middle - 1
  }
  return low + 1
}

/** Map a repository path extension to the TypeScript parser script kind. */
function scriptKindFor(file, ts) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (file.endsWith('.ts') || file.endsWith('.mts') || file.endsWith('.cts')) return ts.ScriptKind.TS
  return ts.ScriptKind.JS
}

/**
 * Collect source ranges whose content is string-like and cannot hold comments.
 *
 * The TypeScript parser decides where a string, template chunk, regular
 * expression or JSX text begins and ends, so a comment marker inside such a
 * literal is never mistaken for a comment. Template interpolations stay outside
 * the opaque ranges, which keeps comments inside them visible.
 * @param text - source text.
 * @param file - repository-relative path used to pick the parser script kind.
 * @returns sorted, disjoint [start, end) ranges.
 */
function opaqueSyntaxRanges(text, file) {
  const ts = loadTypeScript()
  const extension = file.slice(file.lastIndexOf('.'))
  const sourceFile = ts.createSourceFile('coverage-ignore-scan' + extension, text, ts.ScriptTarget.Latest, true, scriptKindFor(file, ts))
  const opaqueKinds = new Set([
    ts.SyntaxKind.StringLiteral,
    ts.SyntaxKind.NoSubstitutionTemplateLiteral,
    ts.SyntaxKind.RegularExpressionLiteral,
    ts.SyntaxKind.TemplateHead,
    ts.SyntaxKind.TemplateMiddle,
    ts.SyntaxKind.TemplateTail,
    ts.SyntaxKind.JsxText,
  ])
  const ranges = []
  const visit = node => {
    if (opaqueKinds.has(node.kind)) ranges.push([node.getStart(sourceFile), node.end])
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  ranges.sort((left, right) => left[0] - right[0])
  return ranges
}

/**
 * List the comment segments of one JavaScript or TypeScript source text.
 * @param text - source text.
 * @param file - repository-relative path used to pick the parser script kind.
 * @returns comment entries with their kind, start line and body text.
 */
function listComments(text, file) {
  const extension = file.match(/\.[^./]+$/)
  if (extension !== null && !SCANNABLE_SOURCE_EXTENSIONS.has(extension[0])) return []
  const ranges = opaqueSyntaxRanges(text, file)
  const starts = lineStarts(text)
  const comments = []
  let index = 0
  let rangeIndex = 0
  while (index < text.length) {
    while (rangeIndex < ranges.length && ranges[rangeIndex][1] <= index) rangeIndex += 1
    if (rangeIndex < ranges.length && ranges[rangeIndex][0] <= index) {
      index = ranges[rangeIndex][1]
      continue
    }
    const char = text[index]
    if (char === '/' && text[index + 1] === '/') {
      let end = text.indexOf('\n', index + 2)
      if (end === -1) end = text.length
      comments.push({ kind: 'line', line: lineNumberAt(starts, index), body: text.slice(index + 2, end) })
      index = end
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2)
      const stop = end === -1 ? text.length : end
      comments.push({ kind: 'block', line: lineNumberAt(starts, index), body: text.slice(index + 2, stop) })
      index = end === -1 ? text.length : end + 2
      continue
    }
    index += 1
  }
  return comments
}

/**
 * Normalize one comment line before directive matching.
 *
 * Block comments may decorate each line with a leading star; only that
 * decoration is removed so that ordinary prose keeps its own words.
 * @param line - one raw comment line.
 * @param kind - comment kind.
 * @returns the trimmed candidate directive text.
 */
function normalizeCommentLine(line, kind) {
  if (kind === 'block') return line.replace(/^\s*\*+/, '').trim()
  return line.trim()
}

/**
 * Find ignore directives inside one list of comments.
 * @param comments - comment segments.
 * @param file - repository-relative path recorded in findings.
 * @param patterns - directive phrases to match at the start of a comment line.
 * @returns findings in source order.
 */
function directivesInComments(comments, file, patterns) {
  const findings = []
  for (const comment of comments) {
    const lines = comment.body.split('\n')
    for (let offset = 0; offset < lines.length; offset += 1) {
      const text = normalizeCommentLine(lines[offset], comment.kind)
      const directive = patterns.find(pattern => text.startsWith(pattern))
      if (directive === undefined) continue
      findings.push({ file, line: comment.line + offset, directive, text })
    }
  }
  return findings
}

/**
 * Scan one source text for coverage-ignore directives that appear in comments.
 *
 * A directive is reported when the start of a comment line (after whitespace,
 * and after the decorative star of a block comment) begins with one of the
 * declared directive phrases. The same phrase inside a string, template,
 * regular expression or JSX text literal is not a comment and is not reported;
 * prose that mentions the phrase in the middle of a comment line is not
 * reported either.
 *
 * @param text - source text.
 * @param options - scan inputs.
 * @param options.file - repository-relative path recorded in findings.
 * @param options.directivePatterns - directive phrases that count.
 * @param options.approved - approved entries keyed by file plus directive.
 * @returns the unapproved findings and the approved entries that were observed.
 */
export function scanIgnoreDirectivesInText(text, {
  file = '<memory>',
  directivePatterns = DEFAULT_IGNORE_DIRECTIVE_PATTERNS,
  approved = [],
} = {}) {
  const comments = listComments(text, file)
  const findings = directivesInComments(comments, file, directivePatterns)
  const approvedKeys = new Set(approved.map(entry => entry.file + '#' + entry.directive))
  const unapproved = []
  const observedApproved = []
  for (const finding of findings) {
    if (approvedKeys.has(finding.file + '#' + finding.directive)) observedApproved.push(finding)
    else unapproved.push(finding)
  }
  return { unapproved, observedApproved }
}

/**
 * Scan files for coverage-ignore directives that appear in comments.
 *
 * This is the file-level entry point consumers such as the coverage check use;
 * it reads each file and delegates to scanIgnoreDirectivesInText. A missing file
 * is a hard error, never a silently skipped scan.
 *
 * @param files - repository-relative paths to scan.
 * @param manifest - parsed scope manifest holding the ignore directive policy.
 * @param repoRoot - repository root.
 * @returns the unapproved findings and the approved hits that were observed.
 */
export function scanIgnoreDirectives(files, manifest, repoRoot = REPO_ROOT) {
  const policy = manifest.ignoreDirectivePolicy ?? {}
  const directivePatterns = policy.directivePatterns ?? DEFAULT_IGNORE_DIRECTIVE_PATTERNS
  const approved = policy.approved ?? []
  const unapproved = []
  const observedApproved = []
  for (const file of files) {
    const text = readFileSync(join(repoRoot, file), 'utf8')
    const scan = scanIgnoreDirectivesInText(text, { file, directivePatterns, approved })
    unapproved.push(...scan.unapproved)
    observedApproved.push(...scan.observedApproved)
  }
  return { unapproved, observedApproved }
}

/** Whether one repository-relative path carries an audit executable extension. */
function isRepositoryExecutable(file, extensions = REPOSITORY_EXECUTABLE_EXTENSIONS) {
  return extensions.some(extension => file.endsWith(extension))
}

/** Whether one path segment list names a directory the audit never reads. */
function isAuditExcludedPath(file) {
  const segments = file.split('/')
  return segments.includes('.git') || segments.includes('node_modules')
}

/**
 * List the repository files the whole-repository audit classifies.
 *
 * The input is the union of Git-tracked files and untracked files that Git does
 * not ignore. Directory trees that are never repository content (.git,
 * node_modules) are removed defensively, and Git itself already excludes
 * gitignored artifacts, so generated or installed output can never enter the
 * audit through the filesystem. Tracked paths deleted in the working tree are
 * omitted until Git stages the deletion; they are not current repository content.
 *
 * @param options - listing inputs.
 * @param options.repoRoot - Git working-tree root.
 * @returns sorted repository-relative posix paths.
 */
export function listRepositoryFiles({ repoRoot = REPO_ROOT } = {}) {
  const runGit = args => execFileSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let tracked
  let untracked
  try {
    tracked = runGit(['ls-files', '-z'])
    untracked = runGit(['ls-files', '--others', '--exclude-standard', '-z'])
  } catch (error) {
    throw new Error('whole-repository audit requires a Git worktree at ' + repoRoot + ': ' + String(error))
  }
  const split = text => text.split('\u0000').filter(Boolean)
  const files = new Set()
  for (const file of [...split(tracked), ...split(untracked)]) {
    if (!isAuditExcludedPath(file) && existsSync(join(repoRoot, file))) files.add(file)
  }
  return [...files].sort()
}

/** Compile one audit category or exclusion entry. */
function compileAuditEntry(entry, excluded) {
  const plannedPatterns = new Set(entry.plannedPatterns ?? [])
  return {
    id: entry.id,
    label: entry.label,
    kind: entry.kind,
    reason: entry.reason,
    excluded,
    statisticalDomain: entry.statisticalDomain,
    patterns: (entry.patterns ?? []).map(pattern => ({
      pattern,
      regExp: globToRegExp(pattern),
      hits: 0,
      planned: plannedPatterns.has(pattern),
    })),
    files: [],
  }
}

/**
 * Verify that the audit categories and the declared statistical domains agree.
 *
 * A product or engineering file that is categorized but absent from its domain
 * would silently shrink the reported denominator, and a domain file that has no
 * category would bypass the audit. Both directions are hard problems.
 * @param options - verification inputs.
 * @param options.manifest - parsed manifest.
 * @param options.repoRoot - repository root.
 * @param options.entries - compiled audit entries.
 * @returns domain alignment problems.
 */
function verifyDomainAlignment({ manifest, repoRoot, entries, executable }) {
  const scope = resolveScope({ manifest, repoRoot })
  const problems = []
  const bucketKey = (domain, role) => domain + ':' + role
  const buckets = new Map()
  const addToBucket = (domain, role, file) => {
    const key = bucketKey(domain, role)
    if (!buckets.has(key)) buckets.set(key, new Set())
    buckets.get(key).add(file)
  }
  for (const entry of entries) {
    const domain = entry.statisticalDomain
    if (domain === undefined) continue
    for (const item of entry.files) {
      if (domain.role !== 'out-of-language' && !executable(item.file)) continue
      addToBucket(domain.domain, domain.role, item.file)
    }
  }
  const domainSets = new Map(scope.domains.map(domain => [domain.id, {
    included: new Set(domain.included),
    excluded: new Set(domain.excluded.map(entry => entry.file)),
  }]))
  const outOfLanguage = new Set(scope.outOfLanguage.map(entry => entry.file))
  const memberOf = (domain, role, file) => {
    if (role === 'out-of-language') return outOfLanguage.has(file)
    const sets = domainSets.get(domain)
    if (sets === undefined) return false
    return role === 'included' ? sets.included.has(file) : sets.excluded.has(file)
  }
  for (const entry of entries) {
    const domain = entry.statisticalDomain
    if (domain === undefined) continue
    for (const item of entry.files) {
      if (domain.role !== 'out-of-language' && !executable(item.file)) continue
      if (!memberOf(domain.domain, domain.role, item.file)) {
        problems.push({ kind: 'domain-gap', direction: 'not-in-domain', category: entry.id, domain: domain.domain, role: domain.role, file: item.file })
      }
    }
  }
  for (const domain of scope.domains) {
    const included = buckets.get(bucketKey(domain.id, 'included'))
    for (const file of domain.included) {
      if (!(included?.has(file) ?? false)) problems.push({ kind: 'domain-gap', direction: 'not-in-category', domain: domain.id, role: 'included', file })
    }
    const excluded = buckets.get(bucketKey(domain.id, 'excluded'))
    for (const entry of domain.excluded) {
      if (!(excluded?.has(entry.file) ?? false)) problems.push({ kind: 'domain-gap', direction: 'not-in-category', domain: domain.id, role: 'excluded', file: entry.file })
    }
  }
  const categorizedOutOfLanguage = new Set()
  for (const [key, files] of buckets) {
    if (!key.endsWith(':out-of-language')) continue
    for (const file of files) categorizedOutOfLanguage.add(file)
  }
  for (const file of outOfLanguage) {
    if (!categorizedOutOfLanguage.has(file)) problems.push({ kind: 'domain-gap', direction: 'not-in-category', role: 'out-of-language', file })
  }
  return problems
}

/**
 * Classify every executable file in the repository.
 *
 * Exclusions are matched first, then categories in declaration order; the
 * first match is the single category of that file. An executable file with no
 * matching category is a hard unclassified problem, and a file whose category
 * disagrees with its declared statistical domain is a domain gap problem.
 *
 * @param options - audit inputs.
 * @param options.manifest - parsed manifest holding the wholeRepositoryAudit block.
 * @param options.repoRoot - repository root.
 * @param options.files - file list to classify; defaults to listRepositoryFiles.
 * @param options.verifyDomains - compare categories with the declared statistical domains.
 * @returns the category report: categories, problems and counts.
 */
export function auditRepositoryScope({ manifest, repoRoot = REPO_ROOT, files, verifyDomains = true } = {}) {
  const config = manifest.wholeRepositoryAudit
  if (config === undefined) throw new Error('manifest has no wholeRepositoryAudit section')
  const classifiedFiles = files === undefined ? listRepositoryFiles({ repoRoot }) : [...new Set(files)].sort()
  const extensions = config.executableExtensions ?? REPOSITORY_EXECUTABLE_EXTENSIONS
  const executable = file => isRepositoryExecutable(file, extensions)
  const exclusions = (config.exclusions ?? []).map(entry => compileAuditEntry(entry, true))
  const categories = (config.categories ?? []).map(entry => compileAuditEntry(entry, false))
  const entries = [...exclusions, ...categories]
  for (const entry of entries) {
    if (entry.kind !== 'executable' && entry.kind !== 'data' && entry.kind !== 'both') {
      throw new Error('invalid audit category kind for ' + entry.id + ': ' + entry.kind)
    }
  }
  const problems = []
  for (const file of classifiedFiles) {
    const isFileExecutable = executable(file)
    const eligible = entries.filter(entry => (isFileExecutable ? entry.kind !== 'data' : entry.kind !== 'executable'))
    let matched
    for (const entry of eligible) {
      const pattern = entry.patterns.find(candidate => candidate.regExp.test(file))
      if (pattern !== undefined) {
        matched = { entry, pattern }
        break
      }
    }
    if (matched === undefined) {
      problems.push(isFileExecutable ? { kind: 'unclassified', file, executable: true } : { kind: 'unclassified-content', file })
      continue
    }
    matched.pattern.hits += 1
    matched.entry.files.push({ file, pattern: matched.pattern.pattern })
  }
  for (const entry of entries) {
    for (const pattern of entry.patterns) {
      if (pattern.hits === 0 && !pattern.planned) problems.push({ kind: 'stale-pattern', category: entry.id, pattern: pattern.pattern })
    }
  }
  if (verifyDomains && Array.isArray(manifest.domains) && manifest.domains.length > 0) {
    problems.push(...verifyDomainAlignment({ manifest, repoRoot, entries, executable }))
  }
  const executableFiles = classifiedFiles.filter(executable).length
  const unclassifiedFiles = problems.filter(problem => problem.kind === 'unclassified' || problem.kind === 'unclassified-content').length
  const allPatterns = entries.flatMap(entry => entry.patterns)
  return {
    categories: entries.map(entry => ({
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      excluded: entry.excluded,
      reason: entry.reason,
      statisticalDomain: entry.statisticalDomain,
      patterns: entry.patterns.map(pattern => ({ pattern: pattern.pattern, planned: pattern.planned, hits: pattern.hits })),
      files: entry.files,
      fileCount: entry.files.length,
    })),
    problems,
    counts: {
      totalFiles: classifiedFiles.length,
      executableFiles,
      nonExecutableFiles: classifiedFiles.length - executableFiles,
      classifiedFiles: classifiedFiles.length - unclassifiedFiles,
      excludedFiles: exclusions.reduce((total, entry) => total + entry.files.length, 0),
      unclassifiedFiles,
      plannedPatterns: allPatterns.filter(pattern => pattern.planned).length,
      pendingPlannedPatterns: allPatterns.filter(pattern => pattern.planned && pattern.hits === 0).length,
      byCategory: Object.fromEntries(entries.map(entry => [entry.id, entry.files.length])),
    },
  }
}

/**
 * Render the whole-repository audit and the declared-domain scope problems.
 * @param report - audit report from auditRepositoryScope.
 * @param scopeProblems - problems from resolveScope.
 * @returns the printable lines.
 */
export function renderAuditReport(report, scopeProblems = []) {
  const lines = [
    'whole-repository executable-file audit',
    '  files: ' + report.counts.totalFiles + ' (executable ' + report.counts.executableFiles + ', non-executable ' + report.counts.nonExecutableFiles + ')',
    '  classified: ' + report.counts.classifiedFiles + ', excluded: ' + report.counts.excludedFiles + ', unclassified: ' + report.counts.unclassifiedFiles,
    '  planned patterns pending: ' + report.counts.pendingPlannedPatterns + ' of ' + report.counts.plannedPatterns,
  ]
  for (const category of report.categories) {
    const suffix = category.excluded ? ' [excluded: ' + (category.reason ?? 'no reason') + ']' : ''
    lines.push('  ' + category.id + ': ' + category.fileCount + ' files' + suffix)
  }
  lines.push('  domain scope problems: ' + scopeProblems.length)
  for (const problem of scopeProblems) lines.push('    ' + JSON.stringify(problem))
  lines.push('  audit problems: ' + report.problems.length)
  for (const problem of report.problems) lines.push('    ' + JSON.stringify(problem))
  return lines
}

/** Run the command-line audit. */
export function main(argv = process.argv.slice(2), { manifest = loadManifest(), repoRoot = REPO_ROOT } = {}) {
  const unknown = argv.filter(argument => argument !== '--json' && argument !== '--audit')
  if (unknown.length > 0) {
    console.error('unknown argument: ' + unknown.join(' '))
    process.exitCode = 2
    return
  }
  const report = auditRepositoryScope({ manifest, repoRoot })
  const scope = resolveScope({ manifest, repoRoot })
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ audit: report, scopeProblems: scope.problems }, null, 2))
  } else {
    for (const line of renderAuditReport(report, scope.problems)) console.log(line)
    if (report.problems.length === 0 && scope.problems.length === 0) console.log('scope audit: OK')
  }
  process.exitCode = report.problems.length === 0 && scope.problems.length === 0 ? 0 : 2
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main()
