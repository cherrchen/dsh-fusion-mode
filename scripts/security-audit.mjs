/**
 * security-audit — the tiered vulnerability audit gate (M8F-RDR-08).
 *
 * One `pnpm audit` inventory, three honest scopes:
 *   shipped   — the runtime closure npm installs with the plugin. moderate
 *               and above is a hard release gate; the answer to a shipped
 *               vulnerability is a fix, never an exception.
 *   peer-host — the DSH host/peer interface tree. critical/high require a
 *               maintainer-accepted exception with a live expiry, because
 *               only the upstream can fix them; moderate and below report.
 *   dev-test  — development and test-only chains. They never block a
 *               release, but they are reported in full so the weekly audit
 *               workflow can surface them.
 *
 * The exception registry (`security/audit-exceptions.json`) is strict:
 * every entry must name a live advisory in the right scope and carry a
 * reason, an owner and an unexpired expiry — a stale or orphaned exception
 * fails the gate just like a missing one.
 *
 * @module scripts/security-audit
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRepositoryFacts, peerContracts, shippedClosure } from './release-closure.mjs'

export const SCHEMA_VERSION = 1
export const TIERS = ['shipped', 'peer-host', 'dev-test']
const SEVERITY_ORDER = ['critical', 'high', 'moderate', 'low', 'info']
const USAGE = 'Usage: node scripts/security-audit.mjs [--input <file>] [--json <file>] [--today <YYYY-MM-DD>] [--exceptions <file>]'

/** The audit chains of one advisory as plain package-name segment lists. */
export function advisoryChains(advisory) {
  const chains = []
  for (const finding of advisory.findings ?? []) {
    for (const path of finding.paths ?? []) {
      chains.push(String(path).split('>').map(segment => segment.trim()).filter(segment => segment !== '' && segment !== '.'))
    }
  }
  return chains
}

/**
 * Classify one advisory into exactly one tier. Shipped membership wins over
 * everything: a package the plugin itself installs is the plugin's own risk
 * even when the host tree carries the same code.
 */
export function classifyAdvisory(advisory, context) {
  const module = String(advisory.module_name)
  if (context.shippedNames.has(module)) return 'shipped'
  if (context.peerNames.has(module)) return 'peer-host'
  const chains = advisoryChains(advisory)
  for (const chain of chains) {
    if (chain.some(segment => context.peerNames.has(segment) || segment.startsWith('@deepseek-ai/'))) return 'peer-host'
  }
  return 'dev-test'
}

/** The tier decision for one classified advisory. */
export function advisoryDecision(tier, severity) {
  if (tier === 'shipped') {
    return ['critical', 'high', 'moderate'].includes(severity) ? 'gate-failure' : 'report'
  }
  if (tier === 'peer-host') {
    return ['critical', 'high'].includes(severity) ? 'exception-required' : 'report'
  }
  return 'report'
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u

/** True only for a real YYYY-MM-DD calendar date, verified by UTC round-trip. */
function isCalendarDate(value) {
  if (!ISO_DATE_PATTERN.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(parsed.getTime())) return false
  return parsed.toISOString().slice(0, 10) === value
}

/** Validate the exception registry shape independent of any live audit. */
export function validateExceptions(registry, today) {
  const errors = []
  if (registry === null || typeof registry !== 'object' || !Array.isArray(registry.exceptions)) {
    return ['registry is not an object with an exceptions array']
  }
  if (registry.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`registry schemaVersion must be ${SCHEMA_VERSION}`)
  }
  registry.exceptions.forEach((exception, index) => {
    const label = `exceptions[${index}]`
    if (exception === null || typeof exception !== 'object') {
      errors.push(`${label} is not an object`)
      return
    }
    for (const field of ['advisory', 'package', 'scope', 'path', 'reason', 'owner', 'expiry', 'link']) {
      if (typeof exception[field] !== 'string' || exception[field].trim() === '') errors.push(`${label}.${field} is missing`)
    }
    if (typeof exception.scope === 'string' && !TIERS.includes(exception.scope)) errors.push(`${label}.scope must be one of ${TIERS.join('/')}`)
    if (typeof exception.expiry === 'string' && exception.expiry.trim() !== '') {
      if (!isCalendarDate(exception.expiry)) {
        errors.push(`${label}.expiry is not an ISO date`)
      } else if (exception.expiry <= today) {
        errors.push(`${label} expired on ${exception.expiry}`)
      }
    }
  })
  return errors
}

/**
 * Evaluate the full audit inventory against the exception registry.
 * `today` is an ISO date string so the verdict is reproducible in tests.
 */
export function evaluateAudit(audit, context, registry, today) {
  const errors = validateExceptions(registry, today)
  const advisories = Object.values(audit.advisories ?? {}).map(raw => {
    const tier = classifyAdvisory(raw, context)
    const ghsa = typeof raw.github_advisory_id === 'string' && raw.github_advisory_id !== '' ? raw.github_advisory_id : String(raw.id)
    return {
      advisory: ghsa,
      module: String(raw.module_name),
      severity: String(raw.severity),
      title: String(raw.title ?? ''),
      url: String(raw.url ?? ''),
      tier,
      paths: advisoryChains(raw).length,
      decision: advisoryDecision(tier, String(raw.severity)),
    }
  })
  // Only structurally sound exceptions may satisfy a requirement: an expired
  // or malformed entry is a registry error, never a covering approval.
  const sound = (registry.exceptions ?? []).map(exception => validateExceptions({ schemaVersion: SCHEMA_VERSION, exceptions: [exception] }, today).length === 0)
  const matched = new Set()
  const failures = []
  for (const entry of advisories) {
    if (entry.decision === 'gate-failure') {
      failures.push(`${entry.severity} shipped vulnerability ${entry.advisory} in ${entry.module}: the release gate accepts fixes, not exceptions`)
    } else if (entry.decision === 'exception-required') {
      const index = (registry.exceptions ?? []).findIndex((exception, exceptionIndex) =>
        sound[exceptionIndex] && exception.advisory === entry.advisory && exception.package === entry.module && exception.scope === entry.tier)
      if (index < 0) {
        failures.push(`${entry.severity} peer-host vulnerability ${entry.advisory} in ${entry.module} has no maintainer exception`)
      } else {
        matched.add(index)
        entry.decision = 'excepted'
      }
    }
  }
  ;(registry.exceptions ?? []).forEach((exception, index) => {
    if (matched.has(index) || !sound[index]) return
    failures.push(`exception for ${String(exception.advisory)} in ${String(exception.package)} matches no live advisory — remove or refresh it`)
  })
  const counts = Object.fromEntries(TIERS.map(tier => [tier, Object.fromEntries(SEVERITY_ORDER.map(severity => [severity, 0]))]))
  for (const entry of advisories) {
    if (entry.severity in counts[entry.tier]) counts[entry.tier][entry.severity] += 1
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    verdict: failures.length === 0 && errors.length === 0 ? 'pass' : 'fail',
    today,
    summary: counts,
    advisories: advisories.sort((left, right) => left.advisory.localeCompare(right.advisory)),
    failures,
    registryErrors: errors,
  }
}

/** Derive the classification context from the repository facts. */
export function auditContext(lock, manifest) {
  const { closure } = shippedClosure(lock, manifest)
  const shippedNames = new Set(closure.map(entry => entry.name))
  const peerNames = new Set(peerContracts(manifest).map(entry => entry.name))
  return { shippedNames, peerNames }
}

/** Run `pnpm audit --json` and parse its output even when the exit is non-zero. */
export function runPnpmAudit(root, spawn = spawnSync) {
  const result = spawn('pnpm', ['audit', '--json'], { cwd: root, encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  const output = result.stdout ?? ''
  try {
    return JSON.parse(output)
  } catch {
    throw new Error(`pnpm audit did not produce JSON (exit ${String(result.status)}): ${(result.stderr ?? output).trim().slice(0, 200)}`)
  }
}

/** Parse the CLI into its options or throw a usage error. */
export function parseArgs(argv) {
  const options = {}
  const flags = { '--input': 'input', '--json': 'json', '--today': 'today', '--exceptions': 'exceptions' }
  for (let index = 0; index < argv.length; index += 1) {
    const key = flags[argv[index]]
    if (key === undefined) throw new Error(`unknown option ${argv[index]}\n\n${USAGE}`)
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${argv[index]} requires a value\n\n${USAGE}`)
    options[key] = value
    index += 1
  }
  return options
}

/** CLI entry: evaluate the audit inventory and print the tiered verdict. */
export function main(argv = process.argv.slice(2), logger = console, root = undefined, spawn = spawnSync) {
  const options = parseArgs(argv)
  const repoRoot = root ?? resolve(fileURLToPath(new URL('..', import.meta.url)))
  const today = options.today ?? new Date().toISOString().slice(0, 10)
  const audit = options.input === undefined
    ? runPnpmAudit(repoRoot, spawn)
    : JSON.parse(readFileSync(resolve(options.input), 'utf8'))
  const exceptionsPath = options.exceptions ?? resolve(repoRoot, 'security', 'audit-exceptions.json')
  const registry = JSON.parse(readFileSync(exceptionsPath, 'utf8'))
  const { lock, manifest } = loadRepositoryFacts(repoRoot)
  const report = evaluateAudit(audit, auditContext(lock, manifest), registry, today)
  for (const tier of TIERS) {
    const counts = SEVERITY_ORDER.filter(severity => report.summary[tier][severity] > 0)
      .map(severity => `${severity}=${report.summary[tier][severity]}`)
    logger.log(`[security-audit] ${tier}: ${counts.length === 0 ? 'clean' : counts.join(' ')}`)
  }
  for (const error of report.registryErrors) logger.error(`[security-audit] registry: ${error}`)
  for (const failure of report.failures) logger.error(`[security-audit] FAIL ${failure}`)
  logger.log(`[security-audit] verdict: ${report.verdict.toUpperCase()} (${report.advisories.length} advisories evaluated)`)
  if (options.json !== undefined) {
    writeFileSync(resolve(options.json), JSON.stringify(report, null, 2) + '\n')
  }
  return report.verdict === 'pass' ? 0 : 1
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`[security-audit] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
