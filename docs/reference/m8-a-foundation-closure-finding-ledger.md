# M8-A Foundation Closure — Finding Ledger

> **文档职责**：本文件是 M8-A Finding 状态的**唯一权威**。M8-A 的综合入口是 [m8-a-final-report.md](./m8-a-final-report.md)；证据导航是 [m8-evidence-index.md](./m8-evidence-index.md)。当前状态：R01/R02/R05/R08/R01-F1 = CLOSED；R03/R04/R06/R07/R09/R10 = CLOSED WITH LIMITATIONS；R11 = INVESTIGATION COMPLETE / RISK RETAINED；**M8A-V10-F1 = OPEN / TRACKED（M8-B2 前置）**。所有历史负向证据保留。

**范围**：维护者对 M8-A Review Checkpoint（`d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`）远端源码审查的 R01～R11，以及最终独立验证新增的 M8A-V10-F1。R 编号来自维护者审查意见，仓库内没有第二份 R 文档；本表把每条意见转成可独立核实的事实记录。

**方法**：先读源码/证据并复现问题，再实施修复；每条 Finding 至少有一个正向 Oracle 与一个反向 Oracle。原审查意见不完全成立时，在本表中修正并给出源码或实验依据。

**状态口径**：`OPEN` / `REMEDIATION IN PROGRESS` / `CLOSED` / `CLOSED WITH LIMITATIONS` / `UNRESOLVED` / `PENDING MAINTAINER DECISION`。

---

## M8A-R01 — Coverage Run Identity 被事后重新赋予

| 项 | 内容 |
| --- | --- |
| Severity | High（证据可信性） |
| Original Claim | `coverage:check` 读取既有 `coverage-summary.json`；`coverage:collect` 按当前工作树计算源码指纹；`report-identity.json` 在 Coverage 执行结束后的 Collection 阶段生成；旧报告可能被赋予新源码身份。 |
| Independent Verification | **成立**。`check.mjs` 的 `runCheck()` 直接 `loadProviderReport(reportDir)` 读取 summary，全程没有 run manifest、没有 digest、没有"报告属于哪次运行"的记录；`collect.mjs` 的 `buildReport()` 在**收集阶段**调用 `sourceFingerprint()` 按当前工作树计算指纹，`buildReportIdentity()`（`merge.mjs`）同样在收集阶段重算源码与清单指纹；`report-identity.json` 只由 `collect.mjs` 的 `main()` 写出。因此把旧报告放在 `coverage/` 并重新运行 collect，会得到"新源码身份 + 旧计数"的伪身份。`merge.mjs` 只比较输入之间的 identity，不比较目标源码。 |
| Root Cause | 身份被建模为 **Collection 阶段的属性**，而不是 **测量运行的属性**；没有 run 生命周期（start → execute → verify → seal），也没有报告摘要与执行结果绑定。 |
| Affected Files | `scripts/coverage/check.mjs`、`scripts/coverage/collect.mjs`、`scripts/coverage/merge.mjs`、`scripts/coverage/vitest-coverage-options.mjs`、`vitest.config.ts`、`package.json` |
| Remediation | 新增 `scripts/coverage/run-manifest.mjs`（版本化 manifest、身份采集、start/seal/invalidate、digest、消费者校验）与 `scripts/coverage/run.mjs`（真实运行入口）；`collect`/`check`/`merge`/`diff` 只消费已验证的 sealed manifest；`report-identity.json` 从 manifest 派生；Coverage Gate 与 Test Execution Gate 显式分离。 |
| Positive Oracle | 同一身份、同一真实运行的 sealed 报告可被 collect/check 正常消费（FC-01 Oracle 6）。 |
| Negative Oracle | (1) 源码 A 采集后改为 B 复用旧报告 → `identity-mismatch`；(2) 替换报告保留旧 manifest → `report-digest-mismatch`；(3) 缺失 manifest → `manifest-missing`；(4) 修改 Coverage 配置复用旧报告 → `coverageConfigurationFingerprint` 不匹配；(5) 执行期间源码变化 → `sealRun` 写 `invalidated/identity-drift`；(7) 失败测试的 Coverage 只能诊断，`testExecutionGate=FAIL`，不得作为完整验证证据。 |
| Evidence | `tests/engineering/coverage-identity.spec.ts`；sealed run manifest；`docs/reference/m8-a-foundation-closure-report.md` FC-01 节。 |
| Residual Risk | 身份是**范围内文件内容**的指纹，不覆盖文档或 gitignored 产物（本就不应影响 Coverage）；transformation 合同目前记录并做结构校验，真实 Source Map 正确性由 FC-03 的 Node/Chromium 实验证明。 |
| Closure Status | CLOSED — run manifest lifecycle + 7 oracles + real sealed run |
| Required Maintainer Decision | 无（在本轮授权范围内）。 |

## M8A-R02 — 防退化只比较逐文件计数

| 项 | 内容 |
| --- | --- |
| Severity | High（防退化可被覆盖对象替换绕过） |
| Original Claim | `compareBaseline()` 比较逐文件 covered/total；两个安全分支失去覆盖、两个普通分支获得覆盖时总体计数不变，现有机制无法识别覆盖对象替换。 |
| Independent Verification | **成立**。`check.mjs` 的 `compareBaseline()`（旧实现）只做 `entry[metric].covered < prior[metric].covered` 与 `total < prior.total` 两类比较，baseline 只保存逐文件四项计数；没有任何对象身份、位置或映射信息。因此等量替换不可见。分母收缩只在"总数下降"时报警，但对象级收缩（如分支合并）同样不可见。 |
| Root Cause | 基线数据模型只有计数，没有覆盖对象身份；Istanbul 数字 ID 又不具备跨版本稳定性，所以需要"源码位置 + 映射指纹"的对象模型。 |
| Affected Files | `scripts/coverage/check.mjs`、`scripts/coverage/baseline.json`、新增 `scripts/coverage/coverage-objects.mjs`、`scripts/coverage/baseline.mjs` |
| Remediation | 新增对象模型：Statement / Branch location / Function / Line 四类对象，使用源码位置 key（Statement `startLine:startCol:endLine:endCol`；Branch `line:type:locIdx:locLine:locCol`；Function 声明位置；Line 采用 Istanbul 行语义）。基线 v2 保存已覆盖对象 key + 总计 + 映射指纹；检查逐对象比较，同源码严格比较，源码变化时用 `source-diff.mjs` 的 hunk 证据只比较可可靠映射的未修改对象。 |
| Positive Oracle | 相同身份、对象级无变化的运行 → PASS。 |
| Negative Oracle | (1) 总数不变但对象交换 → `covered-regression`；(2) 安全分支退化被普通分支新增抵消 → 仍报退化；(3) 分母缩减 → `denominator-shrink`/对象缺失；(4) 文件删除/重命名 → 删除事实记录、重命名按旧路径配对；(5) 缺失报告数据 → `file-not-measured`；(6) 非法计数/不完整映射 → 拒绝；(7) 跨源码版本错误配对 → `UNVERIFIED`，不宣称无退化。 |
| Evidence | `tests/engineering/coverage-identity.spec.ts`；`docs/reference/m8-coverage-scope-and-methodology.md` 更新。 |
| Residual Risk | 源码变化后，落在 changed region 的对象只能是 `UNVERIFIED`；这是诚实上限，不允许通过不可靠映射强行宣称逐对象无退化。 |
| Closure Status | CLOSED — object-level comparison + baseline v2 + all reverse oracles |
| Required Maintainer Decision | 无。 |

## M8A-R03 — Coverage Merge 与多层采集合同不完整

| 项 | 内容 |
| --- | --- |
| Severity | High（多人/多层证据合并可信性） |
| Original Claim | 输入报告身份一致不代表与目标源码一致；`transformation` 依赖固定字符串；合并结果没有下游需要的完整统计报告；输出目录创建不完整；不同工作目录/机器/路径格式归一化有缺口；Node 子进程与 Chromium 的真实正向采集、源码回映射与合并实验未完成。 |
| Independent Verification | **成立（逐项）**。(a) `mergeReportBundles()` 以 `bundles[0].identity` 为 reference，只校验输入彼此一致，没有 target identity 参数；(b) `buildReportIdentity()` 硬编码 `transformation: 'vite-ts-instrument'`；(c) `main()` 只写 `coverage-final.json` 与 `report-identity.json`，而 `collect.mjs` 的 `loadProviderReport()` 需要 `coverage-summary.json` → 合并结果不能直接被下游消费；(d) `main()` 用 `writeFileSync(join(output, ...))` 但从不 `mkdirSync(output)`；(e) `normalizeReport()` 只剥离开头 repoRoot 前缀，其他 checkout root、Windows 反斜杠/盘符、`..` 越界不处理；(f) 没有统计对象映射与计数结构校验；(g) 真实 Node 子进程与 Chromium 采集在 M8-A 明确记录为"未完成/未接入"。 |
| Root Cause | merge 被当作"输入一致性比较器"，而不是"目标源码身份 + 映射合同校验 + 完整报告发布"的链路；缺真实采集层实现。 |
| Affected Files | `scripts/coverage/merge.mjs`、新增 `scripts/coverage/layers/*.mjs`、`scripts/coverage/experiments/*.mjs` |
| Remediation | 合并且仅合并**绑定目标源码身份**的输入；校验 provider/transformation/mappingContract；路径归一化（多 checkout root、POSIX/Windows、越界拒绝、重复拒绝）；计数结构与映射校验；输出 `coverage-final.json` + `coverage-summary.json` + merge manifest；目录递归创建；staging + 原子发布；保留采集层信息；绝不平均百分比、绝不推断缺失进程为已覆盖。实现真实的 Node 子进程（`NODE_V8_COVERAGE`）与 Chromium（CDP `Profiler.*`）采集、源码位置映射与合并实验。 |
| Positive Oracle | Node 子进程互补分支合并后覆盖完整；Chromium 预编译 TS + Source Map 回映区分已执行/未执行；重复导入幂等；合并结果可被 collect/check 消费。 |
| Negative Oracle | 输入与目标源码不一致 → 拒绝；不同 transformation/mapping → 拒绝；无法识别路径/路径冲突/越界文件 → 拒绝；计数结构非法 → 拒绝；合并失败不残留最终报告；缺失某进程报告不得推断覆盖。 |
| Evidence | `tests/engineering/coverage-merge.spec.ts`；`scripts/coverage/experiments/*` 的真实运行输出与 CleanupOutcome；报告中如实记录环境阻塞。 |
| Residual Risk | Windows 路径归一化实现但本轮无 Windows 运行环境（如实记录）；Chromium 实验依赖本机 Chrome，失败时保留可运行程序与阻塞证据。 |
| Closure Status | CLOSED WITH LIMITATIONS — merge/layers verified incl. real v8 report, Node-child and Chromium experiments; Windows path forms implemented but not executed on Windows |
| Required Maintainer Decision | 无。 |

## M8A-R04 — 基线生命周期不可审查

| 项 | 内容 |
| --- | --- |
| Severity | High（基线可被静默覆写） |
| Original Claim | `coverage:baseline` 可直接覆写既有基线；测量上下文来自固定的 `initialBaselineRecord`，无法描述每次真实运行。 |
| Independent Verification | **成立**。`collect.mjs` 的 `--write-baseline` 分支无条件 `writeFileSync(BASELINE_PATH, ...)`，没有候选/接受区分；`measurementContext` 直接复制 `manifest.measurement.initialBaselineRecord`（静态字段），不是本次运行的执行结果。 |
| Root Cause | 基线更新没有生命周期与审批边界；测量上下文不是运行产物。 |
| Affected Files | `scripts/coverage/collect.mjs`、`scripts/coverage/baseline.json`、新增 `scripts/coverage/baseline.mjs` |
| Remediation | 候选基线（`baseline.candidate.json`）默认写入、绝不覆写；接受基线（`baseline.accepted.json`）只能由显式 `accept` 且带审批引用写入；测量上下文来自 sealed manifest（runId、时间、执行计数、环境、身份指纹）；提供 baseline 差异报告；`baseline.json`（d0ccc47 初始测量）保留为历史材料并明确标注未获签收。 |
| Positive Oracle | 新运行生成 candidate，其测量上下文与真实测试结果一致；check 可针对既有基线执行。 |
| Negative Oracle | 候选基线不能覆写已接受基线；非 formal run 不能写基线；接受操作缺少审批引用 → 拒绝；静态 context 冒充本次结果 → 不可能（从 manifest 派生）。 |
| Evidence | `tests/engineering/coverage-identity.spec.ts`；`docs/reference/m8-coverage-baseline.md` 迁移说明。 |
| Residual Risk | 本轮初始基线仍未获维护者签收是 FC-Final 时点的历史状态；维护者已于 2026-12-03 以 MD-01 接受正式候选为 **Coverage Accepted Baseline**。 |
| Closure Status | **CLOSED** — candidate/accepted lifecycle implemented; formal candidate generated and accepted (`scripts/coverage/baseline.accepted.json`, run `caa03602…`, MD-01) |
| Required Maintainer Decision | **DECIDED（MD-01，2026-12-03）**：接受正式候选基线。 |

## M8A-R05 — 全仓库 Scope 审计缺失

| 项 | 内容 |
| --- | --- |
| Severity | High（统计范围逃逸） |
| Original Claim | 只扫描既有固定目录会产生范围逃逸；新增 package、未声明源码目录、新增脚本目录、根目录可执行配置、`.mjs/.cjs/.js/.jsx/.ts/.tsx`、Python/Shell 工程脚本、生成代码与临时输出、通过扩展名或目录结构逃逸的情况都需审计；Ignore 检查可能误判字符串/说明文字。 |
| Independent Verification | **成立**。`scope.mjs` 的 `resolveScope()` 只遍历 `manifest.domains[].roots`（`packages/*/src` 与 `scripts`）；根目录 `vitest.config.ts`、`vitest.bench.config.ts`、`tests/**`、`.github/**`、`packages/<new>/…` 均不在审计范围内。`check.mjs` 的 `scanIgnoreDirectives()` 使用 `line.includes(pattern)`，会误判字符串/文档文本，且不区分注释。 |
| Root Cause | Scope 被定义为"声明根的特例扫描"，不是"全仓库可执行文件分类不变量"。 |
| Affected Files | `scripts/coverage/scope.mjs`、`scripts/coverage/scope.manifest.json` |
| Remediation | 新增全仓库分类审计（Git tracked + 未忽略 untracked；排除 `node_modules`/`.git`/gitignored 产物）；分类：Product / Engineering / Build-Test-Tool Configuration / Tests / Test Fixtures / Scenario Drivers / Generated Artifacts / Other-language Engineering / Non-executable Data / 有理由排除；任何未分类可执行文件是硬问题；新增 package 生产源码与根配置不得逃逸；注释感知的 ignore 扫描；Approved Ignore 保持 0；Product 92 文件范围不得缩减；Engineering 分母变化需解释。 |
| Positive Oracle | 当前工作树全部分类；92 Product 文件保持；Engineering 新增工具文件有明确理由。 |
| Negative Oracle | 新增未分类可执行文件 → `unclassified`；新增 package 源码 → 问题；根目录可执行配置 → 未分类问题；扩展名逃逸（.cjs/.js）→ 问题；字符串中的 "v8 ignore" 不误报；真实指令被检出。 |
| Evidence | `tests/engineering/coverage-scope.spec.ts`；scope audit 输出。 |
| Residual Risk | 审计范围是"tracked + 未忽略 untracked"，未跟踪且被忽略的产物按定义不进入仓库；分类政策仍需维护者在 M8-E 前确认 Python 覆盖率合同。 |
| Closure Status | CLOSED — whole-repository audit 502 files / 0 unclassified; Product 92 unchanged; Engineering 42→54 explained; approved ignore = 0 |
| Required Maintainer Decision | Python 工程脚本最终是否计入 Engineering 100%（沿用 M8-A 待决项）。 |

## M8A-R06 — Changed-code Coverage 缺失

| 项 | 内容 |
| --- | --- |
| Severity | High（M8-B 前置缺失） |
| Original Claim | 必须在本轮完成最小可信实现，不得整体推迟至 M8-E；不能只判断 statement 起始行；需四类对象独立判定；无法映射需 UNVERIFIED；删除代码记录删除事实；不得零分母 100%。 |
| Independent Verification | **成立**。仓库中没有 `scripts/coverage/diff-coverage.mjs`、没有 `coverage:diff` 脚本；`m8-coverage-scope-and-methodology.md` §9.1/§13 明确把它列为 M8-B 前必须建立的能力，而 M8-A 未实现。 |
| Root Cause | M8-A 只建立全仓库基线与 merge 合同，diff 判定被列为后续工作。 |
| Affected Files | 新增 `scripts/coverage/diff-coverage.mjs`、`scripts/coverage/source-diff.mjs`（共享） |
| Remediation | 实现 Base/Candidate 身份、Git diff（含 worktree、rename、delete、untracked）、经 manifest 验证的 Coverage 报告、对象范围求交；独立判定 Changed Statements / Changed Branch Locations / Changed Functions / Changed Executable Lines；人可读 + JSON；明确退出码；正负例测试。 |
| Positive Oracle | 新增/修改代码被执行 → PASS；删除代码 → 记录删除事实。 |
| Negative Oracle | 只执行三元表达式一侧 → 未执行 branch location 报未覆盖；多行表达式/函数按范围判定；同 line 多分支逐 location；无法映射 → UNVERIFIED 且非零退出；无对象 → 不得零分母 100%。 |
| Evidence | `tests/engineering/coverage-diff.spec.ts`；对本次 Foundation Closure 自身 diff 的实际运行结果。 |
| Residual Risk | 跨平台条件分支无法在本机执行 → 显式未验证；Chromium/packed Source Map 若不可靠则不并入结论。 |
| Closure Status | CLOSED — diff-coverage implemented with four-object judgement; real self-check DIAGNOSTIC (70.77% st / 60.37% br / 81.34% fn / 74.67% ln); self-coverage gaps recorded for M8-E |
| Required Maintainer Decision | 无。 |

## M8A-R07 — SP-01 补充 PoC 与菜单架构混淆

| 项 | 内容 |
| --- | --- |
| Severity | High（M8-B1 前置 + 产品决策边界） |
| Original Claim | 需核实 rc.5 实际菜单层级与组件结构；调查 SP-01-A 追加式扩展的全部合法能力与限制；若无法消除重复配置权威则调查 SP-01-B 二级下拉面板整体替换（保留原生触发入口、位置、容器、定位、交互、焦点与生命周期，只在 Fusion Session 内替换内容）；不得采用全局负 priority 遮蔽、DOM Patch、CSS 隐藏、Monkey Patch、修改原生 Bundle、伪造 Session、第二份模型目录、独立 Design System、未验证内部实现、全局 Slot 替换；Native Capability / Fusion Integration PoC / Configuration Authority / Final Menu Architecture 必须分开判定；最终架构 PENDING MAINTAINER APPROVAL。 |
| Independent Verification | **成立**。能力矩阵 §4.1 已把 Fusion Integration PoC 标为 PARTIALLY VERIFIED、Final Menu Architecture 标为 PENDING MAINTAINER APPROVAL；外部验证 Prompt 第 6 项仍把"真实 Fusion Model Selector 扩展 PoC"列为未完成；仓库没有隔离运行 PoC 证据。rc.5 源码事实：`conversation.input.model.options` 是 list/session 的根面板追加点且 `dsh-client-ui-agent-team` 已在用；`ModelSelect` 未导出、`ModelDirectory` 公开；`conversation.input.model` 是 single 槽且子槽声明排他（遮蔽会破坏其他插件）。二级菜单 popup 是否有可替换 surface 需本轮源码核实与 PoC。 |
| Root Cause | M8-A 只做了能力与现状审计，没有做隔离集成 PoC；三个维度在文档中混写。 |
| Affected Files | 新增 `scripts/poc/sp01/`、`docs/reference/m8-sp01-native-model-selector-poc.md`；相关 M8 需求/能力矩阵文档（FC-07） |
| Remediation | 精确核实 rc.5 菜单层级与组件结构；分别调查 SP-01-A/B/C/D；构建真实 DSH Web Host + 真实 Chromium + 隔离 DSH_HOME/Profile + 脚本化 Provider 的隔离 PoC；验证 12 项；输出候选对比表与四维度判定。 |
| Positive Oracle | 若存在合法的 Session-scoped 扩展/替换机制：真实菜单渲染、Lead/Sidekick 独立配置、唯一配置权威、普通 Session 零污染、其他插件扩展不破坏、Dispose 恢复、无 Provider 请求、资源 VERIFIED_CLEAN。 |
| Negative Oracle | 全局负 priority 遮蔽、DOM Patch、CSS 隐藏、Monkey Patch 等禁止路线必须被明确排除并给出原因；无法合法实现时必须给出精确上游阻塞点与最小扩展合同。 |
| Evidence | `docs/reference/m8-sp01-native-model-selector-poc.md`；`scripts/poc/sp01/`；evidence 原始输出。 |
| Residual Risk | 真实 Host + Chromium 在嵌套 Sandbox 中可能受阻；此时提供可独立运行程序与明确阻塞证据，能力保持未验证状态。Final Menu Architecture 的历史待决状态已由 MD-02 取代；Configuration Authority 负面发现仍保留，实现待 B1-PRE。 |
| Closure Status | CLOSED WITH LIMITATIONS — isolated PoC VERIFIED (75/75, real Host + Chromium, VERIFIED_CLEAN); Configuration Authority = NOT SINGLE AUTHORITY (negative finding retained); Final Menu Architecture = **SUPERSEDED BY MD-02**（Composer Selective Native Fork；可行性 PENDING B1-PRE） |
| Required Maintainer Decision | **DECIDED（MD-02，2026-12-03）**：采用 Composer Selective Native Fork；SP-01 四维度历史保留。 |

## M8A-R08 — M8 文档一致性问题

| 项 | 内容 |
| --- | --- |
| Severity | Medium（文档事实错误会误导 M8-B 实施） |
| Original Claim | UI-C03 关于 rc.5 不存在原生 Todo / Stats 组件的陈述过期；"原生组件存在 / 组件公开导出 / 组件可直接复用"三个维度混淆；UI-C06 对 rc.5 File Change Summary 的参考过期；SP-01 原生能力、Integration PoC 与最终架构混淆；Roadmap 与 AGENTS.md 外部验证范围过期；技术设计前置条件与真实状态不一致；中英文 Roadmap 不同步。 |
| Independent Verification | **成立**。`m8-native-ui-conformance.md` UI-C03 写"rc.5 无原生 Todo/Stats 组件的事实已记录（P3 理由成立）"，而能力矩阵 §2.1 明确记录 rc.5 **有** `TodoPanel`（`conversation.input.dock` 的 `id: 'todo'` 条目，未导出）与 `ActivityPill`/`UsagePill`；UI-C06 写"参考原生 File Change Summary / Action Card"，而 M8-A 自身结论是 rc.5 不存在 File Change Summary；能力矩阵同时列出"存在/公开导出/运行时装配"却未逐项标注；Roadmap 与 AGENTS.md 的外部验证范围仍包含已交付项；技术设计把 Changed-code Coverage 等写为 M8-B 前置但未反映本轮实施状态。 |
| Root Cause | 多轮增量修订后同一事实在多处维护，且没有"能力维度"这一强制字段。 |
| Affected Files | `docs/requirements/m8-native-ui-conformance.md`、`docs/requirements/m8-test-coverage-quality.md`、`docs/architecture/m8-technical-design.md`、`docs/reference/m8-native-ui-capability-matrix.md`、`docs/reference/m8-native-ui-visual-baseline.md`、`docs/reference/m8-coverage-scope-and-methodology.md`、`docs/reference/m8-test-quality-audit.md`、`docs/reference/m8-evidence-index.md`、`docs/roadmap/README.md` + `.en.md`、`docs/README.md` + `.en.md`、`AGENTS.md`、`.agent/note/m8-foundation.md` + `.en.md` |
| Remediation | 定向修正上述过期/混淆陈述；能力矩阵每行标注真实维度；Roadmap/AGENTS 更新外部验证范围并引用本轮计划；中英文同步；不删除历史结论，新增带日期的修正说明。 |
| Positive Oracle | `pnpm docs:check` 通过；逐条 grep 确认过期陈述消失或改为准确表述。 |
| Negative Oracle | 不得把"组件存在"写成"可直接复用"；不得把 Integration PoC 写成最终架构；不得把 PENDING 写成已接受。 |
| Evidence | `pnpm docs:check` 输出；文档 diff。 |
| Residual Risk | 语义正确性仍需维护者审阅；`docs:check` 只校验结构不校验事实。 |
| Closure Status | CLOSED — docs:check 0/0 with the targeted corrections and four-dimension separation |
| Required Maintainer Decision | 无。 |

## M8A-R09 — 证据身份不一致（78/79、601/637、43/45）

| 项 | 内容 |
| --- | --- |
| Severity | Medium（证据可追溯性） |
| Original Claim | 不同采集阶段的记录存在差异：Coverage Source Fingerprint、78/79 个测试文件、601/637 项本地通过测试、43/45 张截图；不得简单覆盖旧历史数据；需区分 Evidence ID / Candidate Identity / Production Source Identity / Test Harness Identity / Coverage Configuration Identity / Artifact Identity / Measurement Environment / Run Identity / Verification Status / Superseded By；45 与 43 的差异若来自去重/复用/口径变化必须给出清单与解释，无法确认则保留不确定状态。 |
| Independent Verification | **部分成立，已定位可解释差异**。`evidence/m8-a/coverage/vitest-plain.log` = **78 files / 601 passed / 2 failed / 1 skipped**；`vitest-coverage.log` = **79 files / 637 passed / 2 failed / 1 skipped**；差值 = 新增 `tests/engineering/coverage-tooling.spec.ts`（+1 文件 / +36 测试），601 + 36 = 637。`m8-evidence-index.md` §2 把 coverage 日志记为 78/601，属于把 plain-run 计数错标到 coverage 日志（口径错误，可更正）。截图：`manifest.json` = 43 entries / `missing: []` / `screenshotCount: 43`；磁盘 `evidence/m8-a/native-ui/**/*.png` = **51** 张；差值 8 张为探索帧（`native/discovery-01-shell`、`native/nui-06-todo`、`native/walk-01..04`、`fusion/fwalk-01`、`fusion/fwalk-02`），43 + 8 = 51。仓库内**没有任何工件写有 45**，无法重建 45 的来源 → 保留 `UNCONFIRMED`。 |
| Root Cause | 证据索引在多次采集阶段之间手工汇总，未绑定 run id；截图统计口径（manifest 索引 vs 磁盘文件 vs 探索帧）未显式定义。 |
| Affected Files | `docs/reference/m8-evidence-index.md`（新增证据身份治理节与带日期更正）；本 Ledger；最终报告 |
| Remediation | 建立证据身份维度表（Evidence ID / Candidate / Production / Harness / Coverage Config / Artifact / Measurement Environment / Run / Verification Status / Superseded By）；给出 78/79、601/637、43/51/8 的实际清单与解释；45 标记 UNCONFIRMED 并说明无法确认；不删除旧数字，使用带日期的更正。 |
| Positive Oracle | 所有计数可从仓库/证据工件重新计算并得到相同结果。 |
| Negative Oracle | 不得把 plain-run 计数标为 coverage-run；不得把探索帧计入 43；不得为凑数编造 45 的来源。 |
| Evidence | 本 Ledger 与 `m8-evidence-index.md`；原始日志与 manifest。 |
| Residual Risk | 45 的来源无法确认（若确为某次中间口径，需要在维护者处核对）；历史原始截图和日志仍只存在于 gitignored `evidence/`。 |
| Closure Status | CLOSED WITH LIMITATIONS — 78/79 and 601/637 reconciled exactly; 43 vs 51 vs 8 screenshots explained; 45 = UNCONFIRMED (no repository artefact states it) |
| Required Maintainer Decision | 无（如维护者掌握 45 的来源可补充）。 |

## M8A-R10 — 外部验证不可独立执行

| 项 | 内容 |
| --- | --- |
| Severity | Medium（交接可信性） |
| Original Claim | 需重写/更新 `docs/reference/m8-external-validation-prompt.md`：另一台机器上的 Agent 仅通过固定候选与明确列出的必要材料即可独立执行；原始证据留在 gitignored `evidence/`，但可复用的验证程序/Fixture/实验说明不能只存在于 gitignored 路径；特别是 `evidence/m8-a/coverage/control/CONTROL.md` 与 `evidence/m8-a/native-ui/chromium-coverage-poc.mjs`；外部验证入口必须强制检查明确传入的完整 Candidate SHA，不得用可移动的 `origin/main`；未提交工作树采用明确的候选身份占位合同与内容指纹。 |
| Independent Verification | **成立**。当前 Prompt 的候选写的是"origin/main 上 M8-A 收尾提交 tip"，不是固定 SHA；"实际执行命令"引用 `evidence/m8-a/coverage/control/CONTROL.md` 与 `node evidence/m8-a/native-ui/chromium-coverage-poc.mjs`，两者都只存在于 gitignored `evidence/`（已核实文件存在）；外部 Agent 从仓库 clone 拿不到这些文件，因此不是独立可执行交接。 |
| Root Cause | 验证程序写在临时证据目录而非可维护工程目录；候选身份没有固定与占位合同。 |
| Affected Files | `docs/reference/m8-external-validation-prompt.md`；新增 `scripts/coverage/experiments/*`（可重建程序）；控制实验改为可重建脚本 |
| Remediation | 把可重建的验证程序纳入 `scripts/coverage/experiments/`（Node 子进程、Chromium、分母完整性对照），gitignored `evidence/` 只保留历史原始材料；重写 Prompt：强制 `CANDIDATE_SHA=<完整 40 位>` 检查、显式校验候选身份与指纹、列出每个命令与其可独立构造的输入、区分既有 CI 已证明/本轮可重跑/需真实浏览器/后续阶段义务；未提交工作树采用 `CANDIDATE_IDENTITY_PLACEHOLDER` + 内容指纹合同。 |
| Positive Oracle | 从候选 clone 出发，只按 Prompt 列出的材料即可执行全部步骤并得到可比较结果。 |
| Negative Oracle | 缺少/错误 Candidate SHA → 拒绝；引用 gitignored 文件作为唯一执行依据 → 判定为不合格交接。 |
| Evidence | 重写后的 Prompt；`scripts/coverage/experiments/*` 的可运行性与输出。 |
| Residual Risk | 未提交工作树无法绑定真实 SHA（不得伪造）→ 采用占位合同；真实浏览器步骤依赖执行环境。 |
| Closure Status | CLOSED WITH LIMITATIONS — prompt rewritten with mandatory CANDIDATE_SHA check and placeholder contract; all re-runnable programs committed; actual external execution still pending |
| Required Maintainer Decision | 提交后由维护者把占位身份替换为真实完整 SHA。 |

## M8A-R11 — H07 非确定性失败

| 项 | 内容 |
| --- | --- |
| Severity | Medium（测试基础设施可信性；未确认产品缺陷） |
| Original Claim | CI Run `47066209781` 首次执行出现 `tests/unit/e2e-host-lifecycle.spec.ts > H07`：Expected `VERIFIED_CLEAN`、Actual `RESIDUAL`；同一 Commit 重跑通过。只能证明非确定性；初始分类 `Failure Classification = NON-DETERMINISTIC`、`Root Cause = NOT ESTABLISHED`、`Latest CI Attempt = PASS`、`Regression = NOT CONFIRMED`。调查 RunContext/Host 生命周期/进程归属/Lease/等待条件/Cleanup Outcome 判定；不得删除 H07、弱化合同、把 RESIDUAL 改写为成功、单纯增加重试、仅靠 sleep、按进程名批量清理。 |
| Independent Verification | **事实成立**。已从 CI 工件中取回失败日志并核实：ubuntu-22.04 首次尝试、`expected 'RESIDUAL' to be 'VERIFIED_CLEAN'`、H07 行 275、耗时 411ms；同 run 第二次尝试与 ubuntu-latest/macos 均通过（日志已核）。源码：H07 用 `FAKE_HOST_MODE=ready-late`（fake host **先 listen**、900ms 后才打印 URL）+ `HOST_RUNNER_TIMEOUT_MS=300`；`#releaseHost` 的 outcome 只有在 `processExited && portReleased && errors.length === 0` 且监听器枚举可用时才是 `VERIFIED_CLEAN`，否则 `RESIDUAL`；`listeningPids` 用 `lsof` 判定。可能竞争点包括端口预留（`freeTcpPort` 关闭后到子进程 bind 之间）、并行测试文件的端口复用、以及端口释放观察与 listener 枚举之间的时间窗。具体根因以专项实验为准。 |
| Root Cause | **待专项实验判定**（可能是端口/枚举竞争或真实清理缺陷）。 |
| Affected Files | `tests/unit/e2e-host-lifecycle.spec.ts`、`tests/fixtures/e2e-chrome/*`、`scripts/e2e/browser.mjs`（仅当证明为 harness 缺陷） |
| Remediation | 有界重复实验（记录每次真实结果）、失败时输出完整 release report、定位根因；若为 harness 缺陷则最小修复 + 回归测试；若无法复现/确认则如实保留未关闭风险，不以"环境问题"默认免责。 |
| Positive Oracle | 修复后同一场景在重复实验中稳定 `VERIFIED_CLEAN`（且不是通过放宽合同获得）。 |
| Negative Oracle | 人为制造残留/境地占用时仍必须得到 `RESIDUAL`/未验证，而不是被"修复"成通过。 |
| Evidence | `docs/reference/m8-h07-investigation.md`；CI 日志 `.work/ci-logs/15699447775/vitest.log`；重复实验原始结果。 |
| Residual Risk | 若根因为跨测试端口竞争，仍可能在其他场景出现；需要记录剩余概率与观察方法。 |
| Closure Status | INVESTIGATION COMPLETE — RISK RETAINED — failure path ESTABLISHED, root cause NOT ESTABLISHED after 225 repetitions; contract unchanged; diagnostics + repetition program added; classification NON-DETERMINISTIC |
| Required Maintainer Decision | 无（若发现生产源码/合同缺陷则另立 Finding 等授权）。 |

---


## M8A-R01-F1 — Formal Run Eligibility 合同不完整（2026-12-03 增量复审）

| 项 | 内容 |
| --- | --- |
| Severity | High（正式基线可信性） |
| Original Claim | Runner 允许转发 Vitest 参数执行局部测试；Test Execution Gate 只看退出码与失败计数；`counts === null` 仍可能 PASS；`vitest-results.json` 属于 OPTIONAL；Manifest 复验只核实 REQUIRED 报告摘要；正式候选资格不能只依据 Test Execution Gate PASS。 |
| Independent Verification | **全部成立**，并用真实反例复现：(1) 单文件局部运行 sealed 后 `formal: true`；(2) `-t "declares"` 名称过滤后 `formal: true`；(3) 删除/损坏/替换 `vitest-results.json` 后 `--verify` 仍 `formal: true`；(4) `buildCandidateBaseline` 直接接受局部运行 manifest（`diagnosticOnly=false`）；(5) `counts === null` 时 gate 仍可能 PASS。 |
| Root Cause | "测试执行成功"被当成"完整测试计划已执行且证据完整"，四个本应独立的概念被压缩为一个 gate；测试结果文件没有进入正式资格的证据链。 |
| Remediation | 新增 `classifyTestPlan()` 与四道独立门：Test Execution Gate（实际执行成功）、Test Suite Completeness（规定的完整计划 + 结果文件完整）、Coverage Evidence Integrity（身份/报告/映射合法）、Formal Baseline Eligibility（三者同时成立且无转发选择器）。`vitest-results.json` 成为正式资格的必需证据（摘要 + 解析 + 计数一致 + 自洽性）；局部、名称过滤、shard/project 选择、排除、配置替换、报告覆盖等一律分类为 partial 或 unsupported，只作诊断证据；完整分批运行合同未实现前，分批结果明确限定为非正式。`collect --write-baseline`、`baseline build/accept`、`check`、`diff`、`merge` 全部改用正式资格判定；merge 记录每个输入资格且自身永远标注 `NOT_ELIGIBLE`。 |
| Positive Oracle | 完整计划 + 有效结果文件 → 四道门 PASS、`formal: true`；局部运行仍可诊断（`usable: true`、`formal: false`），正常诊断与合法采集能力未被破坏。 |
| Negative Oracle | 单文件 / `-t` / `--shard` / `--project` / `--exclude` / `--config` → `test-plan-partial|unsupported`；退出码 0 但结果文件缺失 → `test-results-missing`；损坏 → `test-results-malformed`；摘要不匹配 → `test-results-digest-mismatch`；计数不一致 → `test-results-counts-mismatch`；失败执行 → gate FAIL 且只能诊断；局部运行经 collect/baseline 被拒绝（`not-formal-run`），diagnostic candidate 不可 accept；merge 输出不可作为 sealed run 消费。 |
| Evidence | `tests/engineering/coverage-identity.spec.ts`（正式资格 10 项）、`coverage-scope.spec.ts`（ignored 本地文件与真实 Git 失败回归）、`coverage-merge.spec.ts`（merge 资格记录）；真实 CLI 反例日志 `evidence/m8-a-foundation-closure/r01-f1/`。 |
| Residual Risk | 完整分批运行（多 shard/project 合并）本轮未实现为正式合同，只能作为非正式证据；未来 M8-E 需单独设计可验证的分批正式合同。 |
| Closure Status | CLOSED — 四道独立门 + 结果文件证据链 + 9 类反向 Oracle + Collection/Baseline/Merge 全入口约束 |
| Required Maintainer Decision | 无（若要求分批运行计入正式基线，需另行授权 M8-E 设计）。 |

## M8A-V10-F1 — Pause-to-Resume Trusted Click Failure（2026-12-03 最终独立验证）

| 项 | 内容 |
| --- | --- |
| Severity | Medium（用户控制可用性与 E2E 驱动可靠性；未确认产品缺陷） |
| Finding | Fusion 在持有审批后执行 Pause 可以成功；随后点击 Resume 时，Chromium 未向 `data-fusion-action="resume"` 控件投递可信点击。`tc-pause` 场景连续两次复现。 |
| Reproduction | `M7_SCENARIO=tc-pause node scripts/e2e/m7-web.mjs`；两次均在 `drive-m7.mjs` 的 `clickRunControl(session, 'resume')` 失败，错误为 `Chromium did not deliver a trusted click to the resume control`。 |
| Observed Facts | Pause 后 `phase=paused`、`resume.disabled=false`；失败点击的 `pointerdown`/`pointerup`/`click` 均 `trusted=true` 但 `target=null`、`inControls=false`，坐标 `(550,538)`；Pause 点击在 `(552,947)` 且 `inControls=true`。 |
| Root Cause | **NOT ESTABLISHED**。可能是布局/滚动/覆盖层或驱动坐标问题；未定位到具体生产或 harness 缺陷。 |
| Product Defect | **NOT CONFIRMED**。 |
| Harness Defect | **NOT CONFIRMED**。 |
| Evidence | 独立验证归档 `screenshots/fusion-pause/04-before-pause.png`、`05-paused.png`、`failure.png`、`body-on-failure.txt`、`ui.json`（含 `resumeClick` 事件）与两次 `logs/v10-tc-pause*.log`；不提交原始日志。 |
| Remediation | 本轮不修复生产 UI，不扩大为新的开发任务。纳入 **M8-B2 前置调查与回归验收**；如果后续确认属于既有生产功能缺陷，另立 Regression Finding。 |
| Residual Risk | 用户在 Pause 后可能无法通过该控件 Resume；在根因确认前不得宣称该交互已验证。 |
| Closure Status | **OPEN / TRACKED**（M8-B2） |

另保留两项 V-10 限制：原生无插件 Plugins 页面在空 Session 中点击后未离开 composer（两次尝试，视觉参考使用同一 native Plugins 页面承载已安装 Fusion bundle 的配置）；Team Board 截图中子智能体最终响应为 `scripted: no remaining steps`（脚本队列耗尽，不是产品 verdict）。**视觉参考最终接受 = ACCEPTED AS FOUNDATION（MD-03）；Final UI Acceptance = DEFERRED TO M8-B；G8-03 仍未通过。**

### FC-Final-03 历史对象变化核查（记录，不新增 Finding 编号）

历史诊断基线（run `3c5ff8ea…`）到正式候选（run `caa03602…`）的逐对象差异为 **132 lost / 134 gained**：`diff-coverage.mjs` 89/89（源码与映射变化）、`run-manifest.mjs` 1 lost（`environment.ci` 分支，执行上下文差异）、`e2e/browser.mjs` 42 lost / 45 gained（源码不变，进程身份、权限失败诊断、launch 失败、endpoint 释放回退、lease lineage 等失败/清理路径）。Product 域无变化。源码不变文件的 43 个 lost objects 未导致 Run Identity、拒绝路径、资源所有权、安全清理、Lease、Sandbox 或异常恢复的关键合同失去验证；独立单元 Oracle（S01–S33、T01–T15）在最终完整测试中通过。该差异保留为 **M8-E E-01** 覆盖率闭合义务，不新增本轮测试开发。**PASS-CANDIDATE 不代表历史零退化。**

## Closure Update（2026-12-03，FC-09 集成验证与 FC-Final 最终验证后）

本节是各 Finding 的最终关闭记录；上方逐条表格的 Closure Status 已同步更新。

| Finding | Severity | 独立核实 | 最终状态 | 关键证据 |
| --- | --- | --- | --- | --- |
| M8A-R01 | High | 成立 | **CLOSED** | `scripts/coverage/run-manifest.mjs`/`run.mjs`；sealed run `3c5ff8ea…`；7 项正反向 Oracle |
| M8A-R01-F1 | High | 成立 | **CLOSED** | 四道资格门；局部/过滤/分片运行仅诊断；结果文件摘要/解析/计数校验；`not-formal-run` 拒绝矩阵 |
| M8A-R02 | High | 成立 | **CLOSED** | `coverage-objects.mjs`/`baseline.mjs`；对象级比较；`coverage:check` 0 回归 |
| M8A-R03 | High | 成立 | **CLOSED WITH LIMITATIONS** | merge/layers/原子发布；真实 v8 报告合并；Node-child 19/19、Chromium 15/15 实验 |
| M8A-R04 | High | 成立 | **CLOSED** | candidate/accepted 生命周期；正式候选（`caa03602…`、`diagnosticOnly=false`、SHA-256 `792d120b…`）已提交并获 MD-01 接受（`baseline.accepted.json`） |
| M8A-R05 | High | 成立 | **CLOSED** | 全仓库审计 505 文件 / 291 可执行 / 0 unclassified；Approved Ignore = 0 |
| M8A-R06 | High | 成立 | **CLOSED WITH LIMITATIONS** | `diff-coverage.mjs` 四类对象；最终正式自检 **UNCOVERED / exit 1**（70.75%/60.22%/81.34%/74.65%）；工具自身缺口按维护者授权登记为一次性 [Bootstrap Exception](./m8-coverage-bootstrap-exception.md)（不等 Gate PASS，闭合义务 M8-E E-01） |
| M8A-R07 | High | 成立 | **CLOSED WITH LIMITATIONS** | SP-01 隔离 PoC 75/75，`VERIFIED_CLEAN`；Configuration Authority = NOT SINGLE AUTHORITY（保留）；Final Menu = **SUPERSEDED BY MD-02**（Composer Selective Native Fork；可行性 PENDING B1-PRE） |
| M8A-R08 | Medium | 成立 | **CLOSED** | `pnpm docs:check` 0 errors / 0 warnings；四维度分离；中英同步 |
| M8A-R09 | Medium | 部分成立（差异已定位） | **CLOSED WITH LIMITATIONS** | 78/79、601/637 精确对账；43/51/8 截图对账；45 = UNCONFIRMED |
| M8A-R10 | Medium | 成立 | **CLOSED WITH LIMITATIONS** | 外部验证 Prompt 重写（固定验证源码候选 + 内容指纹）；实验程序入库；最终独立验证已执行（PASS WITH LIMITATIONS） |
| M8A-R11 | Medium | 事实成立、根因待定 | **INVESTIGATION COMPLETE — RISK RETAINED** | `m8-h07-investigation.md`；失败路径 ESTABLISHED；225 次重复 0 复现；H07/合同保留 |
| M8A-V10-F1 | Medium | 连续两次复现 | **OPEN / TRACKED** | Resume `disabled=false`、点击 `inControls=false`；Root Cause / Product Defect / Harness Defect 均未确立；M8-B2 前置 |

**剩余义务**：R03（Windows 路径真实执行）、R09（45 的来源若维护者掌握可补）、R11（若外部复现残余 pid 则需维护者决定联合释放证明口径）、M8A-V10-F1（M8-B2 前置）。R04 与 R07 已由 MD-01 / MD-02 裁决，其余限制已在报告 FCE 表与 §22 中如实标记，不作为已关闭项。

## Maintainer Decisions（2026-12-03，MD-01～MD-03）

| 决策 | 对 Finding 的影响 |
| --- | --- |
| MD-01 Coverage Accepted Baseline = **ACCEPTED** | 关闭 R04 的剩余维护者决定；Accepted Baseline 与正式候选对象/计数/身份一致；历史基线、诊断候选与 Bootstrap 快照不变 |
| MD-02 Composer Selective Native Fork = **APPROVED（目标）** | 取代 R07 的 Final Menu Architecture 待决状态；Configuration Authority = NOT SINGLE AUTHORITY 保留，实现与 `agentDefaultModel` 隔离待 B1-PRE；可行性未验证 |
| MD-03 Visual Reference = **ACCEPTED AS FOUNDATION** / Final UI Acceptance = **DEFERRED TO M8-B** | 视觉参考不再阻塞；G8-03 仍未通过；V-10 限制与 **M8A-V10-F1 = OPEN / TRACKED** 保留 |

M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；该签收不等于 G8 通过或 M8 完成。
