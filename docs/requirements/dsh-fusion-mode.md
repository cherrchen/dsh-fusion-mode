# 需求基线（RDR）

> 项目名称：`dsh-fusion-mode`（DSH 异构双 Agent 协作插件）

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | RDR-DSH-FUSION-MODE |
| 更新日期 | 2026-11-29 |
| 文档状态 | 需求基线（M1～M6 已实现并验证；M7 UI 产品设计已确认，M7 Foundation 技术接缝已验证；M7-B～G 与 M8/M9 待实施，立项治理事项见 DEP-005） |
| 负责人 | 待指定（产品 / 项目负责人） |
| 需求确认人 | 项目需求提出与决策确认方 |
| 验收标准 | [dsh-fusion-mode-acceptance.md](./dsh-fusion-mode-acceptance.md) |
| M7 客户端产品规范 | [M7 UI/UX 设计规范](./m7-client-ui-design.md) |
| 架构设计 | [../architecture/dsh-fusion-mode.md](../architecture/dsh-fusion-mode.md) |
| 路线图与进度 | [../roadmap/README.md](../roadmap/README.md) |
| 决策基线 | [ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md) |
| 追踪矩阵 | [../reference/dsh-fusion-mode-traceability.md](../reference/dsh-fusion-mode-traceability.md) |

> **阅读约定**：
> 1. 本文档汇总截至当前的产品需求、业务规则、开放问题与技术假设，是后续技术评审、架构设计与验收测试的共同事实来源；架构决策见 [ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)。
> 2. **“已确认”**代表产品原则达成共识，不代表所有底层技术接口已完成实测验证；**“待确认 / 候选”**代表备选方案、具体接口或阈值尚待评审与实验校准；**“被替代”**代表已否决的早期思路，保留仅用于追溯原因，严禁作为实现依据。
> 3. 文中示例 ID、工具名称与字段结构均为概念设计合同，非 DSH 官方内置 API 签名。

---

## 1. 文档信息与参考资源

### 1.1 文档目的与适用范围

本文档用于记录 DeepSeek Harness（DSH）异构双 Agent 协作插件的产品需求、核心概念、业务规则、方案演变与开放问题，重点说明**做什么、为什么这样设计**、**哪些做法已被明确排除**以及**哪些技术假设尚待验证**，避免后续开发偏离既定原则。

适用范围涵盖 DSH Host 与 Client 上的双 Agent 编排能力：模型角色分工、控制权交接、任务组织、通信机制、上下文隔离与续接、生命周期、用户介入、验收、权限、持久化及兼容性。本文档不规定 DSH 上游源码实现；发布版本号与时间待立项确认。

### 1.2 参考资源清单（SRC-01～11）

| 编号 | 资源 | 用途与证据边界 |
| :--- | :--- | :--- |
| **SRC-01** | 前期需求与架构连续讨论记录（见第 14 节索引） | 主要需求与决策来源 |
| **SRC-02** | [DSH 官方源码](https://github.com/deepseek-ai/deepseek-harness) | 原生 Agent、Session、工具、权限及事件机制参考；当前工程基线为 DSH `0.3.0-rc.4`（最低支持版本同为 rc.4）。早期 P0 调研锁定 `0.2.3-alpha.2`（`4b399c39a6d1479cd84ca591b4d7c88e24d38a96`），其结论仅作历史证据 |
| **SRC-03** | [dsh-model-fusion](https://github.com/aa2246740/dsh-model-fusion) | 独立子 Agent、模型路由、持久化与原生测试基础设施参考，不整体照搬 |
| **SRC-04** | [Fusion 静态审查快照](https://github.com/aa2246740/dsh-model-fusion/tree/e4f02836d7392dbeb063ac4e10f35be53809eba4) | 静态参考快照（当时依赖 DSH 0.2.2-rc.5，与目标版本存在 peer 差异） |
| **SRC-05** | [实验性动态标题 bundle](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/experimental/session-titles-bundle) | Profile 装配与默认 Provider 替换机制参考 |
| **SRC-06** | [all-prompts Provider](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/session-title-all-prompts-llm/src/index.ts) | 辅助推理输入组织方式参考 |
| **SRC-07** | [标题 LLM 执行器](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-title-llm/src/index.ts)；[标题调度服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-title/src/index.ts) | 独立辅助推理、事件记录及非阻塞调度参考（非主请求附加字段） |
| **SRC-08** | [原生 Subagent structured output](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/subagent/subagent/src/structured.ts) | 原生结构化输出工具参考，非每步 Metadata 机制 |
| **SRC-09** | [Google Antigravity](https://antigravity.google/)；[Devin](https://devin.ai/) | 产品交互形态与实际使用体验参考；不推断其私有运行时实现 |
| **SRC-10** | [Fusion native-selection](https://github.com/aa2246740/dsh-model-fusion/blob/e4f02836d7392dbeb063ac4e10f35be53809eba4/src/host/native-selection.ts)；[native-tests](https://github.com/aa2246740/dsh-model-fusion/tree/e4f02836d7392dbeb063ac4e10f35be53809eba4/native-tests) | 模型转发与原生测试写法参考 |
| **SRC-11** | 讨论中的概念图与协议示例 | 概念设计依据 |

### 1.3 版本基线

| 项 | 值 |
| :--- | :--- |
| 最低支持兼容版本 | DSH `0.3.0-rc.4`（精确版本；`0.2.2` 全线已退出正式支持，`0.3.0` 其余 RC 未逐版实测） |
| 开发 Pin | DSH `0.3.0-rc.4` |
| 已实际验证 | `0.3.0-rc.4`：post-M8 迁移实测——干净树（无 warn、无未跟踪 spec）`install --frozen-lockfile` / `compat:check` / `verify:all` / `docs:check` 全 PASS；e2e 证据属 warn 候选车道：M4-headless / M5-headless 为源码目录安装的真实 Host 链、M6-web 为 packed tarball 链；rc.5 冻结历史 Lead Session resume 探针 PASS（仅 Lead 会话，未覆盖持久化 Sidekick 历史）；逐接缝状态（含 PARTIAL 项）、测试计数与证据索引以 [Post-M8 兼容台账](../reference/post-m8-dsh-compat.md) 为准，不在此重复；`0.2.2-rc.5`：完整构建/单测/组合/打包；M1 原生接口（agent preset 注册、PTC 执行器/SDK、审批策略恢复、子会话中断、PTC 派发事件、client module 扫描、`node:sqlite`）与真实 Web Host + 浏览器冒烟；M2 领域 Schema、v1→v2 迁移、真实 SQLite 事务/故障注入、Fail Closed、跨进程恢复正/负例（见 [M2 验证报告](../reference/m2-verification-report.md)）；M3 原生双 Agent 主链、Schema v3、独立路由与推理强度、统一 Effect Dispatch、单写者锁，以及真实 Host 两层证据（浏览器 52 项 + 无 UI Host 驱动 33 项）与跨进程锁 12/12（见 [M3 验证报告](../reference/m3-verification-report.md)）；M4 通信池 Search/Query、原始工具证据唯一索引（Schema v4）、Continuation 联合提交与 Fresh/Continue 解析、Lead 修复补充、Activation Context Snapshot 与双角色原生 Compaction，以及四项 M3 遗留修复（见 [M4 验证报告](../reference/m4-verification-report.md) 与 [M4 状态参考](../reference/m4-state-schema.md)）；M5 插件自有 Global Plan 与版本化 Criteria（Schema v5）、不可变 Batch 委派快照、Task Progress、基于真实原始证据的正式 Batch Acceptance、Lead 自修复与同 Batch Rework、独立 Global Acceptance，以及 PF-05 单写者接管与 PF-06 修复补充关联/幂等修复（见 [M5 验证报告](../reference/m5-verification-report.md) 与 [M5 状态参考](../reference/m5-state-schema.md)）；`0.2.2-rc.1`：仅保留打包产物安装、加载、禁用与卸载的历史记录，已退出正式支持 |
| 运行环境 | Node.js `>=24.22.3`；Cordis `4.2.1` |
| 历史基线 | `0.2.3-alpha.2` 的 P0 调研与 Spike，仅作历史技术证据 |

版本支持采用精确 allowlist（当前仅 `0.3.0-rc.4`），不因为版本号高于下限就推断兼容。验证证据与限制见[DSH 版本兼容矩阵](../reference/dsh-compatibility-matrix.md)。

---

## 2. 背景、问题与目标

### 2.1 业务背景

复杂的 Coding Agent 任务涵盖需求理解、源码探索、架构决策、编码实现、调试、测试与验收。不同环节所需的认知深度、工具调用量、推理延迟和模型成本差异显著。在实际使用 Devin Fusion 的经验中，高能力模型适合承担复杂判断与把关，效率导向模型适合承担产生这些判断所需的具体探索与执行工作，二者并非僵化的“计划者 vs 执行器”。本项目旨在 DSH 上实现此类异构协作体验，同时吸收低干预、自动交接的产品优点。

通过对 `dsh-model-fusion` 的分析，其独立子 Agent、持久化 Worker、模型转发与原生测试思路具有参考价值，但其“严格 Lead 只读”、“冻结 Work Order”、“固定重审”、“长驻 Worker”、“本地文件系统假设”与“缓存保活策略”不应无条件移植。

### 2.2 要解决的核心问题

1. **上下文膨胀与推理负担**：若完全共享执行上下文，Sidekick 长时间执行产生的大量搜索、日志和失败尝试会直接涌入 Lead，增加推理成本与干扰。
2. **信息丢失风险**：若仅依赖交接摘要或模型自动总结，容易遗漏关键的原始证据；而在信息产生当下往往无法准确预判其后续重要性。
3. **固定流水线开销**：严格的角色读写限制与固定审批流水线会带来大量不必要的委派、等待、复审与返工；简单任务直接由 Lead 解决反而更高效。
4. **中途纠正响应慢**：用户在中途修改需求时，系统必须及时收束并更新正在执行的任务，不能等整个旧批次跑完，也不能放任过期操作继续产生副作用。
5. **长程任务的管理与用户负担**：复杂开发需要结构化的任务分解与验收状态追踪，但不能把阅读或编辑冗长计划的负担转嫁给用户。
6. **复用原生能力**：插件应尽量利用 DSH 原生的 Agent、工具、权限、Compaction 与持久化能力，避免重复造轮子。

### 2.3 目标与成功标准

| 目标维度 | 定性成功标准 | 量化验证方向（具体阈值待真实模型实验确定） |
| :--- | :--- | :--- |
| **质量** | 符合用户目标、约束与退出验收标准；保留 Lead 独立判断与直接修复能力 | 任务通过率、关键缺陷漏检率、返工次数 |
| **速度** | Lead 不被日常通信唤醒，Batch 内自主执行，不增加专用摘要 Loop | 端到端耗时、模型请求数、Handoff 切换耗时 |
| **成本与上下文** | 两 Agent 上下文隔离；仅在交接时加载选定信息 | Lead 输入量、总输入/输出/推理 Token、缓存读写与实际成本 |
| **可控性** | 用户中断与整体 Stop 及时生效；避免过期副作用与越权访问 | 中断延迟、重复交付率、权限负例通过率、恢复一致性 |
| **可维护性** | 任务状态结构化；框架只管理确定性约束，不替代模型认知判断 | 原生 API 覆盖度、代码与测试复杂度、平台兼容矩阵 |

> **边界声明**：以上目标为产品方向，不预先承诺每项指标同时优于所有单模型或外部基线；具体指标口径、预算与达标阈值见 OQ-014。

### 2.4 明确不解决的问题

不追求通用自动重要性判断、无损语义压缩、固定最优任务粒度、模型能力的精确预测、任意数量 Agent 并发、全自动架构审计，或从框架层面绝对保证代码正确性；也不把复杂的计划管理工作交给用户。

---

## 3. 适用范围

### 3.1 当前设计范围

- **独立 Fusion Mode**：以原生 Agent Preset 注册与 Standard、PTC 平级的 `Fusion` 模式；Fusion 拥有独立的 Mode 身份、Lead/Sidekick 角色定义、Agent Preset 与 System Prompt、协作工具可见性、模型/Reasoning Effort 配置与客户端呈现入口；不使用“在既有模式内增加双 Agent 开关”的形态。
- **原生 PTC 工具调用**：Lead 与 Sidekick 均复用 DSH PTC Mode 的 Programmatic Tool Calling（`run_code` 传输、生成 SDK、原生执行器/运行时/权限/Sandbox）；`collab_*` 以 PTC SDK 绑定形式暴露，不自建代码执行器、工具 RPC 或第二套 Sandbox。
- **双角色与独立路由**：上下文隔离的 Lead 与 Sidekick，支持各自独立的模型与推理强度（reasoningEffort）配置。
- **生命周期管理**：Lead 绑定用户 Session 持久存在；Sidekick 按 Batch 隔离（同 Batch 内升级、中断修订或验收返工恢复原 Sidekick，新 Batch 或新独立 Turn 新建 Sidekick）。
- **任务组织**：插件自有的 `Global Plan → Batch → Task` 结构化状态，支持 Batch 内局部自主规划。
- **通信与证据**：原生可选 `communicate` 工具、会话级（Lead Session 作用域）宽松 Communication Pool、按需检索（Search/Query）、`handoff` 交接与选择性成对原始工具证据。
- **知识续接**：`continue` / `fresh` 策略、Completion 联合持久化 Continuation、Lead 修复增量补充（delta）组装。
- **调度与兜底**：默认串行、Lead 休眠、Hybrid 调度（模型主动交接优先 + Runtime 确定性兜底）、Interrupt Handoff、整体 Stop 控制与保守异常恢复。
- **验收与用户交互**：批次轻量验收 + 全局整体验收；Lead 简短需求重述与最终交付说明；Lead/Sidekick 独立可见视图及视觉活动状态、Sidekick 独立审批通道。

### 3.2 明确排除（不做清单）

- **架构与上下文**：不做单 Agent 双模型共享轨迹、不做父子全量上下文继承、不做跨 Batch `resume`、不做跨独立 Turn 自动复用 Sidekick、不做跨 Lead Session 的 Communication Pool（包括同 Workspace 亦永久隔离）。
- **额外模型与自研组件**：不开发第三个监控/摘要/Context Manager/Reviewer Agent，不自研 Agent Loop 或 Compaction，不引入自动信息重要性打分、语义去重和全量池自动投递。
- **僵化流程**：不设固定的 Lead 只读 / Sidekick 只写分工，不强制每个任务独立规划、不强制每个 Task 交接、不强制每个 Batch 全量复审、不为阶段性汇报定时唤醒 Lead。
- **用户计划编辑**：**永久排除用户编辑 Global Plan**（当前与未来均不开发）。
- **会话跨模式转换**：首次发送后永久锁定 Mode；无直接 Sidekick 用户输入或独立控制入口。
- **复杂并发与监管**：当前不强制并发推理，不开发通用 OS 进程监管器、Shell 语义分类器或分布式租约。

### 3.3 后续演进候选

- 更丰富的客观运行状态 UI（超出 [M7 UI/UX 设计规范](./m7-client-ui-design.md) 的部分另行评审）；只读 Global Plan 展示已纳入 M7 正式范围。
- Model Pair Profile 策略画像及基于真实执行统计的自适应建议。
- 更丰富的检索方式（如按需 FTS5）与更广泛的 Host/Provider（Linux/Windows/SSH/WSL/multi-root）兼容支持。
- 多 Sidekick 并行协作（当前明确排除，未来不作承诺）。

---

## 4. 术语表、角色权责与状态定义

### 4.1 核心术语表

| 术语 | 统一定义 |
| :--- | :--- |
| **DSH** | DeepSeek Harness，提供原生 Agent/Session、工具、权限、LLM 路由等底层能力。 |
| **Lead Session（User Session）** | 用户可见的根会话；对应一个持久化的逻辑 Lead，也是插件数据的永久隔离域。 |
| **User Turn（UserTask）** | 一次独立用户任务的交互周期；用户中途纠正（Steering）属于同一任务，不开启新 Turn。 |
| **Native Turn / Step** | DSH Agent Loop 的一次原生运行及其中的模型请求/工具执行边界。 |
| **Lead** | 高认知能力角色，负责需求对齐、重要决策、全局任务、验收与最终交付说明，也可直接执行或修复。 |
| **Sidekick** | 效率导向的异构角色，具备完整问题求解能力；一个 Batch 对应一个逻辑 Sidekick。 |
| **Global Plan** | 插件维护的结构化全局任务状态，包含分工、依赖、验收标准与版本；并非固定工作流脚本。 |
| **Batch** | Lead 委派一个或多个相关 Task 的控制权交接单位。 |
| **Task / Local Plan** | Task 是全局任务单元；Local Plan 是 Sidekick 自主选择的局部实施组织。 |
| **communicate** | 按需调用的通信工具，将语义信息写入池中；不即时推送、不唤醒对方。 |
| **Communication Pool** | 按 Lead Session 永久隔离的宽松可检索记录存储，允许语义重复，交接时由模型按需选取。 |
| **handoff** | 按需控制流工具，包含交接原因、指令/结果以及选定的通信与原始证据引用。 |
| **Interrupt Handoff** | 用于及时修订正在运行的工作，无需等待整个旧 Batch 完成。 |
| **Continuation Prompt / Ref** | 前任 Sidekick 在完成交接时产生给后任的实现知识与证据引用；Lead 默认仅接收引用（ref）。 |
| **continue / fresh** | 跨 Batch 委派时均创建新 Sidekick：`continue` 注入合法有效的续接材料，`fresh` 不继承前任实现上下文；引用缺失或过期时自动回退 `fresh`。 |
| **Compaction** | 原生上下文压缩；仅在同一逻辑 Agent 生命周期内使用，不与跨 Batch `continue` 竞争。 |
| **Runtime Supervisor** | 纯程序化的确定性调度与异常兜底机制，不引入第三个模型。 |
| **Evidence** | 真实 Tool Call 与对应 Tool Result 的来源可追溯记录；严格区分模型陈述与事实证据。 |
| **Batch / Global Acceptance** | 分别核对批次退出条件与整体任务退出条件；执行完成不等于验收通过。 |
| **Model Pair Profile** | 模型组合策略候选配置，提供粒度、规划、升级等默认倾向，不是权限或固定脚本。 |

### 4.2 角色权责与三类边界

| 角色 | 核心职责 |
| :--- | :--- |
| **用户** | 提供自然语言需求、中途纠正（Steering）、审批危险操作与执行停止/取消；**不编辑 Global Plan**。 |
| **Lead** | 理解并简短重述需求；简单任务直接处理，复杂任务组织 Global Plan 与 Batch；处理认知升级、轻量验收、直接修复或回交返工；完成整体验收并输出最终交付说明。 |
| **Sidekick** | 执行委派目标，自主决定调查、局部计划、编码实现、测试、修复以及认知升级；**不得擅自降低全局退出标准或改变用户约束**。 |
| **Runtime** | 管理确定性状态、引用校验、权限隔离、调度串行化、可靠交接与兜底；**不负责理解业务重要性**。 |
| **DSH Host** | 提供原生 Agent 循环、工具执行、Sandbox/审批与持久化底座。 |

> **三类独立边界**：**能力边界**（能否解决问题）、**决策授权边界**（是否可改变目标或关键决策）、**安全边界**（是否有用户授权执行）。三者不能简单等同于“只读/只写”角色划分；推理权、任务决策权与共享工作区写入权彼此独立。

### 4.3 核心实体逻辑状态

> **M3 现状**：Batch/UserTask/RoleLifecycle/Handoff 的实际状态与转移表在 `packages/contracts/src/lifecycle.ts`；Lead 同批多 Activation、五类正式 Handoff 与终态语义见 [ADR-0010](../decisions/ADR-0010-native-session-multi-activation-lifecycle.md)、[ADR-0011](../decisions/ADR-0011-formal-handoff-kinds-and-native-resume.md) 与 [M3 验证报告](../reference/m3-verification-report.md)。

| 实体 | 逻辑状态枚举 | 说明 |
| :--- | :--- | :--- |
| **Agent** | 未创建 / 活动 / 休眠 / 等待审批 / 中断中 / 已结束 | 休眠不发送 LLM 请求；已结束不等于删除历史记录。 |
| **Plan** | 待执行 / 进行中 / 待整体验收 / 已验收 / 暂停 / 已取消 | 全局任务进程；版本修订不等于必须完成旧版本。 |
| **Batch** | 待委派 / 执行中 / 等待决策 / 中断中 / 待验收 / 已验收 / 待修复 / 已废弃 / 已取消 | 执行完成与验收通过分离；待验收/待修复不是终态。 |
| **Task** | 待执行 / 进行中 / 已实现 / 已验收 / 阻塞 / 已取消 / 已替代 | “已实现”为执行方声明，“已验收”为 Lead 确认。 |
| **Handoff** | 待提交 / 已持久化 / 等待安全边界 / 已交付 / 已拒绝 / 已取消 / 不确定 | 事务化可靠交付状态。 |
| **验收项** | 待验证 / 通过 / 失败 / 不适用（候选：延期） | 未验证或延期均不视为通过。 |

---

## 5. 核心业务场景（SC-01～09）

| 场景编号 | 场景名称 | 核心流程与异常边界 |
| :--- | :--- | :--- |
| **SC-01** | **需求对齐与简单任务** | 用户提出明确需求 → Lead 用自己的话简短重述目标与关键约束 → 若任务简单且授权明确，Lead 直接执行并交付；复杂任务则建立 Global Plan。若用户仅询问可行性，不得自动当作开发指令；有关键歧义时按需澄清。 |
| **SC-02** | **探索、规划与批次委派** | Lead 划分任务与批次目标、约束及退出标准 → 新建 Sidekick 并委派首个 Batch → Lead 进入休眠，Sidekick 自主决定直接执行或制定局部计划。技术前提未知时可先委派探索；授权不足时走原生审批。 |
| **SC-03** | **批次内记录与正常完成** | Sidekick 在 Batch 内按需调用 `communicate` 写入池或检索历史；完成多个 Task 与内部测试后调用 `handoff`，主动选取通信记录与成对原始证据，并联合提交续接提示词（Continuation）。未选记录不自动进入 Lead 上下文。 |
| **SC-04** | **认知升级与批次恢复** | Sidekick 遇到超出能力或决策授权的问题时发起 `escalate` 交接 → Runtime 在安全边界收敛后唤醒 Lead → Lead 决策、调查或直接修复后将决策交回**同一 Batch 的原 Sidekick** 继续执行，不新建 Sidekick。 |
| **SC-05** | **用户中途纠正** | Sidekick 执行期间用户发来纠正 → Runtime 限制旧工作继续推进并唤醒 Lead → Lead 视情况在同 Batch 内发中断交接（保留原 Sidekick 评估已有副作用并应用新约束），或明确废弃旧 Batch（安全结束原 Sidekick，若仍有任务则新建替代 Batch 与新 Sidekick）。无需等待旧 Batch 跑完，不自动全量回滚。 |
| **SC-06** | **跨 Batch 续接与独立审查** | 旧 Batch 完成后，Lead 委派新 Batch 时可选择 `continue`（引用前任续接 ref，由 Runtime 直接注入新 Sidekick，Lead 无需二次总结）或 `fresh`（不注入前任实现判断）。若 ref 缺失或过期则自动回退 `fresh`；若 Lead 亲自修复过问题，可提供增量修复补充，由 Runtime 组装进下一 Sidekick 的 System Prompt。 |
| **SC-07** | **轻量验收与整体验收** | 收到 Completion Handoff 后，Lead 核对原定退出标准与真实单元测试证据（按需看 Diff 或重跑）；不通过时 Lead 可亲自修复，或恢复**同 Batch 原 Sidekick** 返工（返工完成后重新生成 Continuation）。全部 Batch 完成后进行全局整体验收，由 Lead 输出最终交付说明。 |
| **SC-08** | **新独立 Turn、压缩与恢复** | 同一用户 Session 内开启新的独立任务 Turn 时，复用同一逻辑 Lead，但首次委派必须新建 Sidekick（默认 `fresh`，仅在 Lead 显式合法引用时 `continue`）。同一逻辑 Agent 生命周期内使用原生 Compaction；历史证据通过受控工具按需检索。 |
| **SC-09** | **Runtime 兜底与外部失败** | 出现持续等价失败或异常退出时，Runtime 优先原生恢复或提醒，持续停滞才触发强制 Handoff（仅附客观触发证据与 Pool 检索入口，由 Lead 按需查询）。用户 Stop、权限不足、限流或网络异常均按对应暂停/审批/恢复路径处理，不将外部故障误判为认知升级。 |

---

## 6. 需求基线（REQ-001～020）

### 6.1 需求总览

| 需求编号 | 名称 | 优先级 | 状态 | 关联决策 |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-001** | 异构双 Agent 与独立路由 | 必须有 | 已确认 | DEC-001, 002, 003 |
| **REQ-002** | 用户需求简短重述与交互 | 必须有 | 已确认 | DEC-004, 005, 033, 037, 040 |
| **REQ-003** | 插件自有 Global Plan | 必须有 | 已确认 | DEC-006, 007 |
| **REQ-004** | Batch 委派与局部规划 | 必须有 | 已确认 | DEC-008, 009 |
| **REQ-005** | Hybrid 调度及默认休眠 | 必须有 | 已确认 | DEC-010, 011, 034, 038, 041 |
| **REQ-006** | 原生通信工具与宽松 Pool | 必须有 | 已确认 | DEC-012, 013, 014, 043 |
| **REQ-007** | Handoff 与选择性原始证据 | 必须有 | 已确认 | DEC-012, 013, 015, 034, 038 |
| **REQ-008** | 历史检索与原生 Compaction | 必须有 | 已确认 | DEC-014, 018 |
| **REQ-009** | Interrupt Handoff 与控制收敛 | 必须有 | 已确认 | DEC-016, 017, 031, 034, 035, 038, 041, 042 |
| **REQ-010** | Lead 与 Sidekick 生命周期 | 必须有 | 已确认 | DEC-018, 019, 031, 032, 035 |
| **REQ-011** | Continue / Fresh 与续接提示词 | 必须有 | 已确认 | DEC-019, 020, 032, 036, 039, 044 |
| **REQ-012** | 批次轻量验收与全局验收 | 必须有 | 已确认 | DEC-021, 022, 031, 033, 036, 039 |
| **REQ-013** | Runtime 兜底与故障分流 | 必须有 | 已确认 | DEC-010, 011, 023, 034, 038, 045, 046 |
| **REQ-014** | Model Pair Profile 与策略适配 | 应该有 | 待确认 | DEC-024 |
| **REQ-015** | 权限、可靠持久化与审计 | 必须有 | 已确认 | DEC-014, 015, 016, 025, 035, 036, 039, 043, 045, 047 |
| **REQ-016** | 用户可见角色视图、独立审批与原生集成 | 必须有 | 已确认（M7 UI 产品设计已定；Foundation 技术接缝已验证；正式 UI 待 M7-B～G） | DEC-004, 005, 007, 033, 037, 040, 047, 053 |
| **REQ-017** | 性能与兼容性验证目标 | 必须有 | 待确认 | DEC-025, 026, 027, 038, 040, 048 |
| **REQ-018** | 明确排除用户计划编辑 | 不做 | 已确认 | DEC-005 |
| **REQ-019** | 独立 Fusion Mode（原生 Agent Preset） | 必须有 | 已确认（M1 实现） | DEC-049 |
| **REQ-020** | 原生 PTC 工具调用机制与 Handoff 终止合同 | 必须有 | 已确认（M1 实现） | DEC-050, DEC-051 |

### 6.2 需求详情规范

#### REQ-001 — 异构双 Agent 与独立路由
- **目标**：利用高认知模型解决复杂判断，以效率导向模型承担具体工作，消除固定工种束缚。
- **范围**：独立的原生 Agent、Session、上下文、模型与推理强度（`modelRoute`、`reasoningEffort`），支持跨 Provider 组合；不做单 Loop 双模型共享历史，不强制 Lead 只读。
- **规则与约束**：角色差异在于认知能力与成本，而非工具类型；双方均可在用户授权与互斥约束下规划、读写、测试与修复。模型路由失败走原生恢复或已授权替代，不得自动扩大用户授权。

#### REQ-002 — 用户需求简短重述与交互
- **目标**：降低用户阅读长计划和频繁沟通的负担。
- **范围**：Lead 接收开发需求时用自己的话简短重述目标与关键约束；授权明确则直接推进，存在关键歧义时才提问。用户通过自然语言纠正需求。
- **规则与约束**：询问可行性不自动当作执行指令；明确暂停或整体 Stop 由 Runtime 直接处理；Sidekick 执行过程直接对用户可见，Lead 不承担持续进度转述；全局任务结束时由 Lead 输出最终交付说明。

#### REQ-003 — 插件自有 Global Plan
- **目标**：准确表达任务分工、依赖关系、Batch 划分与验收标准，支持 Lead 组织长程工程任务。
- **范围**：插件维护独立语义的 Global Plan（含 `planId`、`revision`、`objective`、`constraints`、`tasks`、`acceptanceCriteria`、`status`），不依赖 DSH 原生 Todo/Plan 作为全局权威，不开放用户编辑。
- **规则与约束**：Plan 不是 Runtime 强制执行的工作流脚本；分工可动态调整；严格区分“已实现”（执行方声明）与“已验收”（Lead 确认）；计划进度更新不自动唤醒 Lead。

#### REQ-004 — Batch 委派与局部规划
- **目标**：避免逐个 Task 唤醒 Lead、过度规划与频繁交接。
- **范围**：Lead 从 Global Plan 中组织一个或多个 Task 形成 Batch 委派给 Sidekick；Sidekick 自主决定直接执行或制定局部计划。
- **规则与约束**：计划粒度与交接粒度解耦；允许 Sidekick 在授权内调整局部顺序或拆分辅助任务，但不得降低全局目标与退出标准；正常完成整个 Batch 才常规交接，过程中遇阻塞仍可按规则升级。

#### REQ-005 — Hybrid 调度及默认休眠
- **目标**：以模型自主调度为主，框架在客观异常时兜底，避免无意义的轮询唤醒。
- **范围**：默认串行单活动控制流，Lead 委派后进入休眠，仅在有效 Handoff、用户纠正或 Runtime 兜底时唤醒；不引入第三个模型，不定时轮询唤醒。
- **规则与约束**：普通 `communicate`、Task 状态更新、池记录增长或单纯运行时间长均不触发交接或唤醒 Lead。

#### REQ-006 — 原生通信工具与宽松 Pool
- **目标**：以低成本保留语义发现，避免提前预判重要性，也不全量注入接收方。
- **范围**：提供可选的原生 `communicate` Tool Call，写入**按 Lead Session 永久隔离**的宽松通信池（Communication Pool），支持 Search/Query 按需检索。不强制每请求输出 JSON，不自动去重、打分或全量投递。
- **规则与约束**：允许语义重复，但通过幂等键防止事务重复；可预期业务错误以 Tool Result 返回给模型自主决定是否重试；未选中的记录不自动进入接收方上下文，但仍可按需检索。

#### REQ-007 — Handoff 与选择性原始证据
- **目标**：交还控制权的同时提供可验证的原始事实，减少仅靠自然语言报告带来的信息损失。
- **范围**：原生 `handoff` 工具，携带交接类型、原因、说明、选定的通信 ID、成对的 Tool Call/Result 引用以及可选 Continuation。不自动注入全部执行轨迹，不伪造接收方本地工具历史。
- **规则与约束**：仅已完成且有结果的调用可作为验收证据；原始记录必须以带来源标识的数据形式注入，不得通过交接扩大安全授权。

#### REQ-008 — 历史检索与原生 Compaction
- **目标**：在原生上下文压缩之后，仍能按需定位曾经记录的通信信息与原始工具证据。
- **范围**：在各自逻辑生命周期内使用 DSH 原生 Compaction；提供受控的通信与工具历史 Search/Query 工具。
- **规则与约束**：检索受作用域与原生授权边界约束，分页限量返回；若原始工具输出已被剪枝或清除，必须明确标识不可用或截断，严禁以摘要冒充原始证据。

#### REQ-009 — Interrupt Handoff 与控制收敛
- **目标**：在长任务执行期间及时响应用户的中途纠正。
- **范围**：用户纠正唤醒 Lead 并限制旧工作继续推进；Lead 可发起 `interrupt` 在安全操作边界向同一 Sidekick 注入修订，或废弃当前 Batch 并在后续新建替代 Batch。
- **规则与约束**：无需等待整个旧 Batch 完成；通过 `revision`/`epoch` 识别并阻止过期操作产生后续副作用，已执行的副作用如实记录并按新要求评估；用户明确 Stop 或权限撤销优先于一切模型决策，且不自动全量回滚已修改文件。

#### REQ-010 — Lead 与 Sidekick 生命周期
- **目标**：使 Agent 生命周期与任务边界清晰对齐，降低策略复杂度。
- **范围**：逻辑 Lead 跨整个 User Session 持久存在；Sidekick 与 Batch 绑定（同 Batch 升级、修订、验收失败返工均恢复原 Sidekick）；新 Batch 新建 Sidekick；新独立 User Turn 首次委派新建 Sidekick。
- **规则与约束**：移除跨 Batch `resume` 策略；Steering 不算新独立 Turn；Native Turn 结束不等于逻辑 Sidekick 结束；历史记录保留不等于运行态继续保留。

#### REQ-011 — Continue / Fresh 与续接提示词
- **目标**：在不让 Lead 承担实现知识二次总结的前提下，实现跨批次可控的知识迁移。
- **范围**：Sidekick 在 Completion Handoff 时联合提交 Continuation（提示词与证据引用），Runtime 持久化并仅将 `continuationRef` 交给 Lead；Lead 委派新批次时选择 `continue`（Runtime 直接组装注入新 Sidekick）或 `fresh`（不注入）。
- **规则与约束**：续接内容仅作参考数据，不高于用户约束与静态安全规则；引用缺失、过期或被替代时自动回退 `fresh` 并记录原因；无权限引用拒绝访问且不回退泄露；Sidekick 返工完成时重新生成最新版本；跨独立 Turn 默认 `fresh`，仅允许 Lead 显式合法引用上一 Turn 材料；Lead 亲自修复后提供增量补充（delta），由 Runtime 追加组装进下一 Sidekick 的 System Prompt。

#### REQ-012 — 批次轻量验收与全局验收
- **目标**：在保证交付质量的同时，避免每次交接都进行高成本的深度重复审查。
- **范围**：Batch 完成后 Lead 根据原定退出条件与真实单元测试证据进行轻量验收（按需查看 Diff 或重跑测试）；全部批次完成后进行全局集成验收并由 Lead 输出最终交付说明。
- **规则与约束**：执行完成不等于验收通过；验收不通过时，Lead 可亲自修复或恢复同 Batch 原 Sidekick 返工；修复后必须复验受影响的条件；不增设专职 Reviewer Agent。

#### REQ-013 — Runtime 兜底与故障分流
- **目标**：在模型自主调度失效时提供确定性保障，同时避免过度干预正常探索。
- **范围**：基于确定性事件监测异常（异常结束、持续等价失败、反复 Ping-Pong），优先原生恢复或插入提醒，持续停滞才触发强制交接（仅附客观触发证据与 Pool 检索入口，由 Lead 按需查询）。
- **规则与约束**：禁止以单纯运行时间长、只读探索或不同假设实验作为停滞判据；限流、网络异常与预算耗尽属于外部/资源故障，走恢复或暂停，不作为认知升级；具体检测算法与阈值留待真实数据实验校准。

#### REQ-014 — Model Pair Profile 与策略适配（待确认）
- **目标**：针对不同能力与延迟特征的模型组合，提供合理的默认委派倾向。
- **范围**：可选静态配置（默认粒度、规划倾向等），未来再评估基于统计的自适应建议；无 Profile 时仍可正常运行。
- **规则与约束**：Profile 仅作策略倾向，不替代模型认知判断，也不构成权限边界。

#### REQ-015 — 权限、可靠持久化与审计
- **目标**：防止交接、重试、重启或并发操作导致状态损坏或越权访问。
- **范围**：严格遵循 DSH 原生 Sandbox、审批与 Provider 抽象；插件业务状态采用事务化持久化与幂等校验，记录完整审计事件。
- **规则与约束**：权限不可由模型自授，不可通过切换 Agent 绕过审批；沟通池与证据严格按 Lead Session 永久隔离；故障恢复采取保守策略（状态不确定时暂停并交由用户核验，不盲目重放）。
- **M2 实施状态**：正式业务状态由插件私有 SQLite 权威管理，作用域 Repository、单域串行命令队列、Handoff/Effect Journal、幂等 Operation Key、Stop Latch 与保守恢复已落地；迁移、故障注入、Fail Closed 与跨进程正/负例已实测。完整审批产品化、用户恢复确认与 Runtime 兜底仍属 M6。

#### REQ-016 — 用户可见角色视图、独立审批与原生集成
- **目标**：在不增加用户心智负担与 Lead 额外推理的前提下，保持协作过程透明可控。
- **范围**：按 [M7 UI/UX 设计规范](./m7-client-ui-design.md) 实现 Native-first 正式 Client：Lead 主会话、独立只读 Sidekick 面板与原生文件面板并存；模型选择、整体控制、独立审批、持久恢复、Handoff 卡片、只读折叠 Plan、运行统计与重连。
- **规则与约束**：UI-01～30 产品设计已确认，UI-31 继承 Host 操作资格；M7-A 的 Foundation 技术接缝已验证（真实浏览器 E3、非嵌套 Sandbox、同 Native Session 路由），技术架构见 [ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md)。无 Sidekick 则不显示占位；历史只读；Sidekick 折叠仍可审批；视图更新不触发模型/工具请求；永久不提供计划编辑。

#### REQ-017 — 性能与兼容性验证目标（待确认）
- **目标**：通过真实 Host 与真实模型对照实验，客观评估架构收益与兼容边界。
- **范围**：记录请求次数、角色分项 Token、缓存读写、端到端耗时、任务通过率与返工率；明确实测支持的 Host/OS/Provider 矩阵。
- **规则与约束**：不以 Mock 成功替代真实环境验证，不虚构未实测的性能提升幅度。

#### REQ-018 — 明确排除用户计划编辑（不做）
- **目标**：防止将 Agent 的内部项目管理负担转嫁给用户。
- **范围**：永远不提供任何用户修改 Global Plan、任务分工或验收标准的 UI 按钮或 API 入口；用户始终通过自然语言进行需求纠正与控制。

---

#### REQ-019 — 独立 Fusion Mode

- **原生身份**：Fusion 是原生 agent preset（内部 id `fusion`，用户可见名 `Fusion`），与 Standard、PTC、Minimal 平级；通过 `ctx.agentPresets` 注册、随 Session 头持久化、由客户端 roster 呈现与选择。
- **用户创建边界**：Hero 原生模式选择器仅在首次发送前可选 Mode；首次发送后锁定，永久不实现已有 Session 跨 Mode 转换。只创建 Lead，Sidekick 由实际委派产生，不允许直接创建或输入。详见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)（UI-21、25）。
- **独立配置面**：Mode 拥有独立的角色协议、Agent Preset 子行组合、协作工具集、模型与 Reasoning Effort 路由、Host Runtime 入口和 Client 交互入口。
- **作用边界**：Mode 只选择协作运行行为，不取代 Collaboration Coordinator 或 Session 状态服务；Communication Pool 永久以 Lead Session 为作用域，首次发送前的 Mode 选择不产生跨 Session 共享；已建立 Session 不支持 Mode 切换。
- **零侵入**：安装本插件不得改变 Standard、PTC 及其他模式的组合、工具呈现或默认行为；协作工具只能出现在 Fusion preset 作用域。
- **降级**：无 preset registry 的组合（如 shipped `headless`）中 Mode 注册行保持 pending，插件在该 profile 中呈现为“未安装该能力”，不得修改其他行。

#### REQ-020 — 原生 PTC 工具调用机制与 Handoff 终止

- **复用而非重造**：优先复用目标版本原生 PTC 执行器、`run_code` 传输、TypeScript SDK 生成、Runtime、工具注册/解析/执行、Sandbox/权限/审批与内部调用事件；不得自建 Code Mode 或第二套执行/权限体系。
- **只读呈现**：协作工具以程序内 SDK 绑定暴露，不属于可单独调用的工具；不得为了让验证简化而退回独立 Native Function Calling。
- **Handoff 终止**：`collab_handoff` 在 `run_code` 程序内被调用时，必须保证：成功后被接受的 handoff 阻止旧程序继续业务工具；源 Agent 不再产生不必要的额外模型请求；目标 Agent 在源安全边界后才启动；失败不转移控制权；重复 handoff 不创建重复 Agent；不得在工具回调内等待自身 Turn 结束。
- **证据**：外层 `run_code` 与内部的原始工具调用/结果/错误必须可按稳定身份关联并分别可观测。

## 7. 业务规则表（BR-001～037）

| 规则编号 | 规则描述 | 触发条件 | 执行结果 | 例外与边界 | 关联需求 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **BR-001** | 角色按认知能力、成本与风险分工 | Lead 评估任务处理方式 | 可自行处理或委派；双方均可规划、读写与测试 | 始终受用户原生权限约束 | REQ-001 |
| **BR-002** | Lead 与用户 Session 同逻辑生命周期 | Session 创建、恢复或新独立 Turn | 复用同一逻辑 Lead 身份 | Host 重启恢复细节待验证 | REQ-001, 010 |
| **BR-003** | 新 Batch 必须新建 Sidekick | 前批次验收通过后委派新批次 | 使用 `continue` 或 `fresh`，无跨 Batch `resume` | 同 Batch 升级、中断、返工均恢复原 Sidekick | REQ-010, 011 |
| **BR-004** | 同一生命周期内使用原生 Compaction | 达到原生上下文压力阈值 | 压缩当前 Agent，不更换身份 | 压缩失败走恢复或暂停/升级 | REQ-008, 010, 013 |
| **BR-005** | 新独立用户 Turn 首次委派新建 Sidekick | 旧独立任务结束，新任务开始 | 旧 Sidekick 不继续运行 | Steering 不算新 Turn；默认 `fresh`，允许显式 `continue` | REQ-010, 011 |
| **BR-006** | Batch 是默认控制权交接单位 | 委派包含多个 Task 的 Batch | 单个 Task 完成继续执行本批次 | 遇阻塞升级、用户中断或兜底时按规则交接 | REQ-004, 005 |
| **BR-007** | Lead 不因 Sidekick 日常执行唤醒 | 委派完成且 Sidekick 活动中 | Lead 休眠，零 LLM 请求 | 仅在有效 Handoff、用户纠正或 Runtime 兜底时唤醒 | REQ-002, 005 |
| **BR-008** | 通信池不是实时推送队列 | `communicate` 调用成功 | 存入 Pool 并返回稳定 ID，不触发 Lead 请求 | UI 可客观展示运行状态 | REQ-006 |
| **BR-009** | 允许语义重复，防止事务重复 | 相似内容多次写入或重复工具提交 | 语义不去重；可靠交接通过幂等键控制 | 幂等键绑定真实调用发生标识 | REQ-006, 015 |
| **BR-010** | 自愿交接由模型自选通信与证据 | 模型发起 `handoff` | 仅注入指定记录与必要交接信息 | 强制交接仅附客观触发证据与 Pool 检索入口 | REQ-006, 007, 013 |
| **BR-011** | 证据必须可溯源并标明完整性 | 引用已完成 Tool Call | 传递成对调用与结果；截断或缺失需明确标识 | 未完成调用仅作运行状态，不可作验收证据 | REQ-007, 008 |
| **BR-012** | 历史记录按需检索 | 原记录不在当前窗口或需更多事实 | Search/Query 按权限与预算分页返回 | 越权拒绝；已剪枝内容如实返回不可用 | REQ-008, 015 |
| **BR-013** | 续接全文默认不进入 Lead 上下文 | Sidekick 完成提交 Continuation | Runtime 持久化；Lead 仅收到 `continuationRef` | Lead 可通过受控接口按需读取 | REQ-011 |
| **BR-014** | 续接材料仅作参考数据 | `continue` 委派新 Sidekick | 最新用户约束与委派指令优先 | `fresh` 不加载任何前任实现判断 | REQ-011, 015 |
| **BR-015** | 中断不等待整批旧任务完成 | 用户纠正触发 `interrupt` | 旧版本失效；当前操作收敛至安全边界后接收修订 | 不可安全取消的操作需如实记录并协调 | REQ-009 |
| **BR-016** | 推理控制与共享写入严格隔离（候选） | 用户介入或状态切换时 | 协调在途操作与写入资格，禁止过期副作用写入 | 不承诺监管任意外部孤儿进程 | REQ-009, 015 |
| **BR-017** | 用户暂停、整体 Stop 与撤权绝对优先 | 收到明确控制指令 | Runtime 直接生效并写 Stop Latch，不等模型批准 | 无法确认收敛时标为不确定并冻结 | REQ-009, 013, 015 |
| **BR-018** | 安全授权与认知升级严格分离 | 权限不足、审批等待、限流或预算耗尽 | 走原生审批/重试/暂停，不当作认知升级 | 已授权替代方案方可使用 | REQ-013, 015 |
| **BR-019** | 持续停滞才触发兜底（候选细则） | 客观等价失败或循环持续 | 先提醒，持续无进展再强制交接 | 只读探索、不同假设实验、单纯耗时长不算停滞 | REQ-013 |
| **BR-020** | 执行完成与验收通过分别记录 | Sidekick 完成 Batch | Lead 核对原退出标准与真实单测证据 | 不足可亲自修复或恢复原 Sidekick 返工 | REQ-012 |
| **BR-021** | 全部批次完成后进行整体验收 | 所有必要 Batch 处理完毕 | Lead 核对整体需求、集成结果与退出标准 | 未验证项严禁宣称通过 | REQ-012 |
| **BR-022** | Global Plan 独立于原生 Todo | 需要结构化全局状态 | 插件自有存储维护角色分工、依赖与版本 | Sidekick 局部计划可使用原生工具 | REQ-003 |
| **BR-023** | 永久不提供用户编辑 Plan 入口 | 用户需要修改目标或顺序 | 通过自然语言纠正，由 Lead 内部修订 | 只读展示待定；编辑功能永久排除 | REQ-002, 018 |
| **BR-024** | 可预期业务错误以原生 Tool Result 返回 | 工具参数、校验或引用失败 | 返回结构化错误，由模型决定重试或调整 | `handoff` 失败绝不切换控制权 | REQ-006, 007, 015 |
| **BR-025** | 保持稳定的工具 Schema 与提示词前缀 | 初始化 Agent 上下文 | 固定结构化指引；动态数据通过消息/工具传递 | 避免破坏各 Provider 缓存前缀 | REQ-006, 017 |
| **BR-026** | 阶段授权边界约束 | 进入新实施或收费实验阶段 | 须先完成前置评审或获得明确授权 | 历史阶段授权记录保留 | REQ-017 |
| **BR-027** | 同 Batch 验收失败返工恢复原 Sidekick | Lead 决定不亲自修复而回交返工 | 恢复待验收期间保留的原逻辑 Sidekick | 真正的新 Batch 仍新建 Sidekick | REQ-010, 012 |
| **BR-028** | 跨独立 Turn 默认 `fresh`，显式 `continue` 可继承 | 新独立 Turn 首次委派 | 始终新建 Sidekick；仅在显式合法引用时注入 | 引用受作用域与留存权限限制 | REQ-010, 011 |
| **BR-029** | 最终交付说明必须由 Lead 输出 | 全局整体验收结束 | Lead 汇总实际成果与验收结论交付用户 | 运行期间不产生持续进度汇报 | REQ-002, 012, 016 |
| **BR-030** | 强制 Handoff 仅附客观触发证据与检索入口 | Runtime 触发强制交接 | Lead 自主按需查询 Pool，不全池自动注入 | 触发阈值由真实轨迹实验校准 | REQ-005, 013 |
| **BR-031** | 用户中断废弃 Batch 后不恢复原 Sidekick | 确认废弃或替代当前 Batch | 安全结束原 Sidekick；若有替代任务则新建 | 全任务取消时不新建无任务 Agent | REQ-009, 010 |
| **BR-032** | 缺失或过期续接引用自动回退 `fresh` | `continue` 初始化发现引用失效 | 新建 Sidekick 且不注入旧材料，记录回退原因 | 权限拒绝错误不得借回退绕过 | REQ-011, 015 |
| **BR-033** | Sidekick 返工完成重新生成 Continuation | 原 Batch 返工结束重新交接 | 生成新版 Continuation，旧版本失效 | Lead 亲自修复采用增量追加（BR-036） | REQ-011, 012 |
| **BR-034** | 用户可见独立角色视图与视觉状态 | 角色活动或等待审批状态变化 | UI 视觉区分 Lead/Sidekick，Sidekick 执行直接可见 | 具体布局与展示粒度经评审后确定 | REQ-002, 016 |
| **BR-035** | Runtime 检测机制与阈值由实验校准 | 真实模型轨迹实验阶段 | 评估误报、漏报与干预成本后再冻结参数 | 当前保留候选，不预设硬编码生产阈值 | REQ-013, 017 |
| **BR-036** | Lead 亲自修复后采用增量补充组装 | Lead 修复且后续有新 Sidekick | Runtime 将修复补充追加至下一 Sidekick System Prompt | 最新修复事实优先；`fresh` 不自动加载旧续接 | REQ-011, 012, 015 |
| **BR-037** | 具体 UI 布局在接口验证后最终决策 | 基础扩展接口与事件验证完成 | 依据实测能力评审并定稿视觉布局 | 角色分离、Sidekick 可见与无计划编辑原则不变 | REQ-016, 017 |

---

## 8. 控制流转与状态转换

> **关键区分**：一个**逻辑 Sidekick** 在同一 Batch 内可以经历多个**原生 Agent Turn**。正常的 Completion Handoff 会结束发送方当前的原生运行，但会保留其逻辑身份直至该 Batch 被 Lead 验收通过或被废弃。

### 8.1 核心控制流转图

```mermaid
flowchart TD
    U[用户提出任务] --> L[Lead 活动：需求对齐 / 决策 / 直接处理]
    L -->|简单任务无需委派| G[Lead 完成或整体验收交付]
    L -->|委派新 Batch| S[新建 Sidekick：Lead 进入休眠]
    S -->|普通工具 / communicate / Task 更新| S
    S -->|Batch 内升级或 Runtime 兜底| H[合法交接 / 操作安全收敛]
    H --> D[Lead 解决阻塞]
    D -->|交还同一 Batch| S
    S -->|Batch 完成交接| A[Lead 轻量验收]
    A -->|验收失败：回交原 Sidekick 返工| S
    A -->|验收失败：Lead 直接修复后复验| A
    A -->|验收通过，仍有后续任务| L
    A -->|全部必要批次验收通过| G
    S -->|用户中途纠正| I[限制旧操作并唤醒 Lead]
    I -->|Interrupt Handoff：修订同一 Batch| S
    I -->|废弃 Batch：安全结束原 Sidekick| L
    G --> E[当前任务结束：保留逻辑 Lead]
    E -->|新的独立 User Turn| L
    S -->|用户 Stop / 外部条件不足| P[暂停或停止]
    L -->|用户 Stop / 外部条件不足| P
```

### 8.2 关键状态流转说明

| 实体 | 状态流转 | 触发条件 | 发起/控制方 | 关键副作用与约束 |
| :--- | :--- | :--- | :--- | :--- |
| **Agent** | Lead 未创建 → 活动 | 用户 Session 初始化/恢复 | Runtime | 绑定持久逻辑身份，装载授权与模型路由 |
| **Agent** | Lead 活动 → 休眠；新 Sidekick → 活动 | 有效新 Batch 委派 | Lead + Runtime | 创建新原生 Session，组装任务与可选续接；正常仅 Sidekick 推理 |
| **Agent** | Sidekick 活动 → 活动 | `communicate` / 进度更新 / 普通工具 | Sidekick | 仅写池记录或局部状态，绝不唤醒 Lead |
| **Agent/Batch** | 执行中 → 等待决策（Sidekick 休眠，Lead 活动） | 有效 `escalate` 或确定性强制交接 | Sidekick 或 Runtime | 安全收敛并交付证据；保留同一 Batch 与逻辑 Sidekick |
| **Agent/Batch** | 等待决策 → 执行中（Lead 休眠，Sidekick 活动） | Lead 决策或修复后交还 | Lead + Runtime | 向原 Sidekick 追加决策并恢复（非跨 Batch `resume`） |
| **Agent/Batch** | 执行中 → 中断中 → 执行中 / 已废弃 | 用户中途纠正 | 用户 / Lead / Runtime | 阻止旧版后续副作用；同 Batch 修订恢复原 Sidekick，废弃则安全结束并新建替代 Batch |
| **Batch** | 执行中 → 待验收 | 有效 Completion Handoff | Sidekick + Runtime | 联合持久化 Continuation，交付选定证据；保留原 Sidekick 待验收 |
| **Batch** | 待验收 → 已验收 / 待修复 | Lead 核对退出条件与测试证据 | Lead | 通过则终结该 Batch Sidekick；不通过可亲自修复或恢复原 Sidekick 返工 |
| **Batch** | 待修复 → 执行中 → 待验收 | 返工完成或 Lead 修复复验 | Sidekick / Lead | Sidekick 返工结束须重新生成 Continuation；受影响条件须复验 |
| **Plan** | 待执行 → 进行中 → 待整体验收 → 已验收 | 任务启动至全部批次通过 | Lead | 核对全局退出条件；待验证不算通过；由 Lead 输出最终交付说明 |
| **Plan/Agent** | 任一活动态 → 暂停 / 已停止 | 用户 Stop、取消或外部故障 | Runtime | 写 Stop Latch，撤销待审批，不自动恢复；不确定副作用标为 `uncertain` |
| **Handoff** | 待提交 → 已持久化 → 等待安全边界 → 已交付 | 合法工具请求与安全收敛 | Runtime | 严格幂等与顺序控制，禁止重复切换 owner |

---

## 9. 非功能需求（NFR-01～10）

| 编号 | 质量属性 | 核心要求 | 验证与度量方向 |
| :--- | :--- | :--- | :--- |
| **NFR-01** | **性能** | 默认串行、不因通信或进度唤醒 Lead；常规工具与通信同批；无第三摘要模型 | 按角色与用途统计 LLM 请求数、Handoff 延迟、端到端耗时、Token 消耗 |
| **NFR-02** | **上下文与缓存** | 保持角色稳定的 System Prompt 与工具 Schema；不动态拼接全池；选定证据受预算限制 | 真实缓存读写 Token（无字段记 N/A）、上下文容量、Compaction 次数、冷启动成本 |
| **NFR-03** | **权限** | 严格遵循 DSH 原生 Sandbox、审批、工作区授权与工具 Scope；独立 Sidekick 审批 | 越权查询负例、审批 allow/deny/撤权负例；切换角色绝不提升权限 |
| **NFR-04** | **安全** | 每域单执行 owner、过期 epoch/待审批取消、数据注入不提权、异常安全暂停 | 并发与中断测试、恶意工具输出注入测试、保守故障收敛（不承诺监管任意外部进程） |
| **NFR-05** | **审计** | 记录身份、版本、决策、交接原因、选定引用、状态转移、测试结论与审批决议 | 全链路事件可追溯、重复提交幂等验证、日志默认脱敏 |
| **NFR-06** | **兼容性** | 优先使用锁定 DSH 版本的公共扩展点，不改上游源码；支持独立模型与推理强度 | 明确实测平台矩阵（优先 macOS Web/Headless），未实测平台（如远端/Windows）不虚假承诺 |
| **NFR-07** | **可靠性** | 业务工具错误可恢复；交接事务幂等；崩溃后状态可恢复或进入保守暂停 | 故障注入、崩溃重启恢复、禁止盲目重放未知副作用 |
| **NFR-08** | **数据保留** | 同域历史在授权与留存政策内可检索；缺失/剪枝如实标识；严格禁止跨 Session 共享 | 压缩/剪枝/清理/删除测试；留存期限与配额策略待评审确定 |
| **NFR-09** | **可维护性** | 不自研 Agent Loop 或 Compaction；模块边界清晰，原生接口差异收敛于适配层 | 模块依赖检查、原生测试覆盖度与可重复运行 |
| **NFR-10** | **用户体验** | 简短需求重述、自然语言纠正、角色独立视图与视觉状态、整体 Stop、无计划编辑 | 交互闭环验证；UI 刷新/重连绝不触发额外模型请求 |

---

## 10. 设计决策日志（DEC-001～053）

> 本节的 48 条设计决策已整体迁入决策记录，作为立项决策基线固化：[ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)。
>
> 各决策的效力状态（已确认 / 已更新 / 候选 / 历史记录 / 被替代）与完整内容以该 ADR 为唯一真源；本文档与验收标准仅通过 `DEC-###` 编号引用，不再重复维护决策正文。
>
> M1 新增的 DEC-049～052 固化于实施期 ADR：
>
> - **DEC-049**：采用独立 Fusion Mode（原生 agent preset 程序化注册），禁止在既有模式内做成双 Agent 开关；见 [ADR-0002](../decisions/ADR-0002-fusion-mode-as-native-agent-preset.md)。
> - **DEC-050**：Lead/Sidekick 统一复用原生 PTC 机制，`collab_*` 只以 SDK 绑定暴露；见 [ADR-0003](../decisions/ADR-0003-native-ptc-and-handoff-termination.md)。
> - **DEC-051**：Handoff 采用“工具成功 + concludeTurn + 外层 root `tools/result` 提交 + 单调 guard”的两阶段终止合同；见 ADR-0003。
> - **DEC-052**：Sidekick 独立审批通过恢复原生 `ask` 策略 + 原生 UI 实现；out-of-tree 客户端不新增 Remote endpoint，正式 UI 待 M7；见 [ADR-0004](../decisions/ADR-0004-sidekick-independent-approval.md) 与 [ADR-0006](../decisions/ADR-0006-client-extension-surface.md)。
> - **DEC-053**：M7 Native-first Client 产品设计基线与用户控制边界，见 [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)；UI-01～31 详见 [M7 UI/UX 设计规范](./m7-client-ui-design.md)。产品设计已确认，技术接缝仍待 M7-A，不宣称正式 UI 已实现。

---

## 11. 开放问题清单（OQ-001～030）

> 完整追踪矩阵与责任里程碑映射见 [dsh-fusion-mode-traceability.md](../reference/dsh-fusion-mode-traceability.md)；验收标准见 [dsh-fusion-mode-acceptance.md](./dsh-fusion-mode-acceptance.md)。

| 问题编号 | 描述 | 影响 | 当前状态 |
| :--- | :--- | :--- | :--- |
| **OQ-001** | 在 DSH `0.2.2-rc.5` 基线上验证原生子 Agent 生命周期与逻辑 Lead 绑定；rc.1 仅有历史组合/生命周期记录，当前不作为支持依据 | 架构可行性、恢复 | 已验证（M3，rc.5） |
| **OQ-002** | 跨 Provider 路由、推理强度、同响应多工具调用能力及 `communicate` 实际轮次成本 | 通信成本、兼容性 | 已验证（脚本化 Adapter）；真实 Provider 留 M9 |
| **OQ-003** | `concludeTurn`/`exclusive` 行为、同批未完成工具处理及源 Turn 安全结束边界 | 交接关键路径 | 已验证（M1+M3 真实 Host） |
| **OQ-004** | `collab_*` 工具最小命名与 Schema、同批调用与失败重试语义 | 接口复杂度、容错 | 待讨论 |
| **OQ-005** | 用户纠正到中断生效前在途操作（模型/工具/审批）的安全收敛机制 | 一致性、时延、安全 | 已验证（M6；真实 Web Steering/Stop/Pause） |
| **OQ-006** | 原生 Session 事件留存、剪枝后真实证据可用性与历史回填机制 | 证据完整性、存储 | 部分验证（M4）：真实 `tool/call`/`tool/result` 与 `tool/ptc-dispatch*` 已持久索引，重启后可查询已持久化证据，截断/剪枝/不可用以显式完整性标识；原生全量历史回填受 rc.5 未装配 `ctx.sessionQuery` 限制，留存与清理策略仍待 OQ-010 |
| **OQ-007** | 非直接前任及更早 Turn 的续接引用范围、查询分页与预算超限处理（跨 Session 已永久禁止） | 上下文成本、权限 | 部分验证（M4）：作用域引用、keyset 分页与单一 UTF-8 预算已实现，`continue` 只接受可证明的同域合法材料；更早历史通过检索工具按需读取，非直接前任/更早 Turn 的接受口径与真实模型选取质量仍待评审与 M9 |
| **OQ-008** | Global Plan 最小字段、任务快照、更新原子性与防过期写入机制 | 任务状态一致性 | 待讨论 |
| **OQ-009** | 简单任务免建 Global Plan 的判定边界与延期验收项政策 | 过度规划与验收 | 待讨论 |
| **OQ-010** | 历史数据留存期限、配额、敏感数据清理、续接版本有效性及重启恢复细节 | 数据、审计、恢复 | 部分验证（M4）：Continuation 版本有效性（candidate/valid/superseded/expired/revoked）、默认无期限（可配置 TTL）与重启后的持久状态已实现；留存期限、配额与敏感数据清理仍未决策，真实长期运行行为留待 M9 |
| **OQ-011** | 是否在界面提供只读 Global Plan 展示（编辑功能永久排除） | UI 范围与交互 | **已关闭（产品决策）**：默认折叠，仅已完成/全部数量，无进度条；实现待 M7（UI-13、30） |
| **OQ-012** | Model Pair Profile 是否纳入当前范围及默认值设定 | 配置范围与性能 | 待讨论 |
| **OQ-013** | 强制 Handoff 上下文策略（已确认仅提供客观触发证据与 Pool 检索入口） | 兜底证据成本 | **已关闭** |
| **OQ-014** | 量化成功阈值、真实模型组合、基准任务、预算与同等对照条件 | 性能结论可信度 | 待讨论 |
| **OQ-015** | 实际支持的 Host/OS/Provider 矩阵（SSH/WSL/multi-root）与许可证合规范围 | 兼容性、实施成本 | 待讨论 |
| **OQ-016** | 共享写入协调机制与权限撤销的保守处理 | 严重安全与竞态 | 单写者锁与 M6 权限撤回/审批取消已验证；发布级平台覆盖留 M8 |
| **OQ-017** | 批次验收失败返工策略（已确认恢复原 Sidekick） | 生命周期、状态机 | **已关闭** |
| **OQ-018** | 新独立 Turn 续接策略（已确认默认 `fresh`，允许显式 `continue`） | Turn 隔离、迁移 | **已关闭** |
| **OQ-019** | 最终交付说明输出方（已确认由 Lead 输出） | 用户交互出口 | **已关闭** |
| **OQ-020** | npm 包名 `dsh-fusion-mode` 可用（2026-11-28 查询 registry 返回 404，无同名包）；包名与仓库地址已写入 `package.json`。负责人与各阶段启动授权由 `DEP-005` 立项流程跟踪 | 项目治理与排期 | **已关闭** |
| **OQ-021** | 整体验收失败后的重开范围及延期证据与工作区快照的关联方式 | 全局质量 | 待讨论 |
| **OQ-022** | 用户中断废弃 Batch 后的处理（已确认安全结束原 Sidekick 并新建替代） | 生命周期一致性 | **已关闭** |
| **OQ-023** | 失效续接处理与返工重生成（已确认回退 `fresh` 与重生成） | 知识迁移、权限 | **已关闭** |
| **OQ-024** | 角色活动状态展示方式（已确认视图分离与视觉区分） | 用户交互与 UI | **已关闭** |
| **OQ-025** | Runtime 停滞检测机制、等价失败指纹与触发阈值校准 | 兜底准确性与成本 | 机制已验证（M6）；真实模型阈值校准留 M9 |
| **OQ-026** | Lead 修复后知识同步（已确认增量补充追加；历史引用范围归 OQ-007/010） | 知识一致性 | **已关闭（产品规则）** |
| **OQ-027** | 角色分离视图的具体布局、视觉状态、并发与工具流展示粒度 | UI 设计与集成 | **已关闭（产品决策）**：A2、Native-first、只读 Sidekick；公开接口及实现验证待 M7-A/G7 |
| **OQ-028** | 原生审批面板对后台子会话的跨会话聚合方式（原生 `ui-approval` 只按发起会话渲染） | 独立审批可用性 | 产品设计已确认（原生 Approval UI 优先，Lead 可见，原始 Sidekick 身份不变）；M6 命令机制已验证；跨会话聚合/黄点接缝仍待 M7-A/G7 |
| **OQ-029** | 正式 Fusion UI（角色视图、Stop 控件、审批入口）的布局与交互；out-of-tree 客户端不能新增 Remote endpoint | 客户端集成 | 产品设计已确认（UI-01～31）；结构化 Projection 与原生扩展能力仍待 M7-A/G7，不新增 Remote endpoint |
| **OQ-030** | 插件私有 SQLite 与 `dsh-storage-domain` 的关系及 M2 领域 Schema 迁移路径 | 持久化架构 | M2 决定 |

---

## 12. 技术假设清单（ASM-001～014）与调研边界

### 12.1 核心技术假设

| 假设编号 | 假设内容 | 推翻后的影响 | 当前证据与验证方向 |
| :--- | :--- | :--- | :--- |
| **ASM-001** | 原生独立 Agent 能以不同模型/effort 运行并维持 Session 隔离 | 需调整生命周期或路由方案 | M3：双角色独立 model/effort 由真实 Adapter 请求与持久快照验证；真实模型行为留 M9 |
| **ASM-002** | Lead 可休眠并在 Handoff 后恢复，保持逻辑 Session 身份 | 休眠收益或同 Session 体验受损 | M3：Lead 跨 UserTask/重载身份、Sidekick 同批 resume 与休眠零请求已验证 |
| **ASM-003** | 可选 `communicate` 与普通工具可在同一响应批次执行 | 可能增加额外模型轮次 | M4：E2 中同一 `run_code` 程序内先调用普通工具再 `collab_communicate`，两者均产生真实结果且不唤醒 Lead；真实模型主动同批使用率仍待 M9 |
| **ASM-004** | `concludeTurn`/`exclusive` 支持正常 Handoff 且无额外发送方请求 | 需设计替代控制流 | M3：E2/E3 断言安全边界后启动目标、源不再发请求、失败不切权 |
| **ASM-005** | 原生事件与 Projection 可支持自有数据与可靠引用 | 需构建最小额外持久化层 | M3：SQLite 状态权威 + 原生 Session 事件双权威投影已验证（视图/刷新） |
| **ASM-006** | 原生压缩后仍可检索持久化通信及保留的原始工具证据 | 证据丢失，需额外 artifact 存储 | M4：E2 双角色真实原生 Compaction（`compaction/start`/`compaction/end`）后 Session 身份不变，压缩前持久化的通信与原始工具证据仍可检索；剪枝后原文不可恢复但显式标识为 `pruned`/`unavailable`；真实模型轨迹下的留存与成本仍待 M9 |
| **ASM-007** | 用户纠正时可安全中断同 Batch Sidekick 并由 Lead 接管 | 中断语义或 Host 集成需调整 | M3：Stop Latch、在途取消与不自动恢复已验证；正式控件留 M7 |
| **ASM-008** | 原生权限与 Provider 可作为安全基础且无需修改上游 | 存在安全阻塞或需上游提议 | M1 接口已通（原生 ask + answerer），M3 未回归破坏；M6 命令式最小操作面已可用；正式聚合 UI 留 M7，不再是阻塞 |
| **ASM-009** | `continue` 换 Agent 在 Batch 边界的冷启动开销可接受 | 速度、成本或质量退化 | M4：`continue` 解析、激活上下文快照与 System Prompt 装配机制已验证（E2 真实请求含 Continuation 与 Lead 修复补充）；冷启动耗时、Token 成本与质量无对照数据，待 M9 |
| **ASM-010** | 模型在 Handoff 时能自主选取足够的 Pool 与原始证据 | 关键证据可能遗漏 | M4：通信池与原始证据的 Search/Query 工具、作用域引用、状态/完整性区分已可用；真实模型任务中的漏检率与选择质量仍待 M9 |
| **ASM-011** | 固定工具 Schema 与 System Prompt 能维持相对稳定的缓存前缀 | 缓存命中下降、成本增加 | M4：激活材料以固定 `fusion:activation-context` 段（`order` 9010）在首次请求前注册一次，内容哈希固定、同批 resume 不重复注入；真实 Provider 的 cache read/write 仍待 M9 |
| **ASM-012** | 普通通信工具业务错误可作为 Tool Result 返回而不终止主循环 | 容错与协议需修订 | M3：投递/边界失败与非法 Handoff 负例已验证 |
| **ASM-013** | Lead 轻量验收与全局整体验收能在减少复审的同时维持质量 | 需调整审查深度与测试策略 | M3：脚本化验收主链可运行；真实模型质量评估留 M9 |
| **ASM-014** | 模型组合默认画像能提供有效策略倾向（若采用） | 配置无益或误导委派 | 候选假设，延后评估 |

### 12.2 前期调研边界说明

- **版本兼容差异**：此前静态审查的 `dsh-model-fusion` 快照（v0.2.12）依赖 DSH `0.2.2-rc.5`（peer 约束 `<0.2.3-0`），与当前开发 Pin 相同；但本项目仍不将 Fusion 作为运行时依赖，仅作架构与测试模式参考。P0 阶段曾以 `0.2.3-alpha.2` 为基线，其结论不直接迁移到当前基线；若复用代码须严格核对 Apache-2.0 许可与 NOTICE。
- **历史基线数据说明**：Fusion 自报实验中出现过“低价模型组合总延迟反而显著高于高价单模型”的现象（如 Astra + GLM5.3Flash 耗时 8.3h vs 单 Astra 1.6h），这仅说明“便宜模型不保证整体更快”，不能作为本项目实测指标。
- **动态标题插件核对结论**：DSH 实验性 `session-titles-bundle` 是通过独立辅助请求生成单行标题，并非在主响应中附加 JSON 字段；本插件的 `communicate` 原生工具为独立设计，不依赖该机制。

---

## 13. 风险与依赖（RSK-001～019、DEP-001～005）

### 13.1 主要风险清单

| 编号 | 风险描述 | 影响 | 概率 | 应对措施 |
| :--- | :--- | :--- | :--- | :--- |
| **RSK-001** | 目标 DSH 版本 API 变动导致扩展失效 | 高 | 中 | 锁定具体 commit，差异收敛于 `dsh-adapters` 层 |
| **RSK-002** | 通信工具单独调用或 Handoff 产生额外推理轮次 | 高 | 中 | 实测同批调用行为，验证 `concludeTurn` 无额外请求 |
| **RSK-003** | Compaction、剪枝或清理导致关键验收证据丢失 | 高 | 中 | 独立索引并按需保存 artifact，缺失/截断明确标识 |
| **RSK-004** | 模型交接时漏选重要通信或产生自我确认偏差 | 高 | 中 | 保留 Pool 全量可查能力、Lead 独立核对退出条件 |
| **RSK-005** | 中断期间过期 Tool Call 或后台操作继续写入 | 高 | 中至高 | `epoch`/`revision` 栅栏、原生取消与等待安全边界 |
| **RSK-006** | Handoff 部分提交或崩溃重试导致重复唤醒/副作用 | 高 | 中 | 短事务持久化、幂等键、effect 回执核对与不确定暂停 |
| **RSK-007** | 每 Batch 新建导致缓存冷启动与重复探索增加 | 中至高 | 中 | 精简 `continue` 注入、合理 Batch 粒度、真实模型对照 |
| **RSK-008** | Runtime 停滞检测误判正常探索或放过死循环 | 中至高 | 中 | 基于等价失败指纹，先提醒后升级，参数经真实轨迹校准 |
| **RSK-009** | 认知升级在 Lead 与 Sidekick 间反复 Ping-Pong | 中 | 中 | 记录同一阻塞交接次数，必要时切换策略或暂停 |
| **RSK-010** | 跨 Session 证据泄露、工具注入或续接提权 | 高 | 中 | 永久 Session 域隔离、严格 ACL、续接仅作不可信参考数据 |
| **RSK-011** | 本地文件系统假设（realpath/FS）绕过远端 Provider | 高 | 中 | 所有工作区操作强制走 DSH 原生 Provider/Sandbox |
| **RSK-012** | 模型虚报测试通过，轻量验收漏检缺陷 | 高 | 中 | 强制绑定真实工具结果证据、必要时重跑与全局整体验收 |
| **RSK-013** | Global Plan 与实际执行脱节或并发写导致陈旧状态 | 中至高 | 中 | 稳定 Task ID、不可变 Batch 快照与串行命令事务 |
| **RSK-014** | Profile 参数增加复杂度却无性能收益 | 中 | 未知 | 初始仅提供基础路由，无 Profile 亦可正常运行 |
| **RSK-015** | 误将静态测试或 mock 结果当作真实模型普遍收益 | 高 | 中 | 严格区分测试层级，真实收益必须由独立授权的真模型对照证明 |
| **RSK-016** | 角色交互不透明或计划过长增加用户负担 | 中 | 低至中 | 仅简短重述、视图分离与视觉状态、永久禁止计划编辑 |
| **RSK-017** | 非嵌套宿主环境限制（如开发机本身处于 macOS seatbelt）导致 Sandbox 强制路径无法在本地验证 | 中 | 中 | 区分“接口验证”与“强制验证”；强制路径在非嵌套 CI 环境重跑，不以 danger-full-access 结果冒充 |
| **RSK-018** | out-of-tree 客户端不能新增 Remote endpoint / forwarded 事件，限制正式 Fusion UI 与审批聚合 | 中至高 | 高 | 整体 Stop/Pause/Resume 与审批决议一律经 M6 已验证的可信 Host 控制命令（`ctx.commands.register` / `remote.commands.execute`）由 Host 协作域事务处理，不再使用客户端组合 cancel/interrupt；原生 ApprovalService/Sandbox 仍是唯一执行与权限权威；客户端只读数据走原生 Session Projection。需要更优体验时提交最小上游接口 ADR，不得新增 Remote endpoint/forwarded 事件 |
| **RSK-019** | Fusion 与 `fusion-sidekick` preset 出现在客户端 roster（Custom 分组），可能造成用户困惑 | 低 | 中 | M7 产品边界已确认：Hero 仅提供用户可创建的 Fusion，Sidekick 不得直接创建/交互；原生 roster 接缝待验证 |

### 13.2 核心外部依赖

| 编号 | 依赖项 | 用途 | 状态 |
| :--- | :--- | :--- | :--- |
| **DEP-001** | DSH 原生 Agent/Subagent、Session、LLM Adapter、工具注册/权限/取消/Compaction 接口 | 核心运行底座 | 需在锁定版本上逐项验证 |
| **DEP-002** | `dsh-model-fusion` 原生测试与实现参考（Apache-2.0） | 测试写法参考与合规核对 | 仅作参考，不作运行时依赖 |
| **DEP-003** | 真实 DSH Host、Provider 模型额度与缓存/Token 计量指标 | 端到端与性能验证 | 需独立授权与预算 |
| **DEP-004** | `multi-root-workspace`、SSH/WSL 等远端 Provider 插件 | 跨平台兼容矩阵 | 暂不作为初始强制范围 |
| **DEP-005** | 项目立项确认（负责人、各阶段启动批准；npm 包名可用性已于 2026-11-28 验证，仓库可用性待确认） | 项目治理与推进 | 待确认 |

---

## 14. 变更与讨论演进索引

### 14.1 关键方案演进记录（CHG-001～026）

| 变更编号 | 变更内容 | 原因 | 关联需求/决策 |
| :--- | :--- | :--- | :--- |
| **CHG-001** | 从单 Agent 共享轨迹投影调整为双 Agent 上下文隔离 | 避免长程执行信息直接污染 Lead 上下文 | REQ-001；DEC-002, 028 |
| **CHG-002** | 从自动增量重要性筛选改为模型交接时按需选取 | 信息重要性在产生时不可预判，避免额外摘要 LLM | REQ-006, 007；DEC-013, 029 |
| **CHG-003** | 纠正对动态标题插件的理解（实为独立辅助请求） | 源码核对确认 JSON 为输入而非主响应附加字段 | DEC-012, 029；ASM-005 |
| **CHG-004** | 明确 Lead/Sidekick 为认知能力分工而非固定工种 | 结合实际开发体验，允许双方在授权内灵活操作 | REQ-001, 012；DEC-001, 003 |
| **CHG-005** | 确立 Hybrid 调度与 Lead 休眠机制 | 避免通信池增长频繁唤醒 Lead | REQ-005, 009, 013；DEC-010, 011 |
| **CHG-006** | 引入 Interrupt Handoff，不等旧 Revision 完成 | 及时响应用户中途纠正 | REQ-009；DEC-016, 017 |
| **CHG-007** | 确立 `Global Plan → Batch → Task` 三层结构 | 解耦计划粒度与交接粒度 | REQ-003, 004；DEC-008, 009 |
| **CHG-008** | 确立批次轻量验收 + 全局整体验收，Lead 可自修 | 减少重复深度审查与强制返工 | REQ-012；DEC-003, 021 |
| **CHG-009** | 采用插件自有 Global Plan，不用原生 Todo 维护全局 | 需要角色分工、依赖与版本等独立字段 | REQ-003；DEC-006 |
| **CHG-010** | 永久排除用户编辑计划，Lead 仅简短重述需求 | 不向用户转嫁项目管理负担 | REQ-002, 018；DEC-004, 005 |
| **CHG-011** | Lead 持久、新 Turn 新建 Sidekick、移除跨 Batch `resume` | 简化生命周期与策略选择 | REQ-010, 011；DEC-018, 019, 030 |
| **CHG-012** | 同生命周期用原生 Compaction，新生命周期用 `continue` | 明确两种上下文管理机制的边界 | REQ-008, 010, 011；DEC-018, 019, 020 |
| **CHG-013** | 通信收敛为 `communicate` 工具、Pool 检索与稳定前缀 | 复用原生工具容错并保护缓存前缀 | REQ-006, 007, 008；DEC-012, 013, 014, 029 |
| **CHG-014** | Continuation 由前任生成、框架存 ref 并直接组装 | 避免 Lead 二次总结丢失实现细节 | REQ-011；DEC-020 |
| **CHG-015** | 确立先收敛需求基线再推进技术验证的阶段治理 | 避免在需求未对齐前盲目实现 | REQ-017；DEC-026, 027 |
| **CHG-016** | 确认同 Batch 验收失败返工恢复原 Sidekick | 保留实现上下文，区分完成与验收终态 | REQ-010, 012；DEC-031 |
| **CHG-017** | 确认新独立 Turn 默认 `fresh`，允许显式 `continue` | 兼顾 Turn 隔离与选择性知识复用 | REQ-010, 011；DEC-032 |
| **CHG-018** | 确认最终交付说明由 Lead 输出 | 与全局验收职责一致 | REQ-002, 016；DEC-033 |
| **CHG-019** | 确认强制交接仅附客观触发证据与 Pool 检索入口 | 防止异常时全池注入导致上下文爆炸 | REQ-005, 013；DEC-034 |
| **CHG-020** | 确认用户中断废弃 Batch 后新建 Sidekick | 严格区分废弃与同 Batch 修订 | REQ-009, 010；DEC-035 |
| **CHG-021** | 确认失效续接回退 `fresh`，返工后重新生成 Continuation | 避免额外往返与旧知识污染 | REQ-011, 012, 015；DEC-036 |
| **CHG-022** | 确认 Lead/Sidekick 视图分离、视觉区分与 Sidekick 可见 | 直观展示执行者且不唤醒 Lead | REQ-002, 016；DEC-037 |
| **CHG-023** | 确认 Runtime 检测与阈值由真实实验校准 | 不冻结未经实测的参数 | REQ-013, 017；DEC-038, 046 |
| **CHG-024** | 确认 Lead 修复后增量追加至下一 Sidekick System Prompt | 保留前任知识并同步最新修复事实 | REQ-011, 012, 015；DEC-039 |
| **CHG-025** | 确认具体 UI 布局在接口验证后决策；后续补充 DEC-041～048 | 基于真实扩展能力设计 UI，并补齐安全/隔离/审批规则 | REQ-002, 015, 016；DEC-040～048 |
| **CHG-026** | 将产品形态明确为独立 Fusion Mode，并把工具调用方式统一为原生 PTC；M1 据此新增 REQ-019/020、DEC-049～052、ADR-0002～0006 | 维护者明确产品授权；M1 在 pin `0.2.2-rc.5` 上验证原生 preset/PTC/审批/客户端接口 | REQ-019, 020；DEC-049～052 |

### 14.2 讨论主题索引（DISC-01～15）

| 主题编号 | 讨论议题 | 核心结论摘要 | 关联决策 |
| :--- | :--- | :--- | :--- |
| **DISC-01** | Fusion 调研与优缺点分析 | 借鉴子 Agent 与测试基础，不照搬只读限制、长驻 Worker 与本地 FS 假设 | DEC-001, 002, 025 |
| **DISC-02** | 共享 vs 隔离架构对比 | 明确放弃单 Loop 共享轨迹，坚持双独立 Agent 隔离 | DEC-002, 025, 028 |
| **DISC-03** | 长程上下文开销与重要性判断 | 推迟重要性判断至交接时刻，采用 Pool + 按需选取 | DEC-002, 013, 014, 029 |
| **DISC-04** | 动态标题源码与旁路通信调研 | 明确旁路事件参考边界，确立自主原生工具通信方向 | DEC-012, 029 |
| **DISC-05** | 纠正单 Agent 误解与角色定义 | 重申双 Agent 隔离与非固定工种原则 | DEC-001, 002, 003, 028 |
| **DISC-06** | Hybrid 调度、休眠与通信池语义 | 模型主动为主、Runtime 兜底、Lead 休眠、池不即时唤醒 | DEC-010, 011, 023 |
| **DISC-07** | 用户介入、中断交接与动态委派 | 不等旧 Revision 完、允许动态分批与局部自主规划 | DEC-008, 009, 016, 017, 024 |
| **DISC-08** | Batch 边界与验收机制 | 批次完整交接、轻量验收 + 整体验收、Lead 可直接修复 | DEC-003, 008, 021, 022 |
| **DISC-09** | 自有 Global Plan 与用户交互 | 不用原生 Todo、永久不开放编辑、Lead 简短重述 | DEC-004, 005, 006, 007 |
| **DISC-10** | 生命周期、Continuation 与 Compaction | Lead 持久、新 Turn 新建、移除跨 Batch `resume`、同生命周期压缩 | DEC-018, 019, 020, 030 |
| **DISC-11** | 通信协议六点收敛 | 可选工具、宽松池、Search/Query、选择证据、续接 ref、稳定前缀 | DEC-012～015, 020, 029 |
| **DISC-12** | 阶段治理与技术验证规划 | 梳理验证方向并明确先对齐需求再启动实施 | DEC-025, 026, 027 |
| **DISC-13** | 四项产品边界确认 | 同批返工恢复原 Sidekick、跨 Turn 默认 `fresh`、Lead 最终交付、强制交接仅给客观证据 | DEC-031～034 |
| **DISC-14** | 中断、续接、视图与检测确认 | 废弃批新建、失效回退与重生成、角色分离视图、阈值交由实验 | DEC-035～038 |
| **DISC-15** | Lead 修复补充、UI 时序与安全补充 | Lead 修复增量追加、UI 延后评审，以及串行简化/整体 Stop/Session 隔离/独立审批（DEC-041～048） | DEC-039～048 |
