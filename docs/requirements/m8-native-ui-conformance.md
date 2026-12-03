# M8 Native UI Conformance 需求（UI-C01～07）

本文件定义 M8-B（Native UI Conformance）的验收要求。原 **UI-01～31** 保留为冻结的业务合同基线（见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)）；本文件新增的 **UI-C01～07** 是 M8 的原生化实施要求，两者同时有效。

## 1. 复用优先级（强制）

| 优先级 | 方式 | 要求 |
| --- | --- | --- |
| **P1** | Native Reuse | 直接复用 DSH 原生业务级 UI 组件 |
| **P2** | Native Extension | 通过合法 Slot / Factory / Renderer / Props / 公开扩展机制实现 Fusion 特有能力 |
| **P3** | Native Visual Replication | 依据精确 rc.5 原生源码复刻必要视觉结构、设计 token、图标与交互惯例 |
| **P4** | Custom UI | 仅当没有对应原生组件且前三者确实无法满足合同时使用 |

规则：

- 每次落到 P3/P4 必须在该 UI-C 条目的实施记录中写明**实际原因**，并附原生源码引用。
- 使用 `dsh-client-ui-primitives` **不自动等于**满足 Native-first；不得以 Button / Menu / Tag / CSS token 的使用计数代替一致性判断。
- 不得建立独立 Fusion Design System。

## 2. UI-C 条目

### UI-C01 — 原生组件、Slot、主题与视觉基准

- 必须建立并维护原生参考基线（同版本 DSH、同 Theme、同 Locale、同 Viewport）。
- 所有新 UI 必须注明所依据的原生组件与源码位置。
- **验收**：能力矩阵每行都有 Native Reference 与 Source Location；不存在未注明依据的自定义组件。

### UI-C02 — Approval 与 Recovery

- Fusion held approval 必须使用原生审批卡片的视觉结构与交互惯例（P1/P2 优先：`conversation.approval.card` 是 rc.5 的 SlotFactory，语义为"调用方拥有授权与持久化"）。
- 必须保持：真实身份、Host 可信决议、不完整操作不可批准、原生 Operation Facts 与模型理由分离、stale observation 拒绝、一次授权、无重放、deny-only 策略。
- 不得伪造 `PendingApproval`、原生 Session ID 或其他授权身份。
- Recovery 仍是持久 Recovery Case，不得引入自动超时、隐式确认或错误生命周期。
- **验收**：正负例覆盖（可批准 / 不可批准 / 过期 / 离线）+ 真实截图。

### UI-C03 — Global Plan 与 Statistics

- Global Plan：原生风格只读折叠条，显示有效 accepted / effective total，默认折叠，用户不可编辑。
- **Fusion SQLite 是唯一业务权威**；不得把 Fusion Plan 写入 DSH 原生 Todo 存储来获取视觉效果。
- 不得增加进度百分比、进度条等原合同未授权的呈现。
- Statistics：减少与原生单 Session 统计的重复呈现；必须区分 Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown。
- 不得修改原生单 Session 统计语义使其虚假表示整个 Fusion 域。
- **验收**：rc.5 无原生 Todo/Stats 组件的事实已记录（P3 理由成立）；统计口径有正负例。

### UI-C04 — Native Composer Conformance

- **唯一模型入口**：Fusion 模式下的模型配置只能通过 DSH 原生模型选择器进入。
- 必须删除现有独立「模型」文字按钮。
- 菜单层级：Native Model Selector → Lead / Sidekick → Provider Group / Model Search / Model Selection / Reasoning Effort；外加 Reset Session Configuration。
- Lead 与 Sidekick 的 Provider / Model / Effort 独立配置。
- 原生 Model Catalog 是唯一可选项来源，不复制第二份目录。
- 保持 Session Route Snapshot、per-session override、Reset 复制当前部署默认、不打断在途请求、下一次合法请求生效、不创建替代 Session、不修改 Approval、无静默回退。
- **不得改变原生权限选择器语义**（截图中的 `Fusion Probe` 是原生权限配置显示，不是 Fusion 模式或模型选择器）。
- 控制位置：`[Pause / Resume] [Global Stop] [Native Send]`；Pause 与 Resume 共享同一位置；可用性完全由 Host 权威状态决定。
- 部署默认、UI 偏好、About 仍在 `plugins.bundle.config`。
- **验收**：单入口 Oracle 七项（见[能力矩阵 §4.1](./../reference/m8-native-ui-capability-matrix.md#41-sp-01--native-model-selector-replacement强制)）。

### UI-C05 — Sidekick Workbench

- 保持已接受的 A2 原生右栏布局（不重新开发 Layout Manager）。
- 对齐原生 Agent Team / Subagent 面板：面板头部、Native Session / History Selector、Chat Renderer、Panel Tabs、Resize、只读 Composer、Native Status、Statistics。
- 内部委派合同默认折叠呈现：必须基于**可信原生事件身份**识别真实 Fusion 内部消息；不得依赖普通字符串前缀猜测；不得删改 Native Session Log 或模型上下文；不得额外模型摘要；无法证明身份的历史消息保留原生呈现。
- **验收**：证据身份来源可举证 + 普通用户消息不受影响 + 历史消息回退正确。

### UI-C06 — 七类 Handoff

- 参考原生 File Change Summary / Action Card：外框、图标、标题、简洁摘要、状态、折叠详情、主题与交互。
- 七类 Handoff 继续使用真实 durable record 与独立原生 Chat Node；不得伪装成原生文件变更事件。
- 保持 Handoff identity、Phase、Delivery、Presentation Reconciliation、去重、无业务 Effect 重放、无新增模型请求。
- **验收**：七类各自有截图与 durable record 对应；无重复渲染。

### UI-C07 — 主题、布局、国际化及视觉验收

- 浅色/深色主题、中英文、正常与窄窗口、Sidekick 单独展开、Files 与 Sidekick 共存、原生分栏拖动、长文本与长审批命令、菜单边界与滚动、键盘导航、Hover / Focus / Disabled / Pending、原生 Tooltip。
- **验收**：G8-03 需维护者视觉签收；不得仅因 DOM 存在或 Vitest 全绿宣称通过。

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

## 5. 截图与证据要求

每份截图记录：Artifact Identity、DSH Version、Scenario、Theme、Locale、Viewport、Screenshot Path、对应 UI Requirement。

- 原生参考场景：NUI-01～10。
- Fusion 对照场景：Lead / Sidekick 运行中 / 等待审批 / 安全暂停 / Recovery / Global Plan / Statistics / 模型菜单 / Handoff / Sidekick 历史 / Files 与 Sidekick 同时展开 / Plugin Settings。
- 截图与原始证据放入 gitignored `evidence/`；可复用的"参考清单"与"差异矩阵"进入文档。
- **不得**用自制模拟界面冒充原生参考。
