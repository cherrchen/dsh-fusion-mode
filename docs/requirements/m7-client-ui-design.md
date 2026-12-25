# M7 Client UI/UX 设计规范

> 项目：`dsh-fusion-preset` · 文档编号：UI-DSH-FUSION-M7 · 日期：2026-11-29
>
> 状态：**产品设计已对齐并已进入正式实现（M7 Implementation + M7-IRF）。** UI-01～31 为维护者已确认的设计，M7-B～F 已按本文实现正式工作台、运行控制、审批/Recovery、Handoff/Plan、模型配置/统计与生产装配；M7-IRF 按维护者决策恢复了 UI-26 的原生插件设置权威并把全局默认从 Composer 模型菜单移除。逐项实现状态与证据见 [M7 验证报告](../reference/m7-verification-report.md) 的 UI 矩阵。本文仍是唯一详细产品规范；任何实现偏离都不构成对本规范的修改。

| 属性 | 内容 |
| --- | --- |
| 参考工程基线 | `a772ca486fea6b1b34847fe6aeb8b140ef293bed`（M6 文档收尾） |
| 正式 DSH 支持 | 精确 `0.3.0-rc.1`～`0.3.0-rc.5`（post-M8 迁移提升，ADR-0041） |
| 插件版本 | `v0.0.0`（未发版） |
| 需求 | [RDR](./dsh-fusion-preset.md) |
| 架构 | [ADD](../architecture/dsh-fusion-preset.md) |
| 验收 | [AC / S](./dsh-fusion-preset-acceptance.md) |
| 决策 | [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md) |
| 实施状态 | [Roadmap](../roadmap/README.md)（唯一进度总账） |

## 1. 目标与边界

M7 交付正式产品 UI，而非临时功能验证面板。Fusion 是 DSH 的原生独立 Mode；不是新的应用、不是 Agent Team 的别名，也不是 Standard/PTC 的协作开关。继承原生布局、组件、主题、国际化、交互惯例，避免让用户管理 Agent 内部编排。Lead 与 Sidekick 认知职责并非固定 Planner/Executor：Lead 可直接完成工作，也可动态委派；用户只通过 Lead 提出需求和纠正，独立审批由用户直接处理。

保留 M1～M6 的 Native PTC、Session/Batch/Activation 身份、永久 Lead Session 隔离、SQLite 权威、原生审批与 Sandbox 权威、保守恢复、默认串行、零副作用读和 Plan 无用户写入口。UI 不重新实现这些状态机。M6 的历史 G6 = PASS WITH LIMITATIONS 不变；远端源码审查的 PF-09～13 作为 M7 前置工程修复，未完成前不得把有缺口的 Host 操作包装为生产 UI。

### 1.1 视觉参考与证据等级

- DSH 原生单会话截图：左侧工作区、主会话、顶部对话/轨迹、底部 Composer 与统计条。
- DSH 原生 Agent Team 截图：子会话可与主会话及文件面板并列，面板与统计是视觉/交互参考；Fusion 不复制子会话输入框及 Team 业务模型。
- Devin 模型菜单截图：仅参考两层嵌套下拉的组织方式，不引入 Fast Mode、Cost 或硬编码模型。
- DSH 文件变更汇总卡片截图：参考单个主框、图标、标题、摘要，不复制文件列表。
- DSH 原生 Approval 与 Ask User Question：审批优先复用原组件，恢复只借鉴提问 UI 的外观，不能继承其模型工具和超时语义。

以上是维护者提供的视觉参考，不是 rc.5 第三方插件公开接口可用性的证明。所有线框仅说明信息架构，不是像素级设计稿。

## 2. 布局、角色与工作台（UI-01、02、06、09～12、16、22、23）

### 2.1 桌面布局：A2

```text
┌────────────┬──────────────────────────┬────────────────────┬────────────────┐
│ 原生工作区 │ Lead 原生主会话           │ Sidekick 独立面板  │ sidebar.right  │
│ 会话列表   │ 会话标题 / Fusion / 轨迹  │ 当前 Batch / 状态  │ 原生文件/预览  │
│            │ 用户消息 / Lead 输出流    │ 原生只读消息流     │ 其他原生功能   │
│            │ 独立 Handoff 卡片        │ 文本/思考/工具/Diff│                │
│            │                          │                    │                │
│            │ 待审批 / 恢复（有才显示） │                    │                │
│            │ 任务 3/5 已完成（折叠）   │ 历史 Sidekick ⌄   │                │
│            │ Composer / 模型 / ‖ ■ ↑ │ 原生角色统计条     │                │
│            │ 原生整体统计条 ⌄         │                    │                │
└────────────┴──────────────────────────┴────────────────────┴────────────────┘
```

Lead 是原生主对话区域，不创建第二套 Chat Renderer、独立 Fusion 首页或一级导航。Sidekick 使用独立的并列面板，参考 Agent Team 子会话机制，不占用 `sidebar.right` 的文件/预览位置；两者可同时打开。尽可能复用原生面板宽度调整、布局保存、窄窗口覆盖式展示及主题。若 rc.5 公开能力不足，M7-A 记录具体缺口并评审替代方案，不擅自退化为共享标签页（A1）。不做 DOM patch、CSS 选择器劫持、iframe 或独立应用级布局管理器。

### 2.2 Lead 与 Sidekick 的差异

Lead 保留原生消息、思考、工具、轨迹、文件引用、权限选择、Git 分支、Composer 等能力。Sidekick 是原生风格的只读执行工作台，展示真实输出流、工具结果、Diff 和状态，不提供输入框、重新生成、直接 Resume/Stop、直接模型配置或绕过 Lead 的操作入口；合法文件查看等原生只读资源操作可以保留。用户纠正始终经过 Lead/Steering。原生导航、深链接、历史入口同样不得绕过该角色限制。

视觉上区分实际活动角色；状态来自 Host，不靠模型文字猜测，不为尚不存在的 Sidekick 显示“等待委派”占位。Sidekick 的执行、审批等待、交接待验收、暂停/中断状态以实际业务与原生事实为准。历史视图明确只读，不能误标当前活动状态。

### 2.3 面板与历史生命周期

| 事件 | 默认行为 |
| --- | --- |
| 从未创建 Sidekick | 不渲染面板，不显示空历史或虚构角色 |
| 首次实际创建 | 自动展开（遵循插件界面默认偏好），随后尊重该 Lead Session 用户偏好 |
| 用户手动关闭 | 只关闭显示，不取消/停止/废弃 Agent，不影响待审批 |
| 当前 Sidekick 执行、待审批、同批交接待验收 | 默认跟随当前 Sidekick；若手动收起则保持收起 |
| 同 Batch Resume/Rework | 保留原 Sidekick Session，显示同一历史流与新 Activation |
| Batch accepted/abandoned、无当前 Sidekick | 默认不占面板空间；历史仅通过低调历史入口可访问 |
| 新 Batch | 新 Sidekick；默认显示对象跟随新会话，展开/折叠仍遵循已保存偏好 |
| 用户主动浏览历史时创建新 Sidekick | 不强制切换；提供低调“返回当前”入口 |
| 从历史返回当前 | 不提供原位“返回刚才历史”的快捷入口；重新进入历史必须使用统一历史 Sidekick 选择器 |
| 刷新、重启、切换 Lead | 恢复对应 Lead 的合法布局偏好及最新投影；历史选择不能泄漏至别的域 |

历史选择器不是主导航重点。按当前 Lead 的 UserTask/Batch 等真实记录定位，多个 Activation 属于同一 Sidekick，不重复列成新 Agent。仅在确有历史时提供入口；无活动 Sidekick 时仍可按需查看历史。历史选择与当前活动身份分开，查看不产生请求、不激活历史 Session。布局偏好按 Lead Session 独立保存，优先复用 DSH 原生 Dock 布局持久化；尺寸/位置实现由 M7-A 确定。

## 3. 创建入口、模型配置与设置（UI-03、15、17、21、25、26、29）

### 3.1 Hero 与 Mode 锁定

在 DSH Hero 页原生模式选择器中让 Fusion 与 Standard/PTC/Minimal 平级。首次发送消息后 Mode 锁定，永久不实现已建立 Session 跨 Mode 迁移或运行中切换；不新增独立“新建 Fusion 会话”按钮。初次创建仅创建 Lead，Sidekick 按实际委派产生。内部 Sidekick preset 不得成为用户可直接创建/交互的顶层 Fusion 会话；具体 roster 适配待 M7-A 验证。其他 Mode 的入口和行为不变。

### 3.2 原生两层嵌套菜单

```text
Composer 的模型选择器 ⌄
  Lead      [当前模型]  ›    → 原生 Provider / Model 列表
  Effort    [当前档位]  ›    → 所选 Lead 模型的合法档位
  Sidekick  [当前模型]  ›    → 原生 Provider / Model 列表
  Effort    [当前档位]  ›    → 所选 Sidekick 模型的合法档位
  ───────────────────────
  恢复全局默认配置
```

复用原生下拉栏与二级菜单，选择后保存合法配置，不增加独立确认弹窗。模型、Provider、Effort 来自原生能力；不硬编码名称/档位。选择器**只展示当前设置**，不显示正在执行的旧模型或额外“等待生效”说明。实际请求模型如有真实数据，可在底部整体/分角色统计中显示，不新增常驻模型状态提示。
>
> **M7-IRF 澄清（不改变本设计）**：本菜单只承载**当前 Lead Session 的配置**。Deployment Defaults、UI 偏好与版本信息属于 UI-26 的原生插件设置（`plugins.bundle.config`），**不得**出现在 Composer 模型菜单或其子菜单中。M7-B～G 曾把这些全局项放进模型菜单，属未获批准的临时偏离，M7-IRF 已移除。

### 3.3 全局默认 + Lead Session 覆盖（方案 C）

全局默认在新建 Fusion Session 时继承，不动态覆盖已有 Session。当前 Session 的 Lead/Sidekick 路由独立保存，重启/切换后保持；恢复默认只重置本 Session 为当时全局默认值。配置改变不自动发起模型请求或 Handoff。

| 当前情况 | 新配置生效边界 |
| --- | --- |
| Lead 空闲或执行中 | 下一次合法模型请求，当前请求不变 |
| Sidekick 尚未创建 | 下一次创建时使用最新合法配置 |
| Sidekick 推理、执行工具或待审批 | 不打断在途模型请求/工具，不取消或扩大审批；下一次合法模型请求使用新配置 |
| 同 Batch Resume/Rework | 采用最新合法配置，保留原 Native Session/上下文身份 |
| 新 Batch / 新 Sidekick | 使用该 Lead 当前 Sidekick 配置 |

同 Native Session 变更模型/Effort 是目标合同，M7-A 验证实际 rc.5 支持；不支持时不得暗中新建 Session、伪造生效或回退其他模型。不可用的模型或失效 Provider 显式提示并允许重新选择，沿用原 Runtime 故障分类；不自动替换、自动唤醒或重放。模型 Pair Profile/自适应策略（OQ-012、M9）不因本配置 UI 自动纳入范围。

### 3.4 插件设置范围

插件设置页面通过精确 rc.5 的原生 `plugins.bundle.config` 槽位（key = bundle 包名 `dsh-fusion-preset`）注册在原生 Plugins 页面的 bundle 详情中，经原生 settings 文档读写；它是部署默认与界面偏好的唯一入口。仅提供全局默认 Lead/Sidekick 模型与 Effort、首次 Sidekick 自动展开的界面偏好、插件/支持 DSH 版本信息。默认首次展开，且已有 Lead 的手动关闭不被覆盖；不暴露 Runtime 失败阈值、震荡窗口、Epoch、Journal、SQLite、续接预算、审批桥内部模式等。仍保持精确 rc.5 支持，不改变 allowlist。

## 4. 控制、审批与恢复（UI-04、05、14、19、20、24、27、28、31）

### 4.1 Composer 与整体控制

原生 Composer 始终面向 Lead。Stop 放在发送按钮左侧，两个操作独立可达；Pause/Resume 为相邻紧凑控件，不增加大型常驻按钮。必要时通过原生合法扩展或组件二次开发解决 Send/Stop 同位问题。输入可编辑，执行期间发送进入既有 Steering 合同，无需先手动 Pause/Stop；不可绕过 Host 执行资格。Pause 可逆、Stop latch 不可普通 Resume 解锁。关闭面板不等于任何控制命令。

> **M8 继承说明（2026-12-03，MD-02）**：Composer 的接管方式由 [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) 调整为 **Fusion Composer — Selective Native Fork**：普通 Session 保留真正原生 Composer，Fusion Lead 通过公开 `conversation.composer` Chain Slot 使用派生 Composer，Sidekick 保留只读 Composer。本文 UI-01～31 的业务合同、控制位置、权限选择器语义与部署默认权威（`plugins.bundle.config`）不变；该架构是目标，完整可行性待 M8-B1 Preflight，不是已实现能力。

| Host 真实状态 | 交互行为 |
| --- | --- |
| 空闲且允许新任务 | 可发送；不虚构活动 Sidekick 或运行控制 |
| Lead/Sidekick 执行、等待审批 | 可纠正、整体 Stop、按资格 Pause |
| cancel-requested / 正在中断 | 可编辑；提交由 Host 控制；Stop 仍可达，不提前显示安全暂停/Resume |
| 已安全暂停 | 仅按 Host 合同允许 Resume/Stop；不自动启动新请求 |
| uncertain / Recovery 冻结 | 不授予新执行资格；显示合法恢复选择；Stop 优先 |
| stopped | 不复活旧协作域，不重复创建替代 Sidekick |

UI-31 是既有 M6 安全不变量的继承，不是授权更改 Stop/Resume/Recovery 状态机。最终按钮可用性由可信投影的合法操作集合决定，不由 Client 自行推断；命令确认不等于真实操作已收敛。

### 4.2 Sidekick 独立审批

优先复用 DSH 原生 Approval UI；仅为 Fusion 新字段（如来源角色、Batch 或可靠身份）、跨会话呈现和必要交互进行二次开发。主输入区必须可发现并处理 Sidekick 审批，即使 Sidekick 面板折叠、正在查看历史或文件面板展开。原生请求内容与来源必须真实可核实；允许一次/拒绝只作用于该请求。不新增 Allow All 或永久授权。Sidekick 输出流可显示对应等待状态，不另造可重复结算的授权入口。

多项待决审批独立存在、独立结算；原生待交互注册表若只选最高优先级，不得当作完整队列。Lead 原生审批继续原生路径，非 Fusion 模式保持原样。原生视觉组件复用与 Host 授权是两件事：用户动作通过 M6 可信命令通道或经验证的等价公开接缝，先核实域、请求发生身份、Epoch/Activation、真实请求与操作内容、状态/版本及幂等，再原生结算；不能仅调用 UI 对象或把数据库记录当令牌。

### 4.3 会话列表提示

复用 DSH 原生 warning 黄点及原生待审批文案，不额外加自定义角标、数量或全局弹窗。Sidekick 待审批显示在所属 Lead 行，切换其他会话不强制跳回。最后一项合法待决交互消失后状态点随原生规则清理；与 Lead 原生审批及其他待交互的优先级保持一致。Recovery 的提醒优先采用合法原生待交互机制，如接口不能表达则记录 M7-A 缺口，绝不伪装成真正的模型 question 或伪造审批身份。

### 4.4 持久化 Recovery 面板

仅真实 Recovery Case 待用户决议时呈现，借鉴原生 Ask User Question 外观（标题、说明、合法选项），但不是模型工具、没有自动超时。持续显示于对应 Lead 的交互区；离开会话不阻断其他会话，返回、刷新、重连或 Host 重启后依据持久状态恢复。明确未知效果不能自动重放；实际选项由 Host 提供，不硬编码不存在的恢复动作。

用户针对看到的 Case ID 和 StateVersion 提交可信确认；重复/过期/错域/Stop 后拒绝。每次故障独立身份；确认用户意图不等于已证明原生效果收敛。旧审批不可结算，不能通过恢复重用；未知效果保留 uncertain，按合法恢复合同处理。

### 4.5 断线与生命周期安全

连接中断可保留最后快照，但不得当作实时状态；正在同步时禁用尚未核实的审批/恢复等变更操作，不默认将断线标为停止。重连重新获取 Host 权威快照，按版本/作用域处理事件，丢弃过期响应；未知结果的控制命令不自动重放，需重新核实。刷新、打开/关闭面板、切换/查看历史、重新连接均零额外模型/工具请求、零新 Session/Activation。归档/删除 Lead、禁用/卸载插件不能遗留不可控制的活跃 Sidekick、可结算孤儿审批或后台订阅；遵循原生生命周期，不能安全处理时拒绝/显式阻塞，保留持久化历史，不擅自清空数据库。

## 5. Handoff、Plan 与统计（UI-07、08、13、18、30）

### 5.1 Handoff 独立事件卡片

参考原生文件变更汇总卡片的主框、图标、标题、简短摘要与按需详情，不包含文件列表或原始 JSON。它是消息流中的独立视觉组件，不是 plain System Message，也不是额外模型回复。以真实持久化 Handoff 记录及交付状态为依据，刷新不重复生成，不为 prepared/failed/uncertain 事件伪造成功。可按需查看合法详情与对应 Sidekick 会话；具体点击/展开接缝由 M7-A 定位。无需将全部 Pool/Continuation/Journal 注入 UI 或额外请求模型生成摘要。

| 类型（以实际 contracts 命名为准） | 卡片标题示意 |
| --- | --- |
| Delegate | 已委派给 Sidekick |
| Escalate | Sidekick 请求 Lead 决策 |
| Return / return_to_batch | Sidekick 继续执行 |
| Rework | 已交回 Sidekick 返工 |
| Complete | Sidekick 已交接执行结果（待 Lead 验收） |
| Interrupt | 当前执行已中断 |
| Forced | Runtime 异常交接 |

Complete 不等于 Batch accepted 或 Global Acceptance；失败或未知状态如实呈现，不让系统卡片冒充模型文本/用户消息，不触发额外源端摘要。

### 5.2 Global Plan

参考 DSH 原生任务折叠条，位于主 Composer 附近、默认折叠：例如 `任务 3/5 已完成`。只显示已完成/全部有效 Task 数量，**没有进度条、百分比或额外大型计划面板**。展开查看真实 Task 与状态；不显示编辑、重排、勾选、修改分工/验收标准入口。无 Plan 时不渲染，不显示 0/0。数据始终来自 Fusion 自有 Global Plan，而不是 DSH 原生 Todo。

已完成数 = 当前有效 Plan 中正式 `accepted` 的 Task 数；分母为当前有效 Task 数，取消/被替代任务不计入；`implemented`/待验收不计入完成数。Plan Revision 变化允许计数回落；若全部 Task accepted 但整体验收未通过，明确仍待整体验收，不宣称 UserTask 完成。

### 5.3 运行统计

基于原生统计条与 Agent Team 聚合方式，Lead 主区域默认显示协作域整体统计，可展开分角色；Sidekick 面板保留对应原生统计条。默认累计口径按 Lead Session（包括其历史 Sidekick，不因关闭面板或切换历史丢失）；具体原生计量字段与范围由 M7-A 核实，并在实现中标明口径。轮次、步骤、Token 等可加量依据原生数据去重聚合，缓存命中率按原始分子/分母加权，实时速率使用实际活动角色，不简单相加。无真实数据就不显示该项或明确不可用，不虚构费用、速率或模型。实际请求模型若需显示，仅在统计中体现，不给模型选择器增加状态。真实模型费用/阈值校准仍属 M9。

## 6. UI 决策登记（唯一详细产品规范）

| ID | 产品决策 |
| --- | --- |
| UI-01 | A2 独立 Sidekick 并列面板，与 sidebar.right 并存 |
| UI-02 | 首次创建自动展开，之后尊重折叠偏好 |
| UI-03 | 原生两层嵌套模型/Effort 菜单 |
| UI-04 | 整体 Stop 位于发送按钮左侧 |
| UI-05 | Stop 附近紧凑 Pause/Resume |
| UI-06 | 低调统一历史选择器 |
| UI-07 | 原生整体统计，可展开分角色；原生角色统计条 |
| UI-08 | Handoff 独立事件卡片，详情按需 |
| UI-09 | 可拖动尺寸，窄窗覆盖式适配，参考 Agent Team |
| UI-10 | 原生主题与设计语言 |
| UI-11 | Lead 主对话、唯一用户交互对象 |
| UI-12 | Sidekick 只读工作台，无独立输入框 |
| UI-13 | Global Plan 默认折叠，只读 |
| UI-14 | 审批不依赖 Sidekick 面板展开 |
| UI-15 | 全局默认 + Lead Session 覆盖 |
| UI-16 | Native-first，优先原生组件 |
| UI-17 | 修改模型在下一次合法请求生效，不打断在途操作 |
| UI-18 | Handoff 参考原生文件修改汇总主框，不是 plain system message |
| UI-19 | 复用原生 Approval UI，有新字段才必要二次开发 |
| UI-20 | Recovery 借鉴 Ask User Question 外观，持久、无超时 |
| UI-21 | Fusion 加入 Hero 原生 Mode Selector |
| UI-22 | 历史浏览不强切；返回当前后仅统一历史入口可回历史 |
| UI-23 | 面板偏好按 Lead Session 独立保存 |
| UI-24 | 输入只发 Lead，Send 与整体 Stop 独立 |
| UI-25 | 首次发送后 Mode 永久锁定，不支持已有 Session 跨 Mode |
| UI-26 | 设置仅默认模型组合、界面偏好、版本信息 |
| UI-27 | 原生待审批 warning 黄点，无额外角标或数量 |
| UI-28 | 断线快照、重连权威同步、不自动重放未知命令 |
| UI-29 | 模型菜单只显示配置；实际请求模型可在统计中体现 |
| UI-30 | Plan 仅已完成/全部数量，不显示进度条 |
| UI-31 | 继承 Host 操作资格、安全收敛与 Stop/Recovery 合同 |

UI 编号用于设计追踪，不另起 REQ/AC/DEC 平行体系；映射见 [验收标准](./dsh-fusion-preset-acceptance.md) 与 [追踪矩阵](../reference/dsh-fusion-preset-traceability.md)。

## 7. 实现前核验与不做范围

M7-A 须验证 Agent Team 独立面板/只读 renderer、Hero roster、Composer 扩展、原生模型路由、状态点/Approval UI、Question UI、Handoff renderer、统计、结构化投影、跨域与 reconnect、生产 packed profile。技术接缝与证据等级见 ADD；必要时先提交接口缺口及替代方案评审。不得自行扩展 Remote endpoint/forwarded events、修改上游或通过 DOM hack 绕过限制。

本设计不要求直接用户编辑 Plan、直接控制历史 Sidekick、跨 Mode 转换、强制双 Agent、额外模型汇报、显示内部 Pool/续接全文、原生 Agent Team 业务复刻、真实 Provider E4、跨平台 Sandbox 全覆盖、发布或启动 M8/M9。历史数据留存/配额、真实模型阈值与费用政策仍由原开放问题及 Roadmap 管理。
