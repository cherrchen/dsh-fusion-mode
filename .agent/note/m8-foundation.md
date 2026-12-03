<div align="center">

# M8 Foundation 与能力审计知识笔记

中文 | [English](./m8-foundation.en.md)

</div>

## 本笔记的作用

记录 M8-A 阶段确立、后续会反复使用的**事实与判断**，避免重复调查。当前状态权威在 [路线图](../../docs/roadmap/README.md)；能力矩阵权威在 [M8 原生 UI 能力矩阵](../../docs/reference/m8-native-ui-capability-matrix.md)；覆盖率方法与范围权威在 [覆盖率范围与统计方法](../../docs/reference/m8-coverage-scope-and-methodology.md)。

## 必须记住的 rc.5 事实

1. **rc.5 发布包内含原始 `src/`**。安装树 `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*/…/src/` 可以直接读真实 TypeScript，不需要上游 main 分支。这是能力审计的首选证据来源。
2. **116 个 SlotMap 键 + 13 个 SlotFactory**，可用随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` 交叉校验完整性。
3. **`conversation.input.model` 是 single 槽**：最低 priority 渲染；同 priority 重复注册抛错；被遮蔽 entry 留在 ledger，dispose 后原生恢复。
4. **遮蔽会丢失子槽**：原生模型席位声明了 `.label` / `.options`；换人渲染后这两个子槽一并失去渲染权，会破坏其他插件（如 Agent Team）的既有扩展。**不要整槽接管模型选择器。**
5. **`conversation.input.model.options`（list）是官方扩展点**，上游 `dsh-client-ui-agent-team` 已在用；条目获得 `{locked, dismiss, reportFailure}`，`dismiss()` 关闭原生菜单并聚焦触发按钮。
6. **`ModelSelect` 组件未导出**；`ModelDirectory` / `ModelDirectoryResolver` 公开。
7. **`conversation.approval.card` 是 SlotFactory**，注释写明"caller owns authorization and persistence"，正好匹配 Fusion 的审批权威切分。
8. **原生 `TodoPanel` 存在**，但位于 `dsh-client-ui-conversation` 的 `conversation.input.dock` 的 `id: 'todo'` 条目；`dsh-client-ui-plan` 是 Plan Mode，不声明新槽。
9. **原生统计 pill**（`ActivityPill` / `UsagePill`）是 `conversation.composer.dock` 的 `id` 条目，源码注释支持"按 id 替换或新增单个 pill"；`ContextMeter` 硬编码不可扩展。
10. **rc.5 没有 "File Change Summary" 卡片**；Handoff 只能按通用 Action Card 视觉复刻。
11. **`conversation.chat.node` 的 key 是封闭 `ChatNodeKind` 联合**；Fusion 当前用 `as never` 注册 handoff 节点，M8-B3 必须消除。

## 必须记住的工程事实

12. **测试按相对路径导入 `packages/*/src`**，不是构建产物；因此覆盖率统计的是源码。
13. **52 条不变量**（`AGENTS.md`）在 M8 全程有效；M8-B～F 不得以 UI/性能为名改变授权、持久化或执行权威。
14. **覆盖率必须诚实**：未加载的生产文件以 0% 计入分母（已用正负对照证明）；不得以缩小分母或 unapproved ignore 达成 100%。
15. **Engineering 域包含 `scripts/e2e/browser.mjs` 等资源治理代码**，不得整体排除 `scripts/e2e/`。
16. **证据索引的设计事实**：`PtcEvidenceIndex` 无容量边界、单会话读取 O(全局)。
17. **Projection 的设计事实**：`coordinator.snapshot()` 每次 23 类全历史读取，含 `listBatches`×4、`listPlans`×3 重复调用。
18. **发布工程事实**：一次发布运行打包 7 次、无 SHA-256 记录、部分发布不可恢复、17 个第三方 action 全部可变 tag。

## 环境限制（本仓库以外）

19. 当前 Agent 运行在 DSH `workspace-write` 且 enforcement full 的宿主内：`/bin/ps` 与 `sandbox-exec` 返回 `Operation not permitted`。因此 **2 项进程身份测试** 在该环境必然失败，非产品回归。任何 macOS 原生 Sandbox 复验必须在非嵌套宿主进行。
20. Chrome 158 在本环境可启动，DevTools HTTP 端点与 CDP WebSocket 命令往返可用；但完整的 `Profiler.*` 序列与 Host 驱动场景未在本轮完成。

## 未决事项

见[M8 技术设计 §H 维护者待决策清单](../../docs/architecture/m8-technical-design.md#h-维护者待决策清单m8-a-产出)。