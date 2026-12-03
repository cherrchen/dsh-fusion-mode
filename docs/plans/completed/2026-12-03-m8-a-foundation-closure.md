# M8-A Foundation Closure — 实施计划

> **归档注记（2026-12-03）**：本计划已执行完成、通过最终独立验证并获维护者最终签收。M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Coverage Accepted Baseline = **ACCEPTED（MD-01）**；M8-A Plan = **ARCHIVED**。签发与证据见[M8-A 综合交付报告 §12](../../reference/m8-a-final-report.md#12-维护者最终签收记录md-01md-06)与[最终签收状态](../../reference/m8-a-foundation-closure-report.md#226-最终状态)。本文保留执行时的原始计划与合同，不随后续决策改写。

## 定位

本计划是 M8-A 内部的收尾工作（Foundation Closure），处理维护者对 M8-A Review Checkpoint 的远端源码审查发现（M8A-R01～R11）。它不是新的 Milestone，不改变 M8-A～G 的既有路线，不启动 M8-B～G 的正式产品开发。

- 基线：`main @ d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`（M8-A Review Checkpoint）
- M8-A 原始基线：`4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`
- DSH：精确 `0.2.2-rc.5`；Project Version `v0.0.0`；SQLite Schema v12；Projection Wire v2；Handoff Contract v1
- 本轮不 commit / push / tag / Release / publish；不修改 `packages/` 正式生产源码、DSH 依赖、Schema、Wire、Handoff 合同。

## 目标

让 M8-B～G 建立在**可信、可审计、可复现**的工程基础设施上，而不是提高 Coverage 数字：

1. Coverage Run Identity 由真实采集运行产生，事后 Collection 不得重新赋予身份（FC-01）。
2. 防退化识别具体覆盖对象，而不是逐文件计数（FC-02）。
3. 基线具备真实测量上下文、候选生成与可审查更新流程（FC-02）。
4. Merge / Collect / Check 形成可验证的完整链路，包含真实 Node 子进程与 Chromium 代表性采集（FC-03）。
5. 全仓库可执行文件具有明确分类，无范围逃逸；Approved Ignore 维持 0（FC-04）。
6. Changed-code Coverage 具备 Statement / Branch / Function / Line 四类对象的独立判定（FC-05）。
7. SP-01 追加式扩展与二级面板整体替换完成针对性调查与隔离 PoC，四维度分开判定（Native Capability / Fusion Integration PoC / Configuration Authority / Final Menu Architecture）（FC-06）。
8. 文档、证据身份与外部验证交接一致且可独立执行（FC-07）。
9. H07 非确定性失败完成专项调查，根因与剩余风险如实记录（FC-08）。
10. 集成验证与 FCE-01～18 逐项退出验收（FC-09）。

## 覆盖基础设施设计（本轮冻结的合同）

### 1. Run Manifest 生命周期（FC-01）

`scripts/coverage/run-manifest.mjs` 是唯一身份实现，生命周期固定为：

```text
capture identity -> start run (status=started)
-> execute provider (vitest --coverage)
-> verify identity unchanged
-> seal report digests + execution result (status=sealed | invalidated)
-> collect / check / merge / diff consume only a verified manifest
```

身份字段（版本化 `manifestVersion: 1`）：runId、Git commit/branch/dirty/statusDigest、Product / Engineering / Coverage Source Fingerprint、Test Harness Fingerprint、Scope Manifest Fingerprint、Coverage Configuration Fingerprint、Lockfile Fingerprint、Transformation Contract（provider / providerVersion / sourceMaps / includeUnloadedFiles / mappingContract）、Tool（node / vitest / platform / arch / harness）、命令、开始/结束时间、退出码、测试执行门禁与计数、原始报告摘要、采集层级、环境限制。

规则：

- 身份绑定文件内容，不绑定 Git SHA；工作树可以脏。
- 测试执行前后身份不一致 → `invalidated`，消费者拒绝。
- 缺失 / 格式错误 / digest 不一致 / 身份不匹配的 manifest → 拒绝，不静默通过。
- Coverage Gate 与 Test Execution Gate 始终分开报告；失败测试的 Coverage 数据可诊断，但 `testExecutionGate = FAIL`，不得冒充完整工程验证。

### 2. 覆盖对象模型（FC-02 / FC-05）

`scripts/coverage/coverage-objects.mjs` 把 Istanbul 文件条目转成按源码位置标识的对象：

- Statement：`startLine:startCol:endLine:endCol`
- Branch location：`line:type:locationIndex:locStartLine:locStartCol`
- Function：`declStartLine:declStartCol:declEndLine:declEndCol`
- Line：Istanbul 行语义（statement 起始行）

Istanbul 数字 ID 不是业务身份，跨源码版本不假设稳定。同源码同映射：已覆盖对象不得无理由变为未覆盖；不得以其他对象新增覆盖抵消；不得以分母减少掩盖。源码变化：`scripts/coverage/source-diff.mjs` 提供 Git diff hunk 证据，未修改区域的对象按行映射比较；已删除对象记录删除事实；无法可靠映射的对象输出 `UNVERIFIED`。

### 3. 基线生命周期（FC-02）

```text
Accepted Baseline (baseline.accepted.json，仅维护者批准后可写)
        ^
        |  accept (记录审批引用 + runId + 差异报告)
Candidate Baseline (baseline.candidate.json，本轮生成)
        ^
        |  coverage:baseline（要求 sealed + formal run）
Fresh Coverage Run
```

- `scripts/coverage/baseline.json`（`d0ccc47` 的初始测量）保留为历史材料，不描述为已接受正式基线。
- 默认生成候选基线，绝不覆写已接受基线。
- Check 针对既有基线执行；没有 accepted 基线时对 candidate 执行并明确标注 `BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED)`。
- 候选与接受的差异必须可审查。

### 4. Merge 与多层采集（FC-03）

`scripts/coverage/merge.mjs` 的消费者合同：

- 每个输入必须绑定目标源码身份（不仅是输入之间一致）。
- Transformation / Mapping Contract 必须一致；不同采集器映射不兼容时明确拒绝。
- 仓库相对路径归一化：不同 checkout root、POSIX / Windows 路径；拒绝无法识别路径、冲突、重复归一化条目、越界文件。
- 统计对象映射与计数结构校验；重复导入幂等；保留采集层信息；输出目录递归创建。
- 只合并命中计数，绝不平均百分比；缺失某进程报告不得推断该进程代码已覆盖。
- 失败时不得残留可被误认为成功的最终报告（staging + 原子发布）。

代表性实验：真实 Node 子进程（`NODE_V8_COVERAGE` → raw V8 → 源码位置 → Istanbul）与真实 Chromium（CDP `Profiler.*` → 源码位置 → Istanbul / Source Map）。实验程序纳入 `scripts/coverage/experiments/`，原始证据写入 gitignored `evidence/`。

### 5. 全仓库 Scope 审计（FC-04）

`scripts/coverage/scope.mjs` 在既有双域（Product / Engineering）之外增加**全仓库可执行文件分类审计**：

- 输入为 Git 跟踪文件 + 未忽略的未跟踪文件（不扫描 `node_modules` / `.git` / gitignored 产物）。
- 每个可执行文件（`.ts/.tsx/.js/.jsx/.mjs/.cjs`，以及作为工程质量对象的 `.py/.sh`）必须落入唯一分类：Product Source、Engineering Source、Build/Test/Tool Configuration、Tests、Test Fixtures、Scenario Drivers、Generated Artifacts、Other-language Engineering、Non-executable Data、有理由的排除。
- 新增 package 的生产源码、根目录可执行配置、新脚本目录不得静默遗漏。
- 原有 92 个 Product 文件范围不得无理由缩减；Engineering 分母变化必须解释。
- Ignore 合同：Approved = 0；扫描只在注释中识别指令，避免字符串误判；实际生效的忽略指令不能静默绕过。

### 6. Changed-code Coverage（FC-05）

`scripts/coverage/diff-coverage.mjs` + `pnpm coverage:diff`：

- 输入：Base / Candidate 身份、Git diff、经 Run Manifest 验证的 Coverage 报告、statement/branch/function map、line coverage、源码映射。
- 独立判定 Changed Statements / Changed Branch Locations / Changed Functions / Changed Executable Lines；不以 statement 起始行是否执行作为唯一判据。
- 多行表达式 / 多行函数按范围求交；同一行多个分支按 location 独立判定。
- 删除代码记录删除事实；无法可靠映射输出 `UNVERIFIED`，不得静默通过，不得零分母 100%。
- 人可读 + JSON 输出、明确退出码、正负例测试、稳定命令合同。

## 工作包

| 工作包 | 内容 | 主要文件 |
| --- | --- | --- |
| FC-01 | Run Identity 与报告真实性 | `scripts/coverage/run-manifest.mjs`、`run.mjs`、`collect.mjs`、`check.mjs`、`package.json` |
| FC-02 | 对象级防退化与基线治理 | `scripts/coverage/coverage-objects.mjs`、`baseline.mjs`、`check.mjs`、`baseline.*.json` |
| FC-03 | Merge 与多层采集 | `scripts/coverage/merge.mjs`、`layers/*.mjs`、`experiments/*.mjs` |
| FC-04 | 全仓库 Scope 审计 | `scripts/coverage/scope.mjs`、`scope.manifest.json` |
| FC-05 | Changed-code Coverage | `scripts/coverage/diff-coverage.mjs`、`source-diff.mjs` |
| FC-06 | SP-01 补充 PoC | `scripts/poc/sp01/`、`docs/reference/m8-sp01-native-model-selector-poc.md` |
| FC-07 | 文档、证据与外部验证交接 | M8 文档、Roadmap、AGENTS、外部验证 Prompt |
| FC-08 | H07 专项调查 | `tests/unit/e2e-host-lifecycle.spec.ts`、E2E harness |
| FC-09 | 集成验证与退出验收 | 门禁、Artifact、最终报告 |

## 验证

- 每个 FC 工作包必须提供正向 Oracle 与反向 Oracle；错误链路必须被真实测试覆盖，而不是只验证正确路径。
- Coverage 工具自测加入 `tests/engineering/`；新增工程代码原则上满足 Changed-code Coverage 合同，环境/启动阶段缺口逐项报告。
- 工程门禁：`pnpm compat:check`、`pnpm docs:check`、`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm smoke:compose`、`pnpm pack:check`、`pnpm types:packed`、`pnpm smoke:packed`、`git diff --check`，必要时 `CI=true pnpm verify:all`。
- 大型浏览器场景串行；不并行 build / coverage / benchmark / 真实浏览器；资源清理必须 `VERIFIED_CLEAN` 或如实记录。
- 正式 Artifact 重新构建并核对参考摘要（`9535513c…` / 476306 B / 114 members），差异必须解释，不得直接更新参考摘要。

## 退出验收

以 FCE-01～FCE-18 逐项判定，状态使用 `PASS / PASS WITH LIMITATIONS / BLOCKED / FAILED / NOT RUN / PENDING MAINTAINER DECISION`，`PARTIALLY VERIFIED` 不折叠为 `PASS`。

本轮结束时：M8-A Foundation Closure 与 M8-A Maintainer Acceptance 保持待审；SP-01 最终菜单架构 = `PENDING MAINTAINER APPROVAL`；Coverage Accepted Baseline = `PENDING MAINTAINER APPROVAL`；不进入 M8-B。

## 风险

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| 嵌套 Sandbox 限制真实 Host / Chromium / 进程身份 | E2P/E3 证据缺失 | 如实记录环境阻塞，提供可独立运行程序与外部验证交接 |
| Coverage 工具改动面大 | 回归风险 | 冻结共享模块合同、分工作包独立测试、集成后跑全量门禁 |
| 基线对象化后文件体积 | 仓库体积 | 只存已覆盖对象 key + 总计 + 映射指纹 |
| 多 Agent 并行修改冲突 | 互相覆盖 | 写作用域按文件划分；共享模块由 Lead 先冻结 |
| 内存 / 资源纪律 | OOM / Chrome 残留 | 串行重任务；复用 Managed Browser；VERIFIED_CLEAN 判定 |


## 执行结果（2026-12-03）

本轮计划已执行完毕，汇总报告为[M8-A Foundation Closure 报告](../../reference/m8-a-foundation-closure-report.md)，逐项 Finding 记录为[Foundation Closure Finding Ledger](../../reference/m8-a-foundation-closure-finding-ledger.md)。

| 项 | 状态 |
| --- | --- |
| FC-01～FC-09 | **全部完成**（FC-02/FC-03/FC-06/FC-08/FC-09 带明示限制） |
| Coverage Infrastructure | **IMPLEMENTED & VERIFIED**（对象级基线、run identity、merge/多层、scope audit、diff coverage） |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED（runId caa03602…，SHA-256 792d120b…）** |
| Coverage Accepted Baseline | **PENDING MAINTAINER APPROVAL** |
| SP-01 Native Capability / Integration PoC | **VERIFIED / VERIFIED（隔离 PoC 75/75）** |
| SP-01 Configuration Authority | **NOT SINGLE AUTHORITY（负面发现）** |
| SP-01 Final Menu Architecture | **PENDING MAINTAINER APPROVAL** |
| H07 | **NON-DETERMINISTIC；失败路径 ESTABLISHED；根因 NOT ESTABLISHED；风险保留** |
| 工程门禁 | 最终独立验证：83 files / 775 tests / 774 passed / 1 skipped / 0 failed；`CI=true pnpm verify:all` exit 0；M6 sandbox 46/46 |
| 正式 Artifact | **9535513c… / 476,306 B / 114 members（与 M8-A 参考逐字节一致）** |
| M8-A Foundation Closure | **External Validation = PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Maintainer Acceptance = **PENDING FINAL DECISIONS** |
| M8-B | **NOT AUTHORIZED / NOT STARTED** |

本计划保持 `active/`，直到维护者完成 Foundation Closure 复审与必要的外部验证；届时再迁入 `completed/`。维护者 2026-12-03 授权把本轮作为新的 Review Checkpoint 提交并推送 `main`（有限收尾 C-01～C-05）；不 tag、不 Release、不 publish，不进入 M8-B。提交与推送后本计划不追写自引用 Commit SHA（完整 SHA 由交接报告与外部验证命令参数提供）。


## FC-Final 最终独立验证与证据归档（2026-12-03）

| 项 | 状态 |
| --- | --- |
| FC-Final-01 环境接受 | **DONE**——Independent Checkout / Non-nested Host = VERIFIED；Separate Physical Machine = NOT USED；Maintainer Environment Waiver = APPROVED |
| FC-Final-02 正式候选集成 | **DONE**——run `caa03602…`；候选 SHA-256 `792d120b…`、1,307,754 B、`diagnosticOnly=false`；四门全 PASS；未 accept |
| FC-Final-03 历史对象变化核查 | **DONE**——132 lost / 134 gained；Product 无变化；源码不变文件的 43 个 lost objects 均为运行上下文/失败清理路径，关键 Oracle 保留；纳入 M8-E E-01 |
| FC-Final-04 正式缺口快照 | **DONE**——Changed-code UNCOVERED / exit 1；新快照 `ec008496…`、62,020 B；例外仅限 M8-A，未扩大 |
| FC-Final-05 报告归档 | **DONE**——[最终验证报告](../../reference/m8-a-final-independent-validation-report.md)与[证据索引](../../reference/m8-a-final-independent-validation-evidence-index.md) |
| FC-Final-06 V-10 限制登记 | **DONE**——M8A-V10-F1 = OPEN / TRACKED（M8-B2 前置）；视觉接受待维护者 |
| FC-Final-07 外部验证合同 | **DONE**——Prompt 已补 build-before-test、775 tests、固定验证源码候选、证据提交区分与不自引用 SHA |

本计划原定保持 `active/` 直到维护者完成最终接受与剩余决策。2026-12-03 维护者已完成最终签收（Coverage Accepted Baseline = ACCEPTED；SP-01 Final Menu Architecture 由 MD-02 Composer Selective Native Fork 取代；视觉参考 = ACCEPTED AS FOUNDATION），因此本计划已迁入 `completed/`。M8-B 仍未授权；本计划不启动 M8-B。
