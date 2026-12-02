/**
 * PRE-02: approval operation facts are bound to the Native Turn that contains
 * the ask and fail closed on every unprovable input (E1).
 *
 * A Call ID is not unique across turns: the same tool call id can be reused by
 * a later request. Substituting an earlier turn's arguments would show the user
 * an authorization they never saw, so the resolver refuses missing, repeated,
 * ambiguous and non-durable facts instead of guessing.
 *
 * @module tests/unit/m7-operation-facts
 */

import { describe, expect, it } from 'vitest'
import { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'

/** Build one durable event view. */
function event(type: string, seq: number, data: unknown): OperationEventView {
  return { type, seq, data }
}

/** One tool/call event for a Call ID. */
function toolCall(seq: number, callId: string, name: string, args: unknown): OperationEventView {
  return event('tool/call', seq, { callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) })
}

/** One PTC dispatch-start event for a sub-call id. */
function dispatchStart(seq: number, subCallId: string, name: string, args: unknown): OperationEventView {
  return event('tool/ptc-dispatch-start', seq, { rootCallId: 'root-1', parentCallId: 'root-1', subCallId, name, arguments: args })
}

describe('PRE-02 approval operation facts (E1)', () => {
  it('never substitutes the same Call ID from an earlier Native Turn', () => {
    const events = [
      event('turn/start', 1, { turnId: 'turn-1' }),
      toolCall(2, 'call-1', 'fixture_probe', { command: 'echo first-turn' }),
      event('turn/end', 3, { reason: 'end-turn' }),
      event('turn/start', 4, { turnId: 'turn-2' }),
      toolCall(5, 'call-1', 'fixture_probe', { command: 'echo second-turn' }),
      event('approval/asked', 6, { id: 'req-1', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    const facts = resolveOperationFacts(events, { callId: 'call-1', seq: 6, nativeTurn: '4' }, 'fixture_probe')
    expect(facts).not.toBeNull()
    expect(facts!.canonical).toBe(JSON.stringify({ command: 'echo second-turn' }))
    expect(facts!.summary).toContain('echo second-turn')
    expect(facts!.summary).not.toContain('echo first-turn')

    // Without a recorded turn, the replayed log still proves the boundary.
    const replayed = resolveOperationFacts(events, { callId: 'call-1', seq: 6, nativeTurn: null }, 'fixture_probe')
    expect(replayed!.canonical).toBe(JSON.stringify({ command: 'echo second-turn' }))
  })

  it('fails closed when the current turn has no matching call event', () => {
    const events = [
      event('turn/start', 1, {}),
      toolCall(2, 'call-1', 'fixture_probe', { path: '/tmp/old' }),
      event('turn/end', 3, {}),
      event('turn/start', 4, {}),
      event('approval/asked', 5, { id: 'req-2', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    expect(resolveOperationFacts(events, { callId: 'call-1', seq: 5, nativeTurn: '4' }, 'fixture_probe')).toBeNull()
    expect(resolveOperationFacts(events, { callId: 'call-1', seq: 5, nativeTurn: null }, 'fixture_probe')).toBeNull()
  })

  it('fails closed on repeated or ambiguous candidates in one turn', () => {
    const ambiguous = [
      event('turn/start', 1, {}),
      toolCall(2, 'call-1', 'fixture_probe', { path: '/tmp/a' }),
      toolCall(3, 'call-1', 'fixture_probe', { path: '/tmp/b' }),
      event('approval/asked', 4, { id: 'req-3', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    expect(resolveOperationFacts(ambiguous, { callId: 'call-1', seq: 4, nativeTurn: '1' }, 'fixture_probe')).toBeNull()
    // Identical duplicates are still two occurrences of a reused call identity.
    const repeated = [
      event('turn/start', 1, {}),
      toolCall(2, 'call-1', 'fixture_probe', { path: '/tmp/a' }),
      toolCall(3, 'call-1', 'fixture_probe', { path: '/tmp/a' }),
      event('approval/asked', 4, { id: 'req-4', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    expect(resolveOperationFacts(repeated, { callId: 'call-1', seq: 4, nativeTurn: '1' }, 'fixture_probe')).toBeNull()
  })

  it('fails closed on malformed, missing or non-durable arguments', () => {
    const malformed = [
      event('turn/start', 1, {}),
      event('tool/call', 2, { callId: 'call-1', name: 'fixture_probe', arguments: '{"path": "/tmp/a"' }),
      event('approval/asked', 3, { id: 'req-5', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    expect(resolveOperationFacts(malformed, { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_probe')).toBeNull()

    const missing = [
      event('turn/start', 1, {}),
      event('tool/call', 2, { callId: 'call-1', name: 'fixture_probe' }),
      event('approval/asked', 3, { id: 'req-6', toolName: 'fixture_probe', callId: 'call-1' }),
    ]
    expect(resolveOperationFacts(missing, { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_probe')).toBeNull()

    const circular: Record<string, unknown> = { path: '/tmp/a' }
    circular.self = circular
    const nonDurable = [
      event('turn/start', 1, {}),
      dispatchStart(2, 'sub-1', 'fixture_probe', circular),
      event('approval/asked', 3, { id: 'req-7', toolName: 'fixture_probe', callId: 'sub-1' }),
    ]
    expect(resolveOperationFacts(nonDurable, { callId: 'sub-1', seq: 3, nativeTurn: '1' }, 'fixture_probe')).toBeNull()

    // No call id at all is not an identifiable occurrence.
    expect(resolveOperationFacts(malformed, { callId: null, seq: 3, nativeTurn: '1' }, 'fixture_probe')).toBeNull()
  })

  it('resolves one legal PTC occurrence and bounds long or sensitive arguments', () => {
    const command = 'npm run build --filter @example/pkg && rm -rf dist && ' + 'x'.repeat(400) + ' && echo TAIL-MARKER'
    const events = [
      event('turn/start', 10, {}),
      dispatchStart(11, 'sub-9', 'fixture_bash_probe', {
        command,
        sandbox_permissions: 'workspace-write',
        apiKey: 'sk-secret-value-should-not-leak',
        authorization: 'Bearer abcdefghijklmnop',
      }),
      event('approval/asked', 12, { id: 'req-8', toolName: 'fixture_bash_probe', callId: 'sub-9' }),
    ]
    const facts = resolveOperationFacts(events, { callId: 'sub-9', seq: 12, nativeTurn: '10' }, 'fixture_bash_probe')
    expect(facts).not.toBeNull()
    expect(facts!.summary).toContain('npm run build')
    // Both ends of a long command remain visible inside the bounded summary.
    expect(facts!.summary).toContain('TAIL-MARKER')
    expect(facts!.summary.length).toBeLessThanOrEqual(1000)
    expect(facts!.summary).toContain('sandbox_permissions')
    // Credentials are redacted from the user-facing summary, but the canonical
    // arguments keep the real operation the fingerprint binds.
    expect(facts!.summary).not.toContain('sk-secret-value-should-not-leak')
    expect(facts!.summary).not.toContain('abcdefghijklmnop')
    expect(facts!.canonical).toContain('sk-secret-value-should-not-leak')
    // A display that had to redact credentials is never an approvable operation.
    expect(facts!.complete).toBe(false)
  })
})
