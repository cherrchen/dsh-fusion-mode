# CMRR Finding Ledger

本文件是 CMRR（Cross-Milestone Review Remediation）**唯一**的 Finding 追踪权威。所有工作包
共用这一张账，不建立互相独立的 Finding 清单。

- 原始来源记录（不回写、不摘要替换）：
  [ChatGPT 独立审查 Finding 原始记录](cross-review/chatgpt-independent-findings.md)、
  Astra 原始报告 `evidence/full-review-23e5d8a5/report.md`。
- 实施计划：[CMRR 实施计划](../plans/completed/2026-12-01-cmrr-remediation.md)。
- 复核依据：原始审查基线 `23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb`；本轮实现基线
  `352c550958a7085694a236d4e5b413a301f248bf`（审查后仅 8 个文档文件变化，已核实）。

## 状态词表

| 状态 | 含义 |
|---|---|
| OPEN | 尚未开始 |
| INVESTIGATING | 正在追调用路径或核实上游合同 |
| CONFIRMED | 已确认缺陷，尚无修复 |
| FIXED — VERIFICATION PENDING | 已实现修复与回归，等待综合门禁 |
| CLOSED — VERIFIED | 修复、回归、门禁证据齐备 |
| REOPENED — EXTERNAL VALIDATION | 外部专项复验证明修复不完整或存在回归；需重新修复并复验 |
| NOT REPRODUCIBLE BY CONTRACT | 以上游真实合同与反证证明风险不可达 |
| BLOCKED — IMPLEMENTATION / ENVIRONMENT | 真实阻塞 |
| DEFERRED TO M8 | 维护者已授权延期 |
| ACCEPTED LIMITATION | 维护者已批准的既有边界 |

只有维护者可以批准新的产品限制或降低硬性验收要求。本 Ledger 的判定是实施方推荐判定，
不代表维护者已经签收。

## 来源映射

| CMRR ID | 原始来源 | 原始严重性 | 原始证据强度 | 工作包 |
|---|---|---|---|---|
| AUTH-01 | Astra H1 | HIGH | CONFIRMED BY SOURCE | WP-01 |
| AUTH-02 | Astra H6 | HIGH | CONFIRMED BY SOURCE | WP-01 |
| AUTH-03 | ChatGPT CR-02（与 Astra H1 相关但独立） | HIGH | PLAUSIBLE RISK（源码缺口明确） | WP-01 |
| AUTH-04 | ChatGPT CR-03（与 Astra H6 相关但独立） | HIGH | PLAUSIBLE RISK（入口防御不一致） | WP-01 |
| APR-01 | Astra H2 | HIGH | CONFIRMED BY SOURCE | WP-02 |
| EVD-01 | ChatGPT CR-01 | HIGH | CONFIRMED BY SOURCE，可达性待验证 | WP-03 |
| PLAN-01 | Astra H3 | HIGH | CONFIRMED BY REPRODUCTION | WP-04 |
| PLAN-02 | Astra H4 | HIGH | CONFIRMED BY REPRODUCTION | WP-04 |
| PLAN-03 | Astra M2 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-04 |
| PLAN-04 | Astra M3 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-04 |
| PLAN-05 | Astra M4 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-04 |
| UI-DEF-01 | Astra M1 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-05 |
| UI-DEF-02 | Astra M5 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-05 |
| UI-DEF-03 | Astra M6 | MEDIUM | CONFIRMED BY SOURCE | WP-05 |
| UI-DEF-04 | Astra M7 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-05 |
| UI-DEF-05 | Astra M8 | MEDIUM | CONFIRMED BY REPRODUCTION | WP-05 |
| ISO-01 | Astra M9 | MEDIUM | CONFIRMED BY SOURCE | WP-06 |
| ISO-02 | Astra L1 | LOW | CONFIRMED BY SOURCE | WP-06 |
| RES-01 | ChatGPT CR-04 / Astra H5 | HIGH | PLAUSIBLE RISK | WP-07 |
| RES-02 | ChatGPT CR-05 / Astra M11 | MEDIUM | CONFIRMED BY SOURCE | WP-07 |
| RES-03 | Astra M12 | MEDIUM | CONFIRMED BY SOURCE | WP-07 |

M8 延期（不在本轮关闭范围）：
[M8-DEBT-01～04](#m8-deferred)。

## 九份原始反例的处置

Astra 的 3 个隔离 spec / 9 个用例在当前候选上 9/9 复现（复现成功即观察到错误行为，不是产品
正确）。它们**没有**被删除或放宽，而是逐条转化为正式正确性回归；原始文件保留在
`evidence/full-review-23e5d8a5/cases/` 作为历史证据，不进入生产代码。

| 原始反例 | 原行为断言 | 正式回归 | 现断言 |
|---|---|---|---|
| H3 旧 Batch 验收接受新版 Task | `planTasks.find(title:'new mandatory behavior').status === 'accepted'` | `tests/unit/cmrr-plan.spec.ts`「refuses to accept task content that was revised…」 | 抛错；无 acceptance；任务保持 implemented |
| H4 Lead 自身 Task 无验收路径 | `globalAccept` 抛 `not finished`；`batchDefine` 抛 `assigned to the Lead` | 同上「accepts a Lead-owned implemented task…」 | 经 `taskAcceptances` 正式接受，任务与 user task 均 accepted |
| M2 planned Batch 自冲突 | `batchDefine` 抛 `already belongs to an open batch` | 同上「keeps, partially replaces and fully replaces its own task set」 | 三种修订均成功；他批占用仍拒绝 |
| M3 Batch 来源版本不一致 | `batchRevisions[1].planRevision === 2`，`batches[0].planRevision === 1` | 同上「keeps the current row and its immutable revision on the same plan revision」 | 两者同为 2 |
| M4 replay 返回后续版本 | `createPlan` replay `revision === 2` | 同上「returns the plan revision the original operation produced」 | replay 返回 1 |
| M1 已收敛 Pause 缺 Resume | `phase==='paused' && !legalActions.includes('resume')`；新 Lead 无 `pause` | `tests/native/cmrr-client.spec.ts`「offers Pause on a new domain and Resume only after…」 | 新域含 pause；收敛含 resume；Stop 后均无 |
| M8 已送达 Interrupt 无卡片 | 无 `plugin:fusion/handoff` kind=interrupt 事件 | 同上「publishes the interrupt handoff card…」 | 恰好一张卡片，handoffId 对应，无重复 |
| M5 retained 重复统计 | `sidekickSessions===2, turns===4` | `tests/unit/cmrr-client.spec.ts`「counts a displayed retained Sidekick once…」 | 1 个 Session / 2 turns |
| M7 未执行模型进统计 | `figuresOf(...,{lastUsed:null,pending:{…}}).model === 'mock/future'` | 同上「keeps the actual model empty while only a pending selection exists」 | model 为 null |

---

## AUTH-01 — 启动恢复必须在已有 Unknown Effect 尚存时保持未决

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra H1（HIGH，CONFIRMED BY SOURCE） |
| Affected Contracts | ADR-0009/0027/0030；不变量 20/23/31；G2-09/10、G6-04/05/10、G7-04/06/12 |
| 原始源码位置 | `coordinator.ts:4182`、`recovery.ts:132/218/264`、`service.ts:2723`、`coordinator.ts:4032` |
| 当前源码位置 | `packages/host/src/infrastructure/persistence/sqlite/recovery.ts`（第 7 步）、`packages/host/src/coordinator.ts`（`resumeTx`、`confirmRecoveryTx`） |
| 根因 | `recoverDomain` 只用"本次启动新转为 uncertain 的 Effect"计算未决事实；Pause 已把 `sent` 改成 `uncertain` 后再退出时，启动 pass 看不到新转换，把 `cancel-requested` 直接标成 `settled` 且不建 Recovery Case |
| 修复前反例 | 委托 → 报告投递 Effect=`sent` 未回执 → Pause（Effect→`uncertain`，convergence=`cancel-requested`）→ 关闭并重开数据库 → 旧实现 phase=paused、convergence=settled、无 Case、Resume 可执行 |
| 反证 | 在线 `markConverged` 已检查 uncertain Effect，说明"未知不结算"本已是合同；不一致只在启动路径 |
| 修复 | ① 启动 pass 按**实际剩余** uncertain Effect 判断未决，未决则 phase=`uncertain`、convergence=`uncertain` 并产生 Case；② `EffectState` 增加 `acknowledged`：用户确认只解决**决策**、不伪造原生事实，同时让二次重启不重复冻结、不重复造 Case、也不永久禁止后续 Resume；③ `resumeTx` 增加防御性权威复核（仍存在 sent/uncertain Effect 即拒绝）；④（EXTV-01 修正）`confirmRecoveryTx` 的未决事实继续 **同时**统计 uncertain Effect 与 uncertain Activation——前者转 `acknowledged` 后，后者仍让 convergence 保持 `uncertain` |
| 修改模块 | `packages/contracts/src/domain.ts`、`packages/host/src/infrastructure/persistence/sqlite/recovery.ts`、`packages/host/src/coordinator.ts` |
| 回归测试 | `tests/unit/cmrr-authority.spec.ts` 6 例（含 activation-only 确认回归）；`tests/native/m6-recovery.spec.ts`（按新语义更新：acknowledged 仍不是 confirmed） |
| 新鲜证据 | E1 6/6；既有 E2 恢复回归通过；修复后 `node scripts/e2e/m7-recovery.mjs` **36/36**（真实 packed artifact + 真实 Web Host + Chromium） |
| 外部专项复验 | 2026-12-01 首次复验 35/36，发现 activation-only 确认回归（[EXTV-01](#extv-01--恢复确认后仅剩-uncertain-activation-时-convergence-被错误标为-settled)）；修复后同场景 36/36，恢复材料的失败运行被保留并用于该证据 |
| Gate | G2-09、G6-04/05/10、G7-04/06 |
| 剩余限制 | 用户确认后的客观原生结果仍是未知；不重放、不伪造 |
| 判定 | **CLOSED — VERIFIED**（EXTV-01 修复后复验；见 [CMRR 外部专项复验报告](./cmrr-external-validation-report.md) §7） |

## AUTH-02 — Fusion 首次绑定失败必须失败关闭

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra H6（HIGH，CONFIRMED BY SOURCE） |
| Affected Contracts | ADR-0007/0008；不变量 2/19；G2-10、G1 |
| 原始源码位置 | `service.ts:2781/2836/3214/3227/3248` |
| 当前源码位置 | `packages/host/src/domain/admission.ts`（新增）、`packages/host/src/service.ts`（`executionDenial`） |
| 根因 | `executionDenial` 在"数据库已打开但该 Session 没有 binding"分支只拒绝 internal Sidekick preset，Fusion Lead 落回普通未绑定 Session 放行 |
| 修复前反例 | 无 durable binding 的 Fusion preset Agent 可执行普通工具；普通 Session 对照正常 |
| 反证 | 整库不可用分支已拒绝两个 Fusion preset，说明设计意图就是失败关闭；缺口只在"库已开、绑定未建立" |
| 修复 | 提取**唯一**执行准入谓词 `fusionExecutionDenial`：本进程撤权 → 存储可用性 → 持久角色身份 → 协调器代际判定；任何可信 Fusion preset 缺持久身份一律拒绝，普通 Session 保持原生路径 |
| 修改模块 | `packages/host/src/domain/admission.ts`、`packages/host/src/service.ts`、`tests/native/support/fusion-harness.ts` |
| 回归测试 | `tests/native/cmrr-admission.spec.ts` 3 例（Fusion 子 Agent 零执行、Sidekick 冒充零执行、普通 Agent 同一工具执行一次） |
| Gate | G1、G2-10、G7-01 |
| 剩余限制 | 该谓词是业务层门禁；原生 Sandbox/Approval 仍是独立下游权威 |
| 判定 | CLOSED — VERIFIED |

## AUTH-03 — 插件卸载前撤回在途 Effect

| 字段 | 内容 |
|---|---|
| 原始 Finding | ChatGPT CR-02（HIGH，PLAUSIBLE RISK） |
| Affected Contracts | ADR-0012；不变量 10/31；G3-07/10、G7-11/12 |
| 原始源码位置 | `service.ts:633–636`、`service.ts:3501–3674`、`handle-registry.ts:120–183` |
| 当前源码位置 | `packages/host/src/application/effect-executor.ts`、`.../activation/handle-registry.ts`、`packages/host/src/service.ts` |
| 根因 | teardown 只 `release()` 而不 abort；在途 attempt 的 AbortSignal 仍活动，且没有"开始卸载后不再发布新 Effect"的同步围栏 |
| 修复前反例 | 原生 start 已 finalize 但无 receipt 时卸载插件：旧实现只释放 handle，控制器未 abort，原生调用继续 |
| 反证 | 迟到 disposer 防御已存在且正确，说明"释放 ≠ 撤回"本就是合同 |
| 修复 | ① `dispatchNativeEffect` 增加 `admit()` 围栏，在 prepare 全部 await 之后、写 `sent` 之前同步判定；② `ActivationHandleRegistry.abortAll()` 只 abort 不 release；③ Service 注册**最后**一个 teardown-fence effect（最先执行、绝不 await），同步置位并 abort 全部在途 attempt；数据库 effect 再 await release 后关闭 |
| 修改模块 | `effect-executor.ts`、`handle-registry.ts`、`service.ts` |
| 回归测试 | `tests/native/cmrr-teardown.spec.ts` 3 例（admission 拒绝不调用原生 seam、abortAll 只 abort、卸载时在途 start 收到 abort） |
| Gate | G3-10、G7-11/12 |
| 剩余限制 | 平台不提供原子化的"取消+发送"；已进入原生 seam 的调用由该 seam 的 AbortSignal 合同决定 |
| 判定 | CLOSED — VERIFIED |

## AUTH-04 — 持久化失败后的统一运行时撤权

| 字段 | 内容 |
|---|---|
| 原始 Finding | ChatGPT CR-03（HIGH，PLAUSIBLE RISK） |
| Affected Contracts | ADR-0027/0028；不变量 19/20/23；G6-03/09/10、G7-04/06/12 |
| 原始源码位置 | `service.ts:978–1000`、`1150–1175`、`2852–2877`、`3168–3224` |
| 当前源码位置 | `packages/host/src/service.ts`（`runtimeRevoked`、`revokeDomainRuntime`、`runtimeRevocationDenial`） |
| 根因 | Stop/Pause/Steering/归档失败只做原生取消或只记诊断，没有本进程撤权记录；后续入口继续读未更新的 SQLite 资格 |
| 修复前反例 | 注入 Pause 持久化失败后，同一代际的下一次工具调用仍被接纳 |
| 反证 | 归档失败路径已有 `archiveWithdrawn` 但未被 `executionDenial` 使用，属实现不一致而非设计缺失 |
| 修复 | ① 新增 `runtimeRevoked` 域级撤权（进程内、不写 durable latch、DB 恢复后不自动恢复）；② Stop/Pause/Steering 失败统一调用 `revokeDomainRuntime`（结算 held approvals、清 nudge、撤回原生工作）；③ `executionDenial`、Native Effect `admit`、Approval Hook、`decideApproval` 共享同一拒绝；④ `archiveWithdrawn` 纳入同一谓词 |
| 修改模块 | `packages/host/src/service.ts`、`packages/host/src/coordinator.ts`（steering 失败不再吞掉） |
| 回归测试 | `tests/native/cmrr-revocation.spec.ts` 2 例（失败 Pause 后下一代工具零执行且 DB 恢复不恢复资格；普通 Agent 与另一 Fusion 域不受影响） |
| Gate | G6-03/09/10、G7-04/06 |
| 剩余限制 | 进程内撤权不跨重启；跨重启依赖启动恢复重新读取 durable 事实 |
| 判定 | CLOSED — VERIFIED |

## APR-01 — 知情审批的真实操作事实

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra H2（HIGH，CONFIRMED BY SOURCE） |
| Affected Contracts | ADR-0028；不变量 30/35；UI-14/19/31、G7-05 |
| 原始源码位置 | `service.ts:4137/4193`、`client/src/control.tsx:243`、rc.5 `dsh-tool-bash` 与 `dsh-tool-executor-ptc` |
| 当前源码位置 | `packages/host/src/service.ts`（`describeOperation`/`resolveOperationFacts`）、`packages/client/src/control.tsx` |
| 根因 | `summarizeOperation` 只挑固定键：bash 的真实 workdir 不在其中，`run_code` 权限升级不显示 program 代码 |
| 修复前反例 | 同一 `touch marker.txt` 在两个不同 workdir 下卡片完全相同；PTC 整段程序升级卡片无可核实的 program |
| 反证 | 原生 bash 在**批准之后**才解析 workdir（`resolveWorkdir(args.workdir, sessionCwd)`），因此必须按原生语义用 Session 有效目录 + 相对解析复算 |
| 修复 | ① 按真实工具语义分别提取事实：bash = Command/Workdir（绝对、按 `working-directory/change` 有效目录解析）/Execution/Timeout/Sandbox scope；`run_code` = Program/Program label/Timeout/Sandbox scope；② 无法证明绝对目标则**不产生事实**→拒绝 hold；③ 模型 justification/description 不入事实、另列理由字段；④ 事实参与 operationFingerprint；⑤ 客户端分行渲染，缺事实时禁用 Approve |
| 修改模块 | `packages/host/src/service.ts`、`packages/client/src/control.tsx` |
| 回归测试 | `tests/unit/cmrr-approval-facts.spec.ts` 8 例；`tests/native/cmrr-approval.spec.ts` 1 例（真实 hold 投影、理由分离、单次结算） |
| Gate | G7-05、G6-08/09 |
| 剩余限制 | 展示的是批准时刻可证明的目标；执行阶段才解析的环境变量不在展示范围 |
| 判定 | CLOSED — VERIFIED |

## EVD-01 — 原始证据的因果归属

| 字段 | 内容 |
|---|---|
| 原始 Finding | ChatGPT CR-01（HIGH，CONFIRMED BY SOURCE） |
| Affected Contracts | ADR-0015；不变量 12；G4-05、G5-08、G7-08 |
| 原始源码位置 | `coordinator.ts:4596–4651`、`fusion-store.ts:1549–1553`、`fusion-store.ts:2408–2451` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`recordToolOccurrence`）、`packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts`（`evidenceOfResultEvent`） |
| 根因 | 结果事件自身身份（Session + Call ID + resultEventSeq）未在配对前去重；未匹配结果用结果到达时的当前 RoleBinding 归属 |
| 修复前反例 | Call A(seq10)+Result A(seq11) 完成后，Call B 复用同一 Call ID(seq20)，重放 Result A 会把 B 结算成 A 的结果 |
| 反证 | `tool_evidence` 已有 (lead, native session, call id, occurrence) 唯一索引，缺的是**结果事件**维度 |
| 修复 | ① 结果事件先按 (Session, Call ID, resultEventSeq) 去重，命中即视为重放；② 只与 `callEventSeq <= resultEventSeq` 的 pending call 配对；③ 未匹配结果 attribution 全空、`originKnown=false`，绝不再读当前 binding；④ call 事件仍按调用发生时的 binding 归属 |
| 修改模块 | `packages/host/src/coordinator.ts`、`fusion-store.ts` |
| 回归测试 | `tests/unit/cmrr-evidence.spec.ts` 7 例（正例、结果重放、结果先于 call、孤儿结果、同 ID 不同 Turn、重复 call、重启后重放） |
| Gate | G4-05、G5-08 |
| 剩余限制 | 无法配对的真实结果以"归属未知"保留，不作为正式验收证据；历史行不重写 |
| 判定 | CLOSED — VERIFIED |

## PLAN-01 — 验收绑定任务内容身份

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra H3（HIGH，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | ADR-0020/0021/0023；不变量 16～18；G5-02/05/09、G7-08 |
| 原始源码位置 | `coordinator.ts:1766/3258/3277/3295` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`acceptBatchTx`）、`packages/host/src/domain/plan.ts`（`taskContentMatchesSnapshot`） |
| 根因 | 写回只比较 `taskId` 与状态，不比较 Batch 冻结的 Task 内容 |
| 修复前反例 | Batch rev1 冻结 T1=content A；T1 被修订成 content B；旧 Batch pass 把新内容标成 accepted |
| 反证 | 快照不可变与事务回滚本身正确，错误只在写回目标 |
| 修复 | 写回前比较当前 Task 内容与冻结快照（title/description/assignee/dependsOn/criteria），不一致即拒绝并提示为新 Batch；无关 Task 修订不影响旧 Batch |
| 修改模块 | `packages/host/src/coordinator.ts`、`packages/host/src/domain/plan.ts` |
| 回归测试 | `tests/unit/cmrr-plan.spec.ts` 2 例（修订内容拒绝；无关任务修订仍通过且未静默接受） |
| Gate | G5-02/05/09、G7-08 |
| 剩余限制 | 只有内容完全一致才沿用 pass；语义等价但文本不同的修订按内容变化处理 |
| 判定 | CLOSED — VERIFIED |

## PLAN-02 — Lead 自身分工的正式验收

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra H4（HIGH，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | ADR-0021～0024；G5-04/09、AC-02/09 |
| 原始源码位置 | `tools-plan.ts:112`、`coordinator.ts:1858/2005/3297/4994` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`applyLeadTaskAcceptancesTx`、`assertLeadTaskEvidence`）、`packages/host/src/tools-plan.ts` |
| 根因 | 唯一写 accepted 的批次路径排除 Lead assignee；Global Acceptance 要求任务已 accepted，没有合法入口 |
| 修复前反例 | Lead-only 正式计划：task_progress 到 implemented 后，Global Acceptance 报未完成、Batch Define 报分给 Lead |
| 反证 | "进度工具不得直接写 accepted"与"Lead 工作不得改派 Sidekick"都应保留，缺口是缺少结构化验收入口 |
| 修复 | 在**同一 Global Acceptance 事务**中接受 Lead 分工：`taskAcceptances[]` 逐项绑定 plan revision、任务内容、任务自身 criteria 与可归属 Lead 原始证据；写入 `kind='task'` 的独立 Acceptance 结论；只有 Lead-assignee 且 implemented 的任务可接受；不新建虚假 Sidekick/Batch |
| 修改模块 | `packages/contracts/src/acceptance.ts`、`packages/contracts/src/domain.ts`、`packages/host/src/coordinator.ts`、`packages/host/src/tools-plan.ts` |
| 回归测试 | `tests/unit/cmrr-plan.spec.ts` 2 例（Lead-only 计划完成链、Sidekick 任务拒绝） |
| Gate | G5-04/09、G7-08 |
| 剩余限制 | 未列入 taskAcceptances 的 Lead 已实施任务仍阻断 Global Acceptance（预期） |
| 判定 | CLOSED — VERIFIED |

## PLAN-03 — planned Batch 自修订

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M2（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | ADR-0021；G5-03 |
| 原始源码位置 | `coordinator.ts:177/1859/1878/5164` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`batchDefineTx`、`taskInOpenBatch`） |
| 根因 | 开放 Batch 占用检查未排除正被修订的 Batch 自身 |
| 修复前反例 | planned Batch 保留原成员修订即报 `already belongs to an open batch` |
| 反证 | 跨批占用检查与 revision CAS 都应保留；缺口只是自查 |
| 修复 | 先解析并校验目标 Batch（存在、同 UserTask、planned、expectedBatchRevision），再在占用检查中排除该**已验证身份**；其他开放 Batch 仍拒绝 |
| 修改模块 | `packages/host/src/coordinator.ts` |
| 回归测试 | `tests/unit/cmrr-plan.spec.ts` 2 例（保留/部分替换/全替换成功；他批占用拒绝） |
| Gate | G5-03 |
| 剩余限制 | 仅 planned 状态可修订（已委托 Batch 不可） |
| 判定 | CLOSED — VERIFIED |

## PLAN-04 — Batch 来源 Plan 版本一致

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M3（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | ADR-0020/0021/0023；不变量 16～18；G5-03/05/09 |
| 原始源码位置 | `coordinator.ts:1932/1942`、`fusion-store.ts:1921`、`coordinator.ts:3258/5149` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`batchDefineTx` 修订分支） |
| 根因 | 修订用旧 Batch 拷贝更新当前行（保留旧 `planRevision`），却用新 Plan 写 revision 历史 |
| 修复前反例 | 当前 Batch `planRevision=1`，同 Batch 最新 revision `planRevision=2` |
| 反证 | 历史快照本身正确；委派与验收读取路径取决于当前行 |
| 修复 | 修订时当前行同时采用该次修订的 `planId`/`planRevision`；不重写旧 revision |
| 修改模块 | `packages/host/src/coordinator.ts` |
| 回归测试 | `tests/unit/cmrr-plan.spec.ts` 1 例（define→plan revise→batch revise 后当前行与 revision 行一致） |
| Gate | G5-03/05/09 |
| 剩余限制 | 历史不一致的既存数据不从不可靠来源重写 |
| 判定 | CLOSED — VERIFIED |

## PLAN-05 — 幂等重放返回原结果

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M4（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | ADR-0020 §3；G2-07、G5-02～04 |
| 原始源码位置 | `coordinator.ts:1693/1817/1830/1968` |
| 当前源码位置 | `packages/host/src/coordinator.ts`（replay 分支）、`packages/host/src/infrastructure/persistence/sqlite/migrations.ts`（v11） |
| 根因 | 幂等分支找到原 operation 后仍读当前头记录构造返回值 |
| 修复前反例 | 重放 revision 1 的 plan 操作返回 revision 2；Batch 同类 |
| 反证 | 冲突 payload 被拒绝、持久化不重复，说明写已经幂等；错误只在返回值来源 |
| 修复 | ① planSet replay 读不可变 `plan_revisions`；② batchDefine replay 读不可变 `batch_revisions`；③ taskProgress 新增迁移 v11 `task_progress.task_revision` 记录原结果，历史行 NULL 时保守回落到当前头且不臆造 |
| 修改模块 | `packages/host/src/coordinator.ts`、`packages/contracts/src/domain.ts`、`packages/host/src/infrastructure/persistence/sqlite/{migrations,fusion-store}.ts` |
| 回归测试 | `tests/unit/cmrr-plan.spec.ts` 4 例（plan/batch/progress 迟到重放 + 冲突 payload）；`tests/unit/sqlite.spec.ts` v10→v11 迁移 |
| Gate | G2-07、G5-02～04 |
| 剩余限制 | v10 及更早写入的 task_progress 行无法证明原始 revision |
| 判定 | CLOSED — VERIFIED |

## UI-DEF-01 — 权威 Legal Actions

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M1（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | UI-05/24/31、G7-04 |
| 原始源码位置 | `coordinator.ts:289`、`domain/execution.ts:59`、`service.ts:2344`、`client/src/controls.tsx:61/79` |
| 当前源码位置 | `packages/host/src/service.ts`（`buildProjection` legalActions） |
| 根因 | pause/resume 共用一层"非冻结"判定，paused 被归为冻结；新域 convergence=idle 不满足 settled |
| 修复前反例 | 新建 Lead 投影无 pause；已安全暂停投影无 resume（命令却成功） |
| 反证 | Host 执行处会复核资格；客户端只按 `legalActions` 渲染，因此投影必须与 Host 判定一致 |
| 修复 | 按操作分别计算：pause = 未 Stop、非 uncertain/stopping/stopped 且未 paused；resume = 已 paused 且 convergence settled；Stop 后两者都不给 |
| 修改模块 | `packages/host/src/service.ts` |
| 回归测试 | `tests/native/cmrr-client.spec.ts` 2 例（新域可 pause、收敛后可 resume、Stop 后均不可） |
| Gate | G7-04 |
| 剩余限制 | 真实原生按钮点击证据属于 E3 范围 |
| 判定 | CLOSED — VERIFIED |

## UI-DEF-02 — 逐 Native Session 唯一计数

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M5（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | UI-07/29、G7-09、FC-03 |
| 原始源码位置 | `service.ts:2333/2547`、`client/src/stats.ts:464/469/591/681` |
| 当前源码位置 | `packages/client/src/stats.ts`（`setView`、`compute`） |
| 根因 | 客户端把"当前展示身份"直接当成 live，再把 Host 历史 aggregate 相加 |
| 修复前反例 | 1 个 retained Sidekick / 2 turns 显示成 2 个 Session / 4 turns |
| 反证 | Host `sidekickHistory` 已携带权威 binding lifecycle，是唯一计数归属依据 |
| 修复 | 计数归属完全由 `sidekickHistory.state` 决定：live/created 由客户端本地读，retained/ended 由 Host aggregate 读；展示身份只在历史未描述时按 activity 兜底 |
| 修改模块 | `packages/client/src/stats.ts` |
| 回归测试 | `tests/unit/cmrr-client.spec.ts` 3 例（retained 一次、live+ended 各一次、retained→live 不重复） |
| Gate | G7-09 |
| 剩余限制 | 独立逐 Session 账本的 E3 浏览器对账属于 Packed E3 范围 |
| 判定 | CLOSED — VERIFIED |

## UI-DEF-03 — 真实 rc.5 Token Wire

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M6（MEDIUM，CONFIRMED BY SOURCE） |
| Affected Contracts | UI-07、G7-09、FC-03 |
| 原始源码位置 | `service.ts:2645`、`tests/native/m7-closeout-stats.spec.ts:82` |
| 当前源码位置 | `packages/contracts/src/stats.ts`（新增）、`packages/host/src/service.ts`、`packages/client/src/stats.ts` |
| 根因 | 历史折叠只识别 `tokenUsage.totals`；rc.5 公共 wire 是 `wire: state => state.totals`（扁平） |
| 修复前反例 | Host 历史 aggregate 把已有 token 当缺失；既有 fixture 使用了错误外壳 |
| 反证 | 已安装 rc.5 `dsh-token-meter` 源码显示 `view: state => state.totals`；客户端 `usageTotalsOf` 已同时识别两种形状 |
| 修复 | 单一共享规范化 `normalizeTokenUsage`（contracts），Host 与 Client 共用；缺失保持 unknown；fixture 改为真实 wire 形状 |
| 修改模块 | `packages/contracts/src/{stats,index}.ts`、`packages/host/src/service.ts`、`packages/client/src/stats.ts`、`tests/native/m7-closeout-stats.spec.ts` |
| 回归测试 | `tests/unit/cmrr-client.spec.ts` 3 例；`tests/native/m7-closeout-stats.spec.ts` 2/2 |
| Gate | G7-09 |
| 剩余限制 | 缓存命中率/速度仍按匹配覆盖计算，不完整时保持 unknown |
| 判定 | CLOSED — VERIFIED |

## UI-DEF-04 — 实际模型与配置模型分离

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M7（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | UI-29、G7-03/09 |
| 原始源码位置 | `client/src/stats.ts:165`、`service.ts:2650` |
| 当前源码位置 | `packages/client/src/stats.ts`（`modelOf`）、`packages/host/src/service.ts`（历史折叠） |
| 根因 | lastUsed 缺失时回落到 next/pending（配置） |
| 修复前反例 | 仅设置 pending 选择、无任何请求时统计即显示该模型 |
| 反证 | 模型菜单与 Session 配置已独立展示配置，统计语义是"实际发生" |
| 修复 | 实际使用模型只读取 `lastUsed`（及已解析的裸选择）；purpose-built 配置字段不再进入统计 |
| 修改模块 | `packages/client/src/stats.ts`、`packages/host/src/service.ts`、`tests/unit/m7-stats.spec.ts`（更新淘汰断言） |
| 回归测试 | `tests/unit/cmrr-client.spec.ts` 2 例 |
| Gate | G7-03/09 |
| 剩余限制 | 保留既有 Session Freeze/Reset/Effort 与显式不可用模型合同 |
| 判定 | CLOSED — VERIFIED |

## UI-DEF-05 — 七类 Handoff 一致发布

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M8（MEDIUM，CONFIRMED BY REPRODUCTION） |
| Affected Contracts | UI-08/18、G7-07 |
| 原始源码位置 | `coordinator.ts:4083/2867`、`service.ts:3821`、`client/src/handoffs.tsx:140` |
| 当前源码位置 | `packages/host/src/service.ts`（`deliverResume` accepted） |
| 根因 | Resume interrupt 投递成功分支缺少统一的卡片发布入口 |
| 修复前反例 | SQLite 交接 delivered，Lead transcript 无 `plugin:fusion/handoff` 卡片 |
| 反证 | 其他投递分支都在 accepted 后调用 `publishHandoff`，说明是遗漏而非设计 |
| 修复 | Resume 投递 accepted 后走同一 `publishHandoff`（按 handoff 身份语义去重），卡片发布不重放业务 Effect |
| 修改模块 | `packages/host/src/service.ts` |
| 回归测试 | `tests/native/cmrr-client.spec.ts` 1 例（恰好一张卡片、handoffId 对应、无重复、请求数不变） |
| Gate | G7-07 |
| 剩余限制 | 其余六类由既有交接回归覆盖；浏览器渲染复验属于 Packed E3 范围 |
| 判定 | CLOSED — VERIFIED |

## ISO-01 — 普通 Mode 不进入 Fusion 缓存

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M9（MEDIUM，CONFIRMED BY SOURCE） |
| Affected Contracts | ADR-0029、PF-08；G7-01 |
| 原始源码位置 | `service.ts:2778/2887/2974/3774/4427` |
| 当前源码位置 | `packages/host/src/service.ts`（`isFusionSession`、`onSessionEvent`、`agent/disposed`） |
| 根因 | 全局 `session/event` 订阅在域资格判定前写 `turnSeqOf`/`closingText` |
| 修复前反例 | 普通 Session 的 assistant 文本进入以 Session ID 为键的 Map |
| 反证 | 原生工具证据库确有域过滤，说明缓存写入缺少同一判定 |
| 修复 | 写入前按可信 preset 或 durable binding 判定 Fusion 作用域；closingText 只保留 Sidekick；Agent dispose 时释放派生缓存 |
| 修改模块 | `packages/host/src/service.ts` |
| 回归测试 | `tests/native/cmrr-isolation.spec.ts` 2 例（普通不进缓存、Fusion 正常、dispose 释放） |
| Gate | G7-01 |
| 剩余限制 | 全局订阅仍保留（协议需要），只是不再保留无关内容 |
| 判定 | CLOSED — VERIFIED |

## ISO-02 — 用户输入日志最小化

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra L1（LOW，CONFIRMED BY SOURCE） |
| Affected Contracts | M7 PRE-01；数据最小化 |
| 原始源码位置 | `service.ts:682/2933` |
| 当前源码位置 | `packages/host/src/service.ts`（直输拒绝诊断） |
| 根因 | 告警包含 `actualText.slice(0, 60)` |
| 修复前反例 | 拒绝 Sidekick 直输时把用户文本前缀写入普通 logger 与最近错误列表 |
| 反证 | 拒绝本身、来源与长度已足以诊断 |
| 修复 | 移除原文前缀，只保留来源、期望/实际长度与拒绝分类 |
| 修改模块 | `packages/host/src/service.ts` |
| 回归测试 | `tests/native/cmrr-isolation.spec.ts` 1 例（唯一 marker 不出现在 diagnostics 与 model request，拒绝仍生效） |
| Gate | G7-01/PRE-01 |
| 剩余限制 | 原生对话历史本身不变（不在本轮范围） |
| 判定 | CLOSED — VERIFIED |

## RES-01 — 进程实例身份与安全终止

| 字段 | 内容 |
|---|---|
| 原始 Finding | ChatGPT CR-04 / Astra H5（HIGH，PLAUSIBLE RISK） |
| Affected Contracts | FC-07；E2E 资源所有权；G7-12 |
| 原始源码位置 | `scripts/e2e/browser.mjs:721–757/861–866/1415–1435/1509–1532` |
| 当前源码位置 | `scripts/e2e/browser.mjs`（`ProcessOwnership`、`createSystemProcessInspector`）、`tests/unit/e2e-process-ownership.spec.ts` |
| 根因 | 降级路径只判数值 PID 存活；残留循环先把枚举成员加入 `knownPids` 再判归属 |
| 修复前反例 | 用 `HEAD` 的 `browser.mjs` 运行新 spec：ownership spec 21 例失败（`ProcessOwnership is not a constructor`），lifecycle 6 例失败，Host 就绪测试超时 |
| 修复 | 进程记录改为 `{ pid, startTime, token, origin }`；`createSystemProcessInspector()` 的每个枚举接口都返回 `{available,...}`，枚举不可用不再等于"空"；`escalate()` 在 TERM 与 KILL 之前逐一重新核验实例身份，绝不认领枚举成员，无法证明归属时零发信号并保留待处理状态；直接子进程由真实 `ChildProcess` handle + 创建时间/唯一 Run 标记双重证明 |
| 修改模块 | `scripts/e2e/browser.mjs`、`tests/unit/e2e-process-ownership.spec.ts`（新增）、`tests/fixtures/e2e-chrome/fake-process-inspector.mjs`（新增） |
| 回归测试 | `e2e-process-ownership.spec.ts` S01～S23（历史 PID 复用、创建时间变化、leader 退出后的未验证成员、未知成员、身份不可读、枚举不可用、重复 dispose、较新/过期 lease、相似路径的他人 Run） |
| 新鲜证据 | 3 个 spec / 47 tests 通过（unit 级 fake inspector / fake signal sink，未在真实无关进程上试验） |
| Gate | G7-12、FC-07 |
| 剩余限制 | 最终身份复核与 `process.kill` 之间无原子接口（需同时复用 pid + 同秒 lstart + argv run 标记才可能误杀）；`ps`/`pgrep` 均不可用时只信号直接子进程并报告 UNVERIFIABLE；Runner 在 `spawn` 返回后、`state:'spawned'` lease 落盘前被 SIGKILL 只剩 launching intent，reaper 报告 UNVERIFIABLE 而不发信号 |
| 判定 | CLOSED — VERIFIED（真实 Chrome/Host 行为列入 External Validation） |

## RES-02 — 清理结果、Lease 与启动窗口

| 字段 | 内容 |
|---|---|
| 原始 Finding | ChatGPT CR-05 / Astra M11（MEDIUM，CONFIRMED BY SOURCE） |
| 原始源码位置 | `scripts/e2e/browser.mjs:120–155/868–918` |
| 当前源码位置 | `scripts/e2e/browser.mjs`（`CleanupOutcome`、launch intent、`assertProfileReusable`、`reapStaleBrowserRuns`） |
| 根因 | 枚举失败与空组共享返回值；`finally` 无条件删除 lease/profile；spawn 到 lease 之间无可恢复意图 |
| 修复 | 明确 `VERIFIED_CLEAN`/`RESIDUAL`/`UNVERIFIABLE`/`CLEANUP_ERROR`；只有 `VERIFIED_CLEAN` 删除 lease/profile/run dir，其余原子改写 lease 并保留 `cleanup` 诊断、残留 pid、reap 指令；启动顺序改为 durable `state:'launching'` 意图（先于 spawn）→ 身份快照 `state:'spawned'` → 归属核验 → `state:'ready'` lease；`assertProfileReusable` 拒绝复用任何被保留 lease 命名的 profile |
| 修改模块 | `scripts/e2e/browser.mjs`、`tests/unit/e2e-browser-lifecycle.spec.ts`、`tests/unit/e2e-process-ownership.spec.ts` |
| 回归测试 | S07～S14、S19～S22（清理结果矩阵、恢复材料保留、安全 Reaper 重试、重复 dispose、启动失败、残留保留与 profile 拒绝复用） |
| Gate | G7-12、FC-07 |
| 剩余限制 | Runner SIGKILL/掉电窗口只能报告，无法回收；保留的浏览器数据按最小必要保留策略处理 |
| 判定 | CLOSED — VERIFIED（真实进程验证列入 External Validation） |

## RES-03 — Host Ready 前的资源所有权

| 字段 | 内容 |
|---|---|
| 原始 Finding | Astra M12（MEDIUM，CONFIRMED BY SOURCE） |
| 原始源码位置 | `scripts/e2e/m1-web.mjs:179…`、`m3-web.mjs:174…`、`m4-web.mjs:269…` |
| 当前源码位置 | `scripts/e2e/browser.mjs`（`RunContext.startHost`/`stopHost`、`ManagedHost`）与全部 Web Runner |
| 根因 | 先 spawn 并等待 tokenized URL，之后才登记 ChildProcess、安装信号处理、进入 try/finally |
| 修复 | `RunContext` 在 spawn 前建立；ChildProcess 同步登记；SIGINT/SIGTERM（含就绪等待期间）均覆盖；就绪超时与轮询定时器在成功/失败/中断都释放；stdout/stderr 有界消费；失败时 TERM→KILL、探测端口释放、清理临时路径，并返回携带 `outcome`/`processExited`/`portReleased` 的 `HostStartError` |
| Runner 审计 | 真缺陷并修复：`m1-web`、`m3-web`、`m4-web`、`m5-web`、`m6-web`、`m7-web`、`m3-headless`、`m4-headless`、`m5-headless`；部分覆盖并修复：`m7-recovery`、`m7-uninstall`、`m7-closeout-lifecycle`、`archive-lifecycle`；审计无缺陷：`drive*`、headless drivers、`m5-scenario`、`m5-analysis`、`m6-scenario`、`m6-approval-probe`、`m6-crash-*`、`session-log`、`packed`、`reap-browsers`、`fc07-acceptance`、`scripts/m2/cross-process.mjs`、`scripts/m3/lock-*` |
| 回归测试 | `tests/unit/e2e-host-lifecycle.spec.ts` H01～H09（就绪前 SIGTERM/SIGINT、永不就绪、提前退出、就绪竞态、浏览器未启动即失败、已存在 Host 不受影响） |
| Gate | G7-12、FC-07 |
| 剩余限制 | `startHost` 只确认 Host 进程与端口；Host 自身脱离的后代仍归 Host 负责（与原合同一致） |
| 判定 | CLOSED — VERIFIED（真实 Host 行为列入 External Validation） |
---

## 外部专项复验新增（2026-12-01）

以下两项由独立外部验证 Agent 在非嵌套 macOS 环境发现；EXTV-01 是产品回归，EXTV-02 是测试
基础设施缺陷。完整记录见 [CMRR 外部专项复验报告](./cmrr-external-validation-report.md)。

## EXTV-01 — 恢复确认后仅剩 uncertain Activation 时 convergence 被错误标为 settled

| 字段 | 内容 |
|---|---|
| 原始来源 | 外部专项复验 2026-12-01（`node scripts/e2e/m7-recovery.mjs`，35/36） |
| 严重性 | HIGH（状态诚实性；AUTH-01 回归） |
| Affected Contracts | 不变量 23/31/46；AUTH-01；G2-09、G6-04/G6-10、G7-06；UI-20 |
| 当前源码位置 | `packages/host/src/coordinator.ts`（`confirmRecoveryTx`） |
| 根因 | 修复把未决事实从 `uncertain effects + uncertain activations` 改为只统计 `uncertain effects`；当恢复 Case 只包含 uncertain Activation（`effects=[]`）时 `unknown=0`，写入 `settled` |
| 最小反例 | 外部 Web Host：pending approval + 活动 Sidekick → SIGTERM/重启 → Recovery Case occurrence `restarted-with-active-sidekick` → 用户确认 → durable `convergence=settled`，`activation_intents.state=uncertain` |
| 证据 | `evidence/external-validation-2026-12-01/e2e-m7-recovery.log`、`recovery-regression-state.json`、`evidence/m7/recovery-web/checks.json`；历史对照 `evidence/fc06/logs/m7-recovery.log` 为 `uncertain` |
| 影响 | 客户端报告“已收敛”而 durable 仍保留 unknown Activation；不影响已执行的 Effect 重放或执行权限，但违反“unknown native work stays honestly uncertain” |
| 修复 | `confirmRecoveryTx` 的未决事实恢复为 **uncertain Effect + uncertain Activation** 合计：Effect 转 `acknowledged` 后，activation 仍未决时 `convergence` 保持 `uncertain`，`convergenceReason` 为 “user acknowledged an unknown native outcome; it is not proven converged”，事件事实分别记录 `unknownEffects`/`unknownActivations` |
| 回归测试 | `tests/unit/cmrr-authority.spec.ts` 新增「keeps an uncertain Activation unresolved after the user confirms the recovery case」——修复前稳定失败（`expected 'settled' to be 'uncertain'`），修复后通过；同时断言 activation 仍为 `uncertain` 且 Resume 仍被拒绝 |
| 复验 | `npx vitest run tests/unit/cmrr-authority.spec.ts tests/native/m6-recovery.spec.ts` → 7/7；全量单元+原 73 files / 487 passed；`node scripts/e2e/m7-recovery.mjs` → 36/36；`node scripts/e2e/m7-web.mjs` → 71/71 |
| 判定 | **CLOSED — VERIFIED** |

## EXTV-02 — E3 主场景模型菜单驱动的过时选择器

| 字段 | 内容 |
|---|---|
| 原始来源 | 外部专项复验 2026-12-01（主场景/deny/stop/dual 均稳定失败同一检查） |
| 严重性 | MEDIUM（测试基础设施，不是产品缺陷） |
| 位置 | `scripts/e2e/drive-m7.mjs` 的模型菜单 Probe |
| 根因 | 只接受首层文本恰好为 `主导`，否则回退点击 `Lead`；当前首层为 `主导 · mock/mock-lead` 等，回退标签不匹配任何菜单行，子菜单未打开，`ArrowRight` 读取 `[]` |
| 反证 | `M7_SCENARIO=menu` 45/45，`a role submenu lists the native catalog models` 实际读到 `["mock · Mock Lead","mock · Mock Sidekick"]` |
| 影响 | 主场景 71/71、deny 53/53、stop 54/54、dual 57/57 的数字不成立；产品路径正常 |
| 修复 | Probe 改用驱动已有的 `openModelMenu`/`openMenuSubmenu`/`closeMenu` 帮助函数：按真实首层前缀（`主导 ·`，英文 locale 为 `Lead`）打开角色子菜单，读取后显式关闭；断言本身未改动（仍要求列出原生目录模型），未降低 Oracle |
| 复验 | `node scripts/e2e/m7-web.mjs` → 主场景 **71/71**（同一 packed artifact、真实 Web Host + Chromium）；deny/stop/dual 场景沿用同一 Probe |
| 判定 | **CLOSED — VERIFIED** |

## M8 Deferred

| ID | 原始 Finding | 严重性 | 处置 |
|---|---|---|---|
| M8-DEBT-01 | ChatGPT CR-06（PTC 内存证据索引无界增长） | MEDIUM | 登记 Backlog；M8-C = **CLOSED / VERIFIED**（2026-12-08；见 [m8-c-evidence-index.md](./m8-c-evidence-index.md)） |
| M8-DEBT-02 | Astra M10（高频投影读取完整域历史） | MEDIUM | 登记 Backlog；M8-C = **CLOSED / VERIFIED**（2026-12-08；窄读取，见 [m8-c-projection.md](./m8-c-projection.md)） |
| M8-DEBT-03 | ChatGPT CR-07 / Astra I1（唯一发布 Artifact 与部分成功恢复） | MEDIUM | 登记 Backlog；M8-F = **CLOSED / VERIFIED**（2026-12-24 维护者签收；SC-01/SC-02/SC-03：唯一 tarball 过三门禁 + receipt 资产/摘要/期望字段与 publish 校验、恢复状态机与读回对账；恢复矩阵 15/15（含 S10d 与 source identity）；E4 NOT RUN） |
| M8-DEBT-04 | ChatGPT CR-08（Actions 未固定不可变 SHA） | LOW | 登记 Backlog；M8-F = **CLOSED / VERIFIED**（2026-12-23；全部外部 actions 固定 40 字符 SHA + 版本注释，`check-workflow-security.mjs` 在 CI 强制执行 pin/permissions/trigger/release 拓扑四类规则，Dependabot 周频维护，final-main CI `51254874115` success） |

## CMRR-CC 合同闭合复核（2026-12-02）

固定 Closure Review 基线 `0451b4ea47c9dd6f2682c0711d2abadb9f888721`。本节把新反例映射回原 25 项，不新增平行 Finding，不重开没有新反例的历史项，不改动四项已授权的 M8 延期。原反例、原断言及数值保存在 `evidence/cmrr-closure-0451b4ea/`；这里的结果是实施方复核，不能替代维护者签收。候选证据及未执行范围见[验证报告](./cmrr-verification-report.md#9-cmrr-cc-合同闭合复核)。

| Closure / 原 Finding | 原反例与根因 | 合同与实现 | 新回归 / 组合证据 | Gate / 当前判定及限制 |
| --- | --- | --- | --- | --- |
| F1 / AUTH-01、EXTV-01 | Pause 后仅遗留 unknown Activation，重开 SQLite 得到 `settled`、零 Case，Resume 成功；恢复只看 Effect | SQLite 统一分类 effective、sent、unknown；Case 只授权列举的 ID；原生结束和用户确认独立；旧 Case 不接收新事实 | `cmrr-authority` 覆盖 Effect-only、Activation-only、并存、重复重启、不匹配旧 Case、新一轮合法 Pause→settled→Resume | G2/G3/G6/G7-04/06：E1 反例关闭；真实 Host 证据见报告，不把 `acknowledged` 视作原生成功 |
| F2 / APR-01 | 长命令和 PTC 程序首尾展示相同，但被省略的中段改变实际操作；摘要非空错作完整性证明 | 完整事实或 deny-only；客户端按钮与 Host `allow-once` 都校验完整性；观察 token 保留绑定，理由不是事实 | `cmrr-approval-facts`、`cmrr-approval`：同首尾异中段、真实 held ask、命令与 API 拒绝允许、Deny 后工具执行计数为零 | G6/G7-05：定点 E1/E2 反例关闭；普通/Lead 原生路径和 OS 强制需按各自证据区分 |
| F3 / EVD-01 | 原 Oracle 中 Call 10、20 复用 ID，Result 21 被 FIFO 配给 10 并保留可信归属 | 只按含结果的原生 Turn 与完整调用身份唯一匹配；歧义保留孤立结果；SQLite 不补写旧因果证明 | `cmrr-evidence` 正常、含歧义/早到/重复/跨 Turn 与重启；`m5-chain` 用真实 PTC 输出验收 | G4/G5：E1/E2 反例关闭；无法证明的历史工具结果仍可审计，不能供新验收 |
| F4 / PLAN-01 | v10 H3 原程序用冻结 A 接受当前 B，旧行在固定基线仍可写全新的全局通过 | 当前资格不读状态标签；以世代、不可变快照、Lead 判定、证据和依赖证明；历史行保留 | `cmrr-plan` 相关/无关修订与历史资格正反例；原 v10 H3 库副本首次迁移 `[11,12]` 后与再次打开均拒绝新全局通过，历史验收不变 | G5/G7-08：原样本及正式回归关闭；旧无证据的行需要新 work proof |
| F5-A / PLAN-02 | 批次等待 Lead 前置验收，组合式 Global 验收却先等待批次关闭 | 独立 `collab_task_accept`；统一依赖资格；批次与全局仍各自提交 | `cmrr-plan` 两种跨角色依赖拓扑、有前置先拒绝再按顺序通过，恰好一个 Activation；真实 Lead-only 见 `m5-chain` | G5/G7-08：E1/E2 反例关闭；未把 Lead-only E2 当作全套混合计划 Packed E3 |
| F5-B / PLAN-02 | 同 UserTask 的 Sidekick 证据能独自证明 Lead 工作；Session 归属过宽 | Lead 工作须来自自己的原生 Session、无 Batch/Activation、当前内容对应的调用；Sidekick 批次证据严格匹配 Batch/Session | `cmrr-plan` 拒绝同 userTask 的 Sidekick 证据；`m5-chain` 真工具/独立判定/全局关闭、零 Sidekick 请求 | G4/G5/G7-08：E1/E2 正反对照关闭；Host 判身份与事实，不替 Lead 作业务判断 |
| F6 / PLAN-05 | v10 writer 曾返回 2，固定基线重放返回当前头 3 | 当前写入保存原结果；缺失值返回 `null` 和 `historical-unprovable`，不借当前头补值 | `cmrr-plan`、`sqlite`；原 v10 replay 库副本迁移前后对照，重开仍返回 `null`，不同 payload 冲突，Progress/Effect 行不变 | G2/G5：原样本及正式回归关闭；不声称从旧库恢复了未保存的 2 |
| F7 / UI-DEF-01、AUTH-04 | durable Pause 写失败后撤权；存储恢复，UI 仍放行且命令报告 Resume 成功，Wake Effect 仍 `intended` | projection 与命令共用否决条件；命令等待真实送达结果；未发布记已知失败，已发布结果不明保持未知 | `cmrr-client` 存储恢复但撤权仍在：无 Resume、命令失败、零 Interrupt/Effect/请求；`cmrr-authority` 检查已提交未发送记录收敛 | G6/G7-04/10：E1/E2 反例关闭；不将命令接受误当原生送达 |
| F8 / UI-DEF-05 | SQLite 有 delivered Interrupt，展示 append 一次失败后刷新没有卡，虽未重复业务请求 | 从真实 Handoff 记录与 Lead 自有事件日志对账；按 ID/语义阶段去重；不触碰 Effect | `cmrr-client` 写入前失败、写入后抛异常与多次同步；补卡后请求维持 2，唯一已确认 Effect 不变 | G7-07：E2 反例关闭；七类映射不等于逐类 Packed 故障复验 |
| F9 / RES-01 | fake 进程的 Profile 仅与本 Run 前缀相似，却被纳入整组信号 | 精确 argv、实例身份、父子归属与信号前重核；无法证明者不发信号 | `e2e-process-ownership` S24/25/32 等检查用户界外的假实例、PID 复用及真实当前进程实例查询 | G7-12 / FC-07：fixture 反例关闭；真实 Chrome/Host 结果按本 Run 记录，不推广到全机 |
| F10 / RES-02 | 原组为空但独立监听者仍活着，reaper 宣告 clean 并删除 lease | 主实例退出、已知实例/组、监听及 CDP 端点共同闭合；失败保留恢复材料 | `e2e-process-ownership` S26～31/33 及 Host 生命周期：脱组、未知监听、不可读枚举、主实例不可证均不能通过 | G7-12 / FC-07：fixture 反例关闭；真实清理须保留本 Run 的联合观测 |
| R02-C / PLAN-01、PLAN-02 | 实质修订后上一代的 `implemented` 或旧工具结果仍可证明新版任务 | 内容变更推进世代；实现者及最新转换必须匹配当前世代；Lead 工具结果不得早于该世代 | `cmrr-plan` 旧实施拒绝、重实施后旧证据仍拒绝、真实当前证据通过，无关修订资格不丢 | G4/G5/G7-08：E1 定点关闭；旧记录不删除、不赋予当前资格 |
| R05 / ISO-02 | 原生先把直接输入记入 Session；单靠取消/退休失败时可保留被污染记录 | Rc.5 初始消息回执、自己的持久历史、精确 Session 本地围栏与 `agent/pre-step`；不创建替代 Activation | `cmrr-isolation` 退休写故障仍无请求、其他 Lead 正常；`m3-chain` 冷加载被注入的历史，拒送并退休，真实同 Session 正常 Resume 保持通过 | G3/G6/G7-01：E2 反例关闭；不承诺删除 DSH 已经记入的原生消息 |

本轮提交前逐条复核：原范围内 21 项均维持 **CLOSED — VERIFIED**（已重开项以本节闭合结论为准）。F1 和 R05 的独立进程补证见验证报告 §9；EXTV-01 的未知 Activation 与 EXTV-02 的真实菜单回归均保留通过证据。

截至 CMRR-CC：四项均未标记为已修复；M8-DEBT-01 与 ISO-01 的普通 Session 缓存污染是不同问题，后者已在本轮关闭。后续 M8-C（2026-12-08）经维护者预提交核查后正式关闭 **M8-DEBT-01/02**；M8-F（2026-12-24，维护者签收）正式关闭 **M8-DEBT-03/04 = CLOSED / VERIFIED**（M8-DEBT-03：SC-01/SC-02/SC-03、恢复矩阵 15/15；E4 NOT RUN）。

## CMRR-CC-TC 最终复审子项

2026-12-03 维护者确认 CMRR、CMRR-CC、CMRR-CC-TC 全部关闭，原 21 项已关闭及四项 M8 延期事项保留。[维护者最终签收](./cmrr-verification-report.md#104-维护者最终签收)

这三个子项沿用原 Finding 和延期事项的计数。复现、候选门禁与专项证据见[验证报告 §10](./cmrr-verification-report.md#10-cmrr-cc-tc-定点合同与最终候选)。

| 子项 | 原 Finding | 判定 | 依据 |
| --- | --- | --- | --- |
| CC-R01 | F4 / PLAN-01 / R02-C | **CLOSED — VERIFIED** | 旧生产版本生成的 v11 文件经真实迁移复现首次进度使合格旧批次失效，以及 A→B→A 错误派发。修复后完成正向业务链，拒绝过期派发、同批续接、进度和通过，允许按当前修订重新冻结。 |
| CC-R02 | F4 / PLAN-01 | **CLOSED — BY CONTRACT** | v11 可持久化全局通过并保留未结案的活动指针。有效记录可交付。失效记录拒绝交付，真实用户的新核验输入可打开独立 UserTask，并保留原验收、Plan 与已结案任务。 |
| CC-R03 | F2 / F5 / F7 / F8 对应的代表性证据 | **CLOSED — FRESH EVIDENCE** | 同一生产包 `a55eff9d…` 的 Pause/Resume 31/31（含 Interrupt）、不完整审批 25/25、Mixed Plan 28/28、原生 Sandbox 46/46。四个正式 Runner 均 `VERIFIED_CLEAN`。 |

2026-12-03 的 CC-R03 外部复核在原冻结包上通过完整工程门禁。TC-E3-01 首次到达正式 UI 后只收到 Pause，仍有未解释的 Resume 送达反例。后续轮次及 TC-E3-02～04 / Sandbox 缺少可完成的 Chromium HTTP 导航。针对可独立复现的紧凑控件静默拒绝与 Runner 原生日志漏读另行补证，继续使用 CC-R03 追踪。[外部复核](./cmrr-verification-report.md#101-外部复核与-resume-后续候选)

同日后续候选 `a55eff9d…` 的真实 Resume、Interrupt、Mixed Plan 和原生 Sandbox 全部通过。TC-E3-02 的原 Runner 保留 24/25，修正后的驱动在同一生产包上复验通过 25/25。[最终验收状态](./cmrr-verification-report.md#103-最终外部闭合与签收状态)
