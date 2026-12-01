# CMRR 外部专项复验报告（2026-12-01）

> 本报告是独立外部验证 Agent 的专项复验记录，不是维护者签收，也不替代
> [CMRR 验证报告](./cmrr-verification-report.md) 与 [Finding Ledger](./cmrr-finding-ledger.md)。
> 候选为 `main/352c550958a7085694a236d4e5b413a301f248bf` 加未提交工作树；本轮未修改生产代码、
> 未 commit / push / tag / release / publish，未进入 M8/M9。
>
> **版本说明（重要）**：本文件同时保存两轮记录。§1～§7 是**首次复验（修复前）**的历史快照，其中
> 的 FAIL 结论、旧指纹与“剩余限制”反映的是当时的候选；发现的两项（EXTV-01 产品回归、EXTV-02
> 驱动缺陷）已在后续候选中修复并复验，**当前结论与当前候选身份见 §8**。

## 1. 首次复验结论（修复前，历史记录）

> 当前结论见 §8：EXTV-01 / EXTV-02 已关闭，CMRR 外部专项复验 = PASS。


| 项 | 结果 |
|---|---|
| 候选身份 | **一致**（三个指纹与 Tarball 字节均一致） |
| 非嵌套原生 Sandbox | **PASS**（46/46，真实 `workspace-write` + full enforcement） |
| WP-07 进程所有权 | **PASS**（0 自有残留、0 外部误清理、lease/profile 根为空；失败 run 恢复材料保留） |
| E3 模型菜单检查 | **产品 PASS / 驱动检查 FAIL**（EXTV-02；`menu` 场景 45/45 证明产品路径） |
| 生命周期中间阶段 | **PASS**（pending-approval 卸载 62/62、archive 97/97+1 N/A、长时工具热卸载 54/54） |
| E2P 跨进程 | **PASS**（m2 19/19、lock 33/33、crash 11/11） |
| Recovery 产品合同 | **FAIL — EXTV-01**（仅剩 uncertain Activation 时确认后 `convergence=settled`） |
| 总体判定 | **CMRR 外部专项复验 = FAIL**；AUTH-01 重新打开；M8 Readiness 阻塞至修复并复验 |

## 2. 候选身份

### 2.1 首次复验快照（修复前，历史）

| 项 | 记录值 | 首次复验重算 | 一致 |
|---|---|---|---|
| HEAD / origin/main | `352c550958a7085694a236d4e5b413a301f248bf` | 同左 | 是 |
| 生产源码指纹（105 文件） | `d80b7ca3a2882c05dc337bd4f269f39143b3db5e07b752da66474ccc0e16dfe3` | 同左 | 是 |
| 测试驱动指纹（156 文件） | `85fd45f9ce4a33011fd38697c40575ff53c897df5e50399d6ee66568a0edeb0d` | 同左 | 是 |
| Lockfile SHA-256 | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f` | 同左 | 是 |
| Tarball SHA-256 | `c190ae7cb97609982aed3957f40eedf6aee39e2d75d8826f0b4076e434bf5090` | 同左 | 是 |
| Tarball 大小 / 成员 | 453,416 bytes / 113 | 同左 | 是 |
| 工作树条目 | 64 | 同左 | 是 |

### 2.2 当前候选（EXTV-01 / EXTV-02 修复后）

| 项 | 值 |
|---|---|
| HEAD / origin/main | `352c550958a7085694a236d4e5b413a301f248bf`（仍未提交） |
| 生产源码指纹（105 文件） | `b071ff16a036779b967c65cd39a183f8bc26b79d16706607829b9f1a444ce771` |
| 测试驱动指纹（156 文件） | `47ccc674a1254b7bcd691f0b8b18448b60753e1b0dbbf2dbf4d467b362b4b8e9` |
| Lockfile SHA-256 | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f`（未变） |
| Tarball SHA-256 | `b7d2921e8785eeb8c65f1db7dc2a4de3fff6175a6f2bc7327d44d583040f69c9` |
| Tarball 大小 / 成员 | 453,439 bytes / 113 |
| 工作树条目 | 66（40 修改 + 26 新增） |
| 重建一致性 | `pnpm --dir packages/bundle pack` 两次均字节一致 |

重算方法：每个文件取 `sha256hex(content)`，按路径排序后以 `path\0hex\n` 流式
SHA-256；生产源码为 `packages/` 下排除 `node_modules`、`lib`、`dist`、`*.md` 与 `LICENSE`；
测试驱动为 `git ls-files --cached --others --exclude-standard` 的 `tests/`、`scripts/`、
`vitest.config.ts`、`tsconfig.base.json`（156 文件，`scripts/evidence/` 被 gitignore）。
Tarball 用 `pnpm --dir packages/bundle pack --pack-destination <dir>` 重建。

## 3. 环境

| 项 | 值 |
|---|---|
| OS / Arch | macOS Darwin 24.6.0 / 15.8，arm64 |
| Node / pnpm | v24.18.0 / 11.25.0 |
| DSH | 精确 `0.2.2-rc.5`（`pnpm compat:check` 通过） |
| 原生 Sandbox | `sandbox-exec` 可用；独立 profile 预检：workspace 内写成功，越界写 `Operation not permitted`（真实 enforcement，非嵌套） |
| 进程枚举 | `/bin/ps -o lstart=` 与 `pgrep -fl` 均可用 |
| 浏览器 | `/Applications/Google Chrome.app` |
| 生产默认审批桥 | 安装后的 `cordis.patch.yml` 为 `approvalBridge: hold` |
| 外层 Nesting | 无嵌套；未关闭/未提权，未使用 `danger-full-access` 冒充 `workspace-write` |

## 4. 命令与结果

| 命令 | 退出码 | 结果 | 证据 |
|---|---|---|---|
| `CI=true pnpm verify:all` | 0 | 77 test files / 540 passed / 1 skipped（首次复验时；修复后为 541，见 §8）；lint、typecheck、build、smoke 32/32、pack:check、types:packed、smoke:packed 通过 | `evidence/external-validation-2026-12-01/verify-all.log` |
| `pnpm compat:check` | 0 | allowlist / peers / dev pin / installed tree 一致 | 本报告 §3 |
| `pnpm docs:check` | 0 | 0 errors, 0 warnings | 本轮运行 |
| `git diff --check` | 0 | clean | 本轮运行 |
| `pnpm e2e:m6:sandbox` | 0 | **46/46** | `evidence/external-validation-2026-12-01/e2e-m6-sandbox.log`、`evidence/m6-s/sandbox-e2e/` |
| `M6_SCENARIO=restart node scripts/e2e/m6-web.mjs` | 0 | **41/41**（旧审批重启后不可决议） | `.../e2e-m6-restart.log`、`evidence/m6/e2e-web-restart/` |
| `M6_SCENARIO=pause node scripts/e2e/m6-web.mjs` | 0 | **43/43** | `.../e2e-m6-pause.log`、`evidence/m6/e2e-web-pause/` |
| `M6_SCENARIO=stop node scripts/e2e/m6-web.mjs` | 0 | **40/40** | `.../e2e-m6-stop.log`、`evidence/m6/e2e-web-stop/` |
| `pnpm e2e:m2` | 0 | **19/19** | `.../e2e-m2.log`、`evidence/m2/g2-08-09/` |
| `pnpm e2e:m5:lock` | 0 | **33/33**（当前脚本检查数；预期 28/28 为历史口径） | `.../e2e-m5-lock.log`、`evidence/m3/pf-04-lock/` |
| `pnpm e2e:m6:crash` | 0 | **11/11** | `.../e2e-m6-crash.log`、`evidence/m6/crash-recovery/` |
| `M7_SCENARIO=simple node scripts/e2e/m7-web.mjs` | 0 | **23/23** | `.../e2e-m7-simple.log` |
| `M7_SCENARIO=menu node scripts/e2e/m7-web.mjs` | 0 | **45/45**（含目录模型子菜单） | `.../e2e-m7-menu.log` |
| `M7_SCENARIO=lead-approval node scripts/e2e/m7-web.mjs` | 0 | **25/25** | `.../e2e-m7-lead-approval.log` |
| `M7_SCENARIO=nonfusion-approval node scripts/e2e/m7-web.mjs` | 0 | **28/28** | `.../e2e-m7-nonfusion-approval.log` |
| `node scripts/e2e/m7-web.mjs`（allow/主场景） | 1 | **70/71**，唯一失败为 EXTV-02 | `.../e2e-m7-full.log` |
| `M7_SCENARIO=deny node scripts/e2e/m7-web.mjs` | 1 | **51/52**，唯一失败为 EXTV-02 | `.../e2e-m7-deny.log` |
| `M7_SCENARIO=stop node scripts/e2e/m7-web.mjs` | 1 | **52/53**，唯一失败为 EXTV-02 | `.../e2e-m7-stop.log` |
| `M7_SCENARIO=dual node scripts/e2e/m7-web.mjs` | 1 | **56/57**，唯一失败为 EXTV-02 | `.../e2e-m7-dual.log` |
| `node scripts/e2e/m7-recovery.mjs` | 1 | **35/36**，唯一失败为 EXTV-01 | `.../e2e-m7-recovery.log`、`evidence/m7/recovery-web/` |
| `node scripts/e2e/m7-uninstall.mjs` | 0 | **159/159 + 1 NOT APPLICABLE**（pending 62、archive 97） | `.../e2e-m7-uninstall.log`、`evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/` |
| `FUSION_EXPECTED_SHA256=c190ae7c… node scripts/e2e/m7-closeout-lifecycle.mjs` | 0 | **54/54** | `.../e2e-m7-closeout-lifecycle.log`、`evidence/fc05/lifecycle/` |

所有 packed E3 均安装 `c190ae7c…` Tarball；sandbox 与 closeout 日志直接记录该 SHA。

## 5. 专项结论

### 5.1 非嵌套原生 Sandbox — PASS

- 工作区内合法写成功，两个越界写均被原生 Sandbox 拒绝（`denials=2`），一次显式审批只执行
  一次对应操作，之后的越界写仍被拒绝；没有 `danger-full-access` fallback。
- 真实 `workspace-write`、enforcement = `full`；批准发生在完全强制的原生 Sandbox 内。
- Stop / Pause / Recovery 的既有合同在同一 packed artifact 上重跑：M6 stop 40/40、pause 43/43、
  restart 41/41（旧审批不可决议）、crash 11/11；M7 stop/deny/dual/recovery 场景除下述两项外
  全部通过。
- 活动审批热卸载与活动长时工具热卸载：pending-approval 卸载 62/62、archive 97/97 + 1 N/A、
  长时工具卸载 54/54；长时工具在插件卸载后副作用未发生、原生 turn 结束、activation 保持
  `started`/不确定、没有伪造 `settled`、没有新 Session/模型请求。

### 5.2 WP-07 真实进程所有权 — PASS

- 每组 E2E 前后 `pgrep -fl "tests/fixtures/e2e-chrome/"` 与 `pgrep -fl "dsh.*--profile"` 均为 0。
- Lease/profile 根 `fusion-e2e-runs` 与 `fusion-e2e-chrome` 为空；`reap-browsers.mjs`
  `scannedRuns=0`、`unverified=[]`、`ok=true`。
- 运行记录的 `terminated`/`reaped` 为空；未观察到外部无关进程被信号。所有 Host/Chrome 均由
  本 Run 的真实 `ChildProcess`/实例身份证明后回收。
- 失败 run（m7-recovery，退出码 1）保留了自己的 `DSH_HOME` 与 SQLite；该材料被用于本报告的
  EXTV-01 证据，说明失败时恢复材料未被删除。

### 5.3 E3 模型菜单 — 产品 PASS，驱动检查 FAIL（EXTV-02，修复前历史，已在 §8 关闭）

- `M7_SCENARIO=menu` 45/45 通过，其中
  `a role submenu lists the native catalog models` 实际读到
  `["mock · Mock Lead","mock · Mock Sidekick"]`，`a role submenu lists the model real efforts`
  读到 `["默认","Low","Medium","High"]`。
- 主场景/deny/stop/dual 的唯一失败均为
  `the model menu lists the native catalog models for the chosen role — []`。
- 驱动代码 `scripts/e2e/drive-m7.mjs` 在该检查中只接受首层文本恰好等于 `主导`，否则回退点击
  文本 `Lead`；当前首层实际为 `主导 · mock/mock-lead`、`协作 · …`，回退标签不匹配任何菜单行，
  点击未打开角色子菜单，随后 `ArrowRight` 在已关闭菜单上读取到 `[]`。这是驱动选择器/交互
  过时，不是产品缺失；同一产品路径由 `menu` 场景通过鼠标正确打开并列出原生目录模型。
- 本轮未修改该驱动（属于 Oracle，交由主 Agent/维护者决定）；E3 的 71/71 声明因此仍不能成立。

### 5.4 EXTV-01 — 恢复确认后仅剩 uncertain Activation 时 convergence 被错误标为 settled（FAIL，修复前历史，已在 §8 关闭）

**最小反例**：`node scripts/e2e/m7-recovery.mjs` 留下一个真实 pending approval 和活动 Sidekick，
SIGTERM 后重启 Host；恢复 Case 的 occurrence 为
`reasonCode=restarted-with-active-sidekick`、`effects=[]`、`activations=[act_…]`。用户确认
Case 后，durable `collaborations.convergence` 变为 `settled`，而
`activation_intents.state` 仍为 `uncertain`（未被重放、也未变成 confirmed）。

证据：

- `evidence/external-validation-2026-12-01/e2e-m7-recovery.log`
- `evidence/m7/recovery-web/checks.json`（1/36 failed）
- `evidence/external-validation-2026-12-01/recovery-regression-state.json`
  （`convergence=settled`、activation `uncertain`、recovery case `confirmed`）
- 历史对照：`evidence/fc06/logs/m7-recovery.log` 在同一检查上曾为
  `[PASS] unknown native work stays honestly uncertain after the confirmation — uncertain`。

**根因**：候选把 `confirmRecoveryTx` 的未决事实从
`uncertain effects + uncertain activations` 改成只统计 `uncertain effects`（并转换为
`acknowledged`）。当恢复 Case 只包含 uncertain Activation、没有 uncertain Effect 时，
`unknown = 0`，于是写入 `settled`；这与该函数自己的注释、AUTH-01 的
“`acknowledged` 只解决决策、不伪造原生事实”、AGENTS 不变量 23/31/46 以及 M7 Recovery 的
`unknown native work stays honestly uncertain` 断言冲突。

**影响**：G2-09、G6-04/G6-10、G7-06（Recovery）、AUTH-01 的验证不成立；客户端会向用户报告
“已收敛”而 durable 仍保留一个 uncertain Activation。没有观察到执行权限扩大或旧 Effect 重放；
该问题属于诚实性/状态合同失败，但仍阻断 CMRR 的 PASS 声明。

**建议**（未实施）：恢复确认的未决事实应继续同时统计 `uncertain effects` 与
`uncertain activations`；前者转 `acknowledged` 后仍让 `convergence=uncertain`，直到没有未决
事实，而不是把 Activation 的不确定性从统计中移除。修复后必须重跑 `tests/unit/cmrr-authority.spec.ts`、
`tests/native/m6-recovery.spec.ts`、`node scripts/e2e/m7-recovery.mjs`，并重新检查
`convergence` 的客户端展示。

## 6. Finding 与 Gate 对应（首次复验快照）

> 本节是首次复验（修复前）的对应关系；修复后 AUTH-01 已关闭，当前结论见 §8。

| 项 | 外部复验判定 | Finding / Gate |
|---|---|---|
| RES-01 / RES-02 / RES-03（进程实例身份、清理结果、Ready 前所有权） | PASS | G7-12、FC-07；真实 Chrome/Host 零残留、零外部误清理、失败材料保留 |
| AUTH-01（启动恢复与未知事实） | **FAIL** | EXTV-01；G2-09、G6-04/G6-10、G7-06 |
| AUTH-02（首次绑定失败关闭） | PASS（无新回归） | G1、G2-10、G7-01；`verify:all` 的 `cmrr-admission` 通过 |
| AUTH-03（卸载围栏、在途 Effect） | PASS（无新回归） | G3-07/G3-10、G7-11/12；`cmrr-teardown` 与生命周期专项通过 |
| AUTH-04（持久化失败运行期撤权） | PASS（无新回归） | G6-03/09/10、G7-04/06；`cmrr-revocation` 与 `verify:all` 通过 |
| APR-01（知情审批真实操作事实） | PASS | G7-05；E1 8 例（bash workdir、run_code program/sandbox scope），E3 审批卡显示 `实际操作` 与模型理由分离；lead/nonfusion 审批场景通过 |
| UI-DEF-01（Legal Actions） | PASS | G7-04；simple/pause 场景显示新域可 Pause、收敛后可 Resume |
| UI-DEF-02/03/04（逐 Session 统计、真实 token wire、实际模型） | PASS | G7-09；full 场景统计检查与 `verify:all` 的 E1 通过 |
| UI-DEF-05（七类 Handoff 一致发布） | PASS | G7-07；dual 场景除 EXTV-02 外全部通过，interrupt 卡片无重复 |
| PLAN-01～05（内容验收、Lead 验收、自修订、版本一致、幂等 replay） | PASS（无新回归） | G5；`verify:all` 的 `cmrr-plan` 与真实 SQLite 用例通过；full 场景 plan/acceptance 检查通过 |
| EVD-01（结果事件去重与因果归属） | PASS（无新回归） | G4-05、G5-08；`verify:all` 的 `cmrr-evidence` 7 例通过 |
| 非嵌套 Sandbox、Allow-once、越界拒绝、Stop/Pause/Restart/Crash | PASS | G7-12、G6-03/05/10、G7-06 |
| 生命周期中间阶段（审批/长时工具热卸载、在途、迟到回执） | PASS | G7-11/12、AUTH-03、FC-05/FC-07；E1/E2 覆盖在途 start/撤销与迟到 disposer |
| E3 模型菜单目录模型 | 产品 PASS / 驱动 FAIL | 无产品 Finding；EXTV-02 属测试基础设施 |

## 7. 首次复验的剩余限制（历史；EXTV-01 / EXTV-02 已在 §8 关闭）

- EXTV-01 未修复；AUTH-01 不能维持 `CLOSED — VERIFIED`，M7 Maintainer Acceptance 与 M8
  Readiness 阻塞到修复后重新取得 packed E3 recovery 证据。
- EXTV-02 是驱动侧检查，不是产品缺陷；未修改 Oracle，因此主场景 71/71 的数字仍不成立。
- 原始证据保留在 `evidence/external-validation-2026-12-01/`；`evidence/` 被 gitignore。
- 未运行真实 Provider E4；未进入 M8/M9；未做 Windows/Linux/SSH/WSL Sandbox 验证。

## 8. 整改与复验（2026-12-01，主 Agent；当前结论）

外部复验发现的两项已在本候选修复并复验。生产代码只改了 `confirmRecoveryTx` 的未决事实统计，
测试驱动只改了模型菜单 Probe 的交互方式，断言未降低。

| 项 | 修复 | 复验证据 |
|---|---|---|
| EXTV-01 | `confirmRecoveryTx` 的未决事实恢复为 `uncertain` Effect + `uncertain` Activation 合计；Effect 转 `acknowledged` 后，activation-only 的 Case 仍写 `convergence=uncertain`，事件事实分别记录 `unknownEffects` / `unknownActivations` | 新增 E1 回归「keeps an uncertain Activation unresolved after the user confirms the recovery case」：修复前稳定失败（`expected 'settled' to be 'uncertain'`），修复后通过；`cmrr-authority` 6/6、`m6-recovery` 通过；packed E3 `m7-recovery` **36/36** |
| EXTV-02 | `scripts/e2e/drive-m7.mjs` 的菜单 Probe 改为使用已有的 `openModelMenu` / `openMenuSubmenu`（`主导 ·` 前缀，英文 locale 为 `Lead`）打开角色子菜单并显式关闭；断言未改动 | packed E3 main **71/71**、deny **52/52**、stop **53/53**、dual **57/57** |

修复后候选身份（生产源码与测试驱动均变更，lockfile 不变）：

    Production Source Fingerprint: b071ff16a036779b967c65cd39a183f8bc26b79d16706607829b9f1a444ce771 (105 files)
    Test Harness Fingerprint:      47ccc674a1254b7bcd691f0b8b18448b60753e1b0dbbf2dbf4d467b362b4b8e9 (156 files)
    Lockfile SHA-256:              9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f
    Artifact SHA-256:              b7d2921e8785eeb8c65f1db7dc2a4de3fff6175a6f2bc7327d44d583040f69c9
    Artifact Size / Members:       453,439 bytes / 113

其余门禁：`CI=true pnpm verify:all` exit 0（77 files / 541 passed / 1 skipped，smoke:compose 32/32，
pack:check / types:packed / smoke:packed 通过）；`pnpm compat:check`、`pnpm docs:check`、
`git diff --check` 通过。

**结论更新：EXTV-01 CLOSED — VERIFIED、EXTV-02 CLOSED — VERIFIED；CMRR 外部专项复验 = PASS。**
本节由主 Agent 记录，最终签收仍归维护者。


**本节即当前结论：CMRR 外部专项复验 = PASS（EXTV-01 / EXTV-02 已关闭）。**
