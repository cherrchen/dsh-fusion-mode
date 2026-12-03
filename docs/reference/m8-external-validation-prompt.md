# M8-A Foundation Closure 外部专项验证 Prompt

**执行状态：COMPLETED（2026-12-03，PASS WITH LIMITATIONS）。本文是已完成执行的历史验证程序，不属于当前待办任务；保留为固定候选的复验合同。**

- 验证源码候选：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`。
- 最终正式 run：`caa03602-b465-453f-a352-ac8f347dba6a`；四门 PASS；正式候选基线已提交。
- 最终报告：[m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md)；证据附件：[m8-a-final-independent-validation-evidence-index.md](./m8-a-final-independent-validation-evidence-index.md)；综合入口：[m8-a-final-report.md](./m8-a-final-report.md)。

本 Prompt 原用于在另一台机器上独立复验；2026-12-03 的最终验证已在**独立 clean checkout** 中完成（同一物理宿主，维护者 Environment Waiver = APPROVED；Separate Physical Machine = NOT USED），本 Prompt 保留为固定候选的复验合同。它不要求访问任何 gitignored 目录，也不依赖主 Agent 机器上的临时文件。

- 已完成：FC-01～09、最终独立验证 V-01～V-12、SP-01 隔离 PoC、H07 专项调查、正式 sealed run `caa03602…`、正式候选基线与证据归档。
- 历史缺口（非嵌套完整测试、正式 run、formal candidate、verify:all、V-10 截图）已由最终验证覆盖；复验时仍须独立产生证据，不得直接继承本次结论。
- 权威结果见 [Foundation Closure 报告](./m8-a-foundation-closure-report.md)、[最终独立验证报告](./m8-a-final-independent-validation-report.md) 与 [Finding Ledger](./m8-a-foundation-closure-finding-ledger.md)。

## 1. 固定候选合同（必须先检查，不通过则停止）

### 1.1 已提交候选（正式形态）

```bash
export CANDIDATE_SHA=21d0272fd6a2beeba0c150e9f38083a86e1f9590   # 已验证源码候选；不得用 origin/main 或后续证据归档提交代替
test -n "$CANDIDATE_SHA" || { echo "CANDIDATE_SHA is required"; exit 1; }
test "$(printf '%s' "$CANDIDATE_SHA" | wc -c)" -eq 40 || { echo "CANDIDATE_SHA must be a full 40-hex commit"; exit 1; }
test "$(git rev-parse HEAD)" = "$CANDIDATE_SHA" || { echo "candidate mismatch: $(git rev-parse HEAD) != $CANDIDATE_SHA"; exit 1; }
test -z "$(git status --porcelain)" || { echo "worktree is not clean; external validation requires the committed candidate"; exit 1; }
```

### 1.2 固定候选的内容身份（与 §1.1 配合使用）

§1.1 的固定候选是**已验证源码候选** `21d0272…`。后续仅含文档、候选基线、Bootstrap 快照与证据索引的提交不得被当作新的测量对象；它只改变仓库证据材料，不改变七项内容指纹，也不得在文档中制造 Commit SHA 自引用。必须在 §1.1 校验通过的干净工作树上执行：

```bash
node scripts/coverage/run-manifest.mjs --print-identity
```

必须把该命令输出的七个内容指纹与下表逐字比较；文档、报告、计划的修改不影响这些指纹，只有**阶段范围内源码/测试/配置**的变化才会改变它们。若不一致，说明候选不是本轮被验证的内容，停止并报告。

| 字段 | 期望值 |
| --- | --- |
| product source | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| engineering source | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| coverage source | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件） |
| test harness | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| scope manifest | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| coverage configuration | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| lockfile | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |

### 1.3 参考 Artifact

```text
SHA-256: 9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e
Size:    476306 B
Members: 114
```

候选身份对应的同步信息：M8-A 原始基线 `4c6e9ea…`、Review Checkpoint `d0ccc47…`；Project Version `v0.0.0`；SQLite Schema v12；Projection Wire v2；Handoff Contract v1；DSH 精确 `0.2.2-rc.5`。

## 2. 必须材料（全部来自候选仓库，无需 gitignored 文件）

| 材料 | 位置 / 说明 |
| --- | --- |
| 候选仓库 clone | 上述 CANDIDATE_SHA 的完整 clone |
| Node / pnpm | Node `v24.18.0`（仓库 floor `>=24.9.0`）、pnpm `11.25.0` |
| 依赖安装 | `pnpm install --frozen-lockfile`；lockfile 已包含 vitest `4.1.12` 与 `@vitest/coverage-v8` `4.1.12` |
| DSH | 安装树精确 `0.2.2-rc.5`（`pnpm compat:check` 会校验） |
| Chrome | 系统 Chrome（Chromium 实验与 SP-01 PoC；建议 158.x，其它版本须记录） |
| 脚本化 Provider | `tests/fixtures/scripted-llm`（**零真实付费请求**） |
| git / python3 | 标准工具；无需网络访问模型 Provider |
| 可重建实验程序 | `scripts/coverage/experiments/`、`scripts/poc/sp01/`（均随候选提交） |
| 历史原始证据 | gitignored `evidence/` **不是必需**；它们只是历史材料。`evidence/m8-a/coverage/control/CONTROL.md` 与 `evidence/m8-a/native-ui/chromium-coverage-poc.mjs` 已分别由 `scripts/coverage/experiments/denominator-control.mjs` 与 `scripts/coverage/experiments/chromium-coverage.mjs` 取代/重建 |

**禁止**：发送真实付费模型请求；修改生产合同；缩小统计范围；新增未批准 Coverage Ignore；`killall Chrome` 或按名称批量清理；commit/push/tag/Release/publish。

## 3. 验证项

### V-01 候选与环境核实

```bash
git rev-parse HEAD && git status --porcelain
node --version && pnpm --version
pnpm install --frozen-lockfile
pnpm compat:check          # 期望 exit 0
pnpm docs:check            # 期望 0 errors / 0 warnings
node scripts/coverage/run-manifest.mjs --print-identity   # 与 §1.2 指纹表逐字比较
```

### V-02 完整测试门禁（非嵌套宿主）

```bash
pnpm build
pnpm test
```

clean checkout 没有 `packages/bundle/lib/` 构建产物；必须先 `pnpm build` 再 `pnpm test`。期望：**83 文件 / 775 用例：774 passed、0 failed、1 skipped**。若仍有失败，记录失败用例与 report，不得宣称通过。

### V-03 正式 sealed Coverage Run

```bash
node scripts/coverage/run.mjs
```

期望：**coverage evidence identity: SEALED**、**test execution gate: PASS**、83 文件 / 775 用例（774 passed、0 failed、1 skipped）。记录 runId、七个身份指纹与四个报告文件摘要。

### V-04 正式候选基线 + 覆盖门禁

```bash
node scripts/coverage/collect.mjs --write-baseline
node scripts/coverage/baseline.mjs diff
pnpm coverage:check
```

期望：候选写入 `scripts/coverage/baseline.candidate.json`（formal，`diagnosticOnly: false`）；`coverage:check` = **PASS-CANDIDATE（exit 0）**，严格配对、0 回归。2026-12-03 最终验证已提交正式候选（SHA-256 `792d120b…`）；复验可重新生成，但 Accepted Baseline 仍只能由维护者 `accept`。

记录真实计数并与期望比较：

| Scope | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| Product（92 文件） | 6,993 / 9,170 | 5,265 / 7,660 | 1,308 / 1,702 | 6,264 / 7,643 |
| Engineering（54 文件） | 4,173 / 8,744 | 3,196 / 6,761 | 558 / 1,144 | 3,733 / 7,480 |

上表是 2026-12-03 最终正式 run 的计数。Product 必须完全一致（生产源码未变）；Engineering 允许因平台条件/运行分支产生差异，必须记录差异与原因。**不得**自行执行 `baseline.mjs accept`——接受基线是维护者动作。

### V-05 Changed-code Coverage

```bash
pnpm coverage:diff --base d0ccc4750a27a80aa724f6faaf31edbfb566ccfc
```

期望：默认（formal run）返回 **CLEAN / UNCOVERED / UNVERIFIED** 之一（不再因门禁返回 INVALID）；记录四类对象计数与未覆盖清单。2026-12-03 最终正式判定为 **UNCOVERED / exit 1**：statements 2,636/3,726、branches 1,783/2,961、functions 327/402、lines 2,335/3,128；新快照 SHA-256 `ec008496…`。这是 M8-A-only 一次性 Bootstrap Exception 的清单，不是 Changed-code Gate PASS。

### V-06 分母完整性对照（可重建程序）

```bash
node scripts/coverage/experiments/denominator-control.mjs
```

期望 **PASS**：未加载的生产文件在分母中 0% → 被导入后按真实执行计数（分支仍有未覆盖）→ 后续运行回到 0%（不累积）。程序会清理临时文件；若失败，检查是否留下 `packages/contracts/src/__coverage_denominator_control__.ts` 或临时测试并手动清理，记录残留在报告中。

### V-07 Node 子进程代表性采集

```bash
pnpm coverage:exp:node
```

期望 **PASS / exit 0**：独立 Node 子进程（`NODE_V8_COVERAGE`）→ 源码位置 → Istanbul；正/负运行区分已执行/未执行；互补运行经 `merge.mjs` 合并完整；重复导入幂等；不兼容采集器被拒；19/19 checks；CleanupOutcome `VERIFIED_CLEAN`。记录 `evidence/` 下生成的实验 JSON 路径（外部机器本地生成）。

### V-08 Chromium 代表性采集与 Source Map 回映

```bash
pnpm coverage:exp:chromium
```

期望 **PASS / exit 0**：真实系统 Chrome headless；CDP `Profiler.enable/startPreciseCoverage/execute/takePreciseCoverage/stopPreciseCoverage/disable`；普通 JS 已执行/未执行区分；TypeScript 样例经 Source Map 回映到源码行；Bundle 仅作为 generated-bundle 证据；15/15 checks；`VERIFIED_CLEAN`。记录 Chrome 版本。

### V-09 SP-01 隔离 PoC（真实 Host + Chromium）

```bash
node scripts/poc/sp01/run.mjs
```

期望 **exit 0，75/75 checks**、CleanupOutcome `VERIFIED_CLEAN`、三阶段 `capturedRequests = 0`；真实 DSH Web Host + 真实 Chromium + 隔离 `DSH_HOME`/Profile + 脚本化 Provider。该程序会安装 M8-A 参考 Fusion tarball 与 PoC bundle 到隔离 home；不得安装到正式 profile。**注意**：它验证的是"布局技术可运行"，不验证维护者是否接受最终菜单架构（Final Menu Architecture = PENDING MAINTAINER APPROVAL）；Configuration Authority 的负向发现（双写者）是预期观察结果，不是 pass/fail 条件。

### V-10 缺失的原生 / Fusion 截图（外部专属）

按[原生视觉基线](./m8-native-ui-visual-baseline.md)同一口径（DSH `0.2.2-rc.5`、同 Theme/Locale/Viewport、真实 Host + 真实 Chromium、隔离 Profile、脚本化 Provider）补采：

1. 原生 Agent Team / Team Board（NUI-08 剩余部分）；
2. 原生 Plugin Settings（NUI-10）；
3. Fusion 暂停 / Recovery；
4. Fusion Sidekick 历史；
5. 插件设置页（Fusion 配置页）。

每张截图记录 Artifact Identity、DSH Version、Scenario、Theme、Locale、Viewport、Path、对应 UI Requirement；写入 manifest 后报告新增条数。**不得**用自制模拟界面冒充原生参考。

### V-11 正式 Artifact 复现

```bash
pnpm build
rm -rf /tmp/dsh-artifact && mkdir -p /tmp/dsh-artifact
(cd packages/bundle && pnpm pack --pack-destination /tmp/dsh-artifact)
shasum -a 256 /tmp/dsh-artifact/*.tgz
stat -f '%z' /tmp/dsh-artifact/*.tgz        # Linux 用 stat -c '%s'
tar -tzf /tmp/dsh-artifact/*.tgz | wc -l
```

期望与 §1.3 完全一致（SHA-256 / 476,306 B / 114 members）。若不一致，调查并报告差异来源（打包确定性、环境差异、生产内容变化），**不得**直接更新参考摘要。

### V-12 完整门禁与资源清理

```bash
CI=true pnpm verify:all
```

期望 exit 0（非嵌套宿主）。记录 Owned Chrome、Owned Host、Owned Proxy、CDP Endpoint、Process Instance、Profile、Lease、Cleanup Outcome；无法证明归属时不得发信号。主 Agent 已单跑并记录：compat 0、lint 0/0、typecheck 4/4、build 0、pack:check 0、smoke:compose 32/32、types:packed 通过、smoke:packed 通过、docs:check 0/0、git diff --check clean；仅 `pnpm test` 因 2 个环境阻塞失败。`verify:all` 本轮**未**整体执行。

## 4. 事项分类（避免把后续义务塞进本轮）

| 事项 | 最迟完成节点 | 本轮归属 |
| --- | --- | --- |
| 非嵌套完整测试门禁、正式 sealed run、formal 候选基线、`verify:all` | M8-B 前 | **本轮外部验证（V-02～V-05、V-12）** |
| Node 子进程 / Chromium 代表性采集 | Foundation Closure | **已由主 Agent 完成；外部可重跑（V-07/V-08）** |
| SP-01 集成 PoC | M8-B1 前 | **已由主 Agent 完成；外部可重跑（V-09）；最终架构待维护者** |
| 缺失的原生视觉参考 | 对应 M8-B 工作包前 | **外部专属（V-10）** |
| Coverage Accepted Baseline | M8-B 前 | **维护者审批（不是外部 Agent 动作）** |
| Coverage Merge / Diff Coverage 能力 | M8-B 前 | **已完成（V-05 外部复验）** |
| EXPLAIN QUERY PLAN | M8-C 开始时 | M8-C |
| Windows / WSL / SSH | M8-D | M8-D |
| Mutation Testing / 四项 100% | M8-E | M8-E |
| 唯一 Artifact / 供应链 | M8-F | M8-F |
| 真实模型与阈值校准 | M9（独立授权） | M9 |

## 5. 执行纪律

- 精确 DSH `0.2.2-rc.5`；不得用上游 main 冒充能力基线。
- 真实 Host、真实 Chromium、隔离 `DSH_HOME`/Profile；复用 Managed Browser / RunContext / Lease（`scripts/e2e/browser.mjs`）。
- 大型浏览器场景串行运行；不盲目并行 build / coverage / benchmark / 真实浏览器；内存紧张时分批并用可信 Merge 重组。
- Coverage Gate 与 Test Execution Gate **分别报告**；`coverage:check` 的 PASS 不表示测试通过。
- 不修改生产合同；不缩小统计范围；不新增未批准 Ignore；不为凑数弱化测试。
- 完成时停止；不 commit / push / tag / Release / publish。

## 6. 报告模板

```text
1. 候选身份
   - CANDIDATE_SHA / CANDIDATE_IDENTITY：
   - 实际 HEAD / 工作树状态：
   - 七个内容指纹与 §1.2 的一致性：
   - Artifact（若复现）：
2. 环境
   - OS / 架构 / Node / pnpm / vitest / @vitest/coverage-v8 / DSH / Chrome：
   - 是否非嵌套宿主：
3. 命令与 Exit Code（逐条）
4. V-01～V-12 逐项结果
   - 每项：PASS / PASS WITH LIMITATIONS / FAILED / BLOCKED / NOT RUN
   - 证据路径（本机生成的 JSON / 截图 / 日志）
   - 与主 Agent 期望值的差异及原因
5. Coverage 真实计数（covered / total，四项 × 两域）
6. 候选基线身份与 Coverage 门禁 / 测试门禁的独立结论
7. Changed-code Coverage 结果（四类对象）
8. 新增截图清单
9. Artifact 复现结果（SHA-256 / 大小 / 成员数）
10. Cleanup Outcome（每个 Owned 资源；VERIFIED_CLEAN / RESIDUAL / UNVERIFIABLE / CLEANUP_ERROR）
11. Remaining Blockers 与剩余义务（区分 M8-B 前 / M8-C / M8-D / M8-E / M8-F / M9）
12. 结论：外部验证是否支持 Foundation Closure 复审；明确列出仍需维护者决定的事项（Accepted Baseline、SP-01 Final Menu Architecture）
```

## 7. 退出判据

外部验证只有在以下条件全部满足时才能支持 Foundation Closure 复审通过：

1. 候选身份与 §1 合同一致（完整 SHA 或工作树占位 + 七指纹）。
2. V-02、V-03、V-04、V-12 在非嵌套宿主全部通过（无环境阻塞失败）。
3. V-06～V-09 可重跑实验全部 PASS 且资源 `VERIFIED_CLEAN`（或对阻塞给出具体、可复核的证据）。
4. V-11 Artifact 复现一致，或差异来源被证明与生产内容无关。
5. V-10 截图被维护者接受为对应 M8-B 工作包的视觉参考。
6. Coverage Accepted Baseline 与 SP-01 Final Menu Architecture 仍作为**维护者决策**单独记录，不得由外部 Agent 代替决定。

## 8. 正式基线资格（R01-F1 补丁后必须满足）

外部验证必须把以下四道门分开记录，任一 FAIL 都不得宣称正式基线：

1. **Test Execution Gate**：真实完整运行 exit 0、failed 0、`success: true` 才为 PASS；覆盖率高低不参与该门禁，覆盖失败也不能把失败的测试运行变为 PASS。
2. **Test Suite Completeness**：运行命令不得带测试文件、`-t`、`--shard`、`--project`、`--exclude`、`--config` 等选择器；`coverage/vitest-results.json` 必须存在。
3. **Coverage Evidence Integrity**：`node scripts/coverage/run-manifest.mjs --verify` 必须 `usable: true`。
4. **Formal Baseline Eligibility**：同一命令必须 `formal: true`；否则只能作为诊断证据，且不得执行 `collect --write-baseline`。

`collect --write-baseline` 现在要求 `formal === true`，否则报 `not-formal-run`；`baseline.mjs accept` 只接受 `formalBaselineEligibility: PASS` 的候选。完整分批/分片运行在本轮仍属非正式证据，不得作为正式基线来源。外部验证报告必须逐项写出四道门的结果与证据命令输出。
