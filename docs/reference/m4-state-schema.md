# M4 协作状态、证据与 Schema 参考（v4）

> 本文档描述 M4 交付的插件私有 SQLite Schema（v1→v4）、作用域引用合同、证据完整性模型、Continuation 版本关系与 Activation Context Snapshot 的唯一权威。M2 的 v2 说明保留在 [m2-state-schema.md](./m2-state-schema.md)、M3 的 v3 说明保留在 [m3-state-schema.md](./m3-state-schema.md) 作为历史记录。

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | REF-M4-STATE |
| 更新日期 | 2026-11-29 |
| 数据库 | `<DSH_HOME>/fusion-mode/<profile-scope>/state.sqlite`（或 `dsh-fusion-preset-service` 的 `databasePath`） |
| 迁移实现 | `packages/host/src/infrastructure/persistence/sqlite/migrations.ts` |
| 访问入口 | `FusionStore` / `FusionTransaction`（除启动恢复与受信原生回执定位外全部按 Lead Session 作用域） |
| 当前版本 | `FUSION_SCHEMA_VERSION = 4` |

## 1. 版本与迁移

| 版本 | 内容 | 里程碑 |
| :--- | :--- | :--- |
| v1 | PTC 原始工具证据 `ptc_tool_calls` | M1 |
| v2 | 持久协作域（collaborations、user_tasks、role_bindings、batches、activation_intents、handoffs、effects、communications、continuations、audit_events、plans/plan_tasks/acceptances/approvals/repair_supplements 预留表） | M2 |
| v3 | 多 Activation 解耦（部分唯一索引 `activation_intents_active_unique`）、`handoffs.strategy`、`effects.payload_text` | M3 |
| v4 | 正式证据索引 `tool_evidence`、通信/续接字节与完整性、作用域标签、Handoff 选定证据与策略解析、Repair 版本关联、`activation_contexts`、`artifacts` | M4 |

迁移规则（不变）：只增不改；失败整步回滚；未知更高版本在写入前拒绝（`schema-too-new`）；迁移在单写者锁内执行。v4 只新增列、新增表和回填派生值（字节长度、`requested_strategy`/`effective_strategy` 从既有 `strategy` 回填），不重写任何历史行的业务语义。

## 2. v4 新增与变更

### 2.1 通信池

```sql
ALTER TABLE communications ADD COLUMN content_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE communications ADD COLUMN integrity TEXT NOT NULL DEFAULT 'full';
ALTER TABLE communications ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';
CREATE INDEX communications_batch ON communications (lead_session_id, batch_id, seq);
CREATE INDEX communications_role ON communications (lead_session_id, source_role, seq);
```

- `content_bytes` 由 `length(CAST(content AS BLOB))` 回填，是真实 UTF-8 字节数；预算判定只用它，不用 JavaScript 字符串长度。
- `integrity` ∈ `full | truncated | pruned | preview | unavailable`；M4 写入的记录为 `full`。
- `scope_tag` 是写入时域标签（12 位十六进制），用于把模型可见引用绑定到本域。
- 语义重复允许：`(lead_session_id, record_id)` 主键，唯一键只有 `(lead_session_id, operation_key)` 与 `(lead_session_id, seq)`。

### 2.2 原始工具证据（唯一权威）

```sql
CREATE TABLE tool_evidence (
  lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL,
  native_session_id TEXT NOT NULL,
  native_call_id TEXT NOT NULL,
  root_call_id TEXT, parent_call_id TEXT, sub_call_id TEXT,
  call_event_seq INTEGER, result_event_seq INTEGER,
  occurrence_seq INTEGER NOT NULL,
  tool_name TEXT NOT NULL,
  category TEXT NOT NULL,
  arguments_json TEXT, result_json TEXT, error_text TEXT,
  result_status TEXT NOT NULL,
  completeness TEXT NOT NULL,
  content_hash TEXT, bytes INTEGER NOT NULL DEFAULT 0,
  source_role TEXT, user_task_id TEXT, batch_id TEXT, activation_id TEXT,
  origin_known INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (lead_session_id, evidence_id)
);
CREATE UNIQUE INDEX tool_evidence_occurrence_unique
  ON tool_evidence (lead_session_id, native_session_id, native_call_id, occurrence_seq);
```

**发生身份**：`evidence_id = 'ev_' + sha256(lead_session_id, native_session_id, native_call_id, occurrence_seq)[0..32]`。`occurrence_seq` 是该次调用**首次被观察到**的 Session 事件序号。因此：

- 原生 Call ID **不是**全局唯一标识：同一 Call ID 可出现在不同 Session，也可在同一 Session 的不同代际复用；参与哈希的三元组把它变成可判定的事件身份。
- Call 与 Result 各自拥有自己的 `call_event_seq` / `result_event_seq`，两者不相等也不互相替代；不得把 `sourceSessionId + eventSeq` 机械理解为单一序号。
- 结果先于调用到达时，结果事件先建行；迟到的调用事件因 `ON CONFLICT DO NOTHING` 不会把已结算行降级为 `pending`。
- 同一发生的重复结算只填一次（`WHERE tool_evidence.result_event_seq IS NULL`）。

**因果配对**：结果只能结算其**所属原生 Turn 唯一证明**的那次调用。事件到达时，宿主从该 Session 自身的持久事件日志（`ownEvents`）中自结果向前回溯到最近的 `turn/start`：该开区间内按原始身份（`callId` 及嵌套时的 `rootCallId`/`parentCallId`/`subCallId`/`name` 四元组全等）匹配的调用候选恰为一条时，因果序成立；`turn/end` 之后到达的结果、候选为零或多于一条、事件日志无法读取，都使因果序为 `null` 并**失败关闭**。配对落到持久层时以精确的 `call_event_seq` 加 `result_event_seq IS NULL` 查行，且要求持久行的嵌套身份元组与结果全等；结果序列小于等于所证调用序列时同样拒绝。无法证明归属的结果记录为自身发生（`call_event_seq` 为 NULL、`origin_known = 0`、归属字段为空），绝不回退到最早待结算行（FIFO）或当前域绑定。

**状态与完整性分离**：`result_status` ∈ `pending | success | failure | cancelled | unknown`；`completeness` ∈ `full | truncated | pruned | preview | unavailable`。`pending` 与 `cancelled` 都不是成功；内容被剪枝不代表工具执行失败。

**归属**：`user_task_id/batch_id/activation_id/source_role` 在事件发生时确定；迟到结果沿用其调用行的归属而不是当前 Batch。无法恢复历史归属时 `origin_known = 0`，且该行不归属任何任务。M1 的 `ptc_tool_calls` 保留为历史表，不再写入；`lead_session_id` 为 NULL 的旧行永远不对任何域可见。

**控制工具**：`collab_*` 归类为 `control`，不写入索引；其行为由 `audit_events` / `handoffs` / `effects` / `communications` 自身记录追溯。

### 2.3 Handoff、Continuation 与 Repair

```sql
ALTER TABLE handoffs ADD COLUMN selected_evidence_refs_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE handoffs ADD COLUMN requested_strategy TEXT;
ALTER TABLE handoffs ADD COLUMN effective_strategy TEXT;
ALTER TABLE handoffs ADD COLUMN fallback_reason TEXT;
ALTER TABLE handoffs ADD COLUMN context_snapshot_id TEXT;
ALTER TABLE handoffs ADD COLUMN selected_repair_ids_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE continuations ADD COLUMN state_reason TEXT;
ALTER TABLE continuations ADD COLUMN superseded_by TEXT;
ALTER TABLE continuations ADD COLUMN prompt_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE continuations ADD COLUMN integrity TEXT NOT NULL DEFAULT 'full';
ALTER TABLE continuations ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';

ALTER TABLE repair_supplements ADD COLUMN base_continuation_version INTEGER;
ALTER TABLE repair_supplements ADD COLUMN operation_key TEXT;
ALTER TABLE repair_supplements ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';
ALTER TABLE repair_supplements ADD COLUMN facts_bytes INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX repair_supplements_operation_unique
  ON repair_supplements (lead_session_id, operation_key) WHERE operation_key IS NOT NULL;
```

- `selected_evidence_refs_json` 保存的是**模型可见的带作用域引用**；`communication_refs_json` 保存域内原始记录 id（内部渲染用）。
- `requested_strategy` / `effective_strategy` / `fallback_reason` 记录跨批委派的解析结果，便于追溯实际生效策略。
- Continuation 状态机：`candidate → valid → superseded | expired | revoked`，`candidate → revoked`。每 Batch 版本单调递增（唯一键 `(lead_session_id, batch_id, version)`），已发布版本不可原地覆盖。
- Repair Supplement 以真实操作身份幂等（`operation_key` 唯一），revision 在同一 Batch 内单调；`base_continuation_version` 固定它精炼的版本。

### 2.4 Activation Context Snapshot

```sql
ALTER TABLE activation_intents ADD COLUMN context_snapshot_id TEXT;

CREATE TABLE activation_contexts (
  lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
  context_id TEXT NOT NULL,
  activation_id TEXT NOT NULL,
  requested_strategy TEXT NOT NULL,
  effective_strategy TEXT NOT NULL,
  fallback_reason TEXT,
  continuation_id TEXT,
  continuation_version INTEGER,
  repair_ids_json TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  budget_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (lead_session_id, context_id)
);
CREATE UNIQUE INDEX activation_contexts_activation_unique
  ON activation_contexts (lead_session_id, activation_id);
```

快照在委派事务内固化，Activation 启动前重新装配并核对 `content_hash`：不一致说明材料在 handoff 提交后发生了变化，拒绝以不同材料启动（`CONTINUATION_PENDING`），而不是注入旧快照。

### 2.5 大对象

```sql
CREATE TABLE artifacts (
  lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
  artifact_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  relative_path TEXT NOT NULL,
  media_type TEXT,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (lead_session_id, artifact_id)
);
CREATE INDEX artifacts_hash ON artifacts (lead_session_id, content_hash);
```

Artifact 文件位于插件私有目录的 `artifacts/` 下，按内容寻址；数据库只发布已落盘且校验通过的引用。`state` ∈ `stored | missing | corrupt`。内容寻址不构成跨 Session 授权：任何读取都必须先经过域作用域。

## 3. 作用域引用合同

模型可见引用形如 `<scopeTag>~<rawId>`：

| 组成 | 说明 |
| :--- | :--- |
| `scopeTag` | `scopeTagOf(leadSessionId)` 派生的 12 位小写十六进制（纯 JS FNV-1a-64） |
| `rawId` | 域内稳定记录 id：`comm_*`、`ev_*`、`cont_*`、`rep_*` |

解析与授权顺序固定：

1. 解析失败 → `INVALID_ARGUMENT`；
2. 记录族不匹配 → `INVALID_ARGUMENT`；
3. 有标签且与本域标签不同 → `NOT_AUTHORIZED`（**不读取任何其他域**，因此不泄露外域记录是否存在）；
4. 标签匹配或无标签 → 在**本域**按 raw id 读取；
5. 命中 → 使用；未命中且标签可信 → 同域缺失；未命中且无标签 → 作用域不可确认，保守拒绝（不自动 Fresh 回退）。

旧 M1～M3 引用没有标签，因此只在同域读取命中时被接受。

## 4. 预算

单一预算真源：`packages/contracts/src/budget.ts` 的 `FUSION_BUDGET`。

| 项 | 默认 | 说明 |
| :--- | ---: | :--- |
| Search 默认 / 上限条数 | 20 / 100 | `resolveSearchLimit` 钳制 |
| 单次查询响应 | 64 KiB | 超出返回 `EVIDENCE_BUDGET_EXCEEDED` |
| 单条 Communication | 16 KiB | 写入时拒绝超限内容 |
| 单条 Continuation | 32 KiB | 提交时拒绝超限提示词 |
| 单次 Handoff 选定材料 | 128 KiB | 装配时拒绝超限材料 |
| 单次查询引用数 | 64 | 批量读取上限 |

所有字节按 UTF-8 实际长度计算（`utf8ByteLength`），结构化序列化开销按 `JSON.stringify` 结果计入响应预算。超限时返回明确错误与可查询引用，绝不静默截断后标记 `full`。

## 5. 锁与 Effect（沿革）

锁协议在 M3 基础上进一步收紧（见 ADR-0019）：

- 主锁与 takeover 标记都用“临时文件 + fsync + 硬链接”原子发布；
- 清理陈旧标记/陈旧锁一律 **rename 到唯一 quarantine 路径 → 复核内容 → 必要时 `link` 还原**，不再对未验证归属的文件执行 `unlink`；
- 归属不可确认时报告 `locked` 并要求人工清理，错误信息给出具体路径；
- 任意时刻至多一个 writer 能通过排他 `link` 发布主锁。

`effect.state` 与语义不变：`intended → sent → confirmed | failed | uncertain`。M4 区分“可证明未产生副作用”的失败（`failed`）与“已发布但结果未知”（`uncertain`）；`sent` 无回执永不重放。

## 6. 只读投影与作用域

全局读取仅限启动恢复、受信原生回执定位与 `agent/created` 认领：`listCollaborations`、`findRoleBindingBySession`、`findActivationBySession`、`findActivationDomain`、`findEffectDomain`、`listToolEvidence`（按域）。模型工具与客户端投影不得做跨域查询。

## 7. 与既有参考的关系

- v1～v3 的历史行为以 [m2-state-schema.md](./m2-state-schema.md) 与 [m3-state-schema.md](./m3-state-schema.md) 为准。
- M4 的实现与验收证据见 [m4-verification-report.md](./m4-verification-report.md) 与 [m4-evidence-index.md](./m4-evidence-index.md)。
