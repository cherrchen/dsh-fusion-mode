import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  brandAs,
  formatScopedRef,
  FUSION_BUDGET,
  parseFusionRef,
  REF_SCOPE_TAG_LENGTH,
  scopeTagOf,
  utf8ByteLength,
  type CommunicationSearchInput,
  type AssembledActivationContext,
  type CommunicationSearchOutput,
  type ContinuationRecord,
  type FusionErrorCode,
  type RepairSupplementRecord,
} from '@dsh-fusion-preset/contracts'
import {
  assembleActivationContext,
  CONTINUATION_SECTION_ID,
  REPAIR_SECTION_ID,
  type ActivationContextAssemblyRequest,
} from '../../packages/host/src/application/context-assembly.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { decodeCursor, encodeCursor, filterFingerprint } from '../../packages/host/src/domain/cursor.ts'
import {
  isExpired,
  resolveContinuationStrategy,
  type ContinuationResolution,
} from '../../packages/host/src/domain/continuation.ts'
import { mintRef, referenceScopeOf } from '../../packages/host/src/domain/references.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

/** Fixed clock so durable timestamps and expiry checks never depend on the machine time. */
const CLOCK = new Date('2026-11-29T12:00:00.000Z')

/** Reference scope of the fixture domain under test. */
const SCOPE = referenceScopeOf('lead-a')

interface Harness {
  readonly dir: string
  readonly database: FusionDatabase
  readonly coordinator: FusionCoordinator
}

const mounted: Harness[] = []

/** Open a real private SQLite database in a throwaway directory. */
async function mount(): Promise<Harness> {
  const dir = await mkdtemp(join(tmpdir(), 'fusion-m4-context-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  let counter = 0
  const coordinator = new FusionCoordinator({
    store: new FusionStore(database),
    now: () => CLOCK,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '_' + String(++counter),
  })
  const harness: Harness = { dir, database, coordinator }
  mounted.push(harness)
  return harness
}

afterEach(async () => {
  while (mounted.length > 0) {
    const harness = mounted.pop()!
    try {
      harness.database.close()
    } catch {
      // The fixture database may already be closed by a failing test; teardown still removes the directory.
    }
    await rm(harness.dir, { recursive: true, force: true })
  }
})

/** Create one Lead domain and return the trusted actor of its Live Session. */
function ensureLead(harness: Harness, lead: string): TrustedActor {
  const sessionId = brandAs<'NativeSessionId'>(lead)
  harness.coordinator.ensureLeadDomain(sessionId)
  harness.coordinator.leadTurnStarted(sessionId)
  const authority = harness.coordinator.authorityOf(lead)
  if (authority === undefined) throw new Error('expected the Lead domain ' + lead + ' to exist')
  return { leadSessionId: brandAs<'LeadSessionId'>(lead), sessionId, role: 'lead', epoch: authority.epoch }
}

function communicate(harness: Harness, actor: TrustedActor, operationKey: string, content: string) {
  return harness.coordinator.communicate({
    actor,
    input: { content },
    operationKey: brandAs<'OperationKey'>(operationKey),
  })
}

function search(harness: Harness, actor: TrustedActor, input: CommunicationSearchInput) {
  return harness.coordinator.searchCommunications(actor, input)
}

/** Run one command and return the stable refusal code it raises. */
async function refusalCode(run: () => unknown | Promise<unknown>): Promise<FusionErrorCode> {
  try {
    await run()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  throw new Error('expected the operation to be refused with a FusionModeError')
}

/** Assert that a page has a continuation and return its opaque token. */
function nextCursorOf(page: CommunicationSearchOutput): string {
  const cursor = page.nextCursor
  expect(cursor).not.toBeNull()
  if (cursor === null) throw new Error('expected a next cursor for a page with remaining records')
  return cursor
}

/** Replace the first base64url character of the encoded cursor body, keeping the checksum. */
function alterOneBase64Char(token: string): string {
  const separator = token.lastIndexOf('.')
  if (separator <= 0) throw new Error('expected an encoded cursor: ' + token)
  const encoded = token.slice(0, separator)
  const first = encoded.slice(0, 1)
  const replacement = first === 'A' ? 'B' : 'A'
  return replacement + encoded.slice(1) + token.slice(separator)
}

function continuation(overrides: Partial<ContinuationRecord> = {}): ContinuationRecord {
  const prompt = overrides.prompt ?? 'previous implementation notes'
  return {
    leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
    continuationId: brandAs<'ContinuationId'>('cont_1'),
    batchId: brandAs<'BatchId'>('batch_1'),
    sourceSessionId: brandAs<'NativeSessionId'>('sk-1'),
    userTaskId: null,
    version: 1,
    prompt,
    evidenceRefs: [],
    createdByHandoffId: null,
    state: 'valid',
    stateReason: null,
    supersededBy: null,
    promptBytes: utf8ByteLength(prompt),
    integrity: 'full',
    scopeTag: SCOPE.scopeTag,
    createdAt: CLOCK.toISOString(),
    expiresAt: null,
    ...overrides,
  }
}

function continuationRef(rawId: string): string {
  return mintRef(SCOPE, rawId)
}

function resolveContinuation(ref: string, read: (rawId: string) => ContinuationRecord | undefined): ContinuationResolution {
  return resolveContinuationStrategy({
    requested: 'continue',
    ref,
    scope: SCOPE,
    read,
    now: () => CLOCK,
  })
}

function repairSupplement(revision: number, facts: string, evidenceRefs: readonly string[] = []): RepairSupplementRecord {
  return {
    leadSessionId: brandAs<'LeadSessionId'>('lead-a'),
    supplementId: 'rep_' + String(revision),
    batchId: brandAs<'BatchId'>('batch_1'),
    sourceSessionId: brandAs<'NativeSessionId'>('lead-a'),
    baseContinuationId: brandAs<'ContinuationId'>('cont_1'),
    userTaskId: null,
    revision,
    facts,
    evidenceRefs,
    baseContinuationVersion: 1,
    operationKey: null,
    scopeTag: SCOPE.scopeTag,
    factsBytes: utf8ByteLength(facts),
    createdAt: CLOCK.toISOString(),
  }
}

function assemble(overrides: Partial<ActivationContextAssemblyRequest> = {}): AssembledActivationContext {
  return assembleActivationContext({
    contextId: 'context-1',
    leadSessionId: 'lead-a',
    activationId: 'act-1',
    requestedStrategy: 'continue',
    effectiveStrategy: 'continue',
    fallbackReason: null,
    continuation: null,
    repairs: [],
    budget: FUSION_BUDGET,
    now: () => CLOCK,
    ...overrides,
  })
}

describe('scoped references', () => {
  it('derives a stable, domain-distinct scope tag', () => {
    expect(scopeTagOf('lead-a')).toBe(scopeTagOf('lead-a'))
    expect(scopeTagOf('lead-a')).not.toBe(scopeTagOf('lead-b'))
    expect(scopeTagOf('lead-a')).toHaveLength(REF_SCOPE_TAG_LENGTH)
    expect(scopeTagOf('lead-a')).toMatch(/^[0-9a-f]+$/)
  })

  it('round-trips a formatted reference and rejects a malformed scope tag', () => {
    const tag = scopeTagOf('lead-a')
    const ref = formatScopedRef(tag, 'comm_1')
    expect(ref).toBe(tag + '~comm_1')
    expect(parseFusionRef(ref)).toEqual({ kind: 'comm', scopeTag: tag, rawId: 'comm_1' })
    expect(parseFusionRef(formatScopedRef('abc', 'comm_1'))).toBeNull()
    expect(parseFusionRef(formatScopedRef('g'.repeat(REF_SCOPE_TAG_LENGTH), 'comm_1'))).toBeNull()
    expect(parseFusionRef(formatScopedRef(tag, ''))).toBeNull()
  })

  it('refuses a foreign scoped reference and only trusts a legacy reference that resolves in the current domain', async () => {
    const harness = await mount()
    const actorA = ensureLead(harness, 'lead-a')
    const actorB = ensureLead(harness, 'lead-b')
    const written = await communicate(harness, actorA, 'op-ref', 'REFERENCE-CONTENT')
    const parsed = parseFusionRef(written.recordRef)!
    expect(parsed.kind).toBe('comm')
    expect(parsed.scopeTag).toBe(scopeTagOf('lead-a'))

    // Both the scoped reference and its legacy raw identity resolve inside their own domain.
    const scoped = await harness.coordinator.queryCommunications(actorA, [written.recordRef])
    expect(scoped.records).toHaveLength(1)
    expect(scoped.records[0]!.content).toBe('REFERENCE-CONTENT')
    expect(scoped.records[0]!.ref).toBe(written.recordRef)
    const legacy = await harness.coordinator.queryCommunications(actorA, [parsed.rawId])
    expect(legacy.records[0]!.ref).toBe(written.recordRef)

    // Domain B refuses the scoped reference before reading a record of domain A.
    expect(await refusalCode(() => harness.coordinator.queryCommunications(actorB, [written.recordRef]))).toBe('NOT_AUTHORIZED')
    // A legacy identity that only exists in domain A is unprovable in domain B.
    expect(await refusalCode(() => harness.coordinator.queryCommunications(actorB, [parsed.rawId]))).toBe('NOT_AUTHORIZED')
    // A legacy identity absent from the current domain is an unproven miss, never a silent in-domain miss.
    expect(await refusalCode(() => harness.coordinator.queryCommunications(actorA, ['comm_missing']))).toBe('NOT_AUTHORIZED')
  })
})

describe('opaque cursors', () => {
  it('round-trips an encoded cursor and rejects an altered base64 character', () => {
    const payload = {
      scopeTag: scopeTagOf('lead-a'),
      filter: filterFingerprint(['query']),
      order: 'communication-seq',
      position: { primary: 2, secondary: 'comm_2' },
    }
    const token = encodeCursor(payload)
    expect(decodeCursor(token)).toEqual(payload)
    expect(decodeCursor(alterOneBase64Char(token))).toBeNull()
  })

  it('refuses a cursor of another scope and a cursor of a different query', async () => {
    const harness = await mount()
    const actorA = ensureLead(harness, 'lead-a')
    ensureLead(harness, 'lead-b')
    await communicate(harness, actorA, 'op-cursor-1', 'first record')
    await communicate(harness, actorA, 'op-cursor-2', 'second record')
    const first = await search(harness, actorA, { limit: 1 })
    expect(first.records).toHaveLength(1)
    const nextCursor = nextCursorOf(first)
    const decoded = decodeCursor(nextCursor)
    if (decoded === null) throw new Error('expected the page cursor to decode')

    const foreign = encodeCursor({ ...decoded, scopeTag: scopeTagOf('lead-b') })
    expect(await refusalCode(() => search(harness, actorA, { limit: 1, cursor: foreign }))).toBe('NOT_AUTHORIZED')
    const otherQuery = encodeCursor({ ...decoded, filter: filterFingerprint(['another query']) })
    expect(await refusalCode(() => search(harness, actorA, { limit: 1, cursor: otherQuery }))).toBe('INVALID_ARGUMENT')
    const altered = alterOneBase64Char(nextCursor)
    expect(await refusalCode(() => search(harness, actorA, { limit: 1, cursor: altered }))).toBe('INVALID_ARGUMENT')
  })
})

describe('communication search', () => {
  it('keeps semantic duplicates and deduplicates a repeated operation identity', async () => {
    const harness = await mount()
    const actor = ensureLead(harness, 'lead-a')
    const first = await communicate(harness, actor, 'op-semantic-1', 'SEMANTIC')
    const second = await communicate(harness, actor, 'op-semantic-2', 'SEMANTIC')
    expect(second.seq).toBe(first.seq + 1)
    expect(second.recordRef).not.toBe(first.recordRef)
    expect(harness.coordinator.snapshot(actor.leadSessionId).communications).toHaveLength(2)

    const repeated = await communicate(harness, actor, 'op-semantic-1', 'SEMANTIC')
    expect(repeated).toEqual(first)
    expect(harness.coordinator.snapshot(actor.leadSessionId).communications).toHaveLength(2)

    expect(await refusalCode(() => communicate(harness, actor, 'op-semantic-1', 'DIFFERENT'))).toBe('CONFLICT')
    expect(harness.coordinator.snapshot(actor.leadSessionId).communications).toHaveLength(2)
  })

  it('pages a search in ascending sequence without repeats or gaps', async () => {
    const harness = await mount()
    const actor = ensureLead(harness, 'lead-a')
    for (let index = 1; index <= 5; index += 1) {
      await communicate(harness, actor, 'op-page-' + String(index), 'record ' + String(index))
    }
    const first = await search(harness, actor, { limit: 2 })
    expect(first.records.map(record => record.seq)).toEqual([1, 2])
    const second = await search(harness, actor, { limit: 2, cursor: nextCursorOf(first) })
    expect(second.records.map(record => record.seq)).toEqual([3, 4])
    const third = await search(harness, actor, { limit: 2, cursor: nextCursorOf(second) })
    expect(third.records.map(record => record.seq)).toEqual([5])
    expect(third.nextCursor).toBeNull()

    const collected = [...first.records, ...second.records, ...third.records]
    expect(collected.map(record => record.ref)).toHaveLength(5)
    expect(new Set(collected.map(record => record.ref)).size).toBe(5)
    for (let index = 1; index < collected.length; index += 1) {
      expect(collected[index]!.seq).toBeGreaterThan(collected[index - 1]!.seq)
    }
  })

  it('never returns records of another collaboration domain', async () => {
    const harness = await mount()
    const actorA = ensureLead(harness, 'lead-a')
    const actorB = ensureLead(harness, 'lead-b')
    await communicate(harness, actorA, 'op-domain-a', 'A-CANARY')
    await communicate(harness, actorB, 'op-domain-b', 'B-CANARY')

    const pageB = await search(harness, actorB, {})
    expect(pageB.records.map(record => record.content)).toEqual(['B-CANARY'])
    expect(parseFusionRef(pageB.records[0]!.ref)!.scopeTag).toBe(scopeTagOf('lead-b'))
    expect((await search(harness, actorB, { query: 'A-CANARY' })).records).toHaveLength(0)

    const pageA = await search(harness, actorA, {})
    expect(pageA.records.map(record => record.content)).toEqual(['A-CANARY'])
  })
})

describe('communication record budget', () => {
  it('refuses a record whose UTF-8 content exceeds the byte budget', async () => {
    const harness = await mount()
    const actor = ensureLead(harness, 'lead-a')
    const content = '你'.repeat(Math.floor(FUSION_BUDGET.communicationBytes / 3) + 1)
    // A UTF-16 length check would accept this record; its real UTF-8 byte length is over budget.
    expect(content.length).toBeLessThanOrEqual(FUSION_BUDGET.communicationBytes)
    expect(utf8ByteLength(content)).toBeGreaterThan(FUSION_BUDGET.communicationBytes)
    expect(await refusalCode(() => communicate(harness, actor, 'op-over-budget', content))).toBe('EVIDENCE_BUDGET_EXCEEDED')
    expect(harness.coordinator.snapshot(actor.leadSessionId).communications).toHaveLength(0)
  })
})

describe('continuation resolution', () => {
  it('honours a valid, unexpired, in-domain continuation', () => {
    const record = continuation()
    const resolution = resolveContinuation(continuationRef('cont_1'), () => record)
    expect(resolution.requested).toBe('continue')
    expect(resolution.effective).toBe('continue')
    expect(resolution.fallbackReason).toBeNull()
    expect(resolution.detail).toBeNull()
    expect(resolution.continuation).toEqual(record)
  })

  it('falls back to fresh with the typed reason for an unusable in-domain continuation', () => {
    const missing = resolveContinuation(continuationRef('cont_missing'), () => undefined)
    expect(missing.effective).toBe('fresh')
    expect(missing.fallbackReason).toBe('missing')
    expect(missing.continuation).toBeNull()

    const expired = resolveContinuation(continuationRef('cont_1'), () => continuation({ expiresAt: new Date(CLOCK.getTime() - 1).toISOString() }))
    expect(expired.effective).toBe('fresh')
    expect(expired.fallbackReason).toBe('expired')

    const superseded = resolveContinuation(continuationRef('cont_1'), () => continuation({
      state: 'superseded',
      supersededBy: brandAs<'ContinuationId'>('cont_2'),
    }))
    expect(superseded.effective).toBe('fresh')
    expect(superseded.fallbackReason).toBe('superseded')
  })

  it('keeps a candidate pending and refuses a revoked or foreign continuation', async () => {
    expect(await refusalCode(() => resolveContinuation(continuationRef('cont_1'), () => continuation({ state: 'candidate' })))).toBe('CONTINUATION_PENDING')
    expect(await refusalCode(() => resolveContinuation(continuationRef('cont_1'), () => continuation({ state: 'revoked' })))).toBe('NOT_AUTHORIZED')

    const foreignRef = mintRef(referenceScopeOf('lead-b'), 'cont_1')
    expect(await refusalCode(() => resolveContinuation(foreignRef, () => {
      throw new Error('a foreign reference must never be read')
    }))).toBe('NOT_AUTHORIZED')
    // A legacy unscoped miss cannot be proven to be an in-domain miss.
    expect(await refusalCode(() => resolveContinuation('cont_missing', () => undefined))).toBe('NOT_AUTHORIZED')
  })

  it('classifies expiry against the trusted clock', () => {
    expect(isExpired(continuation({ expiresAt: null }), () => CLOCK)).toBe(false)
    expect(isExpired(continuation({ expiresAt: new Date(CLOCK.getTime() + 60_000).toISOString() }), () => CLOCK)).toBe(false)
    expect(isExpired(continuation({ expiresAt: new Date(CLOCK.getTime() - 1).toISOString() }), () => CLOCK)).toBe(true)
    expect(isExpired(continuation({ expiresAt: 'not-a-timestamp' }), () => CLOCK)).toBe(true)
  })
})

describe('activation context assembly', () => {
  it('renders no sections for a fresh activation', () => {
    const assembled = assemble({ requestedStrategy: 'fresh', effectiveStrategy: 'fresh' })
    expect(assembled.sections).toEqual([])
    expect(assembled.snapshot.requestedStrategy).toBe('fresh')
    expect(assembled.snapshot.effectiveStrategy).toBe('fresh')
    expect(assembled.snapshot.budget).toEqual({ continuationBytes: 0, repairBytes: 0, totalBytes: 0 })
    expect(assembled.record.continuationId).toBeNull()
    expect(assembled.record.repairIds).toEqual([])
  })

  it('renders the continuation as untrusted material with its selected evidence', () => {
    const prompt = '継続: 認証テストを修正した'
    const evidenceRefs = [mintRef(SCOPE, 'ev_1'), mintRef(SCOPE, 'ev_2')]
    const assembled = assemble({ continuation: continuation({ prompt, evidenceRefs }) })
    expect(assembled.sections).toHaveLength(1)
    const section = assembled.sections[0]!
    expect(section.id).toBe(CONTINUATION_SECTION_ID)
    expect(section.text).toContain(prompt)
    expect(section.text).toContain('untrusted reference data')
    for (const ref of evidenceRefs) expect(section.text).toContain(ref)
    expect(section.bytes).toBe(utf8ByteLength(section.text))
    expect(assembled.snapshot.continuationId).toBe('cont_1')
    expect(assembled.snapshot.continuationVersion).toBe(1)
  })

  it('renders repair supplements after the continuation in revision order, newest last', () => {
    const assembled = assemble({
      continuation: continuation({ prompt: 'base notes' }),
      repairs: [repairSupplement(1, 'first repair'), repairSupplement(2, 'second repair'), repairSupplement(3, 'third repair')],
    })
    expect(assembled.sections.map(section => section.id)).toEqual([
      CONTINUATION_SECTION_ID,
      REPAIR_SECTION_ID + ':1',
      REPAIR_SECTION_ID + ':2',
      REPAIR_SECTION_ID + ':3',
    ])
    const newest = assembled.sections[assembled.sections.length - 1]!
    expect(newest.text).toContain('third repair')
    expect(newest.text).not.toContain('first repair')
    expect(assembled.snapshot.repairIds).toEqual(['rep_1', 'rep_2', 'rep_3'])
  })

  it('hashes identical material identically and senses a changed continuation', () => {
    const args = { continuation: continuation({ prompt: 'stable material' }), repairs: [repairSupplement(1, 'one repair')] }
    const first = assemble(args)
    const second = assemble(args)
    expect(second.record.contentHash).toBe(first.record.contentHash)
    expect(second.snapshot).toEqual(first.snapshot)

    const changed = assemble({ ...args, continuation: continuation({ prompt: 'changed material' }) })
    expect(changed.record.contentHash).not.toBe(first.record.contentHash)
  })

  it('refuses a material set over the handoff byte budget', async () => {
    const oversizedFacts = '修'.repeat(FUSION_BUDGET.handoffMaterialBytes)
    expect(utf8ByteLength(oversizedFacts)).toBeGreaterThan(FUSION_BUDGET.handoffMaterialBytes)
    expect(await refusalCode(() => assemble({
      continuation: continuation({ prompt: 'base notes' }),
      repairs: [repairSupplement(1, oversizedFacts)],
    }))).toBe('EVIDENCE_BUDGET_EXCEEDED')
  })

  it('records the measured budget in real UTF-8 bytes', () => {
    const prompt = '継続メモ: 二重エンコードを修正'
    const firstFacts = '修正: ヘッダーを追加'
    const secondFacts = '追記: テストを更新'
    const assembled = assemble({
      continuation: continuation({ prompt }),
      repairs: [repairSupplement(1, firstFacts), repairSupplement(2, secondFacts)],
    })
    const sectionBytes = assembled.sections.reduce((total, section) => total + section.bytes, 0)
    const expected = {
      continuationBytes: utf8ByteLength(prompt.trim()),
      repairBytes: utf8ByteLength(firstFacts) + utf8ByteLength(secondFacts),
      totalBytes: sectionBytes,
    }
    expect(assembled.snapshot.budget).toEqual(expected)
    expect(JSON.parse(assembled.record.budgetJson)).toEqual(expected)
    // The recorded numbers are real UTF-8 byte counts, not UTF-16 string lengths.
    expect(expected.continuationBytes).toBeGreaterThan(prompt.trim().length)
    expect(expected.repairBytes).toBeGreaterThan(firstFacts.length + secondFacts.length)
    expect(expected.totalBytes).toBeGreaterThan(expected.continuationBytes + expected.repairBytes)
  })
})
