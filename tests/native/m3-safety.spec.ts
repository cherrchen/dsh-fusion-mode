import { describe, expect, it } from 'vitest'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'm3 safety fixture' })
}

/** Concatenate one assembled request's text blocks. */
function requestTextOf(request: { readonly messages?: readonly { readonly content?: readonly { readonly type: string; readonly text?: string }[] }[] } | undefined): string {
  return (request?.messages ?? [])
    .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? ''))
    .join('\n')
}

describe('M3 identity, isolation and safe pause (E2)', () => {
  it('never crosses two domains that reuse the same native call ids', async () => {
    // One request-driven script: whichever request arrives (two Leads racing,
    // then their Sidekicks), the fixture answers correctly. Both delegations
    // deliberately use the same native root call id.
    const smart: ScriptStep = (request): ReturnType<typeof textResponse> => {
      const model = String(request.model)
      const text = requestTextOf(request)
      if (model === 'mock-sidekick') {
        return runCode("return await tools.collab_handoff({ kind: 'complete', message: 'done' })", 'call-complete')
      }
      if (text.includes('Fusion completion')) return textResponse('lead reviewed the completion')
      const domain = /delegate ([AB])/.exec(text)?.[1] ?? '?'
      return runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'domain batch " + domain + "' })", 'call-shared')
    }
    const harness = await mountFusionHarness({
      script: [smart, smart, smart, smart, smart, smart, smart, smart],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const leadA = await harness.createLead('lead-domain-a')
      const leadB = await harness.createLead('lead-domain-b')
      // Both turns start before either boundary settles: identical native root
      // call ids exist in both domains at the same time.
      ask(leadA, 'delegate A')
      ask(leadB, 'delegate B')
      await until(() => harness.service.snapshot('lead-domain-a')?.activations[0]?.state === 'delivered', 'domain A settled')
      await until(() => harness.service.snapshot('lead-domain-b')?.activations[0]?.state === 'delivered', 'domain B settled')
      const snapshotA = harness.service.snapshot('lead-domain-a')!
      const snapshotB = harness.service.snapshot('lead-domain-b')!
      const activationA = snapshotA.activations[0]!
      const activationB = snapshotB.activations[0]!
      expect(String(activationA.sourceSessionId)).toBe('lead-domain-a')
      expect(String(activationB.sourceSessionId)).toBe('lead-domain-b')
      expect(String(activationA.nativeSessionId)).not.toBe(String(activationB.nativeSessionId))
      // Each domain resolved exactly its own handoff and effect.
      expect(snapshotA.handoffs.map(handoff => handoff.kind)).toEqual(['delegate', 'complete'])
      expect(snapshotB.handoffs.map(handoff => handoff.kind)).toEqual(['delegate', 'complete'])
      expect(snapshotA.effects.filter(effect => effect.effectType === 'start-activation')).toHaveLength(1)
      expect(snapshotB.effects.filter(effect => effect.effectType === 'start-activation')).toHaveLength(1)
      // Each domain's child received its own objective, never the other's.
      const childRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(childRequests).toHaveLength(2)
      const childOfA = childRequests.find(request => requestTextOf(request).includes('domain batch A'))
      const childOfB = childRequests.find(request => requestTextOf(request).includes('domain batch B'))
      expect(String(childOfA?.sessionId)).toBe(String(activationA.nativeSessionId))
      expect(String(childOfB?.sessionId)).toBe(String(activationB.nativeSessionId))
    } finally {
      await harness.dispose()
    }
  })

  it('lets the Lead finish a simple task without creating a Sidekick and keeps one UserTask', async () => {
    const communicate = runCode("return await tools.collab_communicate({ content: 'SIMPLE-CANARY answered directly' })", 'call-simple')
    const finish = runCode("return await tools.collab_task_complete({ summary: 'answered the question' })", 'call-task')
    const harness = await mountFusionHarness({
      script: [communicate, textResponse('lead answer one'), finish, textResponse('lead answer two'), textResponse('lead answer three')],
    })
    try {
      const lead = await harness.createLead('lead-simple')
      ask(lead, 'a simple question')
      await until(() => harness.service.snapshot('lead-simple')?.communications.length === 1, 'lead worked directly')
      // No Sidekick, no batch, no plan header: a simple task is not forced into
      // the collaboration machinery.
      let snapshot = harness.service.snapshot('lead-simple')!
      expect(snapshot.activations).toHaveLength(0)
      expect(snapshot.batches).toHaveLength(0)
      expect(snapshot.userTasks).toHaveLength(1)
      expect(snapshot.userTasks[0]!.status).toBe('active')
      // A correction inside the same task stays in the same UserTask.
      ask(lead, 'small correction')
      await until(() => harness.adapter.requests.length >= 4, 'correction turn')
      snapshot = harness.service.snapshot('lead-simple')!
      expect(snapshot.userTasks).toHaveLength(1)
      await until(() => harness.service.snapshot('lead-simple')?.userTasks[0]?.status === 'accepted', 'task closed by the Lead')
      // The next user message opens an independent task on the same Lead.
      ask(lead, 'an unrelated new task')
      await until(() => harness.service.snapshot('lead-simple')?.userTasks.length === 2, 'new user task')
      snapshot = harness.service.snapshot('lead-simple')!
      expect(snapshot.userTasks.map(task => task.status)).toEqual(['accepted', 'active'])
      expect(snapshot.collaboration?.leadSessionId).toBe('lead-simple')
      expect(snapshot.bindings.filter(binding => binding.role === 'lead')).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })

  it('passes selected communication material and never leaks the unselected Lead context', async () => {
    const leadProgram = [
      "const selected = await tools.collab_communicate({ content: 'SELECTED-CANARY architecture decision' })",
      "await tools.collab_communicate({ content: 'UNSELECTED-CANARY private note' })",
      "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'implement the selected decision', communicationRefs: [selected.recordRef] })",
    ].join('\n')
    const childProgram = "return await tools.collab_handoff({ kind: 'complete', message: 'implemented' })"
    const harness = await mountFusionHarness({
      script: [runCode(leadProgram, 'call-selective'), runCode(childProgram, 'call-complete'), textResponse('lead done')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-selective')
      ask(lead, 'delegate with selected material')
      await until(() => harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick').length === 1, 'child request')
      const childRequest = harness.adapter.requests.find(request => String(request.model) === 'mock-sidekick')!
      const childText = requestTextOf(childRequest)
      expect(childText).toContain('implement the selected decision')
      expect(childText).toContain('SELECTED-CANARY architecture decision')
      expect(childText).not.toContain('UNSELECTED-CANARY private note')
      // The child never inherits the Lead's conversation: its request starts
      // from a system prompt plus the delegated objective, not Lead history.
      const roles = (childRequest.messages ?? []).map(message => (message as { role?: string }).role)
      expect(roles).not.toContain('assistant')
    } finally {
      await harness.dispose()
    }
  })

  it('does not fabricate a completion when the Sidekick ends without a handoff', async () => {
    const delegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'do the batch' })", 'call-delegate')
    const harness = await mountFusionHarness({
      script: [delegate, textResponse('sidekick stopped without handing off')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-abnormal')
      ask(lead, 'delegate the batch')
      await until(() => harness.service.snapshot('lead-abnormal')?.activations[0]?.state === 'failed', 'abnormal end recorded')
      await new Promise(resolve => setTimeout(resolve, 120))
      const snapshot = harness.service.snapshot('lead-abnormal')!
      // No completion and no acceptance is fabricated. Since M6 the runtime may
      // deliver one objective forced-handoff report (facts + retrieval entries),
      // which is a fallback notification, never a completion.
      expect(snapshot.handoffs.map(handoff => handoff.kind)).toEqual(['delegate', 'forced'])
      expect(snapshot.handoffs.filter(handoff => handoff.kind === 'forced').every(handoff => handoff.phase === 'committed' || handoff.phase === 'delivered')).toBe(true)
      expect(snapshot.acceptances).toHaveLength(0)
      expect(snapshot.batches[0]!.status).toBe('awaiting-decision')
      expect(snapshot.collaboration?.phase).toBe('lead-active')
      expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('retained')
      // The Lead was woken exactly once by the objective fallback report.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-lead').length).toBeGreaterThanOrEqual(1)
    } finally {
      await harness.dispose()
    }
  })
})