/**
 * Model-argument readers, the `/fusion` command definition and the projection
 * Definition folds.
 *
 * The argument readers are the JSON boundary between model text and the
 * contract, so every refusal is asserted by its stable {@link FusionModeError}
 * code. The command handler is asserted at the dispatch boundary: it must map
 * the service outcome to the native result shape, never let a thrown error
 * escape, and never print a secret-shaped token.
 *
 * @module tests/unit/m8e-host-tool-args
 */

import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  asToolJson,
  optionalNumber,
  optionalRefs,
  optionalString,
  optionalStringList,
  repairSubmissionOf,
  requiredString,
  requiredStringList,
  requireAgent,
  toCriterionResult,
} from '../../packages/host/src/tool-args.ts'
import { CONTROL_ACTIONS, controlCommandDefinitions, parseControlInput } from '../../packages/host/src/control-commands.ts'
import { emptyProjection, fusionProjectionDefinition, fusionProjectionSchema, parseProjectionView } from '../../packages/host/src/projection.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'

/** Stable code of the refusal `call` raised. */
function codeOf(call: () => unknown): string {
  try {
    call()
  } catch (error) {
    if (error instanceof FusionModeError) return error.code
    throw error
  }
  throw new Error('expected a FusionModeError refusal')
}

describe('trusted caller extraction', () => {
  it('refuses a tool call without a trusted calling agent', () => {
    const agent = { session: { id: 'agent-1' } } as unknown as Agent
    expect(requireAgent({ agent } as never)).toBe(agent)
    expect(codeOf(() => requireAgent({} as never))).toBe('NATIVE_UNAVAILABLE')
  })
})

describe('string arguments', () => {
  it('accepts only non-empty strings and keeps the original bytes', () => {
    expect(requiredString(' value ', 'field')).toBe(' value ')
    expect(optionalString(undefined, 'field')).toBeUndefined()
    expect(optionalString('x', 'field')).toBe('x')
    expect(codeOf(() => requiredString('', 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => requiredString(3, 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalString('   ', 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalString(3, 'field'))).toBe('INVALID_ARGUMENT')
  })

  it('accepts only lists of non-empty strings and refuses an empty required list', () => {
    expect(optionalStringList(undefined, 'field')).toBeUndefined()
    expect(optionalStringList(['a', 'b'], 'field')).toEqual(['a', 'b'])
    expect(requiredStringList(['ref'], 'field')).toEqual(['ref'])
    expect(optionalRefs(['comm_one'])).toEqual(['comm_one'])
    expect(optionalRefs(undefined)).toBeUndefined()
    expect(codeOf(() => optionalStringList('a', 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalStringList(['a', ''], 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalStringList([3], 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => requiredStringList(undefined, 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => requiredStringList([], 'field'))).toBe('INVALID_ARGUMENT')
  })
})

describe('number arguments', () => {
  it('accepts finite numbers only', () => {
    expect(optionalNumber(undefined, 'field')).toBeUndefined()
    expect(optionalNumber(0, 'field')).toBe(0)
    expect(optionalNumber(-1.5, 'field')).toBe(-1.5)
    expect(codeOf(() => optionalNumber('1', 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalNumber(Number.NaN, 'field'))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => optionalNumber(Number.POSITIVE_INFINITY, 'field'))).toBe('INVALID_ARGUMENT')
  })
})

describe('contract projections', () => {
  it('deep-copies a domain value onto the tool-output contract', () => {
    const source = { nested: { value: 1 }, list: [1, 2] }
    const projected = asToolJson(source)
    expect(projected).toEqual(source)
    expect(projected).not.toBe(source)
  })

  it('narrows one criterion result, keeping only the facts that were sent', () => {
    expect(toCriterionResult({ criterionId: 'criterion-1', result: 'pass' })).toEqual({ criterionId: 'criterion-1', result: 'pass' })
    expect(toCriterionResult({
      criterionId: 'criterion-2',
      result: 'fail',
      evidenceRefs: ['ev_one'],
      explanation: 'the test failed',
    })).toEqual({
      criterionId: 'criterion-2',
      result: 'fail',
      evidenceRefs: ['ev_one'],
      explanation: 'the test failed',
    })
    expect(codeOf(() => toCriterionResult({ criterionId: ' ', result: 'pass' }))).toBe('INVALID_ARGUMENT')
  })

  it('builds a repair supplement only when repair facts were sent', () => {
    expect(repairSubmissionOf({})).toBeUndefined()
    expect(repairSubmissionOf({ repairFacts: 'fixed the parser' })).toEqual({ facts: 'fixed the parser' })
    expect(repairSubmissionOf({
      repairFacts: 'fixed the parser',
      repairEvidenceRefs: ['ev_one'],
      repairBaseContinuationRef: 'continuation-1',
    })).toEqual({
      facts: 'fixed the parser',
      evidenceRefs: ['ev_one'],
      baseContinuationRef: 'continuation-1',
    })
    expect(codeOf(() => repairSubmissionOf({ repairFacts: 'x', repairEvidenceRefs: [''] }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(() => repairSubmissionOf({ repairFacts: 'x', repairBaseContinuationRef: '' }))).toBe('INVALID_ARGUMENT')
  })
})

describe('the /fusion control command', () => {
  it('parses only whitespace-separated tokens and lowercases the action', () => {
    expect(parseControlInput('')).toEqual({ action: '', args: [] })
    expect(parseControlInput('   ')).toEqual({ action: '', args: [] })
    expect(parseControlInput('  Status  ')).toEqual({ action: 'status', args: [] })
    expect(parseControlInput('route sidekick mock model')).toEqual({ action: 'route', args: ['sidekick', 'mock', 'model'] })
  })

  it('maps the service outcome onto the native command result, never throwing', async () => {
    const [definition] = controlCommandDefinitions({
      runControlCommand: async (agent, input) => {
        expect(agent).toEqual({ session: { id: 'agent-command' } })
        if (input.action === 'stop') return { ok: true, text: 'stopped' }
        if (input.action === 'pause') return { ok: false, text: 'pause refused' }
        throw new Error('provider failed with sk-abcdefghijklmnop')
      },
    })
    const handler = definition!.handler
    const invocation = (rawInput: string) => ({ rawInput, agent: { session: { id: 'agent-command' } }, commandId: 'command-1' }) as never
    expect(await handler(invocation(''))).toEqual({ kind: 'error', text: expect.stringContaining('usage: /fusion status') })
    expect(await handler(invocation('bogus'))).toEqual({ kind: 'error', text: expect.stringContaining('usage: /fusion status') })
    expect(await handler(invocation('stop now'))).toEqual({ kind: 'success', text: 'stopped' })
    expect(await handler(invocation('pause'))).toEqual({ kind: 'error', text: 'pause refused' })
    const failed = await handler(invocation('resume'))
    expect(failed.kind).toBe('error')
    expect(failed.text).toContain('fusion control failed: provider failed with')
    expect(failed.text).toContain('[redacted]')
    expect(failed.text).not.toContain('sk-abcdefghijklmnop')
    // A non-Error rejection is still rendered as a line, never rethrown.
    const [stringThrowing] = controlCommandDefinitions({
      // Test-only: the handler must render a non-Error rejection too.
      // oxlint-disable-next-line no-throw-literal
      runControlCommand: async () => { throw 'plain refusal token=abcdefgh' },
    })
    const plain = await stringThrowing!.handler(invocation('status'))
    expect(plain.kind).toBe('error')
    expect(plain.text).toContain('[redacted]')
    expect(plain.text).not.toContain('abcdefgh')
  })

  it('declares every accepted action exactly once', () => {
    expect(new Set(CONTROL_ACTIONS).size).toBe(CONTROL_ACTIONS.length)
    expect(CONTROL_ACTIONS).toContain('cleanup-confirm')
  })
})

describe('the Fusion projection definition', () => {
  const view = emptyProjection({ id: 'lead-projection' } as never)

  it('initializes an absent projection for a non-Fusion Session', () => {
    expect(view.present).toBe(false)
    expect(view.leadSessionId).toBe('lead-projection')
    expect(view.schemaVersion).toBe(2)
    expect(view.stateVersion).toBe(0)
    expect(view.handoffs).toEqual([])
    expect(parseProjectionView(view)).toEqual(view)
    expect(parseProjectionView({})).toBeNull()
  })

  it('validates a persisted value through the shared wire parser', () => {
    expect(fusionProjectionSchema.safeParse(view).success).toBe(true)
    expect(fusionProjectionSchema.safeParse({ present: false }).success).toBe(false)
  })

  it('folds only strictly newer records of the same domain', () => {
    const definition = fusionProjectionDefinition
    const state = definition.init({ id: 'lead-projection' } as never)
    const unrelated = { type: 'turn/start', data: {} }
    expect(definition.apply(state, unrelated)).toBe(state)
    const newer = { ...view, present: true, projectionRevision: 1 } as FusionProjectionView
    expect(definition.apply(state, { type: 'plugin:fusion/projection', data: newer })).toEqual(newer)
    // A foreign or malformed record never replaces a valid state.
    expect(definition.apply(newer, { type: 'plugin:fusion/projection', data: { ...newer, leadSessionId: 'other' } })).toBe(newer)
    expect(definition.apply(newer, { type: 'plugin:fusion/projection', data: { bad: true } })).toBe(newer)
    // A regression of the revision, or a second frame at the same revision, is ignored.
    expect(definition.apply(newer, { type: 'plugin:fusion/projection', data: { ...newer, projectionRevision: 0, phase: 'idle' } })).toBe(newer)
    expect(definition.apply(newer, { type: 'plugin:fusion/projection', data: { ...newer, phase: 'paused' } })).toBe(newer)
    // A projection never regresses to "not a Fusion domain".
    expect(definition.apply(newer, { type: 'plugin:fusion/projection', data: { ...view, present: false, projectionRevision: 9 } })).toBe(newer)
    // The wire view is the folded state itself.
    expect(definition.wire.view(newer)).toBe(newer)
  })
})
