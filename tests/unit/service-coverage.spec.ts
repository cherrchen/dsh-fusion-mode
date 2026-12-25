/**
 * Approval operation facts are rendered one line per fact.
 *
 * A native Windows path must stay readable, while control characters — and the
 * visible glyphs this renderer itself introduces — must be escaped so a rendered
 * fact can never counterfeit a second fact line. Only the operation-facts
 * resolver is exercised here; the rendering is applied at its public boundary.
 *
 * @module tests/unit/service-coverage
 */

import { describe, expect, it } from 'vitest'
import DshFusionPresetService, { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'

/** Resolve the operation facts of one bash call whose command is `command`. */
function bashFacts(command: string) {
  const events: OperationEventView[] = [
    { type: 'turn/start', seq: 1, data: {} },
    { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command }) } },
  ]
  return resolveOperationFacts(events, { callId: 'call-1', seq: 3, nativeTurn: '1' }, 'bash', '/tmp/project')
}

describe('approval operation fact rendering', () => {
  it('makes control characters and introduced glyphs visible instead of breaking the line', () => {
    const command = 'echo a\nb\rc\td\u0001e\u007ff\u2028g\u202eh\u27e8i\u23cej\u240dk\u21e5l'
    const facts = bashFacts(command)
    expect(facts).not.toBeNull()
    const rendered = facts!.facts.find(fact => fact.label === 'Command')!.value
    expect(rendered).toBe(
      'echo a\u23ceb\u240dc\u21e5d\u27e8U+0001\u27e9e\u27e8U+007F\u27e9f\u27e8U+2028\u27e9g\u27e8U+202E\u27e9h\u27e8U+27E8\u27e9i\u27e8U+23CE\u27e9j\u27e8U+240D\u27e9k\u27e8U+21E5\u27e9l',
    )
    // Exactly the two facts (command and workdir) remain two summary lines.
    expect(facts!.summary.split('\n')).toHaveLength(2)
    expect(facts!.summary.split('\n')[0]).toBe('Command: ' + rendered)
  })

  it('keeps ordinary text, including native Windows separators, verbatim', () => {
    const facts = bashFacts('cd C:\\work && echo ok')
    expect(facts!.facts[0]!.label).toBe('Command')
    expect(facts!.facts[0]!.value).toBe('cd C:\\work && echo ok')
  })
})

describe('service failure and redaction edge coverage', () => {
  it('redacts Error and non-Error route resolution failures without hiding the refusal', async () => {
    const credential = 'sk-routeResolutionCanary'
    const resolveSessionRoute = (DshFusionPresetService.prototype as never as Record<string, unknown>).resolveSessionRoute as (...args: unknown[]) => Promise<{ error?: string }>
    const serviceOf = (failure: unknown) => ({
      ctx: {
        get: (name: string) => name === 'llm'
          ? { resolveCallConfig: () => Promise.reject(failure) }
          : undefined,
      },
    })
    const errorFailure = await resolveSessionRoute.call(serviceOf(new Error('provider refused ' + credential)), 'mock', 'missing-model', undefined, undefined)
    expect(errorFailure.error).toContain('provider refused [redacted]')
    expect(errorFailure.error).not.toContain(credential)
    const stringFailure = await resolveSessionRoute.call(serviceOf('plain provider refusal ' + credential), 'mock', 'missing-model', 'high', undefined)
    expect(stringFailure.error).toContain('plain provider refusal [redacted]')
    expect(stringFailure.error).not.toContain(credential)
  })

  it('keeps startup cleanup recovery reporting quiet for zero and visible for recovered or failed intents', () => {
    const infos: string[] = []
    const warnings: string[] = []
    const failures: string[] = []
    const service = {
      failures,
      ctx: { logger: { info: (message: string) => infos.push(message), warn: (message: string) => warnings.push(message) } },
      note(message: string) {
        failures.push(message)
        warnings.push(message)
      },
    }
    const recoveredMethod = (DshFusionPresetService.prototype as never as Record<string, unknown>).noteRecoveredOrphanArtifactCleanups as (...args: unknown[]) => void
    const failureMethod = (DshFusionPresetService.prototype as never as Record<string, unknown>).noteOrphanArtifactCleanupRecoveryFailure as (...args: unknown[]) => void
    recoveredMethod.call(service, 0)
    expect(infos).toEqual([])
    recoveredMethod.call(service, 2)
    expect(infos).toEqual(['fusion mode: completed 2 user-authorized orphan artifact cleanup intent(s) after restart'])
    failureMethod.call(service, new Error('restart cleanup failed'))
    expect(failures[0]).toContain('could not finish a user-authorized orphan artifact cleanup after restart')
    expect(warnings.at(-1)).toContain('restart cleanup failed')
  })

  it('redacts storage logger errors and final session flush failures', async () => {
    const credential = 'sk-storageFlushCanary'
    const errors: string[] = []
    const warnings: string[] = []
    const storageLogger = (DshFusionPresetService.prototype as never as Record<string, unknown>).storageLogger as (...args: unknown[]) => { error(message: string): void }
    const logger = storageLogger.call({ ctx: { logger: { error: (message: string) => errors.push(message) } } })
    logger.error('database flush failed with ' + credential)
    expect(errors[0]).toContain('[redacted]')
    expect(errors[0]).not.toContain(credential)

    const flushSession = (DshFusionPresetService.prototype as never as Record<string, unknown>).flushSession as (...args: unknown[]) => Promise<void>
    await flushSession.call({
      ctx: {
        get: (name: string) => name === 'sessions' ? { flush: () => Promise.reject(new Error('flush failed with ' + credential)) } : undefined,
        logger: { warn: (message: string) => warnings.push(message) },
      },
    }, { session: { id: 'session-flush' } })
    expect(warnings[0]).toContain('flush failed with [redacted]')
    expect(warnings[0]).not.toContain(credential)
    await flushSession.call({ ctx: { get: () => undefined, logger: { warn: (message: string) => warnings.push(message) } } }, { session: { id: 'session-no-service' } })
    expect(warnings).toHaveLength(1)
  })

  it('builds an approval record with an empty summary when the native request carries no reason', async () => {
    const holdApproval = (DshFusionPresetService.prototype as never as Record<string, unknown>).holdApproval as (...args: unknown[]) => Promise<unknown>
    const sessionId = 'sidekick-no-reason'
    const captured: { summary?: string }[] = []
    const coordinator = {
      bindingOf: () => ({ role: 'sidekick', leadSessionId: 'lead-no-reason', activationId: null, userTaskId: null, batchId: null }),
      evaluateApprovalRequest: () => ({ allowed: true }),
      authorityOf: () => ({ epoch: 7 }),
      recordApprovalRequest: (record: { summary?: string }) => {
        captured.push(record)
        return { registered: false, status: 'terminal', reason: 'test terminal registration' }
      },
    }
    const service = {
      coordinatorImpl: coordinator,
      pendingAsks: new Map([[sessionId, [{ nativeRequestId: 'request-no-reason', toolName: 'bash', callId: 'call-1', seq: 3, nativeTurn: null }]]]),
      takeAsk: () => ({ nativeRequestId: 'request-no-reason', toolName: 'bash', callId: 'call-1', seq: 3, nativeTurn: null }),
      turnSeqOf: new Map(),
      approvalUnavailable: new Map(),
      failures: [] as string[],
      note(message: string) { this.failures.push(message) },
      publishProjection: () => undefined,
    }
    const session = {
      id: sessionId,
      header: { cwd: '/tmp/project' },
      ownEvents: () => [
        { type: 'turn/start', seq: 1, data: {} },
        { type: 'tool/call', seq: 2, data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: 'echo ok' }) } },
      ],
    }
    const outcome = await holdApproval.call(service, 'lead-no-reason', {
      agent: { session },
      toolName: 'bash',
      callId: 'call-1',
      reason: undefined,
      signal: undefined,
    })
    expect(outcome).toBe('unavailable')
    expect(captured).toHaveLength(1)
    expect(captured[0]!.summary).toBe('')
  })
})
