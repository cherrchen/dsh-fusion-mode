# M8-B1-A-Closeout Verification Report — Initialization Correctness & Persistence Recovery

## 1. Final Verdict

```text
M8-B1-A-Closeout               = COMPLETED
Maintainer Acceptance          = ACCEPTED WITH RECORDED LIMITATIONS
BA-R01                         = CLOSED / VERIFIED
BA-R02                         = CLOSED / VERIFIED
BA-R03                         = CLOSED / VERIFIED

Native Lead Authority          = PRESERVED
Sidekick Authority             = PRESERVED
Legacy Lead Override           = NON-REAPPLICATION PRESERVED
GD-B Internal Isolation        = PRESERVED
Historical Evidence Fidelity   = PRESERVED

Schema                         = v12 / PRESERVED
Projection Wire                = v2 / PRESERVED
Handoff Contract               = v1 / PRESERVED
DSH                            = 0.2.2-rc.5 exact
Project Version                = v0.0.0

Real Host Verification         = PASS / 82 checks / 0 failures
Real Restart Verification      = PASS
Actual Sidekick Request        = PASS / raw capture preserved
Packed Verification            = PASS

Closeout Changed-code Coverage = CLEAN / exact 100% ×4
Cumulative B1-A Coverage       = CLEAN / exact 100% ×4
Historical Regression          = PASS
Engineering Verification       = PASS / pnpm verify:all exit 0

B1-B Technical Readiness       = READY FOR SCOPED PLANNING
B1-B Authorization             = NOT AUTHORIZED
B1-B～E / M8-B2～G              = NOT STARTED
G8                             = NOT RUN
```

本文是 Closeout 的验收与证据入口。它不替代原 B1-A 报告；原报告保留其历史验收事实，post-acceptance findings 与整改结果由本文承接。

## 2. FR-01 — Actual Sidekick Request

** verdict = PASS。**

永久 Oracle：`tests/native/m8-b1-a-closeout.spec.ts` → `runs a real scripted Sidekick request on the native Lead route inherited at freeze time`。该测试通过真实 native harness、真实 Agent/tool/handoff 流程和 scripted mock provider 发起 Lead delegate、Sidekick execution、completion delivery 三个请求，并断言第二个请求不是 Lead Session、且使用 freeze 时继承的 route。

原始 capture：`evidence/m8-b1-a-closeout/fr01-sidekick-request-capture.json`，SHA-256 `dcb2301a74280fd3650ba8dbcc7c421e07f579f443c5b2c95a83cbfc5f264a85`。关键内容：

```json
{
  "sidekickRequest": {
    "provider": "mock",
    "model": "mock-lead-user",
    "reasoningEffort": "high",
    "sessionId": "fusion-sidekick-2af54efc-be80-47b0-9b99-008c00160c62"
  }
}
```

三个请求的 session 顺序为 Lead → Sidekick → Lead completion delivery；Sidekick 的 provider/model/effort 为 `mock / mock-lead-user / high`，正是 freeze boundary 继承的 native Lead route。对应运行日志：`fr01-sidekick-request-vitest.log`，SHA-256 `1568d5984f315b161c1b44f03fb36e6cff32e867137816c88205ea1663bd725f`。该证据不是 SQLite row、projection、Lead request 或模拟 Activation 返回值。

## 3. FR-02 — Interrupted Initialization Recovery

** verdict = PASS WITH RECORDED LIMITATIONS。**

永久 Oracle 均位于 `tests/native/m8-b1-a-closeout.spec.ts`；最终 targeted log 为 `evidence/m8-b1-a-closeout/closeout-final-targeted-vitest.log`（10/10 PASS，SHA-256 `b71c97f820550e3dd3bfa981c5af3eac01582fa304a37c6a741123a0db60bb5d`）。

| 窗口 / 分类 | 证据 | 结果 |
| --- | --- | --- |
| intent 持久化后、native select 前中断 | `recovers the pre-native-write interruption window from the persisted intent rather than changed defaults` | PASS。故障注入在 native select 前中断；真实 SQLite 与 native JSONL image 被重新挂载恢复；恢复使用原 `mock-lead-before-write/medium` 与 explicit `mock-sidekick-original/low`，不使用恢复前已改变的 defaults |
| native select 后、completion transaction 前中断 | `does not materialize an interrupted initialization as if it were a legacy Session` | PASS。completion transaction 内注入 Sidekick freeze failure，SQLite rollback 后无 partial route rows/completion；恢复仍按 persisted explicit `mock-sidekick-explicit` 完成，不被 changed default 冒充 |
| completion transaction 成功后重新绑定 | `keeps a completed initialization frozen when a post-commit observation failure interrupts binding` | PASS。completion 已存在时 post-commit observation failure 不导致重复初始化；rebind 后 freeze 保持 |
| recovery 前 deployment default / native state 变化 | 上述 pre-write 与 post-native-select 两个恢复测试 | PASS。当前 defaults 被显式改变，恢复仍使用 durable intent/native evidence |
| true legacy 与 pending initialization 区分 | `keeps a true legacy Session distinct from pending initialization when recovery audit events are absent` | PASS。删除 initialization events 模拟真正 legacy 后，恢复不生成新 intent/completion、不重写已冻结 rows、不重新应用 changed defaults |
| malformed/pending fail-closed | `refuses recovery of a malformed initialization intent instead of guessing it`、`stays explicitly unconfigured and fail-closed...` | PASS。malformed intent 不猜路由；pending initialization 下 tool execution 被拒绝 |
| 普通 Host restart / real reload | 真实 packed run `2026-12-05T05-43-31-790Z` | PASS。真实 reload 与 Host restart 后 native Lead selection 保持，stale Lead evidence 不回写 |

**证据分类边界**：本轮中断窗口使用真实 SQLite transaction rollback、真实 native JSONL 持久化 image、跨 harness/service lifecycle 的持久化恢复与故障注入异常；它们不是完整 OS-level abrupt-process-crash 矩阵，也不假装等同于 SIGKILL/power loss。完整 abrupt termination、多 Session、多 Lead、并发恢复矩阵仍是 B1-B 正式验收义务。因此 BA-R03 在本授权范围内关闭，但 Recovery 总结论保留该限制。

## 4. FR-03 — Durable Intent Integrity

** verdict = PASS。**

持久化语义已写入 canonical 技术合同：`docs/reference/m2-state-schema.md` §3A 与 `docs/architecture/m8-technical-design.md` 的 Lead 初始化合同。

- `route.initialization-intent` 与 Lead shell/binding 在同一 SQLite transaction 中提交；它由 Fusion Host 所有，是 host-internal recovery evidence，不是 model-facing wire contract，也不是第二套路由权威。
- `route.initialization-completed`、effective Lead evidence、frozen Sidekick route 与相应 route audit 在第二个 SQLite transaction 中原子提交；任一失败则 completion rows/marker 整体不存在。
- completion 存在时初始化不重复执行；只有 intent 无 completion 才按 interrupted initialization 恢复；二者皆无才是 true legacy/absent，并走既有 legacy evidence 兼容路径。
- 恢复只读取 persisted intent，不用当前 deployment defaults 覆盖原始 intent；重复 bind 不重建或改写 intent。
- native `model/selection` 始终是 Lead 当前配置权威；completion 中 `route_overrides.lead` 只保存初始化/历史 evidence。Fusion 不恢复旧 Lead Override 写权威。
- malformed、语义缺失或不可重建的 intent fail-closed；pending initialization 下 business execution 被拒绝，Sidekick 不会在 route 未确定时静默执行错误模型。
- 当前实现没有 audit cleanup/pruning 路径，因此不存在清理破坏 recovery intent 的行为；未来历史治理必须先保护或迁移这些 durable boundary facts。该限制已写入 Schema 参考。
- Fusion 自有初始化/恢复/派生路径不写 native global default；真实 Host timeline 继续验证 GD-B 边界。

## 5. Finding Closure

### BA-R01 — CLOSED / VERIFIED

- 原始缺陷：已有合法 native Lead selection、无 explicit Sidekick default 时，Sidekick 继承输入缺失。
- 修复前 Oracle：`ba-r01-prefix-failure-vitest.log`，SHA-256 `ad471005d9c6ec8f8c94ef50b8f7217ac7548087c733c8a3983f543f929d646b`。
- 修复：completion boundary 重新读取最终有效 native Lead route，并将其作为继承输入。
- 修复后 Oracle：`inherits a pre-existing complete native Lead selection...` PASS；FR-01 真实 Sidekick request 使用同一路由。
- 限制：rc.5 native selection event 无 writer 字段，不能细分用户 UI 与 owner RPC；二者均为合法 writer。

### BA-R02 — CLOSED / VERIFIED

- 原始风险：异步 default resolution 期间 native selection 获胜，但 Sidekick 可能冻结 stale candidate。
- 修复前 Oracle：`ba-r02-prefix-failure-vitest.log`，SHA-256 `7377c39344c01d4cd0453a8d8480c2cb72bb4f7af4678623da602472d0d32532`；实际 stale `mock-lead-default/medium`。
- 修复：在初始化写入决策边界重新扫描 durable native event log；同一最终有效 native route 同时决定是否覆盖与 Sidekick 继承。
- 修复后 Oracle：`freezes Sidekick inheritance from the native selection that wins the initialization race` PASS，freeze 为 `mock-lead-race-user/high`。

### BA-R03 — CLOSED / VERIFIED

- 原始风险：跨存储初始化中断后，shell 被误当作完成初始化或 legacy Session，Sidekick 配置被猜测。
- 修复前 Oracle：`ba-r03-prefix-failure-vitest.log`，SHA-256 `994b5be7fc12acabd7e4b91d782a2e9a56fa7de74cc18b42eb4bed914c87c0ef`。
- 修复：两阶段 durable initialization + completion transaction + pending/malformed fail-closed。
- 修复后 Oracle：FR-02 矩阵全部 PASS。
- 限制：完整 abrupt-process-crash 矩阵留 B1-B；若 native Session log 自身没有任何 durable events，native 层无法 resume，对应 Fusion shell 保守孤立而不冒充 legacy。

## 6. Final Initialization Contract

1. fresh Session 才解析当前 deployment defaults；pending initialization 恢复 persisted intent；completed initialization 不重复执行。
2. explicit Sidekick default 优先；否则继承 completion boundary 上的最终有效 native Lead route。
3. 原生选择在任意竞态窗口获胜；Fusion 不覆盖用户/native writer。
4. deployment-default append 失败时诚实绑定 native fallback 并记录 failed provenance；不重试、不掩盖、不覆盖后续 native 选择。
5. Sidekick 在 completion transaction 中一次性冻结；之后 Lead 变化不重写 Sidekick。
6. 无法可信恢复原始 intent 时 fail-closed，不用当前默认、当前 Lead 或语义不明历史记录猜测。

## 7. Actual Changes

Production：

- `packages/host/src/service.ts`：两阶段初始化/恢复、race boundary 重读、pending execution refusal、actorOf fail-closed、malformed intent fail-closed、窄 initialization audit 查询。
- `packages/host/src/coordinator.ts`：`beginLeadSessionInitialization`、`completeLeadSessionInitialization`、原子 completion transaction、`initializationAuditOf`；legacy `freezeSessionRoutes` 不再承担 initialization provenance。
- `packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts`：initialization audit 窄查询。

Tests：

- `tests/native/m8-b1-a-closeout.spec.ts`：10 个 native closeout oracles。
- `tests/unit/m8-b1-a-closeout-init.spec.ts`：intent parsing / malformed evidence / execution boundary。
- `tests/unit/coordinator.spec.ts`：真实 SQLite transaction rollback 与 durable initialization boundary。

Docs：Closeout report、M2 Schema reference、M8 technical design、原 B1-A post-acceptance record、Evidence Index、Roadmap、AGENTS、Knowledge Notes、Plan/Reference 导航。

未改变：SQLite Schema v12、Projection Wire v2、Handoff Contract v1、DSH `0.2.2-rc.5`、Project Version `v0.0.0`、ordinary Session 合同、Native Lead 当前权威、Fusion Sidekick 权威。

## 8. Coverage / Candidate Identity / Historical Regression

最终 sealed run：`e691a900-2df3-44f8-99ac-8d12952d7052`。

- Full suite：87 files / 807 tests：806 passed / 0 failed / 1 skipped。
- Test execution gate / suite completeness / evidence integrity / formal baseline eligibility：全部 PASS。
- Product source fingerprint：`8e7193cf2abc330107ab25131c1734b1b2bc63a37c63b15736cdc4de1ef53577`。
- Engineering source fingerprint：`cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`。
- Coverage source fingerprint：`52dcd6a46a6f2ab9b18d8e3ae1bfa1f91cd4c4fe41636ed69433211eee6e472e`。
- Test harness fingerprint：`629407802d7f3192bc779e68a0086ef42d74d6ab0f6b5106302b00ff2bc7bdba`。
- Scope manifest fingerprint：`f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69`。
- Coverage configuration fingerprint：`6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e`。
- Lockfile fingerprint：`162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153`。

Closeout incremental base：`3bae4afdf83847ddd4d07d4e69a903b03da66e37`；Cumulative B1-A base：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`。

| 判定 | statements | branches | functions | lines | verdict |
| --- | --- | --- | --- | --- | --- |
| Closeout incremental | 108/108 | 99/99 | 13/13 | 86/86 | CLEAN / exact 100% |
| B1-A cumulative | 176/176 | 144/144 | 19/19 | 137/137 | CLEAN / exact 100% |

Historical object-level regression：PASS；0 regressions / 0 unverified / 0 anomalies；recorded deleted-or-rewritten objects 239。Accepted Baseline、历史 Candidate、Bootstrap Exception、Scope Manifest 未修改；未重新接受 baseline；未新增 coverage ignore；未引用 M8-A-only Bootstrap Exception。

## 9. Engineering / Packed / Real-Host Evidence

`pnpm verify:all` 已完整执行，exit 0；其组成包括 lint、workspace typecheck、build、full test、native composition smoke、pack:check、types:packed、packed smoke。另执行：`pnpm compat:check` PASS、`pnpm coverage:scope` OK、`pnpm docs:check` PASS、`git diff --check` PASS。

真实生产 packed Host run：`evidence/m8-b1-a-real-host/2026-12-05T05-43-31-790Z/`，82 checks / 0 failures。生产 tarball SHA-256 `d385803a864c57b67a9efebd058b2078033cb591298a4e321b30918cdde6afda`，479,200 B / 114 members；client JS SHA-256 `a757ce4bb197adf6844a73d57a572692d3bbb80e74941ef877db85b7cde3097c`。真实 reload 与真实 Host restart 后 native `mock-lead` 保持；三次真实 scripted main requests 均为 `mock/mock-lead/medium`；stale durable Lead evidence 未被使用；zero real paid provider requests；probe remove 后 native surface 恢复；browser/host cleanup 均 VERIFIED_CLEAN。

生产源码在 real-Host run 后未再改变；后续只有 test-only recovery oracle 与 Markdown 收尾。因此 real-Host packed evidence 与最终生产候选身份一致。Coverage sealed run `e691a900…` 是最终 test-inclusive 候选身份。

## 10. Evidence Preservation

- 修复前反例：`evidence/m8-b1-a-closeout/ba-r01-prefix-failure-vitest.log`、`ba-r02-prefix-failure-vitest.log`、`ba-r03-prefix-failure-vitest.log`。
- FR-01 raw capture：`fr01-sidekick-request-capture.json` + vitest log。
- FR-02 targeted final log：`closeout-final-targeted-vitest.log`。
- Real-Host：`evidence/m8-b1-a-real-host/2026-12-05T05-43-31-790Z/`（run.json、mapping/restart observations、capture analysis、fusion state、patch timeline、host/browser cleanup、apparatus）。
- Coverage：`coverage/run-manifest.json` 与对应 sealed reports。
- 证据仍按仓库惯例作为 gitignored 本地证据保存；未伪造外部归档。

## 11. Remaining Obligations

B1-B 仍必须完整验证真实 Lead/Sidekick Activation、Batch lifecycle、Continuation、Handoff、Recovery、多 Lead/多 Session、并发隔离、native `/model` popup 矩阵、GD-B 完整矩阵、实际请求与历史执行证据对照，以及完整 abrupt-process-crash 恢复矩阵。Agent Team 等第三方模型菜单兼容仍属 B1-C。本 Closeout 不标记 M8-B1 整体完成，不授权 B1-B。
