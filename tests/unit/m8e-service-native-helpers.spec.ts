/**
 * Native approval-operation resolution helpers.
 *
 * The approval card is the only place a user can truthfully verify what a
 * Sidekick is about to authorize. These oracles drive the pure resolver with
 * crafted committed event streams: every display-only, redacted, truncated,
 * out-of-turn and unparsable input must fail closed (no Allow affordance)
 * rather than show a plausible but incomplete operation.
 *
 * @module tests/unit/m8e-service-native-helpers
 */

import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveOperationFacts, type OperationAskView, type OperationEventView } from '../../packages/host/src/service.ts'

function ask(callId: string | null, seq: number, nativeTurn: string | null): OperationAskView {
  return { callId, seq, nativeTurn }
}

function callEvent(seq: number, name: string, callId: string, args: unknown): OperationEventView {
  return { seq, type: 'tool/call', data: { name, callId, arguments: args } }
}

function turn(seq = 1): OperationEventView {
  return { seq, type: 'turn/start', data: {} }
}

describe('native operation facts: display and redaction', () => {
  it('redacts credentials, separates model text, bounds arrays and truncates deep nesting', () => {
    const args = {
      justification: 'top-level model text is shown separately by the card',
      description: 'nested model text',
      token: 'super-secret',
      list: Array.from({ length: 20 }, (_, index) => index),
      deep: { a: { b: { c: { d: { e: 'too deep' } } } } },
    }
    const events = [turn(), callEvent(2, 'probe', 'call-1', JSON.stringify(args))]
    const facts = resolveOperationFacts(events, ask('call-1', 2, '1'), 'probe', '/tmp/original')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    expect(facts!.summary).toContain('[redacted]')
    expect(facts!.summary).toContain('[model-provided text shown separately]')
    expect(facts!.summary).toContain('[truncated]')
    const argumentsFact = facts!.facts.find(fact => fact.label === 'Arguments')!
    const parsed = JSON.parse(argumentsFact.value) as { list: unknown[] }
    expect(parsed.list).toHaveLength(16)
    // The authorization target is the byte-equal redacted view, never the raw text.
    expect(argumentsFact.value).not.toContain('top-level model text')
  })

  it('renders a complete bash operation with workdir, background, timeout and sandbox scope', () => {
    const events = [
      turn(),
      { seq: 2, type: 'working-directory/change', data: { cwd: '/tmp/effective' } } as OperationEventView,
      callEvent(3, 'bash', 'call-bash', JSON.stringify({
        command: 'pnpm build',
        workdir: 'packages/host',
        run_in_background: true,
        timeoutMs: 1500,
        sandbox_permissions: 'workspace-write',
      })),
    ]
    const facts = resolveOperationFacts(events, ask('call-bash', 3, '1'), 'bash', '/tmp/original')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(true)
    expect(facts!.facts.map(fact => fact.label)).toEqual(['Command', 'Workdir', 'Execution', 'Timeout', 'Sandbox scope'])
    expect(facts!.facts.find(fact => fact.label === 'Workdir')!.value).toBe(resolve('/tmp/effective', 'packages/host'))
    expect(facts!.summary).toContain('background job')
  })

  it('marks an incomplete bash operation when any displayed field is not the real value', () => {
    const events = [
      turn(),
      callEvent(2, 'bash', 'call-incomplete', JSON.stringify({
        command: 'echo hi',
        timeoutMs: 'soon',
        sandbox_permissions: '',
        extra: true,
      })),
      { seq: 3, type: 'working-directory/change', data: { cwd: '/tmp/later' } } as OperationEventView,
    ]
    const facts = resolveOperationFacts(events, ask('call-incomplete', 2, '1'), 'bash', '/tmp/cwd')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    expect(facts!.facts.map(fact => fact.label)).toEqual(['Command', 'Workdir'])
    // A non-string workdir is not a provable target; the fact never appears.
    const nonString = [turn(), callEvent(2, 'bash', 'call-incomplete', JSON.stringify({ command: 'echo hi', workdir: 3 }))]
    expect(resolveOperationFacts(nonString, ask('call-incomplete', 2, '1'), 'bash', '/tmp/cwd')).toBeNull()
  })

  it('fails closed when a bash workdir cannot be proven absolute', () => {
    const events = [turn(), callEvent(2, 'bash', 'call-bash', JSON.stringify({ command: 'echo hi' }))]
    expect(resolveOperationFacts(events, ask('call-bash', 2, '1'), 'bash', undefined)).toBeNull()
    const empty = [turn(), callEvent(2, 'bash', 'call-bash', JSON.stringify({ command: 'echo hi', workdir: '' }))]
    expect(resolveOperationFacts(empty, ask('call-bash', 2, '1'), 'bash', '/tmp/cwd')).toBeNull()
  })

  it('renders a complete run_code operation and refuses an empty program', () => {
    const events = [
      turn(),
      callEvent(2, 'run_code', 'call-code', JSON.stringify({
        code: 'return 1',
        description: 'fixture program',
        timeoutMs: 500,
        sandbox_permissions: 'workspace-write',
      })),
    ]
    const facts = resolveOperationFacts(events, ask('call-code', 2, '1'), 'run_code', '/tmp/cwd')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(true)
    expect(facts!.facts.map(fact => fact.label)).toEqual(['Program', 'Program label', 'Workdir', 'Timeout', 'Sandbox scope'])
    const refused = [turn(), callEvent(2, 'run_code', 'call-code', JSON.stringify({ code: '   ' }))]
    expect(resolveOperationFacts(refused, ask('call-code', 2, '1'), 'run_code', '/tmp/cwd')).toBeNull()
  })
})

describe('native operation facts: fail-closed inputs', () => {
  it('renders opaque generic arguments only as an incomplete redacted view', () => {
    const events = [turn(), callEvent(2, 'probe', 'call-generic', JSON.stringify('token=super-secret&value=1'))]
    const facts = resolveOperationFacts(events, ask('call-generic', 2, '1'), 'probe', '/tmp/cwd')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    expect(facts!.facts).toEqual([{ label: 'Operation', value: 'token=[redacted]' }])
  })

  it('refuses opaque bash, run_code and empty generic argument values', () => {
    for (const toolName of ['bash', 'run_code']) {
      const events = [turn(), callEvent(2, toolName, 'call-opaque', ['not', 'a', 'mapping'])]
      expect(resolveOperationFacts(events, ask('call-opaque', 2, '1'), toolName, '/tmp/cwd'), toolName).toBeNull()
    }
    const missing = [{ seq: 1, type: 'turn/start', data: {} } as OperationEventView, { seq: 2, type: 'tool/call', data: { name: 'probe', callId: 'call-missing' } } as OperationEventView]
    expect(resolveOperationFacts(missing, ask('call-missing', 2, '1'), 'probe', '/tmp/cwd')).toBeNull()
  })

  it('refuses a missing Call ID, an unp provable turn, multiple candidates and out-of-turn events', () => {
    const events = [
      turn(1),
      callEvent(2, 'probe', 'call-a', JSON.stringify({ value: 1 })),
      callEvent(3, 'probe', 'call-a', JSON.stringify({ value: 2 })),
      { seq: 99, type: 'tool/call', data: { name: 'probe', callId: 'call-a', arguments: '{}' } } as OperationEventView,
    ]
    expect(resolveOperationFacts(events, ask(null, 3, '1'), 'probe', '/tmp/cwd')).toBeNull()
    expect(resolveOperationFacts(events, ask('call-a', 3, 'not-a-turn'), 'probe', '/tmp/cwd')).toBeNull()
    expect(resolveOperationFacts(events, ask('call-a', 3, '1'), 'probe', '/tmp/cwd')).toBeNull()

    const afterAsk = [
      turn(1),
      turn(3),
      callEvent(4, 'probe', 'call-b', JSON.stringify({ value: 1 })),
    ]
    expect(resolveOperationFacts(afterAsk, ask('call-b', 2, null), 'probe', '/tmp/cwd')).toBeNull()
    // An event after the ask closes the scan; the later call is never a candidate.
    const onlyAfter = [turn(1), callEvent(3, 'probe', 'call-b', JSON.stringify({ value: 1 }))]
    expect(resolveOperationFacts(onlyAfter, ask('call-b', 2, null), 'probe', '/tmp/cwd')).toBeNull()

    const noTurn = [
      { seq: 1, type: 'tool/call', data: { name: 'probe', callId: 'call-c', arguments: '{}' } } as OperationEventView,
    ]
    expect(resolveOperationFacts(noTurn, ask('call-c', 1, null), 'probe', '/tmp/cwd')).toBeNull()
  })

  it('refuses an empty opaque argument value and an unresolvable run_code workdir', () => {
    const emptyString = [turn(), callEvent(2, 'probe', 'call-empty-string', JSON.stringify(''))]
    expect(resolveOperationFacts(emptyString, ask('call-empty-string', 2, '1'), 'probe', '/tmp/cwd')).toBeNull()

    const noCwd = [turn(), callEvent(2, 'run_code', 'call-no-cwd', JSON.stringify({ code: 'return 1' }))]
    expect(resolveOperationFacts(noCwd, ask('call-no-cwd', 2, '1'), 'run_code', undefined)).toBeNull()

    const unknownAndInvalid = [turn(), callEvent(2, 'run_code', 'call-invalid', JSON.stringify({
      code: 'return 1', extra: true, timeoutMs: 'later', sandbox_permissions: '',
    }))]
    const facts = resolveOperationFacts(unknownAndInvalid, ask('call-invalid', 2, '1'), 'run_code', '/tmp/cwd')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    expect(facts!.facts.map(fact => fact.label)).toEqual(['Program', 'Workdir'])
  })

  it('refuses null JSON, unserializable JSON and a display that exceeds the card budget', () => {
    const nullJson = [turn(), callEvent(2, 'probe', 'call-null', 'null')]
    expect(resolveOperationFacts(nullJson, ask('call-null', 2, '1'), 'probe', '/tmp/cwd')).toBeNull()

    const unserializable = [turn(), callEvent(2, 'probe', 'call-unserializable', { toJSON: () => undefined })]
    expect(resolveOperationFacts(unserializable, ask('call-unserializable', 2, '1'), 'probe', '/tmp/cwd')).toBeNull()

    const oversized = [turn(), callEvent(2, 'bash', 'call-big', JSON.stringify({ command: '\u0000'.repeat(400) }))]
    const facts = resolveOperationFacts(oversized, ask('call-big', 2, '1'), 'bash', '/tmp/cwd')
    expect(facts).not.toBeNull()
    expect(facts!.summary).toBe('Operation: display limit exceeded; approval unavailable')
    expect(facts!.complete).toBe(false)
  })

  it('attributes the pre-ask working directory and passive turn boundary', () => {
    const events = [
      { seq: 1, type: 'working-directory/change', data: { cwd: '/tmp/first' } } as OperationEventView,
      turn(2),
      { seq: 3, type: 'working-directory/change', data: { cwd: '/tmp/second' } } as OperationEventView,
      callEvent(4, 'bash', 'call-passive', JSON.stringify({ command: 'ls' })),
    ]
    const facts = resolveOperationFacts(events, ask('call-passive', 4, null), 'bash', '/tmp/header')
    expect(facts).not.toBeNull()
    expect(facts!.facts.find(fact => fact.label === 'Workdir')!.value).toBe('/tmp/second')
  })
})
