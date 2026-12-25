import { describe, expect, it } from 'vitest'
import {
  COLLAB_COMMUNICATE_TOOL,
  COLLAB_HANDOFF_TOOL,
  COLLAB_BATCH_ABANDON_TOOL,
  COLLAB_BATCH_ACCEPT_TOOL,
  COLLAB_HANDOFF_KINDS,
  COLLAB_TASK_COMPLETE_TOOL,
  FUSION_HANDOFF_KINDS,
  HANDOFF_KINDS_BY_ROLE,
  FUSION_ACTIVATION_SECTION_ORDER,
  FUSION_COLLAB_TOOL_NAMES,
  FUSION_ERROR_CODES,
  FUSION_MODE_ID,
  FUSION_MODE_ORDER,
  FUSION_MODE_PACKAGE_NAME,
  FUSION_ROLES,
  FUSION_ROLE_SECTION_ORDER,
  FUSION_SIDEKICK_MODE_ID,
} from '../../packages/contracts/src/index.ts'

describe('contract vocabulary', () => {
  it('keeps the Fusion mode identity distinct from every shipped preset id', () => {
    expect(FUSION_MODE_ID).toBe('fusion')
    expect(FUSION_SIDEKICK_MODE_ID).toBe('fusion-sidekick')
    for (const shipped of ['standard', 'ptc', 'minimal']) expect(FUSION_MODE_ID).not.toBe(shipped)
    expect(FUSION_MODE_ORDER).toBeGreaterThan(3)
    expect(FUSION_MODE_PACKAGE_NAME).toBe('dsh-fusion-preset')
  })

  it('names the collaboration tools with one stable prefix and no duplicates', () => {
    expect(COLLAB_COMMUNICATE_TOOL).toBe('collab_communicate')
    expect(COLLAB_HANDOFF_TOOL).toBe('collab_handoff')
    expect(FUSION_COLLAB_TOOL_NAMES.every(name => name.startsWith('collab_'))).toBe(true)
    expect(new Set(FUSION_COLLAB_TOOL_NAMES).size).toBe(FUSION_COLLAB_TOOL_NAMES.length)
  })

  it('declares exactly the two collaboration roles and the five autonomous handoff kinds', () => {
    expect([...FUSION_ROLES]).toEqual(['lead', 'sidekick'])
    expect([...FUSION_HANDOFF_KINDS]).toEqual(['delegate', 'return_to_batch', 'rework', 'escalate', 'complete'])
    expect([...COLLAB_HANDOFF_KINDS]).toEqual([...FUSION_HANDOFF_KINDS])
    expect([...HANDOFF_KINDS_BY_ROLE.lead]).toEqual(['delegate', 'return_to_batch', 'rework'])
    expect([...HANDOFF_KINDS_BY_ROLE.sidekick]).toEqual(['escalate', 'complete'])
  })

  it('registers the Lead-only lifecycle entry points beside the handoff tool', () => {
    expect(COLLAB_BATCH_ACCEPT_TOOL).toBe('collab_batch_accept')
    expect(COLLAB_BATCH_ABANDON_TOOL).toBe('collab_batch_abandon')
    expect(COLLAB_TASK_COMPLETE_TOOL).toBe('collab_task_complete')
  })

  it('orders the activation section after the role protocol', () => {
    expect(FUSION_ACTIVATION_SECTION_ORDER).toBeGreaterThan(FUSION_ROLE_SECTION_ORDER)
  })

  it('keeps failure codes unique', () => {
    expect(new Set(FUSION_ERROR_CODES).size).toBe(FUSION_ERROR_CODES.length)
  })
})