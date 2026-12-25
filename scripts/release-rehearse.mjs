/**
 * release-rehearse — the local end-to-end recovery evidence matrix.
 *
 * This driver is where the recovery design stops being unit-tested logic
 * and becomes witnessed behavior: real tarball bytes, a real Verdaccio
 * registry, the real npm CLI, the real GitHub HTTP adapter against the
 * in-process double (E2, honestly labeled), controlled fault injection at
 * the TCP level, and SIGKILLed orchestrator processes resumed by rerun.
 * Every scenario asserts both polarities — the positive recovery outcome
 * and the negative mutation accounting — because a recovery that heals by
 * mutating twice is not the design.
 *
 * The scenarios are data plus hooks, not scripts: the same definitions
 * drive the in-process vitest runs (fast, coverage-visible) and the CLI
 * evidence runs (`pnpm release:rehearse`) that archive the matrix JSON.
 *
 * Evidence levels, restated honestly: npm-protocol behavior is E3 (real
 * registry, real client, real bytes); GitHub behavior is E2 (real client,
 * double semantics); nothing here is npmjs.com or github.com — E4 stays
 * NOT RUN, exactly as the decision package records.
 *
 * @module scripts/release-rehearse
 */

import { writeFileSync, readFileSync, mkdirSync, appendFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { orchestrate } from './release-orchestrator.mjs'
import { manifestVersion } from './artifact-receipt.mjs'
import { npmRegistryAdapter, githubReleasesAdapter } from './release-adapters.mjs'
import { startVerdaccio } from './release-verdaccio.mjs'
import { startGitHubDouble } from './release-github-double.mjs'
import { startFaultProxy } from './release-fault-proxy.mjs'

export const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
export const MATRIX_SCHEMA_VERSION = 1

/** The sha256 hex digest of bytes, lowercase. */
export function digestOf(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** The rehearsal version for a real manifest version: the next patch release. */
export function rehearsalVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-.+)?$/u.exec(String(version))
  if (match === null) throw new Error(`cannot derive a rehearsal version from ${String(version)}`)
  return `${match[1]}.${match[2]}.${String(Number(match[3]) + 1)}`
}

/** The source identity the matrix evidence was produced from. */
export function sourceIdentity(root) {
  const files = [
    'scripts/release-orchestrator.mjs',
    'scripts/release-state-machine.mjs',
    'scripts/release-adapters.mjs',
    'scripts/release-rehearse.mjs',
    'scripts/release-verdaccio.mjs',
    'scripts/release-github-double.mjs',
    'scripts/release-fault-proxy.mjs',
    'scripts/release-publish.mjs',
    'scripts/artifact-receipt.mjs',
    'scripts/artifact-identity.mjs',
  ]
  const digests = {}
  for (const file of files) digests[file] = digestOf(readFileSync(join(root, file)))
  return { node: process.version, platform: process.platform, arch: process.arch, files: digests }
}

/** Allocate one currently-free loopback port for one sequential scenario. */
export async function freePort() {
  const { createServer } = await import('node:net')
  const server = createServer()
  await new Promise(resolvePromise => server.listen(0, '127.0.0.1', resolvePromise))
  const address = server.address()
  // A freshly bound net server always reports an AddressObject.
  const port = address.port
  await new Promise(resolvePromise => server.close(() => resolvePromise(undefined)))
  return port
}

/**
 * Pack the real bundle once per matrix run. The rehearsal never rebuilds:
 * it consumes the built workspace exactly like the publish job would, and
 * the artifact identity chain records the real bytes end to end.
 */
export function packArtifact(root, workdir, spawnImpl = spawnSync) {
  mkdirSync(workdir, { recursive: true })
  const result = spawnImpl('npm', ['pack', '--pack-destination', workdir], { cwd: join(root, 'packages', 'bundle'), encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`npm pack failed: ${(result.stderr ?? '').slice(0, 200)}`)
  const lines = (result.stdout ?? '').trim().split('\n')
  const fileName = lines[lines.length - 1].trim()
  const path = join(workdir, fileName)
  const bytes = readFileSync(path)
  return { path, fileName, bytes, sha256: digestOf(bytes) }
}

/**
 * Parse a tar archive into its entries. The rehearsal rewrites exactly one
 * member and copies everything else verbatim, so the parser is deliberately
 * strict: regular files and directories pass, anything exotic fails loudly
 * instead of producing a silently corrupt archive.
 */
export function readTarEntries(bytes) {
  const entries = []
  let offset = 0
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8)
    const typeflag = String.fromCharCode(header[156])
    if (typeflag !== '0' && typeflag !== '\0' && typeflag !== '5') {
      throw new Error(`unsupported tar entry type ${JSON.stringify(typeflag)} for ${name}`)
    }
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    const paddedEnd = dataStart + Math.ceil(size / 512) * 512
    entries.push({
      name,
      typeflag,
      data: bytes.subarray(dataStart, dataEnd),
      raw: bytes.subarray(offset, paddedEnd),
    })
    offset = paddedEnd
  }
  return entries
}

/** Serialize entries back into a tar archive, verbatim except the rewritten. */
export function writeTarEntries(entries) {
  const parts = []
  for (const entry of entries) {
    if (entry.rewritten === true) {
      const header = Buffer.alloc(512)
      header.write(entry.name, 0, 'utf8')
      header.write('0000644\0', 100, 'utf8')
      header.write('0000000\0', 108, 'utf8')
      header.write('0000000\0', 116, 'utf8')
      header.write(entry.data.length.toString(8).padStart(11, '0') + '\0', 124, 'utf8')
      header.write('00000000000\0', 136, 'utf8')
      header.write('        ', 148, 'utf8')
      header.write('0', 156, 'utf8')
      header.write('ustar\0', 257, 'utf8')
      header.write('00', 263, 'utf8')
      let checksum = 0
      for (const byte of header) checksum += byte
      header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf8')
      parts.push(header)
      parts.push(entry.data)
      const remainder = entry.data.length % 512
      if (remainder !== 0) parts.push(Buffer.alloc(512 - remainder))
    } else {
      parts.push(entry.raw)
    }
  }
  parts.push(Buffer.alloc(1024))
  return Buffer.concat(parts)
}

/**
 * Repack one real artifact with a different version inside its package
 * manifest. The rehearsal must exercise versions other than the workspace's
 * own 0.0.0 — 0.0.0 is bootstrap-protected by design and can never be
 * auto-published, so a matrix that rehearsed only the real bytes could never
 * witness the publish path. The rewrite is honest evidence: the matrix
 * records exactly which bytes carried which version, and the identity chain
 * binds the rewritten artifact end to end.
 */
export function repackWithVersion(artifact, version, workdir, options = {}) {
  mkdirSync(workdir, { recursive: true })
  const tar = gunzipSync(artifact.bytes)
  const entries = readTarEntries(tar)
  const manifestEntry = entries.find(entry => entry.name === 'package/package.json')
  if (manifestEntry === undefined) throw new Error('artifact carries no package/package.json')
  const manifest = JSON.parse(manifestEntry.data.toString('utf8'))
  manifest.version = version
  manifestEntry.data = Buffer.from(JSON.stringify(manifest, null, options.indent ?? 2) + '\n', 'utf8')
  manifestEntry.rewritten = true
  const rewritten = gzipSync(writeTarEntries(entries))
  const fileName = artifact.fileName.replace(/\d+\.\d+\.\d+/, version)
  const path = join(workdir, fileName)
  writeFileSync(path, rewritten)
  return { path, fileName, bytes: rewritten, sha256: digestOf(rewritten) }
}

/**
 * Build the orchestrator context and live adapters for one environment.
 * `expectProvenance: false` is the honest constant of every local
 * rehearsal: no local registry can produce npm's trusted-publishing
 * structure, so the matrix verifies loop mechanics, not E4 provenance.
 */
export function environmentContext(env, artifact) {
  const sbomBytes = readFileSync(env.files.sbom)
  const receiptBytes = readFileSync(env.files.receipt)
  return {
    packageName: 'dsh-fusion-preset',
    version: env.version,
    tag: `v${env.version}`,
    commit: env.commit,
    repository: 'cherrchen/dsh-fusion-preset',
    integrity: env.integrity,
    expectProvenance: false,
    assets: [
      { name: artifact.fileName, path: artifact.path, sha256: artifact.sha256, primary: true },
      { name: 'sbom.cyclonedx.json', path: env.files.sbom, sha256: digestOf(sbomBytes), primary: false },
      { name: 'release-candidate.json', path: env.files.receipt, sha256: digestOf(receiptBytes), primary: false },
    ],
  }
}

/**
 * Bring up one complete rehearsal environment: verdaccio, the GitHub
 * double, and the fault proxy chained in front of the registry so every
 * npm operation can be weaponized on demand. The npm client config points
 * at the PROXY, never at the registry directly — pass-through by default
 * means honest behavior until a rule says otherwise.
 */
export async function startEnvironment(options) {
  const directory = options.directory
  mkdirSync(directory, { recursive: true })
  const verdaccio = await startVerdaccio({
    directory: join(directory, 'verdaccio'),
    port: options.verdaccioPort,
    root: REPO_ROOT,
    credentials: { name: 'rehearser', password: 'rehearse-pass' },
  })
  const github = await startGitHubDouble()
  const rules = []
  const proxy = await startFaultProxy({ upstream: verdaccio.url, rules: () => rules })
  // The client-facing npmrc targets the proxy; the token is the real one
  // the registry issued, because the proxy forwards authentication
  // untouched.
  const proxiedNpmrc = join(directory, 'proxy.npmrc')
  writeFileSync(proxiedNpmrc, [
    `//127.0.0.1:${String(proxy.port)}/:_authToken=${verdaccio.token}`,
    `registry=http://127.0.0.1:${String(proxy.port)}/`,
    '',
  ].join('\n'))
  const files = {
    sbom: join(directory, 'sbom.cyclonedx.json'),
    receipt: join(directory, 'release-candidate.json'),
  }
  writeFileSync(files.sbom, '{"bomFormat":"CycloneDX","rehearsal":true}\n')
  writeFileSync(files.receipt, '{"schemaVersion":1,"rehearsal":true}\n')
  const integrity = 'sha512-' + createHash('sha512').update(options.artifact.bytes).digest('base64')
  const env = {
    directory,
    verdaccio,
    github,
    proxy,
    rules,
    files,
    version: options.version ?? '0.0.1',
    commit: options.commit ?? 'rehearsal-commit',
    integrity,
    npmConfig: { registry: `http://127.0.0.1:${String(proxy.port)}/`, userconfig: proxiedNpmrc },
    githubConfig: { repository: 'cherrchen/dsh-fusion-preset', apiBase: github.base, uploadBase: github.base, token: 'rehearsal-token' },
    async stop() {
      await proxy.stop()
      await github.stop()
      await verdaccio.stop()
    },
  }
  return env
}

/** The adapters of one environment, wired for the orchestrator. */
export function environmentAdapters(env, transport = {}) {
  return {
    npm: npmRegistryAdapter(env.npmConfig, transport),
    github: githubReleasesAdapter(env.githubConfig, transport),
  }
}

/** Run the orchestrator once inside this process. */
export async function runOrchestratorOnce(env, artifact, options = {}) {
  const context = environmentContext(env, artifact)
  const adapters = environmentAdapters(env, options.transport ?? {})
  const retry = options.retry ?? { attempts: 4, wait: async () => {} }
  return orchestrate({ context, adapters, retry, log: options.log ?? (() => {}), ...options.extra })
}

/**
 * Publish bytes directly into the registry, bypassing the proxy — the
 * scenario setup primitive for "npm already carries this version". Setup
 * mutations are not recovery mutations; the evidence keeps them apart.
 */
export function seedRegistryVersion(env, artifact, spawnImpl = spawnSync) {
  const directNpmrc = join(env.directory, 'direct.npmrc')
  writeFileSync(directNpmrc, [
    `//127.0.0.1:${String(env.verdaccio.port)}/:_authToken=${env.verdaccio.token}`,
    `registry=http://127.0.0.1:${String(env.verdaccio.port)}/`,
    '',
  ].join('\n'))
  const result = spawnImpl('npm', ['publish', artifact.path, '--registry', env.verdaccio.url, '--userconfig', directNpmrc], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`seed publish failed: ${(result.stderr ?? '').slice(0, 300)}`)
}

/**
 * The mutation-log line format of the child-runner IPC. One JSON object per
 * line, appended by the child the moment a mutation completes — the parent
 * watching the file knows exactly which remote state already exists when it
 * sends the SIGKILL.
 */
export function appendMutationEvent(logPath, event) {
  appendFileSync(logPath, JSON.stringify(event) + '\n')
}

/**
 * The SIGKILLable child runner. It knows nothing but the serialized config:
 * every server it talks to lives outside its process, so killing it mid-run
 * leaves the registry, the double and the proxy exactly as they were — the
 * honest reproduction of a workflow runner dying between two mutations.
 */
export async function childMain(configPath) {
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const context = config.context
  const adapters = {
    npm: npmRegistryAdapter(config.npmConfig),
    github: githubReleasesAdapter(config.githubConfig),
  }
  const retry = { attempts: 4, wait: async () => {} }
  const result = await orchestrate({
    context,
    adapters,
    retry,
    log: line => {
      appendMutationEvent(config.mutationLogPath, { line, at: Date.now() })
    },
  })
  appendMutationEvent(config.mutationLogPath, { terminal: result.outcome, at: Date.now() })
  return result
}

/**
 * Spawn the child runner and kill it the moment the chosen mutation lands
 * in the mutation log. Returns after the child is verifiably dead with the
 * list of mutation lines it managed to commit — the exact world state the
 * recovery run inherits.
 */
export async function killChildAtMutation(config, breakpoint, spawnImpl = spawn, interval = 50, timeoutMs = 120000) {
  writeFileSync(config.mutationLogPath, '')
  const child = spawnImpl(process.execPath, [config.modulePath, 'child', config.configPath], { stdio: 'ignore' })
  const deadline = Date.now() + timeoutMs
  try {
    for (;;) {
      const lines = readFileSync(config.mutationLogPath, 'utf8').split('\n').filter(line => line.trim() !== '')
      const events = lines.map(line => JSON.parse(line))
      if (events.some(event => typeof event.line === 'string' && event.line.startsWith(`mutation ${breakpoint}`))) {
        child.kill('SIGKILL')
        break
      }
      if (events.some(event => typeof event.terminal === 'string')) {
        throw new Error(`child terminated before the breakpoint ${breakpoint} was reached`)
      }
      if (Date.now() > deadline) throw new Error('timed out waiting for the breakpoint mutation')
      await new Promise(resolvePromise => setTimeout(resolvePromise, interval))
    }
    await new Promise(resolvePromise => {
      child.on('exit', resolvePromise)
      child.on('error', resolvePromise)
    })
    const lines = readFileSync(config.mutationLogPath, 'utf8').split('\n').filter(line => line.trim() !== '')
    return lines.map(line => JSON.parse(line)).filter(event => typeof event.line === 'string').map(event => event.line)
  } finally {
    if (child.exitCode === null && !child.killed) child.kill('SIGKILL')
  }
}

/** The serialized config a child runner is spawned with. */
export function childConfig(env, artifact, mutationLogPath, configPath) {
  return {
    modulePath: fileURLToPath(import.meta.url),
    configPath,
    mutationLogPath,
    npmConfig: env.npmConfig,
    githubConfig: env.githubConfig,
    context: environmentContext(env, artifact),
  }
}

/**
 * Run one matrix scenario in its own fresh environment and return the full
 * evidence record — never throwing for a scenario-level failure, because a
 * failed scenario is exactly the evidence the matrix exists to produce.
 */
export async function runScenario(scenario, options) {
  const directory = join(options.workdir, scenario.id)
  mkdirSync(directory, { recursive: true })
  const record = {
    id: scenario.id,
    title: scenario.title,
    evidenceLevel: scenario.evidenceLevel ?? 'E3/npm-protocol E2/github-double',
    startedAt: new Date().toISOString(),
    failures: [],
  }
  let env
  try {
    const artifact = scenario.useRealArtifact === true ? options.realArtifact : options.artifact
    const version = scenario.version ?? options.artifactVersion
    env = await startEnvironment({
      directory: join(directory, 'env'),
      verdaccioPort: await freePort(),
      artifact,
      version,
    })
    try {
      const helpers = {
        seedBootstrap: () => seedRegistryVersion(env, options.realArtifact),
        seedExact: () => seedRegistryVersion(env, artifact),
        seedBytes: bytes => {
          const seeded = { ...artifact, path: join(directory, 'seeded.tgz'), bytes }
          writeFileSync(seeded.path, bytes)
          seedRegistryVersion(env, seeded)
        },
      }
      if (scenario.seedBootstrap !== false) helpers.seedBootstrap()
      if (scenario.setup !== undefined) await scenario.setup(env, artifact, helpers)
      const runOne = async runOptions => runOrchestratorOnce(env, artifact, {
        transport: scenario.transport === undefined ? {} : scenario.transport(env, artifact, helpers),
        ...runOptions,
      })
      if (scenario.killAfter !== undefined) {
        const mutationLogPath = join(directory, 'mutations.jsonl')
        const configPath = join(directory, 'child-config.json')
        const config = childConfig(env, artifact, mutationLogPath, configPath)
        writeFileSync(configPath, JSON.stringify(config, null, 2))
        record.killedRun = {
          breakpoint: scenario.killAfter,
          committedMutations: await killChildAtMutation(config, scenario.killAfter, options.spawnImpl ?? spawn),
        }
      }
      const result = await runOne({})
      record.outcome = result.outcome
      record.mutations = result.mutations
      record.attempts = result.attempts
      record.trace = result.trace
      record.finalState = result.finalState
      record.reasons = result.reasons
      if (scenario.rerun === true) {
        const second = await runOne({})
        record.rerun = { outcome: second.outcome, mutationCount: second.mutations.length }
      }
      record.proxyLog = env.proxy.log.map(entry => ({ method: entry.method, path: entry.path.slice(0, 60), rule: entry.rule, upstreamStatus: entry.upstreamStatus }))
      record.failures = scenario.assert(record, env, artifact, helpers)
    } finally {
      await env.stop()
    }
  } catch (error) {
    record.failures = [...record.failures, `scenario machinery failed: ${error instanceof Error ? error.message : String(error)}`]
  }
  record.verdict = record.failures.length === 0 ? 'PASS' : 'FAIL'
  record.finishedAt = new Date().toISOString()
  return record
}

/** The scenario selection of one run: everything, or exactly one by id. */
export function selectScenarios(id) {
  if (id === undefined) return MATRIX
  return MATRIX.filter(scenario => scenario.id === id)
}

/** Run the whole matrix sequentially — isolation beats speed for evidence. */
export async function runMatrix(options) {
  const workdir = options.workdir
  mkdirSync(workdir, { recursive: true })
  const realArtifact = packArtifact(REPO_ROOT, join(workdir, 'pack'))
  const version = options.version ?? rehearsalVersion(manifestVersion(realArtifact.path))
  const artifact = repackWithVersion(realArtifact, version, join(workdir, 'repack'))
  const records = []
  for (const scenario of options.scenarios ?? selectScenarios(options.scenario)) {
    const record = await runScenario(scenario, {
      workdir,
      realArtifact: options.realArtifact ?? realArtifact,
      artifact,
      artifactVersion: version,
      spawnImpl: options.spawnImpl,
    })
    records.push(record)
  }
  return {
    schemaVersion: MATRIX_SCHEMA_VERSION,
    source: sourceIdentity(REPO_ROOT),
    artifact: {
      realBytes: { fileName: realArtifact.fileName, sha256: realArtifact.sha256 },
      rehearsalBytes: { fileName: artifact.fileName, sha256: artifact.sha256, versionNote: 'the workspace bytes with only the manifest version field rewritten — the bootstrap version 0.0.0 can never witness the publish path' },
    },
    scenarios: records,
    verdict: records.every(record => record.verdict === 'PASS') ? 'PASS' : 'FAIL',
  }
}


// ---------------------------------------------------------------------------
// The recovery matrix: scenario definitions as data plus hooks.
// ---------------------------------------------------------------------------

/** Count assertions compactly: one failure string per truth that does not hold. */
export function check(failures, condition, message) {
  if (!condition) failures.push(message)
}

/** The mutation type sequence of one run record. */
export function mutationTypes(record) {
  return record.mutations.map(entry => entry.mutation)
}

/** The publish attempts that actually transited the proxy toward the registry. */
export function publishAttempts(record) {
  return record.proxyLog.filter(entry => entry.method === 'PUT' && entry.path.startsWith('/dsh-fusion-preset'))
}

const UPLOADS_IN_ORDER = ['upload-asset', 'upload-asset', 'upload-asset']

/** The github adapter of one environment, for direct state arrangement in setup hooks. */
function setupGithub(env) {
  return githubReleasesAdapter(env.githubConfig)
}

/**
 * The matrix. Every scenario arranges a world, runs the real orchestrator
 * against it, and asserts both polarities: the positive recovery outcome
 * and the negative mutation accounting. `assert` returns failure strings —
 * an empty array is a pass.
 */
export const MATRIX = [
  {
    id: 'S01-fresh-full-pipeline',
    title: 'fresh full pipeline: package bootstrapped, version absent everywhere — the complete mutation sequence in design order',
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}, not released`)
      check(failures, JSON.stringify(mutationTypes(record)) === JSON.stringify(['create-draft', ...UPLOADS_IN_ORDER, 'publish-npm', 'publish-release']), `mutation sequence is ${mutationTypes(record).join(',')}`)
      const uploadOrder = record.mutations.filter(entry => entry.mutation === 'upload-asset').map(entry => entry.asset)
      check(failures, uploadOrder[0]?.endsWith('.tgz') === true && uploadOrder[1] === 'sbom.cyclonedx.json' && uploadOrder[2] === 'release-candidate.json', `upload order is ${uploadOrder.join(',')}`)
      check(failures, record.finalState?.npm === 'exact' && record.finalState?.github === 'published', `final state is ${JSON.stringify(record.finalState)}`)
      check(failures, publishAttempts(record).length === 1, `${String(publishAttempts(record).length)} publish attempts transited, expected exactly 1`)
      check(failures, record.rerun?.outcome === 'noop' && record.rerun?.mutationCount === 0, `rerun is ${JSON.stringify(record.rerun)}, not a zero-mutation noop`)
      return failures
    },
    rerun: true,
  },
  {
    id: 'S02-npm-exact-skips-republish',
    title: 'npm already exact: the pipeline never republishes, GitHub side completes normally',
    async setup(env, artifact, helpers) {
      helpers.seedExact()
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}`)
      check(failures, JSON.stringify(mutationTypes(record)) === JSON.stringify(['create-draft', ...UPLOADS_IN_ORDER, 'publish-release']), `mutation sequence is ${mutationTypes(record).join(',')}`)
      check(failures, !mutationTypes(record).includes('publish-npm'), 'publish-npm happened even though npm was already exact')
      check(failures, publishAttempts(record).length === 0, 'a publish attempt transited the proxy even though npm was already exact')
      return failures
    },
  },
  {
    id: 'S03-npm-mismatch-hard-conflict',
    title: 'npm carries different bytes for the version: hard conflict before any mutation',
    async setup(env, artifact, helpers) {
      helpers.seedBytes(variantBytes(artifact))
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'conflict', `outcome is ${record.outcome}, not conflict`)
      check(failures, record.mutations.length === 0, `${String(record.mutations.length)} mutations happened despite the mismatch conflict`)
      check(failures, (record.reasons ?? []).some(reason => reason.includes('different bytes')), 'the conflict reason does not name the byte mismatch')
      return failures
    },
  },
  {
    id: 'S04a-publish-409-readback-exact',
    title: 'publish loses the race: a real 409 answers the attempt, read-back finds exact bytes, the pipeline continues',
    transport(env, artifact, helpers) {
      let armed = true
      return {
        spawn: async (command, args, options) => {
          if (armed && args[0] === 'publish') {
            armed = false
            helpers.seedExact()
          }
          const { spawnNpmAsync } = await import('./release-adapters.mjs')
          return spawnNpmAsync(command, args, options)
        },
      }
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}, not released — the 409 exact-bytes path must converge`)
      check(failures, mutationTypes(record).filter(mutation => mutation === 'publish-npm').length === 1, 'publish-npm did not happen exactly once')
      // The npm CLI pre-flights duplicates client-side ("cannot publish
      // over") so the PUT may never transit — the decisive evidence is the
      // single publish-npm decision followed by read-back convergence,
      // never a second decision.
      check(failures, mutationTypes(record).includes('publish-release'), 'the release was never published after the exact read-back')
      return failures
    },
  },
  {
    id: 'S04b-publish-409-readback-mismatch',
    title: 'publish loses the race against different bytes: the 409 read-back is a hard conflict that freezes the pipeline',
    transport(env, artifact, helpers) {
      let armed = true
      return {
        spawn: async (command, args, options) => {
          if (armed && args[0] === 'publish') {
            armed = false
            helpers.seedBytes(variantBytes(artifact))
          }
          const { spawnNpmAsync } = await import('./release-adapters.mjs')
          return spawnNpmAsync(command, args, options)
        },
      }
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'conflict', `outcome is ${record.outcome}, not conflict`)
      check(failures, JSON.stringify(mutationTypes(record)) === JSON.stringify(['create-draft', ...UPLOADS_IN_ORDER, 'publish-npm']), `mutations frozen at ${mutationTypes(record).join(',')}`)
      check(failures, !mutationTypes(record).includes('publish-release'), 'the release was published even though npm carries different bytes')
      return failures
    },
  },
  {
    id: 'S05-publish-response-lost',
    title: 'the publish lands but its response never arrives: bounded read-back converges inside one run, no duplicate publish',
    async setup(env) {
      env.rules.push({ method: 'PUT', pathPrefix: '/dsh-fusion-preset', action: 'drop-response' })
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}, not released — the response-loss recovery must converge in one run`)
      const attempts = publishAttempts(record)
      check(failures, attempts.length >= 1, 'no publish attempt transited at all')
      check(failures, attempts[0]?.upstreamStatus !== undefined && attempts[0].upstreamStatus < 300, `the upstream publish did not land (status ${String(attempts[0]?.upstreamStatus)})`)
      // npm CLI fetch-retries are production-default behavior: every retry
      // after the first landed PUT is answered by the registry's own 409
      // dedup — the wire-level proof that duplicate publish is impossible
      // even when the client itself retries.
      check(failures, attempts.slice(1).every(attempt => attempt.upstreamStatus === 409), `retried PUTs did not all meet server-side 409 dedup: ${attempts.map(attempt => String(attempt.upstreamStatus)).join(',')}`)
      check(failures, mutationTypes(record).filter(mutation => mutation === 'publish-npm').length === 0, 'the thrown publish was counted as a completed mutation — dishonest accounting')
      check(failures, mutationTypes(record).filter(mutation => mutation === 'publish-release').length === 1, 'the release was not published exactly once after the read-back found exact bytes')
      check(failures, (record.trace ?? []).some(entry => typeof entry.error === 'string'), 'the trace carries no record of the thrown publish')
      check(failures, (record.attempts ?? []).some(entry => entry.mutation === 'publish-npm' && entry.status === 'threw' && typeof entry.error === 'string'), 'the thrown publish attempt is absent from the attempted-mutation accounting')
      return failures
    },
  },
  {
    id: 'S06-partial-draft-completion',
    title: 'a draft survives with one exact asset: only the missing assets are uploaded, the exact one is never rewritten',
    async setup(env) {
      const github = setupGithub(env)
      const release = await github.createRelease({ tag: `v${env.version}`, commit: env.commit, draft: true })
      await github.uploadAsset(release.id, env.files.sbom, 'sbom.cyclonedx.json')
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}`)
      const uploads = record.mutations.filter(entry => entry.mutation === 'upload-asset').map(entry => entry.asset)
      check(failures, uploads.length === 2, `${String(uploads.length)} assets uploaded, expected exactly the 2 missing ones`)
      check(failures, !uploads.includes('sbom.cyclonedx.json'), 'the pre-existing exact sbom asset was re-uploaded')
      check(failures, !mutationTypes(record).includes('create-draft'), 'the surviving draft was recreated')
      return failures
    },
  },
  {
    id: 'S07-draft-asset-mismatch-conflict',
    title: 'a draft asset carries foreign bytes: conflict, zero mutation, nothing overwritten',
    async setup(env, artifact) {
      const github = setupGithub(env)
      const release = await github.createRelease({ tag: `v${env.version}`, commit: env.commit, draft: true })
      const foreign = join(env.directory, 'foreign.bin')
      writeFileSync(foreign, Buffer.from('foreign bytes never written by the pipeline'))
      await github.uploadAsset(release.id, foreign, artifact.fileName)
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'conflict', `outcome is ${record.outcome}, not conflict`)
      check(failures, record.mutations.length === 0, `${String(record.mutations.length)} mutations happened despite the draft asset mismatch`)
      return failures
    },
  },
  {
    id: 'S08-starter-asset-recovery',
    title: 'a killed upload left a starter asset: the one automatic deletion of the design, then a clean re-upload',
    async setup(env, artifact) {
      const github = setupGithub(env)
      env.github.control.setStarterUploads(true)
      const release = await github.createRelease({ tag: `v${env.version}`, commit: env.commit, draft: true })
      await github.uploadAsset(release.id, artifact.path, artifact.fileName)
      env.github.control.setStarterUploads(false)
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'released', `outcome is ${record.outcome}`)
      const types = mutationTypes(record)
      check(failures, types[0] === 'delete-starter-asset', `first mutation is ${types[0]}, not the starter deletion`)
      check(failures, types.filter(mutation => mutation === 'delete-starter-asset').length === 1, 'the starter asset was deleted more than once')
      const uploads = record.mutations.filter(entry => entry.mutation === 'upload-asset').map(entry => entry.asset)
      check(failures, uploads.some(asset => asset !== undefined && asset.endsWith('.tgz')), 'the tarball was not re-uploaded after the starter deletion')
      return failures
    },
  },
  {
    id: 'S09-published-exact-noop',
    title: 'everything already exact and published: the first run itself is a zero-mutation no-op',
    async setup(env, artifact, helpers) {
      helpers.seedExact()
      const github = setupGithub(env)
      const release = await github.createRelease({ tag: `v${env.version}`, commit: env.commit, draft: true })
      await github.uploadAsset(release.id, artifact.path, artifact.fileName)
      await github.uploadAsset(release.id, env.files.sbom, 'sbom.cyclonedx.json')
      await github.uploadAsset(release.id, env.files.receipt, 'release-candidate.json')
      await github.publishRelease(release.id)
    },
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'noop', `outcome is ${record.outcome}, not noop`)
      check(failures, record.mutations.length === 0, `${String(record.mutations.length)} mutations in a fully converged world`)
      check(failures, record.finalState?.npm === 'exact' && record.finalState?.github === 'published', `final state is ${JSON.stringify(record.finalState)}`)
      return failures
    },
  },
  sigkillScenario('S10a-sigkill-after-draft', 'create-draft', 'SIGKILL lands right after the draft commit: the rerun reuses the draft, never recreates it'),
  sigkillScenario('S10b-sigkill-after-asset-upload', 'upload-asset', 'SIGKILL lands mid-upload-sequence: uploaded assets survive exact, the rest complete'),
  sigkillScenario('S10c-sigkill-after-npm-publish', 'publish-npm', 'SIGKILL lands after npm committed but before the release publish: the rerun publishes only the release'),
  {
    id: 'S10d-sigkill-after-release-publish',
    title: 'SIGKILL lands right after the release publish commit: everything is exact, the rerun converges as a zero-mutation noop',
    killAfter: 'publish-release',
    assert(record) {
      const failures = []
      check(failures, (record.killedRun?.committedMutations ?? []).some(line => line.startsWith('mutation publish-release')), 'the killed run never committed the breakpoint publish-release')
      check(failures, record.outcome === 'noop', `recovery outcome is ${String(record.outcome)}, not noop`)
      check(failures, (record.mutations ?? []).length === 0, `${String((record.mutations ?? []).length)} recovery mutations happened after the completed release`)
      const attempts = publishAttempts({ ...record, proxyLog: record.proxyLog ?? [] })
      check(failures, attempts.length >= 1, 'no publish attempt transited across the killed run')
      check(failures, record.finalState?.npm === 'exact' && record.finalState?.github === 'published', `final state is ${JSON.stringify(record.finalState)}`)
      return failures
    },
  },
  {
    id: 'S11-bootstrap-clean-stop',
    title: 'the package has never been published: MANUAL_BOOTSTRAP_REQUIRED, zero mutation, structured stop',
    useRealArtifact: true,
    version: '0.0.0',
    seedBootstrap: false,
    assert(record) {
      const failures = []
      check(failures, record.outcome === 'bootstrap-required', `outcome is ${record.outcome}, not bootstrap-required`)
      check(failures, record.mutations.length === 0, `${String(record.mutations.length)} mutations happened in the bootstrap stop`)
      check(failures, (record.reasons ?? []).some(reason => reason.includes('MANUAL_BOOTSTRAP_REQUIRED')), 'the structured bootstrap reason is missing')
      return failures
    },
  },
]

/** Different valid bytes carrying the same version — the mismatch seed. */
export function variantBytes(artifact) {
  const tar = gunzipSync(artifact.bytes)
  const entries = readTarEntries(tar)
  const manifestEntry = entries.find(entry => entry.name === 'package/package.json')
  const manifest = JSON.parse(manifestEntry.data.toString('utf8'))
  manifest.description = `${String(manifest.description ?? '')} `
  manifestEntry.data = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  manifestEntry.rewritten = true
  return gzipSync(writeTarEntries(entries))
}

/** One SIGKILL-resume scenario for one breakpoint. */
function sigkillScenario(id, breakpoint, title) {
  return {
    id,
    title,
    killAfter: breakpoint,
    assert(record) {
      const failures = []
      check(failures, record.killedRun?.committedMutations.some(line => line.startsWith(`mutation ${breakpoint}`)) === true, `the killed run never committed the breakpoint ${breakpoint}`)
      check(failures, record.outcome === 'released', `recovery outcome is ${record.outcome}, not released`)
      const killedCount = (record.killedRun?.committedMutations ?? []).filter(line => line.startsWith('mutation create-draft')).length
      const recoveryCount = mutationTypes(record).filter(mutation => mutation === 'create-draft').length
      check(failures, killedCount + recoveryCount === 1, `create-draft happened ${String(killedCount + recoveryCount)} times across both runs — drafts are never recreated`)
      const publishes = publishAttempts(record)
      check(failures, publishes.length === 1, `${String(publishes.length)} publish attempts transited across both runs — npm is never published twice`)
      check(failures, record.finalState?.npm === 'exact' && record.finalState?.github === 'published', `final state is ${JSON.stringify(record.finalState)}`)
      if (breakpoint === 'publish-npm') {
        check(failures, !mutationTypes(record).includes('publish-npm'), 'the recovery run republished npm even though the killed run had committed it')
        check(failures, mutationTypes(record).includes('publish-release'), 'the recovery run never published the release')
      }
      return failures
    },
  }
}

// ---------------------------------------------------------------------------
// The CLI: matrix evidence runs and the SIGKILLable child mode.
// ---------------------------------------------------------------------------

/** The evidence directory convention: gitignored, timestamped, self-contained. */
export function evidenceDirectory(root, now = new Date()) {
  const stamp = now.toISOString().replaceAll(':', '-').replaceAll('.', '-').replace('T', 'T').slice(0, 19) + 'Z'
  return join(root, 'evidence', 'm8-f', `recovery-matrix-${stamp}`)
}

export async function cliMain(argv, out = console.log, runner = runMatrix) {
  if (argv[0] === 'child') {
    await childMain(argv[1])
    return 0
  }
  const scenarioIndex = argv.indexOf('--scenario')
  const outputIndex = argv.indexOf('--output')
  const output = outputIndex >= 0 ? argv[outputIndex + 1] : evidenceDirectory(REPO_ROOT)
  mkdirSync(output, { recursive: true })
  const matrix = await runner({
    workdir: join(output, 'workdir'),
    scenario: scenarioIndex >= 0 ? argv[scenarioIndex + 1] : undefined,
  })
  writeFileSync(join(output, 'matrix.json'), JSON.stringify(matrix, null, 2) + '\n')
  for (const record of matrix.scenarios) {
    out(`[${record.verdict}] ${record.id} — outcome ${record.outcome ?? 'machinery-failure'}${record.failures.length > 0 ? ` — ${record.failures[0]}` : ''}`)
  }
  out(`matrix verdict: ${matrix.verdict} — evidence at ${join(output, 'matrix.json')}`)
  return matrix.verdict === 'PASS' ? 0 : 1
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cliMain(process.argv.slice(2)).then(code => {
    process.exitCode = code
  }).catch(error => {
    console.error(`[release-rehearse] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
