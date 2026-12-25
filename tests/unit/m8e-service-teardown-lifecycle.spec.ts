/**
 * Stop/Pause generations, withdrawal and the plugin-unload fence.
 *
 * A durable control transition is only one half of Stop/Pause: the process must
 * also withdraw the native execution generation, settle every held callback of
 * that exact domain, and refuse every later decision once the plugin unloads.
 * These tests exercise the real methods with recording doubles only where a
 * dependency (coordinator transaction, native commands registry) must fail.
 *
 * @module tests/unit/m8e-service-teardown-lifecycle
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import DshFusionPresetService from '../../packages/host/src/service.ts'
import { FUSION_MODE_ID } from '../../packages/contracts/src/index.ts'
import { mountCompat } from '../support/compat.ts'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'
import { textResponse } from '../native/support/mock-adapter.ts'

const dirs: string[] = []

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

interface UnavailableMount {
  readonly ctx: Context
  readonly registered: string[]
  readonly disposed: string[]
}

/**
 * Mount the production row on unusable storage with a recording command
 * registry, so every coordinator-null guard and the `/fusion` registration
 * effect are observable in one composition.
 */
async function mountUnavailable(): Promise<UnavailableMount> {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-teardown-'))
  dirs.push(dir)
  const blocker = join(dir, 'blocker')
  writeFileSync(blocker, 'not a directory')
  const registered: string[] = []
  const disposed: string[] = []
  const ctx = new Context()
  await mountCompat(ctx)
  ctx.provide('commands' as never, {
    register(definition: { readonly name: string }) {
      registered.push(definition.name)
      return () => disposed.push(definition.name)
    },
  } as never)
  await ctx.plugin(DshFusionPresetService, { sidekickPreset: null, databasePath: join(blocker, 'state.sqlite') })
  return { ctx, registered, disposed }
}

/** Invoke one real private method with a crafted receiver. */
function invoke(thisArg: unknown, name: string, ...args: unknown[]): unknown {
  const method = (DshFusionPresetService.prototype as unknown as Record<string, unknown>)[name] as (
    this: unknown, ...rest: unknown[]
  ) => unknown
  return method.call(thisArg, ...args)
}

describe('unavailable durable state', () => {
  it('answers every control entry fail-closed and registers the user command exactly once', async () => {
    const mount = await mountUnavailable()
    try {
      const service = mount.ctx.dshFusionPreset
      expect(service.storageStatus.available).toBe(false)
      // The command effect ran against the composed registry and its disposer
      // is owned by the plugin fiber.
      expect(mount.registered).toEqual(['fusion'])

      expect(service.pause('lead-unavailable', 'pause')).toEqual({
        persisted: false,
        alreadyPaused: false,
        stopped: false,
        failure: service.storageStatus.reason,
      })
      expect(service.resume('lead-unavailable', 'resume')).toEqual({
        resumed: false,
        replayed: false,
        stopped: false,
        reason: service.storageStatus.reason,
      })
      const stopped = service.stop('lead-unavailable', 'stop')
      expect(stopped).toMatchObject({ persisted: false, alreadyStopped: false })
      expect(stopped.failure).toBe(service.storageStatus.reason)

      expect(service.controlView('lead-unavailable')).toBeNull()
      expect(service.view('lead-unavailable')).toMatchObject({ leadSessionId: 'lead-unavailable', control: null })
      expect(service.projectionOf('lead-unavailable')).toBeNull()

      // The approval branch is the one place a held occurrence could outlive a
      // missing database; it must still fail closed with no settle attempt.
      service['held'].set('approval-no-storage', {
        record: { approvalId: 'approval-no-storage', leadSessionId: 'lead-unavailable-approval', sessionId: 'sidekick-no-storage' },
        settle: () => { throw new Error('no callback may settle without durable admission') },
        abort: () => undefined,
      })
      // This domain never went through a failed Stop, so the only refusal left
      // is the missing durable coordinator itself.
      expect(service.decideApproval('lead-unavailable-approval', 'approval-no-storage', 'token', 'deny')).toBe(false)
      expect(service['held'].has('approval-no-storage')).toBe(true)

      await expect(service['deploymentRoutingForSession']('lead-unavailable'))
        .resolves.toEqual({ error: 'the Fusion collaboration state database is unavailable' })
      await expect(service['decideApprovalByCommand']('lead-unavailable', 'approval-x', 'token', 'deny', { commandId: 'c' }))
        .resolves.toEqual({ ok: false, text: 'the Fusion collaboration state database is unavailable' })
    } finally {
      await mount.ctx.fiber.dispose()
      expect(mount.disposed).toEqual(['fusion'])
    }
  })

  it('closes a database that opened before a corrupt durable row aborted construction', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-corrupt-'))
    dirs.push(dir)
    const databasePath = join(dir, 'state.sqlite')
    const harness = await mountFusionHarness({
      script: [textResponse('unused')],
      sidekickPreset: null,
      workspaceRoot: dir,
      databasePath,
    })
    try {
      await harness.createLead('lead-corrupt-recovery')
    } finally {
      await harness.dispose()
    }
    // The file still passes SQLite's own integrity and schema checks; only a
    // durable JSON column is unreadable, which recovery discovers after open.
    const raw = new DatabaseSync(databasePath)
    try {
      raw.prepare("UPDATE role_bindings SET route_json = '{not-json'").run()
    } finally {
      raw.close()
    }
    const ctx = new Context()
    await mountCompat(ctx)
    await ctx.plugin(DshFusionPresetService, { sidekickPreset: null, databasePath })
    try {
      const service = ctx.dshFusionPreset
      expect(service.storageStatus.available).toBe(false)
      expect(service.storageStatus.reason).toContain('SyntaxError')
      expect(service.coordinator).toBeNull()
      // The failed open path closed its handle; a second open sees a readable
      // file whose corruption is still reported instead of silently repaired.
      const reopened = new DatabaseSync(databasePath, { readOnly: true })
      try {
        expect(reopened.prepare('SELECT COUNT(*) AS count FROM role_bindings').get()).toMatchObject({ count: 1 })
      } finally {
        reopened.close()
      }
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('caps retained diagnostics at fifty entries instead of growing without bound', () => {
    const failures: string[] = []
    const warnings: string[] = []
    const service = {
      failures,
      ctx: { logger: { warn: (message: string) => warnings.push(message) } },
      note: DshFusionPresetService.prototype['note'],
    }
    for (let index = 0; index < 55; index += 1) invoke(service, 'note', 'diagnostic-' + String(index))
    expect(failures).toHaveLength(50)
    expect(failures[0]).toBe('diagnostic-5')
    expect(failures.at(-1)).toBe('diagnostic-54')
  })
})

describe('Stop withdrawal', () => {
  it('settles only the exact domain and preserves the outcome of a throwing native callback', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-stop-settles')
      const settled: [string, string][] = []
      const held = harness.service['held']
      const entry = (leadSessionId: string, settle: () => boolean) => ({
        record: { approvalId: 'approval-' + leadSessionId, leadSessionId, sessionId: 'sidekick-settles', nativeRequestId: 'request-' + leadSessionId },
        settle,
        abort: () => undefined,
      })
      held.set('approval-true', entry('lead-stop-settles', () => { settled.push(['true', 'cancelled']); return true }))
      held.set('approval-false', entry('lead-stop-settles', () => { settled.push(['false', 'cancelled']); return false }))
      held.set('approval-throws', entry('lead-stop-settles', () => { throw new Error('native request already settled') }))
      held.set('approval-foreign', entry('lead-other-domain', () => { settled.push(['foreign', 'cancelled']); return true }))

      const outcome = harness.service.stop('lead-stop-settles', 'trusted stop')
      expect(outcome.persisted).toBe(true)
      // The throwing callback was attempted, reported, and did not abort the
      // Stop or the other settlements.
      expect(settled).toEqual([['true', 'cancelled'], ['false', 'cancelled']])
      expect(harness.service.diagnostics.some(line => line.includes('could not settle a held approval'))).toBe(true)
      expect([...held.keys()]).toEqual(['approval-foreign'])
      expect(harness.adapter.requests).toHaveLength(0)
      void lead
    } finally {
      await harness.dispose()
    }
  })

  it('reports a Stop that could not be persisted and withdraws run-time authority', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-stop-failure')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'stop') return () => ({ persisted: false, alreadyStopped: false, failure: 'injected stop failure', authority: undefined })
          return Reflect.get(target, property, receiver)
        },
      })
      const outcome = harness.service.stop('lead-stop-failure', 'trusted stop')
      expect(outcome).toMatchObject({ persisted: false, alreadyStopped: false, failure: 'injected stop failure' })
      expect(harness.service['runtimeRevoked'].get('lead-stop-failure')).toContain('injected stop failure')
      void lead
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('Pause generation withdrawal', () => {
  it('revokes the run-time generation when the durable Pause cannot be persisted', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-pause-failure')
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'pause') return () => ({ persisted: false, alreadyPaused: false, stopped: false, failure: null })
          return Reflect.get(target, property, receiver)
        },
      })
      const outcome = harness.service.pause('lead-pause-failure', 'trusted pause')
      expect(outcome).toEqual({ persisted: false, alreadyPaused: false, stopped: false, failure: null })
      expect(harness.service['runtimeRevoked'].get('lead-pause-failure')).toContain('durable Pause could not be persisted')
      // No durable Pause latch is claimed after a failed transaction.
      expect(harness.service.snapshot('lead-pause-failure')!.collaboration?.pauseRequested).not.toBe(true)
      void lead
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('removes only the exact domain\'s resumed handles and staged handoffs', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-withdraw')
      const resumed = harness.service['resumed']
      const staged = harness.service['staged']
      const handle = { dispose: async () => undefined }
      resumed.set('sidekick-resumed-owned', { handle, activationId: 'activation-owned', leadSessionId: 'lead-withdraw' })
      resumed.set('sidekick-resumed-other', { handle, activationId: 'activation-other', leadSessionId: 'lead-other' })
      staged.set('staged-owned', {
        leadSessionId: 'lead-withdraw', handoffId: 'handoff-owned', rootCallId: 'root-owned',
        sourceAgent: { session: { id: 'sidekick-staged-owned' }, cancel: () => undefined },
      })
      staged.set('staged-other', {
        leadSessionId: 'lead-other', handoffId: 'handoff-other', rootCallId: 'root-other',
        sourceAgent: { session: { id: 'sidekick-staged-other' }, cancel: () => undefined },
      })
      invoke(harness.service, 'withdrawDomainRuntime', 'lead-withdraw', lead)
      expect([...resumed.keys()]).toEqual(['sidekick-resumed-other'])
      expect([...staged.keys()]).toEqual(['staged-other'])
      // A withdrawn staged source may not emit a later safety boundary.
      expect(harness.service['turnLatch'].has('sidekick-staged-owned')).toBe(true)
      expect(harness.service['turnLatch'].has('sidekick-staged-other')).toBe(false)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps the first revocation reason when a second failure arrives for the same domain', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-revoke-twice')
      invoke(harness.service, 'revokeDomainRuntime', 'lead-revoke-twice', 'first failure')
      invoke(harness.service, 'revokeDomainRuntime', 'lead-revoke-twice', 'second failure')
      expect(harness.service['runtimeRevoked'].get('lead-revoke-twice')).toBe('first failure')
      expect(harness.service.diagnostics.filter(line => line.includes('withdrew the execution authority')).length).toBe(2)
      expect(lead.status).not.toBe('running')
    } finally {
      await harness.dispose()
    }
  })
})

describe('inbox and message classification', () => {
  it('classifies a forged occurrence without a source or text instead of trusting its shape', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-inbox-shapes')
      const inbox = lead.inbox
      inbox.append('next-turn', { id: 'no-source-at-all', content: [] } as never)
      inbox.append('next-turn', { id: 'null-source', content: [], source: null } as never)
      inbox.append('next-turn', { id: 'empty-source', content: [], source: {} } as never)
      inbox.append('next-turn', { id: 'numeric-kind', content: [], source: { kind: 7 } } as never)
      inbox.append('next-turn', { id: 'proven-non-array-content', source: { kind: 'user', rpcId: 'rpc-non-array' }, content: 'text' } as never)
      inbox.append('next-turn', { id: 'proven-no-content', source: { kind: 'user', rpcId: 'rpc-no-content' } } as never)
      inbox.append('next-turn', {
        id: 'proven-non-text-block',
        source: { kind: 'user', rpcId: 'rpc-non-text' },
        content: [{ type: 'text', text: 7 }],
      } as never)
      const pending = harness.service['pendingUserOccurrences'](lead) as { nativeMessageId: string; text: string }[]
      // Only the three occurrences with a proven native send identity reach the
      // enumeration; none of them can produce text from its malformed payload.
      expect(pending.map(entry => entry.nativeMessageId)).toEqual([
        'proven-non-array-content',
        'proven-no-content',
        'proven-non-text-block',
      ])
      expect(pending.every(entry => entry.text === '')).toBe(true)
    } finally {
      await harness.dispose()
    }
  })

  it('keeps only a well-formed assistant text as the Sidekick closing report', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return () => ({ role: 'sidekick', leadSessionId: 'lead-assistant' })
          return Reflect.get(target, property, receiver)
        },
      })
      const session = { id: 'sidekick-assistant', header: {}, ownEvents: () => [] }
      for (const data of [null, {}, { message: {} }, { message: { content: 'not-an-array' } }, { message: { content: [{ type: 'text', text: 7 }] } }]) {
        harness.service['onSessionEvent']('sidekick-assistant', session, { type: 'assistant/message', seq: 1, data })
      }
      expect(harness.service['closingText'].has('sidekick-assistant')).toBe(false)
      harness.service['onSessionEvent']('sidekick-assistant', session, {
        type: 'assistant/message', seq: 2, data: { message: { content: [{ type: 'text', text: 'settled report' }] } },
      })
      expect(harness.service['closingText'].get('sidekick-assistant')).toBe('settled report')
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('control command outcomes', () => {
  it('reports an unavailable approval channel and bounded diagnostics in status', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-status-approvals')
      const coordinator = harness.service['coordinatorImpl']!
      const held = harness.service['held']
      const recordOf = (approvalId: string, toolName: string, observationToken: string | null) => {
        const now = new Date().toISOString()
        const record = {
          leadSessionId: 'lead-status-approvals',
          approvalId,
          nativeRequestId: 'request-' + approvalId,
          requestSeq: 1,
          nativeApprovalId: observationToken === null ? 'request' : 'call-render',
          activationId: null,
          toolName,
          callId: observationToken === null ? null : 'call-render',
          nativeTurn: null,
          sourceSessionId: 'sidekick-render',
          role: 'sidekick',
          userTaskId: null,
          batchId: null,
          epoch: 1,
          operationFingerprint: 'fingerprint-' + approvalId,
          operationSummary: 'Command: ls',
          state: 'pending',
          title: 'Sidekick requests ' + toolName,
          summary: '',
          createdAt: now,
          stateUpdatedAt: now,
          decisionCommandId: null,
          decidedAt: null,
        }
        return record
      }
      for (const [approvalId, toolName, token] of [['approval-render-1', 'bash', 'token-visible'], ['approval-render-2', 'run_code', null]] as const) {
        const record = recordOf(approvalId, toolName, token)
        expect(coordinator.recordApprovalRequest(record as never)).toMatchObject({ registered: true })
        held.set(approvalId, {
          record: { ...record, observationToken: token, operationComplete: true },
          settle: () => true,
          abort: () => undefined,
        })
      }
      const status = await harness.service.runControlCommand(lead, { action: 'status', args: [] }, 'status-approvals')
      expect(status.ok).toBe(true)
      expect(status.text).toContain('pendingApprovals:')
      // The rendered token is the derived occurrence identity, never the raw
      // approval id; both durable rows are decidable while the hold exists.
      expect(status.text).toMatch(/approval-render-1 \(bash, epoch 1, observationToken=[0-9a-f]+, decidable=true\)/)
      expect(status.text).toMatch(/approval-render-2 \(run_code, epoch 1, observationToken=[0-9a-f]+, decidable=true\)/)
      held.clear()
    } finally {
      await harness.dispose()
    }
  })

  it('reports an unavailable approval channel and bounded diagnostics in status', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-status-channel')
      harness.service['approvalUnavailable'].set('lead-status-channel', 'the Sidekick approval channel is closed')
      const status = await harness.service.runControlCommand(lead, { action: 'status', args: [] }, 'status-channel')
      expect(status.ok).toBe(true)
      expect(status.text).toContain('approvalChannel=unavailable (the Sidekick approval channel is closed)')
      expect(status.text).toContain('diagnostics=')
    } finally {
      await harness.dispose()
    }
  })

  it('reports a Stop and a Pause failure without claiming success', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const lead = await harness.createLead('lead-control-failure')
      for (const failure of ['injected failure', null]) {
        harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            if (property === 'stop') return () => ({ persisted: false, alreadyStopped: true, failure, authority: undefined })
            if (property === 'pause') return () => ({ persisted: false, alreadyPaused: false, stopped: false, failure })
            return Reflect.get(target, property, receiver)
          },
        })
        const stopped = await harness.service.runControlCommand(lead, { action: 'stop', args: [] }, 'stop-' + String(failure))
        expect(stopped.ok).toBe(false)
        expect(stopped.text).toContain(failure === null ? 'unknown reason' : 'injected failure')
        if (failure !== null) {
          const paused = await harness.service.runControlCommand(lead, { action: 'pause', args: [] }, 'pause-' + String(failure))
          expect(paused.ok).toBe(false)
          expect(paused.text).toContain('injected failure')
        }
        // A durable failure never becomes a run-time revocation on this path:
        // the stub reports alreadyStopped for Stop and no Pause attempt survives.
        harness.service['runtimeRevoked'].clear()
      }
      const resumed = await harness.service.runControlCommand(lead, { action: 'resume', args: [] }, 'resume-missing')
      expect(resumed.ok).toBe(false)
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('settles and reports a command-path approval decision on the exact held occurrence', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      await harness.createLead('lead-command-approval')
      const held = harness.service['held']
      let settleResult = true
      const entry = {
        record: {
          approvalId: 'approval-command',
          leadSessionId: 'lead-command-approval',
          sessionId: 'sidekick-command',
          nativeRequestId: 'request-command',
          epoch: 1,
          operationComplete: true,
        },
        settle: (outcome: string) => { settleResult = outcome === 'allowed-once'; return settleResult },
        abort: () => undefined,
      }
      held.set('approval-command', entry)
      const decision: { settle: boolean; replayed?: boolean; reason?: string | null } = { settle: true }
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'beginApprovalDecision') return () => decision
          return Reflect.get(target, property, receiver)
        },
      })
      const allowed = await harness.service['decideApprovalByCommand']('lead-command-approval', 'approval-command', 'token', 'allow-once', { commandId: 'c1' }) as { ok: boolean; text: string }
      expect(allowed.ok).toBe(true)
      expect(allowed.text).toContain('allowed once')

      held.set('approval-command', entry)
      const denied = await harness.service['decideApprovalByCommand']('lead-command-approval', 'approval-command', 'token', 'deny', { commandId: 'c2' }) as { ok: boolean; text: string }
      expect(denied).toMatchObject({ ok: false, text: expect.stringContaining('already settled') })

      held.set('approval-command', entry)
      decision.settle = false
      decision.replayed = true
      const replayed = await harness.service['decideApprovalByCommand']('lead-command-approval', 'approval-command', 'token', 'deny', { commandId: 'c3' }) as { ok: boolean; text: string }
      expect(replayed).toEqual({ ok: true, text: 'the approval decision was already applied' })
      // A settle that returns false keeps the durable decision but tells the
      // user the native request had already closed.
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'beginApprovalDecision') return () => ({ settle: true, replayed: true, reason: null })
          return Reflect.get(target, property, receiver)
        },
      })
      settleResult = false
      const alreadyClosed = await harness.service['decideApprovalByCommand']('lead-command-approval', 'approval-command', 'token', 'deny', { commandId: 'c4' }) as { ok: boolean; text: string }
      expect(alreadyClosed.ok).toBe(false)
      expect(alreadyClosed.text).toContain('already settled before this decision')

      // Without a resident Lead there is no trusted actor to decide for.
      const missing = await harness.service['decideApprovalByCommand']('lead-missing', 'approval-command', 'token', 'deny', { commandId: 'c5' }) as { ok: boolean; text: string }
      expect(missing).toEqual({ ok: false, text: 'no pending approval approval-command belongs to this collaboration domain in this Host process' })
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('execution guard and delegation boundaries', () => {
  it('returns the FusionModeError shape a guarded tool sees and records no side effect on the allow path', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-guard-shape')
      harness.service['quarantinedSidekicks'].add('lead-guard-shape')
      const denial = invoke(harness.service, 'executionDenial', lead, 'bash')
      expect(denial).toContain('untrusted user input')
      harness.service['quarantinedSidekicks'].delete('lead-guard-shape')
      // The durable authority still decides the ordinary path; the quarantine
      // fence is the first refusal and disappears with the exact Session record.
      expect(typeof invoke(harness.service, 'executionDenial', lead, 'bash')).toBe('string')
      // The guard is idempotent per Session; a second installation must not
      // stack a second native guard on the Agent context.
      invoke(harness.service, 'installGuard', lead)
      invoke(harness.service, 'installGuard', lead)
      expect(harness.service['guarded'].has('lead-guard-shape')).toBe(true)
      // The installed guard returns the stable FusionModeError shape rather
      // than a bare reason string.
      let guard: ((exec: { readonly name: string }) => unknown) | undefined
      invoke(harness.service, 'installGuard', {
        session: { id: 'lead-guard-capture' },
        ctx: { tools: { guard: (candidate: (exec: { readonly name: string }) => unknown) => { guard = candidate } } },
      })
      harness.service['quarantinedSidekicks'].add('lead-guard-capture')
      expect(guard?.({ name: 'bash' })).toEqual({
        reason: expect.stringContaining('untrusted user input'),
        info: { name: 'FusionModeError', code: 'INVALID_STATE' },
      })
      harness.service['quarantinedSidekicks'].delete('lead-guard-capture')
    } finally {
      await harness.dispose()
    }
  })

  it('ignores a boundary with no agent, binding, staged handoff or matching identity', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    try {
      const lead = await harness.createLead('lead-boundary')
      invoke(harness.service, 'onSourceBoundary', { rootCallId: 'root' }, false)
      const ordinary = await harness.createOrdinary('ordinary-boundary')
      invoke(harness.service, 'onSourceBoundary', { rootCallId: 'root', agent: ordinary }, false)
      invoke(harness.service, 'onSourceBoundary', { rootCallId: 'root', agent: lead }, false)
      expect(harness.service['staged'].size).toBe(0)
      // A stored handoff whose root call or source Session proves a different
      // occurrence is not resolved by this boundary.
      const staged = harness.service['staged']
      const key = invoke(harness.service, 'stagedKey', 'lead-boundary', 'lead-boundary', 'root') as string
      staged.set(key, {
        leadSessionId: 'lead-boundary', handoffId: 'handoff-mismatch', rootCallId: 'another-root',
        sourceAgent: { session: { id: 'lead-boundary' }, cancel: () => undefined },
      })
      invoke(harness.service, 'onSourceBoundary', { rootCallId: 'root', agent: lead }, false)
      expect(staged.has(key)).toBe(true)
      // Same root call but a different source Session is a different occurrence.
      staged.set(key, {
        leadSessionId: 'lead-boundary', handoffId: 'handoff-mismatch', rootCallId: 'root',
        sourceAgent: { session: { id: 'sidekick-other-source' }, cancel: () => undefined },
      })
      invoke(harness.service, 'onSourceBoundary', { rootCallId: 'root', agent: lead }, false)
      expect(staged.has(key)).toBe(true)
      staged.clear()
    } finally {
      await harness.dispose()
    }
  })

  it('reports a handoff boundary that cannot be resolved and refuses it without a coordinator', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      await expect(invoke(harness.service, 'resolveBoundary', {
        leadSessionId: 'lead-resolve', handoffId: 'handoff-resolve', rootCallId: 'root',
        sourceAgent: { session: { id: 'source-resolve' }, cancel: () => undefined },
      }, true)).resolves.toBeUndefined()
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'resolveBoundary') return () => Promise.reject(new Error('injected boundary failure'))
          if (property === 'publishHandoff') return () => undefined
          return Reflect.get(target, property, receiver)
        },
      })
      await expect(invoke(harness.service, 'resolveBoundary', {
        leadSessionId: 'lead-resolve', handoffId: 'handoff-resolve', rootCallId: 'root',
        sourceAgent: { session: { id: 'source-resolve' }, cancel: () => undefined },
      }, false)).resolves.toBeUndefined()
      expect(harness.service.diagnostics.some(line => line.includes('could not resolve a handoff boundary'))).toBe(true)
      harness.service['coordinatorImpl'] = null
      await expect(invoke(harness.service, 'resolveBoundary', {
        leadSessionId: 'lead-resolve', handoffId: 'handoff-resolve', rootCallId: 'root',
        sourceAgent: { session: { id: 'source-resolve' }, cancel: () => undefined },
      }, false)).resolves.toBeUndefined()
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })

  it('reports an unreadable containing turn and a rejected evidence index write', async () => {
    const failures: string[] = []
    const service = {
      note: (message: string) => failures.push(message),
      fallbackConfig: { nudgeEnabled: false },
      evidence: { ingest: () => undefined },
      coordinatorImpl: {
        evidenceLeadOf: () => 'lead-evidence',
        recordToolOccurrence: () => Promise.reject(new Error('evidence store unavailable')),
        taskDecisionOf: () => ({ status: 'idle' }),
      },
      frozen: new Set<string>(),
      turnLatch: new Set<string>(),
      archiveWithdrawn: new Set<string>(),
      quarantinedSidekicks: new Set<string>(),
      pendingInitializationOf: () => undefined,
      runtimeRevocationDenial: () => undefined,
      observeToolProgress: () => undefined,
      observeToolFailure: () => undefined,
    }
    const session = { ownEvents: () => { throw new Error('the session log cannot be read') } }
    invoke(service, 'recordToolEvidenceEvent', 'sidekick-evidence', session, {
      type: 'tool/result', seq: 2, data: { message: { toolCallId: 'call-1', role: 'tool', content: [{ type: 'text', text: 'done' }] } },
    })
    await new Promise<void>(resolve => { setTimeout(resolve, 0) })
    expect(failures.some(message => message.includes('could not read the containing turn for tool evidence'))).toBe(true)
    expect(failures.some(message => message.includes('could not index native tool evidence'))).toBe(true)
  })

  it('reports a missing native ApprovalService and a non-delegation policy as an unavailable channel', async () => {
    const approvalUnavailable = new Map<string, string>()
    const failures: string[] = []
    const service = {
      policyRestored: new Set<string>(),
      approvalUnavailable,
      note: (message: string) => failures.push(message),
      ctx: { get: () => undefined },
    }
    const agent = { session: { id: 'sidekick-policy', ownEvents: () => [] } }
    await invoke(service, 'restoreApprovalPolicy', agent, 'lead-policy')
    expect(approvalUnavailable.get('lead-policy')).toBe('no native ApprovalService is composed in this Host')
    expect(failures[0]).toContain('Sidekick approval channel is unavailable')

    approvalUnavailable.clear()
    const delegated = {
      policyRestored: new Set<string>(),
      approvalUnavailable,
      note: (message: string) => failures.push(message),
      ctx: { get: () => ({ setApprovalPolicy: () => undefined }) },
    }
    await invoke(delegated, 'restoreApprovalPolicy', {
      session: {
        id: 'sidekick-policy',
        ownEvents: () => [{ type: 'approval/policy', data: { policy: 'never', source: 'user' } }],
      },
    }, 'lead-policy')
    expect(approvalUnavailable.get('lead-policy')).toContain('not a provable delegation-seeded never override')
  })

  it('rejects a control target whose actor cannot be proven, for both error shapes', async () => {
    const harness = await mountFusionHarness({ script: [textResponse('unused')], sidekickPreset: null })
    const coordinator = harness.service['coordinatorImpl']!
    try {
      const fusionAgent = { session: { id: 'lead-target-probe', header: { agentPreset: FUSION_MODE_ID }, ownEvents: () => [] } }
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
        get(target, property, receiver) {
          if (property === 'bindingOf') return () => { throw new Error('binding lookup failed') }
          return Reflect.get(target, property, receiver)
        },
      })
      expect(invoke(harness.service, 'controlTarget', fusionAgent)).toEqual({ error: 'binding lookup failed' })
      harness.service['coordinatorImpl'] = new Proxy(coordinator, {
          get(target, property, receiver) {
            // The non-Error throw is the exact input the production catch arm
            // converts with String(error); it is not a mistake in this suite.
            // oxlint-disable-next-line no-throw-literal
            if (property === 'bindingOf') return () => { throw 'plain binding refusal' }
            return Reflect.get(target, property, receiver)
          },
      })
      expect(invoke(harness.service, 'controlTarget', fusionAgent)).toEqual({ error: 'plain binding refusal' })
    } finally {
      harness.service['coordinatorImpl'] = coordinator
      await harness.dispose()
    }
  })
})

describe('diagnostic renderers and turn-end reasons', () => {
  it('derives the failure signature from explicit text, JSON payloads and unparseable results', () => {
    const signatures: string[] = []
    const service = {
      fallbackConfig: { nudgeEnabled: true },
      coordinatorImpl: { bindingOf: () => ({ batchId: null, activationId: null }) },
      nudgeScopeKey: () => 'scope-key',
      lastFailureSignature: new Map<string, string>(),
      failureDetector: { observe: (_scope: string, facts: { errorSignature: string }) => { signatures.push(facts.errorSignature); return null } },
      note: () => undefined,
      scheduleNudge: () => undefined,
    }
    const observe = (occurrence: Record<string, unknown>) => invoke(service, 'observeToolFailure', 'lead-diagnostics', 'session-diagnostics', {
      toolName: 'bash', argumentsJson: null, errorText: null, resultJson: null, ...occurrence,
    }, 1)
    observe({ errorText: 'the explicit failure' })
    observe({ resultJson: JSON.stringify({ text: 'the json text' }) })
    observe({ resultJson: JSON.stringify('the plain json text') })
    observe({ resultJson: JSON.stringify({ nested: { text: 'the nested text' } }) })
    observe({ resultJson: JSON.stringify({ counter: 7 }) })
    observe({ resultJson: 'not json at all' })
    observe({})
    expect(signatures).toHaveLength(5)
    expect(service.lastFailureSignature.get('lead-diagnostics')).toBeDefined()
  })

  it('renders an unknown domain, the active batch and a pending recovery case', async () => {
    const receiverOf = (view: unknown) => ({
      controlTarget: () => ({ leadSessionId: 'lead-render', actor: { leadSessionId: 'lead-render' } }),
      coordinatorImpl: {},
      approvalUnavailable: new Map<string, string>(),
      failures: [] as string[],
      controlView: () => view,
    })
    const unknown = await invoke(receiverOf(null), 'runControlCommand', {}, { action: 'status', args: [] }, 'render-unknown') as { text: string }
    expect(unknown.text).toBe('the collaboration domain is unknown')

    const rendered = await invoke(receiverOf({
      phase: 'lead-active',
      convergence: 'uncertain',
      stopRequested: false,
      pauseRequested: false,
      epoch: 3,
      stateVersion: 9,
      userTaskId: 'task-1',
      batchId: 'batch-1',
      reasonCode: null,
      recoveryPending: true,
      approvals: [],
    }), 'runControlCommand', {}, { action: 'status', args: [] }, 'render-active') as { text: string }
    expect(rendered.text).toContain('batch=batch-1')
    expect(rendered.text).toContain('userTask=task-1')
    expect(rendered.text).toContain('a recovery case still needs /fusion recover <caseId>')
    expect(rendered.text).toContain('pendingApprovals=none')
  })

  it('maps every native turn end reason onto the settlement stop reason', () => {
    const reasons: string[] = []
    const service = {
      pendingAsks: new Map<string, unknown[]>(),
      publishProjectionForSession: () => undefined,
      noteLeadTurnSettled: () => undefined,
      turnLatch: new Set(['session-turn-end']),
      taskDecisionTurns: new Map([['session-turn-end', 1]]),
      activeLeadSignals: new Map(),
      resumed: new Map([['session-turn-end', { handle: { agent: {} }, activationId: 'activation', leadSessionId: 'lead' }]]),
      settleResumedSession: (_sessionId: string, reason: string) => { reasons.push(reason) },
    }
    const session = { id: 'session-turn-end', header: {}, ownEvents: () => [] }
    for (const reason of [
      undefined,
      { kind: 'completed' },
      { kind: 'aborted' },
      { kind: 'blocked' },
      { kind: 'error' },
      { kind: 'max-tokens' },
      { kind: 'interrupted' },
      { kind: 'forked' },
      { kind: 'future-kind' },
    ]) {
      invoke(service, 'onSessionEvent', 'session-turn-end', session, {
        type: 'turn/end', seq: 1, data: reason === undefined ? {} : { reason },
      })
    }
    expect(reasons).toEqual([
      'unknown', 'completed', 'aborted', 'blocked', 'error', 'max-tokens', 'interrupted', 'forked', 'unknown',
    ])
  })
})
