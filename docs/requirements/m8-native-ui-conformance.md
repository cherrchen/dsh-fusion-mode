# M8 Native UI Conformance 需求（UI-C01～07）

本文件定义 M8-B（Native UI Conformance）的验收要求。原 **UI-01～31** 保留为冻结的业务合同基线（见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)）；本文件新增的 **UI-C01～07** 是 M8 的原生化实施要求，两者同时有效。

> 状态口径（2026-12-03 M8-A 最终签收）：本文件是 M8-B 的验收要求，不是已实现能力。M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Coverage Accepted Baseline = **ACCEPTED**。M8-B1 的 Composer 架构由维护者 MD-02 调整为 **Fusion Composer — Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)）：Composer Chain Capability = **VERIFIED**；Target Architecture = **APPROVED**；Full Feasibility = **PENDING M8-B1 PREFLIGHT**；Implementation = **NOT STARTED**。SP-01 的隔离 PoC（75/75）与 **Configuration Authority = NOT SINGLE AUTHORITY** 负面发现保留；原「options 追加」不再是主路线，SP-01-B（整体替换模型选择器二级面板）在 rc.5 仍无法合法实现。视觉参考 = **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B**。M8-B～G = **NOT STARTED / NOT AUTHORIZED**；B2 前置必须处理 **M8A-V10-F1**。综合状态见[M8-A 综合交付报告](../reference/m8-a-final-report.md)；详见[Foundation Closure 报告](../reference/m8-a-foundation-closure-report.md)、[最终独立验证报告](../reference/m8-a-final-independent-validation-report.md)与[已归档计划](../plans/completed/2026-12-03-m8-a-foundation-closure.md)。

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
- **选择性原生 Fork**（ADR-0036）不是新的复用等级，也不是 P4 自定义 UI：它是把原生实现连同最小依赖闭包纳入插件、仅对 Fusion 需要的部分做定向替换。采用时必须记录上游版本、文件身份、许可证与可审计修改清单，并保持非 Fusion 相关逻辑、行为、结构与样式。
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
- Statistics：减少与原生单 Session 统计的重复呈现；必须区分 Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown。
- 统计聚合入口应使用 `conversation.composer.dock` 的 pill 机制（P2）；不得修改原生单 Session 统计语义使其虚假表示整个 Fusion 域。
- **验收**：能力维度（存在 / 导出 / 可直接复用）已记录且 P2/P3 理由与维度一致；统计口径有正负例。

### UI-C04 — Native Composer Conformance

- **唯一模型入口**：Fusion 模式下的模型配置只能通过 DSH 原生方向的模型目录与 Fusion 派生 Composer 中的选择器进入；必须删除现有独立「模型」文字按钮。
- **Composer 接管架构（MD-02 批准）**：采用 **Fusion Composer — Selective Native Fork**，使用公开 `conversation.composer` Chain Slot 按 Session 条件接管：
  - 普通 Standard / PTC / Minimal Session 保留**真正的原生 Composer**（零替换、零遮蔽、零行为变化）；
  - Fusion Lead Session 使用插件内维护的派生 Composer；
  - Fusion Sidekick Session 保留既有只读 Composer。
  - 原生 Approval、Ask User Question、Plan Review 等待决交互必须保持合法可达性及既有优先关系。
  - 具体 `select` 条件、`priority`、Hero 初次创建 Fusion Session 与生命周期合同由 M8-B1 Preflight 验证后冻结。
- **架构状态（不得合并为单一 PASS）**：

| 维度 | 状态 |
| --- | --- |
| Composer Chain Capability | **VERIFIED**（现有 `ReadOnlyComposer` 条件接管先例） |
| Selective Composer Fork Target Architecture | **APPROVED**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)） |
| Full Composer Fork Feasibility | **PENDING M8-B1 PREFLIGHT** |
| Native Dependency Closure | **NOT YET VERIFIED** |
| Native Behavioral Parity | **NOT YET VERIFIED** |
| Final Composer Integration | **NOT IMPLEMENTED** |
| Configuration Authority Resolution | **TARGET APPROVED / IMPLEMENTATION PENDING** |

- **历史边界（不得改写）**：SP-01 的隔离 PoC 75/75、四维度判定与 Configuration Authority = **NOT SINGLE AUTHORITY** 负面发现保持真实。原「`conversation.input.model.options` 追加 + Fusion 自有二级面板」路线被 MD-02 取代为历史候选。**SP-01-B（整体替换模型选择器二级面板）在 rc.5 无法合法实现**：触发按钮与弹层内容在同一未导出 `ModelSelect` 组件内，单槽遮蔽会丢失 `.label` / `.options` 子槽并破坏其他插件扩展；Composer Fork 不改变这一结论。
- **禁止**：全局遮蔽普通 Session、DOM 注入、CSS 隐藏、Monkey Patch、修改用户安装的 DSH；不得用上述方式冒充原生 Composer 集成。
- Lead 与 Sidekick 的 Provider / Model / Effort 独立配置。
- 原生 Model Catalog 是唯一可选项来源，不复制第二份目录。
- 保持 Session Route Snapshot、per-session override、Reset 复制当前部署默认、不打断在途请求、下一次合法请求生效、不创建替代 Session、不修改 Approval、无静默回退。
- **不得改变原生权限选择器语义**（截图中的 `Fusion Probe` 是原生权限配置显示，不是 Fusion 模式或模型选择器）。
- 控制位置：`[Pause / Resume] [Global Stop] [Native Send]`；Pause 与 Resume 共享同一位置；可用性完全由 Host 权威状态决定。
- 部署默认、UI 偏好、About 仍在 `plugins.bundle.config`；Fusion 模型选择不得通过原生 `agentDefaultModel.saveSelection` 意外写入原生全局默认。
- **Fork 约束**：许可证与再分发资格确认前不得复制源码；只纳入最小完整依赖闭包；保留上游版本、来源、许可证、文件身份与修改记录；普通 Session 零影响与原生行为等价性是硬门槛。
- **验收**：单入口 Oracle 七项（见[能力矩阵 §4.1](./../reference/m8-native-ui-capability-matrix.md#41-sp-01--native-model-selector-replacement强制)）；普通 Session 零影响负例；编辑器/附件/文件引用/命令补全/草稿/键盘/IME/权限/Git 分支/发送语义等价性；卸载后原生 Composer 恢复；真实 Chromium 证据；七个架构维度分别判定。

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
- **验收**：G8-03 需维护者视觉签收；不得仅因 DOM 存在或 Vitest 全绿宣称通过。M8-A 原生/Fusion 截图 = **Visual Reference Delivery ACCEPTED AS FOUNDATION**；**Final UI Acceptance = DEFERRED TO M8-B**，在真实 UI 重构完成后由维护者进行，不代表逐张截图已被批准，也不代表任何 UI 功能失败已被接受。

## 3. 视觉差异分类（每个差异必须归类）

`Native Component Not Reused` / `Visual Hierarchy Mismatch` / `Spacing / Typography / Icon Mismatch` / `Duplicate Information` / `Incorrect Placement` / `Incorrect Native Semantics` / `Unavoidable Upstream Limitation` / `Fusion-specific Requirement`。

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
