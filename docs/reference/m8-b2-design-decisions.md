# DEC-B2-01～06 — M8-B2 呈现与证据边界决策

> 决策来源：维护者 2026-12-05《M8-B2 — Native Approval, Recovery, Global Plan & Statistics Integration》实施授权，以及 2026-12-06 M8-B2 最终签收裁决。
> 决策性质：本文件是 DEC-B2-01～06 的稳定、可追踪正式决策位置。它记录维护者批准的呈现组合、证据边界与延期整改义务，不是实现完成证明，也不关闭 M8 Technical Design §H.2 的其他开放问题。
> 验收与证据权威：[m8-b2-verification-report](./m8-b2-verification-report.md)。延期整改 Finding：[M8B2-D-F01](./m8b2-d-f01-statistics-information-architecture.md)。

## DEC-B2-01 — Native Global Plan Presentation

Status：**APPROVED**（2026-12-05）。

接受依据精确 DSH `0.2.2-rc.5` 原生 `TodoPanel` 源码完成有限 **P3 Native Visual Replication**。

正式边界：

- Global Plan 使用 Fusion 自有的 `conversation.input.dock` list 条目（`fusion-global-plan`），与原生 `id: 'todo'` 条目并列。
- 不接管、替换或删除原生 TodoPanel；不向 DSH 原生 Todo 存储写入 Fusion Plan；不使用 Native Todo mutation API。
- 默认折叠、只读；折叠态展示当前有效 Plan 的 accepted / effective total。
- 展开只查看真实有效任务及状态；不新增编辑、勾选、重排、重新分工、验收标准修改或 Plan Revision 写入入口。
- 该决策只授权必要视觉复刻，不授权复制 DSH Todo 业务系统。

## DEC-B2-02 — Native Statistics Pill Integration

Status：**APPROVED**（2026-12-05）。

接受通过公开 `conversation.composer.dock` 的 native pill 机制呈现 Fusion 聚合统计入口。

正式边界：

- Fusion Lead 主区域提供协作域整体统计入口，并可查看分角色统计。
- 保留真实 Lead 单 Session 数据与原生单 Session 统计语义；Sidekick 面板保留其实际 Native Session 统计。
- 覆盖所属 Lead 域全部合法历史 Sidekick；同一 Native Session 只计一次，不跨 Lead 聚合。
- 移除 M7 的 Fusion 自定义大段统计文本块；不修改 `ContextMeter`，不创建第二套统计事实来源。
- 新增 Fusion-owned pill 与合法条件性组合均是候选；最终选择必须由真实接缝与运行证据证明普通 Session、第三方 contribution、卸载恢复和原生单 Session 语义保持。
- 不允许全局遮蔽或篡改原生 `activity` / `usage`，不允许把 Lead 单 Session 字段冒充跨 Session 汇总，不允许 CSS 隐藏原生 pill。

## DEC-B2-03 — Native Todo Authority Separation

Status：**APPROVED**（2026-12-06）。

维护者决定：Fusion Lead **不得**为了证明 Native Todo 与 Global Plan 共存而重新挂载原生 `todo_write` 工具。

保持：

- Fusion Global Plan 是 Fusion 自有业务计划系统；Fusion Host / SQLite 是 Global Plan 的唯一业务权威。
- Lead 通过正式 Fusion Plan 工具创建及修订计划；Sidekick 按照现有 Batch / Task 合同执行。
- Native Todo 与 Fusion Global Plan 不共享业务存储。
- 普通 Session 的 Native Todo 工具与 TodoPanel 完整保留。
- Fusion Global Plan 使用独立 `fusion-global-plan` dock entry。

禁止：

- 向 Fusion Lead 增加第二套计划工具。
- 为获得视觉效果写入 Native Todo store。
- 为通过 E3 测试而扩大 Fusion preset 的工具能力。
- 将 Native Todo 状态作为 Fusion Global Plan 的业务权威。
- 引入两套互相竞争的规划机制。

证据边界：

- 通过 test-only seam 写入真实 `todo/write` 事件，只证明 **Native Todo / Fusion Plan UI composition compatibility**（真实 event-sourced native projection + dock 共存），不证明 **Fusion Lead native todo tool execution**。
- 测试装置产生的 `todo/write` 不得被描述为真实模型调用。

正式区分：

```text
Native Todo in ordinary Session       = PRESERVED
Fusion Global Plan authority          = PRESERVED
Native Todo / Fusion Plan composition = VERIFIED
Fusion Lead todo_write                = NOT PROVIDED BY DESIGN
Fusion Lead todo_write coexistence    = NOT APPLICABLE UNDER DEC-B2-03
```

该决策不构成 M8-B3 的 Native Todo 工具开发义务。

## DEC-B2-04 — Projection Boundary Semantics

Status：**APPROVED WITH EXPLICIT REQUIREMENT**（2026-12-06）。

接受现有 Host Projection 的发布边界语义：不要求发生在两个合法发布边界之间的瞬时业务状态实时显示。例如工具执行期间短暂写入 `blocked`、并在下一个合法 Projection 发布前恢复为 `running`，该中间状态没有出现在 Browser 中不构成产品缺陷。

必须保持：

- **持续存在至合法 Projection 发布边界的真实 blocked Task，必须在 Global Plan UI 中正确呈现为 blocked。**
- 不得出现：Host 已发布 blocked 而 Client 仍显示 running；长期 blocked 状态不可见；Client 依据模型文本猜测任务状态；Client 自行补造未发布的业务事实；为捕获截图人为改变生产状态机。

证据要求与结果：

- 真实 E2 Oracle 证明：任务真实进入 durable `blocked`，在用尽合法发布边界（真实 `publishProjection` / handoff 边界）时 Host Projection 与已发布 record 均携带 `blocked`；Client Global Plan 的 blocked 行渲染由 E1 surface Oracle 证明。
- 现有 E3 证据同时诚实保留一个相反方向的边界案例：同一 batch 内的 `running→blocked→implemented` 没有跨过任何合法发布边界，因此没有 blocked projection frame；该案例不构成本决策要求下的缺陷。
- 本决策不授权 M8-C 的 Projection 发布频率、缓存或增量读模型重构。

证据入口：[m8-b2-verification-report](./m8-b2-verification-report.md) §12、`tests/native/m7-projection.spec.ts`（Persistent blocked task at a projection boundary）。

## DEC-B2-05 — Approval Concurrency Evidence Boundary

Status：**APPROVED**（2026-12-06）。

接受精确 DSH `0.2.2-rc.5` 的有序工具执行语义，以及当前真实运行只捕获连续独立审批卡片的证据边界。不要求为了获得两张同时出现的审批截图而改变原生 Runtime。

保持：

- 多个合法 Approval occurrence 独立存在、独立审批身份、独立 Observation Token、独立决议资格、独立结算。
- 一个审批的决议不能错误影响另一个审批。
- Native pending interaction registry 不能被误当作整个审批队列。

正式证据边界：

```text
Multiple Approval occurrence isolation = VERIFIED
Sequential real approval execution     = VERIFIED
Simultaneous two-card E3 capture        = NOT CAPTURED
Runtime concurrency redesign            = NOT AUTHORIZED
```

- E2：真实 native harness 中同一 Sidekick Session 的两个真实 occurrence 独立持有、独立 id/token、一 Allow 一 Deny、Allow 效果恰好一次（`tests/native/m7-pf.spec.ts`）。
- E1：同一 projection 内多张审批卡按各自 identity/token 渲染与提交，不合并、不覆盖（`tests/unit/m8-b2-approval-native.spec.tsx`）。
- E3：真实 packed Host + Chromium 连续独立审批，一 Allow 一 Deny，真实 Tool Effect 与 durable decisions 符合预期（`tc-multi-approval`）。
- 不得将缺少同屏截图等同于多审批安全合同未验证；也不得宣称已捕获 simultaneous stacking。

## DEC-B2-06 — Statistics Information Architecture Deferred Remediation

Status：**TEMPORARY DEVIATION / DEFERRED REMEDIATION APPROVED**（2026-12-06）。

维护者认可 B2-D 已完成的合法 `conversation.composer.dock` 集成、Fusion aggregate pill、原生 Activity / Usage 语义保持、分角色统计、全部历史 Sidekick 统计、Native Session 去重、Unknown / Partial、正确 Cache Hit Ratio、Statistics Store 生命周期与普通 Session 非干扰。

维护者**不接受当前统计信息重复作为最终产品设计**。`fusion-stats`、Native Activity、Native Usage 可以同时存在，但部分指标仍可能重复呈现（例如 Native Lead-only cache hit ratio 与 Fusion overall cache hit ratio）；当前 `Fusion 整体` / `Fusion overall` 作用域标签只是阶段性改善，不代表最终信息架构已完全符合 UI-C03。

正式 Finding：**`M8B2-D-F01 — Native Statistics Information Architecture & Duplicate Presentation`**（见 [Finding 文档](./m8b2-d-f01-statistics-information-architecture.md)）。

正式状态：

```text
M8B2-D-F01                   = OPEN
Statistics Information Layout = DEFERRED / NOT FULLY CONFORMANT
Remediation Milestone         = M8-B3
Remediation Requirement       = MANDATORY
Final M8-B UI Acceptance      = BLOCKED
G8-03                         = NOT PASSED
```

D-02 / D-05 的历史编号归属以现行 [Visual Difference Matrix](./m8-native-ui-visual-baseline.md#4-视觉差异矩阵) 为准，不因本 Finding 重编号。

最终产品目标与 M8-B3 强制工作、禁止路线与验收范围见 Finding 文档 §2～§4。本决策批准的是整改时间延期，不是永久产品合同豁免；该 Finding 不得标记为 CLOSED、ACCEPTED AS FINAL DESIGN、UNAVOIDABLE UPSTREAM LIMITATION 或 NON-BLOCKING BACKLOG。

## 未关闭事项

本文件不同时关闭：Python Coverage 合同、M8-C `EXPLAIN QUERY PLAN` 授权、跨平台支持范围、数据保留与清理政策、Mutation Testing 依赖、B3 类型安全治理或 M8 Technical Design §H.2 的其他开放问题。

## 实施与验收记录

实现与证据收口到 [m8-b2-verification-report](./m8-b2-verification-report.md)。2026-12-06 维护者正式记录：

```text
DEC-B2-01 = APPROVED
DEC-B2-02 = APPROVED
DEC-B2-03 = APPROVED
DEC-B2-04 = APPROVED WITH EXPLICIT REQUIREMENT
DEC-B2-05 = APPROVED
DEC-B2-06 = DEFERRED REMEDIATION APPROVED

M8-B2 = COMPLETED
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

该签收是 M8-B2 阶段性签收，不是完整 M8-B 最终视觉签收。
