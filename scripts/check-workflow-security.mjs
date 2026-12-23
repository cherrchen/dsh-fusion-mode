#!/usr/bin/env node
/**
 * check-workflow-security.mjs — the static GitHub Actions supply-chain
 * policy checker (M8F-RDR-07). The workflow yaml files are the thinnest
 * shells of the release pipeline; this checker is the guardrail that keeps
 * them thin and pinned. It fails on:
 *
 *   1. external actions not pinned to a full 40-character commit SHA;
 *   2. pinned actions missing the trailing `# vX.Y.Z` readability comment
 *      (Dependabot maintains both sides of the pair);
 *   3. mutable references of any kind — branch names, major-only tags,
 *      `latest`-style floating refs;
 *   4. the `pull_request_target` trigger in any YAML shape, which runs
 *      attacker-controlled code with repository privileges;
 *   5. missing or over-broad permissions — the workflow default must be
 *      read-only, and write grants belong only to release.yml's publish job;
 *   6. local reusable-workflow references that do not resolve inside the
 *      repository;
 *   7. `uses` statements that the raw line scanner and the YAML syntax tree
 *      cannot pair, so flow-style or quoted forms cannot hide a pin;
 *   8. jobs without a positive numeric `timeout-minutes`;
 *   9. release-topology rules (M8F-RDR-01/07) on `release.yml`: tag-only
 *      triggers, a fail-fast guard job, the guard/verify/candidate/publish
 *      dependency chain, OIDC job action/command allowlists, no dependency
 *      cache anywhere, the pinned ubuntu-24.04 image, and per-ref concurrency
 *      that never cancels a publish mid-flight.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHA_PATTERN = /^[0-9a-f]{40}$/
const USES_LINE_PREFIX = /^\s*(?:-\s*)?uses\s*:(.*)$/
const RAW_USES_LINE = /^\s*(?:-\s*)?uses\s*:/
const DOUBLE_QUOTED = /^"((?:[^"\\]|\\.)*)"(.*)$/
const SINGLE_QUOTED = /^'((?:[^']|'')*)'(.*)$/
const PLAIN_VALUE = /^([^\s#]\S*)(.*)$/
const TRAILING_COMMENT = /^\s*(?:#(.*))?$/
const VERSION_COMMENT_PATTERN = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

/** The permission levels GitHub defines, ordered so write grants are visible. */
const WRITE_LEVELS = new Set(['write', 'admin'])
const ALLOWED_PUBLISH_WRITES = new Set(['contents', 'id-token'])
const ALLOWED_OIDC_ACTIONS = new Set([
  'actions/checkout',
  'actions/setup-node',
  'actions/download-artifact',
  'actions/upload-artifact',
])
const RELEASE_PUBLISH_SCRIPT = 'scripts/release-publish.mjs'
const NON_ZERO_EXIT_PATTERN = /\bexit\s+[1-9]\d*\b/
const FORBIDDEN_COMMAND_PATTERN = /(?<![A-Za-z0-9_.-])(?:pnpm|npm|yarn|bun|npx|corepack|node-gyp|make|cmake|tsc|vite|vitest|tsdown|esbuild|webpack|rollup|python3?|pip3?|cargo|go|mvn|gradle|curl|wget)(?![A-Za-z0-9_.-])/
const NODE_COMMAND_PATTERN = /(?<![A-Za-z0-9_.-])node(?![A-Za-z0-9_.-])/g

/** True for a YAML mapping value (an object but neither null nor an array). */
function isMapping(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Decode the scalar and optional trailing comment of one `uses:` line. */
function parseUsesValue(rest) {
  const trimmed = rest.trim()
  if (trimmed === '') return null
  let value
  let remainder
  if (trimmed.startsWith('"')) {
    const match = DOUBLE_QUOTED.exec(trimmed)
    if (match === null) return null
    value = match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    remainder = match[2]
  } else if (trimmed.startsWith("'")) {
    const match = SINGLE_QUOTED.exec(trimmed)
    if (match === null) return null
    value = match[1].replace(/''/g, "'")
    remainder = match[2]
  } else {
    const match = PLAIN_VALUE.exec(trimmed)
    if (match === null) return null
    value = match[1]
    remainder = match[2]
  }
  const commentMatch = TRAILING_COMMENT.exec(remainder)
  if (commentMatch === null) return null
  const comment = commentMatch[1] === undefined ? undefined : commentMatch[1].trim()
  if (value === '') return null
  return { value, comment }
}

/**
 * Parse one `uses:` line into its reference shape, or null when the line
 * does not carry a uses statement. Line-oriented scanning is deliberate:
 * the trailing version comment never survives yaml parsing, so the policy
 * pair (SHA, comment) is checked on the raw text the author wrote.
 */
export function parseUsesLine(line) {
  const prefix = USES_LINE_PREFIX.exec(line)
  if (prefix === null) return null
  const parsed = parseUsesValue(prefix[1])
  if (parsed === null) return null
  const { value: reference, comment } = parsed
  if (reference.startsWith('./')) return { kind: 'local', reference, comment }
  const at = reference.lastIndexOf('@')
  if (at === -1) return { kind: 'unpinned', reference, comment }
  return { kind: 'external', reference, comment, path: reference.slice(0, at), ref: reference.slice(at + 1) }
}

/** Tolerant raw-line scan of every `uses:` statement in one workflow source. */
export function scanUsesLines(source) {
  const entries = []
  const unparseable = []
  const lines = source.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!RAW_USES_LINE.test(line)) continue
    const parsed = parseUsesLine(line)
    if (parsed === null) {
      unparseable.push(index + 1)
      continue
    }
    entries.push({ ...parsed, line: index + 1 })
  }
  return { entries, unparseable }
}

/** Every parseable uses statement of one workflow source, with its line number. */
export function usesEntries(source) {
  return scanUsesLines(source).entries
}

/** Every `uses` string the YAML syntax tree carries for jobs and their steps. */
export function astUses(document) {
  const references = []
  const jobs = document?.jobs
  if (!isMapping(jobs)) return references
  for (const job of Object.values(jobs)) {
    if (!isMapping(job)) continue
    if (typeof job.uses === 'string') references.push(job.uses)
    if (!Array.isArray(job.steps)) continue
    for (const step of job.steps) {
      if (isMapping(step) && typeof step.uses === 'string') references.push(step.uses)
    }
  }
  return references
}

/** Fail closed when the AST and raw-line views of `uses` do not pair up. */
export function usesCoverageViolations(astReferences, scan, file) {
  const violations = []
  for (const line of scan.unparseable) {
    violations.push(`${file}:${String(line)}: uses statement cannot be parsed — write it as a plain uses: scalar line with an optional single version comment so the pinning policy can verify it`)
  }
  const unmatched = [...scan.entries]
  for (const reference of astReferences) {
    const index = unmatched.findIndex(entry => entry.reference === reference)
    if (index === -1) {
      violations.push(`${file}: parsed uses '${reference}' has no matching raw uses line — flow-style or nested forms must be written as plain uses: lines so the pinning policy can verify them`)
      continue
    }
    unmatched.splice(index, 1)
  }
  for (const entry of unmatched) {
    violations.push(`${file}:${String(entry.line)}: raw uses line for '${entry.reference}' does not correspond to a parsed workflow uses entry`)
  }
  return violations
}

/** The pinning and comment rules applied to one uses entry. */
export function pinViolations(entry, file) {
  const violations = []
  const where = `${file}:${String(entry.line)}`
  if (entry.kind === 'unpinned') {
    violations.push(`${where}: ${entry.reference} carries no @ref at all — external actions must pin a full commit SHA`)
    return violations
  }
  if (entry.kind === 'local') return violations
  if (!SHA_PATTERN.test(entry.ref)) {
    violations.push(`${where}: ${entry.reference} is a mutable reference — external actions must pin a full 40-character commit SHA`)
    return violations
  }
  if (entry.comment === undefined || !VERSION_COMMENT_PATTERN.test(entry.comment)) {
    violations.push(`${where}: ${entry.reference} is SHA-pinned but lacks the trailing '# vX.Y.Z' readability comment`)
  }
  return violations
}

/** Job-level permission rules, including the publish job's narrow exception. */
function jobPermissionViolations(document, file) {
  const violations = []
  const jobs = document?.jobs
  if (!isMapping(jobs)) return violations
  const releaseWorkflow = file.endsWith('release.yml')
  for (const [name, job] of Object.entries(jobs)) {
    if (!isMapping(job)) continue
    const permissions = job.permissions
    if (permissions === undefined) continue
    if (typeof permissions === 'string') {
      if (permissions === 'read-all') continue
      if (permissions === 'write-all') {
        violations.push(`${file}: job ${name} permissions is write-all — only the release publish job may request write grants`)
      } else {
        violations.push(`${file}: job ${name} permissions '${permissions}' is not allowed — use read-all or an explicit read-only mapping`)
      }
      continue
    }
    if (!isMapping(permissions)) {
      violations.push(`${file}: job ${name} permissions has an unreadable shape`)
      continue
    }
    const allowedPublish = releaseWorkflow && name === 'publish'
    for (const [scope, level] of Object.entries(permissions)) {
      if (!WRITE_LEVELS.has(level)) continue
      if (allowedPublish && ALLOWED_PUBLISH_WRITES.has(scope)) continue
      violations.push(`${file}: job ${name} grants ${scope}: ${level} — write grants are limited to release.yml's publish job contents+id-token`)
    }
  }
  return violations
}

/**
 * The permission rules of one parsed workflow document. The workflow-level
 * default is the blast radius of every job that forgets to say otherwise,
 * so it must exist and must be read-only; write grants are job-scoped and
 * only release.yml's publish job may request them.
 */
export function permissionViolations(document, file) {
  const violations = []
  const permissions = document?.permissions
  if (permissions === undefined) {
    violations.push(`${file}: no top-level permissions block — the implicit default is write-all on permissive repositories`)
  } else if (typeof permissions === 'string') {
    if (permissions !== 'read-all') {
      violations.push(
        permissions === 'write-all'
          ? `${file}: top-level permissions is write-all`
          : `${file}: top-level permissions '${permissions}' is not allowed — only read-all or an explicit read-only mapping is permitted`,
      )
    }
  } else if (!isMapping(permissions)) {
    violations.push(`${file}: top-level permissions has an unreadable shape`)
  } else {
    for (const [scope, level] of Object.entries(permissions)) {
      if (WRITE_LEVELS.has(level)) {
        violations.push(`${file}: top-level permissions grants ${scope}: ${level} — write grants belong to the individual jobs that need them`)
      }
    }
  }
  violations.push(...jobPermissionViolations(document, file))
  return violations
}

/** Normalize every accepted shape of the workflow `on` key to trigger names. */
function triggerNames(triggers) {
  if (typeof triggers === 'string') return [triggers]
  if (Array.isArray(triggers)) return triggers
  if (isMapping(triggers)) return Object.keys(triggers)
  return []
}

/** The trigger rules of one parsed workflow document. */
export function triggerViolations(document, file) {
  const names = triggerNames(document?.on)
  if (!names.includes('pull_request_target')) return []
  return [`${file}: pull_request_target runs attacker-controlled code with repository privileges and is never justified here`]
}

/** Every job in every workflow must declare a positive numeric timeout. */
export function timeoutViolations(document, file) {
  const violations = []
  const jobs = document?.jobs
  if (!isMapping(jobs)) return violations
  for (const [name, job] of Object.entries(jobs)) {
    // Reusable-workflow call jobs (`uses:`) may not declare timeout-minutes:
    // GitHub rejects the combination, so only ordinary runnable jobs are checked.
    if (isMapping(job) && typeof job.uses === 'string') continue
    const timeout = isMapping(job) ? job['timeout-minutes'] : undefined
    if (typeof timeout !== 'number' || timeout <= 0) {
      violations.push(`${file}: job ${name} must declare a numeric timeout-minutes greater than 0`)
    }
  }
  return violations
}

/** The local reusable-workflow reference must resolve inside the repository. */
export function localReferenceViolations(entries, file, root = REPO_ROOT) {
  const violations = []
  for (const entry of entries) {
    if (entry.kind !== 'local') continue
    const target = join(root, entry.reference.slice(2))
    if (!existsSync(target)) {
      violations.push(`${file}:${String(entry.line)}: local reusable workflow ${entry.reference} does not resolve inside the repository`)
    }
  }
  return violations
}

/** Release workflows may ONLY trigger on push tags `v*` and dispatch. */
function releaseTriggerViolations(document, file) {
  const triggers = document?.on
  if (!isMapping(triggers)) {
    return [`${file}: release workflow must be triggered only by push tags v* and workflow_dispatch — got an unreadable on shape`]
  }
  const violations = []
  for (const name of Object.keys(triggers)) {
    if (name !== 'push' && name !== 'workflow_dispatch') {
      violations.push(`${file}: release workflow must not declare the ${name} trigger — only push tags v* and workflow_dispatch are allowed`)
    }
  }
  if (!('workflow_dispatch' in triggers)) {
    violations.push(`${file}: release workflow must declare workflow_dispatch as a recovery channel`)
  }
  const push = triggers.push
  if (!isMapping(push)) {
    violations.push(`${file}: release workflow push trigger must define tags: ['v*'] only`)
    return violations
  }
  for (const key of Object.keys(push)) {
    if (key !== 'tags') {
      violations.push(`${file}: release workflow push trigger must not declare ${key} — only tags: ['v*'] is allowed`)
    }
  }
  const tags = push.tags
  if (!Array.isArray(tags) || tags.length !== 1 || tags[0] !== 'v*') {
    violations.push(`${file}: release workflow push trigger must declare exactly tags: ['v*']`)
  }
  return violations
}

/** The guard job must reject every ref that is not a `refs/tags/v*` tag. */
function guardChecksTagRef(job) {
  if (!Array.isArray(job.steps)) return false
  for (const step of job.steps) {
    if (!isMapping(step)) continue
    if (typeof step.run !== 'string') continue
    const run = step.run
    if (run.includes('GITHUB_REF') && run.includes('refs/tags/v*') && NON_ZERO_EXIT_PATTERN.test(run)) {
      return true
    }
  }
  return false
}

/** True when a job's `needs` (string or list) names the expected upstream job. */
function needsIncludes(job, expected) {
  if (!isMapping(job)) return false
  const needs = job.needs
  if (Array.isArray(needs)) return needs.includes(expected)
  return needs === expected
}

/** Guard existence, its ref check, and the guard→verify→candidate→publish chain. */
function releaseChainViolations(jobMap, file) {
  const violations = []
  const guard = jobMap.guard
  if (!isMapping(guard)) {
    violations.push(`${file}: release workflow must define a guard job that rejects non-tag refs before the pipeline starts`)
  } else if (!guardChecksTagRef(guard)) {
    violations.push(`${file}: release guard job must check GITHUB_REF against refs/tags/v* and exit non-zero otherwise`)
  }
  for (const [name, dependency] of [['verify', 'guard'], ['candidate', 'verify'], ['publish', 'candidate']]) {
    if (!needsIncludes(jobMap[name], dependency)) {
      violations.push(`${file}: release job ${name} must declare needs: ${dependency}`)
    }
  }
  return violations
}

/** An OIDC-trusted job may only use the allowlisted, SHA-pinned actions. */
export function oidcUsesViolations(uses, file, jobName) {
  const at = uses.lastIndexOf('@')
  const action = at === -1 ? uses : uses.slice(0, at)
  const ref = at === -1 ? '' : uses.slice(at + 1)
  if (!ALLOWED_OIDC_ACTIONS.has(action)) {
    return [`${file}: OIDC job ${jobName} uses forbidden action ${uses} — only actions/checkout, actions/setup-node, actions/download-artifact and actions/upload-artifact are allowed (pnpm/action-setup is forbidden)`]
  }
  if (!SHA_PATTERN.test(ref)) {
    return [`${file}: OIDC job ${jobName} action ${uses} must be pinned to a full 40-character commit SHA`]
  }
  return []
}

/** Remove shell comment text while preserving quoted `#` characters. */
function stripShellComments(run) {
  let result = ''
  let quote = ''
  let escaped = false
  let inComment = false
  for (const char of run) {
    if (inComment) {
      if (char === '\n') {
        inComment = false
        result += char
      }
      continue
    }
    if (escaped) {
      result += char
      escaped = false
      continue
    }
    if (quote === "'") {
      result += char
      if (char === "'") quote = ''
      continue
    }
    if (quote === '"') {
      result += char
      if (char === '\\') escaped = true
      else if (char === '"') quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      result += char
      continue
    }
    if (char === '#' && (result.length === 0 || /\s/.test(result[result.length - 1]))) {
      inComment = true
      continue
    }
    result += char
  }
  return result
}

/** An OIDC-trusted job may not rebuild, install, pack or fetch the artifact. */
export function oidcRunViolations(run, file, jobName) {
  const violations = []
  const commands = stripShellComments(run)
  const forbidden = FORBIDDEN_COMMAND_PATTERN.exec(commands)
  if (forbidden !== null) {
    violations.push(`${file}: OIDC job ${jobName} runs forbidden command '${forbidden[0]}' — the publish job must never install, build, pack or fetch the artifact`)
  }
  for (const match of commands.matchAll(NODE_COMMAND_PATTERN)) {
    const after = commands.slice(match.index + match[0].length)
    const segment = after.split(/[\n;|&)]/, 1)[0]
    const token = segment.trim().split(/\s+/, 1)[0]
    const target = token.replace(/^['"]|['"]$/g, '')
    if (target !== RELEASE_PUBLISH_SCRIPT) {
      violations.push(`${file}: OIDC job ${jobName} invokes node with '${token || '(missing script)'}' — only node ${RELEASE_PUBLISH_SCRIPT} is allowed`)
    }
  }
  return violations
}

/** Only an absent, false or empty setup-node cache counts as disabled. */
function dependencyCacheEnabled(cacheInput) {
  if (cacheInput === undefined) return false
  if (cacheInput === false) return false
  if (cacheInput === '') return false
  return true
}

/**
 * The release-topology rules, applied only to `release.yml`. They are the
 * static shadow of the pipeline contract: the job that holds the OIDC
 * publishing identity must be incapable of rebuilding the artifact, because
 * the entire supply-chain design is that exactly one artifact exists and the
 * publish job merely composes it.
 */
export function releaseTopologyViolations(document, file) {
  if (!file.endsWith('release.yml')) return []
  const violations = []
  const jobMap = isMapping(document?.jobs) ? document.jobs : {}
  violations.push(...releaseTriggerViolations(document, file))

  const concurrency = document?.concurrency
  if (concurrency?.['cancel-in-progress'] !== false) {
    violations.push(`${file}: release concurrency must set cancel-in-progress: false — a publish killed mid-flight is the exact disaster the recovery design exists to avoid creating on purpose`)
  }
  violations.push(...releaseChainViolations(jobMap, file))

  for (const [name, job] of Object.entries(jobMap)) {
    if (!isMapping(job)) continue
    if (name !== 'verify' && job['runs-on'] !== 'ubuntu-24.04') {
      violations.push(`${file}: job ${name} must run on the pinned ubuntu-24.04 image, not ${String(job['runs-on'])}`)
    }
    const rawPermissions = job.permissions
    const permissionMap = isMapping(rawPermissions) ? rawPermissions : {}
    const trusted = rawPermissions === 'write-all' || permissionMap['id-token'] === 'write'
    if (trusted) {
      if (typeof job.uses === 'string') {
        violations.push(...oidcUsesViolations(job.uses, file, name))
      }
      const extraScopes = Object.keys(permissionMap).filter(scope => scope !== 'contents' && scope !== 'id-token')
      if (rawPermissions === 'write-all') {
        violations.push(`${file}: OIDC job ${name} grants write-all — the publishing identity must be limited to contents and id-token`)
      } else if (extraScopes.length > 0) {
        violations.push(`${file}: OIDC job ${name} grants ${extraScopes.join(', ')} beyond contents+id-token — the publishing identity must be minimal`)
      }
    }
    const steps = Array.isArray(job.steps) ? job.steps : []
    for (const step of steps) {
      if (!isMapping(step)) continue
      const uses = typeof step.uses === 'string' ? step.uses : ''
      const cacheInput = step.with?.cache
      if (uses.startsWith('actions/setup-node@') && dependencyCacheEnabled(cacheInput)) {
        violations.push(`${file}: job ${name} enables the setup-node dependency cache — the release supply chain must never owe its bytes to cache correctness`)
      }
      if (trusted && uses !== '') {
        violations.push(...oidcUsesViolations(uses, file, name))
      }
      const run = typeof step.run === 'string' ? step.run : ''
      if (trusted && run !== '') {
        violations.push(...oidcRunViolations(run, file, name))
      }
    }
  }
  return violations
}

/** Analyze one workflow source text end to end. */
export function analyzeWorkflow(source, file, root = REPO_ROOT) {
  const scan = scanUsesLines(source)
  const violations = scan.entries.flatMap(entry => pinViolations(entry, file))
  violations.push(...localReferenceViolations(scan.entries, file, root))
  let document
  try {
    document = parse(source)
  } catch (error) {
    violations.push(`${file}: yaml does not parse: ${String(error)}`)
    violations.push(...usesCoverageViolations([], scan, file))
    return violations
  }
  violations.push(...usesCoverageViolations(astUses(document), scan, file))
  violations.push(...permissionViolations(document, file))
  violations.push(...triggerViolations(document, file))
  violations.push(...timeoutViolations(document, file))
  violations.push(...releaseTopologyViolations(document, file))
  return violations
}

/** Analyze every workflow file of one directory. */
export function analyzeWorkflowDirectory(directory = join(REPO_ROOT, '.github', 'workflows'), root = REPO_ROOT) {
  const violations = []
  const files = readdirSync(directory).filter(name => name.endsWith('.yml') || name.endsWith('.yaml')).sort()
  for (const name of files) {
    const path = join(directory, name)
    violations.push(...analyzeWorkflow(readFileSync(path, 'utf8'), `.github/workflows/${name}`, root))
  }
  return violations
}

export function main(directory) {
  const violations = analyzeWorkflowDirectory(directory)
  if (violations.length > 0) {
    for (const violation of violations) console.error(`[workflow-security] ${violation}`)
    console.error(`[workflow-security] ${violations.length} violation(s)`)
    return 1
  }
  console.log('[workflow-security] all workflows satisfy the pinning, permissions, trigger, timeout and release-topology policies')
  return 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2])
}
