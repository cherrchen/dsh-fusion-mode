// @vitest-environment jsdom

/**
 * M8-B2 approval fact presentation (supplement to m8-b2-approval-native).
 *
 * The operation facts are the decision object: they stay visible without
 * hover, and inside the native warning detail they remain the emphasised last
 * paragraph with the model-provided reason before them, never replacing them.
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApprovalCardInput } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-approval/src/client/contract/slots.ts'
import type { ApprovalView, FusionProjectionView } from '../../packages/contracts/src/index.ts'
import { FusionApprovalsView } from '../../packages/client/src/approval.tsx'
import { en } from '../../packages/client/src/locales.ts'

const t = (name: keyof typeof en) => en[name]

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('keeps the operation facts visible without hover and emphasised last inside the warning detail', async () => {
  const inputs: ApprovalCardInput[] = []
  const view = {
    schemaVersion: 2, present: true, leadSessionId: 'lead-1', projectionRevision: 1, stateVersion: 1,
    phase: 'waiting-approval', convergence: 'settled', stopRequested: false, pauseRequested: false, epoch: 1,
    userTaskId: 'task-user', batchId: 'batch-1', sidekickSessionId: 'sidekick-1', activationId: 'activation-1',
    sidekickHistory: [], leadActivity: 'idle', sidekickActivity: 'waiting-approval',
    approvals: [{
      approvalId: 'approval-1', nativeRequestId: 'native-1', activationId: 'activation-1', toolName: 'write_file',
      role: 'sidekick', sessionId: 'sidekick-1', batchId: 'batch-1', epoch: 1, title: 'Sidekick requests write_file',
      operationSummary: 'Tool: write_file\nArguments: {"path":"output.txt"}',
      summary: 'the model reason', observationToken: 'token-1', decidable: true, operationComplete: true,
      state: 'pending', createdAt: new Date(0).toISOString(),
    } as ApprovalView],
    recovery: null, plan: null, handoffs: [], legalActions: ['approve', 'deny'],
    routing: { lead: null, sidekick: null }, updatedAt: new Date(0).toISOString(),
  } as FusionProjectionView
  const execute = vi.fn().mockResolvedValue({ ok: true, text: '' })
  await act(async () => {
    root.render(createElement(FusionApprovalsView, {
      view, execute: execute as never, t, offline: false,
      renderFactorySlot: ((name: string, input: ApprovalCardInput) => {
        inputs.push(input)
        return createElement('div')
      }) as never,
    }))
  })
  expect(inputs).toHaveLength(1)
  const input = inputs[0]!
  expect(input.description).toBe(en.operationLabel + ': ' + 'Tool: write_file\nArguments: {"path":"output.txt"}')
  const paragraphs = input.warning!.detail.split('\n\n')
  expect(paragraphs).toHaveLength(3)
  expect(paragraphs[0]).toContain(en.sidekickLabel)
  expect(paragraphs[1]).toBe(en.reasonLabel + ': the model reason')
  expect(paragraphs[2]).toBe('Tool: write_file\nArguments: {"path":"output.txt"}')
  // The hidden audit mirrors stay available for the evidence driver.
  const host = container.querySelector('[data-fusion-approval="approval-1"]')!
  expect(host.querySelector('[data-fusion-approval-operation]')?.textContent).toContain('output.txt')
  expect(host.querySelector('[data-fusion-approval-reason]')?.textContent).toBe('the model reason')
})
