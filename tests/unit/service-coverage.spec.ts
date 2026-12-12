/**
 * Approval operation facts are rendered one line per fact.
 *
 * A native Windows path must stay readable, while control characters — and the
 * visible glyphs this renderer itself introduces — must be escaped so a rendered
 * fact can never counterfeit a second fact line. Only the operation-facts
 * resolver is exercised here; the rendering is applied at its public boundary.
 *
 * @module tests/unit/service-coverage
 */

import { describe, expect, it } from 'vitest'
import { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'

/** Resolve the operation facts of one bash call whose command is `command`. */
function bashFacts(command: string) {
  const events: OperationEventView[] = [
    { type: 'turn/start', seq: 1, data: {} },
    { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command }) } },
  ]
  return resolveOperationFacts(events, { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'bash', '/tmp/project')
}

describe('approval operation fact rendering', () => {
  it('makes control characters and introduced glyphs visible instead of breaking the line', () => {
    const command = 'echo a\nb\rc\td\u0001e\u007ff\u2028g\u202eh\u27e8i\u23cej\u240dk\u21e5l'
    const facts = bashFacts(command)
    expect(facts).not.toBeNull()
    const rendered = facts!.facts.find(fact => fact.label === 'Command')!.value
    expect(rendered).toBe(
      'echo a\u23ceb\u240dc\u21e5d\u27e8U+0001\u27e9e\u27e8U+007F\u27e9f\u27e8U+2028\u27e9g\u27e8U+202E\u27e9h\u27e8U+27E8\u27e9i\u27e8U+23CE\u27e9j\u27e8U+240D\u27e9k\u27e8U+21E5\u27e9l',
    )
    // Exactly the two facts (command and workdir) remain two summary lines.
    expect(facts!.summary.split('\n')).toHaveLength(2)
    expect(facts!.summary.split('\n')[0]).toBe('Command: ' + rendered)
  })

  it('keeps ordinary text, including native Windows separators, verbatim', () => {
    const facts = bashFacts('cd C:\\work && echo ok')
    expect(facts!.facts[0]!.label).toBe('Command')
    expect(facts!.facts[0]!.value).toBe('cd C:\\work && echo ok')
  })
})
