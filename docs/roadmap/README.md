<div align="center">

# 路线图与进度总账

中文 | [English](./README.en.md)

</div>

本目录是 `dsh-fusion-mode` 跨版本路线图、里程碑状态、版本编号口径与发布状态的**唯一真源**。

- 需求见[需求基线](../requirements/dsh-fusion-mode.md)，功能与安全验收见[验收标准](../requirements/dsh-fusion-mode-acceptance.md)，系统设计见[系统架构与接口设计](../architecture/dsh-fusion-mode.md)，决策见 [ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)，端到端映射见[追踪矩阵](../reference/dsh-fusion-mode-traceability.md)，版本证据见[DSH 兼容矩阵](../reference/dsh-compatibility-matrix.md)。
- 单次具体任务的实施计划存放于 [`docs/plans/`](../plans/README.md)（`active/` 进行中 → 完成后迁入 `completed/`）；严禁在该目录维护跨版本路线图或进度总账。
- 每个已发布版本对使用者可见的变更内容存放于 [`CHANGELOG.md`](../../CHANGELOG.md)（英文版 [`CHANGELOG.en.md`](../../CHANGELOG.en.md)）。

## 项目状态

- **当前阶段** — 维护者于 2026-12-03 正式签收 M1～M7。G1～G7 与 M7 安全合同按已记录的限制签收。CMRR、CMRR-CC、CMRR-CC-TC 均已关闭，所需外部验证已完成，签收提交的 CI 已通过。[维护者最终签收](../reference/cmrr-verification-report.md#104-维护者最终签收)
- **就绪与发布状态** — M8-A（Foundation & Capability Audit）已获维护者最终签收：**MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Coverage Candidate Baseline = **FORMAL CANDIDATE COMMITTED**，Coverage Accepted Baseline = **ACCEPTED**（MD-01）；M8-A Plan = **ARCHIVED**。M8-B1 目标架构 = **MAPPING A ACCEPTED**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；M8-B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**（B1-A + B1-A-Closeout = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；B1-B/C/D/E = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（FR-B2 真实 SIGKILL 7/7 PASS；**FR-B1 历史正式 run `298657a4…` = FAIL（Historical Regression）已由 CRG-01～07 整改取代：最终正式 run `91427446…` 四门 PASS、94 files / 879 tests / 878 passed / 1 skipped、Historical Regression PASS（0/0/0）、Changed-code 100%×4、完整工程门禁 PASS；仅 Test Harness 指纹变化；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；Commit / Push = completed per maintainer authorization**；FR-B3/B4 真实 UI 矩阵；**F1-A/F1-B 已修复**并由 packed Host/Chromium + 重映射 SIGKILL 验证；**DEC-B1-01：Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 强制整改）；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED**；报告见 [m8-b1-fr-final-closure-report](../reference/m8-b1-fr-final-closure-report.md)；维护者已作出 **DEC-B1-01～03**（[决策记录](../reference/m8-b1-final-acceptance-decisions.md)），原则接受 B1-B/C/D/E、FR 与 F1-Closure 实现；M8A-V10-F1 = **CLOSED**）；B2/B3 = **NOT STARTED**；报告见 [m8-b1-preflight-report](../reference/m8-b1-preflight-report.md)）；视觉参考 = **ACCEPTED AS FOUNDATION**，最终 UI 验收 = **DEFERRED TO M8-B**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**。Release Readiness = **NOT READY**。仓库维持未发布的 `v0.0.0`。
- **M8-A Foundation Closure（最终签收完成）** — M8-A Review Checkpoint `d0ccc47…` 之后处理 M8A-R01～R11 与 FC-Final-01～07。最终独立验证（独立 clean checkout、非嵌套宿主、Environment Waiver）为 **PASS WITH LIMITATIONS**：正式 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 四门全 PASS，正式候选基线 `792d120b…` 已提交并由维护者以真实 CLI 接受为 `scripts/coverage/baseline.accepted.json`，`coverage:check` 在验证时点为 PASS-CANDIDATE；Changed-code Gate 仍为 **UNCOVERED / exit 1**，由仅限 M8-A 的一次性 Bootstrap Exception 记录并纳入 M8-E E-01；V-10 新增 **M8A-V10-F1**（Pause→Resume trusted click，OPEN / M8-B2 前置）。M8-B1 架构由 MD-02 调整为 Composer Selective Native Fork（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)）；M8-B 仍 **NOT STARTED / NOT AUTHORIZED**。
- **技术基线**：最低支持版本与开发 Pin 均为 DSH `0.2.2-rc.5`（Node `>=24.9.0`、Cordis `4.1.0`）。M1 已验证的原生接口（agent preset 注册、PTC 执行器/SDK、审批策略恢复、子会话中断、PTC 派发事件、client module、`node:sqlite`）见[DSH 兼容矩阵](../reference/dsh-compatibility-matrix.md)与[M1 验证报告](../reference/m1-verification-report.md)；未验证项仍按设计目标对待。
- **首个发布版本号**：待 M1 立项确认时确定；在此之前不预设 `v0.x`。

### 签收前的里程碑证据

- **M7 Foundation（2026-11-30，FND-RF）**：PF-09～13 与审查发现的 PF-14～18 全部修复；生产默认装配 `approvalBridge: hold`；精确 rc.5 原生 Client 接缝、结构化 Projection wire v2、同 Native Session 路由（Schema v8）与客户端生产模块成立。**FND-RF 已关闭审查阻塞**：正式 `pnpm pack` Tarball 装入仓库外临时 `DSH_HOME`，真实 Web Host + Chromium E3 为 allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45（含真实断线重连）、recovery 20/20；非嵌套 macOS Sandbox 46/46；`verify:all` exit 0（47 文件，298 passed / 1 skipped）。**FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW**；随后维护者正式授权 M7 第二轮（Implementation Preflight + M7-B～G）。
- **M7 Implementation（2026-11-30，M7-B～G）**：正式双角色工作台/历史/生命周期、独立 Send 与整体 Stop、知情审批与持久 Recovery、七类 Handoff 卡片、只读 Global Plan、两层模型菜单（部署默认 + Session 覆盖 + 重置，Schema v10）、整体/分角色统计、连接与只读 liveness 门禁、临时原型清理与正式 packed 装配全部交付。Implementation Preflight 三项（PRE-01 历史 Sidekick 输入隔离、PRE-02 审批操作事实 Turn 边界、PRE-03 Resource 真实角色归属）以 E1/E2 关闭；正式 Tarball（SHA-256 `102ac206…`，364,594 B，104 members）装入仓库外 `DSH_HOME`，真实 Web Host + Chromium E3 **380/380**（allow 62、simple 23、lifecycle 58、deny 53、stop 54、dual 57、lead-approval 25、nonfusion-approval 28、recovery 20），M6 pause/steer/stop-active 回归 43/38/40。**M7-B～F = COMPLETED；M7-G = COMPLETED（2026-11-30 外部验证）；G7 = PASS（G7-01～12）**；M7 Implementation = COMPLETED，M7 Milestone = READY FOR FINAL MAINTAINER REVIEW，External Validation Required = NO（已完成）。外部验证：G7-12 非嵌套 macOS `workspace-write` 46/46、deny/Stop/旧审批 40/40/41、卸载专项 52/52；Tarball 重构建 SHA-256 仍为 `102ac206…`（364,594 B / 104 members）。证据见 [M7 验证报告](../reference/m7-verification-report.md) 与 [证据索引](../reference/m7-evidence-index.md)。
- **M7 Final Closeout（2026-12-01，FC-01～07）**：基线 `main/3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`；本轮改动已按维护者 2026-12-01 授权提交推送；关闭复审确认的 5 个产品缺陷——FC-01 `/fusion route-reset` 与 `/fusion route` 统一 live-Agent 生效合同；FC-02 明确配置但不可用的 Lead 默认模型不再被替换，请求在 provider I/O 前显式失败；FC-03 统计折叠作用域/generation/in-flight 围栏与 wire v2 `statsComplete`、Client 真实覆盖；FC-04 连接同步改为可撤销凭证（Connection Generation + binding 身份 + per-Session epoch）；FC-05 归档 stop 失败运行时保守撤回与插件 unload held-approval 收敛——并完成 FC-07 全部真实浏览器 E2E 资源治理（父 Runner 持有 Managed Browser + Driver attach；旧路径基线残留 10 进程 / 187,572 KB / 端口开放 / Profile 残留，新实现 0；15 项进程级测试与 3 轮真实 Chrome 测量零残留，见 [M7 E2E 浏览器资源管理](../reference/m7-e2e-browser-resource-management.md)）。最终候选 Tarball（当轮工作树 `pnpm pack`）SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`（439,745 B / 111 members），`types:packed`（34 peers，strict consumer）、`smoke:packed` 32/32、`compat:check`、`docs:check` 通过；最终 packed E3、`verify:all` 与逐项缺陷关闭证据以 [M7 验证报告](../reference/m7-verification-report.md) 为准。2026-12-01 非嵌套 macOS 外部验证在同一最终候选上补齐 G7-12（Sandbox 46/46、M6 38/38、生命周期 159/159 + 1 N/A、`verify:all` exit 0、Artifact 重建 byte-identical）。**当轮 G7 = PASS**；已按维护者 2026-12-01 授权提交并推送（未 tag/Release/publish）。
- **CMRR（2026-12-01，跨里程碑审查整改）**：两份独立全仓库审查（Astra，审查基线 `23e5d8a5`；ChatGPT）均给出 REQUEST CHANGES，合并 25 项 Finding；CMRR 关闭本轮 21 项，4 项登记为 M8 技术债。整改基线 `main/352c5509…`（与审查提交只差 8 个文档文件）。Astra 九份反例先在未修改基线 worktree 上 9/9 复现，修复后同一批断言 9/9 失败（错误行为消失），并转化为正式正确性回归。交付：统一执行准入谓词与失败关闭的首次绑定、启动恢复尊重已持久化的 uncertain Effect 与 Activation（`acknowledged` 只解决决策、不伪造原生事实）、同步 teardown 围栏 + `abortAll()`、知情审批展示真实操作事实、结果事件先去重再配对的证据归属、冻结内容验收 + Lead `taskAcceptances` + 精确幂等重放（Schema v11 `task_progress.task_revision`）、逐 Native Session 唯一统计与真实 rc.5 flat token wire、`lastUsed`-only 实际模型、Resume interrupt 卡片、Fusion 缓存隔离与日志最小化、E2E 进程实例身份与恢复材料保留。外部专项复验（2026-12-01，非嵌套 macOS）已完成：候选三指纹与 Tarball 字节一致，Sandbox 46/46、E2P 19/19、33/33、11/11、生命周期 159/159 + 1 N/A、长时工具热卸载 54/54、WP-07 零残留/零外部误清理；其发现的 **EXTV-01**（仅剩 uncertain Activation 的恢复确认后 `settled`）与 **EXTV-02**（模型菜单驱动选择器）均已修复并复验——packed E3 recovery **36/36**、main **71/71**、deny 52/52、stop 53/53、dual 57/57。新鲜证据：`CI=true pnpm verify:all` exit 0（77 test files / 541 passed / 1 skipped，smoke:compose 32/32，pack:check / types:packed / smoke:packed 通过）；E1+E2 73 files / 487 passed；候选 Tarball SHA-256 `b7d2921e…`（453,439 B / 113 members）。`v0.0.0` 未发版；工作树未提交、未 push。**M7 Maintainer Acceptance = PENDING FINAL REVIEW；M8 Readiness = READY AFTER MAINTAINER ACCEPTANCE。** 见 [CMRR 验证报告](../reference/cmrr-verification-report.md)、[Finding Ledger](../reference/cmrr-finding-ledger.md) 与 [外部专项复验报告](../reference/cmrr-external-validation-report.md)。

## 进度总账

| 阶段 | 目标 | 状态 | 发布 | 退出证据 |
| --- | --- | --- | --- | --- |
| 文档基线 | 需求、架构、验收、决策与追踪文档迁入九分区文档系统 | 完成（2026-11-28） | 未发版（`v0.0.0`） | [迁移记录](../plans/completed/2026-11-28-docs-migration.md) |
| 工程初始化 | pnpm workspace 四包、单一发布包、DSH `0.2.2` 基线（rc.5 开发 Pin / rc.1 最低目标）与生命周期冒烟 | 完成（2026-11-28） | 未发版（`v0.0.0`） | [初始化计划](../plans/completed/2026-11-28-monorepo-and-dsh-baseline.md) |
| M1 | 原生接口合同、独立 Fusion Mode、PTC 集成与 M1-A～D 风险 Spike | 完成（2026-11-28，G1 通过含限制） | 未发版（`v0.0.0`） | [M1 验证报告](../reference/m1-verification-report.md)；[证据索引](../reference/m1-evidence-index.md)；[计划](../plans/completed/2026-11-28-m1-native-integration.md) |
| M2 | 领域状态与事务持久化 | 完成（2026-11-28，G2 通过含限制） | 未发版（`v0.0.0`） | [M2 验证报告](../reference/m2-verification-report.md)；[证据索引](../reference/m2-evidence-index.md)；[计划](../plans/completed/2026-11-28-m2-domain-state-and-persistence.md) |
| M3 | 原生双 Agent 主链与控制权协议 | 已完成（2026-11-28，G3 = PASS WITH LIMITATIONS） | 未发版（`v0.0.0`） | G3 |
| M4 | 通信池、工具证据与续接组装 | 已完成（2026-11-29，G4 = PASS WITH LIMITATIONS） | 未发版（`v0.0.0`） | [M4 验证报告](../reference/m4-verification-report.md)；[证据索引](../reference/m4-evidence-index.md)；[计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| M5 | Global Plan、批次与整体验收 | 已完成（2026-11-29，G5 = PASS WITH LIMITATIONS） | 未发版（`v0.0.0`） | [M5 验证报告](../reference/m5-verification-report.md)；[证据索引](../reference/m5-evidence-index.md)；[计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| M6 | 用户控制、独立审批与 Runtime 兜底 | 已完成（2026-11-29，G6 = PASS WITH LIMITATIONS） | 未发版（`v0.0.0`） | [M6 验证报告](../reference/m6-verification-report.md)；[证据索引](../reference/m6-evidence-index.md)；[计划](../plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) |
| M7 | 客户端集成、角色视图与发布包构建 | 已完成。M7 Maintainer Acceptance = **ACCEPTED**（2026-12-03） | 未发版（`v0.0.0`） | [M7 验证报告](../reference/m7-verification-report.md)；[维护者最终签收](../reference/cmrr-verification-report.md#104-维护者最终签收) |
| M8-A | Foundation & Capability Audit | **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-03）；External Validation = PASS WITH LIMITATIONS；Implementation Review = ACCEPTED；Coverage Candidate = FORMAL CANDIDATE COMMITTED；Coverage Accepted Baseline = **ACCEPTED**；Plan = **ARCHIVED** | 未发版（`v0.0.0`） | [M8-A 综合交付报告](../reference/m8-a-final-report.md)；[最终独立验证报告](../reference/m8-a-final-independent-validation-report.md)；[统一证据导航](../reference/m8-evidence-index.md)；[已归档计划](../plans/completed/2026-12-03-m8-a-foundation-closure.md) |
| M8-B～G | Native UI / Runtime / Platform / Coverage / Release / G8 | **M8-B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（2026-12-06）；M8B2-D-F01 OPEN；B3～G NOT STARTED / NOT AUTHORIZED** | 未发版（`v0.0.0`） | [M8 技术设计](../architecture/m8-technical-design.md)；[M8-B2 验证报告](../reference/m8-b2-verification-report.md)；G8-01～09 |
| M9 | 真实模型基准与阈值校准（独立授权） | 未开始（待独立授权） | 未发版（`v0.0.0`） | G9 |

## 版本编号、里程碑与发布纪律

- **版本口径**：里程碑状态与发布状态只在本文更新；`v0.0.0` 表示尚未发布。首轮可用版本在 M1 立项时确定编号，之后按 tag 发布（`pnpm release <kind> --tag`）。
- **推进策略**：默认按依赖顺序串行；M1 与 M2 已完成，M2 的持久化状态核心（作用域事务、可信身份、Handoff/Effect Journal、幂等与恢复）是 M3 的直接前置；M9 需独立预算与 Provider 授权，可与 M7/M8 并行，但未完成真实模型烟雾测试前不得宣称性能收益或满足完整发布条件。
- **发版同步**：打 tag 前必须把本表的发布状态从“未发版”更新为“随 `vX.Y.Z` 发版”，并同步更新 `CHANGELOG.md` / `CHANGELOG.en.md`，再核对[验收标准](../requirements/dsh-fusion-mode-acceptance.md)中的 AC 与 S 门槛。
- **计划边界**：单次任务的施工与验证证据写在本仓库 `docs/plans/`，不写进本表；本表只记录里程碑级状态。

---

## 实施里程碑与依赖关系（M1～M9）

```mermaid
flowchart TD
  R[架构评审与立项确认] --> M1[M1 原生接口合同、工程骨架与风险 Spike]
  M1 --> M2[M2 领域状态与事务持久化]
  M2 --> M3[M3 原生双 Agent 主链与控制权协议]
  M3 --> M4[M4 通信池、工具证据与续接组装]
  M4 --> M5[M5 Global Plan、批次与整体验收]
  M5 --> M6[M6 用户控制、独立审批与 Runtime 兜底]
  M6 --> M7[M7 客户端角色视图与发布包构建]
  M7 --> M8[M8 集成回归与安全发布验收]
  M8 --> G[发布决策与正式授权]
  M6 --> M9[M9 真实模型基准与阈值校准 - 独立授权]
  M9 --> G
```

> **推进策略**：主线推荐按依赖顺序串行推进，确保接口合同清晰稳定。**M1 阶段必须优先跑通四个高风险技术验证（Spike）**，避免开发到中后期才发现原生接口不可用。**M9（真实模型基准测试）** 可在 M6 完成适用安全门槛并获得独立预算授权后，与 M7/M8 并行开展；不得因等待真实模型预算而阻塞不涉及收费请求的独立工程模块，但未完成真实模型烟雾测试与授权前，不宣称任何性能收益或满足完整发布条件。

### M1 — 原生接口合同、独立 Fusion Mode、PTC 集成与风险 Spike（已完成）
- **进入条件**：完成架构评审，确认 DSH `0.2.2-rc.5` 开发基线（最低支持版本 `0.2.2-rc.5`）与代码仓库位置。
- **核心任务**：锁定 Node/pnpm、peer 依赖与许可证；搭建 `contracts`/`host`/`client`/`bundle` 工作区与测试运行器；完成下述**基础工程任务**与四个最小验证实验（每个实验须附源码引用、真实断言与可复现结果）。基础工程任务编号不占用 M1-A～D。

| 基础工程任务 | 目标 | 退出证据 |
| :--- | :--- | :--- |
| **Fusion Mode 注册** | 通过原生 agent preset 机制注册与 Standard/PTC 平级的 `Fusion` 模式（含独立角色、Preset、System Prompt、工具可见性与模型路由） | 真实 Web Host 中可识别/选择；Standard/PTC/Minimal 零改动；headless 降级不破坏 profile |
| **PTC 基础集成** | 复用原生 PTC executor/runtime/SDK，使 `collab_*` 仅以程序内 SDK 绑定暴露 | 模型只直调 `run_code`；原生+插件工具同程序可用；内部调用事件可配对；模式隔离成立 |

| 实验编号 | 验证目标 | 退出证据要求 |
| :--- | :--- | :--- |
| **M1-A** | **Sidekick 独立审批通道**：由委派的 Sidekick 发起需审批的原生工具请求，真实用户允许/拒绝，且不唤醒 Lead | 真实权限链路上的 `pending`、决议结算与原工具结果；`allow-once` 成功、`deny` 无副作用；若原生自动拒绝且无扩展接口，明确列出上游阻塞点与最小 ADR，严禁关闭 Sandbox |
| **M1-B** | **整体协作 Stop 接线**：真实 Web 端 Stop 控件或原生中断钩子路由至活动中的 Sidekick | 原生操作取消、无完成标记、无替代唤醒或兜底误触发；明确 Stop 与待审批取消的优先级 |
| **M1-C** | **首次激活预绑定与 System Prompt 装配**：新 Sidekick 首次请求前的确定性身份绑定与上下文注入 | 双域各自注入不同标识（canary）且不串域；`Continue`+delta 出现在真实 `source.sections`，`Fresh` 不含旧材料；源 Turn 安全结束后目标才启动 |
| **M1-D** | **客户端集成与 SQLite 打包**：最小 `dsh.client` 双端模块、Projection/Remote 及 `node:sqlite` 驱动验证 | 角色状态刷新不触发模型请求；私有 DB 可正常打开、迁移与重启；打包后在干净 profile 下完成安装测试 |

- **退出门槛（G1，2026-11-28 判定：通过含明示限制）**：目标接口能力与限制明确，工程构建与冒烟测试通过，原生权限不降级；`0.2.2-rc.1` 至少保持组合/生命周期冒烟通过，完整原生行为矩阵以 `0.2.2-rc.5` 为准；上游阻塞如实记录（`setApprovalPolicy` 恢复审批、out-of-tree 客户端无新增 Remote endpoint、宿主嵌套沙箱限制）；M1-A～D 结果与证据见 [M1 验证报告](../reference/m1-verification-report.md) 与 [证据索引](../reference/m1-evidence-index.md)。

### M2 — 领域状态与事务持久化
- **进入条件**：`contracts` 与存储驱动方案通过 G1 验证。
- **核心任务**：实现 Lead Session 作用域隔离、可信 Actor 解析、`RoleBinding`、`GlobalPlan`/`PlanTask`/`Batch` Schema、单域串行命令队列、SQLite 迁移、短事务、`audit_events`/`effects` 幂等与保守恢复状态。
- **退出门槛（G2）**：领域单元测试（E1）与数据库故障注入测试通过；跨域同业务 ID 不串线；`owner`/`epoch`/Stop 与 Handoff 状态原子提交；DB 异常时 fail closed；至少通过一个真实跨进程重启正例与一个 `uncertain` 负例，严禁盲目重放。

### M3 — 原生双 Agent 主链与控制权协议
- **进入条件**：通过 G2，且 M1-C 预绑定路径可用。
- **核心任务**：实现独立模型路由与推理强度配置、Lead 跨 Turn 持久、Sidekick 按 Batch 创建、同批返工/升级恢复、验收或废弃后终止逻辑身份；注册 `collab_*` 工具、准入 guard、Handoff 状态机与安全 Turn 边界激活。
- **退出门槛（G3）**：先跑通最短 Headless 再跑通真实 Web；验证独立请求元数据、未选历史隔离、Lead 休眠、`concludeTurn` 无额外源请求、失败不切换 `owner`、重复交接不重复创建 Agent。

### M4 — 通信池、工具证据与续接组装
- **进入条件**：通过 G3。
- **核心任务**：实现会话级 `collab_communicate` 与 Search/Query、原生 `session/event` 自动配对与完整性/预算管理、Completion 与 Continuation 联合提交、版本失效回退 `Fresh`、Lead 修复增量补充（delta）及 System Prompt 装配；重跑双角色原生 Compaction 保留测试。
- **退出门槛（G4）**：语义重复允许且事务去重；同响应普通工具 + `communicate` 不唤醒 Lead；跨 Lead Session（含同 Workspace）查询严格拒绝；`Continue` 有效、缺失/过期自动 `Fresh`、`pending` 拒绝、未授权拒绝；返工后生成新版 Continuation 且 Lead delta 真实注入。

### M5 — Global Plan、批次与整体验收（已完成）
- **进入条件**：通过 G3 与 G4。
- **核心任务**：实现 Lead 创建/修订 Global Plan、Batch 委派快照、Sidekick 任务进度与局部调整、批次轻量验收（亲自修复或回交返工）与全局整体验收及最终交付说明；确保简单任务无需强建复杂 Plan，且永久无用户编辑入口。
- **退出门槛（G5，2026-11-29 判定：PASS WITH LIMITATIONS）**：在真实 Git 测试仓库上完成“两批多 Task + 故意植入错误 → 验收拒绝 → 分别测试原 Sidekick 返工与 Lead 自修复验 → 全局集成验收”闭环；进度更新不唤醒 Lead；最终由 Lead 输出交付说明。
- **实施结果（2026-11-29，G5 = PASS WITH LIMITATIONS）**：插件自有 Global Plan 与正式 Batch 工作流落地——Criteria 版本化，每次 Plan/Batch 修订写入不可变快照；Batch 以不可变委派快照定义并在首次委派时渲染确定性 Batch Brief；Sidekick 通过 `collab_task_progress` 维护 Task 进度且不唤醒 Lead；正式批次验收逐条核对 Criteria 结果与真实原始工具证据，证据不足或错误时持久化失败结论并保留可修复状态；Lead 可自修复并记录修复补充，或同批返工原 Sidekick 后复验；全局整体验收独立于批次通过，通过后由 Lead 输出最终交付说明；无 Plan 的简单任务走有界轻量路径；Schema v5 单调迁移新增 Plan/Batch 修订、Batch–Task 关系与验收/修复绑定，并完成 PF-05（单写者接管保守化）与 PF-06（修复补充基准绑定与完整 Payload 幂等）两项工程修复。验证：E2 `tests/native/m5-chain.spec.ts` 覆盖真实 Git 工作区两批多 Task 闭环；E3 `pnpm e2e:m5:headless` 54/54、`pnpm e2e:m5` 65/65（刷新后零模型请求、零新 Session）；E2P `pnpm e2e:m5:lock` 28/28 与 `pnpm e2e:m2` 19/19 回归通过；详见 [M5 验证报告](../reference/m5-verification-report.md) 与[证据索引](../reference/m5-evidence-index.md)。
- **实施结果（2026-11-29，G6 = PASS WITH LIMITATIONS）**：M6 用户控制、独立审批、Stop/Pause/Steering、Recovery Case 与 Runtime 兜底均完成；M6-R 解除低内存声明构建阻塞；M6-S 取得非嵌套 macOS `workspace-write` 44/44、Pause/Resume 41/41 等安全证据；M6-Final 将兼容基线收敛为 rc.5，证明审批策略保护不覆盖更新的用户限制、非 Fusion 原生审批不被接管、重启后旧 Approval 明确不可结算。最终门禁 `verify:all` exit 0（37 测试文件，252 passed / 1 skipped），新鲜 allow/deny/restart 为 36/36、38/38、39/39。详见 [M6 验证报告](../reference/m6-verification-report.md) 与[证据索引](../reference/m6-evidence-index.md)。

### M6 — 用户控制、独立审批与 Runtime 兜底
- **进入条件**：通过 G3/G4/G5，且 M1-A/B 路径可用（若某项未通，独立模块可继续推进，但不得宣称整体完成）。
- **核心任务**：实现用户整体 Stop、暂停、中途纠正（同批修订或废弃新建）、`epoch` 失效与审批取消、Sidekick 独立审批 Remote 结算、保守恢复确认与事件驱动 Runtime 兜底（异常退出处理、保守等价失败提醒、Ping-Pong 防护与客观 `forced` 交接）。
- **退出门槛（G6，2026-11-29 判定：PASS WITH LIMITATIONS）**：真实 Web 端核心 Stop、独立审批、中途纠正与安全负例已通过；重启后旧 Approval 明确不可结算，非 Fusion 审批保持原生路径，macOS 原生 Sandbox 强制证据有效。限制：M7 正式 UI、M8 其他平台 Sandbox、M9 真实模型校准。

### M7 — 客户端集成、角色视图与发布包构建
- **进入条件**：保留历史 G6 = PASS WITH LIMITATIONS；FND-RF 已完成 PF-09～18、原生接缝、正式 packed 纵向原型与非嵌套 Sandbox 复验，**FND-RF = COMPLETED，M7 Foundation = PASS WITH LIMITATIONS，M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW**；维护者已正式授权 M7 第二轮（Implementation Preflight + M7-B～G）。
- **核心任务**：遵循 [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md) 与 [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)。M7-B～G 已交付正式视觉/历史/生命周期、运行控制与审批/Recovery、Handoff/Plan、模型配置/统计与生产装配，并取得正式 packed E3 证据。非嵌套 macOS `workspace-write` OS 强制（46/46）与卸载期间活动 Sidekick 收尾专项（52/52）已由 2026-11-30 外部验证补齐；**G7 = PASS**，发布与 commit/push/tag 仍由维护者审查。
- **退出门槛（G7）**：真实浏览器中角色活动/等待审批/停止状态与 Host 事件严格一致；刷新与重连不触发模型请求；无源码硬编码绝对路径；已卸载插件不残留后台运行。
  细化见 [G7-01～12](../requirements/dsh-fusion-mode-acceptance.md)（已执行；G7 = PASS）。

- **M7-IRF（2026-12-01，增量审查修复）**：维护者实际源码增量审查判定 M7 架构 ACCEPTED、Implementation Review = REQUEST CHANGES，并纠正 UI-26：插件全局配置必须经 `plugins.bundle.config` 接入原生设置体系、不得放在 Composer 模型菜单。本轮完成 IRF-01～08：部署默认改为原生插件配置（`dsh-fusion-mode-service` 行的 schemastery volatile 字段）并注册原生设置页；Session 配置在 Lead 创建时冻结进 `route_overrides`，Reset 复制当前默认；Recovery 观察版本自动冻结、陈旧/断线禁用确认；统计 Store 改为真实投影变化批量重算并覆盖全部非 live Sidekick（Host 有界折叠），刷新后总数不丢、覆盖如实；连接门禁改为插件级 `FusionReadiness`（connection 代际 + `refreshProjections` 权威同步证明）；工作台按 Native Binding 身份管理订阅与偏好、dispose 完整释放；Host 注册原生归档准入（plain archive 拒绝、stop-and-archive 走 durable Pause、归档中拒绝控制、unarchive 后有界重发），并核实 rc.5 无 Session 删除、web profile 的运行中 `dsh plugin remove` 为 HMR live recompose。浏览器 E3 还暴露并修复了 4 个真实产品缺陷（设置页空模型下拉、模型菜单 Effort 解析错误、提示 DOM hook 被原生 Tag 丢弃、unarchive 后陈旧归档投影）。**依赖变化**：新增运行时库依赖 `@deepseek-ai/schemastery ~3.19.0` 与 8 个类型/宿主接缝 peer；Schema v10、wire v2、DSH 精确 `0.2.2-rc.5`、单一发布包、`approvalBridge: hold` 均未变。新鲜证据：`verify:all` exit 0；Packed E3 全场景 571/571（12 个浏览器场景）+ recovery 36/36；生命周期专项 149/149 + 1 NOT APPLICABLE；M6 控制回归 280/280；M6 控制回归 38/40/40/43/38/40/41；生命周期专项见验证报告 §14.5。**G7 附带条件维持记录**：Session 删除 = NOT APPLICABLE（rc.5 无该操作）；非嵌套 macOS OS Sandbox 强制已在最终候选补跑 46/46（`sandbox-exec` 预检 exit 0，证据 `evidence/m6-s/sandbox-e2e/`）。M7-IRF = COMPLETED，已按维护者 2026-12-01 授权 commit/push，当时待维护者复判；未 tag / Release / publish。

- **M7 Final Closeout（2026-12-01，FC-01～07）**：按“不扩大 M7”的授权关闭复审剩余缺陷并治理 E2E 资源。FC-01 Reset 与 `/fusion route` 统一 live-Agent 生效合同（E2 4 项，修复前 3 项失败）；FC-02 显式配置但不可用的默认不再被替代（E2 4 项，修复前 2 项失败）；FC-03 Host 折叠 scope/generation/in-flight 围栏 + wire v2 `statsComplete` + Client 真实覆盖（E2 竞态 + E1 29 项统计测试）；FC-04 连接同步可撤销凭证（E1 27 项 = 19 既有 + 8 新增）；FC-05 归档失败运行时保守撤回与插件 unload held-approval 收敛（E2 2 项；E3 `m7-uninstall` 159/159 + 1 N/A，新增活动长时工具热卸载 `m7-closeout-lifecycle` 54/54）；FC-07 全部真实浏览器 E2E 改为父 Runner 持有 Managed Browser + Driver attach（15 项进程级测试、3 轮真实 Chrome 测量、9 个 Runner 入口；旧基线 10 进程 / 187,572 KB → 0，见 [M7 E2E 浏览器资源管理](../reference/m7-e2e-browser-resource-management.md)）。最终候选 Tarball（当轮工作树 `pnpm pack`）SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`（439,745 B / 111 members）；最终 packed E3 与 `verify:all` 结果、逐项关闭记录与 G7 复判证据见 [M7 验证报告](../reference/m7-verification-report.md)；2026-12-01 非嵌套 macOS 外部验证在同一最终候选上补齐 G7-12（Sandbox 46/46、M6 38/38、生命周期 159/159 + 1 N/A、`verify:all` exit 0，Artifact 重建 byte-identical）。**当轮 G7 = PASS**；已按维护者 2026-12-01 授权提交并推送（未 tag/Release/publish）。

### M8 — 集成交付与安全发布验收（七阶段）

维护者已把 M8 重新划分为七个实施阶段；本路线替代此前的 M8-A～F 六阶段方案。建议主线串行推进，允许独立调查合理并行，但不得让多个 Agent 同时无协调修改共享生产模块。**覆盖率治理贯穿 M8 全程。**

| 阶段 | 名称 | 正式范围 | 状态 |
| --- | --- | --- | --- |
| **M8-A** | Foundation & Capability Audit | 能力、基线与设计（已授权） | **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；最终独立验证 **PASS WITH LIMITATIONS**；Implementation Review **ACCEPTED**；Coverage Candidate **FORMAL CANDIDATE COMMITTED**；Accepted Baseline **ACCEPTED**；Plan **ARCHIVED** |
| M8-B | Native UI Conformance | B1 Native Lead Authority & Fusion Composition（Mapping A；B1-PRE / A～E）；B2 Approval / Recovery / Plan / Statistics；B3 Sidekick / Handoff / 视觉集成 + M8B1-D-F01 Native Control Placement 强制整改 + 原生 Subagent 控制实现专项参考/验证 + TeamBoard 延期验收；最终 UI 验收前关闭 | **B1-PRE = COMPLETED / PASS WITH LIMITATIONS**（2026-12-04；Architecture = **MAPPING A ACCEPTED**，ADR-0037；B1-A Readiness = **READY WITH CONDITIONS**）；B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；**B1-B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（2026-12-05；FR-B2 真实 SIGKILL 7/7 PASS；**FR-B1 历史 FAIL 已由 CRG-01～07 最终正式复验取代：run `91427446…` 四门 PASS、879 tests / 878 passed / 1 skipped、Historical Regression PASS（0/0/0）、Changed-code 100%×4、完整工程门禁 PASS；仅 Test Harness 指纹变化；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；Commit / Push = completed per maintainer authorization**；FR-B3/B4 真实 UI 矩阵；**F1-A/F1-B 已修复**；**Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 关闭）；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED**）；**B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（2026-12-06；B2-A/B = PASS；B2-C = PASS WITH APPROVED EVIDENCE BOUNDARY；B2-D = COMPLETED WITH DEFERRED REMEDIATION；B2-E = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS；DEC-B2-01～06 已入库；**M8B2-D-F01 = OPEN / M8-B3 强制整改**；见 [m8-b2-verification-report](../reference/m8-b2-verification-report.md)）；B3 = NOT STARTED / NOT AUTHORIZED；**M8B3 强制义务 = M8B1-D-F01 + M8B2-D-F01 + TeamBoard**；M8-B 整体 UI acceptance 仍 BLOCKED、G8-03 = NOT PASSED |
| M8-B3 | Sidekick / Handoff / 视觉集成 + 强制整改 | M8B1-D-F01 Native Control Placement、M8B2-D-F01 Statistics Information Architecture、原生 Subagent 控制实现专项参考、TeamBoard 延期验收、最终视觉验收 | **NOT STARTED / NOT AUTHORIZED**；三项强制义务必须在 M8-B 最终 UI 验收前关闭；G8-03 仍为 NOT PASSED |
| M8-C | Runtime & Resource Optimization | M8-DEBT-01 Evidence Index、M8-DEBT-02 Projection、资源治理 | NOT STARTED |
| M8-D | Cross-platform Security & Compatibility | 平台、安全、迁移与生命周期 | NOT STARTED |
| M8-E | Test Coverage & Quality Engineering | 全仓库覆盖率闭合与测试质量 | NOT STARTED |
| M8-F | Release Engineering & Supply Chain | 唯一发布 Artifact、部分发布恢复、供应链（M8-DEBT-03/04） | NOT STARTED |
| M8-G | Integrated Acceptance & G8 | 最终候选冻结与工程集成验收 | NOT STARTED |

- **进入条件** — G1～G7 已按记录限制签收；M8-A 已获最终签收并交付能力矩阵、真实性能与覆盖率基线、平台与发布工程审计、M8-B～G 技术设计；Coverage Accepted Baseline = **ACCEPTED**；M8-B1 目标架构 = **MAPPING A ACCEPTED**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)），B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**（B1-A Readiness = **READY WITH CONDITIONS**；见 [B1-PRE 报告](../reference/m8-b1-preflight-report.md)）。四项 CMRR 延期事项见 [Finding Ledger](../reference/cmrr-finding-ledger.md)。
- **M8-A 最终签收（2026-12-03）** — 处理 M8A-R01～R11 与 FC-Final-01～07：覆盖身份与对象级基线、merge 与多层采集、全仓库 Scope 审计、Changed-code Coverage、SP-01 隔离 PoC、H07 调查、文档与证据身份治理、最终独立验证。正式 run `caa03602…` 四门全 PASS；正式候选 `792d120b…` 已提交并获 **Accepted Baseline（MD-01）**；M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**，Plan 已归档。M8-B1 架构先由 MD-02 调整为 **Composer Selective Native Fork**（该实施路线后于 2026-12-04 被 ADR-0037 Mapping A 部分取代；B1-PRE 完成 = PASS WITH LIMITATIONS、实现 NOT STARTED）；视觉参考 = ACCEPTED AS FOUNDATION，最终 UI 验收 = DEFERRED TO M8-B。Changed-code Gate = **UNCOVERED**（仅 M8-A 的一次性例外，M8-E E-01）；M8A-V10-F1 = **OPEN / TRACKED**（M8-B2 前置）；H07 根因未确立、剩余风险保留。M8-B 仍 **NOT STARTED / NOT AUTHORIZED**。

- **M8-B1-PRE 完成（2026-12-04）** — Native Composer Fork 可行性调查与工程预检：源码身份（334 个 DSH 包全 MIT；3,070/3,070 src 文件与上游 tag 逐字节一致）、依赖闭包（A 30 文件/4,961 行；B-core ≈9,081 行；公开组件复用 NEGATIVE；端到端 Fork 构建 NOT VERIFIED）、真实 Host+Chromium 条件接管（Fusion Lead 接管；Standard/PTC/Minimal 真原生；Sidekick/Subagent 隔离；Hero 投影未就绪不接管）、子 Slot 所有权（chain 不得渲染/重声明原生子槽）、第三方兼容（普通 Session 零污染；Fusion Lead 原生键扩展不可见）、Pending Interaction（Approval/Ask/Plan Review 真实可达；升序 priority 确认 M7 表述需更正）、原生行为基线（7 次真实 run）、配置权威（`/model` 与 owner RPC 残留；SP-01 负面发现保留）、Fork 工程与 Coverage/上游治理合同。**M8-B1-PRE = COMPLETED / PASS WITH LIMITATIONS**；Source License = **PERMITTED WITH OBLIGATIONS**；最终架构 = **MAPPING A ACCEPTED**（DEC-A1～A7，ADR-0037）；B1-A + B1-A-Closeout = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；B1-B～E = **NOT STARTED**；M8-B 仍 **NOT AUTHORIZED**。报告：[m8-b1-preflight-report](../reference/m8-b1-preflight-report.md)；架构：[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)；计划：[2026-12-04-m8-b1-preflight](../plans/completed/2026-12-04-m8-b1-preflight.md)。


M8-A 的综合交付入口：[M8-A 综合交付报告](../reference/m8-a-final-report.md)（链接初始审计验证、Closure 报告、最终独立验证、Finding Ledger 与全部专题权威）。统一证据导航：[m8-evidence-index.md](../reference/m8-evidence-index.md)。权威产出：[技术设计](../architecture/m8-technical-design.md)、[原生 UI 能力矩阵](../reference/m8-native-ui-capability-matrix.md)、[原生视觉基线与差异矩阵](../reference/m8-native-ui-visual-baseline.md)、[性能基线](../reference/m8-performance-baseline.md)、[覆盖率基线](../reference/m8-coverage-baseline.md)、[覆盖率范围与统计方法](../reference/m8-coverage-scope-and-methodology.md)、[测试质量审计](../reference/m8-test-quality-audit.md)、[平台与发布工程审计](../reference/m8-platform-release-audit.md)、[验证报告](../reference/m8-foundation-verification-report.md)、[证据索引](../reference/m8-evidence-index.md)。**External Validation = PASS WITH LIMITATIONS（2026-12-03，独立 clean checkout / 非嵌套宿主 / Environment Waiver）**：正式 run `caa03602…` 四门 PASS，正式候选基线已提交；V-10 已补采原生 Team Board、原生 Plugin Settings/Fusion 配置页、Fusion Pause/Recovery/Sidekick 历史，视觉接受待维护者；新增 M8A-V10-F1（OPEN / M8-B2 前置）。H07 仍为根因未确立、风险保留。

- **M8-B1-A-Closeout 完成（2026-12-05）** — BA-R01～03 均 CLOSED / VERIFIED；两阶段 durable initialization、真实 Sidekick request、关键中断窗口持久化恢复、changed-code 四项 exact 100%、historical regression PASS、真实 packed Host/restart 82/0。Closeout = **COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS**；完整 abrupt-crash/生命周期/并发矩阵仍属 B1-B。报告：[m8-b1-a-closeout-report](../reference/m8-b1-a-closeout-report.md)。
- **M8-B1-B/C/D/E 完成（2026-12-05）= READY FOR MAINTAINER REVIEW（未 commit / 未 push）** — 在正式基线 `3e45f638…` 上完成原生融合集成与生命周期收口：**B1-B** 新增 9 项 native routing/durability Oracle（真实 Agent loop + scripted provider，含 L-01/L-06/L-07、S-03/S-04/S-05/S-06、BB-07 双 domain 隔离、BB-02 rebind 幂等）与真实 packed Host + Chromium 路由/恢复证据；**B1-C** 通过原生 `conversation.input.model.options` 追加 Sidekick Model/Effort/Reset，二级菜单复用原生 `Menu`/catalog，旧独立 Fusion Model Menu 移除；**B1-D** 原生图标 Pause/Resume/Global Stop，M6 Pause→Resume 真实运行 43/43，M8A-V10-F1 关闭；**B1-E** 最终 packed 候选真实 Host + Chromium **70 checks / 0 failures**（0 真实付费；CleanupOutcome = VERIFIED_CLEAN），M7 simple E2E 23/23，Agent Team 原生 switch 行保持、live remove 后原生菜单恢复、普通 Session 零 Fusion 行、GD-B Fusion 路径零原生默认写入。发现并最小修复 **F1（effective native preset）**：角色识别改用 durable `agent-preset/selected` 选择（`packages/host/src/effective-preset.ts`），修复"部署默认 preset 非 Fusion + Hero 选择 Fusion"不绑定问题。Changed-code 诊断覆盖率 Incremental 与 Cumulative 四项均精确 100%；formal sealed run 因本机沙箱拒绝 `/bin/ps` 的 2 项进程测试 = **BLOCKED BY ENVIRONMENT / DIAGNOSTIC**（不计 formal PASS）。B2/B3、M8-B2/B3、M8-C～G、M9 = **NOT STARTED / NOT AUTHORIZED**。报告：[m8-b1-b-e-verification-report](../reference/m8-b1-b-e-verification-report.md)；计划：[2026-12-05-m8-b1-b-e-native-integration](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)。

- **M8-B2 implementation closure（2026-12-06）** — Approval / Recovery / Plan / Statistics implementation evidence = **READY FOR MAINTAINER REVIEW**；final artifact `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`（509,888 B / 120 members）；canonical report = [m8-b2-verification-report](../reference/m8-b2-verification-report.md)。Maintainer Acceptance = **PENDING（该时点；最终签收见下一则）**；final formal verification record = **FR-B2 run 2 PASS（sealed run `00c95c24-c4d5-4f02-8d9d-805c48d878a1`）**；M8-B3 = **NOT AUTHORIZED**；M8B1-D-F01 = **OPEN / DEFERRED / NOT CONFORMANT**；Native Control Placement 未签收；TeamBoard = **NOT RUN**；G8-03 = **NOT PASSED**；Final M8-B UI Acceptance = **BLOCKED**。未 commit / push / tag，Project Version 仍为 `v0.0.0`。
- **M8-B2 final maintainer acceptance（2026-12-06）= COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** — B2-A Approval = COMPLETED / PASS；B2-B Recovery = COMPLETED / PASS；B2-C Global Plan = COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY；B2-D Statistics = COMPLETED WITH DEFERRED REMEDIATION；B2-E Integration = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS。DEC-B2-01～06 正式入库（[m8-b2-design-decisions](../reference/m8-b2-design-decisions.md)）；新增 **M8B2-D-F01 = OPEN / MANDATORY M8-B3 REMEDIATION**（[Finding](../reference/m8b2-d-f01-statistics-information-architecture.md)）。正式 closure formal run `9ed0bdee-3e38-40ae-8f78-46786232bc91`（`evidence/m8-b2/fr-formal/2026-12-06T09-43-26Z`）四门 PASS、941 tests / 940 passed / 1 skipped、Incremental 232/232·273/273·66/66·185/185、Cumulative 732/732·662/662·155/155·569/569、Historical Regression PASS（0/0/0）、默认工程门禁 PASS；artifact 仍 `76848bfd…`（509,888 B / 120）。M8-B3 = **NOT AUTHORIZED / NOT STARTED**；M8B3 强制义务 = M8B1-D-F01 + M8B2-D-F01 + TeamBoard；Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**、Project Version `v0.0.0`。

### M9 — 真实模型基准与阈值校准（独立授权）
- **进入条件**：具备可用的原生 Stop 与独立审批安全边界、隔离测试环境，并获得用户对 Provider、模型、预算与数据边界的明确授权。
- **核心任务**：实现真实费用计量与预算硬限制，冻结测试清单后运行标准测试集（T1 简单任务、T2 两批多 Task、T3 返工与 Lead delta、T4 用户纠正），对比单模型 Lead（BASE-L）、单模型 Sidekick（BASE-S）与双 Agent 方案（EXP）；基于真实模型轨迹校准 Runtime 兜底检测指纹与阈值（OQ-025）。
- **退出门槛（G9）**：提交包含任务通过率、真实成本、分角色与分用途 Token/缓存读写、端到端耗时、重复探索与漏检率在内的真实模型评估报告；无授权时保持阻塞状态，不发送未授权收费请求。

---

## 架构决策（ADR）计划与立项确认

### ADR 计划

> **实施说明**：下表的“实施期 ADR-0002～0011”是按冻结顺序预留的计划编号；实际建档使用四位编号，M1 已冻结 ADR-0002～0006，M2 已冻结 ADR-0007～0009（分别对应本表 ADR-002/003/004/006/007/008 的部分主题）。后续冻结继续使用下一个合法编号。

| ADR 编号 | 决策主题 | 冻结门槛 |
| :--- | :--- | :--- |
| **ADR-001**（实施期 ADR-0002） | 原生双 Agent 机制、锁定 DSH 版本与公开接口适配边界 | M1 |
| **ADR-002**（实施期 ADR-0003） | 按 Lead Session 隔离的事务状态服务（SQLite 驱动与衍生投影） | M1 / M2 |
| **ADR-003**（实施期 ADR-0004） | 串行 Handoff 协议、effect journal 与首次激活预绑定 | M1-C / M3 |
| **ADR-004**（实施期 ADR-0005） | Communication Pool 永久隔离、证据引用、预算与留存策略 | M2 / M4 |
| **ADR-005**（实施期 ADR-0006） | Continuation 联合提交与 System Prompt 确定性装配 | M3 / M4 |
| **ADR-006**（实施期 ADR-0007） | 原生用户 Stop、中途纠正与保守故障恢复 | M1-B / M6 |
| **ADR-007**（实施期 ADR-0008） | Sidekick 独立审批实现路径（及是否需要最小上游接口改动） | M1-A / M6（上游改动须批准） |
| **ADR-008**（实施期 ADR-0009） | Client 双角色视图、Slot/Projection/Remote 架构与布局 | M1-D / M7 |
| **ADR-009**（实施期 ADR-0010） | Runtime 确定性兜底策略与真实模型基准实验方法 | M6 / M9 |
| **ADR-010**（实施期 ADR-0011） | 插件打包发布形态、平台兼容矩阵与数据迁移/卸载策略 | M7 / M8 |

### 立项待确认事项

以下事项不预先假设或编造，须在对应阶段由项目负责人与决策方明确拍板：
- 仓库实际可用性（`package.json` 指向 `github.com/cherrchen/dsh-fusion-mode`）、各阶段负责人与启动授权（OQ-020 的包名可用性已于 2026-11-28 验证并关闭；治理项见 DEP-005）。
- 客户端产品布局及只读 Plan 已确认（OQ-011/027 产品决策关闭）；OQ-028/029 原生接缝仍待 M7-A/G7 验证。
- 历史数据留存期限、配额与清理策略（OQ-010），以及非直接前任的续接引用范围（OQ-007）。
- 真实模型基准测试的 Provider 授权、预算与量化阈值（OQ-014）。

> **ADR 编号说明**：本仓库 ADR 文件采用四位编号（`ADR-NNNN-*.md`）。`ADR-0001` 已用于[立项决策基线](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)；上表 10 项实施期 ADR 在冻结时按“实施期 ADR-0002～0011”建档（保留原规划编号 ADR-001～010 的对应关系）。开发与验证的执行规范见[实施与验证工作流](../development/implementation-workflow.md)。

- **M8-B1-PRE 补充调查 — ARCH-02/03 专项（2026-12-04）** — 输入权威与配置权威专项：Composer runtime 所有权矩阵、overlay 语义、候选 IA-A～E、CA-A～E 写权威审计、真实 Host+Chromium PoC（paste/block、`/fusion route`、owner RPC、请求配置）、联合架构裁决与最小上游合同。**Authority Investigation = COMPLETED — PASS WITH LIMITATIONS**；ARCH-02 完整解 = BLOCKED BY ARCHITECTURE（rc.5 回退 R1+R2 = VERIFIED WITH LIMITATIONS）；ARCH-03 完整解 = BLOCKED BY UPSTREAM（rc.5 NOT SINGLE AUTHORITY）；推荐 R4+R5+CA-E（需上游），rc.5-only R1+R2；B1-A Readiness = READY WITH CONDITIONS，B1-C Readiness = NOT READY。报告：[m8-b1-preflight-authority-investigation](../reference/m8-b1-preflight-authority-investigation.md)
- **M8-B1-PRE MSF round — Selective Native Model Selector Fork 再评估（2026-12-04）** — 按“不依赖上游修改”的约束重新评估范围更小的 Model Selector 选择性 Fork：原生 Model Selector 架构/最小闭包（3 文件/1,071 行）/生命周期/子槽所有权审计，真实 Host+Chromium selective-fork PoC（**55 checks / 0 failures**）。结论：按 Session 接管/委托 = **NOT SUPPORTED / NOT AVAILABLE（rc.5）**；唯一可行路线 **MSF-B（全局派生 + Session 分派）= SUPPORTED — VERIFIED WITH LIMITATIONS**；普通 Session = **NATIVE-DERIVED（全局）**，`.label`/`.options` 第三方贡献回归（需维护者接受）；原生输入运行时单一未变（**ARCH-02 AVOIDED BY SCOPE REDUCTION**）；ARCH-03 = **NOT SINGLE AUTHORITY（不变）**；推荐 MSF-B、次选 MSF-F；**NO FULLY CONFORMING SOLUTION ON RC.5**，D1～D8 待维护者裁决。报告：[m8-b1-preflight-model-selector-fork](../reference/m8-b1-preflight-model-selector-fork.md)。B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；B1-B～E / M8-B 仍 **NOT STARTED / NOT AUTHORIZED**。
- **M8-B1-PRE Mapping A — Native Lead Authority + Fusion Sidekick Authority（2026-12-04）** — 重新尝试 SP-01 §6.3 Mapping A：完整保留原生 Composer/Model Selector，原生 Session Model Selection 作为 Lead 唯一配置权威，Fusion 只派生 `routing.lead`；仅通过原生 `conversation.input.model.options` 追加 Sidekick Model/Effort/Reset。真实隔离 PoC（**82 checks / 0 failures**，含页面 reload 与真实 Host restart）验证：旧 `route_overrides.lead` 不再覆盖原生选择；新 Fusion Session 由 Deployment Default 初始化 Lead 且不写原生全局默认；Sidekick 行只改 Sidekick；probe remove 后原生菜单恢复。**MA-G1 = PASS WITH CONDITIONS**；**GD-A = NOT SUPPORTED；GD-B = ACCEPTED BY MAINTAINER**；**Batch Freeze = CONTRACT CHANGE REQUIRED**；Schema v12 / Wire v2 / Handoff v1 无需版本变更但语义需更新。**Mapping A 已被维护者正式接受为 M8-B1 目标架构（ADR-0037，DEC-A1～A7）**；Composer Fork = SUPERSEDED；MSF-B = VERIFIED FALLBACK；Virtual Fusion Model = REJECTED。B1 后续阶段：B1-A Native Lead Authority & Persistence；B1-B Routing Lifecycle & Execution Evidence；B1-C Native Model Selector Slot Composition；B1-D Native Collaboration Controls；B1-E Integration, Compatibility & Regression；B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**，B1-B～E = **NOT STARTED**，M8-B 仍 **NOT AUTHORIZED**。报告：[m8-b1-preflight-mapping-a](../reference/m8-b1-preflight-mapping-a.md)；架构：[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)。
- **M8-B1-A 完成与维护者签收（2026-12-05）** — Native Lead Authority & Persistence 正式生产实施完成：原生 Session Model Selection 成为 Lead 唯一当前权威，legacy `route_overrides.lead` 降级为历史/初始化证据且不再回写，Lead route/reset 退役，joint reset 只作用 Sidekick，`routing.lead` 从原生状态派生，cold Session 为 unknown/null。真实生产 packed Host = **82 checks / 0 failures**（reload + 真实 Host restart，零真实付费）；Changed-code Coverage 四项精确 100%，historical regression PASS，完整工程门禁 PASS。**B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；ARCH-03 B1-A 生产配置权威整改完成，完整协作生命周期验证仍待 B1-B；B1-B～E / M8-B2～G = NOT STARTED / NOT AUTHORIZED。报告：[m8-b1-a-verification-report](../reference/m8-b1-a-verification-report.md)；计划：[2026-12-04-m8-b1-a-native-lead-authority](../plans/completed/2026-12-04-m8-b1-a-native-lead-authority.md)。

- **M8-B1 FR 最终验证轮（2026-12-05）— PENDING FINAL CLOSURE** — FR-B2 真实跨进程 SIGKILL **7/7 PASS**（CR-01～06 有真实证据，CR-03(a) 明确为 fault-injection）；FR-B3 真实验证 Global Stop/Send 布局（不重叠、gap 185 px，中间为原生 Model/Effort seat）、Pause/Resume/Stop trusted click、Native Send 独立可达、Editor/Draft/Keyboard 保持，M6 pause 43/43、steer 38/38、stop-active 40/40；FR-B4 真实执行 /model popup 全链路、深浅主题、Locale（zh→en）、Agent Team 启用/停用确认、restart、live remove、窄窗；**F1（默认非 Fusion + Hero 选 Fusion / 默认 Fusion + Hero 选普通 Mode）经回归确认仍未修复 = FAIL / BLOCKED BY ARCHITECTURE**：Host 在 `agent/created` 绑定，早于 Hero 的 durable `agent-preset/selected`，`effective-preset.ts` 无法独立修复；FR-B1 formal 覆盖门禁后续已在非嵌套环境执行：四门/Changed-code/工程门禁 PASS，但 **Historical Regression = FAIL（3 object-regression）**，停止签收与提交（见 FR 报告 §2.1/§14.3）。报告：[m8-b1-fr-final-closure-report](../reference/m8-b1-fr-final-closure-report.md)。

- **M8-B1 CRG-01～07 / FR-B1 最终正式复验（2026-12-05）— PASS** — Historical Regression 三个对象（`packages/host/src/service.ts` 的 `1369:cond-expr:0`、`1621:cond-expr:1`、`4073:cond-expr:1`）经真实 native 行为测试补齐，最终命中 1/1/2；产品源码未改，仅 Test Harness 指纹 `7ec0fd5f…` → `a127d66c…`。最终正式 sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`：四门 PASS、94 files / **879 tests / 878 passed / 0 failed / 1 skipped**、Incremental 335/335·250/250·70/70·251/251、Cumulative 502/502·389/389·89/89·384/384、Historical Regression PASS（0/0/0）、完整工程门禁 PASS；artifact `1696e79f…`（492,310 B / 116）。历史失败 run `298657a4…` 与失败证据保留，不覆盖、不重新挂接。**Commit Readiness = READY FOR MAINTAINER REVIEW**（未自行签收/未提交）；Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 关闭），Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED；M8-B2 = NOT AUTHORIZED。报告：[m8-b1-fr-final-closure-report](../reference/m8-b1-fr-final-closure-report.md) §2.4。

- **M8-B1 最终维护者签收（2026-12-05）— COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** — B1-B = COMPLETED；B1-C = COMPLETED；B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS；M8-B1 = COMPLETED。正式工程证据 = sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`（四门 PASS、879 tests / 878 passed / 1 skipped、Historical Regression PASS、Changed-code 100%×4、工程门禁 PASS、artifact `1696e79f…`）。本签收为阶段性签收，不是完整 M8-B 视觉签收；`M8B1-D-F01` Native Control Placement = **DEFERRED / NOT CONFORMANT**，M8-B3 必须完成合法原生接缝整改、原生 Subagent 控制实现专项参考与真实验证、TeamBoard 延期验收；Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**。Plan 已归档至 [completed](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)。Commit / Push 已按维护者授权执行；不 tag、不 Release、不 npm publish。M8-B2 = NOT AUTHORIZED。
