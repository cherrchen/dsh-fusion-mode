# M2 领域状态、SQLite Schema 与事务合同参考

> 状态：M2 当前实现（2026-11-28，DSH Pin `0.2.2-rc.5`）
>
> 本文是 [ADR-0007](../decisions/ADR-0007-durable-session-scoped-state.md)、[ADR-0008](../decisions/ADR-0008-storage-migration-and-lifecycle.md)、[ADR-0009](../decisions/ADR-0009-handoff-effect-journal-and-recovery.md) 与 [ADD](../architecture/dsh-fusion-preset.md) 的实现参考：记录 M2 实际落地的数据路径、表结构、身份合同、状态机、事务边界与恢复行为。计划或后续里程碑内容以路线图为准，不在此重复。

## 1. 存储与生命周期

| 项 | M2 实现 |
| :--- | :--- |
| 驱动 | Node 内置 `node:sqlite`（`DatabaseSync`），单文件、WAL、`synchronous=FULL`、`foreign_keys=ON`、`busy_timeout=5000` |
| 路径 | 默认 `$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`；`DSH_HOME` 空时使用 `~/.dsh`；profile scope 由加载器 `ctx.baseUrl` 的 `profiles/<name>` 推导，否则 `default`；部署可用 `databasePath` 覆盖（相对路径按 DSH home 解析） |
| 权限 | 私有目录 0700；数据库、`-wal`、`-shm` 文件 0600 |
| 单写者 | `<db>.lock` JSON（pid/时间/路径）。pid 存活 → 拒绝打开（`locked`）；pid 死亡 → 接管陈旧锁。close 时释放 |
| 身份标记 | `PRAGMA application_id = 0x4655534D`（"FUSM"）；打开时校验，非本插件文件拒绝 |
| 完整性 | 打开时执行 `PRAGMA quick_check`，非 `ok` 拒绝 |
| 迁移 | `schema_migrations(version, applied_at)` 单调；v1 = M1 PTC 证据表，v2 = 正式领域；逐版本独立事务，失败回滚并关闭；未知更高版本写入前拒绝 |
| 关闭 | Cordis `ctx.effect` disposer：`PRAGMA wal_checkpoint(TRUNCATE)` 后关闭并释放锁 |

失败一律抛 `StorageUnavailableError`（code `STORAGE_UNAVAILABLE`，reason 为 `directory-unavailable | open-failed | locked | corrupt | not-a-fusion-database | schema-too-new | migration-failed`）；服务捕获后进入 fail-closed 状态，不创建替代数据库。

## 2. 版本字段（不得混用）

| 字段 | 位置 | 含义 |
| :--- | :--- | :--- |
| `stateVersion` | `collaborations` | 协作聚合 CAS 版本，每次持久写入递增 |
| `planRevision` | `plans` / `batches` | Global Plan 修订号；Batch 记录其委派快照来源 |
| `revision` | `batches` / `continuations` / `acceptances` | 批次目标与约束修订 / Continuation 版本 / 验收结论版本 |
| `epoch` | `collaborations`、handoffs、effects、activation_intents | 执行资格与取消代际；Owner 变更、Stop、恢复冻结时递增 |
| `seq` | `collaborations`（审计序号）、`communications`（域内通信序号）、`audit_events`（域内事件序号） | 域内单调，永不回退 |

## 3. 表结构（v2 摘要）

所有业务表以 `lead_session_id` 为复合主键首列并外键到 `collaborations(lead_session_id)`（`ON DELETE CASCADE`）。跨实体引用（handoff ↔ activation ↔ effect ↔ continuation）以同域列 + 索引表达而不是双向外键，因为它们在同一个事务里按创建顺序写入，双向外键无法同时满足；这是 ADR-0008 记录的设计理由。

| 表 | 主键 / 关键唯一约束 | 用途 |
| :--- | :--- | :--- |
| `collaborations` | PK `lead_session_id` | 域聚合：phase、owner、epoch、stateVersion、seq、Stop Latch、活动 task/batch、pending handoff |
| `user_tasks` | PK `(lead,user_task)` | 业务 Turn（Steering 同 Turn） |
| `role_bindings` | PK `(lead,native_session)`；UNIQUE `native_session_id` | 原生 Session 的域内角色绑定；全局唯一防复用 |
| `activation_intents` | PK `(lead,activation)`；UNIQUE `native_session_id` | 首次激活预绑定：保留 Session、父 Session、路由、策略、Batch/UserTask、Handoff、epoch |
| `batches` | PK `(lead,batch)`；部分 UNIQUE `(lead,sidekick_session)` | Batch 委派快照与唯一 Sidekick 逻辑身份 |
| `plans` / `plan_tasks` | `(lead,plan)` / `(lead,plan_task)`；plan 按 user_task 唯一 | 后续 M5 的 Plan 持久化结构 |
| `communications` | PK `(lead,record)`；UNIQUE `(lead,operation_key)`、`(lead,seq)` | 会话级宽松 Pool；语义重复允许，事务重复由 operation key 消除 |
| `handoffs` | PK `(lead,handoff)`；UNIQUE `(lead,operation_key)` | 交接意图与阶段、payload hash、关联 activation/continuation |
| `effects` | PK `(lead,effect)`；UNIQUE `(lead,operation_key)` | 原生 Effect Journal：intended/sent/confirmed/failed/uncertain + receipt |
| `continuations` | PK `(lead,continuation)`；UNIQUE `(lead,batch,version)` | candidate/valid/superseded/expired/revoked 版本 |
| `repair_supplements` | PK `(lead,supplement)` | M4 的 Lead 修复增量结构 |
| `acceptances` | PK `(lead,acceptance)` | M5 的验收结论与修订绑定 |
| `approvals` | PK `(lead,approval)`；UNIQUE `(lead,native_approval_id)` | 审批关联与审计元数据（非授权 token；M2 建表，M6 写入） |
| `audit_events` | PK `(lead,seq)` | 不可变域内事件流 |
| `ptc_tool_calls` | PK `(session_id,sub_call_id)` + `lead_session_id`（v2 新增，可空） | M1 兼容的 PTC 证据；旧行归属 NULL，不向任何域公开 |

## 3A. 初始化恢复审计事件（Schema v12 内语义）

`audit_events` 是不可变域内事件流；B1-A-Closeout 在不改变 Schema v12、表结构或版本号的前提下，使用其中两个 host-internal 事件表达首次初始化恢复边界：

| `event_type` | 所有权 / 生命周期 | 事务边界 | 恢复语义 |
| --- | --- | --- | --- |
| `route.initialization-intent` | 由 Fusion Host 在真正新 Fusion Lead Session 的首次初始化中写入；同一域只应存在一个；恢复路径只读取、不改写 | 与 Lead collaboration shell/binding 同属第一个 SQLite transaction | 无 completion 时表示 interrupted initialization；恢复必须重用其中持久化的 Lead initialization candidate / explicit Sidekick default / inheritance mode，不得重新解析当前 deployment defaults |
| `route.initialization-completed` | 由 Fusion Host 在初始化提交边界写入；写入后初始化生命周期结束，不得重复初始化 | 与 effective Lead evidence、frozen Sidekick route 及相应 `route.session-configured` audit 同属第二个 SQLite transaction | completion 存在时 frozen Sidekick route 与 Lead evidence 为初始化事实；之后 Lead native selection 仍归 native authority，但不再重写 Sidekick freeze |

这些事件不是模型-facing wire contract，也不是第二套 Lead/Sidekick 配置权威；它们只是 host-internal recovery evidence。`collaboration` shell 的存在本身不代表初始化完成。malformed、缺失关键语义或无法可信重建的 intent 必须 fail-closed；不得用当前默认、当前 Lead route 或语义不明历史记录猜测。当前实现没有 audit cleanup/pruning 路径；未来若引入历史治理，必须把这些 initialization boundary events 作为恢复所需 durable facts 保留，或先提供经维护者接受的迁移/兼容方案。真正的 Legacy Session 没有这两个事件，继续走既有 legacy evidence materialization 兼容路径，不得被误分类为 interrupted initialization。

## 4. 身份与授权合同

- **域**：`leadSessionId` = 用户根 Session 的 Native Session id，不另造映射。
- **Actor**：`{ leadSessionId, sessionId, role, epoch }` 由 Host 解析：角色来自挂载 preset 行的 trusted config；Sidekick 的 lead/role 来自持久 RoleBinding；Lead 域由 Fusion preset 的根 Session 在 `agent/created` 初始化。模型参数不参与。
- **拒绝条件**：未绑定 Session、binding 角色与声明角色不一致、跨域 binding、epoch 与聚合不一致、binding 非 `live`、非当前 owner、phase 不允许、Stop/Uncertain/Paused 冻结。
- **Sidekick 认领**：`agent/created` 时按保留 Session id 精确查找 ActivationIntent，并核对 `parentSession`、preset（部署挂载时）、binding；任一不匹配则激活失败、binding 结束、写审计，不注入 continuation、不恢复审批策略。
- **证据归属**：`session/event` 的 PTC 事件只为「已绑定 Sidekick」或「已存在聚合的 Lead」写入 `lead_session_id`；其它 Session 的事件不进入 Fusion 业务库。
- **隔离**：不存在跨域查询 / 合并 / 授权 API；同 Workspace、同 Batch 字符串、同 PTC callId 均不构成共享依据。

## 5. 执行状态机

合法转移（同态写入为幂等空操作；其它组合拒绝 `INVALID_STATE`）：

| 当前 | 合法目标 |
| :--- | :--- |
| `idle` | `lead-active`、`stopping` |
| `lead-active` | `idle`、`handoff-pending`、`stopping`、`paused`、`uncertain` |
| `sidekick-active` | `handoff-pending`、`waiting-approval`、`interrupting`、`stopping`、`paused`、`uncertain` |
| `handoff-pending` | `lead-active`、`sidekick-active`、`stopping`、`uncertain` |
| `interrupting` | `lead-active`、`sidekick-active`、`handoff-pending`、`stopping`、`uncertain` |
| `waiting-approval` | `sidekick-active`、`handoff-pending`、`interrupting`、`stopping`、`uncertain` |
| `paused` | `lead-active`、`sidekick-active`、`stopping`、`uncertain` |
| `stopping` | `stopped`、`uncertain` |
| `stopped` | —（永久，直到未来用户恢复流程） |
| `uncertain` | `stopped`（用户 Stop 仍可落锁） |

M2 实际使用的状态：`idle` → `lead-active`（turn/start 或首个业务命令）、`handoff-pending`（prepare）、`sidekick-active`（commit）、`waiting-approval`（原生 `approval/asked` → `approval/decided`）、`stopped`（Stop）、`uncertain`（恢复冻结）。`interrupting/paused/stopping` 的完整业务工作流属于 M6，但状态与转移合同已冻结。

## 6. Handoff 与 Effect 状态机

```text
prepared ──安全边界成功──▶ committed ──原生回执──▶ delivered
    │                          │
    ├──外层失败/Stop──▶ rejected│
    └──Stop/清理──────▶ cancelled
committed ──恢复未知──▶ uncertain
```

| Effect state | 含义 | 允许的后续 |
| :--- | :--- | :--- |
| `intended` | 事务已记录，尚未尝试原生调用 | `sent` / `failed` |
| `sent` | 写前标记已提交，原生调用已发起 | `confirmed` / `failed` / `uncertain` |
| `confirmed` | 已取得可信原生回执 | 终态 |
| `failed` | 可证明未成功（含恢复时 `intended`） | 终态 |
| `uncertain` | 无法核验结果（含恢复时 `sent`） | 仅用户恢复流程（M6） |

**事务边界**

1. prepare 命令：校验 → 写 UserTask（如需）/Batch/Continuation（如需）/ActivationIntent/RoleBinding/Handoff → 聚合置 `handoff-pending`、owner=NULL → Audit。（同步、短）
2. 边界命令（`tools/result`）：写 committed / owner / epoch / batch / effect(intended) / audit，或写 rejected / cancelled + 恢复 owner / epoch。（同步、短）
3. 原生启动：begin 命令把 effect 标 `sent` → 事务外调用 `subagents.startActivation` → receipt 命令确认 effect/activation/handoff；拒绝则回滚 owner 并取消。
4. 完成交付：settle 命令写 `deliver-completion` intended→sent → 事务外 `followup` → receipt 命令确认。
5. Stop：单事务写 Latch/冻结/过期化（见 ADR-0009），事务外取消原生句柄。

## 7. 幂等

- Operation Key = SHA-256(`kind ✚ leadSessionId ✚ sourceSessionId ✚ rootCallId ✚ callId`)，PTC 内层 `callId` 即 `subCallId`。
- 表级唯一约束 `(lead_session_id, operation_key)` 保证并发安全；重复提交返回既有记录；同 Key 不同 payload → `CONFLICT`。
- Effect Operation Key 由 Handoff Operation Key 与 Effect 类型派生，确保同一原生操作不会产生第二个 Effect。
- 重启后幂等边界仍有效（跨进程实验验证：communication / handoff 重放返回原记录，行数不变）。

## 8. 恢复矩阵

| 重启前状态 | 恢复结果 | 动作 |
| :--- | :--- | :--- |
| `idle` / `lead-active` / `paused`，无未决 Effect | 保留（clean） | 结束旧 Sidekick binding；不唤醒模型 |
| 用户已 Stop | `stopped` | 保持 Latch；intended Effect → failed，sent → uncertain |
| prepared Handoff / 未完成事务 | `lead-active`（或冻结） | Handoff → rejected；Activation → cancelled；Batch → cancelled；Epoch+1 |
| Handoff committed，start Effect `intended` | clean / `lead-active` | 可证明未发送：effect → failed，activation cancelled |
| Handoff committed，start Effect `sent` | `uncertain` | effect → uncertain；Handoff → uncertain；owner=NULL；Epoch+1；不重放 |
| `sidekick-active` / `waiting-approval` / `interrupting` | `uncertain` | 旧 Sidekick 不能假定存活；冻结冲突操作 |
| completion committed 但未投递 | `lead-active` | Handoff → cancelled + 审计；不自动唤醒 Lead |
| 数据库不可读 / 版本过新 / 损坏 | 拒绝装配 | `STORAGE_UNAVAILABLE`；Fusion 业务全部拒绝；非 Fusion 模式不受影响 |

## 9. 查询与投影

- Repository 只提供 scoped read 与 scoped transaction；跨域唯一的全局读取是启动恢复与 authority 投影使用的 `listCollaborations()`、`findRoleBindingBySession()`、`findActivationBySession()`（全局唯一身份），后者仅由受信的 `agent/created` 路径调用。模型可见工具没有跨域查询入口。
- 进程内 authority projection（owner/epoch/phase/Stop）是已提交状态缓存，用于工具 Guard 与 pre-execute；每次提交后刷新，重启时从 SQLite 重建。
- 客户端视图（`FusionModeView`）只读投影，不触发模型请求。

## 10. 已知限制

- 路径解析复制了 `dshHomePath()` 的文档优先级，而非直接调用该 helper（见 ADR-0008 §7）。
- 单写者锁是 pid 文件 + 存活探测，不是内核租约；pid 复用为理论边角。
- 恢复不枚举/校验原生 Session 日志，也不自动恢复 Agent；原生 Session 身份核对依赖 M3/M6 的会话查询能力。
- `approvals` 表在 M2 只建立结构与类型，不写入（M6）。
- `plans`/`plan_tasks`/`acceptances`/`repair_supplements` 只建立持久化结构与类型，业务工作流属于 M4/M5。
- 数据库是单 Host 单文件；多 Host/远程部署、Windows/Linux 未验证。
