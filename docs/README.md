<div align="center">

# 项目文档

中文 | [English](./README.en.md)

</div>

该目录保存 `dsh-fusion-preset` 的长期文档与工程知识。M1～M7 已于 2026-12-03 获维护者正式签收。M8-A（Foundation & Capability Audit + Foundation Closure）= **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（External Validation = **PASS WITH LIMITATIONS**，Implementation Review = **ACCEPTED**，Coverage Accepted Baseline = **ACCEPTED**，Plan 已归档；见[M8-A 综合交付报告](./reference/m8-a-final-report.md)）。M8-B1 目标架构 = **MAPPING A ACCEPTED**（[ADR-0037](./decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；M8-B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**；B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；B1-B～E = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**；M8-B2 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（见[M8-B2 验证报告](./reference/m8-b2-verification-report.md)）；**M8-B3-FR-Closeout / M8-B3 / M8-B = COMPLETED**（Final M8-B UI Acceptance = **ACCEPTED**，2026-12-07；M8B1-D-F01 / M8B2-D-F01 = **CLOSED**（按批准替代方案）；见[FR-Closeout 最终报告](./reference/m8-b3-fr-closeout-report.md)）；M8-C = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-08）；M8-D / M8-E = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**（真实 tag / Release / publish 仍 NOT AUTHORIZED，E4 仍 NOT RUN；见[M8-F 最终报告](./reference/m8-f-final-report.md) / [验收账本](./reference/m8-f-acceptance-ledger.md)）；M8-G = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**（最终候选 `3fd5789e…`；CI `51511918894` / evidence `51511918993` SUCCESS，15-lane 联合证据集 `cca82be5…` PASS/ELIGIBLE，覆盖率精确 100%（Product 103/103、Engineering 92/92）；**G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS**；真实 tag / Release / publish 与 M9 仍 DEFERRED / NOT AUTHORIZED，E4 NOT RUN；见[M8-G 最终报告](./reference/m8-g-final-report.md) / [验收账本](./reference/m8-g-acceptance-ledger.md) / [证据索引](./reference/m8-g-evidence-index.md) / [追踪矩阵](./reference/m8-g-tracking-matrix.md) / [已归档计划](./plans/completed/2026-12-24-m8-g-integrated-acceptance.md)）。里程碑和发布状态只在[路线图](./roadmap/README.md)维护；[维护者最终签收](./reference/cmrr-verification-report.md#104-维护者最终签收)记录 M1～M7 签收身份。

## 文档地图

| 目录 | 用途 |
| --- | --- |
| [`roadmap/`](./roadmap/README.md) | 跨版本路线图、里程碑状态、版本编号口径与进度总账（唯一真源） |
| [`requirements/`](./requirements/README.md) | 产品、功能与非功能需求，以及功能/安全验收标准 |
| [`architecture/`](./architecture/README.md) | 目标架构、子系统设计与接口合同 |
| [`decisions/`](./decisions/README.md) | Architecture Decision Records（含立项决策基线） |
| [`plans/`](./plans/README.md) | 当前与已完成的单次任务实施计划 |
| [`development/`](./development/README.md) | 开发与实施工作流、验证层级与工程实践 |
| [`guide/`](./guide/README.md) | 用户指南：README 省略的操作细节与语义说明 |
| [`reference/`](./reference/README.md) | 稳定技术参考、验证报告、证据导航与专题权威（含完整 M8-A 导航） |
| [`troubleshooting/`](./troubleshooting/README.md) | 已知问题、诊断方法和解决方案 |

## 当前文档

| 文档 | 位置 |
| --- | --- |
| 路线图与进度总账（M1～M9、G1～G9） | [`roadmap/README.md`](./roadmap/README.md) |
| 需求基线（REQ / BR / NFR / OQ / ASM / RSK / DEP） | [`requirements/dsh-fusion-preset.md`](./requirements/dsh-fusion-preset.md) |
| 验收标准（AC-01～24、S-01～10、G7 细化） | [`requirements/dsh-fusion-preset-acceptance.md`](./requirements/dsh-fusion-preset-acceptance.md) |
| M8 原生 UI Conformance 需求（UI-C01～07） | [`requirements/m8-native-ui-conformance.md`](./requirements/m8-native-ui-conformance.md) |
| M7 UI/UX 设计规范（已实现；G7 = PASS） | [`requirements/m7-client-ui-design.md`](./requirements/m7-client-ui-design.md) |
| 系统架构与接口设计（ADD） | [`architecture/dsh-fusion-preset.md`](./architecture/dsh-fusion-preset.md) |
| 立项决策基线（DEC-001～048） | [`decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md`](./decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md) |
| M2 状态、SQLite Schema 与事务合同 | [`reference/m2-state-schema.md`](./reference/m2-state-schema.md) |
| M2 验证报告与证据索引 | [`reference/m2-verification-report.md`](./reference/m2-verification-report.md) / [`reference/m2-evidence-index.md`](./reference/m2-evidence-index.md) |
| M4 状态、SQLite v4 Schema 与作用域引用合同 | [`reference/m4-state-schema.md`](./reference/m4-state-schema.md) |
| M4 验证报告与证据索引 | [`reference/m4-verification-report.md`](./reference/m4-verification-report.md) / [`reference/m4-evidence-index.md`](./reference/m4-evidence-index.md) |
| M5 状态、SQLite v5 Schema 与 Plan/Batch/验收合同 | [`reference/m5-state-schema.md`](./reference/m5-state-schema.md) |
| M5 验证报告与证据索引 | [`reference/m5-verification-report.md`](./reference/m5-verification-report.md) / [`reference/m5-evidence-index.md`](./reference/m5-evidence-index.md) |
| M6 状态、控制/审批 Schema 与收敛合同 | [`reference/m6-state-schema.md`](./reference/m6-state-schema.md) |
| M6 验证报告与证据索引 | [`reference/m6-verification-report.md`](./reference/m6-verification-report.md) / [`reference/m6-evidence-index.md`](./reference/m6-evidence-index.md) |
| M6 实施计划 | [`plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md`](./plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) |
| DSH 版本兼容矩阵 | [`reference/dsh-compatibility-matrix.md`](./reference/dsh-compatibility-matrix.md) |
| 需求、决策与里程碑追踪矩阵 | [`reference/dsh-fusion-preset-traceability.md`](./reference/dsh-fusion-preset-traceability.md) |
| 实施与验证工作流 | [`development/implementation-workflow.md`](./development/implementation-workflow.md) |
| 构建与发布流水线（低内存声明装配） | [`development/build-pipeline.md`](./development/build-pipeline.md) |
| 发布流程（tag 驱动流水线 / bootstrap / 恢复） | [`development/release-process.md`](./development/release-process.md) |
| **M8-A 综合交付入口（审计 + Closure + 最终验证）** | [`reference/m8-a-final-report.md`](./reference/m8-a-final-report.md) |
| M8-A 验证报告（初始审计 / Closure / 最终独立验证） | [`reference/m8-foundation-verification-report.md`](./reference/m8-foundation-verification-report.md) / [`reference/m8-a-foundation-closure-report.md`](./reference/m8-a-foundation-closure-report.md) / [`reference/m8-a-final-independent-validation-report.md`](./reference/m8-a-final-independent-validation-report.md) |
| M8-A 统一证据导航与 Finding | [`reference/m8-evidence-index.md`](./reference/m8-evidence-index.md) / [`reference/m8-a-foundation-closure-finding-ledger.md`](./reference/m8-a-foundation-closure-finding-ledger.md) |
| M8 技术设计、UI Conformance 与覆盖率需求 | [`architecture/m8-technical-design.md`](./architecture/m8-technical-design.md) / [`requirements/m8-native-ui-conformance.md`](./requirements/m8-native-ui-conformance.md) / [`requirements/m8-test-coverage-quality.md`](./requirements/m8-test-coverage-quality.md) |
| M8-A 专题权威（能力/视觉/性能/覆盖率/质量/平台/SP-01/H07） | 见[Reference 索引](./reference/README.md#m8-a-文档导航) |
| **M8-E 最终报告（MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS）** | [m8-e-final-report.md](./reference/m8-e-final-report.md) / [验收账本](./reference/m8-e-acceptance-ledger.md) / [Findings](./reference/m8-e-finding-ledger.md) / [证据索引](./reference/m8-e-evidence-index.md) |
| **M8-F 已签收（COMPLETED / MAINTAINER ACCEPTED，2026-12-24）** | [最终报告](./reference/m8-f-final-report.md) / [验收账本](./reference/m8-f-acceptance-ledger.md) / [证据索引](./reference/m8-f-evidence-index.md) / [已归档计划](./plans/completed/2026-12-22-m8-f-release-engineering.md) |
| **M8-G 已签收（COMPLETED / MAINTAINER ACCEPTED，2026-12-24；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF；G8 = PASS WITH RECORDED LIMITATIONS；E4 NOT RUN；真实发布与 M9 延期/未授权）** | [最终报告](./reference/m8-g-final-report.md) / [验收账本](./reference/m8-g-acceptance-ledger.md) / [证据索引](./reference/m8-g-evidence-index.md) / [追踪矩阵](./reference/m8-g-tracking-matrix.md) / [已归档计划](./plans/completed/2026-12-24-m8-g-integrated-acceptance.md) |
| M8-B3 R2～R4 / FR-Closeout 决策与已归档计划（DEC-B3-04～19 / R2E、R3E、R4E 总账） | [ADR-0038](./decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) / [B3 completed plan](./plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) |
| M8-B3 R4 Coverage 治理（历史例外 / Scope 身份 / Crash Harness） | [ADR-0039](./decisions/ADR-0039-coverage-governance-historical-exception-scope-identity-and-crash-harness.md) |
| M8-B3 R4 最终验收候选与证据（历史） | [R4 final report](./reference/m8-b3-r4-final-report.md) |
| M8-B 最终验收与关闭（Final UI ACCEPTED / F01 CLOSED / Commit & Push） | [FR-Closeout 最终报告](./reference/m8-b3-fr-closeout-report.md) / [COE 账本](./reference/m8-b3-fr-closeout-ledger.md) |
| M8-A 实施计划（初始审计与 Closure 均已归档） | [`plans/completed/2026-12-03-m8-a-foundation-capability-audit.md`](./plans/completed/2026-12-03-m8-a-foundation-capability-audit.md) / [`plans/completed/2026-12-03-m8-a-foundation-closure.md`](./plans/completed/2026-12-03-m8-a-foundation-closure.md) |
| 文档迁移记录 | [`plans/completed/2026-11-28-docs-migration.md`](./plans/completed/2026-11-28-docs-migration.md) |

## 建议阅读顺序

首次接触项目，建议按 **需求基线 → 追踪矩阵 → 系统架构 → 验收标准 → 路线图** 的顺序阅读；日常开发与评审可直接通过追踪矩阵定位 `REQ` / `DEC` / `OQ` / `M` / `AC` 条目。

## 当前边界与状态

- **技术基线**：最低支持版本为 DSH `0.3.0-rc.1`，开发 Pin 为 `0.3.0-rc.4`；工程结构为 `contracts` / `host` / `client` / `bundle` 四包 pnpm workspace，对外只发布 `dsh-fusion-preset`。已验证范围、证据与限制见[版本兼容矩阵](./reference/dsh-compatibility-matrix.md)。文档中的插件工具名、TypeScript 类型与数据库表结构是工程设计合同，并非 DSH 官方内置 API 签名，实现前须在锁定源码上验证。
- **已验证与未验证边界**：M1 已实测独立 Fusion preset、原生 PTC 工具面、Sidekick 审批（原生 `ask` 恢复）、整体 Stop、首次激活预绑定与两阶段 Handoff 终止；M2 已实测领域事务权威、迁移/故障注入、Session 隔离、幂等与跨进程恢复；M3 已实测原生双 Agent 主链、多 Activation、五类 Handoff、独立路由与单写者锁；M4 已实测通信池 Search/Query、原始工具证据索引、Continuation 联合提交与 Fresh/Continue 解析、Lead 修复补充与激活上下文快照、双角色原生 Compaction；M5 已实测插件自有的 Global Plan、版本化 Criteria 与不可变修订快照、正式 Batch 定义与不可变委派快照、不唤醒 Lead 的 Task 进度、基于 Criteria 结果与真实原始工具证据的正式批次验收、Lead 自修复与修复补充及原 Sidekick 同批返工、独立于批次通过的全局整体验收、简单任务轻量路径，以及 Schema v5 与 PF-05/PF-06 修复；M6 已实测用户控制、独立审批、Stop/Pause/Steering、保守恢复、Runtime 兜底与非嵌套 macOS Sandbox 强制；M7 已实测正式双角色工作台/历史/生命周期、知情审批、Recovery、Handoff/Plan、模型配置/统计、正式 packed E3，并由外部验证补齐非嵌套 `workspace-write` 与卸载专项。仍未验证/未实现：其他平台 Sandbox 覆盖、发布级安全验收、真实模型行为（M8～M9）。
- **待确认事项**：项目治理与各模块负责人、历史数据留存期限、真实模型测试预算与发布支持矩阵。M7 UI 产品决策与原生技术接缝均已验证（G7 = PASS）。M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Coverage Accepted Baseline = **ACCEPTED**；M8-B1 目标架构 = **MAPPING A ACCEPTED**（[ADR-0037](./decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)），B1-PRE = **COMPLETED / PASS WITH LIMITATIONS**（B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；报告见[reference/m8-b1-preflight-report.md](./reference/m8-b1-preflight-report.md)）；SP-01 的 Configuration Authority = **NOT SINGLE AUTHORITY（负面发现保留）**；视觉参考 = ACCEPTED AS FOUNDATION，最终 UI 验收 = DEFERRED TO M8-B。Changed-code Gate = UNCOVERED（M8-A-only 例外）；**M8A-V10-F1 = CLOSED**（真实 packed Host + Chromium Pause/Resume trusted click 链 + 下一真实请求 + M6 pause 收敛；见 [m8-b1-fr-final-closure-report](./reference/m8-b1-fr-final-closure-report.md) §4.2）；**M8-B3-FR-Closeout / M8-B3 / M8-B = COMPLETED**；R2/R3/R4/FR-Closeout 治理与验收已记录（DEC-B3-04～19、ADR-0038/0039）；R3 = FALLBACK_EXPLICIT_FUSION_STOP / FALLBACK_C / native resize parity；R4 = Queue Release + Coverage 治理；Final M8-B UI Acceptance = **ACCEPTED**（2026-12-07）；M8B1-D-F01 / M8B2-D-F01 = **CLOSED**；M8-C / M8-D / M8-E = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**（真实 tag / Release / publish 仍 NOT AUTHORIZED，E4 仍 NOT RUN；[最终报告](./reference/m8-f-final-report.md) / [验收账本](./reference/m8-f-acceptance-ledger.md)）；M8-G = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**（G8-03 = **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**；G8 = **PASS WITH RECORDED LIMITATIONS**；[已归档计划](./plans/completed/2026-12-24-m8-g-integrated-acceptance.md)）；真实 tag / Release / publish 与 M9 仍 **DEFERRED / NOT AUTHORIZED**（不在本轮），E4 全部 NOT RUN；Release Readiness = **NOT READY / DEFERRED**，Project Version `v0.0.0`。
- **不修改上游**：本项目的全部产物为外部 DSH 插件/bundle，不得修改 `deepseek-harness` 仓库中的任何包。

## 基本原则

### Single Source of Truth

同一个项目事实不要在多个文档中独立维护。优先通过链接引用唯一真源：决策正文在 `decisions/`，需求与开放问题在 `requirements/`，里程碑状态在 `roadmap/README.md`，验收条目在验收标准中。

### 当前事实与未来设计分离

当前实现状态必须与 Proposal、Target Design 或未来规划明确区分。M1～M7 已有实现证据；M8/M9 目标接口不得被读作“已上线能力”。

### 文档与代码共同演进

实现变化导致文档事实失效时，应在同一变更中更新文档。

### 保存重要决策

重要架构和工程决策记录在 `decisions/`。立项阶段的 48 条产品与核心架构决策已固化为 [ADR-0001](./decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md)；实施期架构决策按[路线图](./roadmap/README.md)的计划另立 ADR。

### 保存开发计划

大型开发任务使用 `plans/active/`；任务完成后迁移至 `plans/completed/`，而不是直接删除。

## 语言

项目以中文文档为主。

所有 README 同时维护：

- `README.md`
- `README.en.md`

其中 `README.md` 为中文主版本。修改任意一个语言版本时，应检查另一个版本是否需要同步；如发生冲突，以中文版为准。