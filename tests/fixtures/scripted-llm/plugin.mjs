/**
 * Scripted LLM provider used by the M1 real-Host (E3) verification.
 *
 * This is test infrastructure, not part of the published plugin: it registers
 * one provider route backed by a JSON script and records every assembled
 * request the real agent loop sends. The rest of the composition — preset
 * registry, session controller, Gateway, tools, PTC executor, sandbox policy —
 * is the shipped one, so the evidence is about the pinned host, not about a
 * fake loop. Requests never leave the process; no provider is called.
 *
 * Config:
 *   provider  – provider route name to register (default `mock`)
 *   script    – JSON file: [{ text?, tool?: { name, args }, whenContains?, capture? }]
 *   capture   – JSONL file receiving one record per assembled request
 *
 * @module tests/fixtures/scripted-llm/plugin
 */

import { appendFileSync, readFileSync } from 'node:fs'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'

const DEFAULT_PROVIDER = 'mock'

/** Load the JSON script, tolerating an absent file as an empty script. */
function readScript(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Rendered text of one assembled request. */
function requestText(request) {
  const parts = []
  if (typeof request.system === 'string' && request.system.length > 0) parts.push(request.system)
  for (const message of request.messages ?? []) {
    for (const block of message.content ?? []) {
      if (block.type === 'text') parts.push(`[${message.role}] ${block.text}`)
    }
  }
  return parts.join('\n')
}

/** Replace {{name}} placeholders with values captured from the request. */
function substitute(value, bindings) {
  if (typeof value === 'string') {
    return value.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, name) => bindings[name] ?? '')
  }
  if (Array.isArray(value)) return value.map(item => substitute(item, bindings))
  if (value !== null && typeof value === 'object') {
    const result = {}
    for (const [key, item] of Object.entries(value)) result[key] = substitute(item, bindings)
    return result
  }
  return value
}

/** One scripted completion as provider stream chunks. */
function chunksFor(entry, bindings = {}) {
  if (entry.tool !== undefined) {
    const args = JSON.stringify(substitute(entry.tool.args ?? {}, bindings))
    return [
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: `scripted-${Date.now()}`, name: entry.tool.name, arguments: args } },
      { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]
  }
  const text = typeof entry.text === 'string' ? substitute(entry.text, bindings) : 'scripted completion'
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 7, outputTokens: 7 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** Provider that replays the script and records the real requests. */
class ScriptedAdapter extends LlmAdapter {
  requests = []

  constructor(config) {
    super()
    this.providerValue = config.provider ?? DEFAULT_PROVIDER
    this.scriptPath = config.script
    this.capturePath = config.capture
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
      // Advertise selectable efforts so the E3 evidence can prove a real
      // per-role reasoning-effort route on assembled requests.
      reasoning: {
        efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }],
        defaultEffort: 'medium',
      },
    })
  }

  async *stream(options) {
    this.requests.push(options)
    if (typeof this.capturePath === 'string') {
      appendFileSync(this.capturePath, `${JSON.stringify({
        provider: options.provider,
        model: options.model,
        sessionId: options.sessionId === undefined ? null : String(options.sessionId),
        purpose: options.purpose ?? null,
        reasoningEffort: options.reasoningEffort ?? null,
        tools: (options.tools ?? []).map(tool => tool.name),
        text: requestText(options),
      })}\n`)
    }
    // Auxiliary requests (titles, summaries) are answered without consuming the
    // script: they are not part of the scripted conversation under test.
    if (options.purpose !== undefined) {
      yield* chunksFor({ text: 'Scripted title' })
      return
    }
    const script = readScript(this.scriptPath)
    const text = requestText(options)
    // Pick the first entry whose optional `whenContains` matches this request;
    // unmatched entries stay queued for the request they describe.
    const index = script.findIndex(entry => typeof entry.whenContains !== 'string' || text.includes(entry.whenContains))
    const entry = index < 0 ? { text: 'scripted: no remaining steps' } : script.splice(index, 1)[0]
    // Persist the consumed script by rewriting the file so concurrent adapter
    // instances (one per agent) do not replay the same step.
    if (typeof this.scriptPath === 'string') {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(this.scriptPath, JSON.stringify(script, null, 2))
    }
    const bindings = {}
    for (const [name, pattern] of Object.entries(entry.capture ?? {})) {
      // Deliveries accumulate in one request; the newest fact is the last match.
      const matches = [...text.matchAll(new RegExp(pattern, 'g'))]
      const last = matches.at(-1)
      if (last !== undefined) bindings[name] = last[1] ?? ''
    }
    yield* chunksFor(entry, bindings)
  }
}

export const name = 'fusion-scripted-llm'

/** This fixture registers a provider on the LLM runtime. */
export const inject = ['llm']

/**
 * Register the scripted provider on the LLM runtime.
 * @param ctx - host context.
 * @param config - provider route, script file, capture file.
 */
export function apply(ctx, config) {
  const adapter = new ScriptedAdapter(config ?? {})
  ctx.llm.registerAdapter([adapter.providerValue], adapter)
  ctx.logger.info(`fusion-scripted-llm: provider ${adapter.providerValue} ready`)
}