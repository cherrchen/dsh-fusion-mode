/**
 * Native report and resume delivery classification.
 *
 * Delivery is a journaled native effect: the Lead wake-up is only delivered
 * after the durable `sent` marker, a pre-publication refusal is recorded as a
 * known failure, a possible post-publication side effect becomes `uncertain`,
 * and an archived Session is never woken. These oracles keep every terminal
 * classification observable and prove no model request happens on refusal.
 *
 * @module tests/unit/m8e-service-native-delivery
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ask, mountFusionHarness, until } from '../native/support/fusion-harness.ts'
import { textResponse, toolCallResponse } from '../native/support/mock-adapter.ts'

/** Private delivery/seam surface used for deterministic effect classification. */
interface DeliveryProbe {
  coordinatorImpl: unknown
  archiveWithdrawn: Set<string>
  runBindings: Map<string, string>
  resumed: Map<string, unknown>
  settling: Set<string>
  closingText: Map<string, string>
  handles: { release(): Promise<void> }
  publishHandoff(leadSessionId: string, handoffId: string): void
  publishProjection(leadSessionId: string): void
  flushSession(agent: Agent): Promise<void>
  freezeUncertain(leadSessionId: string, write: () => Promise<void>): Promise<void>
  deliverResume(plan: unknown): Promise<string>
  deliverReport(plan: unknown): Promise<void>
  onSubagentEnd(info: unknown): Promise<void>
  settleResumedSession(sessionId: string, stopReason: string): Promise<void>
}

const DELEGATE = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'deliver the fixture report' })"
const COMPLETE = "return await tools.collab_handoff({ kind: 'complete', message: 'fixture work complete' })"

function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'delivery fixture' })
}

function resumeDeliveryPlan(leadSessionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'deliver-resume',
    leadSessionId,
    effectId: 'effect-resume-delivery',
    handoffId: 'handoff-resume-delivery',
    expectedEpoch: 1,
    batchId: null,
    text: 'the collaboration is resumed',
    ...overrides,
  }
}

function reportPlan(leadSessionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'deliver-report',
    leadSessionId,
    effectId: 'effect-report',
    handoffId: 'handoff-report',
    activationId: 'activation-report',
    expectedEpoch: 1,
    reportKind: 'escalate',
    batchId: null,
    text: 'fixture report',
    ...overrides,
  }
}

describe('trusted Resume wake-up delivery', () => {
  it('returns failed without a durable domain and records a non-resident Lead as a known failure', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      await expect(probe.deliverResume(resumeDeliveryPlan('lead-resume-delivery'))).resolves.toBe('failed')

      const failures: string[] = []
      probe.coordinatorImpl = { markResumeDeliverySentSync: () => ({}), resumeDeliveryFailed: async (request: { reason: string }) => { failures.push(request.reason) } }
      await expect(probe.deliverResume(resumeDeliveryPlan('lead-not-resident'))).resolves.toBe('failed')
      expect(failures[0]).toContain('Lead Agent is not resident')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('refuses a wake-up before publication when the plugin is unloading', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const lead = await harness.createLead('lead-resume-refused')
    try {
      const failures: string[] = []
      probe.coordinatorImpl = { markResumeDeliverySentSync: () => ({}), resumeDeliveryFailed: async (request: { reason: string }) => { failures.push(request.reason) } }
      probe.tearingDown = true
      await expect(probe.deliverResume(resumeDeliveryPlan('lead-resume-refused'))).resolves.toBe('refused')
      expect(failures).toEqual([
        'the Fusion plugin is unloading; the native effect is not published',
        'the resume wake-up was refused before it could be sent',
      ])
      expect(harness.adapter.requests).toHaveLength(0)
      expect(lead.status).not.toBe('running')
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('delivers an accepted wake-up and publishes its handoff card', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead acknowledged the resume')] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishHandoff
    const lead = await harness.createLead('lead-resume-accepted')
    try {
      const delivered: string[] = []
      probe.publishHandoff = () => undefined
      probe.coordinatorImpl = {
        markResumeDeliverySentSync: () => ({ kind: 'deliver-resume' }),
        resumeDeliveryDelivered: async (request: { receipt: string }) => { delivered.push(request.receipt) },
        resumeDeliveryFailed: async () => { throw new Error('unexpected failure') },
      }
      const followups: unknown[] = []
      const originalFollowup = lead.followup.bind(lead)
      lead.followup = (message) => { followups.push(message) }
      try {
        await expect(probe.deliverResume(resumeDeliveryPlan('lead-resume-accepted'))).resolves.toBe('accepted')
      } finally {
        lead.followup = originalFollowup
      }
      expect(delivered).toEqual(['lead-resume-followup:effect-resume-delivery'])
      expect(JSON.stringify(followups)).toContain('the collaboration is resumed')
    } finally {
      probe.coordinatorImpl = original
      probe.publishHandoff = originalPublish
      await harness.dispose()
    }
  })

  it('records a post-publication rejection as uncertain through the effect callback', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const lead = await harness.createLead('lead-resume-uncertain-callback')
    try {
      const uncertain: string[] = []
      const followups: unknown[] = []
      const originalFollowup = lead.followup.bind(lead)
      lead.followup = (message) => { followups.push(message) }
      probe.publishHandoff = () => undefined
      probe.coordinatorImpl = {
        markResumeDeliverySentSync: () => ({ kind: 'deliver-resume' }),
        resumeDeliveryDelivered: async () => { throw new Error('injected receipt failure') },
        reportDeliveryUncertain: async (request: { reason: string }) => { uncertain.push(request.reason) },
      }
      try {
        await expect(probe.deliverResume(resumeDeliveryPlan('lead-resume-uncertain-callback'))).resolves.toBe('uncertain')
      } finally {
        lead.followup = originalFollowup
      }
      expect(uncertain[0]).toContain('native receipt could not be recorded')
      expect(followups).toHaveLength(1)
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('still notes a freeze that cannot be written while classifying the wake-up uncertain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalFreeze = probe.freezeUncertain
    await harness.createLead('lead-resume-freeze-failure')
    try {
      probe.publishHandoff = () => undefined
      probe.freezeUncertain = async () => { throw new Error('injected freeze failure') }
      probe.coordinatorImpl = {
        markResumeDeliverySentSync: () => ({ kind: 'deliver-resume' }),
        resumeDeliveryDelivered: async () => { throw new Error('injected receipt failure') },
        reportDeliveryUncertain: async () => undefined,
        resumeDeliveryFailed: async () => undefined,
      }
      await expect(probe.deliverResume(resumeDeliveryPlan('lead-resume-freeze-failure'))).resolves.toBe('uncertain')
      expect(harness.service.diagnostics.some(line => line.includes('could not record the uncertain resume wake-up outcome'))).toBe(true)
    } finally {
      probe.freezeUncertain = originalFreeze
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('records an unconfirmable wake-up as uncertain and releases its handle', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead ack')] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalRelease = probe.handles.release.bind(probe.handles)
    await harness.createLead('lead-resume-uncertain')
    try {
      probe.publishHandoff = () => undefined
      probe.coordinatorImpl = {
        markResumeDeliverySentSync: () => ({ kind: 'deliver-resume' }),
        resumeDeliveryDelivered: async () => undefined,
        // A throwing failure write escapes the dispatcher; the outer seam must
        // still classify the wake-up as uncertain and freeze the domain.
        reportDeliveryUncertain: async () => { throw new Error('injected uncertain write failure') },
        resumeDeliveryFailed: async () => { throw new Error('injected failure write') },
      }
      probe.handles.release = async () => { throw new Error('injected release failure') }
      await expect(probe.deliverResume(resumeDeliveryPlan('lead-not-resident'))).resolves.toBe('uncertain')
      expect(harness.service.diagnostics.some(line => line.includes('the resume wake-up raised unexpectedly'))).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('could not persist an uncertain effect'))).toBe(true)
      expect(harness.service.diagnostics.some(line => line.includes('resume delivery handle could not be released'))).toBe(true)
    } finally {
      probe.handles.release = originalRelease
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })
})

describe('Sidekick report delivery', () => {
  it('returns without a durable domain and refuses an archived Session', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      await probe.deliverReport(reportPlan('lead-report-archived'))
      probe.coordinatorImpl = { reportDelivered: async () => undefined }
      probe.archiveWithdrawn.add('lead-report-archived')
      await probe.deliverReport(reportPlan('lead-report-archived'))
      expect(harness.service.diagnostics.some(line => line.includes('refused to deliver a Sidekick report into an archived Session'))).toBe(true)
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.archiveWithdrawn.delete('lead-report-archived')
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('records a non-resident Lead as a known delivery failure', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      const failures: string[] = []
      probe.coordinatorImpl = {
        markReportSentSync: () => ({ kind: 'deliver-report' }),
        reportDeliveryFailed: async (request: { reason: string }) => { failures.push(request.reason) },
      }
      await probe.deliverReport(reportPlan('lead-not-resident'))
      expect(failures[0]).toContain('Lead Agent is not resident')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('delivers an accepted report and publishes the handoff', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('lead reviewed the report')] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishHandoff
    const lead = await harness.createLead('lead-report-accepted')
    try {
      const delivered: string[] = []
      probe.publishHandoff = () => undefined
      probe.coordinatorImpl = {
        markReportSentSync: () => ({ kind: 'deliver-report' }),
        reportDelivered: async (request: { receipt: string }) => { delivered.push(request.receipt) },
      }
      const followups: unknown[] = []
      const originalFollowup = lead.followup.bind(lead)
      lead.followup = (message) => { followups.push(message) }
      try {
        await probe.deliverReport(reportPlan('lead-report-accepted', { batchId: 'batch-report' }))
      } finally {
        lead.followup = originalFollowup
      }
      expect(delivered).toEqual(['lead-followup:effect-report'])
      expect(JSON.stringify(followups)).toContain('fixture report')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishHandoff = originalPublish
      await harness.dispose()
    }
  })

  it('records a finalize failure and a post-publication uncertainty distinctly', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalPublish = probe.publishHandoff
    const lead = await harness.createLead('lead-report-failure')
    try {
      const failures: string[] = []
      const uncertain: string[] = []
      probe.publishHandoff = () => undefined
      probe.coordinatorImpl = {
        markReportSentSync: () => { throw new Error('injected finalize failure') },
        reportDeliveryFailed: async (request: { reason: string }) => { failures.push(request.reason) },
        reportDeliveryUncertain: async (request: { reason: string }) => { uncertain.push(request.reason) },
      }
      await probe.deliverReport(reportPlan('lead-report-failure'))
      expect(failures[0]).toContain('injected finalize failure')

      probe.coordinatorImpl = {
        markReportSentSync: () => ({ kind: 'deliver-report' }),
        reportDeliveryFailed: async () => undefined,
        reportDeliveryUncertain: async (request: { reason: string }) => { uncertain.push(request.reason) },
      }
      const originalFollowup = lead.followup.bind(lead)
      lead.followup = () => { throw new Error('injected published rejection') }
      try {
        await probe.deliverReport(reportPlan('lead-report-failure'))
      } finally {
        lead.followup = originalFollowup
      }
      expect(uncertain[0]).toContain('injected published rejection')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      probe.publishHandoff = originalPublish
      await harness.dispose()
    }
  })
})

describe('settled Sidekick activation and resumed turn delivery', () => {
  it('ignores a run without a bound activation or a known Sidekick binding', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      await probe.onSubagentEnd({ runId: 'run-none', id: 'sidekick-none' })
      probe.coordinatorImpl = { bindingOf: () => undefined }
      probe.runBindings.set('run-unbound', 'activation-unbound')
      await probe.onSubagentEnd({ runId: 'run-unbound', id: 'sidekick-unbound' })
      expect(probe.runBindings.has('run-unbound')).toBe(false)
      probe.coordinatorImpl = original
      await probe.onSubagentEnd({ runId: 'run-never-bound', id: 'sidekick-never-bound' })
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('records a settlement failure without waking the Lead', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-settle-failure' }),
        settleActivation: async () => { throw new Error('injected settlement failure') },
      }
      probe.runBindings.set('run-failed', 'activation-failed')
      await probe.onSubagentEnd({ runId: 'run-failed', id: 'sidekick-failed', lastAssistantMessage: [], stopReason: { kind: 'completed' } })
      expect(harness.service.diagnostics.some(line => line.includes('could not settle a Sidekick activation'))).toBe(true)
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('settles a report once, but never delivers into an archived domain', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalDeliver = probe.deliverReport
    const originalPublish = probe.publishHandoff
    try {
      const delivered: unknown[] = []
      const releaseIfCurrent = async () => undefined
      probe.handles.releaseIfCurrent = releaseIfCurrent as never
      probe.publishHandoff = () => undefined
      probe.publishProjection = () => undefined
      probe.deliverReport = async (plan) => { delivered.push(plan) }
      probe.coordinatorImpl = {
        bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-settle-archive' }),
        authorityOf: () => undefined,
        snapshot: () => ({ collaboration: { pauseRequested: false } }),
        markConverged: () => undefined,
        settleActivation: async () => ({ kind: 'deliver-report', plan: reportPlan('lead-settle-archive') }),
      }
      probe.runBindings.set('run-report', 'activation-report')
      await probe.onSubagentEnd({ runId: 'run-report', id: 'sidekick-report', lastAssistantMessage: [{ type: 'text', text: 'done' }], stopReason: { kind: 'completed' } })
      expect(delivered).toHaveLength(1)

      probe.archiveWithdrawn.add('lead-settle-archive')
      probe.runBindings.set('run-archived', 'activation-archived')
      await probe.onSubagentEnd({ runId: 'run-archived', id: 'sidekick-archived', lastAssistantMessage: [], stopReason: { kind: 'completed' } })
      expect(delivered).toHaveLength(1)
    } finally {
      probe.archiveWithdrawn.delete('lead-settle-archive')
      probe.deliverReport = originalDeliver
      probe.publishHandoff = originalPublish
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('guards the resumed-turn settlement and cleans the in-process entry', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    try {
      probe.coordinatorImpl = null
      await probe.settleResumedSession('sidekick-none', 'completed')
      probe.coordinatorImpl = { bindingOf: () => undefined }
      await probe.settleResumedSession('sidekick-none', 'completed')

      const handle = { agent: { whenIdle: async () => undefined } }
      probe.resumed.set('sidekick-settling', { handle, activationId: 'activation-settling', leadSessionId: 'lead-settling' })
      probe.settling.add('sidekick-settling')
      await probe.settleResumedSession('sidekick-settling', 'completed')
      expect(probe.resumed.has('sidekick-settling')).toBe(true)
      probe.settling.delete('sidekick-settling')
      probe.resumed.delete('sidekick-settling')
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('settles a resumed turn with and without an archived domain, and records failures', async () => {
    const harness = await mountFusionHarness({ script: [] })
    const probe = harness.service as unknown as DeliveryProbe
    const original = probe.coordinatorImpl
    const originalFlush = probe.flushSession
    const originalDeliver = probe.deliverReport
    const originalPublish = probe.publishHandoff
    try {
      const delivered: unknown[] = []
      const settlements: unknown[] = []
      probe.flushSession = async () => undefined
      probe.publishHandoff = () => undefined
      probe.deliverReport = async (plan) => { delivered.push(plan) }
      probe.publishProjection = () => undefined
      probe.handles.releaseIfCurrent = (async () => undefined) as never
      probe.coordinatorImpl = {
        authorityOf: () => undefined,
        snapshot: () => ({ collaboration: { pauseRequested: false } }),
        markConverged: () => undefined,
        settleActivation: async (request) => { settlements.push(request); return { kind: 'deliver-report', plan: reportPlan('lead-resumed-archive') } },
      }

      const entry = { handle: { agent: { whenIdle: async () => undefined } }, activationId: 'activation-resumed-1', leadSessionId: 'lead-resumed-archive' }
      probe.resumed.set('sidekick-resumed-1', entry)
      probe.archiveWithdrawn.add('lead-resumed-archive')
      await probe.settleResumedSession('sidekick-resumed-1', 'completed')
      expect(probe.resumed.has('sidekick-resumed-1')).toBe(false)
      expect(delivered).toHaveLength(0)
      expect((settlements[0] as { fallback?: unknown }).fallback).toBeUndefined()

      probe.archiveWithdrawn.delete('lead-resumed-archive')
      probe.resumed.set('sidekick-resumed-2', { ...entry, activationId: 'activation-resumed-2' })
      await probe.settleResumedSession('sidekick-resumed-2', 'completed')
      expect(delivered).toHaveLength(1)
      expect((settlements[1] as { fallback?: unknown }).fallback).toBeDefined()

      probe.coordinatorImpl = { authorityOf: () => undefined, snapshot: () => ({ collaboration: { pauseRequested: false } }), markConverged: () => undefined, settleActivation: async () => { throw new Error('injected resumed settlement failure') } }
      probe.resumed.set('sidekick-resumed-3', { ...entry, activationId: 'activation-resumed-3' })
      await probe.settleResumedSession('sidekick-resumed-3', 'completed')
      expect(harness.service.diagnostics.some(line => line.includes('could not settle a resumed Sidekick activation'))).toBe(true)
      expect(probe.settling.size).toBe(0)
      expect(harness.adapter.requests).toHaveLength(0)
    } finally {
      probe.flushSession = originalFlush
      probe.deliverReport = originalDeliver
      probe.publishHandoff = originalPublish
      probe.coordinatorImpl = original
      await harness.dispose()
    }
  })

  it('delivers a real settled report through the production activation path', async () => {
    const harness = await mountFusionHarness({
      script: [runCode(DELEGATE, 'call-delegate'), runCode(COMPLETE, 'call-complete'), textResponse('lead reviews')],
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
    })
    try {
      const lead = await harness.createLead('lead-real-report')
      ask(lead, 'delegate the report fixture')
      await until(() => harness.adapter.requests.length === 3, 'the report delivery request')
      await lead.whenIdle()
      expect(harness.adapter.requests[2]!.messages.some(message => JSON.stringify(message).includes('fixture work complete'))).toBe(true)
    } finally {
      await harness.dispose()
    }
  })
})
