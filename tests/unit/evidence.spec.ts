import { describe, expect, it } from 'vitest'
import { PtcEvidenceIndex } from '../../packages/host/src/evidence.ts'

const start = (overrides: Partial<{ rootCallId: string; parentCallId: string; subCallId: string; name: string; args: unknown }> = {}) => ({
  type: 'tool/ptc-dispatch-start',
  seq: 10,
  data: {
    rootCallId: 'call-root',
    parentCallId: 'call-root',
    subCallId: 'call-root:ptc:1',
    name: 'collab_communicate',
    arguments: { content: 'CANARY' },
    ...overrides,
  },
})

const settle = (overrides: Partial<{ isError: boolean; content: unknown; error: unknown }> = {}) => ({
  type: 'tool/ptc-dispatch',
  seq: 11,
  data: {
    rootCallId: 'call-root',
    parentCallId: 'call-root',
    subCallId: 'call-root:ptc:1',
    name: 'collab_communicate',
    arguments: { content: 'CANARY' },
    isError: false,
    content: [{ type: 'text', text: 'recorded' }],
    ...overrides,
  },
})

describe('PTC raw-tool evidence index', () => {
  it('pairs a nested call with its settled result and keeps the root identity', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    const [pending] = index.records('session-a')
    expect(pending?.status).toBe('pending')
    expect(pending?.startedSeq).toBe(10)
    index.ingest('session-a', settle())
    const [record] = index.records('session-a')
    expect(record).toMatchObject({
      sessionId: 'session-a',
      rootCallId: 'call-root',
      subCallId: 'call-root:ptc:1',
      toolName: 'collab_communicate',
      status: 'success',
      startedSeq: 10,
      settledSeq: 11,
    })
    expect(record?.arguments).toEqual({ content: 'CANARY' })
    expect(index.size).toBe(1)
  })

  it('records inner failures with their structured identity', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start({ subCallId: 'call-root:ptc:2', name: 'fixture_fail' }))
    index.ingest('session-a', {
      type: 'tool/ptc-dispatch',
      seq: 12,
      data: {
        rootCallId: 'call-root',
        parentCallId: 'call-root',
        subCallId: 'call-root:ptc:2',
        name: 'fixture_fail',
        arguments: {},
        isError: true,
        content: [{ type: 'text', text: 'Error: denied' }],
        error: { name: 'ToolCallError', code: 'APPROVAL_REJECTED', message: 'the user rejected tool' },
      },
    })
    const record = index.records('session-a')[0]
    expect(record?.status).toBe('failure')
    expect(record?.errorText).toBe('the user rejected tool')
  })

  it('never merges calls across Sessions even with identical opaque ids', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-b', start())
    index.ingest('session-a', settle())
    expect(index.records('session-a')[0]?.status).toBe('success')
    expect(index.records('session-b')[0]?.status).toBe('pending')
    expect(index.size).toBe(2)
  })

  it('ignores unrelated session events', () => {
    const index = new PtcEvidenceIndex()
    expect(index.ingest('session-a', { type: 'tool/call', seq: 1, data: {} })).toBeUndefined()
    expect(index.size).toBe(0)
  })
})
