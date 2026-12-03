# M8 技术设计（M8 Technical Design）

本文件冻结 M8-B～G 的技术设计、阶段边界与 G8 分组。它是 M8 的实施权威；M8-A 的综合交付入口是 [m8-a-final-report.md](../reference/m8-a-final-report.md)，调查证据与统一导航见 [m8-evidence-index.md](../reference/m8-evidence-index.md)。

## A. 范围与边界

| 阶段 | 名称 | 正式范围 | 本轮状态 |
| --- | --- | --- | --- |
| M8-A | Foundation & Capability Audit | 能力、基线与设计 | **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-03）；External Validation = PASS WITH LIMITATIONS；Implementation Review = ACCEPTED；Coverage Accepted Baseline = **ACCEPTED**；Plan = **ARCHIVED** |
| M8-B | Native UI Conformance | DSH 原生 UI 一致性整改（B1/B2/B3） | **NOT STARTED / NOT AUTHORIZED**（前置：Changed-code Coverage 能力已交付；Changed-code Gate = UNCOVERED / M8-A-only 例外；Composer 目标架构 = SELECTIVE NATIVE FORK / APPROVED，可行性 = PENDING M8-B1 PREFLIGHT；B2 须前置处理 M8A-V10-F1） |
| M8-C | Runtime & Resource Optimization | Evidence Index、Projection、资源治理 | NOT STARTED |
| M8-D | Cross-platform Security & Compatibility | 平台、安全、迁移与生命周期 | NOT STARTED |
| M8-E | Test Coverage & Quality Engineering | 全仓库覆盖率闭合与测试质量 | NOT STARTED |
| M8-F | Release Engineering & Supply Chain | 唯一 Artifact、部分发布恢复、供应链 | NOT STARTED |
| M8-G | Integrated Acceptance & G8 | 最终候选与工程集成验收 | NOT STARTED |

**串行主线**：B → C → D → E → F → G。覆盖率治理贯穿全程。允许独立调查并行，但不得让多个 Agent 无协调同时修改共享生产模块。

**阶段不变量**：M8-B～F 的每个阶段都必须保持 M1～M7 已接受的业务、安全与执行权威合同（见 `AGENTS.md` 的 52 条不变量）。

**M8-A 最终签收（2026-12-03）**：M8-A Review Checkpoint（`d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`）后的 Foundation Closure（FC-01～09 + FC-Final-01～07）已完成最终独立验证并获维护者最终签收：**MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**。正式 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 四门全 PASS；正式候选基线 `792d120b…` 已通过真实 CLI 接受为 **Coverage Accepted Baseline**（`scripts/coverage/baseline.accepted.json`）。已交付：可信 Coverage Run Identity、对象级防退化与 candidate / accepted 基线生命周期、Verified Merge 与真实 Node 子进程 / Chromium 多层采集实验、全仓库 Scope 审计（0 unclassified，Approved Ignore = 0）、Changed-code Coverage（正式判定 **UNCOVERED / exit 1**，由仅限 M8-A 的一次性 Bootstrap Exception 记录，M8-E E-01）、SP-01、H07、最终 V-10 视觉参考与 **M8A-V10-F1**，以及 M8-B～G 技术设计与 G8 分组。视觉参考 = **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B**。SP-01 的 Final Menu Architecture 决策已由 **MD-02 Composer Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)）取代：目标架构 APPROVED，完整可行性 PENDING M8-B1 PREFLIGHT，实现 NOT STARTED；Configuration Authority 负面发现保留，方向已批准、实现待定。M8-A Plan 已归档至 `docs/plans/completed/`。M8-B～G = **NOT STARTED / NOT AUTHORIZED**。

## B. M8-B — Native UI Conformance

### B.1 设计原则

复用优先级 P1 Native Reuse → P2 Native Extension → P3 Native Visual Replication → P4 Custom UI；每次 P3/P4 必须记录原因与原生源码引用。不得建立独立 Design System。**选择性原生 Fork**（ADR-0036）不是新的复用等级：它把原生实现与最小依赖闭包纳入插件、只做定向替换；采用时必须保留上游来源/许可证/文件身份与修改记录，并保持非 Fusion 行为。

### B.2 M8-B1 — Native Composer Fork & Fusion Composition

**目标**：Fusion Lead 使用插件内维护的派生 Composer，普通 Session 保留真正的原生 Composer，Fusion Sidekick 保留只读 Composer；模型选择仍只有原生方向的一个入口，并删除 Fusion 自有「模型」按钮。

**目标架构（维护者 MD-02 批准，2026-12-03）**：**Fusion Composer — Selective Native Fork**。以 DSH 精确 `0.2.2-rc.5` 为派生基线，对原生 Composer 及其最小完整相关依赖闭包做选择性 Fork，在插件内部重新组装 Fusion 所需组件。权威决策：[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)。

**接管机制**：使用已存在的公开 `conversation.composer` Chain Slot（现有 Fusion Sidekick `ReadOnlyComposer` 已使用该接缝，证明其按 Session 条件选择能力）：

| Session | Composer |
| --- | --- |
| Standard / PTC / Minimal 等普通 Session | 真正的原生 Composer（零替换、零遮蔽、零行为变化） |
| Fusion Lead Session | Fusion 派生 Composer |
| Fusion Sidekick Session | 既有只读 Composer |

原生 Approval、Ask User Question、Plan Review 等待决交互必须保持合法可达性及既有优先关系。具体 `select` 条件、`priority`、Hero 初次创建 Fusion Session 与生命周期合同留待 **B1-PRE** 验证后冻结。**不得**全局遮蔽普通 Session、DOM 注入、CSS 隐藏、Monkey Patch 或修改用户安装的 DSH。

**架构状态（不得合并）**：

| 维度 | 状态 |
| --- | --- |
| Composer Chain Capability | **VERIFIED**（现有条件接管先例） |
| Selective Composer Fork Target Architecture | **APPROVED**（ADR-0036） |
| Full Composer Fork Feasibility | **PENDING M8-B1 PREFLIGHT** |
| Native Dependency Closure | **NOT YET VERIFIED** |
| Native Behavioral Parity | **NOT YET VERIFIED** |
| Final Composer Integration | **NOT IMPLEMENTED** |
| Configuration Authority Resolution | **TARGET APPROVED / IMPLEMENTATION PENDING** |

SP-01 的隔离 PoC 75/75 与负面发现保留为真实历史；原「`conversation.input.model.options` 追加 + Fusion 自有二级面板」路线被本架构取代为历史候选。**SP-01-B（整体替换模型选择器二级面板）在 rc.5 仍无法合法实现**，不因 Composer Fork 变为合法：[SP-01 报告 §5 / §7](../reference/m8-sp01-native-model-selector-poc.md#5-sp-01-b整体替换二级面板调查)。

**Fork 原则**：许可证与源码再分发资格确认后，优先复用公开原生组件、Hooks、Services 与 Context；不可公开导入但确有必要者纳入合法最小依赖闭包；保持非 Fusion 相关原生逻辑、行为、结构与样式；只做定向替换与重新组装；不做无关重构/格式化/抽象/功能重设计；保留上游版本、来源、许可证、文件身份与可审计修改记录；不建立第二套模型目录、权限系统、文件上传系统或消息执行系统。

**配置权威（维持 M7 冻结合同）**：
- Deployment Defaults 只通过原生 `plugins.bundle.config` 修改；
- Session Routing 以 Fusion Host 与 `route_overrides` 为权威；
- Lead / Sidekick 路由独立；
- Native Agent Model State 是合法路由的执行状态；Model Directory 复用 DSH 原生目录；
- Fusion 模型选择不得通过原生 `agentDefaultModel.saveSelection` 意外写入原生全局默认；
- SP-01 的 **NOT SINGLE AUTHORITY** 负面发现保留，不得宣称双写者已修复。

**工作分解**：

| 工作包 | 内容 | 退出证据 |
| --- | --- | --- |
| B1-PRE | 原生 Composer 源码、许可证、依赖闭包与接管可行性；回答 §B.2 前置问题 1～11 | 逐项 VERIFIED / NOT VERIFIED / BLOCKED；许可结论；依赖清单；不复制源码 |
| B1-A | 原生 Composer 派生与 Fusion Lead 条件接管；普通 Session 零影响 | 真实 Host：Fusion Lead 使用派生 Composer，Standard/PTC/Minimal 仍为原生；卸载恢复 |
| B1-B | 原生功能等价性验证（编辑器、附件、文件引用、命令补全、草稿、键盘、IME、权限、Git 分支、原生发送语义） | 真实 Chromium 对照证据；差异矩阵与理由 |
| B1-C | Fusion Model Selector 定向组装（Lead / Sidekick 独立路由，复用原生目录，不写原生全局默认） | 单入口 Oracle；双写者隔离证据 |
| B1-D | Send / Global Stop / Pause / Resume 与现有 Steering 合同定向组装 | 原生控制合同回归；Host 权威状态驱动可用性 |
| B1-E | 集成验证与回归验收（普通 Session 零污染、第三方插件兼容、卸载恢复、视觉与可访问性） | 完整 E1/E2/E3；维护者视觉验收；Changed-code Coverage 合同 |

**B1-PRE 必须核实**：
1. Fork 的最小完整源码依赖闭包。
2. 源码许可及派生再分发资格。
3. 原生组件、服务、Context 与私有依赖边界。
4. 子 Slot 的声明、所有权和第三方插件兼容性。
5. Hero 初次创建 Fusion Session。
6. 原生待决交互的选择优先级。
7. 草稿、附件、编辑器、发送、权限及键盘行为等价性。
8. 原生与 Fusion 配置权威隔离。
9. 插件卸载后原生 Composer 恢复。
10. Fork 源码的 Coverage Scope 与新增代码覆盖合同。
11. 上游同步与安全修复维护机制。

**定向修改范围**：Fusion Lead / Sidekick 独立 Model Selector；独立 Send 与 Global Stop；Pause / Resume；既有 Steering 合同接入；Fusion Projection 与可信控制命令接入；必要的原生组件布局重组。其他原生能力默认保持原有行为。Global Plan、Statistics、Approval、Recovery 仍属 M8-B2，不因 Composer Fork 提前实施。

**前置条件**：A-02 能力矩阵、FC-05 Changed-code Coverage 能力与 ADR-0036 已交付；Changed-code Gate 的正式判定仍为 **UNCOVERED / M8-A-only 例外**，M8-B1 新增代码不得引用该例外。M8-B 仍为 **NOT STARTED / NOT AUTHORIZED**；B1-PRE 与维护者授权前不得复制原生源码或编写正式产品代码。

**Coverage 要求**：Fork 源码的统计域与新增代码覆盖合同必须在 B1-PRE 冻结；新增/修改的可执行代码 100%；删除的代码不得留下未覆盖孤儿分支；不得用「派生自原生」作为覆盖率豁免。

**视觉验收**：与原生 Composer 同 Theme/Locale/Viewport 的对照截图；最终 UI 验收在 M8-B 完成后由维护者进行（M8-A 视觉参考只作为基础，不是最终 UI 验收）。

**退出标准**：B1-PRE 全部问题有明确结论 + 普通 Session 零影响 + 原生行为等价性证据 + 真实 Chromium 证据 + 维护者视觉确认。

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
| E-01 | 更新全仓库基线、缺口清单与防退化治理；**Changed-code Coverage 的最小可信检查按 AR-04 在 M8-B 前建立（Foundation Closure FC-05 已交付该能力，本轮为 DIAGNOSTIC 判定；新增工具自身的未覆盖分支列入 E-01 闭合）**，M8-E 负责扩面与启用强制门禁 | E1 |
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

## H. 维护者决策与剩余待决清单（M8-A → M8-B）

### H.1 已裁决（2026-12-03，M8-A 最终签收）

| 决策 | 结论 | 权威 |
| --- | --- | --- |
| MD-01 Coverage Accepted Baseline | **ACCEPTED**：真实 CLI `baseline.mjs accept` 接受 run `caa03602…` 的正式候选（SHA-256 `792d120b…`），生成 `scripts/coverage/baseline.accepted.json` | [覆盖率基线 §12](../reference/m8-coverage-baseline.md#12-accepted-baseline与状态汇总) |
| MD-02 M8-B1 Composer 架构 | 由「原生模型选择器 options 追加」调整为 **Fusion Composer — Selective Native Fork**；经 `conversation.composer` Chain Slot 仅接管 Fusion Lead；目标架构 APPROVED，可行性 PENDING M8-B1 PREFLIGHT | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) |
| MD-03 视觉参考验收边界 | Visual Reference Delivery = **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B**；V-10 限制与 M8A-V10-F1 保留 | [M8-A 综合交付报告 §12](../reference/m8-a-final-report.md#12-维护者最终签收记录md-01md-06) |
| MD-04～06 | ADR 与文档同步、M8-B1 计划调整、M8-A 最终签收与 Plan 归档 | 同上 |

### H.2 仍待维护者裁决

| # | 决策项 | 影响 |
| ---: | --- | --- |
| 1 | Global Plan 依原生 `TodoPanel` 源码做 P3 复刻（与原生 `id:'todo'` 条目并列）是否接受 | UI-C03 验收口径 |
| 2 | Fusion 统计经 `conversation.composer.dock` 的 pill 机制呈现聚合入口（不替换原生语义）是否接受 | UI-C03 信息架构 |
| 3 | Python 工程脚本的覆盖率合同（计入 / 等价验收替代） | Engineering 100% 定义 |
| 4 | 是否授权在 M8-C 前以 `EXPLAIN QUERY PLAN` 补齐查询计划取证 | M8-C 起点 |
| 5 | 跨平台支持范围（Windows / WSL / SSH 是否进入 M8-D 正式支持） | 发布声明与发布门禁 |
| 6 | 数据保留与清理策略（OQ-010 / NFR-08） | M8-D 数据生命周期 |
| 7 | M8-E 是否需要引入 Mutation Testing 工具依赖 | 测试质量治理方式 |
| 8 | 是否接受在 M8-B3 消除 Fusion 现有的 `as never` 类型逃逸（`fusion.sidekick.conversation` 与 handoff chat node） | 类型安全与可审查性 |
| 9 | Changed-code Coverage 自身缺口（新增工具代码未覆盖分支）如何在 M8-E E-01 预算内闭合 | M8-E E-01 范围与门禁 |

原 SP-01 的「Final Menu Architecture」与配置权威映射 A/B/C/D 不再作为菜单布局裁决项：布局由 MD-02 的 Composer Fork 替代；配置权威方向已在 ADR-0036 §2.5 冻结，具体实现与原生 `agentDefaultModel` 写入隔离列入 B1-PRE 第 8 项。SP-01 的负面前提与 PoC 历史不变。
