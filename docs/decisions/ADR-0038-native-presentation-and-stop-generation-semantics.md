# ADR-0038 — Native Presentation and Stop Execution-generation Semantics

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **Accepted（维护者产品与架构决策）**；R3 最终控制路线 = **FALLBACK_EXPLICIT_FUSION_STOP**；统计路线 = **FALLBACK_C**；最终真实验收 = **ACCEPTED（2026-12-07）**；M8-B3 / M8-B = **COMPLETED** |
| 日期 | 2026-12-06 |
| 决策者 | 项目维护者 |
| 决策 | DEC-B3-04～14 |
| 关联需求 | UI-C03、UI-C04、UI-C05；REQ-005、REQ-009、REQ-013、REQ-015；M8B1-D-F01 |
| 关联决策 | DEC-B1-01（旧相邻布局要求被 DEC-B3-05 取代）；DEC-B3-01～02 保持有效；DEC-B3-03 的控制布局部分被 DEC-B3-05 取代 |
| 取代 | **仅部分取代 [ADR-0027](./ADR-0027-control-convergence-and-steering.md) Decision 1 中 Stop 终止 UserTask/Batch/Sidekick 逻辑身份的语句，以及 Decision 2 中使整个协作域永久关闭的 Stop Latch 语义** |
| 不取代 | ADR-0027 的代际撤回、停止优先、可信控制、原子持久化、真实收敛、未知结果、幂等、恢复不重放与迟到回执隔离；ADR-0037 的 Mapping A 与全部配置权威 |
| 计划 | [M8-B3 archived plan](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r2-治理裁决与验收总账2026-12-06) |

## 1. Context

M8-B3-R 的独立复核没有证明默认折叠内部委派或 Global Stop 与 Native Send 严格相邻能在 rc.5 的合法公开接缝中实现。R1-ID 与 R1-RENDER 均为 PARTIAL：Fresh 启动回执可与一条真实 append 消息匹配，但 Continue、返工 receipt、重复/分叉/重启负例未闭合；`user.before` 不能替换原生气泡，source-only 或全局 keyed user renderer 会破坏 owning Session、历史继承或原生 fallback。R2-A/C 被拒绝，R2-B 只能证明 `input.activity` 的真实点击，不能证明严格相邻。以上负面证据全部保留，不因本 ADR 改写为成功。

同时，ADR-0027 的 Stop 语义把执行停止与 UserTask/Batch/Sidekick 身份终止及协作域永久锁死耦合在一起。该语义不再符合维护者选择的原生呈现与后续显式续接模型：停止应永久结束**当前执行代际**，而不是删除或永久终止业务身份、Lead、Plan 与历史。

本 ADR 接受维护者的 DEC-B3-04～09 产品裁决。接受本身不证明任何实现已通过验收，不关闭 M8B1-D-F01，不授权上游修改，也不把尚未验证的原生 Global Stop 写成已通过。

## 2. Decision

### DEC-B3-10 — Native Stop primary / explicit Fusion Stop fallback（R3）

Status：**APPROVED（2026-12-07）**。Primary 仅在合法公开接缝同时证明已认证来源、目标 Session 权限、真实 invocation identity、native cancel 前 durable withdrawal、queue/fallback fence 与全部 carrier 覆盖时可选。R3 有限源码验证结果见 [R3 决策包](../reference/m8-b3-r3-final-architecture-decision.md)；不满足必要条件时采用维护者已批准的 fallback，不再重开开放式 Preflight。

Fallback 合同：保留原生 Composer；删除常规 Pause/Resume 用户控件；在现有合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop；不要求与 Native Send 严格相邻；不冒充 Native Cancel；不 shipped Activity Sentinel。Global Stop 继续走唯一 Host `/fusion stop` authority，并保持 durable-before-cancel、旧代际永久撤回、UserTask Continuation、Queue occurrence 保存与真实收敛合同。

### DEC-B3-11 — Statistics primary A / fallback C（R3）

Status：**APPROVED（2026-12-07）**。Primary A 需要合法按 Session 替换原生 Activity/Usage 并保留普通 Session 原生 fallback；rc.5 的同 id shadow 返回 null 不能恢复被遮蔽原生条目，既有真实实验已否决。最终采用 **FALLBACK_C**：Lead 保留原生 ActivityPill / UsagePill / ContextMeter，仅增加 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 单胶囊；Dialog 使用互斥 Overview（默认）/ Lead / Sidekick 页面。Overview 只显示两个角色的轮、步、实际模型与 Token；角色页保留全部已批准性能与 Token 字段。Sidekick 保持所选单 Session P3 Footer。不得实现方案 B。

### DEC-B3-12 — Native layout behavioral parity（R3）

Status：**APPROVED（2026-12-07）**。Fusion Workbench 遵循原生右栏 root width 的 transient 行为；Files 与 Fusion 同类测量一致时接受 `648 → 568 → 648`，不建立独立 Layout Manager、DOM resize persistence、私有 Native Layout Store 或第二套宽度权威。A2、Files/Preview 共存、历史浏览与资源隔离义务保持。

### DEC-B3-13 — User-authorised Queue Release（R4）

Status：**APPROVED（2026-12-07，维护者 R4 合同裁决）**。

Global Stop 永久撤回当前执行代际后，旧内部 Handoff / Continuation / fallback 自动续跑被撤销，但**独立排队的用户意图（B、C）保留在真实 Native Queue 中**并保持原生 occurrence identity。此后用户再次通过原生 Composer 明确发送 D 时，**B、C、D 一起获得新的合法执行准入资格，随后通过 DSH 原生队列机制执行**；不要求 B、C 保持未授权，不要求额外确认，不建立继续/清空队列弹窗或第二套 Queue UI。

“一起发送”的准确语义：

- 统一建立一次新的用户队列执行授权，向当前待处理的合法用户 occurrence 一次性授予执行准入；
- 不把 B、C、D 拼接为人工 Prompt，不合并为一条 Native Message，不强制并发执行，不强制属于同一 UserTask，不复活旧执行代际、旧 Batch 或旧 Sidekick；
- 实际执行顺序、消息合并方式与 Native Turn 边界由 DSH 原生合同决定；Fusion 不重排队列。

合法触发（FR 修订，维护者批准）：**用户主动发送新的 Native Message**。R4 原先要求的第二入口“Native Manual Queue Send”在 rc.5 不存在，正式撤回（Q13 / R4E-05 = **NOT APPLICABLE / REQUIREMENT WITHDRAWN**，不是 PASS）。Browser refresh、reconnect、Host restart、plugin reload、native status change、Agent idle、Sidekick completion、Internal Handoff / continuation / fallback、模型自行调用工具与 transport replay **都不是**触发。

可信 occurrence 身份：浏览器 Native Send 由 native prompt Remote 铸造的客户端请求身份（`source.rpcId`）证明；Stop 边界仍在队列中的真实用户 occurrence 由 Stop 快照证明（覆盖非浏览器入口）。内部自动化即使使用裸 `user` source 也不构成可信用户发生。仅凭“位于 next-turn queue”不能认定来自用户。

原生手动队列操作（精确 rc.5 审计，见 [R4 native queue audit](../reference/m8-b3-r4-native-queue-send-audit.md)）：`session/updateQueue` 的封闭 action 集为 `edit` / `remove` / `steer`，**不存在 send-now / promote / reorder**；`steer` 仅在原生 Agent `running` 时可用（Fusion hold 期间 Agent 为 `idle`，因此该操作在 hold 期间不可达），`edit` / `remove` 在 hold 期间合法可用。因此：

- `edit` 保留同一 MessageId / rpcId，必须以“队列变更”而非“新用户发送”处理，绝不解锁 hold；
- `remove` 让该 occurrence 不再执行，不得事后恢复；
- `steer` 是合法的“立即投递到下一 step”操作，Fusion 尊重原生投递边界，不自行重排。

Durable-before-release：Release 前必须完成授权持久化。持久化失败时保持 Hold、不执行用户队列、不授予完整工具或协作权限、如实报告并执行保守恢复。一次用户操作不得重复创建 queue authorization 或 execution generation。

拒绝的旧输入：Stop 与 Release 时，无法证明为用户发送的 pending 输入（Fusion 内部 Handoff、以裸 user source 投递的自动化、未知来源）属于旧内部输入，只能被抑制，不得被重新授权，也不得作为 FIFO 队首长期阻塞真实用户队列。

决策边界分离：Queue execution admission、Task selection admission、UserTask identity、Execution epoch 与 Native message occurrence 是不同概念。Queue Release 不自动创建新 UserTask，也不保证 B/C/D 属于同一 UserTask；Lead 仍根据实际用户输入与现有任务上下文选择 Continue A / New B，Host 仍以 `collab_task_select` 与任务选择权威验证新代际。

### DEC-B3-14 — Native Queue Lifecycle Parity（R4）

Status：**APPROVED（2026-12-07，维护者 R4 合同裁决）**；**取代原 Q10 的跨 Host restart 原生 Queue 持久化要求**。

Fusion 接受 DSH 原生 Queue 生命周期限制，不提供超越原生的跨 Host restart 队列持久化保证：

- 原生 Agent / Host 生命周期仍有效时，Global Stop 不主动删除独立排队用户消息；Queue 保持原生 occurrence identity；用户未再次明确操作前不自动执行；refresh / reconnect 不由 Fusion 主动丢弃原生队列。
- 精确 rc.5 的 graceful disposal（`dsh-agent-loop` ready Agent teardown `cancel({kind:'disposed'}, {keepInbox:!ready})` → `keepInbox:false` → `inbox.clear()`）可能清除 pending Queue；这是原生生命周期行为，不是 Fusion 缺陷。
- 不建立 Fusion-owned Queue；不持久化用户消息正文以重建原生 Queue；不伪造 MessageId / rpcId / InboxItemId；不自动重新发送被原生清除的消息；不修改原生 Session Log。
- 异常退出后若 Native Queue 仍真实存在（Session log 的 durable inbox projection 在恢复时重建无 clear 记录的 pending 项）：不得自动解除旧 Stop、不得自动重新授权 surviving occurrences、不得产生未经用户授权的新模型请求；Fusion 在恢复绑定后的合法 idle 边界重新建立 Hold，等待新的可信 Native Send。若 Native Queue 已不存在：清理失效引用，不伪造恢复，不因旧 admission reference 创建消息，不继续等待不存在的 FIFO head。
- Fusion 自有数据（UserTask、Global Plan、Batch、Acceptance、Handoff、Evidence、Stop record、Epoch、Approval、Unknown Effect、Task selection admission）继续按既有真实持久化与恢复合同处理；Native Queue loss 与 Fusion durable state loss 严格区分，后者仍不允许。
- 历史 `it.fails` 失败 Oracle 与真实 `keepInbox:false` 源码根因保留为证据；现行测试改为验证 Native Queue Lifecycle Parity，而不是删除 expected failure 后宣称修复。


### DEC-B3-18 — Native-style Fusion Status Dock（FR）

Status：**APPROVED**（产品合同，不代表视觉验收）。沿用 `conversation.input.dock` 和精确 rc.5 的原生 Todo/Goal panel 布局合同，通过公开 primitives 与主题 token 呈现 Status 和独立 Fusion Global Stop；不接管 Composer、Native Send、Queue 或局部 Native Cancel。顺序沿用原生 contribution order；只有实际存在的贡献才可见。

状态文字区分 durable UserTask、业务阶段、公开 native agent activity、审批和停止收敛；业务 Owner 或 `lead-active` 本身不是 Agent 正在执行，idle 本身不是任务完成。完成状态来自 Host 的权威任务记录；离线、归档和同步凭证门禁与 `legalActions` 保持原合同。变更不授权新增 Pause/Resume 控件、第二套状态或全局停止权威。

### DEC-B3-04 — 内部委派接受原生呈现

- UI-C05 的内部委派以 **ACCEPTED AS NATIVE PRESENTATION** 收口。
- **默认折叠结构化呈现 = NOT PROVIDED**；本轮不继续寻求折叠 wrapper、不重开上游需求。
- 不实现字符串前缀、关键词、相似度、时间、inbox 位置或任何其他启发式身份识别。
- 真实内部消息、普通用户消息、模型输出与无法证明身份的历史消息均保留原生呈现；不删改 Native Log、模型上下文或 durable 事实。
- R1-ID / R1-RENDER 的 PARTIAL 结果、源码定位、失败与限制继续作为历史证据保留；接受原生呈现不是把 PARTIAL 升级为 PASS。
- B3E-11～16 的旧“必须实现默认折叠”含义由本决策取代；未执行的折叠 oracle 不补跑、不伪造通过，原有 Native Log / 零副作用 / fallback 义务按原生呈现重新验收。

### DEC-B3-05 — 原生 Composer 控制

- 移除 Fusion 自有的 Pause / Resume / Global Stop UI；Lead 提交使用**原生 Composer primary action**，不建立第二套输入或提交运行时。
- 原生 Editor、Draft、Attachment、SubmitMachine、Model/Effort、权限选择器、Steering、键盘与 pending interactions 完整保留。
- Pause / Resume 的 Host 命令、legalActions、持久状态与真实 Runtime 效果继续保留；移除 UI 不等于移除内部控制能力。
- **M8B1-D-F01 的旧 `[Pause/Resume] [Global Stop] [Native Send]` 严格相邻要求 = SUPERSEDED BY DEC-B3-05。** 该历史要求及 185 px / 176.4375 px 测量记录不删除。
- **原生 Global Stop = NOT YET VERIFIED。** 原生主操作在运行态可能表现为取消当前原生活动，不能据此宣称它就是整个 Fusion 域的 Global Stop；新的 Lead Stop 语义见 DEC-B3-07。
- Finding 不自动关闭：旧布局义务已取代，但替代控制路径、域级停止与真实 Runtime 证据仍 OPEN。

### DEC-B3-06 — 原生协作活动呈现

- 协作活动采用原生 collaboration activity 的呈现与交互惯例，不另建重复的 Fusion 活动区。
- 必须呈现**真实、可取消的 Native Session 活动**：Sidekick 工作时用户能看到并取消其 Native Session 活动，native Stop 必须可用。活动读取与呈现不得发起额外模型请求，不得伪造 `running`、私有活跃状态或 ping。
- 活动只能表达 Host 已证明的 Runtime 事实；Lead、Sidekick、历史回看、暂停、停止与未知收敛不得互相冒充。
- 读取活动、切换历史、展开详情、刷新或重连不得新建模型请求、Session、Activation 或 Handoff，不得改变 durable 状态。
- 普通 Session、原生 Subagent、Agent Team、第三方 contribution 与卸载恢复保持原生行为。
- 该决策接受呈现方向，不宣称 UI-C05 的全部工作台生命周期或最终视觉验收已经通过。

### DEC-B3-07 — Lead Stop 等同 Global Stop

- 原生 Lead Stop 的产品语义是 **Global Stop**：对当前 Fusion 协作域的全部有效执行代际发起停止，不只结束 Lead 当前 Turn。
- 普通 Session、原生 Subagent 与 Agent Team 的活动、取消、Stop 和生命周期行为保持不变；Fusion 贡献不得全局遮蔽或改写它们。
- 实际点击仍须经过可信原生命令路径，由 Host 解析真实域与执行资格；Client Session id 只是定位符，模型文本不能成为控制事件。
- 原生 Stop 的现有 Runtime 行为与本产品语义之间的差距必须通过真实 Host / Chromium / packed 证据核实；在证据齐备前标记 **NOT YET VERIFIED**，不得以按钮存在或原生 Turn 结束代替域级收敛。
- Stop 立即持久化并撤回当前代际，取消/隔离旧 Activation、Handoff、Effect 与审批；`cancel-requested` 不等于 `settled`，未知结果保持 `uncertain`。

### DEC-B3-08 — Stop 撤回执行代际，保留业务身份与历史

- Stop **永久撤回当前执行代际**：旧代际不得恢复、重放或重新获得执行资格；历史 Stop 事实不可清除。
- UserTask、Batch、Sidekick 逻辑身份、Lead、Global Plan 及其修订、Handoff、工具证据与对话历史全部保留；停止不删除历史，不把身份终止伪装成执行停止。
- 旧自动工作（自动续跑、自动恢复、自动 fallback、queued auto work）随当前代际撤回，不得在停止后自行产生新副作用。
- 后续推进只能由**用户显式新输入**触发，并由 **Lead 模型**选择：
  - **Continue A**：保留同一个 UserTask A ID 及其 Plan / Lead / 历史；已撤回的旧 Batch 保持终态，可由 Lead 定义替代 Batch，但绝不自动复活；创建新的执行代际；或
  - **New B**：保留旧 A 与全部历史，定义新的 B 及其执行代际。
- **Host 是唯一权威**：验证新输入发生身份、域、代际与合法状态，记录选择及新代际，然后执行 Lead 的合法决定。Host 不代替 Lead 选择 A/B。
- **禁止机械选择**：不以关键词、计时器、inbox 顺序、消息数量、字符串内容或本地启发式推断应 Continue A 还是 New B。
- 同代际重放、旧回执、旧审批、旧 Effect 与旧 Handoff 不因新输入自动复活。所有 generation withdrawal、Stop 优先、epoch/owner 校验、operation-key 幂等、unknown effect、真实收敛与恢复不重放要求继续有效。
- “显式新输入”是新的用户发生，不是对旧自动任务的静默恢复，也不是 Client 直接写入 Batch/Activation 的授权。

### DEC-B3-09 — 独立排队的用户输入发生

- 每个用户输入发生拥有独立身份与顺序；即使文本相同，也不合并、去重为一个发生，不覆盖旧发生。
- Stop 撤回旧执行代际时，独立排队的用户发生必须保留；不得静默删除、重排、吞没或自动选择其中一个触发续接。
- 新输入按真实发生顺序保留；是否由 Lead 选择 Continue A / New B 由 DEC-B3-08 决定，排队保留本身不授予执行权。
- 如果合法状态、身份或权威信息不足以无损保留这些独立发生，Host 必须停止该路径并提供**最小决策包**：受影响发生身份及顺序、已观察事实、无法保留的具体原因、可供维护者选择的安全动作；不得用猜测、默认合并或静默丢弃代替决策。
- 该决策不授权新 Remote endpoint、Client 业务写权、额外摘要请求或后台激活。

## 3. ADR-0027 的精确取代范围

以下两处**仅就其旧语义**被取代，原文保留在 ADR-0027 中作为历史：

| ADR-0027 位置 | 被取代的旧语义 | 当前语义 |
| :--- | :--- | :--- |
| Decision 1 第一项后段 | Stop 额外终止 UserTask/Batch/Sidekick 逻辑身份并撤销 Continuation | Stop 永久撤回执行代际，保留 UserTask / Sidekick 逻辑身份、Lead、Plan 与历史；旧 Batch 保持终态且绝不自动复活，可由 Lead 定义替代 Batch；旧 Continuation 不自动复活，Continue A 保留同 UserTask A ID，续接须显式新输入与新代际 |
| Decision 2 第一项 | `stopRequested` 是不可自动解除的永久 Latch，Stop 后 Pause/Resume/Recovery 一律拒绝，使协作域永久关闭 | Stop 对当前执行代际不可逆；历史停止记录不清除，但域不永久锁死。只有显式新输入经 Host 验证并由 Lead 选择 Continue A / New B 后才能建立新代际；Pause/Resume/Recovery 本身永不能解除 Stop |

ADR-0027 Decision 1 的结构性撤回、Decision 2 的 Stop 优先与可信控制、Decision 3 的既有 Steering 边界、Decision 4～6 的收敛、资格与幂等等内容继续有效，均不在本 ADR 的正式取代范围内。Stop 后不得借 Steering 自动恢复旧 Batch；显式新输入按 DEC-B3-08 由 Lead 选择 Continue A / New B，并由 Host 验证新代际。

## 4. Alternatives Considered

| 候选 | 结论 |
| :--- | :--- |
| 继续追求默认折叠内部委派 | **不采用**；R1-ID/R1-RENDER 仅 PARTIAL，合法 identity/render seam 未闭合；DEC-B3-04 接受原生呈现且不再重开上游 |
| 以 source-only、`user.before`、全局 keyed user renderer 或启发式实现折叠 | **拒绝**；破坏 owning Session/history/fallback 或误识别普通消息 |
| 恢复 Fusion Pause/Resume/Global Stop 控件并继续修复相邻 | **不采用**；DEC-B3-05 选择原生 primary action，旧相邻义务被取代 |
| 把原生 Stop 直接当作已验证的 Global Stop | **拒绝**；原生 Turn 取消不等于域级停止，真实语义仍 NOT YET VERIFIED |
| Stop 继续终止 UserTask/Batch/Sidekick 并永久锁死域 | **不采用**；被 DEC-B3-08 部分取代 |
| Stop 后按关键词、时间或 inbox 顺序自动续接 | **拒绝**；违反 Host 唯一权威与 Lead 模型选择 |
| 合并或丢弃重复文本的排队输入 | **拒绝**；违反独立发生身份与无静默删除/重排 |

## 5. Consequences

- 原生呈现与原生 Composer 的验收含义更清晰；不再把未提供的折叠或已取代的相邻布局当作必须伪造的能力。
- M8B1-D-F01 的历史布局 Finding 义务被取代；替代路径与域级 Stop 已在 2026-12-07 由维护者最终视觉签收，**Finding = CLOSED**；Final M8-B UI Acceptance = **ACCEPTED**；G8 未运行、G8-03 = NOT PASSED。
- Stop 后业务历史可保留并允许显式续接，但每个新代际仍必须重新通过 Host 的状态、epoch、owner、幂等、unknown-effect 与恢复安全校验。
- 独立排队发生的保留增加状态与发生身份验证要求；无法无损保留时必须显式升级，不能静默处理。
- 本 ADR 不改变 SQLite Schema v12、Projection Wire v2、Handoff Contract v1、DSH exact `0.2.2-rc.5` 或 Mapping A 的配置权威。


## 6. Implementation and Verification Status

**最终状态（2026-12-07）：IMPLEMENTED / MAINTAINER ACCEPTED。** M8-B3 = COMPLETED、M8-B = COMPLETED（含已记录限制）；Final M8-B UI Acceptance = ACCEPTED；M8B1-D-F01 / M8B2-D-F01 = CLOSED；G8 = NOT RUN、G8-03 = NOT PASSED。以下 R2 时点记录保留为历史。R2E-01～32 为治理验收总账，不是产品测试结果。历史状态：实现已存在但当时未获最终验收。DEC-B3-05 的自定义控制 UI 移除目标尚未实现：Native Global Stop bridge BLOCKED，source 保留现有 Pause/Resume/Global Stop 控件作为必要 stop entry，不得宣称原生 primary action 替代已完成。** 原生呈现、原生 primary action、Lead Stop = Global Stop、Stop 后续接及独立排队发生均须在后续合法实现与真实 packed Host / Chromium 中验证。不得声称 DEC-B3-04～09 已实现或任何产品验收 PASS。

最终工程结果（2026-12-06）：verify:all PASS（108 files / 1017 passed / 1 skipped）；sealed run 54d6131b-ed44-41a4-8c55-57f2beb5d6ba 四门 PASS；changed-code exact 100%×4；final candidate 941bd6ed… 的 Chromium lifecycle-50827 50/50 PASS。Historical check = DIAGNOSTIC-ONLY（0 regressions / 11 unverified / 0 anomalies），不是 PASS。Native Stop bridge、exact Lead stats suppression、real SIGKILL 与 Subagent resize lane 仍未关闭，总体 BLOCKED / PARTIAL。

当前状态入口：[M8-B3 active plan §M8-B3-R2](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r2-治理裁决与验收总账2026-12-06)；[R2 canonical decision package](../reference/m8-b3-r2-native-architecture-decision-package.md) 记录 sentinel activity-only、queue hold、strict bridge 与统计限制。历史 R1/R2 源码与测量记录保留在同文件 M8-B3-R 节。

## 7. M8-B-FR-Closeout — DEC-B3-19 Role-scoped Native Subagent Restriction（APPROVED）

**状态：APPROVED / IMPLEMENTED / VERIFIED（维护者 M8-B-FR-Closeout 授权，2026-12-07；真实 packed Host 证据 113/113，见 COE-03～08）。** 本节追加在 R4 之后，不覆盖、不删除、不重写 R1/R2/R3/R4 或 DEC-B3-04～18 的记录。执行计划为已归档的 [M8-B3 plan](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) 的 FR-Closeout 节。

### DEC-B3-19.1 角色级合同

| Role | M8-B | 长期政策 |
| :--- | :--- | :--- |
| Ordinary Native Session | ALLOWED AS NATIVE | 原生行为不变 |
| Fusion Lead | **PROHIBITED** | **永久禁止** |
| Fusion Sidekick | **PROHIBITED** | 未来可独立研究后放行 |
| Fusion Host-owned Sidekick creation | PRESERVED | 保留（不经过模型工具） |

产品语义：Fusion Lead 的委派必须经 Global Plan、Batch、Fusion Handoff、Host execution authority、Acceptance 与 generation fencing。若 Lead 还能自主调用原生 Subagent，就会形成绕开 Fusion 全局编排合同的第二条委派路径，因此禁止。Fusion Sidekick 本身是 Fusion 专有的单 Agent 指派机制；本轮不开发 Nested Agent Runtime、子任务调度、多层取消、子 Agent 统计、Nested Approval、Nested Workbench 或多 Sidekick 并行编排，也不提供用户开关或 Lead capability override。

### DEC-B3-19.2 两层实施边界

1. **Model capability surface**：Fusion Lead / Fusion Sidekick 的模型请求不得暴露原生 Subagent 委派与驱动能力。当前 DSH 精确 `0.2.2-rc.5` 的入口为模型可见工具 `subagent`、`subagent_fork`、`workflow`（fan-out 子 Agent）与子 Agent 控制族 `send_message`、`list_agents`、`interrupt_agent`、`wait_agent`。这些能力本身是全局工具，必须通过 Agent scope 的 tool restriction 移除；PTC 程序 SDK 由同一 scoped definitions 生成，因此同一移除同时覆盖 `run_code` 内的程序绑定与 SDK 描述。仅 UI 隐藏或 Prompt 指令不构成实施。
2. **Host execution authority**：即使旧上下文、历史工具描述、Scripted Provider 主动调用、PTC 或既有 dispatch 路径仍发出禁止调用，Host execution denial 必须在工具体执行前拒绝，且不产生禁止的业务副作用。授权判断依据真实 Native Session identity、Fusion role binding（durable effective preset）、当前执行资格与实际工具能力身份；不依赖显示名、Agent prompt 自述、Client 角色字符串或工具返回文本。

Fusion Host 自己创建 Sidekick 的底层路径（`ctx.subagents` seam，由 Handoff 事务驱动）不属于模型能力，必须保持可用；不得以全局工具注销、全局禁用原生插件、伪造 Native Agent identity 或对任意内部调用免除授权来实现封禁。普通 Native Session 与真实 Native Subagent / Agent Team 保持原生行为。

### DEC-B3-19.3 与既有合同的关系

- 不改变 ADR-0037 / Mapping A、SQLite Schema v12、Projection Wire v2、Handoff Contract v1、精确 DSH `0.2.2-rc.5`、Statistics FALLBACK_C、FALLBACK_EXPLICIT_FUSION_STOP、P3 Native-style Status Dock 或 Native Resize parity。
- **取代 DEC-B3-05/10 遗留的旧 Interrupt runner 断言**：当前产品不存在常规 Pause 用户控件与常规 Resume 用户控件；Interrupt lane 的验收合同为 Fusion Status Dock 存在、适用状态下独立 Fusion Global Stop 存在、Native Composer 保持、Interrupt Handoff 的真实身份/durable 事件/delivery 行为保持。旧“Pause 按钮存在 / Resume 按钮存在”断言按 DEC-B3-05/10 被取代，历史失败证据保留，不删除 runner，不扩大 `it.fails`。
- **正式撤回**以下研究义务，记为 SUPERSEDED / NOT APPLICABLE，而不是 PASS：Fusion Native Subagent UI Research = WITHDRAWN；Native Subagent Workbench Reuse = NOT REQUIRED；Native Subagent Resize Comparison = NOT REQUIRED；Catalog / Aside Research = CLOSED。历史 timeout 证据保留。普通 Native Subagent 非干扰仍属当前 Runtime 义务。

### DEC-B3-19.4 记录与验证入口

- 实施：`packages/host/src/native-capabilities.ts`（禁止工具协议常量、scope deny list、execution denial）与 `packages/host/src/service.ts`（Agent 创建/重装时安装 model-surface restriction；`executionDenial` 增加 Layer 2 拒绝；Sidekick 由 Host `ctx.subagents` seam 创建，不受影响）。
- 当前验收账本：[M8-B-FR-Closeout Ledger](../reference/m8-b3-fr-closeout-ledger.md)。本 ADR 不自行宣称任何 SA-/CO-S- 行 PASS；角色级封禁与真实 Host 证据以该账本与最终报告为准。
