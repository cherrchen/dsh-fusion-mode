<div align="center">

# 技术参考（Reference）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

稳定的参考资料，例如：

- configuration reference；
- API reference；
- schemas；
- protocols；
- file formats。

## 不应该存放什么

- Proposal 或 Target Design；
- brainstorming 与临时讨论；
- 开发计划；
- 尚未确定的设想。

这里只放已经确定、相对稳定的事实性参考内容。

## 当前状态

- [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) — DSH `0.3.0-rc.4` 当前支持合同、`0.2.2` 全线退休与 `0.3.0` 其余 RC 未验证历史、实际验证结果与未验证范围。
- [dsh-fusion-mode-traceability.md](./dsh-fusion-mode-traceability.md) — 需求（REQ）、决策（DEC）、开放问题（OQ）、里程碑（M1～M9）与验收（AC / S）的端到端追踪矩阵；条目正文分散在需求基线、决策基线与验收标准中。
- [m1-verification-report.md](./m1-verification-report.md) — M1 原生集成与独立 Fusion Mode 的验证报告：M1-A～D 判定、门禁结果、证据与已知限制；[证据索引](./m1-evidence-index.md) 为其可复现命令与原始断言目录。
- [m2-state-schema.md](./m2-state-schema.md) — M2 领域状态、SQLite v2 Schema、身份/授权合同、执行与 Handoff 状态机、事务边界与恢复矩阵。
- [m2-verification-report.md](./m2-verification-report.md) — M2 领域状态与事务持久化的验证报告：G2-01～11 验收矩阵、数据库迁移与故障注入、跨进程恢复正/负例、门禁与已知限制；[证据索引](./m2-evidence-index.md) 为其复现命令与原始断言目录。
- [m3-state-schema.md](./m3-state-schema.md) — M3 协作状态与 SQLite v3 Schema：多 Activation 约束、当前 Activation 确定性读取、Effect 三态、单写者锁格式与迁移规则。
- [m3-verification-report.md](./m3-verification-report.md) — M3 原生双 Agent 主链的验证报告：前置修复、G3-01～13 矩阵、真实 Web Host/无 UI Host/跨进程证据、源码完整性审计与 Commit Readiness。
- [m3-evidence-index.md](./m3-evidence-index.md) — M3 可复现命令、run-id、断言摘要与限制。
- [m4-state-schema.md](./m4-state-schema.md) — M4 协作状态与 SQLite v4 Schema：`tool_evidence` 唯一证据权威、作用域引用合同、Continuation 版本关系、激活上下文快照与 Artifact 存储。
- [m4-verification-report.md](./m4-verification-report.md) — M4 通信池、工具证据与续接组装的验证报告：PF-01～04 修复、G4-01～14 验收矩阵、E2/E3/E2P 证据与已知限制；[证据索引](./m4-evidence-index.md) 为其复现命令与原始断言目录。
- [m4-evidence-index.md](./m4-evidence-index.md) — M4 可复现命令、run-id、断言摘要与限制。
- [m5-state-schema.md](./m5-state-schema.md) — M5 协作状态与 SQLite v5 Schema：Global Plan 修订快照与 Task 进度、Batch 定义与不可变委派快照、Criteria 与正式验收结果、修复补充基准绑定与迁移规则。
- [m5-verification-report.md](./m5-verification-report.md) — M5 Global Plan、批次工作流与整体验收的验证报告：PF-05/PF-06 修复、G5 验收矩阵、E2/E3/E2P 证据与已知限制；[证据索引](./m5-evidence-index.md) 为其复现命令与原始断言目录。
- [m5-evidence-index.md](./m5-evidence-index.md) — M5 可复现命令、run-id、断言摘要与限制。
- [m6-state-schema.md](./m6-state-schema.md) — M6 协作状态与 SQLite v6 Schema：控制命令、审批、Steering、Recovery Case、Runtime Intervention 与收敛合同。
- [m6-verification-report.md](./m6-verification-report.md) — M6 用户控制、独立审批与 Runtime 兜底的最终验证报告：FC-01～06、G6-01～15 验收矩阵、M6/M6-R/M6-S/M6-Final 证据与限制；[证据索引](./m6-evidence-index.md) 为复现命令与原始断言目录。
- [m6-evidence-index.md](./m6-evidence-index.md) — M6/M6-R/M6-S/M6-Final 可复现命令、run-id、断言摘要与证据边界。
- [m7-foundation-verification-report.md](./m7-foundation-verification-report.md) — M7 Foundation 验证报告（FND-R）：PF-09～13、E3 纵向原型、非嵌套 Sandbox、Projection、GAP 收敛、FND-01～10 判定。
- [m7-foundation-evidence-index.md](./m7-foundation-evidence-index.md) — M7 Foundation 可复现命令、逐场景检查数、门禁结果、证据目录与未执行项。
- [m7-native-client-capability-matrix.md](./m7-native-client-capability-matrix.md) — 精确 `0.2.2-rc.5` 原生 Client 能力矩阵（公开性、复用方式、证据等级、FND-R GAP 结论）。
- [m7-state-schema.md](./m7-state-schema.md) — M7 Implementation 的 SQLite v10（部署级模型默认）与 Projection Wire v2 最小扩展（`sidekickHistory`/`defaultRouting`/`plan.tasks`）及兼容规则。
- [m7-e2e-browser-resource-management.md](./m7-e2e-browser-resource-management.md) — M7 E2E 浏览器资源管理（FC-07）：Chrome 所有权模型、Managed Browser 共享生命周期 API、Driver/Runner 责任、复用与隔离、清理与超时合同、测量口径、macOS/Linux 差异、SIGKILL 保证边界与遗留 Chrome 诊断。
- [m7-verification-report.md](./m7-verification-report.md) — M7 Implementation（M7-B～G）验证报告：PRE-01～03、M7-B～F 交付、G7-01～12 矩阵、正式 packed E3（380/380）、安全影响分析、2026-11-30 外部验证（非嵌套 `workspace-write` 46/46、禁用/卸载 52/52）、M7-IRF（§14）与 M7 Final Closeout（§15：FC-01～07、候选 `54542d06…`、E3 820/820 + M6 280/280）与显式限制。
- [m7-evidence-index.md](./m7-evidence-index.md) — M7 Implementation 可复现命令、逐场景检查数、证据目录、Tarball 身份、外部验证与未执行项。

## M8-A 文档导航

### 综合入口

- [m8-a-final-report.md](./m8-a-final-report.md) — **M8-A 唯一综合交付入口**：目标与边界、初始审计交付、Foundation Closure 整改、最终身份与七项指纹、工程门禁、Coverage 候选/Accepted Baseline/Changed-code/Bootstrap Exception、SP-01 四维度、H07 与 M8A-V10-F1、V-10 视觉状态、M8-B～G 前置、维护者决策清单与 §12 最终签收记录、文档盘点与职责映射。它不是新的 Requirements、ADR 或 Roadmap 权威。

### 验证报告（按阶段）

- [m8-foundation-verification-report.md](./m8-foundation-verification-report.md) — **初始审计**（A-01～A-09，`4c6e9ea`）的逐项验证与门禁记录；其中未完成项已由 Closure 覆盖，保留为历史。
- [m8-a-foundation-closure-report.md](./m8-a-foundation-closure-report.md) — **Foundation Closure**（FC-01～09 + FC-Final）的实施、整改与证据记录：Run Identity、对象级防退化、基线生命周期、Merge/多层采集、Scope 审计、Changed-code、SP-01 PoC、H07、证据治理与 FCE-01～18。
- [m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md) — **最终独立验证**权威摘要：候选 `21d0272…`、正式 run `caa03602…`、V-01～V-12、四门 PASS、正式候选、历史对象变化、V-10 限制与剩余义务。

### 证据与状态

- [m8-evidence-index.md](./m8-evidence-index.md) — **统一证据导航与身份对账**：M8-A 原始证据路径、十维身份、78/79 与 601/637 对账、43/51/8 截图对账、正式 run 与候选基线身份；其他报告不另立证据总账。
- [m8-a-final-independent-validation-evidence-index.md](./m8-a-final-independent-validation-evidence-index.md) — 最终独立验证的**证据附件**：run 摘要、报告 SHA-256、候选/历史基线身份、命令退出码、截图清单与资源清理；从属于统一证据导航。
- [m8-a-foundation-closure-finding-ledger.md](./m8-a-foundation-closure-finding-ledger.md) — **Finding 状态权威**：M8A-R01～R11、R01-F1、M8A-V10-F1 的独立核实、根因、修复、正负 Oracle、剩余风险与关闭状态。
- [m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md) — 一次性 Coverage Bootstrap Exception：正式 run 四项 Changed-code 计数、逐文件/逐对象缺口快照、关键拒绝路径 Oracle 与解除条件；不等于 Changed-code Gate PASS。

### 专题权威（保持独立）

- [m8-native-ui-capability-matrix.md](./m8-native-ui-capability-matrix.md) — 原生 UI 能力矩阵：116 SlotMap 键、13 Factory、rc.5 关键接缝、四维度判定与 M8-B 复用优先级。
- [m8-native-ui-visual-baseline.md](./m8-native-ui-visual-baseline.md) — 原生视觉基线与 D-01～D-11 差异矩阵；A-03 采集 + FC-Final 补采与限制。
- [m8-performance-baseline.md](./m8-performance-baseline.md) — M8-A 历史性能基线（保持历史身份）；M8-C 当前复测与关闭候选见 [m8-c-performance-report.md](./m8-c-performance-report.md) 与 [m8-c-final-report.md](./m8-c-final-report.md)。
- [m8-c-final-report.md](./m8-c-final-report.md) — M8-C Runtime & Resource Optimization 最终报告（M8-DEBT-01/02 = CLOSED，M8-C = MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS）。
- [m8-c-acceptance-ledger.md](./m8-c-acceptance-ledger.md) — M8-C 验收账本（M8CE-01～38）。
- [m8-d-acceptance-ledger.md](./m8-d-acceptance-ledger.md) — M8-D 固定验收账本（M8DE-01～50；执行状态逐项更新，未完成的平台证据不得标记为 PASS）。
- [m8-d-security-threat-model.md](./m8-d-security-threat-model.md) — M8-D D0 安全威胁模型审计快照：trust boundaries、assets、现有控制、abuse cases 与初始缺口。
- [m8-d-storage-data-inventory.md](./m8-d-storage-data-inventory.md) — M8-D D0 存储与数据清单：存储位置、权威分类、敏感数据、Stop/Queue occurrence 状态、Schema v12 字段与删除风险矩阵。
- [m8-d-evidence-index.md](./m8-d-evidence-index.md) — M8-D 统一证据索引：entry identity、Cloud Worker provenance、final candidate 三平台证据、federated input lanes 与剩余证据限制。
- [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md) — M8-D-LINUX Wave 1 Worker 最终报告的历史 Lead 整合记录；final acceptance 以 final-candidate 三平台证据为准。
- [m8-d-finding-ledger.md](./m8-d-finding-ledger.md) — M8-D 缺陷、平台限制、测试设施缺口与证据缺口账本（M8D-F01～F34；含最终关闭与维护者待裁决项）。
- [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md) — M8-D-WINDOWS Wave 1 Worker 最终报告的历史 Lead 整合记录；final acceptance 以 final-candidate 三平台证据为准。
- [m8-d-wave1-consolidated-decision-package.md](./m8-d-wave1-consolidated-decision-package.md) — Wave 1 三平台汇总与 D-RDR-01/02/03 维护者决策包；三项维护者裁决已记录。
- [m8-d-wave2-implementation-log.md](./m8-d-wave2-implementation-log.md) — D-RDR 裁决后的首批 Wave 2 实现/工程修复记录；不是最终候选。
- [m8-d-coverage-governance.md](./m8-d-coverage-governance.md) — M8-D-CG 覆盖率治理与最终三平台 federated Evidence Set 判定。
- [m8-d-final-verification-report.md](./m8-d-final-verification-report.md) — M8-D final candidate 人类可读收口报告：技术验证完成、证据身份、AppleDouble 事件、剩余维护者裁决项与后续门禁。
- [m8-e-final-report.md](./m8-e-final-report.md) — M8-E 最终报告：macOS 正式 run `5c8a98d9…`、Product/Engineering 精确 100%、changed-code 100%×4、Historical PASS；三平台平台证据 BLOCKED，含六项 readiness 判定。
- [m8-e-acceptance-ledger.md](./m8-e-acceptance-ledger.md) — M8-E 验收账本（E-00～E-17、E-01～E-06 交付、最终门禁）。
- [m8-e-finding-ledger.md](./m8-e-finding-ledger.md) — M8-E Findings（F01～F25）与 M8E-RDR-01～06 决策记录。
- [m8-e-evidence-index.md](./m8-e-evidence-index.md) — M8-E 统一证据索引（E0/E-01～E-06/E7、候选与平台 handoff）。
- [m8-coverage-baseline.md](./m8-coverage-baseline.md) — 覆盖率数值权威：初始测量、正式 run、正式候选基线、Accepted Baseline（MD-01）、Changed-code、历史迁移与 M8-E 最终计数（§13）。
- [m8-coverage-scope-and-methodology.md](./m8-coverage-scope-and-methodology.md) — 覆盖率方法与范围权威；§14 为最终合同、§15 为 Formal Run Eligibility、§17 为 M8-E 最终合同与结果。
- [m8-test-quality-audit.md](./m8-test-quality-audit.md) — 测试质量审计（初始快照）与 M8-E 整改/反向验证结果（§6）。
- [m8-platform-release-audit.md](./m8-platform-release-audit.md) — 平台、数据生命周期、发布工程与供应链审计（M8-D/M8-F 输入）。
- [m8-f-release-decision-package.md](./m8-f-release-decision-package.md) — M8-F Release Engineering & Supply Chain 维护者决策包（M8F-RDR-01～08）：已核实的发布/供应链事实基础、逐项选项矩阵与 Lead 建议；**MAINTAINER RULED（2026-12-22）**：首发 `v0.0.0` 直发 latest、推 tag 即授权、GitHub 平台加固全不做、其余五项 ACCEPT；不执行真实发布。配套实施计划见 [已完成计划](../plans/completed/2026-12-22-m8-f-release-engineering.md)（M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；已归档）。
- [m8-f-advisory-triage.md](./m8-f-advisory-triage.md) — M8-F 漏洞审计维护者 triage（**RESOLVED，2026-12-23**）：21 条 advisory 的三层归因（0 条 shipped / 19 条 peer+host / 2 条 dev+test）、8 条阻塞项逐条分析与裁决；8 条例外已物化为 `security/audit-exceptions.json`（expiry `2027-06-30`），每周审计由 `.github/workflows/security-audit.yml` 执行。
- [m8-f-final-report.md](./m8-f-final-report.md) — M8-F 最终报告：发布工程与供应链收尾，机制/证据/运营就绪判定，E4 全部 NOT RUN；**COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**。
- [m8-f-acceptance-ledger.md](./m8-f-acceptance-ledger.md) — M8-F 验收账本：SC-01～SC-20 逐项对账、计划验收条目逐条判定与 readiness verdicts。
- [m8-f-evidence-index.md](./m8-f-evidence-index.md) — M8-F 证据索引：E0～E4 等级总表、sealed run、恢复矩阵、artifact 身份链、npm oracle 探针与证据诚实边界。
- [m8-sp01-native-model-selector-poc.md](./m8-sp01-native-model-selector-poc.md) — SP-01 隔离 PoC 与四维度判定；含 rc.5 菜单结构、SP-01-A/B/C/D、上游最小扩展合同与 §13 MD-02 后续架构决策（Composer Selective Native Fork）。
- [m8-h07-investigation.md](./m8-h07-investigation.md) — H07 非确定性失败专项调查：失败路径、225 次重复、根因未确立与剩余风险。
- [m8-external-validation-prompt.md](./m8-external-validation-prompt.md) — 已执行的固定候选复验合同（`CANDIDATE_SHA` + 七项指纹 + 命令合同）。

### 计划与需求

- [初始审计计划](../plans/completed/2026-12-03-m8-a-foundation-capability-audit.md) — 已完成并归档。
- [Foundation Closure 计划](../plans/completed/2026-12-03-m8-a-foundation-closure.md) — 已执行、最终验证并获维护者最终签收；已归档。
- [ADR-0036 — Fusion Composer 选择性原生 Fork](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) — M8-B1 目标架构与 B1-PRE 前置问题；可行性未验证。
- [M8 技术设计](../architecture/m8-technical-design.md) — M8-B～G、G8-01～09 与维护者待决清单。
- [M8 Native UI Conformance 需求](../requirements/m8-native-ui-conformance.md) / [M8 测试覆盖率与质量需求](../requirements/m8-test-coverage-quality.md) — M8-B 与 M8-E 的验收要求。

## M8-G 文档导航（2026-12-24，COMPLETED / MAINTAINER ACCEPTED）

- [m8-g-final-report.md](./m8-g-final-report.md) — M8-G 最终报告：最终候选 `3fd5789ef1ff9533862b916408001f3e9aa90c1c`、CI `51511918894` / evidence `51511918993` SUCCESS、15-lane 联合证据集 `cca82be5…` PASS/ELIGIBLE、覆盖率精确 100%（Product 103/103、Engineering 92/92）、G8-01～09 判定与诚实边界；**COMPLETED / MAINTAINER ACCEPTED（2026-12-24；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF；G8 总体 = PASS WITH RECORDED LIMITATIONS；E4 NOT RUN；真实发布与 M9 延期/未授权）**。
- [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md) — M8-G 固定追踪矩阵：AC-01～24 / S-01～10 / UI-01～31 / UI-C01～07 / M8-DEBT-01～04 / Coverage Requirements 的逐项判定、Evidence Level（E0～E4）、Runtime Environment、Fresh / Historical 与 M9-only。
- [m8-g-evidence-index.md](./m8-g-evidence-index.md) — M8-G 统一证据索引：最终候选身份、15-lane 联合证据集、覆盖率/测试/性能/平台/发布/视觉证据与诚实边界。
- [m8-g-acceptance-ledger.md](./m8-g-acceptance-ledger.md) — M8-G 验收账本：G8-01～09 与计划验收条目的逐项判定。
- [M8-G 实施计划](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md) — M8-G：Integrated Acceptance & G8（**COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS）；最终候选冻结与 G8-01～09 集成验收；真实 tag / Release / publish 与 M9 仍 DEFERRED / NOT AUTHORIZED，E4 NOT RUN；已归档。

## Post-M8 DSH 兼容文档导航（2026-12-24，IN PROGRESS）

- [post-m8-dsh-compat.md](./post-m8-dsh-compat.md) — Post-M8 DSH `0.3.0-rc` 兼容台账：固定输入、上游变更记录、九条用户接缝的 rc.4 实测状态（含 PARTIAL 项）、证据与诊断索引；现行支持合同仍以 [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) 为唯一真源。
- [ADR-0041 — Post-M8 DSH 兼容](../decisions/ADR-0041-post-m8-dsh-compat.md) — 首发前开发 Pin `0.3.0-rc.4` 授权、逐版实测提升与不双维护 `0.2.2-rc.5` 的正式决策。
- [实施计划](../plans/active/2026-12-24-post-m8-dsh-compat.md) — Post-M8 DSH 0.3.0 兼容实测计划（active）。

## M8-B2 文档导航（2026-12-06）

- [m8-b2-verification-report.md](./m8-b2-verification-report.md) — **M8-B2 canonical verification report**：Approval / Recovery / Plan / Statistics 实施证据、final artifact identity、E3 矩阵、视觉矩阵、Coverage、B2E-01～40 原始验收对账、DEC-B2-04/05 补证、真实限制与最终签收。当前 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**。
- [m8-b2-design-decisions.md](./m8-b2-design-decisions.md) — DEC-B2-01～06 正式决策位置：Global Plan / Statistics pill 边界、Native Todo Authority Separation、Projection Boundary、Approval Concurrency、Statistics Deferred Remediation。
- [m8b2-d-f01-statistics-information-architecture.md](./m8b2-d-f01-statistics-information-architecture.md) — **M8B2-D-F01 = CLOSED（2026-12-07）**：DEC-B3-11 FALLBACK_C 信息架构已实现并通过维护者最终视觉签收；历史延期义务保留。
- 计划：[2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md](../plans/completed/2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md)（已完成并归档）。

## M8-B3 文档导航（2026-12-06）

- [ADR-0038 — Native Presentation and Stop Execution-generation Semantics](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) — DEC-B3-04～09 的正式架构权威：原生呈现、原生 Composer、原生活动、Lead Stop = Global Stop、执行代际撤回与独立排队发生；仅部分取代 ADR-0027 的身份终止与永久域 Latch 语义。
- 计划：[2026-12-06-m8-b3-native-workbench-handoff-final-ui.md](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) — 已归档 B3 计划；第一轮、R、R2、R3、R4、FR 与 FR-Closeout 记录及 R2E/R3E/R4E/COE 总账均在此。**M8-B3 = COMPLETED / MAINTAINER ACCEPTED（2026-12-07）**；Final M8-B UI Acceptance = ACCEPTED；M8B1-D-F01 / M8B2-D-F01 = CLOSED。
- [m8-b3-r2-native-architecture-decision-package.md](./m8-b3-r2-native-architecture-decision-package.md) — **R2 canonical native-architecture decision package**：sentinel 33/33 activity-only 与 fallback wake 失败 oracle、queue hold 16/16、strict Native Stop origin/durable-before-cancel BLOCKED、Lead pill suppression BLOCKED、十个字段 blocker、最小公开 seam、安全与工作量建议；不是最终候选 PASS。
- [m8-b3-r2-final-report.md](./m8-b3-r2-final-report.md) — **R2 final evidence report**：A Native Activity / B Global Stop / C UserTask Continuation / D Queue / E UI / F Engineering / G Remaining Decisions 与 R2E-01～32 当前证据表；等待 root formal coverage/build/pack 与 Resize 结果，当前总体 BLOCKED / PARTIAL。
- [m8-b3-r3-final-architecture-decision.md](./m8-b3-r3-final-architecture-decision.md) — **R3 有限架构裁决**：Native Stop Primary REJECTED / FALLBACK_EXPLICIT_FUSION_STOP、Statistics FALLBACK_C、Native Resize parity、sentinel NOT SHIPPED。
- [m8-b3-r3-historical-object-ledger.md](./m8-b3-r3-historical-object-ledger.md) — **R3 Historical 11 项账本**：全部 Type D engineering provider-anchor defects；0 legal remap；最小治理决策，不是 Historical PASS。
- [m8-b3-r3-final-report.md](./m8-b3-r3-final-report.md) - **R3 当前证据报告**:真实 SIGKILL 8/8、packed stats 50/50、trusted Stop browser PASS;Queue FIFO/claim、Historical 身份与 Engineering coverage 阻塞;总体 BLOCKED / PARTIAL,不是最终签收。
- [m8-b3-r4-native-queue-send-audit.md](./m8-b3-r4-native-queue-send-audit.md) — **R4 原生队列入口与生命周期源码审计**（精确 rc.5）：Send/steer 路径、`session/updateQueue` edit/remove/steer、无 send-now/reorder、claim 与 pre-step reject 语义、graceful/abnormal 处置差异；DEC-B3-13/14 的公开接缝依据。
- [m8-b3-r4-historical-object-ledger.md](./m8-b3-r4-historical-object-ledger.md) — **R4 Historical 11 项独立复核（修正 R3 结论）**：11 个 tuple 是候选坐标下的历史翻译锚点，baseline 对象本身合法且有覆盖；真实缺陷在历史比较层的 branch locationIndex 漂移与 statement end-line 插入边界；精确例外身份与证据。
- [m8-b3-r4-final-report.md](./m8-b3-r4-final-report.md) — **M8-B3-R4 最终证据报告**：DEC-B3-13/14 合同、Queue Release 实现与验证、Coverage 治理（DEC-B3-15/16/17）、最终 packed 候选、统一工程门禁、视觉矩阵与维护者待决事项。
- [m8-b3-fr-final-report.md](./m8-b3-fr-final-report.md) — **M8-B3-FR 复验账本（历史入口记录）**：FR 轮次统一候选与正式覆盖证据；最终状态已由 FR-Closeout 取代。
- [m8-b3-fr-closeout-report.md](./m8-b3-fr-closeout-report.md) — **M8-B-FR-Closeout 最终报告（当前权威）**：三项 UI 收口（Hero 原生模式选择器 / Sidekick 交接块 / Status Dock）= ACCEPTED；真实 Host crash/race 与等效安全策略、capability 113/113、visual 109/109、formal-7 四门与 exact 100%×4、唯一候选身份、m7-uninstall 159/159；Final M8-B UI Acceptance = **ACCEPTED**，Commit / Push = **EXECUTED**（2026-12-07 授权）。
- [m8-b3-fr-closeout-ledger.md](./m8-b3-fr-closeout-ledger.md) — **M8-B-FR-Closeout 固定验收账本（当前权威）**：COE-01～32、DEC-B3-19 角色级 Native Subagent 封禁、真实 Host/Provider crash 安全与等效安全证据、Interrupt 合同取代、三项 UI 整改（ACCEPTED）、统一候选与未关闭项；M8B1-D-F01 / M8B2-D-F01 = CLOSED。
- [m8-native-ui-capability-matrix.md](./m8-native-ui-capability-matrix.md) — rc.5 能力与 R2 当前裁决更新；历史 SP-04 / 控制布局证据保留。
- [m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md) — 旧严格相邻义务 **SUPERSEDED BY DEC-B3-05**；替代整改 DEC-B3-10 已实现并由维护者最终视觉签收，**Finding = CLOSED（2026-12-07）**，不归类为 Unavoidable Upstream Limitation。

## M8-B1-A 文档导航（2026-12-05）

- [m8-b1-a-verification-report.md](./m8-b1-a-verification-report.md) — **B1-A 唯一综合验证与维护者签收入口**：Native Lead authority、initialization provenance、legacy persistence、command retirement、derived projection、真实 packed Host、coverage、AR-A01～06、B1AE-01～24 与 recorded limitations；B1-A = COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS。
- 计划：[2026-12-04-m8-b1-a-native-lead-authority.md](../plans/completed/2026-12-04-m8-b1-a-native-lead-authority.md)（已完成并归档；B1-B～E 未授权）。
- [m8-b1-a-closeout-report.md](./m8-b1-a-closeout-report.md) — **B1-A-Closeout 唯一综合入口**：BA-R01～03、FR-01～03、durable initialization、真实 Sidekick request、恢复矩阵、coverage 与维护者签收；Closeout = COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS。

## M8-B1-B/C/D/E 文档导航（2026-12-05）

- [m8-b1-b-e-verification-report.md](./m8-b1-b-e-verification-report.md) — **B1-B/C/D/E 综合验证与签收入口**：路由生命周期、原生 options Slot、Native Controls、packed Host/Chromium、F1-Closure、CRG 最终工程门禁；B1-B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS）。
- [m8-b1-fr-final-closure-report.md](./m8-b1-fr-final-closure-report.md) — FR-B1～FR-B4 最终验证、CRG-01～07 与最终维护者签收状态；M8-B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS。
- [m8-b1-final-acceptance-decisions.md](./m8-b1-final-acceptance-decisions.md) — DEC-B1-01～03；Native Control Placement 延期整改、Blank Hero 边界、Agent Team/TeamBoard 延期验收。
- [m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md) — 旧严格相邻义务 **SUPERSEDED BY DEC-B3-05**；替代整改 **OPEN / REPLACEMENT NOT YET VERIFIED**；历史测量保留，最终视觉义务不自动关闭。
- 计划：[2026-12-05-m8-b1-b-e-native-integration.md](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)（已完成并归档；此处 “M8-B2/B3 仍 NOT AUTHORIZED” 是 2026-12-05 时点状态）。

## M8-B1-PRE 文档导航（2026-12-04）

- [m8-b1-preflight-report.md](./m8-b1-preflight-report.md) — **M8-B1-PRE 唯一综合入口**：总体裁决、源码/许可证、依赖闭包、Chain/Hero、子 Slot/第三方/待决交互、原生行为基线、配置权威、Fork 工程/Coverage、Findings、B1-A～E 实施合同与 B1PE-01～22 退出验收；B1-A～E = NOT STARTED。
- [m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md) — **ARCH-02/ARCH-03 专项补充调查**（2026-12-04 AUTH round）：Composer runtime 所有权、overlay 语义、候选 IA-A～E、CA-A～E 写权威审计、真实 PoC、联合架构裁决、最小上游 R4/R5/CA-E、AUTH-E01～20。
- [m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md) — **MSF round 综合报告**（2026-12-04）：Selective Native Model Selector Fork 再评估；原生 Model Selector 架构/闭包/生命周期/子槽所有权、候选 MSF-A～F、真实选择性 Fork PoC（55/55）、普通 Session NATIVE-DERIVED 与子槽回归、Fusion 角色选择、MSF-B 推荐与 D1～D8、MSFE-01～22 退出验收。
- [m8-b1-preflight-virtual-model.md](./m8-b1-preflight-virtual-model.md) — **MSF-14 专项报告**（2026-12-04）：Virtual Fusion Model + Native Selector + Slot Composition 候选调查；**VM-G1 FAILED**（无合法 Session-aware catalog 过滤接缝），真实 48 checks/0 failures；虚拟模型全局可见、真实模型仍可选、全局默认污染；10 问回答、VME-01～16、D9～D12；推荐保留 MSF-B。
- [m8-b1-preflight-mapping-a.md](./m8-b1-preflight-mapping-a.md) — **Mapping A 专项报告**（2026-12-04）：Native Lead Authority + Fusion Sidekick Authority + 原始原生 Selector；真实隔离 PoC 82 checks/0 failures（含页面 reload 与真实 Host restart）；MA-G1 = PASS WITH CONDITIONS；Native Global Default Isolation = NOT ACHIEVED（GD-A 不可行，GD-B 已获维护者批准）；Batch Freeze = CONTRACT CHANGE REQUIRED；MAE-01～16、MD-A1～A7；**Mapping A 已被维护者正式接受为 M8-B1 目标架构（ADR-0037）**，MSF-B 保留为 VERIFIED FALLBACK。
- [ADR-0037 — Native Lead Model Authority and Fusion Sidekick Slot Composition](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) — M8-B1 最终目标架构与 DEC-A1～A7；部分取代 ADR-0036 的 Composer Fork 实施路线，历史决策与负面发现保留。
- [m8-b1-preflight-license-matrix.md](./m8-b1-preflight-license-matrix.md) — PRE-01 独立权威附件：rc.5 安装产物 ↔ 上游 tag 全量对账、MIT/OFL/品牌边界、License Matrix 与 LIC-01～09 义务清单（B1PE-02 = PERMITTED WITH OBLIGATIONS）。
- [m8-b1-preflight-dependency-closure.md](./m8-b1-preflight-dependency-closure.md) — PRE-02 独立权威附件：原生 Composer 最小完整依赖闭包逐文件分类（R1/R2/F1/F2/A1/X1/B1/U1）、公开导出与私有接缝边界、构建可行性实验与规模数字。
- 计划：[2026-12-04-m8-b1-preflight.md](../plans/completed/2026-12-04-m8-b1-preflight.md)（B1-PRE 已完成并归档；架构决策已入库；未进入 B1-A）。

## 推荐命名

使用小写中划线命名，例如：

```text
<topic>.md
```