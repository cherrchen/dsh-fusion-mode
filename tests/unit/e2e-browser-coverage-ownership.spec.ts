/**
 * Coverage for the ProcessOwnership verification edges and the CDP text-click
 * helper.
 *
 * Every case drives a fake inspector: no real process is observed or signalled.
 * The real-fixture lifecycle evidence stays in `e2e-process-ownership.spec.ts`
 * and `e2e-browser-lifecycle.spec.ts`.
 *
 * @module tests/unit/e2e-browser-coverage-ownership
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CdpSession } from '../../scripts/e2e/cdp.mjs'
import { ProcessOwnership } from '../../scripts/e2e/browser.mjs'
import { createFakeInspector, createFakeSignalSink } from '../fixtures/e2e-chrome/fake-process-inspector.mjs'

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')!

/** Override the runtime platform for one case. */
function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}

afterEach(() => {
  Object.defineProperty(process, 'platform', platformDescriptor)
})

describe('ProcessOwnership verification edges', () => {
  it('refuses a handle-backed child whose instance id changed', () => {
    const fake = createFakeInspector()
    fake.setProcess(4242, { alive: true, startTime: 't1', instanceId: 'id-a', argv: ['chrome'] })
    const ownership = new ProcessOwnership({ inspector: fake.inspector, isMainChildExited: () => false })
    ownership.observeChild(4242)
    fake.setProcess(4242, { alive: true, startTime: 't1', instanceId: 'id-b', argv: ['chrome'] })
    const result = ownership.verify(4242)
    expect(result.status).toBe('unverified')
    expect(result.reason).toContain('instance id changed')
  })

  it('refuses a lineage descendant without a recorded strong instance id', () => {
    const fake = createFakeInspector()
    fake.setProcess(500, { alive: true, startTime: 't1', instanceId: null, parentPid: 1, argv: ['helper'] })
    const ownership = new ProcessOwnership({ inspector: fake.inspector })
    ownership.adopt({ pid: 500, startTime: 't1', instanceId: null, origin: 'descendant', proof: 'lineage' })
    const result = ownership.verify(500)
    expect(result.status).toBe('unverified')
    expect(result.reason).toContain('no recorded strong instance id')
  })

  it('requires the durable root to carry the exact profile directory', () => {
    const fake = createFakeInspector()
    const ownership = new ProcessOwnership({ inspector: fake.inspector })
    ownership.adoptMain({ pid: 600, startTime: 't1', instanceId: 'id', token: '/profile' })
    const argvCases: Array<[string[], boolean]> = [
      [['chrome', '--user-data-dir=/other'], false],
      [['chrome'], false],
      [['chrome', '--user-data-dir=/a', '--user-data-dir=/b'], false],
      [['chrome', '--user-data-dir=/profile'], true],
    ]
    for (const [argv, verified] of argvCases) {
      fake.setProcess(600, { alive: true, startTime: 't1', instanceId: 'id', parentPid: 1, argv })
      const result = ownership.verify(600)
      expect(result.status, JSON.stringify(argv)).toBe(verified ? 'verified' : 'unverified')
    }
  })

  it('proves a lineage descendant by argv when no foreign profile directory is present', () => {
    const fake = createFakeInspector()
    const ownership = new ProcessOwnership({ inspector: fake.inspector })
    ownership.adopt({ pid: 700, startTime: 't1', instanceId: 'id', token: '/profile', origin: 'descendant', proof: 'lineage' })
    const argvCases: Array<[string[], string]> = [
      [['helper', '--user-data-dir=/a', '--user-data-dir=/b'], 'unverified'],
      [['helper', '--user-data-dir=/foreign'], 'unverified'],
      [['helper'], 'verified'],
      [['helper', '--user-data-dir=/profile'], 'verified'],
    ]
    for (const [argv, status] of argvCases) {
      fake.setProcess(700, { alive: true, startTime: 't1', instanceId: 'id', parentPid: 1, argv })
      const result = ownership.verify(700)
      expect(result.status, JSON.stringify(argv)).toBe(status)
    }
    expect(ownership.verify(700).reason).toBeNull()
  })

  it('treats an unrecorded group member as unknown and a missing batch identity as unverifiable', () => {
    const inspector = {
      listGroup: () => ({ available: true, pids: [200, 201], reason: null }),
      readIdentity: () => ({ available: true, alive: true, startTime: 't1', parentPid: 1, instanceId: 'id', argv: ['helper'], commandLine: 'helper', reason: null }),
      readIdentities: () => new Map(),
    }
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector, signalSink: sink, pgid: 200 })
    ownership.adopt({ pid: 200, startTime: 't1', instanceId: 'id', origin: 'descendant', proof: null })
    const decision = ownership.escalate('SIGTERM')
    expect(decision.enumerationAvailable).toBe(true)
    expect(decision.signalledPids).toEqual([])
    expect(decision.unverifiedPids).toEqual([200, 201])
    expect(decision.warnings.length).toBeGreaterThan(0)
    expect(sink.signals).toEqual([])
  })

  it('audits and escalates without a recorded process group', () => {
    const fake = createFakeInspector()
    const ownership = new ProcessOwnership({ inspector: fake.inspector })
    expect(ownership.listGroup()).toEqual({ available: true, pids: [], reason: null })
    const audit = ownership.audit()
    expect(audit).toMatchObject({ enumerationAvailable: true, groupPids: [], verifiedPids: [], mainStatus: 'unknown' })
    const decision = ownership.escalate('SIGKILL')
    expect(decision.mode).toBe('none')
    expect(decision.signalledPids).toEqual([])
    expect(decision.enumerationAvailable).toBe(true)
  })

  it('never signals a pid that changes between the two verification rounds', () => {
    let reads = 0
    const inspector = {
      listGroup: () => ({ available: true, pids: [800], reason: null }),
      readIdentity: () => {
        reads += 1
        return {
          available: true,
          alive: true,
          startTime: 't1',
          parentPid: 1,
          instanceId: reads <= 1 ? 'id' : 'changed',
          argv: ['helper'],
          commandLine: 'helper',
          reason: null,
        }
      },
    }
    const sink = createFakeSignalSink()
    const ownership = new ProcessOwnership({ inspector, signalSink: sink, pgid: 800 })
    ownership.adopt({ pid: 800, startTime: 't1', instanceId: 'id', origin: 'descendant', proof: 'lineage' })
    const decision = ownership.escalate('SIGTERM')
    expect(decision.signalledPids).toEqual([])
    expect(sink.signals).toEqual([])
    expect(reads).toBeGreaterThanOrEqual(2)
  })

  it('captures a live Windows lineage descendant once its parent proves out', () => {
    setPlatform('win32')
    const token = '/tmp/coverage-profile'
    const identities = new Map<number, any>([
      [1000, { available: true, alive: true, startTime: 'p1', parentPid: 1, instanceId: 'pi1', argv: ['parent'], commandLine: 'parent', reason: null }],
      [1001, { available: true, alive: true, startTime: 'c1', parentPid: 1000, instanceId: 'ci1', argv: ['helper', '--user-data-dir=' + token], commandLine: 'helper', reason: null }],
      [1002, { available: true, alive: true, startTime: 'c2', parentPid: 424242, instanceId: 'ci2', argv: ['helper', '--user-data-dir=' + token], commandLine: 'helper', reason: null }],
    ])
    const inspector = {
      listGroup: () => ({ available: true, pids: [1000, 1001, 1002], reason: null }),
      readIdentity: (pid: number) => identities.get(pid) ?? { available: true, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null },
      readIdentities: (pids: number[]) => new Map(pids.filter(pid => identities.has(pid)).map(pid => [pid, identities.get(pid)])),
    }
    const ownership = new ProcessOwnership({ inspector, pgid: 1000, token, isMainChildExited: () => false })
    ownership.observeChild(1000)
    const verified = ownership.snapshotVerified()
    expect(verified.map(record => record.pid).sort((left, right) => left - right)).toEqual([1000, 1001])
    expect(ownership.records.find(record => record.pid === 1001)?.proof).toBe('lineage')
  })

  it('refuses to capture a lineage descendant while its parent is unverified', () => {
    const token = '/tmp/coverage-profile'
    const fake = createFakeInspector()
    fake.setProcess(3000, { alive: true, startTime: 'p1', parentPid: 1, instanceId: 'pi1', argv: ['parent'] })
    fake.setProcess(3001, { alive: true, startTime: 'c1', parentPid: 3000, instanceId: 'ci1', argv: ['helper', '--user-data-dir=' + token] })
    fake.setGroup(3000, [3000, 3001])
    const ownership = new ProcessOwnership({ inspector: fake.inspector, pgid: 3000, token, isMainChildExited: () => false })
    ownership.observeChild(3000)
    fake.setProcess(3000, { alive: true, startTime: 'p1', parentPid: 1, instanceId: 'pi2', argv: ['parent'] })
    expect(ownership.snapshotVerified()).toEqual([])
    expect(ownership.records.some(record => record.pid === 3001)).toBe(false)
  })

  it('captures a live POSIX lineage descendant through a second identity read', () => {
    const token = '/tmp/coverage-profile'
    const fake = createFakeInspector()
    fake.setProcess(2000, { alive: true, startTime: 'p1', parentPid: 1, instanceId: 'pi1', argv: ['parent'] })
    fake.setProcess(2001, { alive: true, startTime: 'c1', parentPid: 2000, instanceId: 'ci1', argv: ['helper', '--user-data-dir=' + token] })
    fake.setGroup(2000, [2000, 2001])
    const ownership = new ProcessOwnership({ inspector: fake.inspector, pgid: 2000, token, isMainChildExited: () => false })
    ownership.observeChild(2000)
    const verified = ownership.snapshotVerified()
    expect(verified.map(record => record.pid).sort((left, right) => left - right)).toEqual([2000, 2001])
    expect(ownership.records.find(record => record.pid === 2001)?.proof).toBe('lineage')
  })
})

describe('CDP text click', () => {
  /** Build one session whose protocol surface is recorded instead of sent. */
  function makeSession(rect: { x: number; y: number } | null) {
    const session = new CdpSession() as any
    const evaluated: string[] = []
    const sent: Array<{ method: string; params: any }> = []
    session.evaluate = async (expression: string) => {
      evaluated.push(expression)
      return rect
    }
    session.send = async (method: string, params: any) => {
      sent.push({ method, params })
      return {}
    }
    return { session, evaluated, sent }
  }

  it('clicks the last element whose exact text matches one string', async () => {
    const { session, evaluated, sent } = makeSession({ x: 12, y: 34 })
    expect(await session.clickText('Continue')).toBe(true)
    expect(evaluated[0]).toContain('["Continue"]')
    expect(sent.map(entry => entry.method)).toEqual([
      'Input.dispatchMouseEvent',
      'Input.dispatchMouseEvent',
      'Input.dispatchMouseEvent',
    ])
    expect(sent[1].params).toMatchObject({ type: 'mousePressed', x: 12, y: 34, button: 'left', clickCount: 1 })
    expect(sent[2].params).toMatchObject({ type: 'mouseReleased', x: 12, y: 34 })
  })

  it('accepts localized text alternatives and reports a missing target', async () => {
    const { session, evaluated } = makeSession({ x: 1, y: 2 })
    expect(await session.clickText(['Continue', '继续'])).toBe(true)
    expect(evaluated[0]).toContain('["Continue","继续"]')
    const missing = makeSession(null)
    expect(await missing.session.clickText('Continue')).toBe(false)
    expect(missing.sent).toEqual([])
  })
})
