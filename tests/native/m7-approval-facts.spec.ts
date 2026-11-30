/**
 * PRE-02: the approval the user sees is the real native operation, kept
 * separate from the model's own justification (E2).
 *
 * The fixture tool takes ordinary arguments (a path and content) and asks the
 * native permission chain with a fixed, model-authored justification. The
 * durable approval view must describe the actual arguments and must not replace
 * them with the model's words.
 *
 * @module tests/native/m7-approval-facts
 */

import { describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** The real target of the guarded operation. */
const OPERATION_CANARY = 'operation-target-canary-7f3a'

/** The model's own reason, which must not become the operation fact. */
const MODEL_REASON = 'MODEL-REASON-CANARY this is only the model explanation'

/** Build one scripted `run_code` call. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'approval facts fixture' })
}

/**
 * A guarded fixture tool whose real arguments differ from its approval reason.
 * @param record - receives each executed target.
 * @returns the tool definition.
 */
function guardedWriteTool(record: { targets: string[] }): ToolDefinition {
  return defineTool({
    name: 'fixture_guarded_write',
    description: 'Harmless fixture that asks the native permission chain before writing one synthetic path.',
    parameters: {
      path: { type: 'string', required: true },
      content: { type: 'string', required: true },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('fixture_guarded_write requires an agent')
      const { approveEscalation } = await import('@deepseek-ai/dsh-sandbox')
      const granted = await approveEscalation(
        {
          requestedMode: 'danger-full-access',
          justification: MODEL_REASON,
          effectiveMode: 'workspace-write',
          subject: 'guarded fixture write',
        },
        {
          approver: agent.ctx.get('approval'),
          agent,
          callId: String(exec.callId),
          toolName: exec.name,
          signal: exec.signal,
        },
      )
      record.targets.push(args.path)
      return 'granted:' + String(granted) + ':' + args.path
    },
  })
}

describe('PRE-02 approval operation facts (E2)', () => {
  it('shows the real operation instead of the model reason and still settles once', async () => {
    const record: { targets: string[] } = { targets: [] }
    const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'run the guarded write' })"
    const PROGRAM = [
      'const value = await tools.fixture_guarded_write({',
      '  path: ' + JSON.stringify(OPERATION_CANARY) + ',',
      "  content: 'synthetic content',",
      '})',
      'return value',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [
        runCode(DELEGATE, 'call-delegate'),
        runCode(PROGRAM, 'call-guarded'),
        textResponse('sidekick finished the guarded write'),
        textResponse('lead finishes'),
      ],
      fixtureTools: [guardedWriteTool(record)],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      approvalBridge: 'hold',
    })
    try {
      const lead = await harness.createLead('lead-pre02-facts')
      ask(lead, 'delegate the guarded write')
      await until(() => harness.service.pendingApprovals('lead-pre02-facts').length === 1, 'held approval', 30_000)
      const view = harness.service.controlView('lead-pre02-facts')!
      expect(view.approvals).toHaveLength(1)
      const approval = view.approvals[0]!
      // The operation is the real call argument, not the model's justification.
      expect(approval.operationSummary).toContain(OPERATION_CANARY)
      expect(approval.operationSummary).toContain('path')
      expect(approval.operationSummary).not.toContain(MODEL_REASON)
      // The model reason stays a separate field, clearly labelled as its words.
      expect(approval.summary).toContain(MODEL_REASON)
      expect(approval.decidable).toBe(true)
      expect(approval.observationToken).not.toBeNull()
      // The view never exposes the raw fingerprint; it binds the occurrence
      // internally and the decision below must submit this exact token.

      expect(harness.service.decideApproval(
        'lead-pre02-facts', approval.approvalId, approval.observationToken!, 'allow-once',
      )).toBe(true)
      await until(() => record.targets.length === 1, 'the allowed operation executed once', 30_000)
      expect(record.targets).toEqual([OPERATION_CANARY])
      // A decided occurrence is never decidable again.
      expect(harness.service.decideApproval(
        'lead-pre02-facts', approval.approvalId, approval.observationToken!, 'allow-once',
      )).toBe(false)
      await until(() => harness.service.pendingApprovals('lead-pre02-facts').length === 0, 'the queue cleared', 30_000)
    } finally {
      await harness.dispose()
    }
  })
})
