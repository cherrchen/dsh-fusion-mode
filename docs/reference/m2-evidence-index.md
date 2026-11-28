# M2 证据索引

本文件是 [M2 验证报告](./m2-verification-report.md) 的证据目录：每条结论对应可复现命令、原始记录位置与实际断言。原始运行产物写入仓库根 `evidence/m2/`（`.gitignore` 已排除，不纳入 Git）；关键断言文本内联保存在本文件与验证报告中，避免“证据只存在于忽略目录”。

## 1. 运行清单

| 编号 | 层级 | 命令 | 结果 | 原始证据 |
| :--- | :--- | :--- | :--- | :--- |
| M2-E0 | 静态/源码 | 源码审计（只读） | 15 条声明核验：14 CONFIRMED / 1 PARTIAL | `evidence/m2/e0/m2a-state-source-audit.md` |
| M2-E0 | 静态/源码 | 存储选型调查（只读） | 结论：保留 `node:sqlite`；storage-domain 只有 JSON backend、无跨表事务 | `evidence/m2/e0/storage-investigation.md` |
| M2-E0 | 静态/源码 | 原生恢复 seam 调查（只读） | 结论：`ctx.agents.resume` 可用；枚举持久化 Session 需非 peer 包；无 shutdown 事件，disposer 为关闭钩子；无 host 实例锁 | `evidence/m2/e0/native-recovery-investigation.md` |
| M2-E1 | 单元/数据库 | `pnpm exec vitest run tests/unit` | 45 passed（9 文件） | `evidence/m2/e1/unit.log` |
| M2-E2 | 原生 testkit | `pnpm exec vitest run tests/native` | 13 passed（5 文件） | `evidence/m2/e2/native.log` |
| M2-E2P | 跨进程 | `pnpm e2e:m2` | 19/19 检查 PASS（9 个真实进程） | `evidence/m2/g2-08-09/m2-cross-process-2026-11-28T13-29-52-567Z/` |
| M2-E3 | 真实 Web Host + 浏览器 | `pnpm e2e:m1`（M1 回归，使用 M2 装配；`DSH_FUSION_E2E_EVIDENCE` 指定证据目录） | 33/33 PASS | `evidence/m2/e3-m1-regression/e2e-final3.log`、`final-run/` |
| M2-E2P | 跨进程（单写者锁） | 同 `pnpm e2e:m2` | 锁持有者 / 第二进程拒绝 / 释放后打开 3/3 PASS | 同运行目录 `lock/`、`hold-lock-lock.log`、`try-open-lock.log` |
| P1 | 组合冒烟 | `pnpm smoke` | 32/32 PASS | `evidence/m2/gates/smoke.log` |
| P2 | 打包冒烟 | `pnpm pack:check` / `pnpm smoke:packed` | PASS / 32/32 PASS | `evidence/m2/gates/pack-check.log`、`smoke-packed.log` |
| G1 | 全门禁 | `pnpm verify:all` / 分项门禁复跑 | PASS（18 文件、110 passed / 1 skipped） | `evidence/m2/gates/verify-all.log`、`final-gates-2.log` |

基线（M1 HEAD，本次开始前实跑）：`evidence/m2/baseline/build.log`、`evidence/m2/baseline/test.log`（15 文件、88 passed / 1 skipped）。

## 2. E1（单元 / 数据库）断言索引

| 文件 | 用例数 | 覆盖 |
| :--- | :--- | :--- |
| `tests/unit/sqlite.spec.ts` | 10 | 新库初始化、v1→v2 迁移保留证据、重复打开、未知新版本、损坏文件、异种数据库、单写者锁、迁移失败回滚、事务回滚、application_id 与作用域读 |
| `tests/unit/coordinator.spec.ts` | 10 | 双域隔离、预绑定与错误身份拒绝、未绑定/角色不符拒绝、Operation Key 幂等/冲突、边界原子提交（Handoff/Owner/Epoch/Effect/Audit）、外层失败拒绝、stale epoch/Stop、终态 Batch 不复活、真实 SQLite 事务故障注入回滚 ×2 |
| `tests/unit/m2-persistence.spec.ts` | 5 | 跨域相同 rootCallId 隔离、跨重启幂等重放、干净恢复、发送/回执之间崩溃冻结（Uncertain）、Stop Latch 跨重启 |
| `tests/unit/fail-closed.spec.ts` | 1 | 生产装配不可用目录时 fail closed（无内存回退、诊断保留） |
| 既有单元测试 | 19 | contracts/roles/presets/mode/evidence 回归 |

## 3. E2（原生 testkit）断言索引

| 用例 | 断言要点 |
| :--- | :--- |
| `tests/native/ptc-integration.spec.ts` | 模型只直调 `run_code`；SDK 绑定；原生 + 协作工具同程序；内层事件配对；证据落库并带 `lead_session_id`；跨域读不到 |
| `tests/native/handoff.spec.ts` | 正常交接的 prepared→committed→delivered 时序、Owner/Epoch 原子转移、Effect 写前 `sent`→`confirmed`、Continuation candidate→valid、目标在源边界后启动、Guard 拒绝 after-handoff 调用、重复 handoff 不建第二个 Agent、非法 kind 不切权、外层失败不启动/不切权/不产生额外源请求 |
| `tests/native/stop.spec.ts` | Stop 持久落锁（phase/owner/epoch/stopRequested）、在途 PTC 程序与内层调用取消、不重唤醒、idempotent Stop、pending 审批取消且迟到决议不恢复 |
| `tests/native/approval.spec.ts` | 审批归属 Sidekick、`ask` 策略恢复、等待期间 Lead 零请求、waiting-approval 相位、allow/deny 语义、hold bridge |
| `tests/native/fail-closed.spec.ts` | 数据库不可用时 Fusion 业务工具被拒绝；普通非 Fusion Session 的原生工具仍可执行 |

## 4. 跨进程正例与负例（E2P）

运行目录：`evidence/m2/g2-08-09/m2-cross-process-2026-11-28T13-29-52-567Z/`

| 进程 | pid | 退出 | 文件 |
| :--- | :--- | :--- | :--- |
| seed | 41588 | 0 | `seed.log`、`positive/state.json` |
| verify | 41589 | 0 | `verify.log` |
| crash | 41591 | SIGKILL | `crash.log` |
| verify-uncertain | 41597 | 0 | `verify-uncertain.log` |
| stop-then-crash | 41598 | SIGKILL | `stop-then-crash.log` |
| verify-stopped | 41599 | 0 | `verify-stopped.log` |
| hold-lock | 41600 | 0 | `hold-lock-lock.log` |
| try-open（持锁期间） | 41601 | 0，locked=true | `try-open-lock.log` |
| try-open（释放后） | 41603 | 0，locked=false | 第二次 `try-open`（同一日志文件被覆盖前记录在 `summary.json`） |

`summary.json` 保存全部 19 条检查、进程 pid/退出状态、数据库路径；seed 与 verify 使用同一 SQLite 文件，verify 记录数据库 SHA-256。每个进程的 stdout/stderr 原样保存。

单写者锁场景：`hold-lock` 进程持锁、`try-open` 进程被 `locked` 拒绝（fail closed）；持有者释放后第二次 `try-open` 成功打开。原始日志为 `hold-lock-lock.log`、`try-open-lock.log`。

E3 证据说明：`scripts/e2e/m1-web.mjs` 支持 `DSH_FUSION_E2E_EVIDENCE` 覆盖输出目录；M2 最终回归写入 `evidence/m2/e3-m1-regression/final-run/`，不再覆盖 M1 的 `evidence/m1/e3-web/`。一次与 `pnpm build` 并发的重跑出现 10 项失败、单独重跑 33/33；该次失败日志保留但不作为通过证据。

## 5. 关键代码位置（E0 证据）

| 结论 | 代码位置 |
| :--- | :--- |
| 领域合同与版本字段 | `packages/contracts/src/domain.ts`、`ids.ts`、`errors.ts` |
| SQLite 打开/迁移/权限/锁/关闭 | `packages/host/src/infrastructure/persistence/sqlite/database.ts`、`migrations.ts` |
| 作用域 Repository 与事务方法 | `packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts` |
| 保守恢复 | `packages/host/src/infrastructure/persistence/sqlite/recovery.ts` |
| 命令队列 | `packages/host/src/application/command-queue.ts` |
| 执行资格与 Handoff 规则 | `packages/host/src/domain/{execution,handoff,identity}.ts` |
| 持久化协调器 | `packages/host/src/coordinator.ts`、`coordinator-types.ts` |
| 原生接线与 Fail Closed | `packages/host/src/service.ts` |
| 工具与 Operation Key | `packages/host/src/tools.ts` |
| 路径解析 | `packages/host/src/storage-path.ts` |
| 跨进程 driver / 编排 | `scripts/m2/phase.ts`、`scripts/m2/cross-process.mjs` |

## 6. 与历史证据的关系

- M1 证据（`docs/reference/m1-*`、`evidence/m1/`）保持原样，不覆盖、不重标。
- 本次 M2 的 E2/E3 均在本仓库当前工作树上重跑；M1 的 E3 浏览器断言在 M2 装配下重跑 33/33，未以旧日志替代。
- 跨进程实验的失败迭代日志（早期运行目录）保留在 `evidence/m2/g2-08-09/` 下；本索引只引用最终通过的运行目录 `m2-cross-process-2026-11-28T13-29-52-567Z`。

## 6.1 M1 原始 E3 目录的处置

`scripts/e2e/m1-web.mjs` 原先固定写入 `evidence/m1/e3-web/`，M2 回归重跑会覆盖 M1 的原始 run 目录。M2 开发末期已为该脚本增加 `DSH_FUSION_E2E_EVIDENCE` 覆盖（默认行为保持 M1 文档可复现），最终 E3 回归写入 `evidence/m2/e3-m1-regression/final-run/`。

此前的一次重跑在覆盖过程中被中断，导致 `evidence/m1/e3-web/` 残缺。为保持 M1 证据索引的可读性，该目录已用一次完整通过的 M1 回归运行（同一脚本、同一断言集，33/33）重新填充；它**不再是最初 M1 运行的原样快照**。M1 的提交型证据（截图与报告）保存在 `docs/reference/assets/m1/` 与 `docs/reference/m1-verification-report.md`，未受影响。本目录文件均为 `evidence/`（gitignored）原始产物，不进入交付 Git 树。

## 7. 已知限制

见[验证报告 §12](./m2-verification-report.md#12-已知限制失败与阻塞)。证据等级说明：M2-E0 为只读源码调查；M2-E1 为真实 SQLite/单元；M2-E2 为真实 DSH testkit（AgentLoop/tools/PTC/审批/subagent 真实，模型 scripted）；M2-E2P 为两个真实 OS 进程共享 SQLite（不恢复 Native Agent）；M2-E3 为真实 Web Host + headless Chrome（模型 scripted）。E4 未授权未运行。
