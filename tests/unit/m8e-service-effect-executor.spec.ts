/**
 * Independent oracle of the unified native-effect dispatch (E-06 WO-12/F5).
 *
 * The dispatcher owns the single rule that distinguishes a provable non-effect
 * from an unknown outcome. These tests drive the real `dispatchNativeEffect`
 * with recorded seam callbacks and assert the exact terminal outcome plus which
 * bookkeeping callback fired, so the following defects cannot pass silently:
 *
 * - a throwing `finalize` classified as anything but `failed`;
 * - an abort observed after an unpublished rejection classified as `uncertain`;
 * - a rejected refusal write escaping the dispatcher instead of returning
 *   `refused` (the effect is still provably unsent).
 *
 * @module tests/unit/m8e-service-effect-executor
 */

import { describe, expect, it } from 'vitest'
import {
  dispatchNativeEffect,
  KnownEffectFailure,
  type EffectDispatch,
  type NativeReceipt,
} from '../../packages/host/src/application/effect-executor.ts'

const RECEIPT: NativeReceipt = { id: 'native-receipt-1' }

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
  const recorded: Recorded = { failed: [], uncertain: [], accepted: [], invoked: 0 }
  const dispatch: EffectDispatch<string, string> = {
    prepare: () => Promise.resolve('prepared'),
    finalize: () => 'validated',
    invoke: async () => {
      recorded.invoked += 1
      return RECEIPT
    },
    accepted: async (receipt) => { recorded.accepted.push(receipt) },
    failed: async (reason) => { recorded.failed.push(reason) },
    uncertain: async (reason) => { recorded.uncertain.push(reason) },
    ...overrides,
  }
  return { dispatch, recorded }
}

describe('native effect dispatch terminal classification', () => {
  it('records a throwing finalize as failed and never invokes the native seam', async () => {
    const { dispatch, recorded } = dispatchOf({
      finalize: () => { throw new Error('authority moved before the sent marker') },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(recorded.failed).toEqual(['authority moved before the sent marker'])
    expect(recorded.uncertain).toEqual([])
    expect(recorded.invoked).toBe(0)
  })

  it('classifies an aborted unpublished rejection as failed, never uncertain', async () => {
    const controller = new AbortController()
    const { dispatch, recorded } = dispatchOf({
      invoke: async () => {
        controller.abort()
        throw new Error('local seam cleaned up and rejected')
      },
    })
    await expect(dispatchNativeEffect(dispatch, controller)).resolves.toBe('failed')
    expect(recorded.failed).toEqual(['the attempt was cancelled before publication: local seam cleaned up and rejected'])
    expect(recorded.uncertain).toEqual([])
  })

  it('returns refused when even the refusal bookkeeping write rejects', async () => {
    const { dispatch, recorded } = dispatchOf({
      admit: () => 'the domain lost its run-time authority',
      failed: async () => { throw new Error('the durable refusal write failed too') },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('refused')
    expect(recorded.invoked).toBe(0)
    expect(recorded.uncertain).toEqual([])
  })

  it('classifies a published invoke rejection as uncertain and never retries', async () => {
    const { dispatch, recorded } = dispatchOf({
      invoke: async (_validated, _prepared, publication) => {
        recorded.invoked += 1
        publication.markPublished()
        throw new Error('native delivery was interrupted')
      },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('uncertain')
    expect(recorded.uncertain).toEqual(['the native outcome cannot be confirmed: native delivery was interrupted'])
    expect(recorded.failed).toEqual([])
    // One attempt only: an unknown outcome must never be retried.
    expect(recorded.invoked).toBe(1)
  })

  it('keeps a published KnownEffectFailure failed: the seam proved no business authority moved', async () => {
    const { dispatch, recorded } = dispatchOf({
      invoke: async (_validated, _prepared, publication) => {
        recorded.invoked += 1
        publication.markPublished()
        throw new KnownEffectFailure('the prepared activation was already retired')
      },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('failed')
    expect(recorded.failed).toEqual(['the prepared activation was already retired'])
    expect(recorded.uncertain).toEqual([])
    expect(recorded.invoked).toBe(1)
  })

  it('records an unreadable acceptance receipt as uncertain', async () => {
    const { dispatch, recorded } = dispatchOf({
      accepted: async () => { throw new Error('the receipt row could not be written') },
    })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('uncertain')
    expect(recorded.uncertain).toEqual(['the native receipt could not be recorded: the receipt row could not be written'])
    expect(recorded.accepted).toEqual([])
  })

  it('cancels a preparation aborted before its first await instead of recording a failure', async () => {
    const controller = new AbortController()
    controller.abort()
    const { dispatch, recorded } = dispatchOf({
      prepare: (signal) => {
        signal.throwIfAborted()
        return Promise.resolve('unreachable')
      },
    })
    await expect(dispatchNativeEffect(dispatch, controller)).resolves.toBe('cancelled')
    expect(recorded.failed).toEqual([])
    expect(recorded.invoked).toBe(0)
  })

  it('refuses without invoking when finalize proves the effect is no longer authorized', async () => {
    const { dispatch, recorded } = dispatchOf({ finalize: () => null })
    await expect(dispatchNativeEffect(dispatch, new AbortController())).resolves.toBe('refused')
    expect(recorded.invoked).toBe(0)
    expect(recorded.failed).toEqual([])
  })
})
