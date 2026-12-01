# CMRR 跨模块不变量矩阵

本文件是 CMRR 的综合验收依据：每条不变量跨越多个工作包，因此不能用单个模块的单元测试代替。
每条都给出**独立事实**（真实原生事件、持久化状态、执行计数或独立账本）与当前证据位置。

权威追踪见 [CMRR Finding Ledger](./cmrr-finding-ledger.md)；运行证据索引见
[CMRR 证据索引](./cmrr-evidence-index.md)。

## 不变量

| # | 不变量 | 关联工作包 | 独立事实 | 回归证据 |
|---|---|---|---|---|
| I-01 | 无合法 durable identity 则无 Fusion 业务执行资格 | WP-01、WP-06 | 原生工具 body 执行计数、工具错误文本 | `tests/native/cmrr-admission.spec.ts`（Fusion 子 Agent 零执行、Sidekick 冒充零执行、普通 Agent 同一工具执行一次） |
| I-02 | 被撤回的代际不能产生新 Effect | WP-01、WP-02 | 原生 start seam 调用计数、AbortSignal 状态、effect journal 状态 | `tests/native/cmrr-teardown.spec.ts`（admission 拒绝时 invoke 零调用；在途 start 收到 abort）；`tests/native/cmrr-revocation.spec.ts` |
| I-03 | 未核实的未知原生事实不能错误开放 Resume，也不能在确认后被报告为已收敛 | WP-01、WP-05 | SQLite effect 与 activation 状态、recovery case 计数、`resume` 返回、`convergence` 持久值、原生请求计数 | `tests/unit/cmrr-authority.spec.ts` 6 例（Pause 已写 uncertain 后重启、二次重启不重复建 Case、effect-only 确认后 convergence 仍 uncertain、**activation-only 确认后 convergence 仍 uncertain（EXTV-01）**、防御性拒绝、Stop 不可恢复） |
| I-04 | 用户能核实实际授予的操作范围 | WP-02 | 原生工具语义（Session 有效目录、workdir 解析）、卡片字段 | `tests/unit/cmrr-approval-facts.spec.ts` 8 例；`tests/native/cmrr-approval.spec.ts`（真实 hold 投影、理由分离、单次结算） |
| I-05 | 原始证据保持真实因果归属 | WP-03、WP-04 | 原生 call/result 事件序列、evidence 行、originKnown | `tests/unit/cmrr-evidence.spec.ts` 7 例 |
| I-06 | 旧任务内容验收不能接受新版内容 | WP-03、WP-04、WP-05 | 冻结 snapshot 内容 vs 当前 task 内容、acceptance 行、plan 计数 | `tests/unit/cmrr-plan.spec.ts`（修订内容拒绝；无关修订仍通过） |
| I-07 | Lead 与 Sidekick 均能完成正式分工 | WP-04 | task 状态、acceptance kind、无额外 Sidekick/Batch | `tests/unit/cmrr-plan.spec.ts`（Lead-only 计划完成链、Sidekick 任务拒绝） |
| I-08 | 幂等重放不改变原始操作结果 | WP-01、WP-04 | 不可变 revision 行、`task_progress.task_revision`、写入计数 | `tests/unit/cmrr-plan.spec.ts` 4 例；`tests/unit/sqlite.spec.ts` v10→v11 迁移 |
| I-09 | 每个 Native Session 只统计一次 | WP-05 | 独立逐 Session 账本、Host `sidekickHistory` 生命周期 | `tests/unit/cmrr-client.spec.ts` 3 例 |
| I-10 | 实际模型来源于真实请求 | WP-05 | 原生 `modelSelection.lastUsed` vs `next/pending` | `tests/unit/cmrr-client.spec.ts` 2 例；`tests/unit/m7-stats.spec.ts`（更新淘汰断言） |
| I-11 | Handoff 卡片不重放业务 Effect | WP-01、WP-05 | 原生请求计数、handoff 持久化状态、transcript 卡片身份 | `tests/native/cmrr-client.spec.ts`（恰好一张 interrupt 卡、无重复、请求数不变） |
| I-12 | 普通 Mode 不进入 Fusion 权威域 | WP-01、WP-06 | 派生缓存内容、diagnostics 文本、原生请求文本 | `tests/native/cmrr-isolation.spec.ts` 3 例 |
| I-13 | 资源回收只作用于本 Run 真实拥有的资源 | WP-07 | fake inspector 实例身份、fake signal sink 记录 | `tests/unit/e2e-process-ownership.spec.ts` S01～S23 |
| I-14 | 无法核实零残留不能报告清理成功 | WP-07 | 清理结果类型、保留的 lease/profile、reaper 重试 | 同上 S06/S08/S10/S14/S15；`tests/unit/e2e-browser-lifecycle.spec.ts` |

**外部专项复验（2026-12-01）补充**：首次外部复验发现 I-03 的 activation-only 变体未被覆盖——
当恢复 Case 只包含 `uncertain` Activation（无 `uncertain` Effect）时，用户确认后 durable
`convergence` 被写为 `settled`，违反“未核实未知原生事实不能报告已收敛”。该缺陷（EXTV-01）已在
`confirmRecoveryTx` 修复：确认时继续合计 Effect 与 Activation；`cmrr-authority.spec.ts` 的
activation-only 用例修复前失败、修复后与其余 5 例共 **6/6** 通过，packed E3 recovery **36/36**。
关闭记录见 [CMRR 外部专项复验报告 §8](./cmrr-external-validation-report.md)。

## 业务主链组合

正式主链由既有 E2/E3 场景与 CMRR 新增 E1 组件共同覆盖，而不是人为串成一个超长测试：

| 主链环节 | 覆盖 |
|---|---|
| Lead 创建正式 Global Plan（Lead + Sidekick 任务） | `cmrr-plan.spec.ts`、既有 `m5-workflow.spec.ts` |
| Lead 执行并正式接受自己的任务 | `cmrr-plan.spec.ts` PLAN-02 |
| Batch define → 同批修订 → delegate → 侧执行 → evidence → complete → review | 既有 `m5-workflow.spec.ts`/`m5-chain.spec.ts` + `cmrr-plan.spec.ts` 的 reviewedBatch 路径 |
| 无关计划修订后旧 Batch 仍合法 | `cmrr-plan.spec.ts` PLAN-01 第二例 |
| 目标任务实质修订后旧验收不能接受新内容 | `cmrr-plan.spec.ts` PLAN-01 第一例 |
| Lead 最终 Global Acceptance | `cmrr-plan.spec.ts` PLAN-02 |
| Pause → 未决取消窗口 → recovery → 显式 Resume | `cmrr-authority.spec.ts`、`m6-recovery.spec.ts`、`cmrr-client.spec.ts` |
| Interrupt Handoff 卡片 | `cmrr-client.spec.ts` UI-DEF-05 |
| 正式 Client 与 Host 权威一致 | `cmrr-client.spec.ts`（E1 legal actions/统计）+ Packed E3（外部验证） |

## Oracle 要求

- Execution：真实原生请求与工具调用计数。
- Approval：真实操作参数、授权决定、真实副作用。
- Evidence：原生事件序列与发生身份。
- Plan：冻结 Task 内容与独立验收预期。
- Statistics：逐 Native Session 账本。
- Handoff：持久化记录与真实 transcript。
- Recovery：SQLite 未决事实与实际原生状态。
- Resources：可核实进程实例与端口所有权。

禁止的替代：组件存在即 PASS、命令字符串正确即 PASS、刷新前后数字相同即统计正确、事务成功即
业务写入正确、无重复数据库写入即完整幂等、没有报错即安全收敛、pgrep 返回空数组即无残留。
