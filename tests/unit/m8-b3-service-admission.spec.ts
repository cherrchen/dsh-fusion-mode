/**
 * Service-level native admission and refusal branch coverage.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandAs, COLLAB_TASK_SELECT_TOOL } from '../../packages/contracts/src/index.ts'
import { collabToolDefinitions } from '../../packages/host/src/tools.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mountFusionHarness, nativeUserMessage, until, type FusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

function user(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

function enter(agent: Agent, messages: readonly UserMessage[]) {
  return { kind: 'enter' as const, messages: [...messages], assembly: {} as never, selection: agent.model.current()!, toolSet: {} as never }
}

async function preStep(harness: FusionHarness, agent: Agent, messages: readonly UserMessage[], turn: number, reject = false) {
  return await harness.ctx.waterfall('agent/pre-step', {
    agent, messages: [...messages], turn, step: 1, signal: new AbortController().signal, modelSelection: agent.model.current(),
  } as never, () => Promise.resolve(reject ? { kind: 'reject' as const } : enter(agent, messages)))
}

async function toolGate(harness: FusionHarness, agent: Agent, name: string) {
  return await harness.ctx.waterfall('tools/pre-execute', { agent, name } as never, () => Promise.resolve({ kind: 'allow' as const }))
}

async function stoppedLead(harness: FusionHarness, id: string): Promise<{ agent: Agent; original: UserMessage }> {
  const agent = await harness.createLead(id)
  const original = user('original task')
  agent.session.append('user/message', original, { surfaceOp: 'append' })
  agent.followup(original)
  await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
  harness.service.stop(id, 'trusted stop')
  await until(() => harness.service.snapshot(id)!.collaboration!.convergence === 'settled', 'stop settled')
  return { agent, original }
}

describe('DEC-B3-08 service admission guards', () => {
  it('fences replayed pre-Stop user input and repeated internal input while admitting two new occurrences', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial'), textResponse('selection omitted'), textResponse('selection omitted')], sidekickPreset: null })
    try {
      const { agent, original } = await stoppedLead(harness, 'lead-service-admission')
      agent.followup(original)
      const internal1 = createUserMessage({ content: [{ type: 'text', text: 'internal one' }], source: { kind: 'fusion-handoff', handoffId: 'one' } })
      const internal2 = createUserMessage({ content: [{ type: 'text', text: 'internal two' }], source: { kind: 'fusion-handoff', handoffId: 'two' } })
      agent.followup(internal1)
      agent.followup(internal2)
      expect(agent.inbox.nextTurn.map(message => message.id)).not.toContain(String(internal1.id))
      expect(agent.inbox.nextTurn.map(message => message.id)).not.toContain(String(internal2.id))
      const first = nativeUserMessage('first new input')
      const second = nativeUserMessage('second new input')
      agent.followup(first)
      agent.followup(second)
      await until(() => harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-service-admission'))!.nativeMessageIds.length === 2, 'new occurrences durably admitted')
      // The replayed pre-Stop occurrence is removed rather than admitted, and
      // the two proven pending occurrences keep their native order.
      expect(agent.inbox.nextTurn.map(message => String(message.id))).not.toContain(String(original.id))
      expect(agent.inbox.nextTurn.map(message => String(message.id))).toEqual([String(first.id), String(second.id)])
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-service-admission'))).toMatchObject({ status: 'awaiting', requestTurn: null, nativeMessageIds: [String(first.id), String(second.id)] })
      const beforeReplay = harness.service.snapshot('lead-service-admission')!
      const originalEvent = harness.eventsOf('lead-service-admission').find(event => event.type === 'user/message' && (event.data as { id?: unknown }).id === String(original.id))!
      await harness.ctx.emit('session/event', agent.session, originalEvent)
      expect(harness.service.snapshot('lead-service-admission')!.userTasks).toEqual(beforeReplay.userTasks)
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-service-admission'))!.nativeMessageIds).toEqual([String(first.id), String(second.id)])
    } finally {
      await harness.dispose()
    }
  })

  it('does not establish a stopped-Lead hold while the native Agent is still running', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent } = await stoppedLead(harness, 'lead-hold-running')
      const running = new Proxy(agent, {
        get(target, property, receiver) {
          if (property === 'status') return 'running'
          return Reflect.get(target, property, receiver)
        },
      })
      const internal = createUserMessage({ content: [{ type: 'text', text: 'internal while running' }], source: { kind: 'fusion-handoff', handoffId: 'running' } })
      await harness.ctx.emit('agent/inbox/inserted', { agent: running, message: internal } as never)
      harness.service['holdStoppedLead'](running)
      expect(agent.inbox.nextTurn.map(message => message.id)).not.toContain(String(internal.id))
      expect(harness.adapter.requests).toHaveLength(1)
      await harness.ctx.emit('agent/status', { agent, status: 'idle' } as never)
      expect(() => agent.runMaintenance(async () => {})).toThrow(/active work/)
    } finally {
      await harness.dispose()
    }
  })

  it('fences new holds synchronously during service teardown', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent } = await stoppedLead(harness, 'lead-hold-teardown')
      const dispose = harness.disposeService()
      const internal = createUserMessage({ content: [{ type: 'text', text: 'internal during teardown' }], source: { kind: 'fusion-handoff', handoffId: 'teardown' } })
      await harness.ctx.emit('agent/inbox/inserted', { agent, message: internal } as never)
      harness.service['holdStoppedLead'](agent)
      expect(agent.inbox.nextTurn.map(message => message.id)).not.toContain(String(internal.id))
      expect(harness.adapter.requests).toHaveLength(1)
      await dispose
      harness.service['holdStoppedLead'](agent)
      expect(() => agent.runMaintenance(async () => {})).not.toThrow()
    } finally {
      await harness.dispose()
    }
  })

  it('contains a native maintenance-owner refusal without losing later admission', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial'), textResponse('selection omitted')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-maintenance-refusal')
      const original = user('original task')
      agent.session.append('user/message', original, { surfaceOp: 'append' })
      agent.followup(original)
      await until(() => harness.adapter.requests.length === 1 && agent.status === 'idle', 'initial idle')
      const maintenance = agent.runMaintenance(async signal => { await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })) })
      harness.service.stop('lead-maintenance-refusal', 'trusted stop')
      const internal = createUserMessage({ content: [{ type: 'text', text: 'internal' }], source: { kind: 'fusion-handoff', handoffId: 'old' } })
      agent.followup(internal)
      expect(harness.service.diagnostics.some(message => message.includes('could not hold stopped Lead inbox'))).toBe(true)
      await maintenance
      const native = nativeUserMessage('new input')
      agent.followup(native)
      await until(() => harness.adapter.requests.length === 2, 'admission after maintenance refusal')
    } finally {
      await harness.dispose()
    }
  })

  it('clears a rejected maintenance hold and permits a later native retry', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent } = await stoppedLead(harness, 'lead-maintenance-retry')
      // Release the Stop hold with one trusted occurrence (the append emits the
      // native insertion without waking a turn), so the next hold attempt is a
      // genuinely new one.
      agent.inbox.append('next-turn', nativeUserMessage('release initial hold'))
      await until(() => harness.service['stoppedLeadHolds'].has('lead-maintenance-retry') === false, 'initial hold released')
      const rejected = new Proxy(agent, {
        get(target, property, receiver) {
          if (property === 'runMaintenance') return () => Promise.reject(new Error('maintenance rejected'))
          return Reflect.get(target, property, receiver)
        },
      })
      const first = createUserMessage({ content: [{ type: 'text', text: 'first internal' }], source: { kind: 'fusion-handoff', handoffId: 'first' } })
      await harness.ctx.emit('agent/inbox/inserted', { agent: rejected, message: first } as never)
      await until(() => harness.service.diagnostics.some(message => message.includes('stopped Lead inbox hold failed')), 'rejection reported')
      expect(harness.service['stoppedLeadHolds'].has('lead-maintenance-retry')).toBe(false)
      const second = createUserMessage({ content: [{ type: 'text', text: 'second internal' }], source: { kind: 'fusion-handoff', handoffId: 'second' } })
      await harness.ctx.emit('agent/inbox/inserted', { agent, message: second } as never)
      expect(harness.service['stoppedLeadHolds'].has('lead-maintenance-retry')).toBe(true)
      expect(() => agent.runMaintenance(async () => {})).toThrow(/active work/)
      agent.cancel({ kind: 'user' }, { keepInbox: true })
    } finally {
      await harness.dispose()
    }
  })

  it('rejects missing admissions, downstream rejection, duplicate request use and stale same-turn steps', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent, original } = await stoppedLead(harness, 'lead-prestep-refusals')
      expect(await preStep(harness, agent, [original], 1)).toMatchObject({ kind: 'reject' })
      // Admit one occurrence durably without releasing the hold so the guard
      // branches below are exercised deterministically.
      const native = nativeUserMessage('admitted input')
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-prestep-refusals'),
        sessionId: brandAs<'NativeSessionId'>('lead-prestep-refusals'),
        nativeMessageId: String(native.id),
        text: 'admitted input',
        pendingNativeMessageIds: [String(native.id)],
      })
      expect(await preStep(harness, agent, [user('unrelated')], 1)).toMatchObject({ kind: 'reject' })
      expect(await preStep(harness, agent, [native], 1, true)).toMatchObject({ kind: 'reject' })
      const results = await Promise.all([preStep(harness, agent, [native], 2), preStep(harness, agent, [native], 2)])
      expect(results.filter(result => result.kind === 'reject')).toHaveLength(1)
      expect(await preStep(harness, agent, [], 2)).toMatchObject({ kind: 'reject' })
      const gate = await toolGate(harness, agent, 'collab_plan_get')
      expect(gate).toMatchObject({ kind: 'deny' })
    } finally {
      await harness.dispose()
    }
  })

  it('handles a native user event without a message identity without granting post-Stop admission', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-missing-native-id')
      await harness.ctx.emit('session/event', agent.session, { type: 'user/message', seq: 2, time: Date.now(), data: { content: [], source: { kind: 'user' } } } as never)
      expect(harness.service.snapshot('lead-missing-native-id')!.userTasks).toHaveLength(1)
      harness.service.stop('lead-missing-native-id', 'trusted stop')
      await until(() => harness.service.snapshot('lead-missing-native-id')!.collaboration!.convergence === 'settled', 'stop settled')
      await harness.ctx.emit('session/event', agent.session, { type: 'user/message', seq: 2, time: Date.now(), data: { content: [], source: { kind: 'user' } } } as never)
      expect(harness.service.coordinator!.taskDecisionOf(brandAs<'LeadSessionId'>('lead-missing-native-id'))).toMatchObject({ status: 'stopped' })
    } finally {
      await harness.dispose()
    }
  })

  it('fails closed on malformed durable admission reconstructed after a Host restart', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'fusion-b3-corrupt-restart-'))
    const databasePath = join(workspaceRoot, 'state.sqlite')
    const first = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null, workspaceRoot, databasePath })
    try {
      const { agent, original } = await stoppedLead(first, 'lead-corrupt-restart')
      void agent
      void original
    } finally {
      await first.dispose()
    }
    const database = FusionDatabase.open({ path: databasePath })
    try {
      const store = new FusionStore(database)
      const lead = brandAs<'LeadSessionId'>('lead-corrupt-restart')
      store.transaction(lead, tx => tx.insertAuditEvent({ leadSessionId: lead, seq: (store.listAuditEvents(lead).at(-1)?.seq ?? 0) + 1, eventType: 'task-decision.admitted', actorSessionId: null, handoffId: null, detail: { admissionId: 'broken' }, createdAt: new Date(0).toISOString() }))
    } finally {
      database.close()
    }
    rmSync(join(workspaceRoot, 'sessions'), { recursive: true, force: true })
    const second = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null, workspaceRoot, databasePath })
    try {
      const agent = await second.createLead('lead-corrupt-restart')
      expect(await toolGate(second, agent, 'collab_plan_get')).toMatchObject({ kind: 'deny', reason: expect.stringContaining('unreadable') })
      const internal = createUserMessage({ content: [{ type: 'text', text: 'internal' }], source: { kind: 'fusion-handoff', handoffId: 'old' } })
      agent.followup(internal)
      expect(agent.inbox.nextTurn.map(message => message.id)).not.toContain(String(internal.id))
    } finally {
      await second.dispose()
      rmSync(workspaceRoot, { recursive: true, force: true })
    }
  })

  it('holds an already-aborted stopped Lead without starting a request', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent } = await stoppedLead(harness, 'lead-already-aborted')
      const controller = new AbortController()
      controller.abort()
      const result = await harness.ctx.waterfall('agent/pre-step', {
        agent, messages: [], turn: 1, step: 1, signal: controller.signal, modelSelection: agent.model.current(),
      } as never, () => Promise.resolve({ kind: 'reject' as const }))
      expect(result).toMatchObject({ kind: 'reject' })
      expect(harness.adapter.requests).toHaveLength(1)
    } finally {
      await harness.dispose()
    }
  })

  it('rejects invalid task-selection tool arguments before committing', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const agent = await harness.createLead('lead-tool-args')
      const definition = collabToolDefinitions(harness.service, { role: 'lead' }).find(tool => tool.name === COLLAB_TASK_SELECT_TOOL)!
      const exec = { agent, rootCallId: 'root', callId: 'call' } as never
      await expect(definition.execute({ choice: 'invalid' }, exec)).rejects.toThrow(/choice/)
      await expect(definition.execute({ choice: 'start-new' }, exec)).rejects.toThrow(/objective/)
      await expect(definition.execute({ choice: 'start-new', objective: '  ' }, exec)).rejects.toThrow(/objective/)
    } finally {
      await harness.dispose()
    }
  })

  it('allows only genuine new user messages after selection in the same turn', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const { agent } = await stoppedLead(harness, 'lead-selected-guards')
      const native = nativeUserMessage('admitted input')
      harness.service.coordinator!.noteUserInput({
        leadSessionId: brandAs<'LeadSessionId'>('lead-selected-guards'),
        sessionId: brandAs<'NativeSessionId'>('lead-selected-guards'),
        nativeMessageId: String(native.id),
        text: 'admitted input',
        pendingNativeMessageIds: [String(native.id)],
      })
      expect(await preStep(harness, agent, [native], 1)).toMatchObject({ kind: 'enter' })
      const actor = harness.service.actorOf(agent, 'lead')
      const operationKey = deriveOperationKey({ kind: 'task-select', leadSessionId: 'lead-selected-guards', sourceSessionId: 'lead-selected-guards', rootCallId: 'root', callId: 'call' })
      harness.service.taskSelect(actor, { choice: 'continue-existing' }, { operationKey, payloadHash: hashPayload({ choice: 'continue-existing' }), rootCallId: 'root', callId: 'call' })
      // An empty claim is the same turn's ordinary continuation after the
      // selection tool result; anything else must still prove its authority.
      expect(await preStep(harness, agent, [], 1)).toMatchObject({ kind: 'enter' })
      expect(await preStep(harness, agent, [user('old input')], 1)).toMatchObject({ kind: 'reject' })
      const fresh = nativeUserMessage('new input')
      agent.inbox.append('next-turn', fresh)
      expect(await preStep(harness, agent, [fresh], 1)).toMatchObject({ kind: 'enter' })
    } finally {
      await harness.dispose()
    }
  })
})