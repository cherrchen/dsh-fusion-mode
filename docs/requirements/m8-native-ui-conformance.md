# M8 Native UI Conformance 需求（UI-C01～07）

本文件定义 M8-B（Native UI Conformance）的验收要求。原 **UI-01～31** 保留为冻结的业务合同基线（见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)）；本文件新增的 **UI-C01～07** 是 M8 的原生化实施要求，两者同时有效。

> 状态口径（2026-12-04 M8-B1-PRE 最终收尾）：本文件是 M8-B 的验收要求，不是已实现能力。M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Coverage Accepted Baseline = **ACCEPTED**。M8-B1 目标架构已由维护者最终裁决为 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**（2026-12-04，B1-A Readiness = **READY WITH CONDITIONS**；报告见 [m8-b1-preflight-report](../reference/m8-b1-preflight-report.md)）。Mapping A 保留原生 Composer 与原生 Model Selector；原生 Session Model Selection 是 Lead 唯一配置权威；Fusion 只通过原生 conversation.input.model.options 追加 Sidekick Model / Effort / Reset。GD-A = **NOT SUPPORTED**；GD-B = **ACCEPTED BY MAINTAINER**（原生 Lead 入口的全局默认副作用；Fusion 自有路径零写入）。Composer Fork 路线 = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED**。历史调查（SP-01 75/75、ARCH-02/03、MSF、MSF-10b、MSF-14）的负面发现与未执行项全部保留。B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；**B1-B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（2026-12-05；真实 packed Host + Chromium 最终两套矩阵；F1-A/F1-B 已修复；FR-B1 最终正式 run `91427446…` 四门 PASS、Historical Regression PASS（0/0/0）、Incremental/Cumulative Changed-code 100%×4、工程门禁 PASS；仅 Test Harness 指纹变化；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；报告见 [m8-b1-fr-final-closure-report](../reference/m8-b1-fr-final-closure-report.md)）**；B2 implementation = **READY FOR MAINTAINER REVIEW**（Maintainer Acceptance / final formal record PENDING）；B3～G = **NOT STARTED / NOT AUTHORIZED**。原生 Composer 与 Model Selector 完整保留；Sidekick Model/Effort/Reset 已进入原生 `conversation.input.model.options`；普通 Session 零 Fusion 行；Agent Team 原生 switch 行保持；卸载后原生菜单恢复。**Native Control Placement = DEFERRED / NOT CONFORMANT**：维护者 **DEC-B1-01** 不接受 Global Stop 与 Native Send 非严格相邻作为最终设计，建立 **M8B1-D-F01**（`DEFERRED REMEDIATION — NATIVE CONTROL PLACEMENT`），必须在 **M8-B3** 通过合法原生接缝整改并重新视觉签收；不得归类为 Unavoidable Upstream Limitation，UI-C04 / UI-04 / UI-05 / UI-24 原有布局要求不降低、不修改。未关闭前 **Final M8-B UI Acceptance = BLOCKED**、**G8-03 = NOT PASSED**。视觉参考 = **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B（B1 UI Evidence = READY FOR MAINTAINER REVIEW）**。综合状态见[M8-A 综合交付报告](../reference/m8-a-final-report.md)。

## 0. 当前验收状态（2026-12-06）

- **UI-C02 = PARTIALLY ACCEPTED / NOT FULLY CONFORMANT（阶段性）**：Approval 与 Recovery 的 B2 实现已通过维护者阶段性签收（B2-A/B = PASS；DEC-B2-03/04/05 已入库），但最终 UI 验收仍被 M8-B3 义务阻塞。
- **UI-C03 = PARTIALLY ACCEPTED / NOT FULLY CONFORMANT**：Global Plan = PASS WITH APPROVED EVIDENCE BOUNDARY；Statistics = COMPLETED WITH DEFERRED REMEDIATION。`M8B2-D-F01 — Statistics Information Architecture` = **OPEN / M8-B3 强制整改**，当前布局 = **DEFERRED / NOT FULLY CONFORMANT**。
- B2 的证据与限制见 [m8-b2-verification-report](../reference/m8-b2-verification-report.md)；DEC-B2-01～06 见 [m8-b2-design-decisions](../reference/m8-b2-design-decisions.md)。
- **UI-C04 = PARTIALLY ACCEPTED / NOT FULLY CONFORMANT**：B1 已阶段性签收，但 `M8B1-D-F01 — Native Control Placement` 仍 DEFERRED / NOT CONFORMANT，必须在 M8-B3 关闭。
- **UI-C05 = NOT STARTED**：Sidekick Workbench 属 M8-B3，未授权。
- **G8-03 = NOT PASSED；Final M8-B UI Acceptance = BLOCKED**。本文件仍是需求权威，不因为有实施证据而自动转为验收通过。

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
- Statistics：减少与原生单 Session 统计的重复呈现；必须区分 Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown。**B2 当前状态 = DEFERRED / NOT FULLY CONFORMANT**：`Fusion 整体` / `Fusion overall` 只做到 distinguishable and legal；M8B2-D-F01 要求 M8-B3 继续消除不必要的重复呈现。
- 统计聚合入口应使用 `conversation.composer.dock` 的 pill 机制（P2）；不得修改原生单 Session 统计语义使其虚假表示整个 Fusion 域。
- **验收**：能力维度（存在 / 导出 / 可直接复用）已记录且 P2/P3 理由与维度一致；统计口径有正负例。

### UI-C04 — Native Composer Conformance

- **唯一模型入口（Mapping A，2026-12-04 维护者裁决）**：Fusion 模式下 **Lead 的 Provider / Model / Effort 只能通过 DSH 原生模型入口配置**：原生 Composer 内的 Model Selector、原生 /model、owner RPC 均为 DSH Native Lead Authority 的合法写者。Fusion **不再提供独立 Lead 模型选择器**，也不注册虚拟 Fusion Provider/Model。
- **原生 Composer 完整保留**：Standard / PTC / Minimal / Fusion Lead 均使用真正的原生 Composer；不 Fork、不接管、不遮蔽、不注入 DOM/CSS、不 Monkey Patch。Fusion Sidekick Session 保留既有只读 Composer。
- **Sidekick Slot Composition**：只通过公开 conversation.input.model.options 追加 **Sidekick Model / Effort / Reset** 行；不占用 .label 单槽，不重声明原生子槽；普通 Session 不渲染 Fusion 行；原生第三方 Contribution（如 Agent Team）保持可渲染；卸载后原生菜单完整恢复。正式实现必须复用原生 Model Directory / catalog，不复制第二套目录。**DEC-B1-03**：接受当前 Agent Team 菜单贡献/启用/停用确认/取消/普通 Session 兼容证据；**TeamBoard 仍为 NOT RUN**，纳入 **M8-B3 真实第三方工作台兼容回归**，不宣称通过、不取消最终验收义务。
- **配置权威（按角色）**：Lead = 原生 Session Model Selection；Sidekick = Fusion Host route_overrides.sidekick；Fusion Deployment Defaults = plugins.bundle.config；routing.lead 从原生权威派生。Fusion 的 Lead 路由命令（/fusion route lead、route-reset lead）禁用或明确弃用，不得保留可独立持久化并反向覆盖原生 Lead 的路径。
- **GD-B（维护者批准）**：原生 Lead 入口（原生 Model/Effort、/model、owner RPC）会写原生全局默认，这属于 DSH Native Lead Authority；Fusion 默认初始化、Sidekick Model/Effort、Sidekick Reset、Session 恢复、后台派生与内部控制 **不得**写原生全局默认；禁止事后恢复原生全局默认伪装隔离。GD-A = NOT SUPPORTED，不得写成已实现。
- **Lead 初始化（DEC-B1-02 明确边界）**：接受首个合法 `agent/inbox/claimed` 作为 Fusion durable initialization 边界。Blank Hero 阶段允许选择 Native Mode、配置 Native Lead Model/Effort；**不提前建立 Fusion Domain、不建立临时 Sidekick Session 配置权威**。Sidekick 首次配置依据已批准的 Deployment Default / Native Lead inheritance 在合法 Fusion 初始化后完成；当前 Session 的 Sidekick Model/Effort/Reset 在初始化完成后开放。新 Fusion Session 可由 Fusion Deployment Default 初始化 Lead（agent.model.select，不写原生全局默认）；用户 Hero / 首次发送前明确选择优先；已有 Session 的 rebind/restart/recovery 不重复初始化；修改部署默认不自动改写已有 Session；普通 Session 不受影响。
- **Session 生命周期**：Lead 模型变化遵循 DSH 原生下一 step / request 语义，不打断在途请求；Sidekick Activation / Continuation / Handoff 路由冻结与历史证据合同保持；Lead 不再具有独立 per-batch 配置冻结权威。route_overrides.lead 保留为历史/初始化证据，routing.lead 为派生值；原生状态不可用时显示 unknown（null），不得用旧快照冒充当前配置。
- **布局与控制合同不变（DEC-B1-01 重申）**：Pause / Resume、Global Stop、Native Send 的原生布局与已接受业务合同继续有效；Mapping A **不解决**原生控制按钮的剩余扩展限制，B1-D 仍必须解决 Pause/Resume、Global Stop、Native Send、Steering 的原生组装。正式目标 = `[Pause/Resume] [Global Stop] [Native Send]`，其中 Global Stop 与 Native Send 严格相邻。**当前实现未满足严格相邻**，记录为 **M8B1-D-F01 = DEFERRED / NOT CONFORMANT**，M8-B3 强制整改；不得把它标为已批准视觉差异或永久上游限制。
- **继续保留的后续义务**：Global Plan、Approval、Recovery、Statistics、Sidekick 工作台、七类 Handoff、主题/Locale/可访问性、普通 Session 零影响、真实 Host + Chromium、packed plugin、卸载恢复、Changed-code Coverage 均不因 Mapping A 删除；B1-B/B1-C/B1-D/B1-E 继续验收。
- **原生 Model Catalog 是唯一可选项来源**，不复制第二份目录；Sidekick 行的正式实现应复用原生目录与能力校验。
- **不得改变原生权限选择器语义**；Fusion 模式不是权限配置显示。
- **历史边界（不得改写）**：SP-01 的 75/75、四维度判定与 **Configuration Authority = NOT SINGLE AUTHORITY** 负面发现保持真实；ADR-0036 Composer Fork 的真实 PoC、ARCH-01 子槽所有权、ARCH-02 双输入壳、ARCH-03 配置权威残留均保留为历史事实。**Composer Fork 实施路线已被 ADR-0037 部分取代（SUPERSEDED），不代表其负面发现被解决。**
- **验收（Mapping A）**：原生 Model/Effort 与 /model 只写 Lead 原生状态并进入实际请求；旧 route_overrides.lead 在 rebind/restart 后不覆盖原生选择；Sidekick 行只改 Sidekick；普通 Session 不出现 Fusion 行；原生第三方 Contribution 可见；卸载恢复；GD-B 边界有真实证据；B1-A～E 的真实 Host + Chromium 与维护者 UI 验收。

### UI-C05 — Sidekick Workbench

- 保持已接受的 A2 原生右栏布局（不重新开发 Layout Manager）。
- 对齐原生 Agent Team / Subagent 面板：面板头部、Native Session / History Selector、Chat Renderer、Panel Tabs、Resize、只读 Composer、Native Status、Statistics。
- 维度：`sidebar.right.pane.tab` 是公开可注册的 keyed slot（P2）；原生 Subagent 面板本身没有作为可复用组件导出，面板内部视觉按原生结构复刻（P3）。
- 内部委派合同默认折叠呈现：必须基于**可信原生事件身份**识别真实 Fusion 内部消息；不得依赖普通字符串前缀猜测；不得删改 Native Session Log 或模型上下文；不得额外模型摘要；无法证明身份的历史消息保留原生呈现。
- **验收**：证据身份来源可举证 + 普通用户消息不受影响 + 历史消息回退正确。

### UI-C06 — 七类 Handoff

- rc.5 **不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配）。该上游限制归类为 **Unavoidable Upstream Limitation**，因此不得把"参考原生 File Change Summary"写成可实现要求。
- 可参考的最近原生惯例是通用 Action Card 与 `conversation.chat.turnTail`（list）/ `conversation.chat.node`（keyed）的外框、图标、标题、摘要、状态、折叠、主题与交互。
- 七类 Handoff 继续使用真实 durable record 与独立原生 Chat Node；不得伪装成原生文件变更事件。
- `conversation.chat.node` 的 key 是**封闭 `ChatNodeKind` 联合**；必须改用类型安全入口（`conversation.chat.turnTail` 或声明合并），不得保留 `as never` 类型逃逸。
- 保持 Handoff identity、Phase、Delivery、Presentation Reconciliation、去重、无业务 Effect 重放、无新增模型请求。
- **验收**：七类各自有截图与 durable record 对应；无重复渲染；差异矩阵把"无 File Change Summary"标为 `Unavoidable Upstream Limitation`。

### UI-C07 — 主题、布局、国际化及视觉验收

- 浅色/深色主题、中英文、正常与窄窗口、Sidekick 单独展开、Files 与 Sidekick 共存、原生分栏拖动、长文本与长审批命令、菜单边界与滚动、键盘导航、Hover / Focus / Disabled / Pending、原生 Tooltip。
- **验收**：G8-03 需维护者视觉签收；不得仅因 DOM 存在或 Vitest 全绿宣称通过。M8-A 原生/Fusion 截图 = **Visual Reference Delivery ACCEPTED AS FOUNDATION**；**Final UI Acceptance = DEFERRED TO M8-B**，在真实 UI 重构完成后由维护者进行，不代表逐张截图已被批准，也不代表任何 UI 功能失败已被接受。**当前 G8-03 = NOT PASSED、Final M8-B UI Acceptance = BLOCKED**：`M8B1-D-F01`（Native Control Placement 延期整改）与 `M8B2-D-F01`（Statistics Information Architecture）未关闭，且 Agent Team TeamBoard 仍 NOT RUN；其关闭需要 M8-B3 整改后的真实 Chromium、可信操作与视觉验证。

## 3. 视觉差异分类（每个差异必须归类）

`Native Component Not Reused` / `Visual Hierarchy Mismatch` / `Spacing / Typography / Icon Mismatch` / `Duplicate Information` / `Incorrect Placement` / `Incorrect Native Semantics` / `Unavoidable Upstream Limitation` / `Fusion-specific Requirement`。

**当前已记录差异**：

- `M8B1-D-F01 — Global Stop 与 Native Send 非严格相邻（185 px，中间为原生 Model/Effort seat）` = **DEFERRED REMEDIATION / NOT CONFORMANT**（维护者 DEC-B1-01，M8-B3 强制整改）；**不得**归入 `Unavoidable Upstream Limitation`，也不得标记为已接受视觉差异。
- `M8B2-D-F01 — Native Statistics Information Architecture & Duplicate Presentation` = **DEFERRED / NOT FULLY CONFORMANT**（维护者 DEC-B2-06，M8-B3 强制整改）；关联 D-02 / D-05，**不得**标记为 CLOSED、最终设计接受、Unavoidable Upstream Limitation 或非阻塞 Backlog。

同时区分：视觉问题、交互问题、产品语义问题、原生能力限制。

## 4. 强制产品合同（不可协商）

1. 唯一模型入口。
2. 原生权限选择器语义不变。
3. `[Pause / Resume] [Global Stop] [Native Send]` 位置不变。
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
- **编目与磁盘必须可对账**：分别记录编目条目数、原始 PNG 数与未编目探索帧清单；不得把探索帧计入编目数，也不得用混合口径合计代替编目数（M8-A 口径：43 条编目 + 8 张探索帧 = 磁盘 51 张，见[证据索引 §8](./../reference/m8-evidence-index.md)）。