/**
 * Durable task-decision journal fold: malformed or superseded facts fail closed.
 *
 * DEC-B3-13 keeps the post-Stop admission journal as the only execution
 * authority. This suite drives the fold directly with crafted durable audit
 * facts so every malformed shape, superseded admission and repeated decision
 * request is proven to yield 'invalid' (or a clean reset) instead of a guessed
 * authority.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandAs } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import type { TrustedActor } from '../../packages/host/src/coordinator-types.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

interface Mounted {
  readonly dir: string
  readonly database: FusionDatabase
  readonly store: FusionStore
  readonly coordinator: FusionCoordinator
}

const mounted: Mounted[] = []

function mount(): Mounted {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-decision-fold-'))
  const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
  const store = new FusionStore(database)
  let counter = 0
  const coordinator = new FusionCoordinator({
    store,
    nextSessionId: () => 'sk-' + String(++counter),
    generateId: prefix => prefix + '-' + String(++counter),
  })
  const result = { dir, database, store, coordinator }
  mounted.push(result)
  return result
}

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!
    try {
      entry.database.close()
    } catch {
      // already closed
    }
    rmSync(entry.dir, { recursive: true, force: true })
  }
})

function ensureLead(entry: Mounted, lead: string): TrustedActor {
  entry.coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
  entry.coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
  const authority = entry.coordinator.authorityOf(lead)!
  return {
    leadSessionId: brandAs<'LeadSessionId'>(lead),
    sessionId: brandAs<'NativeSessionId'>(lead),
    role: 'lead',
    epoch: authority.epoch,
  }
}

/** A stopped domain with no admission yet. */
function stoppedDomain(entry: Mounted, lead: string): TrustedActor {
  const actor = ensureLead(entry, lead)
  entry.coordinator.stop(brandAs<'NativeSessionId'>(lead), 'trusted stop')
  // The Host settles convergence after the native cancellations converge; a
  // post-Stop admission is only legal once the stopped generation is settled.
  entry.coordinator.markConverged(brandAs<'NativeSessionId'>(lead))
  return actor
}

/** Append one raw audit event so the fold sees exactly the crafted facts. */
function audit(entry: Mounted, lead: string, eventType: string, detail: unknown): void {
  const id = brandAs<'LeadSessionId'>(lead)
  entry.store.transaction(id, tx => tx.insertAuditEvent({
    leadSessionId: id,
    seq: (entry.store.listAuditEvents(id).at(-1)?.seq ?? 0) + 1,
    eventType,
    actorSessionId: null,
    handoffId: null,
    detail,
    createdAt: new Date(0).toISOString(),
  }))
}

function admitted(entry: Mounted, lead: string, admissionId: string, stoppedEpoch: number, ids: readonly string[]): void {
  audit(entry, lead, 'task-decision.admitted', { admissionId, stoppedEpoch, nativeMessageIds: [...ids] })
}

function requestStarted(entry: Mounted, lead: string, admissionId: string, turn: unknown): void {
  audit(entry, lead, 'task-decision.request-started', { admissionId, turn })
}

function selected(entry: Mounted, lead: string, detail: Record<string, unknown>): void {
  audit(entry, lead, 'task-decision.selected', detail)
}

function decisionOf(entry: Mounted, lead: string) {
  return entry.coordinator.taskDecisionOf(brandAs<'LeadSessionId'>(lead))
}

describe('DEC-B3-13 durable task-decision fold', () => {
  it('resets the admission when a new admission supersedes the previous one', () => {
    const entry = mount()
    const actor = stoppedDomain(entry, 'lead-fold-reset')
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'first', nativeMessageId: 'm1', pendingNativeMessageIds: ['m1'],
    })
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 2)).toBe(true)
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'second', nativeMessageId: 'm2', pendingNativeMessageIds: ['m2'],
    })
    const decision = decisionOf(entry, 'lead-fold-reset')
    expect(decision).toMatchObject({ status: 'awaiting', nativeMessageIds: ['m2'], requestTurn: null })
  })

  it('refuses every malformed admission fact', () => {
    const variants: unknown[] = [
      { admissionId: 7, stoppedEpoch: 2, nativeMessageIds: ['m1'] },
      { admissionId: 'a1', stoppedEpoch: 'two', nativeMessageIds: ['m1'] },
      { admissionId: 'a1', stoppedEpoch: 2, nativeMessageIds: [] },
      { admissionId: 'a1', stoppedEpoch: 2, nativeMessageIds: [7] },
    ]
    for (const [index, detail] of variants.entries()) {
      const entry = mount()
      const lead = 'lead-fold-bad-admission-' + String(index)
      stoppedDomain(entry, lead)
      audit(entry, lead, 'task-decision.admitted', detail)
      expect(decisionOf(entry, lead)).toMatchObject({ status: 'invalid' })
    }
    const entry = mount()
    stoppedDomain(entry, 'lead-fold-admission-generation')
    admitted(entry, 'lead-fold-admission-generation', 'a1', 99, ['m1'])
    expect(decisionOf(entry, 'lead-fold-admission-generation')).toMatchObject({ status: 'invalid' })
  })

  it('refuses every malformed or repeated decision request', () => {
    const cases: readonly { readonly admittedId: string; readonly events: readonly (readonly [string, unknown])[] }[] = [
      { admittedId: 'ok', events: [['task-decision.request-started', { admissionId: 'other', turn: 2 }]] },
      { admittedId: 'ok', events: [['task-decision.request-started', { admissionId: 'ok', turn: 'two' }]] },
      { admittedId: 'ok', events: [['task-decision.request-started', { admissionId: 'ok', turn: 2 }], ['task-decision.request-started', { admissionId: 'ok', turn: 2 }]] },
      { admittedId: 'ok', events: [['task-decision.request-started', { admissionId: 'ok', turn: 2 }], ['task-decision.request-started', { admissionId: 'ok', turn: 1 }]] },
    ]
    for (const [index, entryCase] of cases.entries()) {
      const entry = mount()
      const lead = 'lead-fold-bad-request-' + String(index)
      stoppedDomain(entry, lead)
      admitted(entry, lead, 'ok', 2, ['m1'])
      for (const [eventType, detail] of entryCase.events) audit(entry, lead, eventType, detail)
      expect(decisionOf(entry, lead)).toMatchObject({ status: 'invalid' })
    }
    const entry = mount()
    stoppedDomain(entry, 'lead-fold-request-progress')
    admitted(entry, 'lead-fold-request-progress', 'ok', 2, ['m1'])
    requestStarted(entry, 'lead-fold-request-progress', 'ok', 2)
    requestStarted(entry, 'lead-fold-request-progress', 'ok', 3)
    expect(decisionOf(entry, 'lead-fold-request-progress')).toMatchObject({ status: 'awaiting', requestTurn: 3 })
  })

  it('refuses every malformed selection fact', () => {
    const cases: readonly Record<string, unknown>[] = [
      { admissionId: 'other', userTaskId: 'ut-1', epoch: 3, choice: 'continue-existing' },
      { admissionId: 'ok', userTaskId: 7, epoch: 3, choice: 'continue-existing' },
      { admissionId: 'ok', userTaskId: 'ut-1', epoch: 'three', choice: 'continue-existing' },
      { admissionId: 'ok', userTaskId: 'ut-1', epoch: 3, choice: 'invented' },
      { admissionId: 'ok', userTaskId: 'ut-1', epoch: 3, choice: 'continue-existing' },
    ]
    for (const [index, detail] of cases.entries()) {
      const entry = mount()
      const lead = 'lead-fold-bad-selection-' + String(index)
      stoppedDomain(entry, lead)
      admitted(entry, lead, 'ok', 2, ['m1'])
      // The last case records a selection before any decision request.
      if (index < cases.length - 1) requestStarted(entry, lead, 'ok', 2)
      selected(entry, lead, detail)
      expect(decisionOf(entry, lead)).toMatchObject({ status: 'invalid' })
    }
  })

  it('records a defensive admission epoch when the durable Stop event is absent', () => {
    const entry = mount()
    const actor = ensureLead(entry, 'lead-fold-missing-stop-event')
    const lead = brandAs<'LeadSessionId'>('lead-fold-missing-stop-event')
    entry.store.transaction(lead, tx => {
      const collaboration = tx.collaboration()!
      tx.updateCollaboration({ ...collaboration, stopRequested: true, convergence: 'settled' })
    })
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'input', nativeMessageId: 'm1', pendingNativeMessageIds: ['m1'],
    })
    const admission = entry.store.listAuditEvents(lead).find(event => event.eventType === 'task-decision.admitted')
    expect(admission?.detail).toMatchObject({ nativeMessageIds: ['m1'] })
    // The reconstructed Stop epoch is unknown, so the admission cannot be
    // proven consistent and the domain fails closed.
    expect(entry.coordinator.taskDecisionOf(lead)).toMatchObject({ status: 'invalid' })
  })

  it('re-arms a later decision turn only for an occurrence the admission covers', () => {
    const entry = mount()
    const actor = stoppedDomain(entry, 'lead-fold-rearm-id')
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'first', nativeMessageId: 'm1', pendingNativeMessageIds: ['m1', 'm2'],
    })
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 2)).toBe(true)
    // A later turn without the claimed admitted occurrence cannot reissue a
    // decision request (a crashed or synthetic turn never revives it).
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 3)).toBe(false)
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 3, 'unknown')).toBe(false)
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 2, 'm1')).toBe(false)
    expect(entry.coordinator.beginTaskDecisionRequest(actor.leadSessionId, 3, 'm2')).toBe(true)
    expect(decisionOf(entry, 'lead-fold-rearm-id')).toMatchObject({ status: 'awaiting', requestTurn: 3 })
  })

  it('deduplicates repeated occurrence identities inside one admission', () => {
    const entry = mount()
    const actor = stoppedDomain(entry, 'lead-fold-dedupe')
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'one', nativeMessageId: 'm1', pendingNativeMessageIds: ['m1', 'm1', 'm2'],
    })
    expect(decisionOf(entry, 'lead-fold-dedupe')).toMatchObject({ status: 'awaiting', nativeMessageIds: ['m1', 'm2'] })
    // A replay of already admitted identities never creates a second admission.
    entry.coordinator.noteUserInput({
      leadSessionId: actor.leadSessionId, sessionId: actor.sessionId, text: 'one', nativeMessageId: 'm1', pendingNativeMessageIds: ['m1', 'm2'],
    })
    expect(decisionOf(entry, 'lead-fold-dedupe')).toMatchObject({ status: 'awaiting', nativeMessageIds: ['m1', 'm2'], requestTurn: null })
  })
})