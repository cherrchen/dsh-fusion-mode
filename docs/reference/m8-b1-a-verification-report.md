# M8-B1-A 验证报告 — Native Lead Authority & Persistence

> **状态**：**B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-05）**。维护者已原则上接受本轮实现及验证结果；本报告同时记录 AR-A01～06 提交前核查。权威架构仍是 [ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)；实施计划已归档至 [2026-12-04-m8-b1-a-native-lead-authority](../plans/completed/2026-12-04-m8-b1-a-native-lead-authority.md)。

## 1. 总体判定

```text
M8-A                            = CLOSED
M8-B1-PRE                       = COMPLETED
Architecture Decision           = ADR-0037 ACCEPTED
Selected Architecture           = MAPPING A

B1-A Entry Gate                 = PASS
B1-A Implementation             = COMPLETED
B1-A Verification               = PASS WITH RECORDED LIMITATIONS
Maintainer Acceptance           = ACCEPTED WITH RECORDED LIMITATIONS

Native Lead Authority           = PASS
Legacy Lead Override            = PASS（保留为历史/初始化证据，不回写）
Lead Initialization             = PASS
Initialization Provenance       = PASS WITH LIMITATIONS
Lead Command Retirement         = PASS
Derived Routing Projection      = PASS
Cold Session Semantics          = PASS（unknown/null）

Fusion Sidekick Authority       = PASS
Sidekick Freeze Compatibility   = PASS
Historical Evidence Fidelity    = PASS
GD-B Internal Isolation         = PASS WITH LIMITATIONS

Schema                          = v12 / PRESERVED
Projection Wire                 = v2 / PRESERVED
Handoff Contract                = v1 / PRESERVED

ARCH-03 Production Remediation  = COMPLETED FOR B1-A AUTHORITY SCOPE

Real Host Verification          = PASS（82/82）
Packed Verification             = PASS（同一生产候选 tarball）
Changed-code Coverage           = PASS（四项精确 100%）
Historical Regression Gate      = PASS
Engineering Verification        = PASS

Commit Readiness                = AUTHORIZED FOR COMMIT
B1-B Technical Readiness        = READY FOR SCOPED PLANNING / NOT AUTHORIZED

B1-B～E Implementation          = NOT STARTED
M8-B2～G                        = NOT STARTED
G8                              = NOT RUN
Project Version                 = v0.0.0
```

**限制口径**：B1-A 的 Authority/Persistence 硬 Oracle 已执行；真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项仍是 B1-B。rc.5 的原生 `model/selection` 事件没有 writer 字段，因此 `pre-existing-native-selection` 不能继续细分“用户 UI 选择”与“owner RPC 选择”；二者同为合法 Native Lead Authority，不影响优先级或持久化结论。生产 packed run 重新验证了原生 Composer Model Selector 与 owner RPC；原生 `/model` popup 的完整交互矩阵沿用 B1-PRE 原生能力证据，列入 B1-B 回归义务，不作为 B1-A 已通过项。

## 2. 入口门禁（B1AE-01）

- 正式基线：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`（`main`，实施开始与最终 HEAD 均为该 commit；全部改动在未提交 worktree）。
- GitHub Actions Run `47354505740`：attempt 3，`conclusion=success`；`verify (0.2.2-rc.5, macos-latest)`、`ubuntu-latest`、`ubuntu-22.04`、`releases`、`gate` 均 success。早期 macOS cancelled / gate failure 由原工作流重跑补齐，未被当作成功或测试失败。
- 本机：Node `v24.18.0`、pnpm `11.25.0`、DSH 精确 `0.2.2-rc.5`；`pnpm compat:check` PASS。历史 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` 不可复现；未 purge `node_modules`、未改 lockfile、未升级 pnpm/DSH、未固化 `pnpm_config_verify_deps_before_run=false`。
- Mapping A preflight 主证据 `evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/` 在本机完整保存（188 文件、82/0、关键 SHA-256 匹配）；仍为 gitignored 本机证据，外部受控备份未完成，复验入口与移交方式见 Evidence Index §15。临时 Dist Patch 未进入生产源码。

## 3. 实际实现

### 3.1 生产改动

- `packages/host/src/service.ts`
  - `bindAgent`：仅在**真正新 Fusion Session**且无既有原生 `model/selection` 时，允许 Fusion Deployment Default 通过公开 `agent.model.select()` 做一次性初始化；初始化前先创建 durable collaboration shell，并在异步解析后的写入边界重新扫描原生事件，防止竞态覆盖。
  - `hasRecordedModelSelection` / `configuredRouteOf` / `routeOf`：以 rc.5 公开 `AgentModel.current()` 与 Session event log 读取原生有效选择；`current()` 语义是 pending/next，再 lastUsed，再创建 fallback，绝不把 `lastUsed` 单独冒充 configured selection。
  - `ensureExistingSessionRouting`：只材料化历史/初始化证据，**不再 re-apply** legacy `route_overrides.lead`；rebind/restart/recovery/continuation 均无 Lead 回写。
  - `applyRouteToLiveAgent`：重构为 Sidekick-only；只对 live/retained 且实际 resident 的 Sidekick Agent 写原生 Session selection。Lead 分支与 role 参数删除。
  - `/fusion route lead` 与 `/fusion route-reset lead`：在任何写入前明确拒绝，文本分别为 `the Fusion Lead route command is retired...` 与 `the Fusion Lead route reset is retired...`；联合/无角色 reset 只重置 Sidekick。
  - `model/selection` Session event 在 dispatch 栈外触发 Fusion projection 重新发布；projection 不写回原生状态。
- `packages/host/src/coordinator.ts`
  - `freezeSessionRoutes` 接收 Lead provenance 并写入 `route.session-configured` audit detail。
  - `setRouteOverride` 类型收窄为 Sidekick-only；Schema v12 不变。
- `packages/host/src/control-commands.ts`：help/usage/capability 改为 Sidekick-only。
- `packages/client/src/control.tsx`、`menu.ts`、`locales.ts`：B1-A 最小一致性调整，撤除必然失败的独立 Lead 控件；保留原生 Lead 菜单，Fusion 只追加 Sidekick Model/Effort/Reset。未实施 B1-C 最终 Slot Composition 或 B1-D 控制按钮。
- `packages/contracts/src/projection.ts` / `routing.ts`：注释语义同步为“Lead 派生自原生选择；不是独立 Fusion 权威”。Wire v2 字段不变。

### 3.2 Provenance

`route.session-configured` 的 Lead audit detail 现在可区分：

| provenance | 含义 |
| --- | --- |
| `fusion-deployment-default-initialization` | Fusion 对新 Session 做了一次合法初始化 |
| `fusion-deployment-default-initialization-failed` | 初始化 append 失败；Fusion 不重试、不覆盖后续原生选择 |
| `pre-existing-native-selection` | 首次绑定前原生 Session log 已有选择；Fusion 未覆盖 |
| `native-automatic-default` | 无 Fusion 初始化写入，当前路由来自原生创建 fallback/global default 语义 |

限制：rc.5 事件不含 writer，不能再区分用户 UI 与 owner RPC；二者都是合法 native writer。

## 4. BA-01 文件级读写矩阵（压缩权威版）

| 调用点 | Role | 数据来源 | 读/写 | 生命周期 | ADR-0037 后权威行为 | 主要测试 |
| --- | --- | --- | --- | --- | --- | --- |
| `bindAgent` fresh Lead | Lead | native event log、deployment default | 可读；至多一次 native select | 新 Session 首次绑定 | 一次性初始化；用户/原生选择优先；shell 先行保证幂等 | `m8-b1-lead-authority` init/race/failure |
| `bindAgent` existing/rebind/resume | Lead | native current/event log | 只读 | rebind/restart/resume | 不重新初始化、不回写 legacy row | stale legacy rebind test、real Host restart |
| `freezeNewSessionRouting` | Lead+Sidekick | defaults/native current | 只读并生成 freeze 计划 | creation | Lead default 只是初始化候选；Sidekick freeze 保持 | model-defaults、FC-02 |
| `ensureExistingSessionRouting` | Lead+Sidekick | legacy rows、binding/activation/native evidence | 可补写证据行；不写 native | legacy/rebind | Lead row 只作证据；不 reapply | consistent/missing legacy test |
| `applyRouteToAgent` | Lead/Sidekick | caller selection | native select | initialization 或 Sidekick live preparation | 不再是 Lead command writer | init/failure、sidekick routing |
| `applyRouteToLiveAgent` | Sidekick | Sidekick freeze | native select on resident Sidekick | live/retained resident | Sidekick-only；in-flight 不打断 | closeout/routing/retained branch |
| `/fusion route lead` | Lead | user command | **零写入** | any | retired refusal | m7-model-defaults、real Host |
| `/fusion route sidekick` | Sidekick | command + registry validation | SQLite sidekick row + native Sidekick select | current/next legal step | Sidekick 独立权威 | routing/closeout/real Host |
| `/fusion route-reset lead` | Lead | user command | **零写入** | any | retired refusal | m7-model-defaults |
| `/fusion route-reset [sidekick]` | Sidekick | current deployment default | SQLite sidekick row + live Sidekick select | next legal step | joint reset 只作用 Sidekick | closeout reset matrix |
| `projectedRoute('lead')` | Lead | live native `model.current()` | 只读 + projection | live unknown/cold | live 时派生；cold/detached 为 null | cold/unknown、real reload/restart |
| `projectedRoute('sidekick')` | Sidekick | `route_overrides.sidekick`/activation fallback | 只读 + projection | all | Fusion Sidekick authority 保持 | routing regression |
| `freezeSessionRoutes` | Lead+Sidekick | creation/config/reset/materialization | SQLite rows + audit | durable | Lead row=evidence；Sidekick row=config | provenance tests |
| `sidekickRouteFor` / `currentResumeRoute` | Sidekick | `route_overrides.sidekick` | 只读 | activation/resume | Sidekick freeze/snapshot 合同不变 | m7 routing/closeout |
| Recovery/Continuation/Handoff | Lead+Sidekick | durable domain state | 不写 Lead native | recovery/continuation | 不重新应用 Lead override | existing native regression suite |
| ordinary Session | none | native only | 无 Fusion 写 | all | 不读/不写 Fusion defaults | init ordinary test、real standard Session |

## 5. Characterization test 变更分类

| 旧 assertion/行为 | 新 assertion | 决策 |
| --- | --- | --- |
| rebind/restart 将 `route_overrides.lead` 重新 `agent.model.select` | stale row 保留但永不回写；native selection 与实际请求获胜 | DEC-A1/A5 |
| `projectedRoute('lead')` 优先读 SQLite Lead row | live native selection 派生；cold/unknown 为 null | DEC-A5 |
| `/fusion route lead` 与 `route-reset lead` 可写 | 在任何写入前 retired refusal | DEC-A4 |
| joint reset 重置 Lead+Sidekick | 只重置 Sidekick；Lead 由原生入口拥有 | DEC-A4 |
| 创建时 Lead freeze 是 Fusion 当前权威 | 创建时只有一次 native 初始化；之后 native 动态权威 | DEC-A3 |
| Sidekick route/freeze/activation evidence | 保持不变 | 非回归合同 |

被取代测试按新合同改写于 `tests/native/m7-model-defaults.spec.ts`、`m7-closeout-routing.spec.ts`、`m7-routing.spec.ts`、`tests/unit/m7-model-menu.spec.ts`、`tests/unit/m7-connection.spec.ts`；未通过删除有效 Sidekick/安全回归来消除冲突。新增 `tests/native/m8-b1-lead-authority.spec.ts` 与 `tests/unit/m8-b1-control-projection.spec.ts`。

## 6. Legacy persistence compatibility

Schema v12、Wire v2、Handoff v1 未变；旧 `route_overrides.lead` 行未删除。行为矩阵：

| 场景 | 当前读取/projection | 初始化 | 写回 | 证据 |
| --- | --- | --- | --- | --- |
| legacy row 与 native 一致 | live native selection | 不允许重复初始化 | 无 | consistent legacy test |
| 两者不一致 | native selection 获胜；row 仅历史 | 不允许 | 无 | stale override test、real Host |
| 有 row 但无 live native state | cold unknown/null | 不为显示创建 Agent | 无 | cold test |
| 无 row 但有 native selection | native selection | 不初始化 | 无 | missing row test |
| 只有历史请求/binding 证据 | 可作材料化证据，不冒充 current | 不初始化 | 无 | materialization 路径审查 + cold null |
| 只有 Sidekick row | Sidekick 保留；Lead unknown/native | 不初始化 Lead | 无 | missing row test |
| 部署默认已变化 | 既有 Session 不重写；只影响真正新 Session | 仅新 Session | 无 | changed-default test |

## 7. 关键行为证据

### 7.1 Native harness / unit tests

最终 sealed full suite：**85 files / 793 tests：792 passed / 0 failed / 1 skipped**。关键入口：

- `tests/native/m8-b1-lead-authority.spec.ts`：一次性初始化、pre-existing native selection、stale override rebind、cold null、derived projection、初始化竞态、native automatic default、append failure、一致/缺失 legacy row。
- `tests/native/m7-model-defaults.spec.ts`：creation freeze、native selection followed、retired Lead command/reset 零写入、Sidekick route 独立、changed default 只影响新 Session。
- `tests/native/m7-routing.spec.ts` / `m7-closeout-routing.spec.ts`：Sidekick live/next-step、same-batch resume、reset/approval/isolation/unavailable default、Lead 不被 Sidekick reset 改写。
- `tests/unit/m8-b1-control-projection.spec.ts`、`tests/unit/m7-model-menu.spec.ts`：command surface、cold null、Sidekick-only menu mapping。

### 7.2 真实生产 packed Host

权威 run：`evidence/m8-b1-a-real-host/2026-12-05T04-13-01-411Z/`，**82 checks / 0 failures**；DSH `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chromium/CDP、Scripted Provider、真实页面 reload 与真实 Host restart、probe remove、browser/host `VERIFIED_CLEAN`。

生产候选：`.work/m8-b1-a/real-host/pack/dsh-fusion-preset-0.0.0.tgz`；SHA-256 `45a69d104d9961bbbeb299c37c3113c10e252b19b8562d110097cf35301e7618`；476,624 B；114 members；client JS SHA-256 `a757ce4bb197adf6844a73d57a572692d3bbb80e74941ef877db85b7cde3097c`。`run.json` 记录正确 baseline HEAD `01ebeae7924aa33a8c16e87595fe7bbb72c41403` 与 worktree status digest `8fac8570d221655107e8b81ed2a30205a789db5c98d7553b4f677ce988556a35`。

真实 Oracle 摘要：

- 普通 Session 只有原生模型行；Fusion Session 保留原生模型行并追加 `sidekick-model-lead/sidekick`、`sidekick-effort-low/high`、`sidekick-reset`。
- 新 Fusion Hero 初始化为 deployment default `mock-sidekick/medium`；用户随后用原生 selector 选择 `mock-lead` 后不被覆盖。
- `routing.lead=mock/mock-lead` 由原生状态派生；Sidekick writes/reset 不改变 Lead native state。
- `/fusion route lead` 返回精确 retired refusal 且 native state unchanged；owner RPC 写 native selection 且 Sidekick row unchanged。
- reload 与真实 Host restart 后 native `mock-lead` 与派生 projection 保持；三次真实 scripted main requests 全部 `mock/mock-lead/medium`。
- stale seeded `route_overrides.lead=mock-sidekick` 仍存在但未被使用；capture 显示 zero real paid provider requests（4 次请求均 mock）。
- probe remove 后原生 composer/menu 恢复；cleanup 全部 VERIFIED_CLEAN。

负面/失败证据保留：`2026-12-05T04-03-44-467Z`（与 full coverage 并发导致 managed browser endpoint 在 restart driver attach 前无响应，64 checks/9 failures）未被删除；随后无并发负载的 `04-07-49` 与修正装置 metadata 后的权威 `04-13-01` 均 82/0。早期 `03-57-30` 也通过但使用修正前 runner metadata；权威结论以 `04-13-01` 为准。

## 8. GD-B 写入归因

| 路径 | B1-A 结果 |
| --- | --- |
| Native Composer Model/Effort | 合法 native writer；真实 Host 验证 |
| Native owner RPC | 合法 native writer；真实 Host 验证 |
| Native `/model` | 同一 native Session selection seam；B1-A 未重新驱动完整 popup，B1-B 保留 |
| Fusion Lead initialization | `agent.model.select` Session append；不调用 `agentDefaultModel.saveSelection`；real Host timeline 确认初始化窗口无 global-default 写入 |
| Sidekick Model/Effort/Reset | 不写 Lead native state；real Host 观察的 global-default 变化只来自用户/native Lead 操作时间线 |
| Rebind/Recovery/Projection derivation | 无 native select 写；stale row 不回写 |
| Rejected legacy Lead command | 拒绝发生在写入前；native/Fusion/global 均零写入 |

## 9. Coverage

Sealed run：`2b3ad488-9900-4297-a714-70e538c55504`；`pnpm coverage:run` full-suite PASS，85 files / 793 tests / 792 passed / 1 skipped / 0 failed。

| 身份 | 值 |
| --- | --- |
| Git | `01ebeae7924aa33a8c16e87595fe7bbb72c41403`，worktree dirty（预期，未提交实现） |
| Product Source Fingerprint | `5ab19025173950b16d9a1fbf5ca273d524230daf5f2f084bd207b5982d515188` |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260` |
| Coverage Source Fingerprint | `6b266dd2d3b86c629416c5c5646094f31e424af52fd663c50afa4ee3baef7b3e` |
| Test Harness Fingerprint | `98ebb07a6dfe260fcaf4383833ad62d14b1c01050694aedc5b6c17ed39a95b9c` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |

Changed-code diff（base `01ebeae…` vs worktree）：

| Metric | Exact count | Verdict |
| --- | --- | --- |
| Statements | 83/83 = 100% | PASS |
| Branches | 65/65 = 100% | PASS |
| Functions | 9/9 = 100% | PASS |
| Lines | 60/60 = 100% | PASS |

`collect` PASS；`check` PASS（historical object-level regression findings = 0）；`merge` PASS（1 vitest layer，146 files，`coverage/merged`）；`diff` CLEAN / exit 0；`coverage:scope` PASS（521 classified、0 unclassified、0 domain/audit problems）。Accepted Baseline 未修改：SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`；Bootstrap Exception 快照未修改：SHA-256 `ec0084962fb6365b74941369137e8bd700fa5700109b1c184401b5a5dec5d206`；未使用 M8-A-only exception 豁免 B1-A 代码，未新增 ignore，未接受新 baseline。

为恢复 Accepted Baseline 已覆盖的环境敏感 browser lifecycle 对象，补了三类有真实行为 Oracle 的 deterministic tests（unreadable argv fallback、endpoint disappears after verification、cleanup budget timeout、empty group snapshot、launchd argv refusal）；这些是工程基础设施测试，不是用无意义计数测试凑覆盖率。

## 10. 工程门禁

| Gate | Result |
| --- | --- |
| `pnpm compat:check` | PASS（allowlist/peer/dev pin/install tree 均为 `0.2.2-rc.5`） |
| `pnpm verify:all` | PASS（lint/typecheck/build/test/smoke/pack:check/types:packed/smoke:packed；最终日志 `/tmp/b1a-verify-all-final.log`） |
| `pnpm coverage:scope` | PASS |
| coverage run/collect/check/merge/diff | PASS / CLEAN |
| `pnpm docs:check` | PASS |
| `git diff --check` | PASS |

## 11. B1AE-01～24 逐项验收

| ID | Verdict | Evidence / 测试入口 | Limitations / Remaining / B1-B |
| --- | --- | --- | --- |
| B1AE-01 入口门禁 | PASS | §2 | 无阻塞 |
| B1AE-02 读写路径盘点 | PASS | §4；计划 BA-01 | 矩阵为文件级压缩权威版；无阻塞 |
| B1AE-03 原生 Lead 唯一权威 | PASS | native harness + real Host owner/selector | 无阻塞 |
| B1AE-04 configured/next/lastUsed 区分 | PASS | rc.5 `AgentModel.current()` 合同；projection tests | UI 只显示有效 next route；active request 不回溯改写 |
| B1AE-05 legacy override 不反向写入 | PASS | stale override rebind + real restart | 无阻塞 |
| B1AE-06 新 Session 初始化 | PASS | init automatic/default tests | append failure 明示；无静默替代 |
| B1AE-07 Hero 显式选择优先 | PASS | pre-existing + race tests；real Hero selector | writer 细分受 rc.5 限制 |
| B1AE-08 provenance/幂等/失败 | PASS WITH LIMITATIONS | audit provenance tests | rc.5 无 writer 字段；详见 §3.2；不阻塞 |
| B1AE-09 rebind/restart/recovery 不重初始化 | PASS | stale/consistent missing tests；real reload/restart | Recovery 全执行矩阵属 B1-B |
| B1AE-10 legacy 不用当前默认覆盖历史 | PASS | changed-default + legacy tests | 完整迁移矩阵属 B1-B |
| B1AE-11 Lead 独立写权威移除 | PASS | source + command tests + real Host | 无阻塞 |
| B1AE-12 弃用命令拒绝且无写入 | PASS | exact refusal assertions；real Host | 无阻塞 |
| B1AE-13 Sidekick route/reset 保持 | PASS | routing/closeout/real Host | 完整 Activation matrix 属 B1-B |
| B1AE-14 joint reset 只作用 Sidekick | PASS | closeout isolation/approval tests | 无阻塞 |
| B1AE-15 routing.lead 派生 | PASS | derived projection unit/native + real Host | 无阻塞 |
| B1AE-16 unknown/cold 不冒充 | PASS | cold null unit/native | 不主动激活 cold Session |
| B1AE-17 Sidekick freeze/历史证据保持 | PASS | full regression suite | 完整 Handoff/Recovery 证据矩阵属 B1-B |
| B1AE-18 GD-B 零写边界 | PASS WITH LIMITATIONS | §8 + real timeline | `/model` popup 完整矩阵留 B1-B；Fusion 内部路径已 PASS |
| B1AE-19 普通 Session 不受影响 | PASS | ordinary harness + real standard Session | 无阻塞 |
| B1AE-20 Schema/Wire/Handoff 兼容 | PASS | v12/v2/v1 preserved；legacy matrix | 回滚风险：旧版本会重新把 lead row 当权威，已在 §12 记录 |
| B1AE-21 真实 packed Host 验证 | PASS | run `2026-12-05T04-13-01-411Z` 82/82 | Authority/Persistence scope only |
| B1AE-22 Changed coverage + regression | PASS | §9 四项 exact 100%；check PASS | 未使用 Bootstrap Exception |
| B1AE-23 工程门禁/证据/文档 | PASS | §10 + Evidence Index §16 | 证据仍 gitignored 本机保存 |
| B1AE-24 无越权/零付费 | PASS | 未 commit/push/tag/release/publish；capture realPaid=0 | 无阻塞 |


## 11A. 维护者最终核查与签收（2026-12-05）

维护者授权进行有限最终核查并原则上接受本轮实现。核查未修改可执行源码、测试、构建配置或工程脚本；因此 sealed coverage run `2b3ad488…` 与真实 packed Host run `2026-12-05T04-13-01-411Z` 仍与最终可执行候选身份一致。 supplemental targeted re-run：`tests/native/m8-b1-lead-authority.spec.ts` 8/8 PASS。

| ID | 核查结论 | 证据 / 说明 |
| --- | --- | --- |
| AR-A01 Native Lead Authority | PASS | 生产 diff 与 call-site audit 确认 legacy Lead row 不在 rebind/restart/recovery/continuation 回写；`routing.lead` 只由 live native state 派生；cold = null；Lead command 在写入前 retired refusal；无双向同步 |
| AR-A02 Initialization Provenance | PASS WITH ACCEPTED LIMITATION | pre-existing、Hero/race、automatic-default、append-failure、rebind 不重复初始化均有行为测试。扫描与 `agent.model.select` 在同一同步 Host 执行段内完成，消除 JS 事件循环交错窗口；rc.5 无 writer 字段的限制被维护者接受 |
| AR-A03 Sidekick & GD-B Boundaries | PASS WITH RECORDED LIMITATIONS | Sidekick route/reset 不写 Lead；Lead native selection 不写 Sidekick freeze；joint reset 只作用 Sidekick；Fusion 自有路径无 `agentDefaultModel.saveSelection` 调用。完整 Sidekick lifecycle matrix 仍属 B1-B |
| AR-A04 Real Host Evidence | PASS | run `2026-12-05T04-13-01-411Z`：82/0、HEAD 正确、tarball SHA-256 `45a69d10…e7618`、三次主请求 `mock/mock-lead/medium`、stale row 未使用、reload/restart 通过、zero paid、cleanup VERIFIED_CLEAN；tarball source = production worktree build，不是 preflight dist patch |
| AR-A05 Coverage Evidence Integrity | PASS | sealed run `2b3ad488…` 四门 PASS；85 files/793 tests/792 passed/1 skipped；changed 四项 83/83、65/65、9/9、60/60；historical regression findings 0；baseline/candidate/bootstrap/scope 字节未改；未用 M8-A exception |
| AR-A06 Candidate Identity & Evidence Preservation | PASS | 文档收尾不改变 executable identity；`coverage:collect` 复验仍消费同一 sealed manifest。原始 run、tarball、装置、失败迭代、复验入口与 SHA-256 均保留；证据仍为 gitignored 本机保存，未伪造外部归档 |

**Maintainer Acceptance = ACCEPTED WITH RECORDED LIMITATIONS。** 保留限制：native writer provenance 粒度、`/model` popup 完整矩阵、GD-B 全路径回归、真实 Sidekick Activation/Batch/Continuation/Handoff/Recovery、并发/多 Lead/多 Session 恢复、Agent Team 专项与 B1-C/D/E 后续验收。ARCH-03 的 B1-A 生产配置权威整改完成；完整协作生命周期回归仍待 B1-B。

## 11B. Post-acceptance Closeout（2026-12-05）

维护者独立源码审查发现 BA-R01～03 后，授权执行有限 **M8-B1-A-Closeout**。该 Closeout 不推翻本报告的 B1-A 历史验收事实，也不重新展开 Mapping A 架构调查；它修复首次初始化、竞态继承与跨存储恢复边界。

最终结果：BA-R01 = CLOSED / VERIFIED，BA-R02 = CLOSED / VERIFIED，BA-R03 = CLOSED / VERIFIED；**B1-A-Closeout = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**。实现采用两阶段 durable initialization：`route.initialization-intent` 与 shell/binding 原子提交，effective Lead evidence、frozen Sidekick route 与 `route.initialization-completed` 在 completion transaction 中原子提交；pending/malformed initialization fail-closed。Schema v12 / Wire v2 / Handoff v1 不变，但 initialization audit 语义已记录到 [M2 Schema reference](./m2-state-schema.md#3a-初始化恢复审计事件schema-v12-内语义) 与技术设计。

权威 Closeout 报告：[m8-b1-a-closeout-report.md](./m8-b1-a-closeout-report.md)。最终 sealed coverage run `e691a900-2df3-44f8-99ac-8d12952d7052`；Closeout incremental 与 B1-A cumulative changed-code 四项均 exact 100%；historical regression PASS；真实 packed Host/restart run `2026-12-05T05-43-31-790Z` = 82/0。B1-B 完整生命周期、并发、多 Lead、多 Session、abrupt-process-crash、原生 `/model` 与 GD-B 回归义务仍保留。

## 12. 未完成事项与回滚风险

保留给 B1-B：完整真实 Lead/Sidekick 协作执行、Activation、Batch、Continuation、Handoff、Recovery、多 Lead、并发隔离、多 Session 恢复、Agent Team 专项、完整 `/model` popup 行为矩阵与执行证据矩阵。B1-C/D/E 全部未开始。

兼容性风险：Schema v12 未变，但 Lead row 的**语义**已从当前权威降级为历史/初始化证据。若回滚到旧代码，旧实现可能再次把该行当作权威并覆盖 native selection；因此回滚不能只按“无 Schema 变更”视为无风险，必须回滚整套 B1-A 行为或接受该已知风险。旧行本身未被删除或重写，历史证据保真。

## 13. 工程状态

- Baseline HEAD：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`；branch `main`；维护者已授权提交。
- Diff summary：生产实现、行为测试、覆盖率基础设施测试与必要文档/签收记录；production 主要在 `packages/host/src/service.ts`、coordinator/control-commands、client menu/control/locales、contracts 注释。
- Packed artifact：SHA-256 `45a69d104d9961bbbeb299c37c3113c10e252b19b8562d110097cf35301e7618`。
- Evidence Index：`docs/reference/m8-evidence-index.md` §16。
- **B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**。B1-B～E 仍 NOT STARTED / NOT AUTHORIZED；不得自行进入后续工作包。
