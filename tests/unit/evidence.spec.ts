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

const settle = (overrides: Partial<{ rootCallId: string; parentCallId: string; subCallId: string; name: string; isError: boolean; content: unknown; error: unknown }> = {}) => ({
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

  it('keeps one record through duplicate starts and results', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-a', start())
    expect(index.size).toBe(1)
    expect(index.pendingCount('session-a')).toBe(1)
    index.ingest('session-a', settle())
    index.ingest('session-a', settle())
    expect(index.size).toBe(1)
    expect(index.pendingCount('session-a')).toBe(0)
    expect(index.records('session-a')[0]?.status).toBe('success')
  })

  it('never downgrades a result observed before its start', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', settle())
    const [settled] = index.records('session-a')
    expect(settled?.status).toBe('success')
    expect(settled?.settledSeq).toBe(11)
    index.ingest('session-a', start())
    const [record] = index.records('session-a')
    expect(record?.status).toBe('success')
    expect(record?.settledSeq).toBe(11)
    expect(index.pendingCount('session-a')).toBe(0)
    expect(index.pendingCount('session-missing')).toBe(0)
    expect(index.size).toBe(1)
  })

  it('keeps identical tool names and arguments as independent occurrences', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start({ subCallId: 'call-root:ptc:1' }))
    index.ingest('session-a', start({ subCallId: 'call-root:ptc:2' }))
    index.ingest('session-a', settle({ subCallId: 'call-root:ptc:2' }))
    index.ingest('session-a', settle({ subCallId: 'call-root:ptc:1' }))
    const records = index.records('session-a')
    expect(records.map(record => record.subCallId)).toEqual(['call-root:ptc:1', 'call-root:ptc:2'])
    expect(records.map(record => record.status)).toEqual(['success', 'success'])
  })

  it('keeps root/parent/sub identities and pairs only inside one Session', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start({ rootCallId: 'root-a', parentCallId: 'parent-a', subCallId: 'sub-a' }))
    index.ingest('session-b', start({ rootCallId: 'root-b', parentCallId: 'parent-b', subCallId: 'sub-a' }))
    index.ingest('session-a', settle({ rootCallId: 'root-a', parentCallId: 'parent-a', subCallId: 'sub-a' }))
    const [a] = index.records('session-a')
    const [b] = index.records('session-b')
    expect(a).toMatchObject({ rootCallId: 'root-a', parentCallId: 'parent-a', status: 'success' })
    expect(b).toMatchObject({ rootCallId: 'root-b', parentCallId: 'parent-b', status: 'pending' })
  })

  it('refuses a normal release while a call is pending and allows a terminal release', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    expect(index.releaseSession('session-a')).toBe(false)
    expect(index.hasSession('session-a')).toBe(true)
    expect(index.releaseSession('session-a', { allowPending: true })).toBe(true)
    expect(index.hasSession('session-a')).toBe(false)
    expect(index.records('session-a')).toHaveLength(0)
  })

  it('rebuilds a released Session from trusted events without touching other Sessions', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-a', settle())
    index.ingest('session-b', start())
    const captured = [start(), settle()]
    expect(index.releaseSession('session-a')).toBe(true)
    index.rehydrate('session-a', captured)
    expect(index.records('session-a')).toHaveLength(1)
    expect(index.records('session-a')[0]?.status).toBe('success')
    expect(index.records('session-b')).toHaveLength(1)
    expect(index.sessionCount()).toBe(2)
  })

  it('rehydrates an empty trusted log as an indexed empty scope', () => {
    const index = new PtcEvidenceIndex()
    expect(index.rehydrate('session-a', [])).toEqual([])
    expect(index.hasSession('session-a')).toBe(true)
    expect(index.sessionCount()).toBe(1)
    expect(index.pendingCount()).toBe(0)
  })

  it('clears every bucket on plugin teardown', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-b', settle())
    index.clear()
    expect(index.size).toBe(0)
    expect(index.sessionCount()).toBe(0)
    expect(index.records('session-a')).toHaveLength(0)
  })
  it('keeps reuse of one opaque subCallId across turns as separate occurrences', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-a', settle())
    index.ingest('session-a', { ...start(), seq: 20 })
    index.ingest('session-a', { ...settle(), seq: 21 })
    const records = index.records('session-a')
    expect(records).toHaveLength(2)
    expect(records.map(record => [record.startedSeq, record.settledSeq])).toEqual([[10, 11], [20, 21]])
    expect(index.pendingCount('session-a')).toBe(0)
  })

  it('never lets a replayed old settle complete a newer occurrence that reuses the identity', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-a', settle())
    index.ingest('session-a', { ...start(), seq: 20 })
    index.ingest('session-a', settle())
    const records = index.records('session-a')
    expect(records).toHaveLength(2)
    expect(records[0]?.settledSeq).toBe(11)
    expect(records[1]?.status).toBe('pending')
    expect(records[1]?.settledSeq).toBeUndefined()
    expect(index.pendingCount('session-a')).toBe(1)
  })

  it('keeps an ambiguous reused identity unsettled instead of pairing by arrival order', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    index.ingest('session-a', { ...start(), seq: 20 })
    index.ingest('session-a', { ...settle(), seq: 21 })
    const records = index.records('session-a')
    expect(records).toHaveLength(3)
    expect(records.slice(0, 2).map(record => record.status)).toEqual(['pending', 'pending'])
    expect(records[2]).toMatchObject({ status: 'success', startedSeq: 21, settledSeq: 21 })
    expect(index.pendingCount('session-a')).toBe(2)
  })

  it('separates the same subCallId under a different parent call inside one Session', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start({ parentCallId: 'parent-a', subCallId: 'shared-sub' }))
    index.ingest('session-a', start({ parentCallId: 'parent-b', subCallId: 'shared-sub' }))
    index.ingest('session-a', settle({ parentCallId: 'parent-b', subCallId: 'shared-sub' }))
    const records = index.records('session-a')
    expect(records).toHaveLength(2)
    expect(records.find(record => record.parentCallId === 'parent-a')?.status).toBe('pending')
    expect(records.find(record => record.parentCallId === 'parent-b')?.status).toBe('success')
  })

  it('rebuilds reused occurrences from the trusted log after terminal release', () => {
    const index = new PtcEvidenceIndex()
    const events = [start(), settle(), { ...start(), seq: 20 }, { ...settle(), seq: 21 }]
    for (const event of events) index.ingest('session-a', event)
    expect(index.releaseSession('session-a')).toBe(true)
    index.rehydrate('session-a', events)
    const records = index.records('session-a')
    expect(records).toHaveLength(2)
    expect(records.map(record => [record.startedSeq, record.settledSeq])).toEqual([[10, 11], [20, 21]])
  })

  it('fails closed when the occurrence reverse index loses its entry object', () => {
    const index = new PtcEvidenceIndex()
    index.ingest('session-a', start())
    const internal = index as unknown as {
      bySession: Map<string, { entries: Map<string, unknown>; byIdentity: Map<string, Set<string>> }>
      keyOfEntry(bucket: unknown, wanted: unknown): string
    }
    const bucket = internal.bySession.get('session-a')!
    const wanted = [...bucket.entries.values()][0]
    const identity = [...bucket.byIdentity.keys()][0]!
    const key = [...bucket.byIdentity.get(identity)!][0]!
    bucket.entries.set(key, { replaced: true })
    expect(() => internal.keyOfEntry(bucket, wanted)).toThrow(/internal evidence occurrence index is inconsistent/)
    bucket.entries.set(key, wanted)
    bucket.byIdentity.delete(identity)
    expect(() => internal.keyOfEntry(bucket, wanted)).toThrow(/internal evidence occurrence index is inconsistent/)
  })
})
