/**
 * Branch-exact tests of the production publish driver. The wiring surfaces
 * are exercised exactly; the end-to-end mains run against scripted npm
 * transports and the in-process GitHub double, because the driver is the
 * composition — what it composes is already proven elsewhere.
 */
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  parseArgs,
  productionContext,
  productionRetry,
  productionWiring,
  main,
} from '../../scripts/release-publish.mjs'
import { startGitHubDouble } from '../../scripts/release-github-double.mjs'
import { receiptFor } from '../../scripts/artifact-receipt.mjs'

const temporaryDirectories: string[] = []

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), 'm8f-pub-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

function sha256hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function sha512base64(bytes: Buffer): string {
  return 'sha512-' + createHash('sha512').update(bytes).digest('base64')
}

function tarEntry(name: string, data: Buffer): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0)
  header.write('0000644\x00', 100)
  header.write('0000000\x000000000\x00', 108, 16)
  header.write(data.length.toString(8).padStart(11, '0') + '\x00', 124)
  header.write('0', 156)
  let sum = 0
  for (const byte of header) sum += byte
  header.write(sum.toString(8).padStart(6, '0') + '\x00 ', 148)
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([header, data, pad])
}

/** A real gzip+tar artifact whose manifest carries the given version. */
function artifactFixture(version: string): Buffer {
  const manifest = Buffer.from(JSON.stringify({ name: 'dsh-fusion-preset', version }), 'utf8')
  const tar = Buffer.concat([tarEntry('package/package.json', manifest), Buffer.alloc(1024)])
  return gzipSync(tar)
}

const COMMIT = 'c'.repeat(40)

/** Write the artifact triplet — tarball, sbom, receipt — into one directory. */
function artifactSet(dir: string, version: string, bytes: Buffer, overrides: Record<string, unknown> = {}) {
  const fileName = `dsh-fusion-preset-${version}.tgz`
  const tarballPath = join(dir, fileName)
  writeFileSync(tarballPath, bytes)
  writeFileSync(join(dir, 'sbom.cyclonedx.json'), '{"bomFormat":"CycloneDX"}\n')
  const receipt = receiptFor(tarballPath, {
    tag: `v${version}`,
    commit: COMMIT,
    sbom: join(dir, 'sbom.cyclonedx.json'),
    gates: 'pack:check,types:packed,smoke:packed',
    ...overrides,
  })
  writeFileSync(join(dir, 'release-candidate.json'), JSON.stringify(receipt, null, 2) + '\n')
  return { fileName, receipt }
}

const ARGS = (dir: string, extra: string[] = [], version = '0.0.1') => [
  '--artifacts', dir,
  '--tag', `v${version}`,
  '--commit', COMMIT,
  '--tag-commit', COMMIT,
  '--report', join(dir, 'report.json'),
  ...extra,
]

describe('parseArgs', () => {
  it('parses the flat flag list', () => {
    expect(parseArgs(['--a', '1', '--b', '2'])).toEqual({ a: '1', b: '2' })
  })

  it('rejects a non-flag token', () => {
    expect(() => parseArgs(['naked'])).toThrow('unexpected argument')
  })

  it('rejects a flag without a value', () => {
    expect(() => parseArgs(['--a'])).toThrow('carries no value')
  })
})

describe('productionContext', () => {
  it('derives every digest from the receipt and the bytes on disk', () => {
    const dir = scratch()
    const bytes = artifactFixture('0.0.1')
    artifactSet(dir, '0.0.1', bytes)
    const context = productionContext({
      receiptPath: join(dir, 'release-candidate.json'),
      artifactsDir: dir,
      tag: 'v0.0.1',
      commit: COMMIT,
      tagCommit: COMMIT,
    })
    expect(context.version).toBe('0.0.1')
    expect(context.integrity).toBe(sha512base64(bytes))
    expect(context.expectProvenance).toBe(true)
    expect(context.assets).toHaveLength(3)
    expect(context.assets[0]).toMatchObject({ primary: true, sha256: sha256hex(bytes) })
    for (const asset of context.assets) {
      expect(existsSync(asset.path)).toBe(true)
    }
    expect(context.releaseBody).toBeUndefined()
  })

  it('carries the release body when notes are given', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    writeFileSync(join(dir, 'notes.md'), '# notes\n')
    const context = productionContext({
      receiptPath: join(dir, 'release-candidate.json'),
      artifactsDir: dir,
      tag: 'v0.0.1',
      commit: COMMIT,
      tagCommit: COMMIT,
      notesPath: join(dir, 'notes.md'),
    })
    expect(context.releaseBody).toBe('# notes\n')
  })

  it('fails closed when the receipt lacks a version', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const receipt = JSON.parse(readFileSync(join(dir, 'release-candidate.json'), 'utf8'))
    delete receipt.source.version
    writeFileSync(join(dir, 'release-candidate.json'), JSON.stringify(receipt))
    expect(() => productionContext({ receiptPath: join(dir, 'release-candidate.json'), artifactsDir: dir, tag: 'v0.0.1', commit: COMMIT, tagCommit: COMMIT })).toThrow('source.version')
  })

  it('fails closed when the receipt lacks integrity', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const receipt = JSON.parse(readFileSync(join(dir, 'release-candidate.json'), 'utf8'))
    delete receipt.artifact.integrity
    writeFileSync(join(dir, 'release-candidate.json'), JSON.stringify(receipt))
    expect(() => productionContext({ receiptPath: join(dir, 'release-candidate.json'), artifactsDir: dir, tag: 'v0.0.1', commit: COMMIT, tagCommit: COMMIT })).toThrow('artifact.integrity')
  })

  it('validates the receipt against the tag, commit, inventory and downloaded bytes', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const receiptPath = join(dir, 'release-candidate.json')
    const base = { receiptPath, artifactsDir: dir, tag: 'v0.0.1', commit: COMMIT, tagCommit: COMMIT }
    const baseline = readFileSync(receiptPath, 'utf8')
    const mutated = (mutate: (receipt: Record<string, any>) => void) => {
      const receipt = JSON.parse(baseline)
      mutate(receipt)
      writeFileSync(receiptPath, JSON.stringify(receipt))
      return () => productionContext(base)
    }
    expect(mutated(receipt => { receipt.source.tag = 'v9.9.9' })).toThrow('does not equal v0.0.1')
    expect(mutated(receipt => { receipt.source.commit = 'd'.repeat(40) })).toThrow('does not equal')
    expect(mutated(receipt => { delete receipt.provenanceExpectation })).toThrow('provenanceExpectation')
    expect(mutated(receipt => { delete receipt.assets })).toThrow('asset inventory')
    expect(mutated(receipt => { receipt.assets = receipt.assets.filter((asset: { role: string }) => asset.role !== 'sbom') })).toThrow('no sbom asset entry')
    expect(mutated(receipt => { receipt.assets = receipt.assets.filter((asset: { role: string }) => asset.role !== 'receipt') })).toThrow('no receipt asset entry')
    expect(mutated(receipt => { receipt.assets.find((asset: { role: string }) => asset.role === 'sbom').sha256 = '0'.repeat(64) })).toThrow('does not verify')
    expect(mutated(receipt => { receipt.schemaVersion = 2 })).toThrow('candidate receipt is invalid')
  })

  it('defaults the receipt path inside the artifacts directory', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const context = productionContext({ artifactsDir: dir, tag: 'v0.0.1', commit: COMMIT, tagCommit: COMMIT })
    expect(context.version).toBe('0.0.1')
  })
})

describe('productionRetry', () => {
  it('escalates exponentially through the injected wait', async () => {
    const waits: number[] = []
    const retry = productionRetry(async ms => { waits.push(ms) })
    expect(retry.attempts).toBe(5)
    await retry.wait(1)
    await retry.wait(3)
    expect(waits).toEqual([2000, 8000])
  })

  it('waits real milliseconds by default', async () => {
    const retry = productionRetry()
    const started = Date.now()
    await retry.wait(0)
    expect(Date.now() - started).toBeLessThan(3000)
  })
})

describe('productionWiring', () => {
  it('requires every mandatory argument', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    for (const flag of ['artifacts', 'tag', 'commit', 'tag-commit', 'report']) {
      const args: Record<string, string> = { artifacts: dir, tag: 'v0.0.1', commit: COMMIT, 'tag-commit': COMMIT, report: 'r' }
      delete args[flag]
      expect(() => productionWiring(args as never, { GITHUB_TOKEN: 't' })).toThrow(`--${flag} is required`)
    }
  })

  it('requires the GitHub token in the environment', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const args = { artifacts: dir, tag: 'v0.0.1', commit: COMMIT, 'tag-commit': COMMIT, report: 'r' }
    expect(() => productionWiring(args as never, {} as never)).toThrow('GITHUB_TOKEN')
    expect(() => productionWiring(args as never, { GITHUB_TOKEN: '' } as never)).toThrow('GITHUB_TOKEN')
  })

  it('wires the production endpoints by default', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const args = { artifacts: dir, tag: 'v0.0.1', commit: COMMIT, 'tag-commit': COMMIT, report: join(dir, 'r.json') }
    const wiring = productionWiring(args as never, { GITHUB_TOKEN: 't' } as never)
    expect(wiring.context.packageName).toBe('dsh-fusion-preset')
    expect(wiring.reportPath).toBe(join(dir, 'r.json'))
    expect(typeof wiring.adapters.npm.publish).toBe('function')
  })

  it('threads the notes argument into the release body', () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    writeFileSync(join(dir, 'notes.md'), '# release notes\n')
    const args = { artifacts: dir, tag: 'v0.0.1', commit: COMMIT, 'tag-commit': COMMIT, report: join(dir, 'r.json'), notes: join(dir, 'notes.md') }
    const wiring = productionWiring(args as never, { GITHUB_TOKEN: 't' } as never)
    expect(wiring.context.releaseBody).toBe('# release notes\n')
  })
})

describe('main end to end', () => {
  async function wiredDouble() {
    const double = await startGitHubDouble()
    const rewrite = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const rewritten = url
        .replace('https://api.github.com', double.base)
        .replace('https://uploads.github.com', double.base)
      return fetch(rewritten, init)
    }
    return { double, rewrite }
  }

  function exactNpmTransport(bytes: Buffer, state: { published: boolean } = { published: true }) {
    const integrity = sha512base64(bytes)
    return (command: string, args: string[]) => {
      if (args[0] === 'view' && args[1] === 'dsh-fusion-preset') {
        const document = state.published
          ? { versions: ['0.0.1'], 'dist-tags': { latest: '0.0.1' } }
          : { versions: [] }
        return { status: 0, stdout: JSON.stringify(document), stderr: '' }
      }
      if (args[0] === 'view' && args[1] === 'dsh-fusion-preset@0.0.1') {
        return {
          status: 0,
          stdout: JSON.stringify({
            'dist.integrity': integrity,
            'dist.tarball': 'https://registry.npmjs.org/dsh-fusion-preset/-/dsh-fusion-preset-0.0.1.tgz',
            '_npmUser.trustedPublisher': { id: 'github' },
            'dist.signatures': [{ keyid: 'x' }],
            'dist.attestations': {
              url: 'https://registry.npmjs.org/-/npm/v1/attestations/dsh-fusion-preset@0.0.1',
              provenance: { predicateType: 'https://slsa.dev/provenance/v1' },
            },
          }),
          stderr: '',
        }
      }
      throw new Error(`unscripted npm invocation: ${args.join(' ')}`)
    }
  }

  /** The sigstore bundle the real registry would serve for this pipeline's publish. */
  function attestationBundle(bytes: Buffer) {
    const sha512hex = createHash('sha512').update(bytes).digest('hex')
    const statement = {
      subject: [{ name: 'pkg:npm/dsh-fusion-preset@0.0.1', digest: { sha512: sha512hex } }],
      predicate: {
        buildDefinition: {
          externalParameters: {
            workflow: {
              repository: 'https://github.com/cherrchen/dsh-fusion-preset',
              path: '.github/workflows/release.yml',
              ref: 'refs/tags/v0.0.1',
            },
          },
          resolvedDependencies: [
            { uri: 'git+https://github.com/cherrchen/dsh-fusion-preset@refs/tags/v0.0.1', digest: { gitCommit: COMMIT } },
          ],
        },
      },
    }
    return JSON.stringify({
      attestations: [
        {
          predicateType: 'https://slsa.dev/provenance/v1',
          bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement), 'utf8').toString('base64') } },
        },
      ],
    })
  }

  function tarballFetch(bytes: Buffer, rewrite: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
    return async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/-/npm/v1/attestations/')) {
        return new Response(attestationBundle(bytes), { status: 200 })
      }
      if (url.startsWith('https://registry.npmjs.org/')) {
        return new Response(bytes, { status: 200 })
      }
      return rewrite(input, init)
    }
  }

  it('stops clean at the bootstrap condition with a failing exit and a written report', async () => {
    const dir = scratch()
    const bytes = artifactFixture('0.0.0')
    artifactSet(dir, '0.0.0', bytes)
    const { double, rewrite } = await wiredDouble()
    const transport = {
      spawn: () => ({ status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found' }),
      fetch: rewrite,
    }
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const retry = { attempts: 1, wait: async () => {} }
    const code = await main(ARGS(dir, [], '0.0.0'), { GITHUB_TOKEN: 't' } as never, retry as never, transport as never)
    expect(code).toBe(1)
    expect(logs.some(line => line.includes('bootstrap-required'))).toBe(true)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.outcome).toBe('bootstrap-required')
    expect(report.provenanceExemption).toBe('v0.0.0-manual-bootstrap')
    expect(report.mutations).toEqual([])
    await new Promise(resolvePromise => double.server.close(resolvePromise))
  }, 30000)

  it('stops as manual when the package is absent for a non-bootstrap version', async () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const { double, rewrite } = await wiredDouble()
    const transport = {
      spawn: () => ({ status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found' }),
      fetch: rewrite,
    }
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const retry = { attempts: 3, wait: async () => {} }
    const code = await main(ARGS(dir), { GITHUB_TOKEN: 't' } as never, retry as never, transport as never)
    expect(code).toBe(1)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.outcome).toBe('manual')
    expect(report.mutations).toEqual([])
    await new Promise(resolvePromise => double.server.close(resolvePromise))
  }, 30000)

  it('runs the full pipeline to a released exit when the world starts absent', async () => {
    const dir = scratch()
    const bytes = artifactFixture('0.0.1')
    artifactSet(dir, '0.0.1', bytes)
    const { double, rewrite } = await wiredDouble()
    const published: string[] = []
    const npmState = { published: false }
    const spawn = (command: string, args: string[]) => {
      if (args[0] === 'publish') {
        published.push(args[1])
        npmState.published = true
        return { status: 0, stdout: '+ dsh-fusion-preset@0.0.1', stderr: '' }
      }
      return exactNpmTransport(bytes, npmState)(command, args)
    }
    const transport = { spawn, fetch: tarballFetch(bytes, rewrite) }
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const retry = { attempts: 2, wait: async () => {} }
    const code = await main(ARGS(dir), { GITHUB_TOKEN: 't' } as never, retry as never, transport as never)
    expect(code).toBe(0)
    expect(logs.some(line => line.includes('outcome released'))).toBe(true)
    expect(published).toHaveLength(1)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.outcome).toBe('released')
    expect(report.mutations).toHaveLength(6)
    expect(report.finalState).toEqual({ npm: 'exact', github: 'published' })
    await new Promise(resolvePromise => double.server.close(resolvePromise))
  }, 30000)

  it('repeats to a zero-mutation noop exit when the world is already exact', async () => {
    const dir = scratch()
    const bytes = artifactFixture('0.0.1')
    const { fileName } = artifactSet(dir, '0.0.1', bytes)
    const { double, rewrite } = await wiredDouble()
    // Seed the exact converged world through the double's own API: a
    // published release already carrying all three exact assets.
    const created = await fetch(`${double.base}/repos/cherrchen/dsh-fusion-preset/releases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tag_name: 'v0.0.1', target_commitish: 'abc123', name: 'v0.0.1', draft: false }),
    })
    const release = await created.json() as { id: number | string }
    for (const name of [fileName, 'sbom.cyclonedx.json', 'release-candidate.json']) {
      await fetch(`${double.base}/repos/cherrchen/dsh-fusion-preset/releases/${String(release.id)}/assets?name=${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: readFileSync(join(dir, name)),
      })
    }
    const transport = {
      spawn: exactNpmTransport(bytes),
      fetch: tarballFetch(bytes, rewrite),
    }
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const retry = { attempts: 2, wait: async () => {} }
    const code = await main(ARGS(dir), { GITHUB_TOKEN: 't' } as never, retry as never, transport as never)
    expect(code).toBe(0)
    expect(logs.some(line => line.includes('outcome noop with 0 mutation(s)'))).toBe(true)
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
    expect(report.outcome).toBe('noop')
    expect(report.mutations).toEqual([])
    await new Promise(resolvePromise => double.server.close(resolvePromise))
  }, 30000)
})

describe('direct invocation of the CLI entry', () => {
  async function invoke(args: string[]) {
    const { vi } = await import('vitest')
    const script = fileURLToPath(new URL('../../scripts/release-publish.mjs', import.meta.url))
    const savedArgv = process.argv
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/release-publish.mjs?direct=' + String(Math.random()))
      await new Promise(resolvePromise => setTimeout(resolvePromise, 50))
    } finally {
      process.argv = savedArgv
    }
    return { errors }
  }

  it('fails clean when the required flags are absent', async () => {
    const { errors } = await invoke([])
    expect(errors.some(line => line.includes('--artifacts is required'))).toBe(true)
  }, 30000)

  it('resolves through the entry chain when preflight stops the run before any network', async () => {
    const dir = scratch()
    artifactSet(dir, '0.0.1', artifactFixture('0.0.1'))
    const logs: string[] = []
    const { vi } = await import('vitest')
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const savedToken = process.env.GITHUB_TOKEN
    process.env.GITHUB_TOKEN = 'test-token'
    // The deliberate tag-commit mismatch fails preflight before the first
    // remote read — the run resolves through the entry promise chain with no
    // network.
    const args = ARGS(dir).map((value, index) => (index === 7 ? 'd'.repeat(40) : value))
    try {
      const script = fileURLToPath(new URL('../../scripts/release-publish.mjs', import.meta.url))
      const savedArgv = process.argv
      process.argv = [process.execPath, script, ...args]
      process.exitCode = undefined
      vi.resetModules()
      try {
        await import('../../scripts/release-publish.mjs?direct=' + String(Math.random()))
        await new Promise(resolvePromise => setTimeout(resolvePromise, 200))
      } finally {
        process.argv = savedArgv
      }
    } finally {
      if (savedToken === undefined) delete process.env.GITHUB_TOKEN
      else process.env.GITHUB_TOKEN = savedToken
    }
    expect(logs.some(line => line.includes('preflight-failure'))).toBe(true)
  }, 30000)

  it('formats even a non-Error rejection as a clean message', async () => {
    const { vi } = await import('vitest')
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      readFileSync: () => { throw new String('primitive read failure') },
    }))
    const dir = scratch()
    const savedToken = process.env.GITHUB_TOKEN
    process.env.GITHUB_TOKEN = 'test-token'
    try {
      const { errors } = await invoke(ARGS(dir))
      await new Promise(resolvePromise => setTimeout(resolvePromise, 50))
      expect(errors.some(line => line.includes('primitive read failure'))).toBe(true)
    } finally {
      if (savedToken === undefined) delete process.env.GITHUB_TOKEN
      else process.env.GITHUB_TOKEN = savedToken
      vi.doUnmock('node:fs')
    }
  }, 30000)
})
