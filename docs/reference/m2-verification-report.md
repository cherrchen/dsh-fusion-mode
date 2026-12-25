# M2 领域状态与事务持久化 — 验证报告

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M2（领域状态与事务持久化） |
| 版本基线 | DSH `0.2.2-rc.5`（开发 Pin；最低目标 `0.2.2-rc.1`），Node `24.18.0`，pnpm `11.25.0` |
| 参考 HEAD | `43b6dcb`（M1 完成提交）；M2 交付为工作树变更，未提交、未发布 |
| 结论 | **G2 通过（含明示限制）**：正式生产业务状态由私有 SQLite 权威管理；Session 隔离、可信 Actor、迁移/故障注入、Handoff 安全边界、幂等、Fail Closed、跨进程恢复正例与 Uncertain 负例均通过；限制集中在“跨进程实验不恢复 Native Agent 生命周期”“路径解析未直接调用 `dshHomePath`”“真实模型/Windows/Linux 未验证”以及 M3～M7 的明确范围 |
| 证据索引 | [m2-evidence-index.md](./m2-evidence-index.md) |
| 状态与 Schema 参考 | [m2-state-schema.md](./m2-state-schema.md) |
| 决策记录 | [ADR-0007](../decisions/ADR-0007-durable-session-scoped-state.md)～[ADR-0009](../decisions/ADR-0009-handoff-effect-journal-and-recovery.md) |

## 1. 结论摘要

1. **SQLite 成为唯一权威。** 生产装配在数据库无法打开/迁移/写入时进入 fail-closed，Fusion 业务操作全部拒绝，非 Fusion 模式不受影响；不存在内存降级路径。业务记录全部带可信 `lead_session_id`，所有查询与事务按域作用域化。
2. **Session 永久隔离与可信 Actor 成立。** 同一 Workspace、相同 Batch/业务 ID、相同 PTC rootCallId 的两个 Lead Session 互不可见；未绑定 Sidekick、角色不符、父 Session/Preset 不匹配的激活被拒绝；模型参数不参与授权。
3. **迁移与故障注入通过。** 新库初始化、M1 v1 → M2 v2 迁移保留旧证据且不猜测归属、重复打开不重复迁移、未知更高版本拒绝、损坏/异种数据库拒绝、迁移中途失败回滚；在真实 SQLite 事务内注入故障时 Handoff/Owner/Epoch/Activation/Effect/Audit 无部分提交。
4. **Handoff 安全边界与原子提交成立。** 工具回调只写 prepared 并冻结源执行资格；外层 root `tools/result` 成功才原子提交 Owner/Epoch/Effect；外层失败拒绝 Intent、不启动目标、不产生额外源请求；E2 断言目标在源边界之后才启动。
5. **Stop / Epoch / Uncertain 成立。** Stop 在独立短事务持久落锁并递增 Epoch；旧 Epoch、旧回调、迟到结果不能恢复旧任务；等待审批时 Stop 不被命令队列阻塞；数据库不可写时仍执行原生取消但返回 `persisted=false`。
6. **幂等与恢复成立。** Operation Key 绑定真实原生调用发生标识；重复投递返回既有结果、同 Key 异 payload 拒绝；跨进程重启后幂等边界仍有效。恢复对干净域保留视图、对 Stop 域保持 stopped、对已发送未回执的 Effect 与旧 Sidekick 域冻结为 uncertain，不重放、不自动唤醒。
7. **M1 原生集成回归通过。** 15 个既有测试文件、E2 原生 testkit 11→13 个用例、真实 Web Host E3 33/33 断言、组合/打包冒烟与全部工程门禁保持通过。

## 2. 环境与基线

| 项 | 值 |
| :--- | :--- |
| 仓库 | `dsh-fusion-preset`（pnpm workspace：contracts / host / client / bundle） |
| DSH 开发 Pin | `0.2.2-rc.5`（`peerDependencies` 仅精确 `0.2.2-rc.1 \|\| 0.2.2-rc.5`，由 `compat:check` 强制） |
| Node / pnpm | `24.18.0` / `11.25.0` |
| 宿主平台 | macOS（arm64）；浏览器：Google Chrome headless + CDP |
| 模型请求 | 全部为本地 scripted provider；无真实 Provider 调用、无收费请求 |
| 上游修改 | 无。全部交付为 out-of-tree 插件 |
| M1 基线（本次开始前实跑） | `pnpm build && pnpm test`：15 文件、88 passed / 1 skipped（见 `evidence/m2/baseline/`） |

## 3. M2-A～F 完成情况

| 工作包 | 内容 | 主要产出 | 状态 |
| :--- | :--- | :--- | :--- |
| M2-A | 源码审计、状态来源清单、领域合同与错误码 | `packages/contracts/src/{ids,domain,errors}.ts`；E0 审计 `evidence/m2/e0/m2a-state-source-audit.md` | 完成 |
| M2-B | SQLite 数据库、v1→v2 迁移、Fail Closed、权限、单写者锁、生命周期 | `packages/host/src/infrastructure/persistence/sqlite/{database,migrations}.ts` | 完成 |
| M2-C | 作用域 Repository、可信 Actor/Binding、永久隔离 | `.../fusion-store.ts`、`domain/execution.ts`、`service.ts` 的 actor/claim 路径 | 完成 |
| M2-D | 单域命令队列、ExecutionState、Handoff Journal、原子事务、Audit | `application/command-queue.ts`、`coordinator.ts`、`domain/handoff.ts` | 完成 |
| M2-E | Operation Key 幂等、Effect Journal、保守恢复、Uncertain | `domain/identity.ts`、`.../recovery.ts`、`scripts/m2/*` | 完成 |
| M2-F | M1 接线迁移、Communication/Evidence 持久化、G2 综合验收与文档 | `service.ts`、`tools.ts`、测试、报告、ADR、参考文档 | 完成 |

源码审计确认的 M1 状态一致性问题（全部 14 项 CONFIRMED、1 项 PARTIAL）均已在 M2 处理；逐条核验与状态来源分类见 E0 审计文件与 [m2-state-schema.md](./m2-state-schema.md)。

## 4. G2 验收矩阵

| 编号 | 验收要求 | 结果 | 证据 |
| :--- | :--- | :--- | :--- |
| G2-01 | 合法/非法状态转移；未绑定 Sidekick 拒绝；错误父 Session/Preset/Batch 拒绝；终态 Batch 不复活；不信任模型 Actor | PASS | `tests/unit/coordinator.spec.ts`：reserves/rejects identity claim、refuses unbound Session and role disagreement、terminal batch；`packages/host/src/domain/handoff.ts` 状态机 |
| G2-02 | 双 Lead Session 同 Workspace/同 Batch/同 rootCallId 永久隔离；Stop A 不影响 B；无跨域入口 | PASS | `tests/unit/coordinator.spec.ts`（keeps two Lead Sessions permanently separate）、`tests/unit/m2-persistence.spec.ts`（same native call ids across domains） |
| G2-03 | 新库初始化；v1→v2 迁移保留旧证据；重复打开不重复迁移；迁移失败回滚；未知版本拒绝；损坏拒绝；失败关闭资源 | PASS | `tests/unit/sqlite.spec.ts`（10 用例）；E1 日志见证据索引 |
| G2-04 | 关键事务故障注入下无部分提交（Handoff/Owner/Epoch/Activation/Continuation/Effect/Audit） | PASS | `tests/unit/coordinator.spec.ts`（真实 SQLite 事务内 Proxy 注入 `insertEffect`/`insertAuditEvent` 失败后回滚）、`tests/unit/sqlite.spec.ts`（事务回滚） |
| G2-05 | 真实 Native Testkit：正常/失败/重复 Handoff；安全边界前不启动；重复不建 Agent；跨 Session 不串线；失败不切 Owner；过期回调不执行 | PASS | `tests/native/handoff.spec.ts`（4 用例）；`tests/native/ptc-integration.spec.ts` |
| G2-06 | Stop 原子更新状态与 Epoch；旧 Epoch 拒绝；待启动不唤醒；迟到结果不复活；等待审批/Effect 时 Stop 不被阻塞；A/B 独立 | PASS | `tests/native/stop.spec.ts`（2 用例）、`tests/native/approval.spec.ts`（waiting-approval 相位）、`tests/unit/m2-persistence.spec.ts`（Stop 跨重启） |
| G2-07 | 同 Operation 幂等；同 Key 异 payload 冲突；重复事件不重复 Effect；语义重复通信允许；重启后幂等仍有效 | PASS | `tests/unit/coordinator.spec.ts`、`tests/unit/m2-persistence.spec.ts`（restart replay）、跨进程 verify（communication/handoff replay） |
| G2-08 | 真实跨进程恢复正例（两个先后独立进程、同一数据目录） | PASS | `pnpm e2e:m2` → `evidence/m2/g2-08-09/m2-cross-process-2026-11-28T13-29-52-567Z/`（9 个真实进程，19/19 断言） |
| G2-09 | 真实跨进程 Uncertain 负例 + 已 Stop 任务不复活 | PASS | 同上：`crash` 与 `stop-then-crash` 进程 SIGKILL，验证进程识别未决 Effect、不重放、无重复 Activation、冻结 uncertain；Stop Latch 跨进程保持 |
| G2-10 | 数据路径不可用/权限/高版本/损坏/关键事务失败 → Fail Closed；非 Fusion 不受影响 | PASS | `tests/unit/fail-closed.spec.ts`、`tests/native/fail-closed.spec.ts`（Fusion 拒绝 + 普通 Session 正常执行原生工具） |
| G2-11 | M1 功能回归：Preset 注册、模式隔离、双角色 PTC、证据配对、预绑定、System Prompt、审批、Stop、Client、打包 | PASS | E2：13/13 native 用例；E3：33/33（真实 Web Host + 浏览器）；`pnpm smoke` 32/32、`pnpm pack:check`、`pnpm smoke:packed` 32/32 |

## 5. 数据库迁移证据

`tests/unit/sqlite.spec.ts` 在真实临时目录上覆盖：

1. **新库初始化**：自动创建 0700 私有目录与 0600 文件，`schema_migrations` 记录 `[1,2]`，`PRAGMA application_id` 为本插件值。
2. **M1 v1 迁移**：手工构造 M1 v1 数据库（含一行 PTC 证据）→ 打开后版本 2，旧行保留、`lead_session_id` 为 NULL、`FusionStore.listEvidence(任意域)` 返回空（不向任何域公开）。
3. **重复打开**：第二次打开 `appliedMigrations === []`，版本仍为 2。
4. **未知新版本**：插入 version 99 → 打开抛 `StorageUnavailableError(schema-too-new)`，文件版本仍为 99（未写入）。
5. **损坏文件**：写入非数据库字节 → 打开抛 `StorageUnavailableError`（corrupt/open-failed/migration-failed），且事后仍无法作为 SQLite 读取。
6. **异种数据库**：`PRAGMA application_id` 不同 → `not-a-fusion-database`。
7. **迁移失败回滚**：预置 `lead_session_id` 列使 v2 `ALTER TABLE` 失败 → 打开失败后 `schema_migrations` 仍为 1，`collaborations` 表未创建，application_id 未写入。
8. **单写者**：同路径第二次打开 → `locked`；关闭后可再次打开。

## 6. PTC Handoff 事务时序证据（E2）

`tests/native/handoff.spec.ts` 的“正常交接”用例断言：

- 工具调用后快照为 `handoff.prepared`；随后外层 root `tools/result` 成功才出现 `handoff.committed`、`activation.intended`、`effect.sent`、`activation.started`、`handoff.delivered` 审计序列；
- Owner 从 `null` 切换到保留的 Sidekick Session，Epoch 由 1 → 2；
- 源程序在 handoff 之后再次调用 `collab_communicate` 被单调 Guard 拒绝（无记录写入）；
- 源 root `tools/result` 事件索引早于任何子 Session 事件；
- 目标未在源安全边界之前启动；重复 handoff 被拒绝且只创建 1 个 Sidekick；
- 外层程序在 handoff 后抛错时：Intent 为 `rejected`、Activation 为 `cancelled`、Owner 回到 Lead、Epoch+1、产生 0 个 start Effect、产生 0 个 Sidekick 请求；
- 完成交付 Effect 由写前 `sent` 变为 `confirmed`，Completion Continuation 由 candidate 变 valid。

## 7. 真实跨进程恢复正例（G2-08）

命令：`pnpm e2e:m2`（`scripts/m2/cross-process.mjs`，隔离临时目录，无真实模型请求）。

| 项 | 值 |
| :--- | :--- |
| 运行目录 | `evidence/m2/g2-08-09/m2-cross-process-2026-11-28T13-29-52-567Z/` |
| 进程 | seed(pid 41588, exit 0) → verify(pid 41589, exit 0)；另有 crash(41591, SIGKILL)、verify-uncertain(41597, 0)、stop-then-crash(41598, SIGKILL)、verify-stopped(41599, 0)、hold-lock(41600, 0)、try-open(41601, 0)、try-open(41603, 0) |
| 断言 | 19/19 PASS |
| 关键结果 | 恢复 clean=1、phase=lead-active、owner=Lead；Communication/Handoff/Activation/Effect/Continuation 全部保留；重放 communication/handoff 返回原记录且行数不变；无重复 Activation、无重复 start Effect；**两个进程确实不同 PID** |
| 数据 | 同一 SQLite 文件；seed 进程正常 close；verify 进程关闭后记录 SHA-256 |

加载的持久状态包括：Lead 域聚合、两个 Communication 记录（Lead 与 Sidekick 各一）、delegation/completion 两个 Handoff（均 delivered）、Activation（delivered）、两个 Effect（confirmed）、Completion Continuation（valid）、role bindings 与完整 audit 序列。

## 8. Uncertain 负例与 Stop 负例（G2-09）

| 场景 | 进程行为 | 重启后结果 |
| :--- | :--- | :--- |
| 发送与回执之间崩溃 | `crash` 进程在 start Effect 写为 `sent` 后 `SIGKILL`（pid 41591，exit null） | `verify-uncertain`（pid 41597）：recovery 报告 uncertain=1、unknownEffects=1；phase=`uncertain`、owner=NULL；Effect=`uncertain`；delegation Handoff=`uncertain`；Activation 取消；**不重放**（Activation/Effect 数量均未增加）；冲突业务操作被拒绝；用户 Stop 仍可落锁 |
| Stop 后崩溃 | `stop-then-crash` 先持久 Stop Latch 再 `SIGKILL`（pid 41598，exit null） | `verify-stopped`（pid 41599）：recovery stopped=1；Stop Latch 与 phase=`stopped` 保持；无 Activation 被复活 |

两次 SIGKILL 均保留真实 pid、退出状态（signal=SIGKILL、code=null）、数据库文件与完整 stdout/stderr 日志。

**跨进程单写者锁**：另有一个持有数据库的进程与一个尝试打开的第二进程；第二进程被 `locked` 拒绝（fail closed），持有者释放后同一路径可再次打开。该运行同时验证 E1 的同进程锁与跨进程 pid 存活探测。

## 9. Fail Closed 证据

- E1：数据库目录不可创建（父路径是普通文件）时，服务 `storageStatus.available=false`、`coordinator=null`、`snapshot()=null`，业务命令抛 `STORAGE_UNAVAILABLE`；Stop 返回 `persisted=false` 并保留失败原因与诊断；`diagnostics` 含可读原因。
- E2：同一失败装配下，Fusion Lead 的 `run_code` 内部协作调用被拒绝且模型看到失败内容；**普通非 Fusion Session 仍可正常执行原生工具**（脚本化断言）。
- 不存在回退到内存的实现：`service.ts` 的构造失败分支只记录错误并停止业务，不创建临时数据库、不删除原文件。

## 10. M1 回归

| 项 | 结果 | 证据 |
| :--- | :--- | :--- |
| Fusion/Standard/PTC/Minimal 模式隔离 | PASS | `tests/patch.spec.ts`、`pnpm smoke`、E3 preset 断言 |
| Lead/Sidekick 双角色 PTC、SDK 绑定、证据配对 | PASS | `tests/native/ptc-integration.spec.ts`（2 用例） |
| 首次激活预绑定与 System Prompt | PASS | `tests/native/handoff.spec.ts`（child 首请求含 activation 段） |
| 原生审批（allow-once/deny/waiting） | PASS | `tests/native/approval.spec.ts`（3 用例，含 waiting-approval 相位） |
| 整体 Stop 取消传播 | PASS | `tests/native/stop.spec.ts`（2 用例） |
| Client module、刷新零请求 | PASS | E3 33/33（`capture 5→5`、sessions 2→2） |
| 打包/安装/禁用/卸载 | PASS | `smoke` 32/32、`pack:check`、`smoke:packed` 32/32 |

## 11. 门禁结果（本次运行）

| 门禁 | 结果 | 说明 |
| :--- | :--- | :--- |
| `pnpm compat:check` | PASS | allowlist / peers / dev pin / installed tree 一致 |
| `pnpm lint` | PASS | oxlint 0 warnings / 0 errors |
| `pnpm typecheck` | PASS | 4 个包 `tsc --noEmit` |
| `pnpm build` | PASS | contracts/host/client 声明 + bundle（host ESM + browser client） |
| `pnpm test` | PASS | 18 个测试文件、110 passed / 1 skipped（111）；含 E1 45、E2 13、既有 53 |
| `pnpm smoke` | PASS | 32/32（真实 `dsh plugin add` + 禁用/卸载 + dump 组合） |
| `pnpm pack:check` | PASS | tarball 成员 / exports / patch 引用完整 |
| `pnpm smoke:packed` | PASS | 32/32（打包产物安装后的同一组合冒烟） |
| `pnpm docs:check` | PASS | 文档结构检查 |
| `pnpm e2e:m1`（真实 Web Host + 浏览器） | PASS | 33/33 断言（M1 回归；单独运行，证据在 `evidence/m2/e3-m1-regression/final-run/`） |
| `pnpm e2e:m2`（跨进程） | PASS | 19/19 断言 |

`pnpm verify:all` 覆盖上述除 `compat:check`、`docs:check` 与 E2E 之外的链路，本次同样通过；E2E 与 docs 单独运行。

## 12. 已知限制、失败与阻塞

| 编号 | 类型 | 内容 | 处理 |
| :--- | :--- | :--- | :--- |
| M2-L01 | 证据等级 | 跨进程实验（E1/E2 进程级）使用生产持久化核心与真实独立进程，但**不恢复 Native Agent 生命周期**；这不违反 M2 合同（恢复明确不自动唤醒模型/恢复运行中的 Agent），但不是完整 DSH Host 重启 | 记录；M3 在真实 Host/Agent 主链上继续验证 |
| M2-L02 | 上游接口/工程 | 路径解析按 `dshHomePath()` 文档优先级本地实现，未直接调用该 helper（可选 peer 同步导入的工程取舍，见 ADR-0008 §7） | 记录；M8 评估切换 |
| M2-L03 | 工程 | 单写者锁是 pid 文件 + 存活探测，不是内核租约；pid 复用为理论边角 | 记录；必要时 M8 评估 `flock` |
| M2-L04 | 范围 | 恢复不枚举/校验原生 Session 日志；“原生 Session 不存在或身份不匹配”的判断依赖后续里程碑的会话查询能力 | 记录；M3/M6 |
| M2-L05 | 范围 | `plans`/`plan_tasks`/`acceptances`/`repair_supplements`/`approvals` 只建立持久化结构与类型，不实现 M4/M5/M6 的业务工作流；Completion 交付保留 M1 的主机驱动路径 | 记录；M3～M6 |
| M2-L06 | 产品范围 | 真实模型（E4）未授权未运行；不宣称真实模型行为/性能 | 保持 M1 限制 |
| M2-L07 | 平台 | Windows/Linux、SSH/WSL、multi-root 未验证 | 保持仅 macOS 最小矩阵 |
| M2-L08 | M1 继承 | macOS 嵌套 seatbelt 使 PTC workspace-write 强制路径未验证；Sidekick 审批跨会话 UI 聚合、`fusion-sidekick` roster 展示、out-of-tree 客户端无新增 Remote endpoint 仍为已知限制 | 不关闭、不宣称解决 |

**失败记录**：M2 开发期间早期跨进程实验与 native 用例曾失败（外层失败路径、settlement 仅匹配 delegation Handoff、恢复二次执行等），均已在实现中修复并重跑通过；失败的原始日志保留在 `evidence/m2/` 下，不作为通过证据。

## 13. M3 前置条件与可复用模块

M2 交付为 M3 提供了：

- `FusionCoordinator`：作用域命令、可信 Actor 校验、事务与 Effect 调度入口；
- `FusionStore` / `FusionTransaction`：scoped read/transaction 与全部领域记录的类型化访问；
- `packages/contracts` 领域类型、状态机常量与错误码；
- Effect Journal 与幂等 Operation Key 派生；
- 保守恢复与 Uncertain 冻结状态、用户 Stop Latch；
- E2 原生 testkit harness（含 fail-closed、approval、跨进程 driver）可作为 M3 回归基础；
- 验证入口：`pnpm e2e:m2` 可作为后续里程碑的持久化回归。

M3 进入条件（G2）：正式状态权威、隔离、事务、Fail Closed、Handoff 边界、幂等、跨进程正/负例、M1 回归已通过；M3 需要在此基础上实现双 Agent 生命周期、完整 Handoff 类型与同批恢复，并继续使用本报告的持久化合同。

## 14. 验收判定

**G2 = PASS WITH LIMITATIONS**。硬门槛（SQLite 权威、Session 隔离、关键事务、Fail Closed、跨进程恢复、Uncertain 防重放、M1 回归）全部成立；限制项均为 M2 之外的明确范围、证据等级说明或后续里程碑工作，未掩盖硬门槛失败。G2 通过只说明 M3 的状态基础已具备，不代表 MVP、安全发布或真实模型验收完成。
