# M8-B3-R2 Final Report

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **FINAL EVIDENCE REPORT / OVERALL BLOCKED-PARTIAL**；不是维护者最终签收 |
| 日期 | 2026-12-06 |
| 当前总体判定 | **BLOCKED / PARTIAL**：strict Native Stop bridge、historical baseline 与 SIGKILL 未关闭；最终 UI 未签收 |
| 决策权威 | [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) |
| 架构证据 | [R2 native architecture decision package](./m8-b3-r2-native-architecture-decision-package.md) |
| 唯一计划 | [M8-B3 active plan §R2](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r2-治理裁决与验收总账2026-12-06) |
| 最终结果 | verify:all PASS；sealed run 54d6131b… 四门 PASS；changed-code exact 100%×4；historical DIAGNOSTIC-ONLY；final candidate Chromium 50/50 |

本报告整合 R2 的最终证据与剩余义务。工程与 exact-artifact stats/workbench 结果已返回；Native Stop bridge、精确 Lead stats suppression、11 个 baseline unverified、real SIGKILL 与 Subagent resize lane 仍未关闭。不得把 DIAGNOSTIC-ONLY 或局部场景 PASS 升级为最终产品验收。

## A. Native Activity

- 精确 rc.5 中 InputBar.running 只反映 SessionSnapshot.running = agent.status；runMaintenance 明确保持 public idle。
- Native sentinel v9 / lifecycle-51135 在 packed e192 上 **33/33**：Lead/Sidekick Agent.status=running、Native Stop 可见且 trusted click、queue0、requestStarts0、sentinelUserMessages0。
- 该结果只验证 live wait / native Stop activity；**no production sentinel shipped**。
- 生产活动路径、普通 Session/Subagent/Team 非干扰与最终视觉仍 PENDING / OPEN。

## B. Global Stop

- Native session.cancel 只带 sessionId；agent.cancel 使用粗粒度 user cause；无 authenticated principal/requestId。
- signal.reason 与 post-abort marker 均在 abort 后，不能证明 pre-cancel durable。
- Sentinel Stop 后 child interrupt→idle/end，但 Fusion fallback 插入 fusion-handoff 并 wake Lead；queued users Turn 3/4、fallback Turn 5、provider capture 3→6。
- **Native Stop → Global Stop strict bridge = BLOCKED / NOT YET VERIFIED。** 需要同步公开 pre-cancel admission、可信 control envelope、统一 durable generation fence 与真实域级矩阵。

## C. UserTask Continuation

- Task continuation source frozen；focused **42/42**；typecheck/lint PASS。
- Continue A 保留同 UserTask A ID、Plan/Lead/history；旧 Batch 保持终态，绝不自动复活；New B 创建新 UserTask/Batch 路径。
- **限制**：无 real SIGKILL；rc.5 无 atomic claim veto，downstream agent/pre-step rejection 可消费 native-claimed 输入。
- 因此完整 R2E-19 / R2E-20 **不 PASS**；root verify:all 已 PASS，但 coverage regression remediation 与最终 artifact rerun 仍进行中。

## D. Queue

- Queue pre-claim hold 在 packed e192 上 **16/16**：B/C inserted/claimed id/rpcId 一致，held 期间 providerRequestCount 保持 1，release 后 A/B/C FIFO，无 canceled splice。
- 该证据支持独立发生保存与 hold 期间无自动越界，但不证明 Native Stop 域级权限。
- native claim 后下游拒绝可能消费输入，故完整 queue boundary / crash safety 仍 PARTIAL / NOT PASS。

## E. UI

- B3-B 内部委派按 DEC-B3-04 接受原生呈现；folding NOT PROVIDED；R1-ID/R1-RENDER PARTIAL 历史保留。
- **自定义 Pause/Resume/Global Stop UI = NOT IMPLEMENTED / BLOCKED。** Native Global Stop bridge 未验证，source 仍渲染现有控件以保留必要 stop entry；**不宣称原生 primary action 替代已完成**。内部 Pause/Resume 保留。
- Selected Sidekick P3 footer 已使用真实 sessionStats/tokenUsage/contextPressure/contextBreakdown；三个 stats dialogs 已实现；focused changed-code 100%×4。最终 packed stats scenario 首次为 **49/50（harness selector failure，原始记录保留）**，interim artifact 61443123… 修正后 50/50；最终 candidate 941bd6ed… 的 exact-artifact Chromium lifecycle-50827 **50/50 PASS**。视觉证据 .work/m8-b3/revalidation/lifecycle-18188/06-stats-final.png 显示 Fusion pill 与 native Lead pills 并存；07-stats-dialog.png 显示 Fusion 汇总：Lead 3 轮 / 4 步 / 56 tokens，Sidekick 2 轮 / 2 步 / 28 tokens。selected Sidekick footer 由 focused component tests 覆盖。
- 精确 DEC-B3-02 Lead native pill per-Session suppression **BLOCKED**；完整 per-request model history 仍限制。
- 七类 Handoff 有阶段行为证据。R7 Resize：B Files 与 C Fusion **IDENTICAL**（648 → trusted drag 568 → switch 568 → reload 648 → restored 728 → Host restart 648），零新增 provider 请求，tab/resource identity 稳定；native root transient width，不是 Fusion 缺陷。A native child creation PASS，但 catalog/aside timeout，**Subagent lane BLOCKED**，不宣称 Subagent resize。证据 .work/m8-b3/r2-resize-probe/evidence-2026-12-06T15-19-37-544Z/；cleanup VERIFIED_CLEAN。最终视觉仍 PENDING。

## F. Engineering

- 最终 pnpm verify:all 在 sandbox 外 **PASS**：108 files / 1017 passed / 1 skipped，build/test/smoke/pack/types 全部成功。最终 packed candidate：SHA-256 941bd6ed80dbbca1c74dec23cddf6acd68125da54af8b465e2d3af4bf66c5ad5，535,638 bytes / 121 members，路径 .work/m8-b3/r2-final-candidate/dsh-fusion-preset-0.0.0.tgz。最终 sealed run 54d6131b-ed44-41a4-8c55-57f2beb5d6ba 四门 PASS，108 files / 1017 passed / 1 skipped；exact-artifact Chromium lifecycle-50827 50/50 PASS。此前 3f1418b2… 与 1fecca3e… 的 REGRESSION-FAIL / DIAGNOSTIC-ONLY 记录保留。
- 最终 sealed run 54d6131b-ed44-41a4-8c55-57f2beb5d6ba：coverage:diff Incremental 与 Cumulative 均 exit 0、exact 100%×4。Incremental：statements 598/598、branches 613/613、functions 100/100、lines 437/437；Cumulative：1295/1295、1220/1220、245/245、989/989。coverage:check exit 4，regressions=0、unverified=11、anomalies=0，判定 **DIAGNOSTIC-ONLY（不是 PASS）**。1fecca3e… 的 stopped-reader gap 已由后续 test 闭合；此前失败记录保留。
- Historical Accepted Baseline object audit 仍为 **16 unverified**（14 个不可执行 anchor、1 个 EOF 外、1 个无 exact mapping）；source digest 匹配但位置不可能，mapping fix 不清除。当前 coverage:check 另报告 13 个 unverified baseline anomalies；两个口径均保留，不合并、不覆盖。
- 禁止手改 Accepted Baseline、scope 或 Bootstrap Exception；最小动作是维护者授权的新 formal Accepted Baseline，来自 reviewed sealed run。
- docs:check 当前 PASS（0 errors / 0 warnings），但这不是产品或最终 UI PASS。

## G. Remaining Decisions

1. Native Stop strict bridge 的最小公开控制接缝与是否进入实现。
2. 确认 production sentinel 不 shipped；活动候选只保留 PoC 证据。
3. selected Sidekick P3 footer 的已知限制是否接受，或是否要求 Session-scoped dock filter。
4. historical 16 unverified 的新 formal Accepted Baseline 授权与 review。
5. real SIGKILL、native claim veto 限制与 queue crash safety 的后续验证。
6. Subagent resize lane 的 catalog/aside timeout 与统一候选视觉验收；Fusion/Files 已实测一致。
7. Final M8-B UI Acceptance / G8-03 维护者签收；当前均 BLOCKED / NOT PASSED。

## H. R2E-01～32 Current Evidence Table

本表是 draft 对账，verdict 仅反映当前已确认证据；PENDING 行在 root formal 结果后更新。

| 编号 | 验收项 | 当前 verdict | 证据 / source | Oracle | 限制 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| R2E-01 | decisions recorded | RECORDED | ADR-0038 / active plan §R2 | docs:check | 决策不等于实现 |
| R2E-02 | Native Session/Agent/Turn activity ownership | REAL-VERIFIED (PoC) / 生产 OPEN | lifecycle-51135 native-probe-summary | FO-03 | production sentinel 不 shipped |
| R2E-03 | Sidekick-period real Lead native activity | REAL-VERIFIED (PoC) / 生产 OPEN | lifecycle-51135 held | FO-03 | 最终生产矩阵待 root |
| R2E-04 | waiting zero extra model requests | REAL-VERIFIED (PoC) | lifecycle-51135 held requestStarts=0 | FO-03 | 非生产验收 |
| R2E-05 | Native Stop reachable | REAL-VERIFIED (PoC) | sentinel stopClick / queue trusted click | FO-03 | 最终生产矩阵待 root |
| R2E-06 | cancellation trusted origin | BLOCKED | runtime-types / agent.ts / abort seq15 | FO-02 | 无 principal/requestId |
| R2E-07 | Native Stop → Global Stop | BLOCKED | lifecycle-51135 events/capture | FO-04 | fallback 自动 wake |
| R2E-08 | internal cancel isolation/no recursion | OPEN | 待 root 矩阵 | internal-cancel oracle | 未获最终证据 |
| R2E-09 | old generation permanent withdrawal | IMPLEMENTED / FOCUSED 42/42 / FINAL OPEN | task continuation source frozen | generation withdrawal tests | 无 real SIGKILL |
| R2E-10 | Lead/Sidekick safe convergence | OPEN | 待 root 矩阵 | dual-role convergence oracle | unknown-effect 未最终验收 |
| R2E-11 | no auto continuation after stop | BLOCKED | sentinel FO-04；queue hold PoC | FO-04/FO-05 | fallback wake 仍存在 |
| R2E-12 | new trusted user admission | OPEN | 待 root 矩阵 | trusted-admission oracle | 最终证据未返回 |
| R2E-13 | Lead model A/B | IMPLEMENTED / FOCUSED 42/42 / FINAL OPEN | task continuation focused | Lead A/B tests | 最终真实验收待 root |
| R2E-14 | same UserTask ID | IMPLEMENTED / FOCUSED 42/42 / FINAL OPEN | task continuation focused | UserTask identity tests | 旧 Batch 不自动复活 |
| R2E-15 | Plan/history retained | OPEN | 待 durable/restart 对照 | plan-history oracle | 未获最终证据 |
| R2E-16 | new UserTask independent | OPEN | 待 root 矩阵 | independent-UserTask oracle | 未获最终证据 |
| R2E-17 | old Batch/Activation/Approval/Effect not revived | OPEN | 待 root 负例 | no-revival oracle | 未获最终证据 |
| R2E-18 | queue occurrence preserved | REAL-VERIFIED (PoC) | queue id/rpcId 16/16 | FO-05 | 非生产验收 |
| R2E-19 | queue no auto boundary crossing | PARTIAL / NOT PASS | queue hold + claim-veto analysis | FO-05 + downstream rejection | rc5 无 atomic claim veto |
| R2E-20 | stop/reentry crash safety | NOT RUN / NOT PASS | task continuation limits | SIGKILL/reentry oracle | 无 real SIGKILL |
| R2E-21 | Send/Steering/Permission preserved | OPEN | 待 root 最终矩阵 | native input oracle | 未获最终证据 |
| R2E-22 | ordinary/Subagent/Team noninterference | OPEN | 待 root 最终矩阵 | noninterference oracle | 未获最终证据 |
| R2E-23 | B3-B native presentation | RECORDED（决策）；验证 OPEN | DEC-B3-04 / R1 history | native presentation oracle | 产品最终行为待 root |
| R2E-24 | custom UI removed | NOT IMPLEMENTED / BLOCKED | source still renders existing controls | custom-control absence oracle | 保留必要 stop entry 直至 Native Global Stop 验证 |
| R2E-25 | three stats dialogs | IMPLEMENTED / FINAL STATS SCENARIO PASS | focused 100%×4；interim lifecycle-18188 50/50；final lifecycle-50827 50/50 | stats dialog oracles | 最终视觉签收仍独立 |
| R2E-26 | Sidekick footer | IMPLEMENTED WITH LIMITATIONS | real sessionStats fields / focused component tests 100%×4 | footer field oracle | Lead suppression BLOCKED；最终 artifact visual 待 rerun |
| R2E-27 | Resize comparison/root cause | PARTIAL — Fusion matches Files；Subagent BLOCKED | R7 resize-summary/phase-1/phase-2 | B/C identical 648→568→568→648→648 | native root transient width；A catalog/aside timeout |
| R2E-28 | seven handoffs | PARTIAL | 历史 behavior lanes | seven-kind oracle | 非同一最终候选 |
| R2E-29 | changed-code 100%×4 | PASS — exact 100%×4 | sealed run 54d6131b…；incremental 598/598·613/613·100/100·437/437；cumulative 1295/1295·1220/1220·245/245·989/989 | coverage:diff exit 0 | 仅限 changed-code；不代表 historical PASS |
| R2E-30 | historical 0/0/0 | DIAGNOSTIC-ONLY / NOT PASS | coverage:check exit 4；regressions=0、unverified=11、anomalies=0；object audit 16 unverified 保留 | object identity audit | unverified 未清零；不得写成 PASS |
| R2E-31 | unified packed Host/Chromium | PARTIAL | verify:all PASS 108 files/1017 passed/1 skipped；final candidate 941bd6ed…（535,638 B/121）；lifecycle-50827 stats/workbench 50/50 PASS；queue/sentinel/R7 e192 | unified candidate oracle | full Native matrix NOT DONE |
| R2E-32 | final visual/docs | PARTIAL | docs:check PASS | docs gate + visual oracle | 最终视觉/签收 OPEN |

## I. Current Overall Verdict

**BLOCKED / PARTIAL。** verify:all、sealed four gates、changed-code exact 100%×4 与 final candidate stats/workbench Chromium 50/50 已 PASS；strict Native Stop bridge、exact Lead stats suppression、11 个 baseline unverified（DIAGNOSTIC-ONLY）、real SIGKILL 与 Subagent resize lane 仍未关闭，full Native matrix NOT DONE。**不宣称最终产品 PASS，不进行最终 UI sign-off；Final M8-B UI Acceptance = BLOCKED，G8-03 = NOT PASSED。**
