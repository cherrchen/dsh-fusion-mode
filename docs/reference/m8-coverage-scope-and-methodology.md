# M8 覆盖率范围与统计方法（Coverage Scope and Methodology）

本文件是 M8 覆盖率统计的**方法与范围权威**。数值基线见[覆盖率基线](./m8-coverage-baseline.md)，机器可读范围见 `scripts/coverage/scope.manifest.json`，机器可读基线见 `scripts/coverage/baseline.json`。

## 1. 为什么需要这份合同

M8 的验收目标是在 M8-E 结束时达到四项 100%（Statement / Branch / Function / Line）。百分比本身可以被无意义地抬高：缩小分母、排除难测文件、把未加载的生产文件从统计范围移出、或在测试模式关闭安全检查。因此本文件先把「分母是什么」「什么算被测量」「什么合并是合法的」固定下来，再谈数值。

四个前提：

1. **分母完整**：没有被任何测试导入的生产文件必须仍出现在分母里（0% 而不是不存在）。
2. **双域独立**：Product 与 Engineering 分开统计，不合并、不平均。
3. **身份可证**：任何覆盖率报告都必须绑定产生它的确切源码身份。
4. **合并可审计**：只合并能证明属于同一源码身份、同一映射结构的报告。

## 2. 统计域

### 2.1 Product Coverage

纳入 `packages/{contracts,host,client,bundle}/src` 下全部手写可执行 TypeScript / TSX。

- 当前范围：**92 个文件**。
- 不排除任何业务模块，包括没有被任何测试导入的文件。
- 唯一排除项：`*.d.ts` 纯声明（当前范围内实际为 0 个文件）。

### 2.2 Engineering Coverage

纳入 `scripts/` 中承担独立工程职责的手写可执行逻辑。**初始审计为 42 个文件；Foundation Closure 后为 54 个文件**（新增 Coverage 工具与真实测试执行辅助，逐项解释见[覆盖率基线 §11.4](./m8-coverage-baseline.md#114-与历史测量的迁移说明)）。下表保留 42 文件的初始范围作为历史记录，当前范围以 `scripts/coverage/scope.manifest.json` 为准：

| 类别 | 文件 |
| --- | --- |
| 构建与装配 | `assemble-declarations.mjs`、`build-bundle.mjs`、`clean-*.mjs`、`sync-bundle-metadata.mjs` |
| 打包与发布检查 | `check-pack.mjs`、`check-packed-types.mjs`、`smoke-compose.mjs`、`smoke-packed.mjs`、`bump-version.mjs`、`release-notes.mjs` |
| 兼容性与升级 | `check-dsh-compat.mjs`、`upgrade-dsh.mjs`、`list-dsh-releases.mjs`、`lib/cordis-pin.mjs`、`lib/dsh-runtime.mjs` |
| 文档门禁 | `check-docs.mjs`、`lib/check.mjs` |
| 工程库 | `lib/npm-cli.mjs`、`lib/smoke-cleanup.mjs`、`install-lefthook.mjs` |
| E2E 资源治理与进程控制 | `e2e/browser.mjs`、`e2e/cdp.mjs`、`e2e/reap-browsers.mjs`、`e2e/packed.mjs`、`e2e/session-log.mjs`、`e2e/m4-host-driver.mjs`、`e2e/m5-host-driver.mjs` |
| 跨进程与单写者锁 | `m2/cross-process.mjs`、`m2/phase.ts`、`m3/lock-process.mjs`、`m3/lock-phase.ts` |
| 崩溃/恢复子进程主体 | `e2e/m6-crash-child.mjs`、`e2e/m7-recovery-child.mjs` |
| 视觉基线采集 | `e2e/a03-visual-baseline.mjs`、`e2e/drive-a03.mjs` |
| 覆盖率工具自身 | `coverage/scope.mjs`、`collect.mjs`、`check.mjs`、`merge.mjs`、`vitest-coverage-options.mjs` |

### 2.3 明确排除（附理由）

排除列表逐条登记在 `scripts/coverage/scope.manifest.json` 的 `excludes` 字段，每条都带 `reason`。当前排除 **28 个文件**，全部属于「场景驱动脚本 / 浏览器驱动脚本 / 场景断言辅助 / 场景专用探针」：它们的行为就是它们所执行的断言，本身不承担可复用的工程职责。

被排除的**不是**工程库：`scripts/e2e/browser.mjs`（Managed Browser、RunContext、Lease、进程实例身份、清理判定）、`cdp.mjs`、`packed.mjs`、`reap-browsers.mjs` 全部保留在 Engineering 域内。历史安全与资源缺陷正是发生在这部分，因此不允许整体排除 `scripts/e2e/`。

### 2.4 语言边界

| 文件 | 语言 | 处理 |
| --- | --- | --- |
| `scripts/e2e/darwin-process-argv.py` | Python | 保留在工程质量范围内，但 V8 无法采集。需要独立语言工具与独立统计合同（见 §7）。 |
| `scripts/m4/gates.sh`、`regressions.sh` | Shell | 顺序命令清单，调用已插桩的 Node 脚本，不含独立分支逻辑。 |

不同语言的百分比**不得混合平均**。

## 3. 采集机制

| 项 | 值 |
| --- | --- |
| 测试运行器 | vitest 4.1.12 |
| Coverage Provider | `@vitest/coverage-v8` 4.1.12（与 vitest 精确同版本） |
| Provider | v8 |
| Source Map | 启用（Vite 转换 TS/TSX 后回映到源码） |
| 报告 | `text`、`json`、`json-summary`、`html`、`lcov` |
| 报告目录 | `coverage/`（gitignored） |
| 计入未加载文件 | 是（`include` 覆盖全部范围文件，加载与否不影响分母） |

覆盖率开关默认关闭：普通 `pnpm test` 不带 `--coverage`，只有 `pnpm test:coverage` 采集。

### 3.1 分母完整性正负对照（已执行）

见 `evidence/m8-a/coverage/control/CONTROL.md`。实验在 `packages/contracts/src/` 放置一个临时生产文件 `__coverage-control-unloaded.ts`：

| 步骤 | 结果 |
| --- | --- |
| 正对照：无任何测试导入该文件 | 报告中出现 4 statements / 2 branches / 1 function / 3 lines，**全部 0%** |
| 负对照：一个测试导入并执行该文件 | 变为 3/4 statements、1/2 branches、1/1 functions、2/3 lines（未走到的 `return -1` 分支仍未覆盖） |
| 配对对照：随后的运行不再导入该文件 | 回到 0%——覆盖率按单次运行计量，不累积 |

结论：Provider 会把从未被加载的目标源码计入分母；被加载后按真实执行计数。

## 4. 报告身份

每次采集写出 `coverage/report-identity.json`：

```json
{
  "sourceFingerprint": "<全部范围内文件的 路径+内容 SHA-256>",
  "scopeManifestFingerprint": "<scope.manifest.json 字节 SHA-256>",
  "provider": "v8",
  "providerVersion": "4.1.12",
  "transformation": "vite-ts-instrument",
  "platform": "darwin-arm64",
  "node": "v24.18.0",
  "harness": "vitest",
  "fileCount": 132
}
```

源码指纹覆盖**范围内每个文件的路径与字节内容**，因此源码一改身份即变；范围清单指纹覆盖清单字节，因此清单变化也会被发现。

> 证据身份治理（2026-12-03）：M8-A 的 `report-identity.json` 由 Collection 阶段按当时工作树写出，且没有 run manifest / report digest，旧报告可能被赋予新源码身份（M8A-R01）。**本节记录的是 M8-A 初始机制，不是当前合同**；FC-01 已实现并验证 run 生命周期（start → execute → verify → seal → collect/check/merge/diff 只消费已验证 manifest），最终合同见 §14.1。M8-A 中 `8ccb8ede…` 与 `5f012b84…` 两个源码指纹的对账见[证据索引 §8](./m8-evidence-index.md)。

## 5. 合并合同

实现：`scripts/coverage/merge.mjs`；测试：`tests/engineering/coverage-tooling.spec.ts`。

> 当前状态（2026-12-03）：本节记录 M8-A 已交付的**初始**合并合同。FC-03 已重写并验证 merge 消费者合同（输入必须绑定目标源码身份、transformation/mapping 合同校验、路径归一化、层信息保留、staging 原子发布等），最终合同见 §14.3；本节保留为历史初始合同。

### 5.1 强制身份字段

下列字段必须完全一致，否则拒绝合并：

`sourceFingerprint`、`scopeManifestFingerprint`、`provider`、`providerVersion`、`transformation`。

### 5.2 可变但必须记录

`platform`、`node`、`harness`、`producedBy`。跨平台合并默认**拒绝**，只有显式 `--allow-platform-merge` 才允许，且合并结果记录全部参与平台。

### 5.3 计数合并规则

- 只合并**命中计数**，从不合并或平均百分比；合并后由报告层重新计算百分比。
- Statement / Function 计数按标量相加；Branch 计数按位置逐项相加。
- 合并不要求两次运行观察到同一组文件（互补运行本来就覆盖不同文件）。
- 两文件覆盖率条目只有在 `statementMap` / `branchMap` / `fnMap` 全部一致时才可相加；任一不一致即报 `mapping-mismatch` 并拒绝。

### 5.4 去重

完全相同的报告（内容 SHA-256 相同）只计一次，并记录 `duplicate-report` 警告。身份校验在去重之前执行，因此「内容相同但身份不同」的报告仍会被拒绝。

### 5.5 必需合并 Oracle（已实现并通过）

| # | Oracle | 结果 |
| --- | --- | --- |
| 1 | A 覆盖某分支、B 覆盖互补分支，合并后为完整覆盖 | PASS |
| 2 | 同一报告重复导入不改变结论 | PASS |
| 3 | 源码修改后旧报告被拒（指纹不一致） | PASS |
| 4 | 未加载生产文件仍计入分母 | PASS（正负对照） |
| 5 | 不同路径但同一可信源码身份可正确归一 | PASS（`normalizeReport`） |
| 6 | 不同映射结构不被静默接受 | PASS（`mapping-mismatch`） |
| 7 | 缺失必需报告不能得到 PASS | PASS（`baseline-missing`、`file-not-measured`） |
| 8 | 跨平台合并默认拒绝 | PASS |

## 6. 多层采集可行性

| 层 | 机制 | 当前状态 | 结论 |
| --- | --- | --- | --- |
| E1 Unit / SQLite / DOM | vitest v8 内置采集 | **已启用** | 主采集通道 |
| E2 Native Testkit | 同上（测试进程内） | **已启用** | 与 E1 同一份报告 |
| E2P 独立 Node 进程 | `NODE_V8_COVERAGE` | **初始审计：未接入** → FC-03 已完成真实 Node 子进程代表性采集与合并（19/19） | 仍须按 §14.3 的最终合并合同证明 |
| E3 Chromium | CDP `Profiler.startPreciseCoverage` | **初始审计：未接入** → FC-03 已完成真实 Chromium 代表性采集（15/15）与 Source Map 回映 | 最终合同见 §14.3 |
| Packed Artifact | 打包产物的 Source Map | 未验证 | 若无法可靠映射，只保留其 E3 业务验收价值，不并入最终统计 |

多层的目标不是「每层都 100%」，而是「每个分支至少在一层取得真实执行证据，并且所有报告能按 §5 合并」。

强制终止的子进程可能没有完整 coverage 输出；**缺少 coverage 文件不等于该进程内代码全部被覆盖**。

## 7. 非 JavaScript / TypeScript

`scripts/e2e/darwin-process-argv.py` 是真实工程逻辑（进程 argv 读取），不能因为 V8 无法采集就移出质量范围。

处置：

1. 保留在 Engineering 质量范围；
2. 使用 Python 侧工具（如 `coverage.py`）采集其自身指标；
3. 明确其指标语义（行/分支）与 V8 四项指标不可直接比较；
4. 在 M8-E 前由维护者确认最终统计合同（是否计入 Engineering 100%，或以等价测试验收替代）。

在维护者决定前，本文件**不把 Python 覆盖率并入任何 V8 百分比**。

## 8. 防作弊合同（Anti-gaming）

### 8.1 禁止行为

以下任一行为都会使覆盖率结论无效：

1. 滥用 `/* v8 ignore */`、`// istanbul ignore`、`// c8 ignore`；
2. 扩大 exclude 隐藏未覆盖代码，或把未测试代码移出统计域；
3. 把生产逻辑改名为 fixture；
4. 只 import 文件而不验证行为；
5. 用 mock 替换目标生产实现；
6. 删除必要的安全防御逻辑以消除未覆盖分支；
7. 用无意义断言刷覆盖率；
8. 把未运行平台的代码静默排除；
9. 四舍五入宣称 100%；
10. 合并来源不明或不同版本的报告；
11. 取消失败测试以获得覆盖率 PASS；
12. 在测试模式关闭正式安全检查。

### 8.2 机械检查

`pnpm coverage:check` 执行以下检查，任一失败即非 PASS：

| 检查 | 失败码 | 含义 |
| --- | --- | --- |
| 范围分类完整性 | `scope-problem` | 存在未分类的可执行文件，或声明了不存在的 include/exclude |
| 未测量文件 | `file-not-measured` | 范围内文件未出现在报告中（分母被悄悄缩小） |
| 未批准 Ignore | `unapproved-ignore` | 源码中出现未登记的 ignore 指令 |
| 覆盖退化 | `covered-regression` | 某文件某项的已覆盖计数下降 |
| 分母收缩 | `denominator-shrink` | 某文件某项的总数下降（代码被移走而非被覆盖） |
| 文件集合漂移 | `file-added` / `file-removed` | 范围文件集合变化而基线未刷新 |
| 基线缺失 | `baseline-missing` | 没有可比较的基线 |
| 源码身份不一致 | `identity-mismatch`（合并时） | 报告不属于当前源码 |

### 8.3 Ignore 豁免流程

任何 Coverage Ignore 都必须登记在 `scope.manifest.json` 的 `ignoreDirectivePolicy.approved`，并记录：精确文件与指令文本、原因、已尝试方案、替代验证、维护者决定。

**当前批准数量为 0。** 没有维护者批准不得新增。

## 9. 分阶段门槛

| 阶段 | 要求 |
| --- | --- |
| M8-A（本轮） | 建立采集、范围、基线、逐文件结果、缺口分类、防退化机制、闭合计划；存量不足不算失败 |
| M8-B～D | 新增可执行代码完整覆盖；修改代码尽量在所属阶段闭合；存量不得无理由下降 |
| M8-E | Product 四项 100%、Engineering 100%（按冻结的语言合同）；所有未覆盖项处置完毕 |
| M8-F | 新增发布工程逻辑完整覆盖，维持 M8-E 水平 |
| M8-G | 对最终候选重新采集或核实同一源码身份的联合证据，执行 G8-07 |

### 9.1 变更覆盖率（Diff Coverage）

全仓库百分比不变**不能**证明新代码已覆盖。M8-B～D 需要 diff 覆盖率：新增/修改的可执行行必须被本次改动的测试执行。**M8-B 开始前**必须具备最小可信实现（AR-04，不得整体推迟到 M8-E）；FC-05 已实现并验证 `scripts/coverage/diff-coverage.mjs` + `pnpm coverage:diff`，判定对象与退出码合同见 §13，最终合同见 §14.5。

### 9.2 CI 策略

本轮**不**在 `verify:all` 中启用 100% 硬阈值——存量缺口会让所有后续 CI 必然失败。启用的是：

- `pnpm test:coverage`：采集并生成报告；
- `pnpm coverage:check`：范围完整性 + 未测量 + 未批准 Ignore + 基线不退化。

M8-E 结束时把 `coverage:check` 切换为四项 100% 强制门禁。

## 10. 成本

| 指标 | 普通 `pnpm test` | `pnpm test:coverage` | 变化 |
| --- | ---: | ---: | ---: |
| Wall Time | 28.67 s | 30.39 s | +6.0% |
| User CPU | 70.71 s | 77.60 s | +9.7% |
| Peak RSS | 246.8 MB | 600.7 MB | +143% |
| 测试结果 | **78 files / 601 passed / 2 failed（环境阻塞）/ 1 skipped**（14:50:55 运行） | **79 files / 637 passed / 2 failed（环境阻塞）/ 1 skipped**（15:55:12 运行） | 不是同一测试集合：覆盖率运行多 `tests/engineering/coverage-tooling.spec.ts`（+1 文件 / +36 用例） |
| 报告体积 | N/A | 18 MB（`coverage-final.json` 3.76 MB、`lcov.info` 432 KB） | N/A |

测量条件：macOS Darwin arm64、Node v24.18.0、vitest 4.1.12、`pool: 'forks'` 默认并发。两次运行发生在同一天但**不是"同一工作树、连续两次运行"的同一测试集合**：普通运行早于覆盖率工具自测文件创建；对账见[证据索引 §8](./m8-evidence-index.md)。Peak RSS 对比仍成立（普通运行 246.8 MB、覆盖率运行 600.7 MB，均为 `getrusage` 实测）。

Peak RSS 从 247 MB 升到 601 MB 是插桩的固有成本。**不得**为了压低内存而在覆盖率运行中改变真实安全测试的执行语义；如需降内存，只能分批运行并用 §5 的合法合并重组。

> 证据身份治理（2026-12-03）：普通运行的 28.67 s / 246.8 MB 与 `vitest-plain.time.txt` 一致；覆盖率列的 30.39 s / 600.7 MB 与保存的 `vitest-coverage.time.txt`（30.81 s / 727,318,528 B，mtime 早于覆盖率日志）不一致，无法绑定到同一运行，状态 **UNCONFIRMED**（历史值保留）。见[证据索引 §8](./m8-evidence-index.md)。

## 11. 产物纪律

- 报告（HTML / JSON / LCOV）进入 gitignored `/coverage/`；
- 提交：`scripts/coverage/` 下的清单、基线、采集/检查/合并工具，以及本文件；
- 覆盖率插桩**不得**进入正式 Tarball；`@vitest/coverage-v8` 只能是 devDependency；
- 报告中不得出现真实用户数据、Token 或环境 Secret（当前报告只包含仓库相对路径与计数）。
## 12. Coverage 基础设施自查（AR-03 收尾记录）

本节记录 Review Checkpoint 前的有限收尾核查。原始输出：`evidence/m8-a/coverage/self-check.md`。

| # | 要求 | 实测结果 | 证据 |
| ---: | --- | --- | --- |
| 1 | 未加载的生产文件纳入分母 | **成立**（正负对照：未导入文件 0%，导入后 75%/50%/100%/66.66%，随后回到 0%） | `evidence/m8-a/coverage/control/CONTROL.md` |
| 2 | Product 与 Engineering 独立统计 | **成立**（两个 domain 分别汇总，从不合并或平均） | `scripts/coverage/scope.manifest.json`、`coverage/domain-summary.json` |
| 3 | 92 Product / 42 Engineering 文件范围可审计 | **成立**（`coverage:scope` 169 个候选文件全覆盖分类，0 problem） | 自查 §1 |
| 4 | 无未经批准的 Ignore | **成立**（`approved = 0`；`unapproved-ignore` 发现数 0） | 自查 §4、§5 |
| 5 | Coverage Check 不把测试失败伪装成整体 PASS | **成立**（门禁显式分离：`coverage:check` 只判定覆盖率完整性与不退化；测试执行是独立门禁。本轮实测出现过 vitest exit 1 而 `coverage:check` 仍 PASS 的情况，这正说明两者必须分别报告） | 自查 §4、`scripts/coverage/check.mjs` 输出 |
| 6 | 基线明确标记为包含两项环境阻塞的初始测量 | **成立**（`baseline.json.measurementContext` 记录 testFiles=79 / passed=637 / environmentBlocked=2 / skipped=1 与说明） | 自查 §6 |
| 7 | 不同源码 / 不同映射的报告被拒绝 | **成立**（`identity-mismatch`、`mapping-mismatch`、`out-of-scope-file`；36 项工具测试通过） | 自查 §7 |
| 8 | Coverage 产物不进入正式 Bundle | **成立**（packed Tarball 中 coverage/istanbul/lcov 匹配数 0） | 自查 §8 |
| 9 | Coverage devDependency 与实际 Vitest 版本一致 | **成立**（vitest 4.1.12 = @vitest/coverage-v8 4.1.12） | 自查 §2 |
| 10 | DSH 生产依赖不变 | **成立**（`compat:check` 四项一致；`packages/` 改动 0） | 自查 §3 |

**门禁口径（强制）**

```text
Coverage 数值门禁 = pnpm coverage:check        （范围完整性 / 未测量 / 未批准 Ignore / 基线不退化）
测试执行门禁     = pnpm test / npx vitest run  （进程退出状态）
```

两者**必须分别报告**，任一不得替代另一。`coverage:check` 的 PASS 不表示测试通过。

> 状态补记（2026-12-03）：§12 的各项核查是 M8-A 初始候选的收尾记录，不是 Foundation Closure 改造后的复验结果。FC-01/FC-02 正在替换 Run Identity 与基线生命周期，FC-04 正在把 Scope 审计扩展到全仓库可执行文件分类；在这些改造完成并重新验证前，不得引用本节作为当前门禁状态。

## 13. Diff / Changed-code Coverage 前置要求（AR-04）

**M8-B 正式开始前**必须具备最小可信的 Changed-code / Diff Coverage 检查，**不得**把该能力整体推迟到 M8-E。

最小可信定义：

| 项 | 要求 |
| --- | --- |
| 输入 | 当前候选的 `coverage/coverage-final.json` + `git diff` 的行区间 |
| 判定对象 | 本次改动**新增或修改**的可执行行（statement 起始行） |
| 判定 | 这些行在本次测试运行中被执行的计数 > 0；未执行则列出文件与行号 |
| 输出 | 机器可读结果 + 人可读清单；失败时非零退出 |
| 局限 | 只覆盖本次 diff；跨平台条件分支若无法在本机执行，必须显式标注为"未验证"而非默认通过 |
| 与全仓库门禁的关系 | 全仓库存量闭合、测试质量审计、四项 100% 强制门禁仍属 **M8-E** |

实现位置：`scripts/coverage/diff-coverage.mjs` + `pnpm coverage:diff`；配套测试为 `tests/engineering/coverage-diff.spec.ts`。该实现属 M8-B 的前置工程准备工作，不算 M8-B 的正式产品代码。上表是**最小可信定义**；最终实现对 Statement / Branch Location / Function / Line 四类对象独立判定，见 §14.5。

**实现状态（2026-12-03）**：FC-05 已实现并通过正负例验收；正式 run 对本轮自身 diff 的判定为 **UNCOVERED / exit 1**，缺口按一次性 [Coverage Bootstrap Exception](./m8-coverage-bootstrap-exception.md) 记录（仅限 M8-A，不等于 Changed-code Gate PASS）。`Coverage Accepted Baseline` 已由 MD-01 接受（run `caa03602…`）；M8-B 的新增代码不得引用该例外。

## 14. Foundation Closure 最终合同（2026-12-03）

本节是 M8-A Review Checkpoint 审查整改后的**当前方法权威**，替代 §4～§6 中仅靠 Collection 后置身份与逐文件计数的旧合同。历史章节保留不变；冲突时以本节为准。实现与验证证据见 [Foundation Closure 报告](./m8-a-foundation-closure-report.md)。

### 14.1 Run Identity 生命周期（替代 §4 的 report-identity 合同）

身份是**测量运行的属性**，不是 Collection 的属性。实现为 `scripts/coverage/run-manifest.mjs` 与 `scripts/coverage/run.mjs`：

~~~text
startRun（写入 status=started 的 manifest，记录开始身份）
  → 执行 provider（vitest --coverage，报告目录预清理后由 run.mjs 拥有）
  → sealRun（重新计算身份，与开始身份逐字段比较；记录报告摘要与执行结果）
  → status=sealed（身份未变）| invalidated（身份漂移 / 报告缺失）
  → collect / check / merge / diff 只消费通过 verifyRunManifest 的 manifest
~~~

Manifest 版本 1 记录：runId、命令与 argv、开始/结束时间、Git commit/branch/dirty/statusDigest、Product / Engineering / Coverage Source Fingerprint、Test Harness Fingerprint、Scope Manifest Fingerprint、Coverage Configuration Fingerprint、Lockfile Fingerprint、Transformation Contract、工具版本、平台/架构、报告文件 SHA-256 与字节数、执行退出码、测试计数、Test Execution Gate、采集层级与限制。

消费规则：

- 工作树可以脏，但身份绑定**范围内文件内容**；Git 只是 provenance。
- 缺失 / 不可读 / 版本不支持 / 未 sealed / invalidated / 报告摘要不一致 / 身份与当前目标不一致 → 拒绝（`collect` exit 3、`check` IDENTITY-FAIL、`merge`/diff 拒绝）。
- Coverage Gate 与 Test Execution Gate **始终分开**。失败测试的 Coverage 只可诊断：`check` 返回 `DIAGNOSTIC-ONLY`（exit 4），不得作为完整工程验证证据。
- 身份一旦被事后编辑破坏，旧报告立即失效——这一点由正向 Oracle 与五个反向 Oracle 覆盖（见报告 §3）。

### 14.2 覆盖对象模型（替代 §8 的计数防退化）

实现为 `scripts/coverage/coverage-objects.mjs`。Statement / Branch location / Function / Line 四类对象使用源码位置 key，不使用 Istanbul 数字 ID：

- Statement：`startLine:startCol:endLine:endCol`
- Branch location：`line:type:locationIndex:locStartLine:locStartCol`
- Function：`declStartLine:declStartCol:declEndLine:declEndCol`
- Line：Istanbul 行语义（statement 起始行）

同一身份：已覆盖对象不得无理由变为未覆盖。跨身份：`scripts/coverage/source-diff.mjs` 提供 Git hunk 证据，只比较可可靠映射的未修改对象；已删除对象记录删除事实；无法可靠映射的对象输出 `UNVERIFIED` 并阻止 PASS。不得假设不同源码版本的对象 ID 稳定，也不得用计数抵消覆盖对象替换。

### 14.3 基线生命周期（替代 §8.3）

~~~text
历史初始测量（scripts/coverage/baseline.json，d0ccc47 时代，保留不改）
        ↓ 新 sealed run
CANDIDATE 基线（scripts/coverage/baseline.candidate.json，v2 对象级）
        ↓ 可审查差异（baseline.mjs diff）
维护者 APPROVAL
        ↓ baseline.mjs accept --reference <approval> --approved-by <name>
ACCEPTED 基线（scripts/coverage/baseline.accepted.json，记录 approval 与 candidate runId）
~~~

- 默认写候选，绝不覆写 accepted；accepted 只能被带显式审批引用与 `--replace` 的接受操作替换。
- 只有 formal run（Test Execution Gate PASS）可以接受；环境阻塞机器可显式 `--allow-diagnostic` 生成 diagnostic-only 候选，但 `accept` 明确拒绝它。
- 测量上下文（runId、时间、执行计数、环境、身份、工具、报告摘要）从 sealed manifest 复制，绝不使用静态字段冒充本次运行结果。
- `coverage:check` 优先使用 accepted 基线；不存在时使用 candidate 并显式标注 `BASELINE = CANDIDATE (NOT MAINTAINER-ACCEPTED)`；diagnostic 基线只允许诊断比较（verdict 强制 DIAGNOSTIC-ONLY）。

### 14.4 Merge 与多层采集（替代 §5/§6）

实现为 `scripts/coverage/merge.mjs`、`scripts/coverage/layers/`、`scripts/coverage/experiments/`：

- 每个输入都必须绑定**目标源码身份**（不是仅输入之间一致）；校验 provider/transformation/mappingContract；不同采集器映射不兼容时明确拒绝。
- 路径归一化覆盖多 checkout root、POSIX/Windows 形式；拒绝无法识别路径、越界路径、重复归一化条目与范围外文件。
- 校验计数结构（key 存在、非负整数、branch 数组与 locations 对齐）；重复导入幂等；保留每层来源；输出 `coverage-final.json` + 计数推导的 `coverage-summary.json` + `merge-manifest.json`；目录递归创建；staging + rename 原子发布，失败不残留最终报告。
- 只合并命中计数，绝不平均百分比；缺失某进程报告不得推断该进程代码已覆盖。
- 真实实验：Node 子进程（`NODE_V8_COVERAGE` → raw V8 → 源码位置 → Istanbul；互补分支合并完整、重复幂等、不兼容映射拒绝）与 Chromium（CDP `Profiler.enable/startPreciseCoverage/takePreciseCoverage/stopPreciseCoverage/disable`；普通 JS 已执行/未执行区分；TS 经 Source Map 回映到源码；Bundle 只作为 generated-bundle 证据，绝不当源码覆盖）。两次实验均真实运行并 `VERIFIED_CLEAN`，证据见报告的 FC-03 节。

### 14.5 全仓库 Scope 审计（替代 §2 的"只扫描声明根"）

实现为 `scripts/coverage/scope.mjs` 的 `auditRepositoryScope`（CLI：`node scripts/coverage/scope.mjs --audit`）。输入是 Git tracked + 未忽略的 untracked 文件；每个可执行文件必须落入唯一分类：Product Source / Engineering Source / Build-Test-Tool Configuration / Tests / Test Fixtures / Scenario Drivers / Generated Artifacts / Other-language Engineering / Non-executable Data / 有理由的排除。未分类即硬问题。

当前实跑：500 文件（290 可执行）、0 unclassified、Product 92 文件不变、Engineering 54 文件、28 个场景驱动、Approved Ignore = 0。Ignore 扫描改为注释感知（TypeScript 词法分析，字符串/模板/正则/JSX 文本中的字样不误报；真实 `v8 ignore` / `istanbul ignore` / `c8 ignore` 指令被检出）。

### 14.6 Changed-code Coverage（落地 §13）

实现为 `scripts/coverage/diff-coverage.mjs` 与 `pnpm coverage:diff`：

- 输入：Base/Candidate 身份、Git diff（含 worktree、rename、delete、untracked）、经 Run Manifest 验证的 Coverage 报告、对象映射、行覆盖与 Source Map。
- 独立判定 Changed Statements / Changed Branch Locations / Changed Functions / Changed Executable Lines：对象范围与新增行求交（多行表达式/函数不只看起始行）；同一行多个 branch location 逐 location 判定；新增文件全部对象是义务；删除文件记录删除事实而非未覆盖现存对象。
- 无法可靠映射 → `UNVERIFIED` 并阻止 clean verdict；不允许零分母 100%。
- 人可读 + `--json`；退出码 0 clean / 1 uncovered / 2 invalid or unverifiable / 3 diagnostic-only（仅 `--allow-diagnostic`，永不冒充通过）。默认调用在非 formal 运行上返回 INVALID。
- 本轮对本工作树自检得到 70.77% statements / 60.37% branches / 81.34% functions / 74.67% lines 的 DIAGNOSTIC 结果；新增工具自身的未覆盖分支列入 M8-E E-01，逐文件清单见[覆盖率基线 §11.5](./m8-coverage-baseline.md#115-changed-code-coverage-自检)。

### 14.7 当前门禁命令

| 目的 | 命令 | 语义 |
| --- | --- | --- |
| 采集并 seal | `pnpm coverage:run`（或 `node scripts/coverage/run.mjs`） | 产生 sealed manifest；测试门禁单独报告 |
| 身份核实 | `pnpm coverage:identity` | 打印当前身份或核实 manifest |
| 生成候选基线 | `pnpm coverage:baseline` | 仅 formal run；诊断环境用 `pnpm coverage:baseline:diagnostic`（永不接受） |
| 接受基线 | `pnpm coverage:baseline:accept --reference <ref> --approved-by <name>` | 需要维护者批准与正式候选 |
| 基线差异 | `pnpm coverage:baseline:diff` | 接受前可审查差异（无 accepted 时以候选为准） |
| 防退化检查 | `pnpm coverage:check` | 先验证 manifest，再做对象级比较与 scope/ignore 检查 |
| 范围审计 | `pnpm coverage:scope` | 全仓库分类审计 + 域范围检查 |
| 变更覆盖率 | `pnpm coverage:diff --base <rev> [--allow-diagnostic]` | 四类对象判定 |
| 多层实验 | `pnpm coverage:exp:node` / `pnpm coverage:exp:chromium` | 真实 Node 子进程 / Chromium 采集与合并 |

### 14.8 当前状态

| 项 | 状态 |
| --- | --- |
| Run Identity / 对象级防退化 / 基线生命周期 / Merge / 多层采集 / Scope 审计 / Changed-code Coverage | **IMPLEMENTED & TESTED**（`tests/engineering` 5 个 spec / 170 用例；真实 Node 与 Chromium 实验通过） |
| 正式 Coverage 门禁 | 最终独立验证：正式 run `caa03602…` 四门全 PASS；`coverage:check` = **PASS-CANDIDATE（exit 0）**；正式候选基线已提交并由 MD-01 接受 |
| Coverage Accepted Baseline | **ACCEPTED**：`scripts/coverage/baseline.accepted.json`（run `caa03602…`，与正式候选对象/计数/身份一致） |
| Changed-code Gate | **UNCOVERED / exit 1**（statements 2,636 / 3,726；branches 1,783 / 2,961；functions 327 / 402；lines 2,335 / 3,128）；缺口逐文件见覆盖率基线 §11.5，按维护者授权登记为一次性 [Coverage Bootstrap Exception](./m8-coverage-bootstrap-exception.md)，仅适用本次 Foundation Closure，M8-E E-01；不等于 Gate PASS |

## 15. Formal Run Eligibility 合同（M8A-R01-F1，2026-12-03）

"测试执行成功"、"完整测试计划是否执行"、"Coverage 证据是否合法"与"是否具备正式基线资格"是四个独立问题，必须分开报告：

| 概念 | 含义 | 权威来源 |
| --- | --- | --- |
| Test Execution Gate | 实际执行的测试是否全部成功 | provider exit code + sealed 计数 |
| Test Suite Completeness | 规定的完整测试计划是否真的执行 | 无选择器的完整计划（`classifyTestPlan === full-suite`）+ `vitest-results.json` 存在/摘要匹配/可解析/计数一致 |
| Coverage Evidence Integrity | 运行身份、报告摘要与映射合同是否合法 | sealed run manifest + REQUIRED 报告摘要 |
| Formal Baseline Eligibility | 是否可生成/接受正式候选基线 | 以上三门同时 PASS |

规则：

1. 转发任何可能改变测试计划的参数（测试文件、`-t` 名称过滤、`--shard`、`--project`、`--exclude`、`--dir`、`--changed/--related`、`--config`）或报告控制参数（`--reporter`、`--outputFile`、`--coverage.reportsDirectory` 等）一律分类为 `partial`/`unsupported`，只作诊断证据，绝不产生正式基线。
2. 正式资格必须验证 `vitest-results.json` 的真实内容与摘要；缺失、损坏、计数不一致或摘要不匹配都拒绝正式资格。
3. 判定不硬编码测试文件/用例数量，而依据"无选择器的完整计划 + 真实结果文件 + 自洽计数"的合同。
4. 完整分批运行合同尚未实现；分批/分片运行在当前阶段明确限定为非正式证据，未来由 M8-E 单独设计正式合同。
5. 所有可能生成、接受或宣称正式基线的入口（run → collect → baseline build → baseline accept，以及 check/diff/merge）都消费同一正式资格判定；merge 输出永久标注 `NOT_ELIGIBLE`。

## 16. M8-D 跨平台联合证据

[ADR-0040](../decisions/ADR-0040-federated-formal-coverage.md) 定义 Formal Evidence Set。单次 Vitest Run 仍按 §15 验证，普通 Merge 仍用于诊断。联合验收沿用同一 Scope 和已接受历史基线。采集和验证命令、身份字段和 Pilot 状态见 [M8-D-CG](m8-d-coverage-governance.md)。

## 17. M8-E 最终合同与验收状态（2026-12-13）

M8-E 在 M8-A～M8-D 的方法之上完成以下收紧；本节是当前**执行合同**，与 §14 的历史合同并存，冲突时以本节为准。

### 17.1 里程碑无关 Policy

`scripts/coverage/policy.mjs` 只校验与评估策略；里程碑是 `scripts/coverage/policies/<id>.mjs` 的数据描述符。`--policy m8-d` 保留归档行为，`--policy m8-e` 是当前策略：平台、lane 类型、必需 lane、矩阵、平台义务与 completion 合同均由描述符声明，新增里程碑不需要修改 evaluator。默认仍是归档的 `m8-d`，避免历史证据被静默重解释。

### 17.2 `node-command` L2 lane

`scripts/coverage/layers/node-command.mjs` 接受描述符驱动的真实 Node 入口命令：

- `<layer-dir>/lane.json`（或 `--descriptor`）声明 `schemaVersion: 1`、`name`、`commands[]`、`admittedFiles`/`roots`、`requiredSources`、`rejectUnrecorded`。
- 只准入启动器直接观察到的 Node PID（`runtime/pids.json`）；后代进程 raw 保留为诊断，未记录/未映射/范围外报告拒绝。
- `requiredSources` 至少一个正命中，证明目标脚本真实执行。
- `collect node-command <dir>` 写出 `layer-manifest.json`、`coverage-final.json`、`execution.log`；`inspect/build/verify` 以相同规范重算。

lane 名称对 `node-command` 是任意的，由描述符决定；`vitest` 与归档的 `m7-stop`/`m6-sandbox`/`m2-cross-process`/`m3-lock` 保持原有语义。

### 17.3 精确 100% completion gate

`coverage:check --require-complete`（`scripts/coverage/completion.mjs`）判定：

- 每个 domain 与每个 file 的 statements/branches/functions/lines `covered == total`；
- domain 空分母无效（per-file 空分母按策略）；
- 策略声明的必需 lane 必须出现；
- partial/diagnostic run 永远不能 PASS；
- 与测试执行门禁、反退化门禁分开报告。

`package.json` 提供 `coverage:gate`，CI 在 `coverage` job 中运行 sealed 全量测试后调用它；`gate` job 要求 `releases`、`verify`、`coverage` 均 success。

### 17.4 历史精确映射

DEC-B3-15 的 11 项精确映射在 M8-E 中由维护者 **M8E-RDR-06** 批准再锚定到新 `stats.ts` 坐标；语义对象、Accepted Baseline 与例外数量（11）不变。`scripts/coverage/historical-exceptions.json` 记录新的 `currentProviderKey` 与逐 operand 证据；`tests/engineering/coverage-historical-mapping.spec.ts` 使用已提交的 provider fixture，不读取可变的 in-tree `coverage/`。

### 17.5 100% 结果与边界

最终 macOS 正式 sealed run `0ac93f76-5f3c-4a00-8997-ac8f788f70b2`（260 files / 3,393 tests；E-06 final campaign 54 KILLED + 1 EQUIVALENT + 0 SURVIVED）：

| 域 | 文件 | Statements | Branches | Functions | Lines |
| --- | ---: | --- | --- | --- | --- |
| Product | 103 | 11,016 / 11,016 | 9,266 / 9,266 | 2,037 / 2,037 | 9,177 / 9,177 |
| Engineering | 76 | 11,083 / 11,083 | 8,510 / 8,510 | 1,567 / 1,567 | 9,431 / 9,431 |

Incremental `905b5fb9…` 与 Cumulative `01ebeae7…` 均为四指标精确 100% / CLEAN；Historical 0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项精确映射。Linux/Windows 真实平台 lane 未在本机运行，E-13 保持 BLOCKED；平台证据必须由真实环境回传后联合重算，不得用模拟或排除替代。
