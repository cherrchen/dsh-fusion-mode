# M8-B1 Final Verification Closure Report（FR-B1～FR-B4）

## 1. Final Status

```text
M8-B1 Implementation            = COMPLETED
M8-B1 Verification              = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS（CRG 整改后完整正式复验通过）
Architecture                    = ADR-0037 / MAPPING A（未变）

FR-B1 Formal Coverage & Gate    = PASS（最终正式 sealed run 91427446-4e0e-40a4-a92d-dd0259a6fdb7：四门 PASS、Historical Regression PASS / regressions=0）
FR-B2 Interrupted Initialization = PASS（修复后重跑 7/7 windows；6 REAL_SIGKILL + 1 FAULT_INJECTION reused）
FR-B3 Control Placement/Steering = 功能 PASS（Pause/Resume/Stop/Send/Steering 全部真实通过）；Native Control Placement = DEFERRED / NOT CONFORMANT（维护者 DEC-B1-01，Finding M8B1-D-F01，M8-B3 必须关闭）
FR-B4 Native UI & Compatibility = PASS WITH EXPLICITLY ACCEPTED LIMITATION（TeamBoard 真实看板在 scripted provider 组合下 NOT RUN；原生 addressed subagent 在 Fusion 组合下不可达）
Native Control Placement       = DEFERRED / NOT CONFORMANT（M8B1-D-F01；见 [m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md)）
Final M8-B UI Acceptance       = BLOCKED（M8B1-D-F01 未关闭）
G8-03                          = NOT PASSED（等待 M8-B3 整改后的维护者视觉签收）

F1-A（默认非 Fusion + Hero 选 Fusion）  = PASS（packed Host + Chromium + SQLite/JSONL/真实请求）
F1-B（默认 Fusion + Hero 改选普通 Mode） = PASS（无任何 Fusion domain/selection/controls）
F1 lifecycle seam               = 首个 agent/inbox/claimed（preStep 读取 modelSelection 前的同步公开接缝）
Durable Initialization 回归      = PASS（kill-lab 7/7 + native oracles + B1-A/B1-B/m3/m7 suites）

Final Formal Sealed Run         = 91427446-4e0e-40a4-a92d-dd0259a6fdb7（status sealed，--require-formal 通过）
Test Execution Gate             = PASS（94 files / 879 tests / 878 passed / 0 failed / 1 skipped；T04c/T14/S32 passed）
Test Suite Completeness         = PASS
Coverage Evidence Integrity     = PASS
Formal Baseline Eligibility     = PASS
Incremental Changed-code        = PASS（CLEAN / exit 0：335/335、250/250、70/70、251/251）
Cumulative B1 Changed-code      = PASS（CLEAN / exit 0：502/502、389/389、89/89、384/384）
Historical Regression           = PASS（regressions=0、unverified=0、anomalies=0；三个目标分支 1/1/2 次命中）
Engineering Verification        = PASS（compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify:all）
Packed Artifact                 = 1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6（492,310 B / 116 members）
Commit / Push                   = completed per maintainer authorization
Maintainer Decisions            = DEC-B1-01（Native Control Placement 延期整改 / M8B1-D-F01）、DEC-B1-02（Blank Hero 配置边界）、DEC-B1-03（Agent Team 证据范围）
Maintainer Acceptance           = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
M8-B2 Authorization             = NOT AUTHORIZED
```

> 本报告保留 2026-12-05 早前正式外部验证的 **FAIL（Historical Regression）** 原始记录（§2.1），不删除、不改写；CRG-01～07 整改后的最终正式复验结论以 **§2.4** 为准。

## 2. FR-B1 — Formal Coverage & Engineering Gate

### 2.1 历史正式外部验证结果（2026-12-05T12-05-12Z，非嵌套宿主终端；已由 §2.4 取代）

**历史总体判定 = FAIL（唯一阻断项 = Historical Regression）；原始证据保留。** 环境：Darwin 24.6.0 arm64，node v24.18.0，pnpm 11.25.0，npm 11.16.0；`ps -p $` 成功，未处于 sandbox-exec；HEAD `3e45f638…`，工作树 44 项，运行前后 `git status` 摘要 `b616ee30…` 一致；七指纹与 HANDOFF 全部精确匹配。

| 项 | 结果 |
| --- | --- |
| 正式 sealed run | `298657a4-1ea8-41d7-a011-dfe8d0c9b69c`（status sealed，`--require-formal` 通过） |
| Test Execution Gate | **PASS** |
| Test Suite Completeness | **PASS** |
| Coverage Evidence Integrity | **PASS** |
| Formal Baseline Eligibility | **PASS** |
| 测试计数 | 94 files / 875 tests / **874 passed / 0 failed / 1 skipped**；T04c、T14、S32 均 passed |
| Incremental Changed-code（base `3e45f638…`） | **CLEAN / exit 0**：statements 335/335、branches 250/250、functions 70/70、lines 251/251 |
| Cumulative Changed-code（base `01ebeae7…`） | **CLEAN / exit 0**：statements 502/502、branches 389/389、functions 89/89、lines 384/384 |
| Historical Regression（vs Accepted Baseline） | **FAIL**：`coverage:check --json` → `REGRESSION-FAIL` / exit 1 / **regressions=3**（pairing mode=changed，base `21d0272…`，verified=true，unverified=0） |
| 完整工程门禁 | compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify-all **全部 PASS（exit 0）** |
| 最终 packed artifact | `pnpm pack` → `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116）；`npm pack`（脚本所用）→ `fbff3701…`（490,023 B / 116），成员与顺序相同，仅 package.json 的 `workspace:*` 重写差异 |
| Accepted Baseline | 未修改，SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |
| 证据归档 | `evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/` |

#### 2.1.1 Historical Regression 三个真实 object-regression（阻断项）

| key | 源表达式 / 分支 | 当前计数 | 基线 key（`21d0272…`） |
| --- | --- | --- | --- |
| `1369:cond-expr:0:1369:42` | `this.failures.length === 0 ? '' : '; diagnostics=…'` 的 `''` 分支 | 0 | `1329:cond-expr:0:1329:42` |
| `1621:cond-expr:1:1621:54` | `current.reasoningEffort === undefined ? {} : { reasoningEffort: … }` 的对象分支 | 0 | `1589:cond-expr:1:1589:54` |
| `4073:cond-expr:1:4073:52` | `this.routing.sidekick === undefined ? {} : { sidekick: … }` 的对象分支 | 0 | `3768:cond-expr:1:3768:52` |

均为 `packages/host/src/service.ts` 中**同一表达式由已覆盖变为未覆盖**（Git hunk 映射后源码行逐字相同；baseline `sourceSha256=12ccaaac…` 与记录一致，verified=0 unverified），不是位置键碰撞。改用 `--base 3e45f638…` 也不构成合法 PASS 路径（该 revision 的 `service.ts` 摘要 `7462ec2c…` 与基线不符，只会转为 unverified/DIAGNOSTIC-ONLY）。

#### 2.1.2 交接脚本工具缺陷（非门禁结果；未修改脚本）

- 缺陷 A：`pnpm coverage:check -- --json` 被 pnpm 11.25.0 原样转发 `--`，脚本 exit 2；正确调用 `pnpm coverage:check --json` 补验为 exit 1 / REGRESSION-FAIL，归档 `coverage-check-corrected.log`。
- 缺陷 B：脚本最终 artifact 使用 `npm pack`，与期望的 `pnpm pack` 字节不同；`pnpm pack` 已精确复现 `1696e79f…`（492,310 B / 116），候选 artifact 身份成立；下一次正式复验前应修正脚本使用 `pnpm pack` 与正确 check 参数。

#### 2.1.3 本机历史失败保留（原始证据，不掩盖）

| 项 | 结果 |
| --- | --- |
| 本机 `pnpm test`（嵌套沙箱历史） | **94 files / 875 tests / 872 passed / 2 failed / 1 skipped** |
| 失败测试 | `tests/unit/e2e-browser-lifecycle.spec.ts T14`、`tests/unit/e2e-process-ownership.spec.ts S32` |
| 失败原因 | 本会话运行在 DSH Host 嵌套 `sandbox-exec` 内，`/bin/ps` 与 native argv 读取被拒；T04c 通过，T14/S32 需要真实进程所有权证明。**未修改、未 skip、未放宽任何测试** |
| `danger-full-access` 升级探测 | 2026-12-05 尝试 `ps -p $`，120 s 内未获批准（批准不可用），无法取得非嵌套执行权限 |
| 本机正式 sealed coverage run | `e51b3fe5-c6a0-4c4b-93b0-258710fb3b2d`（sealed，full-suite）；Test Execution Gate FAIL（2 项环境测试）→ Formal Baseline Eligibility FAIL；仅诊断，不作为正式证据 |
| 外部正式复验 | 由维护者在非嵌套环境执行（§2.1）：四门 PASS、Changed-code CLEAN、工程门禁 PASS，但 Historical Regression = FAIL，3 个 object-regression 阻断 |

### 2.2 非嵌套环境执行包（移交维护者；已按最终候选更新）

- 目录：`.work/m8-b1-bce/fr-B1/`（gitignored，随工作树移交）
  - `HANDOFF.md`：最终候选七项指纹、artifact SHA-256、前置条件、预期判定表；
  - `FORMAL_VERIFY.sh`：`CI=true .work/m8-b1-bce/fr-B1/FORMAL_VERIFY.sh`，逐项执行 full suite、sealed run 四门、collect/check（Historical Regression）、Incremental（base `3e45f638…`）与 Cumulative（base `01ebeae7…`）Changed-code、pack/types/smoke、`verify:all`、最终 tarball SHA-256 与 `--require-formal` 校验；
  - `attempt-log.md`：本机尝试与原始失败记录。

最终候选身份（工作树，未提交；详细数据见 §11.3）：

| 指纹 | 值 |
| --- | --- |
| Product Source（94 文件） | `8a276140a38c93218fa606654a7c6f680e0b3f5f5d1eab0034c173d6c5596440` |
| Engineering Source | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260` |
| Coverage Source | `f8826fef5c881c1d500b514c17d30f8a65c04352c924eff7183141e9aaefe458` |
| Test Harness | `a127d66c78759e73f7fe5e5676e4ac39f596beaf7458c318cb8df992a6e5a334` |
| Scope Manifest | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile | `2724a91c1e2d4e6d0311bd19e83d6ae902d68e42e6f2f9cf78ac80240aafcfd5` |

最终 packed artifact：SHA-256 `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members），由最终 worktree 真实 `pnpm pack` 生成（见 §11.3 与 §2.4）。

### 2.3 历史结论（2026-12-05T12-05-12Z）

**历史 FR-B1 = FAIL（唯一阻断项 = Historical Regression）。** 该轮正式外部验证已取得 sealed run 四门 PASS、Changed-code 100%×4、完整工程门禁 PASS、测试 875/874/0/1，但 Historical Regression 返回 `REGRESSION-FAIL`（3 个真实 object-regression）。当时因此停止签收与提交；该结论由 §2.4 的 CRG 整改与最终正式复验取代，原始证据保留。

### 2.4 CRG-01～07 — Historical Coverage Regression Remediation & Final Formal Verification（2026-12-05T12-50-45Z）

#### 2.4.1 CRG-01 对象身份与比较边界

| 当前 key（最终候选） | 源表达式 / 分支 | Accepted Baseline key（`21d0272…`） | 失败 run `298657a4…` 计数 | 最终 run `91427446…` 计数 | Changed-code obligation |
| --- | --- | --- | --- | --- | --- |
| `1369:cond-expr:0:1369:42` | `this.failures.length === 0 ? '' : '; diagnostics=…'` 的 `''` 分支 | `1329:cond-expr:0:1329:42`（covered） | 0 | **1** | 否（incremental/cumulative 均无） |
| `1621:cond-expr:1:1621:54` | `current.reasoningEffort === undefined ? {} : { reasoningEffort: … }` 的对象分支 | `1589:cond-expr:1:1589:54`（covered） | 0 | **1** | 否 |
| `4073:cond-expr:1:4073:52` | `this.routing.sidekick === undefined ? {} : { sidekick: … }` 的对象分支 | `3768:cond-expr:1:3768:52`（covered） | 0 | **2** | 否 |

- Accepted Baseline 只序列化 covered object 集合与 totals/fingerprints，**不保存原始命中次数**；因此“基线原始命中次数”不可从 Accepted Baseline 反算，只能证明其当时 `covered`（count > 0）。失败 run 与最终 run 的计数均来自各自 sealed 的 `coverage-final.json`。
- 三个对象均为 `packages/host/src/service.ts` 中同一表达式；Git hunk 映射后源码逐字相同（baseline `sourceSha256=12ccaaac…`，pairing mode=changed，base `21d0272…`，verified=true，unverified=0）。不是位置键碰撞、对象错误匹配、跨 sealed run 工件混用或身份不一致。
- Changed-code 与 Historical Regression 的边界：Changed-code 只对 base `3e45f638…`（Incremental）和 `01ebeae7…`（Cumulative）的**新增/修改行**生成 obligation；三个对象在两个 diff 的 obligations 中均不存在（statements/branches/functions/lines 均无命中）。Historical Regression 则把 Accepted Baseline 的全部 covered objects 通过 Git hunk 映射到当前候选并要求仍被覆盖。因此 Changed-code 四项精确 100% 与 Historical Regression FAIL 可以同时成立；整改后两者同时 PASS。

#### 2.4.2 CRG-02～04 真实行为回归测试

| CRG | 目标分支 | 测试入口与业务 Oracle |
| --- | --- | --- |
| CRG-02 | `1369:cond-expr:0` | `tests/native/m8-b1-f1-async-creation-guards.spec.ts` — `serves a healthy Fusion status without failure diagnostics`。真实 native harness 中通过 `ctx.agents.create` 携带 pending input 走 awaited `agent/created` 初始化；断言合法 Lead binding/projection、`service.diagnostics` 为空、`/fusion status` 成功且无 `diagnostics=` 后缀、无额外模型/工具请求或 Session 事件。 |
| CRG-03 | `1621:cond-expr:1` | `tests/native/m8-b1-b-routing.spec.ts` — `resets the Sidekick route from the live Lead selection including its explicit reasoning effort`。`createLeadWithSelection` 写入合法 native Lead selection（含 `reasoningEffort: high`），无 deployment Sidekick default；`/fusion route-reset sidekick` 经 `deploymentRoutingForSession` → `liveAgentRoute` 继承 live Lead 的 provider/model/effort；断言 sidekick durable route 与 projection 为 high、Lead native selection 不被改写、无 Activation/Handoff/额外请求，下一真实请求使用 high。 |
| CRG-04 | `4073:cond-expr:1` | `tests/native/m8-b1-f1-async-creation-guards.spec.ts` — `freezes an explicit config.routing.sidekick on the awaited creation path and initializes once`。`ctx.agents.create` 携带 pending input 触发真实异步 `agent/created` 路径；显式 `config.routing.sidekick`（provider/model/effort）被完整冻结；断言 intent/completion 各 1、第二 turn 幂等、普通 Session 无 Fusion domain/binding/audit。 |
| 负向控制 | `1369:cond-expr:1` | 同文件 `reports real failure diagnostics in a status response`：真实不可用 configured Lead default 产生 diagnostic，`/fusion status` 如实返回 `diagnostics=`；防止健康 status 测试变成恒真断言。 |

测试只修改 `tests/`（native harness）；未修改产品源码、依赖、lockfile、Coverage Scope/Config、Accepted Baseline、历史 Candidate 或 Bootstrap Exception，未新增 Coverage Ignore，未使用 M8-A-only Bootstrap Exception。

#### 2.4.3 CRG-05 交接脚本修正

- Defect A：`pnpm coverage:check -- --json` → `pnpm coverage:check --json`（pnpm 11.25.0 会原样转发 `--`，旧调用 exit 2）。
- Defect B：最终 artifact 改由 `pnpm pack --out <evidence>/dsh-fusion-preset-0.0.0.pnpm-pack.tgz` 生成（`packages/bundle`），不再使用 `npm pack`；实际 SHA-256 由脚本运行时计算并写入 summary，不预填预期值。
- 环境探针：agent shell 的 `$$` 可能是虚拟大 PID（macOS `ps` 报 “process id too large”），因此改用 `/bin/ps -p 1` 与 `/bin/ps -p "$PPID"` 记录宿主进程可见性；最终 run 记录 PID 1 / omp PPID，未出现 `PS_UNAVAILABLE`。
- 最终 run 的所有门禁退出码由 `step` 正确传播；`coverage:check` 失败会使 `FAILED=1`，脚本拒绝输出整体 PASS。

#### 2.4.4 CRG-06 候选身份与测试变更

| 指纹 | 失败 run `298657a4…` | 最终 run `91427446…` | 变化 |
| --- | --- | --- | --- |
| Product Source | `8a276140…` | `8a276140…` | 无 |
| Engineering Source | `cb1c956a…` | `cb1c956a…` | 无 |
| Coverage Source | `f8826fef…` | `f8826fef…` | 无 |
| Test Harness | `7ec0fd5f…` | `a127d66c78759e73f7fe5e5676e4ac39f596beaf7458c318cb8df992a6e5a334` | 仅新增测试 |
| Scope Manifest | `f13792f5…` | `f13792f5…` | 无 |
| Coverage Configuration | `6b3f79d3…` | `6b3f79d3…` | 无 |
| Lockfile | `2724a91c…` | `2724a91c…` | 无 |

- 测试计数：875 → **879**（新增 4 项）；94 files / 879 tests / 878 passed / 1 skipped / 0 failed。
- Accepted Baseline 保持 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`；历史失败 run `298657a4…` 与其 coverage 工件保留，未被覆盖或重新挂接。
- 最终 packed artifact 仍为 `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members），由 `pnpm pack` 实际生成；测试变更不进入 tarball。

#### 2.4.5 CRG-07 最终正式外部验证

- 执行：`CI=true .work/m8-b1-bce/fr-B1/FORMAL_VERIFY.sh`；环境：Darwin 24.6.0 arm64，node v24.18.0，pnpm 11.25.0；HEAD `3e45f638…`；`/bin/ps -p 1` 与 `$PPID` 可见（487 processes），T14/S32/T04c 均 passed；证据：`evidence/m8-b1-bce/fr-formal/2026-12-05T12-50-45Z/`。
- 正式 sealed run：`91427446-4e0e-40a4-a92d-dd0259a6fdb7`（status sealed，`--require-formal` 通过）；94 files / 879 tests / **878 passed / 0 failed / 1 skipped**。
- 四门：Test Execution **PASS**、Test Suite Completeness **PASS**、Coverage Evidence Integrity **PASS**、Formal Baseline Eligibility **PASS**。
- Incremental Changed-code（base `3e45f638…`）：**CLEAN / exit 0**，statements 335/335、branches 250/250、functions 70/70、lines 251/251。
- Cumulative B1 Changed-code（base `01ebeae7…`）：**CLEAN / exit 0**，statements 502/502、branches 389/389、functions 89/89、lines 384/384。
- Historical Regression（Accepted Baseline）：**PASS / exit 0**，regressions=0、unverified=0、anomalies=0；pairing mode=changed、base `21d0272…`、verified=true。
- 完整工程门禁：compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify:all **全部 PASS（exit 0）**。
- 最终 artifact：`1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members）。
- 中间尝试 `5f88e22a-5f11-4548-ad6d-85a32dba04f5` 与并发命令重叠，`verify-all`/pack 结果不一致；已保留为诊断，不作为正式证据。最终结论只以 `91427446…` 为准。

```text
FR-B1                           = PASS
Historical Regression           = PASS
Incremental Changed-code        = PASS
Cumulative B1 Coverage          = PASS
Engineering Verification        = PASS
Commit Readiness                = READY FOR MAINTAINER REVIEW（历史；随后由维护者正式签收，见 §13）
```

该 CRG 轮未自行签收；随后由维护者正式签收并归档 Plan。未 tag/Release/publish；不进入 M8-B2/B3。

## 3. FR-B2 — Interrupted Initialization & Recovery（真实 SIGKILL）

装置：`.work/m8-b1-bce/kill/`（父进程拥有 ChildProcess；子进程为独立 OS 进程，挂载真实 native harness + 真实 SQLite + 真实 JSONL；父进程验证 `marker.pid === child.pid`、alive 后调用 `process.kill(child.pid,'SIGKILL')`，并记录父进程观察到的 `exit:{code:null, signal:'SIGKILL'}`；子进程两阶段 marker `settling→ready` 保证 JSONL flush；resume 为全新进程、同一 `workspaceRoot`、**改变后的 deployment defaults**）。

权威 run（F1-Closure 修复后重跑）：`evidence/m8-b1-bce/kill/2026-12-05T10-54-03-025Z/run.json`；修复前 run `2026-12-05T09-14-35-857Z` 保留为历史。装置与命令：`.work/m8-b1-bce/kill/RESULT.md`。

> F1 修复把初始化触发点移到首个 `agent/inbox/claimed` 后，CR-01～07 窗口已全部重映射并重跑；下表 verdict 以修复后 run 为准（7/7 PASS）。

| Window | CR | Kill 边界 | Verdict | Evidence class | 关键事实 |
| --- | --- | --- | --- | --- | --- |
| W1 | CR-01 | intent commit 后、native selection 前 | **PASS** | REAL_SIGKILL | pre-kill：intent=1、completed=0、0 override、0 native selection；resume：completed=1、sidekick 取持久化 intent（mock-sidekick-original/low）而非 changed default、lead=intent candidate、native selection=1、pending 清除、无重放请求 |
| W2 | CR-02 | native selection 已持久化、completion 前 | **PASS** | REAL_SIGKILL | pre-kill：1 native selection、0 override；resume：completed=1、selection 不重放（count 仍 1）、lead provenance `pre-existing-native-selection`、sidekick 取 intent |
| W3a | CR-03(a) | completion transaction 内故障（rollback） | **PASS** | FAULT_INJECTION / REUSED_EVIDENCE | 复用 Closeout 事务失败反例；明确**非 SIGKILL** |
| W3b | CR-03(b) | completion commit 后、bindAgent 返回/投影前 | **PASS** | REAL_SIGKILL | pre-kill：5 audit（1 intent + 1 completed）+2 route rows；resume：completed 恰一次、route rows 2、projection 重新发布、下一请求原 Lead |
| W4 | CR-04 | 同 W3b，连续两次独立 resume | **PASS** | REAL_SIGKILL | intent/completed 恒为 1/1、route.session-configured=2、override 不变、native selection 不重放、初始化 audit 总数不增长 |
| W5 | CR-05/06/07 | 首个真实 user request 完成后 | **PASS** | REAL_SIGKILL | history 不变（2 user（真实问题 + native context reminder）/1 assistant/1 turn）、sidekick freeze 保持（mock-sidekick-original/low）、changed defaults 不生效、无 spontaneous replay、下一请求携带首轮 Q+A |
| W6 | Sidekick freeze | Sidekick activation delivered 后 | **PASS** | REAL_SIGKILL | activation=1、route snapshot/state 保持、sidekick override 冻结、handoff 不变、sidekick JSONL 完整、无重放 |

清理：6 个被 SIGKILL 的 child 全部死亡（`aliveAfterRun:false`），`exit.signal=SIGKILL`；`ps` 被沙箱拒绝，使用 `pgrep` 回退扫描 = CLEAN（并如实记录 `ps` = UNVERIFIABLE）。

限制：仅 scripted MockAdapter（零真实付费请求）；macOS 单机 + native harness 组合（非 packed Host、非跨平台）；W1 需要在边界处先有一个真实 `user/message` 使 native JSONL 可恢复（已记录在 marker，恢复不重放该输入）；确定性边界通过注入中止剩余 bind 路径实现，被 kill 的持久化状态恰为目标边界，其后为真实 SIGKILL。未发现产品缺陷。

**CR-01～06 = 全部有真实证据；其中 CR-03(a) 明确为 fault-injection 而非 SIGKILL。**

## 4. FR-B3 — Native Control Placement & Steering（功能 PASS；布局 = DEFERRED / NOT CONFORMANT）

**维护者 Decision DEC-B1-01（2026-12-05）**：维护者**不接受** Global Stop 与 Native Send 非严格相邻作为最终产品设计；当前实现仅作为 M8-B1 阶段性生产候选保留，**不是**产品合同修改或永久豁免，也**不得**归类为 Unavoidable Upstream Limitation。正式目标布局 = `[Pause / Resume] [Global Stop] [Native Send]`（Global Stop 与 Native Send 严格相邻）。独立 Finding = **M8B1-D-F01**（[m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md)），必须在 **M8-B3** 通过合法原生接缝完成整改并重新执行真实 Chromium/可信操作/视觉验证。未关闭前 Native Control Placement = **DEFERRED / NOT CONFORMANT**、Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**；UI-C04 / UI-04 / UI-05 / UI-24 原有布局要求不降低、不修改。

### 4.1 当前实际布局（阶段性候选；保留真实证据）

最终 packed Host + Chromium run `2026-12-05T11-31-31-766Z` 的真实 DOM rect：Pause `(941,933,36,28)`、Global Stop `(981,933,36,28)`、Native Send `(1202,928,34,34)`；**Stop→Send 水平间距 = 185 px**，`overlap=false`；中间为原生 Model/Effort seat（rc.5 公开接缝）。截图：`fr-placement-boot.png`。历史对照 run `2026-12-05T09-42-42-555Z` 的 rect 表保留。

| 元素 | 选择器 | rect (x,y,w,h) | aria-label |
| --- | --- | --- | --- |
| Fusion 控件组 | `[data-fusion-controls]` | (941,933,76,28) | — |
| Pause | `[data-fusion-action=pause]` | (941,933,36,28) | 暂停 |
| Global Stop | `[data-fusion-action=stop]` | (981,933,36,28) | 停止 |
| Native Send | `button[aria-label="发送消息"]` | (1202,928,34,34) | 发送消息 |

- **不重叠（overlap=false）**；Global Stop 在 Native Send 左侧，水平间距 185 px。
- 两者之间是原生 Model/Effort seat（`[data-fusion-controls]` 位于 `conversation.input.right`，原生 Model seat 与 Stop/Send 在其后）。
- **维护者裁定（DEC-B1-01）**：该非严格相邻布局**不被接受为最终产品设计**，也**不得**归类为 Unavoidable Upstream Limitation；当前实现仅作为 M8-B1 阶段性候选保留。整改义务由 **M8B1-D-F01** 承担并在 **M8-B3 强制关闭**；UI-C04 / UI-04 / UI-05 / UI-24 未修改、不降低。未关闭前 Native Control Placement = **DEFERRED / NOT CONFORMANT**、Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**。
- 未 Fork Composer、未 CSS 隐藏、未 DOM 注入；当前功能验证（Pause/Resume/Stop/Send/Steering）继续有效。

### 4.2 独立可达与真实操作

- Native Send：空 draft 时 `disabled=true`；输入后 `disabled=false`；**Enter 提交真实请求**（capture request 计数增加）；Global Stop 存在时 Send 仍独立可见、不重叠、可聚焦。
- Pause/Resume：trusted CDP click → Resume 出现 → 再点击 → Pause 回归；两次点击均产生真实 Host 命令与 projection 变化。
- Global Stop：点击后 stop 控件消失、domain 停止；切回第一个 Fusion domain 仍健康（stop 控件存在）。
- Native Editor/Draft/Keyboard/SubmitMachine：`[data-composer-input]` 为 contenteditable textbox；空 draft 禁用 Send；输入启用；Enter 提交；Shift+Enter 插入换行且**不产生请求**；附件控件在本组合中未渲染（observation 为空列表，记为 **NOT APPLICABLE / 不宣称存在**）。
- Steering 真实运行（M6 证据 tier，真实 Host + Chromium + packed install；F1-Closure 修复后**实际重跑**）：
  - `pnpm e2e:m6:steer` = **38 checks / 0 failures**（`evidence/m6/e2e-web-steer`）；
  - `pnpm e2e:m6:stop-active` = **40 checks / 0 failures**（`evidence/m6/e2e-web-stop-active`）；
  - `pnpm e2e:m6:pause` = **43 checks / 0 failures**（`evidence/m6/e2e-web-pause`）。
- M8A-V10-F1：trusted click 链（UI → Host 命令 → projection → 真实下一请求）由最终 packed Host + Chromium run `2026-12-05T11-31-31-766Z` 的 Pause/Resume trusted click + 下一真实请求证据，以及 F1-Closure 修复后重跑的 M6 pause（43/43）active-generation 收敛证据组成。**结论 = CLOSED（非产品缺陷，装置覆盖缺口）**。

## 5. FR-B4 — Native UI & Compatibility

### 5.1 原生 `/model` popup（run `2026-12-05T09-42-42-555Z`）

| 步骤 | 证据 |
| --- | --- |
| 打开 | focus composer → 输入 `/model` → Enter；popup card `aria-label="/model 选项"`，搜索框 focused，rows = Mock Lead（selected）/ Mock Sidekick |
| 搜索 | 输入 `sidekick` → 行过滤为 `["Mock Sidekick"]` |
| Escape 取消 | listbox 关闭、composer 重新聚焦、当前选择仍 Mock Lead |
| 键盘 | ArrowDown/ArrowUp/ArrowDown + Enter → 选中 Mock Sidekick；trigger `选择模型，当前 Mock Sidekick，推理等级 Medium` |
| 实际请求 | 下一真实请求 capture：`{provider:'mock', model:'mock-sidekick', sessionId:<Fusion Lead>}` |
| 恢复 | 再开 popup 搜索 `lead` + Enter → 恢复 Mock Lead；下一请求 model = mock-lead |

> F1-Closure 修复后，同一 `/model` popup 全链路（打开/搜索/Escape/键盘选择/真实请求 `mock-sidekick`/恢复 `mock-lead`）在最终 packed Host + Chromium 的 fusion-default run `2026-12-05T11-31-31-766Z` 与 standard-default run `2026-12-05T11-18-03-502Z` 中重新执行并全部 PASS。

### 5.2 主题

- CDP `Emulation.setEmulatedMedia` 可使 `matchMedia('(prefers-color-scheme: dark)')` 变为 true，但本组合中运行中的主题投影**未随 media 事件翻转**（记录为观察/限制，不据此宣称）。
- 可靠路径（已实测）：`primary+alt+Comma` 打开原生设置 → Appearance 行按钮（浅色/深色/跟随系统，`aria-pressed`）→ 深色：`body[data-ds-dark-theme]=true`、`colorScheme=dark`、背景 `rgb(21,21,23)`；浅色恢复：`rgb(255,255,255)`。截图 `fr-theme-dark.png` / `fr-theme-light.png`。

### 5.3 Locale

- 设置弹层 Language 行（`button[aria-haspopup=menu]`，标签 中文/English）→ English：真实 UI 完整翻转为英文（侧栏 `New Session` / `Plugins` / `More`、Composer `Message or run a task`，截图 `fr-locale-en.png` 可直接证明）；切回 中文：UI 与 `html lang='zh-CN'` 恢复，`fr.locale.switch-back-to-chinese` = **PASS**。
- **限制（装置断言）**：`fr.locale.switch-to-english` 的自动断言读取 `html lang` / 按钮 aria-label，在本组合中英文 UI 已生效但该属性滞后，导致检查为 false；这不是产品失败，已在报告中按装置限制记录，不伪造 PASS。

### 5.4 Agent Team 与 TeamBoard

- 原生 switch 行（`button[role=switch] aria-checked`，`启用智能体团队协作`）出现在普通与 Fusion 菜单。
- 启用：点击 → 重开菜单 `aria-checked='true'`（非乐观更新）；Fusion Sidekick 三行不受影响（3 行且值不变）。
- 停用确认：再次点击（Session 已有 lastUsed）→ 原生 `[role=dialog][aria-modal=true]` 标题 `确认停用智能体团队协作？`，按钮 `关闭/取消/确认停用`；取消保持 enabled；确认后重开菜单 `aria-checked='false'`。截图 `fr-agent-team-enabled.png` / `fr-agent-team-confirm.png`。
- TeamBoard：按源码应在 enable + 非删除任务 >0 时出现在根 Session 子智能体面板。本轮在最终两套真实 run 中均尝试通过 scripted provider 注入 team task 并检查 `[data-subagent-panel]`、`[data-team-panel]`；scripted provider 在 Fusion 组合下未 materialise durable team task（capture 显示 `scripted: no remaining steps`），因此 TeamBoard 真实交互 = **NOT RUN**（如实记录，未伪造任务/看板）。Agent Team switch 的启用/停用确认/取消/确认四步在最终 fusion run 全部 PASS。

### 5.5 F1-Closure 有限安全回归（修复完成）

**原始失败证据（保留，不删除）**：`evidence/m8-b1-bce/fr-f1/standard-hero-fusion-blocked/`（run `2026-12-05T09-36-31-561Z`）与 `evidence/m8-b1-bce/fr-f1/fusion-default-hero-standard-stale-domain/`（run `2026-12-05T09-10-14-802Z`）继续作为修复前事实。

| 方向 | 场景 | 修复后结果 | 证据 |
| --- | --- | --- | --- |
| A | 部署默认 **非 Fusion** + Hero 选择 Fusion → 首次发送 | **PASS**：首轮真实请求完成（不再停止），首次发送时 SQLite 产生恰好一个 Fusion domain（intent/completed + lead/sidekick route），durable header 保持 `agentPreset:"standard"`，`agent-preset/selected = fusion` 在选择后、发送前已持久化；随后 mode lock、Sidekick rows、/model、restart 均正常 | `evidence/m8-b1-bce/2026-12-05T11-18-03-502Z/`（standard-default matrix）+ 早期 probe `2026-12-05T10-53-57-727Z` 的 JSONL/SQLite（header standard + selection fusion + domain） |
| B | 部署默认 **Fusion** + Hero 选择普通 Mode → 首次发送 | **PASS**：新 Session 完成后无 Fusion domain、无 Fusion menu rows、无 model/selection 写入，system prompt 为普通标准组合；真实请求为 mock-lead | `evidence/m8-b1-bce/11-31-31-766Z/`（fusion-default matrix）+ probe `2026-12-05T10-55-17-877Z`（header fusion + selection standard，SQLite sessions/audit/routeOverrides 全空） |
| C | 首发送后 Mode 锁定 | **PASS**：`[data-fusion-hero-preset]` 可见计数 0、conversation 进入 active | 两个最终 matrix run 的 `fr.mode-locked-after-first-send` |
| D | Sidekick 与原生 addressed subagent 身份 | **PASS WITH EXPLICITLY ACCEPTED LIMITATION**：Fusion Lead 的 SDK/工具面只有 `run_code`（无 subagent/subagent_fork），Fusion Lead 无法创建原生 addressed subagent；Fusion Sidekick 由 Host 以 `provider:'spawn', label:'sidekick', agentPreset:'fusion-sidekick'` 创建（源码 + native Oracle）。原生 addressed subagent 只能在 standard/ptc Session 创建，本组合下 NOT REACHABLE | capture + `packages/host/src/service.ts` + native routing oracle |
| E | 历史 Session 恢复 | **PASS**：真实 Host restart 后同一 Fusion Session 重新打开，Sidekick 配置（model + Medium effort）与 native Lead selection 保持 | 最终 matrix run 的 `fr-restart` phase |
| F | 普通 Session 不产生 Fusion domain | **PASS**：standard Session（默认非 Fusion 部署）在 first send 后 SQLite 无 domain、菜单无 Fusion 行；Fusion-default 部署的 ordinary 选择同样无 domain/controls | 两个最终 matrix run 的 `fr.f1.ordinary-session-no-domain` / `fr.standard.no-fusion-controls` / `fr.standard.menu-zero-fusion-rows` |
| G | 首次请求路由（部署默认 vs Hero 最终选择） | **PASS**：Fusion 首轮请求使用 Fusion 初始化后的 deployment default（包含 adapter 默认 effort）；普通首轮使用原生 selection；native 断言见 `tests/native/m8-b1-f1-lifecycle.spec.ts` 与 `m8-b1-f1-claimed-guards.spec.ts` | 真实 packed capture + native oracle |
| H | 发送前原生 Lead 模型选择 | **PASS**：blank Session 发送前通过原生 /model 选择会保留为首个请求与 Sidekick 继承路由（native oracle F1-D） | `tests/native/m8-b1-f1-lifecycle.spec.ts` |
| I | 发送前 Hero 配置 / Sidekick 配置边界 | **明确合同（DEC-B1-02）**：blank Hero 阶段允许选择 Native Mode、配置 Native Lead Model/Effort；**不提前建立 Fusion Domain、不建立临时 Sidekick Session 配置权威**。Sidekick 首次配置依据已批准的 Deployment Default / Native Lead inheritance 合同在合法 Fusion 初始化（首个 `agent/inbox/claimed`）完成；当前 Session 的 Sidekick Model/Effort/Reset 在 Fusion 初始化完成后开放。发送前不存在 `/fusion route sidekick` 写入路径；已有 Session 的 Sidekick 配置冻结且 restart 保持 | [DEC-B1-02](./m8-b1-final-acceptance-decisions.md)；源码 + native guard oracles + restart evidence |

**最终接缝与根因（已由源码与真实 evidence 证明）**
- Hero 选择在客户端调用原生 `agentPresets.select`；registry 先 recompose、后 append durable `agent-preset/selected`，因此选择在首次发送前即已持久化。空白 Hero Session 的 native Agent 在用户选择前创建，`agent/created` 必然早于最终选择。
- `agent/pre-step` 晚于 `model.current()`/`tools.resolve`/`systemPrompt.assemble`，且 `agent/request` 拒绝路由变化；`session/event` 发布栈内禁止重入 append。唯一合法接缝是 `agent/inbox/claimed`（preStep 读取 selection 前的同步 emit，且不在 append 发布栈内）。
- 修复实现：blank root Fusion Lead 的初始化推迟到首个 claimed 输入并同步完成两阶段 durable init；`agent/created` 只恢复已有 pending input/intent 的 Session；pending intent 复用不重写；部署默认的 native 归一化使用启动预热缓存。详见 archived plan 的 F1-Closure 执行记录与 `.agent/note/m8-b1-native-integration.md` §5。

### 5.6 普通 Session / 安装前后 / 卸载 / 窄窗

- 普通 Session 原生菜单零 Fusion 行、真实请求 `mock-lead`；Fusion Lead 菜单 3 行 + 原生 Model/Effort 行 + Agent Team switch 行。
- 插件卸载后：Fusion 控件 = 0、原生菜单恢复（native rows + Agent Team switch），`/fusion` 不再可用。
- 窄窗口（760×900）：原生菜单与 Fusion 行正常渲染、可打开；截图 `fr-narrow.png`。
- 第三方 Slot 渲染兼容与功能兼容分开记录：Agent Team switch **渲染兼容**（真实交互验证）；team_task_* 功能准入/TeamBoard 以本轮 run 结果为准（若未达成记 NOT RUN）。**Fusion Lead 无法创建原生 addressed subagent = 功能不兼容的已知上游/preset 边界**，不是渲染问题。

## 6. F1-Closure 实现方案（已采纳，维护者原授权 A/B/C 决策点关闭）

**采纳方案**：把 blank root Fusion Lead 的绑定/初始化从 `agent/created` 推迟到首个 `agent/inbox/claimed`——该 seam 在首个业务请求的 step preparation 读取 modelSelection 之前同步触发、且不在 Session append 发布栈内，因此可以同步完成 `route.initialization-intent` → native `agent.model.select` → `route.initialization-completed`，并安装 fail-closed guard、记录 turn 所有权、发布 projection。`agent/created` 保留给 resume 且已有 pending input/intent 的 Session。

**未采纳方案与原因**
- `agent/pre-step` 绑定：waterfall 位于 `model.current()` / `tools.resolve` / `systemPrompt.assemble` 之后，`agent/request` 又拒绝路由变化，**不能**修正首个请求的路由；只能作为授权/守卫补充。
- `agent-preset/selected` 事件同步绑定：事件在 Session append 发布栈内，监听器不能 append（reentrancy）；且 Hero 多次切换时无法合法撤销已建 domain（会留下 stale domain），F1-B 仍失败。
- 产品限制方案（文档化"Fusion 必须在创建前选好"）：违反现行产品合同且用户可见行为不诚实，未采纳。

**约束保持**：未改上游、未 Monkey Patch、未 Fork Composer、未依赖 client payload 授予执行资格、未建第二 Lead 权威、未删除持久化历史、未强制部署默认 Fusion、未取消 Hero mode 合同；原生 native Session selection 仍是 Lead 唯一权威，Sidekick 路由在初始化时冻结，GD-B 零写入。UI-C04 未改；严格相邻布局偏差已由维护者 **DEC-B1-01** 裁决为**不接受作为最终设计**，记录为 **M8B1-D-F01 = DEFERRED / NOT CONFORMANT**，M8-B3 强制整改，不得归类为 Unavoidable Upstream Limitation。

## 7. Engineering & Coverage Gates（正式外部验证，2026-12-05T12-05-12Z）

| 项 | 结果 |
| --- | --- |
| `pnpm compat:check` / `lint` / `typecheck` / `build` / `test` / `pack:check` / `types:packed` / `smoke` / `smoke:packed` / `docs:check` | **全部 PASS** |
| `pnpm verify:all` | **PASS（exit 0）** |
| 正式 sealed coverage run | `298657a4-1ea8-41d7-a011-dfe8d0c9b69c`（`coverage/run-manifest.json`，sealed，full-suite，0 forwarded args，`--require-formal` 通过） |
| Test Execution Gate | **PASS** |
| Test Suite Completeness | **PASS** |
| Coverage Evidence Integrity | **PASS** |
| Formal Baseline Eligibility | **PASS** |
| 测试计数 | 94 files / 875 tests / **874 passed / 0 failed / 1 skipped**；T04c、T14、S32 均 passed |
| Incremental Changed-code（base `3e45f638…`） | **CLEAN / exit 0 / 100%×4**：statements 335/335、branches 250/250、functions 70/70、lines 251/251 |
| Cumulative B1 Changed-code（base `01ebeae7…`） | **CLEAN / exit 0 / 100%×4**：statements 502/502、branches 389/389、functions 89/89、lines 384/384 |
| Historical Regression（vs Accepted Baseline） | **FAIL**：`REGRESSION-FAIL` / exit 1 / regressions=3（`packages/host/src/service.ts` 三个分支对象；见 §2.1.1）；Accepted Baseline 未修改 |

### 7.1 说明

- 正式外部验证已由维护者在合法非嵌套环境执行；除 Historical Regression 外全部通过，证据归档见 §2.1 与 `evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/`。
- 本机嵌套沙箱的 T14/S32 失败仅作历史保留，不再是当前正式结果。
- 唯一阻断项是 3 个真实 object-regression；修复后必须重新执行完整正式外部验证（四门 + Changed-code + Historical Regression + 工程门禁），不得以单次补测或诊断 run 替代。
- 交接脚本缺陷 A/B 已记录；下一次复验前应修正脚本参数与打包工具，但不得修改门禁、测试或基线。

## 11. 最终数据（F1-Closure，2026-12-05）

### 11.1 最终 packed Host + Chromium 矩阵

| 场景 | Run / 证据 | 结果 |
| --- | --- | --- |
| standard-default（部署默认 Standard；Hero 选 Fusion / ordinary 对照 / 第二 Fusion domain / restart / remove / narrow / GD-B） | `evidence/m8-b1-bce/2026-12-05T11-18-03-502Z/` | **98 checks / 4 failures**：其中 `fr.agent-team.teamboard-path` = **NOT RUN**（scripted provider 未 materialise durable team task，未伪造）；`fr.agent-team.disable-confirmation` 与 `fr.locale.switch-to-english` 为**装置断言在修复前执行**（driver 已修复，其产品行为由 fusion-default run 的 PASS + `fr-locale-en.png` 英文 UI 截图证实）；`driver.fr.exit` = 上述失败级联。其余 94 checks 全 PASS，含 F1-A 首轮完成、domain=intent/completed、ordinary 零 Fusion 行、mode lock、/model、主题、placement、restart、remove、窄窗、GD-B 零写入、browser/host CleanupOutcome VERIFIED_CLEAN |
| fusion-default（部署默认 Fusion；boot Fusion Lead / F1-B 普通 Mode / 矩阵 / restart / remove） | `evidence/m8-b1-bce/2026-12-05T11-31-31-766Z/` | **93 checks / 3 failures（teamboard NOT RUN、locale 断言 null、driver exit 级联；其余全部 PASS）**：`fr.agent-team.teamboard-path` = **NOT RUN**（同上，不伪造）；其余全部 PASS，含 F1-B 无 domain/controls、boot Fusion first-send 绑定、disable confirmation、locale 英文↔中文（切回 PASS）、/model 全链路、主题、placement、restart、remove、窄窗、GD-B |

- 所有真实请求均为 scripted provider（0 真实付费请求）；CleanupOutcome = VERIFIED_CLEAN；截图与 capture 在对应 evidence 目录。
- 修复前后 F1 证据对照：修复前 run `2026-12-05T09-36-31-561Z`（F1-A 失败）、`2026-12-05T09-10-14-802Z`（F1-B stale domain）保留；修复后 SQLite/JSONL/capture 见上述最终 run 与 probe `2026-12-05T10-53-57-727Z` / `2026-12-05T10-55-17-877Z`。

### 11.2 SIGKILL / 初始化恢复（修复后重跑）

- 权威 run：`evidence/m8-b1-bce/kill/2026-12-05T10-54-03-025Z/run.json` — **7/7 PASS**（W1 intent→selection、W2 selection→completion、W3a FAULT_INJECTION / W3b completion→projection、W4 rebind 不重复初始化、W5 首个完成请求后、W6 Sidekick activation frozen）。
- 每 window 含 child marker、pre-kill durable snapshot、真实 SIGKILL exit 证据、独立 inspect/resume（changed deployment defaults）、pre/post-resume DB 与 JSONL；清理的 killed pid 全部已死，无残留。
- 已有历史请求 / Sidekick freeze 在 restart 后保持（matrix restart phase + kill W5/W6）。

### 11.3 最终候选身份（CRG 整改后）

| 项 | 值 |
| --- | --- |
| HEAD | `3e45f6385a08173b3adbbd17ec9731be6c3946c0` |
| Product Source Fingerprint | `8a276140a38c93218fa606654a7c6f680e0b3f5f5d1eab0034c173d6c5596440` |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260` |
| Coverage Source Fingerprint | `f8826fef5c881c1d500b514c17d30f8a65c04352c924eff7183141e9aaefe458` |
| Test Harness Fingerprint | `a127d66c78759e73f7fe5e5676e4ac39f596beaf7458c318cb8df992a6e5a334`（CRG 新增 4 项测试） |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile | `2724a91c1e2d4e6d0311bd19e83d6ae902d68e42e6f2f9cf78ac80240aafcfd5` |
| 最终 packed artifact SHA-256 | `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members，`packages/bundle` 真实 `pnpm pack`） |
| 最终正式 Sealed coverage run | `91427446-4e0e-40a4-a92d-dd0259a6fdb7`（四门 PASS；Historical Regression PASS / 0/0/0） |
| 最终正式测试计数 | 94 files / 879 tests / **878 passed / 0 failed / 1 skipped**；T04c、T14、S32 均 passed |
| 历史失败 sealed run（保留） | `298657a4-1ea8-41d7-a011-dfe8d0c9b69c`（四门 PASS；Historical Regression FAIL / regressions=3；不覆盖、不重新挂接） |
| 本机历史诊断 sealed run | `e51b3fe5-c6a0-4c4b-93b0-258710fb3b2d`（嵌套沙箱，Test Gate FAIL；不作为正式证据） |
| 历史证据（不用于当前候选） | artifact `7525477d…`、sealed run `7f03a629-…`、旧 FR/UI run 全部保留为历史 |

### 11.4 最终状态

```text
FR-B1 = PASS（CRG-01～07 最终正式 run `91427446…`：四门 PASS、Historical Regression PASS / 0/0/0、Changed-code 100%×4、工程门禁 PASS）
FR-B2 = PASS（修复后 7/7）
FR-B3 功能 = PASS（Pause/Resume/Stop/Send/Steering）；Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 必须关闭）
FR-B4 = PASS WITH EXPLICITLY ACCEPTED LIMITATION（TeamBoard NOT RUN；addressed subagent 在 Fusion 下不可达）
Native Control Placement = DEFERRED / NOT CONFORMANT
Final M8-B UI Acceptance = BLOCKED（M8B1-D-F01）
G8-03 = NOT PASSED
F1-A = PASS；F1-B = PASS；F1 lifecycle seam = agent/inbox/claimed
M8-B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
Commit / Push = completed per maintainer authorization
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
M8-B2 = NOT AUTHORIZED
```

## 12. 历史 FR 轮数据（修复前，保留为历史）

### 12.1 历史 Fusion 默认场景真实 UI run（修复前）

- Run：`2026-12-05T10-00-52-501Z`（`evidence/m8-b1-bce/2026-12-05T10-00-52-501Z/`）
- 结果：**92 checks / 7 failures**，其中：
  - `fr.agent-team.teamboard-path` = **NOT RUN**（如实标记，未伪造任务/看板）；
  - `fr.matrix.localeMatrix` = 装置 ReferenceError（切回中文步骤未执行，**装置 bug，非产品失败**；zh→en 切换已 PASS）；
  - `fr.standard.no-fusion-controls`、`fr.standard.menu-zero-fusion-rows`、`fr.f1.ordinary-session-no-domain`、`fr.f1.fusion-default-boot-domain` = **F1-B 预期失败证据**（默认 Fusion + Hero 选普通 Mode 后 standard Session 仍残留 Fusion domain/行）；
  - `driver.fr.exit` = 上述失败导致的非零退出。
- 已 PASS 的关键真实交互（同 run）：Fusion boot 绑定、Sidekick 3 行、编辑器/键盘、placement、/model popup 全链路（含真实请求 mock-sidekick 与恢复）、主题深浅、Agent Team 启用/停用确认/取消保持、历史 restart、live remove、窄窗、CleanupOutcome = VERIFIED_CLEAN。
- 截图：`fr-sidekick-menu-boot.png`、`fr-placement-boot.png`、`fr-paused-boot.png`、`fr-resumed-boot.png`、`fr-model-popup.png`、`fr-theme-dark.png`、`fr-theme-light.png`、`fr-locale-en.png`、`fr-agent-team-confirmed.png`、`fr-narrow.png`、`fr-after-remove.png` 等。

### 12.2 历史正式覆盖诊断（修复前）

- sealed run：`7f03a629-f529-47de-91f3-f1e7255ccfc9`
- Test Execution Gate = **FAIL**（91 files / 859 tests：**856 passed / 2 failed / 1 skipped**；本轮失败 = T14、S32；T04c 为环境相关间歇失败，其他复跑出现 3 failed，均未修改测试）
- Test Suite Completeness = **PASS**；Coverage Evidence Integrity = **PASS**；Formal Baseline Eligibility = **FAIL（test-gate-failed）**
- Incremental（base `3e45f638…`）诊断：statements **217/217**、branches **157/157**、functions **59/59**、lines **160/160**（DIAGNOSTIC，exit 3）
- Cumulative（base `01ebeae7…`）诊断：statements **384/384**、branches **296/296**、functions **78/78**、lines **293/293**（DIAGNOSTIC，exit 3）
- Historical Regression = **BLOCKED**（同一 Test Execution Gate；Accepted Baseline 未修改）
- 说明：本轮测试文件仅 `tests/native/support/fusion-harness.ts` 增加显式 `workspaceRoot` 选项（跨进程 SIGKILL 实验所需，非产品代码）；产品源码自上一轮终验后未变化，packed artifact SHA-256 仍为 `7525477dc76e86537dbfd291cf96589f9cd92facef90a37974f2c07554ceac17`。

### 12.3 历史最终状态（修复前）

```text
FR-B1 = BLOCKED BY ENVIRONMENT
FR-B2 = PASS（7/7）
FR-B3 = PASS WITH EXPLICITLY ACCEPTED LIMITATION（历史状态；后续 DEC-B1-01 已裁决：Native Control Placement = DEFERRED / NOT CONFORMANT，M8B1-D-F01，M8-B3 强制整改）
FR-B4 = PASS WITH EXPLICITLY ACCEPTED LIMITATION，但 F1-A/F1-B = FAIL / BLOCKED BY ARCHITECTURE
M8-B1 = PENDING FINAL CLOSURE（不得宣布 READY FOR MAINTAINER REVIEW 的签收结论）
Commit Readiness = READY WITH CONDITIONS（产品候选未变；formal 覆盖门禁与 F1 待关闭）
Maintainer Acceptance = PENDING
M8-B2 = NOT AUTHORIZED
```


## 13. 维护者最终裁决 DEC-B1-01～03（2026-12-05）

维护者对 M8-B1-B/C/D/E、FR 最终验证及 F1-Closure 生产实现给出**原则接受**，并对以下三项合同调整正式裁决；正式 COMPLETED / ACCEPTED WITH EXPLICITLY APPROVED LIMITATIONS 记录**只有在 §2 全部正式外部硬门禁 PASS 后**才写入。

| 决策 | 内容 | 记录位置 |
| --- | --- | --- |
| **DEC-B1-01** | Native Control Placement 非严格相邻**不被接受为最终设计**；当前实现仅作阶段性候选；独立 Finding **M8B1-D-F01 = DEFERRED / NOT CONFORMANT**，M8-B3 必须通过合法原生接缝整改；不得归类为 Unavoidable Upstream Limitation；未关闭前 Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED** | [M8B1-D-F01](./m8b1-d-f01-native-control-placement.md)、[决策记录](./m8-b1-final-acceptance-decisions.md)、archived plan、[UI 需求](../requirements/m8-native-ui-conformance.md) |
| **DEC-B1-02** | 接受首个合法 `agent/inbox/claimed` 作为 Fusion durable initialization 边界；blank Hero 允许 Native Mode / Native Lead Model·Effort 配置，**不提前建立 Fusion Domain、不建立临时 Sidekick Session 配置权威**；Sidekick 首次配置依据 Deployment Default / Native Lead inheritance 在合法初始化后完成，当前 Session 的 Sidekick Model/Effort/Reset 在初始化完成后开放；此前"发送前 Sidekick 配置"要求按此合同解释，不再标为无依据 NOT APPLICABLE | [决策记录](./m8-b1-final-acceptance-decisions.md)、[UI 需求](../requirements/m8-native-ui-conformance.md)、active plan |
| **DEC-B1-03** | 接受当前 Agent Team 菜单贡献、启用、停用确认、取消及普通 Session 兼容证据；**TeamBoard 专项仍为 NOT RUN**，明确纳入 **M8-B3 真实第三方工作台兼容回归**，不宣称通过、不取消最终验收义务 | [决策记录](./m8-b1-final-acceptance-decisions.md)、[UI 需求](../requirements/m8-native-ui-conformance.md)、active plan |

## 14. 有限最终核查结果与 Lockfile Identity

### 14.1 有限最终核查（2026-12-05）

| 核查项 | 结果 |
| --- | --- |
| F1-A / F1-B 真实双向矩阵 | PASS（standard-default run `11-18-03-502Z`、fusion-default run `11-31-31-766Z`；详见 §5.5） |
| `agent/inbox/claimed` 与首次 request configuration resolution 顺序 | PASS：源码证明 claimed 在 preStep 读取 `model.current()` 之前同步触发；native oracle 证明在该 seam 的 `agent.model.select` 改变首个真实请求的 model；见 `tests/native/m8-b1-f1-lifecycle.spec.ts` 与 `.agent/note/m8-b1-native-integration.md` §5（原始 recon 记录保存在 gitignored 本机 `.work/recon/f1-lifecycle.md`，不作为提交链接） |
| 普通 Session 零 Fusion Domain 副作用 | PASS（真实 matrix `fr.f1.ordinary-session-no-domain` / `fr.standard.no-fusion-controls` / `menu-zero-fusion-rows` + native oracles） |
| Hero 用户选择优先 | PASS：发送前 native model selection 保留为首个请求；Hero 最终 preset 决定是否创建 Fusion domain（F1-A/B） |
| 启动预热缓存对部署默认值更新 / native catalog 变化的实际行为 | 已核实（native probe）：live volatile deployment default 的 provider/model 在 claimed 边界**立即生效**；配置变化后的**第一个**新 Session 使用 raw configured route（effort 可能为 null，由 adapter 默认在请求时生效），异步刷新后**后续**新 Session 使用归一化缓存（effort medium）；**纯 native catalog 默认 effort 变化（配置不变）不会自动使新 Session 感知**，需缓存刷新（服务重启 / 配置变化）后才更新。记录为已知实现行为/限制，不影响当前合同断言；不扩大本轮实现范围 |
| Durable initialization 幂等 | PASS（kill-lab W4/W5/W6、native oracles、B1-A closeout 重映射） |
| F1 修复后真实 SIGKILL 7/7 | PASS：`evidence/m8-b1-bce/kill/2026-12-05T10-54-03-025Z/run.json` |
| Native Send / Steering | PASS：M6 pause 43/43、steer 38/38、stop-active 40/40（修复后实际重跑） |
| M8A-V10-F1 真实关闭证据 | CLOSED：真实 packed Host + Chromium 的 Pause/Resume trusted click 链 + 下一真实请求 + M6 pause active-generation 收敛；证据 run `11-31-31-766Z` placement checks、`evidence/m6/e2e-web-pause` |
| 最终 packed artifact identity | `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members）；**不使用**旧 `7525477d…` 作为当前候选证据 |

### 14.2 Lockfile Identity 核查

| 项 | 值 / 事实 |
| --- | --- |
| 此前正式基线 Reported Lockfile Fingerprint | `162afdf1…`（对应 base `3e45f638…` 的 `pnpm-lock.yaml`） |
| 当前候选 Lockfile Fingerprint | `2724a91c…`（当前 worktree `pnpm-lock.yaml` SHA-256） |
| 核查方法 | `git show HEAD:pnpm-lock.yaml` 与当前文件分别计算 SHA-256；`git diff HEAD -- packages/*/package.json pnpm-lock.yaml`；`pnpm-lock.yaml` 唯一变化是 `packages/client` importer 增加一个依赖条目；安装树 DSH 版本 = `0.2.2-rc.5` |
| 变化原因 | B1-C 需要通过**公开原生 Slot 类型**（`conversation.input.model.options`）实现 Sidekick 行，为此在 `packages/client/package.json` 的 **devDependencies** 增加 `@deepseek-ai/dsh-client-ui-model-selection: 0.2.2-rc.5`（仅 `import type {}` 使用；不进入运行时 bundle、不是产物依赖）。lockfile 相应增加 3 行 importer 记录，无其他依赖版本/解析变化 |
| 结论 | 变化为**必要、受控、type-only** 的测试/编译依赖；DSH 精确版本与 peer 合同未变，无未授权或无关依赖变化；fingerprint 变化由 lockfile 内容真实变化导致，未手工修改或回滚 lockfile 制造一致性 |

### 14.3 FR-B1 正式外部验证状态（2026-12-05T12-05-12Z）

**FAIL — 唯一阻断项 = Historical Regression。** 正式非嵌套环境执行结果：run `298657a4-1ea8-41d7-a011-dfe8d0c9b69c` sealed，四门（Test Execution / Suite Completeness / Evidence Integrity / Formal Baseline Eligibility）全部 PASS；测试 875 / 874 passed / 0 failed / 1 skipped（T04c、T14、S32 均 passed）；Incremental 与 Cumulative Changed-code 均 CLEAN / exit 0 / 100%×4；compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify:all 全部 PASS；但 `coverage:check --json` 返回 `REGRESSION-FAIL` / exit 1 / **regressions=3**（三个 `packages/host/src/service.ts` 分支对象，见 §2.1.1）。按维护者 §4/§5 指示：**停止签收与提交**；未修改产品源码/测试/Accepted Baseline/历史 Candidate/Bootstrap Exception/Scope Manifest/交接脚本；Accepted Baseline SHA-256 仍为 `38f2d170…`。

### 14.4 外部验证发现与后续整改要求

1. **Historical Regression（阻断）**：三个真实 object-regression，均属 changed code 从“已覆盖”变为“未覆盖”。候选整改需为下列真实行为补充测试（不改变产品合同）：
   - `/fusion status` 在服务无失败诊断时执行一次（覆盖 `failures.length === 0 ? ''` 的 `''` 分支）；
   - 在 live Lead 具有显式 `reasoningEffort` 时执行 Sidekick reset / 继承解析（覆盖 `liveAgentRoute` 的 `reasoningEffort` 对象分支）；
   - 通过异步 `agent/created` 路径创建 Fusion Session 且 `config.routing.sidekick` 已配置（覆盖 `resolveNewSessionRouting` 的 `routing.sidekick` 对象分支）。
   修复后必须重新执行**完整**正式外部验证（四门 + Changed-code + Historical Regression + 工程门禁），不得只补跑 Historical 或使用诊断 run。
2. **交接脚本缺陷 A**：`pnpm coverage:check -- --json` 被 pnpm 11.25.0 原样转发，exit 2；补验用 `pnpm coverage:check --json`（exit 1 / REGRESSION-FAIL）。下次复验前应修正脚本参数。
3. **交接脚本缺陷 B**：脚本最终 artifact 使用 `npm pack`（`fbff3701…`，490,023 B），与期望 `pnpm pack`（`1696e79f…`，492,310 B / 116）不同；候选 artifact 身份以 `pnpm pack` 为准，下次复验前应修正脚本打包命令。
4. 外部证据归档：`evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/`（summary、environment、identity、四门日志、diff JSON、两份 tarball、EXTERNAL_VALIDATION_FINDINGS.md）；Accepted Baseline 未变。

## 13. Final Maintainer Acceptance（2026-12-05）

维护者已正式完成 M8-B1 阶段性签收。最终状态：

```text
M8-A                            = CLOSED
M8-B1-PRE                       = COMPLETED
Architecture                    = ADR-0037 / MAPPING A

B1-A                            = COMPLETED
B1-A-Closeout                   = COMPLETED
B1-B                            = COMPLETED
B1-C                            = COMPLETED
B1-D                            = COMPLETED WITH DEFERRED REMEDIATION
B1-E                            = COMPLETED WITH RECORDED LIMITATIONS

F1-A                            = PASS
F1-B                            = PASS
Durable Initialization          = VERIFIED
Abrupt Process Recovery          = PASS
Native Lead Authority            = PRESERVED
Sidekick Authority               = PRESERVED
GD-B                             = PASS

Native Composer                  = PRESERVED
Native Model Selector            = PRESERVED
Sidekick Slot Composition        = PASS
Native Send / Steering           = PASS
M8A-V10-F1                       = CLOSED

Native Control Placement         = DEFERRED / NOT CONFORMANT
M8B1-D-F01                       = OPEN / MANDATORY M8-B3 REMEDIATION

FR-B1                            = PASS
Incremental Changed-code         = PASS / EXACT 100% ×4
Cumulative B1 Coverage           = PASS / EXACT 100% ×4
Historical Regression            = PASS
Engineering Verification         = PASS

Schema                           = v12 / PRESERVED
Projection Wire                  = v2 / PRESERVED
Handoff Contract                 = v1 / PRESERVED
DSH                              = 0.2.2-rc.5

M8-B1                            = COMPLETED
Maintainer Acceptance            = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
Commit / Push                    = completed per maintainer authorization

M8-B2 Technical Readiness        = PASS WITH CONDITIONS
M8-B2 Authorization              = NOT AUTHORIZED

M8-B2/B3                         = NOT STARTED
M8-C～G                          = NOT STARTED
M9                               = NOT AUTHORIZED

Final M8-B UI Acceptance          = BLOCKED
G8                               = NOT RUN
G8-03                            = NOT PASSED
Project Version                  = v0.0.0
```

**强制 M8-B3 义务**（不得遗漏、不得标记 CLOSED）：

1. `M8B1-D-F01` Native Control Placement Remediation：参考精确 DSH `0.2.2-rc.5` 原生 Subagent 控制实现（组件、Slot、Factory、控制权威、布局组合），通过合法原生接缝达至 `[Pause / Resume] [Global Stop] [Native Send]` 严格相邻；禁止 Composer Fork、上游修改、Monkey Patch、DOM/CSS 绕过；整改后执行真实 Chromium/运行状态/可信操作/视觉验证。
2. 原生 Subagent 控制实现专项参考及真实验证。
3. 已批准延期的 TeamBoard 验收（Agent Team 真实团队任务/看板路径）；当前仍为 **NOT RUN**，不得宣称通过。
4. 上述义务必须在 **M8-B 最终 UI 验收之前**关闭；未关闭前 Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。
