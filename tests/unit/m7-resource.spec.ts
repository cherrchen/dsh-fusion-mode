/**
 * Fusion Sidekick resource ownership (E1).
 *
 * A resource address is navigation input, never authority. The pane may open
 * only when the Host projection of the claimed Lead proves that the claimed
 * Session is a Sidekick that domain really created — current or historical —
 * and any known native relation agrees with that Lead. A matching native parent
 * alone must never admit an ordinary Agent Team child, and a fabricated address
 * must never open anything.
 *
 * @module tests/unit/m7-resource
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView, FusionSidekickEntry } from '../../packages/contracts/src/index.ts'
import { resolveFusionSidekickTarget } from '../../packages/client/src/resource.ts'
import { fusionSidekickAddress, parseFusionSidekickAddress } from '../../packages/client/src/address.ts'

/** One Sidekick identity entry. */
function entry(sessionId: string, state: FusionSidekickEntry['state'] = 'ended'): FusionSidekickEntry {
  return {
    sessionId,
    batchId: 'batch-' + sessionId,
    state,
    boundAt: '2026-01-01T00:00:00.000Z',
    endedAt: state === 'ended' ? '2026-01-01T00:10:00.000Z' : null,
  }
}

/** One valid Fusion projection value. */
function view(leadSessionId: string, current: string | null, history: readonly FusionSidekickEntry[] = []): FusionProjectionView {
  return {
    schemaVersion: 2,
    present: true,
    leadSessionId,
    projectionRevision: 3,
    stateVersion: 7,
    phase: 'sidekick-active',
    convergence: 'idle',
    stopRequested: false,
    pauseRequested: false,
    epoch: 2,
    userTaskId: 'ut-1',
    batchId: 'batch-1',
    sidekickSessionId: current,
    activationId: 'act-1',
    sidekickHistory: history,
    leadActivity: 'idle',
    sidekickActivity: 'running',
    approvals: [],
    recovery: null,
    plan: null,
    handoffs: [],
    legalActions: ['status', 'stop'],
    routing: { lead: null, sidekick: null },
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function fakeSessions(input: {
  readonly nativeParent?: string
  readonly projection?: FusionProjectionView | null
}) {
  const binding = {
    ctx: { effect: () => () => undefined },
    session: {
      projections: {
        faceOf: () => ({
          getSnapshot: () => input.projection ?? undefined,
          subscribe: () => () => undefined,
        }),
      },
    },
  }
  return {
    subagentAddress: (childId: string) => input.nativeParent === undefined
      ? undefined
      : { parentSessionId: input.nativeParent, childSessionId: childId, mode: 'continuable' as const },
    binding: () => binding,
    retain: () => ({ release: () => undefined }),
  } as never
}

async function openOnce(sessions: never, address: string) {
  return resolveFusionSidekickTarget(sessions, parseFusionSidekickAddress(address)!)
}

describe('M7 Sidekick resource ownership (E1)', () => {
  it('opens the current Sidekick of a Fusion Lead', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-1')
    const target = await openOnce(fakeSessions({ nativeParent: 'lead-a', projection: view('lead-a', 'sk-1') }), address)
    expect(String(target.parentSessionId)).toBe('lead-a')
    expect(String(target.childSessionId)).toBe('sk-1')
  })

  it('opens a historical Sidekick the domain really created, read-only navigation', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-old')
    const target = await openOnce(fakeSessions({
      nativeParent: 'lead-a',
      projection: view('lead-a', 'sk-1', [entry('sk-old')]),
    }), address)
    expect(String(target.childSessionId)).toBe('sk-old')
  })

  it('rejects a native sidekick whose parent is another Lead', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-1')
    await expect(openOnce(fakeSessions({
      nativeParent: 'lead-b',
      projection: view('lead-a', 'sk-1', [entry('sk-1', 'live')]),
    }), address)).rejects.toThrow(/different native parent/u)
  })

  it('rejects an ordinary Agent Team child that merely has the same native parent', async () => {
    const address = fusionSidekickAddress('lead-a', 'other-agent-child')
    await expect(openOnce(fakeSessions({
      nativeParent: 'lead-a',
      projection: view('lead-a', 'sk-1', [entry('sk-1', 'live')]),
    }), address)).rejects.toThrow(/never created as a Sidekick/u)
  })

  it('rejects a fabricated address on a Lead with no projection (not a Fusion Lead)', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-fabricated')
    await expect(openOnce(fakeSessions({ nativeParent: 'lead-a' }), address)).rejects.toThrow(/does not name a Fusion Lead/u)
  })

  it('rejects a real Sidekick of another Lead', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-lead-b')
    await expect(openOnce(fakeSessions({
      nativeParent: 'lead-b',
      projection: view('lead-a', 'sk-1', [entry('sk-1', 'live')]),
    }), address)).rejects.toThrow(/never created as a Sidekick/u)
  })

  it('accepts a history-only relation when the client controller has no native relation yet', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-old')
    const target = await openOnce(fakeSessions({ projection: view('lead-a', 'sk-1', [entry('sk-old')]) }), address)
    expect(String(target.parentSessionId)).toBe('lead-a')
    expect(target.mode).toBe('continuable')
  })
})
