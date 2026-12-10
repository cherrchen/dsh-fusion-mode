/**
 * CMRR APR-01 informed-approval operation facts (E1).
 *
 * The approval surface must let the user verify the real target of the native
 * operation. Two identical command strings executed in two different working
 * directories are two different authorizations, and a PTC program escalation
 * authorizes a program the card has to show. These tests drive the same resolver
 * the Host uses before it holds a native approval callback.
 *
 * @module tests/unit/cmrr-approval-facts
 */

import { resolve as resolvePath } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'

/** One committed event of a fake Session. */
function event(seq: number, type: string, data: unknown): OperationEventView {
  return { seq, type, data }
}

/** Build the minimal turn with one bash call and its ask. */
function bashTurn(options: {
  readonly command: unknown
  readonly workdir?: unknown
  readonly cwdChange?: string
  readonly callId?: string
  readonly extra?: Record<string, unknown>
}): { readonly events: OperationEventView[]; readonly ask: { callId: string; seq: number; nativeTurn: string | null } } {
  const events: OperationEventView[] = [event(1, 'turn/start', {})]
  let seq = 2
  if (options.cwdChange !== undefined) {
    events.push(event(seq, 'working-directory/change', { cwd: options.cwdChange }))
    seq += 1
  }
  const callId = options.callId ?? 'call-bash'
  const args: Record<string, unknown> = { command: options.command, ...options.extra }
  if (options.workdir !== undefined) args.workdir = options.workdir
  events.push(event(seq, 'tool/call', { name: 'bash', callId, arguments: JSON.stringify(args) }))
  seq += 1
  const ask = { callId, seq, nativeTurn: '1' }
  events.push(event(seq, 'approval/asked', {}))
  return { events, ask }
}

/** The rendered facts of one resolution, by label. */
function factMap(summary: string): Map<string, string> {
  return new Map(summary.split('\n').map(line => {
    const index = line.indexOf(': ')
    return index === -1 ? [line, ''] : [line.slice(0, index), line.slice(index + 2)]
  }))
}

describe('CMRR APR-01 — the approval card shows the real operation target (E1)', () => {
  it('distinguishes the same command in two different working directories', () => {
    const first = bashTurn({ command: 'touch marker.txt' })
    const second = bashTurn({ command: 'touch marker.txt' })
    const a = resolveOperationFacts(first.events, first.ask, 'bash', '/tmp/workspace-a')
    const b = resolveOperationFacts(second.events, second.ask, 'bash', '/tmp/workspace-b')
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(factMap(a!.summary).get('Command')).toBe('touch marker.txt')
    expect(factMap(a!.summary).get('Workdir')).toBe('/tmp/workspace-a')
    expect(factMap(b!.summary).get('Workdir')).toBe('/tmp/workspace-b')
    // The user-visible facts differ even though the command text is identical.
    expect(a!.summary).not.toBe(b!.summary)
    // Both are fully shown and may be approved.
    expect(a!.complete).toBe(true)
    expect(b!.complete).toBe(true)
  })

  it('resolves a relative workdir against the effective directory, not the header', () => {
    const effective = process.platform === 'win32' ? 'C:\\tmp\\effective' : '/tmp/effective'
    const original = process.platform === 'win32' ? 'C:\\tmp\\original' : '/tmp/original'
    const turn = bashTurn({ command: 'touch marker.txt', workdir: 'sub/dir', cwdChange: effective })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', original)
    expect(facts).not.toBeNull()
    expect(factMap(facts!.summary).get('Workdir')).toBe(resolvePath(effective, 'sub/dir'))
    expect(facts!.complete).toBe(true)
  })

  it('keeps Windows path separators readable instead of doubling them', () => {
    const command = 'type C:\\tmp\\effective\\one.txt'
    const turn = bashTurn({ command })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/workspace-a')
    expect(factMap(facts!.summary).get('Command')).toBe(command)
    expect(facts!.summary).not.toContain('C:\\\\tmp')
  })

  it('does not let literal backslash-n or visible glyphs counterfeit control characters', () => {
    const command = 'printf "\\n ⏎"'
    const turn = bashTurn({ command })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/workspace-a')
    expect(factMap(facts!.summary).get('Command')).toBe(command.replace('⏎', '⟨U+23CE⟩'))
  })

  it('honours an absolute workdir unchanged', () => {
    const turn = bashTurn({ command: 'touch marker.txt', workdir: '/var/tmp/absolute' })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/original')
    expect(factMap(facts!.summary).get('Workdir')).toBe('/var/tmp/absolute')
    expect(facts!.complete).toBe(true)
  })

  it('fails closed when the session directory is unknown and the workdir is relative', () => {
    const turn = bashTurn({ command: 'touch marker.txt', workdir: 'relative/only' })
    expect(resolveOperationFacts(turn.events, turn.ask, 'bash', undefined)).toBeNull()
  })

  it('fails closed when bash carries no command', () => {
    const turn = bashTurn({ command: '' })
    expect(resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/workspace-a')).toBeNull()
  })

  it('shows the PTC program and its sandbox scope, never the model justification', () => {
    const code = 'const x = await tools.bash({ command: "rm -rf build" })\nreturn x'
    const callId = 'call-program'
    const events: OperationEventView[] = [
      event(1, 'turn/start', {}),
      event(2, 'tool/call', {
        name: 'run_code',
        callId,
        arguments: JSON.stringify({
          code,
          description: 'clean the build directory',
          sandbox_permissions: 'danger-full-access',
          justification: 'MODEL-JUSTIFICATION-MARKER',
        }),
      }),
      event(3, 'approval/asked', {}),
    ]
    const facts = resolveOperationFacts(events, { callId, seq: 3, nativeTurn: '1' }, 'run_code', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    const map = factMap(facts!.summary)
    // Newlines stay inside their own fact instead of splitting it.
    expect(map.get('Program')).toBe(code.replaceAll('\n', '⏎'))
    expect(map.get('Sandbox scope')).toMatch(/danger-full-access/)
    expect(map.get('Program label')).toBe('clean the build directory')
    // A PTC program escalates in the Session's effective working directory.
    expect(map.get('Workdir')).toBe('/tmp/workspace-a')
    // The model's own justification is not an operation fact.
    expect(facts!.summary).not.toContain('MODEL-JUSTIFICATION-MARKER')
    expect(facts!.complete).toBe(true)
  })

  it('bounds an over-long command while keeping both ends verifiable', () => {
    const head = 'HEAD-MARKER-' + 'a'.repeat(2000)
    const tail = 'b'.repeat(2000) + '-TAIL-MARKER'
    const turn = bashTurn({ command: head + tail })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    const command = factMap(facts!.summary).get('Command')!
    expect(command.length).toBeLessThanOrEqual(700)
    expect(command).toContain('HEAD-MARKER-')
    expect(command).toContain('-TAIL-MARKER')
    // A truncated display is never an approvable operation.
    expect(facts!.complete).toBe(false)
  })

  it('keeps the model reason out of the operation facts for a generic tool', () => {
    const callId = 'call-generic'
    const events: OperationEventView[] = [
      event(1, 'turn/start', {}),
      event(2, 'tool/call', { name: 'fixture_escalation_probe', callId, arguments: JSON.stringify({ justification: 'MODEL-REASON' }) }),
      event(3, 'approval/asked', {}),
    ]
    const facts = resolveOperationFacts(events, { callId, seq: 3, nativeTurn: '1' }, 'fixture_escalation_probe', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    expect(facts!.summary).not.toContain('MODEL-REASON')
    expect(factMap(facts!.summary).get('Tool')).toBe('fixture_escalation_probe')
    // Justification-only arguments render byte-exact, so the request stays approvable.
    expect(facts!.complete).toBe(true)
  })

  it('marks a truncated bash command deny-only while keeping both ends and a distinct fingerprint', () => {
    const head = 'HEAD-MARKER-' + 'h'.repeat(400)
    const tail = 't'.repeat(400) + '-TAIL-MARKER'
    const first = bashTurn({ command: head + 'middle-A-' + 'm'.repeat(400) + tail })
    const second = bashTurn({ command: head + 'middle-B-' + 'n'.repeat(400) + tail })
    const a = resolveOperationFacts(first.events, first.ask, 'bash', '/tmp/workspace-a')
    const b = resolveOperationFacts(second.events, second.ask, 'bash', '/tmp/workspace-a')
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a!.complete).toBe(false)
    expect(b!.complete).toBe(false)
    const commandA = factMap(a!.summary).get('Command')!
    expect(commandA.length).toBeLessThanOrEqual(700)
    expect(commandA).toContain('HEAD-MARKER-')
    expect(commandA).toContain('-TAIL-MARKER')
    // The hidden middle still distinguishes the real operations.
    expect(a!.canonical).not.toBe(b!.canonical)
  })

  it('marks a truncated PTC program deny-only', () => {
    const code = 'const head = 1\n' + 'x'.repeat(2000) + '\nreturn tail'
    const callId = 'call-long-program'
    const events: OperationEventView[] = [
      event(1, 'turn/start', {}),
      event(2, 'tool/call', { name: 'run_code', callId, arguments: JSON.stringify({ code, justification: 'why' }) }),
      event(3, 'approval/asked', {}),
    ]
    const facts = resolveOperationFacts(events, { callId, seq: 3, nativeTurn: '1' }, 'run_code', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    const program = factMap(facts!.summary).get('Program')!
    expect(program.length).toBeLessThanOrEqual(900)
    expect(program).toContain('const head = 1')
    expect(program).toContain('return tail')
  })

  it('marks a command deny-only when a credential had to be redacted from it', () => {
    const turn = bashTurn({ command: 'echo Bearer abcdefghijklmnop' })
    const facts = resolveOperationFacts(turn.events, turn.ask, 'bash', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    expect(facts!.summary).not.toContain('abcdefghijklmnop')
    expect(facts!.summary).toContain('[redacted]')
  })

  it('marks a bash request deny-only when an argument falls outside the known operation schema', () => {
    const unknownKey = bashTurn({ command: 'touch marker.txt', extra: { audit_tag: 'x' } })
    const facts = resolveOperationFacts(unknownKey.events, unknownKey.ask, 'bash', '/tmp/workspace-a')
    expect(facts).not.toBeNull()
    expect(facts!.complete).toBe(false)
    const wrongType = bashTurn({ command: 'touch marker.txt', extra: { run_in_background: 'yes' } })
    const wrong = resolveOperationFacts(wrongType.events, wrongType.ask, 'bash', '/tmp/workspace-a')
    expect(wrong).not.toBeNull()
    expect(wrong!.complete).toBe(false)
  })
})
