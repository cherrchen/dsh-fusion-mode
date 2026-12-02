# CMRR-CC — 跨里程碑合同闭合

## 基线与授权

- 原始双路审查：`23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb`；CMRR 起点：`352c550958a7085694a236d4e5b413a301f248bf`。
- Closure Review 与实施起点：`0451b4ea47c9dd6f2682c0711d2abadb9f888721`。本地 `main`、`origin/main` 与 GitHub `refs/heads/main` 一致；候选包含保留的未提交 CMRR-CC 改动。基线的 CMRR 为 7 个提交、66 个文件。
- 保留 M1–M7 与 CMRR 已接受架构；本轮不是里程碑。实施阶段未授权提交；最终复核只授权有限补证、commit 和正常推送。仍不授权 tag、发布、M8/M9、真实 Provider 或上游修改。
- [CMRR Finding Ledger](../../reference/cmrr-finding-ledger.md) 是唯一问题追踪权威；保留 CMRR 历史结论与两路复审来源。

## 实施顺序与当前状态

| 批次 | 合同 | 状态 |
| --- | --- | --- |
| A | CC-00 核对基线及原始 Oracle；CC-06 资源所有权与联合清理证明（F9/F10） | 已实施；受控 fixture 和最终真实 Run 对账完成 |
| B | CC-01 恢复与运行权威（F1/F7/R05）；CC-03 完整知情审批（F2） | 已实施，取得 E1/E2 与 Packed 专项证据 |
| C | CC-04 因果证据（F3）；CC-02 任务内容、独立 Lead 验收、历史资格与重放（F4/F5-A/F5-B/F6/R02-C） | 已实施，通过 E1/E2 和原始 v10 副本复验 |
| D | CC-05 Handoff 展示对账（F8） | 已实施，E2 故障注入与 Packed 主链通过 |
| E | CC-07 综合回归、Packed E3、候选与新鲜原生 Sandbox 证据 | 已冻结候选并补齐提交前定点证据 |

## CC-02 设计检查点：内容世代、实施、验收与资格

为区分常被混用的五个概念，本轮在 v11 之上只做单调追加迁移（v12），并把推理规则固定如下。

- **语义身份（semantic identity）**：`plan_tasks.content_revision` 记录产生当前语义内容的 Plan revision。语义变化（含 A→B→A）推进世代；无关修订不推进。没有当前实施证明的旧 `implemented` 仍可审计，但对外读作 `pending`。
- **实施（implementation）**：一条 `task_progress` 实现行只在 `content_revision` 与该任务当前世代**精确相等**且角色/会话/批次归属严格匹配（Lead：Lead 原生 Session、`batchId` 为空；Sidekick：真实 batchId 与该批原生 Sidekick Session）时才算现行实施。无世代的旧实施行不再有正向推论，需重新显式 `implemented`。
- **验收（acceptance）**：`acceptances.task_content_json` 只记录**这一次通过判定所证明的内容身份子集**（`[{taskId, contentRevision}]`），不复述计划计数或摘要；仅在正确 kind、Lead 原生来源、同一 userTask/plan 且目标精确匹配时接受。
- **资格（qualification）**：`status === 'accepted'` 本身不构成资格。`taskAcceptanceQualifies` 要求：v12 通过记录带精确 taskContent（id+世代+角色 kind+userTaskId/planId+Lead 来源）；Sidekick 任务还需被接受批次、精确不可变批次修订与快照范围。旧无出处记录仅在不可变批次修订含该精确内容、Lead 所作批次 pass、且从判定 revision 到当前每个 plan revision 快照都保持同一内容时才合格（缺一即不补证明）。
- **审计（audit）**：历史行永不改写。不合格的旧 `accepted` 不会被修改——重开一个批次或在 Lead 任务上显式 `running`/`pending` 进度显式把任务降为 `pending` 重新走证明；原始验收记录保持原样。
- **依赖两方向**：批次验收的依赖门槛与独立/全局验收的终态门槛都走同一资格谓词——无论依赖方向是 Lead→Sidekick 还是 Sidekick→Lead，"已接受但不合格"都不能满足依赖。
- **重放（replay）**：`taskProgress` 用记录的 revision（可能为 `null` + `revisionSource:'historical-unprovable'`）；批次和全局验收重放用原记录的判定，不读取当前状态作替代。

## 原始证据与门禁

- Astra 原始输入在本地 `evidence/cmrr-closure-0451b4ea/`；保留原断言、日志和 v10 样本。原双路证据在 `evidence/full-review-23e5d8a5/`。旧库仅从独立副本打开。
- 两个核心设计检查点分别记录恢复事实/确认/执行资格，以及任务内容/实施/验收/依赖：[cmrr-cc-recovery-authority.md](../../architecture/cmrr-cc-recovery-authority.md) 与 [cmrr-cc-plan-acceptance.md](../../architecture/cmrr-cc-plan-acceptance.md)；只在现有状态不足以证明事实时做单调迁移。
- 先验证资源安全，通过受控信号与进程 fixture，再扩大真实浏览器运行。按同一最终 Artifact 验证 E1/E2/E2P、M7 Packed E3、原生 Sandbox 及影响范围内的 G1–G7；不可将历史证据标为新鲜。
- 最终固定生产源码、测试驱动、锁文件与实际安装产物身份；任一产品缺口、必要证据缺失或门禁失败均不推荐签收。

## 候选与阻塞

计划按实施与验证完成归档。最终候选身份、新鲜证据和未执行范围见[验证报告 §9](../../reference/cmrr-verification-report.md#9-cmrr-cc-合同闭合复核)。归档不是 M7 维护者正式签收，也不改变 M8 准入或发布状态。
