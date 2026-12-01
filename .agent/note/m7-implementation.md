<div align="center">

# M7 Implementation Agent Knowledge Note

中文 | [English](./m7-implementation.en.md)

</div>

> 供后续 Coding Agent 快速接手 M7 Implementation（M7-B～G）的稳定结论。事实来源为 [M7 验证报告](../../docs/reference/m7-verification-report.md)、[M7 证据索引](../../docs/reference/m7-evidence-index.md)、[M7 状态参考](../../docs/reference/m7-state-schema.md) 与 [M7 Client 技术架构](../../docs/architecture/m7-client-technical-design.md)。本笔记只记录"必须知道、否则会做错"的内容。

## 1. 当前状态

- M7-B～F 已交付正式产品面；Implementation Preflight PRE-01～03 以 E1/E2 关闭。
- **M7 Implementation = COMPLETED；M7-G = COMPLETED（2026-11-30 外部验证）；G7 = PASS（G7-01～12）；M7 Milestone = READY FOR FINAL MAINTAINER REVIEW；External Validation Required = NO（已完成）。** 以下为 M7-B～G 历史证据：非嵌套 macOS `workspace-write` 46/46、deny/Stop/旧审批 40/40/41、卸载专项（`dsh plugin remove`）52/52；Tarball SHA-256 为 `102ac206…`。M7-IRF 最终候选见下一行。
- 版本 `v0.0.0`；DSH 精确 `0.2.2-rc.5`；M7-IRF 已完成并取得新鲜证据，最终候选已按维护者 2026-12-01 授权 commit/push；未 tag/Release/publish。M7 Final Closeout（FC-01～07）已执行，最终候选与事实见第 7 节；2026-12-01 非嵌套 macOS 外部验证在同一候选上补齐 G7-12（Sandbox 46/46、M6 38/38、生命周期 159/159 + 1 N/A、`verify:all` exit 0），G7 = PASS；**G7 Maintainer Acceptance = PENDING FINAL REVIEW**。M7-IRF 历史 Tarball SHA-256 `46291253…`（430,898 B / 111 members）；非嵌套 macOS `e2e:m6:sandbox` 46/46。

## 2. 必须保持的工程事实

1. **Sidekick 直接输入按身份分级**：当前代际 owner → 整域撤回（取消审批、activation uncertain、batch interrupted、epoch+1、owner 回 Lead）；历史/已退役 → 幂等拒绝且**不写任何域状态**；retained → 只隔离该 Session（自身 binding/batch/审批），不碰当前代际。隔离后 Session 不可再 Resume/Rework；Stop 永久 latch 不被放宽。
2. **审批操作事实以 Native Turn 为界**：`resolveOperationFacts` 只看 `(turnStart, ask.seq]` 的 call 相事件（`tool/call`/`tool/ptc-dispatch-start`），必须唯一候选、参数可无损 JSON；否则 fail closed（不提供可决议入口）。模型 justification 只是 `summary`，不能替代 `operationSummary`；canonical 只进指纹，不展示。
3. **Resource 归属以 Fusion 投影为唯一依据**：Lead 必须是 Fusion Lead；目标 Session 必须出现在该域 `sidekickHistory`（当前或历史）；native parent 只作一致性校验。普通 Agent Team 子会话、他人 Sidekick、伪造地址一律拒绝。历史浏览只读、不激活 Agent、不发模型请求。
4. **工作台自动跟随的边界**：只有"当前视图由本控制器自动打开"时才跟随新 Batch 切换；用户通过历史选择器打开的身份永不被抢；"返回当前"是唯一出口。布局偏好（可见性、首次自动展开）按 Lead 存本机，不是 Host 业务状态。
5. **连接门禁有两层**：原生 `connection.state` + Fusion 只读 liveness 探针（原生只读 RPC，失败即 stale）。断线时状态条标 stale、审批/Recovery/控制禁用、不自动重放；恢复后重新取得权威投影。探针不发模型请求。
6. **部署默认与 Session 快照（M7-IRF 后）**：部署默认只存在于原生插件配置（`dsh-fusion-mode-service` 的 volatile `defaults`/`ui`），由原生 settings 文档持久化；`fusion_settings` 不再是全局默认权威且不再被读取。Lead Session 创建时把两角色配置冻结到 v8 `route_overrides`，新 Batch、同批 Resume/Rework 与 Lead 下一合法请求只读该快照；`/fusion route-reset` 用当前部署默认覆盖快照，不删除后动态跟随；`/fusion default-route` 已移除。
7. **Wire v2 兼容扩展**：`sidekickHistory`（≤20）、`defaultRouting`、`plan.tasks`（≤40）都是追加字段；旧记录缺失时共享 validator 归一化为空，不使整条投影失效。语义去重仍排除 `updatedAt`/revision。
8. **统计按 Lead 折叠**：Lead + 全部历史 Sidekick；缓存率 = cacheRead/(cacheRead+uncachedInput)；速率 = ΣdecodeTokens/ΣdecodeMs（不得平均各角色速率）；缺失字段显示不可用，不造 0。
9. **正式原型清理后不得回退**：Foundation 的 `ControlPanel` 已删除；不要再把 epoch/stateVersion/convergence 原文放回产品界面。测试用不可见 `data-fusion-*` 属性不属于用户界面。
10. **E3 驱动契约**：`drive-m7.mjs` 依赖的关键 selector（`data-fusion-panel`、`data-fusion-action`、`data-fusion-approval*`、`data-fusion-recovery*`、`data-fusion-handoff-card`、`data-fusion-pane-*`、`data-fusion-hero-preset`、`data-fusion-readonly`）是证据接口，改动需同步驱动与检查。
11. **真实 transport 中断**由 TCP proxy 断开已建立的连接制造（`createTcpProxy` + `FUSION_TRANSPORT_DIR` 控制文件）；不要用 `Network.emulateNetworkConditions` 冒充断线——它不会关闭已存在的 WebSocket。
12. **正式 packed E3 是唯一 E3 对象**：`pnpm pack` Tarball → 仓库外 `DSH_HOME`，生产默认 `approvalBridge: hold`。M7-IRF 最终 Tarball SHA-256 `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 B / 111 members）；提交后在 HEAD 重建并以该 artifact 重跑全部 E3/生命周期/控制/Sandbox 证据。

## 3. 快速验证

```bash
env pnpm_config_verify_deps_before_run=false pnpm verify:all   # 全量门禁
env pnpm_config_verify_deps_before_run=false pnpm e2e:m7        # allow 62/62
M7_SCENARIO=lifecycle env pnpm_config_verify_deps_before_run=false pnpm e2e:m7
M7_SCENARIO=stop env pnpm_config_verify_deps_before_run=false pnpm e2e:m7
env pnpm_config_verify_deps_before_run=false pnpm e2e:m7:recovery
M6_SCENARIO=pause env pnpm_config_verify_deps_before_run=false pnpm e2e:m6
env pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox   # 非嵌套 46/46
node scripts/e2e/m7-uninstall.mjs                                  # 卸载（plugin remove）52/52
```

> 本机 pnpm store 元数据不一致，必须带 `pnpm_config_verify_deps_before_run=false`；这是环境适配，不是仓库配置。


## 5. M7-IRF（2026-12-01）审查修复事实

1. **部署默认的唯一权威是原生插件配置**：`dsh-fusion-mode-service` 行声明 schemastery `Config`，只有用户可编辑字段 `.volatile()`；原生 settings 文档持久化，`plugins.bundle.config`（key = 包名 `dsh-fusion-mode`）是唯一产品入口。SQLite `fusion_settings` 不再被读取为全局默认，`/fusion default-route` 已移除，模型菜单只承载当前 Session 配置。
2. **Session 配置在创建时冻结**：`bindAgent` 把合法部署默认写入 `route_overrides` 双角色快照；新 Batch、同 Batch Resume/Rework、Lead 下一合法请求只读快照；Reset 用当前默认覆盖快照，不是删除后动态跟随；旧 Session 只按记录的 binding/activation 证据补齐。
3. **Recovery 不再手工输入版本**：`caseId + stateVersion` 在面板首次出现时冻结，状态变化判 stale 并要求刷新后重新确认；Host CAS、无超时、occurrence identity、未知效果不收敛不变。
4. **统计覆盖完整协作域**：Host 用 `sessionQuery.filterSessions` + `sessionProjectionCache.cachedSnapshot` 折叠导航上限之外的 Sidekick，随投影发布 `statsAggregate` 与 coverage；客户端 store 在真实投影变化时批量重算、Lead 无条件订阅、缺失标 partial、缓存率/速率只在覆盖匹配时计算。
5. **连接门禁是代际 + 同步证明**：`FusionReadiness` = `connection.generation` + 该 Session 的 `refreshProjections` 完成 + `state==='ready'` + live binding + 合法 fusion face；READY 之前不排队、不重放、不乐观更新。探针为插件级参考计数、单飞、有界超时。
6. **工作台按 binding 身份而不是 Session id 管理**：binding 替换时解绑旧 store、清退旧 pane、订阅新 store；程序性收尾不写用户可见性偏好；原生设置提供首次自动展开偏好。
7. **归档准入与运行中卸载**：Host 报告 `fusion` 活动族使 plain archive 被拒绝；stop-and-archive 走 durable Pause 撤回执行；归档中拒绝融合控制，wire 增加 `sessionArchived`。rc.5 没有 Session 删除操作（G7-11 删除项 NOT APPLICABLE 有上游依据）；web profile 的 `dsh plugin remove` 由 HMR live recompose，卸载的插件 fiber 会 dispose 它创建的 Sidekick Agent。
8. **构建**：新增唯一运行时库依赖 `@deepseek-ai/schemastery`（与 DSH 同版本线，`~3.19.0`），用于声明插件原生配置 schema；M6-R 低内存构建、模块化 DTS、单一发布包均未改变。
9. **原生 Sandbox 已在最终候选补证**：2026-12-01 非嵌套 macOS `sandbox-exec` 预检 exit 0，`e2e:m6:sandbox` 46/46（同一 Tarball）；workspace-write / full enforcement、工作区内写入、越界写拒绝、一次 allow-once、审批后越界仍拒绝，无旧审批/Effect 重放。

## 6. 显式限制（M7-IRF 更新）

原生 Settings roster 仍列出 `fusion-sidekick`；held 审批使用 Fusion-owned 卡片；A2 为右栏 pane；布局为 Fusion-owned（按 Lead 本机存储），统计为 Host 有界折叠 + 客户端合并；E4/M8/M9 未执行；最终 G7 判定与发布待维护者审查。rc.5 没有独立 disable 之外的第二套禁用机制（插件行 `disabled` override 与 bundle 选择是唯一原生路径），也没有 Session 删除；运行中卸载只对启用 HMR 的 web profile 是 live 行为，headless/sdk/acp 需要重启。

## 7. M7 Final Closeout（2026-12-01）事实

1. **基线与工作树**：基线 `main/3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`；本轮 FC-01～07 改动已于 2026-12-01 按维护者授权提交并推送到 `origin/main`（未 tag/Release/publish）。最终候选 Tarball（当前工作树 `pnpm pack`）SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`（439,745 B / 111 members）；`types:packed`（34 peers，strict consumer）、`smoke:packed` 32/32、`compat:check`、`docs:check` 通过；最终 packed E3 与 `verify:all` 结果以 [M7 验证报告](../../docs/reference/m7-verification-report.md) 为准。
2. **连接同步凭证（FC-04）**：rc.5 不保证 Binding 替换伴随新 Connection Generation（binding 是本地引用计数 Session 实例，per-Session projection store 跨 binding 存活）。同步凭证 = Connection Generation + `sessions.binding()` 对象身份 + per-Session synchronization epoch；binding 替换/消失/重现、projection read 离开 ready、liveness 失效、generation 变化与迟到结果都会撤销凭证，liveness 恢复只重新同步、不直接恢复写资格。E1 27 项（19 既有 + 8 新增）。
3. **统计围栏与覆盖（FC-03）**：Host 折叠以折叠开始时的 durable scope signature 为身份，提交前复核当前 scope + fold generation + in-flight；作用域迁移立即让已提交 Aggregate 失效（发布 null），旧折叠/迟到/dispose 结果丢弃。Wire v2 追加 `FusionStatsAggregate.statsComplete`（旧记录归一化 false）。Client 逐指标/逐 Session 计算覆盖，Lead 统计缺失时整体绝不 complete，Cache Ratio/Decode Rate 按匹配覆盖计算。
4. **模型配置（FC-01/02）**：显式配置但不可用的 Lead 默认原样冻结、不再替换，请求在 provider I/O 前显式失败（零替代请求/零替代 Session），纠正后同一 Session 继续；`/fusion route-reset` 与 `/fusion route` 同一 live-Agent 生效合同（Lead + 当前驻留 Sidekick 的下一次合法请求生效，不中断在途执行）。E2 各 4 项。
5. **归档与卸载（FC-05）**：rc.5 归档先写、stop 后请求、provider 失败不回滚，故 durable Pause 未持久化时只能运行时保守撤回（撤回 Lead/Activation/Subagent、settle held approvals、清理 staged/nudge、抑制自动 report），不写 Stop latch、不写 durable pause、不伪造 settled。插件 fiber unload 时新增 `fusion-mode.held-approvals` effect（最后注册→最先 dispose）显式 settle 全部 held approvals 为 cancelled，durable 保持 pending 由下次 recovery 处理。E2 2 项；E3 `m7-uninstall` 159/159 + 1 N/A（待决审批 phase 62 项，新增 10 项）、新 `m7-closeout-lifecycle` 54/54。
6. **E2E 资源治理（FC-07）**：所有真实浏览器 E2E 的 Chrome 由父 Runner 的 Managed Browser 持有、Driver 只 attach；共享 `scripts/e2e/browser.mjs`；唯一 Run ID/Profile、动态 DevTools 端口、归属证明、`Browser.close`→SIGTERM→SIGKILL 有界降级、幂等 dispose、Lease 定点回收。旧正常退出基线残留 10 进程 / 187,572 KB / 端口开放 / Profile 残留 → 新实现 0；15 项进程级测试；3 轮真实 Chrome 测量零残留；9 个 Runner 入口真实运行过。**只属测试基础设施，不改产品合同**；细节见 [M7 E2E 浏览器资源管理](../../docs/reference/m7-e2e-browser-resource-management.md)。
7. **边界**：FC-06 的全量 packed E3 与 `verify:all` 在最终候选上执行，结果以 [M7 验证报告](../../docs/reference/m7-verification-report.md) 为准；非嵌套 macOS 原生 Sandbox 已于 2026-12-01 在同一最终候选上补齐（Sandbox 46/46、M6 38/38、生命周期 159/159 + 1 N/A、`verify:all` exit 0、Artifact 重建 byte-identical），G7-12 = PASS、G7 = PASS，G7 Maintainer Acceptance = PENDING FINAL REVIEW；M1/M3 既有 stale console 断言已在提交前修正并真实回归通过（m1-web 33/33、m3-web 52/52）；E4/M8/M9 仍未授权。
