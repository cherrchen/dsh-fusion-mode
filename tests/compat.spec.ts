/**
 * The DSH compatibility contract.
 *
 * Three properties are pinned here, because each of them is a way the contract
 * could quietly stop being a contract:
 *
 * 1. the allowlist is a list of EXACT versions, and the release this suite runs
 *    against is on it — a suite passing against an unverified release is the
 *    exact failure this whole mechanism exists to prevent;
 * 2. `package.json`'s `peerDependencies` say the same thing as the allowlist —
 *    npm metadata that over-promises is what started this work;
 * 3. incomplete, mixed and unsupported installations are each refused, loudly,
 *    with the offending versions named.
 */

import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyCompatReport, assertSupportedInstallation, DshCompatUnsupportedError } from '../packages/host/src/compat.ts'
import {
  classifyInstallation,
  compatEnforcement,
  COMPAT_ENFORCEMENT_ENV,
  CORE_PACKAGES,
  HOST_SERVICE_PACKAGES,
  OPTIONAL_CORE_PACKAGES,
  readInstalledVersion,
  REQUIRED_CORE_PACKAGES,
  RUNTIME_OPTIONAL_PACKAGES,
  MINIMUM_COMPATIBLE_DSH_RELEASE,
  SUPPORTED_DSH_RELEASES,
  type VersionReader,
} from '../packages/host/src/compat/dsh-version.ts'
import { REPO_ROOT } from './support/repo-root.ts'

/** A reader that reports one version for everything, then applies overrides. */
function reader(base: string | undefined, overrides: Record<string, string | undefined> = {}): VersionReader {
  return name => (name in overrides ? overrides[name] : base)
}

const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'bundle')
const bundleManifest = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8')) as {
  name: string
  peerDependencies: Record<string, string>
}
const rootManifest = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
  devDependencies: Record<string, string>
}

describe('the supported release list', () => {
  it('is a non-empty list of exact versions, not ranges', () => {
    expect(SUPPORTED_DSH_RELEASES.length).toBeGreaterThan(0)
    for (const release of SUPPORTED_DSH_RELEASES) {
      expect(release, `${release} must be an exact version`).toMatch(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/)
    }
  })

  it('has no duplicate entries', () => {
    expect([...new Set(SUPPORTED_DSH_RELEASES)]).toEqual([...SUPPORTED_DSH_RELEASES])
  })

  it('records the minimum compatible release as the first allowlisted release', () => {
    expect(MINIMUM_COMPATIBLE_DSH_RELEASE).toBe(SUPPORTED_DSH_RELEASES[0])
    expect(MINIMUM_COMPATIBLE_DSH_RELEASE).toMatch(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/)
  })

  it('inspects every package this plugin couples to, required before optional', () => {
    expect(CORE_PACKAGES).toEqual([...REQUIRED_CORE_PACKAGES, ...OPTIONAL_CORE_PACKAGES])
    expect(new Set(CORE_PACKAGES).size).toBe(CORE_PACKAGES.length)
  })

  it('partitions the optional packages by who would load the resolved copy', () => {
    // Every optional package is either loaded by this plugin at run time (its
    // resolved copy testifies wherever it lives) or consumed only as a mounted
    // host service (only a copy outside this package's own root testifies).
    const partitioned = [...RUNTIME_OPTIONAL_PACKAGES, ...HOST_SERVICE_PACKAGES]
    expect([...partitioned].sort()).toEqual([...OPTIONAL_CORE_PACKAGES].sort())
    expect(new Set(partitioned).size).toBe(partitioned.length)
  })
})

/**
 * Whether this run is an upgrade probe.
 *
 * The two lanes ask different questions of the installed release, so exactly one
 * of the two cases below applies:
 *
 * - the normal lane asserts the installation IS supported, which is what makes
 *   the rest of the suite valid evidence for the allowlist;
 * - the upgrade lane runs against a candidate that is deliberately not on the
 *   allowlist yet, so it asserts only that warn mode let it through — and that
 *   even warn mode still refuses a tree that mixes releases.
 */
const upgradeLane = compatEnforcement() === 'warn'

describe('the release this suite runs against', () => {
  it.skipIf(upgradeLane)('is on the allowlist, with every core package agreeing on it', () => {
    const report = classifyInstallation()
    expect(report.message).toContain('dsh-fusion-preset')
    expect(report.verdict).toBe('supported')
    expect(report.release).toBeDefined()
    expect(SUPPORTED_DSH_RELEASES).toContain(report.release)
  })

  it.skipIf(!upgradeLane)('is a candidate the warn mode deliberately let through', () => {
    const report = classifyInstallation()
    expect(['unsupported', 'supported']).toContain(report.verdict)
    expect(() => assertSupportedInstallation(report, 'warn')).not.toThrow()
  })

  it('is the version the manifest pins for development', () => {
    const report = classifyInstallation()
    expect(report.release ?? rootManifest.devDependencies['@deepseek-ai/dsh']).toBe(rootManifest.devDependencies['@deepseek-ai/dsh'])
  })

  it('resolves through the same peer copy the plugin will call at runtime', () => {
    for (const name of REQUIRED_CORE_PACKAGES) {
      expect(readInstalledVersion(name), `${name} must resolve`).toBeTypeOf('string')
    }
  })
})

describe('host-service package inspection', () => {
  it('ignores a host-service package whose only resolution lands inside this package\'s own root', () => {
    // devDependencies place a private copy of every host-service package inside
    // this checkout; none of them may testify — the composition's copy is the
    // only one that can execute.
    for (const name of HOST_SERVICE_PACKAGES) {
      expect(readInstalledVersion(name), `${name} must not testify from inside the plugin tree`).toBeUndefined()
    }
  })

  it('declares the runtime-loaded optional packages, whose resolvable copy testifies', () => {
    // These peers are loaded by this plugin through dynamic `import()`, so the
    // copy Node resolves for this module is the copy that would execute — even
    // inside the plugin's own dev tree. That is exactly why they are not
    // host-service packages.
    expect([...RUNTIME_OPTIONAL_PACKAGES].sort()).toEqual([
      '@deepseek-ai/dsh-llm',
      '@deepseek-ai/dsh-user-approval',
    ])
    for (const name of RUNTIME_OPTIONAL_PACKAGES) {
      expect(readInstalledVersion(name), `${name} must resolve from the plugin module`).toBeTypeOf('string')
    }
  })
})

describe('peerDependencies and the allowlist agree', () => {
  it('declares exactly the allowlisted releases for every dsh peer', () => {
    const expected = SUPPORTED_DSH_RELEASES.join(' || ')
    for (const [name, range] of Object.entries(bundleManifest.peerDependencies)) {
      if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
      expect(range, `peerDependencies["${name}"]`).toBe(expected)
    }
  })

  it('declares every required core package as a peer', () => {
    for (const name of REQUIRED_CORE_PACKAGES) {
      expect(bundleManifest.peerDependencies, `${name} must be a peer`).toHaveProperty(name)
    }
  })
})

describe('an installation that cannot be judged', () => {
  it('is incomplete when a required package is absent, and names it', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': undefined }))
    expect(report.verdict).toBe('incomplete')
    expect(report.message).toContain('@deepseek-ai/dsh-tools')
  })

  it('is incomplete when the session store is absent, and names it', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-session-store': undefined }))
    expect(report.verdict).toBe('incomplete')
    expect(report.message).toContain('@deepseek-ai/dsh-session-store')
  })

  it('stays supported when only an optional package is absent', () => {
    const release = SUPPORTED_DSH_RELEASES[0]
    const report = classifyInstallation(reader(release, { '@deepseek-ai/dsh-client-connection': undefined }))
    expect(report.verdict).toBe('supported')
    expect(report.release).toBe(release)
  })
})

describe('a mixed installation', () => {
  it('is refused when two required packages disagree, and both releases are named', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': '0.2.2-rc.1' }))
    expect(report.verdict).toBe('mixed')
    expect(report.message).toContain('0.3.0-rc.4')
    expect(report.message).toContain('0.2.2-rc.1')
  })

  it('is refused when an OPTIONAL package disagrees, not just a required one', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-agent-instructions': '0.2.2-rc.1' }))
    expect(report.verdict).toBe('mixed')
  })

  it('reports the inspected inventory so the odd package out is visible', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': '0.2.2-rc.1' }))
    expect(report.message).toContain('@deepseek-ai/dsh-tools 0.2.2-rc.1')
  })
})

describe('an unsupported release', () => {
  it('is refused even when every package agrees on it', () => {
    const report = classifyInstallation(reader('0.9.9'))
    expect(report.verdict).toBe('unsupported')
    expect(report.release).toBe('0.9.9')
  })

  it('names the installed release, the allowlist, and where to recover', () => {
    const report = classifyInstallation(reader('0.9.9'))
    expect(report.message).toContain('0.9.9')
    expect(report.message).toContain(SUPPORTED_DSH_RELEASES[0])
    expect(report.message).toContain('support matrix')
  })

  it('is refused for a release BELOW the allowlist too, not just above it', () => {
    expect(classifyInstallation(reader('0.2.2-alpha.1')).verdict).toBe('unsupported')
  })

  it('refuses every retired 0.2.2 release candidate even when the tree is coherent', () => {
    for (const retired of ['0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.4', '0.2.2-rc.5']) {
      const report = classifyInstallation(reader(retired))
      expect(report.verdict, retired).toBe('unsupported')
      expect(report.release, retired).toBe(retired)
    }
  })

  it('rejects unverified RCs and stable releases even on a coherent tree', () => {
    for (const retired of ['0.3.0-rc.0', '0.3.0-rc.6', '0.3.0']) {
      const report = classifyInstallation(reader(retired))
      expect(report.verdict, retired).toBe('unsupported')
      expect(report.release, retired).toBe(retired)
    }
  })
})

describe('the gate policy', () => {
  it('lets a supported installation through without a warning', () => {
    const report = classifyInstallation(reader(SUPPORTED_DSH_RELEASES[0]))
    expect(assertSupportedInstallation(report, 'enforce')).toBeUndefined()
  })

  it('refuses an unsupported installation under enforce, carrying the report', () => {
    const report = classifyInstallation(reader('0.9.9'))
    expect(() => assertSupportedInstallation(report, 'enforce'))
      .toThrowError(DshCompatUnsupportedError)
    try {
      assertSupportedInstallation(report, 'enforce')
      expect.unreachable('the gate must throw')
    } catch (error) {
      expect((error as DshCompatUnsupportedError).report.verdict).toBe('unsupported')
    }
  })

  it('refuses a mixed installation under enforce', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': '0.2.2-rc.1' }))
    expect(() => assertSupportedInstallation(report, 'enforce')).toThrow(DshCompatUnsupportedError)
  })

  it('still refuses a mixed installation under warn', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': '0.2.2-rc.1' }))
    expect(() => assertSupportedInstallation(report, 'warn')).toThrow(DshCompatUnsupportedError)
  })

  it('still refuses an incomplete installation under warn', () => {
    const report = classifyInstallation(reader('0.3.0-rc.4', { '@deepseek-ai/dsh-tools': undefined }))
    expect(() => assertSupportedInstallation(report, 'warn')).toThrow(DshCompatUnsupportedError)
  })

  it('lets an unsupported-but-coherent release through under warn, with a marked warning', () => {
    const report = classifyInstallation(reader('0.9.9'))
    const warning = assertSupportedInstallation(report, 'warn')
    expect(warning).toContain(`${COMPAT_ENFORCEMENT_ENV}=warn`)
    expect(warning).toContain(SUPPORTED_DSH_RELEASES[0])
  })
})

describe('built Host entries without a usable session-store peer', () => {
  it('imports both entries before diagnosing a missing peer or propagating evaluation failure', () => {
    const root = mkdtempSync(join(tmpdir(), 'fusion-peer-'))
    try {
      cpSync(join(BUNDLE_DIR, 'lib'), join(root, 'lib'), { recursive: true })
      cpSync(join(BUNDLE_DIR, 'package.json'), join(root, 'package.json'))
      const modules = join(root, 'node_modules')
      mkdirSync(join(modules, '@deepseek-ai'), { recursive: true })
      const store = '@deepseek-ai/dsh-session-store'
      for (const name of ['zod', '@deepseek-ai/schemastery', '@deepseek-ai/cordis', ...REQUIRED_CORE_PACKAGES]) {
        if (name === store) continue
        const base = name === 'zod' || name === '@deepseek-ai/schemastery' ? BUNDLE_DIR : REPO_ROOT
        symlinkSync(realpathSync(join(base, 'node_modules', name)), join(modules, name), 'junction')
      }
      // A fresh Node process uses the published exports and real ESM resolver,
      // independent of Vitest aliases and the workspace's installed store.
      const probe = (expected: string) => execFileSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict'
        import 'dsh-fusion-preset'
        import 'dsh-fusion-preset/service'
        import { apply } from 'dsh-fusion-preset/compat'
        let mounted = false
        await assert.rejects(async () => apply({ plugin() { mounted = true } }), ${expected})
        assert.equal(mounted, false)
      `], { cwd: root, env: { ...process.env, NODE_PATH: '', DSH_FUSION_PRESET_COMPAT: 'warn' } })
      probe("error => error.report?.verdict === 'incomplete' && error.message.includes('@deepseek-ai/dsh-session-store')")
      mkdirSync(join(modules, store))
      writeFileSync(join(modules, store, 'package.json'), JSON.stringify({
        name: store, type: 'module', main: 'index.js', version: rootManifest.devDependencies['@deepseek-ai/dsh'],
      }))
      writeFileSync(join(modules, store, 'index.js'), "throw new Error('store evaluation failed')")
      probe('/store evaluation failed/')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('applying the gate verdict', () => {
  it('logs the upgrade warning exactly once when applying a warned report', async () => {
    const report = classifyInstallation(reader('0.9.9'))
    const warnings: string[] = []
    const plugins: string[] = []
    const ctx = {
      logger: { warn: (message: string) => warnings.push(message) },
      plugin: (_service: unknown, appliedReport: unknown) => {
        expect(appliedReport).toBe(report)
        plugins.push('mounted')
      },
    }
    await applyCompatReport(ctx as never, report, 'warn')
    expect(plugins).toEqual(['mounted'])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(`${COMPAT_ENFORCEMENT_ENV}=warn`)
  })

  it('mounts a supported report without an upgrade warning', async () => {
    const report = classifyInstallation(reader(SUPPORTED_DSH_RELEASES[0]))
    const warnings: string[] = []
    let mounted = false
    const ctx = {
      logger: { warn: (message: string) => warnings.push(message) },
      plugin: () => { mounted = true },
    }
    await applyCompatReport(ctx as never, report, 'enforce')
    expect(mounted).toBe(true)
    expect(warnings).toEqual([])
  })
})
