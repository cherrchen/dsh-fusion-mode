<div align="center">

# 决策记录（Architecture Decision Records）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

Architecture Decision Records（ADR），用于记录重要架构与工程决策：

- Context（背景）；
- Decision（决策）；
- Alternatives（备选方案）；
- Consequences（影响）。

## 不应该存放什么

- 未形成决策的讨论或提案；
- 日常开发计划（放入 `../plans/`）。

## 当前状态

- [ADR-0001-dsh-fusion-preset-decision-baseline.md](./ADR-0001-dsh-fusion-preset-decision-baseline.md) — 立项决策基线：将 DEC-001～048 固化为可追溯的决策记录，区分已确认、候选与已替代方案（Accepted；项目立项评审待完成）。
- [ADR-0002-fusion-mode-as-native-agent-preset.md](./ADR-0002-fusion-mode-as-native-agent-preset.md) — 独立 Fusion Mode 以原生 Agent Preset 程序化注册，含模式隔离与 headless 降级（M1 冻结）。
- [ADR-0003-native-ptc-and-handoff-termination.md](./ADR-0003-native-ptc-and-handoff-termination.md) — 复用原生 PTC 呈现协作工具，并冻结 Handoff 两阶段终止与单调守卫合同（M1 冻结）。
- [ADR-0004-sidekick-independent-approval.md](./ADR-0004-sidekick-independent-approval.md) — Sidekick 独立审批走原生 `ask` 策略恢复 + 原生 UI，不自动批准、不转交 Lead（M1 冻结；产品化留待 M6）。
- [ADR-0005-ptc-evidence-and-sqlite.md](./ADR-0005-ptc-evidence-and-sqlite.md) — PTC 原始证据以会话事件配对，插件私有 SQLite 以 `node:sqlite` 承载（M1 冻结；完整索引留待 M4）。
- [ADR-0006-client-extension-surface.md](./ADR-0006-client-extension-surface.md) — M1 客户端只交付 client module 骨架；不新增 Remote endpoint 的既有接口限制与 M7 前置条件（M1 冻结）。
- [ADR-0007-durable-session-scoped-state.md](./ADR-0007-durable-session-scoped-state.md) — 以 Lead Session 为作用域的持久化事务状态服务；SQLite 是业务状态唯一权威，生产 fail closed，进程内句柄不成为业务状态（M2 冻结）。
- [ADR-0008-storage-migration-and-lifecycle.md](./ADR-0008-storage-migration-and-lifecycle.md) — Schema 单调迁移、M1 旧证据保留但不归属任何域、私有路径/权限/单写者锁与关闭生命周期（M2 冻结）。
- [ADR-0009-handoff-effect-journal-and-recovery.md](./ADR-0009-handoff-effect-journal-and-recovery.md) — Handoff 两阶段持久化、Effect 写前日志、Operation Key 幂等与保守恢复/Uncertain（M2 冻结）。
- [ADR-0010-native-session-multi-activation-lifecycle.md](./ADR-0010-native-session-multi-activation-lifecycle.md) — 同一 Native Session 可在同一 Batch 内拥有多个先后有效的 Activation；Schema v3 以部分唯一索引保证同时最多一个有效激活（M3）。
- [ADR-0011-formal-handoff-kinds-and-native-resume.md](./ADR-0011-formal-handoff-kinds-and-native-resume.md) — 五类模型自主 Handoff 共用两阶段状态机；同批升级/返工通过原生 Agent resume 恢复原 Sidekick Session；Completion 后保留、终态后终止（M3）。
- [ADR-0012-unified-native-effect-dispatch.md](./ADR-0012-unified-native-effect-dispatch.md) — 统一 Effect Dispatch：prepare 可等待、finalize+invoke 同一同步块、取消句柄先登记、回执按代际核验（M3）。
- [ADR-0013-schema-v3-and-single-writer-lock.md](./ADR-0013-schema-v3-and-single-writer-lock.md) — Schema v3 单调迁移与单写者锁修正：原子发布、不可确认即拒绝接管、单写者陈旧接管、身份校验释放（M3）。
- [ADR-0014-communication-pool-search-and-permanent-scope.md](./ADR-0014-communication-pool-search-and-permanent-scope.md) — 通信池 Search/Query 与永久域隔离：`<scopeTag>~<rawId>` 作用域引用、读取前授权、keyset 游标、UTF-8 字节预算与语义重复/事务幂等（M4 冻结）。
- [ADR-0015-native-tool-evidence-identity-and-completeness.md](./ADR-0015-native-tool-evidence-identity-and-completeness.md) — 原生工具证据的发生身份与完整性：v4 `tool_evidence` 唯一权威、四元组发生身份、call/result 事件序号分离、业务状态与内容完整性分离、控制类工具不入索引（M4 冻结）。
- [ADR-0016-reference-authorization-budget-and-artifacts.md](./ADR-0016-reference-authorization-budget-and-artifacts.md) — 引用授权、统一预算与大对象 Artifact 存储：读取前作用域比对、单一 UTF-8 字节预算真源、内容寻址 Artifact 的原子发布/哈希复核/孤儿回收，且内容地址不构成访问授权（M4 冻结）。
- [ADR-0017-continuation-joint-submission-and-resolution.md](./ADR-0017-continuation-joint-submission-and-resolution.md) — Continuation 联合提交、版本生命周期与 Fresh/Continue 解析：仅原生安全边界后发布、Lead 只收引用、显式解析矩阵与激活上下文快照关闭 TOCTOU、存储异常不静默降级（M4 冻结）。
- [ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md) — Lead 修复补充与激活上下文快照：复用验收扩展、真实操作幂等、绑定基准 Continuation 版本、确定性装配（Continuation 在前、最新修复最后）与启动前哈希校验（M4 冻结）。
- [ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md](./ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md) — M3 遗留四项工程修复：真正的 Uncertain 持久化与进程内 fail-closed、Resume 的最终同步 Stop 核验、迟到句柄清理与诊断、接管锁的 rename-quarantine 复核协议（M4 冻结）。
- [ADR-0020-global-plan-criteria-and-revision.md](./ADR-0020-global-plan-criteria-and-revision.md) — 插件自有 Global Plan 与版本化 Criteria：每个（Lead Session、UserTask）唯一 Plan、单调 planRevision、Lead-only 修订与乐观并发、不可变 plan_revisions 快照与真实操作幂等、Plan 作用域 Task 身份/依赖校验与内容 revision（M5）。
- [ADR-0021-batch-definition-and-delegation-snapshot.md](./ADR-0021-batch-definition-and-delegation-snapshot.md) — Batch 定义与不可变委派快照：Batch 是单个 Plan revision 的切片与默认控制权交接单位，Lead-only collab_batch_define 冻结快照但不启动任何 Agent，定义与委派分离、仅 planned 可修订，无 Plan 时保留有界轻量路径（M5）。
- [ADR-0022-task-progress-and-local-planning-authority.md](./ADR-0022-task-progress-and-local-planning-authority.md) — Task 进度状态机与局部规划权限：collab_task_progress 双角色可用且被动，只在 pending/running/implemented/blocked 间移动，accepted 只由验收事务产生，真实操作 + 完整 payload 幂等，进度不唤醒、不转移控制权、不提升 planRevision（M5）。
- [ADR-0023-criteria-evidence-and-formal-acceptance.md](./ADR-0023-criteria-evidence-and-formal-acceptance.md) — Criteria 证据资格与正式批次验收：Lead-only 验收逐条回答快照 Criterion，Runtime 校验结果全集、同域工作类工具证据与完整性；fail 持久化且保留 Sidekick，pass 单事务提交并绑定 Plan/Batch revision（M5）。
- [ADR-0024-lead-self-fix-rework-and-global-acceptance.md](./ADR-0024-lead-self-fix-rework-and-global-acceptance.md) — Lead 自修复、同批返工与全局整体验收：失败可先持久化再由 Lead 自修或同批 rework 原 Sidekick，二者都不自动验收；collab_global_accept 独立于批次通过，collab_task_complete 收敛，最终交付由 Lead 输出（M5）。
- [ADR-0025-single-writer-takeover-and-repair-binding.md](./ADR-0025-single-writer-takeover-and-repair-binding.md) — 单写者锁接管保守化与修复补充业务绑定：PF-05 已存在 takeover 标记永不自动接管、陈旧主锁删除前复核 pid/nonce；PF-06 修复补充绑定 Batch/UserTask/当前发布 Continuation 版本并按完整 payload 幂等；取代 ADR-0019 Decision 9–11（M5）。
- [ADR-0026-user-control-seam-and-approval-holding.md](./ADR-0026-user-control-seam-and-approval-holding.md) — 用户控制复用原生命令注册表（`ctx.commands` + `remote.commands.execute`）；Sidekick 审批由 Host 在 `approval/request` waterfall 上持有并以可信决议结算；不新增 Remote endpoint（M6）。
- [ADR-0027-control-convergence-and-steering.md](./ADR-0027-control-convergence-and-steering.md) — Stop/Pause/Steering 共用一个代际撤回事务；Stop 永久 Latch、Pause 可逆；原生收敛作为独立维度诚实报告（M6）。**身份终止与永久域 Latch 语义已由 ADR-0038 部分取代；代际撤回与安全要求保留。**
- [ADR-0028-sidekick-approval-records-and-trusted-decisions.md](./ADR-0028-sidekick-approval-records-and-trusted-decisions.md) — 审批关联身份、两阶段可信决议（CAS/幂等/错域）、原生结算与重启不重放（M6）。
- [ADR-0029-criterion-reverification-and-event-scoping.md](./ADR-0029-criterion-reverification-and-event-scoping.md) — Criterion 级复验边界与调用发生新鲜度（PF-07）；Fusion 证据/检测流只消费可信作用域事件（PF-08）。
- [ADR-0030-conservative-recovery-cases-and-confirmation.md](./ADR-0030-conservative-recovery-cases-and-confirmation.md) — 启动恢复后把不确定域 Case 化、经可信控制确认；不重放旧 Effect、不解除 Stop Latch、不把未知改写为 confirmed（M6）。
- [ADR-0031-runtime-fallback-and-recovery-wiring.md](./ADR-0031-runtime-fallback-and-recovery-wiring.md) — 事件驱动 Runtime 兜底：故障分类、保守等价失败提醒（注入下一次正常请求）、客观 Forced Handoff、Ping-Pong 防护与用户控制优先（M6；阈值校准留待 M9）。
- [ADR-0032-low-memory-modular-declarations.md](./ADR-0032-low-memory-modular-declarations.md) — 低内存构建——模块化声明装配替代 DTS Bundling：JS Bundling + 模块化 tsc 声明装配、串行低内存调度、声明闭包与 `types:packed` 独立消费者门禁，拒绝声明 Bundler 与提高内存（M6-R）。
- [ADR-0033-dsh-rc5-minimum-compatibility-baseline.md](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md) — 正式最低兼容基线提升为精确版本 `0.2.2-rc.5`；rc.1～rc.4 退出正式支持但历史证据保留；严格 allowlist 与升级车道继续 fail-closed（M6 收尾）。
- [ADR-0034-m7-native-first-client-ui.md](./ADR-0034-m7-native-first-client-ui.md) — M7 原生优先双角色 UI 与可信交互边界（产品决策已确认；技术接缝已由 FND-R 验证）。
- [ADR-0035-m7-foundation-client-architecture.md](./ADR-0035-m7-foundation-client-architecture.md) — M7 Foundation 客户端投影、命令、右栏 Sidekick pane、审批显示与同 Session 路由架构。
- [ADR-0036-fusion-composer-selective-native-fork.md](./ADR-0036-fusion-composer-selective-native-fork.md) — M8-B1 Fusion Composer 采用选择性原生 Fork，经 `conversation.composer` Chain Slot 仅接管 Fusion Lead；普通 Session 保留真正原生 Composer；配置权威方向冻结，完整可行性待 M8-B1 Preflight（2026-12-03 维护者批准目标架构）。
- [ADR-0037-native-lead-authority-and-sidekick-slot-composition.md](./ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) — M8-B1 最终目标架构：Native Lead Authority + Fusion Sidekick Authority + 原始原生 Model Selector；原生 Composer/Selector 完整保留；GD-B 接受范围；Lead 路由命令、SQLite/Projection 语义与 Batch/Recovery 合同调整；部分取代 ADR-0036 的 Composer Fork 实施路线（2026-12-04 维护者裁决）。
- [ADR-0038-native-presentation-and-stop-generation-semantics.md](./ADR-0038-native-presentation-and-stop-generation-semantics.md) — DEC-B3-04～14：内部委派接受原生呈现（folding NOT PROVIDED）、原生 Composer 控制、原生协作活动、Lead Stop = Global Stop、Stop 撤回执行代际但保留身份/历史、独立排队发生；R4 追加 DEC-B3-13 用户授权 Queue Release（一次新发送统一授权 B/C/D 并按原生 FIFO 执行）与 DEC-B3-14 Native Queue Lifecycle Parity（接受原生删除/清空限制，不重建、不重放）；FR-Closeout 追加 DEC-B3-19 角色级 Native Subagent 封禁（Lead 永久禁止、Sidekick 在 M8-B 禁止、Host-owned Sidekick creation 保留、普通 Native Session 不变；Native Subagent UI 研究正式撤回）。仅部分取代 ADR-0027 的身份终止与永久域 Latch 语义。
- [ADR-0039-coverage-governance-historical-exception-scope-identity-and-crash-harness.md](./ADR-0039-coverage-governance-historical-exception-scope-identity-and-crash-harness.md) — R4 Coverage 治理：DEC-B3-15 精确历史翻译锚点例外（raw 计数保留、baseline 绑定、PASS WITH EXPLICIT HISTORICAL EXCEPTION）、DEC-B3-16 Scope Policy / Resolved Manifest / Historical Object Universe 身份分离、DEC-B3-17 Crash Harness 库化与薄 driver 工程覆盖；精确例外仍待维护者最终签收。
- [ADR-0040](./ADR-0040-federated-formal-coverage.md) — 已批准 M8-D 跨平台与跨执行层正式覆盖率治理。
- [ADR-0041-post-m8-dsh-compat.md](./ADR-0041-post-m8-dsh-compat.md) — M8 后 DSH 0.3.0 兼容策略：首发前授权开发 Pin `0.3.0-rc.4`，`rc.1`～`rc.5` 逐版实测才提升；不双维护 `0.2.2-rc.5`；保留 ADR-0033/DEC-M8F-01 与 M8 历史，不改业务/安全合同（2026-12-24）。
- M7 客户端 UI/UX 产品设计已由 [ADR-0034](./ADR-0034-m7-native-first-client-ui.md) 与 [UI/UX 设计规范](../requirements/m7-client-ui-design.md) 冻结；FND-R 已用真实浏览器 E3、非嵌套 Sandbox 与同 Session 路由探针验证技术接缝，并由 [ADR-0035](./ADR-0035-m7-foundation-client-architecture.md) 冻结技术架构。M7 已于 2026-12-03 获得维护者签收（G7 = PASS）；M8-B1 的 Composer 接管方式由 ADR-0036 调整，原「原生模型选择器 options 追加」不再是主路线。计划与编号映射见[路线图](../roadmap/README.md)。

不要提前创建空的 ADR 文件；仅在做出真实决策时新增。

## 推荐命名

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

编号递增，标题使用小写中划线。