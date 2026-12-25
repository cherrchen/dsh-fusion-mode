/**
 * Host support modules: the preset rows, the barrel, archive admission, the
 * storage path, the domain command queue and the activation handle registry.
 *
 * Each of these is a small seam between a native subsystem and the collaboration
 * domain, so the oracles assert the observable native call (the section text,
 * the registered tools, the resolved path, the ordered command, the released
 * handle) rather than a call count.
 *
 * @module tests/unit/m8e-host-support
 */

import { afterEach, describe, expect, it } from 'vitest'
import * as barrel from '../../packages/host/src/index.ts'
import { basename, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { brandAs, FUSION_ROLE_SECTION, type FusionRole } from '../../packages/contracts/src/index.ts'
import { apply as applyRoleRow, parseConfig as parseRoleConfig } from '../../packages/host/src/role-row.ts'
import { apply as applyCollabToolsRow, parseConfig as parseCollabToolsConfig } from '../../packages/host/src/collab-tools-row.ts'
import { apply as applyModeRow, parseConfig as parseModeConfig } from '../../packages/host/src/mode.ts'
import { FusionModeError } from '../../packages/host/src/errors.ts'
import { FUSION_ARCHIVE_ACTIVITY_KIND, fusionArchiveActivityOf } from '../../packages/host/src/archive-admission.ts'
import { profileScopeOf, resolveDshHome, resolveFusionDatabasePath } from '../../packages/host/src/storage-path.ts'
import { DomainCommandQueue } from '../../packages/host/src/application/command-queue.ts'
import { ActivationHandleRegistry } from '../../packages/host/src/infrastructure/dsh/activation/handle-registry.ts'

describe('preset row configuration', () => {
  it('accepts exactly the two Fusion roles and refuses everything else', () => {
    expect(parseRoleConfig({ role: 'lead' })).toEqual({ role: 'lead' })
    expect(parseRoleConfig({ role: 'sidekick' })).toEqual({ role: 'sidekick' })
    expect(parseCollabToolsConfig({ role: 'lead' })).toEqual({ role: 'lead' })
    expect(() => parseRoleConfig(undefined)).toThrow(TypeError)
    expect(() => parseRoleConfig({ role: 'both' })).toThrow(TypeError)
    expect(() => parseCollabToolsConfig({ role: 'sidekick ' })).toThrow(TypeError)
  })

  it('registers the role protocol section of the composed role', () => {
    const sections: { name: string; text: string }[] = []
    const ctx = {
      effect: (create: () => unknown) => create(),
      systemPrompt: { section: (spec: { name: string; text: string }) => { sections.push(spec); return () => undefined } },
    }
    applyRoleRow(ctx as never, { role: 'sidekick' })
    expect(sections).toHaveLength(1)
    expect(sections[0]!.name).toBe(FUSION_ROLE_SECTION)
    expect(sections[0]!.text).toContain('Fusion Mode — Sidekick')
  })

  it('registers the role tool surface for as long as the row is mounted', () => {
    const registered: string[] = []
    let effectLabel: string | undefined
    const ctx = {
      dshFusionPreset: {},
      effect: (create: () => unknown, label: string) => { effectLabel = label; create() },
      tools: { register: (definition: { name: string }) => { registered.push(definition.name) } },
    }
    applyCollabToolsRow(ctx as never, { role: 'lead' })
    expect(effectLabel).toBe('fusion-mode.tools')
    expect(registered).toContain('collab_communicate')
    expect(registered).toContain('collab_handoff')
    expect(registered).toContain('collab_batch_abandon')
    expect(new Set(registered).size).toBe(registered.length)
  })

  it('rejects the retired mode routing configuration', () => {
    expect(parseModeConfig(undefined)).toEqual({})
    expect(parseModeConfig(null)).toEqual({})
    expect(parseModeConfig({})).toEqual({})
    expect(() => parseModeConfig([])).toThrow(TypeError)
    expect(() => parseModeConfig({ sidekick: 'mock/model' })).toThrow(TypeError)
    expect(() => parseModeConfig({ lead: 'mock/model' })).toThrow(TypeError)
    expect(() => parseModeConfig({ routing: {} })).toThrow(TypeError)
  })

  it('registers both presets as one effect and retires them in reverse order', async () => {
    const order: string[] = []
    const disposers: string[] = []
    const ctx = {
      effect: async (create: () => Promise<() => Promise<void>>) => {
        const dispose = await create()
        // The loader calls this disposer when the row unloads; do it now so the
        // teardown order is observable.
        await dispose()
        return dispose
      },
      agentPresets: {
        register: async (definition: { readonly id?: string; readonly name?: string }) => {
          const label = String(definition.id ?? definition.name)
          order.push(label)
          return async () => { disposers.push(label) }
        },
      },
    }
    await applyModeRow(ctx as never)
    expect(order.length).toBeGreaterThanOrEqual(2)
    // The effect disposer unwinds in reverse registration order.
    expect(disposers).toEqual([...order].reverse())
  })
})

describe('the side-effect free barrel row', () => {
  it('declares no injection and mounts nothing', () => {
    expect(barrel.inject).toEqual([])
    expect(barrel.apply()).toBeUndefined()
  })
})

describe('native archive activity admission', () => {
  it('reports nothing for an idle domain and one family entry otherwise', () => {
    expect(fusionArchiveActivityOf([], 0)).toBeUndefined()
    expect(fusionArchiveActivityOf(['sidekick-a'], 0)).toEqual({
      kind: FUSION_ARCHIVE_ACTIVITY_KIND,
      items: [{ id: 'sidekick-a', label: 'Fusion Sidekick' }],
    })
    expect(fusionArchiveActivityOf(['sidekick-a', 'sidekick-b'], 1)).toEqual({
      kind: FUSION_ARCHIVE_ACTIVITY_KIND,
      items: [
        { id: 'sidekick-a', label: 'Fusion Sidekick' },
        { id: 'sidekick-b', label: 'Fusion Sidekick' },
      ],
    })
    // A held approval keeps the domain active even without a live Sidekick.
    expect(fusionArchiveActivityOf([], 2)).toEqual({ kind: FUSION_ARCHIVE_ACTIVITY_KIND })
  })
})

describe('plugin-private storage path', () => {
  const original = process.env['DSH_HOME']
  afterEach(() => {
    if (original === undefined) delete process.env['DSH_HOME']
    else process.env['DSH_HOME'] = original
  })

  it('expands the documented home forms and falls back to ~/.dsh', () => {
    process.env['DSH_HOME'] = '~'
    expect(resolveDshHome()).toBe(resolve(homedir()))
    process.env['DSH_HOME'] = '~/state'
    expect(resolveDshHome()).toBe(resolve(homedir(), 'state'))
    process.env['DSH_HOME'] = '~\\state'
    expect(resolveDshHome()).toBe(resolve(join(homedir(), 'state')))
    process.env['DSH_HOME'] = '/opt/dsh'
    expect(resolveDshHome()).toBe(resolve('/opt/dsh'))
    process.env['DSH_HOME'] = '   '
    expect(resolveDshHome()).toBe(resolve(join(homedir(), '.dsh')))
    delete process.env['DSH_HOME']
    expect(resolveDshHome()).toBe(resolve(join(homedir(), '.dsh')))
  })

  it('derives a filesystem-safe profile scope from the loader base URL only', () => {
    expect(profileScopeOf(undefined)).toBe('default')
    expect(profileScopeOf('/opt/dsh/profiles/web')).toBe('web')
    expect(profileScopeOf('/opt/dsh/profiles/we b')).toBe('we_b')
    expect(profileScopeOf('/opt/dsh/profiles')).toBe('default')
    expect(profileScopeOf('/opt/dsh/other/web')).toBe('default')
    expect(profileScopeOf('/opt/dsh/profiles/..')).toBe('default')
    expect(basename(profileScopeOf('/opt/dsh/profiles/.'))).toBe('default')
  })

  it('resolves the database path from a configured value or the profile scope', () => {
    delete process.env['DSH_HOME']
    expect(resolveFusionDatabasePath(undefined, undefined)).toBe(join(resolveDshHome(), 'fusion-mode', 'default', 'state.sqlite'))
    expect(resolveFusionDatabasePath(undefined, '/opt/dsh/profiles/web')).toBe(join(resolveDshHome(), 'fusion-mode', 'web', 'state.sqlite'))
    expect(resolveFusionDatabasePath('/srv/fusion/state.sqlite', undefined)).toBe(resolve('/srv/fusion/state.sqlite'))
    expect(resolveFusionDatabasePath('state.sqlite', undefined)).toBe(resolve(join(resolveDshHome(), 'state.sqlite')))
    expect(resolveFusionDatabasePath('', undefined)).toBe(join(resolveDshHome(), 'fusion-mode', 'default', 'state.sqlite'))
  })
})

describe('per-domain serial command queue', () => {
  it('runs commands of one domain in submission order and survives a rejection', async () => {
    const queue = new DomainCommandQueue()
    const order: string[] = []
    const slow = queue.run('lead-a', async () => {
      const delay = Promise.withResolvers<void>()
      setTimeout(delay.resolve, 5)
      await delay.promise
      order.push('first')
      throw new Error('injected first failure')
    })
    const second = queue.run('lead-a', () => {
      order.push('second')
      return 'second-result'
    })
    await expect(slow).rejects.toThrow('injected first failure')
    await expect(second).resolves.toBe('second-result')
    expect(order).toEqual(['first', 'second'])
    await queue.idle('lead-a')
    await queue.idle('unknown-domain')
    expect(queue.size).toBe(1)
  })

  it('keeps different domains independent', async () => {
    const queue = new DomainCommandQueue()
    const release = Promise.withResolvers<void>()
    const blocked = queue.run('lead-blocked', async () => {
      await release.promise
      return 'blocked'
    })
    await expect(queue.run('lead-free', () => 'free')).resolves.toBe('free')
    release.resolve()
    await expect(blocked).resolves.toBe('blocked')
    await queue.idle('lead-blocked')
  })
})

/** One registered handle fixture. */
function handleOf(activationId: string, sessionId: string, leadSessionId = 'lead-handles') {
  return {
    leadSessionId,
    activationId,
    sessionId,
    batchId: null,
    epoch: 1,
    controller: new AbortController(),
  }
}

describe('activation handle registry', () => {
  it('releases only the owning activation and never the newer one of a Session', async () => {
    const registry = new ActivationHandleRegistry()
    const older = registry.register(handleOf('activation-old', 'sidekick-one'))
    registry.register(handleOf('activation-new', 'sidekick-one'))
    expect(registry.currentOf('sidekick-one')?.activationId).toBe('activation-new')
    expect(registry.currentOf('missing-session')).toBeUndefined()
    expect(registry.liveOf('lead-handles')).toHaveLength(2)
    expect(registry.liveOf('other-lead')).toEqual([])
    older.release()
    expect(registry.currentOf('sidekick-one')?.activationId).toBe('activation-new')
    expect(await registry.releaseIfCurrent('sidekick-one', 'activation-old')).toBe(false)
    expect(await registry.releaseIfCurrent('sidekick-one', 'activation-new')).toBe(true)
    expect(registry.size).toBe(0)
    // Idempotent release and cancel of an unknown activation are no-ops.
    await registry.release('activation-new')
    await registry.cancel('activation-unknown')
  })

  it('aborts the controller of a live activation when it is cancelled', async () => {
    const registry = new ActivationHandleRegistry()
    const cancellation = registry.register(handleOf('activation-cancelled', 'sidekick-cancelled'))
    cancellation.bind(async () => undefined)
    const live = registry.currentOf('sidekick-cancelled')!
    await registry.cancel('activation-cancelled')
    expect(live.controller.signal.aborted).toBe(true)
    expect(registry.currentOf('sidekick-cancelled')).toBeUndefined()
    expect(registry.size).toBe(0)
  })

  it('runs a late disposer exactly once and keeps its failure diagnosable', async () => {
    const registry = new ActivationHandleRegistry()
    const registration = registry.register(handleOf('activation-late', 'sidekick-late'))
    await registration.release()
    let disposals = 0
    const failed = Promise.withResolvers<void>()
    registration.bind(async () => {
      disposals += 1
      failed.resolve()
      // Test-only: a non-Error rejection must still become a diagnostic line.
      // oxlint-disable-next-line no-throw-literal
      throw 'late cleanup refused'
    })
    await failed.promise
    // A second late bind is ignored: the entry is already released.
    registration.bind(async () => { disposals += 1 })
    const turn = Promise.withResolvers<void>()
    setTimeout(turn.resolve, 0)
    await turn.promise
    expect(disposals).toBe(1)
    expect(registry.diagnostics.some(line => line.includes('late disposer for activation activation-late failed: late cleanup refused'))).toBe(true)
    expect(registry.size).toBe(0)

    // The same late path keeps an Error message verbatim instead of '[object Object]'.
    const errorRegistration = registry.register(handleOf('activation-late-error', 'sidekick-late-error'))
    await errorRegistration.release()
    const settled = Promise.withResolvers<void>()
    errorRegistration.bind(async () => {
      settled.resolve()
      throw new Error('late native cleanup failed')
    })
    await settled.promise
    const lateTurn = Promise.withResolvers<void>()
    setTimeout(lateTurn.resolve, 0)
    await lateTurn.promise
    expect(registry.diagnostics).toContain('late disposer for activation activation-late-error failed: late native cleanup failed')
  })

  it('aborts every live handle of a domain, then clears the remainder on teardown', async () => {
    const registry = new ActivationHandleRegistry()
    const observed: string[] = []
    registry.register(handleOf('activation-a', 'sidekick-a'))
    registry.register(handleOf('activation-b', 'sidekick-b'))
    registry.register(handleOf('activation-other', 'sidekick-other', 'lead-other'))
    await registry.abortDomain('lead-handles', handle => observed.push(handle.activationId))
    expect(observed).toEqual(['activation-a', 'activation-b'])
    expect(registry.liveOf('lead-other')).toHaveLength(1)
    const aborted = registry.abortAll()
    expect(aborted.map(handle => handle.activationId)).toEqual(['activation-other'])
    expect(aborted[0]!.controller.signal.aborted).toBe(true)
    await registry.clear()
    expect(registry.size).toBe(0)
  })

  it('keeps a failing disposer visible without resurrecting the released entry', async () => {
    const registry = new ActivationHandleRegistry()
    const registration = registry.register(handleOf('activation-failing', 'sidekick-failing'))
    registration.bind(async () => { throw new Error('native cleanup failed') })
    await registration.release()
    expect(registry.size).toBe(0)
    expect(registry.diagnostics).toContain('disposer for activation activation-failing failed: native cleanup failed')

    // A non-Error rejection is still reported as a line, never dropped.
    const stringFailing = registry.register(handleOf('activation-failing-string', 'sidekick-failing-string'))
    // Test-only: a non-Error disposal rejection must not be dropped.
    // oxlint-disable-next-line no-throw-literal
    stringFailing.bind(async () => { throw 'plain cleanup refusal' })
    await stringFailing.release()
    expect(registry.diagnostics).toContain('disposer for activation activation-failing-string failed: plain cleanup refusal')
  })
})

describe('stable Fusion refusals', () => {
  it('carries the contract code the model branches on', () => {
    const error = new FusionModeError('INVALID_STATE', 'state refused')
    expect(error.code).toBe('INVALID_STATE')
    expect(error.name).toBe('FusionModeError')
    expect(brandAs<'LeadSessionId'>('lead-handles')).toBe('lead-handles')
    const _role: FusionRole = 'lead'
    expect(_role).toBe('lead')
  })
})
