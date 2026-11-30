/**
 * Fusion Sidekick resource ownership (E1).
 *
 * The resource address is navigation input, never authority. The provider must
 * reject a sidekick whose native parent is another Lead, and must reject a
 * fabricated address when the Host projection of the claimed Lead does not name
 * that Sidekick. A matching native relation or projection opens the pane.
 *
 * @module tests/unit/m7-resource
 */

import { describe, expect, it } from 'vitest'
import type { FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { resolveFusionSidekickTarget } from '../../packages/client/src/resource.ts'
import { fusionSidekickAddress, parseFusionSidekickAddress } from '../../packages/client/src/address.ts'

function view(leadSessionId: string, sidekickSessionId: string | null): FusionProjectionView {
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
    sidekickSessionId,
    activationId: 'act-1',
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
  it('opens a resource whose native parent matches the claimed Lead', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-1')
    const target = await openOnce(fakeSessions({ nativeParent: 'lead-a' }), address)
    expect(String(target.parentSessionId)).toBe('lead-a')
    expect(String(target.childSessionId)).toBe('sk-1')
  })

  it('rejects a native sidekick whose parent is another Lead', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-1')
    await expect(openOnce(fakeSessions({ nativeParent: 'lead-b' }), address)).rejects.toThrow(/different native parent/u)
  })

  it('rejects a fabricated address that the claimed Lead projection does not name', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-fabricated')
    await expect(openOnce(fakeSessions({ projection: view('lead-a', 'sk-real') }), address)).rejects.toThrow(/not bound/u)
  })

  it('accepts a fabricated client relation only when the Host projection names the exact Sidekick', async () => {
    const address = fusionSidekickAddress('lead-a', 'sk-1')
    const target = await openOnce(fakeSessions({ projection: view('lead-a', 'sk-1') }), address)
    expect(String(target.parentSessionId)).toBe('lead-a')
    expect(String(target.childSessionId)).toBe('sk-1')
  })
})
