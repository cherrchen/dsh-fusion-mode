# M8-B1-A-Closeout — Initialization Correctness & Persistence Recovery

## Goal

在 `3bae4afdf83847ddd4d07d4e69a903b03da66e37`（B1-A original commit）之上，以有限 Closeout 工作包修复并验证首次初始化、Sidekick 继承与跨存储恢复一致性：

- BA-R01：pre-existing Native Selection 下 Sidekick 继承缺失/初始化失败。
- BA-R02：初始化竞态下 Sidekick 继承可能使用过期 Lead 候选。
- BA-R03：Fusion SQLite 与 Native Session Event Log 跨存储初始化中断后的恢复分类与配置保真。

目标是为 B1-B 提供可靠生产基线。本计划不是新 Milestone，不进入 B1-B～E。

## Entry Verification（2026-12-05）

- HEAD / `origin/main`：`3bae4afdf83847ddd4d07d4e69a903b03da66e37`；branch `main`；worktree clean。
- Baseline CI：run `47480358202` completed/success；macOS、ubuntu-latest、ubuntu-22.04、releases、gate 全 success。
- Node `v24.18.0`；pnpm `11.25.0`；DSH allowlist/minimum/pin/install tree 均精确 `0.2.2-rc.5`。
- 上一轮真实 Host run `evidence/m8-b1-a-real-host/2026-12-05T04-13-01-411Z/`、packed tarball SHA-256 `45a69d104d9961bbbeb299c37c3113c10e252b19b8562d110097cf35301e7618`、sealed coverage run `2b3ad488-9900-4297-a714-70e538c55504` 均保存。
- Accepted/Candidate/Bootstrap/Scope coverage 文件均未修改：Accepted `38f2d170…`、Candidate `792d120b…`、Bootstrap `ec008496…`、Scope `f13792f5…`。

## Contract Restatement

1. Native Session Model Selection 是 Lead 唯一当前配置权威；Fusion 不恢复 legacy Lead Override 写权威，不做双向同步。
2. Fusion Host 是 Sidekick 配置权威；显式 Sidekick Default 独立，未显式配置时只在首次合法 freeze boundary 继承有效 Lead Route。
3. Sidekick Freeze 是一次性 durable Fusion-owned configuration；freeze 后 Lead 变化不得重新计算或覆盖 Sidekick。
4. Fusion 自有初始化、恢复、派生、命令路径不得写 native global default；GD-B 只接受用户/native Lead entry 的原生副作用。
5. Schema v12、Projection Wire v2、Handoff Contract v1、DSH `0.2.2-rc.5`、Project Version `v0.0.0` 原则上不变。
6. Collaboration shell 存在不等于初始化完成；无法可信恢复时优先保守拒绝/明确未配置，不用当前默认或当前 Lead 猜测历史意图。

## Findings

| Finding | Entry status | 本轮处理 |
| --- | --- | --- |
| BA-R01 | 源码确认逻辑缺陷；尚无本轮保留的修复前真实 Oracle | characterization + failing native regression + minimal fix |
| BA-R02 | 源码支持风险；现有 race test 未断言 Sidekick Freeze | race oracle；按证据 fixed/verified 或 evidence-disproven |
| BA-R03 | 跨存储非原子事实成立；实际恢复后果待验证 | 持久化边界盘点 + fault injection + real restart evidence |

## Design Constraints / Candidate Directions

优先在现有持久化合同内完成。候选方向仅作为比较，不预设结论：

A. 调整事务/顺序边界，使必须持久化的 Sidekick 初始化意图与必要 shell/初始化事实在可证明安全的边界内提交。
B. 利用既有 durable audit、route rows、binding/native facts 区分 completed initialization、interrupted initialization 与 true legacy。
C. 无法可信恢复原始 Sidekick 意图时保持明确未配置/拒绝执行，要求合法显式配置。
D. 只有 A～C 被证明显然不足时，才向维护者提交最小持久化/Schema 阻塞建议。

尤其不得仅把 `freezeSessionRoutes()` 机械提前：继承值依赖最终有效 Native Lead Route，过早冻结可能加重 BA-R02。

## Implementation Phases

### Phase 1 — Characterization & Failing Oracles

- 审计 `freezeNewSessionRouting()`、`bindAgent()`、`ensureExistingSessionRouting()`、`observeLeadSession()`、`freezeSessionRoutes()` 与调用时机。
- 在未修改生产源码前添加/运行 BA-R01 failing Oracle，保留原始失败输出。
- 扩展 race oracle 断言 Sidekick Freeze 完整 provider/model/effort。
- 盘点跨存储初始化中间状态和可注入故障点。

### Phase 2 — Minimal Unified Initialization Fix

- 明确区分 Lead initialization candidate、effective native Lead route、explicit Sidekick default、Sidekick inheritance input、frozen Sidekick route。
- 在异步解析后的最终初始化提交边界读取可信 native route，并据此计算继承。
- 使初始化失败不会把未生效 Lead candidate 冒充有效路由。
- 按故障注入结果选择最小恢复策略；必要时保守拒绝而非猜测。

### Phase 3 — Regression Matrix

- R01 八类 Native Selection × Lead Default × Sidekick Default 组合。
- R02 race、effort-only change、post-freeze selection、append failure、repeated/rebind 边界。
- R03 shell/native-select/freeze/observe/restart/default-change/native-change/true-legacy 边界。
- Native Lead authority、legacy non-reapplication、cold unknown、retired commands、ordinary Session、GD-B 零写、Sidekick route/reset/freeze/history 非回归。
- 至少一个真实 scripted Sidekick request 使用正确冻结路由。

### Phase 4 — Production & Formal Verification

- 构建正式 Closeout 生产候选 tarball；不使用 B1-PRE dist patch。
- 隔离 DSH_HOME + real Host + scripted provider + 必要 Chromium/CDP，执行 RH-01～08；真实付费请求为 0。
- 执行 `pnpm verify:all`、`compat:check`、`coverage:scope`、`coverage:run`、collect/check/merge/diff、`docs:check`、`git diff --check`。
- 新 sealed coverage run 必须匹配最终候选；验证 Closeout 增量 base `3bae4af…` 与 B1-A 累计 base `01ebeae…` 的 changed-code 四项 exact 100%，并保持 historical regression PASS。
- 不修改 Accepted Baseline、历史 Candidate、Bootstrap Exception、Scope，不挂接旧 run。

## Validation

退出验收以维护者授权的 BAC-E01～18 为准。每项必须记录 verdict/evidence/test entry/limitations/blocker/remaining action。若 BA-R02 或 BA-R03 被真实证据排除，可记录 `NOT REPRODUCED — DISPROVED BY EVIDENCE`，但必须给出正负向证据。

## Risks

- 现有 Schema v12 可能不足以表达 interrupted initialization；若如此，停止并报告维护者裁决，不擅自升级。
- 真实进程崩溃窗口与函数异常不同；必须用隔离持久化状态/真实 restart 区分 in-process exception、transaction rollback、graceful restart、abrupt termination。
- Sidekick 继承语义不能变成持续动态绑定；修复不得破坏 Activation/Continuation/Handoff/Recovery 历史合同。
- 覆盖率必须证明条件组合而非仅分支执行。

## Documentation Impact

新增 Closeout report（建议 `docs/reference/m8-b1-a-closeout-report.md`），同步 Evidence Index、Traceability、Roadmap 中英文、Reference/Plan 导航、必要 AGENTS/Knowledge Notes，并在原 B1-A report 中增加 post-acceptance review record。不得改写原 B1-A 历史事实或假装缺陷不存在。

## Completion Criteria

只有 BA-R01 fixed/verified、BA-R02/BA-R03 由可信证据关闭、BAC-E01～18 阻塞项通过、真实生产候选与 coverage/工程门禁完整后，才可报告：

`B1-A-Closeout = COMPLETED / READY FOR MAINTAINER REVIEW`

不得自行 commit、push、tag、Release、npm publish，不进入 B1-B。

## Execution Record（2026-12-05）

- 修复已实施：两阶段 durable initialization（intent/completion）+ completion boundary native route重读 + explicit Sidekick优先 + malformed/pending fail-closed。
- 最终 full sealed coverage run `e691a900-2df3-44f8-99ac-8d12952d7052`：87 files / 807 tests，806 passed / 0 failed / 1 skipped；formal eligibility PASS。
- Closeout incremental changed-code：108/108 statements、99/99 branches、13/13 functions、86/86 lines，CLEAN/exact 100%。
- B1-A cumulative changed-code：176/176 statements、144/144 branches、19/19 functions、137/137 lines，CLEAN/exact 100%。
- Historical object-level regression：PASS（0 regressions / 0 unverified / 0 anomalies）。
- 详细判定、合同与限制见 `docs/reference/m8-b1-a-closeout-report.md`。
- 真实生产 packed Host/restart：`evidence/m8-b1-a-real-host/2026-12-05T05-43-31-790Z/`，82 checks / 0 failures；tarball SHA-256 `d385803a864c57b67a9efebd058b2078033cb591298a4e321b30918cdde6afda`。
- `pnpm docs:check` PASS。最终核查补齐：FR-01 raw Sidekick request capture、FR-02 pre-native-write/post-native-select/completed/rebind/true-legacy 持久化恢复矩阵、FR-03 durable intent 技术合同。
- `pnpm verify:all` exit 0；`pnpm docs:check` PASS；`git diff --check` PASS。
- Maintainer Acceptance = ACCEPTED WITH RECORDED LIMITATIONS；BA-R01/02/03 = CLOSED / VERIFIED；B1-A-Closeout = COMPLETED。
- 本 plan 按仓库规范归档。B1-B Authorization = NOT AUTHORIZED。
