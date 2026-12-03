# M8 技术设计（M8 Technical Design）

本文件冻结 M8-B～G 的技术设计、阶段边界与 G8 分组。它是 M8 的实施权威；M8-A 的调查证据见各 reference 文档。

## A. 范围与边界

| 阶段 | 名称 | 正式范围 | 本轮状态 |
| --- | --- | --- | --- |
| M8-A | Foundation & Capability Audit | 能力、基线与设计 | **实施中（本文件所属阶段）** |
| M8-B | Native UI Conformance | DSH 原生 UI 一致性整改（B1/B2/B3） | NOT STARTED |
| M8-C | Runtime & Resource Optimization | Evidence Index、Projection、资源治理 | NOT STARTED |
| M8-D | Cross-platform Security & Compatibility | 平台、安全、迁移与生命周期 | NOT STARTED |
| M8-E | Test Coverage & Quality Engineering | 全仓库覆盖率闭合与测试质量 | NOT STARTED |
| M8-F | Release Engineering & Supply Chain | 唯一 Artifact、部分发布恢复、供应链 | NOT STARTED |
| M8-G | Integrated Acceptance & G8 | 最终候选与工程集成验收 | NOT STARTED |

**串行主线**：B → C → D → E → F → G。覆盖率治理贯穿全程。允许独立调查并行，但不得让多个 Agent 无协调同时修改共享生产模块。

**阶段不变量**：M8-B～F 的每个阶段都必须保持 M1～M7 已接受的业务、安全与执行权威合同（见 `AGENTS.md` 的 52 条不变量）。

## B. M8-B — Native UI Conformance

### B.1 设计原则

复用优先级 P1 Native Reuse → P2 Native Extension → P3 Native Visual Replication → P4 Custom UI；每次 P3/P4 必须记录原因与原生源码引用。不得建立独立 Design System。

### B.2 M8-B1 — Composer 与模型选择

**目标**：唯一模型入口，删除 Fusion 自有「模型」按钮。

**原生能力依据**（实测）：
- `conversation.input.model.options`：list / session，原生模型菜单根面板的合法追加点；上游 `dsh-client-ui-agent-team` 已在用。
- `ModelDirectory`：公开导出的模型目录（与 `/model` 弹窗共用）。
- `ModelSelect` 组件本身**未导出** → 角色子面板需要 P3 视觉复刻。
- **不得**采用整槽遮蔽方案：`conversation.input.model` 被另一 entry 遮蔽后，其子槽 `.label` / `.options` 一并失去渲染权（子槽声明排他），会破坏上游 Agent Team 已挂载的模型菜单开关。

**实现方案**：
1. 在 `conversation.input.model.options` 注册 `id: 'fusion-model-roles'`；
2. 仅当 `sessionId` 属于 Fusion 域时渲染 Lead / Sidekick / Reset 三个条目（普通 Session 完全不渲染）；
3. 条目点击调用原生 `dismiss()` 关闭原生菜单，再打开 Fusion 自有面板；
4. 面板按原生两层结构复刻：角色 → Provider 分组 + 搜索 + 模型 + Effort；
5. 目录复用 `ModelDirectory`；选择经既有 Host 路由命令生效（不新增 RPC）；
6. 删除 `conversation.input.right` 中的 Fusion 模型按钮；保留原权限选择器与 `[Pause/Resume][Global Stop][Native Send]` 位置。

**受影响模块**：`packages/client/src/{index,controls,menu,catalog,locales}.ts(x)`；Host 路由命令不变。

**前置条件**：A-02 能力矩阵已冻结（已完成）。

**测试计划**：单入口 Oracle 七项；普通 Session 零污染的负例；disposer 恢复；无 Provider 请求计数。

**Coverage 要求**：新增/修改的可执行代码 100%；删除的代码不得留下未覆盖孤儿分支。

**视觉验收**：与原生模型菜单同 Theme/Locale/Viewport 的对照截图。

**退出标准**：单入口 Oracle 全部通过 + 真实 Chromium 证据 + 维护者视觉确认。

### B.3 M8-B2 — Approval / Recovery / Plan / Statistics

**Approval**：使用 `conversation.approval.card` SlotFactory 渲染 Fusion held approval，保持"调用方拥有授权与持久化"的语义切分；Host 仍是唯一授权方。

**Recovery**：保持持久 Recovery Case；面板视觉对齐原生审批/卡片层级。

**Global Plan**：rc.5 **有原生 `TodoPanel`**——它是 `dsh-client-ui-conversation` 内部 `conversation.input.dock`（list）的 `id: 'todo'` 条目，读 `todos` 投影。Fusion 在同一个 list 注册自己的条目（与原生 `todo` 并列），视觉按 `TodoPanel` 源码精确复刻（P3，依据真实源码）；默认折叠、只读、显示 accepted / effective total；**不**写 DSH 原生 Todo 存储。

**Statistics**：无独立 Stats Slot，但原生 `ActivityPill`/`UsagePill` 是 `conversation.composer.dock` 的 `id` 条目，源码注释明确支持"按 id 替换或新增单个 pill"。Fusion 用该机制提供聚合 pill，**不**修改原生单 Session 统计语义，并明确区分六类口径（Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown）。`ContextMeter` 硬编码，不扩展。

**退出标准**：正负例覆盖 + 统计口径可举证 + 无重复信息。

### B.4 M8-B3 — Sidekick / Handoff / 视觉集成

**Sidekick Workbench**：保持已接受的 A2 右栏布局；对齐原生 Subagent 面板的头部、历史选择器、只读 composer、状态与统计。内部委派消息必须通过 `conversation.chat.node`（keyed）或 `conversation.chat.user.before`（chain）以**可信 Fusion 事件身份**分派；无法证明身份时保留原生呈现。

**七类 Handoff**：**rc.5 不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配），因此只能按原生通用 Action Card / `turnTail` 的视觉惯例复刻，并在差异矩阵标为 `Unavoidable Upstream Limitation`。`conversation.chat.node` 的 key 是**封闭 `ChatNodeKind` 联合**；Fusion 当前以 `as never` 注册（`handoffs.tsx:174-178`），M8-B3 必须改为类型安全入口（`conversation.chat.turnTail` list）或完成 `ChatNodeDataMap` 声明合并。保持 durable record 与独立原生 Chat Node。

**运行控制**：原生 IconButton / Icon / Tooltip / Theme Token 替代 Unicode 文字符号。

**退出标准**：深浅主题、中英文、响应式、真实原生/Fusion 截图、新增代码完整覆盖。

## C. M8-C — Runtime & Resource Optimization

### C.1 M8-DEBT-01 Evidence Index

**现状**（实测）：`PtcEvidenceIndex` 单个扁平 `Map`，无容量边界、无域级释放；`records(sessionId)` 为 O(全局条目数)（30,000 条时 3.26 ms）。

**设计**：
- 按 Lead Session 分桶；未决集合与已匹配集合分离；
- 已完成因果关联（call 与 result 已配对且不再需要迟到结果）的记录可安全回收；
- 域结束（binding 结束且无未决）时整体释放；
- 缺失时的重建来源是 SQLite 的 durable facts，索引本身**非权威**；
- 未决记录**不得**用 TTL 删除。

**保持**：F3 Evidence Causality、Ambiguous Evidence 无新验收资格、Call occurrence identity、Root/Parent/Sub Call 归属、双域隔离、原始审计、不猜测缺失事实。

### C.2 M8-DEBT-02 Projection

**现状**（实测）：每次投影发布执行 `coordinator.snapshot()` 的 23 类全历史读取（其中 `listBatches` ×4、`listPlans` ×3 重复）；物化行数与 payload 随历史线性增长（5,000 audit 行时 p50 5.75 ms、payload 1.21 MB）。

**优化顺序**（强制按序评估）：
1. 消除重复触发（合并 `listBatches`/`listPlans` 调用）；
2. 窄读取（只取投影真正需要的当前有效行）；
3. 合理索引（`EXPLAIN QUERY PLAN` 取证）；
4. 活动状态与冷历史分离；
5. 语义去重；
6. 有明确失效条件的 Host Cache；
7. 仅在 1–6 不足时引入增量 Read Model。

**保持**：SQLite 唯一权威、Projection v2 语义、单调 revision、Generation/Binding/Epoch 围栏、重连可信全量同步、不丢失历史 Sidekick、统计完整性、合法操作资格。

**待补**：本轮未取得 `EXPLAIN QUERY PLAN` 实际计划 → M8-C 第一项。

### C.3 性能验收阈值（建议，待维护者确认）

见[性能基线 §3](./../reference/m8-performance-baseline.md#3-建议的性能目标待维护者确认)。不得承诺无测量依据的固定改进幅度。

## D. M8-E — Test Coverage & Quality Engineering

见[M8 测试覆盖率与质量工程需求](../requirements/m8-test-coverage-quality.md)与[测试质量审计](./../reference/m8-test-quality-audit.md)。

工作包：

| 工作包 | 范围 | 主要层级 |
| --- | --- | --- |
| E-01 | 更新全仓库基线与缺口清单；建立 diff 覆盖率 | E1 |
| E-02 | Contracts、领域状态机、SQLite | E1 + 真实 SQLite |
| E-03 | Host、原生集成、安全与异常 | E2 + E2P |
| E-04 | Client、UI、连接与统计 | jsdom + E3 |
| E-05 | Engineering Scripts、资源治理与平台分支 | E2P + 真实平台 |
| E-06 | 测试质量审计、Mutation Testing、100% 门禁 | 全层 |

**M8-E 必须在进入 M8-F 前完成正式退出验收**；若不能达到 100%，如实报告未闭合分支与阻塞原因，不得降低目标后进入 M8-F。

## E. M8-D — Cross-platform Security & Compatibility

- 平台声明纪律：`Supported — Verified` / `Supported with Recorded Limitations` / `Candidate Support — Not Yet Verified` / `Unsupported by Upstream` / `Not Applicable`。未验证平台不得标为支持。
- 现状：macOS arm64 已验证；Linux 仅 CI 门禁；Windows / WSL / SSH 零证据（见[平台与发布工程审计](./../reference/m8-platform-release-audit.md)）。
- 数据生命周期：无保留策略、无迁移前备份、无降级、卸载保留数据库 → 需形成正式清理路径与保留合同。
- 平台专属代码覆盖率缺口必须纳入 M8-E 计划，不得因平台暂不可用而排除。

## F. M8-F — Release Engineering & Supply Chain

**唯一正式发布 Artifact 合同**：

```text
Pinned Source
→ Approved Version
→ Build / Pack（一次）
→ Immutable Artifact Identity（SHA-256 记录）
→ Verification（pack:check / types:packed / smoke:packed / coverage / security）
→ Explicit Release Authorization
→ Publish Exact Verified Artifact（npm + GitHub Release 同一文件）
→ Remote Reconciliation（读回比对）
```

**部分发布恢复状态机**必须覆盖：npm 未发布 / 已发布且匹配 / 已存在但不匹配；GitHub Release 不存在 / 已存在；Asset 不存在 / 存在且匹配 / 冲突；workflow 中途失败；远端成功但本地回执未知；重复运行。

**供应链**：Actions 固定完整 commit SHA（关闭 M8-DEBT-04）、最小权限、trusted publishing / provenance、SBOM、license/NOTICE、漏洞审计通道。

**不执行真实发布。**

## G. Integrated Verification — G8-01～09

| Gate | 验收范围 | 主要输入 |
| --- | --- | --- |
| G8-01 | 功能完整性 | AC-01～24 |
| G8-02 | 安全与执行权威 | S-01～10 |
| G8-03 | Native UI Conformance | UI-01～31 + UI-C01～07 + 原生截图 + 维护者视觉签收 |
| G8-04 | 性能与资源稳定性 | M8-DEBT-01/02 关闭证据 + 同口径基准 |
| G8-05 | 平台及执行环境兼容性 | 平台矩阵 + 真实平台证据 |
| G8-06 | 持久化、迁移与生命周期 | schema v12 迁移 + 保留/卸载合同 |
| G8-07 | 100% Test Coverage & Test Quality | 四项精确计数 + Engineering + 质量审计 |
| G8-08 | 发布包与供应链 | 唯一 Artifact + 恢复状态机 + 供应链 |
| G8-09 | 最终证据、CI 与文档一致性 | 证据索引 + CI + 文档 |

这些是 G8 的**内部分组**，不改变 G1～G9 正式编号。

### G.1 追踪矩阵（追踪维度）

G8 必须逐项覆盖以下编号体系，缺失任一项不得无条件 PASS：

| 编号体系 | 范围 | 权威 |
| --- | --- | --- |
| AC-01～24 | 功能验收 | `docs/requirements/dsh-fusion-mode-acceptance.md` |
| S-01～10 | 安全硬门槛 | 同上 |
| UI-01～31 | M7 冻结产品基线 | `docs/requirements/m7-client-ui-design.md` |
| UI-C01～07 | M8 原生化的要求 | `docs/requirements/m8-native-ui-conformance.md` |
| M8-DEBT-01～04 | 原始技术债 | `docs/reference/cmrr-finding-ledger.md` |
| Coverage Requirements | 双域四项 100% | `docs/requirements/m8-test-coverage-quality.md` |

每条必须记录：Evidence Level（E0～E4）、Runtime Environment、Fresh / Historical Evidence、M9-only 标记。

### G.2 阶段依赖与提交边界

- M8-B～F 各自独立可审查提交；**不得**在一个提交中混合两个阶段的正式产品改动。
- 每阶段退出后更新 Roadmap 的里程碑状态与证据索引。
- M8-G 原则上不承担大量新增功能；发现真实缺陷允许定点处置，但不得以验收为名启动无边界重构。

### G.3 M9 边界

M9（真实模型基准与阈值校准）保持独立 Milestone，需单独授权。M8 的任何结论都不得替代 M9 的 Provider / 模型 / 预算 / 阈值验证。

## H. 维护者待决策清单（M8-A 产出）

| # | 决策项 | 影响 |
| ---: | --- | --- |
| 1 | M8-B1 的角色子面板采用「原生菜单 item + 自定义面板（P2+P3）」是否接受 | M8-B 主要工作量与视觉风险 |
| 2 | Global Plan 依原生 `TodoPanel` 源码做 P3 复刻（与原生 `id:'todo'` 条目并列）是否接受 | UI-C03 验收口径 |
| 3 | Fusion 统计经 `conversation.composer.dock` 的 pill 机制呈现聚合入口（不替换原生语义）是否接受 | UI-C03 信息架构 |
| 9 | 是否接受在 M8-B3 消除 Fusion 现有的 `as never` 类型逃逸（`fusion.sidekick.conversation` 与 handoff chat node） | 类型安全与可审查性 |
| 4 | Python 工程脚本的覆盖率合同（计入 / 等价验收替代） | Engineering 100% 定义 |
| 5 | 是否授权在 M8-C 前以 `EXPLAIN QUERY PLAN` 补齐查询计划取证 | M8-C 起点 |
| 6 | 跨平台支持范围（Windows / WSL / SSH 是否进入 M8-D 正式支持） | 发布声明与发布门禁 |
| 7 | 数据保留与清理策略（OQ-010 / NFR-08） | M8-D 数据生命周期 |
| 8 | M8-E 是否需要引入 Mutation Testing 工具依赖 | 测试质量治理方式 |
