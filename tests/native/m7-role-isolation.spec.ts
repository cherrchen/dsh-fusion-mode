/**
 * M7 Foundation Review Fix PF-14: native approval role isolation (E2).
 *
 * The production `approvalBridge: hold` must claim exactly a legal Sidekick
 * occurrence. A Lead approval, a non-Fusion approval and an internal
 * Sidekick-preset Session without a durable activation keep their native or
 * fail-closed paths; none of them may become a Fusion-held approval.
 *
 * @module tests/native/m7-role-isolation
 */

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import { mountFusionHarness, escalationProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'role isolation fixture' })
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the approval probe' })"

function approvalCount(databasePath: string): number {
  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return Number((db.prepare('SELECT COUNT(*) AS count FROM approvals').get() as { count: number }).count)
  } finally {
    db.close()
  }
}

describe('M7-PF14 approval role isolation (E2)', () => {
  it('leaves a real Lead approval on the native path under the production hold bridge', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const asks: ApprovalRequest[] = []
    const harness = await mountFusionHarness({
      script: [
        runCode("return await tools.fixture_escalation_probe({ justification: 'lead native probe' })", 'lead-probe'),
        textResponse('lead finished the probe'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      approvalBridge: 'hold',
      approvalAnswerer: (request): Promise<ApprovalOutcome> => {
        asks.push(request)
        return Promise.resolve('allowed-once')
      },
    })
    try {
      const lead = await harness.createLead('lead-native-approval')
      ask(lead, 'run the probe in the Lead itself')
      await until(() => effects.executed === 1, 'the Lead probe executed after the native decision', 30_000)
      expect(asks).toHaveLength(1)
      expect(String(asks[0]!.agent.session.id)).toBe('lead-native-approval')
      // No Fusion hold, no durable Sidekick association and no approval phase.
      expect(harness.service.pendingApprovals('lead-native-approval')).toHaveLength(0)
      expect(approvalCount(harness.databasePath)).toBe(0)
      expect(harness.service.snapshot('lead-native-approval')!.collaboration?.phase).not.toBe('waiting-approval')
    } finally {
      await harness.dispose()
    }
  })

  it('refuses execution from an internal Sidekick-preset Session with no activation binding', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const asks: ApprovalRequest[] = []
    const harness = await mountFusionHarness({
      script: [
        runCode("return await tools.fixture_escalation_probe({ justification: 'impostor probe' })", 'impostor-probe'),
        textResponse('impostor finished'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      approvalBridge: 'hold',
      approvalAnswerer: (request): Promise<ApprovalOutcome> => {
        asks.push(request)
        return Promise.resolve('allowed-once')
      },
    })
    try {
      const impostor = await harness.createSidekickImpostor('sk-impostor')
      ask(impostor, 'try to execute without a delegation')
      await until(() => impostor.status === 'idle', 'the impostor turn settled', 30_000)
      expect(effects.executed).toBe(0)
      expect(asks).toHaveLength(0)
      expect(harness.service.pendingApprovals('sk-impostor')).toHaveLength(0)
      expect(approvalCount(harness.databasePath)).toBe(0)
      // No tool body, approval or side effect was reached.
      expect(harness.eventsOf('sk-impostor').some(event => event.type === 'tool/ptc-dispatch-start')).toBe(false)
      expect(harness.eventsOf('sk-impostor').some(event => event.type === 'tool/result')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('refuses a late approval from a Sidekick after Pause withdrew its generation', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode("return await tools.fixture_escalation_probe({ justification: 'withdrawn probe' })", 'withdrawn-probe'),
        textResponse('sidekick finished'),
        textResponse('lead finished'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-withdrawn-approval')
      ask(lead, 'delegate the withdrawn approval probe')
      await until(() => harness.service.pendingApprovals('lead-withdrawn-approval').length === 1, 'held approval', 30_000)
      const [held] = harness.service.pendingApprovals('lead-withdrawn-approval')
      expect(held).toBeDefined()
      const sessionId = held!.sessionId
      const paused = harness.service.pause('lead-withdrawn-approval', 'pause before deciding', { commandId: 'cmd-pause-withdraw', payloadHash: 'pause-withdraw' })
      expect(paused.persisted).toBe(true)
      // The native callback is withdrawn and the durable row is cancelled.
      expect(harness.service.pendingApprovals('lead-withdrawn-approval')).toHaveLength(0)
      expect(harness.service.controlView('lead-withdrawn-approval')!.approvals).toHaveLength(0)
      expect(harness.service.snapshot('lead-withdrawn-approval').collaboration?.pauseRequested).toBe(true)
      // The eligibility predicate is false for the withdrawn activation.
      const coordinator = (harness.service as unknown as { coordinatorImpl: { evaluateApprovalRequest(id: string): { allowed: boolean } } }).coordinatorImpl
      expect(coordinator.evaluateApprovalRequest(sessionId).allowed).toBe(false)
      expect(harness.service.decideApproval('lead-withdrawn-approval', held!.approvalId, held!.observationToken, 'allow-once')).toBe(false)
      expect(effects.executed).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})
