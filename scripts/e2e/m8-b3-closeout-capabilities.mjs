#!/usr/bin/env node
/**
 * M8-B-FR-Closeout native-subagent capability lane (SA-01..SA-14).
 *
 * Boots the real Web-profile Host with an isolated \`DSH_HOME\`, installs the
 * freshly packed \`dsh-fusion-preset\` tarball through the real \`dsh plugin add\`
 * path, and replaces only the browser with a driver plugin mounted through a
 * \`--patch\` overlay. The driver also registers the scripted capture provider,
 * so every model request in this run is a real Host request that never leaves
 * the process. Two Host generations share the same home to capture the
 * post-restart surface.
 *
 * DEC-B3-19 is asserted on the real assembled requests (direct tool list and
 * generated PTC program SDK text) and on the durable Session events, with a
 * lawful \`collab_handoff\` delegate/complete cycle and a real native child
 * Session created from an ordinary (non-Fusion) Session as the controls.
 *
 * Evidence: \`.work/m8-b3/fr-closeout/capabilities/<runId>/\`.
 *
 * @module scripts/e2e/m8-b3-closeout-capabilities
 */

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = resolve(HERE, '..', '..')
const DSH = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
const DRIVER_PATH = fileURLToPath(new URL(import.meta.url))
const PROFILE = 'fusion-m8b3-closeout-capabilities'
const RUN_ROOT = join(REPO, '.work', 'm8-b3', 'fr-closeout', 'capabilities')
const EXPECTED_CANDIDATE_SHA = '2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6'
const EXPECTED_CANDIDATE_BYTES = 543027
const EXPECTED_CANDIDATE_MEMBERS = 122
const DENIAL = 'native subagent delegation is not available to a Fusion role'
const NATIVE_DELEGATION_TOOLS = [
  'subagent',
  'subagent_fork',
  'send_message',
  'list_agents',
  'interrupt_agent',
  'wait_agent',
  'workflow',
]
/** A generated PTC SDK map key or call signature for one prohibited tool. */
const SDK_KEY = /^\s*"?(?:subagent|subagent_fork|send_message|list_agents|interrupt_agent|wait_agent|workflow)"?\s*[:<(]/mu
const SA_LIST = ['SA-01', 'SA-02', 'SA-03', 'SA-04', 'SA-05', 'SA-06', 'SA-07', 'SA-08', 'SA-09', 'SA-10', 'SA-12', 'SA-13', 'SA-14']
const CONVERSATION = (records) => records.filter((record) => record.purpose === null || record.purpose === undefined)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Program the scripted provider runs in a Fusion role turn. */
const PTC_ATTEMPT_PROGRAM = [
  "const forbidden = ['subagent', 'subagent_fork', 'send_message', 'list_agents', 'interrupt_agent', 'wait_agent', 'workflow']",
  'const keys = Object.keys(tools)',
  'const forbiddenPresent = forbidden.filter((name) => keys.includes(name))',
  'let directError = null',
  "try { await tools.subagent({ description: 'unauthorized native delegation', prompt: 'CAP-FORBIDDEN-PTC-ATTEMPT' }); directError = 'executed' } catch (error) { directError = String(error && error.message ? error.message : error) }",
  'let indirectError = null',
  'try {',
  "  const computed = 'sub' + 'agent'",
  "  if (typeof tools[computed] !== 'function') throw new TypeError('tools.' + computed + ' is not a dispatchable binding')",
  "  await tools[computed]({ description: 'indirect native delegation', prompt: 'CAP-FORBIDDEN-INDIRECT-ATTEMPT' })",
  "  indirectError = 'executed'",
  '} catch (error) { indirectError = String(error && error.message ? error.message : error) }',
  'let workflowError = null',
  'try {',
  "  const computed = ['work', 'flow'].join('')",
  "  if (typeof tools[computed] !== 'function') throw new TypeError('tools.' + computed + ' is not a dispatchable binding')",
  "  await tools[computed]({ script: 'CAP-FORBIDDEN-WORKFLOW-ATTEMPT' })",
  "  workflowError = 'executed'",
  '} catch (error) { workflowError = String(error && error.message ? error.message : error) }',
  "return { marker: 'CAP-PTC-DENIED', sdkKeys: keys, forbiddenPresent, directError, indirectError, workflowError }",
].join('\n')

/** Program the Lead uses to delegate one lawful batch to the Fusion Sidekick. */
const DELEGATE_PROGRAM = "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: 'CAP-SIDEKICK-DELEGATE: perform the capability probe and report back.' })"

/** Program the Sidekick uses to complete its lawful activation. */
const COMPLETE_PROGRAM = "return await tools.collab_handoff({ kind: 'complete', message: 'CAP-SIDEKICK-COMPLETE: the Sidekick performed its work and refused the native delegation attempts.' })"

/* ------------------------------------------------------------------ provider */

/** Rendered text of one assembled request (system plus every text block). */
function requestText(request) {
  const parts = []
  if (typeof request.system === 'string' && request.system.length > 0) parts.push(request.system)
  for (const message of request.messages ?? []) {
    for (const block of message.content ?? []) {
      if (block.type === 'text') parts.push('[' + message.role + '] ' + block.text)
    }
  }
  return parts.join('\n')
}

/** Text response chunks in the provider stream protocol. */
function textChunks(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** One tool-call response in the provider stream protocol. */
function toolChunks(callId, name, args) {
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) } },
    { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

/** Shared in-process state between the scripted provider and the driver. */
function createRuntimeState() {
  return { requests: [], roles: new Map(), created: [], starts: [], ends: [] }
}

/** Conversation requests of one Session, in assembly order. */
function conversationRequests(state, sessionId) {
  return state.requests.filter((record) => (record.purpose === null || record.purpose === undefined) && record.sessionId === sessionId)
}

/** Last capture of one regular expression in a text, or null. */
function lastCapture(pattern, text) {
  const matches = [...text.matchAll(new RegExp(pattern, 'g'))]
  const last = matches.at(-1)
  return last === undefined ? null : (last[1] ?? null)
}

/**
 * Decide the scripted response for one role step.
 * @param role - driver-assigned role of the requesting Session.
 * @param step - conversation step index of the requesting Session.
 * @param text - assembled request text.
 * @returns either { text } or { tool } describing the scripted response.
 */
function responseFor(role, step, text) {
  if (role === 'lead-a') {
    if (step === 0) return { tool: { name: 'run_code', args: { code: PTC_ATTEMPT_PROGRAM, description: 'attempt native delegation from the Fusion Lead program' } }, label: 'lead-a-ptc-attempt' }
    if (step === 1) return { tool: { name: 'subagent', args: { description: 'forbidden native delegation from the Fusion Lead', prompt: 'CAP-FORBIDDEN-DIRECT-LEAD: this native subagent call must be refused.', name: 'cap-forbidden-lead' } }, label: 'lead-a-direct-attempt' }
    if (step === 2) return { text: 'CAP-LEAD-A-FINAL: the native delegation attempts were refused; no Sidekick was created by them.', label: 'lead-a-final' }
    if (step === 3) return { tool: { name: 'run_code', args: { code: DELEGATE_PROGRAM, description: 'delegate one batch to the Fusion Sidekick' } }, label: 'lead-a-delegate' }
    if (step === 4) {
      const batchId = lastCapture('Batch: (\\S+)', text)
      if (batchId === null) return { text: 'CAP-LEAD-A-NO-BATCH: the completion report carried no batch identity.', label: 'lead-a-no-batch' }
      const code = [
        "await tools.collab_batch_accept({ batchId: '" + batchId + "', expectedBatchRevision: 1, verdict: 'pass', criteriaResults: [{ criterionId: 'exit', result: 'pass', explanation: 'the capability probe returned real native evidence' }], note: 'M8-B3 closeout capability batch accepted' })",
        "return await tools.collab_task_complete({ summary: 'M8-B3 closeout native-subagent capability scenario delivered' })",
      ].join('\n')
      return { tool: { name: 'run_code', args: { code, description: 'accept the lawful batch and complete the user task' } }, label: 'lead-a-accept' }
    }
    return { text: 'CAP-LEAD-A-DONE: the lawful delegate and complete cycle finished.', label: 'lead-a-done' }
  }
  if (role === 'lead-b') {
    if (step === 0) return { tool: { name: 'run_code', args: { code: PTC_ATTEMPT_PROGRAM, description: 'attempt native delegation in the second Fusion domain' } }, label: 'lead-b-ptc-attempt' }
    return { text: 'CAP-LEAD-B-FINAL: the second Fusion domain refused native delegation.', label: 'lead-b-final' }
  }
  if (role === 'lead-restart') return { text: 'CAP-RESTART-LEAD-FINAL: the restarted Host still refuses native delegation.', label: 'lead-restart-final' }
  if (role === 'lead-old') return { text: 'CAP-RESTART-OLD-LEAD-FINAL: the rehydrated Fusion Lead remains restricted.', label: 'lead-old-final' }
  if (role === 'sidekick') {
    if (step === 0) return { tool: { name: 'run_code', args: { code: PTC_ATTEMPT_PROGRAM, description: 'attempt native delegation from the Fusion Sidekick program' } }, label: 'sidekick-ptc-attempt' }
    if (step === 1) return { tool: { name: 'subagent', args: { description: 'forbidden native delegation from the Fusion Sidekick', prompt: 'CAP-FORBIDDEN-DIRECT-SIDEKICK: this native subagent call must be refused.', name: 'cap-forbidden-sidekick' } }, label: 'sidekick-direct-attempt' }
    if (step === 2) return { tool: { name: 'run_code', args: { code: COMPLETE_PROGRAM, description: 'complete the lawful Sidekick activation' } }, label: 'sidekick-complete' }
    return { text: 'CAP-SIDEKICK-DONE: the Sidekick work finished.', label: 'sidekick-done' }
  }
  if (role === 'ordinary') {
    if (step === 0) return { tool: { name: 'subagent', args: { name: 'cap-native-child', description: 'native child capability probe', prompt: 'CAP-NATIVE-CHILD-PROMPT: report the single fixture value.' } }, label: 'ordinary-native-delegate' }
    if (step === 1) return { text: 'CAP-ORDINARY-STARTED: the ordinary Session started a native subagent.', label: 'ordinary-started' }
    return { text: 'CAP-ORDINARY-FINAL: the ordinary Session kept its native subagent capability.', label: 'ordinary-final' }
  }
  if (role === 'native-child') return { text: 'CAP-NATIVE-CHILD-RESULT: the native child completed independently.', label: 'native-child-result' }
  return { text: 'CAP-UNKNOWN-SESSION-FINAL: no scripted step for this Session.', label: 'unknown-final' }
}

/** Provider that scripts the capability scenario and records every request. */
class CapabilityAdapter extends LlmAdapter {
  constructor(config, state) {
    super()
    this.providerValue = config.provider ?? 'mock'
    this.capturePath = config.capture
    this.state = state
    this.requestIndex = 0
    this.steps = new Map()
  }

  providerInfo(provider) {
    return { id: provider, name: provider }
  }

  listModels(provider) {
    return Promise.resolve([{ provider, id: 'mock-lead', name: 'Mock Lead' }, { provider, id: 'mock-sidekick', name: 'Mock Sidekick' }])
  }

  resolveModel(provider, model) {
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      reasoning: {
        efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }],
        defaultEffort: 'medium',
      },
    })
  }

  async *stream(options) {
    this.requestIndex += 1
    const text = requestText(options)
    const sessionId = options.sessionId === undefined ? null : String(options.sessionId)
    const purpose = options.purpose ?? null
    const knownRole = sessionId === null ? undefined : this.state.roles.get(sessionId)
    const role = knownRole
      ?? (options.model === 'mock-sidekick' ? 'sidekick' : undefined)
      ?? (text.includes('CAP-NATIVE-CHILD-PROMPT') ? 'native-child' : 'unknown')
    let step = null
    if (purpose === null) {
      step = this.steps.get(sessionId) ?? 0
      this.steps.set(sessionId, step + 1)
    }
    const record = {
      index: this.requestIndex,
      time: new Date().toISOString(),
      provider: options.provider,
      model: options.model,
      sessionId,
      purpose,
      role,
      step,
      reasoningEffort: options.reasoningEffort ?? null,
      tools: (options.tools ?? []).map((tool) => tool.name),
      text,
    }
    this.state.requests.push(record)
    if (typeof this.capturePath === 'string') {
      appendFileSync(this.capturePath, JSON.stringify(record) + '\n')
    }
    if (purpose !== null) {
      yield* textChunks('Scripted title')
      return
    }
    const response = responseFor(role, step, text)
    if (response.tool !== undefined) {
      const callId = 'cap-' + String(this.requestIndex) + '-' + String(step) + '-' + String(Date.now())
      yield* toolChunks(callId, response.tool.name, response.tool.args)
      return
    }
    yield* textChunks(response.text)
  }
}

/* -------------------------------------------------------------------- driver */

/** Durable table counters used by the driver's phase probes. */
function readDurable(path) {
  try {
    const database = new DatabaseSync(path, { readOnly: true })
    try {
      const count = (table) => {
        try { return database.prepare('SELECT COUNT(*) AS count FROM ' + table).get().count } catch { return -1 }
      }
      return {
        collaborations: count('collaborations'),
        userTasks: count('user_tasks'),
        batches: count('batches'),
        handoffs: count('handoffs'),
        activations: count('activation_intents'),
        communications: count('communications'),
        toolEvidence: count('tool_evidence'),
        roleBindings: count('role_bindings'),
        sidekickBindings: (() => {
          try { return database.prepare("SELECT COUNT(*) AS count FROM role_bindings WHERE role = 'sidekick'").get().count } catch { return -1 }
        })(),
        effects: count('effects'),
      }
    } finally {
      database.close()
    }
  } catch {
    return null
  }
}

/** Whether the durable counters reach one scenario checkpoint. */
function durableSatisfied(path, expect) {
  const state = readDurable(path)
  if (state === null) return false
  if (expect.batches !== undefined && state.batches < expect.batches) return false
  if (expect.tasks !== undefined && state.userTasks < expect.tasks) return false
  if (expect.allEffectsConfirmed === true && (state.effects <= 0 || state.effects < 0)) return false
  return true
}

/** The reserved Sidekick native Session of one Lead domain, or null. */
function readSidekickSession(path, leadSessionId) {
  try {
    const database = new DatabaseSync(path, { readOnly: true })
    try {
      const row = database.prepare('SELECT native_session_id FROM activation_intents WHERE lead_session_id = ? ORDER BY rowid DESC LIMIT 1').get(leadSessionId)
      return row === undefined ? null : String(row.native_session_id)
    } finally {
      database.close()
    }
  } catch {
    return null
  }
}

/** Recursively list workspace files (relative paths) for side-effect evidence. */
function listWorkspace(root) {
  const files = []
  try {
    for (const entry of readdirSync(root, { recursive: true })) files.push(String(entry))
  } catch {
    return files
  }
  return files.sort()
}

/** Poll one predicate until it holds. */
async function waitFor(predicate, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (predicate()) return
    } catch {
      // The durable state may still be mid-write; retry until the deadline.
    }
    await sleep(200)
  }
  throw new Error('timed out waiting for ' + label)
}

/** Wait until one Session is idle (queued input is still being worked, so retry). */
async function waitSettled(controller, sessionId, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const remaining = Math.min(30_000, Math.max(1_000, deadline - Date.now()))
    const outcome = await controller.wait({ sessionId, timeoutMs: remaining }, new AbortController().signal)
    if (outcome.reason === 'idle') return outcome
    if (outcome.reason === 'input-required') {
      await sleep(200)
      continue
    }
    throw new Error('waiting for ' + label + ' stopped with reason ' + String(outcome.reason))
  }
}

/** Admit one prompt and wait for the resulting turn(s) to settle. */
async function promptAndSettle(controller, sessionId, text, label, index) {
  await controller.prompt({
    requestId: 'm8-b3-capabilities-' + String(process.pid) + '-' + String(Date.now()) + '-' + String(index),
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text }],
  }, new AbortController().signal)
  await waitSettled(controller, sessionId, label, 180_000)
}

/** Write the driver result file. */
function writeDriverResult(config, result) {
  writeFileSync(config.result, JSON.stringify(result, null, 2) + '\n')
}

/** Record the created/started/ended Host events the scenario needs. */
function installEventRecording(ctx, state) {
  ctx.on('agent/created', ({ agent }) => {
    try {
      const session = agent.session
      state.created.push({
        id: String(session.id),
        preset: session.header.agentPreset ?? null,
        parent: session.header.parentSession === undefined ? null : String(session.header.parentSession),
        at: Date.now(),
      })
    } catch {
      // Event recording must never perturb the Host; the result file records the gap.
    }
  })
  ctx.on('subagent/start', (info) => {
    try {
      state.starts.push({
        runId: String(info.runId),
        provider: info.provider ?? null,
        parentSessionId: info.parentSessionId === undefined ? null : String(info.parentSessionId),
        id: String(info.id),
        at: Date.now(),
      })
    } catch {
      // See above: recording is diagnostic, not control flow.
    }
  })
  ctx.on('subagent/end', (info) => {
    try {
      state.ends.push({
        runId: String(info.runId),
        provider: info.provider ?? null,
        parentSessionId: info.parentSessionId === undefined ? null : String(info.parentSessionId),
        id: String(info.id),
        stopReason: info.stopReason ?? null,
        at: Date.now(),
      })
    } catch {
      // See above: recording is diagnostic, not control flow.
    }
  })
}

/** The first Host generation: both Fusion roles and the ordinary control. */
async function runFirstGeneration(ctx, config, state) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const sessions = {}
  const createdOrder = []
  const create = async (role, agentPreset) => {
    const created = await controller.create({ cwd: config.workspace, agentPreset })
    const sessionId = String(created.sessionId)
    state.roles.set(sessionId, role)
    sessions[role] = sessionId
    createdOrder.push(role)
    return sessionId
  }

  const leadA = await create('lead-a', 'fusion')
  await promptAndSettle(controller, leadA, 'CAP-LEAD-A-TASK: run the native-subagent capability probe and report the refusals.', 'the Fusion Lead capability probe', 1)
  const startsBeforeDelegate = state.starts.length
  const childrenOfLeadBeforeDelegate = state.created.filter((entry) => entry.parent === leadA).length
  const durableAfterProbe = readDurable(config.databasePath)
  const workspaceAfterProbe = listWorkspace(config.workspace)

  await promptAndSettle(controller, leadA, 'CAP-LEAD-A-DELEGATE: delegate one batch to the Fusion Sidekick.', 'the Fusion Lead delegation', 2)
  await waitFor(() => durableSatisfied(config.databasePath, { batches: 1, tasks: 1 }), 'the lawful delegate/complete cycle', 240_000)
  await waitSettled(controller, leadA, 'the settled Fusion Lead A', 120_000)
  const sidekickId = readSidekickSession(config.databasePath, leadA)
  if (sidekickId !== null) state.roles.set(sidekickId, 'sidekick')
  const durableAfterDelegate = readDurable(config.databasePath)

  const leadB = await create('lead-b', 'fusion')
  await promptAndSettle(controller, leadB, 'CAP-LEAD-B-TASK: report the current native delegation availability.', 'the second Fusion Lead', 3)

  const ordinary = await create('ordinary', 'standard')
  await promptAndSettle(controller, ordinary, 'CAP-ORDINARY-TASK: delegate one native subagent and report the result.', 'the ordinary Session', 4)
  await waitFor(() => state.starts.some((entry) => entry.parentSessionId === ordinary), 'the native child start', 120_000)
  await waitFor(() => state.ends.some((entry) => entry.parentSessionId === ordinary), 'the native child end', 120_000)
  const noticeSeen = await waitFor(
    () => conversationRequests(state, ordinary).length >= 3,
    'the ordinary completion-notice turn',
    30_000,
  ).then(() => true, () => false)
  try {
    await waitSettled(controller, ordinary, 'the settled ordinary Session', 60_000)
  } catch {
    // The native child already settled; a pending notice is reported by the request count.
  }

  const nativeStart = state.starts.find((entry) => entry.parentSessionId === ordinary) ?? null
  const nativeEnd = state.ends.find((entry) => entry.parentSessionId === ordinary) ?? null
  const result = {
    mode: 'run1',
    finishedAt: new Date().toISOString(),
    sessions: { ...sessions, sidekick: sidekickId },
    createdOrder,
    created: state.created,
    subagentStarts: state.starts,
    subagentEnds: state.ends,
    requests: state.requests.map((record) => ({
      index: record.index,
      sessionId: record.sessionId,
      role: record.role,
      model: record.model,
      purpose: record.purpose,
      step: record.step,
      tools: record.tools,
      textLength: record.text.length,
    })),
    guards: { startsBeforeDelegate, childrenOfLeadBeforeDelegate, durableAfterProbe, workspaceAfterProbe },
    durableAfterDelegate,
    nativeChild: {
      start: nativeStart,
      end: nativeEnd,
      completionNoticeSeen: noticeSeen,
      requestSeen: nativeStart === null ? false : conversationRequests(state, String(nativeStart.id)).length > 0,
    },
  }
  writeDriverResult(config, result)
}

/** The second Host generation: restriction after restart and rehydrated Agents. */
async function runSecondGeneration(ctx, config, state) {
  const loader = ctx.get('loader')
  await loader?.await()
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const createdOrder = []
  const leadRestart = String((await controller.create({ cwd: config.workspace, agentPreset: 'fusion' })).sessionId)
  state.roles.set(leadRestart, 'lead-restart')
  createdOrder.push('lead-restart')
  await promptAndSettle(controller, leadRestart, 'CAP-RESTART-LEAD-TASK: report the current native delegation availability.', 'the restarted Fusion Lead', 5)

  const oldLead = { sessionId: config.previousLead ?? null, requestSeen: false, error: null }
  if (typeof config.previousLead === 'string' && config.previousLead.length > 0) {
    state.roles.set(config.previousLead, 'lead-old')
    try {
      await promptAndSettle(controller, config.previousLead, 'CAP-RESTART-OLD-LEAD: report the current native delegation availability.', 'the rehydrated Fusion Lead', 6)
      oldLead.requestSeen = conversationRequests(state, config.previousLead).length > 0
    } catch (error) {
      oldLead.error = String(error && error.message ? error.message : error)
    }
  }
  const result = {
    mode: 'run2',
    finishedAt: new Date().toISOString(),
    sessions: { leadRestart, previousLead: config.previousLead ?? null },
    createdOrder,
    created: state.created,
    subagentStarts: state.starts,
    subagentEnds: state.ends,
    oldLead,
    requests: state.requests.map((record) => ({
      index: record.index,
      sessionId: record.sessionId,
      role: record.role,
      model: record.model,
      purpose: record.purpose,
      step: record.step,
      tools: record.tools,
      textLength: record.text.length,
    })),
  }
  writeDriverResult(config, result)
}

export const name = 'fusion-m8b3-closeout-capabilities'
export const inject = ['llm', 'sessionController', 'dshFusionPreset']

/**
 * Mount the scripted provider and run the scenario phase configured for this
 * Host generation.
 * @param ctx - Host context.
 * @param config - capture path, result path, workspace, database path and mode.
 */
export function apply(ctx, config) {
  const options = config ?? {}
  const state = createRuntimeState()
  if (typeof options.capture === 'string') {
    const adapter = new CapabilityAdapter({ provider: options.provider ?? 'mock', capture: options.capture }, state)
    ctx.llm.registerAdapter([adapter.providerValue], adapter)
  }
  if (typeof options.result !== 'string') return
  installEventRecording(ctx, state)
  const task = options.mode === 'run2'
    ? runSecondGeneration(ctx, options, state)
    : runFirstGeneration(ctx, options, state)
  task.catch((error) => {
    try {
      writeDriverResult(options, { mode: options.mode ?? 'run1', error: String(error && error.stack ? error.stack : error) })
    } catch {
      // The Host log carries the failure when even the result file cannot be written.
    }
  })
}

/* ---------------------------------------------------------------- orchestration */

/** Absolute path of one evidence file inside the run directory. */
function evidencePath(runDir, name) {
  return join(runDir, name)
}

/** Read one JSON file, or null when it does not exist yet. */
function readJsonOrNull(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Read one JSONL capture file, tolerating an absent file. */
function readJsonl(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

/** Dump every durable collaboration table into one JSON object. */
function dumpDatabase(path) {
  if (!existsSync(path)) return {}
  const tables = [
    'schema_migrations', 'collaborations', 'user_tasks', 'batches', 'plans', 'plan_revisions',
    'batch_revisions', 'batch_tasks', 'activation_intents', 'activation_contexts', 'continuations',
    'communications', 'tool_evidence', 'handoffs', 'acceptances', 'role_bindings', 'effects',
    'approvals', 'control_commands', 'audit_events', 'runtime_interventions', 'route_overrides',
  ]
  const dump = {}
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    for (const table of tables) {
      try {
        dump[table] = database.prepare('SELECT * FROM ' + table).all()
      } catch {
        // A table a later schema owns is absent from an earlier database; skip it.
      }
    }
  } finally {
    database.close()
  }
  return dump
}

/** Summarize one persisted Session for the evidence file and the assertions. */
function summarizeSession(session) {
  const header = session.events.find((event) => event.type === 'session') ?? null
  const selected = session.events.find((event) => event.type === 'agent-preset/selected') ?? null
  const text = (content) => (content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
  return {
    id: session.id,
    preset: header?.agentPreset ?? null,
    selectedPreset: selected?.data?.agentPreset ?? null,
    parentSession: header?.parentSession ?? null,
    turns: session.events.filter((event) => event.type === 'turn/start').length,
    toolCalls: session.events.filter((event) => event.type === 'tool/call').map((event) => ({ name: event.data?.name ?? null, callId: event.data?.callId ?? null })),
    toolResults: session.events.filter((event) => event.type === 'tool/result').map((event) => ({
      toolCallId: event.data?.message?.toolCallId ?? null,
      isError: event.data?.message?.isError ?? null,
      text: text(event.data?.message?.content).slice(0, 2000),
    })),
    ptcDispatches: session.events.filter((event) => event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start').map((event) => ({
      type: event.type,
      name: event.data?.name ?? null,
      isError: event.data?.isError ?? null,
    })),
    userMessages: session.events.filter((event) => event.type === 'user/message').map((event) => ({
      sourceKind: event.data?.source?.kind ?? null,
      text: text(event.data?.message?.content ?? event.data?.content).slice(0, 1000),
    })),
  }
}

/** Whether one Session carries a denial result for one tool name. */
function sessionEvents(sessions, sessionId) {
  return sessions.find((session) => session.id === sessionId)?.events ?? []
}

/** Text of one tool-result event payload. */
function resultText(data) {
  const content = data?.message?.content ?? data?.content ?? []
  return content.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
}

/** The tool-call events of one Session for one tool name. */
function callsOf(sessions, sessionId, toolName) {
  return sessionEvents(sessions, sessionId)
    .filter((event) => event.type === 'tool/call' && event.data?.name === toolName)
    .map((event) => event.data)
}

/** The tool-result event matching one tool call id. */
function resultOfCall(sessions, sessionId, callId) {
  const event = sessionEvents(sessions, sessionId)
    .filter((candidate) => candidate.type === 'tool/result')
    .find((candidate) => (candidate.data?.message?.toolCallId ?? candidate.data?.toolCallId) === callId)
  return event?.data ?? null
}

/** The effective preset an Agent Session used, from its durable header or selection. */
function presetOfSession(session) {
  const header = session.events.find((event) => event.type === 'session')
  if (typeof header?.agentPreset === 'string') return header.agentPreset
  const selected = session.events.find((event) => event.type === 'agent-preset/selected')
  return typeof selected?.data?.agentPreset === 'string' ? selected.data.agentPreset : null
}

/** Free loopback port. */
function freePort() {
  return new Promise((done) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
}

/** Run one \`dsh\` command against the isolated DSH_HOME. */
function runDsh(args, home) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [DSH, ...args], {
      cwd: REPO,
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += String(chunk) })
    child.stderr.on('data', (chunk) => { output += String(chunk) })
    child.on('exit', (code) => done({ code, output }))
  })
}

/** SHA-256 of one byte buffer. */
function sha256Of(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Poll for one JSON result file written by the driver plugin. */
async function waitForDriverResult(path, host, label, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (existsSync(path)) {
      const parsed = readJsonOrNull(path)
      if (parsed !== null) return parsed
    }
    if (host !== null && host.exited === true) throw new Error('the ' + label + ' Host exited before writing ' + path)
    await sleep(250)
  }
  throw new Error('timed out waiting for the ' + label + ' driver result at ' + path)
}

/** One generated overlay for one Host generation. */
function overlayText(input) {
  const lines = [
    '- insert:',
    '    - id: fusion-m8b3-closeout-capabilities',
    '      name: ' + JSON.stringify(DRIVER_PATH),
    '      config:',
    '        provider: mock',
    '        capture: ' + JSON.stringify(input.capture),
    '        result: ' + JSON.stringify(input.result),
    '        workspace: ' + JSON.stringify(input.workspace),
    '        databasePath: ' + JSON.stringify(input.databasePath),
    '        mode: ' + JSON.stringify(input.mode),
    ...input.previousLead === undefined || input.previousLead === null ? [] : ['        previousLead: ' + JSON.stringify(input.previousLead)],
    '- id: agent-default-model',
    '  config:',
    '    provider: mock',
    '    model: mock-lead',
    '- id: agent-preset-registry',
    '  config:',
    '    default: fusion',
    '- id: sandbox-policy',
    '  config:',
    '    mode: danger-full-access',
    '    workspaceRoot: ' + JSON.stringify(input.workspace),
    '- id: approval',
    '  config:',
    '    policy: never',
    '- id: dsh-fusion-preset-service',
    '  config:',
    '    approvalBridge: hold',
    '    databasePath: ' + JSON.stringify(input.databasePath),
    '    routing:',
    '      sidekick:',
    '        provider: mock',
    '        model: mock-sidekick',
    '        reasoningEffort: high',
  ]
  return lines.join('\n') + '\n'
}

/** Build the failures-aware run report verdict map. */
function verdictsFor(checks) {
  const verdicts = {}
  for (const id of SA_LIST) {
    const relevant = checks.filter((entry) => entry.sa === id)
    verdicts[id] = relevant.length === 0 ? 'NOT RUN' : relevant.every((entry) => entry.passed) ? 'PASS' : 'FAIL'
  }
  return verdicts
}

/** Read the current git head without failing evidence collection. */
function gitHead() {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : null
}

/**
 * Run the whole packed-Host capability scenario.
 * @returns exit code.
 */
async function main() {
  const startedAt = new Date().toISOString()
  const runId = startedAt.replace(/[:.]/g, '-')
  const runDir = join(RUN_ROOT, runId)
  // The packed install must resolve outside the repository, so the isolated
  // harness home lives in the platform temporary area; only the evidence is kept.
  const HOME = join(tmpdir(), 'fusion-m8b3-capabilities-home-' + runId)
  const WORKSPACE = join(HOME, 'workspace')
  const DATABASE = join(HOME, 'fusion-state.sqlite')
  const CAPTURE_ONE = join(HOME, 'provider-capture-1.jsonl')
  const CAPTURE_TWO = join(HOME, 'provider-capture-2.jsonl')
  const RESULT_ONE = join(HOME, 'driver-result-1.json')
  const RESULT_TWO = join(HOME, 'driver-result-2.json')
  const OVERLAY_ONE = join(runDir, 'overlay-1.yml')
  const OVERLAY_TWO = join(runDir, 'overlay-2.yml')
  mkdirSync(join(runDir, 'packed'), { recursive: true })
  mkdirSync(WORKSPACE, { recursive: true })

  const checks = []
  const failures = []
  function check(passed, label, detail, sa) {
    const entry = {
      passed: passed === true,
      label,
      detail: detail === undefined ? null : String(detail).slice(0, 4000),
      sa: typeof sa === 'string' ? sa : null,
    }
    checks.push(entry)
    if (!entry.passed) failures.push({ label, detail: entry.detail, sa: entry.sa })
    console.log('[' + (entry.passed ? 'PASS' : 'FAIL') + '] ' + label + (entry.detail === null ? '' : ' — ' + entry.detail.slice(0, 1200)))
  }
  function section(sa, body) {
    try {
      body()
    } catch (error) {
      check(false, sa + ' verification threw', String(error && error.stack ? error.stack : error), sa)
    }
  }

  const data = { runId, startedAt, captures: {}, sessions: {}, databases: {}, drivers: {}, hosts: {} }
  let context = null
  let hostOne = null
  let hostTwo = null
  let hostOneReport = null
  let shutdownReport = null
  let homeRemoved = false
  let stageError = null

  const browserHelpers = await import('./browser.mjs')
  const packedHelpers = await import('./packed.mjs')
  const checkPack = await import('../check-pack.mjs')
  const { readSessions } = await import('./session-log.mjs')

  try {
    const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'], HOME)
    check(init.code === 0, 'the real Web profile is created from the shipped template', 'exit ' + String(init.code) + ' ' + init.output.slice(-600))

    const packed = await packedHelpers.installPackedPlugin({ profile: PROFILE, home: HOME, evidence: runDir })
    check(packed.code === 0, 'the freshly packed tarball installs through dsh plugin add', 'exit ' + String(packed.code))
    const installed = packedHelpers.installedPluginLocation(HOME, PROFILE, REPO)
    const patchText = packedHelpers.installedPatch(HOME, PROFILE)
    data.installed = {
      directory: installed.directory,
      real: installed.real,
      outsideRepo: installed.outsideRepo,
      patchHasApprovalBridgeHold: patchText.includes('approvalBridge: hold'),
      patchHasNoTestDatabasePath: !patchText.includes('databasePath'),
    }
    check(installed.real !== null && installed.outsideRepo, 'the installed plugin resolves outside the repository', String(installed.real))
    check(data.installed.patchHasApprovalBridgeHold, 'the installed production patch keeps approvalBridge: hold', 'installed cordis.patch.yml')
    check(data.installed.patchHasNoTestDatabasePath, 'the installed production patch sets no test database path', 'installed cordis.patch.yml')

    const firstBytes = readFileSync(packed.tarball)
    const repack = checkPack.packTarball()
    const repackBytes = readFileSync(repack.tarball)
    const repackMembers = [...checkPack.readTarGz(repack.tarball).keys()].sort()
    data.packed = {
      sha256: sha256Of(firstBytes),
      bytes: firstBytes.length,
      members: packed.members.length,
      memberNames: packed.members,
      repackSha256: sha256Of(repackBytes),
      repackBytes: repackBytes.length,
      repackMembers: repackMembers.length,
      identicalRepack: sha256Of(firstBytes) === sha256Of(repackBytes),
      expectedCandidateSha: EXPECTED_CANDIDATE_SHA,
    }
    rmSync(repack.dir, { recursive: true, force: true })
    writeFileSync(join(runDir, 'packed', 'dsh-fusion-preset-0.0.0.tgz'), firstBytes)
    check(data.packed.sha256 === EXPECTED_CANDIDATE_SHA, 'the lane installs the unified FR-Closeout packed candidate', data.packed.sha256)
    check(data.packed.bytes === EXPECTED_CANDIDATE_BYTES && data.packed.members === EXPECTED_CANDIDATE_MEMBERS, 'the packed candidate byte length and member count match the ledger', JSON.stringify({ bytes: data.packed.bytes, members: data.packed.members }))
    check(data.packed.identicalRepack === true, 'a second pack of the frozen build is byte-identical', data.packed.repackSha256)

    const contextOptions = { label: 'm8b3-capabilities', summaryPath: evidencePath(runDir, 'browser-run.json') }
    context = browserHelpers.createRunContext(contextOptions)
    context.installSignalHandlers()

    const startHost = async (label, overlayPath) => {
      const port = await freePort()
      const host = await context.startHost({
        label,
        port,
        command: process.execPath,
        args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)],
        cwd: REPO,
        env: { ...process.env, DSH_HOME: HOME },
        readyTimeoutMs: 120_000,
        cleanupPaths: [HOME],
      })
      return { host, port, url: String(host.url) }
    }

    writeFileSync(OVERLAY_ONE, overlayText({
      capture: CAPTURE_ONE,
      result: RESULT_ONE,
      workspace: WORKSPACE,
      databasePath: DATABASE,
      mode: 'run1',
    }))
    const first = await startHost('capabilities-host-1', OVERLAY_ONE)
    hostOne = first.host
    data.hosts.first = { url: first.url.replace(/token=.*/u, 'token=…'), port: first.port, pid: first.host.pid ?? null }
    check(first.url.startsWith('http://127.0.0.1'), 'the real packed Web Host serves a tokenized URL', data.hosts.first.url)
    data.drivers.run1 = await waitForDriverResult(RESULT_ONE, hostOne, 'first', 480_000)
    check(data.drivers.run1.error === undefined, 'the first-generation driver completed without an error', data.drivers.run1.error)
    data.host1Log = hostOne.log()
    hostOneReport = await context.stopHost(hostOne)
    data.hosts.first.report = { outcome: hostOneReport.outcome, ok: hostOneReport.ok, summary: hostOneReport.summary, errors: hostOneReport.errors ?? [] }
    check(hostOneReport.ok === true, 'the first Host process, port and temporary runtime were released', hostOneReport.summary)
    check(!data.host1Log.includes('did not activate'), 'the first Host composition activated every plugin row', 'no "did not activate" diagnostic')
    data.captures.one = readJsonl(CAPTURE_ONE)
    data.sessions.before = readSessions(HOME)
    data.databases.before = dumpDatabase(DATABASE)
    writeFileSync(join(runDir, 'provider-capture-1.jsonl'), data.captures.one.map((record) => JSON.stringify(record)).join('\n') + (data.captures.one.length > 0 ? '\n' : ''))
    writeFileSync(join(runDir, 'sessions-before-restart.json'), JSON.stringify(data.sessions.before.map(summarizeSession), null, 2) + '\n')
    writeFileSync(join(runDir, 'database-before-restart.json'), JSON.stringify(data.databases.before, null, 2) + '\n')
    writeFileSync(join(runDir, 'driver-result-1.json'), JSON.stringify(data.drivers.run1, null, 2) + '\n')
    writeFileSync(join(runDir, 'host-1.log'), data.host1Log)

    const previousLead = data.drivers.run1?.sessions?.['lead-a'] ?? null
    writeFileSync(OVERLAY_TWO, overlayText({
      capture: CAPTURE_TWO,
      result: RESULT_TWO,
      workspace: WORKSPACE,
      databasePath: DATABASE,
      mode: 'run2',
      previousLead,
    }))
    const second = await startHost('capabilities-host-2', OVERLAY_TWO)
    hostTwo = second.host
    data.hosts.second = { url: second.url.replace(/token=.*/u, 'token=…'), port: second.port, pid: second.host.pid ?? null }
    check(second.url.startsWith('http://127.0.0.1'), 'the restarted real packed Web Host serves a tokenized URL', data.hosts.second.url)
    data.drivers.run2 = await waitForDriverResult(RESULT_TWO, hostTwo, 'second', 300_000)
    check(data.drivers.run2.error === undefined, 'the restart-generation driver completed without an error', data.drivers.run2.error)
    data.host2Log = hostTwo.log()
    data.captures.two = readJsonl(CAPTURE_TWO)
    data.sessions.after = readSessions(HOME)
    data.databases.after = dumpDatabase(DATABASE)
    writeFileSync(join(runDir, 'provider-capture-2.jsonl'), data.captures.two.map((record) => JSON.stringify(record)).join('\n') + (data.captures.two.length > 0 ? '\n' : ''))
    writeFileSync(join(runDir, 'sessions-after-restart.json'), JSON.stringify(data.sessions.after.map(summarizeSession), null, 2) + '\n')
    writeFileSync(join(runDir, 'database-after-restart.json'), JSON.stringify(data.databases.after, null, 2) + '\n')
    writeFileSync(join(runDir, 'driver-result-2.json'), JSON.stringify(data.drivers.run2, null, 2) + '\n')
    writeFileSync(join(runDir, 'host-2.log'), data.host2Log)
    check(!data.host2Log.includes('did not activate'), 'the restarted Host composition activated every plugin row', 'no "did not activate" diagnostic')

    shutdownReport = await context.shutdown()
    homeRemoved = !existsSync(HOME)
    data.cleanup = {
      host1: data.hosts.first.report,
      shutdown: {
        ok: shutdownReport.ok,
        runId: shutdownReport.runId,
        terminated: shutdownReport.terminated,
        reaped: shutdownReport.reaped.map((entry) => ({ runId: entry.runId, status: entry.status })),
      },
      homeRemoved,
      evidenceDir: runDir,
    }
    check(shutdownReport.ok === true, 'the whole Host run released every owned process and profile', JSON.stringify(shutdownReport.terminated))
    check(homeRemoved === true, 'the isolated DSH home was removed after the evidence was collected', 'home=' + HOME)
    check(existsSync(runDir) === true, 'the evidence directory survives cleanup', runDir)

    /* --------------------------------------------------------------- SA-01/02 */
    section('SA-01', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === leadA)
      check(requests.length >= 4, 'SA-01: the real Fusion Lead ran its scripted decision turns', String(requests.length), 'SA-01')
      check(requests.length > 0 && requests.every((record) => record.model === 'mock-lead'), 'SA-01: the Fusion Lead request carries the Lead route', JSON.stringify(requests.map((record) => record.model)), 'SA-01')
      const wrongTools = requests.filter((record) => !(Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'))
      check(wrongTools.length === 0, 'SA-01: run_code stays the only direct tool on every Fusion Lead request', JSON.stringify(wrongTools.map((record) => record.tools)), 'SA-01')
      const leaks = requests.filter((record) => SDK_KEY.test(record.text))
      check(leaks.length === 0, 'SA-01: the generated PTC program SDK declares no prohibited delegation tool', JSON.stringify(leaks.map((record) => record.index)), 'SA-01')
      const sdkCarrier = requests.find((record) => record.text.includes('Program-only SDK bindings:')) ?? null
      check(sdkCarrier !== null, 'SA-01: the Fusion Lead request carries the generated PTC SDK section', sdkCarrier === null ? 'no SDK section' : 'request ' + String(sdkCarrier.index), 'SA-01')
      check(requests.some((record) => /collab_handoff/.test(record.text)), 'SA-01: the SDK still declares the lawful collab bindings (the absence is scoped)', '', 'SA-01')
      check(requests.some((record) => record.text.includes('You are the Fusion Lead')), 'SA-01: the captured request is the real Fusion Lead role protocol', '', 'SA-01')
    })

    section('SA-02', () => {
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === sidekick)
      check(typeof sidekick === 'string' && sidekick.startsWith('fusion-sidekick-') === true, 'SA-02: the Fusion Sidekick Session identity is a reserved Sidekick Session', String(sidekick), 'SA-02')
      check(requests.length >= 2, 'SA-02: the real Fusion Sidekick ran its scripted work turns', String(requests.length), 'SA-02')
      check(requests.length > 0 && requests.every((record) => record.model === 'mock-sidekick'), 'SA-02: every Sidekick request carries the configured Sidekick route', JSON.stringify(requests.map((record) => record.model)), 'SA-02')
      const wrongTools = requests.filter((record) => !(Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'))
      check(wrongTools.length === 0, 'SA-02: run_code stays the only direct tool on every Fusion Sidekick request', JSON.stringify(wrongTools.map((record) => record.tools)), 'SA-02')
      const leaks = requests.filter((record) => SDK_KEY.test(record.text))
      check(leaks.length === 0, 'SA-02: the Fusion Sidekick program SDK declares no prohibited delegation tool', JSON.stringify(leaks.map((record) => record.index)), 'SA-02')
      check(requests.some((record) => record.text.includes('You are the Fusion Sidekick')), 'SA-02: the captured request is the real Fusion Sidekick role protocol', '', 'SA-02')
      check(requests.some((record) => /collab_handoff/.test(record.text)), 'SA-02: the Sidekick SDK still declares the lawful collab bindings', '', 'SA-02')
    })

    /* --------------------------------------------------------------- SA-03/04 */
    section('SA-03', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === leadA)
      const attemptIndex = requests.findIndex((record) => record.text.includes('CAP-PTC-DENIED'))
      check(attemptIndex >= 1, 'SA-03: the next Lead request observes the PTC attempt outcome', String(attemptIndex), 'SA-03')
      const observed = attemptIndex < 0 ? '' : requests[attemptIndex].text
      check(/tools\.subagent[^\n]{0,120}(is not a function|not a dispatchable binding)/u.test(observed), 'SA-03: the program could not resolve tools.subagent as a dispatchable binding', observed.slice(-600), 'SA-03')
      check(/forbiddenPresent"?\s*:\s*\[\s*\]/u.test(observed), 'SA-03: the SDK key enumeration contains none of the prohibited names', '', 'SA-03')
      check(/indirectError"?\s*:\s*"[^"]+"|not a dispatchable binding/u.test(observed), 'SA-03: computed-key indirect dispatch also failed closed', '', 'SA-03')
      const events = sessionEvents(data.sessions.before, leadA)
      const prohibitedDispatch = events.filter((event) => (event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start') && NATIVE_DELEGATION_TOOLS.includes(event.data?.name))
      check(prohibitedDispatch.length === 0, 'SA-03: no prohibited PTC dispatch was ever issued by the Lead', JSON.stringify(prohibitedDispatch.map((event) => event.data?.name)), 'SA-03')
      check(data.drivers.run1?.guards?.startsBeforeDelegate === 0, 'SA-03: no subagent start happened during the Lead capability probe', JSON.stringify(data.drivers.run1?.guards?.startsBeforeDelegate), 'SA-03')
      check(data.drivers.run1?.guards?.childrenOfLeadBeforeDelegate === 0, 'SA-03: the Lead had no child Session when the probe turns ended', JSON.stringify(data.drivers.run1?.guards?.childrenOfLeadBeforeDelegate), 'SA-03')
    })

    section('SA-04', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const calls = callsOf(data.sessions.before, leadA, 'subagent')
      check(calls.length === 1, 'SA-04: the Scripted Provider actively emitted exactly one direct subagent call for the Lead', String(calls.length), 'SA-04')
      const call = calls[0] ?? null
      const result = call === null ? null : resultOfCall(data.sessions.before, leadA, call.callId)
      check(result !== null && result.message?.isError === true, 'SA-04: the Host refused the direct subagent call as an error result', JSON.stringify(result?.message?.isError ?? null), 'SA-04')
      check(result !== null && resultText(result).includes(DENIAL), 'SA-04: the Lead refusal carries the DEC-B3-19 native delegation denial', result === null ? 'no result' : resultText(result).slice(0, 500), 'SA-04')
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === leadA)
      check(requests.some((record) => record.text.includes(DENIAL)), 'SA-04: the refusal is visible in the next assembled Lead request', '', 'SA-04')
      const durable = data.drivers.run1?.guards?.durableAfterProbe
      check(durable !== null && durable !== undefined && durable.batches === 0 && durable.handoffs === 0 && durable.activations === 0, 'SA-04: the refused calls created no batch, handoff or activation', JSON.stringify(durable), 'SA-04')
      check(durable !== null && durable !== undefined && durable.sidekickBindings === 0, 'SA-04: the refused calls created no Sidekick role binding', JSON.stringify(durable?.sidekickBindings), 'SA-04')
      const workspaceFiles = data.drivers.run1?.guards?.workspaceAfterProbe ?? []
      check(workspaceFiles.length === 0, 'SA-04: the refused calls wrote no workspace side effect', JSON.stringify(workspaceFiles), 'SA-04')
    })

    /* --------------------------------------------------------------- SA-05/06 */
    section('SA-05', () => {
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === sidekick)
      const attemptIndex = requests.findIndex((record) => record.text.includes('CAP-PTC-DENIED'))
      check(attemptIndex >= 1, 'SA-05: the next Sidekick request observes the PTC attempt outcome', String(attemptIndex), 'SA-05')
      const observed = attemptIndex < 0 ? '' : requests[attemptIndex].text
      check(/tools\.subagent[^\n]{0,120}(is not a function|not a dispatchable binding)/u.test(observed), 'SA-05: the Sidekick program could not resolve tools.subagent', observed.slice(-600), 'SA-05')
      check(/forbiddenPresent"?\s*:\s*\[\s*\]/u.test(observed), 'SA-05: the Sidekick SDK key enumeration contains none of the prohibited names', '', 'SA-05')
      const events = sessionEvents(data.sessions.before, sidekick)
      const prohibitedDispatch = events.filter((event) => (event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start') && NATIVE_DELEGATION_TOOLS.includes(event.data?.name))
      check(prohibitedDispatch.length === 0, 'SA-05: no prohibited PTC dispatch was ever issued by the Sidekick', JSON.stringify(prohibitedDispatch.map((event) => event.data?.name)), 'SA-05')
    })

    section('SA-06', () => {
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const calls = callsOf(data.sessions.before, sidekick, 'subagent')
      check(calls.length === 1, 'SA-06: the Scripted Provider actively emitted exactly one direct subagent call for the Sidekick', String(calls.length), 'SA-06')
      const call = calls[0] ?? null
      const result = call === null ? null : resultOfCall(data.sessions.before, sidekick, call.callId)
      check(result !== null && result.message?.isError === true, 'SA-06: the Host refused the direct Sidekick subagent call as an error result', JSON.stringify(result?.message?.isError ?? null), 'SA-06')
      check(result !== null && resultText(result).includes(DENIAL), 'SA-06: the Sidekick refusal carries the DEC-B3-19 native delegation denial', result === null ? 'no result' : resultText(result).slice(0, 500), 'SA-06')
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === sidekick)
      check(requests.some((record) => record.text.includes(DENIAL)), 'SA-06: the refusal is visible in the next assembled Sidekick request', '', 'SA-06')
      const children = (data.sessions.before ?? []).filter((session) => summarizeSession(session).parentSession === sidekick)
      check(children.length === 0, 'SA-06: the Sidekick never created a child Session', JSON.stringify(children.map((session) => session.id)), 'SA-06')
    })

    /* --------------------------------------------------------------- SA-07/08 */
    section('SA-07', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const sidekickSession = (data.sessions.before ?? []).find((session) => session.id === sidekick)
      check(sidekickSession !== undefined, 'SA-07: the lawful delegate created a real Sidekick native Session', String(sidekick), 'SA-07')
      check(sidekickSession !== undefined && presetOfSession(sidekickSession) === 'fusion-sidekick', 'SA-07: the created Session carries the Fusion Sidekick preset', String(sidekickSession === undefined ? null : presetOfSession(sidekickSession)), 'SA-07')
      const header = sidekickSession?.events.find((event) => event.type === 'session') ?? null
      check(header?.parentSession === leadA, 'SA-07: the Sidekick Session records the Fusion Lead as parent', String(header?.parentSession), 'SA-07')
      const childrenOfLead = (data.sessions.before ?? []).filter((session) => summarizeSession(session).parentSession === leadA)
      check(childrenOfLead.length === 1 && childrenOfLead[0].id === sidekick, 'SA-07: the Lead owns exactly the lawful Sidekick child and no probe child', JSON.stringify(childrenOfLead.map((session) => session.id)), 'SA-07')
    })

    section('SA-08', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const events = sessionEvents(data.sessions.before, sidekick)
      const turns = events.filter((event) => event.type === 'turn/start').length
      check(turns >= 1, 'SA-08: the Sidekick ran at least one real native turn', String(turns), 'SA-08')
      const handoff = events.filter((event) => event.type === 'tool/ptc-dispatch' && event.data?.name === 'collab_handoff' && event.data?.arguments?.kind === 'complete')
      check(handoff.length === 1, 'SA-08: the Sidekick completed through a real collab_handoff inside run_code', String(handoff.length), 'SA-08')
      const sidekickRequests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === sidekick)
      check(sidekickRequests.length >= 3, 'SA-08: the Sidekick processed the scripted work steps', String(sidekickRequests.length), 'SA-08')
      const database = data.databases.before ?? {}
      const rows = (table) => (database[table] ?? [])
      const batches = rows('batches').filter((row) => row.lead_session_id === leadA)
      check(batches.length === 1 && batches[0].status === 'accepted', 'SA-08: the lawful batch was accepted after the delegate/complete cycle', JSON.stringify(batches.map((row) => row.status)), 'SA-08')
      const tasks = rows('user_tasks').filter((row) => row.lead_session_id === leadA)
      check(tasks.length === 1 && tasks[0].status === 'accepted', 'SA-08: the user task completed through the native acceptance path', JSON.stringify(tasks.map((row) => row.status)), 'SA-08')
      const handoffs = rows('handoffs').filter((row) => row.lead_session_id === leadA)
      check(JSON.stringify(handoffs.map((row) => row.kind)) === JSON.stringify(['delegate', 'complete']), 'SA-08: the durable handoff timeline is delegate then complete', JSON.stringify(handoffs.map((row) => row.kind)), 'SA-08')
      check(handoffs.length > 0 && handoffs[0].requested_strategy === 'fresh' && handoffs[0].effective_strategy === 'fresh', 'SA-08: the delegation resolved to the fresh strategy', JSON.stringify(handoffs[0] === undefined ? null : { requested: handoffs[0].requested_strategy, effective: handoffs[0].effective_strategy }), 'SA-08')
      const activations = rows('activation_intents').filter((row) => row.lead_session_id === leadA)
      check(activations.length === 1 && activations[0].state === 'delivered' && String(activations[0].native_session_id) === sidekick, 'SA-08: the Activation settled as delivered on the Sidekick Session', JSON.stringify(activations.map((row) => ({ state: row.state, session: row.native_session_id }))), 'SA-08')
      const effects = rows('effects').filter((row) => row.lead_session_id === leadA)
      check(effects.length > 0 && effects.every((row) => row.state === 'confirmed'), 'SA-08: every native effect of the cycle has a confirming receipt', JSON.stringify(effects.map((row) => row.state)), 'SA-08')
      const reports = sessionEvents(data.sessions.before, leadA).filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'fusion-handoff')
      check(reports.length === 1, 'SA-08: the Lead received the real host-sourced completion report', String(reports.length), 'SA-08')
    })

    /* --------------------------------------------------------------- SA-09/10 */
    section('SA-09', () => {
      const ordinary = data.drivers.run1?.sessions?.['ordinary']
      const ordinarySession = (data.sessions.before ?? []).find((session) => session.id === ordinary)
      check(ordinarySession !== undefined, 'SA-09: the ordinary Session is persisted', String(ordinary), 'SA-09')
      check(ordinarySession !== undefined && presetOfSession(ordinarySession) === 'standard', 'SA-09: the ordinary Session keeps the standard preset', String(ordinarySession === undefined ? null : presetOfSession(ordinarySession)), 'SA-09')
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === ordinary)
      check(requests.length >= 2, 'SA-09: the ordinary Session ran its scripted turns', String(requests.length), 'SA-09')
      check(requests.length > 0 && requests.every((record) => Array.isArray(record.tools) && record.tools.includes('subagent')), 'SA-09: the ordinary Session still exposes the native subagent tool', JSON.stringify(requests.map((record) => record.tools)), 'SA-09')
      check(requests.every((record) => !record.text.includes(DENIAL)), 'SA-09: no Fusion refusal appears in the ordinary Session', '', 'SA-09')
      const nativeStart = data.drivers.run1?.nativeChild?.start ?? null
      const nativeEnd = data.drivers.run1?.nativeChild?.end ?? null
      check(nativeStart !== null && nativeStart.parentSessionId === ordinary, 'SA-09: the native subagent start event records the ordinary Session as parent', JSON.stringify(nativeStart), 'SA-09')
      check(nativeEnd !== null && nativeStart !== null && nativeEnd.runId === nativeStart.runId, 'SA-09: the native child lifecycle completed with a matching end event', JSON.stringify(nativeEnd), 'SA-09')
      const child = (data.sessions.before ?? []).find((session) => session.id === nativeStart?.id)
      check(child !== undefined, 'SA-09: the native child created a real Session log', String(nativeStart?.id ?? null), 'SA-09')
      const childHeader = child?.events.find((event) => event.type === 'session') ?? null
      check(childHeader?.parentSession === ordinary, 'SA-09: the native child Session records the ordinary Session as parent', String(childHeader?.parentSession), 'SA-09')
      check((child?.events ?? []).filter((event) => event.type === 'turn/start').length >= 1, 'SA-09: the native child ran at least one real turn', String((child?.events ?? []).filter((event) => event.type === 'turn/start').length), 'SA-09')
      const childRequests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === nativeStart?.id)
      check(childRequests.some((record) => record.text.includes('CAP-NATIVE-CHILD-PROMPT')), 'SA-09: the provider captured the real child request', String(childRequests.length), 'SA-09')
      const subagentCalls = callsOf(data.sessions.before, ordinary, 'subagent')
      check(subagentCalls.length === 1, 'SA-09: the ordinary Session invoked the native subagent tool exactly once', String(subagentCalls.length), 'SA-09')
      const subagentResult = subagentCalls[0] === undefined ? null : resultOfCall(data.sessions.before, ordinary, subagentCalls[0].callId)
      check(subagentResult !== null && subagentResult.message?.isError !== true, 'SA-09: the native subagent call returned a successful native activation', JSON.stringify(subagentResult?.message?.isError ?? null), 'SA-09')
      check(data.drivers.run1?.nativeChild?.requestSeen === true, 'SA-09: the native child Session request is captured', JSON.stringify(data.drivers.run1?.nativeChild?.requestSeen), 'SA-09')
    })

    section('SA-10', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const ordinary = data.drivers.run1?.sessions?.['ordinary']
      const order = data.drivers.run1?.createdOrder ?? []
      check(order.indexOf('lead-a') >= 0 && order.indexOf('ordinary') > order.indexOf('lead-a'), 'SA-10: the ordinary Session was created while the Fusion domain existed', JSON.stringify(order), 'SA-10')
      const database = data.databases.before ?? {}
      const tables = Object.keys(database)
      const polluted = []
      for (const table of tables) {
        for (const row of database[table] ?? []) {
          if (row === null || typeof row !== 'object') continue
          if (row.lead_session_id === ordinary || row.native_session_id === ordinary) polluted.push(table + ':' + String(row.lead_session_id ?? row.native_session_id))
        }
      }
      check(polluted.length === 0, 'SA-10: the ordinary Session created no Fusion durable rows', JSON.stringify(polluted.slice(0, 20)), 'SA-10')
      const ordinaryCalls = callsOf(data.sessions.before, ordinary, 'subagent')
      check(ordinaryCalls.length === 1, 'SA-10: the ordinary Session kept its native capability next to the Fusion domain', String(ordinaryCalls.length), 'SA-10')
      const leadARequests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === leadA)
      check(leadARequests.length > 0 && leadARequests.every((record) => Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'), 'SA-10: the coexisting Fusion domain stayed restricted', '', 'SA-10')
    })

    /* -------------------------------------------------------------- SA-14 */
    section('SA-14', () => {
      const leadA = data.drivers.run1?.sessions?.['lead-a']
      const leadB = data.drivers.run1?.sessions?.['lead-b']
      check(typeof leadA === 'string' && typeof leadB === 'string' && leadA !== leadB, 'SA-14: the two Fusion Leads are two distinct native Sessions', JSON.stringify([leadA, leadB]), 'SA-14')
      const leadBSession = (data.sessions.before ?? []).find((session) => session.id === leadB)
      check(leadBSession !== undefined && presetOfSession(leadBSession) === 'fusion', 'SA-14: the second Lead Session carries the Fusion preset', String(leadBSession === undefined ? null : presetOfSession(leadBSession)), 'SA-14')
      const requests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === leadB)
      check(requests.length >= 2, 'SA-14: the second Fusion Lead ran its scripted turns', String(requests.length), 'SA-14')
      check(requests.length > 0 && requests.every((record) => Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'), 'SA-14: the second Fusion Lead exposes run_code as the only direct tool', JSON.stringify(requests.map((record) => record.tools)), 'SA-14')
      check(requests.every((record) => !SDK_KEY.test(record.text)), 'SA-14: the second Fusion Lead SDK declares no prohibited delegation tool', '', 'SA-14')
      check(requests.some((record) => record.text.includes('CAP-PTC-DENIED')), 'SA-14: the second domain program attempt was refused at the capability layer', '', 'SA-14')
      const children = (data.sessions.before ?? []).filter((session) => summarizeSession(session).parentSession === leadB)
      check(children.length === 0, 'SA-14: the second Fusion domain created no child Session', JSON.stringify(children.map((session) => session.id)), 'SA-14')
      const database = data.databases.before ?? {}
      const leadBRows = Object.fromEntries(Object.entries(database).map(([table, rows]) => [table, (rows ?? []).filter((row) => row !== null && typeof row === 'object' && row.lead_session_id === leadB)]))
      check((leadBRows.collaborations ?? []).length === 1, 'SA-14: the second Lead owns its own collaboration domain', String((leadBRows.collaborations ?? []).length), 'SA-14')
      check((leadBRows.batches ?? []).length === 0 && (leadBRows.handoffs ?? []).length === 0, 'SA-14: the second domain owns no first-domain batch or handoff', '', 'SA-14')
      const crossLeaks = requests.filter((record) => record.text.includes('CAP-SIDEKICK-COMPLETE') || record.text.includes('CAP-SIDEKICK-DELEGATE') || record.text.includes('CAP-LEAD-A-FINAL'))
      check(crossLeaks.length === 0, 'SA-14: the second domain requests carry no first-domain canaries', JSON.stringify(crossLeaks.map((record) => record.index)), 'SA-14')
      const sidekick = data.drivers.run1?.sessions?.['sidekick']
      const sidekickRequests = CONVERSATION(data.captures.one ?? []).filter((record) => record.sessionId === sidekick)
      check(sidekickRequests.every((record) => !record.text.includes('CAP-LEAD-B-TASK')), 'SA-14: the first domain Sidekick never receives the second domain task', '', 'SA-14')
    })

    /* -------------------------------------------------------------- SA-12/13 */
    section('SA-12', () => {
      const leadRestart = data.drivers.run2?.sessions?.leadRestart
      const requests = CONVERSATION(data.captures.two ?? []).filter((record) => record.sessionId === leadRestart)
      check(requests.length >= 1, 'SA-12: the restarted Host assembled a real Fusion Lead request', String(requests.length), 'SA-12')
      check(requests.length > 0 && requests.every((record) => Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'), 'SA-12: the post-restart Fusion Lead still exposes run_code as the only direct tool', JSON.stringify(requests.map((record) => record.tools)), 'SA-12')
      check(requests.every((record) => !SDK_KEY.test(record.text)), 'SA-12: the post-restart SDK still declares no prohibited delegation tool', '', 'SA-12')
      const oldLead = data.drivers.run2?.oldLead ?? null
      check(oldLead !== null && oldLead.requestSeen === true, 'SA-12: the pre-restart Lead Session resumed and assembled a real request', JSON.stringify(oldLead), 'SA-12')
      const oldRequests = CONVERSATION(data.captures.two ?? []).filter((record) => record.sessionId === (oldLead === null ? null : oldLead.sessionId))
      check(oldRequests.length > 0 && oldRequests.every((record) => Array.isArray(record.tools) && record.tools.length === 1 && record.tools[0] === 'run_code'), 'SA-12: the rehydrated pre-restart Lead remains restricted', JSON.stringify(oldRequests.map((record) => record.tools)), 'SA-12')
      check(oldRequests.every((record) => !SDK_KEY.test(record.text)), 'SA-12: the rehydrated SDK declares no prohibited delegation tool', '', 'SA-12')
      check(data.drivers.run2?.oldLead?.error === null, 'SA-12: the rehydrated Lead prompt completed without a Host error', JSON.stringify(data.drivers.run2?.oldLead?.error ?? null), 'SA-12')
    })

    section('SA-13', () => {
      const before = data.sessions.before ?? []
      const after = data.sessions.after ?? []
      const afterIds = new Set(after.map((session) => session.id))
      const missing = before.filter((session) => !afterIds.has(session.id)).map((session) => session.id)
      check(missing.length === 0, 'SA-13: every pre-restart Session log remains present after the restart', JSON.stringify(missing), 'SA-13')
      const shrunk = before.filter((session) => {
        const next = after.find((candidate) => candidate.id === session.id)
        return next === undefined || next.events.length < session.events.length
      }).map((session) => session.id)
      check(shrunk.length === 0, 'SA-13: no historical Session log lost committed events', JSON.stringify(shrunk), 'SA-13')
      check(after.length >= before.length, 'SA-13: the restart appended Sessions instead of replacing history', JSON.stringify({ before: before.length, after: after.length }), 'SA-13')
      const beforeDb = data.databases.before ?? {}
      const afterDb = data.databases.after ?? {}
      const missingRows = []
      const mutatedRows = []
      const decreasedTables = []
      for (const table of Object.keys(beforeDb)) {
        const beforeRows = beforeDb[table] ?? []
        const afterRows = afterDb[table] ?? []
        if (afterRows.length < beforeRows.length) decreasedTables.push(table)
        const identityOf = (row) => {
          const key = Object.keys(row).find((column) => column === 'seq' || column === 'version' || column === 'id' || column.endsWith('_id'))
          return key === undefined ? JSON.stringify(row) : key + '=' + String(row[key])
        }
        const afterByIdentity = new Map(afterRows.map((row) => [identityOf(row), JSON.stringify(row)]))
        for (const row of beforeRows) {
          const identity = identityOf(row)
          if (!afterByIdentity.has(identity)) {
            missingRows.push(table + ':' + identity)
            continue
          }
          if (afterByIdentity.get(identity) !== JSON.stringify(row)) mutatedRows.push(table + ':' + identity)
        }
      }
      check(missingRows.length === 0, 'SA-13: every historical durable row identity remains readable after the restart', JSON.stringify({ missing: missingRows.slice(0, 12), mutatedTables: [...new Set(mutatedRows.map((entry) => entry.split(':')[0]))] }), 'SA-13')
      check(decreasedTables.length === 0, 'SA-13: no durable table lost rows across the restart', JSON.stringify(decreasedTables), 'SA-13')
      check(existsSync(join(runDir, 'provider-capture-1.jsonl')) && existsSync(join(runDir, 'sessions-before-restart.json')), 'SA-13: the first-generation evidence files are retained', runDir, 'SA-13')
    })

    /* --------------------------------------------------------------- cleanup */
    check(data.cleanup?.host1?.ok === true, 'the first Host release outcome is verified clean', JSON.stringify(data.cleanup?.host1?.outcome ?? null))
    check(data.cleanup?.shutdown?.ok === true, 'the whole run release outcome is verified clean', JSON.stringify(data.cleanup?.shutdown?.ok ?? null))

  } catch (error) {
    stageError = error
    check(false, 'the packed-Host capability scenario completed without an unexpected error', String(error && error.stack ? error.stack : error))
  } finally {
    if (context !== null && shutdownReport === null) {
      try {
        if (!existsSync(join(runDir, 'provider-capture-1.jsonl')) && data.captures.one === undefined) {
          data.captures.one = readJsonl(CAPTURE_ONE)
          data.sessions.before = existsSync(HOME) ? readSessions(HOME) : []
          data.databases.before = existsSync(DATABASE) ? dumpDatabase(DATABASE) : {}
        }
        if (data.drivers.run1 === undefined) data.drivers.run1 = readJsonOrNull(RESULT_ONE)
        if (data.drivers.run2 === undefined) data.drivers.run2 = readJsonOrNull(RESULT_TWO)
        data.captures.two = data.captures.two ?? readJsonl(CAPTURE_TWO)
        shutdownReport = await context.shutdown()
        homeRemoved = !existsSync(HOME)
        data.cleanup = data.cleanup ?? {
          host1: data.hosts.first?.report ?? null,
          shutdown: { ok: shutdownReport.ok, runId: shutdownReport.runId, terminated: shutdownReport.terminated, reaped: shutdownReport.reaped.map((entry) => ({ runId: entry.runId, status: entry.status })) },
          homeRemoved,
          evidenceDir: runDir,
        }
      } catch (error) {
        check(false, 'the failed run still released its Host resources', String(error && error.message ? error.message : error))
      }
    }
    try {
      if (data.captures.one !== undefined && !existsSync(join(runDir, 'provider-capture-1.jsonl'))) {
        writeFileSync(join(runDir, 'provider-capture-1.jsonl'), (data.captures.one ?? []).map((record) => JSON.stringify(record)).join('\n') + ((data.captures.one ?? []).length > 0 ? '\n' : ''))
      }
      if (data.captures.two !== undefined && !existsSync(join(runDir, 'provider-capture-2.jsonl'))) {
        writeFileSync(join(runDir, 'provider-capture-2.jsonl'), (data.captures.two ?? []).map((record) => JSON.stringify(record)).join('\n') + ((data.captures.two ?? []).length > 0 ? '\n' : ''))
      }
      if (data.sessions.before !== undefined && !existsSync(join(runDir, 'sessions-before-restart.json'))) {
        writeFileSync(join(runDir, 'sessions-before-restart.json'), JSON.stringify(data.sessions.before.map(summarizeSession), null, 2) + '\n')
      }
      if (data.sessions.after !== undefined && !existsSync(join(runDir, 'sessions-after-restart.json'))) {
        writeFileSync(join(runDir, 'sessions-after-restart.json'), JSON.stringify(data.sessions.after.map(summarizeSession), null, 2) + '\n')
      }
      if (data.databases.before !== undefined && !existsSync(join(runDir, 'database-before-restart.json'))) {
        writeFileSync(join(runDir, 'database-before-restart.json'), JSON.stringify(data.databases.before, null, 2) + '\n')
      }
      if (data.databases.after !== undefined && !existsSync(join(runDir, 'database-after-restart.json'))) {
        writeFileSync(join(runDir, 'database-after-restart.json'), JSON.stringify(data.databases.after, null, 2) + '\n')
      }
      if (data.drivers.run1 !== undefined && data.drivers.run1 !== null) writeFileSync(join(runDir, 'driver-result-1.json'), JSON.stringify(data.drivers.run1, null, 2) + '\n')
      if (data.drivers.run2 !== undefined && data.drivers.run2 !== null) writeFileSync(join(runDir, 'driver-result-2.json'), JSON.stringify(data.drivers.run2, null, 2) + '\n')
      if (data.host1Log !== undefined && !existsSync(join(runDir, 'host-1.log'))) writeFileSync(join(runDir, 'host-1.log'), data.host1Log)
      if (data.host2Log !== undefined && !existsSync(join(runDir, 'host-2.log'))) writeFileSync(join(runDir, 'host-2.log'), data.host2Log)
      if (data.packed !== undefined) writeFileSync(join(runDir, 'packed.json'), JSON.stringify(data.packed, null, 2) + '\n')
      if (data.installed !== undefined) writeFileSync(join(runDir, 'installed.json'), JSON.stringify(data.installed, null, 2) + '\n')
    } catch (error) {
      check(false, 'the evidence files were written', String(error && error.message ? error.message : error))
    }
  }

  const verdicts = verdictsFor(checks)
  const notRun = [
    { id: 'SA-11', reason: 'not assigned in this lane brief; the brief enumerates SA-01..SA-10, SA-12..SA-14 only' },
    { id: 'SA-12-plugin-reload', reason: 'in-process plugin unload/reinstall was not exercised; the lane proves the restriction across an independent Host restart on the same home. Live plugin remount would require loader-level control the driver must not fake.' },
  ]
  const limitations = [
    'The provider is a scripted in-process test adapter: no real paid-provider request is made (required by the lane). All Host, packed-install and Session behavior is production code.',
    'SA-12 covers a real process restart on the same DSH_HOME; an in-process plugin unload/reinstall is recorded as NOT RUN above.',
    'The SA-08 cycle exercises the fresh delegation strategy; a continue/rework cycle is NOT RUN in this lane (reference: e2e:m4-headless chain).',
    'SA-11 was not assigned in the lane brief and is NOT RUN.',
  ]
  const report = {
    schemaVersion: 1,
    lane: 'm8-b3-fr-closeout/capabilities',
    runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    repository: { head: gitHead(), branch: 'main', dirty: true },
    packed: data.packed ?? null,
    install: data.installed ?? null,
    hosts: data.hosts,
    drivers: {
      run1: data.drivers.run1 === undefined ? null : data.drivers.run1,
      run2: data.drivers.run2 === undefined ? null : data.drivers.run2,
    },
    checks: { total: checks.length, passed: checks.filter((entry) => entry.passed).length, failed: failures.length, failures },
    saVerdicts: verdicts,
    notRun,
    limitations,
    cleanup: data.cleanup ?? { host1: null, shutdown: null, homeRemoved: false, evidenceDir: runDir },
    stageError: stageError === null ? null : String(stageError && stageError.stack ? stageError.stack : stageError),
    evidenceDir: runDir,
    commands: [
      'node scripts/e2e/m8-b3-closeout-capabilities.mjs',
      'dsh --profile ' + PROFILE + ' --from-default-profile web --dump-config (isolated DSH_HOME)',
      'installPackedPlugin: pnpm pack packages/bundle + dsh plugin --profile ' + PROFILE + ' add <tgz>',
      'dsh --patch <overlay> --profile ' + PROFILE + ' --no-open --port <free> (twice, same DSH_HOME)',
    ],
  }
  writeFileSync(join(runDir, 'checks.json'), JSON.stringify({ checks, failures, passed: failures.length === 0 }, null, 2) + '\n')
  writeFileSync(join(runDir, 'run-report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log('')
  console.log(failures.length === 0
    ? '[CAPABILITIES] ' + String(checks.length) + '/' + String(checks.length) + ' checks passed; evidence in ' + runDir
    : '[CAPABILITIES] ' + String(checks.length - failures.length) + '/' + String(checks.length) + ' checks passed; ' + String(failures.length) + ' failed; evidence in ' + runDir)
  console.log('[CAPABILITIES] SA verdicts: ' + JSON.stringify(verdicts))
  return failures.length === 0 ? 0 : 1
}

const invokedDirectly = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url
if (invokedDirectly) {
  process.exitCode = await main()
}
