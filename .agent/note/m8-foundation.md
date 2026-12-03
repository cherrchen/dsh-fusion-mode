<div align="center">

# M8 Foundation 与能力审计知识笔记

中文 | [English](./m8-foundation.en.md)

</div>

## 用途与权威

本笔记只记录 M8-A 确立、后续会反复使用且重新调查成本较高的**技术事实与工程经验**，不维护第二份进度总账或验收报告。

- 当前状态与发布口径：[路线图](../../docs/roadmap/README.md)
- M8-A 综合交付入口：[m8-a-final-report.md](../../docs/reference/m8-a-final-report.md)
- 原生能力权威：[M8 原生 UI 能力矩阵](../../docs/reference/m8-native-ui-capability-matrix.md)
- 覆盖率方法与数值：[方法与范围](../../docs/reference/m8-coverage-scope-and-methodology.md) / [基线](../../docs/reference/m8-coverage-baseline.md)
- 证据导航：[m8-evidence-index.md](../../docs/reference/m8-evidence-index.md)
- Finding 状态：[m8-a-foundation-closure-finding-ledger.md](../../docs/reference/m8-a-foundation-closure-finding-ledger.md)

## 必须记住的 rc.5 事实

1. **rc.5 发布包内含原始 `src/`**。安装树 `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*/…/src/` 可直接读真实 TypeScript，不需要上游 main 分支。这是能力审计的首选证据来源。
2. **116 个 SlotMap 键 + 13 个 SlotFactory**，可用随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` 交叉校验完整性。
3. **`conversation.input.model` 是 single 槽**：最低 priority 渲染；同 priority 重复注册抛错；被遮蔽 entry 留在 ledger，dispose 后原生恢复。
4. **遮蔽会丢失子槽**：原生模型席位声明了 `.label` / `.options`；换人渲染后这两个子槽一并失去渲染权，会破坏其他插件（如 Agent Team）的既有扩展。**不要整槽接管模型选择器。**
5. **`conversation.input.model.options`（list）是官方扩展点**，上游 `dsh-client-ui-agent-team` 已在用；条目获得 `{locked, dismiss, reportFailure}`，`dismiss()` 关闭原生菜单并聚焦触发按钮。
6. **`ModelSelect` 组件未导出**；`ModelDirectory` / `ModelDirectoryResolver` 公开导出且可直接复用。判断任何原生能力都要分开三条维度：源码存在 / 公开导出 / 可直接复用，不得互相替代。
7. **`conversation.approval.card` 是 SlotFactory**，注释写明 "caller owns authorization and persistence"，正好匹配 Fusion 的审批权威切分。
8. **原生 `TodoPanel` 存在**，但位于 `dsh-client-ui-conversation` 的 `conversation.input.dock` 的 `id: 'todo'` 条目；**未公开导出、无内容替换接口 → 不可直接复用**（P3 复刻依据是"存在但不可直接复用"，不是"上游没有组件"）；`dsh-client-ui-plan` 是 Plan Mode，不声明新槽。
9. **原生统计 pill**（`ActivityPill` / `UsagePill`）是 `conversation.composer.dock` 的 `id` 条目，源码注释支持"按 id 替换或新增单个 pill"；组件未导出，按 id 的 slot 条目是 P2 扩展点而非组件级复用；`ContextMeter` 硬编码不可扩展。
10. **rc.5 没有 "File Change Summary" 卡片**（UI-C06 归类为 `Unavoidable Upstream Limitation`）；Handoff 只能按通用 Action Card / `turnTail` 视觉惯例复刻。
11. **`conversation.chat.node` 的 key 是封闭 `ChatNodeKind` 联合**；Fusion 当前用 `as never` 注册 handoff 节点，M8-B3 必须消除。
12. **SP-01 的四维度必须分开**：Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC 75/75）；Configuration Authority = **NOT SINGLE AUTHORITY**（原生 Model 行与 Fusion 行双写者，原生实时模型变化不跟随 Fusion 路由快照）；Final Menu Architecture 的历史状态为 PENDING，随后由 **MD-02 Composer Selective Native Fork** 取代。SP-01-B（整体替换二级面板）在 rc.5 无法合法实现，Composer Fork 也不改变这一结论。
13. **`conversation.composer` 是 chain 槽**：Fusion Sidekick `ReadOnlyComposer` 已用 `select` 证明逐 Session 接管能力。M8-B1 目标架构（ADR-0036）只用该槽接管 Fusion Lead；普通 Session 必须保留真正原生 Composer，Sidekick 保留只读 Composer。完整可行性、许可证与依赖闭包 = PENDING B1-PRE，不得把目标架构当成已验证实现。
14. **M8-A 最终状态（2026-12-03）**：MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；Coverage Accepted Baseline = ACCEPTED（`scripts/coverage/baseline.accepted.json`，run `caa03602…`）；Plan 已归档；视觉参考 = ACCEPTED AS FOUNDATION，最终 UI 验收 = DEFERRED TO M8-B。Changed-code Gate 仍为 UNCOVERED / M8-A-only 例外；M8A-V10-F1 = OPEN；H07 根因未确立。

## 必须记住的工程事实

13. **测试按相对路径导入 `packages/*/src`**，不是构建产物；因此覆盖率统计的是源码。
14. **52 条不变量**（`AGENTS.md`）在 M8 全程有效；M8-B～F 不得以 UI/性能为名改变授权、持久化或执行权威。
15. **覆盖率必须诚实**：未加载的生产文件以 0% 计入分母（已用正负对照证明）；不得以缩小分母或 unapproved ignore 达成 100%。
16. **Engineering 域包含 `scripts/e2e/browser.mjs` 等资源治理代码**，不得整体排除 `scripts/e2e/`。
17. **Evidence Index 的设计事实**：`PtcEvidenceIndex` 无容量边界、单会话读取 O(全局)；M8-DEBT-01 仍开放。
18. **Projection 的设计事实**：`coordinator.snapshot()` 每次执行 23 类全历史读取，含 `listBatches`×4、`listPlans`×3 重复调用；M8-DEBT-02 仍开放。
19. **发布工程事实**：一次发布运行打包 7 次、无 SHA-256 记录、部分发布不可恢复、17 个第三方 action 全部可变 tag；M8-DEBT-03/04 仍开放。
20. **Coverage 身份是测量运行的属性，不是 Collection 的属性**。最终合同：`run.mjs` start → execute → seal，消费者只接受已验证 manifest；对象级比较；candidate/accepted 基线生命周期；全仓库 Scope 审计；Changed-code 四类对象判定。正式资格要求无选择器完整计划 + 真实 `vitest-results.json` + sealed 身份 + 报告摘要；partial/filtered/sharded 只作诊断。**不得把旧报告重新赋予新身份，不得重新 accept 或编辑 `baseline.accepted.json`，不得把 PASS-CANDIDATE 读作历史零退化。**
21. **一次性 Bootstrap Exception 仅限 M8-A**：Changed-code Gate = UNCOVERED / exit 1；M8-B～G 代码不得引用；闭合义务为 M8-E E-01。
22. **H07 = NON-DETERMINISTIC，根因 NOT ESTABLISHED**：失败路径已确立，合同未改，225 次重复未复现；不得宣称已修复或用 retry/sleep 掩盖。**M8A-V10-F1（Pause→Resume trusted click）= OPEN**，根因/产品缺陷/harness 缺陷均未确立；M8-B2 前置。
23. **独立验证不是第二台物理机**：同一物理宿主上的独立 clean checkout，维护者 Environment Waiver = APPROVED；它不替代 M8-D 的平台验证。证据身份以七项内容指纹绑定，不以可移动 `origin/main` 或后续文档提交代替验证源码候选 `21d0272…`。

## 未决事项

维护者决策与剩余事项见[综合报告 §10](../../docs/reference/m8-a-final-report.md#10-维护者决策清单)与[技术设计 §H](../../docs/architecture/m8-technical-design.md#h-维护者决策与剩余待决清单m8-a--m8-b)。MD-01 已接受 Coverage Accepted Baseline；MD-02 已批准 Composer Selective Native Fork 目标架构（可行性待 B1-PRE）；MD-03 已把视觉参考与最终 UI 验收分离。M8-A = **ACCEPTED WITH RECORDED LIMITATIONS**；M8-B = **NOT AUTHORIZED**。不得自行重新接受基线、批准架构、关闭 Finding 或启动后续阶段。
