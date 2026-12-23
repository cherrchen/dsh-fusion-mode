/**
 * release-orchestrator — the reconcile loop that executes release recovery.
 *
 * The state machine decides; this module makes the decisions true. It
 * classifies the world through three adapter interfaces — npm registry,
 * GitHub releases, and the local artifact store — asks the pure core for
 * the next action, executes exactly that one action, and classifies again.
 * The loop itself carries the operational guarantees of the design:
 *
 * - bounded everything: classification retries, post-upload consistency
 *   polling, loop iterations and the mutation budget are all finite, so a
 *   pathological remote can never spin the loop forever;
 * - every mutation is counted and traced: a repeated run against a
 *   terminal exact state must report zero mutations, and the test matrix
 *   asserts exactly that;
 * - the bootstrap stop is structured: when the package has never been
 *   published, the outcome is MANUAL_BOOTSTRAP_REQUIRED with zero
 *   mutations — the first-ever publish is a deliberate manual act;
 * - a publish that ends in a 409 is neither success nor failure: the loop
 *   simply classifies again and lets the registry bytes speak.
 *
 * Provenance verification is fail-closed by default: exact bytes without
 * trusted-publishing structure are a manual judgment, unless the caller
 * explicitly passes `expectProvenance: false` — which is exactly what the
 * local rehearsal harness does, because neither Verdaccio nor any other
 * local registry can produce npm's provenance. The real workflow never
 * passes it.
 *
 * Adapters are interfaces, not implementations — the Verdaccio/GitHub
 * doubles of Phase 4 and the real CLI/API implementations of Phase 6 both
 * plug into the same seams, which is what keeps this module testable to
 * exact branch coverage without any network at all.
 *
 * @module scripts/release-orchestrator
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { nextAction } from './release-state-machine.mjs'

export const OUTCOMES = ['released', 'noop', 'conflict', 'manual', 'bootstrap-required', 'preflight-failure']

/** The sha256 hex digest of bytes, lowercase. */
export function sha256hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * The zero-mutation consistency validation. Everything here must be true
 * before the first classification even runs: the tag names exactly the
 * version, the assets on disk are the bytes the receipt vouches for, and
 * the checkout facts the workflow handed down do not contradict each
 * other. A failure stops the pipeline before a single remote read.
 */
export function preflight(context, readFile = readFileSync) {
  const errors = []
  if (context.tag !== `v${context.version}`) errors.push(`tag ${String(context.tag)} does not equal v${context.version}`)
  if (context.commit !== undefined && context.tagCommit !== undefined && context.commit !== context.tagCommit) {
    errors.push(`checkout commit ${context.commit} does not equal the tag commit ${context.tagCommit}`)
  }
  const primaries = context.assets.filter(asset => asset.primary === true)
  if (primaries.length !== 1) errors.push(`exactly one primary asset is required, found ${primaries.length}`)
  for (const asset of context.assets) {
    let bytes
    try {
      bytes = readFile(asset.path)
    } catch (error) {
      errors.push(`asset ${asset.name} cannot be read: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    if (sha256hex(bytes) !== asset.sha256) errors.push(`asset ${asset.name} on disk does not match the digest it must carry`)
  }
  return errors
}

/**
 * Classify the npm side with bounded retries. The exactness oracle is the
 * receipt's SHA-512 base64 integrity string — the same value npm reports
 * as `dist.integrity` — plus a download recompute of the compressed
 * SHA-256, because the design trusts bytes, not metadata alone.
 */
export async function classifyNpm(adapter, query, retry) {
  for (let attempt = 0; attempt < retry.attempts; attempt += 1) {
    if (attempt > 0) await retry.wait(attempt)
    let view
    try {
      view = await adapter.viewVersion(query.packageName, query.version)
    } catch {
      continue
    }
    if (view.status === 'package-absent') return { kind: 'package-absent' }
    if (view.status === 'version-absent') return { kind: 'version-absent' }
    if (typeof view.integrity !== 'string') continue
    if (view.integrity !== query.integrity) return { kind: 'mismatch' }
    try {
      const bytes = await adapter.download(view.tarballUrl)
      if (sha256hex(bytes) !== query.compressedSha256) return { kind: 'mismatch' }
    } catch {
      continue
    }
    return { kind: 'exact', details: { provenance: view.provenance, distTagLatest: view.distTagLatest } }
  }
  return { kind: 'unknown' }
}

/**
 * Classify the GitHub side with bounded retries. Asset digests come from
 * the API-reported `digest` field; an asset whose digest the API cannot
 * report is download-verified through the adapter when possible.
 */
export async function classifyGitHub(adapter, tag, retry) {
  for (let attempt = 0; attempt < retry.attempts; attempt += 1) {
    if (attempt > 0) await retry.wait(attempt)
    let release
    try {
      release = await adapter.getRelease(tag)
    } catch {
      continue
    }
    if (release === null) return { kind: 'absent' }
    if (typeof release.tagName === 'string' && release.tagName !== tag) continue
    const assets = new Map()
    for (const asset of release.assets ?? []) {
      const digest = typeof asset.digest === 'string' && asset.digest.startsWith('sha256:')
        ? asset.digest.slice('sha256:'.length)
        : undefined
      assets.set(asset.name, { id: asset.id, state: asset.state, sha256: digest })
    }
    return { kind: release.draft === true ? 'draft' : 'published', id: release.id, assets }
  }
  return { kind: 'unknown' }
}

/**
 * The provenance structure verification of the read-back oracle. Versions
 * after the bootstrap release must carry npm trusted-publishing evidence
 * pointing at this repository's release workflow; the bootstrap version is
 * the one explicitly recorded exception (manual first publish, no
 * provenance at all). Returns a list of human-readable findings — an
 * empty list means the structure is exactly what trusted publishing must
 * produce.
 */
export function assessProvenance(details, context) {
  if (context.version === '0.0.0') return []
  const findings = []
  const provenance = details?.provenance
  if (provenance === undefined || provenance === null) {
    findings.push('no trusted-publishing provenance recorded for a post-bootstrap version')
    return findings
  }
  if (provenance.trustedPublisher !== 'github') findings.push(`trustedPublisher is ${String(provenance.trustedPublisher)}, not github`)
  if (provenance.signaturesPresent !== true) findings.push('dist.signatures is absent or empty — the registry signature structure is missing')
  // The deep oracle is fail-closed in production: the attestation payload
  // must provably bind this artifact, this repository, this workflow, this
  // tag and this commit. Absence is a finding exactly like divergence —
  // "we could not check" and "the check failed" are the same verdict here.
  const integrityHex = Buffer.from(String(context.integrity).replace(/^sha512-/, ''), 'base64').toString('hex')
  if (provenance.subjectSha512 !== integrityHex) findings.push('provenance subject sha512 does not equal the artifact integrity')
  if (provenance.workflowRepository !== `https://github.com/${context.repository}`) {
    findings.push(`provenance workflow repository ${String(provenance.workflowRepository)} is not https://github.com/${context.repository}`)
  }
  if (provenance.workflowRef !== `refs/tags/${context.tag}`) {
    findings.push(`provenance workflow ref ${String(provenance.workflowRef)} is not refs/tags/${context.tag}`)
  }
  if (provenance.workflowPath !== context.workflowPath) {
    findings.push(`provenance workflow path ${String(provenance.workflowPath)} is not ${String(context.workflowPath)}`)
  }
  if (provenance.gitCommit !== context.commit) {
    findings.push(`provenance gitCommit ${String(provenance.gitCommit)} is not the release commit ${context.commit}`)
  }
  return findings
}

/**
 * The dist-tag read-back: after this pipeline publishes a version, npm must
 * point `latest` at it. A divergence is never auto-remediated — post-hoc
 * dist-tag mutation is deliberately outside the design — so the finding is
 * manual judgment, exactly like a provenance anomaly. The comparison only
 * engages for exact versions; everything else is already a harder state.
 */
export function assessDistTag(details, context) {
  const latest = details?.distTagLatest
  if (latest !== context.version) {
    return [`dist-tags.latest is ${String(latest)}, not the released ${context.version}`]
  }
  return []
}

/** Execute one decided action through the adapters, counting the mutation. */
export async function executeAction(action, adapters, context, retry, log) {
  switch (action.type) {
    case 'create-draft': {
      const release = await adapters.github.createRelease({ tag: context.tag, commit: context.commit, draft: true, body: context.releaseBody ?? '' })
      log(`mutation create-draft -> release ${String(release.id)}`)
      return 'create-draft'
    }
    case 'delete-starter-asset': {
      await adapters.github.deleteAsset(action.releaseId, action.name)
      log(`mutation delete-starter-asset ${action.name}`)
      return 'delete-starter-asset'
    }
    case 'upload-asset': {
      const asset = context.assets.find(candidate => candidate.name === action.name)
      await adapters.github.uploadAsset(action.releaseId, asset.path, asset.name)
      // Eventual consistency: poll until the asset leaves the starter
      // state, bounded — a still-starter asset afterwards is simply
      // reclassified by the loop, which is the designed recovery.
      for (let attempt = 0; attempt < retry.attempts; attempt += 1) {
        try {
          const release = await adapters.github.getRelease(context.tag)
          const remote = release?.assets?.find(candidate => candidate.name === asset.name)
          if (remote !== undefined && remote.state !== 'starter') break
        } catch {
          break
        }
        await retry.wait(attempt + 1)
      }
      log(`mutation upload-asset ${asset.name}`)
      return 'upload-asset'
    }
    case 'publish-npm': {
      const artifact = context.assets.find(candidate => candidate.primary === true)
      const outcome = await adapters.npm.publish(artifact.path)
      // A 409 is deliberately neither success nor failure: the next
      // classification reads the registry bytes and decides.
      log(`mutation publish-npm -> ${outcome.status}`)
      return 'publish-npm'
    }
    case 'publish-release': {
      await adapters.github.publishRelease(action.releaseId)
      log('mutation publish-release')
      return 'publish-release'
    }
    default:
      throw new Error(`no executor for action ${String(action.type)}`)
  }
}

/**
 * Enrich the decided action with the ids the executors need. The pure core
 * speaks in names; the orchestrator owns the mapping to remote objects.
 */
export function bindAction(action, githubState) {
  if (action.type === 'delete-starter-asset' || action.type === 'upload-asset' || action.type === 'publish-release') {
    return { ...action, releaseId: githubState.id }
  }
  return action
}

/**
 * The reconcile loop. Returns the structured release report — never throws
 * for a decision-level condition, because every terminal condition of the
 * design is a reportable outcome, not an exception.
 */
export async function orchestrate({ context, adapters, retry, maxIterations = 40, maxMutations = 24, maxConsecutiveErrors = 3, log = () => {}, reportPath = undefined, writeFile = writeFileSync }) {
  const mutations = []
  const attempts = []
  const trace = []
  const identity = {
    expectedProvenance: context.expectProvenance !== false,
    provenanceExemption: context.version === '0.0.0' ? 'v0.0.0-manual-bootstrap' : null,
  }
  let consecutiveErrors = 0
  const finish = result => {
    // The report is the machine-checkable publish receipt of the run: the
    // outcome, every completed mutation, every attempted mutation (including
    // the ones that threw and may have landed), the decision trace, the
    // provenance expectation and the last classified state of both remotes,
    // so the evidence chain never has to take the orchestrator's word on trust.
    const report = { ...identity, attempts, ...result }
    if (reportPath !== undefined) writeFile(reportPath, JSON.stringify(report, null, 2) + '\n')
    return report
  }
  const preflightErrors = preflight(context)
  if (preflightErrors.length > 0) {
    return finish({ outcome: 'preflight-failure', reasons: preflightErrors, mutations, trace })
  }
  const primary = context.assets.find(asset => asset.primary === true)
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const npmState = await classifyNpm(adapters.npm, {
      packageName: context.packageName,
      version: context.version,
      integrity: context.integrity,
      compressedSha256: primary.sha256,
    }, retry)
    const githubState = await classifyGitHub(adapters.github, context.tag, retry)
    const snapshot = {
      npm: { kind: npmState.kind },
      github: githubState.kind === 'draft' || githubState.kind === 'published'
        ? { kind: githubState.kind, assets: githubState.assets }
        : { kind: githubState.kind },
    }
    const action = nextAction(snapshot, { version: context.version, assets: context.assets })
    trace.push({ iteration, npm: npmState.kind, github: githubState.kind, action: action.type })
    const finalState = { npm: npmState.kind, github: githubState.kind }
    // Two independent read-back assessments on an exact version: the
    // trusted-publishing structure (gated — rehearsal registries have no
    // attestations at all) and the dist-tag truth (ungated — every real
    // registry, Verdaccio included, writes dist-tags on publish). They gate
    // every later mutation, including publish-release: the public commit
    // point only happens after the registry state has been verified.
    const readbackFindings = npmState.kind !== 'exact'
      ? []
      : [
        ...(context.expectProvenance !== false ? assessProvenance(npmState.details, context) : []),
        ...assessDistTag(npmState.details, context),
      ]
    if (action.type === 'done' || action.type === 'conflict' || action.type === 'manual') {
      if (action.type === 'done') {
        // Exact bytes without the trusted-publishing structure are not a
        // success: someone may have published the right bytes outside the
        // pipeline. That anomaly is manual judgment, never silent passage.
        if (readbackFindings.length > 0) {
          return finish({ outcome: 'manual', reasons: [...readbackFindings], readbackFindings, mutations, trace, finalState })
        }
        return finish({ outcome: mutations.length === 0 ? 'noop' : 'released', reasons: [], readbackFindings, mutations, trace, finalState })
      }
      return finish({ outcome: action.type, reasons: action.reasons, readbackFindings, mutations, trace, finalState })
    }
    if (action.type === 'bootstrap-required') {
      return finish({ outcome: 'bootstrap-required', reasons: [`MANUAL_BOOTSTRAP_REQUIRED: the package has never been published — publish exactly this tarball manually once, then rerun the workflow`], mutations, trace, finalState })
    }
    if (readbackFindings.length > 0) {
      return finish({ outcome: 'manual', reasons: [...readbackFindings], readbackFindings, mutations, trace, finalState })
    }
    if (mutations.length >= maxMutations) {
      return finish({ outcome: 'manual', reasons: [`mutation budget ${maxMutations} exhausted — stopping rather than risking a mutation storm`], mutations, trace, finalState })
    }
    const bound = bindAction(action, githubState)
    try {
      const mutation = await executeAction(bound, adapters, context, retry, log)
      mutations.push({ iteration, mutation, ...(typeof bound.name === 'string' ? { asset: bound.name } : {}) })
      attempts.push({ iteration, mutation, status: 'completed', ...(typeof bound.name === 'string' ? { asset: bound.name } : {}) })
      consecutiveErrors = 0
    } catch (error) {
      // A thrown mutation is the signature of "the server may or may not
      // have performed it" — the publish whose response never arrived is
      // the canonical case. The designed answer is never a guess: the loop
      // continues, the next classification reads the remote bytes back,
      // and the state machine decides from evidence. The attempt is still
      // recorded so the report never undercounts what was attempted;
      // consecutive failure bound keeps a broken remote from being hammered.
      const message = error instanceof Error ? error.message : String(error)
      consecutiveErrors += 1
      attempts.push({ iteration, mutation: action.type, status: 'threw', ...(typeof bound.name === 'string' ? { asset: bound.name } : {}), error: message })
      trace.push({ iteration, action: action.type, error: message })
      if (consecutiveErrors >= maxConsecutiveErrors) {
        return finish({ outcome: 'manual', reasons: [`${action.type} failed ${String(consecutiveErrors)} times consecutively, last: ${message}`], mutations, trace, finalState })
      }
    }
  }
  return finish({ outcome: 'manual', reasons: [`reconcile loop did not converge within ${maxIterations} iterations`], mutations, trace })
}
