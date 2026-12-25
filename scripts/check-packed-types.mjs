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
 * compiles with it disabled. Diagnostics are classified instead of being
 * silently excused:
 *
 * - a diagnostic located in `node_modules/dsh-fusion-preset/` always fails the
 *   gate — that is this package's own published declaration closure;
 * - a diagnostic in the consumer program always fails the gate — that is the
 *   gate's own bug, not evidence about the package;
 * - an upstream diagnostic is tolerated only when the SAME compiler, tsconfig,
 *   TypeScript version and peer set reproduce it for a control consumer that
 *   imports the upstream packages directly and never imports this plugin. The
 *   control program is the exact baseline: a diagnostic that appears only when
 *   this plugin's declarations are present is attributable to the plugin and
 *   fails the gate, and an unattributable diagnostic fails as unknown.
 *
 * A second pass with `skipLibCheck` then proves that this package's own
 * declarations still resolve even when an upstream declaration problem exists.
 *
 * @module scripts/check-packed-types
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packTarball, tarballArgument } from './check-pack.mjs'
import { npmInvocation } from './lib/npm-cli.mjs'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'bundle')
const KEEP = process.env.DSH_TYPES_KEEP === '1'

/** The dev pin of the DSH release the contract targets. */
const ROOT_DEV = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).devDependencies ?? {}

/** One exact version for a peer range: prefer the dev pin, else the lower bound. */
export function peerVersion(name, range) {
  // All DSH peers, including client-only packages absent from ROOT_DEV,
  // must come from the selected Host tree. npm checks their peer constraints.
  if (name.startsWith('@deepseek-ai/dsh-')) return ROOT_DEV['@deepseek-ai/dsh']
  if (name === '@deepseek-ai/cordis') return ROOT_DEV[name]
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
  DshFusionPresetService,
  FusionCoordinator,
  FusionDatabase,
  FusionStore,
  assertSupportedInstallation,
  sessionIdOf,
} from 'dsh-fusion-preset'
import type { DomainSnapshot, TrustedActor } from 'dsh-fusion-preset'
import Service from 'dsh-fusion-preset/service'
import * as compat from 'dsh-fusion-preset/compat'
import * as mode from 'dsh-fusion-preset/mode'
import * as role from 'dsh-fusion-preset/role'
import * as collabTools from 'dsh-fusion-preset/collab-tools'
import * as client from 'dsh-fusion-preset/client'

// -- representative public values and types -------------------------------
const serviceCtor: typeof DshFusionPresetService = DshFusionPresetService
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
const augmented: Context['dshFusionPreset'] = ctx.dshFusionPreset
const compatService: Context['dshFusionPresetCompat'] = ctx.dshFusionPresetCompat
const handoff: MessageSourceMap['fusion-handoff'] = { kind: 'fusion-handoff', handoffId: 'handoff-1' }
type ServiceOnContext = Context['dshFusionPreset']
type CompatOnContext = Context['dshFusionPresetCompat']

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

/**
 * The control consumer: the same strict compilation against the same installed
 * peers, but without importing this plugin at all. Any diagnostic it reports is
 * inherent to the upstream declaration set; any diagnostic the plugin consumer
 * reports beyond this set is attributable to this package.
 */
const CONTROL_CONSUMER = `import type { Context } from '@deepseek-ai/cordis'
import type { MessageSourceMap } from '@deepseek-ai/dsh-llm'
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types'
import type { ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import type { Agent } from '@deepseek-ai/dsh-agent'

declare const ctx: Context
declare const agent: Agent
declare const request: ApprovalRequest
declare const event: SessionEventMap['approval/asked']
const source: MessageSourceMap['user-approval'] = { kind: 'user-approval' }
export const controlProbe = [ctx, agent, request, event, source] as const
`

/** The strict compiler options shared by the plugin consumer and the control. */
const COMPILER_OPTIONS = {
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
}

/** The consumer tsconfig: strict NodeNext, no repo paths, no skipLibCheck. */
const TSCONFIG = JSON.stringify({ compilerOptions: COMPILER_OPTIONS, include: ['consumer.ts'] }, null, 2) + '\n'

/** The control tsconfig: the same conditions without importing this plugin. */
const CONTROL_TSCONFIG = JSON.stringify({ compilerOptions: COMPILER_OPTIONS, include: ['control.ts'] }, null, 2) + '\n'

/**
 * Normalize one tsc diagnostic line so two compilations in different temporary
 * directories compare equal.
 * @param line - raw tsc diagnostic line.
 * @returns `<path>(<line>,<col>): error TS<code>: <message>` without a temp root.
 */
export function normalizeDiagnostic(line) {
  return line.replace(/^\/.*?(?=node_modules\/)/u, '').replace(/^[A-Za-z]:.*?(?=node_modules\/)/u, '')
}

/**
 * Parse tsc diagnostics into classified lists.
 * @param output - captured tsc output.
 * @returns diagnostics grouped by location and an unknown bucket.
 */
export function classifyDiagnostics(output) {
  const lines = output.split('\n').filter(line => /^[^\s].*\(\d+,\d+\): error TS/u.test(line))
  const inPackage = []
  const upstream = []
  const consumer = []
  const unknown = []
  for (const line of lines) {
    if (line.includes('node_modules/dsh-fusion-preset/')) inPackage.push(line)
    else if (/^consumer\.ts\(/u.test(line) || /^control\.ts\(/u.test(line) || /^tsconfig\.json\(/u.test(line)) consumer.push(line)
    else if (line.includes('node_modules/')) upstream.push(normalizeDiagnostic(line))
    else unknown.push(line)
  }
  return { inPackage, upstream, consumer, unknown, total: lines.length }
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
    // `--tarball <path>` checks the one pre-packed release candidate instead
    // of packing its own: every release gate must verify the SAME file.
    const requested = tarballArgument(process.argv)
    let tarball
    if (requested === undefined) {
      const packDir = join(root, 'pack')
      mkdirSync(packDir, { recursive: true })
      tarball = packTarball(packDir).tarball
    } else {
      tarball = resolve(requested)
    }
    console.log('[types:packed] tarball=' + tarball + ' size=' + String(Math.round(readFileSync(tarball).length / 1024)) + 'KB')

    const env = {
      ...process.env,
      NPM_CONFIG_CACHE: cacheDir,
      NPM_CONFIG_LOGS_DIR: logsDir,
      NPM_CONFIG_AUDIT: 'false',
      NPM_CONFIG_FUND: 'false',
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    }
    const npm = npmInvocation(['install', '--no-audit', '--no-fund', '--no-package-lock', tarball, ...peerSpecs, ...extra])
    const install = run(npm.file, npm.args, {
      cwd: consumerDir,
      env,
    })
    if (install.status !== 0) {
      throw new Error('npm install failed (exit ' + String(install.status) + '):\n' + String(install.stderr ?? '').slice(-3000))
    }
    writeFileSync(join(consumerDir, 'package.json'), JSON.stringify({ name: 'dsh-fusion-preset-types-consumer', private: true, type: 'module' }, null, 2) + '\n')
    writeFileSync(join(consumerDir, 'tsconfig.json'), TSCONFIG)
    writeFileSync(join(consumerDir, 'consumer.ts'), CONSUMER)
    writeFileSync(join(consumerDir, 'tsconfig.control.json'), CONTROL_TSCONFIG)
    writeFileSync(join(consumerDir, 'control.ts'), CONTROL_CONSUMER)
    console.log('[types:packed] installed tarball + ' + String(peerSpecs.length) + ' peers + toolchain in an independent project')

    const tscCli = join(consumerDir, 'node_modules', 'typescript', 'bin', 'tsc')

    // Same conditions, no plugin: this compilation is the exact upstream
    // baseline every tolerated upstream diagnostic must be reproduced by.
    const control = run(process.execPath, [tscCli, '-p', 'tsconfig.control.json'], { cwd: consumerDir })
    const controlDiagnostics = classifyDiagnostics(String(control.stdout ?? '') + String(control.stderr ?? ''))
    if (controlDiagnostics.inPackage.length > 0 || controlDiagnostics.consumer.length > 0 || controlDiagnostics.unknown.length > 0) {
      throw new Error('the control (plugin-free) compilation is invalid, so no upstream baseline can be trusted:\n'
        + [...controlDiagnostics.inPackage, ...controlDiagnostics.consumer, ...controlDiagnostics.unknown].slice(0, 12).join('\n'))
    }

    const strict = run(process.execPath, [tscCli, '-p', 'tsconfig.json'], { cwd: consumerDir })
    if (strict.status !== 0) {
      const diagnostics = classifyDiagnostics(String(strict.stdout ?? '') + String(strict.stderr ?? ''))
      if (diagnostics.inPackage.length > 0) {
        throw new Error('the published declarations do not type-check (' + String(diagnostics.inPackage.length) + ' diagnostics in dsh-fusion-preset):\n' + diagnostics.inPackage.slice(0, 12).join('\n'))
      }
      if (diagnostics.consumer.length > 0) {
        throw new Error('the consumer program itself is invalid (test bug, not a package bug):\n' + diagnostics.consumer.slice(0, 8).join('\n'))
      }
      if (diagnostics.unknown.length > 0) {
        throw new Error('consumer compilation failed with diagnostics that cannot be attributed to any package:\n' + diagnostics.unknown.slice(0, 12).join('\n'))
      }
      if (diagnostics.upstream.length === 0) {
        throw new Error('consumer compilation failed with no classifiable diagnostic:\n' + String(strict.stdout ?? '') + String(strict.stderr ?? ''))
      }
      // An upstream diagnostic is tolerated only when the plugin-free control
      // reproduces it under the same compiler, tsconfig and peer set. A
      // diagnostic that only appears once this plugin's declarations join the
      // program is attributable to the plugin and must fail.
      const budget = new Map()
      for (const line of controlDiagnostics.upstream) budget.set(line, (budget.get(line) ?? 0) + 1)
      const attributable = []
      for (const line of diagnostics.upstream) {
        const remaining = budget.get(line) ?? 0
        if (remaining <= 0) attributable.push(line)
        else budget.set(line, remaining - 1)
      }
      if (attributable.length > 0) {
        throw new Error('this package introduces ' + String(attributable.length) + ' upstream diagnostic(s) the plugin-free control does not reproduce:\n' + attributable.slice(0, 12).join('\n'))
      }
      console.log('[types:packed] upstream declaration diagnostics reproduced by the plugin-free control: ' + String(diagnostics.upstream.length))
      for (const line of controlDiagnostics.upstream.slice(0, 5)) console.log('  control baseline: ' + line)
      const relaxed = run(process.execPath, [tscCli, '-p', 'tsconfig.json', '--skipLibCheck'], { cwd: consumerDir })
      if (relaxed.status !== 0) {
        const relaxedDiagnostics = classifyDiagnostics(String(relaxed.stdout ?? '') + String(relaxed.stderr ?? ''))
        throw new Error('with skipLibCheck the consumer still reports ' + String(relaxedDiagnostics.inPackage.length + relaxedDiagnostics.consumer.length + relaxedDiagnostics.unknown.length) + ' diagnostics in this package, its consumer or unattributed:\n' + [...relaxedDiagnostics.inPackage, ...relaxedDiagnostics.consumer, ...relaxedDiagnostics.unknown].slice(0, 12).join('\n'))
      }
      console.log('[types:packed] OK with skipLibCheck: this package resolves and exposes the expected surface')
    } else {
      console.log('[types:packed] strict consumer type-check passed with skipLibCheck disabled')
      if (controlDiagnostics.upstream.length > 0) {
        console.log('[types:packed] the plugin-free control still shows ' + String(controlDiagnostics.upstream.length) + ' upstream declaration diagnostic(s); none reached the plugin consumer')
      }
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
