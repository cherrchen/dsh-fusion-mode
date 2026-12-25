# M6 验证报告：用户控制、独立审批与 Runtime 兜底

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M6（含 M6-R 低内存构建重构、M6-S 原生 Sandbox 安全专项与 M6-Final 收尾） |
| 最终判定 | **G6 = PASS WITH LIMITATIONS；M6 = COMPLETED；Commit Readiness = READY；M7 Readiness = READY** |
| 参考 HEAD | `1834104c3e33acdb0742983950079de7cd710c72`（M5 收尾提交） |
| 工作树 | 未提交（M6/M6-R/M6-S/M6-Final 交付均为工作树差异；未 commit/push/tag/Release/npm 发布） |
| 项目版本 | `v0.0.0` |
| DSH 合同 | 最低支持版本、开发 Pin 与正式 allowlist 均为精确版本 `0.2.2-rc.5`（ADR-0033） |
| 运行环境 | macOS arm64，Node `v24.18.0`，pnpm `11.25.0`，真实 Chrome/CDP；M6-S 为非嵌套 macOS Seatbelt 环境 |
| 计划 | [M6 实施计划](../plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) |
| 状态参考 | [m6-state-schema.md](./m6-state-schema.md) |
| 证据索引 | [m6-evidence-index.md](./m6-evidence-index.md) |

## 1. 最终结论

M6 的用户控制、独立审批、Stop/Pause/Steering、恢复与 Runtime 兜底已经完成，并经真实 Web Host、真实浏览器、真实 Native Testkit、真实 SQLite、跨进程与真实 OS 进程证据验证。M6-R 解除低内存声明构建阻塞并把发布包声明门禁纳入正式合同；M6-S 在非嵌套 macOS 环境取得原生 `workspace-write` 强制证据；M6-Final 完成最低兼容版本提升、审批策略来源负例、非 Fusion 原生审批对照、重启后旧审批确定性拒绝复核与最终门禁。

最终不是无条件 PASS。保留的限制均有明确后续归属：正式审批/恢复 UI 属 M7，Windows/Linux/SSH/WSL Sandbox 覆盖属 M8，真实模型行为与 Runtime 阈值校准属 M9/OQ-025，真实 Provider E4 未授权且不是 G6 阻塞项。

## 2. M6-Final 收尾范围与结果

| 收尾项 | 结果 | 证据 |
| :--- | :--- | :--- |
| FC-01 最低兼容版本提升 | **完成**。`SUPPORTED_DSH_RELEASES=['0.2.2-rc.5']`，`MINIMUM_COMPATIBLE_DSH_RELEASE='0.2.2-rc.5'`，发布包全部 DSH peer 均为精确 rc.5；rc.1～rc.4 退休但历史记录保留。CI 版本轴由合同生成，当前为 `['0.2.2-rc.5']`；升级车道仍用于未来候选版本，不放松 strict 门禁。新增 ADR-0033。 | `tests/compat.spec.ts`、`evidence/m6-final/ci-release-axis.txt`、`evidence/m6-final/compat-check.log` |
| FC-02 审批策略来源保护 | **完成**。实现只在本次 delegation 新建 Sidekick 且该 Session **最新** `approval/policy` 事件证明 `policy='never'、source='delegation'` 时恢复 `ask`；用户后来的限制、缺失来源、非 never 状态均不提升；Resume 不重写；无法确认时记录 `approvalChannel=unavailable`。新增负例。 | `tests/unit/m6-approval-policy.spec.ts`；全量测试通过 |
| FC-03 非 Fusion 原生审批对照 | **完成**。安装 Fusion 服务与 `approvalBridge='hold'` 后，普通非 Fusion Session 的原生审批仍由原生 answerer 结算并执行；Fusion 不持有审批、不产生 Approval Record、Runtime Intervention、Tool Evidence 或 Control Command，也不创建 Fusion 域状态。 | `tests/native/m6-nonfusion-approval.spec.ts` |
| FC-04 重启后旧 Approval 确定性拒绝 | **完成**。真实 Host 重启后，启动恢复把旧 pending/resolving 审批持久化为 `uncertain`；浏览器回到原 Lead Session 后，旧 `/fusion approve <id>` 得到明确拒绝，不调用原生 settle、不重放工具、不写 marker、不产生新模型请求。此前“超时”是驱动停留在新会话首页、命令未进入原协作域，并非 Host 决议路径挂起；驱动已修正。 | `evidence/m6-final/restart/`（39/39） |
| FC-05 最终门禁与回归 | **完成**。本轮新产物 `pnpm verify:all` exit 0；37 测试文件，252 passed / 1 skipped；compose 32/32；pack/types/packed smoke 通过。新鲜重跑 Approval Allow 36/36、Deny 38/38、Restart 39/39。未修改生产 Sandbox/权限执行路径，因此按授权复用 M6-S 非嵌套 Sandbox 证据。 | `evidence/m6-final/gates/verify-all.log`、`allow/`、`deny/`、`restart/` |
| FC-06 文档同步 | **完成**。兼容矩阵、需求/架构、Roadmap、README、AGENTS、M6 状态参考、证据索引、双语 Agent Note、ADR-0033 与本报告同步；历史 M1～M5 结果未改写。 | `pnpm docs:check` |

## 3. 兼容性基线（FC-01 / ADR-0033）

正式合同现在是精确版本单例：

```text
MINIMUM_COMPATIBLE_DSH_RELEASE = 0.2.2-rc.5
SUPPORTED_DSH_RELEASES          = ['0.2.2-rc.5']
peerDependencies.@deepseek-ai/dsh* = 0.2.2-rc.5
development pin / lockfile / installed tree = 0.2.2-rc.5
```

这不是 `version >= 0.2.2-rc.5` 的范围承诺。未列入 allowlist 的未来版本在 strict 模式仍被拒绝；`DSH_FUSION_PRESET_COMPAT=warn` 只供升级车道验证 coherent-but-unlisted 候选版本，mixed/incomplete 仍 fail-closed。`tests/compat.spec.ts` 新增 rc.1～rc.4 退休版本的显式拒绝断言。CI 的正式矩阵由 `scripts/list-dsh-releases.mjs` 从合同读取，因此 rc.1 不再形成安装阻塞，也没有删除任何 rc.5 独有验证步骤。

## 4. 关键安全事实

1. **审批记录不是授权令牌**。Host 只记录 native approval request 的身份、activation、epoch 与 fingerprint；决议先在短事务内 CAS 到 `resolving`，原生 settle 在事务外完成，最终再写 `allowed/denied`。
2. **Fusion 不接管普通审批**。`approval/request` 的 prepended hold bridge 只有在请求 Session 能解析为 Fusion Sidekick binding 时才持有；否则立即 `next()`，普通 Session 保持原生审批路径。
3. **策略提升保守**。只有最新事件能证明 `never` 是 delegation 播种默认值，才恢复 `ask`；用户后续限制不会被旧 delegation 事件覆盖，Resume 永不重写。
4. **重启不重放**。Host 重启使原 native callback 消失；启动恢复把 pending/resolving approval 持久化为 `uncertain`，它不再是 pending、不可决议、不可重放，恢复确认也不会复活旧授权。
5. **原生 Sandbox 权威未退化**。M6-S 在非嵌套 macOS Seatbelt 中证明：工作区内写成功，越界写在授权前后均被拒绝，一次显式审批只放行一次对应操作，没有 `danger-full-access` fallback。M6-Final 未修改该生产执行路径。

## 5. 分层证据汇总

### 5.1 M6 原始与 M6-R 证据（历史保留）

| 场景 | 结果 |
| :--- | :--- |
| 真实 Web approval allow | `pnpm e2e:m6` 36/36 |
| Stop during pending approval | `pnpm e2e:m6:stop` 38/38 |
| Steering | `pnpm e2e:m6:steer` 36/36 |
| Stop during active PTC execution | `pnpm e2e:m6:stop-active` 38/38 |
| Abandon/replacement batch | `pnpm e2e:m6:abandon` 36/36 |
| 真实 SIGKILL crash recovery | `pnpm e2e:m6:crash` 11/11 |
| 单写者锁 | 33/33 |
| M6-R build/pack/type contract | 冷构建 4.29s、峰值 RSS 391MB、66 个 `.d.ts`、Tarball 231KB；`pack:check` 与 `types:packed` 通过 |

### 5.2 M6-S 非嵌套安全专项（历史保留，仍适用）

| 场景 | 结果 |
| :--- | :--- |
| macOS Seatbelt 预检 | 允许写成功、越界写拒绝、无 danger fallback |
| 原生 `workspace-write` E3 | 44/44；授权前后越界写均被拒绝，一次授权精确执行一次 |
| Pause/Resume | 41/41；同 UserTask/Batch/Sidekick，经新 resume Activation 继续 |
| Approval restart | 39/39；旧审批 durable `uncertain`，不可决议/重放 |
| Deny regression | 38/38 |
| M6-S final `verify:all` | exit 0；35 测试文件，249 passed / 1 skipped |

### 5.3 M6-Final 新鲜证据

| 场景 | 结果 | 证据 |
| :--- | :--- | :--- |
| Compatibility contract | `compat:check` 通过；CI axis 为 `['0.2.2-rc.5']` | `evidence/m6-final/compat-check.log`、`ci-release-axis.txt` |
| Focused FC tests | compat、审批策略负例、非 Fusion 原生审批对照通过 | `tests/compat.spec.ts`、`tests/unit/m6-approval-policy.spec.ts`、`tests/native/m6-nonfusion-approval.spec.ts` |
| Full engineering gate | `pnpm verify:all` exit 0；37 测试文件，252 passed / 1 skipped；compose 32/32；pack/types/packed smoke 通过 | `evidence/m6-final/gates/verify-all.log` |
| Approval allow | 36/36 | `evidence/m6-final/allow/` |
| Approval deny | 38/38 | `evidence/m6-final/deny/` |
| Host restart stale approval | 39/39；旧 approve 明确 `refused` | `evidence/m6-final/restart/` |
| Documentation gate | `docs:check` 通过 | `evidence/m6-final/docs-check.log` |

## 6. G6 最终验收矩阵

| 编号 | 最终判定 | 说明 |
| :--- | :--- | :--- |
| G6-01 前置工程修复 | **PASS** | PF-07/PF-08 已有 E1/E2 与锁回归；PF-08 事件作用域 plus M6-Final 非 Fusion 审批对照共同证明普通 Session 不进入 Fusion 状态。 |
| G6-02 真实 Web 控制接缝 | **PASS** | `/fusion` 只走原生命令注册与既有 Remote command 通道；命令审计为 user source，不产生模型请求。 |
| G6-03 整体 Stop | **PASS** | 审批待决 Stop 与活跃 PTC 执行期间 Stop 均有真实 Web 证据；Latch、epoch、撤销与 marker 负例成立。 |
| G6-04 安全操作收敛 | **PASS WITH LIMITATIONS** | `convergence` 与 phase 分离，真实场景不滞留 `cancel-requested`；极端迟到事件仍主要由 E1/E2 覆盖。 |
| G6-05 Pause 与恢复 | **PASS** | M6-S 41/41：Resume 通过 durable trusted interrupt handoff/effect 唤醒 Lead，同 Batch/Sidekick 新 activation 继续。 |
| G6-06 用户 Steering | **PASS** | 真实 Web 36/36：纠正撤回代际并取消 pending approval，同 UserTask/Batch 修订。 |
| G6-07 同批修订及废弃 | **PASS** | 真实 Web 36/36：旧 Batch abandoned、替代 Batch accepted、新 Sidekick 完成、UserTask closed。 |
| G6-08 独立审批与权限 | **PASS** | Allow/Deny 真实 Web 均通过；策略来源保护不覆盖更新的用户限制；原生 Sandbox 权威未退化。 |
| G6-09 审批竞态与重启 | **PASS** | M6-Final 39/39：重启后旧审批 durable `uncertain`、明确拒绝、无 replay、无新模型请求。 |
| G6-10 保守故障恢复 | **PASS** | 真实 SIGKILL 11/11；不 replay 旧 effect，uncertain 不伪造 confirmed，Recovery Case 需用户确认。 |
| G6-11 Runtime 故障分类 | **PASS WITH LIMITATIONS** | 机制经 E1/E2；真实模型误报率与阈值校准属 M9/OQ-025。 |
| G6-12 等价失败与提醒 | **PASS WITH LIMITATIONS** | 一次性 scoped nudge 不创建额外请求；生产质量待真实模型校准。 |
| G6-13 Forced Handoff 与防震荡 | **PASS WITH LIMITATIONS** | 客观事实、无伪造 completion/continuation/acceptance；阈值校准属 M9。 |
| G6-14 真实 Web 安全负例 | **PASS** | Stop/Deny/Steering/Pause/Stop-active/Restart/Abandon 均有真实 Web 证据；macOS workspace-write 强制证据 44/44。 |
| G6-15 历史回归与正式门禁 | **PASS** | M6-Final `verify:all` 全绿；compat/docs/diff 门禁同步；M1～M5 历史证据未被改写，本轮无相关生产路径变化，不机械重跑全部历史 E3。 |

**最终：G6 = PASS WITH LIMITATIONS。**

## 7. 允许的剩余限制

1. Windows/Linux/SSH/WSL 的完整 Sandbox 与平台覆盖：M8。
2. 正式审批面板、恢复面板、角色视图与 reconnect UI：M7。
3. 真实模型行为、Runtime 指纹/阈值、成本与质量校准：M9/OQ-025。
4. 真实 Provider E4：未授权、未运行；不是 G6 阻塞项。
5. 浏览器控制面仍是命令式最小操作面，不是产品化 UI；不影响权限安全。
6. `dsh headless` 内置应用拒绝 preset Session；无 UI 证据继续使用真实 Web-profile Host + `ctx.sessionController`。
7. 原生 Session 历史不自动回放；恢复 Case 如实呈现该限制。

这些限制不掩盖任何已知安全硬门槛：未发现用户权限被错误提升、旧 Approval 可迟到授权、非 Fusion Session 审批被接管、原生 Sandbox 权限退化、支持版本工程门禁失败或发布包合同失败。

## 8. M7 进入条件

M7 可以进入。前置条件为：

- 继续使用 M6 的可信命令/审批决议合同，不为 UI 绕过两阶段决议；
- 审批面板与恢复面板只是控制面投影，不把数据库行变成授权令牌；
- 保持无新增 Remote endpoint 的既有边界，除非另经架构决策；
- 保持 SQLite 唯一业务状态权威与原生权限/Sandbox 权威；
- M8/M9 的平台与真实模型限制继续显式跟踪。

## 9. 源码与交付完整性

- 未 commit、未 push、未 tag、未 Release、未发布 npm；版本保持 `v0.0.0`。
- 未修改上游 DSH；未降低安全要求；未重新引入 DTS bundling；未新增无理由 skip。
- 现有唯一 skipped 测试是既有条件性用例；本轮无新增 skip。
- `evidence/m6-final/` 是本轮新增证据目录；`evidence/m6/`、`evidence/m6-s/` 未被覆盖。
- 工作树包含 M6/M6-R/M6-S/M6-Final 的全部未提交成果，Commit Readiness 为 READY。
