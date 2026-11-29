/**
 * types:packed — does the PUBLISHED tarball type-check from outside the repo?
 *
 * Declarations assembled from workspace `tsc` output are only useful if a
 * consumer can resolve them without the monorepo: no root `paths`, no private
 * package links, no checkout-relative files. This gate packs the bundle,
 * installs the tarball plus every fixed peer dependency into an independent
 * temporary project outside the repository, and compiles a strict TypeScript
 * consumer that imports all seven public entries, a representative Host class,
 * Contracts types, the Client interface and the Cordis/DSH module augmentation.
 *
 * `skipLibCheck` is NOT used to hide problems in this package: a first pass
 * compiles with it disabled. Diagnostics located in `node_modules/dsh-fusion-mode`
 * always fail the gate; diagnostics coming only from upstream DSH declaration
 * files are recorded verbatim as an upstream limitation, and a second pass with
 * `skipLibCheck` then proves that this package's own declarations still resolve.
 *
 * @module scripts/check-packed-types
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packTarball } from './check-pack.mjs'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'bundle')
const KEEP = process.env.DSH_TYPES_KEEP === '1'

/** The dev pin of the DSH release the contract targets. */
const ROOT_DEV = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).devDependencies ?? {}

/** One exact version for a peer range: prefer the dev pin, else the lower bound. */
function peerVersion(name, range) {
  const pin = ROOT_DEV[name]
  if (typeof pin === 'string' && (range.includes(pin.replace(/^[~^]/u, '')) || range.includes(pin))) return pin.replace(/^[~^]/u, '')
  const first = range.split('||')[0].trim()
  return first.replace(/^[~^]/u, '')
}

/** Run one command and return its captured result. */
function run(command, args, options) {
  const started = Date.now()
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  return { ...result, elapsed: Date.now() - started }
}

/** The consumer program: every public entry plus the augmentations. */
const CONSUMER = `import type { Context } from '@deepseek-ai/cordis'
import type { MessageSourceMap } from '@deepseek-ai/dsh-llm'
import {
  DshFusionModeService,
  FusionCoordinator,
  FusionDatabase,
  FusionStore,
  assertSupportedInstallation,
  sessionIdOf,
} from 'dsh-fusion-mode'
import type { DomainSnapshot, TrustedActor } from 'dsh-fusion-mode'
import Service from 'dsh-fusion-mode/service'
import * as compat from 'dsh-fusion-mode/compat'
import * as mode from 'dsh-fusion-mode/mode'
import * as role from 'dsh-fusion-mode/role'
import * as collabTools from 'dsh-fusion-mode/collab-tools'
import * as client from 'dsh-fusion-mode/client'

// -- representative public values and types -------------------------------
const serviceCtor: typeof DshFusionModeService = DshFusionModeService
const serviceEntry: typeof Service = Service
const coordinator: typeof FusionCoordinator = FusionCoordinator
const database: typeof FusionDatabase = FusionDatabase
const store: typeof FusionStore = FusionStore
const gate: typeof assertSupportedInstallation = assertSupportedInstallation
const sid: typeof sessionIdOf = sessionIdOf
const compatApply: typeof compat.apply = compat.apply
const modeApply: typeof mode.apply = mode.apply
const roleApply: typeof role.apply = role.apply
const collabApply: typeof collabTools.apply = collabTools.apply
const clientApply: typeof client.apply = client.apply
const locale: string = client.LOCALE_NAMESPACE
const snapshot: DomainSnapshot['collaboration'] = null
const actor: TrustedActor['role'] = 'lead'

// -- DSH / Cordis module augmentation -------------------------------------
declare const ctx: Context
const augmented: Context['dshFusionMode'] = ctx.dshFusionMode
const compatService: Context['dshFusionModeCompat'] = ctx.dshFusionModeCompat
const handoff: MessageSourceMap['fusion-handoff'] = { kind: 'fusion-handoff', handoffId: 'handoff-1' }
type ServiceOnContext = Context['dshFusionMode']
type CompatOnContext = Context['dshFusionModeCompat']

export const probe = [
  serviceCtor,
  serviceEntry,
  coordinator,
  database,
  store,
  gate,
  sid,
  compatApply,
  modeApply,
  roleApply,
  collabApply,
  clientApply,
  locale,
  snapshot,
  actor,
  augmented,
  compatService,
  handoff,
] as const

export type Probes = [ServiceOnContext, CompatOnContext]
`

/** The consumer tsconfig: strict NodeNext, no repo paths, no skipLibCheck. */
const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'ES2024',
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    lib: ['ES2024', 'DOM', 'DOM.Iterable'],
    types: ['node'],
    strict: true,
    skipLibCheck: false,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    noEmit: true,
  },
  include: ['consumer.ts'],
}, null, 2) + '\n'

/** Parse tsc diagnostics into { inPackage, upstream, other } lists. */
function classifyDiagnostics(output) {
  const lines = output.split('\n').filter(line => /^[^\s].*\(\d+,\d+\): error TS/u.test(line))
  const inPackage = []
  const upstream = []
  const consumer = []
  for (const line of lines) {
    if (line.includes('node_modules/dsh-fusion-mode/')) inPackage.push(line)
    else if (line.startsWith('consumer.ts(')) consumer.push(line)
    else upstream.push(line)
  }
  return { inPackage, upstream, consumer, total: lines.length }
}

function main() {
  if (!existsSync(join(BUNDLE_DIR, 'lib', 'index.d.ts'))) {
    console.error('[types:packed] declarations are missing — run `pnpm build` first')
    process.exit(1)
  }
  const bundleManifest = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8'))
  const peerSpecs = Object.entries(bundleManifest.peerDependencies ?? {}).map(([name, range]) => name + '@' + peerVersion(name, range))
  // Dev-toolchain ranges stay ranges: the consumer needs a Node type package
  // new enough to declare `node:sqlite` (the plugin's SQLite authority), and a
  // hard pin to the oldest range member would test the wrong contract.
  const extra = [
    'typescript@' + (ROOT_DEV.typescript ?? '^6.0.3'),
    '@types/node@' + (ROOT_DEV['@types/node'] ?? '^22.0.0'),
    'react@' + (ROOT_DEV.react ?? '^18.3.1'),
    '@types/react@' + (ROOT_DEV['@types/react'] ?? '~18.3.31'),
    '@types/react-dom@' + (ROOT_DEV['@types/react-dom'] ?? '~18.3.7'),
  ]

  const root = mkdtempSync(join(tmpdir(), 'dsh-types-packed-'))
  const consumerDir = join(root, 'consumer')
  const cacheDir = join(root, 'npm-cache')
  const logsDir = join(root, 'npm-logs')
  let failure = null
  try {
    mkdirSync(consumerDir, { recursive: true })
    mkdirSync(cacheDir, { recursive: true })
    mkdirSync(logsDir, { recursive: true })
    const packDir = join(root, 'pack')
    mkdirSync(packDir, { recursive: true })
    const { tarball } = packTarball(packDir)
    console.log('[types:packed] tarball=' + tarball + ' size=' + String(Math.round(readFileSync(tarball).length / 1024)) + 'KB')

    const env = {
      ...process.env,
      NPM_CONFIG_CACHE: cacheDir,
      NPM_CONFIG_LOGS_DIR: logsDir,
      NPM_CONFIG_AUDIT: 'false',
      NPM_CONFIG_FUND: 'false',
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    }
    const install = run('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', tarball, ...peerSpecs, ...extra], {
      cwd: consumerDir,
      env,
    })
    if (install.status !== 0) {
      throw new Error('npm install failed (exit ' + String(install.status) + '):\n' + String(install.stderr ?? '').slice(-3000))
    }
    writeFileSync(join(consumerDir, 'package.json'), JSON.stringify({ name: 'dsh-fusion-mode-types-consumer', private: true, type: 'module' }, null, 2) + '\n')
    writeFileSync(join(consumerDir, 'tsconfig.json'), TSCONFIG)
    writeFileSync(join(consumerDir, 'consumer.ts'), CONSUMER)
    console.log('[types:packed] installed tarball + ' + String(peerSpecs.length) + ' peers + toolchain in an independent project')

    const tsc = join(consumerDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
    const strict = run(tsc, ['-p', 'tsconfig.json'], { cwd: consumerDir })
    if (strict.status !== 0) {
      const diagnostics = classifyDiagnostics(String(strict.stdout ?? '') + String(strict.stderr ?? ''))
      if (diagnostics.inPackage.length > 0) {
        throw new Error('the published declarations do not type-check (' + String(diagnostics.inPackage.length) + ' diagnostics in dsh-fusion-mode):\n' + diagnostics.inPackage.slice(0, 12).join('\n'))
      }
      if (diagnostics.consumer.length > 0) {
        throw new Error('the consumer program itself is invalid (test bug, not a package bug):\n' + diagnostics.consumer.slice(0, 8).join('\n'))
      }
      if (diagnostics.upstream.length === 0) {
        throw new Error('consumer compilation failed with unclassified diagnostics:\n' + String(strict.stdout ?? '') + String(strict.stderr ?? ''))
      }
      console.log('[types:packed] upstream declaration diagnostics (recorded limitation, not this package): ' + String(diagnostics.upstream.length))
      for (const line of diagnostics.upstream.slice(0, 5)) console.log('  upstream: ' + line)
      const relaxed = run(tsc, ['-p', 'tsconfig.json', '--skipLibCheck'], { cwd: consumerDir })
      if (relaxed.status !== 0) {
        const relaxedDiagnostics = classifyDiagnostics(String(relaxed.stdout ?? '') + String(relaxed.stderr ?? ''))
        throw new Error('with skipLibCheck the consumer still reports ' + String(relaxedDiagnostics.inPackage.length + relaxedDiagnostics.consumer.length) + ' diagnostics in this package or its consumer:\n' + [...relaxedDiagnostics.inPackage, ...relaxedDiagnostics.consumer].slice(0, 12).join('\n'))
      }
      console.log('[types:packed] OK with skipLibCheck: this package resolves and exposes the expected surface')
    } else {
      console.log('[types:packed] strict consumer type-check passed with skipLibCheck disabled')
    }
    console.log('[types:packed] all seven public entries, representative types and module augmentation resolved')
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error)
  } finally {
    if (KEEP) console.log('[types:packed] kept ' + root)
    else rmSync(root, { recursive: true, force: true })
  }
  if (failure !== null) {
    console.error('[types:packed] FAIL ' + failure)
    process.exit(1)
  }
}

try {
  main()
} catch (error) {
  console.error('[types:packed] FAIL ' + (error instanceof Error ? error.message : String(error)))
  process.exit(1)
}
