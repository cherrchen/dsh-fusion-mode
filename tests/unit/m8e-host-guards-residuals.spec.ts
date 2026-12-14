/**
 * Host support guards that the public tool and command transports cannot reach.
 *
 * The `defineTool` and command registries reject a malformed argument before a
 * handler body runs, so the last defensive arms of the tokenizer, the bounded
 * fallback state, the evidence indexes and the native-effect dispatcher only
 * execute for an input the transport would never forward. Each test drives the
 * real helper with that crafted input and asserts the fail-closed answer: a
 * missing token is the bare action, an exhausted or inconsistent bound evicts
 * nothing it cannot name, an ambiguous or absent index entry contributes no
 * occurrence, and an unsettled native attempt is classified by its provable
 * state instead of being retried.
 *
 * @module tests/unit/m8e-host-guards-residuals
 */

import { describe, expect, it } from 'vitest'
import {
  dispatchNativeEffect,
  type EffectDispatch,
  type NativeReceipt,
} from '../../packages/host/src/application/effect-executor.ts'
import { actionTokenOf, parseControlInput } from '../../packages/host/src/control-commands.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { presentEntries } from '../../packages/host/src/evidence.ts'
import { soleCandidate } from '../../packages/host/src/evidence/occurrence.ts'
import { evictOldestScopes } from '../../packages/host/src/fallback/index.ts'
import { narrowHandoffInput, optionalSourceRole, optionalStatus } from '../../packages/host/src/tools.ts'

describe('control command tokenization', () => {
  it('lowers the first token and keeps the remaining arguments', () => {
    expect(actionTokenOf(['STATUS', 'tail'])).toBe('status')
    expect(parseControlInput('  Route sidekick provider model ')).toEqual({
      action: 'route',
      args: ['sidekick', 'provider', 'model'],
    })
  })

  it('reads an already-split empty line as the bare action', () => {
    // A split of a non-empty line always has a first element; this is the
    // fail-closed answer for a caller that hands over an empty token list.
    expect(actionTokenOf([])).toBe('')
    expect(parseControlInput('   ')).toEqual({ action: '', args: [] })
  })
})

describe('bounded fallback scope state', () => {
  it('evicts the oldest scope from every state map at the bound', () => {
    const order = new Map<string, true>()
    const windows = new Map<string, readonly string[]>()
    const nudged = new Map<string, string>()
    for (let index = 0; index < 65; index += 1) {
      const scope = 'scope-' + String(index)
      order.set(scope, true)
      windows.set(scope, [])
      nudged.set(scope, 'failure')
    }
    evictOldestScopes(order, [windows, nudged])
    expect(order.size).toBe(64)
    expect([...order.keys()][0]).toBe('scope-1')
    expect(windows.size).toBe(64)
    expect(windows.has('scope-0')).toBe(false)
    expect(nudged.has('scope-0')).toBe(false)
  })

  it('leaves every state map untouched below the bound', () => {
    const order = new Map<string, true>([['scope-0', true]])
    const windows = new Map<string, readonly string[]>([['scope-0', []]])
    evictOldestScopes(order, [windows])
    expect(order.size).toBe(1)
    expect(windows.has('scope-0')).toBe(true)
  })

  it('stops without evicting when the order iterator cannot name the oldest scope', () => {
    const deletes: string[] = []
    const order = {
      size: 65,
      keys: () => ({ next: () => ({ value: undefined, done: true }) }),
      delete: (key: string) => {
        deletes.push(key)
        return true
      },
    } as unknown as Map<string, true>
    const keyed = { delete: () => true }
    evictOldestScopes(order, [keyed])
    expect(deletes).toEqual([])
  })
})

describe('proven call attribution', () => {
  it('resolves exactly one candidate and refuses zero or several', () => {
    expect(soleCandidate([4])).toBe(4)
    expect(soleCandidate([4, 5])).toBeNull()
    expect(soleCandidate([])).toBeNull()
  })

  it('refuses a length-one candidate list whose single slot holds no sequence', () => {
    // A sparse array carries a length without a candidate; pairing it with a
    // result would invent a call the log never proved.
    const sparse: number[] = []
    sparse.length = 1
    expect(soleCandidate(sparse)).toBeNull()
  })
})

describe('indexed occurrence resolution', () => {
  it('keeps only the keys whose entry still exists', () => {
    const kept = { record: 'tool call evidence' }
    const entries = new Map([['occurrence-1', kept]])
    expect(presentEntries(['occurrence-0', 'occurrence-1'], entries)).toEqual([kept])
    expect(presentEntries(['occurrence-1'], entries)).toEqual([kept])
    expect(presentEntries(['occurrence-0'], entries)).toEqual([])
    expect(presentEntries([], entries)).toEqual([])
  })
})

/** Capture the stable refusal raised by one guard. */
function errorOf(run: () => unknown): FusionModeError {
  try {
    run()
  } catch (error) {
    if (error instanceof FusionModeError) return error
    throw error
  }
  throw new Error('expected the guard to reject')
}

describe('handoff argument guards', () => {
  it('rejects a kind outside the handoff vocabulary', () => {
    expect(errorOf(() => narrowHandoffInput('lead', { kind: 'nope', message: 'x' })).code).toBe('INVALID_ARGUMENT')
    expect(errorOf(() => narrowHandoffInput('lead', { kind: 7, message: 'x' })).code).toBe('INVALID_ARGUMENT')
  })

  it('rejects a sourceRole outside the role vocabulary', () => {
    expect(optionalSourceRole(undefined)).toBeUndefined()
    expect(optionalSourceRole('sidekick')).toBe('sidekick')
    expect(errorOf(() => optionalSourceRole('both')).code).toBe('INVALID_ARGUMENT')
  })

  it('rejects a status outside the evidence status vocabulary', () => {
    expect(optionalStatus(undefined)).toBeUndefined()
    expect(optionalStatus('cancelled')).toBe('cancelled')
    expect(errorOf(() => optionalStatus('broken')).code).toBe('INVALID_ARGUMENT')
    expect(errorOf(() => optionalStatus(7)).code).toBe('INVALID_ARGUMENT')
  })
})

const RECEIPT: NativeReceipt = { id: 'native-receipt-guards' }

/** Recorded seam callbacks of one dispatch attempt. */
interface Recorded {
  readonly failed: string[]
  readonly uncertain: string[]
  readonly accepted: NativeReceipt[]
  readonly invoked: number
}

/**
 * Build a complete dispatch with all required seams present.
 * @param overrides - seams this test replaces.
 * @returns the dispatch and the recorder of the remaining seams.
 */
function dispatchOf(
  overrides: Partial<EffectDispatch<string, string>>,
): { dispatch: EffectDispatch<string, string>; recorded: Recorded } {
  const recorded: { failed: string[]; uncertain: string[]; accepted: NativeReceipt[]; invoked: number } = {
    failed: [],
    uncertain: [],
    accepted: [],
    invoked: 0,
  }
  const dispatch: EffectDispatch<string, string> = {
    prepare: () => Promise.resolve('prepared'),
    finalize: () => 'validated',
    invoke: async () => {
      recorded.invoked += 1
      return RECEIPT
    },
    accepted: async (receipt) => {
      recorded.accepted.push(receipt)
    },
    failed: async (reason) => {
      recorded.failed.push(reason)
    },
    uncertain: async (reason) => {
      recorded.uncertain.push(reason)
    },
    ...overrides,
  }
  return { dispatch, recorded }
}

describe('native effect dispatch state classification', () => {
  it('records a live preparation rejection as failed', async () => {
    const { dispatch, recorded } = dispatchOf({
      prepare: async () => {
        throw new Error('authority could not be prepared')
      },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(recorded.failed).toEqual(['authority could not be prepared'])
    expect(recorded.uncertain).toEqual([])
    expect(recorded.invoked).toBe(0)
  })

  it('cancels once preparation settled into an already-aborted attempt', async () => {
    const controller = new AbortController()
    const { dispatch, recorded } = dispatchOf({
      prepare: async () => {
        controller.abort()
        return 'prepared'
      },
    })
    await expect(dispatchNativeEffect(dispatch, controller)).resolves.toBe('cancelled')
    expect(recorded.failed).toEqual([])
    expect(recorded.uncertain).toEqual([])
    expect(recorded.invoked).toBe(0)
  })

  it('proceeds from an admission with no denial and records the receipt', async () => {
    const { dispatch, recorded } = dispatchOf({ admit: () => undefined })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('accepted')
    expect(recorded.accepted).toEqual([RECEIPT])
    expect(recorded.failed).toEqual([])
    expect(recorded.uncertain).toEqual([])
  })

  it('records an unpublished non-Error rejection as a known failure', async () => {
    const seamFailure = { toString: () => 'the native seam rejected for an unknown reason' }
    const { dispatch, recorded } = dispatchOf({
      invoke: async () => {
        throw seamFailure
      },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(recorded.failed).toEqual(['the native seam rejected for an unknown reason'])
    expect(recorded.uncertain).toEqual([])
  })
})
