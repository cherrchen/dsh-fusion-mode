# M2 领域状态与事务持久化实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-28-M2 |
| 状态 | 已完成（2026-11-28；G2 通过含限制） |
| 里程碑 | [M2](../../roadmap/README.md) |
| 关联需求 | REQ-003、REQ-010、REQ-015 及 M2 范围内承接的 REQ-009/REQ-016 基础合同 |
| 关联决策 | DEC-007、DEC-015、DEC-042、DEC-043、DEC-044、DEC-045 |
| 验证报告 | [m2-verification-report.md](../../reference/m2-verification-report.md)（完成后生成） |
| 证据索引 | [m2-evidence-index.md](../../reference/m2-evidence-index.md)（完成后生成） |
| 参考 HEAD | `43b6dcb`（工作树干净；DSH Pin `0.2.2-rc.5`） |

## 1. 目标与范围

把 M1 以进程内 Map 实验状态为基础的 `FusionCoordinator` 重构为以 **Lead Session 为作用域**、由 SQLite 事务持久化的正式业务状态核心：

1. **正式领域合同**：Collaboration、UserTask、RoleBinding、ActivationIntent、ExecutionState、GlobalPlan、PlanTask、Batch、Handoff、Effect、Communication、Continuation、RepairSupplement、Acceptance、ApprovalRequest metadata、AuditEvent；区分 `stateVersion` / `planRevision` / `batchRevision` / `epoch` / `seq`。
2. **唯一权威存储**：生产 Fusion 业务状态只由插件私有 SQLite 持久化；数据库不可用时 **fail closed**，不得静默退化为内存协作系统。
3. **可信身份**：Actor 只来自 DSH 原生执行上下文、Preset composition、Session 元数据与已持久化 Binding；未绑定/错误绑定 Sidekick 拒绝；取消 `domainOf` 的“未绑定即自身根域”回退。
4. **事务命令核心**：单协作域串行命令队列、短事务、事务外原生 Effect、Effect 回执重新进入域内队列并复核 `epoch`/`stopRequested`。
5. **Handoff 两阶段持久化**：prepared → (安全边界) committed → delivered；外层程序失败时拒绝 Intent，不误启动目标，不盲目解除 Guard。
6. **Stop/Epoch/Uncertain**：持久 Stop Latch、Epoch 单调、过期操作拒绝、Wait 不阻塞 Stop、迟到回调不复活旧任务。
7. **幂等与恢复**：按真实原生调用发生标识构造 Operation Key；Effect Journal 区分“事务已提交”与“原生副作用已发生”；Host 重启时保守恢复，未知副作用冻结为 `uncertain` 且禁止模型自行解除。
8. **M1 迁移**：保留 v1 PTC 证据与迁移机制；Communication 写入、PTC Evidence、原生接线改为正式持久化；M1 原生机制（Preset、PTC、审批恢复、整体 Stop、两阶段 Handoff 终止）回归不破坏。

不在本阶段范围：M3 的双 Agent 生命周期业务编排与全部 Handoff 类型；M4 的通信池搜索/证据查询/Continuation 装配；M5 的 Global Plan/Batch 业务流程与验收；M6 的完整审批/用户控制/恢复交互；M7 的正式 UI；M8 发布验收；M9 真实模型实验。M2 只建立这些模块所需的**数据合同与必要持久化结构**，不实现其完整业务规则。

## 2. 当前状态调查（M2-A）

M1 的真实实现（`packages/host/src/coordinator.ts`、`service.ts`）中，协作域状态全部在内存：domains/activations/communications/handoffs/stop 为 Map，执行撤回为 `Set`，staged activation 以内存 `rootCallId` 为键；证据库可选且打开失败降级内存；`actorOf()` 对未绑定 Session 信任调用方声明的角色（`domainOf` 回退自身根域）；`delegate()`/`complete()` 在工具回调内即标记 committed；`tools/result` 在外层失败取消源 Agent 后仍调用 `startSidekick()`；`finishSidekick()` 依据原生激活结束状态直接向 Lead 投递消息。逐条核验与状态来源清单见 `evidence/m2/e0/m2a-state-source-audit.md`（E0）。

**状态来源分类（摘要）**

| 状态 | 归属 |
| :--- | :--- |
| Collaboration / RoleBinding / ActivationIntent / Handoff / Effect / Communication / Audit / Owner / Epoch / Stop | 权威业务状态 → SQLite |
| DSH Session 日志、原生 Agent 存在性与运行状态、PTC dispatch 会话事件、原生审批请求 | DSH 原生权威状态 → 只读引用，不复制为可修改业务状态 |
| 客户端视图、内存中的执行资格投影、证据内存索引 | 派生/可重建缓存 |
| Agent 句柄、AbortController、运行 Promise、审批 settle callback、activation dispose、工具 Guard | 进程内原生运行句柄 → 绝不入库 |

## 3. 设计

### 3.1 模块划分

```text
packages/contracts/src/
  ids.ts          品牌化 ID 与构造器（依赖零 Node/React/DSH）
  domain.ts       领域类型、状态枚举、不变量常量
  errors.ts       Fusion 错误码集合
  index.ts        既有 M1 导出 + 新领域合同再导出

packages/host/src/
  domain/
    execution.ts    ExecutionPhase 合法转移、Owner 资格判定
    handoff.ts      Handoff 阶段转移、Operation Key 派生、payload hash
  application/
    command-queue.ts 以 Lead Session 为单位的串行队列（Stop 走快路径）
  infrastructure/persistence/sqlite/
    database.ts     FusionDatabase：私有目录/权限/WAL/迁移/短事务/close/单写者锁
    migrations.ts   v1（M1 证据表）→ v2（正式领域 Schema）
    fusion-store.ts 作用域化 Repository + 事务内领域写入（SQL 唯一集中处）
    recovery.ts     重启恢复扫描与保守冻结
  coordinator.ts    持久化领域协调器（命令、事务、Effect 调度、投影缓存）
  coordinator-types.ts 命令、Effect、快照与运行期类型
  service.ts        原生接线（agent/created、tools/result、pre-execute、session/event、stop、view）
  tools.ts          模型工具：操作标识、幂等、失败码
```

依赖方向：contracts → host（domain → application → infrastructure/ports）。领域层不 import Cordis/DSH；SQL 只出现在 `infrastructure/persistence/sqlite`；原生副作用只由 application/coordinator 在事务外发起。

### 3.2 Schema（v2，摘要）

`schema_migrations`、`collaborations`、`user_tasks`、`role_bindings`、`activation_intents`、`plans`、`plan_tasks`、`batches`、`communications`、`handoffs`、`effects`、`continuations`、`repair_supplements`、`acceptances`、`approvals`、`audit_events`，以及保留并扩展的 `ptc_tool_calls`（v2 增加可信 `lead_session_id`；v1 旧行保持 NULL，不向任何协作域公开）。全部业务表以 `lead_session_id` 为复合主键首列；`role_bindings.native_session_id` 全局唯一；`(lead_session_id, operation_key)` 在 communications/handoffs/effects 唯一；`audit_events` 以 `(lead_session_id, seq)` 单调；外键全部同域。

### 3.3 关键合同

- **执行资格**：`owner == 当前 Session` 且 `binding.lifecycle = live` 且 `phase` 允许且未 Stop/Uncertain 且 `actor.epoch == collaboration.epoch`。Guard 与 `tools/pre-execute` 都查询正式状态服务（进程内投影缓存，来源于每次已提交事务并在重启时从 SQLite 重建）。
- **Handoff**：`prepare(tx) → [安全边界] commit(tx) → sent(effect tx) → native call → receipt(tx)`；`prepared` 时 owner 置空并冻结源 Session；外层 `run_code` 失败 → `rejected` 并恢复 owner，绝不启动目标。
- **Effect**：先写 `state=sent` 再调用原生接口（写前日志），回执后 `confirmed`；重启时 `sent` 一律 `uncertain`，禁止重放。
- **Stop**：独立快路径同步短事务（不排在被阻塞命令后）；置 `stopRequested`、`phase=stopped`、`owner=NULL`、`epoch+1`、过期 Intent；事务外取消原生句柄；无法持久化时不宣称已可靠保存。
- **恢复**：干净 idle/lead-active 可恢复视图；`stopRequested` 保持 stopped/uncertain；未完成事务与未知 Effect 冻结 `uncertain`；旧 Sidekick 无存活证据不自动续跑；不自动唤醒模型。
- **单写者**：私有目录锁文件（PID + 存活探测，陈旧锁可接管）；SQLite 事务锁仅用于写入原子性，不冒充执行资格。

## 4. 实施步骤（M2-A → M2-F）

| 步骤 | 内容 | 产出 |
| :--- | :--- | :--- |
| M2-A | 源码审计、状态来源清单、领域合同与错误码 | `contracts` 领域类型；E0 审计记录 |
| M2-B | SQLite 数据库、迁移 v1→v2、Fail Closed、生命周期、单写者锁 | `database.ts`、`migrations.ts`；迁移/故障注入测试 |
| M2-C | 作用域 Repository、可信 Actor/Binding、Session 永久隔离 | `fusion-store.ts`；隔离与身份负例测试 |
| M2-D | 命令队列、ExecutionState、Handoff Journal、原子事务、Audit | `coordinator.ts`、`command-queue.ts`；事务一致性测试 |
| M2-E | 幂等 Operation Key、Effect Journal、保守恢复、Uncertain | `recovery.ts`；跨进程正例/负例脚本 |
| M2-F | 迁移 M1 接线（Communication/Evidence/Service/Tools）、G2 综合验收与文档 | `service.ts`、`tools.ts`、测试、报告与证据索引 |

## 5. 验证矩阵（G2-01～11）

| 编号 | 验证内容 | 层级 |
| :--- | :--- | :--- |
| G2-01 | 合法/非法状态转移、未绑定/错误父 Session/Preset/Batch 拒绝、终态 Batch 不复活、不信任模型 Actor | E1 |
| G2-02 | 双 Lead Session 同 Workspace/同 Batch/同 rootCallId 永久隔离；Stop A 不影响 B | E1 + E2 |
| G2-03 | 新库初始化、v1 迁移保留旧证据、重复打开不重复迁移、失败回滚、未知版本拒绝、损坏拒绝、失败关闭资源 | E1（真实 SQLite 文件） |
| G2-04 | 关键事务故障注入（真实 SQLite）下 Handoff/Owner/Epoch/Activation/Continuation/Effect/Audit 无部分提交 | E1 |
| G2-05 | 真实 Native Testkit：正常/失败/重复 Handoff、安全边界前不启动目标、同 rootCallId 跨 Session 不串线、过期回调不执行 | E2 |
| G2-06 | Stop 原子更新与 Epoch、旧 Epoch 拒绝、待启动不唤醒、迟到结果不复活、等待审批时 Stop 不被队列阻塞、A/B 独立 | E1 + E2 |
| G2-07 | 同 Operation 重复提交幂等、同 Key 异 Payload 冲突、重复事件不重复 Effect、语义重复通信允许、重启后幂等仍有效 | E1 + E2 |
| G2-08 | 真实跨进程恢复正例（两个先后独立进程、同一数据目录；E2 级真实 testkit；说明 Host/Agent 恢复证据边界） | 跨进程脚本 |
| G2-09 | 真实跨进程 Uncertain 负例（Effect 发送与回执之间 SIGKILL；重启识别未决、不重放、无重复 Agent、冻结） | 跨进程脚本 |
| G2-10 | 数据库不可用/权限/高版本/损坏/关键事务失败时 Fail Closed；非 Fusion 模式不受影响 | E1 + E3 级组合冒烟 |
| G2-11 | M1 功能回归：Preset 注册、模式隔离、双角色 PTC、预绑定、System Prompt、审批、Stop、Client、打包 | E2 + E3 + 门禁 |

## 6. 风险与边界

- PTC Handoff 的“安全边界”继续以 M1 已验证的外层 root `tools/result` 为准；不重新设计终止机制。
- 进程崩溃点位于原生 Effect 与回执之间时，只能保守冻结，不承诺 exactly-once；记录证据等级。
- 跨进程正例优先真实 DSH Host + 隔离 Profile；若 Host 恢复 API 有界，则区分“真实跨进程数据库恢复”与“真实 Native Agent 恢复”的证据等级，不夸大结论。
- E3/E4 范围不变：不发送真实收费模型请求；故障实验只在隔离 Profile/临时目录进行。

## 7. 文档影响

更新 ADD §5/§6/§7、RDR 技术假设状态、验收标准与追踪矩阵、路线图 M2 状态；新增 ADR-0007（Session-scoped 事务状态服务与数据库权威）、ADR-0008（迁移、旧数据归属与存储生命周期）、ADR-0009（Handoff/Effect Journal、幂等与保守恢复）、`docs/reference/m2-verification-report.md`、`docs/reference/m2-evidence-index.md`、SQLite Schema 参考与 Agent Note；同步双语 README 与 `.agent/note/`。

## 8. 完成标准（G2 退出）

1. 正式生产业务状态由 SQLite 权威管理，生产无内存降级。
2. Session 永久隔离与可信 Actor 通过 G2-01/02。
3. 数据库迁移与真实故障注入通过 G2-03/04/10。
4. Owner/Epoch/Stop/Handoff 原子更新通过 G2-06/04。
5. PTC Handoff 终止与安全边界通过 G2-05。
6. 幂等与迟到回调保护通过 G2-07。
7. 真实跨进程恢复正例与 Uncertain 负例通过 G2-08/09。
8. M1 原生集成与全部工程门禁回归通过 G2-11。
9. 文档、ADR、追踪矩阵与证据一致；最终判定 PASS / PASS WITH LIMITATIONS / FAIL / BLOCKED，不以 PASS WITH LIMITATIONS 掩盖硬门槛失败。

## 9. 执行结果

- **G2 判定**：**PASS WITH LIMITATIONS**，详见 [M2 验证报告](../../reference/m2-verification-report.md) 与 [证据索引](../../reference/m2-evidence-index.md)。
- **测试规模**：18 个测试文件、110 passed / 1 skipped（111）；其中 E1 45、E2 13、既有 53。
- **新增验证入口**：`pnpm e2e:m2`（跨进程持久化恢复正例 + Uncertain/Stop 负例 + 跨进程单写者锁），19/19；`pnpm e2e:m1` 在 M2 装配下 33/33。
- **工程门禁**：`compat:check`、`lint`、`typecheck`、`build`、`test`、`smoke` 32/32、`pack:check`、`smoke:packed` 32/32、`docs:check`、`verify:all` 全部通过。
- **工作树**：交付为未提交的工作树变更；版本保持 `v0.0.0`，未 push、未发版、未创建 tag。
- **遗留与交接到 M3**：见报告的“第 12 节 已知限制”与“第 13 节 M3 前置条件”；跨进程实验不恢复 Native Agent 生命周期、真实模型/Windows/Linux 未验证、`plans`/`approvals` 等后续结构只建立合同。
