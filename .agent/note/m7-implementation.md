<div align="center">

# M7 Implementation Agent Knowledge Note

中文 | [English](./m7-implementation.en.md)

</div>

> 供后续 Coding Agent 快速接手 M7 Implementation（M7-B～G）的稳定结论。事实来源为 [M7 验证报告](../../docs/reference/m7-verification-report.md)、[M7 证据索引](../../docs/reference/m7-evidence-index.md)、[M7 状态参考](../../docs/reference/m7-state-schema.md) 与 [M7 Client 技术架构](../../docs/architecture/m7-client-technical-design.md)。本笔记只记录"必须知道、否则会做错"的内容。

## 1. 当前状态

- M7-B～F 已交付正式产品面；Implementation Preflight PRE-01～03 以 E1/E2 关闭。
- **M7 Implementation = COMPLETED；M7-G = COMPLETED（2026-11-30 外部验证）；G7 = PASS（G7-01～12）；M7 Milestone = READY FOR FINAL MAINTAINER REVIEW；External Validation Required = NO（已完成）。** 外部验证：非嵌套 macOS `workspace-write` 46/46、deny/Stop/旧审批 40/40/41、卸载专项（`dsh plugin remove`）52/52；Tarball 重构建 SHA-256 仍为 `102ac206…`。
- 版本 `v0.0.0`；DSH 精确 `0.2.2-rc.5`；未 commit/push/tag/Release/publish。

## 2. 必须保持的工程事实

1. **Sidekick 直接输入按身份分级**：当前代际 owner → 整域撤回（取消审批、activation uncertain、batch interrupted、epoch+1、owner 回 Lead）；历史/已退役 → 幂等拒绝且**不写任何域状态**；retained → 只隔离该 Session（自身 binding/batch/审批），不碰当前代际。隔离后 Session 不可再 Resume/Rework；Stop 永久 latch 不被放宽。
2. **审批操作事实以 Native Turn 为界**：`resolveOperationFacts` 只看 `(turnStart, ask.seq]` 的 call 相事件（`tool/call`/`tool/ptc-dispatch-start`），必须唯一候选、参数可无损 JSON；否则 fail closed（不提供可决议入口）。模型 justification 只是 `summary`，不能替代 `operationSummary`；canonical 只进指纹，不展示。
3. **Resource 归属以 Fusion 投影为唯一依据**：Lead 必须是 Fusion Lead；目标 Session 必须出现在该域 `sidekickHistory`（当前或历史）；native parent 只作一致性校验。普通 Agent Team 子会话、他人 Sidekick、伪造地址一律拒绝。历史浏览只读、不激活 Agent、不发模型请求。
4. **工作台自动跟随的边界**：只有"当前视图由本控制器自动打开"时才跟随新 Batch 切换；用户通过历史选择器打开的身份永不被抢；"返回当前"是唯一出口。布局偏好（可见性、首次自动展开）按 Lead 存本机，不是 Host 业务状态。
5. **连接门禁有两层**：原生 `connection.state` + Fusion 只读 liveness 探针（原生只读 RPC，失败即 stale）。断线时状态条标 stale、审批/Recovery/控制禁用、不自动重放；恢复后重新取得权威投影。探针不发模型请求。
6. **Schema v10 只加部署默认**：`fusion_settings` 存 `routing.default.lead|sidekick`；新 Session 在 `agent/created` 应用，既有 Session 保留自身覆盖/快照。解析顺序 显式 Session 覆盖 → 部署默认 → 声明式配置；非法值按未设置处理，不静默换模型。`/fusion route-reset` 只删 Session 覆盖。
7. **Wire v2 兼容扩展**：`sidekickHistory`（≤20）、`defaultRouting`、`plan.tasks`（≤40）都是追加字段；旧记录缺失时共享 validator 归一化为空，不使整条投影失效。语义去重仍排除 `updatedAt`/revision。
8. **统计按 Lead 折叠**：Lead + 全部历史 Sidekick；缓存率 = cacheRead/(cacheRead+uncachedInput)；速率 = ΣdecodeTokens/ΣdecodeMs（不得平均各角色速率）；缺失字段显示不可用，不造 0。
9. **正式原型清理后不得回退**：Foundation 的 `ControlPanel` 已删除；不要再把 epoch/stateVersion/convergence 原文放回产品界面。测试用不可见 `data-fusion-*` 属性不属于用户界面。
10. **E3 驱动契约**：`drive-m7.mjs` 依赖的关键 selector（`data-fusion-panel`、`data-fusion-action`、`data-fusion-approval*`、`data-fusion-recovery*`、`data-fusion-handoff-card`、`data-fusion-pane-*`、`data-fusion-hero-preset`、`data-fusion-readonly`）是证据接口，改动需同步驱动与检查。
11. **真实 transport 中断**由 TCP proxy 断开已建立的连接制造（`createTcpProxy` + `FUSION_TRANSPORT_DIR` 控制文件）；不要用 `Network.emulateNetworkConditions` 冒充断线——它不会关闭已存在的 WebSocket。
12. **正式 packed E3 是唯一 E3 对象**：`pnpm pack` Tarball → 仓库外 `DSH_HOME`，生产默认 `approvalBridge: hold`。本轮 Tarball SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`（364,594 B / 104 members）。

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

## 4. 显式限制

原生 Settings roster 仍列出 `fusion-sidekick`；held 审批使用 Fusion-owned 卡片；A2 为右栏 pane；布局/统计为 Fusion-owned；全局默认入口在模型菜单（未接原生设置槽位，UI-26 为已知替代方案）；卸载期间活动 Sidekick 专项已由外部验证补齐（52/52），DSH 无独立 disable 操作、Lead 归档/删除未单独验证；非嵌套 macOS OS Sandbox 强制已由外部验证补齐（46/46）；E4/M8/M9 未执行；最终 G7 判定与发布待维护者审查。
