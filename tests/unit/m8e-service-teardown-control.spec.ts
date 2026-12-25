/**
 * The model-free control surface: actor trust, control defaults and recovery.
 *
 * `/fusion` must never invent an actor, a stored batch identity, a resume
 * delivery or a recovery confirmation. These tests drive the real methods with
 * recording doubles only for the durable transaction they call into, and assert
 * the exact refusal or de-normalized value the user sees.
 *
 * @module tests/unit/m8e-service-teardown-control
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { FUSION_MODE_ID } from '../../packages/contracts/src/index.ts'
import { mountCompat } from '../support/compat.ts'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

const dirs: string[] = []

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** Invoke one real private method with a crafted receiver. */
function invoke(thisArg: unknown, name: string, ...args: unknown[]): unknown {
  const method = (DshFusionPresetService.prototype as unknown as Record<string, unknown>)[name] as (
    this: unknown, ...rest: unknown[]
  ) => unknown
  return method.call(thisArg, ...args)
}

/** Mount the production row on unusable storage. */
async function mountUnavailable(): Promise<Context> {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-control-'))
  dirs.push(dir)
  const blocker = join(dir, 'blocker')
  writeFileSync(blocker, 'not a directory')
  const ctx = new Context()
  await mountCompat(ctx)
  await ctx.plugin(DshFusionPresetService, { sidekickPreset: null, databasePath: join(blocker, 'state.sqlite') })
  return ctx
}

describe('trusted actor resolution', () => {
  it('refuses a mounted role that contradicts the durable binding', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-actor-role')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return () => ({ role: 'lead', leadSessionId: 'lead-actor-role', nativeSessionId: 'lead-actor-role' })
          return Reflect.get(target, property, receiver)
        },
      })
      try {
        harness.service.actorOf(lead, 'sidekick')
        expect.unreachable('a Lead preset may not act as a Sidekick')
      } catch (error) {
        expect(error).toMatchObject({ code: 'NOT_AUTHORIZED' })
        expect((error as Error).message).toContain('role its composition claims')
      }
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('refuses a binding whose collaboration authority is gone and both unbound role messages', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-actor-authority')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'authorityOf') return () => undefined
          return Reflect.get(target, property, receiver)
        },
      })
      try {
        harness.service.actorOf(lead, 'lead')
        expect.unreachable('an unknown domain has no trusted actor')
      } catch (error) {
        expect(error).toMatchObject({ code: 'NOT_AUTHORIZED' })
        expect((error as Error).message).toContain('collaboration domain is unknown')
      }
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('names the missing binding per role for a Session outside the collaboration domain', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const ordinary = await harness.createOrdinary('ordinary-actor')
      for (const role of ['lead', 'sidekick'] as const) {
        try {
          harness.service.actorOf(ordinary, role)
          expect.unreachable('an ordinary Session is not a Fusion role')
        } catch (error) {
          expect(error).toMatchObject({ code: 'NOT_AUTHORIZED' })
          if (role === 'sidekick') expect((error as Error).message).toContain('no durable activation binding')
          else expect((error as Error).message).toContain('not a bound Fusion role')
        }
      }
    } finally {
      await harness.dispose()
    }
  })
})

describe('handoff fencing and acceptance defaults', () => {
  it('refuses to reopen a quarantined batch and never stages a handoff for it', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-handoff-fence')
      const sourceAgent = await harness.createSidekickImpostor('sidekick-handoff-source')
      const actor = harness.service.actorOf(lead, 'lead')
      harness.service['quarantinedSidekicks'].add('sidekick-quarantined')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'snapshot') {
            return () => ({
              ...target.snapshot('lead-handoff-fence' as never),
              batches: [{ batchId: 'batch-quarantined', sidekickSessionId: 'sidekick-quarantined' }],
            })
          }
          return Reflect.get(target, property, receiver)
        },
      })
      try {
        await harness.service.handoff(actor, { kind: 'rework', batchId: 'batch-quarantined' } as never, {
          rootCallId: 'root-quarantined',
        } as never, sourceAgent)
        expect.unreachable('a quarantined batch may not be reopened')
      } catch (error) {
        expect(error).toMatchObject({ code: 'INVALID_STATE' })
        expect((error as Error).message).toContain('untrusted user input')
      }
      expect(harness.service['staged'].size).toBe(0)
      harness.service['quarantinedSidekicks'].delete('sidekick-quarantined')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('keeps null acceptance identities out of the model-facing result and defaults the cycle batch', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-handoff-null')
      const sourceAgent = await harness.createSidekickImpostor('sidekick-handoff-null')
      const actor = harness.service.actorOf(lead, 'lead')
      const cycles: unknown[] = []
      harness.service['observeHandoffCycle'] = (...args: unknown[]) => { cycles.push(args) }
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'prepareHandoff') {
            return () => Promise.resolve({ handoffId: 'handoff-null', kind: 'return_to_batch', batchId: null, targetSessionId: null, activation: null })
          }
          if (property === 'authorityOf') return () => undefined
          return Reflect.get(target, property, receiver)
        },
      })
      const output = await harness.service.handoff(actor, { kind: 'return_to_batch' } as never, {
        rootCallId: 'root-null',
      } as never, sourceAgent)
      expect(output).toEqual({ handoffId: 'handoff-null', kind: 'return_to_batch', accepted: true })
      expect(cycles).toEqual([['lead-handoff-null', 'return_to_batch', null]])
      const staged = [...harness.service['staged'].values()] as { epoch: number; handoffId: string }[]
      expect(staged[0]).toMatchObject({ handoffId: 'handoff-null', epoch: 0 })
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('defaults omitted acceptance fields instead of forwarding undefined', () => {
    const coordinator = { acceptBatch: () => ({ batchId: 'batch-defaults', status: 'accepted' }) }
    const receiver = {
      coordinatorImpl: coordinator,
      requireCoordinator: () => coordinator,
    }
    expect(invoke(receiver, 'acceptBatch', { leadSessionId: 'lead' }, {}, 'op', 'hash')).toEqual({
      batchId: 'batch-defaults',
      status: 'accepted',
      verdict: 'pass',
      acceptanceId: '',
      failedCriteria: [],
      unverifiedCriteria: [],
    })
  })
})

describe('Stop and Pause default outcomes', () => {
  it('uses the fallback failure reason and never holds a Lead the durable Stop did not reach', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-stop-default')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'stop') return () => ({ persisted: false, alreadyStopped: false, failure: null, authority: undefined })
          return Reflect.get(target, property, receiver)
        },
      })
      const failed = harness.service.stop('lead-stop-default', 'trusted stop')
      expect(failed.failure).toBeNull()
      expect(harness.service['runtimeRevoked'].get('lead-stop-default')).toContain('durable Stop could not be persisted')

      // A persisted Stop whose durable state was not actually written must not
      // install the stopped-Lead hold.
      harness.service['runtimeRevoked'].clear()
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'stop') return () => ({ persisted: true, alreadyStopped: false, failure: null, liveActivations: [], authority: undefined })
          return Reflect.get(target, property, receiver)
        },
      })
      const persisted = harness.service.stop('lead-stop-default', 'trusted stop')
      expect(persisted).toMatchObject({ persisted: true, alreadyStopped: false, failure: null })
      expect(harness.service['stoppedLeadHolds'].has('lead-stop-default')).toBe(false)
      void lead
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('uses the storage fallback text when no durable reason is retained on a coordinator-less domain', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-storage-no-reason')
      // A coordinator-less process normally carries a storage failure reason.
      // The fallback must still be a real sentence when none is retained, never
      // the string `null` in a user-facing control result.
      const storage = harness.service['storage'] as { reason: string | null }
      storage.reason = null
      harness.service['coordinatorImpl'] = null
      expect(harness.service.pause('lead-storage-no-reason', 'user pause')).toEqual({
        persisted: false,
        alreadyPaused: false,
        stopped: false,
        failure: 'storage unavailable',
      })
      expect(harness.service.resume('lead-storage-no-reason', 'user resume')).toEqual({
        resumed: false,
        replayed: false,
        stopped: false,
        reason: 'storage unavailable',
      })
      const stopped = harness.service.stop('lead-storage-no-reason', 'user stop')
      expect(stopped.failure).toBe('storage unavailable')
      expect(stopped.persisted).toBe(false)
      // The failed Stop also withdrew run-time authority with the same sentence.
      expect(harness.service['runtimeRevoked'].get('lead-storage-no-reason')).toBe('storage unavailable')
      void lead
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('reports the Pause fallback reason when the transaction returns none', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-pause-default')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'pause') return () => ({ persisted: false, alreadyPaused: false, stopped: false, failure: null })
          return Reflect.get(target, property, receiver)
        },
      })
      const outcome = await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'pause-default')
      expect(outcome.ok).toBe(false)
      expect(outcome.text).toContain('unknown reason')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('Resume delivery and recovery reports', () => {
  it('reports a resume refusal without a reason, a replay, and both rejected wake-up outcomes', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-resume-report')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'resume') return () => ({ resumed: false, replayed: false, stopped: false, reason: null })
          return Reflect.get(target, property, receiver)
        },
      })
      expect((await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-default')).text)
        .toContain('could not be resumed')

      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'resume') return () => ({ resumed: true, replayed: true, stopped: false, reason: null })
          return Reflect.get(target, property, receiver)
        },
      })
      expect((await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-replayed')).text)
        .toBe('the resume was already applied')

      for (const [delivery, text] of [['uncertain', 'native wake-up outcome is unknown'], ['refused', 'native wake-up was not sent']] as const) {
        harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            if (property === 'resume') return () => ({ resumed: true, replayed: false, stopped: false, reason: null, delivery: { effectId: 'wake-1' } })
            return Reflect.get(target, property, receiver)
          },
        })
        harness.service['deliverResume'] = () => Promise.resolve(delivery)
        const outcome = await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-' + delivery)
        expect(outcome.ok).toBe(false)
        expect(outcome.text).toContain(text)
      }
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('renders the recovery confirmation with its replay and convergence suffix', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-recover-report')
      const realSnapshot = coordinator.snapshot.bind(coordinator)
      for (const variant of [
        { replayed: false, convergence: 'settled', text: 'recovery confirmed; the domain is back at a legal generation' },
        { replayed: true, convergence: 'uncertain', text: 'the recovery confirmation was already applied; unknown native effects remain uncertain' },
      ]) {
        harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            if (property === 'confirmRecovery') return () => ({ confirmed: true, replayed: variant.replayed })
            if (property === 'snapshot') {
              return (leadId: never) => {
                const snapshot = realSnapshot(leadId)
                return { ...snapshot, collaboration: { ...snapshot.collaboration!, convergence: variant.convergence } }
              }
            }
            return Reflect.get(target, property, receiver)
          },
        })
        const outcome = await harness.service.runControlCommand(lead, { action: 'recover', args: ['case-1', '1'] }, 'recover-' + String(variant.replayed))
        expect(outcome.ok).toBe(true)
        expect(outcome.text).toContain(variant.text)
      }
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('control-entry guards', () => {
  it('refuses a control command without durable storage before touching the action', async () => {
    const ctx = await mountUnavailable()
    try {
      const service = ctx.dshFusionPreset
      const fusionAgent = { session: { id: 'lead-control-unavailable', header: { agentPreset: FUSION_MODE_ID }, ownEvents: () => [] } }
      const outcome = await service.runControlCommand(fusionAgent as never, { action: 'status', args: [] }, 'unavailable-status')
      expect(outcome).toEqual({ ok: false, text: 'the Fusion collaboration state database is unavailable' })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('keeps the run-control coordinator guard isolated from the target guard', async () => {
    const receiver = {
      controlTarget: () => ({ leadSessionId: 'lead-receiver', actor: { leadSessionId: 'lead-receiver' } }),
      coordinatorImpl: null,
    }
    expect(await invoke(receiver, 'runControlCommand', {}, { action: 'status', args: [] }, 'receiver')).toEqual({
      ok: false,
      text: 'the Fusion collaboration state database is unavailable',
    })
  })

  it('renders a route without an effort suffix and defaults a refusal reason', async () => {
    const receiver = {
      controlTarget: () => ({ leadSessionId: 'lead-receiver', actor: { leadSessionId: 'lead-receiver' } }),
      coordinatorImpl: {
        sessionRouteOf: () => undefined,
        freezeSessionRoutes: () => undefined,
      },
      resolveSessionRoute: () => Promise.resolve({ selection: { provider: 'mock', model: 'plain-model' }, note: '' }),
      applyRouteToLiveAgent: () => '',
      publishProjection: () => undefined,
    }
    const outcome = await invoke(receiver, 'runControlCommand', {}, { action: 'route', args: ['sidekick', 'mock', 'plain-model'] }, 'route-plain') as { ok: boolean; text: string }
    expect(outcome.ok).toBe(true)
    expect(outcome.text).toContain('Session sidekick configuration saved: mock/plain-model')
    expect(outcome.text).not.toContain('effort=')

    const recovering = {
      controlTarget: () => ({ leadSessionId: 'lead-receiver', actor: { leadSessionId: 'lead-receiver' } }),
      coordinatorImpl: {
        confirmRecovery: () => ({ confirmed: false, replayed: false, reason: null }),
        snapshot: () => ({ collaboration: null }),
      },
      publishProjection: () => undefined,
    }
    expect(await invoke(recovering, 'runControlCommand', {}, { action: 'recover', args: ['case-1', '1'] }, 'recover-refused')).toEqual({
      ok: false,
      text: 'the recovery case could not be confirmed',
    })
  })
})

describe('recovery-case and disposal bookkeeping', () => {
  it('reports a startup recovery case that cannot be opened instead of aborting startup', () => {
    const failures: string[] = []
    const service = { note: (message: string) => failures.push(message) }
    const coordinator = { openStartupRecoveryCase: () => { throw new Error('recovery case write failed') } }
    invoke(service, 'openRecoveryCases', coordinator, {
      details: [{ leadSessionId: 'lead-recovery', previousPhase: 'interrupting', nextPhase: 'uncertain', actions: [] }],
    })
    expect(failures[0]).toContain('could not open a recovery case for lead-recovery')
  })

  it('ignores a superseded Agent disposal and records the exact withdrawn activation end', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-dispose-bookkeeping')
      // A replacement Agent already owns this Session: the old handle's dispose
      // must not clear the live generation.
      harness.ctx.emit('agent/disposed', { agent: { session: { id: 'lead-dispose-bookkeeping' } } })
      expect(harness.service['convergingLeads'].has('lead-dispose-bookkeeping')).toBe(false)

      const recorded: string[] = []
      harness.service['converging'].set('lead-dispose-bookkeeping', new Set(['activation-failed', 'activation-owned']))
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'evidenceLeadOf') return (sessionId: string) => sessionId === 'sidekick-disposing' ? 'lead-dispose-bookkeeping' : target.evidenceLeadOf(sessionId as never)
          if (property === 'snapshot') {
            return () => ({ ...target.snapshot('lead-dispose-bookkeeping' as never), activations: [
              { activationId: 'activation-foreign', nativeSessionId: 'sidekick-other' },
              { activationId: 'activation-unpending', nativeSessionId: 'sidekick-disposing' },
              { activationId: 'activation-failed', nativeSessionId: 'sidekick-disposing' },
              { activationId: 'activation-owned', nativeSessionId: 'sidekick-disposing' },
            ] })
          }
          if (property === 'recordWithdrawnActivationEnd') {
            return (_lead: string, activationId: string) => {
              recorded.push(activationId)
              return activationId === 'activation-owned'
            }
          }
          return Reflect.get(target, property, receiver)
        },
      })
      harness.ctx.emit('agent/disposed', { agent: { session: { id: 'sidekick-disposing' } } })
      // The foreign activation and the un-pending one are skipped before the
      // durable checkpoint. A failed checkpoint keeps its identity converging;
      // the recorded one leaves the set while another still remains.
      expect(recorded).toEqual(['activation-failed', 'activation-owned'])
      expect([...harness.service['converging'].get('lead-dispose-bookkeeping')!]).toEqual(['activation-failed'])
      // Once the last withdrawn activation records its end the lead leaves the
      // convergence map entirely.
      harness.service['converging'].set('lead-dispose-bookkeeping', new Set(['activation-owned']))
      harness.ctx.emit('agent/disposed', { agent: { session: { id: 'sidekick-disposing' } } })
      expect(harness.service['converging'].has('lead-dispose-bookkeeping')).toBe(false)
      void lead
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('ignores a subagent start with no pending activation and a pre-execute without an agent', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      await harness.createLead('lead-lifecycle-guards')
      harness.ctx.emit('subagent/start', { id: 'run-unknown', runId: 'run-unknown' })
      expect(harness.service['runBindings'].size).toBe(0)
      const nextResults: string[] = []
      await harness.ctx.waterfall('tools/pre-execute', { name: 'bash' }, async () => { nextResults.push('next'); return { kind: 'deny' as const, reason: 'no agent' } })
      expect(nextResults).toEqual(['next'])
    } finally {
      await harness.dispose()
    }
  })
})
