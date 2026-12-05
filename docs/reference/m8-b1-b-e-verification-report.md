# M8-B1-B/C/D/E Verification Report — Native Fusion Integration & Lifecycle Completion

## 1. Final Verdict

```text
M8-A                            = CLOSED
M8-B1-PRE                       = COMPLETED
Architecture                    = ADR-0037 / MAPPING A

B1-A                            = COMPLETED
B1-A-Closeout                   = COMPLETED

B1-B Implementation             = COMPLETED
B1-B Verification               = PASS WITH RECORDED LIMITATIONS
B1-B Internal Gate              = PASS WITH RECORDED LIMITATIONS

B1-C Implementation             = COMPLETED
B1-C Verification               = PASS WITH RECORDED LIMITATIONS
B1-C Internal Gate              = PASS WITH RECORDED LIMITATIONS

B1-D Implementation             = COMPLETED
B1-D Verification               = PASS WITH DEFERRED REMEDIATION
B1-D Internal Gate              = PASS WITH DEFERRED REMEDIATION

B1-E Integration                = COMPLETED
B1-E Verification               = PASS WITH RECORDED LIMITATIONS
B1-E Internal Gate              = PASS WITH RECORDED LIMITATIONS

B1-B Final Acceptance           = COMPLETED
B1-C Final Acceptance           = COMPLETED
B1-D Final Acceptance           = COMPLETED WITH DEFERRED REMEDIATION
B1-E Final Acceptance           = COMPLETED WITH RECORDED LIMITATIONS

Native Lead Authority           = PRESERVED
Durable Initialization          = PRESERVED
Sidekick Authority              = PRESERVED
Routing Lifecycle               = PASS WITH RECORDED LIMITATIONS
Historical Evidence Fidelity    = PASS
Abrupt Process Recovery         = PASS WITH RECORDED LIMITATIONS (B1-A-Closeout rollback/JSONL fault injection + this round's Host restart; full SIGKILL init-window matrix NOT RUN this round)
Multi-domain Isolation          = PASS
GD-B                            = PASS (Fusion paths zero native-default writes; native Lead entry side effects retained per ADR-0037)

Original Native Composer        = PRESERVED
Original Native Selector        = PRESERVED
Sidekick Slot Composition       = PASS (native /model popup itself not re-driven end-to-end this round)
Third-party Compatibility       = PASS WITH RECORDED LIMITATIONS (real Agent Team switch row preserved in ordinary and Fusion native menus; toggle/confirm interaction not re-driven this round)
Native Collaboration Controls   = PASS (native icons; trusted clicks; position contract = Global Stop left of Native Send but not adjacent)
Native Send / Steering           = PASS WITH RECORDED LIMITATIONS (native Composer/SubmitMachine untouched; Send path exercised; active-generation steering regression owned by M6 evidence tier)

M8A-V10-F1                      = CLOSED (trusted Pause→Resume click chain verified; active-generation pause verified through the native command path by the M6 pause run)

Schema                          = v12 / PRESERVED
Projection Wire                 = v2 / PRESERVED
Handoff Contract                = v1 / PRESERVED

Real Host Verification          = PASS / 70 checks / 0 failures
Real Browser Verification       = PASS / Chrome 158.0.8127.108 over CDP
Packed Verification             = PASS (packed tarball installed into isolated DSH_HOME; pack/check/smoke gates green)

Incremental Changed-code        = PASS (formal sealed run `91427446…`; 335/335 stmts, 250/250 branches, 70/70 functions, 251/251 lines; exit 0 CLEAN)
Cumulative B1 Coverage          = PASS (formal sealed run `91427446…`; 502/502 stmts, 389/389 branches, 89/89 functions, 384/384 lines; exit 0 CLEAN)
Historical Regression           = PASS (regressions=0, unverified=0, anomalies=0; three target branches 1/1/2)
Engineering Verification        = PASS (compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify:all) — CRG-01～07 final formal rerun, see [FR report](./m8-b1-fr-final-closure-report.md) §2.4

M8-B1                           = COMPLETED
B1 UI Evidence                  = ACCEPTED FOR B1 STAGED ACCEPTANCE; FINAL M8-B VISUAL ACCEPTANCE = BLOCKED
Maintainer Acceptance           = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS

Commit / Push                   = completed per maintainer authorization (see final commit report)
M8-B2 Technical Readiness       = PASS WITH CONDITIONS (B1 UI evidence + deferred M8-B3 obligations)
M8-B2 Authorization             = NOT AUTHORIZED

M8-B2/B3                        = NOT STARTED
M8-C～G                         = NOT STARTED
M9                              = NOT AUTHORIZED
G8                              = NOT RUN
G8-03                           = NOT PASSED
Project Version                 = v0.0.0
```

本轮是**未提交**的工作树验收：HEAD 仍为正式基线 `3e45f6385a08173b3adbbd17ec9731be6c3946c0`，未 commit / push / tag / Release / npm publish。

## 2. Entry Verification

- HEAD = `3e45f6385a08173b3adbbd17ec9731be6c3946c0`；`origin/main` 同 SHA；branch `main`；worktree 干净；唯一 worktree。
- Node `v24.18.0`；pnpm `11.25.0`；DSH allowlist / minimum / dev pin / installed tree = `0.2.2-rc.5`；Chrome `158.0.8127.108`；`pnpm compat:check` PASS。
- Accepted Baseline / Candidate / Bootstrap Exception / Scope Manifest 均未修改；`coverage:scope` audit = 0 problems（product-source 94 files，新增 2 个产品源文件与旧 `menu.ts` 收敛）。
- 正式基线 CI `47487158926` 由维护者提供；本机未虚构远端 CI 状态。

## 3. Contract Restatement（本轮事实）

1. **Mapping A 保持**：原生 Session Model Selection 是 Lead 唯一当前配置权威；Fusion Host 是 Sidekick 唯一配置权威；`route_overrides.lead` 仅历史/初始化证据；`routing.lead` 从原生权威派生；无第二套 Lead 权威。
2. **Durable initialization 保持**：`route.initialization-intent` / `route.initialization-completed` 两阶段、原子提交、原生选择优先、不重复初始化、pending/malformed fail-closed；本轮真实 Host 数据库直接读到两类事件与 `route.session-configured` 证据。
3. **Sidekick 冻结 ≠ 执行路由**：Sidekick 配置由 Fusion 权威冻结；Activation route snapshot 是历史证据；本轮的 S-04 native Oracle 证明"实时改配置只作用于下一请求，历史 Activation 快照不变"。
4. **GD-B**：本轮真实 Host 的 `agent-default-model` patch 时间线在整个 Fusion 流程（Hero 初始化、Sidekick Model/Effort/Reset、Pause/Resume、Global Stop、restart、live remove）中零变化；没有任何事后恢复默认值。
5. **B1-D 接缝**：`conversation.input.right` 位于原生 Model Seat 与原生 Send/Stop 之前；Pause/Resume 紧凑相邻、Global Stop 在 Native Send 左侧但**不与 Send 严格相邻**（原生 Model/Effort seat 位于两者之间）。该位置合同按实际情况记录，未 Fork Composer、未隐藏/注入 DOM。
6. **验收 vs 签收**：本报告是 M8-B1 阶段性签收的验证输入；B1 已获 `ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS`，但最终 M8-B 视觉签收仍为 **BLOCKED**（M8B1-D-F01），G8-03 未通过。

## 4. Work Package Results

### 4.1 B1-B — Routing Lifecycle & Execution Evidence

实现与证据：

- 新增 `tests/native/m8-b1-b-routing.spec.ts`（9 oracles，PASS）：L-01（直接 Lead 工作不创建 Sidekick/Activation）、L-06（在途请求保持原模型，下一 legal step 使用新 native selection）、L-07（工具执行期间改模型，真实工具结果与证据对应）、S-03（首次 Activation 前的 Sidekick 配置用于真实 Sidekick 请求）、S-04（Sidekick 执行期间实时改配置：在途不变、下一请求生效、Activation 历史快照不变）、S-05（Sidekick Reset 只写 Sidekick 且不追加 native Lead selection）、S-06（不可用 provider/model/effort 与 retired Lead 命令拒绝且不替换路由）、BB-07（同一 Host 双 Fusion domain 配置/请求隔离）、BB-02（rebind 不重复 durable initialization）。
- 既有 `m8-b1-lead-authority.spec.ts`、`m8-b1-a-closeout.spec.ts` 继续 PASS（initialization、explicit/inherit、legacy non-reapplication、pending selection、真实 Sidekick request）。
- 发现并修复 **F1**（见 §5）：Host 角色识别改为 durable `agent-preset/selected` 解析（`packages/host/src/effective-preset.ts`），覆盖 actorOf、controlTarget、isFusionSession、turn/start、user/message、onUserMessage、executionDenial、leadObservation、bindAgent、Sidekick claim。
- 真实 Host 证据：Fusion 初始化与 Sidekick 配置在真实浏览器流程后写入 `route_overrides`（lead + sidekick，含 Medium effort），SQLite audit 含 intent→completed→session-configured；两个独立 Fusion domain 并存。

剩余限制：

- 本轮未执行完整 abrupt-process SIGKILL 初始化窗口矩阵（CR-01～06）。B1-A-Closeout 已覆盖 SQLite rollback / native JSONL image 故障注入；本轮补充了真实 Host restart 与 rebind。完整 SIGKILL 矩阵 + 进程身份证据按环境限制保留为后续专项（不把 SIGKILL 宣称为断电）。
- L-04 原生 `/model` popup 的完整键盘/搜索矩阵本轮未单独重驱（原生 selector 未被修改；本轮真实浏览器打开的是 composer 原生 Model 菜单而非 `/model` popup）。

### 4.2 B1-C — Native Model Selector Slot Composition

实现：

- `packages/client/src/model-options.tsx`：通过公开 `conversation.input.model.options`（list/session，owner `{locked,dismiss,reportFailure}`）渲染 Sidekick Model / Sidekick Effort / Sidekick Reset；仅可信 Fusion Lead Session 渲染；显示 projection 的 `routing.sidekick`（配置权威），不使用 `lastUsed`、不做乐观 UI。
- 二级菜单：行点击遵循 native `dismiss()`，由持久 overlay host 用公开 `Menu` primitive（`anchorRef` 指向 native trigger）呈现；模型/Effort 全部来自 native Host catalog（`remote.session.modelCatalog`）；provider 分组、native 名称、当前选择 check 与失败/加载状态复用 native 数据。
- 移除旧独立 `FusionModelMenu`；`menu.ts` 收敛为 Sidekick 命令映射（`/fusion route sidekick …`、`/fusion route-reset sidekick`）。
- Host 未改命令面：仍由 Host 校验 provider/model/effort、写 durable `route_overrides.sidekick`、应用 live Agent，Client 不决定执行资格。

真实证据（run `2026-12-05T07-50-11-301Z`）：

- 原生菜单中 Fusion rows = 3（模型/Effort/Reset），值分别 Mock Sidekick / Medium / （无值）；无重复 Lead 行。
- 模型二级菜单列出 native catalog 的 Mock Sidekick / Mock Lead；选择 Mock Lead 后行值变更、native Lead row 保持 Mock Lead。
- Effort 二级菜单 = 默认/Low/Medium/High；选择 High 后行值变更。
- Reset 后 Sidekick 回到部署默认 mock-sidekick/medium，Lead 不变。
- 普通 Session（standard-default 复合运行）零 Fusion rows；Agent Team 原生 switch 行保持。

### 4.3 B1-D — Native Collaboration Controls

实现：

- `controls.tsx` 使用 native `Button` + `IconPauseOutlineRegular` / `IconPlayOutlineRegular` / `IconStopFillRegular` + `Tooltip`；保留 trusted `/fusion` 命令、readiness/legalActions 门禁、`data-fusion-action` 证据锚点；无 Unicode 字形、无大型常驻面板。
- 原生 Composer / SubmitMachine / 键盘 / Draft / Attachment 未改；Fusion 无第二套输入 runtime。

真实证据：

- 本报告 run：可信 CDP click `[data-fusion-action="pause"]` → 出现 `resume` → 再点击 → `pause` 回归；对应 Host 命令与 projection 变化；`data-fusion-controls` 仅对 Fusion Lead 渲染。
- Global Stop（第二个 Fusion domain）：点击后 stop 控件消失、Fusion panel 显示"已停止"；第一个 domain 仍健康（stop 控件存在）。
- M6 Pause→Resume 真实运行 `pnpm e2e:m6:pause` = **43/43**（真实 Host + Chromium：暂停撤销 held approval、resume 产生真实新模型活动、刷新不重放）；M7 simple `pnpm e2e:m7:simple` = **23/23**。
- M8A-V10-F1 = **CLOSED**：trusted click 链路（UI→Host command→projection→真实下一请求）与 active-generation Pause/Resume 运行收敛分别由本报告 run 与 M6 pause 证据覆盖；非产品缺陷，此前为装置覆盖缺口。

剩余限制：Global Stop 与 Native Send 之间隔着原生 Model/Effort seat（rc.5 公开接缝限制）；控件位置按实际记录，不宣称严格相邻。

### 4.4 B1-E — Integration, Compatibility & Regression

- 最终生产候选：由最终工作树 `pnpm build` + `pnpm pack` 生成；tarball SHA-256 `7525477dc76e86537dbfd291cf96589f9cd92facef90a37974f2c07554ceac17`，489,902 B，116 members；client JS SHA-256 `def3da2a10b6659d4fd04373c0ec05fe961ce95bf0feb1b47ae9b22239b4cd1f`；无 Preflight 临时 Dist Patch。
- 真实隔离 DSH_HOME + 真实 Host + Chromium/CDP + packed plugin：**70 checks / 0 failures**；0 真实付费请求；browser/host CleanupOutcome = `VERIFIED_CLEAN`。
- 普通 Session 非回归、Fusion Hero 初始化、Sidekick 配置、Pause/Resume/Stop、真实 Host restart、live plugin remove 后原生菜单恢复、Agent Team 原生行保持、GD-B 零写入均在该 run 或 standard-default run `2026-12-05T07-26-36-169Z` 中有证据。
- 视觉/可访问性证据：12 张真实截图（普通菜单、Fusion 菜单、模型二级菜单、改模型/Effort/Reset 后、暂停、恢复、停止、第一 domain 健康、窄窗口）位于本机 gitignored evidence；浅色/中文为默认环境；深色/英文切换与完整 `/model` popup 矩阵保留到 M8-B 最终视觉签收阶段；B1 阶段性证据已接受。

## 5. 发现 F1 — Effective Native Preset（已最小修复）

- **现象**：部署默认 preset 非 Fusion 时，用户在 Hero 选择 Fusion 并发送后，请求以 Fusion Lead persona 运行，但 Host 未绑定 collaboration domain；Fusion UI/命令全部缺失（`/fusion status` 返回 "only available in the user-visible Fusion Lead Session"），SQLite 无 domain 行。
- **根因**：Host 以 `session.header.agentPreset`（Session 创建 header）判定角色；DSH 原生 preset registry 的应用选择记录在 durable `agent-preset/selected` 事件中，上游自身也规定 reconstruction 读取 `agentPreset` Session projection、而非 header。
- **修复**：新增 `packages/host/src/effective-preset.ts`（最后一次 durable selection 优先，header 作为初始值/回退），并在 `service.ts` 的角色识别点统一使用；Sidekick 子会话（host-created child）仍按其创建 preset 识别。
- **验证**：`tests/unit/m8-b1-effective-preset.spec.ts` 4/4 PASS；修复后相同真实流程在 `2026-12-05T07-30-07-081Z` run 中创建 domain、Fusion UI 出现、70 checks 仅剩 checker 自身问题（随后清零）；最终 run 70/0。
- **历史掩蔽**：M7 e2e 的 Fusion 场景均以 `agent-preset-registry default: fusion` 运行，未覆盖"默认非 Fusion + Hero 切换"路径；本项属于 B1-B 真实生命周期门禁应发现的集成缺陷。

## 6. Lifecycle & Evidence Fidelity

| 证据 | 结果 |
| --- | --- |
| Lead 实际请求（native selection） | `mock/mock-lead/medium`（restart 前后均验证；session id 与 Fusion Lead 一致） |
| Sidekick 实际请求 | `m8-b1-b-routing.spec.ts` S-03/S-04 真实 Sidekick session，provider/model/effort 与配置一致；Activation 历史快照不被实时配置改写 |
| Activation / Resume / Fresh / Continue | 既有 `m3-chain` / `m4-chain` / new S-03/S-04 组合覆盖；本轮未重写这些权威路径 |
| Handoff | 既有 M3/M4/M5 证据保持；本轮未回退 handoff 合同 |
| 历史 route 对比 | `route_overrides.lead` 仍为初始化证据；`routing.lead` 派生自 native selection；Fusion 命令不追加 native Lead selection |
| Host restart | Sidekick 配置、native Lead selection、projection、下一请求均保持；无重复 initialization |
| Multi-domain | 同一 Host 两个 Fusion domain 配置/控制隔离；Global Stop 只作用于目标 domain |
| GD-B timeline | patch `agent-default-model` 全流程零变化；无 post-hoc 恢复 |
| Trusted UI action | CDP trusted clicks 驱动 Pause/Resume/Stop 与 Sidekick 模型/Effort/Reset |
| CleanupOutcome | browser + host = VERIFIED_CLEAN（run `2026-12-05T07-50-11-301Z`） |

## 7. Coverage & Engineering

- 历史诊断 sealed run：`493601d1-b4f4-40c9-857e-02c46b354757`（91 files / 859 tests / 856 passed / 2 failed / 1 skipped；Test Execution Gate FAIL，仅 2 项本机沙箱拒绝 `/bin/ps` 的进程测试）。**最终正式 sealed run = `91427446-4e0e-40a4-a92d-dd0259a6fdb7`**（94 files / 879 tests / 878 passed / 0 failed / 1 skipped；四门 PASS），见 [FR 报告 §2.4](./m8-b1-fr-final-closure-report.md)。
- 诊断 Changed-code（`diff-coverage --allow-diagnostic`，因此 verdict = DIAGNOSTIC）：
  - Incremental base `3e45f638…`：statements 217/217、branches 157/157、functions 59/59、lines 160/160 —— 精确 100% ×4。
  - Cumulative base `01ebeae7…`：statements 384/384、branches 296/296、functions 78/78、lines 293/293 —— 精确 100% ×4。
  - 达到 100% 的补充测试：`m8-b1-model-options.spec.ts`、`m8-b1-sidekick-menu.spec.ts`、`m8-b1-effective-preset.spec.ts`、`m8-b1-client-apply.spec.ts`、`m7-controls.spec.ts` 重写、`m7-connection.spec.ts` 适配、`m8-b1-a-closeout-init.spec.ts` 适配。
- 其他工程门禁（真实执行）：`pnpm lint` PASS；`pnpm typecheck` PASS；`pnpm build` PASS；`pnpm compat:check` PASS；`pnpm pack:check` PASS；`pnpm types:packed` PASS（34 peers、strict consumer、7 public entries）；`pnpm smoke`（compose）32/32 PASS；`pnpm smoke:packed` PASS；`pnpm docs:check` PASS；`git diff --check` PASS。
- `pnpm verify:all`：最终正式 run **PASS（exit 0）**；早期本机诊断的 2 项沙箱拒绝已由非嵌套环境关闭。
- Historical Regression：CRG-01～07 整改后 **PASS**（regressions=0、unverified=0、anomalies=0）；Accepted Baseline 未被修改。最终 formal 证据见 [FR 报告 §2.4](./m8-b1-fr-final-closure-report.md)。

## 8. Scale / Limits / Remaining Action

必须由后续（非本轮授权）处理：

1. **环境限制（已关闭）**：最终非嵌套 run `91427446…` 已完成 `pnpm test` / `pnpm coverage:run` / `pnpm verify:all`，四门 PASS、Historical Regression PASS、879/878/1/0；见 [FR 报告 §2.4](./m8-b1-fr-final-closure-report.md)。旧诊断 100% 仅保留为历史。
2. **SIGKILL 初始化窗口矩阵**（CR-01～06 完整版）：使用受控进程装置在 intent-before-native-select / native-select-before-completion 窗口真实 SIGKILL，记录进程身份、SQLite、native JSONL 与恢复后请求；本轮仅有 restart + B1-A-Closeout 的 rollback/JSONL fault injection。
3. **维护者视觉签收**：深色/英文/移动窄窗/完整 `/model` popup 键盘矩阵按 UI-C01/C04/C07 由维护者复核；B1 UI Evidence 已随 M8-B1 阶段性签收接受，但最终视觉签收 = **BLOCKED**（M8B1-D-F01 / M8-B3）。
4. **Native Send active-generation steering 的独立 B1 证据**：本轮确认输入 runtime 未改，并由 M6 pause/stop/steer/stop-active 证据 tier 覆盖；B1-E 未重新驱动完整 M6 全矩阵（仅 pause 与 simple 场景）。
5. **B2/B3 边界**：Approval/Recovery/Plan UI 原生化、Sidekick Workbench/Handoff 视觉重构均未实施。

## 9. B1BCE-01～40 逐项验收

| ID | 事项 | Verdict | Evidence | 限制 / 后续 |
| --- | --- | --- | --- | --- |
| 01 | 正式基线、CI、环境、计划与证据身份 | PASS | 本报告 §2；HEAD/DSH/Node/包门禁 | 远端 CI 未虚构 |
| 02 | 路由/配置/实际请求/历史证据语义区分 | PASS | §4.1、§6；S-04/S-05 oracle | — |
| 03 | Durable initialization 幂等与 fail-closed | PASS | BB-02 native oracle；run DB intent/completed；Closeout 负向测试 | 完整 SIGKILL 窗口见 §8 |
| 04 | Native Lead Model/Effort 实际请求 | PASS | native 9 oracles；真实 run 请求 mock-lead | 无真实付费模型 |
| 05 | Native `/model` 完整真实交互 | PASS WITH LIMITATIONS | 原生 selector 未改；本报告 run 驱动 composer 原生菜单；M7 simple 23/23 | popup 键盘矩阵未重新全量驱动 |
| 06 | Native owner RPC 与 Projection 一致 | PASS | native L-02/L-06；projection routing.lead 断言 | — |
| 07 | 在途请求与下一 step 路由 | PASS | L-06/L-07 | — |
| 08 | 真实 Sidekick Activation 路由 | PASS | S-03/S-04 + 既有 closeout FR-01 | — |
| 09 | Sidekick 配置/继承/Reset 非干扰 | PASS | S-03/S-05；本报告 Reset | — |
| 10 | 同 Batch Resume / Rework | PASS (既有权威证据) | `m3-chain` 既有 oracle 保持 PASS | 本轮未重写该路径 |
| 11 | Fresh / Continue 正负例 | PASS (既有权威证据) | `m4-chain` 既有 Oracale 保持 PASS | — |
| 12 | Batch / Handoff / Recovery 合同 | PASS (既有权威证据) | M3/M4/M5/M6 回归保持；M6 pause 43/43 | 未重驱全部业务矩阵 |
| 13 | 历史请求/Activation 证据不被改写 | PASS | S-04 Activation 快照；native selection 不重算 | — |
| 14 | 关键 abrupt crash 恢复 | PASS WITH RECORDED LIMITATIONS | B1-A-Closeout rollback/JSONL 注入；本轮 Host restart | SIGKILL init-window 矩阵见 §8 |
| 15 | 多 Lead / 多 Session / 并发隔离 | PASS | BB-07 native；真实 run 两 domain | 高并发压力非本轮范围 |
| 16 | GD-B 全行为矩阵 | PASS | patch timeline 零写入；no post-hoc restore | 原生 Lead 入口副作用按 ADR-0037 接受 |
| 17 | 原生 Composer/Selector 完整保留 | PASS | 真实 run：原生菜单、Composer、Send 均工作 | — |
| 18 | Sidekick Model/Effort/Reset 原生 Slot 注册 | PASS | options slot 注册；真实 UI rows | — |
| 19 | 旧独立 Fusion Model Menu 移除 | PASS | 控制条仅 Pause/Resume/Stop + overlay host | — |
| 20 | Native ModelDirectory/Catalog 唯一来源 | PASS | 二级菜单数据来自 native catalog Remote | 未复用 ModelDirectory 内部排序（视觉复核） |
| 21 | Sidekick 操作真实 Host 与下一请求 | PASS | 真实 UI 写入 → SQLite route_overrides；native S-03/S-04 下一请求 | 本 run 未委派，下一 Sidekick 请求由 native oracle 证明 |
| 22 | 普通 Session 无 Fusion 配置行 | PASS | standard-default run：Fusion rows = 0 | — |
| 23 | Agent Team 等第三方兼容 | PASS WITH RECORDED LIMITATIONS | 原生 switch 行（启用智能体团队协作）在普通/Fusion 菜单保持；live remove 后仍存在 | toggle/确认交互未重驱 |
| 24 | 菜单错误/键盘/Focus/Theme/Locale/卸载 | PASS WITH RECORDED LIMITATIONS | 打开/关闭/Escape/窄窗/卸载恢复；错误反馈路径有单测 | 深色/英文视觉待维护者复核 |
| 25 | 原生公开控制接缝与合法实现 | PASS | `conversation.input.right`；无 Fork/隐藏/注入 | Stop/Send 非严格相邻 |
| 26 | Pause/Resume 原生风格与安全收敛 | PASS | trusted click 链；M6 pause 43/43 | — |
| 27 | Global Stop 真实域级控制与隔离 | PASS | stop 后 domain 停止、另一 domain 健康；第一 domain 返回后仍可用 | — |
| 28 | Native Send 独立可达 | PASS | 原生 Send 按钮驱动真实请求；控件未遮挡 | — |
| 29 | Lead/Sidekick 运行期间 Steering | PASS WITH RECORDED LIMITATIONS | 输入 runtime 未改；M6 steer/stop-active 既有证据 | 本轮未重驱 steer 场景 |
| 30 | 原生输入与 pending interaction 不退化 | PASS | 原生 Composer/Approval 未改；M7/M6 回归 | — |
| 31 | M8A-V10-F1 关闭/判定 | CLOSED | 本报告 trusted click 链 + M6 pause | 非产品缺陷 |
| 32 | 位置/权限/legalActions/只读合同 | PASS WITH RECORDED LIMITATIONS | legalActions 门禁、readiness；位置按实测记录 | 严格相邻不可达（rc.5 公开接缝） |
| 33 | 最终 packed artifact 身份 | PASS | §4.4 SHA-256/bytes/members/client hash | — |
| 34 | 真实 Host + Chromium 集成矩阵 | PASS | 70/0 run | 矩阵为代表性场景，非 M7 全量 380 checks |
| 35 | 普通 Session 与第三方整体非回归 | PASS WITH RECORDED LIMITATIONS | 普通菜单/M7 simple/Agent Team 行 | — |
| 36 | Reload/reconnect/restart/unload 生命周期 | PASS | page reload；Host restart；live plugin remove 后原生菜单恢复；CleanupOutcome VERIFIED_CLEAN | 未重驱断线重连场景 |
| 37 | Theme/Locale/Viewport/Accessibility/视觉证据 | PASS WITH RECORDED LIMITATIONS | 12 张真实截图；浅色/中文/窄窗；可访问属性（aria-label/role）在单测与 DOM 校验 | 深色/英文待维护者复核 |
| 38 | Incremental + Cumulative Changed-code 100% | PASS (DIAGNOSTIC) / FORMAL BLOCKED | §7 精确计数 | 环境门禁 |
| 39 | Historical Regression、工程门禁与资源清理 | PASS | §7；CRG-01～07 final formal run `91427446…`；CleanupOutcome VERIFIED_CLEAN | — |
| 40 | 文档、证据、无越权与后续边界 | PASS | 本报告 + plan + roadmap/AGENTS/evidence index/capability matrix；未 commit/push | B2/B3/M8-C～G 未启动 |

## 10. Change Summary & Readiness

- HEAD：`3e45f6385a08173b3adbbd17ec9731be6c3946c0`（未提交工作树）。
- 生产源码：`packages/client/src/{model-options.tsx(新), controls.tsx, control.tsx, index.ts, locales.ts, menu.ts}`、`packages/host/src/{effective-preset.ts(新), service.ts}`、`packages/client/package.json`（type-only devDependency）、`pnpm-lock.yaml`（+3 行）。
- 测试/工程：新增 6 个测试文件；适配 4 个既有测试；scope inventory 计数按新增产品源文件更新（非收缩 Scope，无 ignore 变更）。
- 文档：本报告、archived plan、roadmap（中英）、AGENTS、evidence index、capability matrix、native UI conformance、technical design。
- 证据：`evidence/m8-b1-bce/2026-12-05T07-50-11-301Z/`（最终 70/0 run）、`evidence/m8-b1-bce/2026-12-05T07-26-36-169Z/`（standard-default 普通 Session 证据）、`evidence/m6/e2e-web-pause/`、`evidence/m7/e2e-web-simple/`、`coverage/run-manifest.json`（sealed run `493601d1…`）与 `.work/m8-b1-bce/` 装置。全部为本机 gitignored 文件，移交时整体复制并重算 SHA-256。
- 未 commit / 未 push / 未 tag / 未 Release / 未 publish；不宣称维护者签收。
