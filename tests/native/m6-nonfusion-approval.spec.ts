import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import { mountFusionHarness, escalationProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'ordinary approval control' })
}

function nativeAnswerer(): { asks: ApprovalRequest[]; answer(request: ApprovalRequest): Promise<ApprovalOutcome> } {
  const asks: ApprovalRequest[] = []
  return {
    asks,
    answer(request: ApprovalRequest): Promise<ApprovalOutcome> {
      asks.push(request)
      return Promise.resolve('allowed-once')
    },
  }
}

describe('M6 non-Fusion native approval control (E2)', () => {
  it('leaves an ordinary Session on the native approval path and out of Fusion state', async () => {
    const effects: ProbeEffects = { executed: 0 }
    const answerer = nativeAnswerer()
    const harness = await mountFusionHarness({
      approvalBridge: 'hold',
      script: [
        runCode("try { const value = await tools.fixture_escalation_probe({ justification: 'ordinary approval control' }); return { value } } catch (error) { return { error: String(error && error.message) } }", 'ordinary-approval-program'),
        textResponse('ordinary approval finished'),
      ],
      fixtureTools: [escalationProbeTool(effects)],
      approvalAnswerer: request => answerer.answer(request),
    })
    try {
      const ordinary = await harness.createOrdinary('ordinary-approval-session')
      ask(ordinary, 'run the ordinary approval probe')
      await until(() => effects.executed === 1, 'the ordinary native approval executed')
      await until(() => ordinary.status === 'idle', 'the ordinary Session settled')

      expect(answerer.asks).toHaveLength(1)
      expect(String(answerer.asks[0]!.agent.session.id)).toBe('ordinary-approval-session')
      expect(harness.service.pendingApprovals('ordinary-approval-session')).toHaveLength(0)
      expect(harness.service.snapshot('ordinary-approval-session')?.collaboration ?? null).toBeNull()
      expect(harness.service.evidenceRecords('ordinary-approval-session')).toHaveLength(0)

      const db = new DatabaseSync(harness.databasePath, { readOnly: true })
      try {
        const count = (table: string): number => Number((db.prepare('SELECT COUNT(*) AS count FROM ' + table).get() as { count: number }).count)
        expect(count('approvals')).toBe(0)
        expect(count('runtime_interventions')).toBe(0)
        expect(count('tool_evidence')).toBe(0)
        expect(count('control_commands')).toBe(0)
      } finally {
        db.close()
      }
      expect(harness.eventsOf('ordinary-approval-session').some(event => event.type === 'approval/asked')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
