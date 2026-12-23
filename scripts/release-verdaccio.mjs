/**
 * release-verdaccio — the local npm registry harness.
 *
 * Verdaccio is the real npm protocol peer of the recovery evidence: not a
 * clone of npmjs.com (its dist-tag semantics diverge, it produces no
 * provenance — both recorded as evidence limitations) but a genuine
 * registry implementation that real npm/pnpm clients speak the real
 * publish/install protocol with. This harness manages it as an independent
 * child process with ephemeral storage and an ephemeral port: config
 * generation, startup readiness polling, user registration for the auth
 * token, and teardown that actually reaps the child. Nothing it does ever
 * touches the workspace or the user's npm configuration — the registry
 * URL and the token travel inside the harness objects alone, because an
 * ambient `.npmrc` leak is exactly how rehearsal state contaminates real
 * development.
 *
 * @module scripts/release-verdaccio
 */

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const VERDACCIO_BIN = join('node_modules', 'verdaccio', 'bin', 'verdaccio')

/** The harness config document: no ambient anything, ever. */
export function verdaccioConfig(storage) {
  return [
    `storage: ${storage}`,
    'auth:',
    '  htpasswd:',
    `    file: ${join(storage, 'htpasswd')}`,
    '    max_users: 10',
    // No uplink: the rehearsal registry is fully local and offline. A
    // package-absent lookup answers 404 from the harness itself instead of
    // depending on a live npmjs.org round-trip, so the matrix never flakes
    // on external network latency or availability.
    'uplinks: {}',
    'packages:',
    '  \'**\':',
    '    access: $all',
    '    publish: $all',
    'log:',
    '  type: stdout',
    '  format: pretty',
    '  level: warn',
    '',
  ].join('\n')
}

/** The npmrc content scoped to exactly one harness registry. */
export function harnessNpmrc(port, token) {
  return [
    `//127.0.0.1:${String(port)}/:_authToken=${token}`,
    `registry=http://127.0.0.1:${String(port)}/`,
    '',
  ].join('\n')
}

/** Poll until the registry answers its ping endpoint or the budget ends. */
export async function waitForRegistry(url, options) {
  // Verdaccio is a real process starting under whatever parallel load the
  // suite carries; the readiness budget is generous enough for a loaded CI
  // runner while still bounded.
  const attempts = options.attempts ?? 300
  const delay = options.delayMs ?? 100
  const fetchImpl = options.fetch ?? fetch
  const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(`${url}/-/ping`)
      if (response.ok) return
    } catch {
      // Not yet — the process is still booting.
    }
    await sleep(delay)
  }
  throw new Error(`verdaccio at ${url} did not become ready within ${String(attempts)} attempts`)
}

/** Register the harness user and return its bearer token. */
export async function registerUser(url, credentials, options = {}) {
  const fetchImpl = options.fetch ?? fetch
  const response = await fetchImpl(`${url}/-/user/org.couchdb.user:${credentials.name}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: credentials.name, password: credentials.password }),
  })
  if (!response.ok) throw new Error(`user registration failed with HTTP ${String(response.status)}`)
  const body = await response.json()
  if (typeof body.token !== 'string' || body.token === '') throw new Error('user registration returned no token')
  return body.token
}

/**
 * Start one ephemeral verdaccio. Returns the harness handle: the registry
 * URL, the npmrc path the clients authenticate with, the credentials, and
 * `stop()` — which kills the child and waits for it to actually die, so
 * no rehearsal ever leaves a registry behind.
 */
export async function startVerdaccio(options) {
  const directory = options.directory
  mkdirSync(join(directory, 'storage'), { recursive: true })
  const configPath = join(directory, 'verdaccio.yaml')
  writeFileSync(configPath, verdaccioConfig(join(directory, 'storage')))
  const port = options.port
  const url = `http://127.0.0.1:${String(port)}`
  const child = (options.spawnProcess ?? spawn)(process.execPath, [VERDACCIO_BIN, '--config', configPath, '--listen', `127.0.0.1:${String(port)}`], {
    cwd: options.root,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  const errors = []
  child.stderr.on('data', chunk => errors.push(String(chunk)))
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    await new Promise(resolvePromise => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolvePromise(undefined)
        return
      }
      child.once('exit', () => resolvePromise(undefined))
      setTimeout(resolvePromise, 2000)
    })
  }
  try {
    await waitForRegistry(url, options)
  } catch (error) {
    await stop()
    // waitForRegistry only ever throws its own Error — the message access is safe.
    throw new Error(`${error.message}\nverdaccio stderr: ${errors.join('').slice(0, 400)}`)
  }
  const token = await registerUser(url, options.credentials, options)
  const userconfig = join(directory, 'client.npmrc')
  writeFileSync(userconfig, harnessNpmrc(port, token))
  return { url, port, token, userconfig, child, stop }
}
