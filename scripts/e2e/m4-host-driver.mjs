/**
 * M4 real-Host driver used by the headless and Web verification lanes.
 *
 * This is test infrastructure mounted into the shipped Web profile through a
 * --patch overlay. It uses only public Host services (ctx.sessionController and
 * the plugin's own dshFusionMode service), so the Agent composition, Fusion
 * preset mounting, native subagents, PTC executor, approvals and SQLite
 * authority are the shipped ones; only the UI is replaced by a scripted driver.
 * The shipped `dsh headless` app cannot run preset-composed sessions (it
 * rejects them by design), which is why this is the legal minimal real-Host
 * composition.
 *
 * Two modes:
 *   chain         - create one Fusion Lead, drive the scenario prompts, wait for
 *                   the durable chain, then create a second Fusion Lead in the
 *                   same run and prompt it with the first domain's references to
 *                   probe cross-domain isolation. Writes the result and exits.
 *   preset-probe  - create one Session under an explicit agent preset, prompt it
 *                   once and wait for quiescence so the prepared-request capture
 *                   records the preset's model-facing composition. Keeps running.
 *
 * @module scripts/e2e/m4-host-driver
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export const name = 'fusion-m4-host-driver'
export const inject = ['sessionController', 'dshFusionMode']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Read one UTF-8 JSON file. */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * Derive the twelve-hex scope tag of one Lead Session.
 * Mirrors `scopeTagOf` in @dsh-fusion-mode/contracts (FNV-1a 64-bit).
 * @param leadSessionId - Lead Session identity of the domain.
 * @returns twelve lowercase hexadecimal characters.
 */
function scopeTagOf(leadSessionId) {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  for (let index = 0; index < leadSessionId.length; index += 1) {
    hash ^= BigInt(leadSessionId.charCodeAt(index))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0').slice(0, 12)
}

/**
 * Read through one short-lived read-only connection.
 * @param path - SQLite database path.
 * @param read - reader receiving the open handle.
 * @returns the reader result.
 */
function readDatabase(path, read) {
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    return read(database)
  } finally {
    database.close()
  }
}

/** Read the durable collaboration counters the scenario waits for. */
function counters(path) {
  try {
    return readDatabase(path, (database) => {
      const batches = database.prepare('SELECT status FROM batches').all()
      const tasks = database.prepare('SELECT status FROM user_tasks').all()
      const effects = database.prepare('SELECT state FROM effects').all()
      return {
        batches: batches.map((row) => row.status),
        tasks: tasks.map((row) => row.status),
        effects: effects.map((row) => row.state),
      }
    })
  } catch {
    return { batches: [], tasks: [], effects: [] }
  }
}

/** Whether one scenario expectation holds. */
function satisfied(path, expect) {
  const state = counters(path)
  const acceptedBatches = state.batches.filter((status) => status === 'accepted').length
  const acceptedTasks = state.tasks.filter((status) => status === 'accepted').length
  if (expect.batches !== undefined && acceptedBatches < expect.batches) return false
  if (expect.tasks !== undefined && acceptedTasks < expect.tasks) return false
  if (expect.allEffectsConfirmed === true && state.effects.length > 0 && !state.effects.every((status) => status === 'confirmed')) return false
  return true
}

/**
 * Poll one predicate until it holds.
 * @param check - predicate; thrown errors are treated as "not yet".
 * @param label - human-readable wait target.
 * @param timeoutMs - deadline in milliseconds.
 */
async function waitFor(check, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (check()) return
    } catch {
      // The database or projection may still be mid-write; retry until the deadline.
    }
    await sleep(200)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Wait until one native Session has no running turn or pending input. */
async function waitIdle(controller, sessionId, label) {
  const outcome = await controller.wait({ sessionId, timeoutMs: 120_000 }, new AbortController().signal)
  if (outcome.reason !== 'idle') throw new Error('waiting for ' + label + ' stopped with reason ' + String(outcome.reason))
}

/**
 * Read the first durable references of one collaboration domain.
 * @param path - SQLite database path.
 * @param leadSessionId - Lead Session identity of the domain.
 * @returns the scoped references a second domain may try to reach.
 */
async function waitForDomainRefs(path, leadSessionId) {
  let refs
  const tag = scopeTagOf(leadSessionId)
  await waitFor(() => {
    refs = readDatabase(path, (database) => {
      const continuation = database.prepare("SELECT continuation_id, state FROM continuations WHERE lead_session_id = ? ORDER BY version ASC LIMIT 1").get(leadSessionId)
      const communication = database.prepare('SELECT record_id FROM communications WHERE lead_session_id = ? ORDER BY seq ASC LIMIT 1').get(leadSessionId)
      const evidence = database.prepare("SELECT evidence_id FROM tool_evidence WHERE lead_session_id = ? AND category = 'work' AND tool_name = 'write' ORDER BY occurrence_seq ASC LIMIT 1").get(leadSessionId)
      if (continuation === undefined || communication === undefined || evidence === undefined) return undefined
      return {
        continuationRawId: continuation.continuation_id,
        communicationRef: tag + '~' + communication.record_id,
        evidenceRef: tag + '~' + evidence.evidence_id,
        continuationRef: tag + '~' + continuation.continuation_id,
      }
    })
    return refs !== undefined
  }, 'the first domain references', 60_000)
  return refs
}

/** Summarize one domain snapshot for the evidence file. */
function snapshotSummary(snapshot) {
  if (snapshot === null || snapshot === undefined) return null
  return {
    communications: snapshot.communications.map((record) => ({ ref: record.recordId, content: record.content, scopeTag: record.scopeTag })),
    continuations: snapshot.continuations.map((record) => ({ id: record.continuationId, state: record.state, version: record.version })),
    batches: snapshot.batches.map((record) => ({ id: record.batchId, status: record.status })),
    handoffs: snapshot.handoffs.map((record) => ({ kind: record.kind, strategy: record.strategy })),
    toolEvidence: snapshot.toolEvidence.map((record) => ({ toolName: record.toolName, category: record.category, batchId: record.batchId === null ? null : String(record.batchId) })),
  }
}

/** Drive the two-domain continuation chain and the isolation probe. */
async function runChain(ctx, config) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const first = await controller.create({ cwd: config.workspace, agentPreset: 'fusion' })
  const sessionId = String(first.sessionId)
  const steps = readJson(config.scenario).prompts
  for (const [index, step] of steps.entries()) {
    await controller.prompt({
      requestId: 'm4-host-driver-' + String(index + 1) + '-' + String(Date.now()),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: step.text }],
    }, new AbortController().signal)
    await waitFor(() => satisfied(config.databasePath, step.await), 'step ' + String(index + 1), 180_000)
  }
  await waitIdle(controller, sessionId, 'the first Fusion Lead')
  const refs = await waitForDomainRefs(config.databasePath, sessionId)
  const service = ctx.get('dshFusionMode')
  const primarySnapshot = service === undefined ? null : service.snapshot(sessionId)
  const second = await controller.create({ cwd: config.workspace, agentPreset: 'fusion' })
  const secondarySessionId = String(second.sessionId)
  const probeText = [
    'M4-DOMAIN-B-PROBE',
    'commRef=' + refs.communicationRef,
    'evRef=' + refs.evidenceRef,
    'contRef=' + refs.continuationRef,
    'probe cross-domain isolation only',
  ].join(' ')
  await controller.prompt({
    requestId: 'm4-host-driver-probe-' + String(Date.now()),
    sessionId: secondarySessionId,
    mode: 'queue',
    content: [{ type: 'text', text: probeText }],
  }, new AbortController().signal)
  await waitIdle(controller, secondarySessionId, 'the second Fusion Lead')
  await waitFor(() => {
    const snapshot = service === undefined ? null : service.snapshot(secondarySessionId)
    return snapshot !== null && snapshot.toolEvidence.length > 0
  }, 'the second Fusion Lead evidence projection', 30_000)
  const secondarySnapshot = service === undefined ? null : service.snapshot(secondarySessionId)
  writeFileSync(config.result, JSON.stringify({
    sessionId,
    preset: first.agentPreset ?? null,
    secondarySessionId,
    secondaryPreset: second.agentPreset ?? null,
    refs,
    primarySnapshot: snapshotSummary(primarySnapshot),
    secondarySnapshot: snapshotSummary(secondarySnapshot),
  }, null, 2))
  setTimeout(() => process.exit(0), 100)
}

/** Create one preset-probe Session and wait for its first turn to settle. */
async function runPresetProbe(ctx, config) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  if (typeof config.trigger === 'string') {
    const started = Date.now()
    while (!existsSync(config.trigger)) {
      if (Date.now() - started > 300_000) throw new Error('timed out waiting for the preset-probe trigger')
      await sleep(200)
    }
  }
  const created = await controller.create({ cwd: config.workspace, agentPreset: config.agentPreset })
  const sessionId = String(created.sessionId)
  await controller.prompt({
    requestId: 'm4-preset-probe-' + String(Date.now()),
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text: config.prompt }],
  }, new AbortController().signal)
  await waitIdle(controller, sessionId, 'the ' + String(config.agentPreset) + ' probe Session')
  writeFileSync(config.result, JSON.stringify({ sessionId, preset: created.agentPreset ?? null, prompt: config.prompt }, null, 2))
}

/**
 * Mount the driver for one overlay mode.
 * @param ctx - host context.
 * @param config - mode, workspace, database and result paths.
 */
export function apply(ctx, config) {
  const mode = config.mode ?? 'chain'
  const task = mode === 'preset-probe' ? runPresetProbe(ctx, config) : runChain(ctx, config)
  task.catch((error) => {
    try {
      writeFileSync(config.result, JSON.stringify({ error: String(error instanceof Error ? error.stack : error) }))
    } catch {
      // The result path may itself be the failure; the host log carries it too.
    }
    if (mode !== 'preset-probe') setTimeout(() => process.exit(1), 100)
  })
}
