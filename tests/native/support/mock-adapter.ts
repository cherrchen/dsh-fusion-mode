/**
 * Scripted LLM adapter for the native testkit tier.
 *
 * The adapter records every `GenerateOptions` the real agent loop assembles —
 * tool schemas and the assembled system prompt included — and replays a script
 * of stream chunks. That is what makes the wire-level assertions in this tier
 * evidence about the real harness rather than about a mock: the loop, the tool
 * pipeline, the registries and the PTC executor are the production ones; only
 * the provider is scripted, and no request leaves the process.
 *
 * @module tests/native/support/mock-adapter
 */

import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'

/** One scripted response: literal chunks or a function of the assembled request. */
export type ScriptStep = StreamChunk[] | ((request: GenerateOptions) => StreamChunk[])

/** A text-only assistant completion. */
export function textResponse(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/** One assistant completion carrying a single tool call. */
export function toolCallResponse(id: string, name: string, args: unknown): StreamChunk[] {
  return multiCallResponse([{ id, name, args }])
}

/** One assistant completion carrying several tool calls in submission order. */
export function multiCallResponse(calls: readonly { id: string; name: string; args: unknown }[]): StreamChunk[] {
  const chunks: StreamChunk[] = []
  calls.forEach((call, index) => {
    chunks.push(
      { type: 'block-start', index, blockType: 'tool-call' },
      { type: 'block-end', index, block: { type: 'tool-call', id: call.id as never, name: call.name, arguments: JSON.stringify(call.args) } },
    )
  })
  chunks.push(
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  )
  return chunks
}

/** Reasoning efforts every scripted route advertises. */
const SCRIPTED_EFFORTS = ['low', 'medium', 'high'] as const

/** Scripted provider that records the real requests the loop assembled. */
export class MockAdapter extends LlmAdapter {
  /** Every assembled request, in call order. */
  readonly requests: GenerateOptions[] = []

  private readonly script: ScriptStep[]

  private readonly provider: string

  constructor(script: readonly ScriptStep[], provider = 'mock') {
    super()
    this.script = [...script]
    this.provider = provider
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: provider }
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve([{ provider, id: 'mock-model', name: 'Mock model' }])
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      // Every scripted route advertises the same selectable efforts so a test
      // can prove per-role reasoning-effort routing on real assembled requests.
      reasoning: {
        efforts: SCRIPTED_EFFORTS.map(effort => ({ id: effort as never, name: effort })),
        defaultEffort: 'medium' as never,
      },
    })
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const step = this.script.shift() ?? textResponse('script exhausted')
    const chunks = typeof step === 'function' ? step(options) : step
    for (const chunk of chunks) yield chunk
  }

  /**
   * Append one scripted step to the remaining script.
   *
   * A test that injects a state change between turns needs to decide the next
   * response after it already observed the first one.
   * @param step - scripted response or request-dependent producer.
   */
  append(step: ScriptStep): void {
    this.script.push(step)
  }

  /** The provider route the adapter registers. */
  get providerName(): string {
    return this.provider
  }
}

/** Concatenate the text blocks of one assembled request. */
export function requestText(request: GenerateOptions): string {
  const parts: string[] = []
  for (const message of request.messages) {
    for (const block of message.content ?? []) {
      if (block.type === 'text') parts.push(block.text)
    }
  }
  return parts.join('\n---message---\n')
}