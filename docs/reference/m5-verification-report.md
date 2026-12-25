# M5 验证报告：Global Plan、批次工作流与整体验收

> 项目：`dsh-fusion-preset`（DSH 异构双 Agent 协作插件，out-of-tree）。本文档记录 M5（Global Plan → Batch → Task → Acceptance）的正式验证结果，对应 G5 退出矩阵。本文档只记录实际运行过的证据；未运行的检查一律标注为未运行。

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | REF-M5-VERIFY |
| 更新日期 | 2026-11-29 |
| 里程碑 | M5（[路线图](../roadmap/README.md)） |
| 判定 | **G5 = PASS WITH LIMITATIONS**（限制见第 10 节） |
| 实测 HEAD | `6702d85347c0487302a2777d0e815d57071026fd`（分支 `main`，工作树含本次未提交变更） |
| M4 工程提交 | `3caba52f88d72d2a02ab06a5225174c77f9e8504` |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 运行环境 | macOS 24.6.0（Darwin arm64，Apple M1 16 GB 级），Node.js `v24.18.0`；SQLite 为 Node 内置 `node:sqlite` |
| 项目版本 | `v0.0.0`（未发布；本阶段未改版本号、未打 tag、未发布） |
| 证据目录 | `evidence/m5/`（gitignored）；索引见 [m5-evidence-index.md](./m5-evidence-index.md) |
| 实施计划 | [../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 状态参考 | [m5-state-schema.md](./m5-state-schema.md) |

## 1. 结论摘要

M5 建立了插件自有的 **Global Plan → Batch → Task → Acceptance** 业务工作流，并把「执行完成」与「验收通过」拆开：Lead 负责目标、计划、批次组织、验收与最终交付，Sidekick 负责当前批次内的自主执行。最终判定为 **PASS WITH LIMITATIONS**：G5 核心硬门槛全部通过，限制集中在未授权的真实模型实验（E4）、M6～M9 未实现的功能、以及继承自 M1～M4 的平台/审批/Compaction 环境限制。

关键事实（全部来自本次实际运行）：

- E1：`pnpm test` **30 个文件、225 passed / 1 skipped**（其中新增 `tests/unit/m5-workflow.spec.ts` 17 项与真实 SQLite Schema v5 用例）。
- E2：`tests/native/m5-chain.spec.ts` 通过。真实 Native Testkit、真实 PTC 执行器、真实文件写入与真实 Git 工作区、独立 oracle 连续两批、两处故意缺陷、两次真实验收失败、Lead 自修复 + 同 Batch 原 Sidekick 返工、全局验收与 Lead 最终交付。
- E3（无 UI Host）：`pnpm e2e:m5:headless` **54/54**。
- E3（真实 Web Host + 浏览器）：`pnpm e2e:m5` **65/65**，刷新后 **0** 个新增模型请求、**0** 个新增 Session。
- E2P：`pnpm e2e:m5:lock` **28/28**；`pnpm e2e:m2` **19/19**。
- M1～M4 回归全部通过（`e2e:m1`、`e2e:m3`、`e2e:m3:headless` 33/33、`e2e:m4`、`e2e:m4:headless` 118/118）。
- 工程门禁：`compat:check`、`lint`（0 error）、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check` 全部通过（第 8 节）。

## 2. M4 基线回归（本次开始前/本次运行）

| 项目 | M4 历史结果 | 本次实际结果 |
| :--- | :--- | :--- |
| 单测/原生测试 | 28 文件、206 passed / 1 skipped | 30 文件、223 passed / 1 skipped（新增 M5 用例） |
| M2 跨进程 | 19/19 | 19/19 |
| M3 Web | 52/52 | 通过（`e2e:m3`） |
| M3 无 UI Host | 33/33 | 33/33（`e2e:m3:headless`） |
| M3 锁 | 12/12 | 28/28（PF-05 扩展后） |
| M4 Web | 52/52 | 通过（`e2e:m4`） |
| M4 无 UI Host | 118/118 | 118/118（schema 断言更新为 v5） |
| M1 回归 | 通过 | 通过（`e2e:m1`） |

历史测试数字不因本次升级而改写：M1～M4 报告保留当时结果；上表「本次实际结果」是 M5 工作树上的重新运行。

## 3. 前置工程修复

### 3.1 PF-05 单写者锁接管（ADR-0025 / ADR-0019 部分被替代）

- **问题**：M4 的 takeover 清理在「已存在陈旧 takeover 标记」时会自动 reap 并重新发布，仍存在跨进程归属竞争窗口。
- **修复**：主锁与 takeover 标记继续用临时文件 + fsync + 排他硬链接发布；只有成功发布当前 takeover 标记的进程可以清理陈旧主锁；**任何已存在的 takeover 标记都不再被自动删除或接管**（无论其 pid 存活、已死或不可读），一律 fail closed 并以 `locked` 原因给出两个文件路径与人工清理步骤；删除主锁前重新读取记录（pid+nonce 不变）并确认 pid 不存活；`releaseLock` / `releaseTakeover` 只释放自己的记录；无可证明的原子 compare-and-unlink，残余窗口为 inode 复核后的单次 unlink，协议内因 takeover 所有权而不可达。
- **验证**：`tests/unit/m4-pf.spec.ts` 12/12；`pnpm e2e:m5:lock`（原 lock 脚本扩展）28/28，新增真实多进程负例：并发启动最多一个 writer、正常 SIGKILL 无标记时可自动恢复、陈旧 takeover 多进程观察全部安全拒绝且两文件保留、活动 takeover 不被删除、人工清理后恢复、正常释放后重新打开。`pnpm e2e:m2` 19/19 继续成立。
- **运行副作用（已记录为操作约束）**：清理者崩溃会留下 takeover 标记，之后的下一次陈旧锁恢复需要按提示人工清理；这是有意的保守行为。

### 3.2 PF-06 Repair Supplement 基准关联与幂等（ADR-0025）

- **问题**：M4 的修复补充以 `hash(facts)` 作为幂等依据，事实文本相同但证据或基准版本不同的修复会被静默丢弃；基准只检查「存在」；Audit 使用伪造的 `audit-repair` id。
- **修复**：修复补充与产生它的 Acceptance 在同一事务记录；基准 Continuation 必须是**本批次、本 UserTask、本 Batch Sidekick 产生且当前仍为 `valid` 的版本**（当前有效版本校验）；无 Continuation 的批次允许记录不参与续接装配的修复事实；幂等来自真实原生调用发生身份 + 覆盖完整修复 Payload（facts、证据引用、基准引用与基准版本）的哈希，同 Key 不同 Payload 拒绝；Audit 引用真实保存的 `supplementId`。
- **验证**：E1 `m5-workflow` 的 repair 用例（真实基准、跨批次基准拒绝、同 Key 不同 Payload CONFLICT、重放幂等）；E2 `m5-chain` 验证 Lead 修复补充绑定 batch 1 continuation v1 并真实进入 batch 2 的 Sidekick 原生启动请求；E3 两条真实 Host 证据同样断言基准版本、batch 归属、operation key 与 payload hash。

## 4. M5-A～F 完成情况

| 工作包 | 交付 | 状态 |
| :--- | :--- | :--- |
| M5-A | `CriterionRecord`、`GlobalPlanRecord`、`plans`/`plan_tasks`/`plan_revisions`、`collab_plan_get`/`collab_plan_set`、依赖与循环校验、修订原因与版本冲突 | 完成 |
| M5-B | `batch_revisions` + `batch_tasks` 不可变委派快照、`collab_batch_define`、委派引用已定义 Batch、正式/轻量（`minimal`）路径、确定性 Batch Brief 进入原生启动消息 | 完成 |
| M5-C | `collab_task_progress`、`PLAN_TASK_TRANSITIONS`、Sidekick 仅限本批任务、`task_progress` 幂等表、过期 Epoch/Batch Revision 拒绝、进度不唤醒 Lead | 完成 |
| M5-D | 正式 `collab_batch_accept`（Criteria 结果全覆盖、证据资格、失败持久化、通过原子事务）、Lead 自修复 Repair Supplement、同 Batch Rework、共享 Acceptance Service（无第二套 Repair 权威） | 完成 |
| M5-E | `collab_global_accept`、`collab_task_complete` 收敛、无 Plan 最小验收、只读投影 `FusionModeView.plan` | 完成 |
| M5-F | 真实 Git 工作区两批多 Task 闭环、无 UI Host（54/54）、真实 Web Host（65/65）、E1/E2/E2P/E3 测试与证据 | 完成 |

## 5. G5 验收矩阵

| 编号 | 结论 | 证据 |
| :--- | :--- | :--- |
| **G5-01** 前置工程修复 | PASS | PF-05：`tests/unit/m4-pf.spec.ts` 12/12、`pnpm e2e:m5:lock` 28/28、`pnpm e2e:m2` 19/19；PF-06：E1 repair 用例 + E2/E3 基准绑定与幂等断言；M4 文档收尾（ADR-0025 替代 ADR-0019 锁合同、M4 计划归档） |
| **G5-02** Global Plan | PASS | E1 `m5-workflow`：创建/读取/修订、陈旧 Revision 拒绝、同 UserTask 唯一 Plan、快照历史；E2/E3 真实链路；无用户编辑入口（S-07 投影只读）；无自动调度（定义/修订不产生模型请求） |
| **G5-03** Batch Definition 与委派快照 | PASS | E1：一个 Batch 多 Task、定义不启动、快照不被后续 Plan 修订污染、旧无 Criteria 路径不能通过正式验收；E2/E3：`batch_revisions`/ `batch_tasks` 与委派行为 |
| **G5-04** Task Progress 与局部规划 | PASS | E1：合法状态转换、Sidekick 仅本批、implemented≠accepted、进度/过期 Revision/幂等；E3 请求序列证明进度更新不唤醒 Lead（9 个请求中 6 Lead / 3 Sidekick 且顺序固定） |
| **G5-05** 正式 Batch Acceptance | PASS | E1：结构化 Criteria、失败持久化、必需条件未过不得 accepted、证据资格、归因与复验规则（失败后必须引用新证据，另一 UserTask 的成功记录被拒绝）、Lead-only、原子提交；E3 数据库与投影断言 |
| **G5-06** Lead 自修复 | PASS | E2/E3：真实缺陷 → oracle 失败 → 失败 Acceptance → Lead 真实修复 → 受影响条件复验（oracle 由 fail 变 pass）→ 通过 + Repair Supplement；未唤醒原 Sidekick；原 Continuation 正文未被改写 |
| **G5-07** 同 Batch Rework | PASS | E2/E3：失败后 `rework` 恢复原 Sidekick Session（activation strategy `resume`）、新 Epoch、真实修复与复验、新版 Continuation（旧版 superseded）、通过后终止原 Sidekick |
| **G5-08** 证据与复验 | PASS | E1：pending/pruned 不可用、工具成功≠测试成功、失败证据保留；E2/E3：`tool_evidence` 中真实 bash 证据包含 `ORACLE FAIL` 与 `ORACLE PASS` 且完整性为 `full`；复验使用修复后新证据 |
| **G5-09** Global Acceptance | PASS | E1：任务未全部 accepted 时拒绝、**两个 Batch 均通过但整体集成失败时 Global Acceptance 失败被持久化且 UserTask 保持 active**、旧成功证据不能伪造复验、旧 `collab_task_complete` 不能绕过；E2/E3：局部 Batch 全部通过后仍需独立集成 oracle 与 Global Acceptance |
| **G5-10** 最终交付及简单任务 | PASS | E3：最终交付文本由 Lead 产生；E1/E2：无 Plan 任务走 `minimal` 轻量路径且名单一 `exit` Criterion；新 UserTask 复用同一 Lead；不自动继承旧 Plan |
| **G5-11** 版本、迁移与事务 | PASS | E1：v1/v2/v3/v4 → v5 迁移、历史证据保留、`legacy` Acceptance 标记、Revision 一致性与幂等、事务回滚、数据库异常 fail closed、永久 Session 隔离（既有负例继续通过） |
| **G5-12** 真实 Native Testkit 与无 UI Host | PASS | E2 `tests/native/m5-chain.spec.ts`；E3 `pnpm e2e:m5:headless` 54/54；证据含真实 Git 工作树变化、真实 oracle 结果、Plan/Batch/Task ID、Revision、Native Session ID、Activation、Handoff/Effect、Acceptance、Evidence Ref、Repair Supplement、Continuation 版本与实际请求计数 |
| **G5-13** 真实 Web Host | PASS | `pnpm e2e:m5` 65/65：真实浏览器驱动完整两批闭环，任务进度、批次失败、Lead 自修 + 同 Batch Rework、正式验收、全局完成；刷新后 0 新增请求 / 0 新增 Session |
| **G5-14** M1～M4 回归 | PASS | `e2e:m1`、`e2e:m3`、`e2e:m3:headless` 33/33、`e2e:m3:lock`/修复后 `e2e:m5:lock` 28/28、`e2e:m4`、`e2e:m4:headless` 118/118、`e2e:m2` 19/19；未删除旧安全测试，未放宽断言 |

## 6. 真实两批多 Task 工作区闭环（G5-12/G5-13 细节）

E2 与两条 E3 使用同一 fixture 设计（E2 在 testkit 进程内用真实 fixture 工具，E3 用真实 Host 的 `write`/`bash` 工具）：

1. 独立临时 Git 仓库 `repo/` + 仓库外独立 oracle `oracle.mjs`（校验 `clamp`、`slug`、`reverse` 三个模块的真实行为并输出 `ORACLE PASS/FAIL`）。
2. Lead 创建含 3 个 Task 的 Global Plan（C1 全局集成 Criterion），定义 Batch 1（T1/T2，B1），委派给 Sidekick A；Batch Brief 以确定性文本进入真实原生启动消息。
3. Sidekick A 真实写入 `src/a.mjs` 与**故意缺陷**的 `src/b.mjs`，真实运行 oracle（FAIL），标记 T1/T2 `implemented`，提交 Completion 与 Continuation v1。
4. Lead 查询原始 bash 证据与输出，提交 **失败 Acceptance**（Batch 保持 awaiting-review、Sidekick 保留）；随后 Lead 亲自修复 `slug`，重跑 oracle（PASS），提交通过 Acceptance + Repair Supplement（基准为 Batch 1 Continuation v1）。
5. Lead 定义 Batch 2（T3，B2），以 `continue` 委派新 Sidekick B；其真实原生请求包含 Batch 2 快照、Continuation 正文与 Lead Repair 正文（Repair 在后）。
6. Sidekick B 写入**第二处故意缺陷**的 `src/c.mjs`，oracle FAIL，提交 Completion 与 Continuation v1。
7. Lead 提交失败 Acceptance，发起同 Batch `rework`；原 Sidekick B Session 被 resume（新 Activation、新 Epoch），修复 `reverse`，重跑 oracle（PASS），提交 Completion 与 Continuation v2（v1 → superseded）。
8. Lead 通过 Batch 2 Acceptance；随后运行**独立集成 oracle**（PASS），提交 Global Acceptance（plan revision 1 + C1 证据），最后 `collab_task_complete` 并由 Lead 输出最终交付说明。

真实 oracle 序列（E2/E3 均断言）：`false → true → false → true → true`（批次 1 失败→Lead 修复；批次 2 失败→返工修复；全局集成）。真实 Git 工作树包含 `repo/src/a.mjs`、`b.mjs`、`c.mjs` 的新增内容，`b.mjs` 含 `.toLowerCase()`、`c.mjs` 含 `reverse().join`。

## 7. 请求计数（无额外唤醒）

E3 无 UI Host 与 Web 两条真实 Host 证据都断言：对话请求序列恰为 `[lead, sidekick, lead, lead, sidekick, lead, sidekick, lead, lead]`（9 次，6 Lead / 3 Sidekick）：

- 定义 Plan、定义 Batch 不产生 Sidekick 请求；Task Progress 不产生 Lead 请求。
- Lead 自修复不唤醒原 Sidekick（Sidekick 请求数仍为 3，且第 2、3 次属于 Batch 2 的 continue/rework）。
- Rework 使用原 Sidekick Session（同 sessionId），continue 使用新 Session。
- Global Acceptance 与最终交付不产生 Reviewer/Summary Agent 请求。
- 唯一被过滤的额外请求是原生辅助请求（会话标题），fixture 对 `purpose` 非空的请求不计入脚本。

## 8. 工程门禁

| 命令 | 结果 |
| :--- | :--- |
| `pnpm compat:check` | 通过 |
| `pnpm lint` | 0 error（1 条既有 warning，非本次引入） |
| `pnpm typecheck` | 4/4 包通过 |
| `pnpm build` | 通过（contracts/host/client 声明 + bundle ESM/浏览器） |
| `pnpm test` | 30 文件、225 passed / 1 skipped |
| `pnpm smoke` | 通过 |
| `pnpm pack:check` | 通过 |
| `pnpm smoke:packed` | 通过 |
| `pnpm docs:check` | 通过 |
| `pnpm e2e:m1` / `e2e:m2` / `e2e:m3` / `e2e:m3:headless` / `e2e:m3:lock` / `e2e:m4` / `e2e:m4:headless` | 通过（见第 2 节） |
| `pnpm e2e:m5` / `e2e:m5:headless` / `e2e:m5:lock` | 65/65、54/54、28/28 |

## 9. 真实应对的负例（G5 安全负例矩阵摘选）

已由 E1 覆盖并通过：Sidekick 尝试验收、Sidekick 跨批次任务进度、伪造 Actor（宿主解析）、跨 Lead Session Plan/Batch/Task/Evidence 引用、已废弃 Batch 的迟到进度、过期 Epoch、陈旧 Plan Revision、重复 Batch Definition、重复 Acceptance、同 Key 不同 Payload、Pending/Pruned 证据冒充成功、外层 PTC 成功而内层测试失败（`ORACLE FAIL` 文本）、必需 Criterion 缺失/未验证、必需 Criterion 被标 not-applicable、Repair Supplement 关联其他 Batch 的 Continuation、数据库不可用 fail closed、旧 `collab_task_complete` 绕过全局验收。

复验与全局失败专项（M5 补充，均由 `tests/unit/m5-workflow.spec.ts` 实际断言）：

- **旧证据不能绕过复验**：失败 Acceptance 之后，用失败前产生的成功证据提交 pass → `EVIDENCE_UNAVAILABLE`（"pre-failure evidence cannot prove the re-verification"）；只有失败之后产生的原始证据才能完成复验。
- **无关证据不能充当验收证据**：属于另一 UserTask/Batch 的成功工作记录被 `NOT_AUTHORIZED` 拒绝；本 Lead 在更早 UserTask 产生的证据也被归因规则拒绝。
- **错误 Revision**：Batch 使用过期 `expectedBatchRevision` → `STALE_REVISION`；Global Acceptance 使用过期 `planRevision` → `STALE_REVISION`。
- **全局失败负例**：两个 Batch 均已 accepted、所有 Plan Task 已 accepted 后，独立集成 oracle 失败 → Global Acceptance 保存 `kind='global', verdict='fail'` 结论、Plan 保持 `awaiting-global-review`、UserTask 保持 `active`、`collab_task_complete` 继续拒绝；随后修复并以新集成证据通过才转为 accepted。

## 10. 已知限制

1. **E4（真实模型）未授权、未运行**：所有模型决策均为 Scripted Provider；本报告证明的是机制、边界与真实工具/状态转换，不证明真实模型的规划或验收质量。
2. **平台与环境限制继承 M1～M4**：内置 `dsh headless` 不支持 preset 会话（改用真实 Web-profile Host）；macOS 嵌套 seatbelt 下 Sandbox 强制路径未取证；正式跨会话审批 UI 未完成；out-of-tree Client 扩展 Remote 能力受限；Compaction 生产装配由实际 Host Profile 决定，Web Host 压缩触发路径尚未取证；Windows/Linux/SSH/WSL/multi-root 未验证；活跃 Sidekick 崩溃后不自动继续；E4 未授权。
3. **超大原始证据未自动外置到 Artifact**、原生历史无法全量回填；这些不影响 M5 验收判定，但仍是后续里程碑的边界。
4. **Batch 修订范围**：M5 只允许 `planned` 状态的 Batch 修订；运行中/已决策 Batch 的合同变更属于 M6 Steering，不由 M5 提供。
5. **轻量路径**：无 Plan 的委派会生成 `minimal` Batch 与一条合成 `exit` Criterion（`evidenceRequired=false`，要求说明性核验），这是有意的有界设计，不是通用无验收通道。
6. **依赖表达**：Plan Task 依赖用于组织与验收前置关系，M5 不实现自动拓扑执行器；依赖不阻止模型进行合法的预备探索。
7. **历史最小验收**：M1～M4 的旧 Acceptance 行标记为 `legacy`，不会被解释为正式 Criteria 证据；旧无 Criteria Batch 只能废弃或由新的正式 Batch 替代。

## 11. M6 前置条件与可复用模块

- 可复用：`FusionCoordinator` 的 Handoff/Activation/Effect 状态机与短事务边界；Schema v5 的 Plan/Batch/Task/Acceptance/Repair 结构；`domain/plan.ts` 与 `domain/acceptance.ts` 的纯规则；`application/context-assembly.ts` 的确定性装配；`evidence/occurrence.ts` 的事件归一化；E2 harness 与 E3 的 `m5-scenario`/`m5-host-driver`/`m5-analysis` 共享场景与断言；`m5-workflow`、`m5-chain` 测试骨架。
- M6 需要新增：Steering/Stop/Pause 产品化、运行中 Batch 合同的合法修订与用户中断、Runtime 停滞检测与 Ping-Pong 防护、Forced Handoff、审批与用户恢复交互；这些都需要在 M5 的状态版本基础上继续，而不得绕过 Acceptance 与 Plan Revision 合同。

## 12. 提交前收尾

- 源码审计：完整 diff 检查、非预期删除检查、旧安全不变量检查、`git diff --check`；未见临时探针文件、数据库、密钥或大型无关产物。
- 旧测试断言变化：仅授权范围内的变化（schema v5 版本断言、M3/M4 E2/E3 的 `collab_batch_accept` 新参数、PF-05 陈旧 takeover 断言替换）；未放宽任何安全断言，未新增无理由 skip/todo。
- 文档：ADD、RDR、验收标准、追踪矩阵、兼容矩阵、Roadmap、README（中英）、AGENTS.md、ADR-0020～0025、M5 状态/证据/验证参考与双语 Agent Note 同步；M4/M5 计划归档。
- Git：变更按项目惯例以 `feat:`（实现）与 `docs:`（决策/契约/G5 验证）两个提交记录并推送到 `main`；未打 tag、未改版本号（仍为 `v0.0.0`）、未发布 npm；无 `Generated with` / `Co-Authored-By` 等 AI 署名。
