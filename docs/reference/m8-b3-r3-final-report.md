# M8-B3-R3 Final Evidence Report

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **FINAL EVIDENCE REPORT / BLOCKED-PARTIAL**；不是维护者签收或最终验收 |
| 日期 | 2026-12-07 |
| 当前总体判定 | **BLOCKED / PARTIAL**：FIFO 与 queue claim 安全阻塞未解除；Historical 11 项仍为 DIAGNOSTIC-ONLY；最终候选尚未完成统一验证 |
| 决策权威 | [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-10～12 |
| 架构决策 | [R3 final architecture decision](./m8-b3-r3-final-architecture-decision.md) |
| 唯一计划 | [M8-B3 active plan §R3](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r3-entry-preservation有限架构裁决与实施总账2026-12-07) |
| 本报告范围 | 汇总当前可核对的实现、历史证据与未关闭门禁；不覆盖 R2 历史，不授权实施范围之外的决策 |

本报告把 **VERIFIED**（有当前可核对证据）、**PARTIAL**（实现或局部证据存在）与 **BLOCKED**（安全或治理条件未满足）分开记录。局部测试、历史 packed lane、源码存在或决策批准均不等于最终产品 PASS。**Final M8-B UI Acceptance 未通过，G8-03 未通过；当前不能报告 PASS / READY / 可签收。**

## 1. 已批准的有限架构

### 1.1 Native Stop Primary 已否决

绑定实际安装的 DSH `0.2.2-rc.5`，不是把 release commit `9bf478ed…` 与 lightweight tag commit `9c2670d3…` 当作同一身份。有限源码门禁已记录于决策包 §3：

- `/api` 只有一个 Gateway-owned interceptor，第二个 interceptor 会被拒绝；`connection/request` 认证发生在请求体传输和 Gateway 参数/资源授权之前，不能成为可组合的 pre-body middleware。
- owner Peer 没有可区分用户/请求的 principal；公开 `RemoteInvocation` 类型不等于公开可构造的 `GatewayInvocation` 实例。
- native Lead/child cancel 只携带 Session id；Native Cancel 保持单 Agent 当前执行取消语义，不冒充 Global Stop。

```text
Native Stop Primary            = REJECTED / CAPABILITY LIMITED
Control Architecture           = FALLBACK_EXPLICIT_FUSION_STOP
Native Activity Sentinel       = NOT SHIPPED
Statistics Architecture        = FALLBACK_C
Native Resize                  = ACCEPTED TRANSIENT ROOT-WIDTH CONTRACT
```

因此 Native Stop Primary 不是待补实现的 open work；重新开放它需要新的架构授权，不能以私有反射、Monkey Patch、上游修改或身份猜测绕过。

### 1.2 Stop fallback 的实际实现

- 原生 Composer、Send、Steering、权限、模型与输入运行时不接管；常规 Pause/Resume 用户控件不作为最终产品控件，内部控制命令与 durable 状态仍保留为兼容/安全机制。
- 唯一 Fusion Global Stop 在合法 `conversation.input.dock` Fusion Status 区域，使用 Host `legalActions`、同步凭证、连接 readiness、离线/归档拒绝和明确 Tooltip。实现见 [`packages/client/src/control.tsx`](../../packages/client/src/control.tsx)、[`packages/client/src/index.ts`](../../packages/client/src/index.ts) 与 [`packages/host/src/service.ts`](../../packages/host/src/service.ts) 的 `buildProjection`。
- Stop 点击提交 `/fusion stop`，由 Host 解析接收命令的真实 Agent 与域，命令身份由 Host 生成；不是 Client 自报 Session/principal。见 [`packages/host/src/control-commands.ts`](../../packages/host/src/control-commands.ts)。
- Host 控制路径保留 durable generation withdrawal、native cancellation、队列发生保存与收敛责任。`aborted` / `refusal` 在 [`packages/host/src/fallback/index.ts`](../../packages/host/src/fallback/index.ts) 中分类为 `user-control`，不再仅因 native terminal fact 生成 forced handoff；这**不证明**全域已经收敛。
- R2 的 `signal.reason` / post-abort marker 不足、provider capture `3 → 6` 等失败历史继续有效，不能用 fallback 的视觉存在覆盖。

**Verdict：实现 PARTIAL；trusted Stop browser lane VERIFIED。** 最终同 artifact run `.work/m8-b3/r3/stop-probe/evidence/2026-12-07T06-17-11-834Z/` 为 `passed: true / failures: []`：真实 Chromium trusted click 唯一 Fusion Stop、Stop 移除、原生 Composer 保留、无 Pause/Resume、6 秒观察 provider `2 → 2`、native `running=false/active=true`、durable `stopped`、`/fusion stop` command `accepted`、epoch 1→2、convergence `settled`；light/dark、zh-CN/en-US 与 narrow 截图通过，browser cleanup = `VERIFIED_CLEAN`。验证器已修正真实 rc.5 的 `{request:{sessionId}}` envelope、`accepted` command 状态、单调 epoch oracle 与 Web `Meta+Alt+Comma` shortcut；此前失败记录全部保留。**Queue browser lane 仍 NOT RUN**（Lead 执行时原生 Composer `contenteditable=false`），离线/归档/过期/重放/跨域负例与 Lead/Sidekick 全矩阵未完成。

### 1.3 Statistics fallback 的实际实现

- Lead 保留原生 ActivityPill / UsagePill / ContextMeter，只增加单一 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 胶囊；不全局 shadow，不用 CSS 隐藏原生条目。
- Dialog 使用 Overview（默认）/ Lead / Sidekick 三个互斥页面；Overview 只汇总角色的轮、步、实际模型与 Token。实现见 [`packages/client/src/stats-pill.tsx`](../../packages/client/src/stats-pill.tsx) 与 [`packages/client/src/stats.ts`](../../packages/client/src/stats.ts)。
- 所选 Sidekick 使用单 Native Session 的 P3 Footer，不聚合其他 Session 上下文。既有聚合、去重、Unknown/Partial、cache/non-additive、actual model 数据层不重建。
- 决策包 §5 已明确：Primary A 所需的 scoped native Activity/Usage 替换在 rc.5 没有合法公开装配；FALLBACK_C 是批准的有限替代，不是原生统计语义已被修复的声明。

**Verdict：实现 PARTIAL；历史 stats 场景 VERIFIED。** 精确 artifact 的 stats lane 有 50/50 记录（§3.2），但普通 Session / Subagent / Team / 第三方贡献 / 卸载恢复的完整非干扰矩阵、最终视觉签收仍独立。

### 1.4 Resize 合同

接受原生 root width transient 行为，不建立 Fusion-specific Layout Manager、DOM persistence、私有 Native Layout Store 或第二套宽度权威。R2 同源对照为 Files/Fusion：Initial 648、drag 568、switch 568、reload 648、restored 728、Host restart 648。Native Subagent 第三组曾因 catalog/aside timeout 阻塞；这不升级为 Fusion 缺陷，也不宣称 Subagent resize 已验收。

**Verdict：合同 RECORDED；R3 同候选复验 OPEN。** A2、Files/Preview 共存、历史与资源隔离义务继续有效。

## 2. 当前 packed artifact 身份

| 项目 | 已核对值 |
| :--- | :--- |
| 路径 | `.work/m8-b3/r3/final-candidate/dsh-fusion-mode-0.0.0.tgz` |
| SHA-256 | `f1675d7c15fd3435a9903ec0fa57bb4a3acaa4a4a0cb968a4f0013871677c8e5` |
| 大小 | **534,275 bytes** |
| members | **120** |
| 身份状态 | **当前 R3 packed artifact；尚未完成统一全矩阵验收** |
| exact-artifact stats run | `lifecycle-23542`，`.work/m8-b3/revalidation/lifecycle-23542/checks.json` 的 `packed` 字段逐项匹配上述 digest / bytes / members |
| exact-artifact run 状态 | **50/50 PASS**；不是统一最终候选的全矩阵 |

这是当前已生成并完成 stats 与 trusted Stop 核心链的 R3 artifact 身份，不是“最终冻结候选”。完整统一矩阵与 CleanupOutcome 尚未统一；任何后续验证必须重新对账到最终 artifact，不能沿用一个旧 SHA 声称同一最终候选已全量通过。R2 artifact `941bd6ed…`（535,638 B / 121 members）仍只是入口历史，不是 R3 candidate。

## 3. VERIFIED：当前可核对的具体证据

### 3.1 真实独立进程 SIGKILL 8/8

证据目录：[`evidence/m8-b3/task-crash-recovery/2026-12-07T06-00-59-665Z/`](../../evidence/m8-b3/task-crash-recovery/2026-12-07T06-00-59-665Z/)。`run.json` 记录 `realParentSigkill: true`、`passed: true`、`failures: []`，八个 case 均为真实 SIGKILL 后由独立进程恢复，且 kill 前存活、marker PID 匹配、退出 signal 为 `SIGKILL`：

| Case | 持久化边界 | Verdict |
| :--- | :--- | :--- |
| `stop-before-commit` | Stop transaction body 前 | PASS |
| `stop-after-commit` | Stop commit 后 | PASS |
| `admission-before-commit` | post-Stop input admission commit 前 | PASS |
| `admission-after-commit` | post-Stop input admission commit 后 | PASS |
| `request-started-before-commit` | request-started commit 前 | PASS |
| `request-started-after-commit` | request-started commit 后 | PASS |
| `continue-a-after-commit` | Continue A selection commit 后 | PASS |
| `new-b-after-commit` | New B selection commit 后 | PASS |

每个 case 保留 `kill.json`、`crash-marker.json`、post-kill SQLite/WAL/SHM 副本、独立 recovery marker 与 post-recovery 副本。cleanup 记录工作目录已删除、八个 PID 均不存活、无 residual lock，recovered databases 保留。

**限制不得省略：** 该 harness 是 production `packages/host/dist/index.js` 的 coordinator/store 持久化边界，不挂载实际 model/provider/native service。它未覆盖 Continue A / New B 的 before-commit rollback、任务选择后的真实模型/provider/native request 执行中崩溃，以及 service-level pre-claim queue/cancellation integration。故 **8/8 只关闭已实现的八个 persistence crash lanes，不关闭完整 R3E-16 或 queue/Stop 全竞态。**

### 3.2 精确 artifact stats/workbench lane 50/50

[`lifecycle-23542/checks.json`](../../.work/m8-b3/revalidation/lifecycle-23542/checks.json) 记录 `checks: 50`、`failures: []`，`packed.sha256` 与 §2 完全一致。证据包括：

- 真实 `dsh plugin add` 后 isolated Host / Chromium 运行；`browser-run.json` 的两次 driver cleanup 均为 `VERIFIED_CLEAN`。
- 两个 Sidekick 的 Fusion 统计胶囊与 restart/reload 后数据保持；记录为 Lead 5 轮 / 84 tokens、2 个 Sidekick，native `activity` / `usage` entries 仍存在且 `shadow: 0`、`base: 0`。
- refresh、reconnect 的 provider capture 均保持 `7 → 7`；七类卡片中的实际样本（delegate/complete）在 refresh 后按 durable identity 重建，未重复。
- 截图 `06-stats-final.png`、`07-stats-dialog.png`、`08-stats-dialog-closed.png` 及 `10-stats-after-restart.png` 保存在同一目录。

这是**历史 R3 exact-artifact stats run**，不是统一最终候选的全矩阵，也不是最终视觉签收。

### 3.3 最终 sealed run 与七项内容指纹

`coverage/run-manifest.json` = run `be490f11-c802-4150-8127-fea962a0fb50`，status `sealed`；Test Execution / Suite Completeness / Evidence Integrity / Formal Baseline Eligibility 四门均 PASS，107 files / 1033 passed / 1 skipped / 1 expected failure。七项指纹：

| 项 | SHA-256 |
| :--- | :--- |
| Product Source | `4269d9e2c36d83506d265a213c7f089992206639b045f21881eb32ebbfef10e7` |
| Engineering Source | `f319ddcc0d9a310f3824c8b5327c8bebe48eb704c270597ca345db382c679758` |
| Coverage Source | `fd5c7f1f2c7be8772c5069ff04011b4f3d025b8c7c53604e89ebe02fcb7ae86c` |
| Test Harness | `66a4acfd1a91c508b5738d68678df936b3ba1f3a9f5f9a2c1c5bbc6f8448d00f` |
| Scope Manifest | `61348ffa43c6d450581a7bd084e8df89ed8ed691eaa9a43c8a88987dab36cf16` |
| Coverage Configuration | `b55bfab9321a416deef253fc4a8235ebf0b4b1be8b70c9ce1e7261c7b3aecdc3` |
| Lockfile | `656e6b1942cf971e8721be9dea033eb67fe75c33bfe95ade9acbdf19778bf225` |

该 run 的 Incremental / Cumulative changed-code 均为 **UNCOVERED**；Historical check 为 **IDENTITY-FAIL**（Accepted Baseline scope fingerprint `f13792f5…` 与当前 `61348ffa…` 不同），不得把四门 PASS 写成 Formal Coverage PASS。最终报告保留这一失败，不重设 Baseline 或 Scope。

### 3.4 Changed-code 缺口归因

| 对象 | Statements | Branches | Functions | Lines | 原因 |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `packages/host/src/service.ts` | 2 | 2 | 0 | 0 | `holdStoppedLead` 的 non-idle / teardown guard return 未被 V8 provider 命中；行为测试已执行 guard，但不能把测试意图改写成覆盖事实 |
| `scripts/e2e/m8-b3-task-crash-child.mjs` | 120 | 92 | 16 | 105 | 独立进程脚本未进入 Vitest provider |
| `scripts/e2e/m8-b3-task-crash-recovery.mjs` | 300 | 201 | 57 | 255 | 独立进程脚本未进入 Vitest provider；SIGKILL 子进程也无法可靠 flush V8 coverage |
| **Incremental 合计** | **422** | **295** | **73** | **360** | **UNCOVERED** |

Engineering 缺口占全部未覆盖对象；Product 缺口仅上述 2/2。R2 的 100% 不包含这两个 R3 新增 crash scripts。现有正式 Vitest-only manifest 没有合并 Node child coverage 层；不得伪造命中、缩减 Scope 或重新接受 Baseline 来消除差距。

### 3.5 Historical 11 项身份诊断

[`m8-b3-r3-historical-object-ledger.md`](./m8-b3-r3-historical-object-ledger.md) 与 `.work/m8-b3/revalidation/historical-unverified-closeout.json` 对账一致：11 个对象全部位于 `packages/client/src/stats.ts`，全部为 **Type D：engineering provider-anchor defects**。原始 `(file, metric, key)` 不是可执行对象：有 statement span 跨无关属性、branch anchor 落在注释、location 属于其他结构等情况。

**11 identified / 0 legally remapped / 0 tool changes justified。** 现有 `mapBaseLineToCandidate` 的零计数 insertion 修复是必要的，但不能把畸形 provider anchor 变成合法身份；nearest-line、函数名、链索引或 fuzzy-span 回退会制造证据。因此历史结果继续为：

```text
coverage:check exit 4
regressions = 0
unverified = 11
anomalies = 0
Historical comparison = DIAGNOSTIC-ONLY / NOT PASS
```

不得把这 11 项写成 0，也不得用源码推断出的 “intended R2 identity” 静默替换 baseline key。

## 4. BLOCKED：Queue claim / FIFO 安全条件

### 4.1 已观察到的 FIFO blocker

当前 [`packages/host/src/service.ts`](../../packages/host/src/service.ts) 的 `releaseStoppedLeadHold` 只有在 native inbox 的 head 属于已 durable admitted occurrence 时才释放 hold。真实 native rc.5 只 claim 一个 next-turn occurrence；如果队首是**较早、未获新执行授权的旧 occurrence**，释放 hold 会让它进入 rejected pre-step，从而被消费。

当前保守行为是：

1. 保留较早的 non-admitted occurrence；
2. 后续显式输入可以 durable admitted，并投影为 `awaiting` / `admittedOccurrenceIds`；
3. 因为旧 occurrence 仍在队首，`blockingOccurrenceId` 指向它，hold 不释放；
4. 后续显式输入**未被执行**，UI 显示 queue waiting 状态。

[`tests/unit/m8-b3-native-task-decision-queue.spec.ts`](../../tests/unit/m8-b3-native-task-decision-queue.spec.ts) 与 [`tests/unit/m7-projection-fold.spec.ts`](../../tests/unit/m7-projection-fold.spec.ts) 记录了这一投影和拒绝语义。该行为避免了自动越界与静默 FIFO 绕过，但**不是完整 queue acceptance**：它把系统停在真实 blocker 上，而不是让用户显式输入继续执行。

### 4.2 没有 atomic claim veto

实际安装的 rc.5 没有在 native claim 之前由 Fusion 原子拒绝该 occurrence 的公开接缝。下游 agent/pre-step rejection 只能发生在 native claim 之后，不能撤销“输入已被 claim/消费”的事实。因此即使后续输入已 admitted，也不能在现有公开边界内同时保证：

- 旧 non-admitted occurrence 不被 claim/消费；
- 新 admitted occurrence 不越过旧 FIFO head；
- Stop 后旧输入不会获得新执行授权。

**Verdict：BLOCKED。** Q06 claim race 仍是真实安全 blocker，不是视觉 fallback 可豁免的事项，也不能用“hold 期间 provider request 为 0”或 8/8 persistence crash PASS 替代。最终 Stop/queue 全竞态不得标记 PASS。

### 4.3 精确 rc.5 claim 边界复核

本机 `0.2.2-rc.5` 的 `dsh-agent-loop/src/inbox.ts:96-112` 先持久化删除 `next-turn` 队首，再同步发出 `agent/inbox/claimed`；因此监听器收到事件时 occurrence 已离开 inbox。`dsh-agent/src/runtime-types.ts:318-334` 明确：若 pre-step 拒绝，claimed message 就在该处结束，不重新作为 `user/message` 发出。`dsh-agent-loop/src/agent.ts:289-322` 在 claim 后还要 await tool resolution 与 prompt assembly，才进入可拒绝的 `agent/pre-step` waterfall。

公开 `agent.inbox.prepend('next-turn', message)` 能恢复**同一对象**并保持 FIFO，但不是原子 veto：原 claim 已进入历史，requeue 与 rejection 之间其他监听器可观察或再次 wake；若只 requeue 而不做 occurrence-aware guard，`agent.ts:421-440` 会立即再次 claim，形成循环。即使加上 guard，也无法保证“从不发生 transient claim / 不产生额外 wake / 原 claim 消失”。这些限制来自真实源码，不是对私有 API 的猜测。

因此当前生产 pre-claim hold 是正确的 fail-closed 选择。**不部署 requeue 绕行**；若维护者愿意接受“历史 claim/requeue 成对出现”的合同，需要另行明确授权并重新验证全部竞态。

### 4.4 Q01～Q12 逐项证据账本

| ID | 合同 | 当前证据 | Verdict |
| :--- | :--- | :--- | :--- |
| Q01 | 无队列运行时 Stop，零自动请求 | final Stop browser run `2026-12-07T06-17-11-834Z`：provider 2→2、settled | PASS |
| Q02 | 两条独立排队 occurrence 保留原 id/rpcId，零 claim/request | `m8-b3-native-task-decision-queue.spec.ts` 首case；真实 native inbox 与 request count | PASS（native harness） |
| Q03 | 新输入后 Lead 合法 Continue A | `m8-b3-native-task-decision.spec.ts`；Task ID 不变、新 epoch、旧对象不复活 | PASS |
| Q04 | 新输入后 Lead 合法 Start B | `m8-b3-task-decision.spec.ts`；A cancelled、B 新 identity/Plan scope | PASS |
| Q05 | 旧内部输入与独立用户输入混合 | queue spec 第二case；仅精确旧 internal occurrence 被移除，用户 FIFO 保持 | PASS |
| Q06 | Stop 与 native claim 竞态不丢失 occurrence | §4.3 精确源码；无 pre-claim atomic veto | **BLOCKED** |
| Q07 | Stop 与新 Send 同时，durable ordering 明确 | queue spec `orders Stop and a simultaneous new native input`：stoppedEpoch 2、admission epoch 3、零自动请求 | PASS（确定性竞态） |
| Q08 | 重复 Stop 幂等，不消费 Queue | queue spec 首case repeated stop；epoch/queue/request 不变 | PASS |
| Q09 | 旧 Sidekick completion 迟到不自动唤醒 | `tests/native/m6-fallback.spec.ts` 与 focused fallback 回归；无额外 request | PASS（现有 Oracle） |
| Q10 | Stop → restart → reload 不重放且 Queue 保持 | 新增真实 restart 测试复现 Native ready-Agent disposal `keepInbox:false` 清空 inbox；`it.fails` 保留失败 Oracle | **BLOCKED / KNOWN FAILURE** |
| Q11 | 普通 Session native keepInbox/FIFO 保持 | queue spec `keeps ordinary native FIFO...`；Fusion Stop 后 ordinary queue 原样 draining | PASS |
| Q12 | 两个 Fusion Lead 与普通 Session 独立 | queue spec `keeps queue admission and Stop epochs independent`；仅目标域 Stop/admit，另一域正常处理 | PASS |

Q10 的根因不是 Fusion SQLite：`dsh-agent-loop/src/index.ts:507-515` 对 ready Agent disposal 调用 `machine.cancel({kind:'disposed'}, {keepInbox:!ready})`，而 `src/agent.ts:192-200` 在 `keepInbox:false` 时先 `inbox.clear()` 再 abort。该清除把 pending `next-turn` splice 写入 Native Session log，晚到的 Fusion teardown `keepInbox:true` 无法撤销。生产代码不重建、伪造或重新授权被清除的 occurrence。

**Queue 总结：Q01～05、Q07～09、Q11～12 有通过证据；Q06 与 Q10 仍 BLOCKED。** 不得将部分通过写成整个 Queue 合同 PASS。

## 5. PARTIAL / OPEN：其余硬门禁

| 门禁 | 当前证据 | 未完成部分 |
| :--- | :--- | :--- |
| Stop fallback | exact artifact browser run PASS；trusted click、durable stopped、accepted、epoch 1→2、settled、provider 2→2、主题/Locale/窄窗 | 离线/归档/过期/重放/跨域负例、Lead/Sidekick 全矩阵与 Queue browser lane 未完成 |
| Statistics | 当前 artifact `lifecycle-23542` 50/50；最终 TeamBoard 114/114；settings 52/52；Approval 82/82；Global Plan 51/51 | Subagent/第三方贡献非干扰与最终视觉签收仍未完成 |
| Approval / Recovery / Plan | 最终同候选 Approval 82/82、Global Plan 51/51；Recovery 运行时断言全部 PASS，含 stale refusal、re-observation、confirm、restart、unknown effect 与 no replay | Recovery 临时包装器最终 summary 缺 `members` 字段而 exit 1，故该 browser lane 不宣称 PASS；截图与 phase JSON 保留 |
| Crash persistence | 真实 SIGKILL 8/8 | before-commit selection rollback、真实 request 执行中崩溃、service-level queue/cancellation integration |
| Queue / FIFO | Q01～05、Q07～09、Q11～12 有通过证据；identity、FIFO、admission 与 Stop ordering 已测 | **Q06 atomic claim 缺失；Q10 Native ready-Agent disposal 清空 held inbox；旧 occurrence 阻塞新输入执行** |
| Historical | 11 项全部诊断为 Type D；0 legal remap | 维护者一次性历史例外或新 formal Accepted Baseline 决策 |
| Resize | 最终同 artifact Files/Fusion 均 `648→568→568→648`、restored 728、Host restart 648；resource identity 稳定、零新增请求；cleanup VERIFIED_CLEAN | Native Subagent 第三组仍 catalog row timeout / NOT PASS；不宣称其 resize 验收 |
| Handoff / Workbench | 最终同 artifact `.work/m8-b3/r3/final-handoff/` 55/55；forced `.work/m8-b3/r3/final-forced/` 9/9；durable 八次 handoff、五类浏览器卡片、refresh 零请求 | interrupt 的独立真实 lane 与全部 negative/reload/restart 组合仍未完成；folding 仍 NOT PROVIDED |
| Unified packed candidate | `f1675d7c…` 已生成并有 stats 50/50、trusted Stop browser PASS | 全矩阵与 CleanupOutcome 尚未统一；七项指纹已记录，但不是全矩阵 PASS |
| Coverage / engineering | 最终 sealed run `be490f11-c802-4150-8127-fea962a0fb50` 四门 PASS（107 files / 1033 passed / 1 skipped / 1 expected failure）；lint/typecheck/test/smoke/pack/types/compat/scope/docs/diff 全 PASS | Incremental 670/1092 statements、692/987 branches、106/179 functions、497/857 lines；Cumulative 1356/1778、1295/1590、246/319、1042/1402；Historical = IDENTITY-FAIL（scope manifest drift），不是 PASS；最终视觉未完成 |
| Final UI / sign-off | 12 张真实 Chromium 截图索引已在本机浏览器逐张加载；见 §5.1 | 完整 Native/Fusion 对照、全部主题/Locale/窄窗组合、七类 Handoff 独立 interrupt lane、Subagent/第三方非干扰与维护者签收未完成 |

### 5.1 最终视觉矩阵账本

| 合同 | 已有真实证据 | 状态 |
| :--- | :--- | :--- |
| Stop fallback / 原生 Composer | final Stop run：zh-CN light before/after、en dark、narrow zh light/dark | PASS（该 lane） |
| Statistics C / Sidekick Footer | `lifecycle-23542`：单一 Fusion 胶囊、Overview、Lead footer | PASS（该 lane） |
| Handoff / native delegation | final-handoff 主链、forced lane；delegate/escalate/return/rework/complete/forced 卡片 | PARTIAL：interrupt 独立 lane 与全部 negative 组合未完成 |
| Approval / Recovery / Global Plan | Approval 82/82、Plan 51/51、Recovery 截图与运行时断言 | Approval/Plan PASS；Recovery PARTIAL（wrapper summary exit 1） |
| Agent Team / Files / Preview | TeamBoard 114/114，含 native/packed/remove/reinstall 与 Files 共存 | PASS（限定 TeamBoard lane） |
| Workbench / Resize | final-resize Files/Fusion 同候选测量与截图 | Files/Fusion PASS；Native Subagent NOT PASS |
| Native Model / Permission | settings 52/52 与 Approval lane；原生模型/权限控件保留 | PASS（已测范围） |
| Light / Dark、zh-CN / en-US、normal / narrow | Stop lane 与 settings/Approval 截图 | PARTIAL：未对所有 surface 做笛卡尔积 |
| Native / Fusion paired reference | TeamBoard native baseline 与 packed 对照 | PARTIAL：不是全 surface paired reference |
| Subagent / 第三方贡献 / 卸载非干扰 | TeamBoard remove/reinstall；Native Subagent resize timeout | PARTIAL / NOT PASS |

完整图片索引：`evidence/m8-b3/r3-review/index.html`。该索引是**维护者审查包**，不是维护者最终视觉签收；G8-03 仍 NOT PASSED。

## 6. 最小待决事项（仅授权范围之外）

以下事项不是实施者可自行消化的技术待办；在维护者作出明确决策前，对应门禁保持 BLOCKED / OPEN。

1. **Queue / Q06 / Q10：** 精确 rc.5 源码证明没有 pre-claim atomic veto；Native ready-Agent graceful disposal 又会以 `keepInbox:false` 清空 held inbox。当前“旧 non-admitted occurrence 持续阻塞、新 admitted 输入暂不执行”的 fail-closed 行为保持不变。维护者需选择：接受该状态并暂停最终验收；授权接受“历史 claim/requeue 成对出现”的新合同并重新验证全部竞态；或授权设计新的 native claim 前控制接缝 / 受控输入处置方案。不得默认批准跳过队首、删除旧输入、重建被清除消息或给旧输入重新授权。
2. **Historical 11：** 在 [Historical ledger](./m8-b3-r3-historical-object-ledger.md) 中二选一并记录：仅对这 11 个精确 tuple 授予 accepted historical run 的一次性 invalid-provider-anchor exception；或授权新的 formal Accepted Baseline 并取代旧历史义务。不得静默替换 baseline key。
3. **Engineering changed-code：** 两个 R3 crash harness 的 420 statements / 293 branches / 73 functions / 360 lines 不在 Vitest 采集中，真实 SIGKILL 证据不能替代 provider counts。请选择：授权实现并验证 Node child coverage 的正式采集/合并；或对这两个精确 scenario-driver 文件给予明确的范围治理决定。不得通过 ignore、缩 Scope 或重设 Baseline 伪装 PASS。
4. **剩余矩阵执行：** 当前 artifact `f1675d7c…` 已存在；真实全矩阵、最终视觉与 Formal Coverage 尚未完成。该执行缺口不是新的产品取舍；Queue / Historical / Engineering 阻塞未解除前不能报告 READY。

Native Stop Primary、Statistics FALLBACK_C、Resize transient 合同已经在 DEC-B3-10～12 中批准，**不是新的待决事项**。

## 7. 当前总体判定

**BLOCKED / PARTIAL。** 有限架构选择已批准；fallback Stop、Statistics、Resize、真实 SIGKILL 8/8 和当前 artifact stats 50/50 有可核对证据。可信 Stop 核心链已在最终同 artifact 上复验；但 Q06 claim race、Q10 Native disposal queue loss 与 FIFO blocker 未解决，Historical check 因 scope manifest drift 为 IDENTITY-FAIL，changed-code 未达 exact 100%，统一 packed 全矩阵、最终视觉与维护者签收未完成。

**最终工程验证：PASS（限 lint/typecheck/test/smoke/pack/types/compat/scope/docs/diff）；Formal Coverage：FAIL。** 最终 `pnpm test` = 107 files / 1033 passed / 1 skipped / 1 expected failure；compose 与 packed smoke 各 32/32；`pack:check` 120 members；strict packed types 七个入口通过。最终 sealed run 四门 PASS，但 changed-code 与 Historical 门禁未通过，不能报告 READY。
