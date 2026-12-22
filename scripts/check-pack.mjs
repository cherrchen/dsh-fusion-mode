/**
 * pack:check — is the tarball `pnpm pack` produces actually installable?
 *
 * The release publishes exactly this archive, and every smoke asserts the
 * CHECKOUT works; a build that drops a shared chunk, a `cordis.patch.yml` row
 * whose module was never emitted, or an `exports` entry pointing at a missing
 * `types` file all ship broken while every test stays green. This check packs
 * the repository into a temporary directory, reads the tarball PORTABLY (a
 * gzip+tar reader in this file — no GNU `tar` dependency, so the same check
 * runs on Windows CI), and asserts:
 *
 * - the metadata and entry files the bundle contract names are present;
 * - every `default`/`types` file `package.json` `exports` advertises exists;
 * - every module a `cordis.patch.yml` row resolves inside THIS package exists;
 * - every relative `import`/`from` specifier in every packed `lib/*.js`
 *   resolves to a packed file (a missing shared chunk fails loudly);
 * - the complete member list is printed for the log.
 *
 * @module scripts/check-pack
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { parse } from 'yaml'

/** Repository root (this file lives in `scripts/`). */
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'bundle')
const PACKAGE_NAME = 'dsh-fusion-mode'

/** Members every bundle must ship — the contract a smoke asserts indirectly. */
const REQUIRED = [
  'package/package.json',
  'package/cordis.patch.yml',
  'package/README.md',
  'package/README.en.md',
  'package/CHANGELOG.md',
  'package/CHANGELOG.en.md',
  'package/LICENSE',
  'package/NOTICE',
  'package/lib/index.js',
  'package/lib/client.js',
  'package/lib/index.d.ts',
  'package/lib/client.d.ts',
]

/**
 * Run `pnpm pack` into `dir` and return the generated tarball's path.
 * The tarball name comes from the directory listing, not stdout parsing.
 */
export function packTarball(dir = mkdtempSync(join(tmpdir(), 'dsh-pack-')), packageDir = BUNDLE_DIR) {
  // Node refuses to spawn Windows `.cmd` shims without a shell, so prefer the
  // package manager entry pnpm itself exported to this script run.
  const execPath = process.env.npm_execpath ?? ''
  const args = ['pack', '--pack-destination', dir]
  const options = { cwd: packageDir, encoding: 'utf8' }
  const packed = /\.[cm]?js$/u.test(execPath) ? spawnSync(process.execPath, [execPath, ...args], options)
    : execPath !== '' ? spawnSync(execPath, args, options)
      : spawnSync('pnpm', args, { ...options, shell: process.platform === 'win32' })
  if (packed.status !== 0) {
    throw new Error(`pnpm pack failed (exit ${String(packed.status)}${packed.error ? `, ${packed.error.message}` : ''}):\n${packed.stdout ?? ''}${packed.stderr ?? ''}`)
  }
  const tarball = readdirSync(dir).find(name => name.endsWith('.tgz'))
  if (tarball === undefined) throw new Error(`pnpm pack produced no .tgz in ${dir}:\n${packed.stdout}${packed.stderr}`)
  return { dir, tarball: join(dir, tarball) }
}

/** Parse one pax extended-header body for its `path=` record. */
function paxPathOf(body) {
  const text = body.toString('utf8')
  let cursor = 0
  while (cursor < text.length) {
    const space = text.indexOf(' ', cursor)
    if (space < 0) break
    const length = Number.parseInt(text.slice(cursor, space), 10)
    if (!Number.isFinite(length) || length <= 0) break
    const record = text.slice(space + 1, cursor + length - 1)
    cursor += length
    if (record.startsWith('path=')) return record.slice(5)
  }
  return undefined
}

/**
 * A minimal gzip+tar reader covering ustar, GNU longnames and pax paths —
 * everything a `pnpm pack` archive can contain. Returns `Map<name, Buffer>`.
 */
export function readTarGz(file) {
  const data = gunzipSync(readFileSync(file))
  const entries = new Map()
  let offset = 0
  let pendingName
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const size = Number.parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8)
    const type = String.fromCharCode(header[156])
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
    const body = data.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') { pendingName = paxPathOf(body); continue }
    if (type === 'L') { pendingName = body.toString('utf8').replace(/\0.*$/s, ''); continue }
    const full = pendingName ?? (prefix === '' ? name : `${prefix}/${name}`)
    pendingName = undefined
    entries.set(full, body)
  }
  return entries
}

/** Cross-platform identity digests for one packed tarball. */
export function artifactIdentity(file) {
  const compressed = readFileSync(file)
  const uncompressed = gunzipSync(compressed)
  const members = readTarGz(file)
  const names = [...members.keys()].sort()
  const manifestText = names.map(name => `${createHash('sha256').update(members.get(name)).digest('hex')}  ${name}`).join('\n') + '\n'
  const keyMembers = {}
  for (const name of ['package/package.json', 'package/lib/index.js', 'package/lib/client.js']) {
    if (members.has(name)) keyMembers[name] = createHash('sha256').update(members.get(name)).digest('hex')
  }
  return {
    compressedSha256: createHash('sha256').update(compressed).digest('hex'),
    compressedBytes: compressed.length,
    compressedSha512: createHash('sha512').update(compressed).digest('hex'),
    // The exact string npm records as `dist.integrity` for this gzip: the
    // remote read-back oracle compares it without repacking anything.
    integrity: `sha512-${createHash('sha512').update(compressed).digest('base64')}`,
    uncompressedSha256: createHash('sha256').update(uncompressed).digest('hex'),
    uncompressedBytes: uncompressed.length,
    memberCount: names.length,
    memberManifestSha256: createHash('sha256').update(manifestText).digest('hex'),
    keyMembers,
  }
}

/**
 * The explicit `--tarball <path>` a packed gate should check instead of
 * packing its own — the release candidate verifies ONE pre-packed artifact
 * through every gate. Returns undefined when the flag is absent, so the
 * default development behaviour (self-pack) is unchanged.
 */
export function tarballArgument(argv) {
  const index = argv.indexOf('--tarball')
  if (index < 0) return undefined
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--')) throw new Error('--tarball requires a tarball path')
  return value
}

/** Every `default`/`types` target `exports` advertises, recursively. */
function exportTargets(exportsField) {
  const targets = []
  const walk = value => {
    if (typeof value === 'string') { targets.push(value); return }
    if (value !== null && typeof value === 'object') {
      for (const [key, nested] of Object.entries(value)) {
        if (key === 'default' || key === 'types' || typeof nested === 'object') walk(nested)
      }
    }
  }
  walk(exportsField)
  return targets
}

/**
 * Resolve a patch row's `name` to the file it loads inside THIS package —
 * the bare name reads `exports['.']`, a subpath reads `exports['./sub']`.
 * Other packages' rows are not this tarball's business.
 */
function moduleTarget(name, pkg) {
  if (name !== PACKAGE_NAME && !name.startsWith(`${PACKAGE_NAME}/`)) return undefined
  const subpath = name === PACKAGE_NAME ? '.' : `.${name.slice(PACKAGE_NAME.length)}`
  const entry = pkg.exports?.[subpath] ?? (subpath === '.' ? pkg.main : undefined)
  const file = typeof entry === 'string' ? entry : entry?.default
  return file === undefined ? undefined : `package/${file.replace(/^\.\//, '')}`
}

/** Every specifier a packed ESM file references. */
export function importSpecifiers(source) {
  const found = []
  for (const match of source.matchAll(/(?:import|export)[^'"]*?\bfrom\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    found.push(match[1] ?? match[2] ?? match[3] ?? match[4])
  }
  return found
}

/** `a.js`, `a.json`, or `a/index.js`-style resolution inside the member set. */
function resolveMember(from, specifier, members) {
  const base = posix.join(posix.dirname(from), specifier)
  for (const candidate of [base, `${base}.js`, `${base}.json`, `${base}/index.js`]) {
    if (members.has(candidate)) return candidate
  }
  return undefined
}

/** Declaration resolution: a `.js` specifier resolves through its `.d.ts` twin. */
export function resolveDtsMember(from, specifier, members) {
  const base = posix.join(posix.dirname(from), specifier)
  const candidates = []
  if (base.endsWith('.js')) candidates.push(base.slice(0, -3) + '.d.ts')
  else if (base.endsWith('.d.ts')) candidates.push(base)
  else candidates.push(base + '.d.ts')
  candidates.push(base + '/index.d.ts')
  for (const candidate of candidates) {
    if (members.has(candidate)) return candidate
  }
  return undefined
}

/** Every module specifier of one packed declaration file (imports, exports, import types). */
export function declarationSpecifiers(source) {
  const found = []
  for (const match of source.matchAll(/(?:import|export)[^'"]*?\bfrom\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s*\(\s*['"]([^'"]+)['"]/g)) {
    found.push(match[1] ?? match[2] ?? match[3] ?? match[4])
  }
  return found
}

/** Package name of one bare module specifier. */
export function barePackageName(specifier) {
  if (specifier.startsWith('node:')) return 'node'
  if (!specifier.startsWith('@')) return specifier.split('/')[0] ?? specifier
  return specifier.split('/').slice(0, 2).join('/')
}

/** Pack and check the owned temporary archive. */
export function main(pack = packTarball) {
  const failures = []
  const assert = (ok, message) => { if (!ok) failures.push(message) }

  const { dir, tarball } = pack()
  try {
    const members = readTarGz(tarball)
    const names = [...members.keys()].sort()
    const identity = artifactIdentity(tarball)
    console.log(`[pack:check] ${tarball}`)
    console.log(`[pack:check] artifact identity: ${JSON.stringify(identity)}`)
    console.log(`[pack:check] ${names.length} members:`)
    for (const name of names) console.log(`  ${name}`)

    for (const required of REQUIRED) assert(members.has(required), `missing required member ${required}`)

    const manifestEntry = members.get('package/package.json')
    if (manifestEntry === undefined) {
      console.error('[pack:check] no package/package.json — cannot continue')
      return 1
    }
    const pkg = JSON.parse(manifestEntry.toString('utf8'))

    for (const target of exportTargets(pkg.exports)) {
      if (!target.startsWith('./')) continue
      assert(members.has(`package/${target.slice(2)}`), `exports target ${target} is not in the tarball`)
    }

    const patchEntry = members.get('package/cordis.patch.yml')
    if (patchEntry !== undefined) {
      const patch = parse(patchEntry.toString('utf8'))
      const rows = [...(patch.insert ?? []), ...(patch.append ?? []), ...(patch.prepend ?? [])]
      for (const row of rows) {
        if (typeof row?.name !== 'string') continue
        const target = moduleTarget(row.name, pkg)
        if (target === undefined) {
          if (row.name === PACKAGE_NAME || row.name.startsWith(`${PACKAGE_NAME}/`)) {
            failures.push(`cordis.patch.yml row ${row.id ?? row.name} names ${row.name}, which has no resolvable exports entry`)
          }
          continue
        }
        assert(members.has(target), `cordis.patch.yml row ${row.id ?? row.name} resolves to missing ${target}`)
      }
    }

    // The published package must not depend on any private workspace package:
    // they are build inputs that tsdown inlines, not runtime dependencies.
    for (const name of names.filter(entry => /^package\/lib\/[^/]+\.js$/.test(entry))) {
      for (const specifier of importSpecifiers(members.get(name).toString('utf8'))) {
        if (specifier.startsWith('@dsh-fusion-mode/')) {
          failures.push(`${name} imports private workspace package ${specifier}`)
        }
      }
    }

    // Follow the import graph from EVERY packed lib/*.js entry: a chunk the
    // bundler emitted but `files` dropped must fail here, not at the user's
    // first `dsh plugin add`.
    const queue = names.filter(name => /^package\/lib\/[^/]+\.js$/.test(name))
    const visited = new Set()
    while (queue.length > 0) {
      const name = queue.pop()
      if (visited.has(name)) continue
      visited.add(name)
      for (const specifier of importSpecifiers(members.get(name).toString('utf8'))) {
        if (!specifier.startsWith('.')) continue
        const resolved = resolveMember(name, specifier, members)
        assert(resolved !== undefined, `${name} imports ${specifier}, which is not in the tarball`)
        if (resolved !== undefined && resolved.endsWith('.js') && !visited.has(resolved)) queue.push(resolved)
      }
    }

    // ---- declaration closure: the published types must be self-contained ----
    const declaredPackages = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
    ])
    const dtsNames = names.filter(entry => /^package\/lib\/.+\.d\.ts$/.test(entry))
    assert(dtsNames.length >= 8, `declaration files are missing from the tarball (found ${String(dtsNames.length)})`)
    const dtsQueue = [...dtsNames]
    const dtsVisited = new Set()
    while (dtsQueue.length > 0) {
      const name = dtsQueue.pop()
      if (dtsVisited.has(name)) continue
      dtsVisited.add(name)
      const source = members.get(name).toString('utf8')
      if (source.includes('@dsh-fusion-mode/')) failures.push(`${name} references a private workspace package`)
      if (source.includes(REPO_ROOT) || /(?:^|[\s'"])\/(?:Users|home|tmp|var|private)\//u.test(source)) {
        failures.push(`${name} contains an absolute filesystem path`)
      }
      for (const specifier of declarationSpecifiers(source)) {
        if (specifier.startsWith('.')) {
          if (/\.tsx?$/u.test(specifier)) {
            failures.push(`${name} keeps a source extension in a published declaration: ${specifier}`)
            continue
          }
          const resolved = resolveDtsMember(name, specifier, members)
          assert(resolved !== undefined, `${name} references ${specifier}, which is not in the tarball`)
          if (resolved !== undefined && !dtsVisited.has(resolved)) dtsQueue.push(resolved)
          continue
        }
        const packageName = barePackageName(specifier)
        if (packageName === 'node') continue
        assert(declaredPackages.has(packageName), `${name} references undeclared external type dependency ${packageName}`)
      }
    }

    if (failures.length > 0) {
      for (const failure of failures) console.error(`[pack:check] FAIL ${failure}`)
      console.error(`[pack:check] ${failures.length} missing member(s)`)
      return 1
    }
    console.log('[pack:check] the packed artifact is complete')
    return 0
  } finally {
    // A `--tarball` candidate is borrowed evidence: the release pipeline owns
    // its lifetime, so only a self-packed temporary directory is removed here.
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
}

// `smoke:packed` imports packTarball; only check when invoked directly.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const requested = tarballArgument(process.argv)
  process.exitCode = requested === undefined ? main() : main(() => ({ dir: undefined, tarball: resolve(requested) }))
}
