<div align="center">

# M8 Foundation 与能力审计知识笔记

中文 | [English](./m8-foundation.en.md)

</div>

## 本笔记的作用

记录 M8-A 阶段确立、后续会反复使用的**事实与判断**，避免重复调查。当前状态权威在 [路线图](../../docs/roadmap/README.md)；能力矩阵权威在 [M8 原生 UI 能力矩阵](../../docs/reference/m8-native-ui-capability-matrix.md)；覆盖率方法与范围权威在 [覆盖率范围与统计方法](../../docs/reference/m8-coverage-scope-and-methodology.md)；M8-A 证据身份与最终验证权威在 [证据索引 §9](../../docs/reference/m8-evidence-index.md)。M8-A Review Checkpoint（`d0ccc47`）之后的 **Foundation Closure（FC-01～09 + FC-Final-01～07）已完成最终独立验证**：External Validation = **PASS WITH LIMITATIONS**，Implementation Review = **ACCEPTED**，Maintainer Acceptance = **PENDING FINAL DECISIONS**；计划、报告与发现台账见 [Foundation Closure 计划](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md)、[报告](../../docs/reference/m8-a-foundation-closure-report.md)与[最终独立验证报告](../../docs/reference/m8-a-final-independent-validation-report.md)。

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
20. **Coverage 身份事实**：M8-A 的 `report-identity.json` 由 Collection 阶段写出，无 run manifest；文档中的 `8ccb8ede…` 与机器可读的 `5f012b84…`（134 文件）不是同一源码状态，前者不可复现 → UNCONFIRMED。Foundation Closure FC-01 已把身份改为采集运行时属性：最终正式 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 产生 manifest，`baseline.candidate.json` 为 formal candidate（`diagnosticOnly=false`，SHA-256 `792d120b…`）；历史诊断 run `3c5ff8ea…` 只保留为 Git 历史。**Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**；此后不得再把旧报告重新赋予新身份。

## 最终独立验证与正式基线（2026-12-03，FC-Final）

- **总判定**：External Validation = **PASS WITH LIMITATIONS**；M8-A Implementation Review = **ACCEPTED**；Maintainer Acceptance = **PENDING FINAL DECISIONS**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**；G8 = NOT RUN；Release Readiness = NOT READY；Project Version `v0.0.0`。
- **候选与环境**：验证源码候选 `21d0272fd6a2beeba0c150e9f38083a86e1f9590`；独立 clean checkout；非嵌套宿主 VERIFIED；Separate Physical Machine = NOT USED；Maintainer Environment Waiver = APPROVED（仅本次 Foundation Closure，不替代 M8-D）。Cross-platform GitHub CI = PASS（维护者提供 CI Run `47101821771`，五 Job SUCCESS，三环境 83 files / 774 passed / 1 skipped / 0 failed）。
- **正式 Coverage**：runId `caa03602-b465-453f-a352-ac8f347dba6a`；四门全 PASS；完整测试 83 files / 775 tests / 774 passed / 1 skipped / 0 failed。Product 6,993/9,170、5,265/7,660、1,308/1,702、6,264/7,643；Engineering 4,173/8,744、3,196/6,761、558/1,144、3,733/7,480。
- **正式候选基线**：`scripts/coverage/baseline.candidate.json`、1,307,754 B、SHA-256 `792d120b…`、`diagnosticOnly=false`；`coverage:check` = PASS-CANDIDATE。未执行 `baseline.mjs accept`；**Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**。历史诊断候选（run `3c5ff8ea…`、`diagnosticOnly=true`、SHA-256 `e1e1b52e…`）保留在 Git 历史。
- **Changed-code**：正式判定 **UNCOVERED / exit 1**（2,636/3,726 statements、1,783/2,961 branches、327/402 functions、2,335/3,128 lines）；新快照 `ec008496…`、62,020 B；一次性例外仅限 M8-A，不延续至 M8-B～G，闭合义务 M8-E E-01。
- **SP-01**：75/75、`VERIFIED_CLEAN`、零真实 Provider 请求；Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC）；Configuration Authority = NOT SINGLE AUTHORITY；Final Menu Architecture = PENDING MAINTAINER APPROVAL。
- **H07**：NON-DETERMINISTIC；失败路径 ESTABLISHED；根因 NOT ESTABLISHED；合同 UNCHANGED；H07 RETAINED。
- **V-10**：新增 **M8A-V10-F1 — Pause-to-Resume Trusted Click Failure**（两次复现；Resume `disabled=false`；点击 `inControls=false`；Root Cause / Product Defect / Harness Defect 均未确立；OPEN / M8-B2 前置）。视觉参考接受 = PENDING MAINTAINER REVIEW。
- **Artifact**：SHA-256 `9535513c…`、476,306 B、114 members，与 M8-A 参考逐字节一致。

## 独立验证环境

23. 独立验证在**同一物理宿主**上的 clean checkout 中执行；不是第二台物理机。维护者接受该实例作为本轮有效独立复验（Environment Waiver），仅限本次 Foundation Closure，不替代 M8-D 平台验证。
24. 该实例中 `/bin/ps` 与 `sandbox-exec` 可用，非嵌套宿主 VERIFIED；`pnpm e2e:m6:sandbox` 46/46；完整测试门禁 83 files / 775 tests / 774 passed / 1 skipped / 0 failed。不得据此宣称已使用另一台物理机器。

## 未决事项

见[M8 技术设计 §H 维护者待决策清单](../../docs/architecture/m8-technical-design.md#h-维护者待决策清单m8-a-产出)与 [Foundation Closure 计划](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md)。当前仍未决：SP-01 Final Menu Architecture = PENDING MAINTAINER APPROVAL；配置权威映射 A/B/C/D 与原生 `agentDefaultModel` 全局写入冲突待裁决；Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL；视觉参考接受 = PENDING MAINTAINER REVIEW；Python 工程脚本覆盖率合同待定；Changed-code Gate = UNCOVERED（M8-E E-01）；M8A-V10-F1 = OPEN / TRACKED（M8-B2 前置）。M8-A Maintainer Acceptance = **PENDING FINAL DECISIONS**。

**R01-F1（2026-12-03 增量复审）**：Formal Run Eligibility 合同已闭合。**Test Execution Gate**、**Test Suite Completeness**（无选择器完整计划 + 真实 `vitest-results.json` 摘要/解析/计数一致）、**Coverage Evidence Integrity**（sealed manifest + REQUIRED 报告摘要）与 **Formal Baseline Eligibility** 分开报告。局部/过滤/分片/配置替换/报告覆盖运行只作诊断证据；`collect --write-baseline` 与 `baseline accept` 以 `not-formal-run` 拒绝局部运行；`merge` 记录输入资格且自身永久 `NOT_ELIGIBLE`。最终正式 run 已四门全 PASS；完整分批正式合同仍未实现（M8-E 另行设计）。回归：`tests/engineering` 170 passed；最终完整测试 83 files / 775 tests。
