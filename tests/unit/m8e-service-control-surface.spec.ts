/**
 * Service configuration and the model-free control surface.
 *
 * The `/fusion` command is the native, already-authenticated path from the Web
 * client to the Host: it must resolve the Lead domain without a model request,
 * refuse every non-Lead caller, and report each action honestly. The public
 * getters are the read surface those outcomes and the client projection depend
 * on, so they are asserted on a real mounted service.
 *
 * @module tests/unit/m8e-service-control-surface
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { parseConfig, sessionIdOf } from '../../packages/host/src/service.ts'
import { ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION } from '../../packages/host/src/infrastructure/artifacts/index.ts'
import { StorageUnavailableError } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { ask, mountFusionHarness, until, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

describe('service row configuration', () => {
  it('accepts the absent mapping and every valid field', () => {
    expect(parseConfig(undefined)).toEqual({})
    expect(parseConfig(null)).toEqual({})
    expect(parseConfig({
      sidekickPreset: null,
      approvalBridge: 'hold',
      databasePath: '/tmp/state.sqlite',
      fallback: { equivalentFailureThreshold: 2 },
      routing: { lead: { provider: 'p', model: 'm' }, sidekick: { provider: 'p', model: 'm', reasoningEffort: 'high' } },
      defaults: { sidekick: { provider: 'p', model: 'm' } },
      ui: { autoOpenSidekick: false },
    })).toEqual({
      sidekickPreset: null,
      approvalBridge: 'hold',
      databasePath: '/tmp/state.sqlite',
      fallback: { ...{ equivalentFailureThreshold: 3, observationWindow: 12, handoffOscillationThreshold: 2, nudgeEnabled: true }, equivalentFailureThreshold: 2 },
      routing: { lead: { provider: 'p', model: 'm' }, sidekick: { provider: 'p', model: 'm', reasoningEffort: 'high' } },
      defaults: { sidekick: { provider: 'p', model: 'm' } },
      ui: { autoOpenSidekick: false },
    })
    expect(parseConfig({ sidekickPreset: 'custom' }).sidekickPreset).toBe('custom')
    expect(parseConfig({ routing: {} }).routing).toEqual({})
  })

  it('refuses every field with a wrong type at load time', () => {
    for (const bad of [
      [],
      'config',
      { sidekickPreset: '' },
      { sidekickPreset: 3 },
      { approvalBridge: 'native-ish' },
      { databasePath: '' },
      { databasePath: 3 },
      { fallback: 'defaults' },
      { routing: [] },
      { routing: { lead: 'mock/model' } },
      { routing: { lead: { provider: '' } } },
      { routing: { sidekick: { model: 3 } } },
      { routing: { sidekick: { reasoningEffort: '' } } },
      { routing: { lead: { provider: 'p' } } },
      { defaults: [] },
      { ui: 'prefs' },
    ]) {
      expect(() => parseConfig(bad), JSON.stringify(bad)).toThrow(TypeError)
    }
  })

  it('brands a Session id', () => {
    expect(sessionIdOf('session-branded')).toBe('session-branded')
  })
})

/** The smallest control invocation. */
async function run(harness: FusionHarness, agent: Agent, action: string, args: readonly string[] = [], commandId = 'command-' + action) {
  return await harness.service.runControlCommand(agent, { action, args }, commandId)
}

describe('control target admission', () => {
  it('refuses an ordinary Session and a Sidekick Session without touching the domain', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const ordinary = await harness.createOrdinary('ordinary-control')
      const impostor = await harness.createSidekickImpostor('sidekick-control')
      for (const agent of [ordinary, impostor]) {
        const outcome = await run(harness, agent, 'status')
        expect(outcome.ok).toBe(false)
        expect(outcome.text).toContain('Fusion Lead Session')
      }
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })
})

describe('lead control actions', () => {
  it('reports status, stops, refuses pause on a stopped domain, and resumes after pause', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const lead = await harness.createLead('lead-control')
      const status = await run(harness, lead, 'status')
      expect(status.ok).toBe(true)
      expect(status.text).toContain('phase=')

      // Pause is reversible; Resume restores the executable generation.
      expect((await run(harness, lead, 'pause', ['user asked'])).ok).toBe(true)
      expect(harness.service.snapshot('lead-control')!.collaboration!.pauseRequested).toBe(true)
      expect((await run(harness, lead, 'resume', ['user asked'])).ok).toBe(true)
      expect(harness.service.snapshot('lead-control')!.collaboration!.pauseRequested).toBe(false)

      // Stop is permanent: pause and resume can no longer claim success.
      expect((await run(harness, lead, 'stop', ['user stop'])).ok).toBe(true)
      expect(harness.service.snapshot('lead-control')!.collaboration!.stopRequested).toBe(true)
      const paused = await run(harness, lead, 'pause')
      expect(paused.ok).toBe(false)
      expect(paused.text).toContain('cannot be paused')
      expect((await run(harness, lead, 'resume')).ok).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('validates every approval, cleanup and recovery argument before the durable call', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const lead = await harness.createLead('lead-control-args')
      expect((await run(harness, lead, 'approve')).ok).toBe(false)
      expect((await run(harness, lead, 'deny', ['approval-1'])).ok).toBe(false)
      const unknownApproval = await run(harness, lead, 'approve', ['approval-unknown', 'token-unknown'])
      expect(unknownApproval.ok).toBe(false)

      expect((await run(harness, lead, 'cleanup-confirm')).ok).toBe(false)
      expect((await run(harness, lead, 'cleanup-confirm', ['not-a-digest', ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION])).ok).toBe(false)
      expect((await run(harness, lead, 'cleanup-confirm', ['a'.repeat(64), 'WRONG'])).ok).toBe(false)
      const preview = await run(harness, lead, 'cleanup-preview')
      expect(preview.ok).toBe(true)
      const digest = /digest ([0-9a-f]{64})/u.exec(preview.text)?.[1]
      expect(digest).toBeDefined()
      const confirmed = await run(harness, lead, 'cleanup-confirm', [digest!, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION])
      expect(confirmed.ok).toBe(true)
      // A repeat of the same command identity is a replay, never a second deletion.
      const replayed = await run(harness, lead, 'cleanup-confirm', [digest!, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION], 'command-cleanup-confirm')
      expect(replayed.ok).toBe(true)

      expect((await run(harness, lead, 'recover')).ok).toBe(false)
      expect((await run(harness, lead, 'recover', ['case-1', '0'])).ok).toBe(false)
      expect((await run(harness, lead, 'recover', ['case-missing', '1'])).ok).toBe(false)
      expect((await run(harness, lead, 'bogus-action')).ok).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('configures the Sidekick Session route and resets it to the deployment default', async () => {
    const harness: FusionHarness = await mountFusionHarness({
      script: [textResponse('unused')],
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-control-route')
      expect((await run(harness, lead, 'route')).ok).toBe(false)
      expect((await run(harness, lead, 'route', ['sidekick', 'mock'])).ok).toBe(false)
      const leadRoute = await run(harness, lead, 'route', ['lead', 'mock', 'mock-lead'])
      expect(leadRoute.ok).toBe(false)
      expect(leadRoute.text).toContain('retired')

      const configured = await run(harness, lead, 'route', ['sidekick', 'mock', 'mock-sidekick', 'high'])
      expect(configured.ok).toBe(true)
      expect(configured.text).toContain('mock/mock-sidekick')
      expect(configured.text).toContain('effort=high')

      // "-" asks for the model's own default effort.
      expect((await run(harness, lead, 'route', ['sidekick', 'mock', 'mock-sidekick', '-'])).ok).toBe(true)
      // An unresolvable model is refused without writing the route.
      expect((await run(harness, lead, 'route', ['sidekick', 'missing-provider', 'missing-model'])).ok).toBe(false)

      expect((await run(harness, lead, 'route-reset', ['other'])).ok).toBe(false)
      expect((await run(harness, lead, 'route-reset', ['lead'])).ok).toBe(false)
      expect((await run(harness, lead, 'route-reset')).ok).toBe(true)
      expect((await run(harness, lead, 'route-reset', ['sidekick'])).ok).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})

describe('public read surface', () => {
  it('exposes the domain view, routing, defaults and evidence reads of one Lead', async () => {
    const harness: FusionHarness = await mountFusionHarness({
      script: [textResponse('unused')],
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } },
      ui: { autoOpenSidekick: false },
    })
    try {
      await harness.createLead('lead-read-surface')
      const view = harness.service.view('lead-read-surface')
      expect(view).not.toBeNull()
      expect(view.leadSessionId).toBe('lead-read-surface')
      expect(harness.service.pendingApprovals('lead-read-surface')).toEqual([])
      expect(harness.service.decideApproval('lead-read-surface', 'approval-unknown', 'token', 'allow-once')).toBe(false)
      expect(harness.service.evidenceRecords('session-no-evidence')).toEqual([])
      expect(harness.service.pendingNudge('lead-read-surface')).toBeNull()
      expect(harness.service.projectionOf('lead-read-surface')).not.toBeNull()
      expect(harness.service.routingConfig.sidekick?.model).toBe('mock-sidekick')
      expect(harness.service.deploymentDefaults()).toEqual({})
      expect(harness.service.autoOpenSidekickPreference()).toBe(false)
      expect(harness.service.storageStatus.available).toBe(true)
      expect(harness.service.recoveryReport).not.toBeNull()
      expect(harness.service.coordinator).not.toBeNull()
      expect(harness.service.release).toBeDefined()
      expect(harness.service.diagnostics.some(line => line.includes('initialized the Fusion Lead'))).toBe(true)
      expect(harness.service.snapshot('lead-unknown')!.collaboration).toBeNull()
      // An unbound domain has no control surface and only the requested Lead row.
      expect(harness.service.view('lead-unknown')).toMatchObject({ leadSessionId: 'lead-unknown', control: null })
      expect(harness.service.view('lead-unknown').roles.map(role => role.role)).toEqual(['lead'])
      expect(harness.service.projectionOf('lead-unknown')).toBeNull()
    } finally {
      await harness.dispose()
    }
  })

  it('keeps the domain intact across a live service unload', async () => {
    const harness: FusionHarness = await mountFusionHarness({ script: [textResponse('unused')] })
    try {
      const lead = await harness.createLead('lead-unload-surface')
      ask(lead, 'run once')
      await until(() => harness.adapter.requests.length === 1, 'first request')
      await harness.disposeService()
      // After unload the durable handle is closed and every business entry fails
      // closed instead of serving a stale domain.
      expect(() => harness.service.snapshot('lead-unload-surface')).toThrow(StorageUnavailableError)
    } finally {
      await harness.dispose()
    }
  })
})
