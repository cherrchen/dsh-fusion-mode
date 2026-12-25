/**
 * The compatibility service face and the parts of the version contract that
 * this lane can reach.
 *
 * The allowlist judgement itself is covered by tests/compat.spec.ts; this spec
 * pins the resolved-verdict surface the gated rows read, the enforcement mode,
 * and the "not installed" resolution answer.
 *
 * @module tests/unit/m8e-host-compat
 */

import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { appendFusionProjection } from '../../packages/host/src/projection.ts'
import {
  apply as applyCompatRow,
  DshCompatUnsupportedError,
  DshFusionPresetCompatService,
} from '../../packages/host/src/compat.ts'
import {
  classifyInstallation,
  compatEnforcement,
  COMPAT_ENFORCEMENT_ENV,
  readInstalledVersion,
  SUPPORTED_DSH_RELEASES,
  type CompatReport,
  type VersionReader,
} from '../../packages/host/src/compat/dsh-version.ts'

/** One coherent supported report. */
function supportedReport(): CompatReport {
  return classifyInstallation(() => SUPPORTED_DSH_RELEASES[0])
}

describe('the compatibility service face', () => {
  it('exposes the release and the allowlist verdict of the resolved report', () => {
    const supported = new DshFusionPresetCompatService(new Context(), supportedReport())
    expect(supported.release).toBe(SUPPORTED_DSH_RELEASES[0])
    expect(supported.supported).toBe(true)

    const unsupported = new DshFusionPresetCompatService(new Context(), classifyInstallation(() => '0.9.9'))
    expect(unsupported.release).toBe('0.9.9')
    expect(unsupported.supported).toBe(false)

    // An incomplete tree has no single release at all.
    const incomplete = new DshFusionPresetCompatService(new Context(), classifyInstallation(() => undefined))
    expect(incomplete.release).toBeUndefined()
    expect(incomplete.supported).toBe(false)
  })

  it('carries the refused report on the startup error', () => {
    const report = classifyInstallation(() => '0.9.9')
    const error = new DshCompatUnsupportedError(report)
    expect(error.name).toBe('DshCompatUnsupportedError')
    expect(error.report).toBe(report)
    expect(error.message).toContain('0.9.9')
  })
})

describe('the production gate row', () => {
  it('refuses publication before admission and rejects an installed peer without its writer', async () => {
    expect(() => appendFusionProjection({} as never, {} as never)).toThrow(/compatibility gate/)
    const plugin = vi.fn()
    vi.doMock('@deepseek-ai/dsh-session-store', () => ({ appendPluginRecord: undefined }))
    try {
      await expect(applyCompatRow({ plugin } as never)).rejects.toThrow(/does not export appendPluginRecord/)
      expect(plugin).not.toHaveBeenCalled()
    } finally {
      vi.doUnmock('@deepseek-ai/dsh-session-store')
    }
  })

  it('judges the real installation and mounts exactly that verdict', async () => {
    const mounted: { service: unknown; report: CompatReport }[] = []
    const warnings: string[] = []
    await applyCompatRow({
      logger: { warn: (message: string) => warnings.push(message) },
      plugin: (service: unknown, report: CompatReport) => { mounted.push({ service, report }) },
    } as never)
    // This workspace is the supported release, so the row must mount without a
    // warning and hand the resolved verdict to the service.
    expect(mounted).toHaveLength(1)
    expect(mounted[0]!.service).toBe(DshFusionPresetCompatService)
    expect(mounted[0]!.report.verdict).toBe(classifyInstallation().verdict)
    expect(warnings).toEqual([])
  })
})

describe('enforcement mode', () => {
  it('relaxes the gate only for the explicit upgrade-smoke value', () => {
    expect(compatEnforcement({ [COMPAT_ENFORCEMENT_ENV]: 'warn' })).toBe('warn')
    expect(compatEnforcement({ [COMPAT_ENFORCEMENT_ENV]: 'WARN' })).toBe('enforce')
    expect(compatEnforcement({ [COMPAT_ENFORCEMENT_ENV]: 'enforce' })).toBe('enforce')
    expect(compatEnforcement({})).toBe('enforce')
  })
})

describe('version resolution answers', () => {
  it('reports an unknown package as absent instead of throwing', () => {
    expect(readInstalledVersion('@dsh-fusion-preset/definitely-not-installed')).toBeUndefined()
  })

  it('judges a tree that reports nothing as incomplete rather than unsupported', () => {
    const empty: VersionReader = () => undefined
    const report = classifyInstallation(empty)
    expect(report.verdict).toBe('incomplete')
    expect(report.release).toBeUndefined()
  })
})
