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

纳入 `scripts/` 中承担独立工程职责的手写可执行逻辑，当前 **42 个文件**：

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

## 5. 合并合同

实现：`scripts/coverage/merge.mjs`；测试：`tests/engineering/coverage-tooling.spec.ts`。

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
| E2P 独立 Node 进程 | `NODE_V8_COVERAGE` | 机制可用，尚未接入自动合并 | 需在 M8-E 建立 raw→istanbul 转换并接入 `merge.mjs` |
| E3 Chromium | CDP `Profiler.startPreciseCoverage` | 未接入；受外层 Sandbox 限制 | 需在 M8-E 单独实现并证明 Source Map 映射 |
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

全仓库百分比不变**不能**证明新代码已覆盖。M8-B～D 需要 diff 覆盖率：新增/修改的可执行行必须被本次改动的测试执行。实现方式在 M8-B 前确定（基于 `coverage-final.json` 与 `git diff` 行区间求交）。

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
| 测试结果 | 79 files / 637 passed / 2 env-blocked / 1 skipped | 同左 | 不变 |
| 报告体积 | N/A | 18 MB（`coverage-final.json` 3.76 MB、`lcov.info` 432 KB） | N/A |

测量条件：macOS Darwin arm64、Node v24.18.0、vitest 4.1.12、`pool: 'forks'` 默认并发、同一工作树、连续两次运行。

Peak RSS 从 247 MB 升到 601 MB 是插桩的固有成本。**不得**为了压低内存而在覆盖率运行中改变真实安全测试的执行语义；如需降内存，只能分批运行并用 §5 的合法合并重组。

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

实现位置建议：`scripts/coverage/diff-coverage.mjs`；配套测试加入 `tests/engineering/coverage-tooling.spec.ts`。该实现属 M8-B 的前置工程准备工作，不算 M8-B 的正式产品代码。
