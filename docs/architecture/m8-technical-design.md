# M8 技术设计（M8 Technical Design）

本文件冻结 M8-B～G 的技术设计、阶段边界与 G8 分组。它是 M8 的实施权威；M8-A 的综合交付入口是 [m8-a-final-report.md](../reference/m8-a-final-report.md)，调查证据与统一导航见 [m8-evidence-index.md](../reference/m8-evidence-index.md)。

## A. 范围与边界

| 阶段 | 名称 | 正式范围 | 本轮状态 |
| --- | --- | --- | --- |
| M8-A | Foundation & Capability Audit | 能力、基线与设计 | **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-03）；External Validation = PASS WITH LIMITATIONS；Implementation Review = ACCEPTED；Coverage Accepted Baseline = **ACCEPTED**；Plan = **ARCHIVED** |
| M8-B | Native UI Conformance | DSH 原生 UI 一致性整改（B1/B2/B3） | **B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（2026-12-06）；B3-FR-Closeout / B3 = COMPLETED / MAINTAINER ACCEPTED（2026-12-07）；M8-B = COMPLETED（含已记录限制）；Final M8-B UI Acceptance = ACCEPTED；M8B1-D-F01 / M8B2-D-F01 = CLOSED；M8-C Readiness = READY；G8 未运行、G8-03 = NOT PASSED**（目标架构 = **MAPPING A ACCEPTED**（ADR-0037）；**B1-PRE = COMPLETED / PASS WITH LIMITATIONS（2026-12-04）**，B1-A + Closeout = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**，**B1-B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（2026-12-05；F1-A/F1-B 已修复；真实 packed Host + Chromium 最终矩阵；FR-B1 最终正式 run `91427446…` 四门 PASS、Historical Regression PASS（0/0/0）、Changed-code 100%×4、工程门禁 PASS；仅 Test Harness 指纹变化；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；M8B1-D-F01 旧严格相邻义务 = SUPERSEDED BY DEC-B3-05；替代路径 / 原生 Global Stop = NOT YET VERIFIED / OPEN；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED）**；M8A-V10-F1 = CLOSED） |
| M8-C | Runtime & Resource Optimization | Evidence Index、Projection、资源治理 | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-08）**；M8-DEBT-01/02 = CLOSED；plan archived |
| M8-D | Cross-platform Security & Compatibility | 平台、安全、迁移与生命周期 | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-13）**；measured final program `9b9c064…` 与 15-input federated Evidence Set `d619cad8…` PASS/ELIGIBLE；M8-D-FC delta 按选项 B 记录（不继承 `9b9c064…` PASS）；final-main CI `49107557663` success；计划已归档；真实 tag / Release / publish 仍 NOT AUTHORIZED |
| M8-E | Test Coverage & Quality Engineering | 全仓库覆盖率闭合与测试质量 | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-21）**；证据 revision `576f602`，三平台 15 条 lane 同 revision 采集，联合 `--policy m8-e` 十门全 PASS / verdict PASS / ELIGIBLE；final sealed run 260 files / 3,409 tests，Product 103/103 与 Engineering 76/76 四指标精确 100%；计划已归档；tag/release/publish 未授权 |
| M8-F | Release Engineering & Supply Chain | 唯一 Artifact、部分发布恢复、供应链 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；SC-01～20 对账、恢复矩阵 15/15（source identity 内嵌）、clean sealed run `668ec8d8…` 三门 PASS、M8-DEBT-03/04 = CLOSED / VERIFIED；8 条 advisory 例外物化（expiry `2027-06-30`）；真实 tag / Release / publish 仍 NOT AUTHORIZED，E4 全部 NOT RUN；[最终报告](../reference/m8-f-final-report.md)；[已归档计划](../plans/completed/2026-12-22-m8-f-release-engineering.md) |
| M8-G | Integrated Acceptance & G8 | 最终候选与工程集成验收 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；最终候选 `3fd5789ef1ff9533862b916408001f3e9aa90c1c`，CI `51511918894` / evidence `51511918993` SUCCESS，15-lane 联合证据集 `cca82be5…` PASS/ELIGIBLE，覆盖率精确 100%（Product 103/103、Engineering 92/92）；**G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS**；[已归档计划](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md)；[最终报告](../reference/m8-g-final-report.md)；真实 tag / Release / publish 与 M9 仍 DEFERRED / NOT AUTHORIZED，E4 NOT RUN |

**串行主线**：B → C → D → E → F → G。覆盖率治理贯穿全程。允许独立调查并行，但不得让多个 Agent 无协调同时修改共享生产模块。

**阶段不变量**：M8-B～F 的每个阶段都必须保持 M1～M7 已接受的业务、安全与执行权威合同（见 `AGENTS.md` 的 52 条不变量）。

**M8-A 最终签收（2026-12-03）**：M8-A Review Checkpoint（`d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`）后的 Foundation Closure（FC-01～09 + FC-Final-01～07）已完成最终独立验证并获维护者最终签收：**MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**。正式 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 四门全 PASS；正式候选基线 `792d120b…` 已通过真实 CLI 接受为 **Coverage Accepted Baseline**（`scripts/coverage/baseline.accepted.json`）。已交付：可信 Coverage Run Identity、对象级防退化与 candidate / accepted 基线生命周期、Verified Merge 与真实 Node 子进程 / Chromium 多层采集实验、全仓库 Scope 审计（0 unclassified，Approved Ignore = 0）、Changed-code Coverage（正式判定 **UNCOVERED / exit 1**，由仅限 M8-A 的一次性 Bootstrap Exception 记录，M8-E E-01）、SP-01、H07、最终 V-10 视觉参考与 **M8A-V10-F1**，以及 M8-B～G 技术设计与 G8 分组。视觉参考 = **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B**。SP-01 的 Final Menu Architecture 决策已由 **MD-02 Composer Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)）取代：目标架构 APPROVED；B1-PRE 后续完成 = **PASS WITH LIMITATIONS**（B1-A Readiness = READY WITH CONDITIONS），B1-A 实现已完成并获维护者签收；Configuration Authority 的 B1-A 生产配置权威整改完成，完整生命周期回归仍待 B1-B。M8-A Plan 已归档至 `docs/plans/completed/`。M8-B～G = **NOT STARTED / NOT AUTHORIZED**。

## B. M8-B — Native UI Conformance

### B.1 设计原则

复用优先级 P1 Native Reuse → P2 Native Extension → P3 Native Visual Replication → P4 Custom UI；每次 P3/P4 必须记录原因与原生源码引用。不得建立独立 Design System。**选择性原生 Fork**（ADR-0036）不是新的复用等级：它把原生实现与最小依赖闭包纳入插件、只做定向替换；采用时必须保留上游来源/许可证/文件身份与修改记录，并保持非 Fusion 行为。

### B.2 M8-B1 — Native Lead Authority & Sidekick Slot Composition

**目标**：完整保留 DSH 原生 Composer 与原生 Model Selector；原生 Model / Effort 承担 Lead 配置；通过原生 conversation.input.model.options 只追加 Sidekick Model / Effort / Reset；Fusion 不再提供重复的 Lead 模型选择器，不 Fork Composer/Model Selector，不注册虚拟 Provider。

**目标架构（维护者 2026-12-04 最终裁决）**：**Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**。权威决策：[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)（DEC-A1～DEC-A7）。B1-PRE 的 Composer Fork 目标由本 ADR 部分取代；ADR-0036 的历史决策与负面发现保留。

**Session 组合**：

| Session | Composer | Model Selector | Lead 配置 | Sidekick 配置 |
| --- | --- | --- | --- | --- |
| Standard / PTC / Minimal 等普通 Session | 真正原生 Composer | 真正原生 Model Selector | 原生 Session Selection | 不适用 |
| Fusion Lead Session | 真正原生 Composer（零接管） | 真正原生 Model Selector | 原生 Session Selection | 通过 options Slot 追加行 |
| Fusion Sidekick Session | 既有只读 Composer | 不提供用户模型入口 | 不适用 | Fusion Host route_overrides.sidekick |

原生 Approval、Ask User Question、Plan Review 等待决交互保持原生组件与优先关系；普通 Session 的第三方 Slot Contribution 不得因 Fusion 安装而全局遮蔽。禁止全局遮蔽、DOM 注入、CSS 隐藏、Monkey Patch 或修改用户安装的 DSH。

**角色配置权威**：

| 对象 | 唯一权威 |
| --- | --- |
| Lead Provider / Model / Effort | DSH Native Session Model Selection（原生 Model 行、/model、owner RPC 均为合法写者） |
| Sidekick Provider / Model / Effort | Fusion Host route_overrides.sidekick（/fusion route sidekick、options 行） |
| Fusion Deployment Defaults | plugins.bundle.config |
| Fusion Routing Projection | 从各角色权威派生；routing.lead 派生，routing.sidekick 为 Fusion 配置 |
| Lead / Sidekick 实际请求模型 | 原生 request header / lastUsed |
| 历史批次路由证据 | Activation / Batch 快照与真实执行记录 |

**GD-B 边界（维护者批准）**：接受用户通过原生 Lead 入口产生的原生全局默认写入（原生 Model/Effort、/model、owner RPC）。Fusion 默认初始化、Sidekick Model/Effort、Sidekick Reset、Session 恢复、后台派生与内部控制均不得写原生全局默认；禁止事后恢复原生全局默认伪装隔离。GD-A = NOT SUPPORTED；不得描述为已实现。

**Lead 初始化合同**：新 Fusion Session 首次被 Host 观察时由 Fusion Deployment Default 初始化 Lead（agent.model.select，不写原生全局默认）；用户在 Hero 或首次发送前的明确原生选择优先；已建立 Session 的原生选择优先；rebind/restart/recovery 不重复初始化；修改部署默认不自动改写已有 Session；普通 Session 不受影响。B1-A-Closeout 将该合同落实为两阶段 durable initialization：`route.initialization-intent` 与 Lead shell/binding 在同一 SQLite transaction 中提交，completion boundary 重新读取最终有效 native Lead route；effective Lead evidence、frozen Sidekick route 与 `route.initialization-completed` 在第二个 SQLite transaction 中原子提交。intent 无 completion 表示 interrupted initialization，恢复时重放同一持久化 intent，而不是重新解析当前默认值；completion 存在时初始化绝不重复执行。无法证明或 malformed/pending 的 intent fail-closed，不从当前默认或当前 Lead 猜测历史意图。

**Lead 命令与持久化**：/fusion route lead 与 route-reset lead 禁用或明确弃用；Sidekick 命令与 Reset 保留；联合 Reset 只重置 Sidekick；不得保留可独立持久化并反向覆盖原生 Lead 的旧路径。route_overrides.lead 保留为历史/初始化证据，不作为当前配置权威；routing.lead 从原生权威派生，Agent 不在驻留时为 unknown（null），不得用旧快照冒充。优先保持 SQLite Schema v12、Projection Wire v2、Handoff Contract v1；字段语义兼容性在 B1-A/B1-B 正式验证，若必须升级版本需维护者裁决。

**Batch / Recovery**：Lead 不再具有独立 Fusion per-batch 配置冻结权威，遵循原生下一 step / request 语义；Sidekick Activation、Continuation、Handoff、路由冻结与历史证据合同保持。必须区分 Current configured / Pending-next / Active request / Last used / Sidekick frozen / Historical evidence。真实 Sidekick Activation、Continuation、Handoff、并发、多 Lead 与多 Session 恢复为 B1-B 硬门禁，未通过前不得标记。

**原生 Slot 与第三方兼容**：conversation.input.model 及 .label/.options 子槽不被遮蔽或重声明；Fusion 只在 conversation.input.model.options 追加 Sidekick 行；普通 Session 不渲染 Fusion 行；原生第三方贡献（Agent Team 等）保持可渲染；不复制第二份模型目录，正式实现复用原生 ModelDirectory/catalog；卸载后原生菜单恢复。真实第三方插件兼容性列入 B1-C。

**架构状态（不得合并）**：

| 维度 | 状态 |
| --- | --- |
| Mapping A Target Architecture | **ACCEPTED（ADR-0037）** |
| Mapping A POC | **VERIFIED WITH LIMITATIONS**（真实 Host + Chromium；82 checks/0 failures；含页面 reload 与 Host restart） |
| Native Lead Authority | **IMPLEMENTED / VERIFIED**（B1-A；记录限制保留） |
| Fusion Sidekick Authority | **POC VERIFIED WITH LIMITATIONS**；真实 Sidekick Activation 未执行 |
| Original Native Composer / Selector | **RETAINED / POC VERIFIED** |
| GD-A | **NOT SUPPORTED** |
| GD-B | **ACCEPTED BY MAINTAINER** |
| ARCH-01 | **NOT APPLICABLE TO SELECTED ARCHITECTURE**（原 ADR-0036 历史下仍 OPEN） |
| ARCH-02 | **AVOIDED BY SELECTED ARCHITECTURE**（原 ADR-0036 历史下仍 OPEN） |
| ARCH-03 Original Contract | **SUPERSEDED BY APPROVED ROLE AUTHORITY CONTRACT** |
| ARCH-03 Production Remediation | **COMPLETED FOR B1-A AUTHORITY SCOPE**；完整协作生命周期回归 PENDING B1-B |
| Composer Fork | **SUPERSEDED** |
| MSF-B | **VERIFIED FALLBACK** |
| Virtual Fusion Model | **REJECTED（VM-G1 FAILED）** |
| B1-A Implementation | **COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS**；B1-B～E NOT STARTED |

**B1 工作分解（本次只冻结阶段合同，不实施）**：

| 工作包 | 内容 | 退出证据 |
| --- | --- | --- |
| B1-A | Native Lead Authority & Persistence：Host 路由权威、初始化、旧 override 兼容、命令语义、Projection 派生 | 真实 Host：原生选择唯一权威；旧快照不回写；Sidekick 不受影响；probe/packed 安装 |
| B1-B | Routing Lifecycle & Execution Evidence：真实 Lead/Sidekick 请求、Activation、Batch、Continuation、Handoff、Recovery、Host restart、多 Lead/并发隔离 | **COMPLETED**：9 项 native routing/durability Oracle + packed Host/Chromium/restart；F1（effective native preset）已最小修复；完整 SIGKILL init-window 矩阵保留为后续专项 |
| B1-C | Native Model Selector Slot Composition：原生 Model/Effort 保留，options Slot 实现 Sidekick Model/Effort/Reset，真实第三方插件兼容 | **COMPLETED**：三行进入原生 options slot、旧独立菜单移除、packed run 70/0；Agent Team 原生行保持；深色/英文视觉待维护者签收 |
| B1-D | Native Collaboration Controls：原生 Composer 内 Pause/Resume、Global Stop、Native Send、Steering | **COMPLETED WITH DEFERRED REMEDIATION**（M8B1-D-F01 / M8-B3）：原生图标 + trusted click 链；M6 pause 43/43；Global Stop 与 Native Send 之间隔原生 Model/Effort seat（rc.5 公开接缝限制） |
| B1-E | Integration, Compatibility & Regression：真实 Host + Chromium、packed plugin、卸载恢复、普通 Session 零影响、第三方兼容、主题/Locale/可访问性、Coverage | **COMPLETED WITH RECORDED LIMITATIONS**：packed Host + Chromium 70/0；FR-B1 最终正式 run `91427446…` 四门 PASS、Historical Regression PASS（0/0/0）、Changed-code 100%×4、工程门禁 PASS；UI Evidence = READY（Native Control Placement 延期整改见 M8B1-D-F01） |

**历史保留**：ADR-0036 Composer Fork（SUPERSEDED，历史正文保留）；MSF-B（VERIFIED FALLBACK）；MSF-F（HISTORICAL LOW-INTRUSION CANDIDATE）；Virtual Fusion Model（REJECTED，VM-G1 FAILED）；ARCH-01/02/03、AUTH、MSF、MSF-14 的负面发现与未执行项全部保留，不得删除或改写为已解决。

**进入条件与未验证**：B1-A Readiness = **READY WITH CONDITIONS**（ADR-0037 §11/§14 的剩余验证清单）。当前未验证：真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项、冷 Session 派生缓存、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage。M8-B2～G 仍 NOT STARTED / NOT AUTHORIZED。

**Coverage 要求**：Mapping A 的 Host 路由/初始化/派生逻辑属于生产代码，必须按 Changed-code 合同完整覆盖；不得用“派生自原生”或 Bootstrap Exception 豁免；Bootstrap Exception 仅限 M8-A。

**视觉验收**：原生 Composer/Selector 与普通 Session 视觉不变；Sidekick options 行与原生菜单同 Theme/Locale/Viewport；最终 UI 验收仍由维护者在 M8-B 完成后进行。

### B.3 M8-B2 — Approval / Recovery / Plan / Statistics

**Approval**：使用 `conversation.approval.card` SlotFactory 渲染 Fusion held approval，保持"调用方拥有授权与持久化"的语义切分；Host 仍是唯一授权方。

**Recovery**：保持持久 Recovery Case；面板视觉对齐原生审批/卡片层级。

**Global Plan**：rc.5 **有原生 `TodoPanel`**——它是 `dsh-client-ui-conversation` 内部 `conversation.input.dock`（list）的 `id: 'todo'` 条目，读 `todos` 投影。Fusion 在同一个 list 注册自己的条目（与原生 `todo` 并列），视觉按 `TodoPanel` 源码精确复刻（P3，依据真实源码）；默认折叠、只读、显示 accepted / effective total；**不**写 DSH 原生 Todo 存储。

**Statistics**：无独立 Stats Slot，但原生 `ActivityPill`/`UsagePill` 是 `conversation.composer.dock` 的 `id` 条目，源码注释明确支持"按 id 替换或新增单个 pill"。Fusion 用该机制提供聚合 pill，**不**修改原生单 Session 统计语义，并明确区分六类口径（Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown）。`ContextMeter` 硬编码，不扩展。

**退出标准**：正负例覆盖 + 统计口径可举证 + 无重复信息。

**B2 maintainer acceptance（2026-12-06）**：

```text
B2-A Approval    = COMPLETED / PASS
B2-B Recovery    = COMPLETED / PASS
B2-C Global Plan = COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY
B2-D Statistics  = COMPLETED WITH DEFERRED REMEDIATION
B2-E Integration = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS
M8-B2            = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

- 正式决策：[DEC-B2-01～06](../reference/m8-b2-design-decisions.md)。
- **DEC-B2-03**：Fusion Lead 不挂载原生 `todo_write`；Native Todo 与 Fusion Global Plan 不共享业务存储；test-only `todo/write` 只证明 UI composition，不证明 Fusion Lead 工具执行。
- **DEC-B2-04**：Projection 边界语义以"持续到合法发布边界的真实 blocked 必须可见"为准；持久 blocked 的 E2 补证见验证报告 §12。
- **DEC-B2-05**：多审批独立性 = VERIFIED；连续真实审批执行 = VERIFIED；simultaneous two-card E3 capture = NOT CAPTURED；不授权 Runtime 并发改造。
- **DEC-B2-06 / M8B2-D-F01**：历史 Statistics Information Layout = **DEFERRED / NOT FULLY CONFORMANT**；该延期义务已由 DEC-B3-11 **FALLBACK_C** 完成并由维护者最终视觉签收（2026-12-07），**Finding = CLOSED**；G8 未运行、G8-03 = NOT PASSED。Finding：[m8b2-d-f01-statistics-information-architecture](../reference/m8b2-d-f01-statistics-information-architecture.md)。
- 该状态不关闭 B3、不解除 M8B1-D-F01，也不构成 G8-03 通过。Canonical evidence = [m8-b2-verification-report](../reference/m8-b2-verification-report.md)。

### B.4 M8-B3 — Sidekick / Handoff / 视觉集成

**Sidekick Workbench**：保持已接受的 A2 右栏布局；对齐原生 Subagent 面板的头部、历史选择器、只读 composer、状态与统计。**DEC-B3-04：内部委派 ACCEPTED AS NATIVE PRESENTATION**；默认折叠结构化呈现 NOT PROVIDED，不重开上游，不使用字符串/关键词/时间/inbox/相似度启发式。R1-ID / R1-RENDER PARTIAL 历史保留；所有消息保持原生呈现，不删改 Native Log、模型上下文或 durable 事实。

**七类 Handoff**：**rc.5 不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配）。阶段实现通过公开 `ChatNodeDataMap` 声明合并为 `conversation.chat.node` 增加 typed `fusion-handoff` kind；只接受有效的 Fusion ignorable plugin record，按 durable ID 更新并保留首次记录锚点。卡片复用原生 `DisclosureRow`，交付状态不代表验收，且不模拟 File Change Summary。FR-Closeout 最终呈现（2026-12-07）：单条原生 24px disclosure row（图标 + 标题 13/24 + 圆点 + 交付状态 13/20；摘要折叠），不再渲染带边框的自制卡片，也不再渲染“验收由主导智能体独立决定”等 Lead 审核文案；durable handoff identity/kind/phase 与事件归属不变，`complete+delivered` 的标题仅为“协作智能体已完成 / Sidekick completed”，不表示 acceptance。实际验证范围见 [B3 阶段验证](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#阶段验证与阻断交接) 与 [FR-Closeout report](../reference/m8-b3-fr-closeout-report.md)。

**Hero 模式选择器 / Fusion Status Dock（FR-Closeout 最终呈现）**：Hero 的 `conversation.hero.agentPreset` 贡献以 priority -1 shadow shipped chip，最终实现精确复刻 shipped rc.5 `AgentPresetSeat`（`packages/client/ui-agent-preset`）的视觉/交互骨架——图标 + 标签 + chevron、28px 透明 chip、hover/`[aria-expanded]` 原生 token、两行（名称 + 描述）菜单；数据仍来自原生 `agentPresets.list/select` Remote 与 blank-Session 选择语义，不建立第二套 mode registry。Fusion Status Dock 从裸文本行改为原生 Todo/Queue 行语言（16px 图标 + 13/24/500 标题 + 13/20/400 状态 + ghost Stop；body 6/12、gap 8），只改呈现、不改产品语义与控制合同（仍无常规 Pause/Resume，唯一显式 Global Stop 保留）。

**运行控制（DEC-B3-05～09）**：移除 Fusion 自定义 Pause / Resume / Global Stop UI，Lead 使用原生 Composer primary action；原生 Editor / Draft / Attachment / SubmitMachine / Model / Permission / Steering / Pending interactions 保留，内部 Pause / Resume 能力保留。原生 Lead Stop = Global Stop（域级效果 NOT YET VERIFIED）。Stop 永久撤回当前执行代际，保留 UserTask/Batch/Sidekick 逻辑身份、Lead、Plan 与历史；显式新输入后由 Lead 选择 Continue A（同 UserTask A ID、新代际；旧 Batch 保持终态，绝不自动复活）或 New B，Host 唯一权威且无机械选择；独立排队发生不得静默删除/重排。

**M8-B3 维护者边界**：统计信息架构见 [DEC-B3-02](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#dec-b3-02)；DEC-B3-03 的旧严格相邻布局义务已由 **DEC-B3-05 SUPERSEDED**。当前原生呈现、Composer、活动、Lead Stop、执行代际与排队发生权威见 [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md)，产品实现已存在但未获最终验收、原生 Global Stop NOT YET VERIFIED / OPEN。

**M8-B3 强制义务（2026-12-07 已 CLOSED）**：`M8B1-D-F01` 旧相邻义务 SUPERSEDED，DEC-B3-10 替代路径（FALLBACK_EXPLICIT_FUSION_STOP）已通过维护者最终视觉签收；`M8B2-D-F01` 已由 DEC-B3-11 关闭；Agent Team TeamBoard 114/114 为历史保留证据。**Final M8-B UI Acceptance = ACCEPTED；G8 = NOT RUN、G8-03 = NOT PASSED。**

**退出标准**：深浅主题、中英文、响应式、真实原生/Fusion 截图、新增代码完整覆盖。

## C. M8-C — Runtime & Resource Optimization

> **最终状态（2026-12-08）**：M8-C = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；M8-DEBT-01/02 = **CLOSED**。C0 Entry Baseline、SQL Query Plan Inventory、Native Subagent Restriction 生命周期修正、C1 Evidence Index、C2 Projection 窄读取、C3 资源治理与 C4 正式 Coverage / Engineering / Packed 验收全部完成。最终报告：[m8-c-final-report.md](../reference/m8-c-final-report.md)；预提交核查：[m8-c-precommit-audit.md](../reference/m8-c-precommit-audit.md)；账本：[m8-c-acceptance-ledger.md](../reference/m8-c-acceptance-ledger.md)。

### C.1 M8-DEBT-01 Evidence Index

**现状**（实测）：`PtcEvidenceIndex` 单个扁平 `Map`，无容量边界、无域级释放；`records(sessionId)` 为 O(全局条目数)（30,000 条时 3.26 ms）。

**设计**：
- 按 Lead Session 分桶；未决集合与已匹配集合分离；
- 已完成因果关联（call 与 result 已配对且不再需要迟到结果）的记录可安全回收；
- 域结束（binding 结束且无未决）时整体释放；
- 缺失时的重建来源是 SQLite 的 durable facts，索引本身**非权威**；
- 未决记录**不得**用 TTL 删除。

**保持**：F3 Evidence Causality、Ambiguous Evidence 无新验收资格、Call occurrence identity、Root/Parent/Sub Call 归属、双域隔离、原始审计、不猜测缺失事实。

**实现（2026-12-08）**：按 Native Session 分桶（每桶 arrival-order 记录 + pending 集合），`records(sessionId)` 只读该桶；正常释放拒绝仍有 pending 的 Session，Agent 终止/插件 teardown 才允许整桶释放；释放后的可信重建来自该 Session 自己的 durable event log，且只对 Fusion 域执行。详见 [Evidence Index verification](../reference/m8-c-evidence-index.md)。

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

**实现（2026-12-08）**：`snapshot()` 合并重复读取（batches 3→1、plans 2→1）；新增 `projectionFacts()` 窄读取，只取 collaboration/bindings/active batch/latest user task/latest plan/bound activation/recent handoffs/open recovery case；`taskDecisionOf` 只读四个 decision event 类型，并以 audit high-water mark 做进程内 memo；Statistics fold 只读 role bindings；发布路径每次 publication 为 9 条 SQL、0 重复参数读取，cold audit 历史不改变 SQL 形状或延迟。详见 [Projection verification](../reference/m8-c-projection.md)。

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

[ADR-0040](../decisions/ADR-0040-federated-formal-coverage.md) 定义 M8-D-CG。联合验收分别验证源码覆盖率、历史防退化和实际平台义务。平台安全结论继续由 M8-D 验收账本裁定。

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
| AC-01～24 | 功能验收 | `docs/requirements/dsh-fusion-preset-acceptance.md` |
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
| MD-02 M8-B1 Composer 架构 | 由「原生模型选择器 options 追加」调整为 **Fusion Composer — Selective Native Fork**；经 `conversation.composer` Chain Slot 仅接管 Fusion Lead；目标架构 APPROVED；B1-PRE 后续完成 = **PASS WITH LIMITATIONS**（B1-A Readiness = READY WITH CONDITIONS） | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)；[B1-PRE 报告](../reference/m8-b1-preflight-report.md) |
| MD-03 视觉参考验收边界 | Visual Reference Delivery = **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B**；V-10 限制与 M8A-V10-F1 保留 | [M8-A 综合交付报告 §12](../reference/m8-a-final-report.md#12-维护者最终签收记录md-01md-06) |
| MD-04～06 | ADR 与文档同步、M8-B1 计划调整、M8-A 最终签收与 Plan 归档 | 同上 |

### H.2 维护者裁决清单（已解决 / 仍待决）

| # | 决策项 | 影响 | 状态 |
| ---: | --- | --- | --- |
| 1 | Global Plan 依原生 `TodoPanel` 源码做 P3 复刻（与原生 `id:'todo'` 条目并列）是否接受 | UI-C03 验收口径 | **RESOLVED**：DEC-B2-01 APPROVED（2026-12-05） |
| 2 | Fusion 统计经 `conversation.composer.dock` 的 pill 机制呈现聚合入口（不替换原生语义）是否接受 | UI-C03 信息架构 | **RESOLVED**：DEC-B2-02 APPROVED（2026-12-05）；最终呈现 = FALLBACK_C（DEC-B3-11） |
| 3 | Python 工程脚本的覆盖率合同（计入 / 等价验收替代） | Engineering 100% 定义 | **OPEN**（M8-E） |
| 4 | 是否授权在 M8-C 前以 `EXPLAIN QUERY PLAN` 补齐查询计划取证 | M8-C 起点 | **RESOLVED / EXECUTED**：M8-C Prompt 明确授权；inventory = [m8-c-query-plan-audit.md](../reference/m8-c-query-plan-audit.md) |
| 5 | 跨平台支持范围（Windows / WSL / SSH 是否进入 M8-D 正式支持） | 发布声明与发布门禁 | **OPEN**（M8-D） |
| 6 | 数据保留与清理策略（OQ-010 / NFR-08） | M8-D 数据生命周期 | **OPEN**（M8-D） |
| 7 | M8-E 是否需要引入 Mutation Testing 工具依赖 | 测试质量治理方式 | **OPEN**（M8-E） |
| 8 | 是否接受在 M8-B3 消除 Fusion 现有的 `as never` 类型逃逸（`fusion.sidekick.conversation` 与 handoff chat node） | 类型安全与可审查性 | **OPEN / deferred**：B3 范围仅限 Workbench slot 与 Handoff node（DEC-B3-01），未声明关闭 |
| 9 | Changed-code Coverage 自身缺口（新增工具代码未覆盖分支）如何在 M8-E E-01 预算内闭合 | M8-E E-01 范围与门禁 | **OPEN**（M8-E） |

原 SP-01 的「Final Menu Architecture」与配置权威映射 A/B/C/D 不再作为菜单布局裁决项：布局由 MD-02 的 Composer Fork 替代；配置权威方向已在 ADR-0036 §2.5 冻结，具体实现与原生 `agentDefaultModel` 写入隔离列入 B1-PRE 第 8 项。SP-01 的负面前提与 PoC 历史不变。