/**
 * M4 end-to-end chain (E2): communication pool, raw tool evidence, continuation
 * publication and Fresh/Continue assembly.
 *
 * Everything runs through the real native harness: the real agent loop, the real
 * PTC executor, the real tool pipeline and a real SQLite domain. Only the provider
 * is scripted, so the assertions are about the mechanism, not about a stub.
 *
 * @module tests/native/m4-chain.spec
 */

import { describe, expect, it } from 'vitest'
import { mountFusionHarness, ask, until, nativeProbeTool } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse, type ScriptStep } from './support/mock-adapter.ts'

/** Body of the continuation the first Sidekick submits. */
const CONTINUATION_CANARY = 'CONTINUATION-BODY-CANARY the fixture lives under tests/fixtures'

/** Facts of the repair the Lead records itself. */
const REPAIR_CANARY = 'REPAIR-CANARY the Lead moved the fixture to tests/fixtures/native'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, id: string): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code, description: 'm4 chain fixture' })
}

/** Concatenate every text block of one assembled request. */
function requestText(request: unknown): string {
  const messages = (request as { readonly messages?: readonly { readonly content?: readonly { readonly type: string; readonly text?: string }[] }[] } | undefined)?.messages ?? []
  return messages
    .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? ''))
    .join('\n')
}

/** Read the published continuation reference out of a delivered report. */
function continuationRefOf(request: unknown): string {
  const match = /Continuation: (\S+)/.exec(requestText(request))
  if (match === null) throw new Error('the report carried no continuation reference')
  return match[1]!
}

/** Read the batch id the host included in a report delivery. */
function batchIdOf(request: unknown): string {
  const matches = [...requestText(request).matchAll(/Batch: (\S+)/g)]
  const last = matches.at(-1)
  if (last === undefined) throw new Error('the delivery carried no batch id')
  return last[1]!
}

describe('M4 communication, evidence and continuation chain (E2)', () => {
  it('publishes a continuation by reference and indexes the real tool evidence', async () => {
    const probe: { calls: unknown[] } = { calls: [] }
    const leadDelegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'probe the fixture' })", 'delegate')
    const childComplete = runCode([
      "const probe = await tools.fixture_native_probe({ value: 'EVIDENCE-CANARY' })",
      "const record = await tools.collab_communicate({ content: 'COMM-CANARY: the probe returned ' + probe })",
      "return await tools.collab_handoff({ kind: 'complete', message: 'probe finished', communicationRefs: [record.recordRef], continuation: '" + CONTINUATION_CANARY + "' })",
    ].join('\n'), 'complete')
    let deliveredReport = ''
    const leadInspect = ((request: unknown): ReturnType<typeof textResponse> => {
      deliveredReport = requestText(request)
      return runCode([
        "const hits = await tools.collab_search_tool_calls({ toolName: 'fixture_native_probe' })",
        "const full = await tools.collab_query_tool_calls({ refs: [hits.hits[0].ref] })",
        "const found = await tools.collab_search_communications({ query: 'COMM-CANARY' })",
        "const record = await tools.collab_query_communications({ refs: [found.records[0].ref] })",
        "return { hit: hits.hits[0], full: full.records[0], record: record.records[0] }",
      ].join('\n'), 'inspect')
    }) as unknown as ScriptStep
    const harness = await mountFusionHarness({
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      fixtureTools: [nativeProbeTool(probe)],
      script: [leadDelegate, childComplete, leadInspect, textResponse('lead reviews the evidence')],
    })
    try {
      const lead = await harness.createLead('lead-m4-chain')
      ask(lead, 'delegate the probe')
      await until(() => harness.service.snapshot('lead-m4-chain')?.handoffs.some(handoff => handoff.kind === 'complete' && handoff.phase === 'delivered'), 'completion delivered')
      await until(() => harness.adapter.requests.length >= 4, 'the lead inspection request')

      // The Lead receives the reference, never the continuation body.
      expect(deliveredReport).toContain('Continuation: ')
      expect(deliveredReport).not.toContain('CONTINUATION-BODY-CANARY')
      expect(continuationRefOf({ messages: [{ content: [{ type: 'text', text: deliveredReport }] }] })).toContain('~cont_')

      const snapshot = harness.service.snapshot('lead-m4-chain')!
      const probeCall = snapshot.toolEvidence.find(record => record.toolName === 'fixture_native_probe')
      expect(probeCall).toBeDefined()
      expect(probeCall).toMatchObject({ resultStatus: 'success', category: 'work', originKnown: true })
      expect(probeCall?.argumentsJson).toContain('EVIDENCE-CANARY')
      expect(probeCall?.resultJson).toContain('native:EVIDENCE-CANARY')
      // Collaboration control calls never enter the work evidence index.
      expect(snapshot.toolEvidence.some(record => record.toolName.startsWith('collab_'))).toBe(false)

      expect(snapshot.communications).toHaveLength(1)
      expect(snapshot.communications[0]?.content).toContain('COMM-CANARY')
      expect(snapshot.communications[0]?.scopeTag).toHaveLength(12)
      expect(snapshot.communications[0]?.contentBytes).toBeGreaterThan(0)

      expect(snapshot.continuations).toHaveLength(1)
      expect(snapshot.continuations[0]).toMatchObject({ state: 'valid', version: 1 })
      expect(snapshot.continuations[0]?.prompt).toBe(CONTINUATION_CANARY)
    } finally {
      await harness.dispose()
    }
  })

  it('assembles the continuation and the Lead repair supplement for a continue batch', async () => {
    const leadDelegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch one objective' })", 'delegate-1')
    const childOne = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch one done', continuation: '" + CONTINUATION_CANARY + "' })", 'complete-1')
    const leadAcceptContinue = ((request: unknown): ReturnType<typeof textResponse> => {
      const ref = continuationRefOf(request)
      const batchId = batchIdOf(request)
      return runCode([
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the batch was verified with the recorded evidence' }], repairFacts: '" + REPAIR_CANARY + "', repairBaseContinuationRef: '" + ref + "' })",
        "return await tools.collab_handoff({ kind: 'delegate', strategy: 'continue', continuationRef: '" + ref + "', message: 'batch two objective' })",
      ].join('\n'), 'accept-continue')
    }) as unknown as ScriptStep
    const childTwo = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch two done' })", 'complete-2')
    const harness = await mountFusionHarness({
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      script: [leadDelegate, childOne, leadAcceptContinue, childTwo, textResponse('lead reviews batch two')],
    })
    try {
      const lead = await harness.createLead('lead-m4-continue')
      ask(lead, 'run both batches')
      await until(() => harness.service.snapshot('lead-m4-continue')?.batches.length === 2, 'two batches').catch((error: unknown) => {
        const all = harness.adapter.requests.map(request => requestText(request)).join('\n')
        const trace = harness.service.snapshot('lead-m4-continue')?.communications.map(record => record.content).join(' | ')
        const found = /ACCEPT-ERROR[^\n]*|HANDOFF-ERROR[^\n]*/.exec(all + ' ' + String(trace))
        throw new Error(String(error) + ' :: ' + (found?.[0] ?? 'no tool error text') + ' :: requests=' + String(harness.adapter.requests.length))
      })
      await until(() => harness.service.snapshot('lead-m4-continue')?.batches[1]?.status === 'awaiting-review', 'the second batch reviewed')
      const snapshot = harness.service.snapshot('lead-m4-continue')!
      const sessions = snapshot.batches.map(batch => String(batch.sidekickSessionId))
      expect(new Set(sessions).size).toBe(2)
      expect(snapshot.continuations).toHaveLength(1)
      expect(snapshot.continuations[0]?.state).toBe('valid')
      expect(snapshot.repairSupplements).toHaveLength(1)
      expect(String(snapshot.handoffs.find(handoff => handoff.kind === 'delegate' && handoff.strategy === 'continue')?.effectiveStrategy)).toBe('continue')

      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(sidekickRequests).toHaveLength(2)
      const second = requestText(sidekickRequests[1])
      expect(second).toContain('CONTINUATION-BODY-CANARY')
      expect(second).toContain('REPAIR-CANARY')
      // The newest repair reads after the continuation material it refines.
      expect(second.indexOf('REPAIR-CANARY')).toBeGreaterThan(second.indexOf('CONTINUATION-BODY-CANARY'))
      // A continue delegation still creates a brand new Sidekick Session.
      expect(String(sidekickRequests[1]?.sessionId)).not.toBe(String(sidekickRequests[0]?.sessionId))
    } finally {
      await harness.dispose()
    }
  })

  it('loads neither the continuation nor the repair supplement for a fresh batch', async () => {
    const leadDelegate = runCode("return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch one objective' })", 'delegate-1')
    const childOne = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch one done', continuation: '" + CONTINUATION_CANARY + "' })", 'complete-1')
    const leadAcceptFresh = ((request: unknown): ReturnType<typeof textResponse> => {
      const batchId = batchIdOf(request)
      return runCode([
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the batch was verified with the recorded evidence' }], repairFacts: '" + REPAIR_CANARY + "' })",
        "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'batch two objective' })",
      ].join('\n'), 'accept-fresh')
    }) as unknown as ScriptStep
    const childTwo = runCode("return await tools.collab_handoff({ kind: 'complete', message: 'batch two done' })", 'complete-2')
    const harness = await mountFusionHarness({
      sidekickPreset: null,
      routing: { sidekick: { provider: 'mock', model: 'mock-sidekick' } },
      script: [leadDelegate, childOne, leadAcceptFresh, childTwo, textResponse('lead reviews batch two')],
    })
    try {
      const lead = await harness.createLead('lead-m4-fresh')
      ask(lead, 'run both batches')
      await until(() => harness.service.snapshot('lead-m4-fresh')?.batches.length === 2, 'two batches')
      await until(() => harness.service.snapshot('lead-m4-fresh')?.batches[1]?.status === 'awaiting-review', 'the second batch reviewed')

      const sidekickRequests = harness.adapter.requests.filter(request => String(request.model) === 'mock-sidekick')
      expect(sidekickRequests).toHaveLength(2)
      const second = requestText(sidekickRequests[1])
      expect(second).not.toContain('CONTINUATION-BODY-CANARY')
      expect(second).not.toContain('REPAIR-CANARY')
    } finally {
      await harness.dispose()
    }
  })
})
