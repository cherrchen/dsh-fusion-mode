/**
 * M8-B1-A command surface and unknown Lead projection unit oracles.
 *
 * @module tests/unit/m8-b1-control-projection
 */

import { describe, expect, it } from 'vitest'
import { controlCommandDefinitions } from '../../packages/host/src/control-commands.ts'
import DshFusionPresetService from '../../packages/host/src/service.ts'

describe('M8-B1-A control/projection contracts (E1)', () => {
  it('builds a retired-Lead-aware /fusion command and maps host refusal to an error result', async () => {
    const calls: string[] = []
    const [definition] = controlCommandDefinitions({
      runControlCommand: (_agent, input, commandId) => {
        calls.push(input.action + ':' + commandId)
        return Promise.resolve({ ok: false, text: 'the Fusion Lead route command is retired' })
      },
    } as never)
    expect(definition).toBeDefined()
    expect(definition!.description).toContain('Sidekick')
    expect(definition!.description).not.toContain('configure a role model')
    const result = await definition!.handler({ rawInput: 'route lead mock mock-lead', agent: {}, commandId: 'cmd-unit-lead' } as never)
    expect(result).toEqual({ kind: 'error', text: 'the Fusion Lead route command is retired' })
    expect(calls).toEqual(['route:cmd-unit-lead'])
  })

  it('redacts thrown Error and non-Error control failures at the command boundary', async () => {
    const credential = 'sk-controlBoundaryCanary'
    const [definition] = controlCommandDefinitions({
      runControlCommand: () => Promise.reject(new Error('backend failed with ' + credential)),
    } as never)
    const errorResult = await definition!.handler({ rawInput: 'status', agent: {}, commandId: 'cmd-error' } as never)
    expect(errorResult.kind).toBe('error')
    expect(errorResult.text).toContain('backend failed with [redacted]')
    expect(errorResult.text).not.toContain(credential)

    const [nonErrorDefinition] = controlCommandDefinitions({
      runControlCommand: () => Promise.reject('plain failure ' + credential),
    } as never)
    const nonErrorResult = await nonErrorDefinition!.handler({ rawInput: 'status', agent: {}, commandId: 'cmd-nonerror' } as never)
    expect(nonErrorResult.text).toContain('plain failure [redacted]')
    expect(nonErrorResult.text).not.toContain(credential)
  })

  it('refuses a Sidekick reset honestly when neither a deployment nor native inheritance route exists', async () => {
    const deploymentRoutingForSession = (DshFusionPresetService.prototype as never as Record<string, unknown>).deploymentRoutingForSession as (...args: unknown[]) => Promise<unknown>
    const result = await deploymentRoutingForSession.call({
      coordinatorImpl: {},
      routing: {},
      deploymentDefaults: () => ({}),
      liveAgentRoute: () => undefined,
    }, 'lead-cold-reset-unit')
    expect(result).toEqual({
      error: 'this Session has no Lead model configuration and the deployment has no Sidekick default; choose a Lead model first',
    })
  })

  it('degrades a live Sidekick application to the next activation when no resident Sidekick exists', () => {
    const applyRouteToLiveAgent = (DshFusionPresetService.prototype as never as Record<string, unknown>).applyRouteToLiveAgent as (...args: unknown[]) => unknown
    const result = applyRouteToLiveAgent.call(
      { ctx: { get: () => ({ get: () => undefined }) }, coordinatorImpl: null },
      'lead-no-resident-sidekick-unit',
      { provider: 'mock', model: 'mock-sidekick' },
    )
    expect(result).toBe('; the next Sidekick activation uses it')
  })

  it('renders preview replay/truncation/empty-sample and confirm failure edge combinations honestly', async () => {
    const runControlCommand = (DshFusionPresetService.prototype as never as Record<string, unknown>).runControlCommand as (...args: unknown[]) => Promise<{ ok: boolean; text: string }>
    const digest = 'a'.repeat(64)
    const calls: string[] = []
    const outcomes = [
      { replayed: true, truncated: true, candidates: [] as { bytes: number; relativePath: string }[] },
      { replayed: false, truncated: false, candidates: [{ bytes: 3, relativePath: 'sha256/ab/file.bin' }] },
    ]
    const service = {
      controlTarget: () => ({ leadSessionId: 'lead-cleanup-render', actor: { leadSessionId: 'lead-cleanup-render' } }),
      approvalUnavailable: new Map(),
      failures: [],
      publishProjection: () => undefined,
      coordinatorImpl: {
        previewOrphanArtifactCleanupForDomain: () => {
          const outcome = outcomes.shift()
          calls.push('preview')
          return Promise.resolve({
            replayed: outcome!.replayed,
            preview: {
              candidates: outcome!.candidates,
              truncated: outcome!.truncated,
              totalCandidateCount: 17,
              previewDigest: digest,
            },
          })
        },
      },
    }
    const first = await runControlCommand.call(service, {}, { action: 'cleanup-preview', args: [] }, 'cmd-preview-one')
    expect(first.ok).toBe(true)
    expect(first.text).toContain('preview already recorded: 0 candidate file(s) selected of 17 aged orphan(s)')
    expect(first.text).not.toContain('first candidates:')
    const second = await runControlCommand.call(service, {}, { action: 'cleanup-preview', args: [] }, 'cmd-preview-two')
    expect(second.text).toContain('orphan artifact cleanup preview: 1 candidate file(s) selected')
    expect(second.text).toContain('; first candidates: sha256/ab/file.bin;')
    expect(calls).toEqual(['preview', 'preview'])
  })

  it('refuses malformed cleanup confirmation input and renders durable failure without trusting partial text', async () => {
    const runControlCommand = (DshFusionPresetService.prototype as never as Record<string, unknown>).runControlCommand as (...args: unknown[]) => Promise<{ ok: boolean; text: string }>
    const digest = 'b'.repeat(64)
    let confirmOutcome: unknown = { state: 'failed', failure: undefined, result: undefined }
    const service = {
      controlTarget: () => ({ leadSessionId: 'lead-cleanup-confirm-render', actor: { leadSessionId: 'lead-cleanup-confirm-render' } }),
      approvalUnavailable: new Map(),
      failures: [],
      published: 0,
      publishProjection() { this.published += 1 },
      coordinatorImpl: {
        confirmOrphanArtifactCleanupForDomain: () => Promise.resolve(confirmOutcome),
      },
    }
    const malformed = await runControlCommand.call(service, {}, { action: 'cleanup-confirm', args: ['not-a-digest', 'DELETE_PREVIEWED_ORPHAN_ARTIFACTS'] }, 'cmd-cleanup-bad-digest')
    expect(malformed).toEqual({ ok: false, text: 'the cleanup preview digest must be the lowercase SHA-256 shown by cleanup-preview' })
    const failed = await runControlCommand.call(service, {}, { action: 'cleanup-confirm', args: [digest, 'DELETE_PREVIEWED_ORPHAN_ARTIFACTS'] }, 'cmd-cleanup-failed')
    expect(failed.ok).toBe(false)
    expect(failed.text).toContain('unknown failure')
    expect(service.published).toBe(1)
    confirmOutcome = { state: 'failed', failure: 'permission denied', result: undefined }
    const namedFailure = await runControlCommand.call(service, {}, { action: 'cleanup-confirm', args: [digest, 'DELETE_PREVIEWED_ORPHAN_ARTIFACTS'] }, 'cmd-cleanup-failed-named')
    expect(namedFailure.text).toContain('permission denied')
    confirmOutcome = { state: 'completed', replayed: false, result: undefined }
    const completedWithoutResult = await runControlCommand.call(service, {}, { action: 'cleanup-confirm', args: [digest, 'DELETE_PREVIEWED_ORPHAN_ARTIFACTS'] }, 'cmd-cleanup-no-result')
    expect(completedWithoutResult.ok).toBe(true)
    expect(completedWithoutResult.text).toContain('0 deleted, 0 already missing')
  })

  it('keeps a cold/undefined native Lead selection unknown instead of substituting evidence', () => {
    const projectedRoute = (DshFusionPresetService.prototype as never as Record<string, unknown>).projectedRoute as (...args: unknown[]) => unknown
    const result = projectedRoute.call(
      { coordinatorImpl: null },
      'lead',
      'lead-cold-unit',
      { model: { current: () => undefined } },
      { bindings: [], activations: [] },
    )
    expect(result).toBeNull()
  })
})
