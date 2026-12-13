# M8-D Storage & Data Inventory（D0 审计快照）

> 状态：**FINAL-CANDIDATE THREE-PLATFORM EVIDENCE INTEGRATED**。§1～§10 保留 entry HEAD `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` 及 Wave 1/2 审计事实；§11 是最终候选 `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` 的当前实现合同。本文仍不是维护者最终签收；任何自动生产删除仍超出 D-RDR-02 Phase 1 授权。

## 1. Storage locations

| Store | Location / identity | Authority | Current permission behavior | Notes |
| --- | --- | --- | --- | --- |
| SQLite database | default `$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`；`databasePath` config 可给绝对路径或相对 `$DSH_HOME` | **唯一 Fusion business-state authority** | parent mkdir/chmod `0700`；db/WAL/SHM chmod `0600` | POSIX 语义已写入代码；Windows ACL 尚未证明。 |
| Write lock | `<database>.lock` | single-writer ownership record | temp `0600` + hardlink publish | JSON `{pid,nonce,startedAt,databasePath,processInstanceId?}`；不是业务权威。Wave 2 local implementation新增 process-instance identity，但三平台复验未完成。 |
| Takeover marker | `<database>.lock.takeover` | stale cleanup single-writer marker | temp `0600` + hardlink publish | existing marker blocks automatic takeover。 |
| Witness hardlink | `<database>.lock.witness-<uuid>` transient | stale-lock inode verification | same directory | transient；异常残留需检查但非所有权记录。 |
| SQLite WAL/SHM | `<database>-wal`, `<database>-shm` | SQLite durability implementation | chmod `0600` when present | backup 必须包含一致 SQLite 语义，不能简单复制活跃文件。 |
| Artifact object tree | ArtifactStore root 下 `sha256/<xx>/<hash><ext>` | content-addressed bytes; DB rows record references | temp/object dirs attempt `0700`, file `0600`；Windows owner-only DACL hardening | 最终候选按数据库路径和 Lead Session identity 派生每域 root；当前生产写入路径仍无自动 artifact 发布，手动 orphan cleanup wiring 已接通。 |
| Native DSH state/history | DSH upstream owned | upstream authority, not Fusion authority | upstream controlled | Fusion 不得重建/复制为第二权威。 |
| Devin/test artifacts | `.work/`, `evidence/` etc. | engineering evidence only | workspace permissions | 不得读取真实隐私数据；`.work` is gitignored。 |

`resolveDshHome()` precedence：非空 `$DSH_HOME`，否则 `~/.dsh`。`profileScopeOf(baseUrl)` 仅在 loader base URL 父目录名为 `profiles` 时使用 profile directory name，其他情况为 `default`；scope 字符被限制为 `[A-Za-z0-9._-]` 其余替换为 `_`。

## 2. Data authority classification

| Class | Authority | Examples | Rebuild/delete posture |
| --- | --- | --- | --- |
| Authoritative business state | SQLite durable rows | collaborations, user_tasks, plans, batches, handoffs, approvals, effects, continuations, control_commands, recovery_cases | 不得因 cleanup 自动删除受保护/未决对象。 |
| Legal/audit evidence | SQLite durable rows + artifact bytes | audit_events, tool_evidence, acceptances, activation_contexts, artifact references | 需要 retention policy；不能以 derived cache 规则处理。 |
| Derived runtime cache/index | process memory, PTC evidence index | known message ids, live handles, pending asks, projection cache | 可重建，但 Stop/Queue occurrence fence 有安全语义，不能随意清空。 |
| Native upstream state | DSH native Session/inbox/history | native message identity, inbox ordering, model selection | Fusion 不拥有，不得伪造或重放。 |
| Artifact bytes | filesystem object tree + DB reference | continuation/context/large payload bytes | 只有在无受保护引用且政策允许时才可候选清理。 |
| Deployment config | plugin config / native settings | databasePath, routing, defaults, ui | volatile settings不是业务历史；但会影响权限/路径边界。 |

## 3. Sensitive data classes

| Class | Concrete fields / examples | Risk | Current mitigation |
| --- | --- | --- | --- |
| User task and steering text | `user_tasks.objective`, `steering_records.text`, communications/handoff message/content | 私有需求、路径、商业秘密、凭据误粘贴 | durable evidence保留；无通用加密；UI/日志边界待审计。 |
| Tool call payloads | `tool_evidence.arguments_json/result_json/error_text`, `ptc_tool_calls.arguments_json/content_json/error_text` | token、文件内容、命令、路径、secret-shaped strings | evidence 有界/审计用途；approval rendering 有 redaction；非通用日志 redaction。 |
| Approval facts | `approvals.title/summary/operation_summary`, runtime redacted operation facts | 命令、路径、凭据字段 | bounded + key/token/secret/password/credential/authorization/env redaction。 |
| Filesystem paths | database path, artifact relative path, workspace paths embedded in text/evidence | 用户目录结构泄露 | private dirs `0700` on POSIX；cross-platform未证。 |
| Model/route/deployment data | `route_json`, `fusion_settings`, `route_overrides`, defaults | 低到中；可暴露内部供应商/模型命名 | not secret by design。 |
| Native identity / occurrence data | session ids, native message ids, call ids, event seq, operation keys | 可追踪用户行为；对完整性关键 | primary keys/indexes; not secrets but integrity-critical。 |
| Artifact bytes | content-addressed object files | arbitrary large payload sensitivity | hash integrity; no encryption; orphan bytes只能经 durable preview + trusted `/fusion` confirmation 删除。 |

## 4. In-memory Stop/Queue occurrence state

`packages/host/src/service.ts` currently retains these process-local maps:

- `knownLeadUserMessages: Map<LeadSessionId, Set<messageId>>`
- `preStopLeadUserMessages: Map<LeadSessionId, Set<messageId>>`
- `stoppedQueueUserMessages: Map<LeadSessionId, Set<messageId>>`
- `discardedQueueOccurrences: Set<messageId>`（microtask-scoped）

Security role:

1. distinguish trusted new user sends from replayed/internal input；
2. snapshot pre-Stop consumed vs still-queued occurrences；
3. admit only durable-authorized pending user occurrences after Stop。

Initial lifecycle concern:

- these sets are not durable across Host restart；
- no production TTL/LRU/capacity deletion exists；
- naive deletion can either replay consumed input or drop still-authorized queue occurrences；
- therefore M8-D must design bounded retention from causality, not simple age/size eviction。

Final-candidate resolution: `QueueOccurrenceFence` implements the causal bounded lifecycle. It has no TTL, LRU or capacity eviction; after 4096 distinct ordinary identities it saturates and post-Stop unprovable input fails closed. Identities physically queued at Stop remain direct causal evidence even when ordinary observation saturated. Plugin teardown/process exit releases the process-local fence; restart never treats it as durable authority because DEC-B3-14 accepts native queue loss and post-Stop execution admission is independently durable in SQLite.

## 5. Schema v12 inventory

Generation method: applied `MIGRATIONS` from `packages/host/dist/infrastructure/persistence/sqlite/migrations.js` to an in-memory SQLite database on 2026-12-08 and read `sqlite_master`/`PRAGMA table_info`. The direct migration application below does not create `schema_migrations`; the normal runtime `readSchemaVersion()` creates it, so the complete logical inventory is **29 plugin tables + `schema_migrations` = 30 tables**.

```text
table_count=29

acceptances
  lead_session_id:TEXT pk1 notnull
  acceptance_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  batch_id:TEXT
  revision:INTEGER notnull
  verdict:TEXT notnull
  criteria_json:TEXT notnull
  source_session_id:TEXT notnull
  created_at:TEXT notnull
  kind:TEXT notnull default 'legacy'
  plan_id:TEXT
  plan_revision:INTEGER
  batch_revision:INTEGER
  operation_key:TEXT
  payload_hash:TEXT
  note:TEXT
  summary:TEXT
  task_content_json:TEXT

activation_contexts
  lead_session_id:TEXT pk1 notnull
  context_id:TEXT pk2 notnull
  activation_id:TEXT notnull
  requested_strategy:TEXT notnull
  effective_strategy:TEXT notnull
  fallback_reason:TEXT
  continuation_id:TEXT
  continuation_version:INTEGER
  repair_ids_json:TEXT notnull
  content_hash:TEXT notnull
  budget_json:TEXT notnull
  created_at:TEXT notnull

activation_intents
  lead_session_id:TEXT pk1 notnull
  activation_id:TEXT pk2 notnull
  native_session_id:TEXT notnull
  source_session_id:TEXT notnull
  role:TEXT notnull
  strategy:TEXT notnull
  route_json:TEXT notnull
  continuation_id:TEXT
  user_task_id:TEXT
  batch_id:TEXT
  handoff_id:TEXT
  epoch:INTEGER notnull
  state:TEXT notnull
  created_at:TEXT notnull
  updated_at:TEXT notnull
  context_snapshot_id:TEXT

approvals
  lead_session_id:TEXT pk1 notnull
  approval_id:TEXT pk2 notnull
  native_approval_id:TEXT notnull
  source_session_id:TEXT notnull
  role:TEXT notnull
  user_task_id:TEXT
  batch_id:TEXT
  epoch:INTEGER notnull
  operation_fingerprint:TEXT notnull
  state:TEXT notnull
  title:TEXT notnull
  summary:TEXT notnull
  created_at:TEXT notnull
  activation_id:TEXT
  tool_name:TEXT notnull default ''
  call_id:TEXT
  native_turn:TEXT
  state_updated_at:TEXT notnull default ''
  decision_command_id:TEXT
  decided_at:TEXT
  native_request_id:TEXT
  request_seq:INTEGER
  operation_summary:TEXT notnull default ''

artifacts
  lead_session_id:TEXT pk1 notnull
  artifact_id:TEXT pk2 notnull
  content_hash:TEXT notnull
  bytes:INTEGER notnull
  relative_path:TEXT notnull
  media_type:TEXT
  state:TEXT notnull
  created_at:TEXT notnull

audit_events
  lead_session_id:TEXT pk1 notnull
  seq:INTEGER pk2 notnull
  event_type:TEXT notnull
  actor_session_id:TEXT
  handoff_id:TEXT
  payload_json:TEXT
  created_at:TEXT notnull

batch_revisions
  lead_session_id:TEXT pk1 notnull
  batch_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  plan_id:TEXT
  plan_revision:INTEGER notnull
  revision:INTEGER pk3 notnull
  objective:TEXT notnull
  constraints_json:TEXT notnull
  criteria_json:TEXT notnull
  tasks_json:TEXT notnull
  reason:TEXT
  operation_key:TEXT
  payload_hash:TEXT
  created_at:TEXT notnull

batch_tasks
  lead_session_id:TEXT pk1 notnull
  batch_id:TEXT pk2 notnull
  plan_task_id:TEXT pk3 notnull
  position:INTEGER notnull
  snapshot_json:TEXT notnull

batches
  lead_session_id:TEXT pk1 notnull
  batch_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  plan_revision:INTEGER notnull
  revision:INTEGER notnull
  objective:TEXT notnull
  constraints_json:TEXT notnull
  criteria_json:TEXT notnull
  task_ids_json:TEXT notnull
  sidekick_session_id:TEXT
  status:TEXT notnull
  created_at:TEXT notnull
  updated_at:TEXT notnull
  plan_id:TEXT
  definition_kind:TEXT notnull default 'minimal'
  reason:TEXT

collaborations
  lead_session_id:TEXT pk1
  enabled:INTEGER notnull default 1
  state_version:INTEGER notnull
  seq:INTEGER notnull
  epoch:INTEGER notnull
  phase:TEXT notnull
  owner_session_id:TEXT
  active_user_task_id:TEXT
  active_batch_id:TEXT
  pending_handoff_id:TEXT
  stop_requested:INTEGER notnull default 0
  stop_reason:TEXT
  reason_code:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull
  pause_requested:INTEGER notnull default 0
  pause_reason:TEXT
  convergence:TEXT notnull default 'idle'
  convergence_reason:TEXT

communications
  lead_session_id:TEXT pk1 notnull
  record_id:TEXT pk2 notnull
  operation_key:TEXT notnull
  source_session_id:TEXT notnull
  source_role:TEXT notnull
  user_task_id:TEXT
  batch_id:TEXT
  seq:INTEGER notnull
  content:TEXT notnull
  tags_json:TEXT notnull
  created_at:TEXT notnull
  content_bytes:INTEGER notnull default 0
  integrity:TEXT notnull default 'full'
  scope_tag:TEXT notnull default ''

continuations
  lead_session_id:TEXT pk1 notnull
  continuation_id:TEXT pk2 notnull
  batch_id:TEXT
  source_session_id:TEXT notnull
  user_task_id:TEXT
  version:INTEGER notnull
  prompt:TEXT notnull
  evidence_refs_json:TEXT notnull
  created_by_handoff_id:TEXT
  state:TEXT notnull
  created_at:TEXT notnull
  expires_at:TEXT
  state_reason:TEXT
  superseded_by:TEXT
  prompt_bytes:INTEGER notnull default 0
  integrity:TEXT notnull default 'full'
  scope_tag:TEXT notnull default ''

control_commands
  lead_session_id:TEXT pk1 notnull
  command_id:TEXT pk2 notnull
  kind:TEXT notnull
  payload_hash:TEXT notnull
  state:TEXT notnull
  reason_code:TEXT
  message:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull

effects
  lead_session_id:TEXT pk1 notnull
  effect_id:TEXT pk2 notnull
  operation_key:TEXT notnull
  handoff_id:TEXT
  activation_id:TEXT
  effect_type:TEXT notnull
  target_session_id:TEXT
  expected_epoch:INTEGER notnull
  payload_hash:TEXT notnull
  state:TEXT notnull
  native_receipt:TEXT
  failure_reason:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull
  payload_text:TEXT

fusion_settings
  key:TEXT pk1
  value:TEXT notnull
  updated_at:TEXT notnull

handoffs
  lead_session_id:TEXT pk1 notnull
  handoff_id:TEXT pk2 notnull
  operation_key:TEXT notnull
  source_session_id:TEXT notnull
  source_role:TEXT notnull
  kind:TEXT notnull
  target_session_id:TEXT
  user_task_id:TEXT
  batch_id:TEXT
  epoch:INTEGER notnull
  payload_hash:TEXT notnull
  message:TEXT notnull
  communication_refs_json:TEXT notnull
  phase:TEXT notnull
  activation_id:TEXT
  continuation_id:TEXT
  reason:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull
  strategy:TEXT notnull default 'fresh'
  selected_evidence_refs_json:TEXT notnull default '[]'
  requested_strategy:TEXT
  effective_strategy:TEXT
  fallback_reason:TEXT
  context_snapshot_id:TEXT
  selected_repair_ids_json:TEXT notnull default '[]'

plan_revisions
  lead_session_id:TEXT pk1 notnull
  plan_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  revision:INTEGER pk3 notnull
  objective:TEXT notnull
  constraints_json:TEXT notnull
  criteria_json:TEXT notnull
  tasks_json:TEXT notnull
  status:TEXT notnull
  reason:TEXT
  operation_key:TEXT
  payload_hash:TEXT
  created_at:TEXT notnull

plan_tasks
  lead_session_id:TEXT pk1 notnull
  plan_id:TEXT pk2 notnull
  plan_task_id:TEXT pk3 notnull
  user_task_id:TEXT notnull
  title:TEXT notnull
  description:TEXT notnull
  assignee:TEXT notnull
  depends_on_json:TEXT notnull
  criteria_json:TEXT notnull
  status:TEXT notnull
  revision:INTEGER notnull default 1
  position:INTEGER notnull default 0
  superseded_by:TEXT
  updated_at:TEXT notnull default ''
  content_revision:INTEGER

plans
  lead_session_id:TEXT pk1 notnull
  plan_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  revision:INTEGER notnull
  objective:TEXT notnull
  constraints_json:TEXT notnull
  criteria_json:TEXT notnull
  status:TEXT notnull
  updated_at:TEXT notnull
  created_at:TEXT notnull default ''
  reason:TEXT

ptc_tool_calls
  session_id:TEXT pk1 notnull
  sub_call_id:TEXT pk2 notnull
  root_call_id:TEXT notnull
  parent_call_id:TEXT notnull
  tool_name:TEXT notnull
  status:TEXT notnull
  arguments_json:TEXT
  content_json:TEXT
  error_text:TEXT
  started_seq:INTEGER notnull
  settled_seq:INTEGER
  lead_session_id:TEXT

recovery_cases
  lead_session_id:TEXT pk1 notnull
  case_id:TEXT pk2 notnull
  state_version:INTEGER notnull
  phase:TEXT notnull
  convergence:TEXT notnull
  reason_code:TEXT notnull
  summary_json:TEXT notnull
  state:TEXT notnull
  confirmation_command_id:TEXT
  confirmation_note:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull

repair_supplements
  lead_session_id:TEXT pk1 notnull
  supplement_id:TEXT pk2 notnull
  batch_id:TEXT
  source_session_id:TEXT notnull
  base_continuation_id:TEXT
  user_task_id:TEXT
  revision:INTEGER notnull
  facts:TEXT notnull
  evidence_refs_json:TEXT notnull
  created_at:TEXT notnull
  base_continuation_version:INTEGER
  operation_key:TEXT
  scope_tag:TEXT notnull default ''
  facts_bytes:INTEGER notnull default 0
  payload_hash:TEXT
  base_batch_id:TEXT
  base_user_task_id:TEXT
  base_source_session_id:TEXT

role_bindings
  lead_session_id:TEXT pk1 notnull
  native_session_id:TEXT pk2 notnull
  role:TEXT notnull
  user_task_id:TEXT
  batch_id:TEXT
  activation_id:TEXT
  route_json:TEXT notnull
  lifecycle:TEXT notnull
  bound_at:TEXT notnull
  ended_at:TEXT

route_overrides
  lead_session_id:TEXT pk1 notnull
  role:TEXT pk2 notnull
  provider:TEXT notnull
  model:TEXT notnull
  reasoning_effort:TEXT
  updated_at:TEXT notnull

runtime_interventions
  lead_session_id:TEXT pk1 notnull
  intervention_id:TEXT pk2 notnull
  fault:TEXT notnull
  scope_key:TEXT notnull
  trigger_json:TEXT notnull
  action:TEXT notnull
  state:TEXT notnull
  created_at:TEXT notnull

steering_records
  lead_session_id:TEXT pk1 notnull
  steering_id:TEXT pk2 notnull
  user_task_id:TEXT notnull
  ordinal:INTEGER notnull
  text_hash:TEXT notnull
  text:TEXT notnull
  state:TEXT notnull
  epoch:INTEGER notnull
  created_at:TEXT notnull

task_progress
  lead_session_id:TEXT pk1 notnull
  operation_key:TEXT pk2 notnull
  plan_id:TEXT notnull
  plan_task_id:TEXT notnull
  batch_id:TEXT
  from_status:TEXT notnull
  to_status:TEXT notnull
  actor_session_id:TEXT notnull
  actor_role:TEXT notnull
  note:TEXT
  evidence_refs_json:TEXT notnull default '[]'
  batch_revision:INTEGER
  payload_hash:TEXT notnull
  created_at:TEXT notnull
  task_revision:INTEGER
  content_revision:INTEGER

tool_evidence
  lead_session_id:TEXT pk1 notnull
  evidence_id:TEXT pk2 notnull
  native_session_id:TEXT notnull
  native_call_id:TEXT notnull
  root_call_id:TEXT
  parent_call_id:TEXT
  sub_call_id:TEXT
  call_event_seq:INTEGER
  result_event_seq:INTEGER
  occurrence_seq:INTEGER notnull
  tool_name:TEXT notnull
  category:TEXT notnull
  arguments_json:TEXT
  result_json:TEXT
  error_text:TEXT
  result_status:TEXT notnull
  completeness:TEXT notnull
  content_hash:TEXT
  bytes:INTEGER notnull default 0
  source_role:TEXT
  user_task_id:TEXT
  batch_id:TEXT
  activation_id:TEXT
  origin_known:INTEGER notnull default 1
  created_at:TEXT notnull
  updated_at:TEXT notnull
  causal_verified:INTEGER notnull default 0
  observed_plan_revision:INTEGER

user_tasks
  lead_session_id:TEXT pk1 notnull
  user_task_id:TEXT pk2 notnull
  status:TEXT notnull
  objective:TEXT
  created_at:TEXT notnull
  updated_at:TEXT notnull
```

`schema_migrations` logical fields: `version INTEGER PRIMARY KEY`, `applied_at TEXT NOT NULL`.

## 6. Reference and deletion-risk matrix (initial)

| Object | Protected while | Why deletion is dangerous |
| --- | --- | --- |
| Collaboration/domain row | any active/paused/stopped domain still has recovery/projection/history value | cross-domain authority collapse or history falsification。 |
| UserTask / Plan / Batch / TaskProgress | active or accepted work; acceptance references exist | false completion, lost provenance, evidence orphaning。 |
| Handoff / Activation / Continuation / ActivationContext | any continuation/reference/unknown effect remains | cross-Batch evidence and resume causality break。 |
| Approval row | pending/uncertain state or audit relevance remains | approval replay or user decision forgery risk。 |
| Effect row | intended/sent/uncertain/unsettled | crash recovery cannot distinguish performed vs not performed。 |
| Recovery case | open/uncertain/unresolved | unresolved native effect may be lost or double-executed。 |
| Tool evidence / audit event / acceptance | formal evidence, active Batch matching, unresolved causal chain | evidence causality and acceptance provenance are destroyed。 |
| Artifact object | DB row references it or late match/rebuild is allowed | content hash reference becomes missing/corrupt。 |
| Queue occurrence id sets | stopped Lead can still admit user-approved pending occurrences | replay consumed input or drop authorized user input。 |
| Native Session ids/bindings | live/resumable native sessions or historical audit | role/session identity confusion。 |

## 7. Initial observations requiring Wave 1 verification（historical entry audit）

1. **Artifact Store appears present but not wired**: repository search finds `ArtifactStore` implementation and schema rows, but no production `new ArtifactStore` call in `packages/host/src`; confirm whether large-object storage is dormant, unfinished, or instantiated indirectly.
2. **No retention implementation**: no deployment-level TTL, prune, vacuum, quota, user cleanup UI/command, backup or purge contract is present.
3. **No pre-migration backup**: migrations are forward-only; backup/restore must be designed before any schema-changing implementation.
4. **Permissions are POSIX-shaped**: `chmodSync` calls are real code, but Windows ACL/DACL behavior must be separately evidenced.
5. **Root/path canonicalization incomplete**: artifact relative paths are constrained, but canonical root identity, symlink/reparse ancestor behavior and same-file identity need platform tests.
6. **Raw evidence vs redaction tension**: authoritative evidence must not be destructively redacted, yet exports/UI/logging require bounded redaction; cleanup cannot use redaction as a substitute for retention policy.

## 8. Linux Wave 1 storage corroboration

Linux Worker final report（Lead integration: [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md)）补充：

- isolated Fusion DB directory `0700`、database/lock/WAL/SHM `0600`、owner uid/gid `1000/1000` 在 Linux ext4 上实测成立。
- WAL/`synchronous=FULL`/`foreign_keys=ON`/`busy_timeout=5000` 与 close-time checkpoint 行为实测成立。
- `node:sqlite` 无 `backup` property；存在 `serialize`/`deserialize`，生产迁移路径未调用。
- symlinked parent 被 follow；parent trust 当前属于部署边界而非强制 invariant。
- Linux lock record未使用 boot id/startTicks/cmdline；PID reuse 是可用性限制且不得解释为 same-original-writer proof。

## 9. Windows Wave 1 storage corroboration

Windows Worker final report（Lead integration: [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md)）补充：

- Windows writer-lock lane 33/33 PASS；真实 Host force-kill/restart 后 `quick_check=ok`、schema v12、30 tables、WAL recovery 可用。
- NTFS hardlink/inode witness primitives存在，directory symlink/junction 可创建；case-insensitive alias、delete-pending、rename-over-open EPERM 与 POSIX 不同。
- `chmodSync(0600/0700)` 不构成 NTFS DACL 收紧；默认 isolated profile 中未见 Everyone 宽开放 ACE，但产品主动隐私强制 NOT VERIFIED。
- deny-read lock 会 fail-closed 并保留 lock；live unrelated PID 会被保守视为 writer，证明 PID-only 的 availability false positive。
- backup/restore 仍 out of current design。

## 10. Wave 2 implementation snapshot（uncommitted）

维护者批准 D-RDR-02=B / D-RDR-03=A/C hybrid 后，Lead 在当前工作树新增了以下低层实现；它们不是完整生命周期产品流程：

1. **Pre-migration backup**：older-version database 在单写者锁内先 serialize 为一致 SQLite image，原子发布到 `backups/`，校验 quick_check/application/schema 并写 SHA-256 manifest；backup failure blocks migration。
2. **Static restore primitive**：`restorePreMigrationBackup` 要求显式 `REPLACE_EXISTING_FUSION_DATABASE` token、校验 manifest/hash/schema/integrity、拒绝 live writer、quarantine current DB/WAL/SHM 后恢复；恢复后继续业务执行的安全性仍未被证明。
3. **Orphan artifact cleanup primitive**：`inspectOrphans` 不删除；preview digest 绑定候选、引用与年龄阈值。执行依赖调用方提供最新的权威引用集和显式确认，逐项重验文件身份。SQLite Writer 事务是同步的，文件删除则是异步且不能随 SQL 回滚；最终候选的生产 wiring、崩溃恢复与一致性合同见 §11。
4. **Writer/process/path hardening**：lock record 增加 process-instance identity；database open 拒绝 final private directory symlink、db/WAL/SHM symlink（含 dangling）与 hardlinked database file。ancestor trust 与 workspace sandbox hardlink boundary 仍未关闭。

这些变化的 macOS unit evidence 已记录于 [m8-d-wave2-implementation-log.md](./m8-d-wave2-implementation-log.md)；该 Wave 2 pending 表述是历史快照，最终状态以 §11 的 final-candidate 三平台证据为准。

## 11. Final-candidate data-lifecycle update（program `9b9c064…`）

以下内容是当前候选实现合同；macOS/Linux/Windows 最终同候选证据均已形成并完成三平台 federated coverage 验证。

### 11.1 Queue occurrence retention

- 生产实现使用 `QueueOccurrenceFence`，默认上限 4096 个普通 occurrence identity。
- fence 不使用 TTL、LRU 或容量驱逐；饱和后未知的 post-Stop input 被拒绝并记录诊断，而不是遗忘旧 consumed identity。
- Stop 时仍直接快照 native queue 中真实存在的 identity；这些 identity 是独立因果证据，不因普通观察饱和而丢失。
- fence 只在插件 teardown/进程退出时整体释放。Host restart 后不从内存 fence 恢复权威；执行 admission 继续以 SQLite durable admission 为准。
- 该实现只解决进程内 replay fence 的有界生命周期，不改变 DEC-B3-14 的 native queue restart-loss 边界。

### 11.2 Cross-Batch evidence retention

- PTC evidence index 是 derived cache，不是业务权威；SQLite `tool_evidence` 与 native trusted event log 才是权威来源。
- release 以整个 Session bucket 为单位；普通 release 在 pending call 存在时拒绝。只有 Agent/Session terminal disposal 或 plugin teardown 可 `allowPending`。
- 同一 opaque `subCallId` 跨 turn/Batch 复用不再被折叠为一个对象。exact root/parent/sub identity、start/settle sequence 和 occurrence collision discriminator 共同决定 pairing；重复 settle 去重，ambiguous reused identity 不按到达顺序误配。
- released bucket 可由 trusted event stream `rehydrate`；reverse-index inconsistency fail closed，而不是猜测配对。

### 11.3 User-authorized orphan artifact cleanup

生产入口是 `/fusion cleanup-preview` 与 `/fusion cleanup-confirm <previewDigest> DELETE_PREVIEWED_ORPHAN_ARTIFACTS`。模型、Lead、Sidekick 和定时器都不能授权删除。

1. preview 在 domain queue 内生成，读取 live references、active/open batch、pending approval、uncertain recovery 和 unresolved effect；非 quiescent domain 直接拒绝。
2. preview digest 绑定 references、age policy、精确 candidate bytes identity、候选顺序、total count 和 bounded selection boundary；preview 本身写入 durable audit。
3. confirm 只接受用户复制的 lowercase SHA-256 digest 和精确 token。确认命令先在 SQLite 写入 execution intent，再执行文件删除；replay 只返回已有 terminal fact。
4. 文件 unlink 不能加入 SQLite transaction，因此实现采用 durable intent + per-candidate revalidation + terminal audit：每个候选删除前重新在 Writer authority 内检查 quiescence/reference set；任何 drift、权限失败或注入崩溃都会记录 partial outcomes 并把 intent 关闭为 failed，剩余文件不会被陈旧 preview 继续删除。controlled ENOSPC 注入证明：execution intent 无法 durable 写入时不会删除任何文件，失败事务回滚后同一用户命令只有在新的 durable intent commit 后才能执行。
5. Host 在 intent 与 terminal fact 之间崩溃时，startup recovery 只恢复已经具有 exact accepted trusted confirmation 的 intent；缺少 preview、授权或 reference set 漂移时 fail closed。Terminal audit 自身因崩溃丢失时，恢复逻辑会按同一 intent 重估当前状态，不扩大授权文件集。
6. authoritative SQLite history、approval、recovery state、control journal 和其他 domain 不由该命令删除。当前实现范围是 orphan artifact bytes，不是整域历史 purge。

### 11.4 Backup / restore boundary

- Schema 保持 v12；older-version open 在 writer lock 内先 serialize 一致 image，原子发布备份并校验 integrity/application id/schema/versioned manifest。backup failure blocks migration；orphan purge 本身不创建 backup，因此验收 oracle 中的 backup-failure 边界需要在维护者裁决中明确归属到 migration-backup 控制。
- static restore 仍需显式 `REPLACE_EXISTING_FUSION_DATABASE` token、manifest/hash/schema validation、live-writer refusal 和 current DB/WAL/SHM quarantine。
- restore 后继续业务执行不是自动安全结论；恢复后的 epoch/approval/effect/queue authority 只能按恢复点事实解释，不得视为继续执行授权。

### 11.5 Redaction boundary

- durable authoritative evidence 不改写、不破坏原文；secret-shaped canary 可以保留在 canonical evidence/operation fingerprint 中。
- operator-facing approval rendering、默认 logger buffer、in-memory diagnostic export、`/fusion status`、Host failure/route/storage/final-flush 诊断均经 `redactSecretText` 或有界 rendering。
- redaction 使 approval view incomplete 时移除 Allow affordance；不得让用户批准无法完整检查的操作。


### 11.6 Remaining recorded boundaries

- Artifact root/ancestor canonical trust、workspace pre-existing hardlink alias、真实远端 SMB/UNC 矩阵仍是 recorded platform/security boundaries；不得由本文件声称关闭。
- macOS writer process identity使用一秒级 `ps lstart`，同秒 PID reuse 是残余限制；Linux/Windows 的最终同候选验证已经通过，但该 macOS 精度残余不会因跨平台 PASS 消失。
- 当前没有 automatic retention、quota enforcement 或 authoritative SQLite history purge。任何此类能力都超出 D-RDR-02 Phase 1，需要另行维护者授权。

### 11.7 Final three-platform validation snapshot

Final program `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` now has same-candidate macOS/Linux/Windows evidence:

- full suites pass on all three platforms with zero failures (macOS 1462 passed + 1 approved skip; Linux 1462 passed + 1 registered skip; Windows 1457 passed + 6 registered conditional/platform skips);
- writer-lock/cross-process lanes pass 41/41 and 19/19 on all three platforms;
- uninstall/archive lifecycle passes 62/62 uninstall plus 97/97 archive + 1 N/A on all three platforms;
- the 15-input federated Evidence Set `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b` is PASS/ELIGIBLE with exact Incremental/Cumulative 100%×4 coverage.

These results validate the data-lifecycle implementation in the measured environments. They do not widen the scope of cleanup: automatic retention, quota enforcement, whole-domain deletion and authoritative SQLite history purge remain unimplemented and unauthorized.
