/**
 * Convergence tracking and approval-decision guards of the service.
 *
 * A control action (Stop, Pause, steering correction) may claim convergence
 * only after every withdrawn native effect has really ended. The tests drive the
 * real coordinator: a durable withdrawal checkpoint, a refused checkpoint that
 * must leave the pending set untouched, and the held-approval abort that must
 * never touch another domain's request. The approval-decision refusals are
 * asserted on their returned verdict and on the untouched hold.
 *
 * @module tests/unit/m8e-service-plan-converge
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { brandAs, type OperationKey } from '../../packages/contracts/src/index.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { deriveOperationKey, hashPayload } from '../../packages/host/src/domain/identity.ts'
import { mountFusionHarness, type FusionHarness } from '../native/support/fusion-harness.ts'

const LEAD = 'lead-plan-converge'

/**
 * The convergence / approval internals this oracle drives directly.
 *
 * Private members are reached through one named seam so every test states the
 * exact state it reads or seeds instead of scattering inline assertions.
 */
interface ConvergenceSeam {
  converging: Map<string, Set<string>>
  readonly held: Map<string, {
    readonly record: { readonly leadSessionId: string }
    abort(): void
    settle(outcome: string): boolean
  }>
  coordinatorImpl: unknown
  trackConvergence(
    coordinator: unknown,
    leadSessionId: string,
    liveActivations: readonly { readonly activationId: string }[],
    leadTurnLive?: boolean,
  ): void
  noteActivationSettled(leadSessionId: string, activationId: string): void
  convergeControl(
    leadSessionId: string,
    liveActivations: readonly { readonly activationId: string; readonly sessionId: string }[],
    includeLeadTurn?: boolean,
  ): void
  decideApproval(leadSessionId: string, approvalId: string, observationToken: string, decision: 'allow-once' | 'deny'): boolean
}

function operation(seed: string, kind: string, leadId = LEAD): { operationKey: OperationKey; payloadHash: string; rootCallId: string; callId: string } {
  return {
    operationKey: deriveOperationKey({ kind, leadSessionId: leadId, sourceSessionId: leadId, rootCallId: 'root-' + seed, callId: 'call-' + seed }),
    payloadHash: hashPayload({ seed, kind }),
    rootCallId: 'root-' + seed,
    callId: 'call-' + seed,
  }
}

/** Create the plan, one batch and its prepared delegate activation. */
async function delegatedBatch(harness: FusionHarness, lead: Agent, leadId = LEAD): Promise<{ actor: TrustedActor; activationId: string }> {
  const coordinator = harness.service.coordinator!
  const taskId = coordinator.noteUserInput({
    leadSessionId: brandAs<'LeadSessionId'>(leadId),
    sessionId: brandAs<'NativeSessionId'>(leadId),
    nativeMessageId: 'native-converge',
    text: 'deliver the increment',
  })
  if (taskId === null) throw new Error('expected an open user task')
  coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(leadId))
  const actor = harness.service.actorOf(lead, 'lead')
  const planOperation = operation('plan', 'plan', leadId)
  const plan = harness.service.planSet(actor, {
    objective: 'ship',
    constraints: [],
    criteria: [{ criterionId: 'G', description: 'done', required: true, evidenceRequired: false }],
    tasks: [{ taskId: 'T1', title: 'work', description: 'work', assignee: 'sidekick', dependsOn: [], criteria: [] }],
    reason: 'initial',
  }, planOperation.operationKey, planOperation.payloadHash)
  const batchOperation = operation('batch', 'batch', leadId)
  const batch = harness.service.batchDefine(actor, {
    planRevision: plan.revision,
    taskIds: ['T1'],
    objective: 'work',
    criteria: [{ criterionId: 'B', description: 'done', required: true, evidenceRequired: false }],
    reason: 'first',
  }, batchOperation.operationKey, batchOperation.payloadHash)
  const handoff = await coordinator.prepareHandoff({
    actor,
    input: { kind: 'delegate', strategy: 'fresh', batchId: batch.batchId, message: 'implement' },
    route: { provider: 'mock', model: 'mock-sidekick' },
    context: operation('delegate', 'handoff', leadId),
  })
  const activationId = String(handoff.activation!.activationId)
  await coordinator.resolveBoundary({ leadSessionId: brandAs<'LeadSessionId'>(leadId), handoffId: handoff.handoffId, success: true, reason: null })
  await coordinator.activationStarted({
    leadSessionId: brandAs<'LeadSessionId'>(leadId),
    activationId: brandAs<'ActivationId'>(activationId),
    receipt: 'receipt-' + leadId,
  })
  return { actor, activationId }
}

describe('convergence tracking', () => {
  it('refuses to track without a coordinator and keeps the pending set on an unproven end', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ConvergenceSeam
      void lead
      // No coordinator: nothing can be tracked or converged.
      seam.trackConvergence(null, LEAD, [{ activationId: 'anything' }])
      expect(seam.converging.size).toBe(0)

      const second = LEAD + '-x'
      const { activationId } = await delegatedBatch(harness, await harness.createLead(second), second)
      // A fabricated activation has no durable withdrawal row: the checkpoint
      // refuses, and the pending identity survives for a later trusted end.
      seam.converging.set(second, new Set(['ghost-activation']))
      seam.noteActivationSettled(second, 'ghost-activation')
      expect([...seam.converging.get(second)!]).toEqual(['ghost-activation'])
      expect(harness.service.snapshot(second)!.collaboration!.convergence).not.toBe('settled')
      expect(activationId.length).toBeGreaterThan(0)
    } finally {
      await harness.dispose()
    }
  })

  it('converges only when the last withdrawn activation and the Lead turn really ended', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const { activationId } = await delegatedBatch(harness, lead)
      const seam = harness.service as unknown as ConvergenceSeam
      const coordinator = harness.service.coordinator!
      // A real control action withdraws the generation the activations belong to.
      expect(harness.service.pause(LEAD, 'user pause').persisted).toBe(true)

      // Two pending ends: the first trusted end must not settle the domain.
      seam.converging.set(LEAD, new Set([activationId, 'still-pending']))
      seam.noteActivationSettled(LEAD, activationId)
      expect([...seam.converging.get(LEAD)!]).toEqual(['still-pending'])
      expect(harness.service.snapshot(LEAD)!.collaboration!.convergence).toBe('cancel-requested')

      // End the last activation: the domain settles durably.
      seam.converging.set(LEAD, new Set([activationId]))
      seam.noteActivationSettled(LEAD, activationId)
      expect(seam.converging.has(LEAD)).toBe(false)
      expect(harness.service.snapshot(LEAD)!.collaboration!.convergence).toBe('settled')
      expect(coordinator.authorityOf(LEAD)!.phase).toBe('paused')
    } finally {
      await harness.dispose()
    }
  })

  it('aborts only the held approvals of the converging domain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as ConvergenceSeam
      const aborted: string[] = []
      seam.held.set('approval-own', {
        record: { leadSessionId: LEAD },
        abort: () => { aborted.push('approval-own') },
        settle: () => true,
      })
      seam.held.set('approval-foreign', {
        record: { leadSessionId: 'other-domain' },
        abort: () => { aborted.push('approval-foreign') },
        settle: () => true,
      })
      seam.convergeControl(LEAD, [], false)
      expect(aborted).toEqual(['approval-own'])
      expect(harness.service.snapshot(LEAD)!.collaboration!.leadSessionId).toBe(LEAD)
      void lead
    } finally {
      await harness.dispose()
    }
  })
})

describe('approval decision refusal', () => {
  it('refuses when the durable coordinator is unavailable and keeps the hold', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ConvergenceSeam
      seam.held.set('approval-no-store', {
        record: { leadSessionId: LEAD },
        abort: () => {},
        settle: () => true,
      })
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = null
      try {
        expect(harness.service.decideApproval(LEAD, 'approval-no-store', 'token', 'deny')).toBe(false)
      } finally {
        seam.coordinatorImpl = coordinator
      }
      expect(seam.held.has('approval-no-store')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('refuses a decision for a domain with no resident Lead Agent', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as ConvergenceSeam
      seam.held.set('approval-no-agent', {
        record: { leadSessionId: 'ghost-domain' },
        abort: () => {},
        settle: () => true,
      })
      expect(harness.service.decideApproval('ghost-domain', 'approval-no-agent', 'token', 'deny')).toBe(false)
      expect(seam.held.has('approval-no-agent')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
