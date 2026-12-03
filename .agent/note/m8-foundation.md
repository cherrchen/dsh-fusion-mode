<div align="center">

# M8 Foundation 与能力审计知识笔记

中文 | [English](./m8-foundation.en.md)

</div>

## 本笔记的作用

记录 M8-A 阶段确立、后续会反复使用的**事实与判断**，避免重复调查。当前状态权威在 [路线图](../../docs/roadmap/README.md)；能力矩阵权威在 [M8 原生 UI 能力矩阵](../../docs/reference/m8-native-ui-capability-matrix.md)；覆盖率方法与范围权威在 [覆盖率范围与统计方法](../../docs/reference/m8-coverage-scope-and-methodology.md)；M8-A 证据身份与历史计数对账权威在 [证据索引 §8](../../docs/reference/m8-evidence-index.md)。M8-A Review Checkpoint（`d0ccc47`）之后的 **Foundation Closure（FC-01～09）已执行并完成集成验证**，判定 **EXECUTED WITH LIMITATIONS（未接受，结果待维护者复评）**；计划、报告与发现台账见 [Foundation Closure 计划](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md)、[Foundation Closure 报告](../../docs/reference/m8-a-foundation-closure-report.md) 与 [Finding Ledger](../../docs/reference/m8-a-foundation-closure-finding-ledger.md)。

## 必须记住的 rc.5 事实

1. **rc.5 发布包内含原始 `src/`**。安装树 `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*/…/src/` 可以直接读真实 TypeScript，不需要上游 main 分支。这是能力审计的首选证据来源。
2. **116 个 SlotMap 键 + 13 个 SlotFactory**，可用随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` 交叉校验完整性。
3. **`conversation.input.model` 是 single 槽**：最低 priority 渲染；同 priority 重复注册抛错；被遮蔽 entry 留在 ledger，dispose 后原生恢复。
4. **遮蔽会丢失子槽**：原生模型席位声明了 `.label` / `.options`；换人渲染后这两个子槽一并失去渲染权，会破坏其他插件（如 Agent Team）的既有扩展。**不要整槽接管模型选择器。**
5. **`conversation.input.model.options`（list）是官方扩展点**，上游 `dsh-client-ui-agent-team` 已在用；条目获得 `{locked, dismiss, reportFailure}`，`dismiss()` 关闭原生菜单并聚焦触发按钮。
6. **`ModelSelect` 组件未导出**；`ModelDirectory` / `ModelDirectoryResolver` 公开导出且可直接复用。判断任何原生能力都要分开三条维度：源码存在 / 公开导出 / 可直接复用，不得互相替代。
7. **`conversation.approval.card` 是 SlotFactory**，注释写明"caller owns authorization and persistence"，正好匹配 Fusion 的审批权威切分。
8. **原生 `TodoPanel` 存在**，但位于 `dsh-client-ui-conversation` 的 `conversation.input.dock` 的 `id: 'todo'` 条目；**未公开导出、无内容替换接口 → 不可直接复用**（P3 复刻依据是"存在但不可直接复用"，不是"上游没有组件"）；`dsh-client-ui-plan` 是 Plan Mode，不声明新槽。
9. **原生统计 pill**（`ActivityPill` / `UsagePill`）是 `conversation.composer.dock` 的 `id` 条目，源码注释支持"按 id 替换或新增单个 pill"；组件未导出，按 id 的 slot 条目是 P2 扩展点而非组件级复用；`ContextMeter` 硬编码不可扩展。
10. **rc.5 没有 "File Change Summary" 卡片**（UI-C06 归类为 `Unavoidable Upstream Limitation`）；Handoff 只能按通用 Action Card / `turnTail` 视觉惯例复刻。
11. **`conversation.chat.node` 的 key 是封闭 `ChatNodeKind` 联合**；Fusion 当前用 `as never` 注册 handoff 节点，M8-B3 必须消除。

## 必须记住的工程事实

12. **测试按相对路径导入 `packages/*/src`**，不是构建产物；因此覆盖率统计的是源码。
13. **52 条不变量**（`AGENTS.md`）在 M8 全程有效；M8-B～F 不得以 UI/性能为名改变授权、持久化或执行权威。
14. **覆盖率必须诚实**：未加载的生产文件以 0% 计入分母（已用正负对照证明）；不得以缩小分母或 unapproved ignore 达成 100%。
15. **Engineering 域包含 `scripts/e2e/browser.mjs` 等资源治理代码**，不得整体排除 `scripts/e2e/`。
16. **证据索引的设计事实**：`PtcEvidenceIndex` 无容量边界、单会话读取 O(全局)。
17. **Projection 的设计事实**：`coordinator.snapshot()` 每次 23 类全历史读取，含 `listBatches`×4、`listPlans`×3 重复调用。
18. **发布工程事实**：一次发布运行打包 7 次、无 SHA-256 记录、部分发布不可恢复、17 个第三方 action 全部可变 tag。
19. **M8-A 证据身份事实**：`vitest-plain.log`（14:50:55）为 78 文件 / 601 passed；`vitest-coverage.log`（15:55:12）为 79 文件 / 637 passed，差值 = 新增 `tests/engineering/coverage-tooling.spec.ts`（+1 文件 / +36 用例）。两者不是同一测试集合，不能写"同左"。截图口径为 43 条编目 + 8 张探索帧 = 磁盘 51 张；45 无工件出处，UNCONFIRMED。完整对账与十项身份维度见[证据索引 §8](../../docs/reference/m8-evidence-index.md)。
20. **Coverage 身份事实**：M8-A 的 `report-identity.json` 由 Collection 阶段写出，无 run manifest；文档中的 `8ccb8ede…` 与机器可读的 `5f012b84…`（134 文件）不是同一源码状态，前者不可复现 → UNCONFIRMED。Foundation Closure FC-01 已把身份改为采集运行时属性：官方 sealed run（runId `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d`）产生 manifest，`baseline.candidate.json` 为 diagnostic-only，**Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**；此后不得再把旧报告重新赋予新身份。

## Foundation Closure 执行结果（2026-12-03）

- **总判定**：FC-01～09 已执行并完成集成验证 = **EXECUTED WITH LIMITATIONS（未接受）**；M8-A Implementation Review = **PENDING RE-REVIEW**，Maintainer Acceptance = **PENDING REVIEW**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**；G8 = NOT RUN；Release Readiness = NOT READY；Project Version `v0.0.0`。报告见 [Foundation Closure 报告](../../docs/reference/m8-a-foundation-closure-report.md)。
- **SP-01（FC-06）**：真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium + 隔离 `DSH_HOME`/Profile + 脚本化 Provider，**75/75**、CleanupOutcome `VERIFIED_CLEAN`、零真实 Provider 请求、Fusion 参考 Artifact `9535513c…` 逐字节一致。四维度分开：Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC）；Configuration Authority = **NOT SINGLE AUTHORITY（负面发现）**；Final Menu Architecture = PENDING MAINTAINER APPROVAL。权威报告：[SP-01 隔离 PoC 报告](../../docs/reference/m8-sp01-native-model-selector-poc.md)。
- **SP-01-B**：rc.5 **无法合法实现**整体替换二级面板——触发按钮与弹层在同一未导出 `ModelSelect` 组件内，单槽遮蔽会丢失 `.label`/`.options` 子槽并破坏其他插件扩展；需要上游弹层内容扩展合同（SP-01 报告 §7）。
- **H07（FC-08）**：分类 **NON-DETERMINISTIC**；失败路径 **ESTABLISHED**（`#releaseHost` listener 枚举分支）；根因 **NOT ESTABLISHED**（225 次有界重复 0 次再现；CI 工件只保留断言、无 report）；回归 NOT CONFIRMED；合同 UNCHANGED；H07 RETAINED。H02/H03/H07 失败消息现已携带完整 release report；可复现程序 `tests/fixtures/e2e-chrome/h07-repetition.mjs`（`--iterations` / `--concurrency` / `--negative-oracle`）。不得宣称该 flake 已修复或归因于环境。权威记录：[H07 专项调查](../../docs/reference/m8-h07-investigation.md)。
- **Coverage 基础设施**：官方 sealed run（runId `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d`）；对象级防退化；candidate/accepted 基线；merge 与真实 Node/Chromium 多层采集实验；全仓库 Scope 审计 0 unclassified、Approved Ignore = 0；Changed-code Coverage 本轮自检 **DIAGNOSTIC / exit 3**。**Test Execution Gate = FAIL（2 项环境阻塞）**，**Coverage Gate = DIAGNOSTIC-ONLY**；不得宣称完整测试通过或 Coverage PASS。自并发症计入 M8-E E-01。
- **Artifact**：重构建 SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`、476,306 B、114 members，与 M8-A 参考逐字节一致。

## 环境限制（本仓库以外）

21. 当前 Agent 运行在 DSH `workspace-write` 且 enforcement full 的宿主内：`/bin/ps` 与 `sandbox-exec` 返回 `Operation not permitted`。因此 **2 项进程身份测试** 在该环境必然失败，非产品回归。任何 macOS 原生 Sandbox 复验必须在非嵌套宿主进行。
22. Chrome 158 在本环境可启动，DevTools HTTP 端点与 CDP WebSocket 命令往返可用；但完整的 `Profiler.*` 序列与 Host 驱动场景未在本轮完成。

## 未决事项

见[M8 技术设计 §H 维护者待决策清单](../../docs/architecture/m8-technical-design.md#h-维护者待决策清单m8-a-产出)与 [Foundation Closure 计划](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md)。当前仍未决：SP-01 Final Menu Architecture = PENDING MAINTAINER APPROVAL；配置权威映射 A/B/C/D 与原生 `agentDefaultModel` 全局写入冲突待裁决；Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL；Python 工程脚本覆盖率合同待定；Changed-code Coverage 自并发症列入 M8-E E-01。M8-A Foundation Closure = **EXECUTED WITH LIMITATIONS**（未接受，结果待维护者复评）。

**R01-F1（2026-12-03 增量复审）**：Formal Run Eligibility 合同已闭合。**Test Execution Gate**（执行成功）、**Test Suite Completeness**（用无选择器的完整计划 + 真实 `vitest-results.json` 摘要/解析/计数一致判定）、**Coverage Evidence Integrity**（sealed manifest + REQUIRED 报告摘要）与 **Formal Baseline Eligibility**（三门同时 PASS）分开报告。局部/过滤/分片/配置替换/报告覆盖运行只作诊断证据；`collect --write-baseline` 与 `baseline accept` 以 `not-formal-run` 拒绝局部运行；`merge` 记录输入资格且自身永久 `NOT_ELIGIBLE`。完整分批正式合同仍未实现（M8-E 另行设计）。回归：`tests/engineering` 170 passed；真实反例见 `evidence/m8-a-foundation-closure/r01-f1/`（gitignored）；本机 Coverage 仍为 diagnostic-only，正式基线待外部非嵌套宿主产生。
