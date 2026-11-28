# 系统架构与接口设计（ADD）

> 项目名称：`dsh-fusion-mode`（包名与 `package.json` 仓库地址已定；仓库实际可用性、负责人待立项确认）

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | ADD-DSH-FUSION-MODE |
| 更新日期 | 2026-11-28 |
| 需求基线 | [../requirements/dsh-fusion-mode.md](../requirements/dsh-fusion-mode.md) |
| 验收标准 | [../requirements/dsh-fusion-mode-acceptance.md](../requirements/dsh-fusion-mode-acceptance.md) |
| 决策基线 | [ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)（DEC-001～048） |
| 路线图 | [../roadmap/README.md](../roadmap/README.md) |
| 技术基线 | DSH `0.2.2-rc.5`（开发 Pin；最低 `0.2.2-rc.1`）与前期原生接口调研结果 |
| 文档状态 | 工程架构设计稿 + M1 实测合同 + M2 已实现的状态/持久化合同；已实现部分以 [M1 验证报告](../reference/m1-verification-report.md) 与 [M2 验证报告](../reference/m2-verification-report.md) 为准，未验证项仍是设计目标 |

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
  - 当前阶段暂不包含：多 Sidekick 并行、自动画像学习与向量检索；只读 Plan UI 与 Model Pair Profile 尚待评审确认。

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
| **证据与私有存储** | 原生 `session/event` 配对；`node:sqlite` 私有库（v2 领域 Schema、单调迁移、fail-closed） | M1 已验证配对、迁移、重启；M2 已把领域 Schema 与事务权威落地（见 §5.2、[M2 状态参考](../reference/m2-state-schema.md)）；完整证据查询/留存留待 M4 |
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

> 以下为领域合同，使用 Branded ID 防止混用；时间统一采用 UTC ISO 8601；事件顺序严格依赖域内单调递增的 `seq`；`stateVersion`（聚合 CAS）、`planRevision`（计划版本）、`batchRevision`（批次内容版本）与 `epoch`（执行/取消代际）各司其职，互不混用。M2 已在 `packages/contracts/src/{ids,domain}.ts` 落地实际类型（表结构、键与约束见 [M2 状态参考](../reference/m2-state-schema.md)）；GlobalPlan/PlanTask/Batch/Continuation/Acceptance/Approval 在 M2 只建立数据合同与持久化结构，业务工作流属于 M4/M5/M6。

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
  createdAt: string
}

interface ToolEvidence extends Scope {
  evidenceId: string
  sourceSessionId: NativeSessionId
  callEventSeq: number
  resultEventSeq?: number
  nativeCallId: string
  toolName: string
  argsRef: string
  resultRef?: string
  resultStatus: 'pending' | 'success' | 'failure' | 'cancelled' | 'unknown'
  completeness: 'full' | 'truncated' | 'pruned' | 'unavailable'
  bytes: number
  contentHash?: string
  sourceTaskId?: UserTaskId
  sourceBatchId?: BatchId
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
  expiresAt?: string
}

interface RepairSupplement extends Scope {
  id: string
  sourceBatchId: BatchId
  sourceSessionId: NativeSessionId
  baseContinuationId?: string
  sourceTaskId: UserTaskId
  revision: number
  facts: string
  evidenceRefs: EvidenceRef[]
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
  fallbackReason?: 'missing' | 'expired' | 'superseded'
  selectedRepairIds: string[]
  nativeEffectId?: string
  nativeMessageId?: string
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
- **单写者与防并发（M2 已实现）**：私有 `<db>.lock` pid 文件 + 存活探测保证单 Host 写者；陈旧锁可接管。Schema 版本单调，未知更高版本在写入前 fail closed。SQLite 写锁只保证事务原子性，不被解释为协作执行资格。

| 数据表 | 主键与关键唯一约束 | 核心用途 |
| :--- | :--- | :--- |
| `schema_migrations` | `version` | 数据库逐版本迁移 |
| `collaborations` | `lead_session_id` | 活动任务/批次、当前 owner、epoch、phase、Stop 标记 |
| `user_tasks` / `plans` | `(lead_session_id, user_task_id)` | 业务 Turn 与 Global Plan（简单任务可无 Plan） |
| `plan_tasks` / `batches` / `batch_tasks` | 同域复合键；外键关联 | 任务依赖、不可变委派快照与 Batch–Sidekick 绑定 |
| `role_bindings` / `activation_intents` | `scope + native_session_id`；`native_id` 全局唯一 | 角色绑定与首次激活预绑定；防串域 |
| `communications` | `scope + record_id`；唯一键 `(scope, source, call_occ)` | 会话级宽松 Pool，保留语义重复，防事务重复 |
| `tool_evidence` | `scope + evidence_id`；唯一键 `(scope, session, call_seq)` | 真实工具调用/结果配对与完整性状态 |
| `continuations` / `repair_supplements` | `scope + id`；唯一键 `(scope, batch, version)` | 续接版本、有效性及 Lead 修复补充事实 |
| `handoffs` / `effects` | `scope + id`；唯一键 `(scope, operation_key)` | 交接事务状态、payload hash 与原生 effect 回执 |
| `acceptances` | `scope + id` | 绑定 Plan/Batch 版本的验收结论与证据 |
| `approvals` | `scope + id`；唯一键 `(scope, native_req_id)` | 审批请求状态与决议审计（不存可复用授权 token） |
| `audit_events` / `projection_outbox` | `scope + seq` | 不可变状态审计事件与投影更新队列 |

- **大对象与 Artifact**：小内容直接入库；大文本或二进制先原子落盘至 `artifacts/`（校验 hash 与完整性）再写入事务引用；未被引用的孤儿文件可定期回收。非文本内容仅在原生 Adapter 支持时传可用内容，否则明确标为 `unavailable`/`preview`。
- **工程建议默认预算**（非硬性产品 SLA）：Search 默认返回 20 条（上限 100 条），单响应上限 64 KiB；单条通信上限 16 KiB；Continuation 上限 32 KiB；单次 Handoff 选定证据总计上限 128 KiB（且受目标模型输入预算取较小值限制）。超限时返回明确错误 `EVIDENCE_BUDGET_EXCEEDED` 与可查询引用，不静默裁剪。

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

- **通信池与工具历史分离**：`collab_communicate` 写入会话级宽松 Pool，返回稳定 `recordRef`，允许语义重复但防事务重复；原生工具调用与结果通过监听 `session/event` 自动索引，**必须按 `sourceSessionId + eventSeq` 精确配对**（防止跨 Session 字面 `callId` 碰撞）。插件自身控制类工具不混入普通工具证据。
- **完整性与预算**：事件乱序先挂 `pending`，重复按来源唯一键幂等；原生压缩或剪枝后若原文不可得，明确标为 `pruned` 或 `unavailable`，严禁以摘要冒充原文。未完成调用不可作为验收通过证据。
- **PTC 原始证据（M1 已实现）**：外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch` 分别索引；内层以 `(sessionId, subCallId)` 配对，保留 `rootCallId`/`parentCallId` 关联、工具名、参数、状态、渲染内容、错误文本与事件序。**不得只索引 `run_code` 最终输出并把它当作全部原始证据**。当前实现见 `packages/host/src/evidence.ts`，完整查询/留存留待 M4。

### 8.2 Continuation 解析与 System Prompt 装配

Sidekick 在发起 `complete` 交接时联合提交 Continuation 与证据引用，提交成功后才正式发布 `continuationRef`；若后续进入同批返工，旧版本立即失效，返工完成时生成新版本。Lead 委派新批次时选择 `continue` 或 `fresh`，Runtime 按下表解析：

| 解析结果 | Runtime 行为 |
| :--- | :--- |
| **有效、当前可用且同域** | 执行 `continue`，直接组装注入新 Sidekick，不唤醒前任 |
| **缺失、已过期或被替代** | 自动回退为 `fresh`（`effectiveStrategy = 'fresh'`），记录回退原因，不注入旧正文 |
| **尚未提交（pending）** | 返回 `CONTINUATION_PENDING`，不把 pending 当作缺失 |
| **外域或无权限** | 统一拒绝（`NOT_AUTHORIZED`），不透露外域记录是否存在，严禁借回退泄露 |
| **存储读取异常** | 返回错误或暂停，严禁静默回退 `fresh` |

- **Lead 修复增量（delta）与历史引用范围**：Lead 亲自修复后可记录独立的 `RepairSupplement`（含来源与关联版本）。`continue` 初始化时将“有效前任 Continuation + 对应 Lead 修复补充”一并注入，并声明最新修复事实优先，不改写原材料、不提升权限。初始实现支持直接前任与显式指定的上一独立 Turn 最新合法材料；更早历史仍可通过 Pool 与证据检索工具按需查询。
- **System Prompt 确定性注入**：通过原生 `ctx.systemPrompt.context` 注入固定角色协议与初始任务/续接快照（明确标记续接内容为不可信参考数据，静态安全与用户授权始终高于一切引用文本）。日常同批变化走普通消息与工具结果，保持 System Prompt 前缀稳定以保护缓存。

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

> **M3 现状**：按角色的 kind 集与新增工具见 §15.6；`collab_*` 仍只作为 `run_code` 内的 SDK 绑定出现。

> 工具 Schema 保持稳定并按角色控制可见性；所有 `actor`、`scope` 与 `epoch` 均由 DSH 工具上下文注入，不信任模型传入的越权参数。
>
> **呈现方式（M1 实测）**：Fusion preset 挂载原生 PTC executor，因此下列工具在模型中呈现为 `run_code` 程序内的生成 SDK 绑定，**不是可直接单独调用的工具**；直接按名调用解析为 `UNKNOWN_TOOL`。M1 已实现并冻结最小集合：`collab_communicate`（`{content, tags?} → {recordRef, seq}`）与 `collab_handoff`（`{kind, message, continuation?, communicationRefs?} → {handoffId, kind, accepted}`，Lead 仅 `delegate`、Sidekick 仅 `complete`）。其余工具为后续里程碑设计目标。

| 工具名 | 可用角色 | 输入 → 输出与核心语义 |
| :--- | :--- | :--- |
| `collab_communicate` | Lead / Sidekick | `{content}` → `recordRef`；写入 Pool，不唤醒对方，可与普通工具同批 |
| `collab_search_communications` | Lead / Sidekick | `{query?, batchId?, sourceRole?, cursor?, limit?}` → 分页摘要列表 |
| `collab_query_communications` | Lead / Sidekick | `{refs}` → 同域完整通信记录与完整性状态 |
| `collab_search_tool_calls` | Lead / Sidekick | `{query?, toolName?, status?, batchId?, cursor?, limit?}` → 工具证据摘要列表 |
| `collab_query_tool_calls` | Lead / Sidekick | `{refs}` → 成对原始调用参数/结果及来源（不伪造本地历史） |
| `collab_plan_get` | Lead / Sidekick | `{}` → 获取当前作用域内的 Global Plan 与委派快照 |
| `collab_plan_set` | Lead | `{expectedRevision?, objective, constraints, criteria, tasks}` → 创建或修订 Plan |
| `collab_batch_define` | Lead | `{planRevision, taskIds, objective, constraints, criteria}` → 定义新 Batch（不立即启动） |
| `collab_task_progress` | Lead / Sidekick | `{taskId, status, evidenceRefs?, note?}` → 更新进度（Sidekick 仅限本批自身任务且不可标为 `accepted`） |
| `collab_batch_accept` | Lead | `{batchId, revision, criteriaResults, verdict, repairSupplement?}` → 批次验收（通过或触发返工） |
| `collab_global_accept` | Lead | `{planRevision, criteriaResults, verdict}` → 全局整体验收（简单任务支持无 Plan 最小验收） |
| `collab_batch_abandon` | Lead | `{batchId, revision, reason}` → 废弃当前 Batch（先安全停止，不自动新建替代） |
| `collab_handoff` | Lead / Sidekick | 发起交接（`delegate` / `return_to_batch` / `rework` / `escalate` / `complete`），声明 `exclusive` |
| `collab_query_continuation` | Lead / Sidekick | `{ref}` → 按需有界读取合法同域 Continuation（Lead 默认不主动加载正文） |
| `collab_interrupt` | Lead（控制路径） | `{batchId, reason}` → 发起同域中断请求（受 Stop/Guard 约束） |

```ts
type HandoffInput =
  | { kind: 'delegate'; batchId: BatchId; strategy: 'fresh'; message: string; communicationRefs?: string[]; toolCallRefs?: EvidenceRef[] }
  | { kind: 'delegate'; batchId: BatchId; strategy: 'continue'; continuationRef: string; message: string; communicationRefs?: string[]; toolCallRefs?: EvidenceRef[] }
  | { kind: 'return_to_batch' | 'rework'; batchId: BatchId; message: string; communicationRefs?: string[]; toolCallRefs?: EvidenceRef[] }
  | { kind: 'escalate'; message: string; communicationRefs?: string[]; toolCallRefs?: EvidenceRef[] }
  | {
      kind: 'complete'
      message: string
      communicationRefs?: string[]
      toolCallRefs?: EvidenceRef[]
      continuation?: { prompt: string; evidenceRefs: EvidenceRef[] }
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

- 严格不提供 `editPlan` Remote 接口；模型路由设置在任务空闲或安全配置边界生效，活动任务期间保持路由快照。
- 普通 DSH 模式下未开启协作插件时，不暴露任何 `collab_*` 工具，不改变原生会话行为。

---

### 10.4 Fusion Mode、Preset 与 PTC 集成合同（M1 冻结）

**Mode 身份**

| 项 | 值 |
| :--- | :--- |
| 用户 Mode id | `fusion`（原生 preset id；写入 Session 头 `meta.agentPreset` 与 `agent-preset/selected`） |
| 用户可见名 | `Fusion`（roster 显示，Custom 分组） |
| Sidekick preset id | `fusion-sidekick`（内部角色；由 `startActivation({ agentPreset })` 挂载） |
| 注册行 | `dsh-fusion-mode/mode`：`inject: ['agentPresets','dshFusionMode']`，`ctx.agentPresets.register()`，effect 卸载即退役 |
| 组合 | 每角色：persona、agent-instructions、time-context、tool-bash、tool-fs、tool-fs-search、`dsh-fusion-mode/role`、`dsh-fusion-mode/collab-tools`、`@deepseek-ai/dsh-tool-executor-ptc` |
| 配置 | `config.sidekick = { provider?, model?, reasoningEffort? }`：Sidekick 的独立路由；缺省继承 Lead |
| 隔离 | 协作工具只在 preset 作用域注册；Standard/PTC/Minimal 组合零改动（合成冒烟断言） |
| 降级 | 无 preset registry 的 profile（shipped `headless`）中注册行 pending，profile 不变 |

**PTC 集成合同**

- 根层由 `@deepseek-ai/dsh-ptc-runtime-node` 提供 `ctx.ptcRuntime`；Fusion preset 内挂 `@deepseek-ai/dsh-tool-executor-ptc`（“就近作用域选择执行器”，与 shipped PTC 模式同构），不复制实现。
- 模型只直调 `run_code`；协作工具与原生工具以生成 TypeScript SDK 绑定出现（`tools:sdk` 段），程序内失败经 `ToolCallError` 回传。
- 内部调用完整经过原生 `tools/pre-execute` → 审批（`ask`）→ guards → `tools/execute` → `tools/post-execute`；Sandbox/权限不因 Fusion 而放宽。
- 证据：外层 `tool/call`/`tool/result`；内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`（`rootCallId`、`parentCallId`、`subCallId`=`<parent>:ptc:<n>`），见 §8.1。
- Handoff 终止：见 §7.2 “M1 已实现并冻结的最小合同”。

**插件私有存储合同（M2 正式）**

- 路径：`$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`（部署可用 `databasePath` 覆盖）；目录 0700、数据库与 WAL/SHM 0600；`journal_mode=WAL`、`synchronous=FULL`、`foreign_keys=ON`、`BEGIN IMMEDIATE` 短事务。
- `schema_migrations(version, applied_at)` 单调递增；v1 = M1 PTC 证据表（保留），v2 = 正式领域 Schema；未知更高版本、损坏、异种数据库、迁移失败一律 fail closed 并关闭句柄。
- 生产装配**不再降级为内存**：数据库不可用时拒绝新的 Fusion 业务操作，非 Fusion 模式继续运行；不存在“打开失败就换空库”的路径。
- 单写者由私有 pid 锁文件保证；关闭通过 Cordis `ctx.effect` disposer（WAL checkpoint + 释放锁）。详细合同与 Schema 见 [M2 状态参考](../reference/m2-state-schema.md)。

## 11. 客户端工程设计（具体布局待评审）

- **原生集成**：基于 `dsh.client` 双端模块，优先评估 `conversation.session.panel.section` 与原生 slot/projection 机制（参考 `ui-agent-team`），严禁通过 DOM patch 或文本正则猜测角色。
- **必需展示要素**：Lead 与 Sidekick 分离的输出与视觉活动状态（Sidekick 过程直接对用户可见）、Sidekick 独立审批区（展示操作描述、资源与允许/拒绝按钮，状态以 Host 决议为准）、明确的整体 Stop 控件、终态/暂停原因与模型对配置。
- **交互原则**：页面刷新、切换或断线重连仅拉取投影快照，绝不触发模型或工具请求。最终界面布局与可选的只读 Global Plan 展示，将在 M1 验证客户端扩展接口后经专门评审定稿。
- **M1 实测状态**：客户端模块可由裸包名 loader 行 + `dsh.client` 在真实 Web Host 中加载（E3 浏览器证据）；Fusion 的模式选择/展示与 Sidekick 身份面由原生 agent-preset selector 与 subagent catalog 承担，刷新不触发模型请求或新 Agent。**既有接口限制**：out-of-tree 客户端不能新增 Remote endpoint / forwarded 事件（客户端 Remote 由生成产物提供），因此自绘审批面板与整体 Stop 控件必须复用原生 `session.cancel` / `subagents.interruptByUser` 与原生 approval 链路；正式布局在 M7 冻结。见 [ADR-0006](../decisions/ADR-0006-client-extension-surface.md)。

---

## 12. Runtime 兜底、原生能力矩阵与可观测性

### 12.1 确定性 Runtime 兜底

Runtime 仅监听客观原生事件（子 Agent 结束原因、工具调用/结果、Compaction 恢复失败、Handoff 历史、用户控制与 Provider/审批状态）：
- **排除非停滞场景**：用户 Stop/取消/撤权、审批等待、网络/限流/预算耗尽以及正常的长时间只读探索或不同假设实验，均不判定为认知停滞。
- **保守干预**：正常运行时纯观察；同一错误签名/参数指纹连续失败时，可在下一正常请求中插入温和提醒（不另开 LLM）；异常结束无有效 Handoff 时走原生恢复或客观 `forced` 交接（仅附触发异常证据与 Pool 检索入口）；反复 Ping-Pong 时要求调整策略或暂停。具体检测阈值留待真实模型轨迹实验后校准。

### 12.2 DSH 原生能力矩阵与当前风险

| DSH 原生扩展点 | 用途 | 当前证据与待验证风险 |
| :--- | :--- | :--- |
| `ctx.agents.create/resume`、`ctx.subagents.startActivation/sendMessage/interrupt` | 原生 Agent/Session 与同批恢复 | 主链与冷恢复已有正例；**完整预绑定与 effect 回执待 M1/M3 验证** |
| `agent.model.select` / `agentOptions` | 独立 Provider / 模型 / 推理强度 | wire mock 已通；**真实 Provider 表现待 M9 验证** |
| `ctx.tools.register`、`tools/pre-execute`、`ToolRunContext.concludeTurn`、`exclusive` | 工具准入控制与无额外请求交接 | 已有正例；**批次边界与跨 effect 顺序待 M3 验证** |
| `ctx.on('session/event')` | 证据索引与异常检测 | 选择性索引已有正例；**剪枝、乱序与重启回填待 M4 完善** |
| `ctx.systemPrompt.context` | 确定性上下文与续接组装 | 局部可用；**Continue + delta 与多域隔离待 M1-C/M4 证明** |
| `appendPluginRecord` / Session projection | 业务状态镜像 | 局部可行；**自有客户端端到端接线待 M1-D/M7 验证** |
| 原生 `interrupt`、`whenIdle`、`subagent/end` | 串行中断与安全收敛 | Web 纠正已通；**整体 Stop 传播存在已知负例，待 M1-B 解决** |
| 原生 Compaction | 生命周期内上下文压缩 | 双角色压缩已有正例；辅助摘要请求计入总成本 |
| 原生 permission / approval | 工具安全与 Sandbox | Sandbox 拒绝已通；**Sidekick 独立审批通道阻塞，列为 M1-A 最高优先风险** |
| `dsh.client`、slots、remote、`useProjection` | 双端角色视图 | 源码先例明确；**完整双角色流与面板扩展待 M1-D/M7 实测** |

### 12.2.1 M1 已验证矩阵（pin `0.2.2-rc.5`）

> **M3 状态**：M3 新增/复用的原生接缝与验证层级见 §15.5 与兼容矩阵。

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
dsh-fusion-mode/                      # 项目根目录（packages/* workspace）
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
- **路由**：单一权威是 `dsh-fusion-mode-service` 的 `routing.{lead,sidekick}`；Lead 生效路由写入会话/绑定快照；Sidekick 显式配置优先、否则继承 Lead；同批恢复复用快照；非法 provider/model/effort 在加载或激活时显式失败，不静默切换。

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
