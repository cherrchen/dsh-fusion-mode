/**
 * Milestone-independent coverage policy.
 *
 * A policy is the declaration that turns coverage evidence into a verdict:
 * which platforms exist, which lane kinds may contribute counts, which lanes
 * every evidence set must contain, the required execution matrix, the native
 * platform obligations and the completion contract. The archived M8-D policy
 * and the current M8-E policy live in `policies/` as data-only descriptors;
 * this module only validates and evaluates them. Adding a milestone therefore
 * means shipping a descriptor, never editing the evaluator.
 *
 * Policy selection (CLI `--policy`): an id in `POLICY_IDS` resolves against
 * `scripts/coverage/policies/<id>.mjs`; any other value is a path (`.mjs`,
 * `.js` or `.json`) resolved against the repository root. The default is the
 * archived M8-D descriptor so existing evidence stays verifiable.
 *
 * @module scripts/coverage/policy
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import m8d from './policies/m8-d.mjs'
import m8e from './policies/m8-e.mjs'

/** Version of the policy descriptor schema understood by this module. */
export const POLICY_SCHEMA_VERSION = 2

/** Coverage metrics every completion decision is expressed in. */
export const POLICY_METRICS = Object.freeze(['statements', 'branches', 'functions', 'lines'])

/** Lane kinds a policy may declare. */
export const LANE_KINDS = Object.freeze(['sealed-run', 'node-scenario', 'node-command'])

/** Packaged policy ids; every id maps to `policies/<id>.mjs`. */
export const POLICY_IDS = Object.freeze(['m8-d', 'm8-e'])

/** Policy used when a consumer does not select one. */
export const DEFAULT_POLICY_ID = 'm8-d'

/** Quantifiers an obligation may declare. */
export const OBLIGATION_QUANTIFIERS = Object.freeze(['PLATFORM_ALL', 'PLATFORM_ANY', 'PLATFORM_SPECIFIC', 'GLOBAL'])

/** Absolute directory holding the packaged policy descriptors. */
export const POLICY_DIRECTORY = fileURLToPath(new URL('./policies/', import.meta.url))

/** Statically imported packaged policies, so synchronous consumers can select by id. */
const PACKAGED_POLICIES = Object.freeze({ 'm8-d': m8d, 'm8-e': m8e })

/** Whether one value is a plain object. */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Whether one value is a non-empty string. */
function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0
}

/** Refuse one policy descriptor with a machine-readable, stable prefix. */
function invalid(source, detail) {
  throw new Error('policy-invalid: ' + source + ': ' + detail)
}

/** Read and validate one packaged policy descriptor by id. */
function packagedPolicy(id) {
  return { descriptor: PACKAGED_POLICIES[id], source: 'policies/' + id + '.mjs' }
}

/** Read one JSON policy descriptor from an explicit path. */
function readJsonPolicy(path) {
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    invalid(path, 'cannot read the policy descriptor: ' + String(error))
  }
  return parsed
}

/**
 * Validate the structure of one policy descriptor.
 *
 * Validation is total: every field a consumer later relies on is either
 * present and well-formed or the descriptor is refused. Nothing is defaulted
 * silently except the two documented optional blocks (`skips`,
 * `obligations`) and `allowedLaneKinds` derived from `lanes`.
 *
 * @param descriptor - parsed policy descriptor.
 * @param source - human-readable origin used in error messages.
 * @returns the validated descriptor.
 */
export function validatePolicy(descriptor, source = 'policy') {
  if (!isPlainObject(descriptor)) invalid(source, 'the descriptor must be an object')
  if (descriptor.schemaVersion !== POLICY_SCHEMA_VERSION) {
    invalid(source, 'schemaVersion must be ' + String(POLICY_SCHEMA_VERSION) + ', found ' + JSON.stringify(descriptor.schemaVersion))
  }
  if (!nonEmptyString(descriptor.id)) invalid(source, 'id must be a non-empty string')
  if (!Array.isArray(descriptor.platforms) || descriptor.platforms.length === 0) invalid(source, 'platforms must be a non-empty array')
  if (new Set(descriptor.platforms).size !== descriptor.platforms.length) invalid(source, 'platforms must be unique')
  for (const platform of descriptor.platforms) if (!nonEmptyString(platform)) invalid(source, 'every platform must be a non-empty string')
  if (!isPlainObject(descriptor.lanes) || Object.keys(descriptor.lanes).length === 0) invalid(source, 'lanes must be a non-empty object')
  for (const [name, lane] of Object.entries(descriptor.lanes)) {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) invalid(source, 'lane name is not a stable token: ' + JSON.stringify(name))
    if (!isPlainObject(lane) || !LANE_KINDS.includes(lane.kind)) invalid(source, 'lane ' + name + ' must declare one of ' + LANE_KINDS.join(', '))
  }
  const declaredKinds = [...new Set(Object.values(descriptor.lanes).map(lane => lane.kind))]
  const allowed = descriptor.allowedLaneKinds ?? declaredKinds
  if (!Array.isArray(allowed) || allowed.length === 0) invalid(source, 'allowedLaneKinds must be a non-empty array')
  for (const kind of allowed) if (!LANE_KINDS.includes(kind)) invalid(source, 'unknown allowed lane kind: ' + JSON.stringify(kind))
  for (const kind of declaredKinds) if (!allowed.includes(kind)) invalid(source, 'lane kind ' + kind + ' is declared but not allowed')
  if (!Array.isArray(descriptor.requiredLanes)) invalid(source, 'requiredLanes must be an array')
  for (const lane of descriptor.requiredLanes) {
    if (!Object.hasOwn(descriptor.lanes, lane)) invalid(source, 'required lane is not declared: ' + JSON.stringify(lane))
  }
  if (!Array.isArray(descriptor.matrix)) invalid(source, 'matrix must be an array')
  const rows = new Set()
  for (const row of descriptor.matrix) {
    if (!isPlainObject(row)) invalid(source, 'every matrix row must be an object')
    if (!descriptor.platforms.includes(row.platform)) invalid(source, 'matrix platform is not declared: ' + JSON.stringify(row.platform))
    if (!Object.hasOwn(descriptor.lanes, row.lane)) invalid(source, 'matrix lane is not declared: ' + JSON.stringify(row.lane))
    const key = row.platform + '\u0000' + row.lane
    if (rows.has(key)) invalid(source, 'duplicate matrix row: ' + row.platform + '/' + row.lane)
    rows.add(key)
  }
  for (const field of ['skips', 'obligations']) {
    if (descriptor[field] !== undefined && !Array.isArray(descriptor[field])) invalid(source, field + ' must be an array when present')
  }
  for (const rule of descriptor.obligations ?? []) {
    if (!isPlainObject(rule) || !nonEmptyString(rule.id)) invalid(source, 'every obligation needs an id')
    if (!Array.isArray(rule.platforms) || rule.platforms.length === 0) invalid(source, 'obligation ' + rule.id + ' needs platforms')
    for (const platform of rule.platforms) if (!descriptor.platforms.includes(platform)) invalid(source, 'obligation ' + rule.id + ' names an undeclared platform: ' + JSON.stringify(platform))
    if (!Object.hasOwn(descriptor.lanes, rule.lane)) invalid(source, 'obligation ' + rule.id + ' names an undeclared lane: ' + JSON.stringify(rule.lane))
    if (rule.quantifier !== undefined && !OBLIGATION_QUANTIFIERS.includes(rule.quantifier)) invalid(source, 'obligation ' + rule.id + ' has an unknown quantifier')
  }
  if (!isPlainObject(descriptor.completion)) invalid(source, 'completion must be an object')
  const completion = descriptor.completion
  if (typeof completion.required !== 'boolean') invalid(source, 'completion.required must be boolean')
  if (!Array.isArray(completion.metrics) || completion.metrics.length === 0) invalid(source, 'completion.metrics must be a non-empty array')
  for (const metric of completion.metrics) if (!POLICY_METRICS.includes(metric)) invalid(source, 'unknown completion metric: ' + JSON.stringify(metric))
  if (!['domain', 'domain-and-file', 'none'].includes(completion.zeroDenominator)) invalid(source, 'completion.zeroDenominator must be domain, domain-and-file or none')
  if (descriptor.baseline !== undefined) {
    if (!isPlainObject(descriptor.baseline)) invalid(source, 'baseline must be an object when present')
    if (!/^[a-f0-9]{64}$/.test(String(descriptor.baseline.acceptedSha))) invalid(source, 'baseline.acceptedSha must be a sha256 digest')
    if (!isPlainObject(descriptor.baseline.changedBases)) invalid(source, 'baseline.changedBases must be an object')
    for (const [name, revision] of Object.entries(descriptor.baseline.changedBases)) {
      if (!nonEmptyString(name) || !/^[a-f0-9]{7,40}$/.test(String(revision))) invalid(source, 'baseline.changedBases.' + name + ' must be a revision')
    }
  }
  return descriptor
}

/**
 * Load one policy descriptor synchronously.
 *
 * Packaged ids and JSON descriptors are synchronous by construction, which is
 * what lets the coverage check stay a synchronous decision. An explicit
 * JavaScript descriptor path needs a dynamic import; use `loadPolicy` for it.
 *
 * @param options - selection inputs.
 * @param options.spec - packaged id, JSON descriptor path or already parsed descriptor; defaults to `m8-d`.
 * @param options.repoRoot - repository root used to resolve explicit paths.
 * @returns the validated descriptor.
 */
export function loadPolicySync({ spec = DEFAULT_POLICY_ID, repoRoot = process.cwd() } = {}) {
  if (isPlainObject(spec)) return validatePolicy(spec, 'inline policy')
  if (typeof spec !== 'string' || spec.length === 0) invalid(String(spec), 'a policy spec must be an id or a path')
  if (POLICY_IDS.includes(spec)) {
    const { descriptor, source } = packagedPolicy(spec)
    return validatePolicy(descriptor, source)
  }
  const path = isAbsolute(spec) ? spec : join(repoRoot, spec)
  if (!existsSync(path)) invalid(spec, 'no policy descriptor at ' + path)
  if (!spec.endsWith('.json')) invalid(spec, 'a synchronous consumer accepts a packaged id or a JSON policy descriptor, not ' + spec)
  return validatePolicy(readJsonPolicy(path), spec)
}

/**
 * Load one policy descriptor, including an explicit JavaScript module path.
 *
 * @param options - selection inputs.
 * @param options.spec - packaged id, descriptor path or already parsed descriptor; defaults to `m8-d`.
 * @param options.repoRoot - repository root used to resolve explicit paths.
 * @returns the validated descriptor.
 */
export async function loadPolicy({ spec = DEFAULT_POLICY_ID, repoRoot = process.cwd() } = {}) {
  if (isPlainObject(spec)) return validatePolicy(spec, 'inline policy')
  if (typeof spec !== 'string' || spec.length === 0) invalid(String(spec), 'a policy spec must be an id or a path')
  if (POLICY_IDS.includes(spec) || spec.endsWith('.json')) return loadPolicySync({ spec, repoRoot })
  const path = isAbsolute(spec) ? spec : join(repoRoot, spec)
  if (!existsSync(path)) invalid(spec, 'no policy descriptor at ' + path)
  const module = await import(pathToFileURL(path).href)
  return validatePolicy(module.default, spec)
}

/** Stable sha256 identity of one validated policy; consumers record it as provenance. */
export function policyDigest(policy) {
  return createHash('sha256').update(JSON.stringify(policy)).digest('hex')
}

/**
 * Whether one lane name is declared by the policy.
 * @param policy - validated policy.
 * @param lane - lane name from a layer manifest.
 * @returns the lane declaration, or null.
 */
export function laneDeclaration(policy, lane) {
  return Object.hasOwn(policy.lanes, lane) ? policy.lanes[lane] : null
}

/**
 * Whether an input's lane kind may contribute to this policy.
 * @param policy - validated policy.
 * @param kind - lane kind of an admitted input.
 * @returns true when the kind is allowed.
 */
export function laneAllowed(policy, kind) {
  const allowed = policy.allowedLaneKinds ?? [...new Set(Object.values(policy.lanes).map(lane => lane.kind))]
  return allowed.includes(kind)
}

/**
 * Required lanes for one platform.
 * @param policy - validated policy.
 * @param platform - the platform the evidence was produced on.
 * @returns the required lane names.
 */
export function requiredLanesFor(policy, platform) {
  if (!policy.platforms.includes(platform)) throw new Error('unknown policy platform: ' + String(platform))
  return [...policy.requiredLanes]
}

/**
 * Evaluate platform obligations against admitted inputs.
 *
 * A rule matches an input of the same platform and lane whose criterion holds:
 * a named passed test, a positive statement count in the named source, an
 * exit-zero named command, or (for legacy rules without a criterion) a runtime
 * lane. Quantifiers keep platform coverage honest: PLATFORM_ALL requires every
 * declared platform, PLATFORM_ANY/GLOBAL require at least one.
 *
 * @param inputs - admitted inputs `{platform, lane, digest, tests?, report?, runtime?, commands?}`.
 * @param obligations - obligation rules from a policy.
 * @returns one verdict per rule with per-platform evidence digests.
 */
export function evaluateObligations(inputs, obligations) {
  return obligations.map((rule) => {
    const platforms = rule.platforms.map((platform) => {
      const eligible = inputs.filter(input => input.platform === platform && input.lane === rule.lane)
      const matching = eligible.filter((input) => {
        if (rule.test) {
          const [file, title] = rule.test
          return input.tests.some(test => test.file === file && test.title === title && test.status === 'passed')
        }
        if (rule.source) return Object.values(input.report.get(rule.source)?.s ?? {}).some(count => count > 0)
        if (rule.command) return input.runtime === true && (input.commands ?? []).some(command => command.name === rule.command && command.exitCode === 0)
        return input.runtime === true
      })
      return { platform, verdict: matching.length > 0 ? 'PASS' : eligible.length > 0 ? 'FAIL' : 'INCOMPLETE', evidence: matching.map(input => input.digest) }
    })
    const hits = platforms.filter(item => item.verdict === 'PASS').length
    const pass = ['GLOBAL', 'PLATFORM_ANY'].includes(rule.quantifier) ? hits > 0 : hits === platforms.length
    return { id: rule.id, verdict: pass ? 'PASS' : platforms.some(item => item.verdict === 'FAIL') ? 'FAIL' : 'INCOMPLETE', platforms }
  })
}
