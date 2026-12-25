import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { utf8ByteLength } from '@dsh-fusion-preset/contracts'
import { classifyToolCall, deriveEvidenceId, normalizeEvidenceEvent } from '../../packages/host/src/evidence/index.ts'
import type { EvidenceOccurrence } from '../../packages/host/src/evidence/index.ts'

const SESSION = 'session-a'
const BUDGET = 64 * 1024
const TRUNCATION_MARKER = '[truncated]'

interface EventInput {
  type: string
  seq: number
  data: unknown
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

function normalize(event: EventInput, budgetBytes: number = BUDGET): ReturnType<typeof normalizeEvidenceEvent> {
  return normalizeEvidenceEvent({ sessionId: SESSION, event }, budgetBytes)
}

function normalizedOrThrow(
  event: EventInput,
  budgetBytes: number = BUDGET,
): { phase: 'call' | 'result'; occurrence: EvidenceOccurrence } {
  const normalized = normalize(event, budgetBytes)
  if (normalized === null) throw new Error(`expected ${event.type} at seq ${event.seq} to normalize`)
  return normalized
}

function occurrenceOf(event: EventInput, budgetBytes: number = BUDGET): EvidenceOccurrence {
  return normalizedOrThrow(event, budgetBytes).occurrence
}

const toolCall = (data: Record<string, unknown>, seq = 7): EventInput => ({ type: 'tool/call', seq, data })
const toolResult = (data: Record<string, unknown>, seq = 8): EventInput => ({ type: 'tool/result', seq, data })
const ptcStart = (data: Record<string, unknown>, seq = 20): EventInput => ({ type: 'tool/ptc-dispatch-start', seq, data })
const ptcSettle = (data: Record<string, unknown>, seq = 21): EventInput => ({ type: 'tool/ptc-dispatch', seq, data })

const ptcIdentity = {
  rootCallId: 'call-root',
  parentCallId: 'call-root',
  subCallId: 'call-root:ptc:1',
}

function plainResultMessage(content: unknown, isError?: boolean): Record<string, unknown> {
  return {
    id: 'message-1',
    role: 'tool',
    content,
    source: { kind: 'tool', callId: 'call-1' },
    toolCallId: 'call-1',
    ...(isError === undefined ? {} : { isError }),
  }
}

const textContent = (text: string): readonly Record<string, string>[] => [{ type: 'text', text }]

describe('classifyToolCall', () => {
  it('classifies the collab_ surface as control and every other tool as work', () => {
    expect(classifyToolCall('collab_communicate')).toBe('control')
    expect(classifyToolCall('collab_handoff')).toBe('control')
    expect(classifyToolCall('collab_')).toBe('control')
    expect(classifyToolCall('run_code')).toBe('work')
    expect(classifyToolCall('bash')).toBe('work')
    expect(classifyToolCall('read_file')).toBe('work')
    expect(classifyToolCall('')).toBe('work')
    expect(classifyToolCall('collab')).toBe('work')
    expect(classifyToolCall('COLLAB_handoff')).toBe('work')
  })
})

describe('deriveEvidenceId', () => {
  it('derives a stable identity from the real call occurrence tuple', () => {
    const id = deriveEvidenceId('lead-a', 'session-a', 'call-1', 7)
    expect(id).toMatch(/^ev_[0-9a-f]{32}$/)
    expect(id).toBe(deriveEvidenceId('lead-a', 'session-a', 'call-1', 7))
    const material = ['lead-a', 'session-a', 'call-1', '7'].join('\u0000')
    expect(id).toBe('ev_' + sha256(material).slice(0, 32))
  })

  it('separates occurrences by lead scope, native session, call id and sequence', () => {
    const ids = [
      deriveEvidenceId('lead-a', 'session-a', 'call-1', 7),
      deriveEvidenceId('lead-b', 'session-a', 'call-1', 7),
      deriveEvidenceId('lead-a', 'session-b', 'call-1', 7),
      deriveEvidenceId('lead-a', 'session-a', 'call-2', 7),
      deriveEvidenceId('lead-a', 'session-a', 'call-1', 8),
    ]
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('normalizing outer tool calls', () => {
  const argumentsText = '{"command":"pnpm test"}'

  it('normalizes a plain call as pending work evidence', () => {
    const normalized = normalizedOrThrow(
      toolCall({ turn: 1, step: 2, callId: 'call-1', name: 'bash', arguments: argumentsText }),
    )
    expect(normalized.phase).toBe('call')
    expect(normalized.occurrence).toMatchObject({
      nativeSessionId: 'session-a',
      nativeCallId: 'call-1',
      rootCallId: null,
      parentCallId: null,
      subCallId: null,
      callEventSeq: 7,
      resultEventSeq: null,
      occurrenceSeq: 7,
      toolName: 'bash',
      category: 'work',
      argumentsJson: argumentsText,
      resultJson: null,
      errorText: null,
      resultStatus: 'pending',
      completeness: 'full',
      bytes: utf8ByteLength(argumentsText),
      preview: '{"command":"pnpm test"}',
    })
    expect(normalized.occurrence.contentHash).toBe(
      sha256(JSON.stringify({ argumentsJson: argumentsText, resultJson: null })),
    )
  })

  it('normalizes the outer run_code call as an ordinary work call', () => {
    const codeArguments = '{"code":"return 1"}'
    const occurrence = occurrenceOf(toolCall({ callId: 'call-root', name: 'run_code', arguments: codeArguments }))
    expect(occurrence.toolName).toBe('run_code')
    expect(occurrence.category).toBe('work')
    expect(occurrence.argumentsJson).toBe(codeArguments)
    expect(occurrence.resultStatus).toBe('pending')
  })

  it('normalizes a successful plain result as result-phase evidence', () => {
    const content = textContent('ok')
    const normalized = normalizedOrThrow(toolResult({ turn: 1, step: 2, message: plainResultMessage(content) }))
    expect(normalized.phase).toBe('result')
    const resultJson = JSON.stringify(content)
    expect(normalized.occurrence).toMatchObject({
      nativeSessionId: 'session-a',
      nativeCallId: 'call-1',
      rootCallId: null,
      parentCallId: null,
      subCallId: null,
      callEventSeq: null,
      resultEventSeq: 8,
      occurrenceSeq: 8,
      argumentsJson: null,
      resultJson,
      errorText: null,
      resultStatus: 'success',
      completeness: 'full',
      bytes: utf8ByteLength(resultJson),
      preview: '',
    })
    expect(normalized.occurrence.contentHash).toBe(
      sha256(JSON.stringify({ argumentsJson: null, resultJson })),
    )
  })

  it('leaves the tool name to the paired call when a plain result carries none', () => {
    const occurrence = occurrenceOf(toolResult({ message: plainResultMessage(textContent('ok')) }))
    expect(occurrence.toolName).toBe('')
    expect(occurrence.category).toBe('work')
  })

  it('records a failure from isError or from a structured error identity', () => {
    const flagged = occurrenceOf(
      toolResult({
        message: plainResultMessage(textContent('Error: denied'), true),
        error: { name: 'ToolCallError', code: 'APPROVAL_REJECTED', reason: 'the user rejected tool' },
      }),
    )
    expect(flagged.resultStatus).toBe('failure')
    expect(flagged.errorText).toBe('the user rejected tool')

    const errorOnly = occurrenceOf(
      toolResult({
        message: plainResultMessage(textContent('Error: denied')),
        error: { name: 'ToolCallError', code: 'APPROVAL_REJECTED' },
      }),
    )
    expect(errorOnly.resultStatus).toBe('failure')
    expect(errorOnly.errorText).toBe('APPROVAL_REJECTED')
  })

  it('retains empty arguments as a present payload', () => {
    const occurrence = occurrenceOf(toolCall({ callId: 'call-1', name: 'bash', arguments: '' }))
    expect(occurrence.argumentsJson).toBe('')
    expect(occurrence.completeness).toBe('full')
    expect(occurrence.bytes).toBe(0)
    expect(occurrence.preview).toBe('')
    expect(occurrence.contentHash).toBe(sha256(JSON.stringify({ argumentsJson: '', resultJson: null })))
  })

  it('renders the first 200 characters of the arguments on one line', () => {
    const multiline = '{\n  "command": "ls",\n  "cwd": "/tmp"\n}'
    expect(occurrenceOf(toolCall({ callId: 'call-1', name: 'bash', arguments: multiline })).preview).toBe(
      '{ "command": "ls", "cwd": "/tmp" }',
    )
    const longArguments = JSON.stringify({ text: 'x'.repeat(400) })
    const preview = occurrenceOf(toolCall({ callId: 'call-1', name: 'bash', arguments: longArguments })).preview
    expect(longArguments.startsWith(preview)).toBe(true)
    expect(Array.from(preview)).toHaveLength(200)
  })
})

describe('normalizing nested PTC calls', () => {
  it('normalizes a dispatch start with the root, parent and sub call identity', () => {
    const argumentsValue = { content: 'CANARY', meta: { tags: ['a', 1] } }
    const normalized = normalizedOrThrow(
      ptcStart({ ...ptcIdentity, name: 'collab_communicate', arguments: argumentsValue }),
    )
    expect(normalized.phase).toBe('call')
    const argumentsJson = JSON.stringify(argumentsValue)
    expect(normalized.occurrence).toMatchObject({
      nativeSessionId: 'session-a',
      nativeCallId: 'call-root:ptc:1',
      rootCallId: 'call-root',
      parentCallId: 'call-root',
      subCallId: 'call-root:ptc:1',
      callEventSeq: 20,
      resultEventSeq: null,
      occurrenceSeq: 20,
      toolName: 'collab_communicate',
      category: 'control',
      argumentsJson,
      resultJson: null,
      errorText: null,
      resultStatus: 'pending',
      completeness: 'full',
      bytes: utf8ByteLength(argumentsJson),
      preview: argumentsJson,
    })
  })

  it('normalizes a successful settle with its arguments and result', () => {
    const argumentsValue = { path: '/tmp/note.txt' }
    const content = textContent('note body')
    const normalized = normalizedOrThrow(
      ptcSettle({ ...ptcIdentity, name: 'read_file', arguments: argumentsValue, isError: false, content }),
    )
    expect(normalized.phase).toBe('result')
    const argumentsJson = JSON.stringify(argumentsValue)
    const resultJson = JSON.stringify(content)
    expect(normalized.occurrence).toMatchObject({
      nativeSessionId: 'session-a',
      nativeCallId: 'call-root:ptc:1',
      rootCallId: 'call-root',
      parentCallId: 'call-root',
      subCallId: 'call-root:ptc:1',
      callEventSeq: null,
      resultEventSeq: 21,
      occurrenceSeq: 21,
      toolName: 'read_file',
      category: 'work',
      argumentsJson,
      resultJson,
      errorText: null,
      resultStatus: 'success',
      completeness: 'full',
      bytes: utf8ByteLength(argumentsJson) + utf8ByteLength(resultJson),
      preview: argumentsJson,
    })
  })

  it('records an inner failure with its structured reason', () => {
    const occurrence = occurrenceOf(
      ptcSettle({
        ...ptcIdentity,
        name: 'fixture_fail',
        arguments: {},
        isError: true,
        content: textContent('Error: denied'),
        error: { name: 'ToolCallError', code: 'APPROVAL_REJECTED', reason: 'the user rejected tool' },
      }),
    )
    expect(occurrence.resultStatus).toBe('failure')
    expect(occurrence.errorText).toBe('the user rejected tool')
  })

  it('classifies an aborted or cancelled dispatch as cancelled instead of failed', () => {
    const aborted = occurrenceOf(
      ptcSettle({
        ...ptcIdentity,
        name: 'bash',
        arguments: {},
        isError: true,
        content: textContent('Error: tool call aborted'),
        error: { name: 'AbortError', code: 'ABORTED' },
      }),
    )
    expect(aborted.resultStatus).toBe('cancelled')
    expect(aborted.errorText).toBe('ABORTED')

    const cancelledByReason = occurrenceOf(
      ptcSettle({
        ...ptcIdentity,
        name: 'bash',
        arguments: {},
        isError: true,
        content: [],
        error: { name: 'ToolCallError', code: 'E_TURN_CANCELLED', reason: 'the turn was cancelled by the user' },
      }),
    )
    expect(cancelledByReason.resultStatus).toBe('cancelled')
    expect(cancelledByReason.errorText).toBe('the turn was cancelled by the user')
  })

  it('classifies a collab settle as control from the name the settle carries', () => {
    const occurrence = occurrenceOf(
      ptcSettle({ ...ptcIdentity, name: 'collab_handoff', arguments: {}, isError: false, content: [] }),
    )
    expect(occurrence.toolName).toBe('collab_handoff')
    expect(occurrence.category).toBe('control')
  })

  it('marks a settle without a result payload as unavailable', () => {
    const withArguments = occurrenceOf(
      ptcSettle({ ...ptcIdentity, name: 'read_file', arguments: { path: '/tmp/x' }, isError: false }),
    )
    expect(withArguments.completeness).toBe('unavailable')
    expect(withArguments.resultStatus).toBe('success')
    expect(withArguments.resultJson).toBeNull()
    expect(withArguments.bytes).toBe(utf8ByteLength(JSON.stringify({ path: '/tmp/x' })))

    const empty = occurrenceOf(ptcSettle({ ...ptcIdentity, name: 'read_file', isError: false }))
    expect(empty.completeness).toBe('unavailable')
    expect(empty.argumentsJson).toBeNull()
    expect(empty.resultJson).toBeNull()
    expect(empty.contentHash).toBeNull()
    expect(empty.bytes).toBe(0)
    expect(empty.preview).toBe('')
  })
})

describe('normalizing under a byte budget', () => {
  it('retains a payload that fits exactly and reports full completeness', () => {
    const argumentsText = JSON.stringify({ query: 'a'.repeat(40) })
    const occurrence = occurrenceOf(
      toolCall({ callId: 'call-1', name: 'grep', arguments: argumentsText }),
      utf8ByteLength(argumentsText),
    )
    expect(occurrence.completeness).toBe('full')
    expect(occurrence.argumentsJson).toBe(argumentsText)
    expect(occurrence.bytes).toBe(utf8ByteLength(argumentsText))
  })

  it('truncates oversized arguments on a UTF-8 boundary with a trailing marker', () => {
    const argumentsText = JSON.stringify({ text: '中'.repeat(300) })
    const budget = 128
    const occurrence = occurrenceOf(toolCall({ callId: 'call-1', name: 'grep', arguments: argumentsText }), budget)
    expect(occurrence.completeness).toBe('truncated')
    const retained = occurrence.argumentsJson
    expect(retained).not.toBeNull()
    if (retained === null) throw new Error('expected retained arguments')
    expect(retained.endsWith(TRUNCATION_MARKER)).toBe(true)
    expect(retained.length).toBeLessThan(argumentsText.length)
    const head = retained.slice(0, retained.length - TRUNCATION_MARKER.length)
    expect(argumentsText.startsWith(head)).toBe(true)
    expect(utf8ByteLength(retained)).toBeLessThanOrEqual(budget)
    expect(occurrence.bytes).toBe(utf8ByteLength(retained))
    expect(Array.from(occurrence.preview)).toHaveLength(200)
  })

  it('never splits a surrogate pair when it truncates', () => {
    const argumentsText = JSON.stringify({ text: '😀'.repeat(200) })
    const occurrence = occurrenceOf(toolCall({ callId: 'call-1', name: 'grep', arguments: argumentsText }), 64)
    expect(occurrence.completeness).toBe('truncated')
    const retained = occurrence.argumentsJson ?? ''
    expect(utf8ByteLength(retained)).toBeLessThanOrEqual(64)
    expect(Buffer.from(retained, 'utf8').toString('utf8')).toBe(retained)
  })

  it('spends a result occurrence budget on the result before the arguments', () => {
    const content = textContent('r'.repeat(100))
    const resultJson = JSON.stringify(content)
    const argumentsValue = { target: 'a'.repeat(60) }
    const budget = utf8ByteLength(resultJson) + 32
    const occurrence = occurrenceOf(
      ptcSettle({ ...ptcIdentity, name: 'read_file', arguments: argumentsValue, isError: false, content }),
      budget,
    )
    expect(occurrence.completeness).toBe('truncated')
    expect(occurrence.resultJson).toBe(resultJson)
    expect(occurrence.bytes).toBe(utf8ByteLength(resultJson) + 32)
    const retainedArguments = occurrence.argumentsJson ?? ''
    expect(retainedArguments.endsWith(TRUNCATION_MARKER)).toBe(true)
    expect(utf8ByteLength(retainedArguments)).toBe(32)
    expect(occurrence.preview).toBe(JSON.stringify(argumentsValue))
  })
})

describe('evidence content hash', () => {
  it('hashes the retained copy rather than the original payload', () => {
    const argumentsText = JSON.stringify({ text: 'x'.repeat(200) })
    const occurrence = occurrenceOf(toolCall({ callId: 'call-1', name: 'bash', arguments: argumentsText }), 64)
    expect(occurrence.completeness).toBe('truncated')
    expect(occurrence.contentHash).toBe(
      sha256(JSON.stringify({ argumentsJson: occurrence.argumentsJson, resultJson: null })),
    )
    expect(occurrence.contentHash).not.toBe(
      sha256(JSON.stringify({ argumentsJson: argumentsText, resultJson: null })),
    )
  })
})

describe('malformed and unknown input', () => {
  it('ignores event types it does not normalize', () => {
    expect(normalize({ type: 'user/message', seq: 1, data: {} })).toBeNull()
    expect(normalize({ type: 'assistant/message', seq: 2, data: {} })).toBeNull()
    expect(normalize({ type: 'tool/ptc-dispatch-unknown', seq: 3, data: {} })).toBeNull()
    expect(normalize({ type: '', seq: 4, data: {} })).toBeNull()
  })

  it('rejects an event whose sequence cannot identify an occurrence', () => {
    const data = { callId: 'call-1', name: 'bash', arguments: '{}' }
    expect(normalize(toolCall(data, Number.NaN))).toBeNull()
    expect(normalize(toolCall(data, 1.5))).toBeNull()
    expect(normalize(toolCall(data, -1))).toBeNull()
  })

  it('rejects malformed outer call data', () => {
    expect(normalize({ type: 'tool/call', seq: 1, data: null })).toBeNull()
    expect(normalize({ type: 'tool/call', seq: 1, data: [] })).toBeNull()
    expect(normalize({ type: 'tool/call', seq: 1, data: 'text' })).toBeNull()
    expect(normalize(toolCall({}))).toBeNull()
    expect(normalize(toolCall({ callId: '', name: 'bash', arguments: '{}' }))).toBeNull()
    expect(normalize(toolCall({ callId: 'call-1', name: 'bash' }))).toBeNull()
    expect(normalize(toolCall({ callId: 'call-1', name: 'bash', arguments: { command: 'ls' } }))).toBeNull()
  })

  it('rejects malformed outer result data', () => {
    expect(normalize({ type: 'tool/result', seq: 1, data: {} })).toBeNull()
    expect(normalize({ type: 'tool/result', seq: 1, data: { message: null } })).toBeNull()
    expect(normalize({ type: 'tool/result', seq: 1, data: { message: {} } })).toBeNull()
    expect(
      normalize({ type: 'tool/result', seq: 1, data: { message: { toolCallId: 'call-1', content: 'nope' } } }),
    ).toBeNull()
    expect(
      normalize({
        type: 'tool/result',
        seq: 1,
        data: { message: { toolCallId: 'call-1', content: [] }, error: 'boom' },
      }),
    ).toBeNull()
  })

  it('rejects malformed nested PTC dispatch data', () => {
    expect(normalize({ type: 'tool/ptc-dispatch-start', seq: 1, data: null })).toBeNull()
    expect(
      normalize({
        type: 'tool/ptc-dispatch-start',
        seq: 1,
        data: { rootCallId: 'call-root', parentCallId: 'call-root', name: 'bash', arguments: {} },
      }),
    ).toBeNull()
    expect(
      normalize({
        type: 'tool/ptc-dispatch-start',
        seq: 1,
        data: { rootCallId: 'call-root', parentCallId: 'call-root', subCallId: 's', arguments: {} },
      }),
    ).toBeNull()
    expect(normalize({ type: 'tool/ptc-dispatch', seq: 1, data: ptcIdentity })).toBeNull()
    expect(
      normalize({ type: 'tool/ptc-dispatch', seq: 1, data: { ...ptcIdentity, name: 'bash', isError: true, content: 'nope' } }),
    ).toBeNull()
    expect(
      normalize({ type: 'tool/ptc-dispatch', seq: 1, data: { ...ptcIdentity, name: 'bash', isError: true, error: 'boom' } }),
    ).toBeNull()
  })

  it('never throws on a payload that is not durable JSON', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    const cyclicArguments: EventInput = {
      type: 'tool/ptc-dispatch-start',
      seq: 2,
      data: { ...ptcIdentity, name: 'bash', arguments: cyclic },
    }
    const cyclicContent: EventInput = {
      type: 'tool/ptc-dispatch',
      seq: 3,
      data: { ...ptcIdentity, name: 'bash', isError: true, content: cyclic },
    }
    const cyclicReason: EventInput = {
      type: 'tool/ptc-dispatch',
      seq: 4,
      data: {
        ...ptcIdentity,
        name: 'bash',
        isError: true,
        content: [],
        error: { name: 'ToolCallError', code: 'E_FAILED', reason: cyclic },
      },
    }
    for (const event of [cyclicArguments, cyclicContent, cyclicReason]) {
      expect(() => normalize(event)).not.toThrow()
    }
    expect(normalize(cyclicArguments)).toBeNull()
    expect(normalize(cyclicContent)).toBeNull()
  })
})
