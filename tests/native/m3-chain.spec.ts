import { describe, expect, it } from 'vitest'
import { mountFusionHarness, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'm3 chain fixture' })
}

/** Concatenate one assembled request's text blocks. */
function requestTextOf(request: { readonly messages?: readonly { readonly content?: readonly { readonly type: string; readonly text?: string }[] }[] } | undefined): string {
  return (request?.messages ?? [])
    .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? ''))
    .join('\n')
}

/** Read the batch id the host included in a report delivery. */
function batchIdOf(request: { readonly messages?: readonly unknown[] }): string {
  // The newest delivery in the request is the last `Batch:` line.
  const matches = [...requestTextOf(request as never).matchAll(/Batch: (\S+)/g)]
  const last = matches.at(-1)
  if (last === undefined) throw new Error('the delivery carried no batch id')
  return last[1]!
}

describe('M3 same-batch resume (E2)', () => {
  it('resumes the original Sidekick Session for a return_to_batch after an escalation', async () => {
    const leadDelegate = runCode([
      "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'investigate the failing build' })",
      'return { handoff }',
    ].join('\n'), 'call-delegate')
    const childEscalate = runCode([
      "await tools.collab_communicate({ content: 'ESCALATE-CANARY the build fails because the fixture is stale' })",
      "return await tools.collab_handoff({ kind: 'escalate', message: 'I need a decision: replace the fixture or fix the build?' })",
    ].join('\n'), 'call-escalate')
    const leadReturn = ((request: never): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request as never)
      return runCode([
        "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batchId + "', message: 'replace the fixture' })",
      ].join('\n'), 'call-return')
    }) as unknown as ScriptStep
    const childComplete = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'fixture replaced; build passes' })", 'call-complete')
    const harness = await mountFusionHarness({
      script: [leadDelegate, childEscalate, leadReturn, childComplete, textResponse('lead reviews')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } },
    })
    try {
      const lead = await harness.createLead('lead-resume')
      ask(lead, 'delegate the investigation')
      await until(() => harness.service.snapshot('lead-resume')?.handoffs.some(handoff => handoff.kind === 'escalate' && handoff.phase === 'delivered'), 'escalation delivered')
      const escalated = harness.service.snapshot('lead-resume')!
      const sidekickSessionId = String(escalated.activations[0]!.nativeSessionId)
      expect(escalated.batches[0]!.status).toBe('awaiting-decision')
      expect(escalated.collaboration?.phase).toBe('lead-active')

      await until(() => harness.service.snapshot('lead-resume')?.activations.length === 2, 'resume activation prepared')
      await until(() => harness.service.snapshot('lead-resume')?.handoffs.some(handoff => handoff.kind === 'return_to_batch' && handoff.phase === 'delivered'), 'return delivered')
      await until(() => harness.service.snapshot('lead-resume')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'completion delivered')
      await until(() => harness.service.snapshot('lead-resume')?.batch?.status === 'awaiting-review' || harness.service.snapshot('lead-resume')?.batches[0]?.status === 'awaiting-review', 'batch awaiting review')

      const snapshot = harness.service.snapshot('lead-resume')!
      const activations = snapshot.activations
      expect(activations).toHaveLength(2)
      // Same Native Session, different Activation and generation.
      expect(String(activations[0]!.nativeSessionId)).toBe(String(activations[1]!.nativeSessionId))
      expect(String(activations[1]!.nativeSessionId)).toBe(sidekickSessionId)
      expect(String(activations[0]!.activationId)).not.toBe(String(activations[1]!.activationId))
      expect(activations[1]!.strategy).toBe('resume')
      expect(activations[1]!.epoch).toBeGreaterThan(activations[0]!.epoch)
      // The resumed child keeps the batch route snapshot.
      expect(activations[1]!.route).toMatchObject({ model: 'mock-sidekick', reasoningEffort: 'high' })

      const childRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(childRequests).toHaveLength(2)
      expect(String(childRequests[1]?.sessionId)).toBe(sidekickSessionId)
      // The resumed request is the same Session's history: the first turn's
      // assistant tool call and its result are still in the model context.
      const resumedMessages = childRequests[1]?.messages ?? []
      expect(resumedMessages.some(message => (message as { role?: string }).role === 'assistant')).toBe(true)
      expect(resumedMessages.some(message => (message as { role?: string }).role === 'tool')).toBe(true)
      expect(resumedMessages.some(message => (message as { source?: { kind?: string } }).source?.kind === 'fusion-decision')).toBe(true)
      // The child Session ran two turns: the native history was preserved.
      const childTurns = harness.events
        .filter(entry => entry.sessionId === sidekickSessionId && entry.event.type === 'turn/start')
        .map(entry => (entry.event.data as { turn: number }).turn)
      expect(childTurns).toEqual([1, 2])
      // The resumed request is the same Session's history: the first turn's
      // assistant tool call and its result are still in the model context.

      // Two different Activations ran in one retained Session.
      expect(snapshot.bindings.find(binding => binding.role === 'sidekick')!.lifecycle).toBe('retained')
      expect(harness.service.handles.size).toBe(0)
    } finally {
      await harness.dispose()
    }
  })

  it('runs the full native main chain across rework, acceptance, a new batch and a new user task', async () => {
    let counter = 0
    const id = (prefix: string): string => prefix + '-' + String(++counter)
    const leadDelegate = (batch: string): ScriptStep => runCode([
      "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + batch + "' })",
      'return { handoff }',
    ].join('\n'), id('call-delegate'))
    const childEscalate = runCode([
      "await tools.collab_communicate({ content: 'ESCALATION-CONTEXT the fixture is stale' })",
      "return await tools.collab_handoff({ kind: 'escalate', message: 'decision needed on the fixture' })",
    ].join('\n'), id('call-escalate'))
    const decision = (kind: 'return_to_batch' | 'rework', message: string): ScriptStep => ((request: never): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request as never)
      return runCode("return await tools.collab_handoff({ kind: '" + kind + "', batchId: '" + batchId + "', message: '" + message + "' })", id('call-' + kind))
    }) as unknown as ScriptStep
    const childComplete = (message: string): ScriptStep => runCode("return await tools.collab_handoff({ kind: 'complete', message: '" + message + "' })", id('call-complete'))
    const settle = (note: string): ScriptStep => ((request: never): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request as never)
      return runCode([
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the batch was reworked and verified' }], note: '" + note + "' })",
        "return await tools.collab_task_complete({ summary: 'delivered' })",
      ].join('\n'), id('call-accept'))
    }) as unknown as ScriptStep
    const harness = await mountFusionHarness({
      script: [
        leadDelegate('batch one investigation'),
        childEscalate,
        decision('return_to_batch', 'replace the fixture'),
        childComplete('fixture replaced; build passes'),
        decision('rework', 'the new test still fails'),
        childComplete('regression fixed; full suite passes'),
        settle('batch one accepted'),
        textResponse('lead delivered batch one'),
        leadDelegate('batch two follow-up'),
        childComplete('follow-up implemented'),
        settle('batch two accepted'),
        textResponse('lead delivered the task'),
      ],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } },
    })
    try {
      const lead = await harness.createLead('lead-chain')
      ask(lead, 'investigate and fix the build')
      await until(() => harness.service.snapshot('lead-chain')?.userTasks.some(task => task.status === 'accepted'), 'first task accepted')
      ask(lead, 'now do the follow-up')
      await until(() => harness.service.snapshot('lead-chain')?.userTasks.filter(task => task.status === 'accepted').length === 2, 'second task accepted')
      await until(() => harness.adapter.requests.length >= 12, 'the Lead final turn')

      const snapshot = harness.service.snapshot('lead-chain')!
      expect(snapshot.userTasks).toHaveLength(2)
      expect(snapshot.userTasks.map(task => task.status)).toEqual(['accepted', 'accepted'])
      // One Lead identity across both user tasks: same Session, same domain.
      expect(snapshot.collaboration?.leadSessionId).toBe('lead-chain')
      const leadBinding = snapshot.bindings.find(binding => binding.role === 'lead')!
      expect(String(leadBinding.nativeSessionId)).toBe('lead-chain')

      // Two batches, two distinct Sidekick Sessions, four Activations on the
      // first Session and one on the second.
      expect(snapshot.batches.map(batch => batch.status)).toEqual(['accepted', 'accepted'])
      const sessions = snapshot.batches.map(batch => String(batch.sidekickSessionId))
      expect(new Set(sessions).size).toBe(2)
      expect(sessions[0]).not.toBe(sessions[1])
      expect(snapshot.activations.filter(activation => String(activation.nativeSessionId) === sessions[0])).toHaveLength(3)
      expect(snapshot.activations.filter(activation => String(activation.nativeSessionId) === sessions[1])).toHaveLength(1)
      expect(snapshot.activations.filter(activation => activation.strategy === 'resume')).toHaveLength(2)
      expect(snapshot.activations.every(activation => activation.state === 'delivered')).toBe(true)
      // Terminated batches end their Sidekick logical identity.
      const sidekickBindings = snapshot.bindings.filter(binding => binding.role === 'sidekick')
      expect(sidekickBindings).toHaveLength(2)
      expect(sidekickBindings.every(binding => binding.lifecycle === 'ended')).toBe(true)
      expect(snapshot.collaboration?.activeUserTaskId).toBeNull()

      // Request classification: the Lead only ran at the delegation, the three
      // report wakes, the same-turn continuations and the second user task.
      const roles = harness.adapter.requests.map(request => String(request.model) === 'mock-sidekick' ? 'sidekick' : 'lead')
      expect(roles).toEqual(['lead', 'sidekick', 'lead', 'sidekick', 'lead', 'sidekick', 'lead', 'lead', 'lead', 'sidekick', 'lead', 'lead'])
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick').length).toBe(4)
      // Every Sidekick request ran under the configured independent route.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
        .every(request => (request as { readonly reasoningEffort?: string }).reasoningEffort === 'high')).toBe(true)
      // No leaked activation handles after settlement.
      expect(harness.service.handles.size).toBe(0)
    } finally {
      await harness.dispose()
    }
  })
})
describe('CMRR R05 — a poisoned cold Sidekick history is never resumed (E2)', () => {
  it('fails the resume with the exact quarantine reason and retires the exact Session', async () => {
    const leadDelegate = runCode([
      "const handoff = await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'investigate the failing build' })",
      'return { handoff }',
    ].join('\n'), 'call-delegate')
    const childEscalate = runCode([
      "await tools.collab_communicate({ content: 'the build fails because the fixture is stale' })",
      "return await tools.collab_handoff({ kind: 'escalate', message: 'I need a decision: replace the fixture or fix the build?' })",
    ].join('\n'), 'call-escalate')
    const harness = await mountFusionHarness({
      script: [leadDelegate, childEscalate, textResponse('lead notes the escalation')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-cold-poison')
      ask(lead, 'delegate the investigation')
      await until(() => harness.service.snapshot('lead-cold-poison')?.handoffs.some(handoff => handoff.kind === 'escalate' && handoff.phase === 'delivered'), 'escalation delivered')
      await until(() => lead.status === 'idle', 'the lead noted the escalation')
      const escalated = harness.service.snapshot('lead-cold-poison')!
      const sidekickSessionId = String(escalated.activations[0]!.nativeSessionId)
      const batchId = String(escalated.batches[0]!.batchId)

      // The confirmed start-activation receipt is the exact id of the initial
      // user message the subagent runtime committed for the reserved child.
      const childEvents = harness.eventsOf(sidekickSessionId)
      // rc.5 delivers the initial input as a plain user message; rc.4 delivers
      // it as the bound Lead's agent-message relay. Both are the same channel.
      const initialEvent = childEvents.find(event => event.type === 'user/message'
        && ['user', 'agent-message'].includes(String((event.data as { readonly source?: { readonly kind?: string } }).source?.kind)))
      expect(initialEvent).toBeDefined()
      const initialMessageId = String((initialEvent!.data as { readonly id: string }).id)
      const coordinator = harness.service.coordinator
      expect(coordinator).not.toBeNull()
      expect(coordinator!.sidekickInitialMessageId('lead-cold-poison' as never, sidekickSessionId as never)).toBe(initialMessageId)

      // The original Agent is gone after the activation settled; its durable
      // log is flushed before a write handle can continue it.
      await until(() => harness.ctx.agents.get(sidekickSessionId as never) === undefined, 'the original Sidekick Agent was disposed')
      const nextSeq = Math.max(...childEvents.map(event => event.seq)) + 1
      const persistence = harness.ctx.get('sessionPersistence') as {
        open(id: string, access: 'read' | 'write'): Promise<{
          read(offset?: number, length?: number): Promise<{ readonly events: readonly unknown[] }>
          append(events: readonly unknown[]): Promise<void>
          flush(): Promise<void>
          close(): Promise<void>
        }>
      }
      // Disposal drains the live router asynchronously; poll with read-only
      // handles (they never repair or truncate) until the durable log carries
      // the full observed prefix, so the write continuation never races it.
      let drained = false
      for (let attempt = 0; attempt < 50; attempt += 1) {
        try {
          const reader = await persistence.open(sidekickSessionId, 'read')
          const slice = await reader.read()
          await reader.close()
          if (slice.events.length >= childEvents.length) { drained = true; break }
        } catch { /* the drain is still in flight */ }
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      expect(drained).toBe(true)
      const writeHandle = await persistence.open(sidekickSessionId, 'write')
      // A full-envelope copy of the Session's own initial user message with a
      // fresh message id: the restored history now carries user-sourced text
      // the durable receipt never reserved. The fixture write bypasses the
      // live event router by design, so no runtime cache ever observes it.
      const forgedEvent = JSON.parse(JSON.stringify(initialEvent)) as { seq: number; data: { id: string } }
      forgedEvent.seq = nextSeq
      forgedEvent.data.id = 'forged-injected-message-id'
      await writeHandle.append([forgedEvent])
      await writeHandle.flush()
      await writeHandle.close()
      expect(harness.eventsOf(sidekickSessionId).some(event => (event.data as { readonly id?: string }).id === 'forged-injected-message-id')).toBe(false)

      // The Lead now produces the same-batch return. The Host loads the cold
      // history fresh, proves it against the durable receipt, refuses the
      // resume and retires the exact Session — no replacement, no child request.
      const leadReturn = ((request: never): ReturnType<typeof textResponse> => {
        const batch = batchIdOf(request as never)
        return runCode([
          "return await tools.collab_handoff({ kind: 'return_to_batch', batchId: '" + batch + "', message: 'replace the fixture' })",
        ].join('\n'), 'call-return')
      }) as unknown as ScriptStep
      harness.adapter.append(leadReturn)
      harness.adapter.append(textResponse('lead records the outcome'))
      const sidekickRequestsBefore = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick').length
      ask(lead, 'proceed with the decision for batch ' + batchId)
      await until(() => harness.service.snapshot('lead-cold-poison')?.activations.some(activation => activation.state === 'failed') === true, 'the resume activation failed')

      const snapshot = harness.service.snapshot('lead-cold-poison')!
      expect(snapshot.activations).toHaveLength(2)
      const failedActivation = snapshot.activations[1]!
      expect(failedActivation.state).toBe('failed')
      expect(String(failedActivation.nativeSessionId)).toBe(sidekickSessionId)
      // The exact bounded reason, carrying no user content.
      const failureEffect = snapshot.effects.find(effect => effect.effectType === 'resume-activation')
      expect(failureEffect?.state).toBe('failed')
      expect(failureEffect?.failureReason).toBe('the Sidekick Session contains untrusted user input or its initial native message cannot be verified')
      // No child model request was ever issued from the poisoned history.
      expect(harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')).toHaveLength(sidekickRequestsBefore)
      // The successful durable retirement ended the exact Session's binding;
      // no replacement Sidekick was created for the batch.
      expect(snapshot.bindings.find(binding => binding.role === 'sidekick')?.lifecycle).toBe('ended')
      expect(snapshot.bindings.filter(binding => binding.role === 'sidekick')).toHaveLength(1)
      // The receipt proof still reads the original initial message id.
      expect(coordinator!.sidekickInitialMessageId('lead-cold-poison' as never, sidekickSessionId as never)).toBe(initialMessageId)
    } finally {
      await harness.dispose()
    }
  })
})
