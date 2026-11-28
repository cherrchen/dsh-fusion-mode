import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mountFusionHarness, nativeProbeTool, ask, until } from './support/fusion-harness.ts'
import { textResponse, toolCallResponse } from './support/mock-adapter.ts'

/** One tool-result event's durable record. */
interface ToolResultData {
  readonly message?: { readonly isError?: boolean; readonly content?: readonly { type: string; text?: string }[] }
}

describe('durable state fail-closed behavior (E2)', () => {
  it('refuses Fusion business tool calls when the database path cannot be opened', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-failclosed-'))
    const blocker = join(dir, 'blocker')
    writeFileSync(blocker, 'this is a file, not a directory')
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-deny', 'run_code', {
          code: "const record = await tools.collab_communicate({ content: 'MUST-NOT-PERSIST' })\nreturn { record }",
          description: 'collaboration call without durable state',
        }),
        textResponse('the model saw the refusal'),
      ],
      databasePath: join(blocker, 'state.sqlite'),
    })
    try {
      expect(harness.service.storageStatus.available).toBe(false)
      expect(harness.service.storageStatus.reason).not.toBeNull()
      const lead = await harness.createLead('lead-fail-closed')
      ask(lead, 'try to collaborate')
      await until(() => harness.adapter.requests.length >= 2, 'the model request after the refusal')
      const result = harness.events
        .filter(entry => entry.event.type === 'tool/result')
        .map(entry => entry.event.data as ToolResultData)
        .find(data => data.message !== undefined)
      expect(result?.message?.isError).toBe(true)
      const text = (result?.message?.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '').join('\n')
      expect(text).toMatch(/unavailable|disabled/)
      // No in-memory fallback was created behind the scenes.
      expect(harness.service.snapshot('lead-fail-closed')).toBeNull()
    } finally {
      await harness.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('leaves an ordinary non-Fusion Agent fully functional', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-failclosed-ordinary-'))
    const blocker = join(dir, 'blocker')
    writeFileSync(blocker, 'not a directory')
    const record = { calls: [] as unknown[] }
    const harness = await mountFusionHarness({
      script: [
        toolCallResponse('call-native', 'run_code', {
          code: "return await tools.fixture_native_probe({ value: 'ORDINARY' })",
          description: 'ordinary native program',
        }),
        textResponse('ordinary session finished'),
      ],
      fixtureTools: [nativeProbeTool(record)],
      databasePath: join(blocker, 'state.sqlite'),
    })
    try {
      expect(harness.service.storageStatus.available).toBe(false)
      const ordinary = await harness.createOrdinary('ordinary-session')
      ask(ordinary, 'run the native probe')
      await until(() => record.calls.length === 1, 'the ordinary native tool executed')
      await until(() => harness.adapter.requests.length >= 2, 'the ordinary session continues')
      const result = harness.events
        .filter(entry => entry.event.type === 'tool/result')
        .map(entry => entry.event.data as ToolResultData)
        .find(data => data.message !== undefined)
      expect(result?.message?.isError).toBe(false)
    } finally {
      await harness.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
