# 系统架构与接口设计（ADD）

> 项目名称：`dsh-fusion-preset`（包名与 `package.json` 仓库地址已定；仓库实际可用性、负责人待立项确认）

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | ADD-DSH-FUSION-MODE |
| 更新日期 | 2026-11-29 |
| 需求基线 | [../requirements/dsh-fusion-preset.md](../requirements/dsh-fusion-preset.md) |
| 验收标准 | [../requirements/dsh-fusion-preset-acceptance.md](../requirements/dsh-fusion-preset-acceptance.md) |
| 决策基线 | [ADR-0001](../decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md)（DEC-001～048） |
| 路线图 | [../roadmap/README.md](../roadmap/README.md) |
| 技术基线 | DSH `0.3.0-rc.4`（开发 Pin；最低支持版本为 rc.1）与前期原生接口调研结果 |
| 文档状态 | M1～M6 实测合同与 M7 Foundation 已验证的客户端技术架构；历史证据见 [路线图](../roadmap/README.md) 与各阶段验证报告。M7 产品设计已确认；Foundation 的 Projection/命令/右栏面板/审批显示/路由已作为实装合同（§11.5），正式 UI 仍属 M7-B～G。 |

---

## 1. 目标、边界与设计原则

本插件旨在为 DeepSeek Harness（DSH）构建一套 **Host + Client 双端原生插件**，在单个用户可见的会话（Lead Session）内实现 **Lead** 与 **Sidekick** 的异构双 Agent 协作。

- **独立 Fusion Mode（REQ-019）**：与 DSH 既有模式平级、相独立。通过原生 Agent Preset 注册与选择，拥有独立的模式身份、角色定义、Agent Preset、System Prompt、工具可见性、模型/Reasoning Effort 配置与客户端入口；不是既有模式内的双 Agent 开关。Mode 只选择协作运行行为，不取代 Coordinator 或 Session 状态服务。
- **原生 PTC 工具调用（REQ-020）**：Lead 与 Sidekick 均复用 DSH PTC Mode 的 Programmatic Tool Calling（`run_code` 传输、生成 SDK、原生执行器/Runtime/Sandbox/审批），`collab_*` 以 SDK 绑定形式暴露；不自建代码执行器、工具 RPC 或第二套 Sandbox。

- **认知能力分工，而非读写权限分工**：Lead 与 Sidekick 的差异在于模型认知能力与推理成本，而非工具权限。Lead 可直接处理简单需求、规划、探索、委派、验收与亲自修复；Sidekick 可自主规划、探索、读写、实现、调试与测试。双方均受 DSH 原生安全授权约束。
- **默认串行与批次交接**：以批次（Batch）而非单个任务（Task）为控制权交接粒度。模型自主决定任务组织与交接时机，Runtime 仅负责确定性状态控制、权限约束、可靠交接与异常兜底。
- **明确不实现的范围（绝不引入）**：
  - 单 Agent 双模型共享轨迹、父子全量历史 fork、跨 Batch `resume`、跨独立 Turn 自动复用 Sidekick。
  - 强制 Lead 只读、固定 Planner–Executor 分工、每 Task 强制交接、每次验收全量深度复审。
  - 第三个监控/复审/摘要模型、自研 Agent Loop 或 Compaction、通信语义去重/重要性打分、周期性 keepalive 或进度汇报。
  - 用户编辑 Global Plan。
  - 跨 Lead Session 的 Communication Pool（包括跨 Session 授权、合并、全局池或同 Workspace 共用池）。
  - 通用 OS 进程监管器、Shell 语义分类器或分布式租约。
  - 当前阶段暂不包含：多 Sidekick 并行、自动画像学习与向量检索；Model Pair Profile 尚待评审确认。只读 Plan UI 已纳入 M7 目标（§11），不代表已实现。

> **工程继承边界**：早期实验性原型（PoC）仅作回归线索，**不作为生产代码基线**，严禁复制其“全局单 owner”、“全局最新 active Batch 回退”、“允许模型工具自行解除暂停”、“独立续接提交”以及“先激活目标再提交状态”的实现路径。

---

## 2. 技术选型与总体架构

### 2.1 技术栈与工程选型

| 维度 | 架构选型 | 理由与约束边界 |
| :--- | :--- | :--- |
| **语言** | TypeScript（strict 模式，ESM） | 与目标 DSH 插件生态保持一致；不额外启动 Python/Node 微服务 |
| **运行时** | Node.js（以锁定 DSH 的 `engines` / lockfile 为准） | 仅以锁定基线为准，不提前承诺全平台兼容矩阵 |
| **工程结构** | pnpm workspace 小型 monorepo，单一对外发布包 | 分离共享合同、Host、Client 与 Bundle，避免微服务化 |
| **DSH 扩展机制** | Cordis Host plugin；原生 tools / subagents / agents / systemPrompt / session events；Client module / slots / projection / remote | 基于原生能力与公开扩展点，不依赖 `dsh-model-fusion` 运行 |
| **Mode 注册** | 原生 agent preset：`@deepseek-ai/dsh-agent-preset-registry` + 程序化 `ctx.agentPresets.register()` | M1 已验证；preset 子行按 profile 目录解析；无 registry 的 profile（headless）保持 pending 降级 |
| **工具调用呈现** | 原生 PTC executor（`@deepseek-ai/dsh-tool-executor-ptc`）+ 根层 `dsh-ptc-runtime-node`；协作工具以生成 SDK 绑定暴露 | M1 已验证：只直调 `run_code`，内部调用走原生 pipeline/审批/Sandbox，产生 `tool/ptc-dispatch*` 证据事件 |
| **原生审批 / Stop** | `setApprovalPolicy` 恢复 `ask`；`agent.cancel({kind:'user'})`、`subagents.interrupt(child,{kind:'user'})` | M1 已验证策略恢复与取消传播；浏览器内跨会话审批聚合留待 M6/M7 |
| **证据与私有存储** | 原生 `session/event` 配对；`node:sqlite` 私有库（v4 Schema、单调迁移、fail-closed） | M1 已验证配对、迁移、重启；M2 落地领域 Schema 与事务权威；M4 以 v4 `tool_evidence` 建立唯一证据索引，并提供通信/证据检索与续接读取（见 §16、[M4 状态参考](../reference/m4-state-schema.md)）；留存与清理策略仍属 OQ-010 |
| **客户端** | React + TypeScript、DSH 原生 `ui-primitives`、CSS Modules、host locale | 遵循 DSH 原生客户端组合模式（参考 `ui-agent-team`），不另建独立 Web App、iframe 或 DOM hack |
| **状态持久化** | 单 Host 内的按 Lead Session 串行命令队列 + SQLite 事务数据库（M2 已实现） | 保证跨实体原子更新、唯一约束与可靠查询；不以异步内存对象或 JSONL 双写作为权威；数据库不可用时 Fusion fail closed |
| **SQLite 驱动** | 首选目标 Node 内置 `node:sqlite`（仅 Host 侧），封装于 `StoragePort` | 须在 M1 验证打包、运行与平台可用性；若不支持则评审兼容驱动，严禁静默降级为 JSONL |
| **检索能力** | SQL 索引、关键词过滤、游标分页（keyset pagination）；按需可选 FTS5 | 不做 embedding、语义排序与自动摘要；FTS5 不可用时回退至有界普通查询 |
| **测试体系** | Vitest、DSH 原生 testkit、wire mock、真实 Web/Headless 浏览器自动化 | 沿用分层验证（E0 静态、E1 单元、E2 原生 testkit、E3 真实 Host + mock、E4 真实模型） |
| **版本策略** | 锁定已验证的 DSH commit；`peerDependencies` 仅声明实测版本 | 不使用宽泛的 `^alpha` 范围；发布前重新核对 `engines`、license 与包导出 |

**基础约束**：不引入 ORM、消息队列（MQ）、Redis、后台摘要 LLM 或独立 HTTP 服务。数据库 Schema 使用显式迁移与预编译语句（prepared statements）；运行时输入校验优先复用目标 DSH 已使用的 `schemastery`（或原生校验机制）。真实工作区的文件与命令操作**始终通过 DSH Provider/Sandbox**，仅插件私有数据目录允许 Host 本地数据库 IO。

### 2.2 分层架构与依赖流

```mermaid
flowchart TB
  U[用户] --> C[DSH Client + 双角色视图]
  C -->|受信 Remote 命令: stop / approval / mode| H[Host 应用命令入口]
  H --> R[Collaboration Coordinator]
  R --> L[Lifecycle + Execution Control]
  R --> P[Global Plan + Acceptance]
  R --> T[Handoff + Continuation]
  R --> A[Approval Coordinator]
  R --> W[Runtime Fallback]
  T --> E[Communication Pool + Tool Evidence]
  R --> S[Transactional State Repository]
  E --> S
  R --> N[DSH Integration Adapters]
  N --> D[DSH 原生 Agents / Tools / Permissions / Provider / Compact]
  D -->|原生事件| N
  N --> R
  S --> V[Session Projection / Client Remote]
  V --> C
```

**分层依赖规则**：
- `contracts` 与 `domain` 层严禁 import Node、React 或 DSH SDK。
- `application` 层仅依赖 `domain` 与 `ports` 接口。
- `storage` 与 `dsh-adapters` 层负责实现 `ports`；避免 Cordis `ctx` 全局服务定位器泄漏到领域逻辑中。
- 数据库事务必须是**同步短事务**，事务内严禁发起网络请求、文件大块阻塞或原生 Agent 调用；外部副作用（effect）一律在事务提交外执行。
- Client 仅消费受权限校验的投影视图（Projection）与发送用户命令，严禁直接读取数据库或自行推断角色状态。

---

## 3. 模块职责划分

| 模块 | 核心职责 | 明确不负责 |
| :--- | :--- | :--- |
| **collaboration/coordinator** | 以 Lead Session 解析协作域，串行接收命令，调度交接、用户输入、审批与恢复，统一事务边界 | 不决定如何实现用户任务，不运行模型 Loop |
| **lifecycle** | 绑定角色身份、创建/恢复同批 Sidekick、关闭逻辑生命周期、绑定 activation | 不做跨 Batch `resume`，不销毁必要历史 |
| **execution** | 维护唯一工具执行资格、`epoch`、Stop/Pause/Interrupt 状态、原生停止与安全边界等待 | 不分析 Shell 内容，不监管任意外部后台进程 |
| **plan** | 维护 Plan/Task/Batch、revision、委派快照、状态权限、依赖与验收记录 | 不做固定 DAG 执行引擎，不提供用户编辑 |
| **handoff** | 区分 `delegate`/`return_to_batch`/`rework`/`escalate`/`complete`，校验引用、提交事务与 effect 幂等 | 不替模型挑选证据，不主动复述续接内容 |
| **evidence** | 会话级 Pool、原生工具事件自动索引、配对与查询、字节预算与完整性标识 | 不将模型描述冒充工具原文，不全池自动注入 |
| **context** | `Continue`/`Fresh` 策略解析、材料版本校验、Lead 修复补充（delta）、确定性 System Prompt 装配 | 不自行做上下文压缩，不从最近 Batch 猜测身份 |
| **approval** | 关联原生审批请求、处理等待/决议/撤销、支撑 Sidekick 独立审批 UI 与执行通道 | 不替用户审批，不自发授予权限，不转交 Lead 代执行 |
| **routing** | 管理 Lead/Sidekick 原生模型与推理强度选择、配置快照与路由错误分流 | 不复制不兼容的 Provider replay metadata，不私自切换模型 |
| **fallback** | 监听原生异常事件、保守的等价失败与 Ping-Pong 检测、执行用户优先与客观强制交接 | 不引入监控 LLM，不承诺语义识别所有停滞 |
| **persistence** | 管理 Schema 迁移、短事务、权威业务状态、effect journal、故障恢复与留存清理 | 不替代 DSH 原生 Session 日志作为消息权威 |
| **dsh-adapters** | 封装原生 API、hook、事件映射、activation、tool guard、System Prompt 注入与审批集成 | 不持有业务权威状态；DSH 版本差异收敛于此层 |
| **mode-presets**（M1） | 注册 `fusion` / `fusion-sidekick` 原生 preset；角色协议、工具可见性、Sidekick 路由的单一来源 | 不承载协作状态，不接管其他模式的组合 |
| **ptc-integration**（M1） | 在 preset 作用域挂载原生 PTC executor；协作工具的 program-only 呈现；Handoff 两阶段终止与单调 guard | 不实现第二套执行器/Runtime/Sandbox |
| **evidence-index**（M1） | 以 `(sessionId, subCallId)` 配对 `tool/ptc-dispatch*`，保留 root 关联、参数、结果、错误与事件序 | 不以 `run_code` 外层输出冒充内部证据 |
| **private-store**（M1） | 插件私有 SQLite：schema 版本、迁移、单事务写入、fail-closed | 不替代 DSH Session 日志作为消息权威 |
| **projection/remote** | 提供 Host 状态只读投影、访问权限校验、用户动作路由与断线重连快照 | 不信任客户端自报角色身份，不因刷新自动启动任务 |
| **client** | 渲染双角色独立输出流与视觉活动状态、Sidekick 审批区、整体 Stop 与模型设置 | 不控制 Runtime，不推断角色，不提供计划编辑 |
| **telemetry** | 统计原生请求、工具与状态转移指标、审计日志与敏感信息脱敏 | 不额外调用模型，不默认开启外部遥测 |

---

## 4. 身份、隔离域与生命周期

> **M3 现状**：Lead/UserTask/Batch/Sidekick 的持久身份与多 Activation 生命周期见 §15.1 与 ADR-0010、ADR-0011。

1. **协作域唯一标识**：`LeadSessionId` 直接等于真实的用户根 Session ID，作为 `CollaborationId` 的主键，不另造映射。
2. **可信身份解析**：所有 Actor 身份均由 DSH 原生运行上下文及持久化绑定解析，**绝不接受模型参数自报的 `role`、`rootSessionId`、`owner` 或 `revision` 作为授权依据**。可信用户身份来自原生 Host Session 控制器或 Remote 权限上下文。
3. **生命周期边界**：
   - 一个 Lead Session 包含多个独立的 `UserTaskId`（业务 Turn），每个任务可按需拥有一份 Global Plan 和多个 Batch；用户中途纠正（Steering）属于同一 `UserTaskId`。
   - 每个 `BatchId` 绑定唯一的 Sidekick 逻辑身份与原生 Session。同批次内可经历多次原生 Turn；Completion Handoff 后保留逻辑身份直至验收；验收失败返工恢复原 Sidekick；验收通过、被废弃或取消后终止其逻辑生命周期（不立即删除历史）。
   - 新 Batch 永远新建 Sidekick；新独立 Turn 默认 `Fresh`，允许 Lead 显式合法 `Continue`；已废弃 ID 不可重用；Lead 亲自修复后仅记录增量补充，不唤醒前任 Sidekick。
4. **永久隔离域原则（DEC-043）**：
   - 每个 Lead Session 拥有独立的串行命令队列与全部业务状态。物理上可共用同一 SQLite 文件，但**严禁跨 Lead Session 查询**。
   - Communication Pool、Tool Evidence 与 Continuation 均按 Lead Session 永久隔离，在同 Session 的不同 Batch 与独立 Turn 间保留并可按需检索（`Fresh` 不会自动加载旧内容，但仍可主动检索同域记录）。
   - 即使两个 Lead Session 位于同一 Workspace 或使用相同模型，也永久禁止任何跨 Session 的 Pool 共享、授权、合并或导出 API。

---

## 5. 核心领域数据模型与物理存储

### 5.1 领域合同（TypeScript 类型定义）

> 以下为领域合同，使用 Branded ID 防止混用；时间统一采用 UTC ISO 8601；事件顺序严格依赖域内单调递增的 `seq`；`stateVersion`（聚合 CAS）、`planRevision`（计划版本）、`batchRevision`（批次内容版本）与 `epoch`（执行/取消代际）各司其职，互不混用。M2 已在 `packages/contracts/src/{ids,domain}.ts` 落地实际类型，M3 在 `{handoff,lifecycle,routing}.ts` 扩展 Handoff/生命周期/路由，M4 在 `{references,budget,communication,evidence,continuation,context}.ts` 落定作用域引用、单一预算、证据两轴、续接/修复与激活快照（表结构、键与约束见 [M4 状态参考](../reference/m4-state-schema.md)）；Continuation 的完整生命周期属于 M4，GlobalPlan/PlanTask/Batch/Acceptance 的业务工作流属于 M5，Approval 产品化属于 M6。

```ts
type Id<K extends string> = string & { readonly __brand: K }
type LeadSessionId = Id<'LeadSession'>
type NativeSessionId = Id<'NativeSession'>
type UserTaskId = Id<'UserTask'>
type BatchId = Id<'Batch'>
type TaskId = Id<'Task'>
type Role = 'lead' | 'sidekick'
type Route = { provider: string; model: string; effort?: string }
type Scope = { leadSessionId: LeadSessionId }
// 模型可见引用统一为 `<12-hex scopeTag>~<rawId>`；宿主在读取任何记录前比对作用域标签（M4）
type ScopedRef = string

type ExecutionPhase =
  | 'idle'
  | 'lead-active'
  | 'sidekick-active'
  | 'handoff-pending'
  | 'interrupting'
  | 'waiting-approval'
  | 'paused'
  | 'stopping'
  | 'stopped'
  | 'uncertain'

interface Collaboration extends Scope {
  enabled: boolean
  stateVersion: number
  seq: number
  epoch: number
  activeTaskId?: UserTaskId
  activeBatchId?: BatchId
  phase: ExecutionPhase
  owner?: NativeSessionId
  stopRequested: boolean
  pendingHandoffId?: string
  reasonCode?: string
}

interface RoleBinding extends Scope {
  nativeSessionId: NativeSessionId
  role: Role
  taskId?: UserTaskId
  batchId?: BatchId
  activationKey?: string
  route: Route
  lifecycle: 'created' | 'live' | 'retained' | 'ended'
}

interface Criterion {
  id: string
  description: string
  required: boolean
}

interface GlobalPlan extends Scope {
  taskId: UserTaskId
  revision: number
  objective: string
  constraints: string[]
  criteria: Criterion[]
  status: 'draft' | 'active' | 'awaiting-global-review' | 'accepted' | 'paused' | 'cancelled'
}

interface PlanTask extends Scope {
  taskId: TaskId
  userTaskId: UserTaskId
  title: string
  description: string
  assignee: Role | 'undecided'
  dependsOn: TaskId[]
  criteria: Criterion[]
  status: 'pending' | 'running' | 'implemented' | 'accepted' | 'blocked' | 'cancelled' | 'superseded'
}

interface Batch extends Scope {
  batchId: BatchId
  userTaskId: UserTaskId
  planRevision: number
  revision: number
  taskIds: TaskId[]
  objective: string
  constraints: string[]
  criteria: Criterion[]
  sidekickSessionId?: NativeSessionId
  status:
    | 'planned'
    | 'delegating'
    | 'active'
    | 'awaiting-decision'
    | 'interrupted'
    | 'awaiting-review'
    | 'rework'
    | 'accepted'
    | 'abandoned'
    | 'cancelled'
}

interface EvidenceRef extends Scope {
  evidenceId: string
}

interface Communication extends Scope {
  id: string
  sourceSessionId: NativeSessionId
  sourceRole: Role
  taskId?: UserTaskId
  batchId?: BatchId
  sourceEventSeq?: number
  seq: number
  content: string
  contentBytes: number
  integrity: 'full' | 'truncated' | 'pruned' | 'preview' | 'unavailable'
  scopeTag: string
  createdAt: string
}

interface ToolEvidence extends Scope {
  evidenceId: string
  sourceSessionId: NativeSessionId
  nativeCallId: string
  occurrenceSeq: number
  callEventSeq?: number
  resultEventSeq?: number
  toolName: string
  category: 'work' | 'control'
  argsRef: string
  resultRef?: string
  // 业务结果与保留内容是两个独立维度：pending/cancelled 不算成功，成功调用的原文也可能被截断或剪枝
  resultStatus: 'pending' | 'success' | 'failure' | 'cancelled' | 'unknown'
  completeness: 'full' | 'truncated' | 'pruned' | 'preview' | 'unavailable'
  bytes: number
  contentHash?: string
  originKnown: boolean
  sourceTaskId?: UserTaskId
  sourceBatchId?: BatchId
  activationId?: string
}

interface Continuation extends Scope {
  id: string
  sourceBatchId: BatchId
  sourceSessionId: NativeSessionId
  sourceTaskId: UserTaskId
  version: number
  prompt: string
  evidenceRefs: EvidenceRef[]
  createdByHandoffId: string
  state: 'candidate' | 'valid' | 'superseded' | 'expired' | 'revoked'
  stateReason?: string
  supersededBy?: string
  scopeTag: string
  bytes: number
  integrity: 'full' | 'truncated' | 'pruned' | 'preview' | 'unavailable'
  expiresAt?: string
}

interface RepairSupplement extends Scope {
  id: string
  sourceBatchId: BatchId
  sourceSessionId: NativeSessionId
  baseContinuationId?: string
  baseContinuationVersion?: number
  operationKey?: string
  sourceTaskId: UserTaskId
  revision: number
  facts: string
  evidenceRefs: EvidenceRef[]
  scopeTag: string
  bytes: number
}

interface Handoff extends Scope {
  id: string
  sender: NativeSessionId
  target?: NativeSessionId
  taskId: UserTaskId
  batchId: BatchId
  kind: 'delegate' | 'resume' | 'rework' | 'complete' | 'escalate' | 'forced' | 'interrupt'
  epoch: number
  batchRevision: number
  payloadHash: string
  phase: 'prepared' | 'committed' | 'delivered' | 'rejected' | 'cancelled' | 'uncertain'
  selectedCommunicationIds: string[]
  selectedEvidenceRefs: EvidenceRef[]
  continuationId?: string
  requestedStrategy?: 'continue' | 'fresh'
  effectiveStrategy?: 'continue' | 'fresh'
  fallbackReason?: 'missing' | 'expired' | 'superseded' | 'revoked' | 'invalid'
  selectedRepairIds: string[]
  contextSnapshotId?: string
  nativeEffectId?: string
  nativeMessageId?: string
}

interface ActivationContextSnapshot extends Scope {
  contextId: string
  activationId: string
  requestedStrategy: 'fresh' | 'continue'
  effectiveStrategy: 'fresh' | 'continue'
  fallbackReason?: 'missing' | 'expired' | 'superseded' | 'revoked' | 'invalid'
  continuationId?: string
  continuationVersion?: number
  repairIds: string[]
  contentHash: string
  budget: { continuationBytes: number; repairBytes: number; totalBytes: number }
  createdAt: string
}

interface Acceptance extends Scope {
  id: string
  userTaskId: UserTaskId
  batchId?: BatchId
  revision: number
  verdict: 'pass' | 'fail'
  criteria: {
    id: string
    result: 'pass' | 'fail' | 'unverified' | 'not-applicable'
    evidenceRefs: EvidenceRef[]
    explanation?: string
  }[]
  sourceSessionId: NativeSessionId
  createdAt: string
}

interface ApprovalRequest extends Scope {
  id: string
  nativeApprovalId: string
  sourceSessionId: NativeSessionId
  role: Role
  taskId: UserTaskId
  batchId?: BatchId
  epoch: number
  operationFingerprint: string
  nativeCallId: string
  nativeCallEventSeq?: number
  state: 'pending' | 'resolving' | 'allowed' | 'denied' | 'cancelled' | 'expired' | 'uncertain'
  display: { title: string; summary: string; resourceLabel?: string }
  createdAt: string
  expiresAt?: string
}
```

> **合同注解**：`Handoff.kind` 中的 `resume` 仅表示同 Batch 内恢复原 Sidekick（对模型暴露的工具选项命名为 `return_to_batch` 以避免误解），绝非跨 Batch 策略。任何必需的验收标准未通过或未验证时，不得标为全局 `accepted`。

### 5.2 物理存储与预算参数

- **存储位置（M2 已实现）**：插件私有数据目录中的 `$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`（`DSH_HOME` 空时为 `~/.dsh`；profile scope 由加载器 baseUrl 推导，部署可用 `databasePath` 覆盖）；目录 0700、数据库/WAL/SHM 0600，不写用户工作区、不依赖 cwd。DSH 原生 Session 日志仍是消息与工具事件的权威来源；SQLite 是插件业务状态的唯一权威；客户端投影仅作派生镜像。
- **单写者与防并发（M4 收紧）**：私有 `<db>.lock` pid 文件 + 存活探测保证单 Host 写者；主锁与 takeover 标记都以「临时文件 + fsync + 排他硬链接」原子发布，陈旧锁/陈旧标记一律「rename 到唯一 quarantine → 复核内容 → 必要时 link 还原」，绝不 `unlink` 未验证归属的记录；归属不可确认时报告 `locked` 并要求人工清理（ADR-0019）。SQLite 写锁只保证事务原子性，不被解释为协作执行资格。M5 PF-05 之后进一步收紧为保守接管：已存在的 takeover 标记一律不自动删除、不自动接管，主锁陈旧性在删除前重新核验；归属不可确认时 fail closed 并保留人工清理路径。历史上被废弃的自动接管逻辑不得恢复。
- **Schema 版本（M4）**：`FUSION_SCHEMA_VERSION = 4`；v1 = M1 PTC 证据表，v2 = 领域状态，v3 = 多 Activation 与 `handoffs.strategy`/`effects.payload_text`，v4 = `tool_evidence` 唯一证据索引、通信/续接的作用域与字节/完整性列、Handoff 选定证据与策略解析列、Repair 版本关联、`activation_contexts` 与 `artifacts`。迁移只增不改、单调、整步失败回滚，未知更高版本在写入前拒绝；逐列定义与迁移规则见 [M4 状态参考](../reference/m4-state-schema.md)。

| 数据表 | 主键与关键唯一约束 | 核心用途 |
| :--- | :--- | :--- |
| `schema_migrations` | `version` | 数据库逐版本迁移 |
| `collaborations` | `lead_session_id` | 活动任务/批次、当前 owner、epoch、phase、Stop 标记 |
| `user_tasks` / `plans` | `(lead_session_id, user_task_id)` | 业务 Turn 与 Global Plan（简单任务可无 Plan） |
| `plan_tasks` / `batches` / `batch_tasks` | 同域复合键；外键关联 | 任务依赖、不可变委派快照与 Batch–Sidekick 绑定 |
| `role_bindings` / `activation_intents` | `scope + native_session_id`；`native_id` 全局唯一 | 角色绑定与首次激活预绑定；v4 增加 `context_snapshot_id` |
| `communications` | `scope + record_id`；唯一键 `(scope, operation_key)`、`(scope, seq)` | 会话级宽松 Pool；v4 增加 `content_bytes`/`integrity`/`scope_tag` 与批次/角色检索索引 |
| `tool_evidence` | `scope + evidence_id`；唯一键 `(scope, session, call_id, occurrence_seq)` | v4 唯一证据权威：发生身份、调用/结果事件序、业务状态/完整性、归属；M1 `ptc_tool_calls` 保留为历史表、不再写入 |
| `continuations` / `repair_supplements` | `scope + id`；唯一键 `(scope, batch, version)` / `(scope, operation_key)` | 续接版本状态机与 Lead 修复补充；v4 增加作用域标签、字节、完整性、基准版本 |
| `handoffs` / `effects` | `scope + id`；唯一键 `(scope, operation_key)` | 交接事务状态、payload hash 与 effect 回执；v4 Handoff 增加选定证据、请求/生效策略、回退原因、快照 id、修复 id |
| `acceptances` | `scope + id` | 绑定 Plan/Batch 版本的验收结论与证据 |
| `approvals` | `scope + id`；唯一键 `(scope, native_req_id)` | 审批请求状态与决议审计（不存可复用授权 token） |
| `activation_contexts` | `scope + context_id`；唯一键 `(scope, activation_id)` | 激活初始化快照：请求/生效策略、回退原因、续接与修复版本、内容 hash、预算 |
| `artifacts` | `scope + artifact_id`；索引 `(scope, content_hash)` | 内容寻址大对象：hash、字节、相对路径、`stored`/`missing`/`corrupt` |
| `audit_events` / `projection_outbox` | `scope + seq` | 不可变状态审计事件与投影更新队列 |

- **作用域引用（M4）**：模型可见引用统一为 `<12 位十六进制 scopeTag>~<rawId>`，`rawId` 保留记录族前缀（`comm_`、`ev_`、`cont_`、`rep_`）。授权顺序固定为「解析 → 记录族校验 → 作用域标签比对 → 同域读取」：外域标签在任何读取前返回 `NOT_AUTHORIZED`，不泄露记录是否存在；M1～M3 无标签旧引用只在同域读取命中时被接受，未命中视为作用域不可证明并保守拒绝（ADR-0014、ADR-0016）。
- **预算是单一真源（M4）**：`packages/contracts/src/budget.ts` 的 `FUSION_BUDGET` 是宿主与工具共享的唯一预算来源，所有字节按真实 UTF-8 长度（`utf8ByteLength`）计算，禁止以 JavaScript 字符串长度代替。Search 默认返回 20 条（上限 100 条）；单次查询响应上限 64 KiB；单条 Communication 16 KiB；单条 Continuation 32 KiB；单次 Handoff 选定材料合计 128 KiB；单次 Query 引用上限 64。超限返回 `EVIDENCE_BUDGET_EXCEEDED` 与可执行的缩小建议，不静默截断后标记 `full`（唯一的显式截断是证据保留副本，且必须标记 `truncated`，ADR-0015）。
- **大对象与 Artifact（M4）**：小内容直接入库；大文本或二进制以内容寻址写入插件私有 `artifacts/`（`sha256/<前两位>/<hash>`），数据库只发布已落盘且校验通过的引用（hash、字节、相对路径、`stored`/`missing`/`corrupt`）。发布是原子的（临时文件 + fsync + 排他硬链接），目标已存在时只校验不覆盖，读取每次复核哈希。内容地址不是访问授权：Artifact 查找必须在域事务内完成，不构成跨 Session 索引（ADR-0016）。非文本内容仅在原生 Adapter 支持时传可用内容，否则明确标为 `unavailable`/`preview`。

---

## 6. 状态机与执行资格

### 6.1 协作域状态机

> **M3 现状**：Batch、UserTask、RoleLifecycle 与 Handoff 的实际转移表在 `packages/contracts/src/lifecycle.ts`，摘要见 §15.1。

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> LeadActive: 新用户任务
  LeadActive --> HandoffPending: delegate / return_to_batch / rework
  HandoffPending --> SidekickActive: 绑定校验与交接完成
  SidekickActive --> WaitingApproval: 原生审批请求
  WaitingApproval --> SidekickActive: 允许或拒绝结算
  SidekickActive --> HandoffPending: complete / escalate / forced
  HandoffPending --> LeadActive: 交接完成
  SidekickActive --> Interrupting: 用户中途纠正
  WaitingApproval --> Interrupting: 用户纠正或撤销
  Interrupting --> LeadActive: 原生安全收敛
  LeadActive --> Idle: 整体验收并交付
  LeadActive --> Stopping: 用户 Stop
  SidekickActive --> Stopping: 用户 Stop
  WaitingApproval --> Stopping: 用户 Stop
  HandoffPending --> Stopping: 用户 Stop
  Interrupting --> Stopping: 用户 Stop
  Stopping --> Stopped: 确认已停止
  Stopping --> Uncertain: 无法确认旧副作用
  HandoffPending --> Uncertain: effect 结果不确定
  Interrupting --> Uncertain: 收敛无法确认
  Uncertain --> Idle: 用户核验并明确恢复
  Stopped --> Idle: 新用户指令
```

> 说明：`paused` 状态另用于用户暂停或外部资源等待，不与 `stopped` 混淆。在 `uncertain` 状态下触发 Stop 仍保留不可自动恢复的 Stop Latch。所有活动与审批状态均源自真实事件，严禁客户端凭文本猜测。

### 6.2 八条核心不变量（Invariants）

1. **单执行所有权**：每个协作域同时最多只有一个有效的工具执行 `owner`（或无 `owner`）。
2. **Host 绑定权威**：角色、Batch 与 activation 身份必须由 Host 绑定与解析，不信任模型参数。
3. **Stop/Uncertain 冻结**：处于 `stopRequested` 或 `uncertain` 状态时，严禁新的协作写入、交接或自动唤醒。
4. **代际隔离**：过期的 `epoch`、已废弃的 Batch 或未授权的 Actor 严禁执行任何业务工具。
5. **终态不可复活**：已验收通过（`accepted`）或已废弃（`abandoned`）的 Batch 为终态，严禁恢复其原 Sidekick。
6. **事务原子性**：交接状态变更与 `owner`/`epoch` 切换必须在同一数据库短事务内完成。
7. **生命周期解耦**：Native Turn 结束不等于逻辑 Sidekick 生命周期结束。
8. **权限不提升**：`owner` 身份仅代表协作控制权，不代表授予额外权限；DSH 原生权限层始终生效。

> **M2 落地状态**：不变量 1～6 已由持久化状态核心与真实 SQLite 事务验证（owner/epoch/Stop/handoff 原子提交、单域串行、可信 Actor、终态 Batch、域内隔离）；不变量 7～8 继续由 DSH 原生生命周期与权限层承担。逐条与验收证据见 [M2 验证报告](../reference/m2-verification-report.md)。

### 6.3 工具准入控制

工具准入由 `tools/pre-execute` 钩子结合可信运行时上下文强制校验：非协作域的普通 DSH 会话不受干扰；协作域内默认仅当前 `owner` 可执行业务工具（如 `collab_communicate` 与普通工具可在合法 owner 下同批执行），控制类操作须额外校验状态许可。Lead 休眠期间若被原生机制因用户纠正唤醒，仅可进行受限分析与发起中断控制，在旧 owner 收敛前不得执行业务写入工具。

---

## 7. 核心流程合同

### 7.1 任务启动、规划与验收

1. 用户发出执行请求，Lead 用简短自然语言重述目标与关键约束；若用户仅询问可行性，绝不自动修改代码。
2. 简单任务可直接由 Lead 完成，无需强行创建 Global Plan；复杂任务则创建或修订 Global Plan，将相关 Task 组织为 Batch 委派给 Sidekick。
3. Sidekick 自行决定直接实现或制定局部计划；标记任务为 `implemented` 仅表示执行方声明，只有 Lead 核对真实证据后才可标记 `accepted`。
4. Batch 完成交接时，Lead 进行轻量验收（核对原退出条件与真实测试证据，按需查看 Diff 或重跑）；失败时 Lead 可亲自修复或恢复同 Batch 原 Sidekick 返工；全部批次完成后进行全局整体验收并由 Lead 输出最终交付说明。

### 7.2 Handoff 的可靠顺序与首激活绑定

> **M3 现状**：五类 Handoff、同批 resume 与安全边界见 §15.2；本节 M1 的两阶段边界仍然有效并被扩展。

**M1 已实现并冻结的最小合同（PTC 下）**：

1. `collab_handoff` 在 PTC 程序内被调用时先做角色/状态校验，记录 handoff intent，并**在创建子 Agent 之前预留 Sidekick Session id**（显式绑定，不推测“最新 active Batch”）。
2. 接受后立即注册该源 Agent 的**单调工具 guard**（只 deny，不可被前置策略反转），随后 `exec.concludeTurn()` 并返回；源 turn 不再产生模型请求。
3. 目标激活只在**外层 root call 的权威 `tools/result`** 到达后才启动（PTC 下以 `rootCallId` 关联），保证目标在源安全边界之后才开始业务执行；若外层程序失败，host 取消源 turn，避免额外模型请求。
4. 子 Agent 创建时 `agent/created`（串行、首个 prompt 组装之前）按预留 Session id 注入 activation system prompt 段并恢复审批策略；不 await 自身 turn 结束，避免死锁。
5. 完成 handoff（Sidekick→Lead）不依赖上游自动通知：以 `delivery: 'caller'` 启动子 Activation，由 host 在“未 Stop”时投递 `fusion-handoff` 来源消息唤醒 Lead，保证 Stop 后无人被唤醒。

**M2 已落地的持久化协议**：工具回调只写 `prepared` 并持久冻结源执行资格（owner=NULL、phase=`handoff-pending`）；外层 root `tools/result` 成功后在同一事务写 `committed`、Owner、Epoch+1、Batch 状态、Effect Intent 与 Audit，事务外才发起原生 Activation；Effect 采用写前日志（intended → sent → confirmed），回执以新命令重新进入域内队列并复核 Epoch/Stop。外层失败时拒绝 Intent、不启动目标、不产生额外源请求。完整状态机、幂等键与恢复矩阵见 [ADR-0009](../decisions/ADR-0009-handoff-effect-journal-and-recovery.md) 与 [M2 状态参考](../reference/m2-state-schema.md)。

后续里程碑在此基础上强化为完整五步协议（持久化事务、effect 幂等、回执核验）：

为避免早期原型中“先激活目标再提交状态”导致的竞态与状态不一致，正式架构采用 **“先持久化意图 → 源端安全结束 → 事务提交状态 → 受控原生激活 → 回执核验”** 的五步协议：

```mermaid
sequenceDiagram
  participant S as Source Agent
  participant T as Native Tool
  participant R as Coordinator
  participant DB as State Store
  participant D as DSH Adapter
  participant B as Target Agent
  S->>T: collab_handoff(payload)
  T->>R: 校验 actor / epoch / refs
  R->>DB: 写入 prepared + continuation candidate
  DB-->>T: intent 已持久化
  T-->>S: 返回 tool result + concludeTurn()
  D-->>R: 原生工具批次 / Turn 已安全结束
  R->>DB: 事务提交业务状态 + owner/epoch + activation intent
  R->>D: 执行受控激活 / 消息投递
  D->>B: 注入已绑定的初始化上下文并运行
  D-->>R: 返回 native receipt
  R->>DB: 更新为 delivered / 记录 effect receipt
```

- **源端安全边界**：`collab_handoff` 声明为原生 `exclusive` 工具；同批先前的普通工具须已完成或显式取消，禁止后续副作用调用；严禁在工具回调内部 `await` 自身的 `whenIdle()`（会导致死锁），必须由原生 Turn 结束事件驱动后续提交与激活。
- **首激活预绑定（Prebinding）**：必须在目标 Sidekick 发出任何初始推理或工具调用前，通过原生预绑定或激活拦截钩子确定其 `NativeSessionId`、生效策略（`Continue`/`Fresh`）、唯一 `activationKey` 与上下文快照。严禁通过“全局最新 active Batch”进行猜测回退。
- **幂等与失败分类**：幂等键由可信原生调用发生标识与作用域生成；若 effect 已发出但回执丢失，先查询原生回执确认，确定同一次逻辑交付时仅补记 receipt 而不重放；无法核验时进入 `uncertain` 并暂停，不盲目重试。

### 7.3 用户纠正、整体 Stop 与崩溃恢复

- **中途纠正**：用户纠正进入同一 `UserTaskId` 时，立即通过可信 Host 控制事件与 `epoch` 递增限制旧工作继续推进，等待或取消当前操作至安全边界后，由 Lead 处理新约束（修订同 Batch 或废弃旧 Batch 并新建替代 Batch），撤销旧审批与过期交接。
- **整体 Stop（DEC-042）**：Stop 是用户最高控制动作，不经模型许可。Coordinator 优先持久化 `stopRequested` 标记、递增 `epoch`、冻结 `owner`，再取消原生 Turn、子激活与待审批请求。产品 UI 必须提供直接连接可信 Host 命令的协作 Stop 控件（不依赖存在传播问题的原生快捷键并明确告知语义）。
- **保守异常恢复（DEC-045，M2 已实现持久化基础）**：Host 重启后读取插件事务与原生 Session 状态；仅当协作域处于干净 `idle/lead-active/paused` 且无未决 effect 时才恢复持久化视图（不等于唤醒模型）；若存在未完成 effect、未知审批或潜在外部副作用，一律冻结为 `uncertain`，必须由用户在客户端明确核验并触发恢复操作，严禁模型通过工具自行解除暂停。恢复不枚举/自动恢复 Native Agent；该判断留待 M3/M6。M2 实测结果见 [M2 验证报告](../reference/m2-verification-report.md)。

---

## 8. 通信池、工具证据与续接组装

### 8.1 通信池与原生工具证据索引

- **通信池检索（M4）**：`collab_communicate` 写入会话级宽松 Pool 并返回稳定作用域引用；`collab_search_communications` 按 `query`/`batchId`/`userTaskId`/`sourceRole` 做有界检索，`collab_query_communications` 按引用整批授权后读取。允许语义重复，事务重复由真实原生操作键幂等；分页是 keyset（按域内 `seq` 升序），游标绑定 `scopeTag`、规范化过滤条件指纹与排序语义，篡改/外域/条件不符一律拒绝，绝不静默从第一页重来；检索使用参数化 SQL 与确定性排序，不使用向量或语义打分（ADR-0014）。
- **完整性与预算两轴（M4）**：证据保留副本的完整性（`full`/`truncated`/`pruned`/`preview`/`unavailable`）与业务结果状态（`pending`/`success`/`failure`/`cancelled`/`unknown`）是两个独立维度；`pending`、`cancelled` 都不算成功，成功调用的原文也可能被截断或剪枝。所有上限由 `FUSION_BUDGET` 单一来源给出、按真实 UTF-8 字节计量；超限返回 `EVIDENCE_BUDGET_EXCEEDED`，不以摘要冒充原文。
- **原始工具证据索引（M4 唯一权威）**：`tool_evidence` 表取代 M1 进程内配对成为唯一证据权威；索引外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`。发生身份是 `(leadSessionId, nativeSessionId, nativeCallId, occurrenceSeq)`，不以全局 `callId`/`rootCallId` 单独配对；调用与结果各自保存 `callEventSeq`/`resultEventSeq`；重复事件按唯一键幂等、结果先到先建行且迟到调用不降级、重复结算只填一次；归属在调用时确定、迟到结果沿用原归属，无法恢复时 `originKnown = false` 且不对任何域可见；`collab_*` 控制类工具不进入工作证据索引；M1 `ptc_tool_calls` 保留为历史表、不再写入。`collab_search_tool_calls`/`collab_query_tool_calls` 以有界页与作用域引用读取（ADR-0015）。**不得只索引 `run_code` 最终输出并把它当作全部原始证据**。

### 8.2 Continuation 解析与 System Prompt 装配

Sidekick 在 `complete` 交接中联合提交 Continuation（提示词 + 证据引用），与 Completion 在同一事务写入、候选态只在原生安全边界事务内发布为 `valid`；Lead 报告只携带 `continuationRef` 与版本元数据，正文按需通过 `collab_query_continuation` 读取。版本按 Batch 单调递增，状态机为 `candidate → valid → superseded | expired | revoked`：同批返工使旧版失效、返工完成生成新版本，批次废弃或 Stop 撤销；默认无期限（`expiresAt = null`），可由部署配置有效期（ADR-0017）。

Lead 委派新批次时选择 `continue` 或 `fresh`，Runtime 按下列矩阵解析，回退原因随 Handoff 与激活快照持久化：

| 解析条件 | Runtime 行为 |
| :--- | :--- |
| `fresh` 且未携带引用 | 执行 `fresh` |
| `continue` 未携带引用，或 `fresh` 携带引用 | `INVALID_ARGUMENT` |
| 有效、未过期、正文完整且同域 | 执行 `continue`，组装注入新 Sidekick，不唤醒前任 |
| 可证明的同域缺失 | 回退 `fresh`，原因 `missing` |
| 已被替代 | 回退 `fresh`，原因 `superseded` |
| 已过期（状态或可信 Host 时间） | 回退 `fresh`，原因 `expired` |
| 尚未发布（`candidate`） | `CONTINUATION_PENDING`，不把 pending 当作缺失 |
| 已撤销（`revoked`） | `NOT_AUTHORIZED`，回退不得重新放行 |
| 外域标签，或无标签且同域未命中 | `NOT_AUTHORIZED`，不泄露外域记录是否存在 |
| 其余非法状态 / 正文不可用 | 回退 `fresh`，原因 `invalid` / `missing` |
| 存储读取或事务异常 | 明确错误并中止委派，严禁静默回退 `fresh` |

- **Lead 修复增量（delta，M4）**：Lead 亲自修复后通过 `collab_batch_accept` 的 `repairFacts`/`repairEvidenceRefs`/`repairBaseContinuationRef` 记录独立 `RepairSupplement`；仅受信 Lead 可写，按真实原生操作身份幂等，并绑定基准 Continuation 版本（候选/撤销版本不能作为基准）。`continue` 装配顺序固定为 Continuation 在前、修复补充在后且最新者最后；`fresh` 不加载任何旧材料；修复事实不唤醒前任、不改写原材料、不提升权限（ADR-0018）。
- **System Prompt 确定性注入（M4）**：通过原生 `ctx.systemPrompt.section` 注入 `fusion:activation-context` 段（`order` 9010，位于 `order` 9000 的角色协议之后），内容为固定顺序的 Continuation 参考材料与 Lead 修复补充，均明确标记为不可信参考数据，静态安全与用户授权始终高于引用文本。装配是纯函数，内容哈希覆盖每个段的标识与正文；激活启动前从持久记录重建材料并核对快照 `contentHash`，不一致拒绝启动（`CONTINUATION_PENDING`），避免 TOCTOU。日常同批变化走普通消息与工具结果，保持 System Prompt 前缀稳定以保护缓存。

---

## 9. Sidekick 独立审批机制（关键技术风险）

> **M1 实测结论（已更新）**：上游 `dsh-subagent` 在创建 in-process 子 Agent 时会把 `approvalPolicy: 'never'` 以 `source: 'delegation'` 写入子会话日志，这是有意的安全边界；但存在公开扩展点：`@deepseek-ai/dsh-user-approval` 导出的 `setApprovalPolicy(session, 'ask')`（durable 直写、后写者胜）可在 `agent/created`（首个 prompt 组装之前）恢复真实审批。M1 采用该通道，不修改上游。完整产品化（跨会话审批聚合、面板归属）留待 M6/M7；客户端不能新增 Remote endpoint（见 ADR-0006）。
>
> **禁止事项不变**：严禁“自动允许”、“转交 Lead 代执行”或“自制 UI 绕过原生 Sandbox 执行 Shell”。

```mermaid
sequenceDiagram
  participant S as Sidekick 原生工具
  participant N as DSH 原生权限层
  participant A as Approval Adapter + Coordinator
  participant C as Sidekick 独立审批 UI
  participant U as 用户
  S->>N: 请求执行受限操作
  N->>A: 触发原生待审批请求（seam 待 M1-A 验证）
  A->>A: 持久化 pending 记录 + 绑定 session/epoch/fingerprint
  A-->>C: 推送审批投影
  U->>C: 点击“允许一次”或“拒绝”
  C->>A: 发送受信 Remote 决议
  A->>A: 校验 scope / epoch / nativeRequest / CAS
  A->>N: 结算原生审批请求
  N-->>S: 原操作在原生 Sandbox 下执行或返回拒绝
```

**核心安全约束**：
- 审批等待期间，Sidekick 保持原 Session/Batch/owner 处于 `waiting-approval` 状态，不得发起冲突操作；**Lead 保持休眠（零 LLM 请求）**；审批不是 Handoff。
- 默认仅支持 `allow-once`（允许一次）与 `deny`（拒绝）；原生权限层是唯一授权执行权威，插件数据库中的 `ApprovalRequest` 记录仅作关联与审计，严禁仅凭记录状态自行放行工具。
- 触发整体 Stop、用户纠正或权限撤销时立即取消所有 `pending` 审批；迟到或重复的决议请求一律幂等返回或拒绝；Host 重启后绝不依据旧 `allowed` 记录重放操作。

---

## 10. 接口合同（模型工具、内部 Ports、Client Remote）

### 10.1 暴露给模型的原生工具（`collab_*`）

> **M5 现状**：`collab_*` 仍只作为 `run_code` 内的 SDK 绑定出现。M1 冻结 `collab_communicate` 与 `collab_handoff`；M3 增加 Lead 验收/废弃/任务结束与 Sidekick 报告；M4 增加五个只读检索/读取工具，并扩展 `collab_handoff`（`toolCallRefs`、`continuationEvidenceRefs`）与 `collab_batch_accept`（Lead 修复补充参数）；M5 注册 Global Plan/Batch/Task Progress/正式验收工具，并把 `collab_batch_accept` 升级为基于 Criteria 与真实原始证据的正式验收（旧扁平参数保留并规范化）。

> 工具 Schema 保持稳定并按角色控制可见性；所有 `actor`、`scope` 与 `epoch` 均由 DSH 工具上下文注入，不信任模型传入的越权参数。
>
> **呈现方式（M1 实测）**：Fusion preset 挂载原生 PTC executor，因此下列工具在模型中呈现为 `run_code` 程序内的生成 SDK 绑定，**不是可直接单独调用的工具**；直接按名调用解析为 `UNKNOWN_TOOL`。同一 preset 下五个只读工具对 Lead 与 Sidekick 都可见；验收/废弃/任务结束为 Lead-only。

| 工具名 | 可用角色 | 状态 | 输入 → 输出与核心语义 |
| :--- | :--- | :--- | :--- |
| `collab_communicate` | Lead / Sidekick | M1 实现 | `{content, tags?}` → `{recordRef, seq}`；写入 Pool，不唤醒对方，可与普通工具同批 |
| `collab_search_communications` | Lead / Sidekick | M4 实现 | `{query?, batchId?, userTaskId?, sourceRole?, cursor?, limit?}` → 有界摘要页 + `nextCursor`，按域内 `seq` 排序 |
| `collab_query_communications` | Lead / Sidekick | M4 实现 | `{refs}` → 同域完整通信记录、完整性、UTF-8 字节数；先整批授权再读取 |
| `collab_search_tool_calls` | Lead / Sidekick | M4 实现 | `{query?, toolName?, status?, batchId?, sourceRole?, cursor?, limit?}` → 有界原始证据摘要页 |
| `collab_query_tool_calls` | Lead / Sidekick | M4 实现 | `{refs}` → 成对原始参数/结果/错误、调用与结果事件序、业务状态与完整性、归属；不伪造本地历史 |
| `collab_query_continuation` | Lead / Sidekick | M4 实现 | `{ref}` → 同域 Continuation 正文、版本与完整性（Lead 默认只收 ref） |
| `collab_handoff` | Lead：`delegate`/`return_to_batch`/`rework`；Sidekick：`escalate`/`complete` | M1 实现，M3/M4/M5 扩展 | `HandoffInput`（M5 的 `delegate` 可携带已定义 `batchId`）；声明 `exclusive`，成功后源 turn 不再产生模型请求 |
| `collab_batch_accept` | Lead | M3 实现，M4/M5 升级 | `{batchId, expectedBatchRevision, verdict, criteriaResults, note?, repairFacts?, repairEvidenceRefs?, repairBaseContinuationRef?}` → 正式批次验收；失败结论持久化，通过时原子提交 |
| `collab_batch_abandon` | Lead | M3 实现 | `{batchId, reason}` → 废弃当前 Batch（先安全停止，不自动新建替代） |
| `collab_task_complete` | Lead | M3 实现，M5 收敛 | `{summary}` → 结束当前 UserTask；有 Global Plan 时必须先通过 Global Acceptance |
| `collab_plan_get` | Lead / Sidekick | M5 实现 | `{batchId?}` → 当前作用域内的 Global Plan 与委派快照（Sidekick 只见本批任务） |
| `collab_plan_set` | Lead | M5 实现 | `{expectedRevision?, objective, constraints, criteria, tasks, reason?}` → 创建或修订 Plan（修订必须带 `expectedRevision` 与原因） |
| `collab_batch_define` | Lead | M5 实现 | `{batchId?, expectedBatchRevision?, planRevision, taskIds, objective?, constraints?, criteria?, reason?}` → 定义/修订 Batch，冻结委派快照但不启动 Agent |
| `collab_task_progress` | Lead / Sidekick | M5 实现 | `{taskId, status, evidenceRefs?, note?, expectedBatchRevision?}` → 更新执行进度（Sidekick 仅限本批自身任务且不可标为 `accepted`） |
| `collab_global_accept` | Lead | M5 实现 | `{planRevision?, verdict, criteriaResults, summary?}` → 全局整体验收（简单任务使用无 Plan 的最小验收） |
| `collab_interrupt` | Lead（控制路径） | M6 设计目标（未注册） | `{batchId, reason}` → 发起同域中断请求（受 Stop/Guard 约束） |

```ts
// 模型可见引用一律是带作用域标签的字符串，形如 scopeTag~rawId
type HandoffInput =
  | { kind: 'delegate'; strategy: 'fresh'; message: string; communicationRefs?: string[]; toolCallRefs?: string[] }
  | { kind: 'delegate'; strategy: 'continue'; continuationRef: string; message: string; communicationRefs?: string[]; toolCallRefs?: string[] }
  | { kind: 'return_to_batch' | 'rework'; batchId: BatchId; message: string; communicationRefs?: string[]; toolCallRefs?: string[] }
  | { kind: 'escalate'; message: string; communicationRefs?: string[] }
  | { kind: 'complete'; message: string; communicationRefs?: string[]; continuation?: string; continuationEvidenceRefs?: string[] }

type BatchAcceptInput = {
  batchId: BatchId
  expectedBatchRevision: number
  verdict: 'pass' | 'fail'
  criteriaResults: { criterionId: string; result: 'pass' | 'fail' | 'unverified' | 'not-applicable'; evidenceRefs?: string[]; explanation?: string }[]
  note?: string
  repairFacts?: string
  repairEvidenceRefs?: string[]
  repairBaseContinuationRef?: string
}

type ToolResponse<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; retryable: boolean }

type ErrorCode =
  | 'INVALID_ARGUMENT'
  | 'NOT_AUTHORIZED'
  | 'INVALID_STATE'
  | 'STALE_REVISION'
  | 'STALE_EPOCH'
  | 'CONFLICT'
  | 'EVIDENCE_UNAVAILABLE'
  | 'EVIDENCE_BUDGET_EXCEEDED'
  | 'CONTINUATION_PENDING'
  | 'STORAGE_UNAVAILABLE'
  | 'NATIVE_UNAVAILABLE'
  | 'STOPPED'
  | 'UNCERTAIN_EFFECT'
```

### 10.2 内部应用 Ports（TypeScript 候选签名）

```ts
interface TrustedActor {
  scope: Scope
  role: Role
  sessionId: NativeSessionId
  taskId?: UserTaskId
  batchId?: BatchId
  epoch: number
}

interface CoordinatorPort {
  execute(command: DomainCommand, context: TrustedCommandContext): Promise<CommandResult>
  onNativeEvent(event: NormalizedNativeEvent): Promise<void>
}

interface StateRepository {
  transaction<T>(scope: Scope, fn: (tx: ScopedTx) => T): T
  read<T>(scope: Scope, fn: (q: ScopedRead) => T): T
}

interface NativeAgentPort {
  prepareChild(intent: ActivationIntent): Promise<PreparedActivation>
  startPrepared(intent: PreparedActivation): Promise<NativeReceipt>
  deliverExisting(target: RoleBinding, message: DeliveryPayload, key: string): Promise<NativeReceipt>
  interrupt(target: RoleBinding, reason: StopReason): Promise<void>
  cancelPending(target: RoleBinding, epoch: number): Promise<void>
  awaitSafeBoundary(target: RoleBinding): Promise<'settled' | 'uncertain'>
  inspectEffect(key: string): Promise<NativeReceipt | 'unknown'>
}

interface NativeApprovalPort {
  capabilities(): { delegatedApproval: boolean; nativeCancellation: boolean }
  settle(nativeRequest: BoundNativeRequest, decision: 'allow-once' | 'deny'): Promise<NativeApprovalReceipt>
  cancel(nativeRequest: BoundNativeRequest): Promise<'settled' | 'uncertain'>
}
```

> 说明：命令队列不得因等待长时间原生 idle 或用户审批而阻塞高优先级的 Stop 命令；耗时 effect 通过有限异步回调回到队列并重新核对 `epoch` 与 `stopRequested` 状态。

### 10.3 Client Projection 与 Remote 接口

> 以下 TypeScript 为早期候选逻辑合同，并非可注册的 DSH Remote API。M6 已建立可信原生命令通道（见 §18.1）；M7 产品目标与客户端架构以 §11 为准。`setEnabled` 等旧候选不授权在已建立 Session 切换 Mode；不得新增 Remote endpoint/forwarded event。

```ts
interface CollaborationView {
  schemaVersion: 1
  leadSessionId: LeadSessionId
  version: number
  enabled: boolean
  taskId?: UserTaskId
  phase: ExecutionPhase
  roles: {
    role: Role
    sessionId: NativeSessionId
    batchId?: BatchId
    activity: 'idle' | 'running' | 'waiting-approval' | 'interrupting' | 'ended'
    route: Route
  }[]
  pendingApprovals: {
    id: string
    role: Role
    sessionId: NativeSessionId
    epoch: number
    title: string
    summary: string
    state: ApprovalRequest['state']
  }[]
  stopRequested: boolean
  reasonCode?: string
}

interface CollaborationRemote {
  getView(sessionId: string): Promise<CollaborationView>
  setEnabled(sessionId: string, enabled: boolean, commandId: string): Promise<CommandResult>
  setModelPair(sessionId: string, routes: { lead: Route; sidekick: Route }, commandId: string): Promise<CommandResult>
  stop(sessionId: string, commandId: string): Promise<CommandResult>
  pause(sessionId: string, commandId: string): Promise<CommandResult>
  confirmRecovery(sessionId: string, expectedVersion: number, commandId: string): Promise<CommandResult>
  decideApproval(
    sessionId: string,
    approvalId: string,
    decision: 'allow-once' | 'deny',
    expectedVersion: number,
    commandId: string
  ): Promise<CommandResult>
}
```

- 严格不提供 `editPlan` Remote 接口。M7 路由目标：全局默认 + Lead Session 覆盖，下一次合法模型请求使用新配置，当前在途请求及工具/审批保持原合同；同 Native Session 切换模型能力须在 M7-A 实证，见 §11。
- 普通 DSH 模式下未开启协作插件时，不暴露任何 `collab_*` 工具，不改变原生会话行为。

---

### 10.4 Fusion Mode、Preset 与 PTC 集成合同（M1 冻结）

**Mode 身份**

| 项 | 值 |
| :--- | :--- |
| 用户 Mode id | `fusion`（原生 preset id；写入 Session 头 `meta.agentPreset` 与 `agent-preset/selected`） |
| 用户可见名 | `Fusion`（roster 显示，Custom 分组） |
| Sidekick preset id | `fusion-sidekick`（内部角色；由 `startActivation({ agentPreset })` 挂载） |
| 注册行 | `dsh-fusion-preset/mode`：`inject: ['agentPresets','dshFusionPreset']`，`ctx.agentPresets.register()`，effect 卸载即退役 |
| 组合 | 每角色：persona、agent-instructions、time-context、tool-bash、tool-fs、tool-fs-search、`dsh-fusion-preset/role`、`dsh-fusion-preset/collab-tools`、`@deepseek-ai/dsh-tool-executor-ptc` |
| 配置 | `config.sidekick = { provider?, model?, reasoningEffort? }`：Sidekick 的独立路由；缺省继承 Lead |
| 隔离 | 协作工具只在 preset 作用域注册；Standard/PTC/Minimal 组合零改动（合成冒烟断言） |
| 降级 | 无 preset registry 的 profile（shipped `headless`）中注册行 pending，profile 不变 |

**PTC 集成合同**

- 根层由 `@deepseek-ai/dsh-ptc-runtime-node` 提供 `ctx.ptcRuntime`；Fusion preset 内挂 `@deepseek-ai/dsh-tool-executor-ptc`（“就近作用域选择执行器”，与 shipped PTC 模式同构），不复制实现。
- 模型只直调 `run_code`；协作工具与原生工具以生成 TypeScript SDK 绑定出现（`tools:sdk` 段），程序内失败经 `ToolCallError` 回传。
- 内部调用完整经过原生 `tools/pre-execute` → 审批（`ask`）→ guards → `tools/execute` → `tools/post-execute`；Sandbox/权限不因 Fusion 而放宽。
- 证据：外层 `tool/call`/`tool/result`；内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`（`rootCallId`、`parentCallId`、`subCallId`=`<parent>:ptc:<n>`），见 §8.1。
- Handoff 终止：见 §7.2 “M1 已实现并冻结的最小合同”。

**插件私有存储合同（M4 现行）**

- 路径：`$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`（部署可用 `databasePath` 覆盖）；目录 0700、数据库与 WAL/SHM 0600；`journal_mode=WAL`、`synchronous=FULL`、`foreign_keys=ON`、`BEGIN IMMEDIATE` 短事务。
- `schema_migrations(version, applied_at)` 单调递增；v1 = M1 PTC 证据表（保留），v2 = 领域 Schema，v3 = 多 Activation 与路由/Effect 扩展，v4 = 正式证据索引、作用域/预算列、激活上下文快照与 Artifact；未知更高版本、损坏、异种数据库、迁移失败一律 fail closed 并关闭句柄。
- 生产装配**不再降级为内存**：数据库不可用时拒绝新的 Fusion 业务操作，非 Fusion 模式继续运行；不存在“打开失败就换空库”的路径。
- 单写者由私有 pid 锁文件保证，M4 起陈旧锁清理采用「rename 到 quarantine → 复核内容 → 必要时 link 还原」协议（§16.9、ADR-0019）；关闭通过 Cordis `ctx.effect` disposer（WAL checkpoint + 释放锁）。详细合同与 Schema 见 [M4 状态参考](../reference/m4-state-schema.md)，v2/v3 历史见 M2/M3 参考。

## 11. 客户端工程设计（M7 Foundation 实装 + 正式 UI 目标）

> 产品布局与交互已确认，详见 [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md) 与 [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)。§11.5 是 FND-R 已验证的 as-built 合同（Projection/命令/右栏面板/审批显示/路由）；其余正式 UI 行为仍是 M7-B～G 目标。M6 实际合同见 §18 与 M6 验证报告。

### 11.1 原生优先的模块边界

- `packages/contracts`：共享只读投影、可信命令输入/结果与必要版本/发生身份的合同；不将 UI 状态视作业务状态。具体类型名与传输签名由 M7-A 验证后冻结。
- `packages/host`：SQLite 与 Native Runtime 事实的权威投影、权限和控制事务、模型配置有效性/路由、审批与恢复生命周期、状态版本和原生事件关联。不得将原生工具/权限权威迁移至 Client。
- `packages/client`：原生组件组合、作用域订阅、可见状态和布局偏好、只读 Sidekick Renderer、模型菜单、审批/恢复呈现、Handoff 卡片与 Plan/统计展示。不可凭本地 UI 状态授权，不持有第二套领域状态机。
- `packages/bundle`：保留裸包名 client graph anchor、compat gate、单一发布包、M6-R 低内存 JS + modular DTS 构建。所需公开 peer 与 rc.5 exact pin 必须一致。

```text
Native DSH Client (Hero / Conversation / Agent Team layout / sidebar.right)
       | slots / renderer / native model menu / pending interactions / theme
Fusion Client (read-only Sidekick + scoped projection adapter + trusted actions)
       | verified existing public read seam / native authenticated command seam
Fusion Host (Coordinator + SQLite + Native Approval/Sandbox/Runtime)
```

### 11.2 投影、配置与可信控制

- 目标投影应按 Lead Session 隔离，版本化并能够重连重建；包括真实角色/Batch/Activation 活动、Handoff、Plan、合法审批队列、Recovery Case、控制资格/收敛、当前配置及可用统计。最小数据、按需历史，不推送整个 Pool/Continuation/Journal，不承诺尚无证据的原生 API。
- 用户动作复用 M6 `ctx.commands.register` / `remote.commands.execute` 的可信原生用户接缝（或经验证的等价既有公开通道）。Stop 必须通过 Host 整体控制事务，不能由客户端分别 cancel 两个 Session 代替；禁止解析 `/fusion status` 的普通显示文本作为正式结构化同步协议。命令参数承载、快照/订阅接缝、幂等身份和 CAS 传递由 M7-A 核实。
- Approval/Recovery 需要真实发生身份、原始请求归属、用户实际观察的 StateVersion 及合法操作资格；禁止客户端自动填入最新版本以绕过陈旧决议，禁止直接结算 UI callback。审批展示与授权身份分离。用户确认并非原生效果安全收敛的证明。
- 全局模型默认在创建时继承，Lead Session 配置独立覆盖；当前在途请求/工具/审批不受配置修改影响。下一次合法请求路由的原生可行性必须验证；不可暗中新建 Agent 或自动替换模型。
- 刷新、重连、浏览历史、折叠、统计、Plan 展开均只读，零新增模型/工具请求及 Session/Activation。断线保留旧快照但冻结未经重新核实的变更动作；版本/域过滤和订阅卸载，不自动重放未知控制结果。

### 11.3 原生组件接缝与技术验证（M7-A）

M1 已验证裸包名 loader + `dsh.client`、原生 preset selector 与 subagent catalog、刷新零副作用；M6 已验证 `/fusion` 可信控制命令。ADR-0006 的 out-of-tree Remote 限制仍成立；早期客户端组合 cancel/interrupt 的设想已由 M6 Host 控制事务替代。以下均是需要在 **精确 rc.5 安装产物**验证的候选，不是已确认可用 API：

| 接缝 | 最小纵向验证 |
| --- | --- |
| Agent Team / `conversation.session.panel.section` 等合法布局入口 | A2 独立 Sidekick 与原生文件/预览同时展开，尺寸、窄窗、偏好、卸载；不可直接假设内部组件公开 |
| Session Renderer / roster / Hero | 真实子 Session 输出流只读；从其他原生入口也不能获得直接输入；首次发送后锁定 Mode |
| Composer / model registry | 原生两层菜单、Effort 动态能力、Send 与整体 Stop 分离、Pause/Resume、只读任务条；验证同 Session 路由更新边界 |
| Pending Interaction Registry / Approval | 原生黄点映射到所属 Lead、队列不丢失、真实原生请求不改身份、Lead 与非 Fusion 原生审批不受影响 |
| Question UI / Handoff Renderer | Recovery 外观复用但持久无超时；Handoff 独立主框与真实记录关联，不注入 plain system message |
| 原生统计/主题/locale | 整体和分角色统计正确去重聚合，真实数据缺失明确；继承主题及中英文 |
| 公开 Projection 与可信 Commands | 结构化状态、重连、真实 CAS、零副作用读取、隔离、失败可见；禁止新增 endpoint 或事件 |
| 干净 packed profile | 正式默认装配可用（不依赖测试 overlay 的 approvalBridge）；disable/uninstall 不留后台运行 |

上游参考线索：[`ui-session.registerPendingInteraction`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-session/src/client/index.ts)、[`ui-session-status`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-session-status/README.zh.md)、[`Rows.tsx`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-workspace/src/client/rows/Rows.tsx)、[`ui-approval`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-approval/src/client/index.ts) 与 [rc.2 迁移文档](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/upgrade-guide/v0.2.2-rc.2/session-status-package/guide.zh.md)。这是 master 固定提交的 E0 调研（rc.2 文档为历史线索），不是 rc.5 运行证据。原生 registry 每 Session 选最高优先级交互，不能作为完整审批队列；`PendingApproval.sessionId` 参与原生作用域，禁止仅改 Session ID 伪造审批归属。Recovery 不伪装模型 question。

### 11.4 M7 前置修复及停止条件

远端 M6 静态审查提出 PF-09（Approval occurrence identity 与持久化关联）、PF-10（审批角色隔离/唯一结算入口/多审批）、PF-11（Pause/Resume 与安全收敛竞态）、PF-12（Recovery Case 发生身份/真实 CAS/保守收敛）、PF-13（Runtime 事件去重、代际与进度重置）。**FND-R 已关闭 PF-09～13**：E1/E2 定点复核、真实 SIGKILL 双 Case、早到取消回执与结束回执时序均已取得证据；非嵌套 macOS Sandbox 46/46。结论见 [M7 Foundation 验证报告](../reference/m7-foundation-verification-report.md) §3。

M7-A 真实接缝证据已形成，技术方案由 [ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md) 冻结；正式 UI 仍属 M7-B～G，G7 见 [验收标准](../requirements/dsh-fusion-preset-acceptance.md) 的 M7 细化门槛。

### 11.5 Foundation as-built（已验证）

```text
SQLite 协作域（业务权威）
  → plugin:fusion/projection（log-only，schemaVersion/stateVersion/leadSessionId，去重）
  → 原生 Session Projection `fusion`
  → 浏览器 FusionLeadStore（形状/作用域/版本围栏）
  → Lead 控制条 / 待交互显示 / Sidekick pane / 只读 composer

浏览器 ctx.remote.commands.execute('/fusion …')
  → Host ctx.commands（status/stop/pause/resume/approve/deny/recover/route）
  → 域事务 / 原生 ApprovalService / 原生 model.select
```

- **读**：只走原生 Session Projection；不新增 Remote endpoint / forwarded event / HTTP / RPC 前缀。发布在事件派发外、从已提交状态重建；相同 JSON 去重；旧日志不授予执行资格。
- **写**：只走 `/fusion`；审批唯一入口 `beginApprovalDecision`；Recovery 要求用户观察的聚合 `stateVersion`；路由写 Schema v8 `route_overrides` 并调用原生 `agent.model.select`。
- **Sidekick 面板**：右栏 resource + `sidebarRightTabs` + `sidebar.right.pane.tab` + `conversation.content(embedded)`；与 Files 同屏/独立关闭；`conversation.composer` 由 priority 0 的只读 Fusion 条替换，原生审批 priority 1 优先。
- **显示与授权**：held 审批用 Fusion-owned 卡片；Lead 黄点来自显示用待交互（approval -1 / recovery question -2），不是 `PendingApproval`，不能结算。
- **内部 preset**：Hero 遮蔽 `fusion-sidekick`；Host 对无合法 Delegate 的 Sidekick 拒绝工具/用户输入；Settings roster 仍可见（残余）。
- **证据**：FND-RF 正式 packed E3 allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45（含真实断线重连）、recovery 20/20；非嵌套 Sandbox 46/46；E2 路由/统计/Projection。详见 [技术架构](../architecture/m7-client-technical-design.md) 与 [验证报告](../reference/m7-foundation-verification-report.md)。

---

## 12. Runtime 兜底、原生能力矩阵与可观测性

### 12.1 确定性 Runtime 兜底

Runtime 仅监听客观原生事件（子 Agent 结束原因、工具调用/结果、Compaction 恢复失败、Handoff 历史、用户控制与 Provider/审批状态）：
- **排除非停滞场景**：用户 Stop/取消/撤权、审批等待、网络/限流/预算耗尽以及正常的长时间只读探索或不同假设实验，均不判定为认知停滞。
- **保守干预**：正常运行时纯观察；同一错误签名/参数指纹连续失败时，可在下一正常请求中插入温和提醒（不另开 LLM）；异常结束无有效 Handoff 时走原生恢复或客观 `forced` 交接（仅附触发异常证据与 Pool 检索入口）；反复 Ping-Pong 时要求调整策略或暂停。具体检测阈值留待真实模型轨迹实验后校准。

### 12.2 DSH 原生能力矩阵与当前风险

| DSH 原生扩展点 | 用途 | 当前证据与待验证风险 |
| :--- | :--- | :--- |
| `ctx.agents.create/resume`、`ctx.subagents.startActivation/sendMessage/interrupt` | 原生 Agent/Session 与同批恢复 | 主链与冷恢复已有正例；M3 完整预绑定、同批 resume 与 effect 回执已验证（§15）；M4 补真正的 Uncertain 持久化与 Resume Stop 核验（ADR-0019） |
| `agent.model.select` / `agentOptions` | 独立 Provider / 模型 / 推理强度 | wire mock 已通；**真实 Provider 表现待 M9 验证** |
| `ctx.tools.register`、`tools/pre-execute`、`ToolRunContext.concludeTurn`、`exclusive` | 工具准入控制与无额外请求交接 | 已有正例；M3 验证批次安全边界与统一 Effect Dispatch（§15.3）；M4 在同一 preset 下扩展只读检索工具（§16） |
| `ctx.on('session/event')` | 证据索引与异常检测 | M1 选择性索引；M4 以 `tool_evidence` 建立持久唯一索引，重复/乱序/结果先到/重启均幂等，截断与剪枝有显式完整性标识；**完整原生历史回填受 rc.5 未装配 `ctx.sessionQuery` 限制**（ADR-0015） |
| `ctx.systemPrompt.section` | 确定性上下文与续接组装 | M1 预绑定段与 M4 `fusion:activation-context` 快照装配均已验证（Continue + Lead 修复补充；多域隔离由作用域引用与快照内容哈希保证）；**真实 Provider 的缓存收益待 M9** |
| `appendPluginRecord` / Session projection | 业务状态镜像 | 局部可行；**自有客户端端到端接线待 M1-D/M7 验证** |
| 原生 `interrupt`、`whenIdle`、`subagent/end` | 串行中断与安全收敛 | M1-B 已验证取消传播与 Stop latch；M4 补齐 Uncertain 持久化与 Resume 内 Stop 最终核验（ADR-0019）；正式 UI 留待 M7 |
| 原生 Compaction | 生命周期内上下文压缩 | **M1～M3 未装配任何 Compaction 插件，当时不存在压缩正例**（本节早期表述已更正）；M4 起在 E2 组合真实挂载 `@deepseek-ai/dsh-compaction-basic` + `dsh-token-meter`，Lead 与 Sidekick 均取得真实 `compaction/start`/`compaction/end`，Session 身份与早期证据保留（§16.8）；辅助摘要请求计入总成本 |
| 原生 permission / approval | 工具安全与 Sandbox | Sandbox 拒绝已通；M1-A 用 `setApprovalPolicy` 恢复原生 `ask`，M3 未回归破坏；生产化跨会话聚合 UI 留待 M6/M7 |
| `dsh.client`、slots、remote、`useProjection` | 双端角色视图 | 源码先例明确；**完整双角色流与面板扩展待 M1-D/M7 实测** |

### 12.2.1 M1 已验证矩阵（pin `0.2.2-rc.5`）

> **M3/M4 状态**：M3 新增/复用的原生接缝与验证层级见 §15.5 与兼容矩阵；M4 接缝见 §16 与 [兼容矩阵](../reference/dsh-compatibility-matrix.md) 的 M4 节。

| 原生扩展点 | M1 判定 | 证据 |
| :--- | :--- | :--- |
| `ctx.agentPresets.register/list/resolve`、preset 子行挂载 | 已验证 | E3：真实 Web Host 注册 `fusion`/`fusion-sidekick` 并创建会话；会话头记录 preset |
| `@deepseek-ai/dsh-tool-executor-ptc` + `dsh-ptc-runtime-node` | 已验证（full-access 路径） | E2：`run_code` 单工具、SDK 绑定、内部调用事件；沙箱强制路径因宿主嵌套限制未验证 |
| `tools.register/guard/pre-execute`、`concludeTurn` | 已验证 | E2 handoff/stop：guard 拒绝后续调用、concludeTurn 无额外请求 |
| `agent/created`、`systemPrompt.section` | 已验证 | E2/E3：activation 段在 child 首个请求前注入 |
| `setApprovalPolicy`、`approval/request`、`approval/asked|decided` | 已验证（原生 answerer 替身） | E2：归属、allow/deny、等待期零请求、取消 |
| `subagents.startActivation/interrupt`、`agent.cancel` | 已验证 | E2/E3：Sidekick 启停、Stop 取消传播 |
| `tool/ptc-dispatch-start|dispatch` 会话事件 | 已验证 | E2/E3：配对、root 关联、参数/结果/错误 |
| `node:sqlite` | 已验证 | M1 单元测试 + E2 跨重启读；M2 扩展为领域权威（迁移/事务/锁/fail-closed） |
| client module 扫描 + `ctx.locale` | 已验证 | E3 浏览器 console + 截图 |

**M2 新增验证（DSH pin 不变，详见 [M2 验证报告](../reference/m2-verification-report.md)）**

| 原生接口 / 行为 | M2 判定 | 证据 |
| :--- | :--- | :--- |
| `DatabaseSync` 迁移 v1→v2、WAL + `BEGIN IMMEDIATE` 短事务、`PRAGMA application_id/quick_check` | 已验证 | E1 `tests/unit/sqlite.spec.ts`（10 用例） |
| Cordis `ctx.effect` 作为数据库关闭钩子；`ctx.baseUrl` 用于 profile scope | 已验证 | 服务装配、fail-closed 用例、E3 真实 Host |
| `tools/result` 安全边界提交 + `agent/created` 身份认领 + `subagents.startActivation` 回执 | 已验证 | E2 `tests/native/handoff.spec.ts`；M1 机制未变 |
| `approval/asked`/`approval/decided` 会话事件驱动 waiting-approval 相位 | 已验证 | E2 `tests/native/approval.spec.ts` |
| 跨进程 SQLite 恢复（同一文件、先后两个真实进程） | 已验证（进程级，不恢复 Native Agent） | `pnpm e2e:m2`，16/16 |
| 生产数据库不可用时 fail closed、非 Fusion 模式不受影响 | 已验证 | E1 `tests/unit/fail-closed.spec.ts`、E2 `tests/native/fail-closed.spec.ts` |
| out-of-tree 新增 Remote endpoint / forwarded 事件 | **不可用（上游限制）** | ADR-0006；M7 复用原生通道 |

### 12.3 可观测性与指标计量

Telemetry 需基于原生请求头与 Adapter Usage 区分角色（Lead / Sidekick）、任务/批次/`epoch`、模型路由以及原生辅助请求（标题生成、Compaction、重试），避免 hook 重复计数。所有日志默认脱敏，绝不写入敏感凭据；Provider 未返回缓存字段时记为 `N/A`（不填 `0`）。

---

## 13. 工程目录结构

> **落地状态（2026-11-28）**：`packages/{contracts,host,client,bundle}` 四包、pnpm workspace、构建/测试/打包/组合冒烟链已建立；`tsconfig.base.json`、`packages/bundle/tsdown.config.ts` 与根 `scripts/` 已落地。下面树中的 `domain/application/ports/infrastructure/tools/projections` 等业务目录尚未创建，属于 M1 及后续里程碑的目标结构。

```text
dsh-fusion-preset/                      # 项目根目录（packages/* workspace）
  package.json                        # workspace 脚本、engines 与包管理器约束
  pnpm-workspace.yaml
  pnpm-lock.yaml
  tsconfig.base.json
  docs/                               # 项目文档（本套文档所在目录）
  packages/
    contracts/                        # 纯 TypeScript 领域类型、ID、命令、事件与错误码
      src/{ids,model,commands,events,errors,projection,tool-contracts}.ts
    host/                             # Host 侧 Cordis 插件
      src/
        index.ts                      # 依赖装配入口（Composition Root）
        config.ts
        domain/{collaboration,lifecycle,execution,plan,handoff,evidence,context,approval,routing,fallback}/
        application/{coordinator,command-queue,effect-executor,recovery,policies}/
        ports/{native-agents,native-approval,store,events,clock}.ts
        infrastructure/
          persistence/{sqlite,migrations,repositories,artifacts}/
          dsh/{agents,tools,permissions,system-prompt,session-events,model-routing,projection,remote}/
          telemetry/
        tools/                        # collab_* 工具注册与响应映射
        projections/
    client/                           # DSH Client 侧 UI 模块（无 Node/SQLite 依赖）
      src/
        index.ts
        slots/
        components/{RoleViews,ApprovalPanel,CollaborationControls,ModelPairSettings}/
        hooks/
        locales/
    bundle/                           # 单一用户安装入口与 Cordis 配置
      package.json
      tsdown.config.ts
      cordis.patch.yml
      src/{index,compat,service,client/index}.ts
  tests/
    unit/                             # 领域状态转移、不变量与 Schema 单测
    storage/                          # SQLite 事务、迁移与故障注入测试
    native/                           # DSH testkit + 脚本化适配器测试
    host/                             # 真实 Host + wire mock 测试
    browser/                          # 真实 Web + Client 端到端测试
    security/                         # 跨域隔离、迟到请求、权限、恢复与注入负例
    fixtures/                         # 最小 Git 测试工作区与验收 Oracle
    benchmark/                        # 独立授权的真实模型基准测试套件
  scripts/{build,verify,run-native,run-host,run-browser,pack-smoke,collect-evidence,cleanup}/
  evidence/                           # 按 run-id 归档的不可变验证快照（不入默认 Git）
```

**M1 已落地的实际文件**（与上图规划并存，后续里程碑按此基线扩展）：

- `packages/contracts/src/index.ts`：Mode/角色/工具/证据/错误码等无依赖合同。
- `packages/host/src/`：`mode.ts`（preset 注册）、`presets.ts`（组合）、`roles.ts`（角色协议与 activation 段）、`tools.ts`（`collab_*` 定义）、`service.ts`（原生接线）、`coordinator.ts`（M1 内存域）、`evidence.ts`（PTC 证据配对）、`sqlite.ts`（私有库）、`compat/`（版本门禁）。
- `packages/client/src/index.ts`：浏览器模块骨架（locale 注册）。
- `packages/bundle/`：单发布包（`cordis.patch.yml` 插入 compat/service/mode/client 四行 + 六个 host 子路径）。
- `scripts/e2e/`：`m1-web.mjs`（真实 Web Host + 浏览器验证）、`cdp.mjs`、`drive.mjs`；`tests/native/` 为真实 testkit 装配。

---

## 14. 质量、安全与待验证技术风险汇总

> **M3 状态**：PASS WITH LIMITATIONS；前置修复、G3 矩阵与证据见 M3 验证报告。

1. **核心安全底线（Fail Closed）**：跨域隔离、真实审批、Stop Latch、过期 `epoch` 拦截、合法 Handoff 提交、续接数据非权限、`uncertain` 禁止盲目重放、角色视图不触发推理。以上条件必须通过真实 Host 正负例验证，任何未解决的阻塞项不得在发布时隐藏。
2. **启动实施前须优先验证的技术点（M1 已完成）**：
   - `M1-A`：Sidekick 独立审批的原生调用链 → **已验证**（`setApprovalPolicy` 恢复 `ask` + 原生 answerer/UI；浏览器跨会话聚合留待 M6/M7）。无需上游改动。
   - `M1-B`：整体 Stop 与原生中断信号接线 → **已验证**（cancel/interrupt + PTC 取消传播 + Stop latch；正式控件留待 M7）。
   - `M1-C`：首次激活预绑定与 System Prompt 注入时序 → **已验证**（预留 Session id + `agent/created` 注入；Continue/Fresh 隔离）。
   - `M1-D`：真实 client module、`node:sqlite` 打包与干净 profile 安装 → **已验证**（client 骨架 + 原生展示面；SQLite/打包通过；正式 UI 留待 M7）。
   - `M9`：独立授权后的真实模型自主行为、缓存效率与成本/耗时基准 → **未运行（未授权）**。
3. **M1 明确限制**（不得在发布说明中隐藏）：宿主嵌套沙箱环境使 PTC 只能在 `danger-full-access` 路径运行（沙箱强制路径需非嵌套环境重跑）；out-of-tree 客户端不能新增 Remote endpoint；真实模型（E4）未授权未运行；Windows/Linux 未验证。

---

## 15. M3 as-built：原生双 Agent 主链与运行时对照

> 本节记录 M3（2026-11-28）实际交付形态，用于衔接前文以 M0～M2 规划为主的合同描述。完整理由见 [ADR-0010](../decisions/ADR-0010-native-session-multi-activation-lifecycle.md)～[ADR-0013](../decisions/ADR-0013-schema-v3-and-single-writer-lock.md)，细节见 [M3 状态参考](../reference/m3-state-schema.md) 与 [M3 验证报告](../reference/m3-verification-report.md)。本节与 §5/§6/§7/§10 的早期草案冲突时，以本节与 ADR 为准；RDR/ADR-0001 的产品决策未改变。

### 15.1 身份与生命周期

- **Lead**：一个用户可见的 Fusion 根 Native Session 就是一个持久 Lead。`agent/created`（preset=`fusion`、无 parent）幂等认领；重载只核验身份，不创建第二个 Lead；子 Session/错误 preset 被拒绝。
- **UserTask**：`user/message`（`source.kind=user`）打开或维持任务；`fusion-handoff`/`fusion-decision` 不创建任务；`collab_task_complete`（Lead-only）是最小显式结束入口；简单任务不建 Batch/Sidekick。
- **Batch**：新委派 = 新 Batch + 新预留 Sidekick Session；一个 Batch 恒绑定一个 Sidekick Native Session；Completion 后 `awaiting-review`，accepted/abandoned/cancelled 后 RoleBinding `ended` 且不可恢复。
- **同批多 Activation**：escalate/return/rework 在同一 Sidekick Session 上创建新 ActivationIntent（strategy=`resume`）；新 Batch 恒新 Session。
- **状态机**：Batch/UserTask/RoleLifecycle/Handoff 的转移表位于 `packages/contracts/src/lifecycle.ts`；Actor/角色/Binding 由持久状态解析，模型参数中的 role/scope/epoch 不参与授权。

### 15.2 五类 Handoff 与安全边界

| kind | 发起 | 目标 | Batch 结果 |
| :--- | :--- | :--- | :--- |
| `delegate` | Lead | 新 Sidekick Session | 新 Batch，`delegating → active` |
| `return_to_batch` | Lead | 原 Sidekick Session | `awaiting-decision → active` |
| `rework` | Lead | 原 Sidekick Session | `awaiting-review → rework → active`；旧 continuation 失效 |
| `escalate` | Sidekick | Lead（报告） | `active → awaiting-decision` |
| `complete` | Sidekick | Lead（报告/continuation） | `active → awaiting-review` |

- 统一两阶段：工具内只写 prepared（owner=NULL）；外层 root `tools/result` 成功才在安全边界原子提交 owner/epoch/Effect；失败拒绝 Intent 且不切权。
- 同批恢复通过 `ctx.agents.resume({ resumeSessionId })` 恢复原 Session，再以 `followup` 投递 `fusion-decision` 消息；不复制、不伪造 Sidekick 历史。
- **无合法 Handoff 的异常结束**：记录 `activation.ended-without-handoff`、Batch 转 `awaiting-decision`、Binding 置 `retained`，不投递报告、不唤醒源模型；自动兜底属 M6。
- **路由**：单一权威是 `dsh-fusion-preset-service` 的 `routing.{lead,sidekick}`；Lead 生效路由写入会话/绑定快照；Sidekick 显式配置优先、否则继承 Lead；同批恢复复用快照；非法 provider/model/effort 在加载或激活时显式失败，不静默切换。

### 15.3 原生 Effect Dispatch 与取消

- `packages/host/src/application/effect-executor.ts` 定义唯一 Dispatch 合同：**prepare**（可等待、可取消）→ **finalize**（同步重读状态、核验 owner/epoch/Stop，并把 Effect 从 `intended` 写为 `sent`）→ **invoke**（同一同步块内发起原生调用）→ accepted/failed/uncertain 回执按域队列与代际核验。
- `ActivationHandleRegistry` 以 Activation 为键登记取消句柄；Stop 可取消仍在启动中的调用；旧 Activation 的迟到回执不能移除新 Activation 的句柄。
- **Stop**：同步 Latch，取消在途原生调用/审批/PTC 程序，冻结全部业务工具；迟到结算只补审计，不恢复执行资格、不投递报告、不创建替代 Sidekick。

### 15.4 持久化（Schema v3）

- `FUSION_SCHEMA_VERSION = 3`：删除 `activation_intents_native_unique`；新增 `activation_intents_session` 与部分唯一索引 `activation_intents_active_unique`（`prepared/starting/started`）；新增 `handoffs.strategy` 与 `effects.payload_text`。迁移单调、失败回滚、未知更高版本拒绝。
- “当前 Activation”按状态优先级（starting > prepared > started）+ 创建时间/id 确定性读取，禁止任意历史行。
- 单写者锁 v3 协议：临时文件 + fsync + 硬链接原子发布；不可解析记录拒绝接管并要求人工清理；陈旧锁通过 `.takeover` 单写者清理并复核 nonce；释放校验 pid+nonce。
- SQLite 仍是 Fusion 业务状态唯一权威，无内存 fallback；Native Session 日志仍是消息与原生事件权威。

### 15.5 验证层级与 Headless Host

- E1：单元测试覆盖迁移/事务/锁/Effect/Handle/多 Activation（见 M3 证据索引）。
- E2：Native Testkit 覆盖真实装配下的 Handoff/Stop/审批/路由/多 Batch 主链，但不能替代真实 Host。
- E3：真实 Web Host + 浏览器主链 52 项检查；真实 **Host 无 UI 驱动**（Web profile 组合 + 公共 `ctx.sessionController`）主链 33 项检查。`dsh headless` 应用显式拒绝 preset 会话（`assertAdoptable`），因此在不修改上游的前提下不能直接承载 Fusion；该限制记录于验证报告。
- E2P：真实独立进程的跨进程恢复（M2 回归 19/19）与单写者锁（12/12）。

### 15.6 与早期正文的差异清单（实现合同以 M3 为准）

- §5.1 的合同草案需按 `packages/contracts/src/{handoff,lifecycle,routing}.ts` 与 M3 Schema 参考理解；五类 Handoff、Activation 多实例、独立路由为 M3 新增。
- §6.1 Batch 状态集合以 `lifecycle.ts` 为准（不再只有 M1 的最小集合）。
- §7.2 `delegate` 不再接受任意 continuation 正文：改为 `strategy: fresh/continue` + 合法 `continuationRef`；Completion 只投递显式 Handoff message（关闭输出仅以明确标注的不可信输出现示），Host 不再伪造完成。
- §10.1 `collab_handoff` 按角色暴露 kind 集；新增 Lead-only `collab_batch_accept/abandon`、`collab_task_complete`；`collab_communicate` 保留。
- 模式行只注册 preset；路由权威在 service 行，旧 `sidekick` 配置会被显式拒绝（不静默忽略）。

### 15.7 M4 前置

M4 可直接复用 M3 的 Handoff/Activation/Effect 状态机、Schema v3、Handle Registry、路由快照与真实 Host/E3 验证脚本；需新增 Continuation 完整解析/失效回退/Lead delta 注入、通信池检索与预算、Plan/Batch 工作流、双角色 Compaction 证据保留，以及真实模型（E4/M9）评估。产品决策、版本号与发布节奏不在 M3 收尾阶段改变。

M4 已于 2026-11-29 完成，实际形态见 §16。

---

## 16. M4 as-built：通信池、工具证据、续接与激活上下文

> 本节记录 M4（2026-11-29，G4 = PASS WITH LIMITATIONS）实际交付形态；§15.7 列出的 M4 前置项已落地。完整理由见 [ADR-0014](../decisions/ADR-0014-communication-pool-search-and-permanent-scope.md)～[ADR-0019](../decisions/ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md)，逐列 Schema 与引用/预算合同见 [M4 状态参考](../reference/m4-state-schema.md)，验证层级与限制见 [M4 验证报告](../reference/m4-verification-report.md) 与 [M4 证据索引](../reference/m4-evidence-index.md)。本节与 §5/§8/§10 的早期草案冲突时，以本节与 ADR 为准；RDR/ADR-0001 的产品决策未改变。

### 16.1 作用域引用、单一预算与 Artifact（ADR-0016）

- **引用格式与授权顺序**：模型可见引用统一为 `<12 位小写十六进制 scopeTag>~<rawId>`，`scopeTag` 由 Lead Session id 的纯 JS FNV-1a-64 摘要前 12 位派生（`packages/contracts/src/references.ts`，不依赖 Node）；`rawId` 保留 `comm_`/`ev_`/`cont_`/`rep_` 记录族前缀。解析顺序固定为「解析 → 记录族校验 → 作用域标签比对 → 同域读取」（`packages/host/src/domain/references.ts`）：外域标签在任何读取前返回 `NOT_AUTHORIZED`，错误码与载荷不随外域是否存在而变化；M1～M3 无标签旧引用只在同域读取命中时被接受，未命中视为作用域不可证明并保守拒绝，绝不自动回退 `fresh`。
- **单一预算来源**：`packages/contracts/src/budget.ts` 的 `FUSION_BUDGET` 是宿主与工具共享的唯一来源：Search 默认 20 条/上限 100 条、单次查询响应 64 KiB、单条 Communication 16 KiB、单条 Continuation 32 KiB、单次 Handoff 选定材料合计 128 KiB、单次 Query 引用上限 64。所有字节按 `utf8ByteLength` 的真实 UTF-8 长度计算；超限返回 `EVIDENCE_BUDGET_EXCEEDED` 与可执行建议，不静默截断后标记 `full`（证据保留副本的显式截断是唯一例外，且必须标记 `truncated`）。
- **Artifact 大对象**：`packages/host/src/infrastructure/artifacts/` 提供内容寻址存储，对象位于私有根目录的 `sha256/<前两位>/<hash>`；先写 0600 临时文件并 fsync，再以排他硬链接发布，目标已存在时只校验不覆盖；读取每次复核 SHA-256，缺失/损坏以 `missing`/`corrupt` 显式返回。孤儿回收只在调用方给出完整引用集与最小年龄时执行；内容地址不是访问授权，Artifact 查找必须在域事务内完成，`artifacts` 表以 `lead_session_id` 为作用域（ADR-0016；Schema 见 [M4 状态参考](../reference/m4-state-schema.md) §2.5 与 §3）。

### 16.2 Communication Pool 检索（ADR-0014）

- **工具面**：`collab_search_communications`（`query`/`batchId`/`userTaskId`/`sourceRole`/`cursor`/`limit` → 有界摘要页与 `nextCursor`）与 `collab_query_communications`（`refs` → 同域完整记录）对 Lead 与 Sidekick 都可见；`query` 对保留内容与标签做不区分大小写的子串匹配，检索使用参数化 SQL 与确定性排序，不引入向量/embedding。
- **分页与幂等**：分页是 keyset（域内 `seq` 升序），游标编码作用域标签、规范化过滤条件指纹（SHA-256 前 16 位）与排序语义并附自校验摘要（`packages/host/src/domain/cursor.ts`）；篡改/损坏游标 `INVALID_ARGUMENT`，外域游标 `NOT_AUTHORIZED`，同一域但条件不同的游标 `INVALID_ARGUMENT`，绝不静默从第一页重来。写入允许语义重复，同一真实原生调用重复投递返回既有引用与 `seq`，同操作键不同内容返回 `CONFLICT`。
- **作用域与唤醒**：所有查询谓词以 `lead_session_id` 起始，物理上共用 SQLite 文件也不构成共享池；检索不唤醒对方、不自动注入上下文，未选记录仍可随时查询。v4 为 `communications` 增加 `content_bytes`/`integrity`/`scope_tag` 与批次/角色检索索引（[M4 状态参考](../reference/m4-state-schema.md) §2.1）。

### 16.3 Tool Evidence Index（ADR-0015）

- **唯一权威**：Schema v4 新建 `tool_evidence` 表，作为原始原生工具证据的唯一权威；M1 的 `ptc_tool_calls` 保留为历史表，不再写入、不参与查询回填。索引来源是真实 Session 事件：外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`（`packages/host/src/evidence/occurrence.ts` 只做纯事件归一化，不读取 `run_code` 返回值）。
- **发生身份**：一条证据由 `(leadSessionId, nativeSessionId, nativeCallId, occurrenceSeq)` 确定，`occurrenceSeq` 是该调用首次被观察到的事件序号，`evidenceId = ev_ + sha256(四元组) 前 32 位十六进制`；不以全局 `callId` 或 `rootCallId` 单独配对，跨 Session/跨域复用同一 call id 不会碰撞。调用与结果各自保存 `callEventSeq`/`resultEventSeq`，两者不相等也不互相替代。
- **重启、重复与乱序**：首次观察决定身份；正常顺序下 call 事件先写 `pending`，result 事件在 `result_event_seq IS NULL` 条件下一次性结算；重复 call 命中唯一键并保留既有行，重复或迟到 result 不重写已记录结果；结果先于调用到达时由 result 事件以自身事件序号建行，随后到达的 call 事件不会把已结算行降级为 `pending`。归属在调用时确定，迟到结果沿用原归属；无法恢复历史归属时 `originKnown = false` 且不对任何任务/批次可见。
- **状态与完整性两轴**：业务结果 `result_status` ∈ `pending/success/failure/cancelled/unknown`，内容完整性 `completeness` ∈ `full/truncated/pruned/preview/unavailable`；`pending`/`cancelled` 都不是成功，成功调用的原文也可能因预算截断或原生剪枝而不可用，未完成调用不得作为验收通过证据。
- **控制类排除与查询面**：以 `collab_` 开头的控制工具归类为 `control`，不进入工作证据索引（其行为由 Audit/Handoff/Effect/Communication 自身记录追溯）；`collab_search_tool_calls` 按 `query`/`toolName`/`status`/`batchId`/`sourceRole` 分页，`collab_query_tool_calls` 按引用整批授权后返回参数、结果或原生可取得表示、错误文本、调用/结果事件序、root/parent/sub 关联、状态、完整性、内容哈希与归属（[M4 状态参考](../reference/m4-state-schema.md) §2.2）。

### 16.4 Continuation 联合提交与版本生命周期（ADR-0017）

- **提交形状**：模型侧为 `continuation`（提示词字符串）+ `continuationEvidenceRefs`（证据引用数组），仅随 Sidekick 的 `complete` 交接出现；契约 `ContinuationSubmission = { prompt, evidenceRefs? }`。
- **两阶段发布**：第一阶段写 prepared Handoff + `candidate` Continuation + 覆盖全部业务字段的 payload hash（同时逐条校验证据引用属于本域）；第二阶段只在原生安全边界（外层 root `tools/result` 提交）的同一事务内把 candidate 发布为 `valid`。源程序失败、Handoff 被拒绝或事务失败时 candidate 保持未发布、永不可消费，不存在只发布 Continuation 而 Handoff 未成立的中间状态。
- **版本与失效**：每 Batch 版本由当前最大值加一，正文与元数据一经写入不再原地修改；状态机为 `candidate → valid → superseded | expired | revoked`（另允许 `candidate → revoked`），每次变更记录 `state_reason` 与 `superseded_by`。同批 rework 使旧版 `superseded` 并在返工完成后生成新版本；批次废弃或整体 Stop 撤销；过期默认不发生（`expiresAt = null`），可由部署配置可信 TTL。
- **Lead 只收引用**：报告文本只包含 `continuationRef` 与版本元数据并说明正文未包含；正文由 `collab_query_continuation` 按作用域引用读取；`revoked` 一律 `NOT_AUTHORIZED`，不因查询而重新可读。Schema 见 [M4 状态参考](../reference/m4-state-schema.md) §2.3。

### 16.5 Fresh/Continue 解析矩阵（ADR-0017）

- **解析入口**：`packages/host/src/domain/continuation.ts` 的 `resolveContinuationStrategy` 依次判定「`fresh` 不得携带引用」「`continue` 必须携带引用」「引用先授权」「同域读取」；外域/撤销/不可证明引用 `NOT_AUTHORIZED`，`candidate` 返回 `CONTINUATION_PENDING`（pending 不是缺失），可证明的同域缺失、`superseded`、`expired`（或可信时间超过 `expiresAt`）回退 `fresh` 并记录 `missing`/`superseded`/`expired`，正文不可用按 `missing`，其余非 `valid` 状态按 `invalid`。
- **持久化与失败语义**：请求策略、生效策略与回退原因写入 Handoff 的 `requested_strategy`/`effective_strategy`/`fallback_reason` 与激活上下文快照；解析与读取发生在委派事务内，数据库读取/事务失败中止整个委派（不切换 owner、不注入部分材料），严禁静默回退 `fresh`。完整矩阵见 §8.2；引用与预算 Schema 见 [M4 状态参考](../reference/m4-state-schema.md) §3 与 §4。

### 16.6 Lead Repair Supplement（ADR-0018）

- **入口与幂等**：修复补充复用 `collab_batch_accept` 的最小扩展：`repairFacts`、`repairEvidenceRefs`、`repairBaseContinuationRef`（模型面扁平参数，内部组装为 `RepairSupplementSubmission`）；仅受信 Lead 可提交，与验收写入同一事务，不新增工具、不发消息、不唤醒前任。operation key 由 Lead 域、Lead 来源 Session、作为 rootCallId 的 batchId 与 facts 哈希派生，`(lead_session_id, operation_key)` 唯一，重复提交返回既有记录。
- **版本绑定与装配**：可选的 `baseContinuationRef` 先按作用域引用授权并读取；不存在的返回 `EVIDENCE_UNAVAILABLE`，`candidate`/`revoked` 返回 `NOT_AUTHORIZED`，只有已发布材料可作为基准。记录同时保存 `baseContinuationId` 与 `baseContinuationVersion`，revision 在 Batch 内单调递增；`continue` 装配顺序固定为 Continuation 在前、该基准下的修复补充按 revision 升序在后（最新修复最后阅读），`fresh` 不加载任何材料。未提供基准的修复仍被记录，但不参与装配。
- **预算与权限**：修复 `facts` 非空且受 32 KiB UTF-8 约束，材料总量受 128 KiB Handoff 预算约束，超限 `EVIDENCE_BUDGET_EXCEEDED`；修复补充只是参考数据，不改变工具可见性、路由、所有权或审批策略。Schema 见 [M4 状态参考](../reference/m4-state-schema.md) §2.3。

### 16.7 Activation Context Snapshot（ADR-0018）

- **快照内容**：`activation_contexts` 行随委派事务冻结，记录 `requestedStrategy`、`effectiveStrategy`、`fallbackReason`、`continuationId`/`continuationVersion`、`repairIds`（升序）、覆盖完整装配材料的内容哈希、预算明细（Continuation 字节、修复字节、合计）与创建时间；每个 Activation 至多一份，Handoff 通过 `context_snapshot_id`/`selected_repair_ids_json`、ActivationIntent 通过 `context_snapshot_id` 引用它。
- **确定性装配**：`packages/host/src/application/context-assembly.ts` 的 `assembleActivationContext` 是纯函数，只依赖持久记录、预算、快照标识与可信时钟；段标识与顺序固定（`fusion:continuation-material`、按 revision 区分的修复段），内容哈希覆盖每个段的标识与文本，同一快照必然渲染同一文本。
- **TOCTOU 关闭**：激活启动前从持久记录重建材料并重新计算内容哈希，与快照不一致时拒绝启动（`CONTINUATION_PENDING`），绝不注入与快照不同的内容；恢复路径执行同一校验。System Prompt 侧以原生 `ctx.systemPrompt.section` 注入 `fusion:activation-context` 段（`order` 9010，位于 `order` 9000 的角色协议之后），两段均标记为不可信参考数据；同批 resume 不重建初始化材料，`fresh` 不注入任何旧材料。Schema 见 [M4 状态参考](../reference/m4-state-schema.md) §2.4。

### 16.8 原生 Compaction（M4-F，无独立 ADR）

- **更正早期表述**：M1～M3 的组合中没有任何 Compaction 插件，仓库当时不存在双角色压缩正例；§12.2 的早期表述「双角色压缩已有正例」不正确，已按本节更正，历史验证报告不改写。
- **M4 实际状态**：M4 在工作区根 `devDependencies` 增加 `@deepseek-ai/dsh-compaction`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/dsh-token-meter`（pin 仍为 `0.2.2-rc.5`，`compat:check` 不变；不新增 bundle peer、不改变 allowlist）。E2 testkit 组合真实挂载 `TokenMeter` + `BasicCompactionEngine`，在角色空闲后调用 `ctx.compaction.compactNow(agent, signal)`：Lead 与 Sidekick 各自产生真实 `compaction/start`/`compaction/end`，Session 身份保持不变，压缩前写入的通信与持久化工具证据在压缩后仍可检索；辅助摘要请求独立计数，不与协作请求混淆。
- **边界**：Compaction 组合只在测试装配中验证，生产 profile 不挂载该插件；真实 Web Host 的合法触发路径未取得证据，记录为环境限制。设计见 [M4 计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) §4.13，证据见 [M4 证据索引](../reference/m4-evidence-index.md)。

### 16.9 四项 M3 遗留修复（ADR-0019）

- **PF-01 真正的 Uncertain 持久化**：新增 `activationUncertain`/`reportDeliveryUncertain` 领域入口与事务：Effect `sent → uncertain`、Activation `starting/started → uncertain`、激活路径 Handoff `prepared`/`committed → uncertain`、投递路径 Handoff `committed`/`delivered → uncertain`，域进入 `phase = uncertain`、`owner = null`、`epoch + 1`、`reasonCode = native-effect-uncertain`；**从不恢复旧 Owner、从不重放、从不投递**。已持久化 Stop 的域只补审计并标记 `suppressed: stop-latch`。`dispatchNativeEffect` 增加 `EffectPublication.markPublished()`：发布之前的 reject 才是已知失败（`failed`），发布之后或回执无法落库一律 `uncertain`；数据库无法记录不确定性时把域加入进程内冻结集合并 fail closed，重启后以持久状态重建。
- **PF-02 Resume 的 Stop 窗口**：`resumeActivation` 重排为「所有可等待操作（`resume`、`restoreApprovalPolicy`、abort 检查）→ 同步最终核验 → 同一同步块投递」；最终核验在同步事务中重读 Scope/Activation 状态与 `epoch`/Owner/Handoff/Stop，全部通过才投递 `followup`。失效时安全释放已恢复 Agent（flush + dispose）、不投递、不恢复 Owner，以 `KnownEffectFailure` 结算并如实记录副作用。
- **PF-03 迟到 Activation 句柄**：`register()` 返回的 `bind()` 在登记项已释放时立即执行 disposer 且只执行一次；正常路径仍由 `release`/`cancel` 释放；`currentBySession` 只指向该 Session 最新 Activation，旧 Activation 的迟到结算不影响新 Activation；`dispose` 的异步失败写入 registry `diagnostics`，不得静默宣称已释放。
- **PF-04 保守接管锁（M4 历史实现）**：陈旧主锁与陈旧 takeover 一律保守处理，归属不可确认（空文件、半写、非法 JSON、无效 pid）报告 `locked` 并给出人工清理说明；takeover 标记以「临时文件 + fsync + 排他硬链接」发布，任意时刻至多一个 writer 发布成功。**M5 的 PF-05 已替代该锁合同**：已存在的 takeover 标记不再被自动 reap/接管，只有成功发布当前标记的进程可清理陈旧主锁，并在删除前复核 pid+nonce；详见 §17 与 ADR-0025。锁与 Effect 语义的 Schema 沿革见 [M4 状态参考](../reference/m4-state-schema.md) §5。

### 16.10 Schema v4、验证与限制

- **Schema**：`FUSION_SCHEMA_VERSION = 4`，v1→v4 单调迁移只新增列/表并回填派生值（字节长度、策略字段），不重写历史业务语义；迁移、字段与引用/预算合同以 [M4 状态参考](../reference/m4-state-schema.md) 为唯一权威，v2/v3 历史见 [M2 状态参考](../reference/m2-state-schema.md)/[M3 状态参考](../reference/m3-state-schema.md)。
- **验证层级**：E1 单元/真实 SQLite（Schema v4 迁移、作用域引用与游标、UTF-8 预算、证据发生身份、Artifact、PF-01～04 回归）；E2 原生 testkit（`tests/native/m4-chain.spec.ts`、`tests/native/m4-compaction.spec.ts`，以及既有 PTC/Handoff/Stop 回归）；E3 真实 Web Host 与无 UI Host 主链（`pnpm e2e:m4`、`pnpm e2e:m4:headless`）；E2P 跨进程恢复与锁回归。判定为 PASS WITH LIMITATIONS（G4），细节与断言见 [M4 验证报告](../reference/m4-verification-report.md)/[M4 证据索引](../reference/m4-evidence-index.md)。
- **已知限制（不得隐藏）**：E4 真实 Provider 未授权未运行，模型自主选取通信/证据的质量、缓存收益与成本未验证；rc.5 未装配 `ctx.sessionQuery` 具体实现，原生历史无法全量枚举/回填，重启只恢复已持久化证据；证据查询路径尚未把超大载荷自动外置到 Artifact，超限仍以 `EVIDENCE_BUDGET_EXCEEDED` 拒绝；`dsh headless` 应用显式拒绝 preset 会话，无 UI 证据使用真实 Web-profile Host 组合；宿主嵌套沙箱使 PTC 只能在隔离临时环境的 `danger-full-access` 下验证；Windows/Linux/SSH/WSL/multi-root 未验证；M5 已完成（G5，见 §17），M6～M9 未开始。

## 17. M5 as-built：Global Plan、批次与整体验收

> M5 把 §5.1 的 GlobalPlan/PlanTask/Batch/Acceptance 候选合同、§7.1 的规划与验收流程、§10.1 的工具合同落为实际实现。本节是实现合同；与早期正文的差异以实现为准。

### 17.1 Global Plan 与 Criteria（ADR-0020）

- 一个 UserTask 最多一份插件自有 Plan（`plans` 唯一键 `(lead_session_id, user_task_id)`）。Plan 属于 Lead Session 与 UserTask，不同 UserTask / 不同 Lead Session 永久隔离。
- `collab_plan_set` 仅 Lead 可调用：创建从 revision 1 开始，修订必须提供当前 `expectedRevision` 与非空 `reason`；陈旧版本返回 `STALE_REVISION`。每次成功写入同时落 `plan_revisions` 不可变快照（目标/约束/Criteria/任务定义），并记录真实原生操作 Key 与完整 Payload Hash 作为幂等依据。
- Task 身份在 Plan 内稳定（`plan_tasks` 主键含 `plan_id`），依赖必须存在、无自依赖、无环；已 accepted 任务内容冻结，cancelled 任务不可复活，修订遗漏的未终止任务转为 `superseded`。
- Criteria 是版本化业务条件 `{criterionId, description, required, evidenceRequired, verificationHint?}`，同集合内 ID 唯一、描述非空；不存在可执行 DSL。可选（`evidenceRequired=false`）条件要求说明性核验。
- Task 进度不改变 `planRevision`；Plan 内容版本、Task 内容版本、Batch 内容版本、`epoch` 与 `seq` 互不混用。

### 17.2 Batch 定义与不可变委派快照（ADR-0021）

- `collab_batch_define` 仅 Lead 可调用，把当前 Plan 修订中的若干 Task 组织成一个 Batch，写入 `batch_revisions` 快照与 `batch_tasks` 关系；它不启动任何原生 Agent。
- 定义校验：Plan 修订为当前版本、Task 属于该 Plan、未终止且不在其他开放 Batch、非 Lead 分工、依赖存在且未终止、至少一条退出 Criterion。
- `collab_handoff({kind:'delegate'})` 引用已定义 Batch：校验归属当前 UserTask、尚无 Sidekick、状态 `planned`、快照任务仍有效；首次委派把批次 move 到 `delegating`，安全边界后 `active` 并把被分配任务置为 `running`。
- 无 Plan 的轻量路径仅当当前 UserTask 没有 Plan 时可用：生成 `definitionKind='minimal'` 的 Batch 与一条合成 `exit` Criterion（`evidenceRequired=false`）；存在 Plan 时委派必须引用正式 Batch。
- 批次可以由 `collab_batch_define` 合法修订（仅 `planned` 状态，新 `batchRevision` 与新快照）；后续 Plan 修订不改变已冻结快照。轻量与正式快照都只读快照渲染，不读可变 Plan 当前内容。
- 首次委派把快照渲染为确定性 Batch Brief 写入真实原生启动消息（目标、约束、任务、依赖、退出标准），后续不重复注入整个 Plan。

### 17.3 Task Progress 与局部规划（ADR-0022）

- `collab_task_progress` 对两种角色可见，状态限定 `pending/running/implemented/blocked`；`accepted` 只由正式验收事务产生，`cancelled/superseded` 只由计划修订产生。
- Sidekick 只能更新自己开放 Batch 内的 Task；资源（Lead Session、epoch、Batch 归属）由宿主解析，模型不能伪造。
- 状态转换见 `PLAN_TASK_TRANSITIONS`；`implemented → running` 是合法返工路径；终态不可被普通命令复活。
- 幂等来自真实原生调用发生身份 + 完整 Payload Hash；过期 Epoch、错误 Actor、非本批任务、过期 `expectedBatchRevision` 一律拒绝且不写入。
- 进度更新是被动业务状态：不唤醒 Lead、不触发 Handoff、不改变 owner/epoch、不重写委派快照。局部执行顺序与辅助工作由 Sidekick 自主决定，不需要逐项持久化；改变全局目标或验收标准必须由 Lead 决策。

### 17.4 正式 Batch Acceptance 与证据资格（ADR-0023）

- `collab_batch_accept` 是唯一正式批次验收入口：Lead-only，要求 `expectedBatchRevision`、`verdict` 与快照每条 Criterion 的唯一结果。
- Runtime 机械校验：Criterion 全覆盖、无重复/未知 ID、required 不得 not-applicable、需要证据的通过必须携带原始证据、非证据条件必须给出说明、仍被未满足 required 条件阻塞时拒绝通过。
- 证据资格：同域 `work` 类原始工具证据；通过要求 `success` 且未被 pruned/unavailable；pending/cancelled/unknown 不能支撑通过；工具调用成功不等于测试通过，内容判断由 Lead 完成。
- 归因与复验：证据必须属于本 Batch、本 UserTask，或由本 Lead 在该 UserTask 开始后产生；另一 UserTask/更早任务的成功工具记录不是本次验收证据。若该 Batch 已有失败结论，新的通过必须引用至少一条在最近失败之后产生的原始证据——失败前的旧成功证据不能证明复验。Global Acceptance 对同一 UserTask 的历史失败结论执行同样的复验规则。
- 失败结论是正常持久化结果：保存 `acceptances` 行（verdict=fail），Batch 保持 `awaiting-review`，Sidekick 保留可恢复身份，不激活任何 Agent。
- 通过时同一短事务提交：Acceptance、Task `accepted`、依赖校验、Batch 终态、Sidekick 逻辑身份终止、Repair Supplement（可空）、Plan 状态推进、Audit 与幂等结果。结论绑定当时的 Plan/Batch Revision。
- 没有 Criteria 的旧 Batch 不能被正式验收通过；`legacy` Acceptance 不被当作正式证据。

### 17.5 Lead 自修复、同批返工、Global Acceptance 与交付（ADR-0024）

- Lead 自修复路径：持久化诚实的失败结论 → 用普通原生工具修复 → 只复验受影响 Criteria → 通过验收并在同一事务记录 Lead Repair Supplement。Repair Supplement 必须绑定本批次当前 `valid` Continuation 版本（同一 UserTask、同一 Sidekick）；无 Continuation 时允许记录不参与续接装配的修复事实；幂等来自真实调用身份 + 完整修复 Payload。
- 同 Batch Rework 使用 `collab_handoff({kind:'rework'})`：原 Sidekick Session 不变、新 Activation、新 `epoch`、原批次继续；返工完成产生新版 Continuation，旧版转 `superseded`；只有 Lead 重新验收通过后才终止原 Sidekick 逻辑身份。
- `collab_global_accept` 是独立的整体验收：要求当前 `planRevision`、无开放 Batch、全部 Plan Task 终止、全局 Criteria 全部有真实集成证据；局部 Batch 通过不会自动产生全局通过。失败结论持久化并保持任务未完成。
- `collab_task_complete` 收敛为合法结束动作：有 Plan 的 UserTask 只有在 Global Acceptance 通过后才可结束；无 Plan 的简单任务保留轻量结束能力，但仍要求没有活动 Batch。
- 最终交付由 Lead 基于真实证据自行组织；不引入第三个 Summary/Reviewer Agent。Task Progress、通信写入、证据查询、Plan Get 均不产生额外模型请求。

### 17.6 Schema v5、只读投影与验证

- Schema v5 见 [M5 状态参考](../reference/m5-state-schema.md)：新增 `plan_revisions`、`batch_revisions`、`batch_tasks`、`task_progress`，扩展 `plans`/`plan_tasks`/`batches`/`acceptances`/`repair_supplements`；`plan_tasks` 在同一迁移内重建以把 `plan_id` 纳入主键，历史行原样保留。
- 只读投影 `FusionModeView.plan` 提供 UserTask、Plan、Task、Batch、Acceptance 摘要；它是权威状态的派生视图，不提供任何用户编辑 Plan 或绕过 Coordinator 的写入入口，刷新不触发 Agent。
- 验证：M5 E1 领域/真实 SQLite 测试、E2 `tests/native/m5-chain.spec.ts`（真实 testkit + 真实 Git 工作区 + 独立 oracle）、E3 `pnpm e2e:m5:headless` 与 `pnpm e2e:m5`（真实 Host，54/54 与 65/65），以及 M1～M4 回归；详见 [M5 验证报告](../reference/m5-verification-report.md) 与 [M5 证据索引](../reference/m5-evidence-index.md)。

### 17.7 与早期正文的差异清单

- §5.1 的 `criteria: readonly unknown[]` 占位被 `CriterionRecord` / `CriterionResultRecord` 替换；`AcceptanceRecord` 增加 `kind/planId/planRevision/batchRevision/operationKey/payloadHash/note/summary`。
- §6.1 状态机的 Batch/Plan 实际转移以 `packages/contracts/src/lifecycle.ts` 与 §17 为准。
- §10.1 的工具状态与输入合同以本节与实现为准；`collab_interrupt` 等 M6 工具仍未注册。
- §12.1 的 Runtime 兜底（停滞检测、Ping-Pong 防护、Forced Handoff）仍属 M6，M5 不实现。


## 18. M6 as-built：用户控制、独立审批与确定性 Runtime 兜底

> 本节记录 M6（2026-11-29，G6 = PASS WITH LIMITATIONS）的实际交付形态。产品决策见 [ADR-0026](../decisions/ADR-0026-user-control-seam-and-approval-holding.md)～[ADR-0031](../decisions/ADR-0031-runtime-fallback-and-recovery-wiring.md)，状态合同见 [M6 状态参考](../reference/m6-state-schema.md)，验证见 [M6 验证报告](../reference/m6-verification-report.md)。

### 18.1 真实 Web 用户控制接缝

- 控制通道复用 rc.5 公开的原生命令注册表：Host 注册 `/fusion`（`status|stop|pause|resume|approve <id>|deny <id>|recover <caseId>`），客户端用既有 `ctx.remote.commands.execute` 提交；命令以 `command/run {source:{kind:'user'}}` 审计、不进入模型上下文、不产生模型请求。
- 信任来自 Host 解析的 `Agent`（`preset=fusion`、无 parent、已是本域 Lead 绑定），客户端 `sessionId` 仅定位；不新增 Remote endpoint / forwarded 事件 / HTTP 路由 / RPC 前缀。
- Sidekick 审批由 Host 在原生 `approval/request` waterfall 上 `prepend` 持有（`approvalBridge:'hold'`），写入正式关联记录；用户以 `/fusion approve|deny <approvalId> <observationToken>` 决议，Host 校验观察 token 后在安全边界调用原生 settle。原生 ApprovalService/Sandbox 仍是唯一执行权威。

### 18.2 Stop / Pause / Steering 与收敛

- `withdrawGenerationTx` 是三种控制动作共用的代际撤回：拒绝未提交 Handoff、取消 prepared/starting Activation、started→`uncertain`、intended Effect→failed、sent Effect→uncertain；Stop 另终止 UserTask/Batch/Sidekick 身份并撤销 Continuation，Pause/Steering 只把开放 Batch 置 `interrupted`、Sidekick 绑定置 `retained`。
- `CollaborationRecord.convergence`（`idle|cancel-requested|settled|uncertain`）与相位分离：相位表达控制动作已生效，收敛只在真实 Activation 结束事件计数为零时置 `settled`，否则保持请求中或显式 `uncertain`；不使用固定 sleep 证明安全。
- Steering 属于同一 UserTask：单调 ordinal、epoch 递增、相位 `interrupting`、owner 交回 Lead；收敛后回 `lead-active`。中断期间 Lead 可执行业务工具但禁止新 Handoff；Batch 为 `interrupted` 时允许 `return_to_batch`/`rework` 恢复原 Sidekick Session（新 Activation/Epoch，Session 与 Batch ID 不变）。
- Pause 是可逆 Latch（`/fusion resume` 复位）；Stop 永久 Latch，Pause/Resume/Recovery 一律拒绝。

### 18.3 独立审批与可信决议

- `approvals` 行记录 approval ID、native request 身份、source Session/Role、Activation、Batch/UserTask、Epoch、Operation Fingerprint、工具名、状态时间与决议 Command ID；数据库状态不是授权令牌。
- 决议两阶段：`beginApprovalDecision` 校验域/角色/Approval 状态/用户所见的 State 与 Epoch/未冻结并经 Journal 后置 `resolving`；原生 settle 在事务外；`finishApprovalDecision` 依据原生结果写 `allowed`/`denied`。错域、旧代际、已决、同 Command 不同 Payload 均拒绝。
- 审批策略保护：只为本 delegation 新建的 Sidekick、且该 Session 最新 `approval/policy` 事件证明 `never` 来源为 `delegation` 时恢复 `ask`；用户后续限制不会被旧 delegation 事件覆盖，Resume 路径不重写策略；ApprovalService 缺失、来源不可证明或恢复失败时域记录 `approvalChannel=unavailable` 并在 `/fusion status` 显式报告，不假设审批可用。

### 18.4 确定性 Runtime 兜底（M6-F）

- 模块 `packages/host/src/fallback/`：`ScopedFailureDetector`（工具名 + 规范化参数指纹 + 稳定错误签名 + Batch/Activation，作用域隔离、有界窗口、每 scope 只提醒一次）、`HandoffOscillationDetector`（escalate→return 同一阻塞指纹计为一次 cycle）、`classifyFault`（用户控制/审批等待优先，网络/限流/预算/Compaction 与无解释异常结束分流，用户控制与审批等待永不当作认知停滞）、`buildForcedHandoffText`（只含客观触发事实与检索入口）。
- 提醒机制：仅在**下一次正常原生请求**中以 scoped `systemPrompt` section 注入一次（provider 读取后清空），不创建模型请求、不改固定前缀、不重复注入。
- Forced Handoff：仅在 Sidekick 异常结束且无合法 Handoff、且分类为 `abnormal-end` 时自动发生；在异常结束事务内写 `kind='forced'` Handoff + 交付 Effect + Intervention，随后由既有报告投递唤醒 Lead。报告只含触发类型、原生结束原因、错误签名、Batch/Activation 身份与证据检索入口；不伪造 Completion、不产生 Continuation、不自动验收、不唤醒源 Sidekick。
- Ping-Pong 防护：`observe → nudge → suspend`；同一阻塞反复 cycle 时先提醒 Lead，超过阈值后以显式 Pause 暂停协作域并记录 `suspend` 干预，不无限唤醒。
- 阈值全部为服务行 `fallback` 配置（默认保守值），真实模型校准仍属 M9/OQ-025；默认 `nudgeEnabled=true`。

### 18.5 保守恢复（M6-E）

- 启动恢复在既有 `recovery.ts` 之上补齐 `convergence`：uncertain 域显式 `uncertain`，已请求取消且成功收敛的域置 `settled`；Service 在恢复后为每个 uncertain 域打开 Recovery Case（客观摘要、无自动恢复）。
- 用户确认走可信控制路径（`/fusion recover <caseId>`）：精确 StateVersion、Stop 优先、不重放旧 Effect、不把未知改写为 confirmed；确认后域回到合法 Lead 代际。原生 Session 历史不自动回放；rc.5 的 `ctx.sessionQuery` 已在 base profile 可用，接入其存在性核验属后续工作。
- E2 证据：`tests/native/m6-recovery.spec.ts`（sent-without-receipt 崩溃态 → 新进程冻结、开 Case、零模型请求、确认后不回放）。

### 18.6 Schema v6 与验证

- Schema v6 详见 [M6 状态参考](../reference/m6-state-schema.md)：`collaborations` +4 列、`approvals` +7 列、新增 `control_commands`/`steering_records`/`recovery_cases`/`runtime_interventions`。
- 验证：E1/E2 覆盖控制、审批、恢复、Runtime fallback、PF-07/PF-08；M6-Final 新增审批策略来源负例与非 Fusion 原生审批对照；E2P 锁与真实 SIGKILL 崩溃恢复通过；真实 Web 覆盖 allow/deny/Stop/Steering/Pause/Stop-active/Restart/Abandon，macOS 非嵌套 Sandbox 46/46。M6-Final `verify:all` exit 0（37 测试文件，252 passed / 1 skipped），新鲜 allow/deny/restart 为 36/36、38/38、39/39。
- **保留限制**：正式审批/恢复 UI 属 M7，Windows/Linux/SSH/WSL Sandbox 覆盖属 M8，真实模型阈值校准属 M9/OQ-025。

### 18.7 与早期正文的差异清单

- §6.1 的 `paused`/`interrupting` 现由 `convergence` 细分；`Stopping → Uncertain` 的具体判定以 §18.2 与 ADR-0027 为准。
- §10.1 的 `collab_interrupt` 仍未注册：M6 的中断由可信用户控制（Steering/Stop 命令）与 Runtime Forced Handoff 承担；Lead 主动中断留待后续里程碑。
- §12.1 的 Runtime 兜底已按本节实现（Detector/Nudge/Forced Handoff/防震荡），阈值校准仍属 M9。

## 19. M7-IRF as-built：配置权威、连接围栏与生命周期（2026-12-01）

维护者的增量审查判定 M7 架构可接受但实现存在产品缺陷，并明确纠正 UI-26：插件全局配置必须通过原生 `plugins.bundle.config` 接入 DSH 原生设置体系。M7-IRF 在不改变第 2～18 节数据通道与安全合同的前提下完成以下修订。

### 19.1 配置权威

- 部署默认（Lead/Sidekick Model + Effort、首次自动展开偏好）成为插件原生配置：loader 行 `dsh-fusion-preset-service` 声明 schemastery `Config`，只有用户可编辑字段标 `.volatile()`，由原生 settings 文档持久化并经 `plugins.bundle.config` 页面编辑；保存是 revision-fenced 原生写，不重挂插件、不中断在途协作。
- SQLite `fusion_settings`（v10）不再是全局默认权威，且不再被读取；Schema 与迁移保持 v10。
- 每个 Lead Session 在首次被 Host 观察时把当时合法的部署默认冻结为 `route_overrides` 双角色快照；新 Batch、同 Batch Resume/Rework 与 Lead 下一合法请求只读该快照；修改部署默认不影响任何已有 Session。Reset 是用当前默认覆盖快照，不是删除后动态跟随。
- `/fusion default-route` 移除；Composer 模型菜单只承载当前 Session 配置（两层：角色/Effort 与真实模型），不再暴露任何全局项。

### 19.2 Recovery 与统计

- Recovery 面板不再要求手工 StateVersion：`caseId + stateVersion` 在首次呈现时冻结，之后状态变化判 stale 并要求刷新后重新确认；Host 的真实 CAS、无超时、occurrence identity 与未知效果不收敛保持不变。
- 统计不再受导航历史上限截断：Host 对历史上限之外的 Sidekick 用宿主级 `sessionQuery` + `sessionProjectionCache` 做有界折叠并随投影发布 `statsAggregate`（含 coverage）；客户端 Store 在真实投影变化时批量重算，Lead 无条件订阅，缺失数据标 partial 而非零值，缓存率与生成速率只在覆盖匹配时计算。

### 19.3 连接围栏与工作台

- 新增插件级 `FusionReadiness`：参考计数的有界 liveness 探针 + 连接代际 + 当前 Session 的 `refreshProjections` 权威同步证明；只有 READY 才提供写入口，断线/同步中不排队、不重放、不自动换 Observation Token。
- 工作台以 Native Session Binding 身份（而非 Session id）管理订阅，binding 替换时解绑旧 store、清退旧 pane、订阅新 store；程序性收尾不写用户可见性偏好；dispose 释放 timer、订阅与历史选择；自动展开偏好来自原生设置。

### 19.4 生命周期安全

- 插件注册原生归档准入：`workspace/session-activity` 报告 `fusion` 活动族（live/retained Sidekick 与 held approval），使 plain archive 被拒绝并列出原因；`workspace/session-stop` 用既有 durable Pause 事务撤回执行代际并取消审批，恢复会话后需显式 Resume；归档中的 Lead 拒绝 `/fusion` 控制，投影新增 `sessionArchived`。
- 精确 rc.5 没有 Session 删除操作；G7-11 的归档/删除要求按真实合同分别取证：归档有真实 Host 与浏览器证据，删除记为 NOT APPLICABLE（上游依据）。运行中 `dsh plugin remove` 在 web profile 上被 HMR 监听并 live recompose，插件 fiber 卸载同时 dispose 其创建的 Sidekick Agent。

### 19.5 不变式

1. SQLite 仍是 Fusion 业务状态唯一权威；原生 Session Projection 仍是唯一读通道；`/fusion` 仍是唯一可信会话命令通道。
2. 部署默认的唯一权威是原生插件配置；不存在与之竞争的第二个全局模型默认来源。
3. Session 配置在创建时冻结；任何回落到当前全局默认的路径都不得存在。
4. 客户端不得在未确认当前代际权威投影时提交变更，也不得排队、重放或乐观更新。
5. 归档、卸载或禁用不得留下失去用户控制的活动 Sidekick、可决议孤儿审批或未知效果重放。

实现细节见 [M7 Client 技术架构 §11](./m7-client-technical-design.md)、[能力矩阵 C-28～C-31](../reference/m7-native-client-capability-matrix.md) 与 [M7 验证报告](../reference/m7-verification-report.md)。
