# M8-B3 — Native Workbench、Handoff、强制整改与最终 UI 集成实施计划

> **最终状态（2026-12-07）：COMPLETED / MAINTAINER ACCEPTED / ARCHIVED。** M8-B3-FR-Closeout = COMPLETED；M8-B = COMPLETED（含已记录限制）；Final M8-B UI Acceptance = ACCEPTED（维护者最终视觉审查）；M8B1-D-F01 / M8B2-D-F01 = CLOSED（按批准替代方案）；本地 Commit 与 `origin/main` Push 已按授权执行。G8 整体未运行，G8-03 = NOT PASSED；M8-C Readiness = READY，M8-C～G 未开始，M9 未授权。

## Goal

M8-B3 的目标是在 **不改变 M1～M8-B2 已验收的业务、安全、执行、持久化与配置权威** 的前提下，完成 M8-B 最后一轮原生 UI 集成与强制整改：

1. 建立符合已接受 A2 右栏布局的 **Sidekick Native-style Workbench**：头部、真实 runtime 状态、历史选择器、原生 Conversation / Tools / Files / Diff 共存、只读 Composer、资源与 Tab 生命周期。
2. 以**可信 Fusion 内部委派事件身份**实现默认折叠的结构化内部委派呈现，不误识别普通用户文本或模型输出，不修改 Native Log、模型上下文或持久化事实。
3. 以类型安全、原生风格的 Chat Node / turnTail 集成呈现七类 Handoff：`delegate`、`complete`、`return_to_batch`、`rework`、`escalate`、`forced`、`interrupt`，保持 durable identity、Phase、Delivery / Acceptance 分离、去重、恢复与历史兼容。
4. 关闭 **M8B1-D-F01 — Native Control Placement**：审查 rc.5 原生 Subagent 控制实现，通过合法原生接缝实现 `[Pause/Resume] [Global Stop] [Native Send]`，其中 Global Stop 与 Native Send 严格相邻，并验证 Pause / Resume / Stop / Native Send / Steering 的真实 Runtime 效果。
5. 关闭 **M8B2-D-F01 — Statistics Information Architecture**：以真实原生统计源码与行为为参考，完成 Fusion overall 默认主要统计、Lead-only / per-role / Native Sidekick 口径、历史 Sidekick 去重、Unknown / Partial、Cache Hit / Non-additive / Actual model 合同，消除不必要重复统计且不干扰 native statistics。
6. 完成真实 Agent Team / TeamBoard 第三方工作台兼容回归、B1/B2 核心安全与业务非回归、最终真实 Host / Chromium / packed 集成、UI-C01～07 与 D-01～11 最终差异证据、Coverage 与完整工程门禁。

本计划只授权实施与验证。它**不授权** maintainer sign-off、归档、commit、push、tag、release、publish 或进入 M8-C+。

## Background

### 已核实的 Entry 事实（不是 B3 执行证据）

以下事实来自本计划建立时的环境观察，只用于锁定起点，不得被改写为 B3 产品或正式验证证据：

- 起始工作树干净，`main` 与 `origin/main` 均为 `4f7f9477e063033cb6eb831df0997572d66b28c2`。
- GitHub Actions run `47635172507` 的 head 与该 SHA 匹配且结果 success。
- 工具链：Node `24.18.0`、pnpm `11.25.0`。
- plain `/bin/ps` 可执行；这**不能**单独证明当前环境就是非嵌套 formal runtime。正式外部验证仍必须按实际进程、宿主与隔离证据判定。
- Coverage Accepted Baseline SHA-256：`38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`。

### B2 历史事实（不是 B3 证据）

- B2 历史正式 sealed run：`9ed0bdee-3e38-40ae-8f78-46786232bc91`。
- 测试：101 files / 941 tests / 940 passed / 1 skipped / 0 failed。
- Incremental：232/232、273/273、66/66、185/185。
- Cumulative：732/732、662/662、155/155、569/569。
- Artifact：SHA-256 `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`，509,888 bytes，120 members。
- 这些结果只证明 B2 closure candidate 的历史状态，**不得**复用为 B3 候选、B3 覆盖率、B3 UI、B3 安全或 B3 最终验收证据。

### 架构与开放义务

- 目标架构仍是 [ADR-0037](../../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) 的 **Mapping A**：原生 Composer 与原生 Model Selector 完整保留；Native Lead Authority 与 Fusion Sidekick Authority 分离。
- 冻结版本：DSH exact `0.2.2-rc.5`、SQLite Schema v12、Projection Wire v2、Handoff Contract v1、Project Version `v0.0.0`。
- **DEC-B3-01**：本轮类型治理范围限定为 Workbench slot / right tab 与 Handoff node 的类型安全集成；禁止新增 cast / type escape，禁止虚假声明；H.2 其他开放事项保持原状，不在本轮顺带扩大关闭范围。
- 强制开放义务：
  - `M8B1-D-F01` = OPEN / MANDATORY M8-B3 REMEDIATION；
  - `M8B2-D-F01` = OPEN / MANDATORY M8-B3 REMEDIATION；
  - Agent Team TeamBoard = NOT RUN / MANDATORY M8-B3 VERIFICATION。
- 三项未关闭前：Final M8-B UI Acceptance = BLOCKED，G8-03 = NOT PASSED。

## Current State

- B1/B2 已经提供原生 Model Selector、Sidekick Model/Effort/Reset、Approval、Recovery、Global Plan 与 Statistics 的阶段性实现及维护者阶段性签收，但最终 UI 验收仍被上述三项义务阻塞。
- Sidekick 当前已有过程可见性与右栏工作台基础，但 UI-C05 的原生 Subagent / Agent Team 对齐、可信内部委派身份、Workbench 生命周期与真实第三方 TeamBoard 回归仍未完成。
- Handoff 当前有 durable record 与既有 Chat 呈现，但 `conversation.chat.node` 的 key 是封闭 `ChatNodeKind` 联合；历史实现中的 `as never` 类型逃逸必须在本轮消除，改用类型安全入口（`conversation.chat.turnTail` 或合法声明合并）。
- Native Control Placement 当前不符合最终产品合同：Global Stop 与 Native Send 非严格相邻，中间存在原生 Model/Effort seat；该问题不得归为 Unavoidable Upstream Limitation。
- Statistics 当前 distinguishable and legal，但信息架构仍非最终设计，存在维护者不接受的不必要重复呈现。
- 本计划建立时尚未执行任何 B3 生产修改、B3 oracle、B3 真实 Host / Chromium / packed 验证或 B3 Coverage。

## Scope

本轮范围包括：

1. Workbench 右栏 slot / tab、头部、状态、历史、只读 Composer、原生 Conversation / Tools / Files / Diff 共存、resize / persistence、Resource / Tab 生命周期与类型安全。
2. 内部委派事件的可信身份识别、结构化默认折叠呈现、fallback、零副作用与历史兼容。
3. 七类 Handoff 原生风格卡片、类型安全 Chat Node / turnTail 集成、durable record 对照、恢复与去重。
4. M8B1-D-F01 的合法原生接缝整改与真实控制效果验证。
5. M8B2-D-F01 的统计信息架构整改与真实数据 / 视觉验证。
6. 真实 Agent Team / TeamBoard 第三方工作台兼容回归。
7. B1/B2 核心安全与业务非回归、F-01～16 集成矩阵、最终 packed Host / Chromium 验证、视觉矩阵、Coverage 与完整工程门禁、证据与文档收口。

## Non-goals

- 不恢复或新建 Composer Fork / Model Selector Fork；不注册虚拟 Fusion Provider / Model。
- 不修改上游 DSH、用户安装树或私有 registry；不使用 deep import 绕过公开 API。
- 不使用 Monkey Patch、DOM injection、CSS 隐藏、全局遮蔽、布局复制或权威复制来伪装原生集成。
- 不改变 Native Lead Authority、Sidekick authority、GD-B、两阶段 durable initialization、Deployment Defaults、Handoff Contract、SQLite Schema、Projection Wire 或业务安全语义。
- 不新增模型请求、摘要请求、付费 provider 请求或任何隐藏后台激活。
- 不把普通字符串前缀、普通用户文本、模型输出样式或启发式文本匹配当作可信内部委派身份。
- 不写 native Todo store、不伪造 native Session / PendingApproval / File Change Summary / TeamBoard 身份。
- 不关闭 H.2 其他开放事项；不做 M8-C+ 性能、覆盖率制度或发布工作。
- 不自行宣布维护者签收、归档 active plan、commit、push、tag、release、publish 或进入 M8-C+。

## Design

### 总体原则

1. **Native-first**：每个 UI 能力按 P1 Native Reuse → P2 Native Extension → P3 Native Visual Replication → P4 Custom UI 的顺序评估，并分别记录源码存在、公开导出、可直接复用三个维度。P3/P4 必须附精确 rc.5 源码理由。
2. **Host / SQLite 唯一业务权威**：Client 只读权威投影并发送 trusted command；UI 状态、点击、禁用态或局部缓存永远不是安全边界。
3. **类型安全是产品合同的一部分**：Workbench slot / right tab 与 Handoff node 不保留 `as never`、无证据 declaration merging、cast 或虚假类型声明。若公开接缝无法合法表达，停止该路径并记录证据，不用独立绕行实现冒充合规。
4. **普通 Session 与非 Fusion 模式零干扰**：Fusion 的贡献只在合法 Fusion Session 与已初始化域内出现；普通 Session、Standard / PTC / Minimal、第三方 contribution、native statistics、native composer、native pending interactions 与卸载恢复不得退化。
5. **真实验证优先**：最终以真实 packed plugin、真实 `dsh plugin add`、隔离 HOME / DB / Workspace / CDP、真实 Chromium 与 scripted provider 验证；零真实付费请求。jsdom / unit / oracle 只是前置层，不替代真实证据。

### DEC-B3-01 类型治理边界

- 仅处理 Workbench slot / right tab 与 Handoff node 集成所需的类型安全。
- 禁止以 `as never`、无证据 `as unknown as`、全局 ambient 谎言或伪造上游类型完成集成。
- 若 `conversation.chat.turnTail`、keyed slot、公开 typed contribution 或合法 declaration merging 可支持，则选择最小类型安全入口。
- 若 rc.5 不存在合法入口，记录精确源码证据并停止该路径；不得用 DOM/CSS/Monkey Patch 或私有 deep import 绕行。
- H.2 其他类型治理、Python coverage、EXPLAIN QUERY PLAN、跨平台、数据保留、Mutation testing 等事项不因本轮被宣称关闭。

### 七类 Handoff 呈现边界

七类为：`delegate`、`complete`、`return_to_batch`、`rework`、`escalate`、`forced`、`interrupt`。rc.5 不存在 “File Change Summary” 卡片；该事实可记录为 `Unavoidable Upstream Limitation`，但七类 Handoff 仍必须参考真实 native Action Card / turnTail / chat node 的视觉结构，保持真实 durable record、独立身份、Phase、Delivery / Acceptance 分离与恢复一致。

## Acceptance Matrix

> 本表冻结验收含义。实际阶段状态与证据见 [阶段验证与阻断交接](#阶段验证与阻断交接)；未完整覆盖的行不能升级为 PASS。

| 编号 | 验收意义（冻结） | 需求 / 合同映射 | Verdict | Evidence | Test / Oracle | Contract | Limitations | Exit blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B3E-01 | 正式基线、CI、Entry Gate 与完整实施计划 | AC-18；UI-C01；UI-16；G8 | PARTIAL — Entry facts observed；execution NOT RUN | 本文件 Background；HEAD/run/toolchain 事实 | Entry audit；正式执行时复核 | 基线与计划必须先锁定 | `/bin/ps` 不证明非嵌套 formal runtime | 是，直至正式 entry gate 完成 |
| B3E-02 | Native Subagent / Agent Team 精确源码及能力参考 | UI-C01；UI-C05；UI-16；AC-18 | NOT RUN | — | rc.5 source characterization | 能力维度分为源码存在 / 导出 / 可直接复用 | 不得把源码存在写成可复用 | 是 |
| B3E-03 | A2 右栏布局与原生 Resize / persistence | UI-C05；UI-01；UI-02；UI-09；UI-23；AC-15 | NOT RUN | — | layout oracle + browser matrix | 保持已接受 A2，不重建 Layout Manager | 真实 persistence seam 待证 | 是 |
| B3E-04 | Native-style Workbench Header | UI-C05；UI-01；UI-10；AC-15 | NOT RUN | — | native reference comparison | 对齐原生 Subagent 面板头部 | 无 native 可复用组件时须记录 P3 理由 | 是 |
| B3E-05 | 真实 Runtime 状态与历史状态区分 | UI-C05；UI-22；UI-28；AC-15；S-07 | NOT RUN | — | state transition oracle | 当前 runtime、历史回看、离线 / archived 不得混同 | 浏览历史不得激活 Sidekick | 是 |
| B3E-06 | Native History Selector 与 Return to Current | UI-C05；UI-06；UI-22；AC-15 | NOT RUN | — | selector interaction oracle | 历史选择、返回当前、身份绑定真实 | 无合法 seam 时停止而非伪造 | 是 |
| B3E-07 | Native Conversation / Tools / Files / Diff 保持 | UI-C05；UI-01；UI-12；UI-16；AC-15；S-07 | NOT RUN | — | coexistence matrix | 原生面板能力与 Files / Diff 不丢失 | Fusion 不得替代原生 renderer | 是 |
| B3E-08 | Sidekick 只读 Composer 与 Host 执行拒绝 | UI-C05；UI-12；AC-15；S-07 | NOT RUN | — | negative write oracle | UI 只读 + Host fail-closed 双层合同 | UI 禁用不是安全边界 | 是 |
| B3E-09 | Resource / Tab 生命周期与类型安全 | UI-C05；UI-01；UI-02；UI-23；AC-12；S-07；DEC-B3-01 | NOT RUN | — | lifecycle leak / dispose oracle | slot、tab、store、subscription 可释放且类型安全 | 不得扩大 H.2 类型治理范围 | 是 |
| B3E-10 | Files 共存、多 Lead、普通 Session 非干扰 | UI-C05；UI-01；UI-09；AC-12；S-01；S-07 | NOT RUN | — | multi-session negative matrix | Fusion 工作区不干扰普通 Session / 多 Lead | 需要真实多域证据 | 是 |
| B3E-11 | 可信内部委派事件身份 | UI-C05；UI-08；UI-16；AC-15；S-07；S-10 | BLOCKED | 阶段交接 B3-B | exact rc.5 source audit；正负 oracle 未运行 | 只接受可举证的原生事件身份 | 原生候选展示接口未暴露消息 ID；字符串相似不是身份 | 是 |
| B3E-12 | 默认折叠结构化呈现 | UI-C05；UI-08；UI-13；AC-15 | BLOCKED | 阶段交接 B3-B | exact rc.5 source audit；visual oracle 未运行 | 默认折叠、可展开、无额外摘要 | 行前 slot 不能替换气泡；不得隐藏错误状态 | 是 |
| B3E-13 | Delegate / Continue / Resume / Rework 合同 | UI-C05；UI-08；UI-18；AC-01；AC-05；AC-08；AC-14；AC-17；AC-24；S-04 | NOT RUN | — | handoff workflow matrix | 委派 / 续接 / 恢复 / 返工身份与业务语义不混淆 | 只呈现真实合同字段 | 是 |
| B3E-14 | 普通用户文本与模型输出不误识别 | UI-C05；UI-08；S-07 | NOT RUN | — | adversarial text negative oracle | 伪造前缀 / 类似 JSON / 模型自述不得触发结构化身份 | 负例必须真实进入 conversation | 是 |
| B3E-15 | Legacy / malformed / unknown fallback | UI-C05；UI-08；S-04 | NOT RUN | — | fixture + live fallback oracle | 无法证明身份时保留原生呈现 | 不得丢弃或改写历史消息 | 是 |
| B3E-16 | Native Log、模型上下文及零副作用 | UI-C05；UI-28；AC-06；S-07 | NOT RUN | — | request / mutation counting oracle | 不删改 Native Log 或模型上下文；读取展开零请求零 mutation | 结构化呈现不是事实来源 | 是 |
| B3E-17 | 七类 Handoff 原生风格卡片 | UI-C06；UI-08；UI-18；AC-05；AC-08；AC-13；AC-14；AC-17；AC-24 | NOT RUN | — | seven-kind visual oracle | 七类均独立、真实、原生风格 | 无 File Change Summary 是上游限制，不免除验收 | 是 |
| B3E-18 | 真实 Native Action Card 参考 | UI-C01；UI-C06；UI-16；UI-18 | NOT RUN | — | rc.5 exact source reference audit | 视觉依据必须来自真实源码与截图 | 不得凭空设计 | 是 |
| B3E-19 | 类型安全 Chat Node / turnTail 集成 | UI-C06；UI-16；AC-18；DEC-B3-01 | PASS | `evidence/m8-b3/b3c-e2e-web-dual/` | client typecheck、packed types、真实 keyed node 渲染 | 无 `as never`、无虚假声明、无 deep import | 限本行类型与注册，不覆盖七类真实样本 | 否 |
| B3E-20 | Durable identity、Phase 与合法事件顺序 | UI-C06；UI-08；AC-05；S-04 | NOT RUN | — | lifecycle / ordering oracle | durable identity、phase、event ordering 一致 | UI 不补造缺失 phase | 是 |
| B3E-21 | Delivery 与 Acceptance 分离 | UI-C06；UI-08；S-04 | NOT RUN | — | state machine oracle | delivery、acceptance、business effect 不混同 | 模型文本不构成 acceptance | 是 |
| B3E-22 | Duplicate / stale / malformed / cross-domain | UI-C06；UI-08；S-01；S-04 | NOT RUN | — | negative command / projection oracle | 重复、过期、畸形、跨域全部 fail-closed | Host 拒绝必须有真实 evidence | 是 |
| B3E-23 | Reload / restart reconciliation 与历史兼容 | UI-C06；UI-28；S-04；S-06 | NOT RUN | — | reload / restart / legacy matrix | 重启重载后与 durable record 对齐 | 历史未知格式不可升级伪造 | 是 |
| B3E-24 | 七类实际截图与 durable record 对照 | UI-C06；UI-C07；UI-08；UI-18；AC-18 | NOT RUN | — | screenshot + durable diff oracle | 每类截图可与 durable record 对账 | 截图不能替代状态核验 | 是 |
| B3E-25 | 原生 Subagent 控制装配真实参考 | UI-C01；UI-C04；UI-16；AC-18 | NOT RUN | — | rc.5 source characterization | 先审查原生 Subagent 控制实现 | 未审查前不得实施 | 是 |
| B3E-26 | Global Stop 与 Native Send 严格相邻 | UI-C04；UI-04；UI-05；UI-24；M8B1-D-F01 | BLOCKED | 阶段交接 B3-D | exact rc.5 source audit；整改后几何 oracle 未运行 | 最终目标 `[Pause/Resume] [Global Stop] [Native Send]` 严格相邻 | 原生独立 Stop 与提交之间无公开接缝；不得归为上游不可避免限制 | 是 |
| B3E-27 | Pause / Resume 紧凑原生组合 | UI-C04；UI-05；UI-10；M8B1-D-F01 | NOT RUN | — | native composition oracle | Pause / Resume 紧凑且遵循原生 IconButton / Tooltip / token | 不得降低既有控制合同 | 是 |
| B3E-28 | 原生 Editor / Draft / Attachment / SubmitMachine | UI-C04；UI-11；UI-24；AC-18 | NOT RUN | — | composer state oracle | 原生编辑、草稿、附件、提交状态机不被接管或破坏 | 禁止 Composer Fork | 是 |
| B3E-29 | Pause / Resume / Stop 实际 Runtime 效果 | UI-C04；UI-31；AC-07；AC-22；S-02；S-08 | NOT RUN | — | real runtime effect oracle | 控制点击产生真实 Host 效果与收敛 | 视觉出现不等于 runtime effect | 是 |
| B3E-30 | Native Send / Steering / Pending interactions | UI-C04；UI-24；UI-28；UI-31；AC-07；AC-13；S-02；S-08 | NOT RUN | — | interaction coexistence oracle | Native Send、Steering、native pending interactions 保持 | 不得吞掉 Escape / Enter / click | 是 |
| B3E-31 | 多域隔离与普通 Session 非干扰 | UI-C04；UI-11；S-01；S-07；S-09 | NOT RUN | — | multi-domain negative matrix | 控制贡献按域隔离，普通 Session 零变化 | 需包含第三方 contribution | 是 |
| B3E-32 | M8B1-D-F01 整改前后真实证据 | UI-C04；UI-C07；UI-04；UI-05；UI-24；AC-18；M8B1-D-F01 | NOT RUN | — | before / after screenshot + measurement + runtime evidence | 关闭 Finding 必须有真实前后对照 | 维护者最终视觉签收仍独立 | 是 |
| B3E-33 | 原生 Subagent / Agent Team 统计源码与真实行为 | UI-C01；UI-C03；UI-07；UI-16；AC-18 | NOT RUN | — | exact source + live behavior audit | 统计参考必须来自真实源码 / 行为 | 不得按猜测建模 | 是 |
| B3E-34 | Fusion Overall 默认主要统计 | UI-C03；UI-07；AC-12 | NOT RUN | — | default presentation oracle | Fusion overall 是默认主要聚合入口 | 不得篡改 native 单 Session 语义 | 是 |
| B3E-35 | Lead-only / per-role / Native Sidekick 口径 | UI-C03；UI-07；UI-29；AC-12 | NOT RUN | — | scoped data oracle | 口径明确、可区分、不互相冒充 | Native Sidekick 口径按真实能力决定 | 是 |
| B3E-36 | 消除不必要重复统计信息 | UI-C03；UI-07；M8B2-D-F01 | NOT RUN | — | duplicate information matrix | 消除维护者不接受的重复呈现 | 合法必要区分可保留 | 是 |
| B3E-37 | 全部历史 Sidekick、去重、Unknown/Partial | UI-C03；UI-07；AC-12 | NOT RUN | — | historical aggregate oracle | 全部历史 Sidekick、去重、Unknown / Partial 明确 | 不以 0 冒充 unknown | 是 |
| B3E-38 | Cache Hit / Non-additive / Actual model 合同 | UI-C03；UI-07；UI-29；AC-12；S-07 | NOT RUN | — | metric matrix oracle | cache hit 按同 scope 原始计数；不可相加指标不强行相加；模型按真实请求证据 | 不虚构成本 | 是 |
| B3E-39 | Native statistics 非干扰与卸载恢复 | UI-C03；UI-07；UI-16；S-07；S-09 | NOT RUN | — | native / uninstall regression | native activity / usage 语义、第三方与卸载恢复保持 | 不得全局覆盖 native pill | 是 |
| B3E-40 | M8B2-D-F01 整改前后实际数据及视觉证据 | UI-C03；UI-C07；UI-07；AC-18；M8B2-D-F01 | NOT RUN | — | before / after data + screenshots | 关闭 Finding 必须有真实数据和视觉证据 | 维护者最终视觉签收仍独立 | 是 |
| B3E-41 | 原生 Agent Team 实际 TeamBoard 功能 | UI-C04；UI-09；AC-12；AC-18；DEC-B1-03 | PASS | 阶段交接 TeamBoard 实测 | 原生工具、持久任务状态、真实 Chromium | 真实启用、打开、核心功能、停用 / 取消路径 | 限真实普通 Session；共存见 B3E-42 | 否 |
| B3E-42 | Agent Team 工作台、第三方贡献及 Fusion 兼容 | UI-C04；UI-C05；UI-01；UI-09；UI-16；S-07；S-09 | PARTIAL | 阶段交接 TeamBoard 实测 | ordinary Session / remove / reinstall oracle | Agent Team、第三方贡献、Fusion 工作台互不破坏 | 尚未证实活动 Fusion Workbench 和 TeamBoard 同时显示 | 是 |
| B3E-43 | B1/B2 全部适用核心安全及业务非回归 | AC-01～24 适用项；S-01～10；UI-01～31 适用项；UI-C02～05 | NOT RUN | — | F-01～16 + targeted regression | 已验收业务、安全、执行权威不退化 | 不适用的项必须说明原因 | 是 |
| B3E-44 | 最终真实 Host / Chromium / Packed 集成 | AC-18；UI-C01～07；UI-01～31 适用项；S-07 | NOT RUN | — | genuine packed E3 | 同一最终候选完整验证 | 零真实付费请求 | 是 |
| B3E-45 | UI-C01～07、D-01～11 最终差异及视觉证据 | UI-C01～07；UI-01～31 适用项；AC-18；G8-03 | NOT RUN | — | final visual matrix | 每个差异分类并有证据 | 维护者视觉签收不由实施者替代 | 是 |
| B3E-46 | Incremental / Cumulative exact 100% ×4 | M8 coverage quality；AC-18 | NOT RUN | — | coverage changed-code oracle | 两个 base 均 statements / branches / functions / lines 精确 100% | 不得编辑 scope / baseline / bootstrap | 是 |
| B3E-47 | Historical Regression、Formal Coverage、完整工程门禁 | M8 coverage quality；AC-18 | NOT RUN | — | formal sealed run + gates | 0 regressions / 0 unverified / 0 anomalies；四门 PASS；verify:all 等全 PASS | 环境阻塞不得写成 PASS | 是 |
| B3E-48 | 文档、证据、资源清理、最终视觉审查交付 | AC-18；UI-C07；UI-01～31 适用项；G8 | NOT RUN | — | documentation / evidence / cleanup audit | 文档同步、证据路径文本、CleanupOutcome、最终审查包完整 | 不归档、不签收 | 是 |

## Work Packages

### BA — Entry、Native Reference 与 Sidekick Workbench Foundation（BA-01～07）

**Entry criteria**：本计划已入库；起始工作树干净且 HEAD 为 `4f7f9477e063033cb6eb831df0997572d66b28c2`；维护者授权 M8-B3 实施；无任何 B3 生产修改。

1. **BA-01 Entry Gate lock**：复核 baseline、CI run、Node / pnpm、Accepted Baseline SHA、runtime nesting 证据；建立 `.work/m8-b3/entry-gate.md` 与 evidence run identity。普通 `/bin/ps` 可执行只记录为事实，不升级成非嵌套证明。
2. **BA-02 Native source characterization**：定位并阅读 rc.5 原生 Subagent、Agent Team、right sidebar、panel tabs、history selector、readonly composer、status/statistics 相关精确源码；逐项记录源码存在 / 公开导出 / 可直接复用。
3. **BA-03 Exact seam oracle**：为 `sidebar.right.pane.tab` 或实际公开 right-tab seam 写 characterization 与 failing oracle；先证明 keyed slot、availability、ordering、dispose、persistence、第三方共存能力，再实施。
4. **BA-04 Header / status / history implementation**：最小实现 Native-style Workbench Header、真实 runtime 状态、历史状态区分、Native History Selector 与 Return to Current；无合法 seam 时停止该路径。
5. **BA-05 Layout and native panel coexistence**：保持 A2 右栏布局；验证原生 Resize / persistence、Conversation / Tools / Files / Diff 保持、Files 与 Sidekick 共存、多 Lead 与普通 Session 非干扰。
6. **BA-06 Readonly composer and lifecycle**：实现 / 验证 Sidekick 只读 Composer、Host 执行拒绝、Resource / Tab 生命周期、store/subscription dispose 与 DEC-B3-01 类型安全。
7. **BA-07 BA internal gate**：汇总 B3E-01～10 的 verdict/evidence/test/contract/limitations/exit blocker；未全部 PASS 或有 unverified legal seam 时不得进入依赖其 UI shell 的后续实现。

**Exit criteria**：B3E-01～10 全部有真实 verdict 与证据；Workbench shell 不破坏普通 Session / 多 Lead / Files / Diff；无类型逃逸；资源和浏览器清理完成；若任何必需 seam 被证明不存在，路径停止并升级而不是绕行。

### BB — Trusted Internal Delegation Presentation（BB-01～04）

**Entry criteria**：BA gate 通过；Workbench 可真实渲染 Sidekick conversation；已掌握 native event / projection identity 来源。

1. **BB-01 Identity characterization**：追踪内部委派消息从 Host / native event / projection 到 Client renderer 的身份链；定义可举证 identity、不可信字段与 legacy 边界。
2. **BB-02 Failing oracle**：先写正负 oracle：真实 Delegate / Continue / Resume / Rework 可识别；普通用户文本、模型自述、类似前缀、malformed、unknown、legacy 不误识别。
3. **BB-03 Minimal implementation**：只在可信 identity 上默认折叠结构化呈现；展开只读；不改 Native Log、模型上下文、SQLite 或 native renderer；无法证明身份时保留原生呈现。
4. **BB-04 BB internal gate**：真实 Host / Chromium 验证零额外模型请求、零 mutation、零新 Session / Activation / Handoff，且负例全部保持原生呈现。

**Exit criteria**：B3E-11～16 全部 PASS 或明确 BLOCKED BY UPSTREAM（附精确证据）；普通文本负例与零副作用为硬门禁；不满足时不得进入最终视觉验收。

### BC — Seven-kind Handoff Native Cards（BC-01～06）

**Entry criteria**：BA gate 通过；现有 handoff durable record / projection / UI 注册点已完成 characterization；DEC-B3-01 类型边界明确。

1. **BC-01 Native reference**：复核 rc.5 通用 Action Card、`conversation.chat.turnTail`、`conversation.chat.node`、封闭 `ChatNodeKind`、主题 / 图标 / 折叠 / 状态 / 交互源码；记录 “File Change Summary 不存在” 的上游限制。
2. **BC-02 Type-safe seam oracle**：先证明合法类型安全入口；禁止 `as never` 与虚假 declaration。若 seam 不能表达七类独立 Handoff，停止该路径并记录。
3. **BC-03 Contract preservation**：实现 durable identity、Phase、合法事件顺序、Delivery / Acceptance 分离、duplicate / stale / malformed / cross-domain fail-closed 呈现；不新增业务 effect、不重放、不新增模型请求。
4. **BC-04 Recovery and reconciliation**：验证 reload / restart reconciliation、legacy / unknown fallback、历史兼容、重复渲染防护、跨域隔离。
5. **BC-05 Visual implementation**：按真实 native Action Card / turnTail 参考实现七类原生风格卡片，保持独立 Chat Node 或合法 turnTail entry；不伪装文件变更事件。
6. **BC-06 BC internal gate**：七类逐一真实截图并与 durable record 对照；核对无重复渲染、无类型逃逸、无业务副作用。

**Exit criteria**：B3E-17～24 全部 PASS；七类截图、durable record、phase / delivery / acceptance、reload / restart 与 negative matrix 完整；任一类型缺失都阻塞最终 UI。

### BD — M8B1-D-F01 Native Control Placement Remediation（BD-01～06）

**Entry criteria**：BA/BC 不阻塞 Composer 区域工作；已冻结当前 before evidence；维护者 DEC-B1-01 与 UI-C04 / UI-04 / UI-05 / UI-24 原文复核完成。

1. **BD-01 Native control characterization**：审查 rc.5 原生 Subagent 控制实现、Composer 控制装配、IconButton / Tooltip / Editor / Draft / Attachment / SubmitMachine / pending interactions 的精确源码与能力维度。
2. **BD-02 Exact legal seam decision**：证明可实现严格相邻的公开 seam；禁止 Composer Fork、上游修改、Monkey Patch、DOM/CSS 绕过、私有 deep import、布局或权威复制。若不存在合法 seam，停止该路径并升级，不做独立绕行实现。
3. **BD-03 Minimal implementation**：通过合法原生接缝完成 `[Pause/Resume] [Global Stop] [Native Send]`，Global Stop 与 Native Send 严格相邻，Pause / Resume 紧凑原生组合；不接管原生 Editor / Draft / Attachment / SubmitMachine。
4. **BD-04 Runtime effect matrix**：真实验证 Pause / Resume / Stop 的 Runtime 效果、Native Send / Steering / Pending interactions、keyboard / focus / disabled / pending / tooltip、长文本与窄窗。
5. **BD-05 Isolation regression**：多域隔离、普通 Session、Standard / PTC / Minimal、第三方 contribution、卸载恢复、GD-B 与 Native Lead Authority 非回归。
6. **BD-06 Finding closure evidence**：采集整改前后真实截图、几何测量、trusted click、Host receipt / runtime effect / durable record；更新 Finding 状态建议但不自行宣称维护者视觉签收。

**Exit criteria**：B3E-25～32 全部 PASS；M8B1-D-F01 具备关闭所需的完整真实证据；若合法 seam 不存在，BD 停止为 BLOCKED，不得以违规路线继续。

### BE — M8B2-D-F01 Statistics Information Architecture Remediation（BE-01～06）

**Entry criteria**：B2 statistics 当前实现与 Finding 原文复核完成；native statistics source characterization 可与 BA-02 共享但必须单独满足统计口径要求。

1. **BE-01 Native statistics source and behavior**：复核原生 Subagent / Agent Team / ActivityPill / UsagePill / composer dock 统计源码与真实行为，记录字段、scope、分母、cache hit、non-additive 指标、unknown / missing 的表达。
2. **BE-02 Target information architecture**：设计 Fusion overall 默认主要统计与 Lead-only / per-role / Native Sidekick 口径，消除不必要重复，同时保留必要区分；不得篡改 native 单 Session 语义。
3. **BE-03 Aggregation correctness**：实现 / 修正全部历史 Sidekick、去重、Unknown / Partial、in-flight fence、generation / binding / epoch、Host restart 不重复计数。
4. **BE-04 Metric contract**：验证 Cache Hit / Non-additive / Actual model：cache hit 使用匹配 scope 原始计数；不可相加指标不强行相加；历史请求模型按真实 request evidence，不用当前配置改写。
5. **BE-05 Native non-interference**：验证 native statistics 非干扰、第三方 contribution、普通 Session、卸载恢复；无额外模型 / 工具请求，不激活历史 Sidekick。
6. **BE-06 Finding closure evidence**：采集整改前后实际数据、截图、native / Fusion 交叉对照、dialog 与 pill 细节、host restart / reload 证据；更新 Finding 状态建议但不自行宣称维护者视觉签收。

**Exit criteria**：B3E-33～40 全部 PASS；M8B2-D-F01 具备关闭所需的真实数据与视觉证据；native statistics、普通 Session 与卸载恢复无退化。

### BF — Real Agent Team / TeamBoard Compatibility（BF-01～04）

**Entry criteria**：原生 Agent Team contribution 的源码与安装 / 启用方式完成 characterization；测试环境可使用真实第三方 contribution；不伪造 TeamBoard。

1. **BF-01 Agent Team source audit**：审查 Agent Team switch、confirmation、cancel、TeamBoard 创建、panel contribution、runtime behavior 与卸载恢复。
2. **BF-02 Real TeamBoard scenario**：在真实 Host / Chromium 中执行启用确认、取消、打开 / 关闭 TeamBoard、核心功能 smoke、停用与恢复。
3. **BF-03 Fusion coexistence**：验证 Agent Team 工作台、第三方贡献与 Fusion Workbench / Handoff / controls / statistics 共存；普通 Session 与 Fusion Session 分别取证。
4. **BF-04 BF internal gate**：确认无全局遮蔽、无贡献丢失、无错误 ownership、卸载后恢复；将 TeamBoard 从 NOT RUN 变为有证据状态，或如实 BLOCKED。

**Exit criteria**：B3E-41～42 全部 PASS 或明确 BLOCKED；任何 TeamBoard 失败不得用菜单行证据替代；第三方兼容证据进入最终矩阵。

### BV — Integrated Regression、Formal Verification 与 Final UI Delivery（BV-01～04）

**Entry criteria**：BA～BF 各自内部 gate 已通过或明确阻塞；所有生产修改完成；不再有计划内实现编辑。

1. **BV-01 F-01～16 integration matrix**：执行普通 / new fusion / direct Lead / active Sidekick / multi-batch / handoff / approval / recovery / global plan / control / steering / stats / real Agent Team / multi-domain / connection / workbench lifecycle 全矩阵；同时跑 B1/B2 全部适用核心安全与业务非回归。
2. **BV-02 Final real packed verification**：真实 `pnpm pack`、真实 `dsh plugin add`、隔离 HOME / DB / Workspace / CDP、scripted provider、真实 Chromium；零真实付费请求；同一最终 artifact 完成关键场景、截图、七项内容指纹与资源清理。
3. **BV-03 Coverage and engineering gates**：以 Incremental base `4f7f9477e063033cb6eb831df0997572d66b28c2` 与 Cumulative base `01ebeae7924aa33a8c16e87595fe7bbb72c41403` 验证 exact 100% ×4；执行 formal sealed run、Historical Regression、Formal Coverage 四门与完整工程门禁。
4. **BV-04 Documentation / evidence / cleanup / final review package**：同步所有 canonical docs、验收矩阵、visual diff matrix、evidence index、截图索引、cleanup outcome；如需非嵌套 formal runtime 且只剩 sandbox blocker，交付 `.work/m8-b3/formal/HANDOFF.md` 与 `.work/m8-b3/formal/FORMAL_VERIFY.sh`。

**Exit criteria**：B3E-43～48 全部 PASS；所有 acceptance matrix 行有最终 verdict/evidence/test/contract/limitations/exit blocker；无 unverified、无历史回归、无资源泄漏；只报告 `READY FOR MAINTAINER REVIEW`，不宣称维护者签收。

## F-01～16 集成矩阵

| 编号 | 场景 | 核心断言 | 最低证据 | 初始状态 |
| --- | --- | --- | --- | --- |
| F-01 | ordinary | 普通 Session 无 Fusion 行 / 卡 / 控制 / 统计副作用；native composer、model、stats、files、diff、third-party contribution 保持 | 真实 Chromium + native/durable capture + 截图 | NOT RUN |
| F-02 | new fusion | blank Hero 不提前初始化；首个合法 inbox claimed 后两阶段 durable initialization；GD-B 保持 | real Host + SQLite + UI | NOT RUN |
| F-03 | direct Lead | Lead 直接任务不创建 Sidekick；Lead native authority / composer / send 保持；无多余 handoff | scripted provider request capture | NOT RUN |
| F-04 | active Sidekick | active Sidekick workbench 显示真实 runtime，而非历史；只读 composer；状态 / stats / conversation 正确 | real Chromium + projection + runtime evidence | NOT RUN |
| F-05 | multi-batch | 多 batch、多 task、多 continuation 的 identity、history selector、workbench 状态与 handoff 卡片不混淆 | E2/E3 + durable records | NOT RUN |
| F-06 | handoff | 七类 handoff、合法顺序、delivery / acceptance、重复 / stale / malformed / cross-domain、reload / restart | seven-kind matrix + negative oracle | NOT RUN |
| F-07 | approval | B2 approval 安全、deny-only、stale/replay、multi approval、native pending interactions 非回归 | trusted click + Host refusal + effects | NOT RUN |
| F-08 | recovery | recovery case、stale observation、re-observe、legal confirmation、Host restart 不升级冻结观察 | real browser + durable evidence | NOT RUN |
| F-09 | global plan | plan fold / accepted effective total / revision / native todo coexistence / read-only 非回归 | real browser + zero-request capture | NOT RUN |
| F-10 | control | Pause / Resume / Global Stop 位置与真实 runtime effect；active execution stop 收敛 | before/after visual + trusted click + Host receipt | NOT RUN |
| F-11 | steering | Native Send / Steering / correction / replacement / abandoned batch 非回归 | M6/M7 targeted real scenarios | NOT RUN |
| F-12 | stats | fusion overall、lead-only、per-role、historical sidekick、unknown/partial、cache/non-additive/model fidelity、native coexistence | real data + screenshots + restart/reload | NOT RUN |
| F-13 | real Agent Team | 真实 Agent Team 启用 / 取消 / TeamBoard / 停用 / 卸载恢复，与 Fusion 共存 | real third-party workbench evidence | NOT RUN |
| F-14 | multi-domain | 双 Lead、双 Fusion domain、相同 workspace/batch/call id 不串域；无 cross-domain query / render / decision | S-01 negative matrix | NOT RUN |
| F-15 | connection | offline / reconnect / restart / archived / stale projection 下 UI 与 Host fail-closed；零误写 | TCP interruption + restart matrix | NOT RUN |
| F-16 | workbench lifecycle | tab open/close/reopen、resource dispose、history browsing、return current、reload/restart、plugin unload 后恢复 | lifecycle trace + leak/dispose oracle | NOT RUN |

## Implementation

实施顺序固定为 BA → BB → BC → BD → BE → BF → BV。若某路径被证明 blocked，停止该 blocked path 并升级；不得把“独立的另一套实现”当作等价合法路线继续。

每个工作包必须遵循：

```text
Characterization
→ exact seam
→ failing oracle
→ minimal implementation
→ targeted regression
→ real verification
→ internal gate
```

具体要求：

1. **Characterization**：引用精确 rc.5 源码位置、公开导出情况、可直接复用性、许可证义务与当前 Fusion implementation。
2. **Exact seam**：只使用公开 slot / factory / renderer / props / typed contribution / legal declaration merging；先证明 seam 能力，再写实现。
3. **Failing oracle**：先写会失败的业务 oracle；oracle 必须检查 Host receipt、durable record、runtime effect、projection 与 UI，而不是只检查 DOM 存在。
4. **Minimal implementation**：只改实现目标所需最小文件；不做无关重构，不降低 UI-C04 / UI-04 / UI-05 / UI-24，不修改已冻结合同。
5. **Targeted regression**：新增测试必须覆盖正负例，同时跑受影响邻近测试；不得删除或放宽既有 oracle。
6. **Real verification**：真实 packed plugin + real Host + Chromium + scripted provider；零真实付费请求。
7. **Internal gate**：每个 gate 更新 acceptance matrix 的真实 verdict / evidence / limitations / exit blocker；未通过不得进入下游验收。

## Validation

### 真实 packed 验证合同

最终真实验证必须使用同一 source candidate 与同一 candidate artifact；所有最终真实场景、覆盖率身份、截图与正式门禁必须能对账到同一 SHA-256 / bytes / members 和同一组七项内容指纹，并记录：

- artifact SHA-256、bytes、members；
- 七项内容指纹（product source、engineering source、coverage source、test harness、scope manifest、coverage configuration、lockfile）；
- runId、baseline/candidate、DSH exact version、Node / pnpm、命令、scenario、oracle、result、failure classification；
- raw / native / durable capture、provider requests、screenshots、evidence paths as text、CleanupOutcome；
- Host / Browser / TCP proxy / CDP / profile / workspace / DB 的 ownership 与释放结果。

验证形态必须是真实链路：

```text
pnpm pack
→ isolated temporary HOME / DSH_HOME / SQLite DB / Workspace / Chrome profile / CDP port
→ real dsh plugin add <packed artifact>
→ real Host startup
→ real Chromium interaction
→ scripted provider
→ zero real paid requests
→ artifact/runtime/durable/visual cross-check
→ explicit CleanupOutcome
```

禁止用 unpacked dev server、DOM mock、截图-only、手工描述或历史 B2 artifact 冒充最终 B3 packed evidence。

### Coverage 与 formal gates

- Incremental changed-code base：`4f7f9477e063033cb6eb831df0997572d66b28c2`。
- Cumulative changed-code base：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`。
- 两个 base 均必须达到 exact 100% ×4：statements / branches / functions / lines。
- 不得编辑 coverage scope、Accepted Baseline、candidate baseline 或 Bootstrap Exception 来制造通过。
- Historical Regression 必须为 regressions=0、unverified=0、anomalies=0。
- Formal Coverage 四门：Test Execution Gate、Suite Completeness、Evidence Integrity、Formal Baseline Eligibility 全部 PASS。
- 必须执行并记录：
  - `pnpm verify:all`
  - `pnpm compat:check`
  - `pnpm coverage:scope`
  - `pnpm coverage:check --json`
  - formal sealed coverage run 及其 runId / 七项内容指纹
  - `pnpm docs:check`
  - `git diff --check`

### 环境阻塞交接

只有在以下前提全部满足时才允许环境交接：

1. 所有 real product checks 已完成且通过；
2. 唯一剩余阻塞是当前环境无法进行非嵌套 formal runtime verification；
3. 阻塞证据包含 exact command、stderr/stdout、进程 / sandbox 证据与已尝试 workaround；
4. 交付：
   - `.work/m8-b3/formal/HANDOFF.md`
   - `.work/m8-b3/formal/FORMAL_VERIFY.sh`

否则不得把环境诊断写成 formal PASS，也不得绕过真实产品检查直接交接。

## Safety Invariants

- Host / SQLite 是唯一业务权威；Client 不结算审批、不确认 Recovery、不写 Plan、不重放 Handoff、不伪造统计事实。
- Sidekick Composer 只读不仅是 UI 状态；Host 必须 fail-closed 拒绝非法执行 / 写入路径。
- Stop / Pause / Resume / Steering 的真实 Runtime 效果优先于视觉状态；按钮出现不构成控制成功。
- 所有 stale / duplicate / replay / wrong-domain / offline / restart / Stop 决策由 Host fail-closed。
- 内部委派结构化呈现不得删改 Native Log、模型上下文、SQLite、native projection 或历史消息。
- 读取、展开、切换历史、刷新、重连均不得产生新模型请求、工具请求、mutation、Session、Activation 或 Handoff。
- 跨域、普通 Session、第三方 contribution、native pending interactions、native statistics、卸载恢复均为硬非回归。

## Resource & Evidence Governance

- 证据根：`evidence/m8-b3/`；临时装置：`.work/m8-b3/`。
- 使用独立端口、目录、数据库、Workspace、DSH_HOME、Chrome profile、CDP；及时释放 Host / Browser / proxy；不执行无所有权全系统清理。
- 每次运行记录 Run ID、baseline/candidate、DSH、命令、scenario、oracle、result、failure classification、raw/native/durable capture、provider requests、screenshots、cleanup outcome 与 SHA-256。
- 保留首次失败与修复后证据，不只保留最终成功；失败必须分类为产品缺陷、过时 oracle、harness defect、环境阻塞或上游能力限制。
- gitignored 证据只作为位置文本记录，不在正式文档创建 clean checkout 不存在的必需相对链接。
- 最终报告必须列出 evidence paths as text、screenshots、durable/native captures、artifact identity、七项内容指纹与 CleanupOutcome。

## Risks

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| rc.5 无合法 per-Session / right-tab / control placement seam | Workbench 或 M8B1-D-F01 无法合规整改 | 先 exact seam oracle；blocked path 停止并升级，不绕行 |
| `conversation.chat.node` 封闭类型无法扩展 | 七类 Handoff 类型安全集成受阻 | 优先评估 `turnTail` 或合法 declaration merging；禁止 casts |
| 内部委派身份无法从公开投影可信证明 | 结构化呈现可能误识别 | 无法证明身份时原生 fallback；不得启发式猜测 |
| Statistics 去重与必要口径区分冲突 | 可能过度删除信息或保留重复 | 以真实 native source / behavior 与维护者 Finding 为边界 |
| TeamBoard 依赖第三方真实行为 | 菜单证据不足、环境复杂 | 真实启用 / 取消 / 停用 / 卸载全链路，不用替代证据 |
| 当前环境仍非正式非嵌套 runtime | formal verification 不能完成 | 先完成全部真实产品检查；仅剩余 sandbox blocker 时交接 formal script |
| 覆盖率分母因新增文件变化 | exact 100% ×4 难度增加 | 测试与实现同步演进；不得编辑 scope / baseline 逃避 |

## Documentation Impact

实施过程中必须在同一变更链同步更新 canonical documentation，而不是把知识只留在聊天或临时文件：

- 本 active plan（execution log、acceptance matrix 真实状态）；
- `docs/architecture/m8-technical-design.md`；
- `docs/requirements/m8-native-ui-conformance.md` 及必要 UI / acceptance 追踪；
- `docs/reference/m8b1-d-f01-native-control-placement.md`；
- `docs/reference/m8b2-d-f01-statistics-information-architecture.md`；
- 新的或更新的 B3 verification report、evidence index、visual diff matrix、native capability matrix；
- Roadmap 中英文、根 README / docs README（仅当状态或导航实际变化）；
- AGENTS.md 当前项目状态（仅在维护者状态事实变化后）；
- 必要 ADR / decision record；不得重写历史验收事实。

本计划创建阶段只新增 active plan 并在 plans README 中英索引登记；不提前修改 roadmap 状态为 started/completed。

## Completion Criteria

只有同时满足以下条件，才可报告：

`M8-B3 = COMPLETED / READY FOR MAINTAINER REVIEW`

1. B3E-01～48 全部有真实 PASS verdict、证据、测试 / oracle、合同依据、限制与 exit blocker 清除记录；任何 BLOCKED / PARTIAL / NOT RUN 均不得隐藏。
2. M8B1-D-F01、M8B2-D-F01、Agent Team TeamBoard 三项强制义务均完成真实整改 / 验证并具备关闭证据；最终维护者视觉签收仍由维护者决定。
3. Workbench、内部委派、七类 Handoff、控制、统计、第三方兼容、多域 / 普通 Session 非干扰均有真实 Host / Chromium / packed 证据。
4. 最终 packed artifact 的 SHA-256、bytes、members 与七项内容指纹在同一候选验证链中一致；证据路径、截图、durable/native capture、provider requests 与 CleanupOutcome 完整。
5. Incremental base `4f7f9477e063033cb6eb831df0997572d66b28c2` 与 Cumulative base `01ebeae7924aa33a8c16e87595fe7bbb72c41403` 均 exact 100% ×4；Historical Regression 0/0/0；Formal Coverage 四门 PASS；`verify:all`、`compat:check`、`coverage:scope`、`coverage:check --json`、docs 与 diff checks 全 PASS。
6. 无 scope / accepted / candidate / bootstrap 编辑，无真实付费请求，无上游修改、Composer / Model fork、deep import、Monkey Patch、DOM/CSS workaround、私有 registry、布局或权威复制。
7. 文档、证据、资源清理、最终视觉审查交付完整。

即使全部完成，也只能报告 **READY FOR MAINTAINER REVIEW**。不得自行宣布 maintainer sign-off、archive、commit、push、tag、release、publish、G8-03 passed 或进入 M8-C+。若合法 seam 被证实不存在，或环境仍阻塞 formal runtime，最终状态必须如实为 BLOCKED / PENDING，并按本计划交付 blocked evidence 或 formal handoff。

## 阶段验证与阻断交接

以下为 B3 实际阶段证据，不是最终候选链。未覆盖项仍为 `NOT RUN`；已有观察未满足整行时不升级为 `PASS`。验收意义和退出门禁不变。

| 工作包 | 实际状态 | 核心证据 / 剩余退出条件 |
| --- | --- | --- |
| B3-A | PARTIAL | B3E-04～10：类型安全的 right-tab 注册、只读 Composer、共享原生 Menu 历史选择器；真实生命周期 67 项通过。尚未完成 Resize/persistence 和完整原生面板、多域矩阵。 |
| B3-B | BLOCKED | B3E-11～13：新启动的原生输入以 `source.kind === 'user'` 到达；Host 持久化的启动回执可证明消息 ID，但 `user.before` 只得到 `source` / `kind`，既收不到该消息 ID，也不能替换原生气泡。已有 `fusion-decision` 消息走原生 context renderer；不能据此把首次委派误判为同类。未实现启发式识别，B3E-14～16 专项矩阵未运行。 |
| B3-C | PARTIAL | B3E-17～24：公开 `ChatNodeDataMap` + `uiConversation.events` + keyed `conversation.chat.node`，复用原生 `DisclosureRow`。真实 packed 运行只独立证明 `delegate`、`complete` 卡，刷新保持同一身份且未把完成交付当成验收。七类截图、完整恢复/历史和跨域负例尚不齐备。 |
| B3-D | BLOCKED | B3E-25/26/32：已完成精确源码诊断；布局仍不合规。见 [M8B1-D-F01](../../reference/m8b1-d-f01-native-control-placement.md#6-m8-b3-接缝诊断整改阻断)。未宣称完成针对整改方案的 Runtime 矩阵。 |
| B3-E | PARTIAL | B3E-33～40：Fusion Overall 排在原生 pills 之前并去除紧凑态重复字段，原生 pills 仍在。统计仍需完整口径与原生聚合对照。B3E-41：真实 TeamBoard 创建/认领、Files、停用确认/取消已实测；B3E-42：Fusion 已安装的普通 Session 和同 Host 卸载、重新安装路径已证，不等于活动 Fusion Workbench 共存。 |
| B3-F | INCOMPLETE | B3E-43～48：阶段样本使用不同构建，不得拼成同一最终候选。未完成 F-01～16、最终视觉差异矩阵、同一候选七项内容指纹及清理交付。 |

**B3-B 源码复核**：精确 tag `dsh-v0.2.2-rc.5`，`packages/client/ui-chat/src/client/chat/MessageItem.tsx:214–232` 原生 `user.before` 在气泡之前；`packages/client/ui-chat/src/client/contract/slots.ts:230–235` 无消息 ID；`packages/client/ui-chat/src/client/conversation-nodes/message.ts` 按 `source.kind` 将普通输入和 context 分流。Fusion 已有的 Host 启动回执验证位于 `packages/host/src/service.ts` 的 `verifiedSidekickHistory`。解除阻断需让原生行的公开展示接缝携带可关联的持久消息身份，并能只按已验证匹配选择折叠呈现、未命中时保持原生行。未变动 Native Log、模型输入或 SQLite。

**原始证据索引**（以下均为本地忽略目录；各自 `checks.json` 或 `run-report.json` 记录产物身份）：

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| Workbench lifecycle | 67 项通过；历史切换 / 返回当前 / Files。 | `evidence/m8-b3/b3a2-e2e-web-lifecycle/`，重点 `12a-history.png`、`12b-returned-current.png` |
| Typed Handoff dual | 67 项通过；两类卡和刷新重建。 | `evidence/m8-b3/b3c-e2e-web-dual/`，重点 `09-final.png`、`10-after-refresh.png` |
| Fusion stats | 50 项通过；最后、刷新后和 Host 重启后均为 5 轮 / 84 Token / 2 个 Sidekick；原生 Lead readouts 仍在。 | `evidence/m8-b3/b3e-e2e-web-stats/`，重点 `06-stats-final.png`、`07-stats-dialog.png` |
| Agent Team / TeamBoard | 103 项通过；无 Fusion 原生基线、packed Fusion 的普通 Session、同 Host 卸载及重新安装。真实 `team/task` 从 rev 1 `pending` 到 rev 2 `in_progress`；重新安装保留同一 Session 与旧任务，但未证明 Fusion 热激活或活动 Fusion Workbench 共存。 | `.work/m8-b3/team-probe/evidence/2026-12-06T11-52-28-305Z/`，含任务日志和 `after-reinstall/after-reinstall-04-teamboard-with-files.png` |

## M8-B-FR-Closeout — Final Safety Closure, Acceptance & Commit（2026-12-07）

维护者正式命名 **M8-B-FR-Closeout** 并授权条件性提交；这不是新 Milestone，不新增 M8-B3-R5，不新增产品功能，不重开已冻结的 Native Subagent UI / Workbench / Catalog / Aside / Resize 研究。冻结架构、DSH 精确 `0.2.2-rc.5`、Schema v12 / Wire v2 / Handoff v1、Mapping A 全部不变。

- **唯一新增产品行为**：DEC-B3-19 角色级 Native Subagent 封禁（Fusion Lead 永久禁止、Fusion Sidekick 在 M8-B 禁止、Host-owned Sidekick creation 保留、普通 Native Session 不变、未来 Sidekick 能力 DEFERRED）。登记见 [ADR-0038 §7](../../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md)。
- **固定验收账本**：[M8-B-FR-Closeout Ledger](../../reference/m8-b3-fr-closeout-ledger.md) 的 COE-01～32；不再无限增加研究项目。FRE-01～32、R4E/B3E/R2E/R3E 历史账本保留，不视为本轮结果。
- **最高优先级**：CO-S01～04 真实 Host / Provider SIGKILL、Stop / Claim / Admission 竞态、Sidekick late completion、Authorization failure / Lock / Unload。不得用 coordinator-only 结果、mock exception、graceful shutdown 或固定 sleep 替代。
- **Interrupt 合同取代**：DEC-B3-05/10 已取代旧 Pause/Resume 用户按钮断言；runner 改为验证当前产品合同（无常规 Pause/Resume、Status Dock、独立 Global Stop、Native Composer、Interrupt 身份）。旧失败证据保留，不删除 runner，不扩大 `it.fails`。
- **Native Subagent UI 研究**：Fusion Native Subagent UI = WITHDRAWN；Workbench reuse / Resize comparison = NOT REQUIRED；Catalog / Aside = CLOSED。记为 SUPERSEDED / NOT APPLICABLE，不记为 PASS。
- **工程门禁**：本轮生产源码变化后必须重新执行 Incremental（`4f7f9477…`）与 Cumulative（`01ebeae7…`）Changed-code exact 100%×4、Historical PASS（无例外）、四项正式资格门、`verify:all` / `compat:check` / `coverage:scope --audit` / `docs:check`。不得沿用 FR 门禁结果。
- **候选**：生产冻结后双独立 `pnpm pack` 字节一致，统一候选 SHA-256 `9dfe394dc55f7fc1b186601a4f2bde98648d773397018065c8e376e588688742`（541,575 B / 122 members）；真实安装与最终 lane 必须绑定该 identity。
- **提交**：仅当全部适用技术、工程与维护者视觉签收条件满足后创建本地 commit；不 push / tag / release / publish，不进入 M8-C+ 或 M9。

### FR-Closeout 最终复验结果（2026-12-07，MAINTAINER ACCEPTED / COMMITTED）

- **唯一权威候选**：`2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members；双 pack、`verify:all` 后复包与提交前复包字节一致）。
- **唯一权威 formal run**：`e66ea645-aea1-45c8-8b4a-84174e808bd0`（`.work/m8-b3/fr-closeout/formal-7`）四门 PASS、117 files / 1182 passed / 1 skipped；Incremental 与 Cumulative 均 CLEAN exact 100%×4（1596/1499/272/1267；2277/2088/411/1810）；Historical PASS（0/0/0/0，11 exact mappings）。formal-6 `729ce5a5…` 保留为 archive harness 修正前记录。
- **真实 lane**：capability 113/113；crash/race 7-case（S01-A/B/C、S02、S04-DUP、S04-LOCK PASS；S03 物理不可达按维护者冻结的等效安全策略闭合、S03-AFTER-NEW-SEND NOT RUN）；visual 109/109 ACCEPTED（24 shots）；Interrupt 35/35；M4 headless 118/118；m5 lock 33/33；m7-uninstall **159/159**（archive 97/97，1 N/A）。
- **archive harness 修正**：首轮 155/159 的 4 项失败经复核为旧 oracle 查询已被 Status Dock 整改删除的 `[data-fusion-controls]`/`data-fusion-online` 钩子，不是原生限制；改为 `[data-fusion-panel][data-fusion-offline]` 后真实重跑 159/159。该修正只改测试 oracle，不改变产品源码或 packed 候选。
- **三项 UI 收口**：Hero 模式选择器（精确映射 shipped rc.5 `AgentPresetSeat`）、Sidekick 交接块（单条原生 `DisclosureRow`，删除 Lead 审核/决定文案）、Fusion Status Dock（原生 Todo/Queue 行语言；不新增 Pause/Resume，保留唯一显式 Global Stop）——均获维护者 ACCEPTED。
- **关闭记录**：M8B3 = COMPLETED；M8-B = COMPLETED（含已记录限制）；M8B1-D-F01 / M8B2-D-F01 = CLOSED；Final M8-B UI Acceptance = ACCEPTED。
- **保留限制**：S04-LOCK-REVOKED = N/A / NOT PROVIDED（复用 writer-lock guard 等效闭合）；S04-UNLOAD 精确 headless 观测 = NOT RUN（最小合法生命周期补充）；SA-11 / SA-12-plugin-reload = NOT RUN；G8 = NOT RUN、G8-03 = NOT PASSED。
- **Commit / Push**：已按维护者 2026-12-07 授权执行；未 tag / Release / publish；`v0.0.0` 不变；不进入 M8-C+ 或 M9。
