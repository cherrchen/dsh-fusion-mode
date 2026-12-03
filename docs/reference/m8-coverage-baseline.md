# M8 覆盖率基线（Coverage Baseline）

**候选身份**：`main@4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` 工作树 + 本轮 M8-A 工程基础设施改动（未提交）。
**测量时间**：2026-12-03。**方法权威**：[覆盖率范围与统计方法](./m8-coverage-scope-and-methodology.md)。

机器可读基线：`scripts/coverage/baseline.json`（含逐文件计数）。原始报告：`coverage/`（gitignored）。运行日志：`evidence/m8-a/coverage/`。

## 1. 测量条件

| 项 | 值 |
| --- | --- |
| 环境 | macOS Darwin arm64 |
| Node | v24.18.0 |
| pnpm | 11.25.0 |
| vitest | 4.1.12 |
| Coverage Provider | `@vitest/coverage-v8` 4.1.12（v8） |
| Test Pool | `forks`（默认并发） |
| 命令 | `npx vitest run --coverage` |
| 预热 | vitest 冷启动，单次运行，未做多次取均值 |
| GC 策略 | 未强制 GC（未加 `--expose-gc`） |
| 源码指纹 | `8ccb8ede22b5ac3365379d072c589391786d8e3f7bcd55305f887b96b2d5fb66`（**历史记录**；当前 `coverage/report-identity.json` 与 `baseline.json` 记录 `5f012b84…`，两者不是同一源码状态，见 §10） |
| 范围清单指纹 | 见同一文件的 `scopeManifestFingerprint` |

## 2. 测试执行结果

**覆盖率运行**（`evidence/m8-a/coverage/vitest-coverage.log`，2026-12-03 15:55:12 启动；`npx vitest run --coverage`）：

| 项 | 值 |
| --- | ---: |
| 测试文件 | 79（77 passed + 2 failed；2 项因环境阻塞失败） |
| 通过 | 637 |
| 失败 | **2（环境阻塞，非产品回归）** |
| 跳过 | 1 |

**普通运行**（`evidence/m8-a/coverage/vitest-plain.log`，同一天 14:50:55 启动；`npx vitest run`）为 **78 文件 / 601 passed / 2 failed / 1 skipped**。两次运行相差 `tests/engineering/coverage-tooling.spec.ts`（+1 文件 / +36 用例，601 + 36 = 637），因此**不是同一测试集合**；本文与历史文档中的 79/637 属于覆盖率运行，不是普通运行的计数。对账见[证据索引 §8](./m8-evidence-index.md)。

> 相比 M7 接受基线（78 files / 603 passed / 1 skipped）：本轮新增 `tests/engineering/coverage-tooling.spec.ts`（36 项）与 `tests/bench/`（不进入默认套件），并按计划清理了两个临时对照文件。M7 基线与本轮基线不在同一候选源码上（M7 为非嵌套环境；本轮为嵌套沙箱且有 2 项进程身份检查不可用）。

两个失败项：

| 测试 | 失败原因 | 判定 |
| --- | --- | --- |
| `tests/unit/e2e-process-ownership.spec.ts > S32 the real inspector exposes a non-null strong instance id for this process` | `identity.instanceId` 为 `null`：外层 Sandbox 禁止读取进程创建时间 | 环境阻塞 |
| `tests/unit/e2e-browser-lifecycle.spec.ts > T14 after a parent SIGKILL the targeted reaper recovers the owned run` | reaper 报告 `RESIDUAL / no creation time proves pid` | 环境阻塞 |

环境证据：`uname -sm` = Darwin arm64；`/bin/ps` 执行返回 `bash: /bin/ps: Operation not permitted`；`sandbox-exec` 返回 `sandbox_apply: Operation not permitted`。

M7 接受基线的对应记录为 78 files / 603 passed / 1 skipped（非嵌套环境）。本轮差异**只**来自上述两项进程身份检查，不涉及产品代码。

## 3. F.1 基线总览

### Product Coverage

| Metric | Covered | Total | Uncovered | Percent | 100% |
| --- | ---: | ---: | ---: | ---: | :---: |
| Statements | 6,993 | 9,170 | 2,177 | 76.26% | no |
| Branches | 5,265 | 7,660 | 2,395 | 68.73% | no |
| Functions | 1,308 | 1,702 | 394 | 76.85% | no |
| Lines | 6,264 | 7,643 | 1,379 | 81.96% | no |

文件：92 个，全部被 Provider 测量（`measured = 92 / 92`）。

### Engineering Coverage

| Metric | Covered | Total | Uncovered | Percent | 100% |
| --- | ---: | ---: | ---: | ---: | :---: |
| Statements | 1,656 | 5,221 | 3,565 | 31.72% | no |
| Branches | 1,282 | 3,676 | 2,394 | 34.87% | no |
| Functions | 246 | 767 | 521 | 32.07% | no |
| Lines | 1,470 | 4,495 | 3,025 | 32.70% | no |

文件：42 个，全部被 Provider 测量（A-03 采集运行器与驱动纳入 Engineering 域）。

### 分域

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Contract 包 | 见 `coverage/domain-summary.json` 逐文件明细 | | | |
| Host 包 | 同上 | | | |
| Client 包 | 同上 | | | |
| Bundle 包 | 同上 | | | |
| **Product Total** | **76.26%** | **68.73%** | **76.85%** | **81.96%** |
| **Engineering** | **31.72%** | **34.87%** | **32.07%** | **32.70%** |

> 分包的合计不在本文件二次维护：`coverage/domain-summary.json` 是唯一逐文件权威，避免同一数字出现两个来源。本表只固定两个域的总计。

## 4. F.2 逐文件缺口

完整逐文件明细见 `coverage/domain-summary.json` 与 `coverage/lcov-report/`。以下列出决策相关的部分。

### 4.1 完全未加载的生产文件（0%）

**10 个文件从未被任何测试导入**——这是必须先解决的缺口，因为它们不是「难测」而是「未测」：

| 文件 | Statements | Branches | 说明 |
| --- | ---: | ---: | --- |
| `packages/client/src/index.ts` | 0/— | 0/— | Client 插件入口（slot 注册集中地） |
| `packages/client/src/components.tsx` | 0 | 0 | UI 组件 |
| `packages/client/src/control.tsx` | 0 | 0 | 审批 / Recovery 面板 |
| `packages/client/src/handoffs.tsx` | 0 | 0 | 七类 Handoff 卡片渲染 |
| `packages/client/src/settings.tsx` | 0 | 0 | 原生插件设置页 |
| `packages/client/src/workbench.tsx` | 0 | 0 | Sidekick 工作台 |
| `packages/client/src/build-info.ts` | 0 | 0 | 构建信息常量 |
| `packages/host/src/index.ts` | 0 | 100% | Host 包入口再导出 |
| `packages/host/src/collab-tools-row.ts` | 0 | 0 | 装配行 |
| `packages/host/src/role-row.ts` | 0 | 0 | 角色装配行 |

后果：Client 端 React 组件面在单元测试层**没有直接覆盖**。M7 的浏览器 E3 覆盖了这些组件的真实行为，但 E3 目前不在覆盖率统计内（见 §5）。这是 M8-E 的主要工作量来源之一。

### 4.2 覆盖率最低的 15 个文件（Product）

| Statements | Branches | Lines | 文件 |
| ---: | ---: | ---: | --- |
| 0.00% | 0.00% | 0.00% | `packages/client/src/build-info.ts` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/components.tsx` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/control.tsx` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/handoffs.tsx` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/index.ts` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/settings.tsx` |
| 0.00% | 0.00% | 0.00% | `packages/client/src/workbench.tsx` |
| 0.00% | 0.00% | 0.00% | `packages/host/src/collab-tools-row.ts` |
| 0.00% | 100.00% | 0.00% | `packages/host/src/index.ts` |
| 0.00% | 0.00% | 0.00% | `packages/host/src/role-row.ts` |
| 11.76% | 0.00% | 14.29% | `packages/host/src/control-commands.ts` |
| 22.73% | 16.67% | 27.78% | `packages/host/src/storage-path.ts` |
| 37.50% | 66.67% | 50.00% | `packages/client/src/catalog.ts` |
| 43.59% | 43.40% | 57.14% | `packages/client/src/view.ts` |
| 46.67% | 42.86% | 46.67% | `packages/host/src/domain/handoff.ts` |

### 4.3 未覆盖分支最多的文件

| 未覆盖分支 | 文件 |
| ---: | --- |
| 724 | `packages/host/src/coordinator.ts` |
| 516 | `packages/host/src/service.ts` |
| 202 | `packages/client/src/control.tsx` |
| 80 | `packages/client/src/handoffs.tsx` |
| 79 | `packages/client/src/settings.tsx` |
| 74 | `packages/client/src/components.tsx` |
| 67 | `packages/contracts/src/projection.ts` |
| 67 | `packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts` |
| 56 | `packages/client/src/controller.ts` |
| 38 | `packages/host/src/tools.ts` |
| 36 | `packages/client/src/workbench.tsx` |
| 35 | `packages/client/src/connection.ts` |

`coordinator.ts`（6,301 行）与 `service.ts`（5,247 行）合计占 Product 未覆盖分支的 52%。这两个文件是 M8-E 的核心工作量，也是风险最高的地方。

### 4.4 Engineering 域

40 个文件中 **34 个为 0%**。唯一有实质覆盖的是：

| Statements | 文件 |
| ---: | --- |
| 90.0% | `scripts/coverage/scope.mjs` |
| 75.7% | `scripts/coverage/merge.mjs` |
| 74.9% | `scripts/e2e/browser.mjs` |
| 71.6% | `scripts/coverage/check.mjs` |
| 61.5% | `scripts/coverage/collect.mjs` |
| 55.9% | `scripts/e2e/cdp.mjs` |

构建、打包、发布、兼容与升级脚本全部为 0%：它们只在 `verify:all` 或发布流程中作为独立进程执行，而**子进程覆盖率尚未接入**（见 §5）。这不是「这些脚本没有风险」，恰恰相反——M8-F 的发布工程要求它们 100% 覆盖。

### 4.5 平台专属缺口

当前缺口不是按平台分支分布，而是按「需要真实 OS 行为」分布：

| 类别 | 代表文件 | 阻塞原因 |
| --- | --- | --- |
| 进程实例身份 / 资源治理 | `scripts/e2e/browser.mjs`、`reap-browsers.mjs` | 外层 Sandbox 禁止 `/bin/ps` 与创建时间读取 |
| Sandbox 强制 | `packages/host/src/compat/*`、沙箱相关分支 | 需要非嵌套 macOS 环境 |
| Windows / Linux 分支 | 平台条件分支 | 无对应运行环境 |

## 5. F.3 多层 Coverage 可行性

| 层 | 是否可用于最终统计 | 说明 |
| --- | --- | --- |
| E1 Unit / SQLite / DOM（vitest） | **是** | 当前基线来源 |
| E2 Native Testkit（vitest 内） | **是** | 与 E1 同一份报告，已计入 |
| E2P 独立 Node 进程 | **待接入** | `NODE_V8_COVERAGE` 机制可用；需要 raw V8 → istanbul 转换后经 `merge.mjs` 合并 |
| E3 真实 Chromium（CDP） | **待接入且受环境限制** | 需要 `Profiler.startPreciseCoverage` 与 Source Map 映射验证；当前 Chrome 启动受外层 Sandbox 影响 |
| Packed E3 | **未验证** | 若打包产物 Source Map 不能可靠回映源码，则不并入最终统计，只保留业务验收价值 |

**结论**：本轮已证明单层采集的分母完整性（§3.1 正负对照）与合并合同（`merge.mjs` + 8 项 Oracle）。多层采集的**接入**属于 M8-E 工作，不属于本轮失败项。

必须明确：缺少某个子进程的 coverage 文件**不能**推断该进程内代码已覆盖。

## 6. F.4 测试质量

见 [M8 测试质量审计](./m8-test-quality-audit.md)。要点：

- 100% 覆盖只证明代码被执行，不证明断言能识别错误行为；
- 已有测试中存在弱断言与 mock 替换目标实现的样例；
- Mutation Testing 可行性结论与代表性变异清单在该文件中。

## 7. F.5 运行成本

见[覆盖率范围与统计方法 §10](./m8-coverage-scope-and-methodology.md#10-成本)。摘要：

| 指标 | 普通测试 | 覆盖率测试 | 变化 |
| --- | ---: | ---: | ---: |
| Wall Time | ~28.7 s | ~30.4 s | +6.0% |
| Peak RSS | 246.8 MB | 600.7 MB | +143% |
| 报告体积 | — | 18 MB | — |

覆盖率运行（79 文件 / 637 通过）与普通运行（78 文件 / 601 通过）**不是同一测试集合**：普通运行早于 `tests/engineering/coverage-tooling.spec.ts`（36 项）创建；两者相同的只有 2 项环境阻塞失败与 1 项跳过。一次 `test:coverage` 运行可以在最终树上同时承担普通测试门禁，但必须报告它自己的计数，不得把两个运行写成"同左/一致"；不得为了省时间取消必要测试。

## 8. F.6 后续闭合计划（M8-E）

| 工作包 | 范围 | 当前缺口 | 主要层级 |
| --- | --- | --- | --- |
| E-01 | 更新全仓库基线与缺口清单 | 建立 diff 覆盖率与逐文件台账 | E1 |
| E-02 | Contracts、领域状态机、SQLite | `contracts/src/*` 的 24–60% 文件；迁移、事务、恢复分支 | E1 + 真实 SQLite |
| E-03 | Host、原生集成、安全与异常 | `coordinator.ts` 724 分支、`service.ts` 516 分支、admission / recovery / effect-executor 防御分支 | E2 + E2P |
| E-04 | Client、UI、连接与统计 | 10 个 0% 文件、`control.tsx` 202 分支 | jsdom + E3 |
| E-05 | Engineering Scripts 与平台分支 | 34 个 0% 脚本；子进程覆盖率；平台分支 | E2P + 真实平台 |
| E-06 | 测试质量审计、Mutation Testing、100% 门禁 | 完成质量治理并切换强制门禁 | 全层 |

## 9. 本轮结论

| 项 | 状态 |
| --- | --- |
| 可信 Coverage Provider | **ESTABLISHED**（`@vitest/coverage-v8` 4.1.12 / v8） |
| 完整 Coverage Scope Manifest | **ESTABLISHED（M8-A 初始）**（132 个文件，28 条带理由排除，3 条语言边界） |
| 未加载源码进入分母 | **PROVEN**（正负对照） |
| Product 四项基线 | **ESTABLISHED（M8-A 初始测量）**（见 §3） |
| Engineering 基线 | **ESTABLISHED（M8-A 初始测量）**（见 §3） |
| 逐文件报告 | **ESTABLISHED（M8-A 初始）**（`coverage/domain-summary.json`） |
| 未覆盖分类 | **ESTABLISHED（M8-A 初始）**（见 §4 与 M8-E 计划） |
| 合并方案与 Oracle | **PROVEN（M8-A 初始合同）**（8 项） |
| 多层采集 | **PARTIAL**——单层已证明，E2P/Chromium 待接入（Foundation Closure FC-03 正在做代表性实验，未验证） |
| 防退化机制 | **ESTABLISHED（M8-A 初始）**（`pnpm coverage:check` 曾在初始基线上返回 PASS）；Foundation Closure FC-02 正把它升级为对象级比较（进行中，未验证） |
| 覆盖率目标 | 100%（M8-E 闭合） |

**A-07 判定：PASS WITH RECORDED GAPS。** 低覆盖率本身不是失败原因；本轮不存在「无法获得可信完整基线」的情况。记录在案的缺口是：**多层采集（E2P 子进程、Chromium `Profiler.*`）未接入**，**Mutation Testing 未运行**，**Diff/Changed-code 覆盖率尚未建立**（后者由 AR-04 要求作为 M8-B 前置）。

## 10. 证据身份与 Foundation Closure 状态（2026-12-03 补记）

本节只补注身份与当前状态，不改写 §1～§9 的历史测量数字。

- **基线性质**：`scripts/coverage/baseline.json` 是 M8-A 初始测量（`note` 与 `measurementContext` 已声明包含 2 项环境阻塞），**不是维护者已接受的正式基线**。Foundation Closure FC-02 正把它改为 candidate / accepted 两阶段生命周期；Coverage Accepted Baseline = **PENDING MAINTAINER APPROVAL**。
- **Run Identity**：M8-A 覆盖率运行没有 runId / run manifest / report digest；`coverage/report-identity.json` 只在 Collection 阶段按当时工作树写出（这正是 M8A-R01 的问题）。FC-01 的 `run-manifest.json` 已进入实现（进行中，未验证），完成后身份由真实采集运行产生，事后 Collection 不得重新赋予。
- **源码身份漂移**：本文 §1 的 `8ccb8ede…` 与当前 `coverage/report-identity.json` / `baseline.json` 的 `5f012b84…`（134 文件）不是同一源码状态；前者无保留工件可复算，状态 **UNCONFIRMED（历史值）**。完整对账与十项身份维度见[证据索引 §8](./m8-evidence-index.md)。
- **测试计数**：79 文件 / 637 passed 属于覆盖率运行；保存的普通运行日志为 78 文件 / 601 passed（差 `tests/engineering/coverage-tooling.spec.ts` 的 1 文件 / 36 用例）。对账见证据索引 §8。
- **成本数字**：§7 覆盖率列的 30.39 s / 600.7 MB 无法绑定到保存的运行——`vitest-coverage.time.txt` 记录 30.81 s / 727,318,528 B，且其 mtime 早于 `vitest-coverage.log`；该历史值保留，状态 **UNCONFIRMED**（见证据索引 §8.6）。
- **不宣称 Closure 结果**：Run Identity、对象级防退化、merge/多层采集、全仓库 Scope 审计、Changed-code Coverage 与测试质量整改均属 Foundation Closure，**进行中、未验证**；本文件其余章节的 M8-A 状态不得被读作 Closure 通过。

## 11. Foundation Closure 候选基线（2026-12-03 实跑）

本节记录 M8A-R01/R02/R04 整改后的**候选基线**。它由一次真实、已 seal 的 Coverage Run 产生，不是 Collection 阶段补写的身份，也不是维护者已接受的正式基线。

### 11.1 身份与运行

| 项 | 值 |
| --- | --- |
| Run Manifest | `coverage/run-manifest.json`（`manifestVersion: 1`，`status: sealed`） |
| Run ID | `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d` |
| Product Source Fingerprint | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| Engineering Source Fingerprint | `cf2c94bfaaf78c0cef26c9595fbcb1b9204fd795d80fe0947d4ce96ca0b1b6c0`（54 文件） |
| Coverage Source Fingerprint | `0ca7d3db0ef4a3a6bc41a9b323386b4790ab7bb561d3ff46952fad4f8ddb5833`（146 文件 = 92 + 54） |
| Test Harness Fingerprint | `dd190090ead7601049b8fbd07769c4b1973bbf7b63ad33adc839be86ae67f401` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |
| Transformation Contract | provider `v8` / `@vitest/coverage-v8` 4.1.12 / `vite-ts-instrument` / sourceMaps + includeUnloadedFiles / `vite-ts-instrument/source-map` |
| 环境 | macOS Darwin arm64、Node v24.18.0、vitest 4.1.12 |
| 命令 | `node scripts/coverage/run.mjs`（内部执行 `vitest run --coverage --coverage.clean=false --reporter=default --reporter=json`） |
| 报告摘要 | `coverage-final.json`、`coverage-summary.json`、`lcov.info`、`vitest-results.json` 的 SHA-256 均记录在 manifest 中，消费前逐字节校验 |

> R01-F1 收尾修复了 `scripts/coverage/diff-coverage.mjs` 的 DIAGNOSTIC 渲染并新增 CLI 回归测试，因此**修复后的候选树**的 Engineering / Coverage Source 与 Test Harness 指纹已经变化（见[外部验证 Prompt §1.2](./m8-external-validation-prompt.md)）。上表仍是 run `3c5ff8ea…` 产生时的原始身份；正式候选基线必须由外部非嵌套正式运行重新生成，本诊断基线不得被当作修复后候选的身份证明。

### 11.2 两个门禁分别报告

| 门禁 | 结果 |
| --- | --- |
| Coverage Evidence Identity | **SEALED**（身份与报告摘要可验证；采集前/后身份一致） |
| Test Execution Gate | **FAIL**——83 文件 / 774 用例：771 passed、2 failed、1 skipped；两个失败是既有环境阻塞项 `S32`（进程创建时间不可读）与 `T14`（reaper 无法证明创建时间），均为 `/bin/ps: Operation not permitted`，非产品回归 |

> Coverage 门禁的 PASS 从不表示测试通过；本环境因外层 Sandbox 无法完成完整测试门禁，因此候选基线被标记为 **diagnostic-only**，且 `baseline.mjs accept` 明确拒绝接受它。

### 11.3 候选基线真实计数

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Product（92 文件） | 6,993 / 9,170（76.26%） | 5,265 / 7,660（68.73%） | 1,308 / 1,702（76.85%） | 6,264 / 7,643（81.96%） |
| Engineering（54 文件） | 4,176 / 8,743（47.76%） | 3,190 / 6,755（47.22%） | 559 / 1,144（48.86%） | 3,733 / 7,479（49.91%） |

机器可读文件：`scripts/coverage/baseline.candidate.json`（baselineVersion 2、kind candidate、diagnosticOnly true、1,307,672 B）。它保存每个文件已覆盖对象的源码位置 key、四项总计与映射指纹，因此可以逐对象比较，而不是只比较计数。

### 11.4 与历史初始测量的迁移说明

- `scripts/coverage/baseline.json` 原样保留为 **M8-A 初始测量**（d0ccc47 时代，逐文件计数、无对象身份）；它**不是**接受基线。迁移不是"覆盖旧数据"，而是新增候选基线并保留历史。
- Product 域四项计数与历史初始测量**完全一致**（6,993/9,170 等）：本轮没有修改 `packages/*/src`，Artifact 也逐字节一致（见 §11.6）。
- Engineering 域从 42 文件 / 1,656:5,221 statements 变为 54 文件 / 4,176:8,743 statements。变化来源是新增的 Coverage 工具代码（run manifest、对象模型、baseline、diff coverage、layers 等）与其真实测试执行；不是排除项减少，也不是分母造假。新增 code 的覆盖率为 47.76%，其未覆盖分支作为 M8-E E-01 的显式缺口（见 §11.5）。
- 历史 `baseline.json` 与候选基线的对象模型不可直接逐对象 diff（v1 只有计数）。可审查的迁移对比就是本节 §11.3/§11.4 的聚合对比；正式更新必须由 `baseline.mjs accept --reference <approval> --approved-by <name>` 完成并记录 previous run。

### 11.5 Changed-code Coverage 自检（FC-05 对本轮 diff）

对本轮 Foundation Closure 工作树相对 `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc` 的改动，`node scripts/coverage/diff-coverage.mjs --base d0ccc47… --allow-diagnostic` 得到：

| 对象 | 覆盖 |
| --- | ---: |
| Statements | 2,636 / 3,725（70.77%） |
| Branches | 1,784 / 2,955（60.37%） |
| Functions | 327 / 402（81.34%） |
| Lines | 2,335 / 3,127（74.67%） |

判定 **DIAGNOSTIC（exit 3）**，因为测试执行门禁为 FAIL；默认（不带 `--allow-diagnostic`）调用返回 **INVALID（exit 2）**，不把诊断证据冒充通过。逐文件未覆盖对象最多的文件：`merge.mjs` 479、`diff-coverage.mjs` 380、`baseline.mjs` 334、`check.mjs` 302、`collect.mjs` 233、`run.mjs` 223。这些是**本轮新增工具自身的新增分支缺口**（不是环境阻塞），必须在 M8-E E-01 逐项闭合；本轮不宣称 Changed-code Coverage 已满足新增代码 100% 的要求。维护者 2026-12-03 授权将这些缺口登记为一次性 [Coverage Bootstrap Exception](./m8-coverage-bootstrap-exception.md)（保留实际计数与逐对象清单，仅限本次 Foundation Closure，不等于 Gate PASS）。

### 11.6 正式 Artifact 不变量

本轮重新构建并打包 `packages/bundle`：SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`、476,306 B、114 members，与 M8-A 参考 Artifact 完全一致。这证明本轮只改工程基础设施与文档，没有改变正式生产内容。

### 11.7 状态

| 项 | 状态 |
| --- | --- |
| Coverage Infrastructure | **IMPLEMENTED & VERIFIED（对象级基线、run identity、merge/多层、scope audit、diff coverage）**，测试执行门禁受环境阻塞 |
| Coverage Candidate Baseline | **CANDIDATE（diagnostic-only，2026-12-03，runId 3c5ff8ea…）** |
| Coverage Accepted Baseline | **PENDING MAINTAINER APPROVAL** |
| 重新生成正式候选的命令 | 在非嵌套宿主执行 `node scripts/coverage/run.mjs` → `node scripts/coverage/collect.mjs --write-baseline` → `node scripts/coverage/baseline.mjs diff` → 维护者 `accept` |

### 11.8 正式基线资格（M8A-R01-F1 补记，2026-12-03）

候选基线的资格不再只看 Test Execution Gate，而是四道独立门：Test Execution Gate、Test Suite Completeness、Coverage Evidence Integrity、Formal Baseline Eligibility。正式资格必须同时满足：

1. 完整测试计划（无测试文件/名称过滤/shard/project/排除/配置替换等转发选择器）；
2. 真实 `vitest-results.json` 存在、摘要与 sealed manifest 匹配、可解析、计数与 sealed 计数一致且自洽；
3. 运行身份、REQUIRED 报告摘要与映射合同合法；
4. provider exit code = 0 且 failed = 0。

局部、过滤、分片或结果文件缺失/损坏的运行仍然是真实 Coverage，可用于诊断、针对性验证与未来合法的分批采集，但**不能成为完整正式基线**；`collect --write-baseline` 与 `baseline accept` 会以 `not-formal-run` 拒绝。完整分批正式合同未实现前，分批运行明确为非正式证据（M8-E 另行设计）。
