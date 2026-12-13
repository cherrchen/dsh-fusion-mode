/**
 * M8-D Queue occurrence retention contract.
 *
 * The fence is exact and causal: one process-local record per distinct native
 * user occurrence, reclassified at Stop boundaries, with no TTL/LRU/capacity
 * eviction that could turn a consumed-input replay into a new user action.
 *
 * @module tests/unit/m8-d-queue-occurrence-retention
 */

import { describe, expect, it } from 'vitest'
import { QueueOccurrenceFence } from '../../packages/host/src/domain/queue-occurrence.ts'

describe('M8-D Queue occurrence retention fence', () => {
  it('stores one exact causal record per identity and reclassifies it at Stop without duplication', () => {
    const fence = new QueueOccurrenceFence()
    fence.observe('consumed-a')
    fence.observe('queued-b')
    fence.observe('queued-b')
    expect(fence.size).toBe(2)

    fence.snapshotStop(['queued-b'])
    expect(fence.size).toBe(2)
    expect(fence.isPreStop('consumed-a')).toBe(true)
    expect(fence.isPreStop('queued-b')).toBe(true)
    expect(fence.isQueuedAtStop('queued-b')).toBe(true)
    expect(fence.isReplayedPreStop('consumed-a')).toBe(true)
    expect(fence.isReplayedPreStop('queued-b')).toBe(false)
    expect(fence.isKnownPostStop('consumed-a')).toBe(false)
  })

  it('keeps consumed replay protection across post-Stop sends and a later Stop generation', () => {
    const fence = new QueueOccurrenceFence()
    fence.observe('before-stop')
    fence.snapshotStop([])
    fence.observe('after-stop')
    expect(fence.isKnownPostStop('after-stop')).toBe(true)
    expect(fence.isReplayedPreStop('before-stop')).toBe(true)

    fence.snapshotStop(['after-stop'])
    expect(fence.isKnownPostStop('after-stop')).toBe(false)
    expect(fence.isQueuedAtStop('after-stop')).toBe(true)
    expect(fence.isReplayedPreStop('after-stop')).toBe(false)
    expect(fence.isReplayedPreStop('before-stop')).toBe(true)
    expect(fence.size).toBe(2)
  })

  it('treats an unobserved queued identity fail-closed as queued rather than consumed', () => {
    const fence = new QueueOccurrenceFence()
    fence.snapshotStop(['unobserved-but-queued'])
    expect(fence.isPreStop('unobserved-but-queued')).toBe(true)
    expect(fence.isQueuedAtStop('unobserved-but-queued')).toBe(true)
    expect(fence.isReplayedPreStop('unobserved-but-queued')).toBe(false)
  })

  it('never evicts individual replay fences and releases only the whole process-local scope', () => {
    const fence = new QueueOccurrenceFence()
    fence.observe('consumed')
    fence.snapshotStop([])
    for (let index = 0; index < 1_000; index += 1) fence.observe('new-' + String(index))
    expect(fence.isReplayedPreStop('consumed')).toBe(true)
    expect(fence.size).toBe(1_001)
    fence.clear()
    expect(fence.size).toBe(0)
    expect(fence.isReplayedPreStop('consumed')).toBe(false)
  })
  it('saturates fail-closed instead of evicting an old replay identity', () => {
    const fence = new QueueOccurrenceFence(3)
    fence.observe('one')
    fence.observe('two')
    fence.observe('three')
    fence.observe('four')
    expect(fence.size).toBe(3)
    expect(fence.isSaturated).toBe(true)
    expect(fence.has('one')).toBe(true)
    expect(fence.has('four')).toBe(false)
    fence.snapshotStop([])
    expect(fence.isReplayedPreStop('one')).toBe(true)
    expect(fence.isKnownPostStop('four')).toBe(false)
    fence.observe('five')
    expect(fence.has('five')).toBe(false)
    expect(fence.size).toBe(3)
  })

  it('still snapshots identities physically queued at Stop even after saturation', () => {
    const fence = new QueueOccurrenceFence(1)
    fence.observe('consumed')
    fence.observe('unknown-consumed')
    fence.snapshotStop(['queued-at-stop'])
    expect(fence.size).toBe(2)
    expect(fence.isSaturated).toBe(true)
    expect(fence.isQueuedAtStop('queued-at-stop')).toBe(true)
    expect(fence.isReplayedPreStop('queued-at-stop')).toBe(false)
    expect(fence.isReplayedPreStop('consumed')).toBe(true)
  })

})
