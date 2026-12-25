# M7 协作状态、SQLite v12 与 Projection Wire v2 扩展

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-STATE-SCHEMA |
| 状态 | 当前 Schema 为 **v12**（CMRR CC 内容代际与证据因果证明，见 §6.6）；M7 Implementation（M7-B～G）实现参考；M7-IRF（2026-12-01）把部署默认改为原生插件配置、把 Session 配置固定为冻结快照；M7 Final Closeout（2026-12-01）只细化既有字段的运行时行为，当时 Schema 仍 v10、wire 仍 v2。M7 Foundation 的 v7～v9 与 wire v2 历史见 [Foundation 验证报告 §12](./m7-foundation-verification-report.md) |
| 适用版本 | 插件 `v0.0.0`（未发版）；DSH 精确 `0.2.2-rc.5` |
| 依据 | [M7 Client 技术架构](../architecture/m7-client-technical-design.md)、[能力矩阵](./m7-native-client-capability-matrix.md) |
| 权威 | SQLite 仍是 Fusion 业务状态唯一权威；原生 Session Projection 是唯一读通道；`/fusion` 是唯一可信会话命令通道；部署默认的唯一权威是插件原生配置（原生 settings 文档，经 `plugins.bundle.config` 编辑） |

本文只记录 M7 新增/扩展的持久化与 wire 字段，不重写 v1～v9 历史。v1～v9 的迁移语义见各里程碑 schema 文档与 [Foundation 验证报告 §12](./m7-foundation-verification-report.md)。

## 1. SQLite Schema v11

本节记录 v11 引入时的状态（历史）：当时 `FUSION_SCHEMA_VERSION = 11`。CMRR（2026-12-01）的 v11 是在 v10 之上的单调追加迁移，只新增
一列：`task_progress.task_revision INTEGER`（可空）。它记录一次 progress 操作自己产生的任务
内容版本，使旧操作的幂等重放能返回**原始**结果而不是读取当前任务头。历史行为 NULL，表示其原始
结果无法证明；重放这类行时保守回落到当前头，绝不臆造版本。除该列外，v1～v10 已提交表结构不变。

v10 是单调追加迁移，不修改 v1～v9 已提交表结构：

```sql
CREATE TABLE IF NOT EXISTS fusion_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 1.1 M7-IRF 之后 `fusion_settings` 的地位

M7-B～G 曾把部署级 Lead/Sidekick 默认路由写在 `fusion_settings` 的 `routing.default.*` 键下。M7-IRF 依据维护者决策把部署默认迁到原生插件配置：`fusion_settings` 不再是全局模型默认的权威，也不再被读取。表与迁移保持不变（Schema 仍是 v10，历史数据库可打开），但已写入的 `routing.default.*` 键不参与解析、不回写、不迁移为历史 Session 配置——那样会凭空伪造历史配置。

| 数据 | 权威 | 说明 |
| :--- | :--- | :--- |
| 部署默认（Lead/Sidekick Model + Effort、UI 偏好） | 插件原生配置（loader 行 `dsh-fusion-preset-service` 的 `Config`，volatile 字段） | 由原生 settings 写路径持久化到 Profile；Host 从运行中的 volatile 配置引用读取，不再有第二份持久化 |
| 每个 Lead Session 的两角色配置快照 | v8 `route_overrides`（每域每角色一行） | Lead Session 首次被 Host 观察时冻结；`/fusion route` 显式修改；`/fusion route-reset` 用当前部署默认覆盖 |
| Activation 实际采用的路由 | v3 Activation 路由快照 | 执行与审计事实；不能被后续配置修改重写 |

语义约束：

1. **三层配置严格分离**：Deployment Defaults（未来 Session）／Session Configuration（本 Session 冻结快照）／Activation Route（在途执行代际事实）。修改任一上层都不回写下层。
2. **创建时冻结**：新 Lead Session 被观察（`bindAgent`）时，把当时合法的 Lead/Sidekick 默认解析为具体值写入 `route_overrides`；Sidekick 默认缺失时按既有继承合同继承 Lead 快照（其次是声明式 `routing.sidekick`）。旧 Session 首次观察时以可解释的保守证据补齐：Lead 用记录的 binding route，Sidekick 用最近一次 activation route，无则继承 Lead 快照；从不读取当前部署默认来重建历史。
3. **Session 内解析唯一**：新 Batch 的 Sidekick、Same-Batch Resume/Rework、Lead 下一合法请求都只读该 Session 快照；没有回落到全局默认的路径，缺失快照时明确报错要求重新配置。
4. **Reset 是复制不是删除**：`/fusion route-reset` 读取当前部署默认（缺失角色按原生解析合同取当前 Lead 选择/Sidekick 继承），校验后覆盖写入该 Session 的两个角色快照；不会让 Session 回到动态跟随默认。Reset 与 `/fusion route <role>` 使用同一 live-Agent 生效合同：Lead 与当前驻留 Sidekick 都应用到各自下一次合法模型请求，不中断在途请求/工具/审批；无驻留 Agent 的角色在下一次 activation 生效。
5. **不可用配置不静默替换**：模型/Effort 不被原生 registry 接受时命令拒绝并给出原因；用户明确配置但不可用的 Lead 默认原样冻结为 Session 配置，请求在 provider I/O 之前以原生错误显式失败（零替代请求、零替代 Session），经原生设置或模型菜单纠正后同一 Session 继续执行；不可用的 Sidekick 默认同样按配置冻结，并在首次委派时明确失败。
6. **迁移失败回滚**：v10 与其他迁移一样在独立事务中执行；更旧的构建打开 v10 数据库时以 `FusionSchemaTooNewError` 拒绝写入。
7. **历史数据兼容**：v9 数据库迁移到 v10 只新增空表；不读取、不重写任何既有行。

## 2. Projection Wire v2 的最小扩展

Wire 主版本保持 `schemaVersion = 2`。新增字段是向后兼容的追加：Host 新值始终携带这些字段；回放旧记录（缺少字段）时共享 validator 归一化为空值，不把缺失解释为其他 Session 的数据。

| 字段 | 类型 | 语义 | 旧记录归一化 |
| :--- | :--- | :--- | :--- |
| `sidekickHistory` | `FusionSidekickEntry[]`，最多 20，按 `boundAt` 升序 | 该域真实创建过的 Sidekick 身份（`sessionId`/`batchId`/`state`/`boundAt`/`endedAt`）。客户端历史选择器的唯一数据源；地址本身不是授权 | 缺失 → `[]` |
| `defaultRouting` | `{ lead: Route \| null, sidekick: Route \| null }` | 当前部署默认（只读；来自原生插件配置）。模型菜单不再渲染它，只用于兼容旧记录与诊断 | 缺失 → 双 null |
| `plan.tasks` | `{ taskId, title, status }[]`，最多 40 | 只读任务列表，供折叠条展开；计数仍以 `accepted`/`total` 为准 | 缺失 → `[]` |
| `routing` | `{ lead: Route \| null, sidekick: Route \| null }` | M7-IRF 起表示该 Session 的冻结配置（下一合法请求将使用的 Model/Effort），不再是实时在途请求的模型；在途模型只在统计中展示 | — |
| `statsAggregate` | `FusionStatsAggregate \| null` | Host 对**所有无 live Agent 的 Sidekick Session**（binding `retained`/`ended`）做的有界原生统计折叠（`sessions`/`counted`/`sessionStats`/`tokensComplete`/`totals`/`models`）。客户端只再加当前 live Sidekick；两个作用域不相交，因此刷新后总数不丢也不重复累计，缺失即 `partial`，不伪造零值 | 缺失 → `null` |
| `statsAggregate.statsComplete` | `boolean` | 覆盖完整性标记：`true` 表示每个被折叠 Session 都贡献了 `sessionStats` 计数（`sessionStats` 本身只表示至少一个 Session 可读）；Host 作用域迁移会让 Aggregate 整体失效为 `null`。Client 以它和自身可读范围计算逐指标覆盖，Lead 统计缺失时整体不得 `complete` | 缺失 → `false`（旧记录不能证明完整覆盖）；非布尔值使 Aggregate 校验失败 |
| `sessionArchived` | `boolean` | 原生 workspace 归档集中的状态。归档中的 Lead 不提供 Fusion 控制；恢复会话后再显式 Resume | 缺失 → `false` |

不变量：

1. `stateVersion` 仍是业务聚合版本；`projectionRevision` 仍是发布顺序版本；两者都不因上述只读字段改变语义。
2. 每条历史条目必须来自持久化 `role_bindings`（`role='sidekick'`），不从 UI 记录反推；`state` 取值 `created/live/retained/ended`。
3. 客户端只用 `sidekickHistory` 判定该 Session 是否为本域真实创建过的 Sidekick；普通 Agent Team 子会话（即使 Native Parent 相同）不在列表中，因此不能打开 Fusion 工作台。
4. `plan.tasks` 只读；`accepted` 计数只统计正式 `accepted` 任务，`implemented`/待验收不计入；被取消/替代的任务不进入分母。
5. `statsAggregate` 覆盖所有非 live Sidekick Session，客户端只额外读取当前 live Sidekick；两者作用域严格不相交，客户端不得再累加已折叠的历史身份。缺失数据保持 `null`/`undefined`，不写成 0；刷新页面不得改变完整覆盖下的总数。
6. `sessionArchived` 是原生 workspace 的事实镜像，不是 Fusion 控制资格；执行资格仍由原生 pre-step 归档门禁与 Host 事务共同决定。
7. 任何新字段都不含通信池全文、Continuation Prompt、Effect Journal、原始工具结果或模型上下文。

## 3. 语义去重与兼容

- Host 端语义去重排除 `updatedAt` 与 `projectionRevision`；新增字段参与比较，因此历史/计划/默认值/统计变化会正常发布新 revision。
- Host fold 与 Client Store 复用同一个 `parseFusionProjectionView`；旧记录缺字段时归一化为空值，不使整条投影失效。
- 持久化记录仍是 log-only `plugin:fusion/projection`，永不进入模型上下文。

## 4. 与旧证据的关系

- v7（approval occurrence）、v8（`route_overrides`）、v9（`operation_summary`）表结构不变；M7-IRF 只扩展 `route_overrides` 的使用语义（创建时冻结 / Reset 覆盖），并停止把 `fusion_settings` 当全局默认权威。
- M6/M7 Foundation/M7 Implementation 的迁移与回滚证据继续有效；M7-IRF 的新鲜证据见 [M7 验证报告](./m7-verification-report.md) 的 IRF 章节。
- M7 Final Closeout（2026-12-01）不改变 v7～v10 任何表结构：`route_overrides`、`statsAggregate` 与审批状态的行为细化见 §5；`statsComplete` 是 Projection wire v2 的追加字段，不回写 SQLite。

## 5. M7 Final Closeout（2026-12-01）行为补充

本轮不新增 Schema 版本（仍 v10）、不改变 Projection wire 版本（仍 v2）、不新增 SQLite 表/列；以下只是既有字段语义的细化。

- **`route_overrides`（FC-01/02）**：`/fusion route-reset` 与 `/fusion route <role>` 使用同一 live-Agent 生效合同——Lead 与当前驻留 Sidekick 都应用到各自下一次合法模型请求，不中断在途请求/工具/审批，不新建 Activation/Handoff/请求；Sidekick 目标取真正驻留的 Agent。用户明确配置但不可用的 Lead 默认不再被替换为原生模型，配置原样冻结，请求在 provider I/O 之前显式失败，纠正后同一 Session 继续执行。快照仍是创建时冻结、Reset 复制当前部署默认。
- **`statsAggregate`（FC-03）**：Host 折叠以折叠开始时的 durable scope signature（每个绑定 `nativeSessionId + lifecycle`）为身份并在提交前复核，配合 fold generation 与 in-flight 围栏；作用域迁移立即让已提交 Aggregate 失效（发布 `statsAggregate: null`），旧折叠、迟到与 dispose 后结果被丢弃。`statsComplete` 是 wire v2 的向后兼容覆盖标记（旧记录归一化为 `false`），表示每个被折叠 Session 都贡献了 `sessionStats` 计数；Client 逐指标、逐 Session 计算真实覆盖，Lead 统计缺失时整体不 `complete`，Cache Ratio/Decode Rate 只在覆盖匹配时计算。**`statsComplete` 不属于 SQLite**，没有迁移。
- **审批与归档（FC-05）**：归档 stop 在 durable Pause 未持久化时执行运行时保守撤回（取消 Lead/Activation/Subagent、settle held approvals、清理 staged/nudge、抑制该域自动 fallback report），不写永久 Stop latch、不写 durable pause、不伪造 settled；插件 fiber unload 时 `held-approvals` effect 把全部 held approvals settle 为 `cancelled`，durable `approvals.state` 保持 `pending` 且不发布投影。两者都不改 `approvals`/`collaborations` 表结构，未知状态仍由下次启动 recovery 处理。

## 6. CMRR（2026-12-01）数据合同补充

本轮把 Schema 从 v10 提升到 **v11**（新增 `task_progress.task_revision`），Projection wire
仍为 **v2**（无新字段）。

### 6.1 v11 迁移

| 项 | 内容 |
|---|---|
| 迁移 | `applyV11`：`ALTER TABLE task_progress ADD COLUMN task_revision INTEGER;` |
| 保留历史 | 只加列，不重写任何既有行；历史行该列保持 NULL |
| 确定性 | 新写入行总是记录该次 transition 产生的 `nextRevision`（即使状态未变化也记录当前 revision） |
| 回滚 | 与其他迁移相同：单事务内执行，失败 ROLLBACK；更旧构建以 `FusionSchemaTooNewError` 拒绝 |
| 未知版本 | 不重置、不重建数据库；版本高于本构建时拒绝打开 |

### 6.2 原生效果状态扩展

`EffectState` 增加 `acknowledged`（无表结构变化，状态列本就是 TEXT）：

| 状态 | 含义 |
|---|---|
| `intended` | 已写意图、尚未发送 |
| `sent` | 已发送、尚无回执 |
| `confirmed` | 已确认的原生结果 |
| `failed` | 可证明未发送/已失败 |
| `uncertain` | 回执丢失，客观结果未知且**尚未**被用户确认 |
| `acknowledged` | 同一客观未知事实，但用户已通过 Recovery Case 确认了该**决策** |

`acknowledged` 不是 `confirmed`：它只表示决策已解决。启动恢复只把 `uncertain` 视为未决事实；
`acknowledged` 不会在第二次重启时重新冻结域或重复创建 Case，也不会永久禁止后续合法
Pause/Resume 周期。`resumeTx` 仍防御性拒绝仍存在 `sent`/`uncertain` Effect 的域。

### 6.3 验收类型扩展

`AcceptanceRecord.kind` 增加 `task`：Lead 在同一个 Global Acceptance 事务中对自己实施的
plan task 做结构化验收。`acceptances` 表结构不变；任务验收行 `batchId = null`、
`planRevision` = 被判定的 plan 版本、`revision` = 同一版本，幂等键为
`<原生 operationKey>#task#<taskId>`。`kind='task'` 不参与 batch/global 的 criterion 复验边界
计算，因此不会污染既有复验语义。

### 6.4 证据与归属

- 结果事件身份 = `(native_session_id, native_call_id, result_event_seq)`；配对前先查该三元组是否
  已结算，重放结果直接丢弃。
- 结果只与 `call_event_seq <= result_event_seq` 的 pending occurrence 配对。
- 无法配对的结果保留为独立证据行，`origin_known = 0` 且 task/batch/activation 全空；不再用结果
  到达时的当前 binding 归属。
- 不新增索引或约束：既有 `tool_evidence_occurrence_unique` 已覆盖查询路径。

### 6.5 Projection wire v2

`ApprovalView.operationSummary` 的**语义**扩展为按原生工具语义产生的多行事实
（`label: value`，bash 含真实 workdir、`run_code` 含 program 与 sandbox scope）；字段名、
类型与向后兼容规则不变。旧记录仍是单行字符串，客户端按行渲染即可。历史 Token 折叠改读真实
扁平 wire 由共享 `normalizeTokenUsage` 完成，属于读取规范化，不改变 wire。

### 6.6 Schema v12：内容代际与证据因果证明（CMRR CC）

CMRR CC 把 Schema 从 v11 提升到 **v12**，仍是单调追加迁移，不改写任何既有行。
设计权威见 [cmrr-cc-plan-acceptance.md](../architecture/cmrr-cc-plan-acceptance.md)。

| 列 | 含义 |
|---|---|
| `plan_tasks.content_revision` | 任务内容的语义代际：语义编辑（含 A→B→A 回退）总是产生新代际；无关修订保持不变。迁移留下 NULL，合格旧批次的首个新 Sidekick Progress 可以把有不可变快照证明的世代写入当前任务 |
| `task_progress.content_revision` | 该次 status transition 所证明的内容代际；只有匹配当前代际的最新 progress 才证明实施 |
| `acceptances.task_content_json` | v12 起 pass 验收持久化被判定的任务内容快照（exact generation），供验收资格重判；历史行 NULL |
| `tool_evidence.causal_verified` | 该证据是否有持久化因果证明（call 期归属 + turn 证明配对）。`NOT NULL DEFAULT 0`；迁移绝不把旧行猜测为可信，`origin_known = 1` 本身不是因果证明 |
| `tool_evidence.observed_plan_revision` | call 发生时同步捕获的 owning Plan 版本；upsert 冲突只更新 `causal_verified`，不改写首次观察版本。历史行 NULL |

验收资格的唯一权威是 `taskAcceptanceQualifies`：`accepted` 行只有在证据 `originKnown && causalVerified`、
exact generation、exact batch/Lead 归属与依赖递归全部成立时才冻结内容；不再成立的历史验收保持可审计，
但投影子图读回 `pending`，且不再阻止诚实的语义修订。

CMRR-CC-TC 的旧批次连续性证明和历史全局通过处置复用 v12 的现有列与审计事件，详见[任务与验收资格合同](../architecture/cmrr-cc-plan-acceptance.md#状态与事务)。迁移本身不填充世代，旧 Progress 和 Acceptance 行均保持原样。
