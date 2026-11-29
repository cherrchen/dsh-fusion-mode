<div align="center">

# M5 Global Plan、批次与验收的必守事实（Agent 知识）

中文 | [English](./m5-global-plan-batch-acceptance.en.md)

</div>

## 背景

M5（2026-11-29）在 M3/M4 的原生双 Agent 主链、通信池、原始工具证据与续接装配之上，建立插件自有的 Global Plan、正式 Batch 委派快照、Task Progress、基于真实证据的正式 Batch Acceptance、Lead 自修复、同 Batch Rework 与独立的 Global Acceptance；同时完成 PF-05（单写者保守接管）与 PF-06（Repair Supplement 基准关联与完整 Payload 幂等）两项前置修复，并把 Schema 升级到 v5。以下事实供 M6 及后续里程碑复用；完整证据见 [M5 验证报告](../../docs/reference/m5-verification-report.md)、[M5 状态参考](../../docs/reference/m5-state-schema.md) 与 ADR-0020～0025。

## 必须保持的事实与不变量

1. **Global Plan 是插件自有业务状态，不是提示词或原生 Todo。** 一个 UserTask 最多一份 Plan（`plans` 唯一键 `(lead_session_id, user_task_id)`），属于该 Lead Session 与 UserTask；不同 UserTask、不同 Lead Session 永久隔离。不存在用户编辑入口。
2. **五个版本字段互不混用。** `stateVersion`（聚合 CAS）、`planRevision`（Plan 内容）、`batchRevision`（Batch 内容）、`epoch`（执行资格/取消代际）、`seq`（域内事件序）；`plan_tasks.revision` 只是任务内容版本。Task Progress 只推进任务内容版本，绝不改变 `planRevision`。
3. **Plan 修订必须乐观并发。** 创建从 revision 1 开始；修订必须提供当前 `expectedRevision` 与非空 `reason`，陈旧值返回 `STALE_REVISION`。每次成功写入都落 `plan_revisions` 不可变快照（目标/约束/Criteria/任务定义），并携带真实原生操作 Key 与完整 Payload Hash：重放返回原修订，同 Key 不同 Payload 为 `CONFLICT`。
4. **任务身份按 Plan 作用域。** v5 在同一迁移内重建 `plan_tasks`，主键为 `(lead_session_id, plan_id, plan_task_id)`；依赖必须存在、无自依赖、无环；accepted 任务内容冻结，cancelled 任务不可复活，修订遗漏的未终止任务转 `superseded`；终态任务不能被普通命令重新激活。
5. **Criteria 是业务条件。** `{criterionId, description, required, evidenceRequired, verificationHint?}`；同一集合内 ID 唯一且非空、描述非空；没有可执行 DSL；`evidenceRequired=false` 的条件在通过时必须给出说明性核验，不能伪造工具证据。
6. **定义 Batch ≠ 启动 Sidekick。** `collab_batch_define` 写入 `batch_revisions` 不可变快照与 `batch_tasks` 关系，不创建原生 Agent；只有 `collab_handoff` 的 `delegate` 才启动预留的 Sidekick。正式 Batch 必须有 Plan；有 Plan 的 UserTask 不得走无 Batch 的委派。
7. **委派快照永不跟随 Plan。** 每次读取已委派 Batch（启动 brief、验收 Criteria、返工说明）都使用快照，不读可变 Plan 当前内容；Plan 修订不会污染旧快照。Batch 修订只允许 `planned` 状态；已委派/运行中的合同变更属于 M6 Steering。
8. **有界轻量路径只适用于无 Plan 的任务。** 无 Plan 时委派会生成 `definitionKind='minimal'` 的 Batch 与一条合成 `exit` Criterion（`evidenceRequired=false`）；它需要说明性核验，不是无验收通道。存在 Plan 时委派必须引用已定义 Batch。
9. **Task Progress 被动且限定作用域。** 状态限定 `pending/running/implemented/blocked`；Sidekick 只能改自己开放 Batch 内的 Task，Lead 可改当前 UserTask 的 Task；`accepted` 只由正式验收事务写入；`implemented → running` 是合法返工路径。幂等来自真实原生调用身份 + 完整 Payload Hash；进度不唤醒另一角色、不改变 owner/epoch、不重写快照。
10. **验收结论绑定它判断的版本。** `acceptances` 保存 `planRevision`、`batchRevision`、`kind`（`batch/global/legacy`）与逐条 `CriterionResult`；标准或任务修改后，旧结论绝不会被解释为新标准的通过。历史记录标记 `legacy`，不能当作正式 Criteria 证据。
11. **正式 Batch Acceptance 的机械校验。** 每条 Criterion 恰好一个结果、无未知/重复 ID、required 不得 not-applicable、需证据的通过必须携带原始证据、非证据条件必须有说明、仍被未满足 required 条件阻塞时拒绝通过；Lead-only 且要求 `expectedBatchRevision`。
12. **工具成功不等于测试通过，且复验必须使用失败后证据。** 通过要求同域 `work` 类原始证据且 `resultStatus=success`、完整性非 `unavailable/pruned`；`pending/cancelled/unknown` 不能支撑通过。例如 bash 调用成功但输出 `ORACLE FAIL` 时，Runtime 不判断内容，Lead 必须读输出并判失败。失败结论正常持久化，Batch 保持 `awaiting-review`，Sidekick 保留可恢复身份。证据必须归因于本 Batch/本 UserTask（或本 Lead 在该 UserTask 开始后产生）；同一 Batch/UserTask 已有失败结论时，新的通过必须引用最近失败之后产生的原始证据——失败前的旧成功证据或另一 UserTask 的成功工具记录都不能证明复验。
13. **通过是原子事务。** Acceptance、Task accepted、依赖校验、Batch 终态、Sidekick 逻辑身份终止、可选 Repair Supplement、Plan 状态推进、Audit 与幂等结果在同一短事务提交；Repair 校验失败时整个验收回滚，绝不先结束 Sidekick。
14. **Lead 修复与同 Batch 返工都不自动 accepted。** 自修复路径：先持久化失败结论 → 用普通工具修复 → 只复验受影响 Criteria → 通过验收并同事务记录 Repair Supplement（绑定本批次、本 UserTask、本 Sidekick 的当前 `valid` Continuation 版本；无 Continuation 时可记录不参与装配的事实）。Rework 路径恢复原 Sidekick Session（新 Activation、新 Epoch），新 Completion 生成新 Continuation 版本，旧版 `superseded`；只有重新验收通过后终止原 Sidekick。
15. **Global Acceptance 独立于批次通过。** `collab_global_accept` 要求当前 `planRevision`、无开放 Batch、全部 Plan Task 终止、全局 Criteria 有真实集成证据；局部通过不得自动全局通过。`collab_task_complete` 已收敛：有 Plan 的 UserTask 必须先通过 Global Acceptance；无 Plan 的简单任务保留轻量结束但不得有活动 Batch。最终交付由 Lead 输出，不存在第三个 Summary/Reviewer Agent。
16. **只读投影不是第二权威。** `FusionModeView.plan` 是权威状态的派生摘要；没有用户编辑 Plan、用户标记 accepted、客户端直写数据库或绕过 Coordinator 的写路径；页面刷新只重读投影，不触发 Agent 或工具调用（E3 实测 0 新请求 / 0 新 Session）。
17. **PF-05 保守接管不可回退。** 锁与 takeover 标记用临时文件 + fsync + 排他硬链接发布；只有当前 takeover 标记的所有者可清理陈旧主锁，删除前复核 pid+nonce 且 pid 不存活；已存在的 takeover 标记永不自动删除或接管，一律 fail closed 并提示人工清理；不增加锁层、不使用分布式 lease。正常运行被 SIGKILL 且无残留标记时仍可自动恢复。
18. **PF-06 修复补充不能静默丢事实。** 基准必须兼容且为当前 `valid` 版本；幂等键来自真实原生调用发生身份，Payload Hash 覆盖完整修复内容（facts、证据引用、基准引用与版本）；同一事实文本但不同证据或基准版本是不同事实；Audit 引用真实 `supplementId`。

## 常用验证入口

```sh
pnpm test                         # E1：Schema v5、Plan/Batch/Progress/Acceptance/Repair、PF 回归
pnpm vitest run tests/native/m5-chain.spec.ts   # E2：真实 testkit + 真实 Git 工作区 + 独立 oracle
pnpm e2e:m5:headless              # E3：真实 Web-profile Host（无 UI）
pnpm e2e:m5                       # E3：真实 Web Host + 浏览器（含刷新零副作用）
pnpm e2e:m5:lock                  # E2P：单写者锁（PF-05 扩展）
pnpm e2e:m1 && pnpm e2e:m2 && pnpm e2e:m3 && pnpm e2e:m3:headless && pnpm e2e:m4 && pnpm e2e:m4:headless
pnpm docs:check && git diff --check
```

## 容易踩的坑

- **`collab_batch_accept` 已是正式验收。** 新的模型参数是 `expectedBatchRevision`、`verdict`、`criteriaResults`；旧的 `{batchId, note}` 最小调用不再合法。无 Criteria 的历史 Batch 不能被正式验收通过，只能废弃或用新的正式 Batch 替代。
- **搜索命中顺序不是跨 Session 的时间序。** `collab_search_tool_calls` 的 `occurrence_seq` 是各自 Session 内的事件序号，跨 Session 时不能假设「最后一条就是最新」。取某批次证据请用 `batchId` 过滤；取 Lead 自己的证据请用 `sourceRole: 'lead'` 过滤。
- **Plan Task ID 在 Plan 内唯一，不是全局唯一。** 不同 UserTask 的 Plan 可以复用 `T1`；跨 Plan 的依赖必须在同一 Plan 内解析。
- **同步等待期间不要假设「实现完成」等于「已验收」。** Sidekick 的 `implemented` 只是声明；Batch 仍停在 `awaiting-review`，直到 Lead 的 Acceptance 事务写入 accepted。
- **失败验收不是异常。** 抛异常会让整个事务回滚并丢掉合法失败记录；合法失败必须保存 Acceptance 行并保持 Batch 可恢复。
- **E4 真实 Provider 未授权未运行。** Scripted Provider 只证明机制与请求边界，不能据此宣称真实模型的规划/验收质量。
- **轻量路径不是绕过验收的通道。** 它只对完全没有 Plan 的 UserTask 生效，且仍有合成 Criterion 与说明性核验；一旦存在 Plan，必须走正式 Batch 与正式验收。
- **锁残留需要人工清理。** `takeover` 标记存在时任何自动接管都会 fail closed；先确认没有 Host 进程，再按错误提示删除两个文件。
