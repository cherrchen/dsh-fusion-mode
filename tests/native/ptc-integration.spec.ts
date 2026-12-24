import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mountFusionHarness, nativeProbeTool, ask, until, type ProbeEffects } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FUSION_SCHEMA_VERSION } from '../../packages/host/src/infrastructure/persistence/sqlite/migrations.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

/** Build one `run_code` call whose program body is the given TypeScript. */
function runCode(code: string, description: string, id = 'call-run-code'): ReturnType<typeof toolCallResponse> {
  return toolCallResponse(id, 'run_code', { code: 'inspect(await (async () => {\n' + code + '\n})())', description })
}

/** One tool-result session event's durable record, as the session declares it. */
interface ToolResultData {
  readonly turn: number
  readonly step: number
  readonly message?: {
    readonly toolCallId?: string
    readonly isError?: boolean
    readonly content?: readonly { type: string; text?: string }[]
  }
  readonly error?: { name?: string; code?: string }
}

/** Concatenate the text blocks of one tool-result event. */
function toolResultText(data: ToolResultData | undefined): string {
  return (data?.message?.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '').join('\n')
}

describe('native PTC composition (E2)', () => {
  it('exposes run_code as the only transport and the collaboration tools as SDK bindings', async () => {
    const native: ProbeEffects & { calls: unknown[] } = { executed: 0, calls: [] }
    const program = [
      "const native = await tools.fixture_native_probe({ value: 'ALPHA' })",
      "const record = await tools.collab_communicate({ content: 'PTC-INNER-CANARY', tags: ['m1'] })",
      'return { native, ref: record.recordRef, seq: record.seq }',
    ].join('\n')
    const harness = await mountFusionHarness({
      script: [runCode(program, 'probe native and collaboration tools'), textResponse('finished')],
      fixtureTools: [nativeProbeTool(native)],
    })
    try {
      const lead = await harness.createLead('lead-ptc')
      ask(lead, 'run the composed program')
      await until(() => harness.adapter.requests.length >= 2, 'the post-tool model request')

      const first = harness.adapter.requests[0]!
      // PTC presents exactly one directly callable transport.
      expect(first.tools?.map(tool => tool.name)).toEqual(['run_code'])
      // The generated SDK carries both the native and the plugin tool bindings.
      const prompt = first.messages.map(message => (message.content ?? [])
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n')).join('\n')
      expect(prompt).toContain('collab_communicate')
      expect(prompt).toContain('collab_handoff')
      expect(prompt).toContain('fixture_native_probe')
      expect(prompt).toContain('Program-only SDK bindings')
      // No collaboration tool is separately callable.
      expect(first.tools?.some(tool => tool.name === 'collab_communicate')).toBe(false)

      // Both tools executed inside the same program.
      expect(native.calls).toEqual([{ value: 'ALPHA' }])
      const records = harness.service.snapshot('lead-ptc')!.communications
      expect(records.map(record => record.content)).toEqual(['PTC-INNER-CANARY'])
      expect(records[0]!.sourceSessionId).toBe('lead-ptc')
      expect(records[0]!.operationKey).toHaveLength(64)

      // The outer run_code result reports the program value and its sandbox.
      const results = harness.events
        .filter(entry => entry.event.type === 'tool/result')
        .map(entry => entry.event.data as ToolResultData)
        .filter(data => data.message?.toolCallId === 'call-run-code')
      expect(results.length).toBe(1)
      expect(results[0]!.message?.isError).toBe(false)
      expect(toolResultText(results[0])).toContain(String(records[0]!.recordId))
      // The rendered result carries the program value, not provider internals.
      expect(toolResultText(results[0])).toContain('native:ALPHA')

      // Inner calls are logged as their own paired session events.
      const dispatch = harness.events
        .filter(entry => entry.event.type === 'tool/ptc-dispatch')
        .map(entry => entry.event.data as { name: string; subCallId: string; rootCallId: string; isError: boolean })
      expect(dispatch.map(call => call.name)).toEqual(['fixture_native_probe', 'collab_communicate'])
      expect(dispatch.every(call => call.isError === false)).toBe(true)
      expect(dispatch[1]!.subCallId).toMatch(/:ptc:\d+$/)
      expect(new Set(dispatch.map(call => call.rootCallId)).size).toBe(1)
      const starts = harness.events.filter(entry => entry.event.type === 'tool/ptc-dispatch-start')
      expect(starts.length).toBe(2)
      // The paired inner calls are available through the evidence index and,
      // with a database path configured, attributed to the durable domain.
      const evidence = harness.service.evidenceRecords(String(harness.adapter.requests[0]?.sessionId))
      expect(evidence.map(call => call.toolName)).toEqual(['fixture_native_probe', 'collab_communicate'])
      expect(evidence.map(call => call.status)).toEqual(['success', 'success'])
      expect(new Set(evidence.map(call => call.rootCallId)).size).toBe(1)
      expect(evidence[1]?.arguments).toEqual({ content: 'PTC-INNER-CANARY', tags: ['m1'] })
      expect(evidence[1]?.content).toBeDefined()
    } finally {
      await harness.dispose()
    }
  })

  it('persists PTC evidence with its domain attribution across a reopen', async () => {
    const native: ProbeEffects & { calls: unknown[] } = { executed: 0, calls: [] }
    const root = await mkdtemp(join(tmpdir(), 'fusion-evidence-db-'))
    const databasePath = join(root, 'state.sqlite')
    const program = "return await tools.fixture_native_probe({ value: 'ALPHA' })"
    const harness = await mountFusionHarness({
      script: [runCode(program, 'probe the native fixture'), textResponse('finished')],
      fixtureTools: [nativeProbeTool(native)],
      databasePath,
    })
    try {
      const lead = await harness.createLead('lead-evidence')
      ask(lead, 'run the probe')
      await until(() => harness.adapter.requests.length >= 2, 'the post-tool model request')
      await until(() => harness.service.evidenceRecords('lead-evidence').length >= 1, 'in-memory evidence')
    } finally {
      await harness.dispose()
    }
    const database = FusionDatabase.open({ path: databasePath })
    try {
      const store = new FusionStore(database)
      expect(database.schemaVersion()).toBe(FUSION_SCHEMA_VERSION)
      const rows = store.listToolEvidence(brandAs<'LeadSessionId'>('lead-evidence'))
      expect(rows.length).toBeGreaterThanOrEqual(1)
      const probe = rows.find(row => row.toolName === 'fixture_native_probe')
      expect(probe).toBeDefined()
      expect(probe).toMatchObject({ resultStatus: 'success', leadSessionId: 'lead-evidence' })
      expect(probe?.callEventSeq).not.toBeNull()
      expect(probe?.resultEventSeq).not.toBeNull()
      // A different domain can never read these rows.
      expect(store.listToolEvidence(brandAs<'LeadSessionId'>('another-lead'))).toHaveLength(0)
    } finally {
      database.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
