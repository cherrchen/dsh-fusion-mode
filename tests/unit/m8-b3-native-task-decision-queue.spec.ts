/**
 * Real native inbox identity/FIFO coverage at the retained Stop boundary.
 *
 * DEC-B3-13: one trusted new native user send re-authorises every still-pending
 * genuine user occurrence, releases the pre-claim hold, and lets the native
 * queue drain in its own FIFO order. DEC-B3-14: the durability of those
 * occurrences is native, never reconstructed by Fusion.
 */

import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { mountFusionHarness, nativeUserMessage, holdingProbeTool, until } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

const SELECT_CONTINUE = "return await tools.collab_task_select({ choice: 'continue-existing' })"

function selectContinue(id: string) {
  return toolCallResponse(id, 'run_code', { code: SELECT_CONTINUE, description: 'select task' })
}

function leadOf(harness: Awaited<ReturnType<typeof mountFusionHarness>>, id: string) {
  return brandAs<'LeadSessionId'>(id)
}

describe('DEC-B3-13/14 stopped native queue', () => {
  it('holds a running Stop queue, then one trusted send re-authorises every pending occurrence in FIFO order', async () => {
    const hold = holdingProbeTool('fixture_hold')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' }),
        selectContinue('select'),
        textResponse('selection turn continuation'),
        textResponse('after c'),
        textResponse('after d'),
      ],
      sidekickPreset: null,
      fixtureTools: [hold.tool],
    })
    try {
      const lead = await harness.createLead('lead-release-fifo')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await hold.started
      const taskId = harness.service.snapshot('lead-release-fifo')!.collaboration!.activeUserTaskId
      const first = nativeUserMessage('first queued')
      const second = nativeUserMessage('second queued')
      for (const message of [first, second]) lead.followup(message)
      harness.service.stop('lead-release-fifo', 'trusted stop')
      await until(() => harness.service.snapshot('lead-release-fifo')!.collaboration?.convergence === 'settled', 'stop settled')
      expect(hold.wasAborted()).toBe(true)
      // Q02: the independent occurrences keep their exact native identity and
      // order, and nothing is claimed or requested.
      expect(lead.inbox.nextTurn.map(message => String(message.id))).toEqual([String(first.id), String(second.id)])
      expect(harness.adapter.requests).toHaveLength(1)

      const explicit = nativeUserMessage('explicit new input')
      lead.followup(explicit)
      // Q03: one trusted send admits all three occurrences; the durable record
      // carries the real native identity list in native order.
      await until(() => {
        const decision = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-release-fifo'))
        return decision.status === 'awaiting' && decision.nativeMessageIds.length === 3
      }, 'three occurrences admitted together')
      const admitted = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-release-fifo'))
      expect(admitted).toMatchObject({ status: 'awaiting', nativeMessageIds: [String(first.id), String(second.id), String(explicit.id)] })
      // The native queue drains in its own FIFO order: the first claim is the
      // oldest occurrence, and the Lead's decision request sees that occurrence.
      await until(() => harness.adapter.requests.length >= 2, 'first admitted occurrence requested')
      const selectionRequest = harness.adapter.requests[1]!
      expect(selectionRequest.messages.map(message => message.id)).toContain(String(first.id))
      expect(selectionRequest.messages.map(message => message.id)).not.toContain(String(second.id))
      await until(() => harness.service.snapshot('lead-release-fifo')!.collaboration?.stopRequested === false, 'Continue A selected')
      const snapshot = harness.service.snapshot('lead-release-fifo')!
      expect(snapshot.collaboration?.activeUserTaskId).toBe(taskId)
      expect(snapshot.collaboration?.epoch).toBeGreaterThan(2)
      expect(harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-release-fifo'))).toMatchObject({
        status: 'selected', nativeMessageIds: [String(first.id), String(second.id), String(explicit.id)],
      })
      // The remaining occurrences execute as later native turns of the new
      // generation instead of being stranded or replayed.
      await until(() => harness.adapter.requests.length === 5, 'remaining queue drained')
      expect(harness.adapter.requests[2]!.messages.map(message => message.id)).not.toContain(String(second.id))
      expect(harness.adapter.requests[3]!.messages.map(message => message.id)).toContain(String(second.id))
      expect(harness.adapter.requests[4]!.messages.map(message => message.id)).toContain(String(explicit.id))
      await until(() => lead.inbox.nextTurn.length === 0 && lead.status === 'idle', 'queue empty')
    } finally {
      await harness.dispose()
    }
  })

  it('removes only exact old Fusion internal occurrences and preserves the proven user FIFO', async () => {
    const harness = await mountFusionHarness({
      script: [textResponse('initial'), selectContinue('select'), textResponse('after selection')],
      sidekickPreset: null,
    })
    try {
      const lead = await harness.createLead('lead-stopped-queue')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'initial idle')
      lead.inbox.clear()
      const internal = createUserMessage({ content: [{ type: 'text', text: 'old internal completion' }], source: { kind: 'fusion-handoff', handoffId: 'old' } })
      const queuedUser = nativeUserMessage('queued user request')
      const queuedUser2 = nativeUserMessage('second queued user request')
      lead.inbox.append('next-turn', internal)
      lead.inbox.append('next-turn', queuedUser)
      lead.inbox.append('next-turn', queuedUser2)
      expect(lead.inbox.nextTurn.map(message => message.id)).toEqual([internal.id, queuedUser.id, queuedUser2.id])
      harness.service.stop('lead-stopped-queue', 'trusted stop')
      // Only the unproven internal occurrence is removed; the real user
      // occurrences keep their identity and order.
      expect(lead.inbox.nextTurn.map(message => message.id)).toEqual([queuedUser.id, queuedUser2.id])
      await until(() => harness.service.snapshot('lead-stopped-queue')!.collaboration!.convergence === 'settled', 'stop settled')
      expect(harness.adapter.requests).toHaveLength(1)

      const native = nativeUserMessage('new native request')
      lead.followup(native)
      await until(() => {
        const decision = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-stopped-queue'))
        return decision.status === 'awaiting' && decision.nativeMessageIds.length === 3
      }, 'user occurrences admitted together')
      expect(harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-stopped-queue'))).toMatchObject({
        status: 'awaiting', nativeMessageIds: [String(queuedUser.id), String(queuedUser2.id), String(native.id)],
      })
      await until(() => harness.adapter.requests.length >= 2, 'selection request')
      for (const request of harness.adapter.requests) {
        expect(request.messages.map(message => message.id)).not.toContain(String(internal.id))
      }
    } finally {
      await harness.dispose()
    }
  })

  it('follows the actual native queue after a legal native queue removal and edit', async () => {
    const hold = holdingProbeTool('fixture_hold')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' }),
        selectContinue('select'), textResponse('selection continuation'), textResponse('after selection'),
      ],
      sidekickPreset: null,
      fixtureTools: [hold.tool],
    })
    try {
      const lead = await harness.createLead('lead-queue-mutation')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await hold.started
      const removed = nativeUserMessage('this occurrence will be removed')
      const edited = nativeUserMessage('this occurrence will be edited')
      lead.followup(removed)
      lead.followup(edited)
      harness.service.stop('lead-queue-mutation', 'trusted stop')
      await until(() => harness.service.snapshot('lead-queue-mutation')!.collaboration!.convergence === 'settled', 'stop settled')
      // The native queue operations a user can really perform: remove one item
      // and edit another. The admission must follow the surviving identities.
      expect(lead.inbox.remove(removed.id)).toBe(true)
      expect(lead.inbox.replace(edited.id, { ...edited, content: [{ type: 'text', text: 'edited content runs' }] })).toBe(true)
      const explicit = nativeUserMessage('explicit new input')
      lead.followup(explicit)
      await until(() => {
        const decision = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-queue-mutation'))
        return decision.status === 'awaiting' && decision.nativeMessageIds.length === 2
      }, 'surviving occurrences admitted')
      expect(harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-queue-mutation'))).toMatchObject({
        status: 'awaiting', nativeMessageIds: [String(edited.id), String(explicit.id)],
      })
      await until(() => harness.adapter.requests.length >= 2, 'selection request')
      expect(harness.adapter.requests[1]!.messages.map(message => message.id)).toContain(String(edited.id))
      for (const request of harness.adapter.requests) {
        expect(request.messages.map(message => message.id)).not.toContain(String(removed.id))
      }
      expect(JSON.stringify(harness.adapter.requests[1]!.messages)).toContain('edited content runs')
    } finally {
      await harness.dispose()
    }
  })

  it('keeps ordinary native FIFO and queued occurrences untouched by a Fusion Stop', async () => {
    const hold = holdingProbeTool('fixture_ordinary_hold')
    const harness = await mountFusionHarness({
      script: [
        textResponse('fusion initial'),
        toolCallResponse('hold-ordinary', 'run_code', { code: 'return await tools.fixture_ordinary_hold({})', description: 'hold ordinary turn' }),
        textResponse('ordinary first'), textResponse('ordinary second'),
      ],
      sidekickPreset: null,
      fixtureTools: [hold.tool],
    })
    try {
      const fusion = await harness.createLead('lead-queue-isolation')
      const original = createUserMessage({ content: [{ type: 'text', text: 'fusion task' }], source: { kind: 'user' } })
      fusion.session.append('user/message', original, { surfaceOp: 'append' })
      fusion.followup(original)
      await until(() => harness.adapter.requests.length >= 1 && fusion.status === 'idle', 'fusion idle')
      const ordinary = await harness.createOrdinary('ordinary-queue-isolation')
      const running = createUserMessage({ content: [{ type: 'text', text: 'ordinary running' }], source: { kind: 'user' } })
      ordinary.session.append('user/message', running, { surfaceOp: 'append' })
      ordinary.followup(running)
      await hold.started
      const first = createUserMessage({ content: [{ type: 'text', text: 'ordinary queued one' }], source: { kind: 'user' } })
      const second = createUserMessage({ content: [{ type: 'text', text: 'ordinary queued two' }], source: { kind: 'user' } })
      for (const message of [first, second]) {
        ordinary.session.append('user/message', message, { surfaceOp: 'append' })
        ordinary.followup(message)
      }
      harness.service.stop('lead-queue-isolation', 'trusted stop')
      await until(() => harness.service.snapshot('lead-queue-isolation')!.collaboration?.convergence === 'settled', 'fusion stop settled')
      expect(ordinary.inbox.nextTurn.map(message => String(message.id))).toEqual([String(first.id), String(second.id)])
      expect(harness.service.snapshot('ordinary-queue-isolation')!.collaboration).toBeNull()
      hold.release()
      await until(() => ordinary.status === 'idle' && ordinary.inbox.nextTurn.length === 0, 'ordinary FIFO drained')
      expect(harness.eventsOf('ordinary-queue-isolation').some(event => event.type === 'turn/end' && event.data.reason?.kind === 'aborted')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps queue admission and Stop epochs independent across two Fusion Leads', async () => {
    // Two real Fusion domains and a Stop boundary: macOS CI runners can push
    // this legitimate wait past the global 30 s budget, so give it headroom.
    const harness = await mountFusionHarness({ script: [textResponse('lead one initial'), textResponse('lead two initial'), textResponse('lead one selection')], sidekickPreset: null })
    try {
      const firstLead = await harness.createLead('lead-queue-domain-one')
      const secondLead = await harness.createLead('lead-queue-domain-two')
      for (const [lead, text] of [[firstLead, 'task one'], [secondLead, 'task two']] as const) {
        const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
        lead.session.append('user/message', message, { surfaceOp: 'append' })
        lead.followup(message)
      }
      await until(() => harness.adapter.requests.length === 2 && firstLead.status === 'idle' && secondLead.status === 'idle', 'both Leads idle')
      harness.service.stop('lead-queue-domain-one', 'trusted stop one')
      await until(() => harness.service.snapshot('lead-queue-domain-one')!.collaboration?.convergence === 'settled', 'first domain stopped')
      const firstInput = nativeUserMessage('continue task one')
      const secondInput = createUserMessage({ content: [{ type: 'text', text: 'continue task two' }], source: { kind: 'user' } })
      firstLead.followup(firstInput)
      secondLead.session.append('user/message', secondInput, { surfaceOp: 'append' })
      secondLead.followup(secondInput)
      await until(() => harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-queue-domain-one'))!.nativeMessageIds.includes(String(firstInput.id)), 'first domain admitted')
      expect(harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-queue-domain-two'))).toMatchObject({ status: 'stopped' })
      expect(harness.service.snapshot('lead-queue-domain-one')!.collaboration?.stopRequested).toBe(true)
      expect(harness.service.snapshot('lead-queue-domain-two')!.collaboration?.stopRequested).toBe(false)
      expect(harness.service.snapshot('lead-queue-domain-two')!.collaboration?.activeUserTaskId).not.toBe(harness.service.snapshot('lead-queue-domain-one')!.collaboration?.activeUserTaskId)
      // The first domain's task-decision request and the second domain's
      // ordinary input are legitimately concurrent. Counting exactly three
      // requests is therefore a race: when the decision request is scheduled
      // first, the total moves 2 -> 3 -> 4 before the second Lead becomes idle.
      // Wait for the second Lead's own completion and identify its occurrence
      // instead of depending on the transient total.
      await until(() => harness.adapter.requests.length >= 3 && secondLead.status === 'idle', 'second domain processed its own input')
      expect(harness.adapter.requests.slice(2).some(request => request.messages.map(message => String(message.id)).includes(String(secondInput.id)))).toBe(true)
      expect(harness.service.snapshot('lead-queue-domain-one')!.collaboration?.epoch).toBeGreaterThan(1)
    } finally {
      await harness.dispose()
    }
  }, 60_000)

  it('orders a Stop and a simultaneous new native input into one durable admission', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial'), selectContinue('select')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-stop-input-race')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'initial idle')
      const incoming = nativeUserMessage('new input at Stop boundary')
      const [stopped] = await Promise.all([
        Promise.resolve(harness.service.stop('lead-stop-input-race', 'trusted racing stop')),
        Promise.resolve().then(() => lead.followup(incoming)),
      ])
      expect(stopped.persisted).toBe(true)
      await until(() => harness.service.snapshot('lead-stop-input-race')!.collaboration?.convergence === 'settled', 'racing stop settled')
      await until(() => harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-stop-input-race'))!.nativeMessageIds.includes(String(incoming.id)), 'racing input admitted')
      const decision = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-stop-input-race'))!
      expect(decision).toMatchObject({ status: 'awaiting', nativeMessageIds: [String(incoming.id)] })
      expect(decision.stoppedEpoch).toBe(2)
      expect(harness.service.snapshot('lead-stop-input-race')!.collaboration?.epoch).toBe(3)
      expect(harness.service.snapshot('lead-stop-input-race')!.collaboration?.stopRequested).toBe(true)
      // The trusted racing send is a release trigger: exactly one decision
      // request follows, and the admitted occurrence is what it sees.
      await until(() => harness.adapter.requests.length === 2, 'single decision request from the racing send')
      expect(harness.adapter.requests[1]!.messages.map(message => message.id)).toContain(String(incoming.id))
    } finally {
      await harness.dispose()
    }
  })

  it('repeated Stop is idempotent and never withdraws the independent user queue', async () => {
    const hold = holdingProbeTool('fixture_hold')
    const harness = await mountFusionHarness({
      script: [toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' })],
      sidekickPreset: null,
      fixtureTools: [hold.tool],
    })
    try {
      const lead = await harness.createLead('lead-repeated-stop')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await hold.started
      const first = nativeUserMessage('queued one')
      const second = nativeUserMessage('queued two')
      lead.followup(first)
      lead.followup(second)
      harness.service.stop('lead-repeated-stop', 'trusted stop')
      await until(() => harness.service.snapshot('lead-repeated-stop')!.collaboration?.convergence === 'settled', 'stop settled')
      const before = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-repeated-stop'))
      const epochBefore = harness.service.snapshot('lead-repeated-stop')!.collaboration!.epoch
      const repeated = harness.service.stop('lead-repeated-stop', 'trusted repeated stop')
      expect(repeated.alreadyStopped).toBe(true)
      expect(lead.inbox.nextTurn.map(message => String(message.id))).toEqual([String(first.id), String(second.id)])
      expect(harness.adapter.requests).toHaveLength(1)
      expect(harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-repeated-stop'))).toEqual(before)
      expect(harness.service.snapshot('lead-repeated-stop')!.collaboration!.epoch).toBe(epochBefore)
    } finally {
      await harness.dispose()
    }
  })

  it('does not duplicate the durable admission for a repeated or replayed user occurrence', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('initial')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-admission-idempotent')
      const original = createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } })
      lead.session.append('user/message', original, { surfaceOp: 'append' })
      lead.followup(original)
      await until(() => harness.adapter.requests.length === 1 && lead.status === 'idle', 'initial idle')
      harness.service.stop('lead-admission-idempotent', 'trusted stop')
      await until(() => harness.service.snapshot('lead-admission-idempotent')!.collaboration?.convergence === 'settled', 'stop settled')
      const explicit = nativeUserMessage('explicit new input')
      lead.followup(explicit)
      await until(() => harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-admission-idempotent'))!.nativeMessageIds.includes(String(explicit.id)), 'first admission')
      await until(() => lead.status === 'idle', 'selection turn settled')
      const admitted = harness.service.snapshot('lead-admission-idempotent')!.audit.filter(event => event.eventType === 'task-decision.admitted').length
      const epoch = harness.service.snapshot('lead-admission-idempotent')!.collaboration!.epoch
      // A transport replay or a repeated host call for the same occurrence must
      // not create a second admission or a second execution generation.
      harness.service.coordinator!.noteUserInput({
        leadSessionId: leadOf(harness, 'lead-admission-idempotent'),
        sessionId: brandAs<'NativeSessionId'>('lead-admission-idempotent'),
        nativeMessageId: String(explicit.id),
        text: 'explicit new input',
        pendingNativeMessageIds: [String(explicit.id)],
      })
      expect(harness.service.snapshot('lead-admission-idempotent')!.audit.filter(event => event.eventType === 'task-decision.admitted').length).toBe(admitted)
      expect(harness.service.snapshot('lead-admission-idempotent')!.collaboration!.epoch).toBe(epoch)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a selection-omitted turn from stranding the rest of the authorised queue', async () => {
    const hold = holdingProbeTool('fixture_hold')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' }),
        textResponse('selection omitted for the first occurrence'),
        textResponse('selection omitted for the second occurrence'),
        textResponse('selection omitted for the third occurrence'),
      ],
      sidekickPreset: null,
      fixtureTools: [hold.tool],
    })
    try {
      const lead = await harness.createLead('lead-selection-omitted')
      lead.followup(nativeUserMessage('long task'))
      await hold.started
      const firstQueued = nativeUserMessage('queued one')
      const secondQueued = nativeUserMessage('queued two')
      lead.followup(firstQueued)
      lead.followup(secondQueued)
      harness.service.stop('lead-selection-omitted', 'trusted stop')
      await until(() => harness.service.snapshot('lead-selection-omitted')!.collaboration!.convergence === 'settled', 'stop settled')
      const explicit = nativeUserMessage('explicit new input')
      lead.followup(explicit)
      // Every authorised occurrence gets its own bounded decision turn even
      // when the model never calls collab_task_select: no user input is lost.
      await until(() => harness.adapter.requests.length >= 4, 'each occurrence asked once')
      for (const [index, message] of [firstQueued, secondQueued, explicit].entries()) {
        expect(harness.adapter.requests[index + 1]!.messages.map(entry => entry.id)).toContain(String(message.id))
      }
      const decision = harness.service.coordinator!.taskDecisionOf(leadOf(harness, 'lead-selection-omitted'))
      expect(decision).toMatchObject({ status: 'awaiting', requestTurn: 4 })
      expect(lead.inbox.nextTurn).toHaveLength(0)
      expect(harness.service.snapshot('lead-selection-omitted')!.collaboration?.stopRequested).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('does not reconstruct a queue the native graceful restart already cleared', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'fusion-b3-queue-graceful-'))
    const databasePath = join(workspaceRoot, 'state.sqlite')
    const hold = holdingProbeTool('fixture_hold')
    const first = await mountFusionHarness({ script: [textResponse('initial'), toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' })], sidekickPreset: null, workspaceRoot, databasePath, fixtureTools: [hold.tool] })
    try {
      const lead = await first.createLead('lead-queue-graceful')
      const original = nativeUserMessage('original task')
      lead.followup(original)
      await until(() => first.adapter.requests.length === 1 && lead.status === 'idle', 'initial idle')
      lead.followup(nativeUserMessage('running task'))
      await hold.started
      const firstQueued = nativeUserMessage('old queued one')
      const secondQueued = nativeUserMessage('old queued two')
      lead.followup(firstQueued)
      lead.followup(secondQueued)
      first.service.stop('lead-queue-graceful', 'trusted stop before graceful restart')
      await until(() => first.service.snapshot('lead-queue-graceful')!.collaboration!.convergence === 'settled', 'stop settled')
      expect(lead.inbox.nextTurn.map(message => String(message.id))).toEqual([String(firstQueued.id), String(secondQueued.id)])
      await first.ctx.get('sessionPersistence')!.flush()
    } finally {
      // Graceful native disposal is expected to clear the pending inbox: this is
      // the accepted rc.5 lifecycle, and Fusion never reconstructs it.
      await first.dispose()
    }
    const second = await mountFusionHarness({ script: [textResponse('selection turn'), textResponse('selection continuation')], sidekickPreset: null, workspaceRoot, databasePath })
    try {
      const handle = await second.ctx.get('agents')!.resume({ resumeSessionId: 'lead-queue-graceful' as never, agentOptions: { provider: 'mock', model: 'mock-lead' } })
      const lead = handle.agent
      await until(() => lead.status === 'idle', 'resumed Lead idle')
      // The native teardown cleared the queue; nothing is rebuilt and no model
      // request is produced by the surviving durable Stop.
      expect(lead.inbox.nextTurn).toHaveLength(0)
      expect(second.adapter.requests).toHaveLength(0)
      expect(second.service.snapshot('lead-queue-graceful')!.collaboration).toMatchObject({ stopRequested: true, convergence: 'settled' })
      expect(second.service.coordinator!.taskDecisionOf(leadOf(second, 'lead-queue-graceful'))).toMatchObject({ status: 'stopped' })
      const newInput = nativeUserMessage('new input after restart')
      lead.followup(newInput)
      await until(() => second.adapter.requests.length === 1, 'new input after restart can start a request')
      expect(second.adapter.requests[0]!.messages.map(message => message.id)).toContain(String(newInput.id))
    } finally {
      await second.dispose()
      rmSync(workspaceRoot, { recursive: true, force: true })
    }
  })

  it('holds a queue that really survived a crash snapshot and re-authorises it only on a new send', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'fusion-b3-queue-survive-'))
    const snapshotRoot = mkdtempSync(join(tmpdir(), 'fusion-b3-queue-snapshot-'))
    const databasePath = join(workspaceRoot, 'state.sqlite')
    const hold = holdingProbeTool('fixture_hold')
    const first = await mountFusionHarness({ script: [textResponse('initial'), toolCallResponse('hold', 'run_code', { code: 'return await tools.fixture_hold({})', description: 'hold the Lead' })], sidekickPreset: null, workspaceRoot, databasePath, sessionCompression: 'none', fixtureTools: [hold.tool] })
    let firstQueuedId = ''
    let secondQueuedId = ''
    try {
      const lead = await first.createLead('lead-queue-survive')
      lead.followup(nativeUserMessage('original task'))
      await until(() => first.adapter.requests.length === 1 && lead.status === 'idle', 'initial idle')
      lead.followup(nativeUserMessage('running task'))
      await hold.started
      const firstQueued = nativeUserMessage('surviving queued one')
      const secondQueued = nativeUserMessage('surviving queued two')
      firstQueuedId = String(firstQueued.id)
      secondQueuedId = String(secondQueued.id)
      lead.followup(firstQueued)
      lead.followup(secondQueued)
      first.service.stop('lead-queue-survive', 'trusted stop before crash')
      await until(() => first.service.snapshot('lead-queue-survive')!.collaboration!.convergence === 'settled', 'stop settled')
      await first.ctx.get('sessionPersistence')!.flush()
      // Simulate an abnormal exit: preserve the Session log as it was before any
      // graceful teardown could clear the pending inbox.
      cpSync(join(workspaceRoot, 'sessions'), join(snapshotRoot, 'sessions'), { recursive: true })
    } finally {
      await first.dispose()
    }
    rmSync(join(workspaceRoot, 'sessions'), { recursive: true, force: true })
    cpSync(join(snapshotRoot, 'sessions'), join(workspaceRoot, 'sessions'), { recursive: true })
    const second = await mountFusionHarness({ script: [textResponse('selection turn'), textResponse('selection continuation'), textResponse('after surviving two')], sidekickPreset: null, workspaceRoot, databasePath, sessionCompression: 'none' })
    try {
      const handle = await second.ctx.get('agents')!.resume({ resumeSessionId: 'lead-queue-survive' as never, agentOptions: { provider: 'mock', model: 'mock-lead' } })
      const lead = handle.agent
      await until(() => lead.status === 'idle', 'resumed Lead idle')
      // The surviving occurrences are real native queue entries: Fusion must not
      // replay them, must not reconstruct new identities, and must not run a
      // model request on its own.
      expect(lead.inbox.nextTurn.map(message => String(message.id))).toEqual([firstQueuedId, secondQueuedId])
      expect(second.adapter.requests).toHaveLength(0)
      expect(second.service.snapshot('lead-queue-survive')!.collaboration).toMatchObject({ stopRequested: true })
      const newInput = nativeUserMessage('new input after crash')
      lead.followup(newInput)
      await until(() => second.adapter.requests.length >= 1, 'trusted send releases the surviving queue')
      expect(second.adapter.requests[0]!.messages.map(message => message.id)).toContain(firstQueuedId)
      const admitted = second.service.coordinator!.taskDecisionOf(leadOf(second, 'lead-queue-survive'))
      expect(admitted).toMatchObject({ status: 'awaiting', nativeMessageIds: [firstQueuedId, secondQueuedId, String(newInput.id)] })
    } finally {
      await second.dispose()
      rmSync(workspaceRoot, { recursive: true, force: true })
      rmSync(snapshotRoot, { recursive: true, force: true })
    }
  })
})