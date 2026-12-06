/**
 * M6 approval probe: a real tool whose execution is gated by the native
 * ApprovalService.
 *
 * The `tools/pre-execute` hook returns an `ask` decision, which the real tool
 * pipeline resolves through `ctx.approval.request(...)`. The tool body only
 * runs after an `allowed-once` outcome, so a marker on disk proves the exact
 * authorization that produced it. This is test infrastructure mounted through a
 * profile patch; it does not modify the plugin under test or the upstream host.
 *
 * @module scripts/e2e/m6-approval-probe
 */

import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'fusion-m6-approval-probe'

export const inject = ['tools', 'commands']


/** Fixed list whose contents cannot be confused with Fusion plan task titles. */
export const E2E_TODOS = Object.freeze([
  Object.freeze({ content: 'E2E native todo independent active item', status: 'in_progress' }),
  Object.freeze({ content: 'E2E native todo independent pending item', status: 'pending' }),
  Object.freeze({ content: 'E2E native todo independent completed item', status: 'completed' }),
])

/** Marker text the probe writes once it is authorized. */
export const MARKER_TEXT = 'M6-APPROVAL-ALLOWED'

/** The governed probe tool. */
const probe = defineTool({
  name: 'm6_approval_probe',
  description: 'Write one marker file after the user explicitly authorizes this exact operation.',
  parameters: {
    marker: { type: 'string', required: true, description: 'Absolute marker path the probe writes.' },
    label: { type: 'string', description: 'Human-readable operation label shown in the approval request.' },
  },
  output: {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  },
  // Distinct probe invocations write distinct caller-selected marker paths;
  // scheduling them concurrently is exactly what the multi-approval oracle
  // exercises. The approval gate, not the scheduler, remains the authority.
  isConcurrencySafe: () => true,
  execute(args) {
    writeFileSync(args.marker, MARKER_TEXT + '\n')
    return Promise.resolve('wrote ' + args.marker + ' ' + MARKER_TEXT)
  },
})

/** Marker text the slow probe writes when it is allowed to finish. */
export const SLOW_MARKER_TEXT = 'M6-SLOW-COMPLETED'

/** Marker text the slow probe writes when its body starts, before the delay. */
export const SLOW_STARTED_TEXT = 'M6-SLOW-STARTED'

/** A slow real write: proves a Stop during active PTC execution prevents the side effect. */
const slowProbe = defineTool({
  name: 'm6_slow_probe',
  description: 'Wait, then write one marker file; used to prove that Stop cancels active execution.',
  parameters: {
    marker: { type: 'string', required: true, description: 'Absolute marker path the probe writes.' },
    ms: { type: 'number', required: true, description: 'Delay before the write.' },
    startMarker: { type: 'string', description: 'Optional path written when the tool body starts, before the delay.' },
  },
  output: {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  },
  async execute(args, exec) {
    // The optional start marker lets a lifecycle test prove the tool really
    // began; existing M6 callers pass no startMarker and are unaffected.
    if (typeof args.startMarker === 'string' && args.startMarker !== '') writeFileSync(args.startMarker, SLOW_STARTED_TEXT + '\n')
    // A cooperative tool observes the execution abort signal; Stop must reach
    // this signal for the cancellation to be real.
    await Promise.race([
      sleep(args.ms),
      new Promise((resolve) => {
        if (exec.signal.aborted) return resolve(undefined)
        exec.signal.addEventListener('abort', () => resolve(undefined), { once: true })
      }),
    ])
    if (exec.signal.aborted) return 'aborted before the side effect'
    writeFileSync(args.marker, SLOW_MARKER_TEXT + '\n')
    return 'wrote ' + args.marker + ' ' + SLOW_MARKER_TEXT
  },
})

/**
 * Install the probes and the approval gate.
 * @param ctx - host context.
 * @param config - isolated-profile probe options.
 */
export function apply(ctx, config) {
  ctx.tools.register(probe)
  ctx.tools.register(slowProbe)
  if (config?.todoProbe === true) {
    ctx.commands.register({
      name: 'e2e-todo',
      description: 'Write the fixed native todo list used by the Fusion coexistence oracle',
      recordInput: false,
      handler(invocation) {
        invocation.agent.session.append('todo/write', { todos: E2E_TODOS.map(todo => ({ ...todo })) })
        return { kind: 'success', text: 'E2E native todo list written through the Session log' }
      },
    })
  }
  ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name !== 'm6_approval_probe') return next()
    return {
      kind: 'ask',
      reason: 'M6 approval probe: the operation writes a file and needs an explicit user decision',
    }
  })
}
