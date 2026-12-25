/**
 * Native-testkit harness for the Fusion Mode seams.
 *
 * Everything here is the production harness: the real agent loop, the real
 * registries, the real tool pipeline, the real PTC Node runtime and executor,
 * the real approval service and the real subagent manager. Only the LLM
 * provider is scripted ({@link MockAdapter}), so a passing assertion is
 * evidence about the pinned harness rather than about a stub.
 *
 * The durable collaboration database is a real SQLite file inside the
 * temporary workspace, opened by the production service; the harness gives
 * every mount its own file so tests can reopen it after disposal.
 *
 * @module tests/native/support/fusion-harness
 */

import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import FileSystem from '@deepseek-ai/dsh-fs-local'
import Subprocess from '@deepseek-ai/dsh-subprocess-local'
import Sandbox from '@deepseek-ai/dsh-sandbox-local'
import SandboxPolicy from '@deepseek-ai/dsh-sandbox-policy'
import ApprovalService from '@deepseek-ai/dsh-user-approval'
import NodeRuntime from '@deepseek-ai/dsh-ptc-runtime-node'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import type { SandboxMode } from '@deepseek-ai/dsh-sandbox'
import type {} from '@deepseek-ai/dsh-system-prompt'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import type { CompactionResult } from '@deepseek-ai/dsh-compaction'
import { FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID, type FusionRoutingConfig, type ModelRoute } from '@dsh-fusion-preset/contracts'
import { MockAdapter, requestText, type ScriptStep } from './mock-adapter.ts'
import { mountCompat } from '../../support/compat.ts'
import DshFusionPresetService from '../../../packages/host/src/service.ts'
import { collabToolDefinitions } from '../../../packages/host/src/tools.ts'

/** What the fixture escalation probe observed. */
export interface ProbeEffects {
  /** Number of probe bodies that ran after a granted approval. */
  executed: number
}

/** Options of one Fusion testkit session. */
export interface FusionHarnessOptions {
  /** Scripted provider responses, consumed in call order. */
  readonly script: readonly ScriptStep[]
  /**
   * Sandbox mode the PTC runtime runs under.
   *
   * The default is `danger-full-access` because this test tier runs INSIDE the
   * DSH host sandbox on macOS: applying a second `sandbox-exec` profile fails
   * with `sandbox_apply: Operation not permitted`, so a confining mode cannot
   * execute here. The confinement path itself is a platform concern re-run
   * outside a nested sandbox; the harness reports the mode it used so evidence
   * never claims a confining run it did not perform.
   */
  readonly sandboxMode?: SandboxMode
  /** Additional fixture tools registered before the agent starts. */
  readonly fixtureTools?: readonly ToolDefinition[]
  /** Provider route the scripted adapter registers; defaults to `mock`. */
  readonly provider?: string
  /**
   * Build the scripted adapter from the script and provider route.
   *
   * The default is a plain {@link MockAdapter}. A test that has to model a
   * provider-side capability change (an unavailable model or a removed route)
   * supplies a subclass with the same recording and scripting behavior.
   */
  readonly adapter?: (script: readonly ScriptStep[], provider: string) => MockAdapter
  /** Agent preset the Sidekick mounts; omit for the shipped preset, `null` for host composition. */
  readonly sidekickPreset?: string | null
  /** Independent model routing of the two roles. */
  readonly routing?: FusionRoutingConfig
  /** Deployment defaults the native plugin settings surface would hold. */
  readonly defaults?: {
    readonly lead?: { readonly provider?: string; readonly model?: string; readonly reasoningEffort?: string }
    readonly sidekick?: { readonly provider?: string; readonly model?: string; readonly reasoningEffort?: string }
  }
  /** Deployment UI preferences the native plugin settings surface would hold. */
  readonly ui?: { readonly autoOpenSidekick?: boolean }
  /**
   * Keep a new root Fusion Lead uninitialized until its first claimed user
   * input (the production lifecycle). The default `false` initializes a root
   * Lead created by this harness through the production first-claimed-input
   * path so downstream regression suites can keep describing an already
   * initialized Session.
   */
  readonly deferLeadInitialization?: boolean
  /** Optional answerer standing in for the composed native client answerer. */
  readonly approvalAnswerer?: (request: ApprovalRequest) => Promise<ApprovalOutcome> | ApprovalOutcome
  /** Ask the host to claim Sidekick approvals for the programmatic bridge instead. */
  readonly approvalBridge?: 'native' | 'hold'
  /** Explicit private database path; defaults to a file inside the temporary workspace. */
  readonly databasePath?: string
  /**
   * Explicit workspace root whose files survive the process.
   *
   * The default is a fresh temporary directory removed by {@link FusionHarness.dispose}.
   * A crash experiment that kills one process and resumes in another must point
   * every mount at the same root: the SQLite database and the JSONL Session log
   * live under it, and the root is never deleted by the harness then.
   */
  readonly workspaceRoot?: string
  /**
   * Mount the shipped compaction backend so a test can trigger real native
   * compaction. Off by default: the production Host composes compaction itself,
   * and only the compaction evidence tier opts in.
   */
  readonly compaction?: boolean
  /**
   * Physical encoding of the durable Session log.
   *
   * A crash-snapshot experiment needs a byte-exact file copy, which the default
   * checksummed Zstandard framing does not guarantee while a handle is open.
   */
  readonly sessionCompression?: 'zstd' | 'none'
  /** Provider route the compaction summarizer runs under; defaults to the scripted adapter. */
  readonly compactionProvider?: string
  /** Model the compaction summarizer runs under. */
  readonly compactionModel?: string
}

/** A mounted Fusion testkit with the context, adapter and agents it owns. */
export interface FusionHarness {
  /** Owning context; disposing it unwinds every service and Agent. */
  readonly ctx: Context
  /** The scripted provider and the requests it recorded. */
  readonly adapter: MockAdapter
  /** Every durable Session event observed, in arrival order. */
  readonly events: { sessionId: string; session: Session; event: SessionEvent }[]
  /** Temporary workspace the PTC runtime runs in. */
  readonly workspaceRoot: string
  /** Absolute path of the durable collaboration database. */
  readonly databasePath: string
  /** The host collaboration service. */
  readonly service: DshFusionPresetService
  /** Create one Fusion Lead Agent under this composition. */
  createLead(id: string): Promise<Agent>
  /** Create one Fusion Lead and retain its disposer for lifecycle races. */
  createLeadHandle(id: string): Promise<AgentHandle>
  /** Create one Fusion Lead whose durable native model selection already exists before the Host binds it. */
  createLeadWithSelection(id: string, route: Required<Pick<ModelRoute, 'provider' | 'model'>> & Pick<ModelRoute, 'reasoningEffort'>): Promise<Agent>
  /** Create an internal Sidekick-preset Agent that has no durable activation binding. */
  createSidekickImpostor(id: string): Promise<Agent>
  /**
   * Create an Agent carrying the Fusion preset with a parent Session, which the
   * delegation path never claims: a Fusion role without a durable identity.
   */
  createFusionChild(id: string, parentSessionId: string): Promise<Agent>
  /** Create one ordinary (non-Fusion) Agent that must stay unaffected. */
  createOrdinary(id: string): Promise<Agent>
  /** Trigger one explicit native compaction of an idle Agent, when the backend is mounted. */
  compact(agent: Agent, signal?: AbortSignal): Promise<CompactionResult | null>
  /**
   * Dispose only the Fusion service plugin fiber while the Host composition
   * (native services, Agents and the scripted provider) stays alive.
   *
   * This is the live-unload shape `dsh plugin remove` produces on the web
   * profile: the plugin fiber unwinds, and the test may still observe what the
   * native side does afterwards.
   */
  disposeService(): Promise<void>
  /** Durable session events observed for one Session id. */
  eventsOf(sessionId: string): readonly SessionEvent[]
  /** Dispose the context and remove the temporary workspace. */
  dispose(): Promise<void>
}

/**
 * Mount the Fusion composition and return the harness handle.
 * @param options - scripted responses and composition choices.
 * @returns the mounted harness.
 */
export async function mountFusionHarness(options: FusionHarnessOptions): Promise<FusionHarness> {
  const workspaceRoot = options.workspaceRoot ?? await mkdtemp(join(tmpdir(), 'fusion-mode-m2-'))
  if (options.workspaceRoot !== undefined) await mkdir(workspaceRoot, { recursive: true })
  const databasePath = options.databasePath ?? join(workspaceRoot, 'state.sqlite')
  const ctx = new Context()
  const events: FusionHarness['events'] = []

  await ctx.plugin(FileSystem)
  await ctx.plugin(Subprocess)
  await ctx.plugin(Sandbox)
  await mountAgentLoopTestDependencies(ctx, {
    workingDirectory: true,
    systemPrompt: { personaPrefix: '' },
    tools: { mode: 'ptc' },
  })
  await ctx.plugin(SandboxPolicy, {
    mode: options.sandboxMode ?? 'danger-full-access',
    workspaceRoot,
  })
  await ctx.plugin(NodeRuntime, { executionMode: 'per-call', timeoutMs: 30_000, maxTimeoutMs: 30_000 })
  await ctx.plugin(JsonlSessionPersistence, { root: join(workspaceRoot, 'sessions'), ...options.sessionCompression === undefined ? {} : { compression: options.sessionCompression } })
  await ctx.plugin(ApprovalService, { policy: 'ask' })
  await ctx.plugin(SubagentRuntime, {})
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })

  await mountCompat(ctx)
  const serviceFiber = await ctx.plugin(DshFusionPresetService, {
    ...options.sidekickPreset === undefined ? {} : { sidekickPreset: options.sidekickPreset },
    ...options.approvalBridge === undefined ? {} : { approvalBridge: options.approvalBridge },
    ...options.routing === undefined ? {} : { routing: options.routing },
    ...options.defaults === undefined ? {} : { defaults: options.defaults },
    ...options.ui === undefined ? {} : { ui: options.ui },
    ...options.fallback === undefined ? {} : { fallback: options.fallback },
    databasePath,
  })

  const adapter = options.adapter === undefined
    ? new MockAdapter(options.script, options.provider ?? 'mock')
    : options.adapter(options.script, options.provider ?? 'mock')
  if (options.compaction === true) {
    await ctx.plugin(TokenMeter, {})
    await ctx.plugin(BasicCompactionEngine, {
      auto: false,
      summarizationProvider: options.compactionProvider ?? adapter.providerName,
      summarizationModel: options.compactionModel ?? 'mock-summary',
    })
  }
  ctx.llm.registerAdapter([adapter.providerName], adapter)

  for (const definition of options.fixtureTools ?? []) ctx.tools.register(definition)
  // A presetless testkit shares one host-plane tool registry between the Lead
  // and its child, so it registers the role-neutral surface; the durable
  // RoleBinding decides which handoff kinds each Session may emit.
  for (const definition of collabToolDefinitions(ctx.dshFusionPreset, { role: 'both' })) ctx.tools.register(definition)

  if (options.approvalAnswerer !== undefined) {
    // Stands in for the Web Gateway's answerer, which forwards the request to
    // the connected client and settles the native outcome when the user decides.
    ctx.on('approval/request', (request) => Promise.resolve(options.approvalAnswerer!(request)))
  }

  ctx.on('session/event', (session, event) => {
    events.push({ sessionId: String(session.id), session, event })
  })

  await mountAgentLoopTestHarness(ctx)

  return {
    ctx,
    adapter,
    events,
    workspaceRoot,
    databasePath,
    service: ctx.dshFusionPreset,
    /**
     * Initialize one root Fusion Lead through the production first-claimed-input
     * path. Suites that describe an already initialized Session call this
     * instead of fabricating domain rows.
     * @param agent - root Fusion Lead to initialize.
     */
    async initializeLead(agent: Agent): Promise<void> {
      ;(ctx.dshFusionPreset as unknown as { onLeadInputClaimed(candidate: Agent): void }).onLeadInputClaimed(agent)
      // The production path publishes its projection outside the append/microtask
      // boundary; yield one turn so a suite can read the published projection.
      await new Promise(resolve => setTimeout(resolve, 0))
    },
    async createLead(id: string): Promise<Agent> {
      const agent = (await this.createLeadHandle(id)).agent
      if (options.deferLeadInitialization !== true) await this.initializeLead(agent)
      return agent
    },
    async createLeadHandle(id: string): Promise<AgentHandle> {
      return ctx.agents.create({
        sessionId: id as SessionId,
        meta: { cwd: workspaceRoot, agentPreset: FUSION_MODE_ID },
        agentOptions: { provider: adapter.providerName, model: 'mock-lead' },
      })
    },
    async createLeadWithSelection(id: string, route: Required<Pick<ModelRoute, 'provider' | 'model'>> & Pick<ModelRoute, 'reasoningEffort'>): Promise<Agent> {
      const handle = await ctx.agents.create({
        sessionId: id as SessionId,
        meta: { cwd: workspaceRoot, agentPreset: FUSION_MODE_ID },
        agentOptions: { provider: adapter.providerName, model: 'mock-lead' },
        setup: (_agentCtx, agent) => {
          agent.model.select({
            provider: route.provider,
            model: route.model,
            ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort as never },
          })
        },
      })
      if (options.deferLeadInitialization !== true) await this.initializeLead(handle.agent)
      return handle.agent
    },
    async createSidekickImpostor(id: string): Promise<Agent> {
      const handle = await ctx.agents.create({
        sessionId: id as SessionId,
        meta: { cwd: workspaceRoot, agentPreset: FUSION_SIDEKICK_MODE_ID },
        agentOptions: { provider: adapter.providerName, model: 'mock-sidekick' },
      })
      return handle.agent
    },
    async createFusionChild(id: string, parentSessionId: string): Promise<Agent> {
      const handle = await ctx.agents.create({
        sessionId: id as SessionId,
        meta: { cwd: workspaceRoot, agentPreset: FUSION_MODE_ID, parentSession: parentSessionId as SessionId },
        agentOptions: { provider: adapter.providerName, model: 'mock-lead' },
      })
      return handle.agent
    },
    async createOrdinary(id: string): Promise<Agent> {
      const handle = await ctx.agents.create({
        sessionId: id as SessionId,
        meta: { cwd: workspaceRoot },
        agentOptions: { provider: adapter.providerName, model: 'mock-lead' },
      })
      return handle.agent
    },
    eventsOf(sessionId: string): readonly SessionEvent[] {
      return events.filter(entry => entry.sessionId === sessionId).map(entry => entry.event)
    },
    async compact(agent: Agent, signal?: AbortSignal): Promise<CompactionResult | null> {
      const controller = signal ?? new AbortController().signal
      return ctx.compaction.compactNow(agent as never, controller)
    },
    async disposeService(): Promise<void> {
      await serviceFiber.dispose()
    },
    async dispose(): Promise<void> {
      await ctx.fiber.dispose()
      if (options.workspaceRoot === undefined) await rm(workspaceRoot, { recursive: true, force: true })
    },
  }
}

/**
 * Create one message carrying the native prompt request identity of a real user send.
 *
 * The native prompt Remote stamps every accepted user prompt with its client
 * request identity; production authorisation at the queue boundary requires it.
 * @param text - user text.
 * @returns a user message a trusted native send would insert.
 */
export function nativeUserMessage(text: string): UserMessage {
  const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
  return { ...message, source: { ...message.source, rpcId: `rpc-${randomUUID()}` } }
}

/**
 * Queue one ordinary user turn on an Agent.
 * @param agent - target Agent.
 * @param text - user text.
 */
export function ask(agent: Agent, text: string): void {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
}

/**
 * Wait until a predicate holds, polling the live state.
 * @param predicate - condition to await.
 * @param label - failure label.
 */
export async function until(predicate: () => boolean, label = 'condition'): Promise<void> {
  // 6000 one-millisecond polls are only ~6 s of wall clock; V8 coverage
  // instrumentation can push a real two-domain admission wait past that.
  // The loop still returns immediately once the predicate holds.
  for (let index = 0; index < 30000 && !predicate(); index += 1) await new Promise(resolve => setTimeout(resolve, 1))
  if (!predicate()) throw new Error('timed out waiting for ' + label)
}

/**
 * Read the concatenated text of one assembled provider request.
 * @param request - assembled request recorded by the adapter.
 * @returns the text content of every message.
 */
export function assembledText(request: GenerateOptions): string {
  return requestText(request)
}

/**
 * One ordinary fixture tool used to prove a native tool and a collaboration
 * tool can run inside the same PTC program.
 * @param record - receives every argument object the tool body saw.
 * @returns the tool definition.
 */
export function nativeProbeTool(record: { calls: unknown[] }): ToolDefinition {
  return defineTool({
    name: 'fixture_native_probe',
    description: 'Harmless fixture tool standing in for an ordinary native tool.',
    parameters: { value: { type: 'string', required: true } },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    execute(args) {
      record.calls.push(args)
      return Promise.resolve('native:' + args.value)
    },
  })
}

/**
 * Fixture tool that stays in flight until its caller's signal aborts, so a stop
 * test can prove the cancellation reached an inner PTC tool call.
 * @param record - receives whether the body started and how it ended.
 * @returns the tool definition.
 */
export function slowProbeTool(record: { started: number; aborted: number }): ToolDefinition {
  return defineTool({
    name: 'fixture_slow_probe',
    description: 'Harmless fixture tool that stays in flight until cancelled.',
    parameters: { label: { type: 'string', required: true } },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    execute(_args, exec) {
      record.started += 1
      return new Promise<string>((resolve) => {
        const finish = (): void => {
          record.aborted += 1
          resolve('aborted')
        }
        if (exec.signal.aborted) {
          finish()
          return
        }
        exec.signal.addEventListener('abort', finish, { once: true })
      })
    },
  })
}

/**
 * Fixture tool that requests a one-shot sandbox escalation through the native
 * permission chain.
 *
 * It calls the same `approveEscalation` helper the shipped bash and filesystem
 * tools call, so the test exercises the production approval chain without
 * depending on a shell or a platform confinement backend.
 * @param effects - probe accounting.
 * @returns the tool definition.
 */
export function escalationProbeTool(effects: ProbeEffects): ToolDefinition {
  return defineTool({
    name: 'fixture_escalation_probe',
    description: 'Harmless probe that asks the native permission chain for a one-shot escalation.',
    parameters: { justification: { type: 'string', required: true } },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('fixture_escalation_probe requires an agent')
      const { approveEscalation } = await import('@deepseek-ai/dsh-sandbox')
      const granted = await approveEscalation(
        {
          requestedMode: 'danger-full-access',
          justification: args.justification,
          effectiveMode: 'workspace-write',
          subject: 'probe operation',
        },
        {
          approver: agent.ctx.get('approval'),
          agent,
          callId: String(exec.callId),
          toolName: exec.name,
          signal: exec.signal,
        },
      )
      effects.executed += 1
      return 'granted:' + granted
    },
  })
}
/** One controllable long-running fixture tool. */
export interface HoldingProbe {
  /** The tool definition to register. */
  readonly tool: ToolDefinition
  /** Resolves once the tool body has started and the turn is really running. */
  readonly started: Promise<void>
  /** Whether the native cancellation aborted the tool. */
  wasAborted(): boolean
  /** Finish the tool body on its own (the non-cancelled path). */
  release(): void
}

/**
 * Build a fixture tool that holds its turn open until the test releases it or
 * the native Agent is cancelled. This is the deterministic barrier a control
 * test needs: no sleep stands in for "the Lead is still running".
 * @param name - tool name; a test that needs two independent barriers registers
 *              two probes under distinct names.
 * @returns the tool and its control handles.
 */
export function holdingProbeTool(name = 'fixture_hold'): HoldingProbe {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let aborted = false
  const tool = defineTool({
    name,
    description: 'Hold the current turn open until the native cancellation or an explicit release.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      started.resolve()
      const onAbort = (): void => {
        aborted = true
        release.resolve()
      }
      if (exec.signal?.aborted === true) onAbort()
      else exec.signal?.addEventListener('abort', onAbort, { once: true })
      await release.promise
      exec.signal?.removeEventListener('abort', onAbort)
      return aborted ? 'aborted' : 'released'
    },
  })
  return {
    tool,
    started: started.promise,
    wasAborted: () => aborted,
    release: () => { release.resolve() },
  }
}