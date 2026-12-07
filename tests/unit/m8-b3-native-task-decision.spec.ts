/**
 * Real rc.5 agent-loop coverage for retained Stop and native-input task selection.
 */

import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { ask, mountFusionHarness, nativeUserMessage, until } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

const SELECT_CONTINUE = "return await tools.collab_task_select({ choice: 'continue-existing' })"

describe('DEC-B3-08 real native task decision', () => {
  it('holds internal input, then admits one exact native user occurrence and bounds the request', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('initial answer'), toolCallResponse('select', 'run_code', { code: SELECT_CONTINUE, description: 'select task' }), textResponse('must not run')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-native-decision')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      ask(lead, 'original task')
      await until(() => harness.adapter.requests.length === 1, 'initial request').catch(error => { console.log('DIAGNOSTICS', harness.service.diagnostics, harness.events.map(entry => entry.event.type)); throw error })
      await until(() => lead.status === 'idle', 'initial turn idle')
      const taskId = harness.service.snapshot('lead-native-decision')!.collaboration!.activeUserTaskId
      expect(taskId).not.toBeNull()
      expect(harness.service.stop('lead-native-decision', 'trusted stop').persisted).toBe(true)
      await until(() => harness.service.snapshot('lead-native-decision')!.collaboration!.convergence === 'settled', 'stop converged')

      const internal = createUserMessage({ content: [{ type: 'text', text: 'old completion' }], source: { kind: 'fusion-handoff', handoffId: 'old-handoff' } })
      lead.session.append('user/message', internal, { surfaceOp: 'append' })
      lead.followup(internal)
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(harness.adapter.requests).toHaveLength(1)
      expect(lead.inbox.nextTurn).toHaveLength(0)
      expect(harness.service.snapshot('lead-native-decision')!.collaboration!.activeUserTaskId).toBe(taskId)

      const native = nativeUserMessage('continue please')
      lead.followup(native)
      await until(() => harness.adapter.requests.length === 2, 'single selection request').catch(error => { console.log('SELECTION DIAGNOSTICS', harness.service.diagnostics, harness.service.snapshot('lead-native-decision')?.collaboration, harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-native-decision')), lead.status, lead.inbox.nextTurn.map(message => message.id), harness.events.map(entry => entry.event.type)); throw error })
      // The selection turn continues after the tool result inside the new
      // generation, so the admitted occurrence costs exactly one decision turn.
      await until(() => lead.status === 'idle', 'selection turn closed')
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(harness.adapter.requests).toHaveLength(3)
      const snapshot = harness.service.snapshot('lead-native-decision')!
      expect(snapshot.collaboration?.activeUserTaskId).toBe(taskId)
      expect(snapshot.collaboration?.stopRequested).toBe(false)
      expect(snapshot.collaboration?.reasonCode).toBeNull()
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-native-decision'))).toMatchObject({ status: 'selected', nativeMessageIds: [String(native.id)] })
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-native-decision'))).toMatchObject({ nativeMessageIds: [String(native.id)] })

      const next = createUserMessage({ content: [{ type: 'text', text: 'continue normally' }], source: { kind: 'user' } })
      lead.session.append('user/message', next, { surfaceOp: 'append' })
      ask(lead, 'continue normally')
      await until(() => harness.adapter.requests.length === 4, 'normal request after selection')
      await until(() => lead.status === 'idle', 'normal turn idle')
    } finally {
      await harness.dispose()
    }
  })
})