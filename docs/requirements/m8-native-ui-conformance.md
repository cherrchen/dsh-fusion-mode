# M8 Native UI Conformance 需求（UI-C01～07）

本文件定义 M8-B（Native UI Conformance）的验收要求。原 **UI-01～31** 保留为冻结的业务合同基线（见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)）；本文件新增的 **UI-C01～07** 是 M8 的原生化实施要求；未标取代的历史业务合同继续有效。2026-12-06 DEC-B3-05 取代旧 Pause/Resume/Global Stop/Native Send 严格相邻布局义务，DEC-B3-04 取代内部委派默认折叠要求；2026-12-07 DEC-B3-10 以显式 Fusion Stop fallback 取代原生 primary action 替代路径，DEC-B3-11 确定 Statistics FALLBACK_C，DEC-B3-12 接受原生 resize 行为对等。其他安全与业务语义不降低；决策接受不等于最终验收通过。

> 状态口径（2026-12-07 最终；B1/B2/R3 历史快照保留，最终状态见 §0）：本文件是 M8-B 的验收要求，不是已实现能力。M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Coverage Accepted Baseline = **ACCEPTED**。M8-B1 目标架构已由维护者最终裁决为 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**（2026-12-04，B1-A Readiness = **READY WITH CONDITIONS**；报告见 [m8-b1-preflight-report](../reference/m8-b1-preflight-report.md)）。Mapping A 保留原生 Composer 与原生 Model Selector；原生 Session Model Selection 是 Lead 唯一配置权威；Fusion 只通过原生 conversation.input.model.options 追加 Sidekick Model / Effort / Reset。GD-A = **NOT SUPPORTED**；GD-B = **ACCEPTED BY MAINTAINER**（原生 Lead 入口的全局默认副作用；Fusion 自有路径零写入）。Composer Fork 路线 = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED**。历史调查（SP-01 75/75、ARCH-02/03、MSF、MSF-10b、MSF-14）的负面发现与未执行项全部保留。B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；**B1-B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（2026-12-05；真实 packed Host + Chromium 最终两套矩阵；F1-A/F1-B 已修复；FR-B1 最终正式 run `91427446…` 四门 PASS、Historical Regression PASS（0/0/0）、Incremental/Cumulative Changed-code 100%×4、工程门禁 PASS；仅 Test Harness 指纹变化；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；报告见 [m8-b1-fr-final-closure-report](../reference/m8-b1-fr-final-closure-report.md)）**；B2 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**；M8-B3 = **AUTHORIZED / IN PROGRESS**，R2 治理裁决 = RECORDED，产品实现已存在但未获最终验收；M8-C～G = **NOT STARTED / NOT AUTHORIZED**。原生 Composer 与 Model Selector 完整保留；Sidekick Model/Effort/Reset 已进入原生 `conversation.input.model.options`；普通 Session 零 Fusion 行；Agent Team 原生 switch 行保持；卸载后原生菜单恢复。**M8B1-D-F01 旧严格相邻义务 = SUPERSEDED BY DEC-B3-05**：历史 DEC-B1-01、185 px / 176.4375 px 测量和 R2 诊断保留；当前改为原生 Composer primary action、移除 Fusion 自定义控制 UI、保留内部 Pause/Resume，并由 DEC-B3-07 规定 Lead Stop = Global Stop。**自定义控制 UI 移除目标 NOT IMPLEMENTED / BLOCKED；现有控件保留为必要 stop entry；原生 Global Stop = NOT YET VERIFIED / OPEN**，不得归类为 Unavoidable Upstream Limitation 或自动关闭。未关闭前 **Final M8-B UI Acceptance = BLOCKED**、**G8-03 = NOT PASSED**。视觉参考 = **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B（B1 UI Evidence = READY FOR MAINTAINER REVIEW）**。综合状态见[M8-A 综合交付报告](../reference/m8-a-final-report.md)。

## 0. 当前验收状态（2026-12-24，最终）

> **最终状态：M8-B3-FR-Closeout / M8-B3 / M8-B = COMPLETED；Final M8-B UI Acceptance = ACCEPTED（维护者最终视觉审查，2026-12-07）；M8B1-D-F01 / M8B2-D-F01 = CLOSED（按批准替代方案）；M8-C Readiness = READY；M8-G = COMPLETED / MAINTAINER ACCEPTED（2026-12-24），G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24），G8 总体 = PASS WITH RECORDED LIMITATIONS（E4 NOT RUN；真实发布与 M9 延期/未授权）。** §0 其余条目保留 R2/R3 验收时点的历史记录。

- **R3 治理裁决 = RECORDED / COMPLETED（2026-12-07）**：DEC-B3-10～12 已批准，见 [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) 与 [B3 active plan §R3](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r3-实施总账2026-12-07)。Native Stop Primary 的有限源码门禁未通过，采用 **FALLBACK_EXPLICIT_FUSION_STOP**：保留原生 Composer；删除常规 Pause/Resume 用户控件；在合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop；不要求与 Native Send 严格相邻，不冒充 Native Cancel；**Native Activity Sentinel = NOT SHIPPED**。唯一 Host `/fusion stop` authority、durable-before-cancel、代际撤回、Queue occurrence 保存与真实收敛合同继续有效。Statistics 采用 **FALLBACK_C**（Lead 原生 pills + 单一 Fusion 胶囊 + Overview/Lead/Sidekick 互斥三页 Dialog）；Native Resize 同类 root width transient 行为获接受。**决策接受不等于实现或最终验收通过；R3 同候选技术验证与维护者签收 = PENDING。**
- **R2 治理裁决 = RECORDED（2026-12-06，部分被 R3 取代）**：DEC-B3-04～09 保留于 ADR-0038 与 B3 R2 节。内部委派 = ACCEPTED AS NATIVE PRESENTATION / folding NOT PROVIDED；原生活动；Lead Stop = Global Stop；Stop 撤回执行代际但保留身份与历史；独立排队发生不得静默删除/重排。R2 的原生 primary action 替代路径与未 shipped sentinel 实验由 DEC-B3-10 的显式 Fusion Stop fallback 取代；历史测量与失败 oracle 保留。
- **UI-C02 = ACCEPTED（2026-12-07，Final M8-B UI Acceptance = ACCEPTED）**：Approval 与 Recovery 的 B2 实现已通过维护者阶段性签收（B2-A/B = PASS；DEC-B2-03/04/05 已入库）；最终 M8-B 视觉验收已于 2026-12-07 签收；M8B1-D-F01 / M8B2-D-F01 = CLOSED（按批准替代方案）。历史阶段标签 PARTIALLY ACCEPTED / NOT FULLY CONFORMANT 保留为 R2/R3 时点记录。
- **UI-C03 = ACCEPTED（2026-12-07）**：Global Plan = PASS WITH APPROVED EVIDENCE BOUNDARY；Statistics = DEC-B3-11 **FALLBACK_C** 已实现并由维护者最终视觉签收；`M8B2-D-F01` = **CLOSED**。
- B2 的证据与限制见 [m8-b2-verification-report](../reference/m8-b2-verification-report.md)；DEC-B2-01～06 见 [m8-b2-design-decisions](../reference/m8-b2-design-decisions.md)。
- **UI-C04 = ACCEPTED（2026-12-07）**：旧严格相邻布局义务 = **SUPERSEDED BY DEC-B3-05**；DEC-B3-10 **FALLBACK_EXPLICIT_FUSION_STOP** 已实现并由维护者最终视觉签收；`M8B1-D-F01` = **CLOSED**。Native Cancel 不替代 Global Stop，sentinel 不 shipped。
- **UI-C05 = ACCEPTED（2026-12-07）**：内部委派 = ACCEPTED AS NATIVE PRESENTATION，folding = NOT PROVIDED；原生活动方向已接受；DEC-B3-12 接受原生 root width transient 行为，不建立第二套宽度权威。既有 Workbench 阶段证据保留，但完整生命周期、多域与最终视觉验收未完成。
- **G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS（E4 NOT RUN；真实发布与 M9 延期/未授权）；M8-G = COMPLETED / MAINTAINER ACCEPTED（2026-12-24）；Final M8-B UI Acceptance = ACCEPTED（2026-12-07，历史 M8-B 阶段签收）**。本文件仍是需求权威；最终候选 G8-03 视觉矩阵 109/109 PASS（24 张截图，索引 `evidence/m8-g/visual-review/index.html`）已由维护者视觉签收；历史 M8-B 视觉签收保留为历史记录，不以历史签收替代最终候选签收。

## 1. 复用优先级（强制）

| 优先级 | 方式 | 要求 |
| --- | --- | --- |
| **P1** | Native Reuse | 直接复用 DSH 原生业务级 UI 组件 |
| **P2** | Native Extension | 通过合法 Slot / Factory / Renderer / Props / 公开扩展机制实现 Fusion 特有能力 |
| **P3** | Native Visual Replication | 依据精确 rc.5 原生源码复刻必要视觉结构、设计 token、图标与交互惯例 |
| **P4** | Custom UI | 仅当没有对应原生组件且前三者确实无法满足合同时使用 |

规则：

- **能力维度必须分开标注**：任何"复用/参考原生组件"的要求都要写明该能力实际达到的维度——**源码存在**、**公开导出**、**可直接复用**（存在合法的 Slot / Factory / Renderer / Props / 公开组件入口）。三者不得互相替代：源码存在不等于公开导出，公开导出不等于可直接复用。P3/P4 的理由必须来自真实维度（例如"组件存在但未导出、且无内容替换接口，因此只能按源码复刻"），不得写成"上游没有组件"。
- 每次落到 P3/P4 必须在该 UI-C 条目的实施记录中写明**实际原因**，并附原生源码引用。
- **选择性原生 Fork**（ADR-0036）是历史候选，不是新的复用等级，也不是 P4 自定义 UI。2026-12-04 维护者最终裁决（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）已选择 **Mapping A**，不再 Fork Composer/Model Selector；ADR-0036 的历史原则与负面发现保留。
- 使用 `dsh-client-ui-primitives` **不自动等于**满足 Native-first；不得以 Button / Menu / Tag / CSS token 的使用计数代替一致性判断。
- 不得建立独立 Fusion Design System。

## 2. UI-C 条目

### UI-C01 — 原生组件、Slot、主题与视觉基准

- 必须建立并维护原生参考基线（同版本 DSH、同 Theme、同 Locale、同 Viewport）。
- 所有新 UI 必须注明所依据的原生组件与源码位置，并标注该能力实际达到的维度（源码存在 / 公开导出 / 可直接复用）。
- **验收**：能力矩阵每行都有 Native Reference、Source Location 与能力维度；不存在未注明依据、或把"组件存在"写成"可直接复用"的自定义组件。

### UI-C02 — Approval 与 Recovery

- Fusion held approval 必须使用原生审批卡片的视觉结构与交互惯例（P1/P2 优先：`conversation.approval.card` 是 rc.5 的 SlotFactory，语义为"调用方拥有授权与持久化"，属于公开可复用接缝）。
- 必须保持：真实身份、Host 可信决议、不完整操作不可批准、原生 Operation Facts 与模型理由分离、stale observation 拒绝、一次授权、无重放、deny-only 策略。
- 不得伪造 `PendingApproval`、原生 Session ID 或其他授权身份。
- Recovery 仍是持久 Recovery Case，不得引入自动超时、隐式确认或错误生命周期。
- **验收**：正负例覆盖（可批准 / 不可批准 / 过期 / 离线）+ 真实截图。

### UI-C03 — Global Plan 与 Statistics

- rc.5 **有**原生视觉与结构参考：`TodoPanel` 是 `conversation.input.dock`（list）的 `id: 'todo'` 条目（读取 `todos` 投影）；原生统计 pill（`ActivityPill` / `UsagePill`）是 `conversation.composer.dock` 的 `id: 'activity' | 'usage'` 条目。
- **能力维度必须分开**：`TodoPanel` **源码存在**、**未从包入口导出**、**没有内容替换接口 → 不可直接复用**；统计 pill **源码存在**、组件未导出，但按 id 的 slot 条目是合法扩展点（P2），不是组件级复用。P3 的复刻理由是"存在但不可直接复用"，**不是**"rc.5 没有原生 Todo/Stats 组件"。
- Global Plan：原生风格只读折叠条，显示有效 accepted / effective total，默认折叠，用户不可编辑；视觉依据是 `TodoPanel` 的真实源码与截图，在 `conversation.input.dock` 注册 Fusion 自己的条目，与原生 `id: 'todo'` 条目并列，不替换原生条目。
- **Fusion SQLite 是唯一业务权威**；不得把 Fusion Plan 写入 DSH 原生 Todo 存储来获取视觉效果。
- 不得增加进度百分比、进度条等原合同未授权的呈现。
- Statistics（DEC-B3-11 / FALLBACK_C）：减少与原生单 Session 统计的重复呈现；必须区分 Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown。**当前合同 = FALLBACK_C APPROVED / IMPLEMENTATION IN PROGRESS**：Lead 保留原生 ActivityPill / UsagePill / ContextMeter，仅增加 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 单胶囊；Dialog 使用 Overview（默认）/ Lead / Sidekick 互斥页面，Overview 只显示两角色的轮、步、实际模型与 Token；所选 Sidekick 保持单 Session P3 Footer。Primary A 因 rc.5 无合法按 Session 替换及原生 fallback 装配而否决，不实现方案 B。`M8B2-D-F01` = **OPEN / REPLACEMENT NOT YET VERIFIED**，R3 同候选技术验证与维护者最终签收 = **PENDING**；B2 阶段实测与旧 DEFERRED 记录保留为历史。
- 统计聚合入口应使用 `conversation.composer.dock` 的 pill 机制（P2），仅以加法式单胶囊实现 fallback，不修改原生单 Session 统计语义使其虚假表示整个 Fusion 域。R2 的 DEC-B3-06 原生活动与 Stop 代际语义不改变 DEC-B3-02/11 的统计信息架构，也不把活动状态当作统计事实。
- **验收**：能力维度（存在 / 导出 / 可直接复用）已记录且 P2/P3 理由与维度一致；统计口径有正负例。

### UI-C04 — Native Composer Conformance

- **唯一模型入口（Mapping A，2026-12-04 维护者裁决）**：Fusion 模式下 **Lead 的 Provider / Model / Effort 只能通过 DSH 原生模型入口配置**：原生 Composer 内的 Model Selector、原生 /model、owner RPC 均为 DSH Native Lead Authority 的合法写者。Fusion **不再提供独立 Lead 模型选择器**，也不注册虚拟 Fusion Provider/Model。
- **原生 Composer 完整保留**：Standard / PTC / Minimal / Fusion Lead 均使用真正的原生 Composer；不 Fork、不接管、不遮蔽、不注入 DOM/CSS、不 Monkey Patch。Fusion Sidekick Session 保留既有只读 Composer。
- **Sidekick Slot Composition**：只通过公开 conversation.input.model.options 追加 **Sidekick Model / Effort / Reset** 行；不占用 .label 单槽，不重声明原生子槽；普通 Session 不渲染 Fusion 行；原生第三方 Contribution（如 Agent Team）保持可渲染；卸载后原生菜单完整恢复。正式实现必须复用原生 Model Directory / catalog，不复制第二套目录。**DEC-B1-03**：接受当前 Agent Team 菜单贡献/启用/停用确认/取消/普通 Session 兼容证据；**TeamBoard 在 B1 时点为 NOT RUN**；B3 已有普通 Session 真实任务与跨 Session 切换的阶段证据，但最终同候选视觉与整链验收仍未完成，不宣称最终通过、不取消义务。
- **配置权威（按角色）**：Lead = 原生 Session Model Selection；Sidekick = Fusion Host route_overrides.sidekick；Fusion Deployment Defaults = plugins.bundle.config；routing.lead 从原生权威派生。Fusion 的 Lead 路由命令（/fusion route lead、route-reset lead）禁用或明确弃用，不得保留可独立持久化并反向覆盖原生 Lead 的路径。
- **GD-B（维护者批准）**：原生 Lead 入口（原生 Model/Effort、/model、owner RPC）会写原生全局默认，这属于 DSH Native Lead Authority；Fusion 默认初始化、Sidekick Model/Effort、Sidekick Reset、Session 恢复、后台派生与内部控制 **不得**写原生全局默认；禁止事后恢复原生全局默认伪装隔离。GD-A = NOT SUPPORTED，不得写成已实现。
- **Lead 初始化（DEC-B1-02 明确边界）**：接受首个合法 `agent/inbox/claimed` 作为 Fusion durable initialization 边界。Blank Hero 阶段允许选择 Native Mode、配置 Native Lead Model/Effort；**不提前建立 Fusion Domain、不建立临时 Sidekick Session 配置权威**。Sidekick 首次配置依据已批准的 Deployment Default / Native Lead inheritance 在合法 Fusion 初始化后完成；当前 Session 的 Sidekick Model/Effort/Reset 在初始化完成后开放。新 Fusion Session 可由 Fusion Deployment Default 初始化 Lead（agent.model.select，不写原生全局默认）；用户 Hero / 首次发送前明确选择优先；已有 Session 的 rebind/restart/recovery 不重复初始化；修改部署默认不自动改写已有 Session；普通 Session 不受影响。
- **Session 生命周期**：Lead 模型变化遵循 DSH 原生下一 step / request 语义，不打断在途请求；Sidekick Activation / Continuation / Handoff 路由冻结与历史证据合同保持；Lead 不再具有独立 per-batch 配置冻结权威。route_overrides.lead 保留为历史/初始化证据，routing.lead 为派生值；原生状态不可用时显示 unknown（null），不得用旧快照冒充当前配置。
- **原生控制（DEC-B3-10 / FALLBACK_EXPLICIT_FUSION_STOP）**：保留真正的原生 Composer；删除常规 Pause/Resume 用户控件；在现有合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop，不要求与 Native Send 严格相邻，不冒充 Native Cancel；**Native Activity Sentinel = NOT SHIPPED**。原生 Editor / Draft / Attachment / SubmitMachine / Model / Effort / Permission / Steering / Keyboard / Pending interactions 完整保留。内部 Pause / Resume 命令、Host legalActions、durable 状态与真实 Runtime 效果继续保留。Fusion Global Stop 继续走唯一 Host `/fusion stop` authority，满足 durable-before-cancel 与真实域级收敛；Native Cancel 只取消单 Agent 当前执行，不能替代 Global Stop。**M8B1-D-F01 的旧严格相邻要求 = SUPERSEDED BY DEC-B3-05**；历史测量与 before 证据保留。**Finding = OPEN / REPLACEMENT NOT YET VERIFIED；R3 同候选 Runtime / 视觉验证与维护者签收 = PENDING**，不得以 Native Cancel、按钮存在或 sentinel 实验宣称通过。R2 sentinel activity-only 与 fallback wake 失败 oracle 见 [R2 decision package](../reference/m8-b3-r2-native-architecture-decision-package.md)。
- **Lead Stop 与 Stop 后续接（DEC-B3-07～09 / DEC-B3-10）**：Global Stop 的产品语义 = 覆盖当前 Fusion 协作域全部有效执行代际；R3 fallback 由明确标识的 Fusion Global Stop 经唯一 Host `/fusion stop` authority 执行，Host 唯一解析真实域与 Actor。原生 Native Cancel / Lead primary action 只保留其单 Agent/Turn 原生语义，不冒充 Global Stop。普通 Session、原生 Subagent 与 Agent Team 的活动、取消、Stop 和生命周期行为保持不变；Fusion 贡献不得全局遮蔽或改写它们。Stop 永久撤回当前执行代际，但保留 UserTask、Batch、Sidekick 逻辑身份、Lead、Global Plan、Handoff 与历史；旧自动工作随代际撤回。只能由用户显式新输入触发后续推进，由 Lead 模型选择 Continue A（同 UserTask A ID、新代际；旧 Batch 保持终态，可由 Lead 定义替代 Batch，绝不自动复活）或 New B；Host 记录并验证，不以关键词、时间、inbox 顺序或启发式机械选择。独立排队的用户发生不得静默删除、合并或重排；无法无损保留时停止该路径并提供最小决策包。generation withdrawal、Stop 优先、epoch/owner、幂等、unknown effect、真实收敛与恢复不重放继续有效。
- **继续保留的后续义务**：Global Plan、Approval、Recovery、Statistics、Sidekick 工作台、七类 Handoff、主题/Locale/可访问性、普通 Session 零影响、真实 Host + Chromium、packed plugin、卸载恢复、Changed-code Coverage 均不因 Mapping A 删除；B1-B/B1-C/B1-D/B1-E 继续验收。
- **原生 Model Catalog 是唯一可选项来源**，不复制第二份目录；Sidekick 行的正式实现应复用原生目录与能力校验。
- **不得改变原生权限选择器语义**；Fusion 模式不是权限配置显示。
- **历史边界（不得改写）**：SP-01 的 75/75、四维度判定与 **Configuration Authority = NOT SINGLE AUTHORITY** 负面发现保持真实；ADR-0036 Composer Fork 的真实 PoC、ARCH-01 子槽所有权、ARCH-02 双输入壳、ARCH-03 配置权威残留均保留为历史事实。**Composer Fork 实施路线已被 ADR-0037 部分取代（SUPERSEDED），不代表其负面发现被解决。**
- **验收（Mapping A）**：原生 Model/Effort 与 /model 只写 Lead 原生状态并进入实际请求；旧 route_overrides.lead 在 rebind/restart 后不覆盖原生选择；Sidekick 行只改 Sidekick；普通 Session 不出现 Fusion 行；原生第三方 Contribution 可见；卸载恢复；GD-B 边界有真实证据；B1-A～E 的真实 Host + Chromium 与维护者 UI 验收。

### UI-C05 — Sidekick Workbench

- 保持已接受的 A2 原生右栏布局（不重新开发 Layout Manager）。
- 对齐原生 Agent Team / Subagent 面板：面板头部、Native Session / History Selector、Chat Renderer、Panel Tabs、Resize、只读 Composer、Native Status、Statistics。
- **Resize（DEC-B3-12）= NATIVE BEHAVIORAL PARITY ACCEPTED**：遵循原生右栏 root width 的 transient 行为；Files 与 Fusion 同类测量一致时不建立独立 Layout Manager、DOM resize persistence、私有 Native Layout Store 或第二套宽度权威。A2、Files/Preview 共存、历史浏览与资源隔离义务保持；R3 同候选复验 = PENDING，不宣称 Native Subagent resize 已验收。
- 维度：`sidebar.right.pane.tab` 是公开可注册的 keyed slot（P2）；原生 Subagent 面板本身没有作为可复用组件导出，面板内部视觉按原生结构复刻（P3）。
- **内部委派（DEC-B3-04）= ACCEPTED AS NATIVE PRESENTATION**：默认折叠结构化呈现 **NOT PROVIDED**；不继续请求折叠 wrapper，不重开上游需求。不得使用字符串前缀、关键词、相似度、时间、inbox 位置或其他启发式识别。真实内部消息、普通用户消息、模型输出与未知历史均保留原生呈现；不得删改 Native Session Log、模型上下文或 durable 事实，不得额外模型摘要。R1-ID / R1-RENDER 的 PARTIAL 历史证据保留，不升级为 PASS。
- **协作活动（DEC-B3-06）**：使用原生 collaboration activity 的呈现与交互惯例，不另建重复 Fusion 活动区；只显示 Host 已证明的 Runtime 事实，当前、历史、暂停、停止与未知收敛不得混同。必须呈现真实、可取消的 Native Session 活动：Sidekick 工作时用户能看到并取消其 Native Session 活动，native Stop 必须可用；不得发起额外模型请求，不得伪造 `running`、私有活跃状态或 ping。读取、展开、历史切换、刷新与重连零请求、零 mutation、零新 Session / Activation / Handoff；普通 Session、Subagent、Agent Team、第三方贡献与卸载恢复保持原生行为。
- **验收**：真实消息与历史均保持正确原生呈现 + 无启发式特殊身份 + Native Log / 上下文 / 零副作用 + 原生活动真实 Runtime 与非干扰；不要求已取消的折叠 oracle。

### UI-C06 — 七类 Handoff

- rc.5 **不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配）。该上游限制归类为 **Unavoidable Upstream Limitation**，因此不得把"参考原生 File Change Summary"写成可实现要求。
- 可参考的最近原生惯例是通用 Action Card 与 `conversation.chat.turnTail`（list）/ `conversation.chat.node`（keyed）的外框、图标、标题、摘要、状态、折叠、主题与交互。
- 七类 Handoff 继续使用真实 durable record 与独立原生 Chat Node；不得伪装成原生文件变更事件。
- `conversation.chat.node` 的 key 是**封闭 `ChatNodeKind` 联合**；必须改用类型安全入口（`conversation.chat.turnTail` 或声明合并），不得保留 `as never` 类型逃逸。
- 保持 Handoff identity、Phase、Delivery、Presentation Reconciliation、去重、无业务 Effect 重放、无新增模型请求。
- **验收**：七类各自有截图与 durable record 对应；无重复渲染；差异矩阵把"无 File Change Summary"标为 `Unavoidable Upstream Limitation`。

### UI-C07 — 主题、布局、国际化及视觉验收

- 浅色/深色主题、中英文、正常与窄窗口、Sidekick 单独展开、Files 与 Sidekick 共存、原生分栏拖动、长文本与长审批命令、菜单边界与滚动、键盘导航、Hover / Focus / Disabled / Pending、原生 Tooltip。
- **验收**：G8-03 需维护者视觉签收；不得仅因 DOM 存在或 Vitest 全绿宣称通过。M8-A 原生/Fusion 截图 = **Visual Reference Delivery ACCEPTED AS FOUNDATION**；**Final UI Acceptance = DEFERRED TO M8-B**，在真实 UI 重构完成后由维护者进行，不代表逐张截图已被批准，也不代表任何 UI 功能失败已被接受。**当前状态（2026-12-24）：G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF；Final M8-B UI Acceptance = ACCEPTED（2026-12-07）；M8-G = COMPLETED / MAINTAINER ACCEPTED；G8 总体 = PASS WITH RECORDED LIMITATIONS（E4 NOT RUN；真实发布与 M9 延期/未授权）**。以下为历史记录：M8B1-D-F01 旧相邻义务已由 DEC-B3-05 取代，R3 显式 Fusion Stop fallback 与 M8B2-D-F01 的 R3 FALLBACK_C 随后分别由 DEC-B3-10 / DEC-B3-11 替代方案完成并由维护者最终视觉签收（2026-12-07；F01 = CLOSED）；DEC-B3-12 resize parity 接受不免除其他义务。TeamBoard 阶段行为证据保留；最终候选视觉矩阵 109/109 PASS（24 张截图，索引 `evidence/m8-g/visual-review/index.html`）。

## 3. 视觉差异分类（每个差异必须归类）

`Native Component Not Reused` / `Visual Hierarchy Mismatch` / `Spacing / Typography / Icon Mismatch` / `Duplicate Information` / `Incorrect Placement` / `Incorrect Native Semantics` / `Unavoidable Upstream Limitation` / `Fusion-specific Requirement`。

**当前已记录差异**：

- `M8B1-D-F01 — Global Stop 与 Native Send 非严格相邻（185 px，中间为原生 Model/Effort seat）`：历史 DEC-B1-01 整改义务 = **SUPERSEDED BY DEC-B3-05**；185 px / 176.4375 px 与 R2-A/B/C 记录保留。**R3 REPLACEMENT = FALLBACK_EXPLICIT_FUSION_STOP（DEC-B3-10）/ OPEN / NOT YET VERIFIED**：合法 dock 中唯一明确 Fusion Global Stop、删除常规 Pause/Resume 控件、内部机制保留、sentinel 不 shipped 与域级 Runtime 效果尚待同候选验证；不得归入 `Unavoidable Upstream Limitation`，不得标记 CLOSED、最终视觉接受或维护者签收通过。
- `M8B2-D-F01 — Native Statistics Information Architecture & Duplicate Presentation`：DEC-B2-06 延期整改义务与历史实测保留；**R3 REPLACEMENT = FALLBACK_C（DEC-B3-11）/ OPEN / NOT YET VERIFIED**，Lead 原生 pills + 单 Fusion 胶囊 + Overview/Lead/Sidekick 互斥页面。R3 技术验证与维护者最终签收 = **PENDING**；不得标记为 CLOSED、最终设计接受、Unavoidable Upstream Limitation 或非阻塞 Backlog。
- `Native Resize behavioral parity（DEC-B3-12）`：Files/Fusion 同类 root width transient 行为 = **PARITY ACCEPTED**；不建立第二宽度权威。R3 同候选复验与整体视觉签收仍 PENDING，不宣称 Native Subagent resize 已验收。

同时区分：视觉问题、交互问题、产品语义问题、原生能力限制。

## 4. 强制产品合同（不可协商）

1. 唯一模型入口。
2. 原生权限选择器语义不变。
3. 原生 Composer 完整保留；删除常规 Pause/Resume 用户控件，在合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop（DEC-B3-10 fallback）；不冒充 Native Cancel，sentinel 不 shipped；内部 Pause/Resume 保留；唯一 Host `/fusion stop` authority 执行 Global Stop。旧严格相邻布局义务已由 DEC-B3-05 取代。
4. 部署默认只在 `plugins.bundle.config`。
5. 不改变已接受的业务、安全与执行权威合同。
6. 不使用 DOM Patch、CSS 隐藏或 Monkey Patch 伪装原生集成。

> 配置权威方向（MD-02 / ADR-0036 §2.5）：Deployment Defaults 只经 `plugins.bundle.config`；Session Routing 以 Fusion Host 与 `route_overrides` 为权威；原生 `agentDefaultModel` 全局写入必须与 Fusion 选择隔离。SP-01 的 **NOT SINGLE AUTHORITY** 负面发现保留；具体实现与写入隔离是 M8-B1 Preflight 第 8 项，未完成前不得宣称冲突已解决。

## 5. 截图与证据要求

每份截图记录：Artifact Identity、DSH Version、Scenario、Theme、Locale、Viewport、Screenshot Path、对应 UI Requirement。

- 原生参考场景：NUI-01～10。
- Fusion 对照场景：Lead / Sidekick 运行中 / 等待审批 / 安全暂停 / Recovery / Global Plan / Statistics / 模型菜单 / Handoff / Sidekick 历史 / Files 与 Sidekick 同时展开 / Plugin Settings。
- 截图与原始证据放入 gitignored `evidence/`；可复用的"参考清单"与"差异矩阵"进入文档。
- **不得**用自制模拟界面冒充原生参考。
- **FR-Closeout 最终 UI 收口（2026-12-07）**：三项直观原生一致性缺陷必须按 exact visual mapping 收口 —— Hero 模式选择器（原生 AgentPresetSeat 骨架：图标/标签/chevron/28px/透明底/两行菜单）、Sidekick 交接报告块（单条原生 DisclosureRow，删除 Lead 审核/决定文案，保留 durable identity）、Fusion Status Dock（原生 Todo/Queue 行语言，替代裸文本；不新增 Pause/Resume，保留唯一显式 Fusion Global Stop）。三面均须有 zh/en、light/dark（适用时）与窄宽真实 Chromium 证据；验收状态只能是 PASS-CANDIDATE，Final M8-B UI Acceptance 仍由维护者签收。
- **编目与磁盘必须可对账**：分别记录编目条目数、原始 PNG 数与未编目探索帧清单；不得把探索帧计入编目数，也不得用混合口径合计代替编目数（M8-A 口径：43 条编目 + 8 张探索帧 = 磁盘 51 张，见[证据索引 §8](./../reference/m8-evidence-index.md)）。