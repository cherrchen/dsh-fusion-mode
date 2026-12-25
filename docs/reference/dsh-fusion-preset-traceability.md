# 需求、决策与里程碑追踪矩阵

> 项目名称：`dsh-fusion-preset`

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | TRC-DSH-FUSION-MODE |
| 更新日期 | 2026-12-03（M8-A 最终签收后更新） |
| 文档状态 | 追踪基线（随需求、决策与里程碑变更同步） |
| 需求基线 | [dsh-fusion-preset.md](../requirements/dsh-fusion-preset.md) |
| 决策基线 | [ADR-0001](../decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md) |
| 验收标准 | [dsh-fusion-preset-acceptance.md](../requirements/dsh-fusion-preset-acceptance.md) |
| 路线图 | [../roadmap/README.md](../roadmap/README.md) |

本文档提供端到端的追踪视图，用于快速核对每项需求（REQ）、设计决策（DEC）、开放问题（OQ）在当前工程架构与实施里程碑（M1～M9）中的落地位置与当前状态。

> **M3 进度说明（2026-11-28）**：REQ-001/004/005/007/009/010/011/014/019/020 的原生双 Agent 主链、五类 Handoff、同批多 Activation、独立路由、Effect Dispatch 与真实 Host 证据已由 M3 落地；验收证据见 [M3 验证报告](./m3-verification-report.md)；M2 的持久化基础见 [M2 验证报告](./m2-verification-report.md)。

> **M4 进度说明（2026-11-29）**：REQ-006/007/008/011/015 的通信池 Search/Query、原始工具证据唯一索引、Continuation 联合提交与 Fresh/Continue 解析、Lead 修复补充与 Activation Context Snapshot 已由 M4 落地，Schema 升级到 v4；OQ-006、OQ-007、OQ-010 转为部分验证。证据见 [M4 验证报告](./m4-verification-report.md) 与 [M4 证据索引](./m4-evidence-index.md)；M5 起补齐 Plan/Batch 与验收工作流，M6 补齐纠错/兜底/恢复，M7 交付正式 UI，M9 完成真实模型评估。

> **M5 进度说明（2026-11-29）**：REQ-002/003/004/010/012/015/018 的插件自有 Global Plan（版本化 Criteria 与不可变修订快照）、Batch Definition 与不可变委派快照、Task Progress、正式 Batch Acceptance、Lead 自修复、同 Batch Rework、Global Acceptance 与只读投影已由 M5 落地，Schema 升级到 v5；PF-05/PF-06 前置修复同时关闭。证据见 [M5 验证报告](./m5-verification-report.md)、[M5 证据索引](./m5-evidence-index.md) 与 [M5 状态参考](./m5-state-schema.md)；M6 补齐 Steering/兜底/审批恢复，M7 交付正式 UI，M8 发布级安全验收，M9 完成真实模型评估。

- 需求、业务规则、开放问题与技术假设的正文见[需求基线](../requirements/dsh-fusion-preset.md)。
- 决策（DEC）正文与效力状态见 [ADR-0001](../decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md)。
- 验收标准（AC / S）见[验收标准](../requirements/dsh-fusion-preset-acceptance.md)。
- 里程碑与阶段门槛见[路线图](../roadmap/README.md)。

---
> **M6 进度说明（2026-11-29）**：REQ-005/007/009/013/015/016 的用户控制、Steering、独立审批、Runtime 兜底与保守恢复已由 M6 落地，Schema 升级到 v6；OQ-005/OQ-022 已关闭，OQ-016 权限撤销路径转为已验证但发布级平台覆盖留 M8，OQ-025 仅保留真实模型阈值校准给 M9，OQ-028/029 的正式面板/UI 留 M7。证据见 [M6 验证报告](./m6-verification-report.md) 与 [M6 证据索引](./m6-evidence-index.md)。

> **M7 Foundation 进度说明（2026-11-30，FND-R）**：REQ-016（用户可见角色视图、独立审批与原生集成）的 M7 技术接缝已验证：结构化 Projection、`/fusion` 命令、右栏 Sidekick pane、显示用 Lead 黄点、Recovery 面板、Hero 内部 preset 过滤、同 Native Session 路由（Schema v8）与统计折叠均取得 E2/E3 证据；OQ-028/OQ-029 的机制层面已验证。正式 UI、历史/Handoff/Plan 卡片与生命周期收尾仍在 M7-B～G；G7 未判定。证据见 [M7 Foundation 验证报告](./m7-foundation-verification-report.md)、[证据索引](./m7-foundation-evidence-index.md)与[技术架构](../architecture/m7-client-technical-design.md)。
>
> **M7 Implementation 进度说明（2026-11-30，M7-B～G）**：正式双角色工作台、历史选择器与生命周期、独立 Send/Stop 运行控制、知情审批、持久 Recovery、七类 Handoff 卡片、只读 Global Plan、两层模型菜单与部署默认/Session 覆盖、整体/分角色统计、连接与 liveness 门禁、正式 packed E3 与 G7 证据均已落地。Implementation Preflight 三项（PRE-01 历史 Sidekick 输入隔离、PRE-02 审批操作事实的 Native Turn 边界、PRE-03 Resource 真实角色归属）以 E1/E2 回归关闭；UI-01～31 的逐项实现状态与 G7-01～12 判定见 [M7 验证报告](./m7-verification-report.md) 与 [M7 证据索引](./m7-evidence-index.md)。PRE-01～03 的修复改变了 Sidekick 输入边界、审批 hold 门禁与 Resource 授权依据，因此本轮重新取得对应 E2/E3 证据；未受影响的 M1～M6 主链合同继续沿用历史证据并在验证报告中标注复用理由。
>
> **FND-RF 进度说明（2026-11-30）**：维护者审查发现的 PF-14～18 与 V-01/V-02 已关闭。真实审批角色隔离、approval occurrence/操作事实/观察 token、Lead dispose 独立收敛、Projection wire v2 与真实断线重连、Recovery occurrence、正式 Tarball 生产默认装配、Handoff 独立卡片接缝、Sidekick 直接输入退役与 Resource 归属校验均已落地并取得 E1/E2/E3 证据。正式 packed E3：allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45、recovery 20/20；非嵌套 macOS Sandbox 46/46。**FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW；G7 = NOT RUN**。FND-01～10 的原始语义已恢复（验证报告 §12.3）；正式 UI/历史/生命周期仍属 M7-B～G。

> **M7-G 外部验证进度说明（2026-11-30）**：非嵌套 macOS 15.8 arm64 环境补齐 M7 Implementation 当轮唯一的环境阻塞。正式 Tarball 重构建与候选字节一致（SHA-256 `102ac206…`，364,594 B / 104 members）；`pnpm e2e:m6:sandbox` 46/46 取得 `workspace-write` 真实 OS 强制与一次 allow-once 精确授权，deny/Stop/旧审批副作用 40/40/41，卸载（`dsh plugin remove`）期间活动 Sidekick 生命周期 52/52（DSH 无独立 disable 操作）。**G7-01～12 = PASS，G7 = PASS；M7 Milestone = READY FOR FINAL MAINTAINER REVIEW**。证据见 [M7 验证报告 §9](./m7-verification-report.md) 与 [M7 证据索引 §5](./m7-evidence-index.md)。


> **2026-12-03 最终签收**。G1～G7 与 M7 安全合同按记录限制获得维护者签收。签收基线和后续边界见[维护者最终签收](./cmrr-verification-report.md#104-维护者最终签收)。
>
> **M8-A 最终签收（2026-12-03）**：M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Coverage Accepted Baseline = **ACCEPTED**；Plan 已归档。M8-B1 的 Composer 架构由 MD-02 调整为 **Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)），目标架构 APPROVED，完整可行性 PENDING M8-B1 PREFLIGHT，实现 NOT STARTED；这调整的是 UI-C04 的实施路线，不改变 REQ-001/010/016/019 或 UI-01～31 的业务合同。视觉参考 = ACCEPTED AS FOUNDATION，最终 UI 验收 = DEFERRED TO M8-B。M8-B～G = NOT STARTED / NOT AUTHORIZED；G8 = NOT RUN。

## 1. 需求追踪矩阵（REQ → 决策 / 开放问题 / 里程碑 / 验收）

| 需求编号 | 需求名称 | 状态 | 关联决策 | 关联开放问题 | 负责里程碑 | 验收标准 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-001** | 异构双 Agent 与独立路由 | 已确认 | DEC-001, 002, 003 | OQ-001, 002, 015 | M2, M3 | AC-01, AC-11 |
| **REQ-002** | 用户需求简短重述与交互 | 已确认（M5 验收/交付工作流已验） | DEC-004, 005, 033, 037, 040 | OQ-011, 019, 024, 027 | M3, M5, M7 | AC-02, AC-15 |
| **REQ-003** | 插件自有 Global Plan | 已确认（M5 实现并验证） | DEC-006, 007 | OQ-008, 009, 011 | M2, M5 | AC-03 |
| **REQ-004** | Batch 委派与局部规划 | 已确认（M3 委派/生命周期、M5 快照与验收已验） | DEC-008, 009 | OQ-009, 012 | M3, M5 | AC-03 |
| **REQ-005** | Hybrid 调度及默认休眠 | 已确认（M3 休眠/唤醒已验） | DEC-010, 011, 034, 038, 041 | OQ-003, 005, 013, 025 | M3, M6 | AC-03, AC-05, AC-10 |
| **REQ-006** | 原生通信工具与宽松 Pool | 已确认（M4 检索/预算/隔离已验） | DEC-012, 013, 014, 043 | OQ-002, 004, 006, 007 | M4（完成） | AC-04, S-01 |
| **REQ-007** | Handoff 与选择性原始证据 | 已确认（M4 证据索引已验） | DEC-012, 013, 015, 034, 038 | OQ-003, 004, 006, 007, 025 | M3（完成）, M4（完成）, M6 | AC-04, AC-05, AC-10 |
| **REQ-008** | 历史检索与原生 Compaction | 已确认（M4 检索与 Compaction 保留已验） | DEC-014, 018 | OQ-006, 007, 010 | M4（完成） | AC-06 |
| **REQ-009** | Interrupt Handoff 与控制收敛 | 已确认 | DEC-016, 017, 031, 034, 035, 038, 041, 042 | OQ-005, 013, 016, 022, 025 | M3, M6, M7 | AC-07, AC-13, S-02 |
| **REQ-010** | Lead 与 Sidekick 生命周期 | 已确认（M3 主链、M5 验收/返工终止已验） | DEC-018, 019, 031, 032, 035 | OQ-001, 010, 017, 018, 022, 023 | M2, M3, M5 | AC-01, AC-08, AC-13 |
| **REQ-011** | Continue / Fresh 与续接提示词 | 已确认（M4 联合提交/解析已验） | DEC-019, 020, 032, 036, 039, 044 | OQ-006, 010, 017, 018, 023, 026 | M3（完成）, M4（完成） | AC-08, AC-14, AC-17 |
| **REQ-012** | 批次轻量验收与全局验收 | 已确认（M5 实现并验证） | DEC-021, 022, 031, 033, 036, 039 | OQ-009, 017, 021, 022, 026 | M5 | AC-09, AC-17 |
| **REQ-013** | Runtime 兜底与故障分流 | 已确认 | DEC-010, 011, 023, 034, 038, 045, 046 | OQ-005, 013, 014, 025 | M6, M9 | AC-10, AC-16 |
| **REQ-014** | Model Pair Profile 与策略适配 | 待确认 | DEC-024 | OQ-012, 014 | M3（基础路由）, M9（研究） | AC-11 |
| **REQ-015** | 权限、可靠持久化与审计 | 已确认（M4 隔离/预算/证据完整性、M5 审计与 v5 持久化已验） | DEC-014, 015, 016, 025, 035, 036, 039, 043, 045, 047 | OQ-005, 006, 007, 008, 010, 015, 016, 026 | M1～M8 | AC-05, AC-07, AC-12, AC-14, S-01～S-08 |
| **REQ-016** | 用户可见角色视图、独立审批与原生集成 | 已确认（M7 产品设计冻结；Foundation 技术接缝已验证；正式 UI 待 M7-B～G） | DEC-004, 005, 007, 033, 037, 040, 047, 053 | OQ-011, 015, 019, 024, 027, 028, 029 | M1, M6, M7 | AC-12, AC-15, AC-18, S-03, S-07；G7-01～12 |
| **REQ-017** | 性能与兼容性验证目标 | 待确认 | DEC-025, 026, 027, 038, 040, 048 | OQ-001, 002, 003, 005, 006, 014, 015, 020, 025 | M1, M8, M9 | AC-11, AC-16, AC-18 |
| **REQ-018** | 明确排除用户计划编辑 | 已确认（不做；M5 只读投影无写入口已验） | DEC-005 | OQ-011 | 全部模块 | AC-02, AC-15, S-07 |
| **REQ-019** | 独立 Fusion Mode（原生 Agent Preset） | 已确认（M1 实现） | DEC-049 | OQ-029 | M1（完成）、M2～M9 | AC-19, S-09 |
| **REQ-020** | 原生 PTC 工具调用机制与 Handoff 终止合同 | 已确认（M1 实现） | DEC-050, DEC-051 | OQ-028 | M1（完成）、M3, M4 | AC-20, AC-21, AC-22, AC-23, AC-24, S-09, S-10 |

---

## 2. 决策效力速查表（DEC-001～053）

> 状态说明：**已确认** = 产品共识；**已更新** = 核心方向有效，适用范围或实现方式已被后续决策调整；**候选** = 工程或产品建议，需设计评审或技术验证后冻结；**被替代** = 已废弃，严禁作为实现依据。

| 决策编号 | 主题 | 当前效力 | 最新演进 / 关联说明 | 落地里程碑 |
| :--- | :--- | :--- | :--- | :--- |
| DEC-001 | 异构能力协作，非固定 Planner–Executor | 已确认 | — | M3, M5 |
| DEC-002 | 上下文隔离的双独立 Agent | 已确认 | 替代 DEC-028 | M3 |
| DEC-003 | 不强制 Lead 只读或 Sidekick 只写 | 已确认 | 受原生权限约束 | M3, M6 |
| DEC-004 | 用户交互仅要求简短需求重述 | 已确认 | 配合 DEC-033, 037, 040 | M5, M9 |
| DEC-005 | 永久不开发用户编辑 Global Plan | 已确认 | — | M5, M7 |
| DEC-006 | 插件自有 Global Plan | 已确认 | 不使用原生 Todo 充当权威 | M5 |
| DEC-007 | Global Plan 数据与状态组织 | 候选 | 架构设计给出最小 Schema，待评审 | M2, M5 |
| DEC-008 | Global Plan / Batch / Task 层级与批次交接 | 已确认 | — | M3, M5 |
| DEC-009 | 自适应委派与局部规划 | 已确认 | 具体策略字段待评审 | M5 |
| DEC-010 | Hybrid 控制权调度 | 已确认 | — | M6 |
| DEC-011 | 默认串行与 Lead 休眠 | 已确认（已更新） | DEC-041 简化为默认串行，并发分析不再作为强制要求 | M3, M6 |
| DEC-012 | 通信收敛为原生 Tool Call | 已确认 | 替代 DEC-029 | M4 |
| DEC-013 | Communication Pool 非全量投递队列 | 已确认（已更新） | DEC-043 明确永久按 Lead Session 隔离 | M4 |
| DEC-014 | 历史检索与证据来源 | 已确认 | — | M4 |
| DEC-015 | 原生 Handoff 控制流及证据组装 | 候选 | 架构设计定义联合事务协议 | M3, M4 |
| DEC-016 | Interrupt Handoff 不等待旧任务版本完成 | 已确认 | — | M6 |
| DEC-017 | 中断并发的权利分离与安全边界 | 候选（已更新） | DEC-041 更新为默认串行、非必需并发，安全约束保留 | M6 |
| DEC-018 | 生命周期内使用原生 Compaction | 已确认 | — | M4 |
| DEC-019 | Lead Session 持久，Sidekick Batch 隔离；移除 resume | 已确认 | 替代 DEC-030；同批返工恢复见 DEC-031；M3 以多 Activation + 原生 resume 落地（ADR-0010/0011） | M3 |
| DEC-020 | 前任 Sidekick 生成续接提示词，Runtime 直接组装 | 已确认（已更新） | DEC-044 明确联合提交；DEC-039 增加 Lead 修复增量追加 | M4 |
| DEC-021 | 批次轻量验收与最终整体验收 | 已确认 | — | M5 |
| DEC-022 | Blocking / Deferred 退出条件 | 候选 | 工程建议初始不做延期流程，未通过不标验收 | M5 |
| DEC-023 | Runtime 兜底分级、故障分流与防震荡 | 候选（已更新） | DEC-046 调整职责与阈值校准时机 | M6, M9 |
| DEC-024 | Model Pair Profile 与后续自适应 | 候选 | 复杂画像延后；独立路由必需 | M9 |
| DEC-025 | 优先复用 DSH 公共能力，参考 Fusion 但不照搬 | 候选 | 架构选择原生优先，不依赖 Fusion | M1 |
| DEC-026 | 技术验证方向与退出门槛 | 候选（已更新） | DEC-048 将风险验证并入实施阶段里程碑 | M8, M9 |
| DEC-027 | 早期仅整理文档不进入验证的阶段边界 | 历史记录 | 已被后续阶段推进及 DEC-048 更新 | 历史 |
| DEC-028 | 早期单 Loop 双模型共享轨迹方案 | 被替代 | 已被 DEC-002 取代 | 排除 |
| DEC-029 | 自动增量语义评分、全量队列与强制 JSON | 被替代 | 已被 DEC-012, 013, 014 取代 | 排除 |
| DEC-030 | 跨 Batch 持久 Sidekick 与三策略 | 被替代 | 已被 DEC-018, 019, 020 取代 | 排除 |
| DEC-031 | 批次验收失败时恢复原 Sidekick 返工 | 已确认 | M3 已落地并验证（G3-09） | M3, M5 |
| DEC-032 | 跨独立 Turn 默认 Fresh，允许显式 Continue | 已确认 | — | M4 |
| DEC-033 | Lead 输出最终交付说明 | 已确认 | — | M5, M7 |
| DEC-034 | Runtime 强制交接仅提供客观触发证据及 Pool 检索入口 | 已确认 | — | M6 |
| DEC-035 | 废弃 Batch 后安全结束原 Sidekick，替代 Batch 新建 | 已确认 | M3 已落地：abandon 终止原 Sidekick 且不再恢复 | M3, M6 |
| DEC-036 | Continuation 缺失/过期回退 Fresh，返工后重新生成 | 已确认 | — | M4 |
| DEC-037 | Lead/Sidekick 独立视图与视觉活动状态 | 已确认 | — | M7 |
| DEC-038 | Runtime 检测机制与触发阈值交由真实数据实验校准 | 已确认（已更新） | DEC-046 明确参数在真实模型轨迹后完善 | M6, M9 |
| DEC-039 | Lead 亲自修复后采用增量补充组装至后任 System Prompt | 已确认 | — | M4, M5 |
| DEC-040 | 具体 UI 布局在基础接口验证后再决策 | 已履行产品评审；Foundation 技术验证已完成 | DEC-053 / ADR-0034 / ADR-0035 | M7 |
| DEC-041 | 简化串行控制、原生中断与安全暂停（非必需并发） | 已确认 | 更新 DEC-011, 017 | M3, M6 |
| DEC-042 | 整体协作域 Stop、不自动恢复，保留历史 | 已确认 | — | M6, M7 |
| DEC-043 | 以 Lead Session 为隔离域，永久禁止跨 Session Communication Pool | 已确认 | 包含同 Workspace 亦不共享 | M2, M4, M7 |
| DEC-044 | Completion Handoff 联合持久化 Continuation 与稳定 ref | 已确认 | 强化 DEC-020；M3 落地 candidate→valid/revoked/superseded 生命周期 | M3, M4 |
| DEC-045 | 保守异常恢复：不确定状态暂停并交用户核验，不盲目重放 | 已确认 | — | M2, M6 |
| DEC-046 | 保留 Hybrid 与强制交接，复杂检测阈值在真实模型测试后校准 | 已确认 | 更新 DEC-023, 038 | M6, M9 |
| DEC-047 | Sidekick 独立审批 UI 与原生执行通道 | 已确认 | 不强制回交 Lead，不绕过原生授权 | M1, M6, M7 |
| DEC-048 | 明确路径功能移交工程实施，安全验收门槛严格保留 | 已确认 | — | M1～M9 |
| DEC-049 | 独立 Fusion Mode：原生 agent preset 程序化注册，禁止双 Agent 开关形态 | 已确认（M1 冻结） | 新增；见 ADR-0002 | M1（完成） |
| DEC-050 | Lead/Sidekick 统一复用原生 PTC；`collab_*` 只以生成 SDK 绑定暴露 | 已确认（M1 冻结） | 新增；见 ADR-0003 | M1（完成） |
| DEC-051 | Handoff 两阶段终止：工具成功 + concludeTurn + 外层 root `tools/result` 提交 + 单调 guard | 已确认（M1 冻结） | 新增；见 ADR-0003；M3 以统一 Effect Dispatch 强化（ADR-0012） | M1（完成）, M3 |
| DEC-052 | Sidekick 独立审批恢复原生 `ask` + 原生 UI；out-of-tree 客户端不新增 Remote endpoint | 已确认（M1 冻结） | 新增；见 ADR-0004 / ADR-0006 | M1（接口完成）, M6, M7 |
| DEC-053 | Native-first Fusion Client 产品基线与可信交互 | 产品设计已确认；Foundation 技术接缝已验证；正式实现待 M7-B～G | [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md) | M7 |

---

## 3. 开放问题追踪表（OQ-001～030）

| 问题编号 | 问题摘要 | 当前状态 | 后续处理与责任阶段 |
| :--- | :--- | :--- | :--- |
| **OQ-001** | 目标 DSH 版本锁定、原生子 Agent 生命周期与逻辑 Lead 绑定 | 已验证（M1+M3） | M3 完成 Lead 生命周期、同批多 Activation 与真实 Host 主链（G3-02/03/11/12） |
| **OQ-002** | 跨 Provider 路由、推理强度与同响应多工具调用成本 | 已验证（脚本化 Adapter） | M3 验证双角色 model/effort 快照与不静默切换；真实 Provider 留 M9 |
| **OQ-003** | `concludeTurn`/`exclusive` 行为及源 Turn 安全结束边界 | 已验证（M1） | M1 实测：concludeTurn 只标记成功结果且不中止 PTC 程序；已用两阶段提交 + 单调 guard 建立合同（ADR-0003） |
| **OQ-004** | `collab_*` 工具最小 Schema、同批调用与错误语义 | 待讨论 | M1/M3/M4 评审后冻结工具合同 |
| **OQ-005** | 中途纠正到中断生效前的在途操作收敛与审批取消 | 已关闭 | M6 真实 Web Steering/Stop/Pause 验证 |
| **OQ-006** | 原生 Session 事件留存、剪枝后证据可用性与回填 | 部分验证（M4） | M4 落地 `tool_evidence` 持久索引、重启恢复已持久化证据与显式完整性标识；全量原生历史回填受 rc.5 未装配 `ctx.sessionQuery` 限制，留存/清理策略转 OQ-010 |
| **OQ-007** | 非直接前任 Continuation 引用范围、预算限制与分页 | 部分验证（M4） | M4 落地作用域引用、keyset 分页与单一 UTF-8 预算；非直接前任/更早 Turn 的接受口径待评审，真实模型选取质量留 M9 |
| **OQ-008** | Global Plan 最小字段、快照与防过期写入机制 | 待讨论 | M2/M5 评审 Schema 与事务方案 |
| **OQ-009** | 简单任务免建 Plan 标准与延期验收项政策 | 待讨论 | M5 评审确认 |
| **OQ-010** | 历史数据留存期限、配额、清理与重启恢复细节 | 部分验证（M4） | M4 落地 Continuation 版本有效性、默认无期限（可配置 TTL）与重启持久状态；留存期限、配额与敏感数据清理仍待决策，长期行为留 M9 |
| **OQ-011** | 是否提供只读 Global Plan UI（编辑功能永久排除） | 已关闭（产品决策） | UI-13/30；G7-08 待验证 |
| **OQ-012** | Model Pair Profile 是否纳入当前范围与默认值 | 待讨论 | M3 实现基础配置，复杂画像延后至 M9 |
| **OQ-013** | 强制交接上下文内容（已确认仅给客观触发证据与检索入口） | 已关闭 | M6 实施验收；阈值问题转 OQ-025 |
| **OQ-014** | 量化性能阈值、基准任务、预算与对照条件 | 待讨论 | M9 真实模型实验前单独授权确认 |
| **OQ-015** | 平台兼容矩阵（OS/SSH/WSL/multi-root）与许可证核对 | 待讨论 | M1 锁定目标矩阵，M8 发布前核对 |
| **OQ-016** | 共享写入协调机制与权限撤销的保守处理 | 已验证（机制） | 单写者锁、Effect Dispatch 与 M6 权限撤回/审批取消已验；发布级平台覆盖留 M8 |
| **OQ-017** | 批次验收失败返工策略（已确认恢复原 Sidekick） | 已关闭 | M3/M5 验收 |
| **OQ-018** | 新独立 Turn 续接策略（已确认默认 Fresh，支持显式 Continue） | 已关闭 | M4 验收 |
| **OQ-019** | 最终交付说明输出方（已确认由 Lead 输出） | 已关闭 | M5/M9 验收 |
| **OQ-020** | npm 包名 `dsh-fusion-preset` 可用（registry 404，无同名包）；负责人与阶段授权见 DEP-005 | **已关闭** | M1 立项入口确认 |
| **OQ-021** | 整体验收失败后的重开范围与工作区快照关联 | 待讨论 | M5 评审 |
| **OQ-022** | 用户中断废弃 Batch 后的生命周期处理（已确认新建 Sidekick） | 已关闭 | M6 验收 |
| **OQ-023** | 失效续接处理与返工重生成（已确认回退 Fresh 与重生成） | 已关闭 | M4 验收 |
| **OQ-024** | 角色活动状态展示方式（已确认视图分离与视觉区分） | 已关闭 | M7 验收；具体布局转 OQ-027 |
| **OQ-025** | Runtime 停滞检测机制与触发阈值校准 | 部分已验证 | M6 机制已验；M9 真实轨迹校准 |
| **OQ-026** | Lead 修复后知识同步（已确认采用增量补充追加） | 已关闭（产品规则） | M4/M5 验收；历史引用范围见 OQ-007/010 |
| **OQ-027** | 角色分离视图具体布局、展示粒度与交互细节 | 已关闭（产品决策） | UI-01～31；M7-A/G7 待验证 |
| **OQ-028** | Sidekick 独立审批的原生调用链、跨会话审批面板聚合 | 机制与展示适配已验证；正式视觉待 M7-C | UI-14/19/27；G7-05 |
| **OQ-029** | 整体 Stop 接线、Client 投影扩展点与正式 Fusion UI 布局 | 命令/投影/右栏 pane 已验证；正式布局待 M7-B | UI-04/05/24/28/31；G7-04/10 |
| **OQ-030** | 插件私有 SQLite 与 `dsh-storage-domain` 关系及 M2 领域 Schema 迁移路径 | **已关闭（M2/M3）** | storage-domain 只有 JSON backend、无跨表事务；保留直接 `node:sqlite`，M2 v2、M3 v3 单调迁移（ADR-0007/0008/0013）。 |

---

## 4. M3 落地对照（2026-11-28）

| 需求 / 决策 | M3 实现 | 证据 |
| :--- | :--- | :--- |
| REQ-001 异构双 Agent 与独立路由 | 双角色独立 model/effort + 持久路由快照 | E2 `routing`；E3 capture（`mock-sidekick` + `high`） |
| REQ-004 Batch 委派与局部规划（生命周期部分） | 新批新 Session；Batch 状态机与终态终止 | E1 `m3-core`；E2 `m3-chain` |
| REQ-005 Hybrid 调度及默认休眠（休眠部分） | Lead 休眠零请求；Handoff 唤醒；刷新不唤醒 | E2 请求序列；E3 刷新 0 请求 |
| REQ-007/010/011 Handoff 与生命周期 | 五类 Handoff、同批多 Activation、原生 resume | E2 `m3-chain`/`handoff`；E1 `m3-core` |
| REQ-014 独立路由基础 | service 行唯一权威；部分配置拒绝加载 | E1 `mode.spec`；E2 `routing` |
| DEC-019/031/035 | 同批恢复原 Sidekick；新批新建；废弃终止 | E2 `m3-chain`/`m3-safety`；E1 `m3-core` |
| DEC-044 | continuation candidate→valid/revoked/superseded | E1 `m3-core`；E2 `m3-chain` |
| DEC-051 | 两阶段边界 + 统一 Effect Dispatch | E1 `m3-core`；E2 `handoff`/`stop` |

M5 起补齐 Plan/Batch 与验收工作流；M6 已补齐纠错/兜底/用户恢复；M7 Foundation 已验证客户端技术接缝，M7-B～G 交付正式 UI；M9 完成真实模型评估。

---

## 5. M4 落地对照（2026-11-29）

| 需求 / 决策 | M4 实现 | 证据 |
| :--- | :--- | :--- |
| REQ-006 原生通信工具与宽松 Pool | `collab_search_communications`/`collab_query_communications`；作用域引用、keyset 分页、UTF-8 预算；语义重复允许、操作键幂等、Payload 冲突拒绝 | E1 `m4-context`/`m4-chain`；E2 `m4-chain`；E3 M4 主链 |
| REQ-007 Handoff 与选择性原始证据 | Schema v4 `tool_evidence` 唯一证据权威；外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch*` 配对；`collab_handoff` 的 `toolCallRefs` 选定证据；`collab_search_tool_calls`/`collab_query_tool_calls` | E1 `m4-evidence-occurrence`/`m4-chain`；E2 `ptc-integration`/`m4-chain` |
| REQ-008 历史检索与原生 Compaction | 通信/证据按需检索与显式完整性；E2 组合真实 `dsh-compaction-basic` + `dsh-token-meter`，双角色原生 Compaction 后身份与证据保留 | E2 `m4-compaction`；E1 完整性用例；E3 限制记录 |
| REQ-011 Continue / Fresh 与续接提示词 | Completion 与 Continuation 联合提交、安全边界后发布 `valid`；Fresh/Continue 解析矩阵；Lead 仅收 `continuationRef` + 版本；`collab_query_continuation` 按需读取 | E1 `m4-context`；E2 `m4-chain` |
| REQ-015 权限、可靠持久化与审计 | 作用域引用先校验后读取；单一 UTF-8 预算；Schema v4 迁移与 Artifact 内容寻址；四项 M3 遗留修复（Uncertain 持久化、Resume Stop 窗口、迟到句柄、接管锁） | E1 `m4-context`/`m4-artifact-store`/`m4-pf`/`sqlite.spec`；E2P 回归 |
| DEC-012/013/014/043 | 通信收敛为原生工具；Pool 非全量投递；检索与作用域隔离；永久按 Lead Session 隔离 | E1 `m4-context`；E2 `m4-chain` |
| DEC-020/036/044 | Continuation 联合提交与稳定引用；缺失/过期回退 Fresh；candidate→valid→superseded/expired/revoked | E1 `m4-context`；E2 `m4-chain` |
| DEC-039 | Lead 修复增量经 `collab_batch_accept` 记录并装配到后任 System Prompt | E2 `m4-chain`；E1 `m4-context` |
| DEC-045 | Uncertain 成为持久状态且不恢复旧 Owner；数据库不可写时进程内 fail closed | E1 `m4-pf`；E2 `stop`/`m3-chain` |

OQ 移动：OQ-006、OQ-007、OQ-010 由待验证/待讨论转为部分验证（M4）；OQ-018/OQ-023/OQ-026 的 M4 机制侧已具备，正式验收工作流仍属 M5，真实模型侧仍属 M9。

## M7 产品设计追踪（目标，非实施证据）

详细 UI-01～31 以 [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md) 为准；决策为 [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md) / DEC-053，具体断言以 [验收标准 §7](../requirements/dsh-fusion-preset-acceptance.md) 为准。UI-31 继承安全合同。PF-09～13 与 FND-RF 的 PF-14～18 均已在 M7 Foundation/FND-RF 中复现、修复并取得证据。M7 Implementation 已交付正式 UI 与 G7 证据；逐项实现状态、G7 判定与剩余限制见 [M7 验证报告](./m7-verification-report.md)。

| UI | 关联需求 | 验收门槛 |
| --- | --- | --- |
| 01, 09～12, 16, 21, 25 | REQ-002/010/016/019 | G7-01 |
| 02, 06, 22, 23 | REQ-010/016 | G7-02 |
| 03, 15, 17, 26, 29 | REQ-001/016/017 | G7-03/09 |
| 04, 05, 24, 31 | REQ-009/015/016 | G7-04/12 |
| 14, 19, 27 | REQ-015/016/020 | G7-05 |
| 20, 28, 31 | REQ-009/013/015/016 | G7-06/10/12 |
| 08, 18 | REQ-007/016 | G7-07 |
| 13, 30 | REQ-003/012/016/018 | G7-08 |
| 07, 10 | REQ-016/017 | G7-09 |
| 01～31 | REQ-010/015/016/019 | G7-11（生命周期与装配） |

## M8 架构决策追踪（2026-12-03）

| 决策 | 调整对象 | 当前状态 | 验收权威 |
| --- | --- | --- | --- |
| MD-01 Coverage Accepted Baseline | M8-B 起点、M8-E 基线 | **ACCEPTED**（`baseline.accepted.json`，run `caa03602…`） | [覆盖率基线 §12](./m8-coverage-baseline.md#12-accepted-baseline与状态汇总) |
| MD-02 Fusion Composer — Selective Native Fork | UI-C04 / M8-B1 实施路线（不改变 UI-01～31 业务合同） | Target Architecture = APPROVED；**B1-PRE = PASS WITH LIMITATIONS（2026-12-04）**；B1-A Readiness = READY WITH CONDITIONS；Implementation = SUPERSEDED BY ADR-0037 / B1-A COMPLETED | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)；[UI-C04](../requirements/m8-native-ui-conformance.md#ui-c04--native-composer-conformance) |
| MD-03 Visual reference boundary | G8-03 / 最终视觉验收 | Visual Reference = ACCEPTED AS FOUNDATION；Final UI Acceptance = DEFERRED TO M8-B | [M8-A 综合交付报告 §12](./m8-a-final-report.md#12-维护者最终签收记录md-01md-06) |
| Changed-code Gate | M8-B 新增代码 | UNCOVERED / exit 1；Bootstrap Exception **M8-A ONLY** | [Bootstrap Exception](./m8-coverage-bootstrap-exception.md) |
| M8A-V10-F1 | M8-B2 前置 | **CLOSED**（真实 packed Host + Chromium：Pause/Resume trusted click → projection → 下一真实请求；M6 pause 43/43 收敛；M8-B1 最终 run `2026-12-05T11-31-31-766Z`） | [FR 最终报告](./m8-b1-fr-final-closure-report.md) §4.2 |

## M8-B1-PRE 追踪（2026-12-04）

B1-PRE 是 M8-B1 的前置可行性调查，最终选定 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)，DEC-A1～A7）；其权威综合入口是 [m8-b1-preflight-report.md](./m8-b1-preflight-report.md)，独立权威附件是[许可证矩阵](./m8-b1-preflight-license-matrix.md)与[依赖闭包审计](./m8-b1-preflight-dependency-closure.md)。本节只记录追踪关系，不复制报告内容。

| 项 | 状态 | 证据 |
| --- | --- | --- |
| M8-B1-PRE | **COMPLETED / PASS WITH LIMITATIONS**（2026-12-04） | [B1-PRE 报告](./m8-b1-preflight-report.md)；计划 [completed](../plans/completed/2026-12-04-m8-b1-preflight.md) |
| 最终架构 | **MAPPING A ACCEPTED**（ADR-0037，DEC-A1～A7） | [ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)；[Mapping A 报告](./m8-b1-preflight-mapping-a.md) |
| GD-A / GD-B | GD-A = **NOT SUPPORTED**；GD-B = **ACCEPTED BY MAINTAINER** | 同上 §5 |
| Architecture Rebaseline | Composer Fork = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED** | ADR-0037 §3/§12；ADR-0036 §11 |
| B1PE-01～22 退出验收 | 逐项给出 Verdict / Evidence / Limitations / Remaining Action / 阻塞标记 | [报告 §13](./m8-b1-preflight-report.md#13-退出验收-b1pe-0122) |
| Source License / 再分发 | **PERMITTED WITH OBLIGATIONS**（MIT；LIC-01～09） | [许可证矩阵](./m8-b1-preflight-license-matrix.md) |
| 依赖闭包 | **VERIFIED WITH LIMITATIONS**（A 30/4,961；B-core ≈9,081 行） | [依赖闭包审计](./m8-b1-preflight-dependency-closure.md) |
| 架构裁决项 | ARCH-01/02 **NOT APPLICABLE / AVOIDED BY SELECTED ARCHITECTURE**（原 ADR-0036 历史下仍 OPEN）；ARCH-03 原合同 **SUPERSEDED BY APPROVED ROLE AUTHORITY CONTRACT**；Production Remediation = **COMPLETED FOR B1-A AUTHORITY SCOPE** | ADR-0037 §3/§12；[报告 §16](./m8-b1-preflight-mapping-a.md) |
| B1-A Readiness | **READY WITH CONDITIONS** | [报告 §1.2](./m8-b1-preflight-report.md#12-b1-a-条件进入实施前必须满足) |
| B1-A | **COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS**；B1-B/C/D/E = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**；M8-B2 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（2026-12-06）；**M8-B3 = COMPLETED / MAINTAINER ACCEPTED（2026-12-07）；M8-B = COMPLETED（含已记录限制）**；M8-C Readiness = READY；M8-C～G = **NOT STARTED / NOT AUTHORIZED** | [B1-A report](./m8-b1-a-verification-report.md)；[B1-B/C/D/E report](./m8-b1-b-e-verification-report.md)；[M8-B2 report](./m8-b2-verification-report.md) |



## M8-B1-A 追踪（2026-12-05）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| B1-A Native Lead Authority & Persistence | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS** | [B1-A verification report](./m8-b1-a-verification-report.md)；[archived plan](../plans/completed/2026-12-04-m8-b1-a-native-lead-authority.md) |
| Native Lead authority / persistence / command retirement / derived projection | **IMPLEMENTED / VERIFIED** | 同上 §3～§11 |
| Real packed Host | **PASS**（82/0；reload + Host restart；zero real paid） | `evidence/m8-b1-a-real-host/2026-12-05T04-13-01-411Z/` |
| Changed-code Coverage / historical regression | **PASS**（83/83、65/65、9/9、60/60；findings 0） | sealed run `2b3ad488-9900-4297-a714-70e538c55504` |
| ARCH-03 Production Remediation | **COMPLETED FOR B1-A AUTHORITY SCOPE**；full lifecycle verification PENDING B1-B | 同上 §11A |
| Recorded limitations / B1-B obligations | writer provenance 粒度、`/model` popup 完整矩阵、GD-B 全路径回归、真实 Sidekick lifecycle、并发/多 Lead/多 Session 恢复、Agent Team 专项 | 同上 §11A/§12 |

## M8-B1-B/C/D/E 追踪（2026-12-05）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| B1-B / B1-C | **COMPLETED** | [B1-B/C/D/E report](./m8-b1-b-e-verification-report.md) |
| B1-D | **COMPLETED WITH DEFERRED REMEDIATION**（M8B1-D-F01） | 同上；[Finding](./m8b1-d-f01-native-control-placement.md) |
| B1-E | **COMPLETED WITH RECORDED LIMITATIONS**（TeamBoard 历史 NOT RUN；M8-B3 已保留 114/114 历史证据并通过最终 UI 视觉签收） | 同上 |
| M8-B1 阶段性签收 | **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** | [FR report](./m8-b1-fr-final-closure-report.md)；[archived plan](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md) |
| FR-B1 / Historical Regression | **PASS**（sealed run `91427446…`；regressions=0、unverified=0、anomalies=0） | [FR report §2.4](./m8-b1-fr-final-closure-report.md) |
| M8-B3 强制义务 | **CLOSED（2026-12-07）**：M8B1-D-F01 / M8B2-D-F01 按 DEC-B3-10 / DEC-B3-11 替代方案关闭；原生 Subagent 控制实现 = DEC-B3-19 角色级封禁；TeamBoard 114/114 历史保留；Final M8-B UI Acceptance = ACCEPTED | 同上；[M8B1-D-F01](./m8b1-d-f01-native-control-placement.md)；[M8B2-D-F01](./m8b2-d-f01-statistics-information-architecture.md)；[FR-Closeout](./m8-b3-fr-closeout-report.md) |

## M8-B1-PRE AUTH 补充调查（2026-12-04）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| ARCH-02 输入权威专项 | **COMPLETED — ARCH-02 完整解 BLOCKED BY ARCHITECTURE；rc.5 回退 R1+R2 = VERIFIED WITH LIMITATIONS** | [authority investigation](./m8-b1-preflight-authority-investigation.md) §3 |
| ARCH-03 配置权威专项 | **COMPLETED — ARCH-03 完整解 BLOCKED BY UPSTREAM；rc.5 NOT SINGLE AUTHORITY** | 同上 §4 |
| 联合架构裁决 / 最小上游合同 | **COMPLETED — 推荐 R4+R5+CA-E；rc.5-only R1+R2；AUTH-E01～20 全部有结论** | 同上 §5/§6/§8 |
| 真实 PoC | Host + Chromium（prep + authority）；真实 `/fusion route`、owner RPC、`/model` 菜单、paste/block 对照；零真实付费请求；Cleanup VERIFIED_CLEAN | `evidence/m8-b1-preflight/authority-investigation/poc/<runId>/` |
| B1-A Readiness | **READY WITH CONDITIONS（路线裁决更新）**；B1-C Readiness = **NOT READY** | 同上 §10 |
| 实现 | **NOT STARTED**；本轮未 commit/push | — |


## M8-B1-PRE MSF-10b 补充调查（2026-12-04）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| Session-aware `/model` Visibility / Presentation | **NOT SUPPORTED / NOT REPLACEABLE（rc.5）**；原生 `/model` 不可按 Session 替换/隐藏/禁用 | [authority investigation](./m8-b1-preflight-authority-investigation.md) §12 |
| Fusion 专属 Session-aware 模型命令 | **SUPPORTED — VERIFIED WITH LIMITATIONS**：新增 popupSelect contribution + `available(session)` + 复用 native shell + 写 `/fusion route`；真实运行 51/51 checks | 同上 §12.3/§12.4 |
| Ordinary Session Compatibility | **VERIFIED**（原生 `/model` 行为不变；Fusion 命令不可见） | 同上 §12.3 |
| 配置权威 | Fusion-owned command 路径不写全局默认；原生 `/model` 与 owner RPC 残余不变 → **Strict Single Configuration Authority 仍未达成** | 同上 §12.5 |
| 实现 | **NOT STARTED**；探针命令不是产品设计；本轮未 commit/push | — |


## M8-B1-PRE MSF round（Selective Native Model Selector Fork，2026-12-04）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| MSF round | **COMPLETED — PASS WITH LIMITATIONS**；MSF-01～13 有结论、MSFE-01～22 逐项判定 | [MSF 报告](./m8-b1-preflight-model-selector-fork.md) |
| 按 Session 接管/合法委托 | **NOT SUPPORTED / NOT AVAILABLE（rc.5）** | 同上 §5/§6 |
| 全局派生 + Session 分派（MSF-B） | **SUPPORTED — VERIFIED WITH LIMITATIONS**（真实 PoC 55/55） | 同上 §9 |
| 普通 Session 身份 / 子槽回归 | **NATIVE-DERIVED（全局）**；`.label`/`.options` 第三方贡献回归，需维护者接受 | 同上 §7/§9/§15 |
| 原生输入运行时 / ARCH-02 | **单一/未变；AVOIDED BY SCOPE REDUCTION** | 同上 §10 |
| ARCH-03 | **NOT SINGLE AUTHORITY（不变）**；Fusion 命令路径可隔离 | [authority report](./m8-b1-preflight-authority-investigation.md) §12 |
| 推荐 / 取舍 | **MSF-B**，次选 MSF-F；**NO FULLY CONFORMING SOLUTION ON RC.5**；D1～D8 待裁决 | 同上 §15 |
| B1-A～E / 实现 | **NOT STARTED**；未 commit/push | — |

## M8-B1-A-Closeout 追踪（2026-12-05）

| 项 | 状态 | 验收权威 |
| --- | --- | --- |
| BA-R01 Native Selection inheritance | **CLOSED / VERIFIED** | [Closeout 报告 §5](./m8-b1-a-closeout-report.md#5-finding-closure) |
| BA-R02 initialization race | **CLOSED / VERIFIED** | 同上 |
| BA-R03 interrupted initialization recovery | **CLOSED / VERIFIED**（完整 abrupt-process-crash 矩阵留 B1-B） | [Closeout 报告 §3](./m8-b1-a-closeout-report.md#3-fr-02--interrupted-initialization-recovery) |
| Durable initialization intent/completion | **IMPLEMENTED / ACCEPTED**；Schema v12 不变，语义已记录 | [M2 Schema §3A](./m2-state-schema.md#3a-初始化恢复审计事件schema-v12-内语义)；[Closeout 报告 §4](./m8-b1-a-closeout-report.md#4-fr-03--durable-intent-integrity) |
| B1-A-Closeout | **COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS** | [Closeout 报告](./m8-b1-a-closeout-report.md)；[plan](../plans/completed/2026-12-05-m8-b1-a-closeout.md) |

## M8-B2 追踪（2026-12-06）

| 项 | 状态 | 权威入口 |
| --- | --- | --- |
| B2-A Approval | **COMPLETED / PASS** | [M8-B2 verification report](./m8-b2-verification-report.md) |
| B2-B Recovery | **COMPLETED / PASS** | 同上 |
| B2-C Global Plan | **COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY**（DEC-B2-01/03/04） | 同上 |
| B2-D Statistics | **COMPLETED WITH DEFERRED REMEDIATION**（DEC-B2-02/06；M8B2-D-F01 OPEN） | 同上；[Finding](./m8b2-d-f01-statistics-information-architecture.md) |
| B2-E Integration | **COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS** | 同上 |
| M8-B2 阶段性签收 | **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** | [verification report](./m8-b2-verification-report.md)；[archived plan](../plans/completed/2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md) |
| DEC-B2-01～06 | **RECORDED**（01/02/03/05 = APPROVED；04 = APPROVED WITH EXPLICIT REQUIREMENT；06 = DEFERRED REMEDIATION APPROVED） | [DEC-B2](./m8-b2-design-decisions.md) |
| Native Todo authority | **PRESERVED**；Fusion Lead `todo_write` = NOT PROVIDED BY DESIGN；composition = VERIFIED | [DEC-B2](./m8-b2-design-decisions.md) §DEC-B2-03 |
| Projection boundary | 持续到合法发布边界的 blocked = **VERIFIED**；瞬时未跨边界 blocked 不显示 = 非缺陷 | [verification report](./m8-b2-verification-report.md) §12 |
| Approval concurrency | occurrence isolation / sequential real execution = VERIFIED；simultaneous two-card E3 = NOT CAPTURED（approved boundary） | 同上 §13 |
| Formal Coverage | **PASS**：四门 PASS、Changed-code exact 100%×4、Historical Regression 0/0/0 | 同上 §15；sealed run `9ed0bdee-3e38-40ae-8f78-46786232bc91` |
| UI-C04 Native Control Placement | **CLOSED（2026-12-07）**：DEC-B3-05 取代旧严格相邻义务，DEC-B3-10 FALLBACK_EXPLICIT_FUSION_STOP 经维护者视觉签收；G8-03 仍 NOT PASSED | [UI conformance](../requirements/m8-native-ui-conformance.md)；[M8B1-D-F01](./m8b1-d-f01-native-control-placement.md) |
| UI-C03 Statistics layout | **CLOSED（2026-12-07）**：DEC-B3-11 FALLBACK_C 经维护者视觉签收；原生 pills 保留、单一 Fusion 胶囊、Overview/Lead/Sidekick 互斥页 | [Finding](./m8b2-d-f01-statistics-information-architecture.md) |
| Agent Team TeamBoard | **RETAINED 114/114**（历史证据；M8-B3 未触碰 TeamBoard 路径） | [FR-Closeout](./m8-b3-fr-closeout-report.md) §G |
| UI-C05 / M8-B3 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-07）**；Final M8-B UI Acceptance = ACCEPTED；M8-C Readiness = READY | [FR-Closeout](./m8-b3-fr-closeout-report.md)；[roadmap](../roadmap/README.md) |
