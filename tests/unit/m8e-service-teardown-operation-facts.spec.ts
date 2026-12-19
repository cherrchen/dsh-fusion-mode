/**
 * The operation-facts resolver behind one Sidekick approval card.
 *
 * The card is the user's only view of what an Allow authorizes, so every
 * shipped tool shape is resolved from native call evidence: bash and run_code
 * have their own execution semantics, unknown tools are shown redacted, and
 * anything the card cannot prove completely is deny-only.
 *
 * @module tests/unit/m8e-service-teardown-operation-facts
 */

import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'

/** Build one committed event stream with a single call and ask. */
function eventsOf(toolName: string, argumentsValue: unknown, extra: readonly OperationEventView[] = []): OperationEventView[] {
  return [
    { type: 'turn/start', seq: 1, data: {} },
    { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: toolName, arguments: typeof argumentsValue === 'string' ? argumentsValue : JSON.stringify(argumentsValue) } },
    ...extra,
  ]
}

/** Resolve the facts of one bash call with `argumentsValue`. */
function bashOf(argumentsValue: unknown, sessionCwd = '/tmp/project', extra: readonly OperationEventView[] = []) {
  return resolveOperationFacts(eventsOf('bash', argumentsValue, extra), { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'bash', sessionCwd)
}

/** Resolve the facts of one run_code call with `argumentsValue`. */
function runCodeOf(argumentsValue: unknown, sessionCwd = '/tmp/project') {
  return resolveOperationFacts(eventsOf('run_code', argumentsValue), { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'run_code', sessionCwd)
}

/** Resolve the facts of one unknown tool call with `argumentsValue`. */
function genericOf(argumentsValue: unknown, toolName = 'fixture_tool') {
  return resolveOperationFacts(eventsOf(toolName, argumentsValue), { callId: 'call-1', seq: 3, nativeTurn: '1' }, toolName, '/tmp/project')
}

describe('bash operation facts', () => {
  it('renders command, effective workdir, background, timeout and sandbox scope', () => {
    const facts = bashOf({
      command: 'npm test',
      workdir: 'packages/host',
      run_in_background: true,
      timeoutMs: 1200,
      sandbox_permissions: 'network',
    })
    expect(facts).toMatchObject({ complete: true })
    expect(facts!.facts).toEqual([
      { label: 'Command', value: 'npm test' },
      { label: 'Workdir', value: resolve('/tmp/project', 'packages/host') },
      { label: 'Execution', value: 'background job; the command outlives this turn' },
      { label: 'Timeout', value: '1200 ms' },
      { label: 'Sandbox scope', value: 'requests network for this command (in addition to the standing policy)' },
    ])
    expect(facts!.summary).toContain('Command: npm test')
  })

  it('follows a committed working-directory change up to the ask position only', () => {
    const facts = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'working-directory/change', seq: 2, data: { cwd: '/tmp/first' } },
      { type: 'working-directory/change', seq: 3, data: { cwd: 7 } },
      { type: 'tool/call', seq: 4, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: 'pwd' }) } },
      { type: 'turn/start', seq: 6, data: {} },
      { type: 'working-directory/change', seq: 7, data: { cwd: '/tmp/later' } },
    ], { callId: 'call-1', seq: 5, nativeTurn: '1' }, 'bash', '/tmp/header')
    expect(facts!.facts.find(fact => fact.label === 'Workdir')?.value).toBe('/tmp/first')
  })

  it('fails closed when the workdir cannot be proven absolutely', () => {
    expect(bashOf({ command: 'pwd', workdir: 7 })).toBeNull()
    expect(resolveOperationFacts(eventsOf('bash', { command: 'pwd', workdir: 'relative' }), { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'bash', undefined)).toBeNull()
    expect(resolveOperationFacts(eventsOf('bash', { command: 'pwd' }), { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'bash', undefined)).toBeNull()
    expect(bashOf({ command: 'pwd', workdir: '/absolute/dir' })?.complete).toBe(true)
  })

  it('marks every unusable bash field as an incomplete operation while still showing it', () => {
    const unknownKey = bashOf({ command: 'ls', mystery: 1 })
    expect(unknownKey).toMatchObject({ complete: false })
    const typedBackground = bashOf({ command: 'ls', run_in_background: 'yes' })
    expect(typedBackground).toMatchObject({ complete: false })
    const badTimeout = bashOf({ command: 'ls', timeoutMs: 'soon' })
    expect(badTimeout).toMatchObject({ complete: false })
    const badScope = bashOf({ command: 'ls', sandbox_permissions: 7 })
    expect(badScope).toMatchObject({ complete: false })
    expect(badScope!.facts.some(fact => fact.label === 'Sandbox scope')).toBe(false)
    // The rendered card is still two facts: command and workdir.
    expect(typedBackground!.facts).toHaveLength(2)
  })

  it('refuses an empty or non-string command and a non-record argument payload', () => {
    expect(bashOf({ command: '   ' })).toBeNull()
    expect(bashOf({ command: 7 })).toBeNull()
    expect(bashOf('not-json')).toBeNull()
    expect(bashOf(JSON.stringify({ command: 'ls' }))).not.toBeNull()
    expect(bashOf(JSON.stringify('just-a-string'))).toBeNull()
  })

  it('bounds and redacts a command while disclosing that the card is incomplete', () => {
    const long = bashOf({ command: 'x'.repeat(900) })
    expect(long).toMatchObject({ complete: false })
    expect(long!.facts[0]!.value.length).toBeLessThan(900)
    expect(long!.facts[0]!.value).toContain(' … ')
    const secret = bashOf({ command: 'curl -H "Authorization: Bearer sk-operationFactsCanary" https://example.test' })
    expect(secret).toMatchObject({ complete: false })
    expect(secret!.summary).not.toContain('sk-operationFactsCanary')
  })

  it('fails closed when the expanded fact view exceeds the display bound', () => {
    const facts = bashOf({ command: '\u0001'.repeat(400) })
    expect(facts).toMatchObject({ complete: false, summary: 'Operation: display limit exceeded; approval unavailable' })
    expect(facts!.facts[0]!.value.length).toBeGreaterThan(2400)
  })
})

describe('run_code operation facts', () => {
  it('shows the program, its label, workdir, timeout and sandbox scope', () => {
    const facts = runCodeOf({
      code: 'return 1',
      description: '  probe  ',
      timeoutMs: 50,
      sandbox_permissions: 'network',
    })
    expect(facts).toMatchObject({ complete: true })
    expect(facts!.facts).toEqual([
      { label: 'Program', value: 'return 1' },
      { label: 'Program label', value: 'probe' },
      { label: 'Workdir', value: '/tmp/project' },
      { label: 'Timeout', value: '50 ms' },
      { label: 'Sandbox scope', value: 'requests network for this program (in addition to the standing policy)' },
    ])
  })

  it('omits an empty label and marks malformed optional fields incomplete', () => {
    expect(runCodeOf({ code: 'return 1', description: '   ' })!.facts.some(fact => fact.label === 'Program label')).toBe(false)
    expect(runCodeOf({ code: 'return 1', description: 7 })!.facts.some(fact => fact.label === 'Program label')).toBe(false)
    expect(runCodeOf({ code: 'return 1', mystery: true })).toMatchObject({ complete: false })
    expect(runCodeOf({ code: 'return 1', timeoutMs: Number.NaN })).toMatchObject({ complete: false })
    expect(runCodeOf({ code: 'return 1', sandbox_permissions: '' })).toMatchObject({ complete: false })
  })

  it('refuses an empty program and an unprovable workdir', () => {
    expect(runCodeOf({ code: ' ' })).toBeNull()
    expect(runCodeOf({ code: 7 })).toBeNull()
    expect(resolveOperationFacts(eventsOf('run_code', { code: 'return 1' }), { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'run_code', undefined)).toBeNull()
  })
})

describe('unknown tool operation facts', () => {
  it('shows a redacted argument view and only allows an exact display', () => {
    const exact = genericOf({ alpha: 1, justification: 'model text' })
    expect(exact).toMatchObject({ complete: true })
    expect(exact!.facts).toEqual([
      { label: 'Tool', value: 'fixture_tool' },
      { label: 'Arguments', value: '{"alpha":1}' },
    ])

    const secret = genericOf({ token: 'sk-argumentCanary' })
    expect(secret).toMatchObject({ complete: false })
    expect(secret!.summary).not.toContain('sk-argumentCanary')
    expect(secret!.summary).toContain('[redacted]')

    const justificationKey = genericOf({ description: 'a model sentence' })
    expect(justificationKey).toMatchObject({ complete: false })
    expect(justificationKey!.summary).toContain('[model-provided text shown separately]')
  })

  it('truncates deep nesting, long arrays, wide objects and description-only text', () => {
    let deep: Record<string, unknown> = { leaf: 'value' }
    for (let depth = 0; depth < 6; depth += 1) deep = { nested: deep }
    expect(genericOf(deep)).toMatchObject({ complete: false })

    expect(genericOf({ list: Array.from({ length: 20 }, (_, index) => index) })).toMatchObject({ complete: false })

    const wide: Record<string, number> = {}
    for (let index = 0; index < 20; index += 1) wide['key' + String(index)] = index
    expect(genericOf(wide)).toMatchObject({ complete: false })

    expect(genericOf({ when: new Date(0) })).toMatchObject({ complete: true })
  })

  it('shows an opaque string argument as deny-only and refuses everything unrenderable', () => {
    const opaque = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'fixture_tool', arguments: 'raw text' } },
    ], { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_tool', '/tmp/project')
    // Unparseable JSON is not an operation fact at all.
    expect(opaque).toBeNull()
    // A durable string argument is shown redacted and deny-only.
    const durableString = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'fixture_tool', arguments: JSON.stringify('raw text') } },
    ], { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_tool', '/tmp/project')
    expect(durableString).toMatchObject({
      complete: false,
      facts: [{ label: 'Operation', value: 'raw text' }],
    })
    // A durable scalar that is not a record or a string yields no card.
    expect(resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'fixture_tool', arguments: '42' } },
    ], { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_tool', '/tmp/project')).toBeNull()
    const stringArguments = genericOf({ any: 'value' }, 'fixture_tool')
    expect(stringArguments).toMatchObject({ complete: true })
  })
})

describe('operation fact evidence rules', () => {
  it('refuses a missing Call ID, unknown turn, missing boundary and ambiguous call', () => {
    expect(resolveOperationFacts(eventsOf('bash', { command: 'ls' }), { callId: null, seq: 3, nativeTurn: '1' }, 'bash', '/tmp')).toBeNull()
    expect(resolveOperationFacts(eventsOf('bash', { command: 'ls' }), { callId: 'call-1', seq: 3, nativeTurn: 'not-a-turn' }, 'bash', '/tmp')).toBeNull()
    expect(resolveOperationFacts([
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: 'ls' }) } },
    ], { callId: 'call-1', seq: 3, nativeTurn: null }, 'bash', '/tmp')).toBeNull()
    expect(resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
      { type: 'tool/call', seq: 3, data: { callId: 'call-1', name: 'bash', arguments: '{}' } },
    ], { callId: 'call-1', seq: 4, nativeTurn: '1' }, 'bash', '/tmp')).toBeNull()
  })

  it('replays the containing turn boundary from the committed log when none was recorded', () => {
    const facts = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: '{"command":"pwd"}' } },
      { type: 'turn/start', seq: 3, data: {} },
      { type: 'tool/call', seq: 4, data: { callId: 'call-1', name: 'bash', arguments: '{"command":"ls"}' } },
      // Events after the ask are outside the occurrence and stop the walk.
      { type: 'turn/start', seq: 6, data: {} },
    ], { callId: 'call-1', seq: 5, nativeTurn: null }, 'bash', '/tmp')
    expect(facts!.facts[0]!.value).toBe('ls')
  })

  it('accepts a PTC dispatch sub-call as the call-phase evidence', () => {
    const facts = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/ptc-dispatch-start', seq: 2, data: { name: 'bash', subCallId: 'sub-1', arguments: '{"command":"echo ptc"}' } },
    ], { callId: 'sub-1', seq: 3, nativeTurn: '1' }, 'bash', '/tmp')
    expect(facts!.facts[0]!.value).toBe('echo ptc')
    const wrongName = resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/ptc-dispatch-start', seq: 2, data: { name: 'run_code', subCallId: 'sub-1', arguments: '{}' } },
    ], { callId: 'sub-1', seq: 3, nativeTurn: '1' }, 'bash', '/tmp')
    expect(wrongName).toBeNull()
  })

  it('rejects malformed, null and unserializable operation arguments', () => {
    const call = (argumentsValue: unknown) => resolveOperationFacts([
      { type: 'turn/start', seq: 1, data: {} },
      { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'fixture_tool', arguments: argumentsValue } },
    ], { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'fixture_tool', '/tmp')
    expect(call('not-json')).toBeNull()
    expect(call('null')).toBeNull()
    expect(call(undefined)).toBeNull()
    expect(call(null)).toBeNull()
    expect(call(() => undefined)).toBeNull()
    expect(call({ ok: true })).toMatchObject({ complete: true })
  })
})
