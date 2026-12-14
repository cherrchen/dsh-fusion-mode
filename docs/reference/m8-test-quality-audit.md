# M8 测试质量审计（Test Quality Audit）

> **适用身份**：本文件是 M8-A 初始审计阶段的测试质量基线（78 个 spec 文件 / 602 个静态声明用例），不是最终候选的完整测试清单。Foundation Closure 新增了 Coverage 工程测试并完成最终 83 文件 / 775 用例运行，但未重新执行本审计的 Mutation 或弱断言整改；15 项发现与 M8-E 义务保持有效。综合状态见 [m8-a-final-report.md](./m8-a-final-report.md)。

100% 覆盖率只证明代码**被执行过**，不证明测试能**识别错误行为**。本文件是覆盖率闭合前的质量基线。

- 审计对象：`tests/` 下 **78 个 spec 文件**（39 unit、35 native、4 workspace），静态声明用例 **602** 个。
- 原始数据：`evidence/m8-a/test-quality/inventory.json`、`weak-assertions.md`、`missing-oracles.md`、`mutation-feasibility.md`
- 历史对照：`docs/reference/cmrr-finding-ledger.md`、`docs/reference/cross-review/chatgpt-independent-findings.md`

> 证据身份治理（2026-12-03）：78 个 spec 文件与 602 个静态声明用例是 M8-A 审计快照（`evidence/m8-a/test-quality/inventory.json`，2026-12-03 14:53 生成），早于 `tests/engineering/coverage-tooling.spec.ts`（36 项）。后续覆盖率运行收集 **79 文件 / 640 用例**（637 passed / 2 环境阻塞 / 1 skipped）；普通运行收集 **78 文件 / 604 用例**（601 passed / 2 failed / 1 skipped）。静态声明 602 与普通运行收集 604 的 2 项差异未在审计工件中对账 → **UNCONFIRMED**。文件与用例的完整对账见[证据索引 §8](./m8-evidence-index.md)。

## 1. 最重要的 15 项发现（按风险排序）

| # | 发现 | 位置 | 风险 |
| ---: | --- | --- | --- |
| 1 | **Client 审批/控制层没有测试 Oracle**：`control.tsx`（464 行）未被任何 spec 导入，只作为 `vi.mock` 目标存在；Approve 门禁、Recovery 观察版本门禁、归档/离线提示只有 E3 证据 | `tests/unit/m7-controls.spec.ts:21`；`packages/client/src/control.tsx:267-272,280-303,205-211` | 高（UX/回归风险；Host 侧 `service.ts:1705` 会二次校验，故非权限绕过） |
| 2 | **7 个执行准入拒绝中 4 个无断言**：只覆盖了两种 unbound-preset 分支；turn-withdrawn、domain-frozen、execution-teardown、`NO_DECISION` 三个字符串在 `tests/` 中不存在 | `packages/host/src/domain/admission.ts:71-79,102`；`tests/native/cmrr-admission.spec.ts:41-115` | 高（安全谓词） |
| 3 | **Continuation 读取路径完全未测**：`queryContinuation` 的 scope-tag 授权、`NOT_AUTHORIZED` vs `EVIDENCE_UNAVAILABLE`、revoked 拒绝与预算；`collab_query_continuation` 在测试中**零引用** | `packages/host/src/coordinator.ts:5085-5105` | 高（AC-08/AC-14） |
| 4 | **v7 审批 occurrence 迁移没有数据 Oracle**：测试用回放迁移构造 v8 并插入已含 `native_request_id`/`request_seq` 的行，`applyV7` 从未对 pre-v7 表运行，也没有断言其索引 | `packages/host/src/infrastructure/persistence/sqlite/migrations.ts:686-704`；`tests/unit/sqlite.spec.ts:84-91,129-148` | 高（历史迁移） |
| 5 | **effect-executor 四个分支无断言**：`finalize()` 抛错、`invoke()` 在发布前 abort、被吞掉的 `failed()` 记账写入、`failed()` 自身 reject | `packages/host/src/application/effect-executor.ts:140-145,166-171,127-137`；`tests/unit/m3-core.spec.ts:158-243` | 高（原子性） |
| 6 | **recovery-facts 解析/谓词无单元测试**：`recoveryFactsOfCase` 零直接引用；畸形 JSON / 非数组 / 非字符串三个分支从未进入 | `packages/host/src/domain/recovery-facts.ts:28-34` | 中高（恢复资格） |
| 7 | **唯一的 DOM 测试硬编码了安全相关 hook**：`useFusionLead`/`useFusionReadiness` 被替换为常量（`canWrite: true`），没有任何测试以 `canWrite: false` 渲染 `controls.tsx` | `tests/unit/m7-controls.spec.ts:9-20` | 中高 |
| 8 | **稳定错误码被当作消息文本断言**：91 处 `toThrow(...)` 对比 2 个 code 断言辅助；`STALE_EPOCH`、`UNCERTAIN_EFFECT`、`STOPPED`、`STORAGE_UNAVAILABLE`、`NATIVE_UNAVAILABLE` 在测试中零出现 | 抛错点 `domain/execution.ts:92,122`；`coordinator.ts:4931,4934`；`service.ts:3056` | 中 |
| 9 | **拒绝测试只证明了诊断字符串**：未断言 `approval.setApprovalPolicy(...)` **没有**被调用 | `tests/unit/m6-approval-policy.spec.ts:21`；`service.ts:3923` | 中（副作用 Oracle 缺失） |
| 10 | **原生统计证据是"存在性"断言**：`turns >= 1`、`cacheReadTokens > 0`、在测试内重算的比率落在 (0,1]；另有一处算术恒真 | `tests/native/m7-stats.spec.ts:79-85,100-101` | 中 |
| 11 | **`scripts/e2e/browser.mjs` 9 个导出零测试引用**（`verifyDevToolsOwnership`、`acquireBrowser`、`withManagedBrowser`、`readDevToolsActivePort` 等） | `scripts/e2e/browser.mjs:927-1332,2260-2360` | 中（资源治理） |
| 12 | **测试套件与环境耦合**：S32 在强实例 ID 为 null 时失败；仓库记录了嵌套环境下 18 个此类 fixture 失败 | `tests/unit/e2e-process-ownership.spec.ts:328` | 中（基线稳定性） |
| 13 | **没有全局断言计数、没有快照**：78 个文件中 0 个 `expect.hasAssertions()`、0 个 snapshot；`m7-archive.spec.ts:73-93` 内无直接 `expect`（依赖 `until()`） | 全仓库 | 中 |
| 14 | **工具包装器缺少调用覆盖**：`collab_batch_abandon` 只被名称常量断言；`collab_query_continuation` 从未被调用 | `packages/host/src/tools.ts:478-501,447-465` | 中 |
| 15 | **1,432 行 client 渲染代码不在 vitest 内**：`control.tsx`(464)、`components.tsx`(349)、`settings.tsx`(410)、`handoffs.tsx`(184)、`workbench.tsx`(129)；G7-07 七类 Handoff 渲染与只读 composer 只有 E3 证据 | `packages/client/src/` | 中高 |

## 2. 与覆盖率的交叉结论

第 15 项直接对应[覆盖率基线 §4.1](./m8-coverage-baseline.md#41-完全未加载的生产文件0) 的 10 个 0% 文件。两者是同一事实的两个视角：

- 覆盖率视角：这些文件**不在分母的执行集合里**；
- 质量视角：它们**没有任何断言 Oracle**。

因此 M8-E 的 E-04 不是"补几行测试"，而是为 Client 渲染层建立第一套真实 Oracle（jsdom + E3 联合）。

## 3. Mutation Testing 可行性

**结论：当前不可直接运行，但需求成立。**

Stryker 未安装，且安装超出本轮授权。已确认 8 项障碍：

1. `tests/client-bundle.spec.ts` 断言的是**构建产物**而不是源码，变异源码不会影响它；
2. vitest 4.1.12 无 per-test coverage analysis 接口，Stryker 的 test-per-mutant 选择退化为全量运行；
3. Stryker 与 vitest 4 / TypeScript 6 的 runner 兼容性未验证；
4. 基线本身有 2 个环境耦合失败，任何 mutation baseline 都不可信；
5. 静态 mutant（顶层常量）无法按行杀死；
6. 新增覆盖率配置需要与 mutation runner 协调；
7. Windows 通道停用；
8. 大量模块依赖真实 SQLite / 原生 testkit，mutant 运行成本高。

已列出 19 个代表性 mutant 与预期杀手；其中 **M4、M5、M13、M14 在 100% 覆盖率下仍预测存活**，正好对应 §1 的第 2、5、9 项。

M8-E 的目标不是"全仓库 mutation score 100%"，而是：

- 对**高风险安全谓词**（admission、Stop、revocation、recovery eligibility、approval completeness、evidence causality、acceptance qualification、process ownership）建立可重复的变异实验；
- 每个被明确要求的安全分支至少有一个能杀死其变异的测试；
- 工具不可用时的替代：受控错误实现 + 独立 Oracle + 反向对照（仓库已有 9/9 反例复现的成功先例）。

## 4. 对 M8-E 的优先级建议

| 优先级 | 内容 |
| --- | --- |
| P0 | 执行准入的 4 个未断言拒绝分支；effect-executor 的 4 个原子性分支；Continuation 授权路径 |
| P0 | v7 迁移的真实 pre-v7 数据 Oracle |
| P1 | Client 审批/控制/Handoff 的 jsdom Oracle（含 `canWrite:false`） |
| P1 | 稳定错误码断言辅助（code 而非文本） |
| P1 | 副作用 Oracle：拒绝路径必须断言"什么都没发生" |
| P2 | 统计与继承性断言替换为真实值断言 |
| P2 | `browser.mjs` 资源治理导出的直接测试 |
| P3 | 全局 `expect.hasAssertions()` 纪律与快照 |

## 5. 判定

| 项 | 状态 |
| --- | --- |
| 全仓库测试清单 | **ESTABLISHED（M8-A 审计快照）**（78 文件 / 602 声明用例；后续覆盖率运行收集 79 / 640，见文首补记） |
| 弱断言清单 | **ESTABLISHED** |
| 缺失 Oracle 清单 | **ESTABLISHED**（按高风险模块） |
| Mutation Testing 可行性 | **ASSESSED — NOT RUNNABLE NOW**（8 项障碍 + 19 个候选 mutant） |
| 判定 | **PASS（审计完成）**；质量整改本身属 M8-E |

## 6. M8-E 质量整改与反向验证（2026-12-13）

> 本节是 M8-A 审计的 M8-E 执行结果。原 15 项发现与 19 个代表性 mutant 保留；下表给出当前状态。最终证据在 `evidence/m8-e/e06/`（audit/mutants/phase2a-2d/cross-check/repetition）。

### 6.1 M8-A 15 项发现

| # | 发现 | M8-E 结果 |
| ---: | --- | --- |
| 1 | Client 审批/控制层无 Oracle | **FIXED（superseded）**：M8-B surface suites + M8-E client specs；control/approval 真实渲染与命令断言 |
| 2 | Admission 4 个拒绝分支无断言 | **FIXED**：`m8e-domain-rules` 覆盖 7 条拒绝路径；M1/M4/M5/N1 killed |
| 3 | Continuation 读取路径未测 | **FIXED**：N3 矩阵（valid / foreign / miss / revoked / budget） |
| 4 | v7 审批迁移无数据 Oracle | **FIXED**：真实 pre-v7 DB + `approvals_request_unique` + duplicate request-id 拒绝；M14/M14b killed |
| 5 | effect-executor 失败分支 | **FIXED**：8 个 state/failure cases（M19/N6 killed） |
| 6 | recovery-facts 解析无单测 | **FIXED**：malformed JSON/non-array/non-string |
| 7 | 无 `canWrite:false` 渲染 | **FIXED**：F7/F08 反向对照 killed |
| 8 | 消息文本断言 | **REDUCED**：新增/整改测试使用 `FusionModeError.code` 辅助；历史测试仍有文本断言，登记为后续清理 |
| 9 | 审批拒绝无副作用 Oracle | **FIXED**：`setApprovalPolicy` 零调用断言；N5 killed |
| 10 | 统计存在性断言 | **FIXED**：exact counters/usage + 独立 literal ratio/aggregate |
| 11 | browser.mjs 导出未引用 | **FIXED**：F11 导出直接测试；剩余为环境常量 |
| 12 | 测试与环境耦合 | **PARTIAL**：S32/S29/T11/T13/H07 bounded repetition 通过；嵌套环境仍按 platform skip |
| 13 | 无全局断言计数/快照 | **PARTIAL**：新 lifecycle 测试加 `expect.hasAssertions()`；全仓库纪律未强制 |
| 14 | 工具包装器缺调用覆盖 | **FIXED**：F14 queryContinuation/abandon execute paths |
| 15 | Client 渲染不在 vitest | **FIXED**：24 files 100% + 420 combined tests |

### 6.2 Mutation / 反向对照

- Phase 1（HEAD）：30 mutants，17 killed / 13 survived；survivors 分为缺失 Oracle（M1/M4/M5/M7/M10/M12b/M13/N1/N2/N3/M14b）与冗余 guard 等价（M12）。
- Phase 2A：M1、M4、M5、N1、M14、M14b、OBV-terminal-drop-cancelled、OBV-acl-everyone、F08-R1/R2/R3a/R3b **全部 KILLED**。
- Phase 2B/2C/2D：F15 pending/finish、F16 cursor/proof、F13 helper、F18 layer helper、F20 archive extraction 的反例全部 KILLED；F17 comparator 修正经独立确认；F19 的两个真实 regression（scope owners guard、check unmeasured guard）被发现并恢复。
- **最终冻结树 campaign（2026-12-14，`evidence/m8-e/e06/final-campaign/`）**：55 个 base mutants（30 Phase 1 + 12 Phase 2A + 13 Phase 2B）→ **54 KILLED + 1 EQUIVALENT（`2B-F13-evict-order-reversed`，删除顺序语义等价）+ 0 SURVIVED**；其中 M1/M4/M5/M7/M10/M13/N1/N2/N3/M14b 由 M8-E 新 Oracle 杀死；M10b/M12/M12b 先被判定为缺失 Oracle，由 WG-03A 新增 5 个测试后 **recheck 全部 KILLED**（recheck snapshot `1da2d69e…`，real tree 前后哈希一致）。19 个 supplemental controls → 16 KILLED + 3 SUPERSEDED + 0 SURVIVED。13/13 Phase 1 historical survivors 均已解决。
- 结论：高风险安全谓词具备可重复的反向证据；全仓库 mutation score 不作为目标。

### 6.3 Flaky / Skip / 资源

- 唯一授权 skip：`tests/compat.spec.ts` 的 warn-mode candidate；macOS-only Python suite 在 Linux/Windows 的 skip 已登记 policy。
- 修复：evidence-set hermetic clone hook 120s；lefthook Boolean 循环改为纯 parser + 单真实 repo；coverage tests 不再写真实 `coverage/`（新增 isolation spec）。
- 真实进程/Chrome/SQLite 清理：browser/process suites 断言零残留；E-06 repetition 通过。

### 6.4 判定

| 项 | 状态 |
| --- | --- |
| 15 项发现 | 11 FIXED、3 PARTIAL、1 REDUCED（无未整改的 P0） |
| 19 个代表性 mutant | 全部有 kill 或等价 guard 证明；新增高风险谓词有独立 Oracle |
| 最终全量 campaign | 55 base mutants → 54 KILLED + 1 EQUIVALENT + 0 SURVIVED；3 个缺失 Oracle 经返工后 KILLED；19 supplemental → 16 KILLED + 3 SUPERSEDED |
| 测试质量审计 | **PASS**（高风险谓词均有可重复反例；残余文本断言清理登记为 follow-up） |
