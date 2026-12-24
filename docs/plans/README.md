<div align="center">

# 开发计划（Plans）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

仅存放**单次具体任务**（大型开发任务、重构或迁移）的实施设计与执行计划，例如：

- 单次 feature 开发；
- 模块 refactor；
- 版本或架构 migration；
- 单项 architectural change。

## 目录结构

```text
active/     正在执行或尚未开始的单次任务计划
completed/  已完成并归档的单次任务计划
```

任务完成并验证合入后，将计划从 `active/` 迁移到 `completed/`：

```text
active/
→
completed/
```

有长期参考价值的计划不应删除。

## 不应该存放什么

- **跨版本路线图、里程碑排期或进度总账**（唯一真源在 [`../roadmap/README.md`](../roadmap/README.md)，严禁在 `docs/plans/` 内维护）；
- 小型任务的临时 TODO；
- 已被放弃且无参考价值的草稿（可直接删除）；
- 正式设计文档（放入 `../architecture/` 或使用 `../../.agent/templates/design.md`）。

## 当前状态

active：

- [2026-12-24-post-m8-dsh-compat.md](./active/2026-12-24-post-m8-dsh-compat.md) — Post-M8 DSH 0.3.0 兼容实测计划：旧基线留证、`0.3.0-rc.4` 候选开发树、逐接缝台账与逐版实测矩阵；授权见 [ADR-0041](../decisions/ADR-0041-post-m8-dsh-compat.md)；IN PROGRESS。

completed：

- [2026-12-24-m8-g-integrated-acceptance.md](./completed/2026-12-24-m8-g-integrated-acceptance.md) — M8-G：Integrated Acceptance & G8 实施计划；**COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS；真实 tag / Release / publish 与 M9 仍 DEFERRED / NOT AUTHORIZED，E4 NOT RUN；已归档。
- [2026-12-22-m8-f-release-engineering.md](./completed/2026-12-22-m8-f-release-engineering.md) — M8-F：Release Engineering & Supply Chain 实施计划；与 [M8F-RDR 决策包](../reference/m8-f-release-decision-package.md) 一体；**COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；Phase 1～8 + 独立审查整改完成，恢复矩阵 15/15，E4 NOT RUN，真实 tag / Release / publish 仍未授权；已归档。
- [2026-12-08-m8-c-runtime-resource-optimization.md](./completed/2026-12-08-m8-c-runtime-resource-optimization.md) — M8-C：Runtime & Resource Optimization（M8-DEBT-01/02 = CLOSED；Native Subagent lifecycle 修复；Formal Coverage / Engineering / Packed Candidate PASS；M8-C = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS，2026-12-08；已归档）。
- [2026-12-06-m8-b3-native-workbench-handoff-final-ui.md](./completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) — M8-B3：Native Workbench、可信内部委派、七类 Handoff、M8B1-D-F01 / M8B2-D-F01 强制整改、真实 Agent Team TeamBoard 兼容与最终 UI / Coverage / 工程门禁集成；M8-B3-FR-Closeout = COMPLETED，Final M8-B UI Acceptance = ACCEPTED（2026-12-07），M8B1-D-F01 / M8B2-D-F01 = CLOSED，Commit / Push 已按授权执行；已归档。
- [2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md](./completed/2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md) — M8-B2：Native Approval / Recovery / Global Plan / Statistics 集成（B2-A～E）；M8-B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；M8B2-D-F01 OPEN（M8-B3 强制整改）；已归档。
- [2026-12-05-m8-b1-b-e-native-integration.md](./completed/2026-12-05-m8-b1-b-e-native-integration.md) — M8-B1-B/C/D/E：Native Fusion Integration & Lifecycle Completion（B1-B/C/D/E + F1-Closure + FR + CRG-01～07；M8-B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；M8B1-D-F01 Deferred / M8-B3 强制整改）。已归档。
- [2026-12-05-m8-b1-a-closeout.md](./completed/2026-12-05-m8-b1-a-closeout.md) — M8-B1-A-Closeout：Initialization Correctness & Persistence Recovery（COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS）。
- [2026-12-04-m8-b1-a-native-lead-authority.md](./completed/2026-12-04-m8-b1-a-native-lead-authority.md) — M8-B1-A：Native Lead Authority & Persistence 正式实施；B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；B1-B～E 后续由 2026-12-05 Plan 完成并签收。已归档。
- [2026-12-04-m8-b1-preflight.md](./completed/2026-12-04-m8-b1-preflight.md) — M8-B1-PRE：Composer Fork 可行性调查、AUTH/MSF/MSF-10b/MSF-14 补充调查与 Mapping A 最终架构选择；M8-B1-PRE = COMPLETED / PASS WITH LIMITATIONS；Mapping A = ACCEPTED（ADR-0037，DEC-A1～A7）；B1-A～E = NOT STARTED。已归档。
- [2026-12-03-m8-a-foundation-closure.md](./completed/2026-12-03-m8-a-foundation-closure.md) — M8-A Foundation Closure（FC-01～09 + FC-Final）：已执行、完成最终独立验证并获维护者最终签收（M8-A = MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；Coverage Accepted Baseline = ACCEPTED；视觉参考 = ACCEPTED AS FOUNDATION；M8-B1 架构调整为 Composer Selective Native Fork），已归档。

- [2026-12-03-m8-a-foundation-capability-audit.md](./completed/2026-12-03-m8-a-foundation-capability-audit.md) — M8-A 初始 Foundation & Capability Audit（A-01～09）：能力矩阵、视觉基线、性能基线、覆盖率基础设施、平台/发布审计与技术设计（已完成并归档；后续 Closure 计划亦已归档）。
- [2026-12-02-cmrr-contract-closure.md](./completed/2026-12-02-cmrr-contract-closure.md) — CMRR-CC：跨里程碑合同闭合及提交前定点复核（实施与验证完成；不等于维护者签收或发布）。
- [2026-11-30-m7-implementation.md](./completed/2026-11-30-m7-implementation.md) — M7 Implementation（M7-B～G）：Implementation Preflight PRE-01～03、正式双角色工作台/历史/生命周期、运行控制与审批/Recovery、Handoff/Plan、模型配置/统计、生产装配与 G7 证据（已完成；M7-G = COMPLETED（2026-11-30 外部验证），G7 = PASS）。
- [2026-11-30-m7-b-g-candidate.md](./completed/2026-11-30-m7-b-g-candidate.md) — M7 第二轮（M7-B～G）候选实施计划（已由维护者授权并执行，归档）。
- [2026-11-30-m7-foundation.md](./completed/2026-11-30-m7-foundation.md) — M7 Foundation（含 FND-R 收尾）：PF-09～13、生产审批装配、`types:packed`、原生 Client 接缝、结构化 Projection、真实浏览器 E3 与非嵌套 Sandbox（已完成；Foundation = PASS WITH LIMITATIONS，G7 = NOT RUN）。
- [2026-11-28-monorepo-and-dsh-baseline.md](./completed/2026-11-28-monorepo-and-dsh-baseline.md) — 项目初始化：四包 pnpm workspace、单一发布包 `dsh-fusion-mode`、DSH `0.2.2-rc.1`/`0.2.2-rc.5` 基线与生命周期冒烟（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-28-project-rename.md](./completed/2026-11-28-project-rename.md) — 项目更名：包名、仓库地址、patch 行、服务键、环境变量与通道统一为 `dsh-fusion-mode`；重写根 README 与 CHANGELOG（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-28-docs-migration.md](./completed/2026-11-28-docs-migration.md) — 将 `dsh-fusion-mode` 四卷文档迁入九分区文档系统、清理脚手架文档并修复失效链接（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-28-m1-native-integration.md](./completed/2026-11-28-m1-native-integration.md) — M1：原生接口合同、独立 Fusion Mode（agent preset）、原生 PTC 集成、M1-A～D 验证与 G1 证据（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-28-m2-domain-state-and-persistence.md](./completed/2026-11-28-m2-domain-state-and-persistence.md) — M2：领域合同、SQLite v2 迁移、Session 隔离与可信 Actor、事务状态/命令队列、Handoff/Effect Journal、幂等与跨进程恢复、G2 验收（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-28-m3-native-dual-agent-core.md](./completed/2026-11-28-m3-native-dual-agent-core.md) — M3：原生双 Agent 主链与控制权协议，Batch/Sidekick 生命周期、五类 Handoff、同批原生 resume、独立路由、统一 Effect Dispatch、Schema v3 与单写者锁、G3 验收（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-29-m4-communication-evidence-continuation.md](./completed/2026-11-29-m4-communication-evidence-continuation.md) — M4：通信池 Search/Query、原始工具证据索引、Continuation 联合提交与版本解析、Lead 修复补充与激活上下文快照、双角色 Compaction 验证（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-29-m5-global-plan-batch-acceptance.md](./completed/2026-11-29-m5-global-plan-batch-acceptance.md) — M5：Global Plan、批次工作流与整体验收（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。
- [2026-11-29-m6-user-control-approval-runtime-fallback.md](./completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) — M6：用户控制（Stop/Pause/Steering）、独立审批安全、保守恢复与事件驱动 Runtime 兜底、低内存构建与 DSH `0.2.2-rc.5` 兼容基线，以及 G6 验收（已完成；里程碑与发布状态见[路线图](../roadmap/README.md)）。

## 推荐命名

使用小写中划线命名，例如：

```text
YYYY-MM-DD-<short-title>.md
```

可参考 `.agent/templates/plan.md` 模板。
