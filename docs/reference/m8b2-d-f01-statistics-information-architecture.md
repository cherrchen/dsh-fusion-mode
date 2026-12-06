# M8B2-D-F01 — Native Statistics Information Architecture：延期整改 Finding

> 状态：**OPEN / Statistics Information Layout = DEFERRED / NOT FULLY CONFORMANT**（维护者 Decision DEC-B2-06）。
> 建立日期：2026-12-06。整改里程碑：**M8-B3 强制整改工作包**。
> **本 Finding 不得标记为 CLOSED、ACCEPTED AS FINAL DESIGN、UNAVOIDABLE UPSTREAM LIMITATION 或 NON-BLOCKING BACKLOG；未关闭前 Final M8-B UI Acceptance = BLOCKED，G8-03 = NOT PASSED。**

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

## 4. 整改工作包（M8-B3 强制，未关闭）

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

## 5. 关闭条件与阻塞关系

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
- **Agent Team TeamBoard** — NOT RUN，必须完成真实第三方工作台兼容验收。

三项义务均在 M8-B3 收口，未关闭前 Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。不得延期至无明确归属的普通 Backlog。
