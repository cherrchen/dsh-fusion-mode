/**
 * M8-B-FR-Closeout real-Host crash lane: Host-side plugin.
 *
 * One module, mounted as a single real Web-profile Host driver row by the
 * `--patch` overlay of `m8-b3-closeout-crash.mjs`. It contributes the two
 * pieces the headless crash lane needs inside the real Host composition:
 *
 * - a scripted LLM adapter that records every assembled request to a capture
 *   file and can hold a stream open (so the parent can prove a model request was
 *   in flight and unfinished when it SIGKILLs the Host);
 * - a scenario driver that uses only public Host services
 *   (`ctx.sessionController`, `ctx.get('dshFusionMode')`) to create or resume
 *   the real Fusion Lead Session, send trusted native prompts, and write the
 *   pre-kill / pre-send / post-send facts into the run directory.
 *
 * The driver never changes production transaction semantics: it only sends real
 * native prompts and reads durable SQLite rows, native Session logs and the
 * provider capture. Marker files locate a boundary; they do not alter the
 * product path.
 *
 * Config phases:
 *   hold    - create one Fusion Lead, send the configured prompts, wait for the
 *             configured provider markers, then write `phase1-ready.json`.
 *   restart - read the restarted Host facts, wait for the parent's send trigger,
 *             send one genuinely new trusted prompt, and write
 *             `phase2-result.json`.
 *
 * @module scripts/e2e/m8-b3-closeout-crash-child
 */

import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'

export const name = 'fusion-m8-b3-closeout-crash-child'

/** The Host services this driver row needs: the LLM registry, the native Session controller and the Fusion service. */
export const inject = ['llm', 'sessionController', 'dshFusionMode']

/** Marker texts of the live (no-crash) ordering scenarios; the parent asserts the same strings. */
export const LIVE_MARKERS = {
  S02: {
    primary1: 'M8B3-CRS2-P1',
    queue1: 'M8B3-CRS2-Q1',
    queue2: 'M8B3-CRS2-Q2',
    next1: 'M8B3-CRS2-N1',
    primary2: 'M8B3-CRS2-P2',
    queue3: 'M8B3-CRS2-Q3',
    next2: 'M8B3-CRS2-N2',
  },
  S03: {
    primary: 'M8B3-CRS3-P',
    delegate: 'M8B3-CRS3-DELEGATE',
    next: 'M8B3-CRS3-N',
  },
  S04: {
    duplicate: 'M8B3-CRS4-DUP',
    primary: 'M8B3-CRS4-P',
    queue: 'M8B3-CRS4-Q',
    next: 'M8B3-CRS4-NEXT-A',
    next2: 'M8B3-CRS4-NEXT-B',
  },
}

/** Bounded polling helper. */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Read one JSON file, returning the fallback when it is absent or malformed. */
function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return fallback
  }
}

/** Write one JSON evidence file atomically enough for a crash lane. */
function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

/** Append one JSON line to the provider capture file. */
function appendCapture(path, record) {
  appendFileSync(path, JSON.stringify(record) + '\n')
}

/** Read every complete JSONL capture record, tolerating a torn tail line. */
export function readCapture(path) {
  if (!existsSync(path)) return []
  const lines = readFileSync(path, 'utf8').split('\n').filter((line) => line.trim().length > 0)
  const records = []
  for (const line of lines) {
    try {
      records.push(JSON.parse(line))
    } catch {
      records.push({ parseError: true, line: line.slice(0, 200) })
    }
  }
  return records
}

/** Rendered text of one assembled model request. */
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

/** The marker whose newest occurrence is closest to the end of one rendered user message. */
function markerIn(text, markers) {
  let newest = null
  let newestIndex = -1
  for (const marker of markers) {
    const index = text.lastIndexOf(marker)
    if (index > newestIndex) {
      newest = marker
      newestIndex = index
    }
  }
  return newest
}

/**
 * The newest user-role message that carries one scenario marker.
 *
 * Host-appended context reminders are ordinary user-role messages after the
 * actual send, so scanning for the newest message that names a marker (instead
 * of assuming the last user message) is what identifies the occurrence under
 * test. A request without any marker is an auxiliary or repeat step.
 */
function latestMarkerText(request, markers) {
  const messages = request.messages ?? []
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== 'user') continue
    const text = (message.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    const marker = markerIn(text, markers)
    if (marker !== null) return { marker, text }
  }
  return { marker: null, text: '' }
}

/** Text completion chunks. */
function textChunks(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** Tool-call completion chunks for one scripted entry. */
function toolChunks(tool) {
  const id = 'crash-scripted-' + String(Date.now()) + '-' + String(Math.trunc(Math.random() * 100000))
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: tool.name, arguments: JSON.stringify(tool.args ?? {}) } },
    { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

/** Scripted provider that records the real requests and can hold a request open. */
class CrashScriptedAdapter extends LlmAdapter {
  constructor(config) {
    super()
    this.providerValue = config.provider ?? 'mock'
    this.capturePath = config.capturePath
    this.markers = Array.isArray(config.markers) ? config.markers : []
    // The overlay carries a script file path; the parent writes one script per
    // phase so the hold/restart releases are explicit JSON evidence.
    this.script = Array.isArray(config.script) ? config.script : readJson(config.scriptPath, [])
    this.sequence = 0
    this.usedMarkers = new Set()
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
    this.sequence += 1
    const text = requestText(options)
    const latest = latestMarkerText(options, this.markers)
    const marker = latest.marker
    const base = {
      request: this.sequence,
      pid: process.pid,
      time: new Date().toISOString(),
      marker,
      provider: options.provider,
      model: options.model,
      sessionId: options.sessionId === undefined ? null : String(options.sessionId),
      purpose: options.purpose ?? null,
      tools: (options.tools ?? []).map((tool) => tool.name),
      latestUserText: latest.text.slice(0, 600),
      text: text.slice(0, 6000),
    }
    appendCapture(this.capturePath, { ...base, phase: 'request-start' })
    // Auxiliary requests (title generation and similar) are answered before the
    // script is consulted: their prompt may quote the user text, and they must
    // never consume a scenario step.
    if (options.purpose !== undefined) {
      yield* textChunks('Scripted title')
      appendCapture(this.capturePath, { ...base, phase: 'request-complete' })
      return
    }
    // One scenario step is one occurrence: a repeated request that still names
    // the same marker is answered without replaying the scripted hold/tool.
    const entry = this.usedMarkers.has(marker)
      ? undefined
      : this.script.find((candidate) => candidate.marker === marker)
    if (entry !== undefined) this.usedMarkers.add(marker)
    if (entry !== undefined && entry.hold === true) {
      appendCapture(this.capturePath, { ...base, phase: 'held' })
      // The request stays open until the Host process dies or the test ends.
      await new Promise(() => {})
      return
    }
    if (entry !== undefined && entry.hold === 'abort') {
      appendCapture(this.capturePath, { ...base, phase: 'held' })
      // A real provider honors the request cancellation: the native Stop aborts
      // this signal and the stream ends without a completion. The ordering
      // barrier is the cancellation itself, not a sleep.
      const signal = options.signal
      const aborted = await new Promise((resolve) => {
        if (signal === undefined || signal.aborted) {
          resolve(true)
          return
        }
        const timer = setTimeout(() => resolve(false), 180_000)
        signal.addEventListener('abort', () => {
          clearTimeout(timer)
          resolve(true)
        }, { once: true })
      })
      appendCapture(this.capturePath, { ...base, phase: aborted ? 'request-aborted' : 'request-timeout' })
      return
    }
    if (entry !== undefined && entry.hold === 'release') {
      appendCapture(this.capturePath, { ...base, phase: 'held' })
      const releasePath = entry.releasePath ?? null
      const deadline = Date.now() + 120_000
      while (releasePath === null || !existsSync(releasePath)) {
        if (Date.now() > deadline) throw new Error('the release marker for marker ' + String(marker) + ' never appeared')
        await sleep(50)
      }
    }
    if (entry !== undefined && entry.tool !== undefined) {
      yield* toolChunks(entry.tool)
    } else {
      yield* textChunks(entry !== undefined && typeof entry.text === 'string' ? entry.text : 'Scripted completion')
    }
    appendCapture(this.capturePath, { ...base, phase: 'request-complete' })
  }
}

/** Read the durable collaboration rows one crash lane judges from SQLite. */
export function readDurable(databasePath) {
  if (!existsSync(databasePath)) return { missing: true }
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    database.exec('PRAGMA busy_timeout = 5000')
    const rows = (name, order = 'rowid') => database.prepare('SELECT * FROM ' + name + ' ORDER BY ' + order).all().map((row) => ({ ...row }))
    return {
      collaborations: rows('collaborations'),
      userTasks: rows('user_tasks'),
      batches: rows('batches'),
      activations: rows('activation_intents'),
      handoffs: rows('handoffs'),
      effects: rows('effects'),
      roleBindings: rows('role_bindings'),
      acceptances: rows('acceptances'),
      recoveryCases: rows('recovery_cases'),
      auditEvents: database.prepare('SELECT seq, event_type, payload_json FROM audit_events ORDER BY seq').all().map((row) => ({ ...row })),
    }
  } finally {
    database.close()
  }
}

/** Locate one persisted native Session log under one DSH home. */
function sessionLogPath(home, sessionId) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return null
  for (const bucket of readdirSync(root)) {
    for (const entry of readdirSync(join(root, bucket))) {
      if (entry !== sessionId) continue
      const file = join(root, bucket, entry, 'session.v4.jsonl.zstd')
      if (existsSync(file)) return file
    }
  }
  return null
}

/** Decompress one zstd Session log, tolerating a truncated trailing frame. */
function decompressSessionLog(file) {
  // The CLI keeps every complete frame it already decoded when a SIGKILL left a
  // torn tail; the in-process decoder is the fallback when zstd is unavailable.
  const cli = spawnSync('zstd', ['-dcq', file], { maxBuffer: 256 * 1024 * 1024 })
  if (cli.stdout !== null && cli.stdout.length > 0) return cli.stdout.toString('utf8')
  return zstdDecompressSync(readFileSync(file)).toString('utf8')
}

/** Read and project one persisted native Session log into bounded evidence. */
export function readSessionFacts(home, sessionId) {
  const file = sessionLogPath(home, sessionId)
  if (file === null) return { found: false, file: null, events: [], parseErrors: 0 }
  let text
  try {
    text = decompressSessionLog(file)
  } catch (error) {
    return { found: true, file, decompressError: String(error instanceof Error ? error.message : error), events: [], parseErrors: 0 }
  }
  const lines = text.split('\n').filter((line) => line.trim().length > 0)
  const events = []
  let parseErrors = 0
  for (const line of lines) {
    try {
      const event = JSON.parse(line)
      const data = event.data ?? {}
      // User and tool messages keep content at data.content; an assistant
      // message nests it under data.message.content.
      const blocks = Array.isArray(data.content)
        ? data.content
        : Array.isArray(data.message?.content) ? data.message.content : []
      const content = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
      events.push({
        seq: event.seq,
        type: event.type,
        role: typeof data.role === 'string' ? data.role : null,
        sourceKind: typeof data.source === 'object' && data.source !== null && typeof data.source.kind === 'string' ? data.source.kind : null,
        text: content.slice(0, 2000),
        reason: data.reason ?? null,
      })
    } catch {
      parseErrors += 1
    }
  }
  return { found: true, file, bytes: readFileSync(file).length, totalLines: lines.length, parseErrors, events }
}

/** Bound one Fusion domain snapshot to the evidence fields a crash lane judges. */
function summarizeSnapshot(snapshot) {
  if (snapshot === null || snapshot === undefined) return null
  const pick = (items, fields) => (Array.isArray(items) ? items : []).map((item) => {
    const out = {}
    for (const field of fields) out[field] = item[field] === undefined ? null : item[field]
    return out
  })
  return {
    leadSessionId: snapshot.leadSessionId === undefined ? null : snapshot.leadSessionId,
    collaboration: snapshot.collaboration === null || snapshot.collaboration === undefined ? null : { ...snapshot.collaboration },
    userTasks: pick(snapshot.userTasks, ['userTaskId', 'status', 'objective']),
    batches: pick(snapshot.batches, ['batchId', 'status', 'sidekickSessionId']),
    activations: pick(snapshot.activations, ['activationId', 'nativeSessionId', 'state', 'epoch', 'batchId', 'handoffId']),
    handoffs: pick(snapshot.handoffs, ['handoffId', 'kind', 'phase', 'activationId', 'batchId']),
    effects: pick(snapshot.effects, ['effectId', 'effectType', 'state', 'activationId', 'handoffId']),
    acceptances: pick(snapshot.acceptances, ['acceptanceId', 'verdict', 'batchId', 'userTaskId']),
    recoveryCases: pick(snapshot.recoveryCases, ['caseId', 'state', 'phase']),
  }
}

/** Poll one predicate until it holds or the deadline passes. */
async function waitFor(check, label, timeoutMs = 180_000) {
  const started = Date.now()
  let last = null
  while (Date.now() - started < timeoutMs) {
    try {
      if (await check()) return
    } catch (error) {
      last = error
    }
    await sleep(100)
  }
  throw new Error('timed out waiting for ' + label + (last === null ? '' : ' (' + String(last instanceof Error ? last.message : last) + ')'))
}

/** Poll the capture file until one marker was recorded in one phase. */
async function waitForCapturePhase(capturePath, marker, phase, timeoutMs) {
  await waitFor(() => readCapture(capturePath).some((record) => record.marker === marker && record.phase === phase), 'capture ' + phase + ' for ' + marker, timeoutMs)
}

/** Poll the passive native state until it reports at least the configured queued items. */
async function waitForQueued(controller, sessionId, count, timeoutMs) {
  let observed = null
  await waitFor(async () => {
    const state = await controller.state({ sessionId }, new AbortController().signal)
    observed = state
    return Array.isArray(state.queue) && state.queue.length >= count
  }, 'the held native queue to reach ' + String(count) + ' item(s)', timeoutMs)
  return observed
}

/**
 * Hold phase: create the real Fusion Lead, send the configured trusted prompts,
 * wait for the provider to hold the configured marker, then write the pre-kill facts.
 */
async function runHold(ctx, config) {
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const created = await controller.create({ cwd: config.workspace, agentPreset: config.agentPreset ?? 'fusion' })
  const sessionId = String(created.sessionId)
  writeJson(join(config.phaseDir, 'phase1-created.json'), {
    hostPid: process.pid,
    sessionId,
    preset: created.agentPreset ?? null,
    createdAt: new Date().toISOString(),
  })
  const signal = new AbortController().signal
  for (const [index, step] of (config.prompts ?? []).entries()) {
    await controller.prompt({
      requestId: 'm8b3-crash-' + String(config.phaseTag ?? 'hold') + '-' + String(index + 1) + '-' + String(Date.now()),
      sessionId,
      mode: step.mode ?? 'queue',
      content: [{ type: 'text', text: step.text }],
    }, signal)
  }
  let queuedState = null
  if (config.queueObserve !== undefined && config.queueObserve.count !== undefined) {
    queuedState = await waitForQueued(controller, sessionId, config.queueObserve.count, 120_000)
    if (typeof config.releasePath === 'string') writeFileSync(config.releasePath, 'release ' + new Date().toISOString() + '\n')
  }
  for (const wait of config.waitMarkers ?? []) {
    await waitForCapturePhase(config.capturePath, wait.marker, wait.phase ?? 'held', 180_000)
  }
  const capture = readCapture(config.capturePath)
  const durable = readDurable(config.databasePath)
  const state = await controller.state({ sessionId }, new AbortController().signal)
  const service = ctx.get('dshFusionMode')
  const snapshot = service === undefined ? null : service.snapshot(sessionId)
  const sessionLog = readSessionFacts(config.home, sessionId)
  writeJson(join(config.phaseDir, 'phase1-ready.json'), {
    hostPid: process.pid,
    sessionId,
    preset: created.agentPreset ?? null,
    capture: capture.filter((record) => record.parseError !== true),
    captureCount: capture.length,
    durable,
    state,
    queuedState,
    snapshot: summarizeSnapshot(snapshot),
    sessionLog,
    readyAt: new Date().toISOString(),
  })
}

/**
 * Restart phase: read the restarted Host facts, wait for the parent's trusted
 * send trigger, then send exactly one new prompt and record the result.
 */
async function runRestart(ctx, config) {
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const service = ctx.get('dshFusionMode')
  const sessionId = String(config.sessionId)
  const captureBefore = readCapture(config.capturePath)
  const durableBefore = readDurable(config.databasePath)
  const sessionLogBefore = readSessionFacts(config.home, sessionId)
  let stateBefore = null
  try {
    stateBefore = await controller.state({ sessionId }, new AbortController().signal)
  } catch (error) {
    stateBefore = { error: String(error instanceof Error ? error.message : error) }
  }
  const recovery = service === undefined ? null : service.recoveryReport ?? null
  const snapshotBefore = service === undefined ? null : summarizeSnapshot(service.snapshot(sessionId))
  writeJson(join(config.phaseDir, 'phase2-ready.json'), {
    hostPid: process.pid,
    sessionId,
    captureCount: captureBefore.length,
    capture: captureBefore,
    durable: durableBefore,
    sessionLog: sessionLogBefore,
    state: stateBefore,
    recovery,
    snapshot: snapshotBefore,
    readyAt: new Date().toISOString(),
  })
  await waitFor(() => existsSync(config.triggerPath), 'the parent trusted-send trigger', 300_000)
  const captureAtSend = readCapture(config.capturePath)
  const sentAt = new Date().toISOString()
  await controller.prompt({
    requestId: 'm8b3-crash-new-' + String(Date.now()),
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text: config.newText }],
  }, new AbortController().signal)
  await waitForCapturePhase(config.capturePath, config.newMarker, 'request-complete', 180_000)
  let waitOutcome = null
  try {
    waitOutcome = await controller.wait({ sessionId, timeoutMs: 180_000 }, new AbortController().signal)
  } catch (error) {
    waitOutcome = { error: String(error instanceof Error ? error.message : error) }
  }
  const captureAfter = readCapture(config.capturePath)
  const durableAfter = readDurable(config.databasePath)
  const sessionLogAfter = readSessionFacts(config.home, sessionId)
  let stateAfter = null
  try {
    stateAfter = await controller.state({ sessionId }, new AbortController().signal)
  } catch (error) {
    stateAfter = { error: String(error instanceof Error ? error.message : error) }
  }
  const snapshotAfter = service === undefined ? null : summarizeSnapshot(service.snapshot(sessionId))
  writeJson(join(config.phaseDir, 'phase2-result.json'), {
    hostPid: process.pid,
    sessionId,
    accepted: true,
    sentAt,
    captureAtSendCount: captureAtSend.length,
    captureAfter,
    durable: durableAfter,
    sessionLog: sessionLogAfter,
    state: stateAfter,
    snapshot: snapshotAfter,
    waitOutcome,
    readyAt: new Date().toISOString(),
  })
}

// ---------------------------------------------------------------------------
// Live (single Host, no crash) ordering scenarios
// ---------------------------------------------------------------------------

/** The live Agent of one Session, when the Host still holds it. */
function liveAgentOf(ctx, sessionId) {
  const agents = ctx.get('agents')
  return agents === undefined ? undefined : agents.get(sessionId)
}

/** Execute one real native human command through the shipped command registry. */
async function runTrustedCommand(ctx, agent, line, label) {
  const commands = ctx.get('commands')
  if (commands === undefined) throw new Error('the Host has no native command registry')
  const execution = await commands.execute(agent, line, [], new AbortController().signal)
  if (execution === undefined) throw new Error('the native command did not resolve: ' + line)
  return { label, line, commandId: String(execution.commandId), result: execution.result }
}

/** Poll the provider capture until one record matches. */
async function waitForCaptureRecord(capturePath, predicate, label, timeoutMs = 180000) {
  await waitFor(() => readCapture(capturePath).some((record) => record.parseError !== true && predicate(record)), label, timeoutMs)
}

/** Poll the durable database until one predicate holds, returning the last read. */
async function waitForDurableState(databasePath, predicate, label, timeoutMs = 120000) {
  let last = null
  await waitFor(() => {
    last = readDurable(databasePath)
    return predicate(last)
  }, label, timeoutMs)
  return last
}

/** Poll the passive native state until one predicate holds. */
async function waitForStateWhere(controller, sessionId, predicate, label, timeoutMs = 240000) {
  let last = null
  await waitFor(async () => {
    last = await controller.state({ sessionId }, new AbortController().signal)
    return predicate(last)
  }, label, timeoutMs)
  return last
}

/** Poll one native Session log projection until one predicate holds. */
async function waitForNativeLog(home, sessionId, predicate, label, timeoutMs = 120000) {
  let last = null
  await waitFor(() => {
    last = readSessionFacts(home, sessionId)
    return predicate(last)
  }, label, timeoutMs)
  return last
}

/** Event type counts of one Session log projection. */
function eventCounts(log) {
  const counts = {}
  for (const event of log?.events ?? []) counts[event.type] = (counts[event.type] ?? 0) + 1
  return counts
}

/** Bounded capture projection for evidence. */
function captureSummary(records) {
  return records.filter((record) => record.parseError !== true).map((record) => ({ marker: record.marker, phase: record.phase, sessionId: record.sessionId, purpose: record.purpose ?? null }))
}

/** Count one marker's real user messages in one native Session log projection. */
function userMessageCount(log, marker) {
  return (log?.events ?? []).filter((event) => event.type === 'user/message' && event.sourceKind === 'user' && typeof event.text === 'string' && event.text.includes(marker)).length
}

/** The durable post-Stop queue admission rows of one domain. */
function admittedRows(database) {
  const rows = []
  for (const row of database?.auditEvents ?? []) {
    if (row.event_type !== 'task-decision.admitted') continue
    try {
      rows.push(JSON.parse(row.payload_json))
    } catch {
      rows.push(null)
    }
  }
  return rows.filter((row) => row !== null)
}

/** Mint one unique native prompt request identity for a live scenario step. */
function liveRequestId(step) {
  return 'm8b3-live-' + step + '-' + String(Date.now()) + '-' + String(Math.random()).slice(2, 10)
}

/** Create one Fusion Lead and return its identity plus a prompt helper. */
async function liveLead(ctx, config) {
  const controller = ctx.get('sessionController')
  if (controller === undefined) throw new Error('the Host has no sessionController service')
  const created = await controller.create({ cwd: config.workspace, agentPreset: config.agentPreset ?? 'fusion' })
  const sessionId = String(created.sessionId)
  writeJson(join(config.phaseDir, 'live-created.json'), { hostPid: process.pid, sessionId, preset: created.agentPreset ?? null })
  const signal = new AbortController().signal
  const prompt = (step, text, mode = 'queue', requestId = null) => controller.prompt({
    requestId: requestId ?? liveRequestId(step),
    sessionId,
    mode,
    content: [{ type: 'text', text }],
  }, signal)
  return { controller, sessionId, prompt, signal }
}

/**
 * S02: Stop / claim / admission ordering with deterministic barriers.
 *
 * Phase one stops the domain while the first turn is still held (stop-before-
 * claim): the queued occurrences cannot be claimed before the durable Stop and
 * the aborted turn, and only a new trusted send admits them. Phase two lets a
 * queued occurrence be claimed first and then stops the domain while that
 * claimed turn is in flight (claim-before-stop): the withdrawn turn is never
 * completed or replayed after the new trusted send.
 */
async function runS02Live(ctx, config) {
  const service = ctx.get('dshFusionMode')
  if (service === undefined) throw new Error('the Host has no Fusion service')
  const m = LIVE_MARKERS.S02
  const lead = await liveLead(ctx, config)
  const facts = { scenario: 'S02', hostPid: process.pid, sessionId: lead.sessionId, startedAt: new Date().toISOString() }
  // ---- stop-before-claim ----
  await lead.prompt('s2-p1', m.primary1 + ': long first turn for the stop-before-claim ordering.')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.primary1 && record.phase === 'held', 'S02 stop-before-claim held turn')
  await lead.prompt('s2-q1', m.queue1 + ': first queued user occurrence.')
  await lead.prompt('s2-q2', m.queue2 + ': second queued user occurrence.')
  const queuedState = await waitForStateWhere(lead.controller, lead.sessionId, (state) => Array.isArray(state.queue) && state.queue.length >= 2, 'S02 two queued occurrences')
  const agent = liveAgentOf(ctx, lead.sessionId)
  if (agent === undefined) throw new Error('the Lead Agent is not resident for the trusted Stop')
  const beforeStopCount = readCapture(config.capturePath).length
  const stop1 = await runTrustedCommand(ctx, agent, '/fusion stop m8b3 S02 stop-before-claim', 'stop-before-claim')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.primary1 && record.phase === 'request-aborted', 'S02 aborted first request', 60000)
  const logAfterStop = await waitForNativeLog(config.home, lead.sessionId, (log) => (eventCounts(log)['turn/end'] ?? 0) >= 1, 'S02 aborted turn after the trusted Stop')
  const heldQueueState = await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && Array.isArray(state.queue) && state.queue.length >= 2, 'S02 held queue after the aborted turn')
  const afterStop = readCapture(config.capturePath)
  facts.stopBeforeClaim = {
    queuedState,
    heldQueueState,
    stop: stop1,
    beforeStopCount,
    afterStopCount: afterStop.length,
    afterStopCapture: captureSummary(afterStop),
    durable: readDurable(config.databasePath),
    sessionTypes: eventCounts(logAfterStop),
  }
  await lead.prompt('s2-n1', m.next1 + ': new trusted user send after the stop-before-claim ordering.')
  const admitted1 = await waitForDurableState(config.databasePath, (database) => admittedRows(database).length >= 1, 'S02 admission row after the new trusted send')
  const afterAdmission = readCapture(config.capturePath)
  facts.stopBeforeClaim.admission = admittedRows(admitted1)
  facts.stopBeforeClaim.afterAdmissionCount = afterAdmission.length
  facts.stopBeforeClaim.afterAdmissionCapture = captureSummary(afterAdmission)
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && (state.queue ?? []).length === 0, 'S02 stop-before-claim drain')
  facts.stopBeforeClaim.afterDrain = {
    capture: captureSummary(readCapture(config.capturePath)),
    durable: readDurable(config.databasePath),
    log: readSessionFacts(config.home, lead.sessionId),
    state: await lead.controller.state({ sessionId: lead.sessionId }, lead.signal),
  }
  // ---- claim-before-stop ----
  await lead.prompt('s2-p2', m.primary2 + ': long second turn for the claim-before-stop ordering.')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.primary2 && record.phase === 'held', 'S02 claim-before-stop held turn')
  await lead.prompt('s2-q3', m.queue3 + ': queued occurrence that is claimed before the Stop.')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => Array.isArray(state.queue) && state.queue.length >= 1, 'S02 claim-before-stop queued occurrence')
  writeFileSync(config.releasePath, 'release ' + new Date().toISOString() + '\n')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.queue3 && record.phase === 'held', 'S02 queued occurrence claimed and held')
  const beforeStop2Count = readCapture(config.capturePath).length
  const agent2 = liveAgentOf(ctx, lead.sessionId)
  if (agent2 === undefined) throw new Error('the Lead Agent is not resident for the second trusted Stop')
  const stop2 = await runTrustedCommand(ctx, agent2, '/fusion stop m8b3 S02 claim-before-stop', 'claim-before-stop')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.queue3 && record.phase === 'request-aborted', 'S02 aborted claimed request', 60000)
  const logAfterStop2 = await waitForNativeLog(config.home, lead.sessionId, (log) => (eventCounts(log)['turn/end'] ?? 0) >= (eventCounts(logAfterStop)['turn/end'] ?? 0) + 1, 'S02 second aborted turn after the trusted Stop')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false, 'S02 idle after the second aborted turn')
  const afterStop2 = readCapture(config.capturePath)
  facts.claimBeforeStop = {
    stop: stop2,
    beforeStopCount: beforeStop2Count,
    afterStopCount: afterStop2.length,
    afterStopCapture: captureSummary(afterStop2),
    durable: readDurable(config.databasePath),
    sessionTypes: eventCounts(logAfterStop2),
  }
  await lead.prompt('s2-n2', m.next2 + ': new trusted user send after the claim-before-stop ordering.')
  const admitted2 = await waitForDurableState(config.databasePath, (database) => admittedRows(database).length >= 2, 'S02 second admission row')
  facts.claimBeforeStop.admission = admittedRows(admitted2)
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && (state.queue ?? []).length === 0, 'S02 claim-before-stop drain')
  facts.claimBeforeStop.afterDrain = {
    capture: captureSummary(readCapture(config.capturePath)),
    durable: readDurable(config.databasePath),
    log: readSessionFacts(config.home, lead.sessionId),
    state: await lead.controller.state({ sessionId: lead.sessionId }, lead.signal),
  }
  writeJson(join(config.phaseDir, 'live-result.json'), facts)
}

/**
 * S03: a late Sidekick completion released only after a trusted Stop has
 * withdrawn the execution generation. The reachability of the stale dispatch is
 * measured, never assumed: the provider stream either survives the cancellation
 * (late completion reaches the model boundary) or is already closed.
 */
async function runS03Live(ctx, config) {
  const service = ctx.get('dshFusionMode')
  if (service === undefined) throw new Error('the Host has no Fusion service')
  const m = LIVE_MARKERS.S03
  const lead = await liveLead(ctx, config)
  const facts = { scenario: 'S03', hostPid: process.pid, sessionId: lead.sessionId, startedAt: new Date().toISOString() }
  await lead.prompt('s3-p', m.primary + ': delegate one Sidekick batch for the late-completion ordering.')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.delegate && record.phase === 'held', 'S03 held Sidekick request')
  const sidekickRecord = readCapture(config.capturePath).find((record) => record.marker === m.delegate && record.phase === 'held')
  const sidekickSessionId = String(sidekickRecord?.sessionId ?? '')
  facts.sidekickSessionId = sidekickSessionId
  const agent = liveAgentOf(ctx, lead.sessionId)
  if (agent === undefined) throw new Error('the Lead Agent is not resident for the trusted Stop')
  const stop = await runTrustedCommand(ctx, agent, '/fusion stop m8b3 S03 late completion', 's03-stop')
  // Deterministic barrier: the durable Stop and the withdrawal of the Sidekick
  // execution generation are observed before the held stream is released.
  const durableAfterStop = await waitForDurableState(config.databasePath, (database) => (database.collaborations ?? []).some((row) => Number(row.stop_requested) === 1) && (database.activations ?? []).every((row) => row.state !== 'started' && row.state !== 'prepared' && row.state !== 'delivered'), 'S03 durable Stop and generation withdrawal')
  const sidekickAfterStop = readSessionFacts(config.home, sidekickSessionId)
  const captureBeforeRelease = readCapture(config.capturePath)
  facts.stop = stop
  facts.durableAfterStop = durableAfterStop
  facts.sidekickAfterStopTypes = eventCounts(sidekickAfterStop)
  // Barrier: the durable Stop and the aborted native turn are observed before the
  // held stream is released, so a completion that arrives after this point is a
  // late completion of a withdrawn generation by construction.
  writeFileSync(config.releasePath, 'release ' + new Date().toISOString() + '\n')
  let lateCompletion = 'stream-closed'
  try {
    await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.delegate && record.phase === 'request-complete', 'S03 late completion stream', 20000)
    lateCompletion = 'stream-completed'
  } catch {
    lateCompletion = 'stream-closed'
  }
  let lateDispatch = []
  try {
    await waitFor(() => {
      const log = readSessionFacts(config.home, sidekickSessionId)
      lateDispatch = (log.events ?? []).filter((event) => event.type === 'tool/ptc-dispatch' || event.type === 'tool/ptc-dispatch-start' || event.type === 'tool/call' || event.type === 'tool/result')
      return lateDispatch.length > 0
    }, 'S03 late completion dispatch', 30000)
  } catch {
    lateDispatch = []
  }
  const sidekickAfterRelease = readSessionFacts(config.home, sidekickSessionId)
  facts.lateCompletion = {
    classification: lateCompletion,
    dispatchObserved: lateDispatch.length > 0,
    captureBeforeReleaseCount: captureBeforeRelease.length,
    captureAfterRelease: captureSummary(readCapture(config.capturePath)),
    sidekickAfterReleaseTypes: eventCounts(sidekickAfterRelease),
    sidekickDispatches: lateDispatch.map((event) => ({ type: event.type, text: (event.text ?? '').slice(0, 160) })),
  }
  facts.durableAfterRelease = readDurable(config.databasePath)
  await lead.prompt('s3-n', m.next + ': new trusted user send after the late-completion ordering.')
  const admitted = await waitForDurableState(config.databasePath, (database) => admittedRows(database).length >= 1, 'S03 admission after the new trusted send')
  facts.admission = admittedRows(admitted)
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && (state.queue ?? []).length === 0, 'S03 drain')
  facts.afterDrain = {
    durable: readDurable(config.databasePath),
    log: readSessionFacts(config.home, lead.sessionId),
    sidekickLog: readSessionFacts(config.home, sidekickSessionId),
    capture: captureSummary(readCapture(config.capturePath)),
    state: await lead.controller.state({ sessionId: lead.sessionId }, lead.signal),
  }
  writeJson(join(config.phaseDir, 'live-result.json'), facts)
}

/**
 * S04-DUP: replaying one native prompt request identity must never create a
 * second user occurrence, model request or durable admission.
 */
async function runS04DuplicateLive(ctx, config) {
  const m = LIVE_MARKERS.S04
  const lead = await liveLead(ctx, config)
  const facts = { scenario: 'S04-DUP', hostPid: process.pid, sessionId: lead.sessionId, startedAt: new Date().toISOString() }
  const requestId = 'm8b3-live-s4-dup-' + String(Date.now())
  const duplicateText = m.duplicate + ': duplicate native prompt identity probe.'
  await lead.prompt('s4-dup', duplicateText, 'queue', requestId)
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.duplicate && record.phase === 'held', 'S04 duplicate first request')
  const afterFirstCount = readCapture(config.capturePath).length
  const second = await lead.prompt('s4-dup-2', duplicateText, 'queue', requestId)
  const third = await lead.prompt('s4-dup-3', duplicateText, 'queue', requestId)
  const afterDuplicate = readCapture(config.capturePath)
  const logWhileHeld = readSessionFacts(config.home, lead.sessionId)
  facts.duplicateWhileHeld = {
    requestId,
    secondAccepted: second.accepted,
    thirdAccepted: third.accepted,
    afterFirstCount,
    afterDuplicateCount: afterDuplicate.length,
    duplicateRequests: captureSummary(afterDuplicate).filter((record) => record.marker === m.duplicate && record.purpose === null),
    userMessages: userMessageCount(logWhileHeld, m.duplicate),
    durable: readDurable(config.databasePath),
  }
  writeFileSync(config.releasePath, 'release ' + new Date().toISOString() + '\n')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.duplicate && record.phase === 'request-complete', 'S04 duplicate turn completion')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false, 'S04 duplicate turn idle')
  // A replay after completion is still the same native request identity.
  const fourth = await lead.prompt('s4-dup-4', duplicateText, 'queue', requestId)
  // Deterministic ordering probe: one genuinely new prompt follows; if the replay
  // had opened another request, the duplicate marker would appear twice in the
  // capture before the tail request completes.
  await lead.prompt('s4-tail', m.next + ': tail probe after the replay.', 'queue')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.next && record.phase === 'request-complete', 'S04 tail request')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false, 'S04 tail turn idle')
  const finalCapture = readCapture(config.capturePath)
  const finalLog = readSessionFacts(config.home, lead.sessionId)
  facts.afterReplay = {
    fourthAccepted: fourth.accepted,
    capture: captureSummary(finalCapture),
    duplicateRequests: captureSummary(finalCapture).filter((record) => record.marker === m.duplicate && record.purpose === null),
    userMessages: userMessageCount(finalLog, m.duplicate),
    durable: readDurable(config.databasePath),
    log: finalLog,
  }
  writeJson(join(config.phaseDir, 'live-result.json'), facts)
}

/** Inline external SQLite writer used to force the admission transaction to fail. */
const LOCK_HOLDER_SOURCE = [
  "const { DatabaseSync } = require('node:sqlite')",
  "const { existsSync, writeFileSync } = require('node:fs')",
  "const [databasePath, readyPath, releasePath] = process.argv.slice(1)",
  "const database = new DatabaseSync(databasePath)",
  "database.exec('BEGIN EXCLUSIVE')",
  "writeFileSync(readyPath, 'locked')",
  "const deadline = Date.now() + 120000",
  "const sleeper = new Int32Array(new SharedArrayBuffer(4))",
  "while (!existsSync(releasePath) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 50)",
  "try { database.exec('ROLLBACK') } catch {}",
  "database.close()",
].join('\n')

/**
 * S04-LOCK: the post-Stop admission transaction fails while an external SQLite
 * writer holds the database. The Host must fail closed (hold retained, no model
 * request, no admission row) and a later trusted send must legally re-enter.
 */
async function runS04LockLive(ctx, config) {
  const service = ctx.get('dshFusionMode')
  if (service === undefined) throw new Error('the Host has no Fusion service')
  const m = LIVE_MARKERS.S04
  const lead = await liveLead(ctx, config)
  const facts = { scenario: 'S04-LOCK', hostPid: process.pid, sessionId: lead.sessionId, startedAt: new Date().toISOString() }
  await lead.prompt('s4-p', m.primary + ': long turn before the admission-failure probe.')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.primary && record.phase === 'held', 'S04-LOCK held turn')
  await lead.prompt('s4-q', m.queue + ': queued user occurrence behind the held turn.')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => Array.isArray(state.queue) && state.queue.length >= 1, 'S04-LOCK queued occurrence')
  const agent = liveAgentOf(ctx, lead.sessionId)
  if (agent === undefined) throw new Error('the Lead Agent is not resident for the trusted Stop')
  const stop = await runTrustedCommand(ctx, agent, '/fusion stop m8b3 S04 admission failure', 's04-lock-stop')
  await waitForCaptureRecord(config.capturePath, (record) => record.marker === m.primary && record.phase === 'request-aborted', 'S04-LOCK aborted held request', 60000)
  await waitForNativeLog(config.home, lead.sessionId, (log) => (eventCounts(log)['turn/end'] ?? 0) >= 1, 'S04-LOCK aborted turn after Stop')
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && Array.isArray(state.queue) && state.queue.length >= 1, 'S04-LOCK held queue after Stop')
  facts.stop = stop
  facts.durableAfterStop = readDurable(config.databasePath)
  // Deterministic barrier: an external process holds the SQLite write lock.
  const lock = spawn(process.execPath, ['-e', LOCK_HOLDER_SOURCE, config.databasePath, config.lockReadyPath, config.lockReleasePath], { stdio: 'ignore' })
  const lockExit = new Promise((resolve) => lock.once('exit', (code) => resolve(code)))
  await waitFor(() => existsSync(config.lockReadyPath), 'the external SQLite writer lock', 30000)
  const beforeFailureCount = readCapture(config.capturePath).length
  await lead.prompt('s4-n', m.next + ': trusted send during the failed admission window.')
  let failureNote = null
  await waitFor(() => {
    const diagnostics = service.diagnostics ?? []
    failureNote = diagnostics.find((entry) => entry.includes('post-Stop user queue authorisation')) ?? null
    return failureNote !== null
  }, 'the admission transaction failure diagnostic', 60000)
  const afterFailure = readCapture(config.capturePath)
  const durableAfterFailure = readDurable(config.databasePath)
  const stateAfterFailure = await lead.controller.state({ sessionId: lead.sessionId }, lead.signal)
  facts.admissionFailure = {
    failureNote,
    beforeFailureCount,
    afterFailureCount: afterFailure.length,
    capture: captureSummary(afterFailure),
    durable: durableAfterFailure,
    state: stateAfterFailure,
    admittedRows: admittedRows(durableAfterFailure),
  }
  writeFileSync(config.lockReleasePath, 'release ' + new Date().toISOString() + '\n')
  const lockCode = await Promise.race([lockExit, new Promise((resolve) => setTimeout(() => resolve('timeout'), 30000))])
  facts.lockRelease = { code: lockCode }
  // A later trusted send must legally re-enter after the storage recovers.
  await lead.prompt('s4-n2', m.next2 + ': trusted retry after the storage recovered.')
  const admitted = await waitForDurableState(config.databasePath, (database) => admittedRows(database).length >= 1, 'S04-LOCK admission after recovery', 120000)
  facts.admissionAfterRecovery = admittedRows(admitted)
  await waitForCaptureRecord(config.capturePath, (record) => (record.marker === m.next || record.marker === m.next2 || record.marker === m.queue) && record.phase === 'request-start', 'S04-LOCK legal re-entry request', 120000)
  await waitForStateWhere(lead.controller, lead.sessionId, (state) => state.running === false && (state.queue ?? []).length === 0, 'S04-LOCK drain')
  facts.afterRecovery = {
    capture: captureSummary(readCapture(config.capturePath)),
    durable: readDurable(config.databasePath),
    log: readSessionFacts(config.home, lead.sessionId),
    state: await lead.controller.state({ sessionId: lead.sessionId }, lead.signal),
  }
  writeJson(join(config.phaseDir, 'live-result.json'), facts)
}

/** Dispatch one live scenario. */
async function runLive(ctx, config) {
  if (config.scenario === 'S02') return await runS02Live(ctx, config)
  if (config.scenario === 'S03') return await runS03Live(ctx, config)
  if (config.scenario === 'S04-DUP') return await runS04DuplicateLive(ctx, config)
  if (config.scenario === 'S04-LOCK') return await runS04LockLive(ctx, config)
  throw new Error('unknown live scenario: ' + String(config.scenario))
}

/**
 * Mount the crash-lane Host plugin for one phase.
 * @param ctx - Host context.
 * @param config - provider and driver phase configuration from the overlay row.
 */
export function apply(ctx, config) {
  const adapter = new CrashScriptedAdapter(config ?? {})
  ctx.llm.registerAdapter([adapter.providerValue], adapter)
  ctx.logger.info('fusion-m8-b3-closeout-crash-child: provider ' + adapter.providerValue + ' ready for phase ' + String(config?.phase ?? 'unknown'))
  const run = config?.phase === 'restart'
    ? runRestart(ctx, config)
    : config?.phase === 'hold'
      ? runHold(ctx, config)
      : config?.phase === 'live'
        ? runLive(ctx, config)
        : Promise.reject(new Error('unknown crash-child phase: ' + String(config?.phase)))
  run.catch((error) => {
    const message = String(error instanceof Error ? error.stack : error)
    try {
      writeJson(join(config?.phaseDir ?? '.', 'driver-error.json'), { phase: config?.phase ?? null, error: message })
    } catch (writeError) {
      ctx.logger.warn('fusion-m8-b3-closeout-crash-child: could not write the driver error: ' + String(writeError instanceof Error ? writeError.message : writeError))
    }
  })
}
