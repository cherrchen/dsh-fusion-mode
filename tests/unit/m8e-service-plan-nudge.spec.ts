/**
 * Runtime fallback observations of the service: failure nudges and handoff
 * oscillation.
 *
 * The nudge is delivered through a scoped system-prompt section, so the tests
 * capture the registered provider and assert its honest answers: the pending
 * text once, nothing afterwards, and nothing at all for a generation that was
 * replaced. The oscillation path is driven to both branches of the durable
 * decision (nudge, suspend, observe) through the real detector and coordinator.
 *
 * @module tests/unit/m8e-service-plan-nudge
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'

const LEAD = 'lead-plan-nudge'

/** One tool-failure occurrence as the native observer reports it. */
interface FailureOccurrence {
  readonly toolName: string
  readonly argumentsJson: string | null
  readonly errorText: string | null
  readonly resultJson: string | null
}

/**
 * The fallback internals this oracle drives directly.
 *
 * Runtime state that only the native event stream would normally reach is
 * seeded explicitly, and every private call is named on this seam.
 */
interface NudgeSeam {
  coordinatorImpl: unknown
  fallbackConfig: { nudgeEnabled: boolean; handoffOscillationThreshold: number }
  readonly pendingNudges: Map<string, { readonly text: string; readonly leadSessionId: string; readonly scopeKey: string }>
  readonly lastFailureSignature: Map<string, string>
  readonly nudgeSections: Set<string>
  readonly held: Map<string, { readonly record: { readonly leadSessionId: string }; abort(): void; settle(outcome: string): boolean }>
  observeToolFailure(leadSessionId: string, sessionId: string, occurrence: FailureOccurrence, eventSeq: number): void
  observeToolProgress(leadSessionId: string, sessionId: string, toolName: string): void
  observeHandoffCycle(leadSessionId: string, kind: 'escalate' | 'return_to_batch' | 'rework' | 'forced', batchId: string | null): void
  scheduleNudge(leadSessionId: string, sessionId: string, text: string, fault: 'equivalent-failure' | 'handoff-oscillation', trigger: Record<string, unknown>): void
  nudgeScopeKey(leadSessionId: string, sessionId: string): string
  clearDomainNudges(leadSessionId: string): void
  forcedFallbackFacts(leadSessionId: unknown, sessionId: string, stopReason: string): { readonly fault: string; readonly errorSignature: string }
}

/** Capture the nudge section the service registers on one resident Agent. */
function captureNudgeSection(agent: Agent): { readonly sections: PromptSection[] } {
  const sections: PromptSection[] = []
  const prompt = agent.ctx.systemPrompt as unknown as { section(section: PromptSection): () => void }
  const register = prompt.section.bind(agent.ctx.systemPrompt)
  prompt.section = section => {
    sections.push(section)
    return register(section)
  }
  return { sections }
}

/** The delivered text of the captured nudge provider. */
function nudgeTextOf(sections: readonly PromptSection[]): string {
  const section = sections[0]
  if (section === undefined) throw new Error('the nudge section was never registered')
  return typeof section.text === 'function' ? section.text({}) : section.text
}

const FAILURE: FailureOccurrence = {
  toolName: 'bash',
  argumentsJson: '{"command":"ls -la"}',
  errorText: 'Error: the directory does not exist',
  resultJson: null,
}

describe('tool failure observation guards', () => {
  it('does nothing without a coordinator or when the nudge is disabled', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = null
      seam.observeToolFailure(LEAD, LEAD, FAILURE, 1)
      seam.observeToolProgress(LEAD, LEAD, 'bash')
      seam.observeHandoffCycle(LEAD, 'escalate', null)
      seam.scheduleNudge(LEAD, LEAD, 'never delivered', 'equivalent-failure', {})
      expect(seam.pendingNudges.size).toBe(0)

      seam.coordinatorImpl = coordinator
      seam.fallbackConfig = { ...seam.fallbackConfig, nudgeEnabled: false }
      seam.observeToolFailure(LEAD, LEAD, FAILURE, 2)
      seam.observeToolProgress(LEAD, LEAD, 'bash')
      expect(seam.pendingNudges.size).toBe(0)
      expect(harness.service.snapshot(LEAD)!.interventions).toHaveLength(0)
    } finally {
      await harness.dispose()
    }
  })

  it('ignores a failure result that carries no error text', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      // An empty native error and no result payload never form a signature.
      seam.observeToolFailure(LEAD, LEAD, { toolName: 'bash', argumentsJson: '{}', errorText: '  ', resultJson: null }, 1)
      seam.observeToolFailure(LEAD, LEAD, { toolName: 'bash', argumentsJson: '{}', errorText: null, resultJson: '{"ok":true}' }, 2)
      expect(seam.pendingNudges.size).toBe(0)
      expect(seam.lastFailureSignature.size).toBe(0)
      expect(harness.service.pendingNudge(LEAD)).toBeNull()
    } finally {
      await harness.dispose()
    }
  })

  it('delivers one nudge per repeated failure and then nothing', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const captured = captureNudgeSection(lead)
      const seam = harness.service as unknown as NudgeSeam
      // Nothing is registered before the first real candidate, so the capture
      // itself must still be empty here.
      expect(captured.sections).toHaveLength(0)
      for (let seq = 1; seq <= 3; seq += 1) seam.observeToolFailure(LEAD, LEAD, FAILURE, seq)
      expect(harness.service.pendingNudge(LEAD)).toContain('The same tool operation has returned an equivalent error')
      expect(seam.nudgeSections.has(LEAD)).toBe(true)
      expect(captured.sections).toHaveLength(1)
      expect(nudgeTextOf(captured.sections)).toContain('3 times')
      // One occurrence is consumed exactly once.
      expect(nudgeTextOf(captured.sections)).toBe('')
      // The durable observation names the objective trigger.
      const interventions = harness.service.snapshot(LEAD)!.interventions
      expect(interventions.map(entry => ({ fault: entry.fault, action: entry.action }))).toEqual([
        { fault: 'equivalent-failure', action: 'nudge' },
      ])
    } finally {
      await harness.dispose()
    }
  })

  it('drops a nudge whose generation the runtime already replaced', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const captured = captureNudgeSection(lead)
      const seam = harness.service as unknown as NudgeSeam
      for (let seq = 1; seq <= 3; seq += 1) seam.observeToolFailure(LEAD, LEAD, FAILURE, seq)
      expect(captured.sections).toHaveLength(1)
      // A new generation changed the detection scope after the nudge was queued.
      seam.pendingNudges.set(LEAD, { text: 'stale nudge', leadSessionId: LEAD, scopeKey: 'replaced-generation' })
      expect(nudgeTextOf(captured.sections)).toBe('')
      expect(seam.pendingNudges.has(LEAD)).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a nudge recording failure visible and names the trigger scope', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      captureNudgeSection(lead)
      // No trigger scope: the durable observation falls back to the Session.
      seam.scheduleNudge(LEAD, LEAD, 'scope-less nudge', 'handoff-oscillation', {})
      expect(harness.service.pendingNudge(LEAD)).toBe('scope-less nudge')
      expect(harness.service.snapshot(LEAD)!.interventions.map(entry => entry.scopeKey)).toEqual([LEAD])

      const coordinator = seam.coordinatorImpl
      const durable = coordinator as { bindingOf(sessionId: string): unknown; authorityOf(lead: string): unknown }
      seam.coordinatorImpl = {
        bindingOf: sessionId => durable.bindingOf(sessionId),
        authorityOf: lead => durable.authorityOf(lead),
        recordRuntimeObservation: () => { throw new Error('injected: intervention write failed') },
      }
      seam.scheduleNudge(LEAD, LEAD, 'unrecordable nudge', 'equivalent-failure', { scope: 'scope-key' })
      seam.coordinatorImpl = coordinator
      expect(harness.service.diagnostics.some(line => line.includes('could not record a runtime nudge'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('scopes a nudge by domain, batch, activation and epoch', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      const coordinator = seam.coordinatorImpl
      // Without a durable binding or authority the neutral scope is used.
      seam.coordinatorImpl = { bindingOf: () => undefined, authorityOf: () => undefined }
      expect(seam.nudgeScopeKey(LEAD, LEAD)).toBe(LEAD + '|||0')
      seam.coordinatorImpl = coordinator
    } finally {
      await harness.dispose()
    }
  })

  it('clears only the nudges of the withdrawn domain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      seam.pendingNudges.set('own', { text: 'own', leadSessionId: LEAD, scopeKey: 'a' })
      seam.pendingNudges.set('foreign', { text: 'foreign', leadSessionId: 'other-domain', scopeKey: 'b' })
      seam.clearDomainNudges(LEAD)
      expect([...seam.pendingNudges.keys()]).toEqual(['foreign'])
    } finally {
      await harness.dispose()
    }
  })
})

describe('handoff oscillation', () => {
  /** Record a block signature so a completed cycle is attributable. */
  function observeBlock(seam: NudgeSeam): void {
    seam.observeToolFailure(LEAD, LEAD, FAILURE, 1)
    expect(seam.lastFailureSignature.get(LEAD)).toBeDefined()
  }

  it('stays silent for an unattributable cycle and below the nudge count', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      // No escalation preceded this return: no completed cycle exists.
      seam.observeHandoffCycle(LEAD, 'return_to_batch', null)
      expect(seam.pendingNudges.size).toBe(0)
      observeBlock(seam)
      // One completed cycle stays below the detector threshold.
      seam.observeHandoffCycle(LEAD, 'escalate', null)
      seam.observeHandoffCycle(LEAD, 'return_to_batch', null)
      expect(harness.service.pendingNudge(LEAD)).toBeNull()
      // The second completed cycle of the same block queues one objective
      // nudge; it must not pause the domain yet.
      seam.observeHandoffCycle(LEAD, 'escalate', null)
      seam.observeHandoffCycle(LEAD, 'return_to_batch', null)
      expect(harness.service.pendingNudge(LEAD)).toContain('without progress')
      expect(harness.service.snapshot(LEAD)!.collaboration!.pauseRequested).toBe(false)
      expect(harness.service.snapshot(LEAD)!.interventions.at(-1)).toMatchObject({ fault: 'handoff-oscillation', action: 'nudge' })
    } finally {
      await harness.dispose()
    }
  })

  it('suspends the domain when the same block keeps repeating', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      observeBlock(seam)
      // Four completed cycles reach `handoffOscillationThreshold + 2`.
      for (let cycle = 0; cycle < 4; cycle += 1) {
        seam.observeHandoffCycle(LEAD, 'escalate', null)
        seam.observeHandoffCycle(LEAD, 'return_to_batch', null)
      }
      expect(harness.service.snapshot(LEAD)!.collaboration!.pauseRequested).toBe(true)
      expect(harness.service.snapshot(LEAD)!.interventions.at(-1)).toMatchObject({ fault: 'handoff-oscillation', action: 'suspend' })
    } finally {
      await harness.dispose()
    }
  })

  it('records an observation when the stopping domain cannot persist a pause', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      observeBlock(seam)
      // A stopped domain can no longer be paused: the fallback may only observe.
      expect(harness.service.stop(LEAD, 'user stop').persisted).toBe(true)
      for (let cycle = 0; cycle < 4; cycle += 1) {
        seam.observeHandoffCycle(LEAD, 'escalate', null)
        seam.observeHandoffCycle(LEAD, 'return_to_batch', null)
      }
      expect(harness.service.snapshot(LEAD)!.interventions.at(-1)).toMatchObject({ fault: 'handoff-oscillation', action: 'observe' })
    } finally {
      await harness.dispose()
    }
  })
})

describe('forced fallback facts', () => {
  it('classifies a held approval and records the classification', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      seam.held.set('held-approval', {
        record: { leadSessionId: LEAD },
        abort: () => {},
        settle: () => true,
      })
      const facts = seam.forcedFallbackFacts(brandAs<'LeadSessionId'>(LEAD), LEAD, 'normal')
      expect(facts.fault).toBe('awaiting-approval')
      expect(harness.service.snapshot(LEAD)!.interventions.at(-1)).toMatchObject({ fault: 'awaiting-approval', action: 'observe' })
    } finally {
      await harness.dispose()
    }
  })

  it('keeps a classification write failure visible', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      await harness.createLead(LEAD)
      const seam = harness.service as unknown as NudgeSeam
      const coordinator = seam.coordinatorImpl
      seam.coordinatorImpl = {
        authorityOf: () => ({ stopRequested: false, phase: 'idle', epoch: 1 }),
        snapshot: () => ({ collaboration: { pauseRequested: false } }),
        recordRuntimeObservation: () => { throw new Error('injected: classification write failed') },
      }
      const facts = seam.forcedFallbackFacts(brandAs<'LeadSessionId'>(LEAD), LEAD, 'aborted')
      seam.coordinatorImpl = coordinator
      expect(facts.fault).toBe('user-control')
      expect(harness.service.diagnostics.some(line => line.includes('could not record a runtime classification'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
