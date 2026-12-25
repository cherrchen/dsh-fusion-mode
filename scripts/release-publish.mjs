#!/usr/bin/env node
/**
 * release-publish — the production driver of the recovery orchestrator.
 *
 * This is the only release logic the OIDC publish job executes, and it is
 * deliberately everything the job executes: no install, no build, no pack,
 * no pnpm. The exact verified candidate arrives as a downloaded artifact;
 * this driver reads the receipt the candidate job vouched with, derives the
 * asset expectations from it, wires the real adapters (npmjs through the
 * npm CLI, GitHub through the API) and runs the same reconcile loop the
 * local rehearsal matrix proves fourteen ways. Nothing in the publish path
 * is decided here that the state machine does not decide — this file is
 * wiring, not policy.
 *
 * Inputs (all required unless noted):
 *   --artifacts <dir>    the downloaded candidate directory: the tarball,
 *                        sbom.cyclonedx.json, release-candidate.json
 *   --tag <tag>          the release tag (vX.Y.Z)
 *   --commit <sha>       the checkout commit the workflow runs on
 *   --tag-commit <sha>   the commit the tag object resolves to
 *   --report <path>      where the machine-checkable publish report goes
 *   --notes <path>       optional release-notes markdown for the draft body
 *
 * The GitHub token comes from the GITHUB_TOKEN environment variable — the
 * only secret the job holds, scoped to contents+id-token of this run.
 *
 * Exit codes: 0 for released/noop (the world is exact); 1 for everything
 * else, because conflict, manual, preflight-failure and even the structured
 * bootstrap stop all require a human to read the report and act — a green
 * run must mean the release is genuinely out there.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { orchestrate, sha256hex } from './release-orchestrator.mjs'
import { expectedAssets } from './release-state-machine.mjs'
import { npmRegistryAdapter, githubReleasesAdapter } from './release-adapters.mjs'
import { RECEIPT_ASSET_NAME, validateReceipt, verifyReceipt } from './artifact-receipt.mjs'

export const PRODUCTION_REGISTRY = 'https://registry.npmjs.org'
export const PRODUCTION_API_BASE = 'https://api.github.com'
export const PRODUCTION_UPLOAD_BASE = 'https://uploads.github.com'
export const PRODUCTION_REPOSITORY = 'cherrchen/dsh-fusion-preset'

/** Parse the flat `--flag value` argument list of the production CLI. */
export function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`)
    if (index + 1 >= argv.length) throw new Error(`${flag} carries no value`)
    args[flag.slice(2)] = argv[index + 1]
  }
  return args
}

/**
 * Build the orchestrator context from the candidate receipt and the bytes
 * on disk. Everything digest-shaped comes from the receipt or the files
 * themselves, never from the workflow's word: the receipt is structurally
 * validated and its bytes are verified against the downloaded tarball and
 * SBOM before anything is wired, and the receipt's tag/commit must equal
 * the run's tag/commit before a single remote call.
 */
export function productionContext(options) {
  const artifactsDir = resolve(options.artifactsDir)
  const receiptPath = resolve(options.receiptPath ?? join(artifactsDir, RECEIPT_ASSET_NAME))
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  const receiptErrors = validateReceipt(receipt)
  if (receiptErrors.length > 0) throw new Error(`the candidate receipt is invalid: ${receiptErrors.join('; ')}`)
  const version = receipt.source.version
  const integrity = receipt.artifact.integrity
  if (receipt.source.tag !== options.tag) throw new Error(`the candidate receipt tag ${String(receipt.source.tag)} does not equal ${options.tag}`)
  if (receipt.source.commit !== options.commit) throw new Error(`the candidate receipt commit ${String(receipt.source.commit)} does not equal ${options.commit}`)
  if (receipt.provenanceExpectation === undefined) throw new Error('the candidate receipt carries no provenanceExpectation')
  if (!Array.isArray(receipt.assets)) throw new Error('the candidate receipt carries no asset inventory')
  const tarballPath = join(artifactsDir, receipt.artifact.fileName)
  const sbomEntry = receipt.assets.find(asset => asset.role === 'sbom')
  if (sbomEntry === undefined) throw new Error('the candidate receipt carries no sbom asset entry')
  const receiptEntry = receipt.assets.find(asset => asset.role === 'receipt')
  if (receiptEntry === undefined) throw new Error('the candidate receipt carries no receipt asset entry')
  const verified = verifyReceipt(receipt, tarballPath, { sbom: join(artifactsDir, sbomEntry.name) })
  if (!verified.ok) throw new Error(`the candidate receipt does not verify: ${verified.mismatches.join('; ')}`)
  const companions = { [receiptEntry.name]: sha256hex(readFileSync(receiptPath)) }
  const assets = expectedAssets(receipt, companions).map(asset => ({ ...asset, path: join(artifactsDir, asset.name) }))
  const context = {
    packageName: 'dsh-fusion-preset',
    version,
    tag: options.tag,
    commit: options.commit,
    tagCommit: options.tagCommit,
    repository: PRODUCTION_REPOSITORY,
    // The provenance oracle binds the attestation to exactly this workflow —
    // a publish that any other workflow produced is an anomaly, not a release.
    workflowPath: receipt.provenanceExpectation.workflowPath,
    integrity,
    expectProvenance: receipt.provenanceExpectation.expectProvenance,
    assets,
  }
  if (options.notesPath !== undefined) context.releaseBody = readFileSync(options.notesPath, 'utf8')
  return context
}

/**
 * The production retry policy: bounded, honest backoff, because the real
 * npmjs and GitHub endpoints deserve the patience the local rehearsal
 * never needed — and the bound is what keeps a partition finite.
 */
export function productionRetry(waitImpl = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))) {
  return {
    attempts: 5,
    wait: async attempt => waitImpl(1000 * 2 ** attempt),
  }
}

/** Wire the production context, adapters and report path from parsed args. */
export function productionWiring(args, env = process.env, transport = {}) {
  for (const required of ['artifacts', 'tag', 'commit', 'tag-commit', 'report']) {
    if (typeof args[required] !== 'string') throw new Error(`--${required} is required`)
  }
  const token = env.GITHUB_TOKEN
  if (typeof token !== 'string' || token === '') throw new Error('GITHUB_TOKEN is not in the environment')
  const context = productionContext({
    receiptPath: join(args.artifacts, RECEIPT_ASSET_NAME),
    artifactsDir: args.artifacts,
    tag: args.tag,
    commit: args.commit,
    tagCommit: args['tag-commit'],
    ...(typeof args.notes === 'string' ? { notesPath: args.notes } : {}),
  })
  return {
    context,
    adapters: {
      npm: npmRegistryAdapter({ registry: PRODUCTION_REGISTRY }, transport),
      github: githubReleasesAdapter({
        repository: PRODUCTION_REPOSITORY,
        apiBase: PRODUCTION_API_BASE,
        uploadBase: PRODUCTION_UPLOAD_BASE,
        token,
      }, transport),
    },
    reportPath: args.report,
  }
}

export async function main(argv, env = process.env, retry = productionRetry(), transport = {}) {
  const wiring = productionWiring(parseArgs(argv), env, transport)
  const lines = []
  const result = await orchestrate({
    context: wiring.context,
    adapters: wiring.adapters,
    retry,
    log: line => lines.push(line),
    reportPath: wiring.reportPath,
  })
  for (const line of lines) console.log(`[release-publish] ${line}`)
  console.log(`[release-publish] outcome ${result.outcome} with ${result.mutations.length} mutation(s)`)
  for (const reason of result.reasons) console.log(`[release-publish] ${reason}`)
  return result.outcome === 'released' || result.outcome === 'noop' ? 0 : 1
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code
  }).catch(error => {
    console.error(`[release-publish] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
