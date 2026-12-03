# M8-A Foundation Closure 报告

> **文档职责**：本文件是 Foundation Closure（FC-01～09 + FC-Final）的**实施、整改与证据记录**；M8-A 的综合入口是 [M8-A 综合交付报告](./m8-a-final-report.md)，最终独立验证的权威摘要见[最终独立验证报告](./m8-a-final-independent-validation-report.md)，统一证据导航见 [m8-evidence-index.md](./m8-evidence-index.md)。本文件中的早期章节（§3～§20）保留 Closure 执行时的事实与判定；§22 是最终验证后的状态。

<div align="right">

**阶段**：M8-A Foundation Closure（M8-A 内部收尾，不新增 Milestone）
**历史起始基线**：`main @ d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`（M8-A Review Checkpoint）
**M8-A 原始基线**：`4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`
**验证源码候选**：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`
**日期**：2026-12-03
**状态**：External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Maintainer Acceptance = **ACCEPTED WITH RECORDED LIMITATIONS（2026-12-03）**；Coverage Candidate Baseline = **FORMAL CANDIDATE COMMITTED**；Coverage Accepted Baseline = **ACCEPTED（MD-01）**；Plan = **ARCHIVED**
**结论**：FC-01～09 全部完成并完成最终独立验证（V-01～V-12）；正式 sealed run `caa03602…` 四门全 PASS，正式候选基线已集成；Changed-code Gate 仍为 **UNCOVERED**（一次性 M8-A Bootstrap Exception）；SP-01 真实隔离 PoC 75/75；H07 根因未确立、风险保留；正式 Artifact 与 M8-A 参考逐字节一致。

</div>

本报告是 **Foundation Closure 阶段**的汇总性交付，不是 M8-A 的综合入口（后者为 [m8-a-final-report.md](./m8-a-final-report.md)）。事实权威仍是各专项文档与原始证据（见 §13、§18）；本报告不另立第二套定义。

## 1. 实际起始基线与候选身份

| 项 | 值 |
| --- | --- |
| 起始 HEAD | `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`（`main`，与 `origin/main` 一致，工作树干净） |
| M8-A 原始基线 | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` |
| 验证源码候选 | `21d0272fd6a2beeba0c150e9f38083a86e1f9590` |
| 历史起始基线 | `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc` |
| 证据归档提交 | 本轮 FC-Final 证据/文档提交；只改变文档、候选基线、快照与索引，不改变七项内容指纹，也不是新的测量对象（不写自引用 SHA） |
| Product Source Fingerprint | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件；`packages/*/src` 未改） |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| Coverage Source Fingerprint | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件） |
| Test Harness Fingerprint | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |
| DSH / Node / pnpm / vitest | 精确 `0.2.2-rc.5` / v24.18.0 / 11.25.0 / 4.1.12（`@vitest/coverage-v8` 4.1.12） |
| Schema / Wire / Handoff | v12 / v2 / v1（未改） |
| 正式 Artifact | SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`、476,306 B、114 members —— 与 M8-A 参考**逐字节一致** |
| Project Version | `v0.0.0` |

工作树身份以内容指纹绑定，不依赖 Git SHA。历史诊断 run `3c5ff8ea…` 的旧指纹（`cf2c94bf…` / `0ca7d3db…` / `dd190090…`）保留在 Git 历史；正式 run `caa03602…` 在 `21d0272` 的 clean checkout 上产生，四门全 PASS。

## 2. 工作包 FC-01～09 交付结果

| 工作包 | 结果 | 核心交付 |
| --- | --- | --- |
| FC-01 Coverage Run Identity | **DONE** | `scripts/coverage/run-manifest.mjs` + `run.mjs`；`collect/check/merge/diff` 只消费已 seal 的 manifest；报告摘要逐字节校验；Coverage Gate / Test Execution Gate 分离 |
| FC-02 对象级防退化与基线治理 | **DONE** | `coverage-objects.mjs` + `baseline.mjs`；Statement / Branch location / Function / Line 四类对象；candidate/accepted 生命周期；历史 `baseline.json` 原样保留 |
| FC-03 Merge 与多层采集 | **DONE** | `merge.mjs` 重写（目标身份、映射合同、路径归一化、原子发布、完整下游报告）；`layers/` + 真实 Node 子进程与 Chromium 实验 |
| FC-04 全仓库 Scope 审计 | **DONE** | `scope.mjs` 全仓库分类审计 + 注释感知 ignore 扫描；`scope.manifest.json` v3；0 unclassified |
| FC-05 Changed-code Coverage | **DONE** | `diff-coverage.mjs` + `source-diff.mjs`；四类对象独立判定；JSON/人可读；退出码 0/1/2/3 |
| FC-06 SP-01 补充 PoC | **DONE（含负面发现）** | `scripts/poc/sp01/` 隔离 PoC（真实 Host + Chromium，75/75）；`docs/reference/m8-sp01-native-model-selector-poc.md` |
| FC-07 文档、证据与外部验证 | **DONE** | 文档定向修正与中英同步；证据身份治理（`m8-evidence-index.md` §8）；外部验证 Prompt 重写；可重建实验程序入库 |
| FC-08 H07 专项调查 | **DONE（根因未确立）** | `docs/reference/m8-h07-investigation.md`；失败诊断增强；`h07-repetition.mjs` 有界重复程序；225 次重复实验记录 |
| FC-09 集成验证与退出验收 | **DONE WITH LIMITATIONS** | 工程门禁、Coverage 专项、Artifact、资源与 FCE-01～18 逐项验收 |

## 3. FC-01 — 可信 Coverage Run Identity

### 3.1 合同

~~~text
startRun（status=started，记录开始身份）→ 执行 provider
→ sealRun（重算身份逐字段比较，记录报告摘要与执行结果）
→ status=sealed | invalidated
→ collect / check / merge / diff 只消费通过 verifyRunManifest 的 manifest
~~~

Manifest v1 记录：runId、命令/argv、开始与结束时间、Git provenance、Product/Engineering/Coverage Source Fingerprint、Test Harness Fingerprint、Scope Manifest Fingerprint、Coverage Configuration Fingerprint、Lockfile Fingerprint、Transformation Contract、工具版本、平台/架构、每个报告文件的 SHA-256 与字节数、执行退出码、测试计数、Test Execution Gate、采集层级与限制。

### 3.2 独立反向 Oracle（全部通过）

| # | Oracle | 结果 |
| ---: | --- | --- |
| 1 | 源码 A 采集后改为 B 复用旧报告 | 拒绝（identity-mismatch） |
| 2 | 替换报告但保留旧 manifest | 拒绝（report-digest-mismatch） |
| 3 | 缺失 manifest | 拒绝（manifest-missing） |
| 4 | 修改 Coverage 配置复用旧报告 | 拒绝（coverageConfigurationFingerprint 不匹配） |
| 5 | 测试执行期间源码变化 | `sealRun` 写 `invalidated/identity-drift` |
| 6 | 同一身份同一真实运行 | 正常消费（本次 sealed run 被 collect/check/diff 消费） |
| 7 | 失败测试的 Coverage | 可诊断，但 `testExecutionGate=FAIL`，`check` 返回 DIAGNOSTIC-ONLY |

证据：`tests/engineering/coverage-identity.spec.ts`（22 用例）；本轮真实生命周期两次被验证（一次在编辑源码后正确失效，一次在冻结代码后成功 seal）。

## 4. FC-02 — 覆盖对象级防退化与基线生命周期

- 对象 key 使用源码位置而不是 Istanbul id：Statement `startLine:startCol:endLine:endCol`、Branch location `line:type:locIdx:locStartLine:locStartCol`、Function 声明位置、Line 采用 Istanbul 行语义。
- 同源码：逐对象严格比较；跨源码：`source-diff.mjs` 的 Git hunk 证据只比较可可靠映射的未修改对象，删除对象记录删除事实，无法映射 `UNVERIFIED`，不得 PASS。
- 覆盖全部要求的反向 Oracle：总数不变但对象交换、安全分支退化被普通分支抵消、分母缩减、文件删除/重命名、缺失报告数据、非法计数/不完整映射、跨源码错误配对、候选不得覆写已接受基线、测量上下文与真实运行一致。测试：`coverage-identity.spec.ts` 中的对象级与基线生命周期用例。
- 基线生命周期：历史初始测量（`baseline.json`，原样保留）→ CANDIDATE（`baseline.candidate.json` v2）→ 维护者批准 → ACCEPTED（`baseline.accepted.json`，记录 approval 与 candidate runId；accepted 只能显式 `--replace` 替换；diagnostic 候选永不接受）。
- 本轮真实结果：`coverage:check` 使用 candidate 基线，严格配对，**0 对象回归/删除/异常**，因测试门禁 FAIL 而返回 DIAGNOSTIC-ONLY（exit 4）。

## 5. FC-03 — Verified Merge 与多层采集

### 5.1 合同

- 每个输入绑定**目标源码身份**（不只是输入之间一致）；校验 provider / transformation / mappingContract。
- 路径归一化：多 checkout root、POSIX/Windows 形式；拒绝无法识别路径、越界、重复归一化条目、范围外文件。
- 计数结构校验；重复导入幂等；保留逐层来源；输出 `coverage-final.json` + 计数推导 `coverage-summary.json` + `merge-manifest.json`；目录递归创建；staging + rename 原子发布，失败不残留最终报告。
- 绝不平均百分比；缺失某进程报告不得推断该进程代码已覆盖。

### 5.2 真实代表性实验（本轮真实运行）

| 实验 | 结果 | 证据 |
| --- | --- | --- |
| Node 子进程（`NODE_V8_COVERAGE` → raw V8 → 源码位置 → Istanbul → Verified Merge） | **PASS**：独立子进程；正/负运行区分已执行/未执行；互补分支合并 26/26 完整；重复导入幂等；不兼容采集器与过期目标被拒；19/19 checks；`VERIFIED_CLEAN` | `evidence/m8-a-foundation-closure/fc-03/node-child/experiment.json`；`scripts/coverage/experiments/node-child-coverage.mjs` |
| Chromium（CDP `Profiler.enable/startPreciseCoverage/takePreciseCoverage/stopPreciseCoverage/disable`） | **PASS**：真实系统 Chrome 158 headless；普通 JS 已执行/未执行区分；TS 经 Source Map 回映到源码行；Bundle 仅作为 generated-bundle 证据，不当源码覆盖；15/15 checks；`VERIFIED_CLEAN` | `evidence/m8-a-foundation-closure/fc-03/chromium/experiment.json`；`scripts/coverage/experiments/chromium-coverage.mjs` |
| 真实 v8 报告接入 | `node scripts/coverage/merge.mjs coverage/selfcheck …` 接受真实 @vitest/coverage-v8 报告（含 `end.column: null` 位置），146 文件，合并总计与 provider summary 完全一致 | `evidence/m8-a-foundation-closure/fc-03/` |
| 分母完整性对照 | 未加载文件 0% 在建分母；加载并部分执行后按真实计数；后续运行回 0%（不累积）；3 项控制全部 PASS | `scripts/coverage/experiments/denominator-control.mjs` |

## 6. FC-04 — 全仓库 Scope 审计与 Ignore 合同

- 输入为 Git tracked + 未忽略 untracked 文件；每个可执行文件必须落入唯一分类；未分类是硬问题；新增 package 生产源码与根目录可执行配置会同时触发分类与 domain-gap。
- 当前实跑：**505 文件（291 可执行）、0 unclassified、0 domain scope problems**。分类：Product Source 92、Engineering Source 54、Tests 89、Test Fixtures 10、Scenario Drivers 28、Other-language Engineering 3、Build/Test/Tool Configuration 28、Coverage experiment programs 3（有理由排除）、experiment fixtures 6（有理由排除）、SP-01 PoC 8（有理由排除）、Non-executable Data 184。
- 原有 92 个 Product 文件范围未缩减；Engineering 由 42 → 54 的变化全部来自新增 Coverage 工具与真实测试执行，逐项解释见[覆盖率基线 §11.4](./m8-coverage-baseline.md#114-与历史测量的迁移说明)。
- Ignore 合同：Approved = **0**；扫描器改为注释感知（TypeScript 词法分析），字符串/模板/正则/JSX 文本中的 `v8 ignore` 字样不误报，真实 `v8 ignore` / `istanbul ignore` / `c8 ignore` 指令被检出；本次审计未发现未批准指令。

## 7. FC-05 — Changed-code Coverage

- 输入：Base/Candidate 身份、Git diff（worktree / rename / delete / untracked）、经 manifest 验证的 Coverage 报告、对象映射、行覆盖、Source Map。
- 独立判定 Changed Statements / Changed Branch Locations / Changed Functions / Changed Executable Lines；对象范围与新增行求交（多行表达式/函数不只看起始行）；同一行多个 branch location 逐 location；新增文件全部对象为义务；删除文件记录删除事实；无法映射 → UNVERIFIED 且阻止 clean；无零分母 100%。
- 输出人可读 + `--json`；退出码 0 clean / 1 uncovered / 2 invalid or unverifiable / 3 diagnostic-only（仅 `--allow-diagnostic`，永不冒充通过）。默认调用在非 formal 运行上返回 INVALID（本轮实测 exit 2）。
- 对本轮自身 diff 的真实结果（`--base d0ccc47… --allow-diagnostic`）：**DIAGNOSTIC（exit 3）**，statements 2,636/3,725 = **70.77%**、branches 1,784/2,955 = **60.37%**、functions 327/402 = **81.34%**、lines 2,335/3,127 = **74.67%**；16 个被判定文件。未覆盖对象最多的文件：`merge.mjs` 479、`diff-coverage.mjs` 380、`baseline.mjs` 334、`check.mjs` 302、`collect.mjs` 233、`run.mjs` 223。这是**新增工具自身的真实覆盖缺口**（非环境阻塞），列入 M8-E E-01 并在 §6 与[覆盖率基线 §11.5](./m8-coverage-baseline.md#115-changed-code-coverage-自检) 逐文件报告，不静默豁免。

维护者 2026-12-03 的有限收尾授权将本轮新增工具尚未闭合的缺口登记为**一次性 Coverage Bootstrap Exception**（[m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md)）：例外保留上述四项实际计数与逐文件/逐对象清单（`scripts/coverage/bootstrap-exception-gaps.json`），纳入 M8-E E-01，仅适用本次 Foundation Closure，不扩大排除、不新增 Ignore、不降低四项 100% 目标，也**不等于 Changed-code Gate PASS**；关键正确性拒绝路径（Run Identity、报告摘要篡改、post-hoc 身份、基线保护、错误映射、非法合并、原子发布、UNVERIFIED）已核实均由独立测试覆盖。

## 8. FC-06 — SP-01 技术路线比较与真实 PoC

### 8.1 候选比较（真实源码 + 真实隔离运行）

| 方案 | 技术可行性 | 原生复用 | 配置权威 | 其他插件影响 | 实施成本 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| SP-01-A 追加 options 条目 + Fusion 自有二级面板 | **可行（PoC VERIFIED）** | 原生入口、目录、菜单材质、dismiss、键盘/关闭/焦点 | **双写者**：原生 Model 行仍可改 Lead 模型 | 无破坏（Agent Team 开关仍在） | 低-中 | 需维护者接受"原生行 + Fusion 行并列" |
| SP-01-B 整体替换二级面板（单槽遮蔽） | 技术可行但**当前不可合法实现**（需上游扩展） | 需自行复刻定位/材质/键盘；被遮蔽 entry 的 children 失去渲染 | 可单一（若同时接管 Lead） | **破坏**其他插件 options/label 扩展；全局影响 Standard/PTC/Minimal | 高（上游改动 + 复刻 + 回归） | 需维护者授权上游改动 |
| SP-01-C 单一入口最小视觉复刻（与 A 组合） | 可行 | P3 复刻原生两层结构，复用目录与 token | 同 A | 无 | 中 | 不得复制第二份目录 |
| SP-01-D 保留额外 Fusion「模型」按钮 | 可运行 | —— | 同现状 | 无 | 低 | **维护者已明确拒绝** |

### 8.2 真实 PoC 结果（真实 DSH Web Host + 真实 Chromium）

- 精确 DSH `0.2.2-rc.5`、真实 Web Host、真实 Chrome、隔离 `DSH_HOME`/Profile、脚本化 Provider；**75/75 checks 通过**，CleanupOutcome `VERIFIED_CLEAN`，三阶段 `capturedRequests = 0`（零真实 Provider 请求）；Fusion 参考 Artifact 与该 PoC 使用的 tarball 身份一致。
- 12 项校验中 11 项 OBSERVED：① Fusion Session 原生根菜单渲染 Fusion 条目；② Lead/Sidekick 独立配置（Lead `mock/mock-sidekick · high`、Sidekick `mock/mock-lead · medium` 同屏）；③ 原生入口不变；⑤ 原生标签随 Fusion Lead 路由更新；⑥ 普通 Session 零渲染污染；⑦ 权限选择器语义不变；⑧ Agent Team 扩展未破坏；⑨ 键盘/关闭/焦点/dismiss 正常；⑩ live unload + reload 后原生菜单恢复；⑪ 零真实 Provider 请求；⑫ 真实资源清理。第 ④ 项**不满足且被 PoC 反证**（见下）。

### 8.3 配置权威与原生命令追踪

- 原生 Model 行 → `session.selectModel` → `agent.model.select`（写 `model/selection`）→ 同时 `agentDefaultModel.saveSelection`（原生全局默认）。
- Fusion 行 → `/fusion route` → SQLite `route_overrides` + `applyRouteToLiveAgent` → 同样 `agent.model.select`，并发布 Fusion 投影。
- **PoC 实测：原生 Model 行改变实时 Lead 模型后，Fusion 路由快照未跟随**；Fusion 行可再把实时状态改回；Host 重启/Session 恢复时 Fusion 快照重新应用。因此 **Configuration Authority = NOT SINGLE AUTHORITY**（负面发现，不能把该布局当作满足 UI-C04 单一权威）。
- 额外风险：原生 `session.selectModel` 会写原生全局默认模型，与"部署默认只在 `plugins.bundle.config`"的冻结合同存在冲突，M8-B 必须显式决策。

### 8.4 二级下拉面板整体替换的实际可行性

**rc.5 无法合法做到。** 触发按钮与弹层内容位于同一个未导出的 `ModelSelect` 组件内（弹层经 `createPortal` 渲染）；没有 popup 级 Slot/Factory/Renderer/公开 Props；单槽遮蔽会令 `.label`/`.options` 子槽失去渲染权并破坏其他插件（Agent Team 条目消失），且对所有 Session 全局生效。需要上游提供最小扩展合同：新增 `conversation.input.model.popup`（single/hoc，session scope，带 `{locked, dismiss, reportFailure, directory}` 与原生 fallback），或导出可组合的组件/Props；若选择"Fusion 成为唯一 Lead 写者"，还需要 Session 级单槽选举谓词。精确上游位置与合同见[SP-01 PoC 报告 §7](./m8-sp01-native-model-selector-poc.md#7-sp-01-d上游精确位置与最小扩展合同)。

### 8.5 四个维度（分开判定）

| 维度 | 判定 |
| --- | --- |
| Native Capability | **VERIFIED** |
| Fusion Integration PoC | **VERIFIED（隔离 PoC，75/75，VERIFIED_CLEAN）** |
| Configuration Authority | **NOT SINGLE AUTHORITY（负面发现）** |
| Final Menu Architecture | **PENDING MAINTAINER APPROVAL**（历史；后由 MD-02 Composer Selective Native Fork 取代） |

## 9. FC-07 — 文档、证据与外部验证交接

- 文档一致性：修正 UI-C03 关于 rc.5 无原生 Todo/Stats 的过期陈述（rc.5 有原生 `TodoPanel` 与 `ActivityPill`/`UsagePill`）；把"组件存在 / 公开导出 / 可直接复用"三维度逐项标注（能力矩阵 §1.1）；修正 UI-C06 的 File Change Summary 参考（rc.5 无该卡片，标为 Unavoidable Upstream Limitation）；SP-01 四维度分开；Roadmap/AGENTS 外部验证范围更新；技术设计前置条件与真实状态一致；中英文 Roadmap 同步。`pnpm docs:check` = 0 errors / 0 warnings。
- 证据身份治理：`docs/reference/m8-evidence-index.md` §8 建立 Evidence ID / Candidate / Production Source / Test Harness / Coverage Configuration / Artifact / Measurement Environment / Run Identity / Verification Status / Superseded By 十维表；78/79 与 601/637 已解释（覆盖率运行包含 `tests/engineering/coverage-tooling.spec.ts` 的 +1 文件 / +36 用例：78+1=79、601+36=637；证据索引曾把 plain-run 计数错标到 coverage 日志，已带日期更正）；截图 43/51/8 已解释（manifest 43 条 catalogued + 8 张未索引探索帧 = 51 张磁盘 PNG）；**45 在仓库任何工件中都不存在，状态 UNCONFIRMED**，未编造来源。
- 外部验证：重写 `docs/reference/m8-external-validation-prompt.md`，强制检查显式传入的完整 `CANDIDATE_SHA`（不得用可移动 `origin/main`），未提交工作树使用 `CANDIDATE_IDENTITY = UNCOMMITTED-WORKTREE` + 内容指纹合同；验证程序（Node 子进程、Chromium、分母对照、H07 重复实验、SP-01 PoC）全部纳入可维护工程目录，gitignored `evidence/` 只作为历史原始材料，不再是唯一执行依据。
- 外部验证剩余项见 §14。

## 10. FC-08 — H07 非确定性失败专项调查

| 项 | 结论 |
| --- | --- |
| 事实 | CI run `47066209781` 首次尝试（ubuntu-22.04）`tests/unit/e2e-host-lifecycle.spec.ts > H07`：Expected `VERIFIED_CLEAN`，Actual `RESIDUAL`（行 275，411ms）；同 run 重跑与 ubuntu-latest/macos 均通过（CI 日志已取回核验） |
| Failure Classification | **NON-DETERMINISTIC** |
| Failure Path | **ESTABLISHED**：`#releaseHost` 只有 listener 枚举分支能在 411ms 内产生 RESIDUAL（listener pid > 0 → portReleased=false + errors） |
| Root Cause | **NOT ESTABLISHED**：225 次有界重复（60 串行 + 40 并发4 + 100 并发4 + 25 并发2 + 阴性 Oracle + 15 次插桩）0 次非 clean；CI 工件只保留断言、无 release report，无法还原残余 pid |
| Regression | **NOT CONFIRMED** |
| Contract | **UNCHANGED**：H07 保留，`VERIFIED_CLEAN` 未弱化，未用重试/sleep 掩盖，未按进程名清理 |
| 改进 | H02/H03/H07 的 outcome 断言失败消息现在携带完整 release report（errors/portReleased/processExited/removedPaths/diagnostics）；新增可复用 `tests/fixtures/e2e-chrome/h07-repetition.mjs`（`--iterations`/`--concurrency`/`--negative-oracle`） |
| 剩余风险 | 同类瞬时监听器冲突仍可能让任意依赖 `#releaseHost` 严格 clean 的 H0x 失败；下次失败可直接从 report 判定残余 pid 归属；若外部复现出其它地址族的监听器，属于"联合释放证明"口径问题，需维护者决定，不得用 retry/sleep 处理 |

详细记录见[docs/reference/m8-h07-investigation.md](./m8-h07-investigation.md)。

## 11. Coverage 原始合同与最终合同对比

| 维度 | M8-A 原始（Checkpoint 前） | Foundation Closure 最终 |
| --- | --- | --- |
| 身份产生 | Collection 阶段按当前工作树重算 | 由真实采集运行 `startRun → sealRun` 产生并 seal |
| 报告完整性 | 无报告摘要 | manifest 记录每个报告 SHA-256，消费前逐字节校验 |
| 事后篡改 | 可被赋予新身份 | 旧报告/旧 manifest 一律拒绝 |
| 防退化 | 逐文件 covered/total 计数 | Statement/Branch location/Function/Line 逐对象比较；跨源码用 Git hunk 映射，不可映射 UNVERIFIED |
| 基线写入 | 直接覆写 `baseline.json`；上下文来自静态字段 | 历史/候选/接受三段；候选默认不覆写；上下文来自真实 sealed run；接受需审批引用 |
| Merge | 输入间身份一致即可；无目标校验；输出缺 summary；不建目录 | 目标身份 + 映射合同 + 路径归一化 + 结构校验 + 完整报告 + 原子发布 + 保留层 |
| 多层采集 | E2P/Chromium 未完成 | Node 子进程与 Chromium 真实正/负向实验完成并合并验证 |
| Scope | 只扫描声明根；字符串级 ignore 扫描 | 全仓库可执行文件分类（0 unclassified）；注释感知 ignore 扫描；Approved = 0 |
| Changed-code | 不存在 | 四类对象独立判定；默认拒绝非 formal 证据；JSON + 人可读 + 明确退出码 |
| 门禁关系 | 门禁可能被混读 | 两个门禁显式分离；诊断数据永不冒充完整验证 |

## 12. 历史诊断候选基线的 covered / total 数据

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Product（92 文件） | 6,993 / 9,170（76.26%） | 5,265 / 7,660（68.73%） | 1,308 / 1,702（76.85%） | 6,264 / 7,643（81.96%） |
| Engineering（54 文件） | 4,176 / 8,743（47.76%） | 3,190 / 6,755（47.22%） | 559 / 1,144（48.86%） | 3,733 / 7,479（49.91%） |

- Candidate baseline：`scripts/coverage/baseline.candidate.json`（v2、kind candidate、diagnosticOnly true、runId `3c5ff8ea…`、1,307,672 B）。
- 历史初始测量：`scripts/coverage/baseline.json`（原样保留，不是接受基线）。
- Product 四项与 M8-A 初始测量完全一致（未改生产源码）；Engineering 变化来自新增工具与真实测试执行，解释见[覆盖率基线 §11.4](./m8-coverage-baseline.md#114-与历史测量的迁移说明)。
- 上表是 run `3c5ff8ea…` 的诊断候选基线计数，本报告 §1 的身份也对应同一次运行。R01-F1 收尾修复 `scripts/coverage/diff-coverage.mjs` 并新增 CLI 回归测试后，修复后固定候选树的 Engineering / Coverage Source 与 Test Harness 指纹已变化（见[外部验证 Prompt §1.2](./m8-external-validation-prompt.md)）；该正式 run 已由最终独立验证完成，正式候选与最终计数见 §22。

## 13. Coverage 门禁与 Test Execution 门禁的独立结论

> 历史记录：本节是外部验证前的嵌套环境结论；最终正式 run、四门 PASS 与正式候选基线见 §22。

| 门禁 | 命令 | 本轮结果 |
| --- | --- | --- |
| Coverage Evidence Identity | `pnpm coverage:identity` / `coverage:check` | **SEALED**（runId `3c5ff8ea…`；身份与报告摘要可验证） |
| Coverage Gate（对象级防退化 + scope + ignore） | `pnpm coverage:check` | **DIAGNOSTIC-ONLY（exit 4）**：严格配对、0 对象回归/删除/异常；因测试门禁 FAIL 且候选基线为 diagnostic，拒绝给出 PASS |
| Test Execution Gate | `pnpm test` / coverage run 内部 | **FAIL（exit 1）**：83 文件 / 774 用例，771 passed、**2 failed**（`S32`、`T14`，均为 `/bin/ps: Operation not permitted` 环境阻塞）、1 skipped |
| 正式机器上的预期 | 非嵌套宿主 | `pnpm test` 应 0 failed；`node scripts/coverage/run.mjs` 应 test gate PASS；`collect --write-baseline` 生成 formal 候选；`coverage:check` 应 **PASS-CANDIDATE** |

**Coverage PASS 从不表示测试通过**；本报告不把 DIAGNOSTIC-ONLY 表述为覆盖门禁通过。

## 14. 外部验证的剩余事项（历史快照，最终结果见 §22）

> 本节记录最终独立验证执行前的待办；其中“EXTERNAL REQUIRED”项目已由 §22 的最终验证覆盖。保留原文以保留历史状态，不以当前时态重述。

| 事项 | 状态（当时） |
| --- | --- |
| 非嵌套宿主完整测试门禁（核实 `S32`/`T14` 转绿） | **EXTERNAL REQUIRED** |
| 非嵌套宿主正式 sealed run + formal 候选基线 + `coverage:check` PASS-CANDIDATE | **EXTERNAL REQUIRED** |
| 完整 `CI=true pnpm verify:all` | **EXTERNAL REQUIRED**（本轮 locker 内已单跑全部门禁，仅测试门禁受环境阻塞） |
| 原生 Team Board（NUI-08 剩余）、原生 Plugin Settings（NUI-10）、Fusion 暂停/Recovery、Sidekick 历史、插件设置页截图 | **EXTERNAL REQUIRED**（需真实浏览器与非嵌套宿主；见视觉基线） |
| Coverage Accepted Baseline | 验证时点 **PENDING MAINTAINER APPROVAL**；后续 MD-01 = **ACCEPTED**（`baseline.accepted.json`） |
| SP-01 Final Menu Architecture | 验证时点 **PENDING MAINTAINER APPROVAL**；后续 MD-02 = **SUPERSEDED BY Composer Selective Native Fork** |
| Windows/WSL/SSH、EXPLAIN QUERY PLAN、Mutation Testing | M8-D / M8-C / M8-E 后续义务 |
| 真实模型（E4/M9） | 独立授权，不在本轮范围 |

完整可执行 Prompt：`docs/reference/m8-external-validation-prompt.md`（强制 `CANDIDATE_SHA` 检查；未提交工作树使用占位身份 + 内容指纹；不依赖 gitignored 文件）。外部环境要求：非嵌套 Sandbox 宿主；不关闭被测 DSH 自身必要的 Sandbox；精确依赖版本；不发送真实付费模型请求；必须使用明确传入的完整 Candidate SHA 并核实内容指纹，不得用可移动 `origin/main`；diagnostic-only 候选基线永远不能直接升级为正式基线，外部验证必须产生新的可信 Run 与 Candidate Baseline。

## 15. Artifact、资源与清理

| 项 | 结果 |
| --- | --- |
| 正式 Artifact | `pnpm build` + `packages/bundle/pnpm pack` → SHA-256 `9535513c…`、476,306 B、114 members，与 M8-A 参考逐字节一致 |
| 成员/依赖 | 114 members；运行时依赖与 peer 数量不变；无 Coverage/vitest/istanbul/lcov 产物、无绝对路径泄漏 |
| gates | `compat:check` 0；`lint` 0/0；`typecheck` 4/4；`build` 0；`pack:check` 0；`smoke:compose` 32/32；`types:packed` 通过；`smoke:packed` 通过；`docs:check` 0/0；`git diff --check` clean；`pnpm test` 仅 2 个环境阻塞失败 |
| SP-01 PoC 资源 | 2 Chrome + 2 Host 均 `VERIFIED_CLEAN`，隔离 home 删除；无 kill-by-name |
| Node/Chromium/分母对照实验 | 各自 `VERIFIED_CLEAN`/树恢复；无残留 profile/lease/port |
| 当前残留检查 | 未发现 owned Host/Browser/Proxy/CDP endpoint/lease/profile/port；可见 1 个系统 Chrome `chrome_crashpad_handler`（非浏览器端点、无 ownership 证明，按要求**未**发信号） |

## 16. 文件变更清单

共 49 项工作树变更（29 modified + 20 untracked 顶层条目；未 commit/push）。

**修改（29）**：`.agent/note/m8-foundation.{md,en.md}`、`AGENTS.md`、`docs/README.{md,en.md}`、`docs/architecture/m8-technical-design.md`、`docs/reference/README.{md,en.md}`、`docs/reference/{m8-a-final-report.md,m8-coverage-baseline.md,m8-coverage-scope-and-methodology.md,m8-evidence-index.md,m8-external-validation-prompt.md,m8-foundation-verification-report.md,m8-native-ui-capability-matrix.md,m8-native-ui-visual-baseline.md,m8-test-quality-audit.md}`、`docs/requirements/{m8-native-ui-conformance.md,m8-test-coverage-quality.md}`、`docs/roadmap/README.{md,en.md}`、`package.json`、`scripts/coverage/{check,collect,merge,scope}.mjs`、`scripts/coverage/scope.manifest.json`、`tests/engineering/coverage-tooling.spec.ts`、`tests/unit/e2e-host-lifecycle.spec.ts`。

**新增（20 个顶层条目）**：`docs/plans/completed/2026-12-03-m8-a-foundation-closure.md`（归档后路径；执行时位于 `active/`）、`docs/reference/{m8-a-foundation-closure-report.md,m8-a-foundation-closure-finding-ledger.md,m8-sp01-native-model-selector-poc.md,m8-h07-investigation.md}`、`scripts/coverage/{run.mjs,run-manifest.mjs,baseline.mjs,coverage-objects.mjs,source-diff.mjs,diff-coverage.mjs,baseline.candidate.json}`、`scripts/coverage/layers/`（6 文件）、`scripts/coverage/experiments/`（3 程序 + fixtures）、`scripts/poc/sp01/`（8 文件）、`tests/engineering/{coverage-identity,coverage-merge,coverage-diff,coverage-scope}.spec.ts`、`tests/fixtures/e2e-chrome/h07-repetition.mjs`。

未修改：`packages/*/src`（0）、DSH 依赖、SQLite Schema、Projection Wire、Handoff Contract、`scripts/coverage/baseline.json`（历史材料原样保留）、`evidence/` 与 `coverage/`（gitignored，不提交）。

## 17. FCE-01～18 逐项退出验收

| ID | 退出条件 | 判定 | 依据 |
| --- | --- | --- | --- |
| FCE-01 | Run Identity 真实绑定原始采集运行，旧报告不能被重新赋予身份 | **PASS** | run-manifest/run.mjs + 7 项正反向 Oracle + 真实 sealed run |
| FCE-02 | 防退化识别具体覆盖对象，而非仅比较计数 | **PASS** | 对象模型 + 对象级比较 + 全部反向 Oracle；真实 check 0 回归 |
| FCE-03 | 基线具备真实测量上下文、候选生成与可审查更新流程 | **PASS WITH LIMITATIONS** | candidate/accepted 流程与真实上下文已实现；本轮候选为 diagnostic-only（环境阻塞），Accepted = PENDING MAINTAINER APPROVAL |
| FCE-04 | Merge / Collect / Check 形成可信完整链路 | **PASS** | 目标身份/映射/路径/结构/原子发布 + 真实 v8 报告接入 + 测试 |
| FCE-05 | Node 子进程与 Chromium 代表性采集取得真实正向证据 | **PASS** | 两个真实实验 PASS、19/19 与 15/15 checks、源码映射验证、VERIFIED_CLEAN |
| FCE-06 | 全仓库可执行文件明确分类，无范围逃逸 | **PASS** | 505 文件 / 291 可执行 / 0 unclassified；domain-gap 检测；Product 92 不变 |
| FCE-07 | Approved Coverage Ignore 维持 0 | **PASS** | Approved = 0；注释感知扫描；0 未批准指令 |
| FCE-08 | Changed-code Coverage 已实现并具四类对象验证能力 | **PASS WITH LIMITATIONS**（Bootstrap Exception） | 实现 + 正负例测试 + 真实自检（DIAGNOSTIC 70.77%/60.37%/81.34%/74.67%）；自身缺口按维护者授权登记为一次性 [Bootstrap Exception](./m8-coverage-bootstrap-exception.md)，纳入 M8-E E-01，不等于 Gate PASS |
| FCE-09 | SP-01 完成追加式扩展与二级面板整体替换的针对性调查 | **PASS** | 源码级结论 + 真实隔离 PoC + 上游扩展合同 |
| FCE-10 | SP-01 集成证据、配置权威与最终菜单架构分开判定 | **PASS** | 四维度分开；Configuration Authority = NOT SINGLE AUTHORITY；Final Menu = PENDING |
| FCE-11 | 文档、Roadmap、证据索引及候选身份一致 | **PASS WITH LIMITATIONS** | docs:check 通过；证据身份十维治理；候选为未提交工作树占位身份（提交后需绑定真实 SHA） |
| FCE-12 | 外部验证材料可独立执行，不依赖未提供的临时文件 | **PASS WITH LIMITATIONS** | 可重建程序与强制 CANDIDATE_SHA 合同已交付；真实"另一台机器"执行尚未发生 |
| FCE-13 | H07 完成专项调查，根因与剩余风险如实记录 | **PASS WITH LIMITATIONS** | 失败路径确立、根因未确立、225 次重复、诊断增强、风险保留 |
| FCE-14 | 必要工程门禁通过或明确记录真实阻塞 | **PASS WITH LIMITATIONS** | 除 `pnpm test` 的 2 个环境阻塞失败外全部通过，逐项记录；`verify:all` 未整体执行 |
| FCE-15 | M1～M7 产品、安全和执行合同未被破坏 | **PASS** | `packages/*/src` 0 改动；Artifact 逐字节一致；现有测试仅环境阻塞失败 |
| FCE-16 | 无未经授权的生产源码、版本、依赖及持久化合同变化 | **PASS** | DSH 依赖/锁文件/Schema/Wire/Handoff 均未变；无新增运行时依赖 |
| FCE-17 | 所有 M8A-R01～R11 均有独立处理结论、证据与剩余义务 | **PASS（R11 根因未确立）** | 见 Finding Ledger；R11 以"未关闭风险"如实保留 |
| FCE-18 | 未提前启动 M8-B～G，未执行提交及发布操作 | **PASS** | 未进入 M8-B；无 commit/push/tag/Release/npm publish；版本 `v0.0.0` |

> `PASS WITH LIMITATIONS` 不折叠为 `PASS`；`PARTIALLY VERIFIED` 不作为任何一项的替代结论。

## 18. 证据索引（本轮）

原始证据均在 gitignored `evidence/` 与本机工作日志中；本报告只记录可复核路径与结论。

| 证据 | 路径 |
| --- | --- |
| 官方 sealed coverage run 日志 / manifest | `evidence/m8-a-foundation-closure/fc-01/final-coverage-run.log`、`coverage/run-manifest.json` |
| 候选基线生成 / 检查 | `evidence/m8-a-foundation-closure/fc-02/{candidate-baseline.log,coverage-check.log}`、`scripts/coverage/baseline.candidate.json` |
| 多层采集实验 | `evidence/m8-a-foundation-closure/fc-03/{node-child,chromium}/experiment.json` |
| Changed-code 自检 | `evidence/m8-a-foundation-closure/fc-05/{diff-coverage.json,diff-coverage.log,diff-coverage-formal-default.log}` |
| SP-01 PoC | `evidence/m8-a/sp01/2026-12-03T10-13-09-628Z/`（run.json、各阶段 checks、截图、Host 日志） |
| H07 重复实验 | `.work/h07/`（gitignored 本地实验原始结果）与 `docs/reference/m8-h07-investigation.md` |
| 工程门禁 | `evidence/m8-a-foundation-closure/fc-09/`（compat/typecheck/build/test/pack/smoke/types/smoke:packed 日志与 Artifact 身份） |
| 文档检查 | `pnpm docs:check` → 0 errors / 0 warnings |

## 19. Commit Readiness 与 M8-B Readiness

| 项 | 结论 |
| --- | --- |
| Commit Readiness（历史） | **已完成**：实现与证据提交后，证据集成提交为 `e06cc4a46c18830445ff630486f9cbf5fe19b288`（只改变文档、候选基线与快照，不改变七项内容指纹）。本行保留提交边界的历史建议；来源不得包含 `evidence/`、`coverage/`、`.work/`。 |
| M8-B Readiness（最终验证后，历史） | 该行记录最终验证时点：**READY FOR MAINTAINER DECISION，但未授权**。维护者随后于 2026-12-03 完成 MD-01～03：Coverage Accepted Baseline = ACCEPTED；Composer 目标架构 = SELECTIVE NATIVE FORK / APPROVED（可行性 PENDING B1-PRE）；视觉参考 = ACCEPTED AS FOUNDATION。**M8-B1 Preflight = READY FOR AUTHORIZATION；M8-B Implementation = NOT STARTED；M8-B 仍不得自动启动。** 当前状态以 §22.6 为准。 |

## 20. C-01 有限收尾复核：退出验收口径（提交前历史记录）

> 历史记录：本节描述外部验证前的嵌套环境状态；最终独立验证结果与 Evidence Integration 见 §22。

本节是维护者 2026-12-03 有限收尾授权后对 FCE-01～18 的再次核对。结论按六类分开陈述，**不把 Test Execution Gate FAIL 折叠为整体 PASS**：

| 类别 | 状态 | 说明 |
| --- | --- | --- |
| 已通过的工具能力 | **VERIFIED** | Run Identity 生命周期、对象级防退化、基线候选/接受流程、Verified Merge、多层采集（Node 子进程、Chromium）、全仓库 Scope 审计、Changed-code Coverage、四维度 SP-01 判定；`tests/engineering` 5 spec / 170 用例通过 |
| 尚待生成与审批的正式基线 | **PENDING MAINTAINER APPROVAL** | 本机候选基线为 diagnostic-only，永不直接升级；外部非嵌套宿主必须产生新的 formal Run 与 Candidate Baseline 后由维护者 accept |
| 尚待提交绑定的候选身份 | **BOUND AT PUSH** | 提交前为 `UNCOMMITTED-WORKTREE` + 内容指纹；推送后由交接报告与外部验证命令参数提供完整 40 位 SHA（不在仓库内写自引用 SHA） |
| 尚待外部执行的验证 | **EXTERNAL REQUIRED** | 非嵌套完整测试门禁、正式 sealed run、formal 候选基线、`CI=true pnpm verify:all`、缺失的原生/Fusion 截图 |
| 已完成调查但根因未确立的风险 | **RISK RETAINED** | H07：NON-DETERMINISTIC；失败路径 ESTABLISHED；Root Cause NOT ESTABLISHED；225 次重复 0 复现；合同与 H07 保留，仅增强诊断 |
| 真实环境阻塞的完整工程门禁 | **BLOCKED（环境）** | Test Execution Gate = FAIL：83 文件 / 774 用例中 771 passed、2 failed（`S32`、`T14`）、1 skipped。失败项与原因：`tests/unit/e2e-process-ownership.spec.ts > S32` 与 `tests/unit/e2e-browser-lifecycle.spec.ts > T14`，均因外层 Sandbox 拒绝读取进程创建时间（`/bin/ps: Operation not permitted`）。该失败事实保留在证据日志中，不得改写为通过 |

FCE 复核结果：**12 项 PASS、6 项 PASS WITH LIMITATIONS**（FCE-03、FCE-08（一次性 Bootstrap Exception）、FCE-11、FCE-12、FCE-13、FCE-14），无 FAILED、无隐瞒阻塞。Bootstrap Exception 的授权、四项实际计数、逐文件/逐对象清单、关键拒绝路径 Oracle 矩阵与解除条件见[m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md)。

## 21. M8A-R01-F1 — Formal Run Eligibility 闭合（2026-12-03 增量复审；最终验证见 §22）

### 21.1 实际反例（修复前）

| 反例 | 修复前实际结果 |
| --- | --- |
| `run.mjs --report-dir coverage/ce-partial -- tests/unit/contracts.spec.ts`（单文件） | sealed、Test Execution Gate PASS、`verify --verify` 报 `formal: true` |
| 同上叠加 `-t "declares"`（1/6 用例） | sealed、gate PASS、`formal: true` |
| 删除 `vitest-results.json` 后 `--verify` | `usable: true formal: true`（结果文件未被校验） |
| 损坏/替换 `vitest-results.json` 后 `--verify` | `usable: true formal: true`（无解析与摘要校验） |
| 直接 `buildCandidateBaseline` 接受局部运行 manifest | 成功且 `diagnosticOnly=false`（可被 accept） |
| `counts === null` + exit 0 | Test Execution Gate PASS（结果文件缺失未阻断） |

真实反例日志保留在 `evidence/m8-a-foundation-closure/r01-f1/`（诊断证据，不入库）。

### 21.2 修复后的合同

| 门 | 判定依据 | 不通过时 |
| --- | --- | --- |
| Test Execution Gate | provider exit code = 0；计数存在且自洽（`passed+failed+skipped+todo = total`，`total > 0`，`testFiles > 0`，success 与 failed 一致）；failed = 0 | FAIL（Coverage 可诊断） |
| Test Suite Completeness | `classifyTestPlan(forwardedArgs).kind === full-suite`（无测试文件/名称过滤/shard/project/排除/配置替换）；`vitest-results.json` 存在、摘要匹配、可解析、计数与 sealed 计数一致 | FAIL（非正式） |
| Coverage Evidence Integrity | sealed manifest、无 identity drift、REQUIRED 报告摘要匹配、mapping 合同一致 | FAIL（不可用） |
| Formal Baseline Eligibility | 以上三门同时 PASS，且无正式资格问题 | FAIL（不得生成/接受正式基线） |

配套约束：`vitest-results.json` 成为正式资格的必需证据；局部/过滤/分片等一律分类为 `partial` 或 `unsupported`，明确为诊断证据；完整分批运行合同未实现前，分批运行限定为非正式；`collect --write-baseline` 与 `baseline build/accept` 要求 `formal === true`（否则 `not-formal-run`）；`check`/`diff` 的 formal 判定改用正式资格；`merge` 记录输入资格并永久标注 `formalBaselineEligibility: NOT_ELIGIBLE`。判定不依赖 83 个测试文件或 759 个用例的硬编码数量，而依据"无选择器的完整计划 + 真实结果文件 + 自洽计数"的可维护合同。

### 21.3 回归结果

- `tests/engineering`：**170 passed**（新增正式资格 10 项 + scope 回归 3 项 + merge 资格 2 项）。
- 修复后真实 CLI：局部运行 `test plan: partial`、gate PASS、completeness FAIL、eligibility FAIL、`formal: false`；`collect --write-baseline` 退出 2 并报 `not-formal-run`；既有候选基线未被改动。
- 结果文件五种反向状态（缺失、损坏、计数不一致、摘要不匹配、退出码 0 但无结果）全部拒绝正式资格；正常诊断采集保持可用。

### 21.4 剩余限制

完整分批（多 shard/project）正式合同未实现，分批结果明确为非正式证据；本机测试执行门禁仍受环境阻塞（2 项 `/bin/ps` 拒绝），故本机 Coverage 仍为 diagnostic-only，正式基线仍待外部非嵌套宿主产生。


## 22. FC-Final — 最终独立验证、正式候选集成与证据归档（2026-12-03）

### 22.1 最终验证结论

- 验证源码候选：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`；独立 clean checkout；七项内容指纹与 Prompt §1.2 一致。
- 正式 sealed run：`caa03602-b465-453f-a352-ac8f347dba6a`；`dirty=false`；四道门全 **PASS**。
- External Validation = **PASS WITH LIMITATIONS**；Independent Checkout / Non-nested Host = **VERIFIED**；Separate Physical Machine = **NOT USED**；Maintainer Environment Waiver = **APPROVED**。
- 完整报告与证据索引：[m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md)、[证据索引](./m8-a-final-independent-validation-evidence-index.md)。

### 22.2 四门与最终计数

| 门 | 结果 |
| --- | --- |
| Test Execution Gate | PASS——83 文件 / 775 用例：774 passed、0 failed、1 skipped |
| Test Suite Completeness | PASS——`full-suite`、无转发选择器、`vitest-results.json` 一致 |
| Coverage Evidence Integrity | PASS——sealed、`usable=true`、四份报告摘要匹配 |
| Formal Baseline Eligibility | PASS——`formal=true` |

| Scope | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| Product（92 文件） | 6,993 / 9,170 | 5,265 / 7,660 | 1,308 / 1,702 | 6,264 / 7,643 |
| Engineering（54 文件） | 4,173 / 8,744 | 3,196 / 6,761 | 558 / 1,144 | 3,733 / 7,480 |

Product 与历史完全一致；Engineering 变化来自 `diff-coverage.mjs` 修复、CLI 回归测试与运行分支差异。

### 22.3 正式候选与历史差异

- `scripts/coverage/baseline.candidate.json`：formal candidate，`diagnosticOnly=false`，runId `caa03602…`，1,307,754 B，SHA-256 `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37`；`coverage:check` = **PASS-CANDIDATE（exit 0）**。
- 历史诊断候选（run `3c5ff8ea…`，SHA-256 `e1e1b52e…`，1,307,672 B）保留在 Git 历史（`39ffe03…` 及此前）。
- 新旧基线对比为 **132 lost / 134 gained**；Product 无变化。源码不变文件的 43 个 lost objects 已逐项核查：`run-manifest.mjs` 1 个 `CI` 分支、`e2e/browser.mjs` 42 个失败/清理诊断与进程身份分支；均属运行上下文差异，关键拒绝路径/资源所有权/Lease/Sandbox/异常恢复仍有独立单元 Oracle（S01–S33、T01–T15），未发现关键安全合同失去验证。缺口纳入 M8-E E-01。
- **不把 PASS-CANDIDATE 解释为历史零退化。**

### 22.4 Bootstrap Exception 与 Changed-code

- 正式 Changed-code 判定：**UNCOVERED / exit 1**；statements 2,636 / 3,726、branches 1,783 / 2,961、functions 327 / 402、lines 2,335 / 3,128。
- 正式快照 `scripts/coverage/bootstrap-exception-gaps.json`：62,020 B，SHA-256 `ec008496…`，来源 run `caa03602…`；旧诊断快照（61,792 B、SHA-256 `e71d3f31…`、blob `0538cd27…`）保留在 Git 历史。
- 例外范围仅限 M8-A Foundation Closure，不延续至 M8-B～G，不降低 M8-E 四项 100% 目标；不把 UNCOVERED 改写为 PASS。

### 22.5 V-10 限制与新增 Finding

- 5 类视觉参考均已取得真实截图；**Visual Reference Acceptance = ACCEPTED AS FOUNDATION（MD-03）**；**Final UI Acceptance = DEFERRED TO M8-B**。该决定不代表逐张截图已被批准，也不代表任何 UI 功能失败已被接受。
- 新增 **M8A-V10-F1 — Pause-to-Resume Trusted Click Failure**：连续两次复现；Resume `disabled=false`；事件坐标 `inControls=false`；Root Cause / Product Defect / Harness Defect 均未确立；纳入 M8-B2 前置调查与回归验收。
- 保留原生无插件 Plugins 页面未离开 composer（两次尝试）与 Team Board 子智能体脚本队列耗尽（`scripted: no remaining steps`）的限制；不作为产品缺陷声明。

### 22.6 最终状态

| 项 | 状态 |
| --- | --- |
| External Validation | **PASS WITH LIMITATIONS** |
| Independent Environment Waiver | **APPROVED**（同一物理宿主，非第二台机器） |
| Formal Baseline Eligibility | **PASS** |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED** |
| Coverage Accepted Baseline | **ACCEPTED（2026-12-03，MD-01）** |
| Coverage Bootstrap Exception | **M8-A ONLY** |
| Changed-code Gate | **UNCOVERED / exit 1** |
| M8A-V10-F1 | **OPEN / TRACKED**（M8-B2 前置） |
| SP-01 Final Menu Architecture | **SUPERSEDED BY MD-02**（Composer Selective Native Fork；目标 APPROVED，可行性 PENDING PREFLIGHT） |
| Visual Reference Acceptance | **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B** |
| M8-A Implementation Review | **ACCEPTED** |
| M8-A Maintainer Acceptance | **ACCEPTED WITH RECORDED LIMITATIONS** |
| M8-A Plan | **ARCHIVED** |
| M8-B1 Preflight Readiness | **READY FOR AUTHORIZATION** |
| M8-B Authorization / Implementation | **NOT AUTHORIZED / NOT STARTED** |
| G8 / Release Readiness / Project Version | **NOT RUN / NOT READY / v0.0.0** |
