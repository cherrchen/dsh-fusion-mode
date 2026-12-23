/**
 * release-state-machine — the pure decision core of release recovery.
 *
 * The release pipeline is a reconcile loop: the orchestrator classifies the
 * world into a snapshot (npm registry state, GitHub release state, asset
 * states), this module decides the single next action — or a terminal
 * verdict — and the orchestrator executes it and classifies again. Every
 * rule of the M8-F recovery decision table lives here and nowhere else:
 *
 * - an npm mismatch is a hard conflict no matter what else is true — the
 *   registry already carries different bytes for this version and nothing
 *   automatic may touch anything;
 * - a published release is frozen by policy: any asset gap or mismatch
 *   under it is a conflict, never a repair (the platform does not enforce
 *   immutability — RDR-04 was REJECT ALL — so the policy is enforced here);
 * - a draft is the only mutable surface: missing assets are uploaded, and
 *   a `starter` asset left behind by a killed upload is the one automatic
 *   deletion the design allows;
 * - npm publish happens only once the draft carries every asset exactly;
 *   the release is published only once npm reads back exact — the public commit point comes last, after everything verifiable is verified;
 * - the bootstrap version (0.0.0) is never auto-published: the first-ever
 *   publish is a manual act by design, and a package that exists without
 *   it means external ownership, not automation;
 * - anything unknown is manual judgment, never a guess.
 *
 * The module is pure: no I/O, no clock, no randomness. The same snapshot
 * always yields the same decision, which is what makes the recovery matrix
 * testable to exact branch coverage.
 *
 * @module scripts/release-state-machine
 */

export const BOOTSTRAP_VERSION = '0.0.0'

/**
 * The assets one release must carry, derived from the candidate receipt and
 * the locally computed digests of the companion files. The receipt cannot
 * carry its own digest (self-reference), so the caller computes the digests
 * of `sbom.cyclonedx.json` and `release-candidate.json` from the bytes on
 * disk — the tarball digest alone comes from the receipt, because the
 * receipt exists to vouch for exactly that file.
 */
export function expectedAssets(receipt, companions = {}) {
  const artifact = receipt.artifact ?? {}
  const fileName = artifact.fileName
  if (typeof fileName !== 'string' || fileName === '') throw new Error('the receipt carries no artifact.fileName')
  if (typeof artifact.compressedSha256 !== 'string') throw new Error('the receipt carries no artifact.compressedSha256')
  const assets = [{ name: fileName, sha256: artifact.compressedSha256, primary: true }]
  if (Array.isArray(receipt.assets)) {
    for (const entry of receipt.assets) {
      if (entry === null || typeof entry !== 'object' || entry.releaseAsset !== true || entry.role === 'tarball') continue
      const sha256 = entry.selfReferential === true ? companions[entry.name] : entry.sha256
      if (typeof sha256 !== 'string') throw new Error(`no local digest computed for ${entry.name}`)
      assets.push({ name: entry.name, sha256, primary: false })
    }
    return assets
  }
  for (const companion of ['sbom.cyclonedx.json', 'release-candidate.json']) {
    const sha256 = companions[companion]
    if (typeof sha256 !== 'string') throw new Error(`no local digest computed for ${companion}`)
    assets.push({ name: companion, sha256, primary: false })
  }
  return assets
}

/**
 * Classify one expected asset against the assets GitHub reports.
 * `reported` maps asset name to { state, sha256 } as observed remotely.
 */
export function assetStatus(expected, reported) {
  const remote = reported.get(expected.name)
  if (remote === undefined) return { ...expected, status: 'absent' }
  if (remote.state === 'starter') return { ...expected, status: 'starter' }
  if (typeof remote.sha256 !== 'string') return { ...expected, status: 'unknown' }
  return { ...expected, status: remote.sha256 === expected.sha256 ? 'exact' : 'mismatch' }
}

/**
 * Decide the next action for one snapshot.
 *
 * snapshot = {
 *   npm:     { kind: 'package-absent' | 'version-absent' | 'exact' | 'mismatch' | 'unknown' }
 *   github:  { kind: 'absent' } | { kind: 'draft'|'published', assets: Map<name,{state,sha256}> } | { kind: 'unknown' }
 * }
 * context  = { version, assets: [{ name, sha256 }] } — the release being reconciled.
 *
 * Returns exactly one of:
 *   { type: 'create-draft' }              — the release does not exist yet
 *   { type: 'delete-starter-asset', name } — a killed upload left a starter asset in the draft
 *   { type: 'upload-asset', name }        — the draft is missing this asset
 *   { type: 'publish-npm' }               — draft complete, npm missing this version
 *   { type: 'publish-release' }           — npm exact, draft complete, still a draft
 *   { type: 'done' }                      — terminal exact state; a repeated run is a no-op
 *   { type: 'bootstrap-required' }        — first-ever publish is manual by design
 *   { type: 'conflict', reasons }         — terminal, zero mutation, human judgment required
 *   { type: 'manual', reasons }           — classification impossible even after retries
 */
export function nextAction(snapshot, context) {
  const version = String(context.version)
  const assets = context.assets
  const npm = snapshot.npm
  const github = snapshot.github

  // Zero-mutation terminal conditions first, in strict precedence order.
  if (npm.kind === 'mismatch') {
    return { type: 'conflict', reasons: [`npm already carries ${version} with different bytes — the registry state can never be overwritten`] }
  }
  if (npm.kind === 'unknown') {
    return { type: 'manual', reasons: ['npm state could not be classified after bounded readback'] }
  }
  if (github.kind === 'unknown') {
    return { type: 'manual', reasons: ['GitHub release state could not be classified after bounded readback'] }
  }

  if (github.kind === 'published') {
    const statuses = assets.map(expected => assetStatus(expected, github.assets))
    const broken = statuses.filter(status => status.status !== 'exact')
    if (broken.length > 0) {
      return {
        type: 'conflict',
        reasons: broken.map(status => `published release asset ${status.name} is ${status.status} — a published release is frozen by policy`),
      }
    }
    if (npm.kind !== 'exact') {
      return { type: 'conflict', reasons: [`the release is published but npm does not carry ${version} as exact bytes — the pipeline publishes npm first, so this ordering is external`] }
    }
    return { type: 'done' }
  }

  if (npm.kind === 'package-absent') {
    if (version !== BOOTSTRAP_VERSION) {
      return { type: 'manual', reasons: [`npm package is absent for ${version} — only the ${BOOTSTRAP_VERSION} bootstrap version may stop for a manual first publish`] }
    }
    return { type: 'bootstrap-required' }
  }
  if (npm.kind === 'version-absent' && version === BOOTSTRAP_VERSION) {
    return { type: 'bootstrap-required' }
  }

  if (github.kind === 'absent') {
    return { type: 'create-draft' }
  }

  // github is a draft: the only mutable surface in the design.
  const statuses = assets.map(expected => assetStatus(expected, github.assets))
  const mismatch = statuses.find(status => status.status === 'mismatch')
  if (mismatch !== undefined) {
    return { type: 'conflict', reasons: [`draft asset ${mismatch.name} carries different bytes than the verified artifact — never overwritten automatically`] }
  }
  const unknown = statuses.find(status => status.status === 'unknown')
  if (unknown !== undefined) {
    return { type: 'manual', reasons: [`draft asset ${unknown.name} could not be digest-classified`] }
  }
  const starter = statuses.find(status => status.status === 'starter')
  if (starter !== undefined) {
    return { type: 'delete-starter-asset', name: starter.name }
  }
  const absent = statuses.find(status => status.status === 'absent')
  if (absent !== undefined) {
    return { type: 'upload-asset', name: absent.name }
  }

  // The draft carries every asset exactly; npm comes before the public commit point.
  if (npm.kind === 'version-absent') {
    return { type: 'publish-npm' }
  }
  return { type: 'publish-release' }
}

/**
 * The ordered list of mutation steps a full first-time release performs —
 * exported for the orchestrator's mutation budgeting and for documentation
 * tests that assert the pipeline order never drifts.
 */
export const PIPELINE_ORDER = ['create-draft', 'delete-starter-asset', 'upload-asset', 'publish-npm', 'publish-release']
