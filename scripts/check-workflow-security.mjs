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
 *   4. the `pull_request_target` trigger, which runs attacker-controlled
 *      code with repository privileges;
 *   5. missing or over-broad top-level permissions — the workflow default
 *      must be read-only, write grants belong to individual jobs;
 *   6. local reusable-workflow references that do not resolve inside the
 *      repository.
 *
 *   7. release-topology rules (M8F-RDR-01/07) on `release.yml`: the OIDC
 *      publish job must never install, build or pack — it composes the
 *      already-verified artifact; dependency caches are forbidden in the
 *      release supply chain; candidate and publish run on the pinned
 *      ubuntu-24.04 image; release concurrency is per-ref and never
 *      cancels a publish mid-flight.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHA_PATTERN = /^[0-9a-f]{40}$/
const USES_PATTERN = /^\s*-?\s*uses:\s*(\S+)\s*(?:#\s*(\S+))?\s*$/
const VERSION_COMMENT_PATTERN = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

/** The permission levels GitHub defines, ordered so write grants are visible. */
const WRITE_LEVELS = new Set(['write', 'admin'])

/**
 * Parse one `uses:` line into its reference shape, or null when the line
 * does not carry a uses statement. Line-oriented scanning is deliberate:
 * the trailing version comment never survives yaml parsing, so the policy
 * pair (SHA, comment) is checked on the raw text the author wrote.
 */
export function parseUsesLine(line) {
  const match = USES_PATTERN.exec(line)
  if (match === null) return null
  const [, reference, comment] = match
  if (reference.startsWith('./')) return { kind: 'local', reference, comment }
  const at = reference.lastIndexOf('@')
  if (at === -1) return { kind: 'unpinned', reference, comment }
  return { kind: 'external', reference, comment, path: reference.slice(0, at), ref: reference.slice(at + 1) }
}

/** Every uses statement of one workflow source, with its line number. */
export function usesEntries(source) {
  const entries = []
  const lines = source.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const parsed = parseUsesLine(lines[index])
    if (parsed !== null) entries.push({ ...parsed, line: index + 1 })
  }
  return entries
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

/**
 * The permission rules of one parsed workflow document. The workflow-level
 * default is the blast radius of every job that forgets to say otherwise,
 * so it must exist and must not itself grant write access; write grants
 * are job-scoped by design.
 */
export function permissionViolations(document, file) {
  const violations = []
  const permissions = document?.permissions
  if (permissions === undefined) {
    violations.push(`${file}: no top-level permissions block — the implicit default is write-all on permissive repositories`)
    return violations
  }
  if (typeof permissions === 'string') {
    if (permissions === 'write-all') violations.push(`${file}: top-level permissions is write-all`)
    return violations
  }
  if (typeof permissions !== 'object' || permissions === null) {
    violations.push(`${file}: top-level permissions has an unreadable shape`)
    return violations
  }
  for (const [scope, level] of Object.entries(permissions)) {
    if (WRITE_LEVELS.has(level)) {
      violations.push(`${file}: top-level permissions grants ${scope}: ${level} — write grants belong to the individual jobs that need them`)
    }
  }
  return violations
}

/** The trigger rules of one parsed workflow document. */
export function triggerViolations(document, file) {
  const triggers = document?.on
  if (typeof triggers !== 'object' || triggers === null) return []
  if ('pull_request_target' in triggers) {
    return [`${file}: pull_request_target runs attacker-controlled code with repository privileges and is never justified here`]
  }
  return []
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

/** The commands an OIDC-trusted job must never run: anything that rebuilds. */
const REBUILD_PATTERN = /\bpnpm\s+(install|build|pack)\b|\bnpm\s+(install|ci|pack)\b|\byarn\s+(install|build|pack)\b/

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
  const jobs = document?.jobs ?? {}

  const concurrency = document?.concurrency
  if (concurrency?.['cancel-in-progress'] !== false) {
    violations.push(`${file}: release concurrency must set cancel-in-progress: false — a publish killed mid-flight is the exact disaster the recovery design exists to avoid creating on purpose`)
  }

  for (const [name, job] of Object.entries(jobs)) {
    if (typeof job !== 'object' || job === null) continue
    if (name !== 'verify' && job['runs-on'] !== 'ubuntu-24.04') {
      violations.push(`${file}: job ${name} must run on the pinned ubuntu-24.04 image, not ${String(job['runs-on'])}`)
    }
    const permissions = job.permissions ?? {}
    const trusted = permissions['id-token'] === 'write'
    for (const step of job.steps ?? []) {
      if (typeof step !== 'object' || step === null) continue
      const uses = typeof step.uses === 'string' ? step.uses : ''
      const cacheInput = step.with?.cache
      if (uses.startsWith('actions/setup-node@') && cacheInput !== undefined && cacheInput !== '' && cacheInput !== false) {
        violations.push(`${file}: job ${name} enables the setup-node dependency cache — the release supply chain must never owe its bytes to cache correctness`)
      }
      if (!trusted) continue
      if (uses.startsWith('pnpm/action-setup@')) {
        violations.push(`${file}: OIDC job ${name} installs pnpm — the publish job composes the verified artifact, it never rebuilds`)
      }
      const run = typeof step.run === 'string' ? step.run : ''
      if (REBUILD_PATTERN.test(run)) {
        violations.push(`${file}: OIDC job ${name} runs an install/build/pack command — the publish job must never rebuild the artifact`)
      }
    }
    if (trusted) {
      const extra = Object.keys(permissions).filter(scope => !['contents', 'id-token'].includes(scope))
      if (extra.length > 0) {
        violations.push(`${file}: OIDC job ${name} grants ${extra.join(', ')} beyond contents+id-token — the publishing identity must be minimal`)
      }
    }
  }
  return violations
}

/** Analyze one workflow source text end to end. */
export function analyzeWorkflow(source, file, root = REPO_ROOT) {
  const entries = usesEntries(source)
  const violations = entries.flatMap(entry => pinViolations(entry, file))
  violations.push(...localReferenceViolations(entries, file, root))
  let document
  try {
    document = parse(source)
  } catch (error) {
    violations.push(`${file}: yaml does not parse: ${String(error)}`)
    return violations
  }
  violations.push(...permissionViolations(document, file))
  violations.push(...triggerViolations(document, file))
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
  console.log('[workflow-security] all workflows satisfy the pinning, permissions, trigger and release-topology policies')
  return 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2])
}
