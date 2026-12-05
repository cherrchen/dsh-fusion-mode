# M8-B1-A — Native Lead Authority & Persistence

## Goal

按 [ADR-0037](../../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) 已批准的 Mapping A，在正式生产源码中完成 Lead 配置权威、初始化、旧持久化兼容、命令退役与 Routing Projection 派生重构：Native Session Model Selection 成为 Lead 唯一 Session 配置权威，Fusion Host 保留 Sidekick 唯一配置权威，并为 B1-B 的真实协作执行验证提供可靠生产基线。

本计划只覆盖维护者授权的 **M8-B1-A**。不进入 B1-B、B1-C、B1-D、B1-E 或 M8-B2～G。

## Execution Record（2026-12-05）

**Status = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-05）。** B1AE-01～24、AR-A01～06、真实 packed Host、coverage 与工程门禁的最终权威记录见 [m8-b1-a-verification-report.md](../../reference/m8-b1-a-verification-report.md)。本 Plan 已按仓库规范归档；B1-B～E 仍 NOT STARTED / NOT AUTHORIZED。

## Background

- 正式实施基线：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`（`docs(m8-b1): conclude preflight and adopt native lead authority`）。
- 入口 CI：GitHub Actions Run `47354505740`，attempt 3，`conclusion=success`；`verify (0.2.2-rc.5, macos-latest)`、`ubuntu-latest`、`ubuntu-22.04`、`releases`、`gate` 全部 success。早前 macOS cancelled / gate failure 已由原工作流重跑补齐，未被当作测试失败或整体成功。
- 本机环境：branch `main`，worktree clean，Node `v24.18.0`，pnpm `11.25.0`，DSH 精确 `0.2.2-rc.5`；`pnpm compat:check` 与 `pnpm docs:check` 在入口核查中通过。
- 历史 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` 当前不可复现。已知根因类别是仓库内陈旧 `.pnpm-store` 与磁盘级 pnpm store 链接不一致；本计划不 purge `node_modules`、不修改 lockfile、不升级 pnpm/DSH，也不把 `pnpm_config_verify_deps_before_run=false` 固化为工程配置。
- Mapping A 权威 run `evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/` 存在：188 个文件、82 checks / 0 failures、零真实付费请求；关键 SHA-256 与记录一致（run.json `781e4865…`、capture `c07081bb…`、fusion-state `debc4b76…`、patch `eb8ba2a4…`、patched tarball `4ce775d4…`）。证据仍是 gitignored 本机保存；外部受控备份未完成，复验入口与移交方式已在 Evidence Index §15 如实记录。临时 Dist Patch 只属于实验装置，不得复制为正式实现。

## Current State

- M8-A = CLOSED；M8-B1-PRE = COMPLETED / PASS WITH LIMITATIONS；Mapping A = ACCEPTED；B1-A～E 在原基线中均为 NOT STARTED。
- 当前生产实现仍以 `route_overrides.lead` 作为 Lead 当前配置权威：`ensureExistingSessionRouting` 会在 rebind/restart 时把旧 Lead override 重新 `agent.model.select` 到原生 Agent；`projectedRoute` 优先读取 Lead override；`/fusion route lead` 与 `route-reset lead` 仍可写 Lead override。
- Sidekick 路由权威、Activation route snapshot、Continuation/Handoff/Recovery 及历史证据合同必须保持。
- SQLite Schema v12、Projection Wire v2、Handoff Contract v1、DSH pin `0.2.2-rc.5`、Project Version `v0.0.0` 不变。

## Scope

| 工作包 | 内容 | 主要退出证据 |
| --- | --- | --- |
| BA-01 | 当前 Host Lead/Sidekick 读写路径完整盘点；建立 characterization tests | 文件级读写矩阵；旧行为分类；不删除有效回归测试 |
| BA-02 | Native Lead Authority：读取原生 configured/next/lastUsed；消除旧 Lead override reapplication | 负向 Oracle：stale override=A、native=B，rebind/restart/next request 均为 B |
| BA-03 | 新 Fusion Session 一次性初始化、Hero 显式选择优先、provenance/审计、幂等与失败边界 | 初始化不写 native global default；重复 bind/restart/recovery 不重初始化 |
| BA-04 | Legacy Persistence Compatibility：保留 Schema v12 与旧行，语义降级为历史/初始化证据 | legacy 场景矩阵；不以旧快照冒充 current；不用当前默认重写历史 |
| BA-05 | 退役 `/fusion route lead` 与 `route-reset lead`；联合 reset 只重置 Sidekick；更新帮助/能力/必要 Client 入口 | 旧命令在任何写入前明确拒绝；Sidekick 命令保持 |
| BA-06 | `routing.lead` 从原生权威派生；冷 Session unknown/null；无写回/循环/串路由 | Projection 单元/E2；late update、多 Session、detached/restart 语义 |
| BA-07 | Sidekick Authority & Evidence 非回归 | Sidekick freeze/snapshot/activation route/history/statistics 不被 Lead 变化改写 |
| BA-08 | GD-B 边界验证 | 操作时间线区分实际写入、无调用、最终值不变；Fusion 自有路径零写入 |
| BA-09 | 按工作包 TDD | characterization → 新合同失败测试 → 最小实现 → 模块回归 |
| BA-10 | 真实 Host + packed 生产候选验证 | 精确 rc.5、隔离 DSH_HOME、真实 Chromium/CDP、Scripted Provider、零真实付费 |
| BA-11 | Coverage Gate | sealed run、collect/check/merge/diff/scope audit；Changed-code 四项精确 100% |
| BA-12 | 完整工程门禁与文档同步 | `compat:check`、`verify:all`、`coverage:scope`、`docs:check`、`git diff --check` |

## Non-goals

- 不 Fork 原生 Composer / Model Selector；不引入虚拟 Fusion Provider/Model；不接管 `/model`；不修改上游 DSH；不 Monkey Patch；不 DOM/CSS 绕过。
- 不新建第二套 ModelDirectory 或独立 Fusion Lead 配置系统；不双向同步 Native State 与 Fusion SQLite。
- 不实施 B1-B 完整 Lead/Sidekick 协作执行矩阵、B1-C 最终 Sidekick Slot Composition、B1-D 控制按钮、B1-E 集成验收。
- 不降低权限、Approval、Stop、Recovery、Handoff 合同；不改变普通 Session 原生模型行为。
- 不使用 M8-A-only Bootstrap Exception 豁免本阶段新增或修改代码；不接受新 Coverage Baseline；不新增 Coverage Ignore。
- 不 commit / push / tag / Release / npm publish。

## Design

### 权威模型

| 对象 | 唯一权威 | B1-A 行为 |
| --- | --- | --- |
| Lead current configured selection | Native Session Model Selection | 从 live Agent / 原生 projection 读取；不得由 `route_overrides.lead` 决定 |
| Lead pending/next selection | Native Session Model Selection | 与 current/lastUsed 明确区分，遵循原生下一 step/request 语义 |
| Lead active/last used route | Native request header / lastUsed | 只作为实际执行证据，不冒充 current configured selection |
| Sidekick configured route | `route_overrides.sidekick` | 保持 Fusion Host 唯一权威与 freeze 合同 |
| `route_overrides.lead` | 历史/初始化证据 | 保留旧行；不再 reapply；不作为 current authority |
| `routing.lead` projection | 派生值 | live/available native evidence 优先；不可用时 null/unknown |
| Fusion Deployment Defaults | `plugins.bundle.config` | 仅用于合法的新 Fusion Session 初始化；普通 Session 不读 |

### 初始化与 provenance

- 只有新 Fusion Session 的首次合法 Host binding 可以触发 Lead 初始化；rebind、Host restart、Recovery、Continuation、已有 collaboration 记录、普通 Session 均不得初始化。
- 初始化使用 Fusion Deployment Default，通过 `agent.model.select()` 写一次；不得调用 `agentDefaultModel.saveSelection()`。
- 用户 Hero 或首次发送前已经产生的原生 `model/selection` 优先；Fusion 不得覆盖。
- 初始化决策必须留下可审计证据，至少区分：Fusion Deployment Default 初始化、已有/用户原生选择、原生自动默认、legacy/native evidence、无法确认来源。优先使用现有 `route_overrides.lead` 历史行语义与 audit payload，不升级 Schema v12。
- 初始化、协作记录写入和 projection 发布不能假定跨系统原子事务；重复触发必须幂等，失败不得静默覆盖用户选择。

### 命令与 Projection

- `/fusion route lead` 与 `/fusion route-reset lead` 在任何配置写入前明确拒绝，返回迁移说明，不报告虚假成功。
- `/fusion route sidekick` 与 `/fusion route-reset sidekick` 保持；无角色联合 reset 的新语义是只重置 Sidekick。
- `routing.lead` 由原生权威派生；优先使用受支持的 session event/projection 生命周期。无 live/durable native evidence 时返回 null；不创建 Agent、不恢复执行、不以旧快照回退。

## Implementation

### Phase 1 — BA-01/BA-09 合同测试先行

1. 建立文件级读写矩阵与 characterization tests，标记：应保留旧行为、被 ADR-0037 取代行为、已知历史缺陷、无关细节。
2. 新增 B1-A 失败测试：stale override 不覆盖 native selection；Lead command rejection；joint reset Sidekick-only；projection derivation；initialization provenance/idempotence；legacy compatibility；Sidekick non-interference。
3. 记录被取代测试的旧 assertion、新 assertion 与对应 DEC-A 决策。

### Phase 2 — BA-02/BA-03/BA-04 Host Authority

1. 实现最小 Native Lead Route reader，区分 configured/pending-next/active/lastUsed/unavailable。
2. 改 `bindAgent` / `ensureExistingSessionRouting`：旧 Lead override 不再 apply；仅 Sidekick materialization 保留。
3. 改新 Session 初始化：deployment default 一次性 `agent.model.select`；Sidekick freeze 保持；provenance/audit。
4. 保持 Schema v12；审查 legacy rows 与全部字段消费者。

### Phase 3 — BA-05/BA-06 Command & Projection

1. 退役 Lead route/reset 写入；修改 joint reset、usage/help/capability 与必要 Client 调用。
2. `projectedRoute('lead')` 改为 native-derived；增加 native selection event/projection 触发机制（无重入、无循环、无重复订阅）。
3. 更新必要文档与迁移说明。

### Phase 4 — BA-07/BA-08 非回归

1. 跑 Lead/Sidekick route 独立性、freeze、historical evidence、statistics、recovery/continuation 相关单元与集成回归。
2. 用独立时间线验证 GD-B：Fusion 初始化、Sidekick route/reset、rebind/recovery/projection/rejected command 零 native global default 写入。

### Phase 5 — BA-10/BA-11/BA-12 正式验证

1. 使用真实生产源码构建 bundle，pack tarball，在隔离 DSH_HOME + 精确 rc.5 + 真实 Chromium/CDP + Scripted Provider 下执行 B1-A Authority/Persistence Oracle，包括 reload 与至少一次真实 Host restart。
2. 运行完整工程门禁：`pnpm compat:check`、`pnpm verify:all`、`pnpm coverage:scope`、`pnpm coverage:run`、collect/check/merge/diff、`pnpm docs:check`、`git diff --check`。
3. 编制 `docs/reference/m8-b1-a-verification-report.md`、Evidence Index 导航与 B1AE-01～24 逐项判定。

## Validation

- 每个测试必须有真实行为 Oracle；不得只断言函数被调用，不得用过度 Mock 使错误权威路径无法执行，不得通过 snapshot 更新掩盖回归。
- 真实 Host 验证不得使用 Mapping A 临时 Dist Patch；必须使用本阶段生产源码构建的真实 packed plugin。
- 真实付费 Provider 请求必须为零；Scripted Provider capture 是强制证据。
- Coverage：新增/修改可执行代码的 Changed Statements / Branches / Functions / Lines 必须按精确计数全部 100%；不得引用 M8-A Bootstrap Exception。`PASS-CANDIDATE` 不得冒充 historical regression 或 accepted baseline。
- 局部测试可用于迭代，但最终不得以局部测试冒充退出门禁。

## Risks

| 风险 | 处理 |
| --- | --- |
| rc.5 `model/selection` 无 writer/source，难以完美区分用户选择与 Fusion 初始化 | 使用初始化时机、Session 事件存在性、Fusion audit/provenance 与 route override 历史行联合判定；无法确认时显式标 unknown，不伪造来源 |
| 初始化与原生选择并发，或 Host 在跨存储边界退出 | 幂等、一次性、保守不重写；测试重复 bind/failure/retry；必要时提交受控设计问题而非擅自升级 Schema |
| 冷 Session 无 live Agent，无法证明 current native selection | 返回 null/unknown；不得用旧 Lead override 冒充；若为填充 UI 创建 Agent 则视为违规 |
| 旧测试大量依赖 Lead route command | 逐条分类并改写为 ADR-0037 新合同，不删除有效 Sidekick/安全回归 |
| Coverage 100% 对竞态/错误分支成本高 | 按工作包 TDD 增量闭合；无法覆盖时报告 BLOCKED，不申请默认豁免 |
| 本机 pnpm 依赖预检再次触发非 TTY 错误 | 记录真实原因；优先使用仓库支持的可重复安装或隔离环境；不 purge、不修改 lockfile、不以永久配置掩盖 |

## Documentation Impact

- 本 Plan：`docs/plans/active/2026-12-04-m8-b1-a-native-lead-authority.md`。
- 新增/更新：`docs/reference/m8-b1-a-verification-report.md`、`docs/reference/m8-evidence-index.md`、相关架构/验收/迁移说明、必要 `.agent/note/` 知识（中英同步）。
- 更新 `docs/plans/README.md` / `README.en.md` 的 active 索引。
- 仅做必要历史状态澄清：Composer Fork/MSF/Auth round 标记为历史；不重开 ADR-0037 已批准架构，不删除负面发现。

## Completion Criteria

- B1AE-01～24 逐项给出 Verdict / Evidence / 实际测试入口 / Limitations / Remaining Action / 是否阻塞 B1-A / 是否属于 B1-B 后续验收。
- 真实生产 packed Host Authority/Persistence Oracle 全部通过或如实报告阻塞；零真实付费请求。
- Changed-code 四项精确 100%，适用 historical regression/scope/identity 门禁通过。
- `pnpm docs:check`、`pnpm compat:check`、`pnpm verify:all`、`git diff --check` 通过。
- 无越权、无后续阶段实施、无 commit/push/tag/release/publish。完成后停止并等待维护者审查。
