# M8-D Storage & Data Inventory（D0 审计快照）

> 状态：**INITIAL / WAVE 1 AUDIT**。本文件盘点 entry HEAD `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` 的 Fusion 存储位置、数据权威、敏感类别、引用/删除风险与 Schema v12 字段。它不是保留政策裁决；任何生产删除必须等待 D-RDR-02。

## 1. Storage locations

| Store | Location / identity | Authority | Current permission behavior | Notes |
| --- | --- | --- | --- | --- |
| SQLite database | default `$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`；`databasePath` config 可给绝对路径或相对 `$DSH_HOME` | **唯一 Fusion business-state authority** | parent mkdir/chmod `0700`；db/WAL/SHM chmod `0600` | POSIX 语义已写入代码；Windows ACL 尚未证明。 |
| Write lock | `<database>.lock` | single-writer ownership record | temp `0600` + hardlink publish | JSON `{pid,nonce,startedAt,databasePath,processInstanceId?}`；不是业务权威。Wave 2 local implementation新增 process-instance identity，但三平台复验未完成。 |
| Takeover marker | `<database>.lock.takeover` | stale cleanup single-writer marker | temp `0600` + hardlink publish | existing marker blocks automatic takeover。 |
| Witness hardlink | `<database>.lock.witness-<uuid>` transient | stale-lock inode verification | same directory | transient；异常残留需检查但非所有权记录。 |
| SQLite WAL/SHM | `<database>-wal`, `<database>-shm` | SQLite durability implementation | chmod `0600` when present | backup 必须包含一致 SQLite 语义，不能简单复制活跃文件。 |
| Artifact object tree | ArtifactStore root 下 `sha256/<xx>/<hash><ext>` | content-addressed bytes; DB rows record references | temp/object dirs attempt `0700`, file `0600` | 当前搜索未发现生产 service wiring；root 来源/生命周期待确认。 |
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
| Artifact bytes | content-addressed object files | arbitrary large payload sensitivity | hash integrity; no encryption; production wiring unclear。 |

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

Current lifecycle concern:

- these sets are not durable across Host restart；
- no production TTL/LRU/capacity deletion exists；
- naive deletion can either replay consumed input or drop still-authorized queue occurrences；
- therefore M8-D must design bounded retention from causality, not simple age/size eviction。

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

## 7. Initial observations requiring Wave 1 verification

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
3. **Orphan artifact cleanup primitive**：`inspectOrphans` 不删除；preview token 绑定 exact candidates/references/age policy；execute 只删除 identity unchanged 且仍无引用的文件，protected/changed outcomes deterministic。尚无生产 wiring、可信用户 UI、durable audit 或自动 retention。
4. **Writer/process/path hardening**：lock record 增加 process-instance identity；database open 拒绝 final private directory symlink、db/WAL/SHM symlink（含 dangling）与 hardlinked database file。ancestor trust 与 workspace sandbox hardlink boundary 仍未关闭。

这些变化的 macOS unit evidence 已记录于 [m8-d-wave2-implementation-log.md](./m8-d-wave2-implementation-log.md)；Linux/Windows Wave 2 revalidation pending。
