/**
 * One-shot real-Host driver used by the M3 headless verification.
 *
 * This is test infrastructure mounted into the shipped Web profile through a
 * --patch overlay. It uses only the public Host services the Web client uses
 * (`ctx.sessionController`), so the Agent composition, Fusion preset mounting,
 * native subagents, PTC executor, approvals and SQLite authority are the real
 * shipped ones; only the UI is replaced by a scripted driver. The shipped
 * `dsh headless` app cannot run preset-composed sessions (it rejects them by
 * design), which is why this is the legal minimal real-Host composition.
 *
 * @module tests/fixtures/host-driver/plugin
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export const name = 'fusion-m3-host-driver'
export const inject = ['sessionController']

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Read the durable collaboration counters the scenario waits for. */
function counters(path) {
  try {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      const batches = db.prepare('SELECT status FROM batches').all()
      const tasks = db.prepare('SELECT status FROM user_tasks').all()
      const effects = db.prepare('SELECT state FROM effects').all()
      return { batches: batches.map(row => row.status), tasks: tasks.map(row => row.status), effects: effects.map(row => row.state) }
    } finally {
      db.close()
    }
  } catch {
    return { batches: [], tasks: [], effects: [] }
  }
}

/** Whether one scenario expectation holds. */
function satisfied(path, expect) {
  const state = counters(path)
  const acceptedBatches = state.batches.filter(status => status === 'accepted').length
  const acceptedTasks = state.tasks.filter(status => status === 'accepted').length
  if (expect.batches !== undefined && acceptedBatches < expect.batches) return false
  if (expect.tasks !== undefined && acceptedTasks < expect.tasks) return false
  if (expect.allEffectsConfirmed === true && state.effects.length > 0 && !state.effects.every(status => status === 'confirmed')) return false
  return true
}

/** Wait until the scenario expectation holds or fail loudly. */
async function waitFor(path, expect, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (satisfied(path, expect)) return
    await sleep(200)
  }
  throw new Error('timed out waiting for ' + label + '; durable state: ' + JSON.stringify(counters(path)))
}

/** Drive the real Host main chain and exit the process when done. */
async function run(ctx, config) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const created = await controller.create({ cwd: config.workspace, agentPreset: 'fusion' })
  const sessionId = String(created.sessionId)
  const steps = JSON.parse(readFileSync(config.scenario, 'utf8')).prompts
  for (const [index, step] of steps.entries()) {
    await controller.prompt({
      requestId: 'host-driver-' + String(index + 1) + '-' + String(Date.now()),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: step.text }],
    }, new AbortController().signal)
    await waitFor(config.databasePath, step.await, 'step ' + String(index + 1), 180_000)
  }
  await sleep(500)
  writeFileSync(config.result, JSON.stringify({ sessionId, preset: created.agentPreset ?? null }))
  setTimeout(() => process.exit(0), 50)
}

export function apply(ctx, config) {
  run(ctx, config).catch((error) => {
    try {
      writeFileSync(config.result, JSON.stringify({ error: String(error instanceof Error ? error.stack : error) }))
    } catch {
      // The result path may itself be the failure; the host log carries it too.
    }
    setTimeout(() => process.exit(1), 50)
  })
}
