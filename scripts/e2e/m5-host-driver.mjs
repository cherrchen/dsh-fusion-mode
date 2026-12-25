/**
 * M5 real-Host driver used by the UI-less and browser verification lanes.
 *
 * Mounted into the shipped Web profile through a --patch overlay. It uses only
 * public Host services (ctx.sessionController and the plugin's own
 * dshFusionPreset service), so the Agent composition, Fusion preset mounting,
 * native subagents, PTC executor, approvals and SQLite authority are the shipped
 * ones; only the UI is replaced by this scripted driver. The shipped
 * `dsh headless` app rejects preset-composed sessions by design, so the
 * Web-profile Host is the legal UI-less real Host composition.
 *
 * @module scripts/e2e/m5-host-driver
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'

export const name = 'fusion-m5-host-driver'
export const inject = ['sessionController', 'dshFusionPreset']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Read one UTF-8 JSON file. */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** Poll one predicate until it holds. */
async function waitFor(check, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (check()) return
    } catch {
      // The projection may still be mid-write; retry until the deadline.
    }
    await sleep(200)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Wait until one native Session has no running turn or pending input. */
async function waitIdle(controller, sessionId, label) {
  const outcome = await controller.wait({ sessionId, timeoutMs: 180_000 }, new AbortController().signal)
  if (outcome.reason !== 'idle') throw new Error('waiting for ' + label + ' stopped with reason ' + String(outcome.reason))
}

/** Summarize one domain snapshot for the evidence file. */
function snapshotSummary(snapshot) {
  if (snapshot === null || snapshot === undefined) return null
  return {
    userTasks: snapshot.userTasks.map((record) => ({ id: String(record.userTaskId), status: record.status })),
    plans: snapshot.plans.map((record) => ({ planId: record.planId, revision: record.revision, status: record.status, criteria: record.criteria.map((criterion) => criterion.criterionId) })),
    planRevisions: snapshot.planRevisions.map((record) => ({ revision: record.revision, reason: record.reason, tasks: record.tasks.map((task) => task.taskId) })),
    planTasks: snapshot.planTasks.map((record) => ({ id: String(record.planTaskId), status: record.status, revision: record.revision })),
    batches: snapshot.batches.map((record) => ({ id: String(record.batchId), status: record.status, revision: record.revision, kind: record.definitionKind, planRevision: record.planRevision, sidekickSessionId: record.sidekickSessionId === null ? null : String(record.sidekickSessionId), criteria: record.criteria.map((criterion) => criterion.criterionId) })),
    batchRevisions: snapshot.batchRevisions.map((record) => ({ batchId: String(record.batchId), revision: record.revision, tasks: record.tasks.map((task) => task.taskId) })),
    batchTasks: snapshot.batchTasks.map((record) => ({ batchId: String(record.batchId), taskId: String(record.planTaskId), position: record.position })),
    acceptances: snapshot.acceptances.map((record) => ({ kind: record.kind, verdict: record.verdict, batchId: record.batchId === null ? null : String(record.batchId), planRevision: record.planRevision, batchRevision: record.batchRevision, criteria: record.criteria.map((criterion) => ({ id: criterion.criterionId, result: criterion.result })) })),
    repairSupplements: snapshot.repairSupplements.map((record) => ({ supplementId: record.supplementId, batchId: record.batchId === null ? null : String(record.batchId), baseContinuationId: record.baseContinuationId, baseContinuationVersion: record.baseContinuationVersion, baseBatchId: record.baseBatchId, revision: record.revision, facts: record.facts })),
    continuations: snapshot.continuations.map((record) => ({ batchId: record.batchId === null ? null : String(record.batchId), version: record.version, state: record.state })),
    taskProgress: snapshot.taskProgress.map((record) => ({ taskId: String(record.planTaskId), from: record.fromStatus, to: record.toStatus, role: record.actorRole })),
    handoffs: snapshot.handoffs.map((record) => ({ kind: record.kind, phase: record.phase, strategy: record.strategy, effectiveStrategy: record.effectiveStrategy, batchId: record.batchId === null ? null : String(record.batchId) })),
    activations: snapshot.activations.map((record) => ({ id: String(record.activationId), sessionId: String(record.nativeSessionId), strategy: record.strategy, state: record.state })),
    bindings: snapshot.bindings.map((record) => ({ sessionId: String(record.nativeSessionId), role: record.role, lifecycle: record.lifecycle, batchId: record.batchId === null ? null : String(record.batchId) })),
    toolEvidence: snapshot.toolEvidence.map((record) => ({ toolName: record.toolName, category: record.category, status: record.resultStatus, completeness: record.completeness, batchId: record.batchId === null ? null : String(record.batchId), sourceRole: record.sourceRole })),
  }
}

/** Drive the M5 two-batch chain in one real Host composition. */
async function runChain(ctx, config) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const service = ctx.get('dshFusionPreset')
  if (service === undefined) throw new Error('the Host has no dshFusionPreset service')
  const created = await controller.create({ cwd: config.workspace, agentPreset: 'fusion' })
  const sessionId = String(created.sessionId)
  const steps = readJson(config.scenario).prompts
  for (const [index, step] of steps.entries()) {
    await controller.prompt({
      requestId: 'm5-host-driver-' + String(index + 1) + '-' + String(Date.now()),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: step.text }],
    }, new AbortController().signal)
    await waitFor(() => {
      const snapshot = service.snapshot(sessionId)
      return snapshot !== null && snapshot.userTasks.some((task) => task.status === 'accepted') &&
        snapshot.batches.length === 2 && snapshot.batches.every((batch) => batch.status === 'accepted')
    }, 'the two-batch chain and the global acceptance', 240_000)
  }
  await waitIdle(controller, sessionId, 'the Fusion Lead')
  await waitFor(() => {
    const snapshot = service.snapshot(sessionId)
    return snapshot !== null && snapshot.handoffs.every((handoff) => handoff.phase === 'delivered' || handoff.phase === 'rejected' || handoff.phase === 'uncertain')
  }, 'every handoff settled', 60_000)
  const snapshot = service.snapshot(sessionId)
  writeFileSync(config.result, JSON.stringify({
    sessionId,
    preset: created.agentPreset ?? null,
    snapshot: snapshotSummary(snapshot),
  }, null, 2))
  setTimeout(() => process.exit(0), 100)
}

/** Snapshot the browser-created chain once the host side hands over its Session id. */
async function runSnapshot(ctx, config) {
  const loader = ctx.get('loader')
  await loader?.await()
  const service = ctx.get('dshFusionPreset')
  if (service === undefined) throw new Error('the Host has no dshFusionPreset service')
  await waitFor(() => existsSync(config.sessionIdFile), 'the browser Session id file', 600_000)
  const sessionId = readFileSync(config.sessionIdFile, 'utf8').trim()
  await waitFor(() => {
    const snapshot = service.snapshot(sessionId)
    return snapshot !== null && snapshot.userTasks.some((task) => task.status === 'accepted') &&
      snapshot.batches.length === 2 && snapshot.batches.every((batch) => batch.status === 'accepted')
  }, 'the browser two-batch chain and the global acceptance', 240_000)
  const snapshot = service.snapshot(sessionId)
  writeFileSync(config.result, JSON.stringify({ sessionId, preset: 'fusion', snapshot: snapshotSummary(snapshot) }, null, 2))
  setTimeout(() => process.exit(0), 100)
}

/**
 * Mount the driver for one overlay mode.
 * @param ctx - host context.
 * @param config - mode, workspace, scenario, database, session-id and result paths.
 */
export function apply(ctx, config) {
  const mode = config.mode ?? 'chain'
  const task = mode === 'snapshot' ? runSnapshot(ctx, config) : runChain(ctx, config)
  task.catch((error) => {
    try {
      writeFileSync(config.result, JSON.stringify({ error: String(error instanceof Error ? error.stack : error) }))
    } catch {
      // The result path may itself be the failure; the host log carries it too.
    }
    setTimeout(() => process.exit(1), 100)
  })
}
