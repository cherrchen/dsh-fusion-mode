# M7 正式 Client 技术架构

| 属性 | 内容 |
| :--- | :--- |
| 状态 | **FND-RF 完成（2026-11-30）；M7 Implementation（M7-B～G）已实现并取得真实 packed Host + 浏览器证据。** 技术路线仍由精确 `0.2.2-rc.5` 冻结；G7 判定见 [M7 验证报告](../reference/m7-verification-report.md) |
| 产品权威 | [M7 Client UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31，冻结） |
| 决策 | [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md) |
| 证据 | [FND-R 验证报告](../reference/m7-foundation-verification-report.md)、[证据索引](../reference/m7-foundation-evidence-index.md)、[能力矩阵](../reference/m7-native-client-capability-matrix.md) |
| 适用版本 | 仅精确 DSH `0.2.2-rc.5`；插件 `v0.0.0`（未发版） |
| 约束 | Host 是业务与授权权威；Client 只消费结构化投影；控制只经可信命令；不新增 Remote endpoint / forwarded event / HTTP 路由 / RPC 前缀；不改上游 |

本文记录 **已经运行证据支撑的 Foundation 技术架构**，不把目标设计写成已实现能力。证据等级：E0 源码/公开接口；E1 单元/真实 SQLite；E2 Native Testkit + Scripted Provider；E2P 独立 OS 进程；E3 真实 Web Host + 真实 Chromium + Scripted Provider；E4 真实 Provider（未授权）。

## 1. 总体数据流

```text
Host（权威）                                      Browser（只读投影 + 可信命令）
┌───────────────────────────────────┐            ┌────────────────────────────────────┐
│ SQLite 协作域（业务唯一权威）       │            │ FusionLeadStore                    │
│   ↓ 安全边界 / 短事务               │            │  · 校验 wire 形状与 leadSessionId   │
│ plugin:fusion/projection 记录       │            │  · stateVersion 单调，拒绝旧帧       │
│   ↓ 原生 Session Projection `fusion`│──wire────▶ │  · 订阅 face，随 binding 释放        │
│ 有界只读 FusionProjectionView       │  原生生    │  ↓                                 │
│                                   │  成流       │ Lead 控制条 / 待交互显示 / Sidekick │
│ 可信控制事务（/fusion ...）        │◀─commands/  │ 面板 / 只读 Composer                │
│ 原生 ApprovalService / Sandbox     │  execute    │                                    │
│ 原生 Agent / Session / 模型选择     │            │ 原生 slots / primitives / locale    │
└───────────────────────────────────┘            └────────────────────────────────────┘
```

读通道只有一条：Host 把有界视图写入 Lead Session 日志的 `plugin:fusion/projection` 记录，注册在原生 Session projection 的 `fusion` 键上；浏览器通过 `ctx.sessions.binding(sessionId).session.projections.faceOf('fusion')` 读取。写通道只有一条：浏览器用 `ctx.remote.commands.execute(sessionId, '/fusion …')` 提交可信命令，Host 在域事务中决定是否执行。没有新增协议、服务器或数据库直读。

## 2. Projection 合同

### 2.1 值、版本与作用域

`FusionProjectionView`（`packages/contracts/src/projection.ts`）是 wire 合同：

- `schemaVersion=2`：wire 形状版本；Host 和 Client 复用 `packages/contracts/src/projection.ts` 的同一 validator，旧/异形值被忽略。
- `stateVersion`：域聚合版本，单调递增；用于业务 CAS。
- `projectionRevision`：发布顺序，独立于 `stateVersion`；Client `FusionLeadStore` 拒绝低于已接受 revision 的帧、同 revision 不同内容冲突，并分别计数 `staleRejected`/`conflictRejected`。
- `leadSessionId`：投影只属于一个 Lead；Client 拒绝 `leadSessionId !== 当前 Session` 的值（外域/伪造值不会进入 UI）。
- `present=false`：非 Fusion Session 的明确值，不是缺失键。
- 有界字段：角色活动、审批**队列**（含 `operationSummary`、`observationToken`、`decidable`）、Recovery Case、Plan 计数、最近 20 个 Handoff 摘要、合法动作集合、路由；不含通信池全文、Continuation Prompt、Effect Journal、原始工具结果、模型上下文。审批 `operationSummary` 是有界脱敏后的实际工具参数，不是模型 justification。

Host 端 `packages/host/src/projection.ts` 与 Client `packages/client/src/projection.ts` 都调用 contracts 的 `parseFusionProjectionView`；Host fold 还校验 Lead 归属、schema、revision 倒退/同 revision 冲突与嵌套字段。两个面不是两套业务权威，只防旧版本/异形/异域数据。

### 2.2 发布顺序、去重与安全边界

- 发布由 `publishProjection(leadSessionId)` 触发；它从**当前持久化状态**重新构建整个视图，不维护增量事件。
- 语义去重排除 `updatedAt` 与 `projectionRevision`；同一业务/运行状态不会因时间流逝重复增长日志。
- 发布成功后才更新内存缓存与 revision；append 失败不确认成功，下一次合法触发重试当前状态。
- revision 从 Lead Session 的 durable `plugin:fusion/projection` 记录恢复，Host 重启后继续单调递增。
- 发布记录是 `appendPluginRecord` 的 log-only 事件，**永不进入模型上下文**；E2 用 Scripted Provider 捕获的真实请求与一次 Native Compaction 输入验证了这一点。
- Session 事件派发中的发布会 `queueMicrotask` 到下一个微任务，保证不会在 Session 追加的派发栈内重入；控制事务（Stop/Pause/Resume/审批/恢复）在事务完成后同步发布。由于每次发布都从已提交状态构建，乱序的旧微任务不会把旧状态写回新版本——它要么读到相同状态（去重），要么读到更新状态。
- **holdApproval** 在持久化审批关联且注册 in-process callback 后发布一次：UI 看到的 `decidable=true` 必须对应本 Host 真能结算的 occurrence；持久化失败/重复/冲突不建立可决议 hold。
- Host 重启后，投影由日志中的记录折叠重建；旧记录必须重新通过 schema 校验，且不授予任何执行资格。审批、Recovery、收敛状态在启动恢复时重新核实，HOST 事务仍是唯一权威。
- 插件 dispose 后不再发布；客户端 store 随 Session binding 释放。

### 2.3 客户端读取与版本围栏

`FusionLeadStore`：

1. 取 `sessions.binding(leadSessionId)` 的 `faceOf('fusion')`；
2. 每次 face 变化校验形状、作用域、`projectionRevision`；
3. 只接受更高 revision；同 revision 同值去重，同 revision 不同值拒绝；
4. 通知 React 订阅者；store 随 binding 的 `ctx.effect` 释放。

E1 `tests/unit/m7-client-projection.spec.ts` 覆盖：接受新版本、拒绝旧帧、拒绝异域/异形值、dispose 后停止通知。E3 的刷新/双域场景验证真实浏览器重建与作用域隔离。

### 2.4 日志增长实测

E3 allow 场景（真实 Host、一个 Lead、一次委派/审批/完成）：

| 指标 | 实测 |
| :--- | :--- |
| `plugin:fusion/projection` 记录数 | 14 |
| 累计序列化体积 | 14,666 B |
| 单条平均 / 最大 | 1,048 B / 1,553 B |
| 最后 stateVersion | 27 |

双域场景中第二个 Lead（简单任务）为 3 条 / 1,773 B / 最大 619 B，未与前一个域合并。发布去重避免了状态未变时的重复记录；没有引入分布式事件系统或增量协议。

## 3. 可信命令合同

Host 通过 M6 已建立的 `ctx.commands.register` 暴露 `/fusion`，浏览器通过 `ctx.remote.commands.execute` 调用。命令是**无模型**路径，Host 解析接收 Agent，Session ID 只作定位，不是授权。

| 动作 | 参数 | Host 校验 |
| :--- | :--- | :--- |
| `status` | — | 只读；返回投影摘要；失败时附批准通道/诊断 |
| `stop` | `[reason]` | 域事务写永久 Stop latch、撤回代际、取消审批；不要求版本 |
| `pause` / `resume` | `[reason]` | Pause 可逆；Resume 要求 `convergence='settled'` 且无有效 Activation |
| `approve` / `deny` | `<approvalId> <observationToken>` | 唯一入口 `beginApprovalDecision`：域/角色/状态/epoch/CAS/冻结/命令幂等 + 观察 token + activation/batch/user-task 资格；原生 outcome 写终态 |
| `recover` | `<caseId> <stateVersion> [note]` | 版本必须由用户提交并与当前聚合版本精确相等；Case 必须属于本域 |
| `route` | `<lead\|sidekick> <provider> <model> [effort]` | 原生 LLM registry 校验；写 v8 `route_overrides`；对 live Agent 调 `model.select`，不打断在途请求 |

命令不产生模型请求；结果由原生命令卡显示。Client 不解析 `/fusion status` 文本作为投影协议。

## 4. 审批、Recovery 与显示边界

### 4.1 审批发生身份

- 原生 `approval/asked` 的 `ApprovalRequestId` 是唯一发生身份；`native_request_id` + `request_seq` 持久化。
- Host 在 `session/event` 中同步观察 `approval/asked`；`holdApproval` 只接受唯一可证明的 (session, toolName, callId, 当前 turn) 候选，多候选/无候选 fail closed；授权仍由原生 ApprovalService/Sandbox 执行。
- 只有真实 Sidekick binding 进入 hold；Lead 走原生；非 Fusion 走原生；无绑定的内部 Sidekick preset 直接 `unavailable`；已撤回/暂停/停止/过期 Sidekick 不再获得原生授权机会。
- 操作事实从同 Call ID 的真实 `tool/call`/`tool/ptc-dispatch-start` 解析，生成有界脱敏 `operationSummary` 与覆盖真实参数的 `operationFingerprint`；无法取得时 fail closed。
- 完整性门（complete-or-deny）：仅当事实完整呈现真实操作（无截断/脱敏变更/已知 schema 之外的键/类型不符/聚合超出 2400 字节界）时 `operationComplete=true` 才可能 Allow；否则 `beginApprovalDecision` 在 durable CAS 前置拒绝 `allow-once`，该发生实例只能 Deny 或 Stop。`ApprovalView.operationComplete` 缺失按不完整处理；客户端对不完整请求禁用 Allow 并显示双语提示，`legalActions` 依此分别推出 `approve` 与 `deny`。
- `observationToken` 绑定 occurrence/operation/activation/batch/user task/Session/epoch；决议必须提交用户观察到的 token。
- 无法匹配、无法持久化、缺 RoleBinding、重复/冲突/终态 occurrence 时返回 `unavailable`（关闭失败），不退回自动授权。
- 原生 `approval/decided` outcome 写 durable 终态；旧 callback/旧 epoch 不能结算新发生实例。
- 审批行是审计关联，不是授权令牌；`beginApprovalDecision` 成功前不结算原生请求。

### 4.2 显示用待交互

`installPendingInteractions` 从 Lead 的实时投影发布 `SessionPendingInteractionBase` 对象：

- 审批：`kind='approval'`，precedence `-1`；Recovery：`kind='question'`，precedence `-2`。
- 它不是 `PendingApproval` 实例，原生审批 composer（`instanceof PendingApproval`）不会选中它，原生组件没有任何结算旁路；原生审批的 precedence 0 始终优先。
- 该发布只驱动原生 Session 行的 warning 黄点（`approval|plan-review|question` 三值映射）。
- 用户决议仍走 `/fusion approve|deny <approvalId> <observationToken>`；黄点消失由投影中审批队列清空触发。

### 4.3 Recovery 展示

Recovery Case 是发生实例，ID 由 unresolved facts 的稳定内容键生成（未知 effect / uncertain activation / uncertain approval / cancelled batch 的排序集合）；同一故障重观察复用同一 Case，新故障产生新 Case。启动恢复打开 Case，不自动确认。Fusion-owned 面板展示 Case、原因、**当前聚合 stateVersion**，要求用户输入自己观察到的版本；Host 绝不自动填充。确认不把未知原生效果写成已收敛：仍有 uncertain effect/activation 时 convergence 保持 `uncertain`。

## 5. 原生组件复用矩阵（Foundation 已实测）

| 能力 | 采用方式 | 实现/证据 | 限制 |
| :--- | :--- | :--- | :--- |
| Session Projection 读取 | Native Reuse | `faceOf('fusion')`；E2 + E3 | wire 值需客户端再校验 |
| `/fusion` 命令 | Native Reuse | 原生 commands 注册/执行；E3 allow/deny/stop/recovery | 无按插件能力边界 |
| Hero 模式选择 | Native Extension（slot 遮蔽）+ 自有过滤 | `conversation.hero.agentPreset` priority -1；E3 roster 不含 `fusion-sidekick` | 原生 Settings roster 仍列出内部 preset；Host 拒绝其执行 |
| A2 Sidekick 面板 | Native Extension + 自有内容 | `sidebarRightTabs` + `sidebar.right.pane.tab` + resource `dsh-resource://fusionchat/...` + `conversation.content(embedded)`；E3 与 Files 同屏 | 右栏 pane，不是第三列；宽度/窄窗归右栏 |
| 只读 Composer | Native Extension（chain） | `conversation.composer` priority 0，仅 `fusion-sidekick`；E3 | 原生审批 priority 1 仍优先 |
| Approval 显示/决议 | Fusion-owned Adapter | Lead 控制条卡片；按钮执行 `/fusion approve|deny <approvalId> <observationToken>`；E3 | 不使用原生 Approval Card 工厂（held 请求不进入客户端） |
| Lead 黄点 | Native Extension（显示发布） | `registerPendingInteraction` precedence -1/-2；E3 出现/消失 | 显示不是授权；子会话本身无原生黄点 |
| Recovery Presenter | Fusion-owned Adapter | Lead 控制条；真实 Case、版本输入、刷新/重启；E3 18/18 | 完整视觉打磨留 M7-C |
| Handoff | Native Extension（Conversation node）+ Fusion-owned 摘要 | `plugin:fusion/handoff` durable 记录 + `conversation.chat.node` keyed 卡片；投影 `handoffs` 有界列表；E2 记录去重 | 本轮只证明一种卡片的真实对话流接缝；正式七类卡片留 M7-D |
| Global Plan | Fusion-owned 只读 | 投影 `plan{accepted,total,revision}`；E3 折叠计数 | 正式折叠条留 M7-D；无编辑 |
| 两层模型菜单 | Fusion-owned（原生 Menu/MenuSurface + catalog） | 面板 Model 菜单：角色→模型→Effort；E3 两层探针；Host `/fusion route` | 正式设置页留 M7-E |
| 统计聚合 | Fusion-owned（原生 projection 读） | `sessionStats`/`tokenUsage` 读 Lead + 历史 Sidekick；E2 聚合正反例；E3 条 | 缓存率用原始分子/分母；速率按活动角色；不做费用 |
| 布局偏好 | Fusion-owned 持久化 | 每 Lead localStorage 可见性；原生 tab layout 持久化；E3 hide/show/refresh | 完整历史选择器留 M7-B |
| 主题 / Locale | Native Reuse | `--dsw-*` token、原生 primitives、`ctx.locale`；E3 中文 UI | 复刻组件只走 token |
| Ask User Question 壳 | Fusion-owned（不复用） | Recovery 使用自有面板 | 原生壳与模型工具生命周期焊接 |
| 内部 preset 隐藏 | Blocked（上游）→ 适配 | Hero 槽位过滤 + Host 拒绝执行；GAP-01 | 上游无 `internal`/hidden 字段 |
| 跨会话统计聚合 | Fusion-owned（无原生实现） | 客户端按 Lead 折叠 Sidekick | 仅活动域/已绑定 Session |
| out-of-tree Remote 扩展 | Blocked | 不新增；只走 projection + commands | 固定装配/allowlist |

## 6. 模块边界与生产装配

- `packages/contracts`：`FusionProjectionView`、控制/审批/Recovery/路由类型与错误码；无 Node/React/DSH 依赖。
- `packages/host`：投影构建/注册/发布、`/fusion` 命令、审批 hold、Recovery Case、v8 `route_overrides`、SQLite 域权威。
- `packages/client`：`FusionLeadStore`、控制条、Sidekick pane/resource、只读 composer、Hero 过滤、显示用待交互、布局偏好；只依赖 `contracts` 与原生 client 服务面。
- `packages/bundle`：唯一发布包；`cordis.patch.yml` 生产默认 `approvalBridge: hold`、compat 门禁、bare-name client anchor；客户端 bundle 只把 workspace 包内联，原生 client 服务包外部化。
- 新增运行时依赖仅 `zod@4.6.6`（Host wire schema）；不把历史 contracts 层迁移到 zod。
- 声明装配继续使用 M6-R 的 `tsc` 模块化装配，不恢复 DTS bundling；`types:packed` 使用仓库外真实消费者与 `skipLibCheck: false`。
- 打包后的 client 依赖声明闭包新增 `@deepseek-ai/dsh-api-session-controller`、`dsh-client-resources`、`dsh-client-ui-conversation`、`dsh-client-ui-session`、`react` 与 `@types/react` 作为可选 peer；它们由 Web 客户端图/React shell 提供，不新增服务器。

## 7. 安全与保守失败

- 审批显示与授权分离；不修改 `PendingApproval.sessionId`，不伪造模型 Question，不修改原生会话列表 DOM。
- Client 不直接 settle 任何审批；唯一决议是 Host 事务；断线后不自动重放结果未知的命令。
- 投影只读、版本围栏、作用域校验；不在客户端折叠业务事件或自造协议。
- 关闭/隐藏 Sidekick 面板不是 Stop/Pause/Abandon；布局偏好不决定 Agent 是否活动。
- 读取失败、审批通道不可用、Recovery 不收敛都显式呈现；不静默回退。
- 内部 preset：Hero 不可选；Host 对无合法 Delegate/Activation 的 `fusion-sidekick` Session 拒绝工具执行；直接用户消息同步取消并退役该 Session（binding ended、activation uncertain、batch interrupted），禁止同 Session resume 重放拒绝文本；Resource provider 校验 native parent 或 Host projection。
- 旧 Agent handle 的 disposed 不影响同一 Native Session 的新 generation；Lead dispose 只结束 Lead turn，Sidekick activation 继续跟踪到自己的原生结束。
- sent/uncertain effect 存在时 convergence 写 `uncertain`，不伪造 settled。

## 8. 原型复用与 M7-B～G

Foundation 的原型（`packages/client/src` + `scripts/e2e/drive-m7.mjs` + M7 场景）已经是**生产装配的一部分**，不是测试 overlay：

- `FusionLeadStore`、控制条、Sidekick pane/resource、只读 composer、Hero 过滤、显示用待交互、布局偏好、`/fusion route` 与 v8 表直接进入正式模块；
- E3 只使用 `pnpm pack` 正式 Tarball、仓库外临时 `DSH_HOME`、真实 Host、真实 Chromium、真实 SQLite、生产默认 `approvalBridge: hold`；不安装仓库 Bundle 目录，不覆盖 service row；
- 最终 Tarball SHA-256 `fc117954e182f135b631a5a44c3d92e2f044faed69223ab355adca408740abd6`，317,937 B，98 members；E3 allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45、recovery 20/20；
- 正式 M7-B～G 在此基础上补视觉、历史、完整 Handoff/Plan/统计/设置与生命周期收尾，不重建数据通道。

M7-B（双角色视图/生命周期）、M7-C（控制/审批/Recovery 正式视觉）、M7-D（Handoff/Plan）、M7-E（模型/统计/设置完整页）、M7-F（生产装配/禁用/卸载）、M7-G（G7）的工作包与依赖见 [M7-B～G 候选计划](../plans/completed/2026-11-30-m7-b-g-candidate.md)。本文件不构成第二轮授权。

## 9. 仍需维护者决定

1. 是否接受右栏 pane（与原生 Files pane 并列、可独立关闭/宽度调整）作为 A2 的正式落地；Foundation 已证明可行。
2. 是否接受 Lead 行的 warning 黄点由 Fusion 自有“显示用待交互”驱动（身份仍是真实 Sidekick occurrence，显示不是授权）；原生 Approval Card 不参与 held 请求。
3. 内部 `fusion-sidekick` 在原生 Settings roster 仍可见；可用 M7-B 的设置分区遮蔽或推动上游 `internal` 字段。它不能执行工具/不能被直接输入，但“可创建顶层会话”的产品语义需确认。
4. 模型配置的正式设置页（全局默认 + Lead 覆盖）与路由覆盖的 UI 细节留 M7-E；`route_overrides` 语义已证明。
5. 真实 Provider E4、Runtime 阈值校准（M9/OQ-025）与外平台 Sandbox（M8）仍未授权。
## 10. M7 Implementation（M7-B～G）交付补充

本轮把 Foundation 的验证原型升级为正式产品面，数据通道、信任模型与安全合同没有改变：读仍只有原生 Session Projection，写仍只有 `/fusion` 可信命令。

### 10.1 客户端模块

| 模块 | 责任 |
| :--- | :--- |
| `packages/client/src/index.ts` | 注册正式槽位：状态条（`conversation.input.dock`）、紧凑控制（`conversation.input.right`）、只读 Composer、Sidekick 面板/资源、Hero 过滤、Handoff 卡片、显示用待交互 |
| `components.tsx` | 原生容器：资源 provider、右栏 pane、embedded Conversation、只读 Composer、Hero chip。Foundation 的临时 `ControlPanel` 已移除 |
| `control.tsx` | Lead 状态条：角色活动、状态、审批队列（实际操作 + 模型理由 + 观察 token + 可决议）、Recovery 面板（用户观察版本）、只读 Plan 折叠条（accepted/total + 任务列表）、整体/分角色统计、两层模型菜单与部署默认/重置入口 |
| `controls.tsx` | Send 左侧的独立整体 Stop、Pause/Resume 紧凑控件、模型菜单；仅按 Host `legalActions` 与真实连接/liveness 启用 |
| `workbench.tsx` | Sidekick 面板头：当前/历史身份、生命周期、统一历史选择器、只读历史提示与"返回当前" |
| `handoffs.tsx` | 七类 Handoff 独立事件卡片；交付状态如实呈现，Complete 只标注"验收是独立决定" |
| `controller.ts` | 显示用待交互、历史感知的工作台自动展开、按 Lead 的展示偏好（本机存储）、历史选择（瞬时导航，不激活 Agent） |
| `projection.ts` / `stats.ts` / `view.ts` / `connection.ts` / `resource.ts` | 投影围栏、按 Lead 折叠统计、纯展示措辞、连接与只读 liveness、资源归属校验 |

### 10.2 Host 侧补充

- **Schema v10**：`fusion_settings` 保存部署级默认路由；新 Session 在 `agent/created` 时应用，既有 Session 不受影响；Sidekick 新 Activation/同批 Resume 的解析顺序为 Session 覆盖 → 部署默认 → 声明式配置。
- **命令扩展**：`/fusion default-route <role> <provider> <model> [effort]` 与 `/fusion route-reset [role]`；既有 `/fusion route` 语义不变。
- **Projection wire v2 扩展**：`sidekickHistory`（≤20，真实绑定）、`defaultRouting`、`plan.tasks`（≤40，只读）。旧记录缺失字段归一化为空值。
- **审批操作事实**：`resolveOperationFacts` 以 Native Turn 为界，唯一候选、可序列化才建立 hold；同 Call ID 跨 Turn、多候选、畸形/缺失参数一律 fail closed。
- **历史 Sidekick 输入隔离**：`refuseSidekickInput` 区分当前代际撤回与单 Session 隔离；历史/已退役 Session 的非法输入不再触碰当前 Batch 的 epoch、owner、审批、pending handoff 或 convergence。
- **资源归属**：Resource provider 只接受"该 Lead 的 Fusion 投影中真实存在"的 Sidekick（当前或历史），Native Parent 仅作一致性校验。
- **Handoff 卡片展示权威**：`plugin:fusion/handoff` 记录的展示权威是 Lead Session 自身的持久事件日志，而非进程内缓存。每次合法投影同步（包括投影本体语义未变时）都按客户端同一 wire 谓词扫描日志、对比有序语义键（`schemaVersion`/`handoffId`/`kind`/`phase`/`batchId`/`userTaskId`/`summary`/`createdAt`，不含 `updatedAt`），仅追加日志中缺失的卡片；`prepared` 永不发布，其余相位按持久相位如实发布。展示与运行时严格分离：卡片读取/追加失败只在本地下一次合法同步重试，不发模型请求、不重放 effect、不产生任何业务副作用；追加在持久化后抛错的场景同样以日志为准去重。

### 10.3 与 Foundation 的差异

1. Foundation 的调试用 ControlPanel（phase/epoch/stateVersion/convergence 原文、临时审批按钮）被正式状态条/控件替代；内部控制术语不再出现在用户界面。
2. 统计从"仅当前 Sidekick"扩展为按 Lead 折叠全部历史 Sidekick；缓存率用原始分子/分母，速率用加权总量。
3. 布局偏好从仅可见性扩展为统一的按 Lead 偏好（含首次自动展开开关），仍只在本机存储，不进入 Host 业务状态。
4. 新增只读 liveness 探针：当原生连接状态未及时反映真实断链时，仍能关闭过期决议入口；探针只发模型无关的只读 RPC。

### 10.4 约束保持

- 无新增 Remote endpoint / forwarded event / HTTP 路由 / DOM patch / 上游修改。
- Sidekick 仍无独立 Composer、无独立模型/运行控制；历史浏览不恢复 Agent、不产生模型请求。
- Stop 永久 latch、Pause 可逆、Resume 需 `settled`、Recovery 无超时且需观察版本、审批唯一 settlement 路径均未改变。
- 正式装配仍是唯一发布包 `dsh-fusion-preset`；E3 使用正式 `pnpm pack` Tarball 与生产默认 `approvalBridge: hold`。

证据与逐项 G7 判定见 [M7 验证报告](../reference/m7-verification-report.md)。

## 11. M7-IRF（2026-12-01）审查修复补充

维护者对实际远端源码的增量审查确认了产品缺陷与 UI-26 偏离。本轮不改变第 2～10 节的数据通道、信任模型与安全合同；变化集中在配置权威、Recovery 交互、统计覆盖、连接围栏、工作台生命周期与原生生命周期证据。

### 11.1 配置三层与权威

| 层 | 内容 | 权威/存储 | 生效边界 |
| :--- | :--- | :--- | :--- |
| Deployment Defaults | Lead/Sidekick 的 Model + Effort、首次自动展开偏好 | 插件原生配置：loader 行 `dsh-fusion-preset-service` 的 `Config`（volatile 字段），由原生 settings 文档持久化；`plugins.bundle.config` 页面编辑 | 只影响之后新建的 Fusion Lead Session |
| Session Configuration | 每个 Lead Session 的两角色配置 | v8 `route_overrides` 双角色行；创建时冻结，`/fusion route` 修改，`/fusion route-reset` 覆盖 | Lead 与当前驻留 Sidekick 各自的下一次合法模型请求；无驻留 Agent 的角色在下一次 activation；同 Batch Resume 用同一快照 |
| Activation Route | 在途执行代际的路由 | v3 Activation 路由快照 | 在途请求不受后续配置修改影响；只作执行与审计事实 |

`fusion_settings`（v10）不再是部署默认权威；Migration 与表保持不变但不再读写。`/fusion default-route` 已移除：全局默认只有一个写路径（原生设置），模型菜单只承载 Session 配置。

### 11.2 模型菜单

第一层：Lead Model、Lead Effort、Sidekick Model、Sidekick Effort、恢复默认；第二层：对应角色的真实 provider/model，以及当前模型真实提供的 Effort。选择 Model 时 Host 保留旧 Effort（新模型仍支持时）或采用模型默认；选择 Effort 通过 `-` 明确表达恢复模型默认。失败经命令结果返回原生风格反馈，客户端不乐观更新。

### 11.3 Recovery 观察绑定

面板不再接受手工 StateVersion。`caseId + stateVersion` 在面板首次呈现时冻结（`recovery.ts` 纯函数）；后续投影 `stateVersion` 变化即判 stale，禁用确认并要求查看刷新后的状态后再次确认。Host 仍执行真实 CAS；连接未 READY 时禁用。

### 11.4 统计

Host 在导航历史上限之外对 Sidekick 做过界折叠：`sessionQuery.filterSessions` 取 header，live 走 `sessionProjections.snapshot`，冷 Session 走 `sessionProjectionCache.cachedSnapshot`（`sessionStats` + `tokenUsage` + `modelSelection`），结果写入 wire `statsAggregate` 并带 coverage。客户端 Store 在 face/list 变化时微任务批量重算；Lead 无条件订阅，当前/历史 Sidekick 按 binding 身份解析；缺失保持 `undefined` 并标 `partial`/`unavailable`；缓存率只在覆盖匹配时计算，速率只用完整 decodeTokens/decodeMs 加权。

### 11.5 连接与同步围栏

`FusionReadiness` 是插件级单实例：参考计数启停 liveness 探针（有界超时、单飞、按代际栅栏），并跟踪 `ctx.connection.generation` 与 `connection/reset`。READY = 当前代际 + 对该 Session 执行 `sessions.refreshProjections`（在原生 handleConnected 清空投影之后）+ `projectionsBySession.state==='ready'` + `sessions.binding` 存在 + 共享 validator 接受 `fusion` face。探针成功不授予 READY，失败只会降级；断线/同步中一律 `canWrite=false`，不排队、不重放、不自动换版本。`FusionLiveness` 与按组件独立 start/stop 退役。

### 11.6 工作台生命周期

`installSidekickWorkspace(ctx, autoOpen)`：`autoOpen` 来自原生设置（无 Controller 缓存），每 Lead 可见性仍在浏览器存储。每 Lead 状态以 `sessions.binding(lead)` 对象身份为准，binding 替换时解除旧 store 订阅、清退旧 pane、订阅新 store；程序性收尾（Sidekick 消失）关闭 pane 但不写用户可见性偏好，只有用户真实关闭当前 Sidekick 才写 `false`；历史选择在身份失效/离开历史集时清理；dispose 清 timer、订阅与选择。决策表抽成纯函数 `nextWorkspaceAction`。

### 11.7 原生生命周期

Host 注册 `workspace/session-activity`（报告 `fusion` 活动族，含 live/retained Sidekick 与 held approval，使 plain archive 被拒绝并列出原因）、`workspace/session-stop`（stop-and-archive 时通过既有 durable Pause 事务撤回执行代际、取消审批、阻止新执行；恢复会话后需显式 Resume）、`workspace/session-archived` / `session-unarchiving`（发布投影）。归档中的 Lead 拒绝 `/fusion` 控制；投影新增 `sessionArchived`，客户端显示归档提示并禁用写入。

精确 rc.5 **没有 Session 删除操作**（`api-session-controller` 无 delete、侧栏无删除项、`api-workspace-controller.delete` 只删 workspace 注册），因此 G7-11 的删除只能以真实合同记为 NOT APPLICABLE。运行中 `dsh plugin remove` 在 web profile 上由 `dsh-hmr` 监听 profile 清单后 live recompose（非 restart-required）；headless/sdk/acp 才需要重启。插件行卸载会 dispose 插件 fiber 创建的 Sidekick Agent，因此不存在失去 UI 仍可执行的 Sidekick。

### 11.8 约束保持

- 无新增 Remote endpoint / forwarded event / HTTP 路由 / DOM patch / 上游修改；插件设置页只用原生 `plugins.bundle.config` 与原生 settings 写路径。
- 精确 `0.2.2-rc.5`、Schema v10、Projection wire v2、单一发布包、`approvalBridge: hold` 生产默认均未改变。
- 新增的唯一运行时库依赖是 `@deepseek-ai/schemastery`（与 DSH 包同版本线），用于声明插件原生配置 schema；它不改变 Host 服务身份。

证据与逐项 G7 判定见 [M7 验证报告](../reference/m7-verification-report.md) 的 M7-IRF 章节。

## 12. M7 Final Closeout（2026-12-01）补充

M7 Final Closeout（FC-01～07）不改变第 2～11 节的数据通道、信任模型与安全合同；以下只记录本轮新增或细化的运行时合同。缺陷的逐项关闭记录、最终候选 Tarball 身份与 packed E3 证据由 [M7 验证报告](../reference/m7-verification-report.md) 汇总，本文不复述数字。

连接同步是可撤销凭证，不是布尔确认：凭证绑定当前 Connection Generation、`sessions.binding(leadSessionId)` 的对象身份与该 Session 的 per-Session synchronization epoch。精确 rc.5 只保证新 Connection Generation 清空 projection store 并重读 Host，不保证 Session Binding 替换伴随新 Generation，也不保证 projection read 离开 `ready`（Binding 是客户端本地引用计数实例，per-Session projection store 跨 binding 存活），因此 Binding 替换/消失/重现、read 离开 `ready`、liveness 失效、generation 变化与迟到同步结果都会撤销凭证；liveness 恢复只触发重新同步，必须等当前 epoch 的新权威读通过验收后才恢复写资格，Approval/Recovery/Model/Effort/Reset 继续读取同一份 READY 快照。

统计折叠以折叠开始时的 durable scope signature（每个绑定的 `nativeSessionId + lifecycle`）为身份，并在提交前用当前 durable scope 复核，配合 fold generation 与 in-flight 围栏：任何作用域迁移（live↔retained/ended、身份增删）都立即让已提交 Aggregate 失效（投影发布 `statsAggregate: null`），旧折叠晚到与 dispose 后迟到结果都被丢弃，同一稳定签名的重复折叠被抑制。Projection wire v2 新增向后兼容字段 `FusionStatsAggregate.statsComplete`（旧记录归一化为 `false`），表示每个被折叠 Session 都贡献了 `sessionStats` 计数；Client coverage 逐指标、逐 Session 计算真实覆盖，Lead 自身统计缺失时整体绝不 `complete`，Cache Ratio/Decode Rate 只在分子/分母覆盖匹配时计算，缺失保持 `undefined`、不伪造 0。

模型配置保持三层分离（Deployment Defaults / Session Configuration / Activation Route），本轮只细化两条合同：用户明确配置但不可用的 Lead 默认不再被替换为原生模型，配置原样冻结为 Session 配置，请求在 provider I/O 之前由原生 LLM registry 以真实错误失败（零替代请求、零替代 Session），用户经原生设置或模型菜单纠正后同一 Native Session 继续执行；`/fusion route-reset` 与 `/fusion route` 使用同一 live-Agent 生效合同，Lead 与当前驻留 Sidekick 都应用到各自下一次合法模型请求，不中断在途请求/工具/审批，不新建 Activation/Handoff/请求，Sidekick 目标取真正驻留的 Agent 而不是历史 retained 身份。

归档 stop 的保守撤回：rc.5 先写入归档、随后才请求各 provider 停止运行中工作，不等待收敛，provider 失败只 `warn` 且不回滚归档，因此 Fusion 不能以 stop 失败否决归档；当 durable Pause 未持久化（返回 failure 或抛异常）时，`onLeadArchiveStop` 执行运行时可靠撤回——取消 Lead 与域内 Activation/Subagent、settle 该域 held approvals、清理 staged/resumed 与 nudge，并抑制该归档域自动 fallback report 投递——不写永久 Stop latch、不写 durable pause、不伪造 settled，durable 保持原样由下次启动 recovery 处理。插件 fiber unload 时，最后注册的 `fusion-mode.held-approvals` effect（Cordis disposer 逆注册顺序，最先执行）把全部 held approvals settle 为 `cancelled`（原生 `approval/decided` 可观察），durable 行保持 `pending`、不发布投影、不重放，因此不依赖原生 signal abort 时序。

E2E 浏览器资源治理只属于测试基础设施：所有真实浏览器 E2E 改由父 Runner 持有 Managed Browser、Driver 只 attach，唯一 Run ID/Profile、动态 DevTools 端口、归属证明、`Browser.close`→SIGTERM→SIGKILL 有界降级、幂等 dispose 与 Lease 定点回收都在 `scripts/e2e/`，不进入产品代码、不新增发布依赖，也不构成产品支持承诺；生命周期合同、共享 API、保证边界与测量口径见 [M7 E2E 浏览器资源管理](../reference/m7-e2e-browser-resource-management.md)。

紧凑 Pause、Resume 和 Stop 控件在命令未获准或原生调用失败时显示反馈。同步围栏仍在命令发送前复核。反馈跟随当前 Lead 和最近一次明确操作，新的合法操作由用户触发。
