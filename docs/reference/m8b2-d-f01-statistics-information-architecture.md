# M8B2-D-F01 — Native Statistics Information Architecture：延期整改 Finding

> 状态（2026-12-07，最终）：**CLOSED — DEC-B3-11 替代方案 FALLBACK_C 已实现并由维护者最终视觉签收（ACCEPTED）；本 Finding 按“已批准的替代方案”关闭，未归类为 Unavoidable Upstream Limitation 或普通 Backlog。**
> 建立日期：2026-12-06。关闭里程碑：**M8-B3（2026-12-07）**。
> **§1～§7 的 DEC-B2-06 延期义务、历史实测与阶段性整改保留为记录；当前信息架构 = Overview（默认）/ Lead / Sidekick 互斥页 + 单一 Fusion 胶囊，原生 ActivityPill / UsagePill / ContextMeter 保留。G8 整体未运行，G8-03 仍为 NOT PASSED（视觉签收不等同于 G8 正式验收）。**

## 1. 维护者裁决

维护者认可 M8-B2 B2-D 已完成的技术能力：

- 合法 `conversation.composer.dock` 集成；
- Fusion aggregate statistics pill；
- 原生 Activity / Usage 语义保持；
- 分角色统计与全部历史 Sidekick 统计；
- Native Session 身份去重；
- Unknown / Partial 与正确 Cache Hit Ratio；
- Statistics Store 生命周期；
- 普通 Session 非干扰。

维护者**不接受当前统计信息重复作为最终产品设计**。`fusion-stats`、Native Activity、Native Usage 可以同时存在，但部分指标仍可能重复呈现，例如：

- Native Lead-only cache hit ratio；
- Fusion overall cache hit ratio。

当前通过 `Fusion 整体` / `Fusion overall` 标签区分作用域，是阶段性改善，仅证明 "distinguishable and legal"；不代表最终信息架构已经完全符合 **UI-C03**。

关联既有视觉差异记录：

- [Visual Difference Matrix](./m8-native-ui-visual-baseline.md#4-视觉差异矩阵) 的 **D-02**（统计双入口的信息架构来源）与 **D-05**（统计双入口）。
- 历史编号归属以现行差异矩阵为准，**不因本 Finding 重编号**。

## 2. 当前实际状态（保留真实证据，不改写）

| 项 | 值 / 路径 |
| --- | --- |
| 最终 packed artifact | `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`（509,888 B / 120 members） |
| 最终视觉矩阵 | `evidence/m8-b2/visual/b2-visual-final-20261206T075210/`（119 deduplicated entries / 27 surfaces / 78 measurement rows） |
| 真实统计对照 | `evidence/m7/e2e-web-stats`；`evidence/cmrr-cc-tc/tc-mixed-plan`；验证报告 §8 |
| 同 Session 实测 | native activity pill `3 轮 4 步`；native usage pill `56 tok·缓存命中 0%`；Fusion pill `Fusion 整体 · 2 个 Sidekick · 84 Token · 缓存命中 0%`；dialog 显示 Lead 56 / Sidekick 28 / overall 84 |
| 已通过的合同 | 统计聚合、完整性、历史范围、去重、Unknown/Partial、Cache Hit 语义由独立正负向测试与真实 Host 证据覆盖 |
| 未满足的最终目标 | 同一视图内 Native Lead-only 与 Fusion overall 的重复指标仍可能使读者混淆统计作用域 |

该状态是**延期整改**，不是视觉合同豁免。普通 Session、第三方 Contribution、卸载恢复与原生统计真实性在整改期间必须保持。

## 3. 合同边界（不得降低或改写）

- **UI-C03** 的统计信息架构要求继续有效；不得以 "distinguishable and legal" 代替最终信息架构验收。
- 原生 `sessionStats` / Activity / Usage 字段的真实语义不得修改；不得把 Lead 单 Session 字段伪装成 Fusion 汇总。
- 不得引入第二套统计事实来源；不得修改上游 DSH；不得 Monkey Patch、CSS 隐藏原生 pill、Composer Fork。
- 不得为了视觉清理而降低统计聚合、完整性、历史范围、去重或 Unknown/Partial 合同。
- 不得未经维护者授权把本 Finding 归类为 Unavoidable Upstream Limitation。

## 4. 旧整改工作包（DEC-B2-06 历史；R3 当前方向见 §8）

1. 审查精确 DSH `0.2.2-rc.5` 原生 Subagent 统计呈现。
2. 审查原生 Agent Team 的聚合统计实现与真实 TeamBoard。
3. 核实 `conversation.composer.dock` 的合法 Session-scoped composition、按 id 替换或新增能力。
4. 研究如何将 Fusion Overall 与 Native Lead-only 数据组织为明确、紧凑、不重复的信息结构。
5. 优先通过合法公开接缝完成正式整改；具体技术实现不在 M8-B2 冻结。可考虑：
   - 将部分重复指标移入详情；
   - 合法的 Session-scoped pill composition；
   - 原生风格整体统计入口与 Lead-only 详情入口；
   - 经真实上游能力验证的其他低侵入方案。
6. 保持普通 Session 原生统计、第三方 Contribution、卸载后的原生条目恢复与已有统计聚合/完整性/历史范围合同。
7. 重新完成真实 Chromium、视觉及实际统计数据对照验收。

禁止路线：

- CSS 隐藏原生 pill；
- 全局覆盖普通 Session 统计；
- 修改原生 `sessionStats` 使其伪装成 Fusion 汇总；
- 引入第二套统计事实来源；
- 修改上游 DSH、Monkey Patch、Composer Fork。

不得预先假定任意方案已经可行；方案必须以真实上游能力验证为前提。

## 5. 旧关闭条件与阻塞关系（历史；R3 当前条件见 §8）

- 该 Finding **不阻塞** M8-B2 阶段性签收，**不阻塞**进入 M8-B3。
- 必须在 **M8-B3 退出之前**关闭，并重新完成真实视觉与统计数据验收。
- 关闭前：

```text
M8B2-D-F01                    = OPEN
Statistics Information Layout = DEFERRED / NOT FULLY CONFORMANT
Final M8-B UI Acceptance      = BLOCKED
G8-03                         = NOT PASSED
```

- 关闭需要维护者基于真实证据的最终视觉签收；不得自行标记 CLOSED。

## 6. 与 M8-B3 其他强制义务的关系

M8-B3 同时必须关闭：

- **M8B1-D-F01** — Native Control Placement（[文档](./m8b1-d-f01-native-control-placement.md)）；
- **Agent Team TeamBoard** — B1 阶段为 NOT RUN；B3 已实测普通 Session 的真实任务与卸载 / 重新安装。活动 Fusion Workbench 共存仍待验证。

三项义务均在 M8-B3 收口，未关闭前 Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。不得延期至无明确归属的普通 Backlog。

## 7. M8-B3 阶段性整改

Fusion Overall 以独立 `conversation.composer.dock` 条目排在原生 `activity` / `usage` 之前。收起时仅显示 Fusion 口径、Sidekick 数和适用的完整性提示，不重复展示 Token、Cache Hit 或生成速度；详细读数与角色分解仍在 Fusion 详情中。原生统计组件和投影均未被替换。

rc.5 `packages/client/ui-chat/src/client/apply.ts` 的原生条目分别为 `activity`（`order: 0`）和 `usage`（`order: 1`）。`packages/client/ui-slots/src/index.ts` 的列表项 `priority` 针对同一 id 选注册项，不提供按 Session 退回被覆盖组件的接口。两个组件未从 `ui-chat/client` 导出。因此使用加法式组合，不能把 Session 作用域误解为按 Session 替换原生 id。

真实 packed 统计运行的范围、实测数值和未证项目见 [B3 active plan](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#阶段验证与阻断交接)。本 Finding **仍开放**，以上结果不等同于全部口径、原生 Agent Team 聚合对照及视觉整改已通过。

## 8. R3 当前信息架构（DEC-B3-11；待技术验证与维护者签收）

§1～§7 的 DEC-B2-06 延期义务、历史实测与阶段性整改保留。Primary A 所需的合法按 Session 原生 Activity/Usage 替换及普通 Session fallback 在 rc.5 无合法公开装配；2026-12-07 [ADR-0038 DEC-B3-11](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) 与 [R3 final architecture decision](./m8-b3-r3-final-architecture-decision.md) 批准 **FALLBACK_C**，不实现方案 B：

- Lead 保留原生 ActivityPill / UsagePill / ContextMeter，仅增加 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 单一 Fusion 胶囊；
- Dialog 使用 Overview（默认）/ Lead / Sidekick 互斥页面；Overview 只显示两角色的轮、步、实际模型与 Token，角色页保留全部已批准性能与 Token 字段；
- 所选 Sidekick 保持单 Session P3 Footer，不聚合其他 Session 上下文；
- 不全局 shadow、不 CSS 隐藏原生 pills、不伪造原生单 Session 统计；既有聚合、去重、Unknown/Partial、Cache Hit、非可相加指标与普通 Session 非干扰合同保持。

**M8B2-D-F01 = CLOSED（2026-12-07）。** DEC-B3-11 的 FALLBACK_C 信息架构已完成实现并由维护者最终视觉签收：原生 ActivityPill / UsagePill / ContextMeter 保留，仅增加 `Fusion - N个Sidekick` 单一胶囊；Dialog 使用 Overview（默认）/ Lead / Sidekick 互斥页面；既有聚合、去重、Unknown/Partial、Cache Hit、非可相加指标与普通 Session 非干扰合同保持。真实证据：`tests/unit/m8-b3-stats-dialogs.spec.tsx`、真实 packed 统计 lane、visual `A-02` / `B-02` / `B-03` 同候选矩阵。G8 整体未运行，G8-03 仍为 NOT PASSED；本关闭是 M8-B 整改义务的终结，不是 G8 正式验收。
