# M8 覆盖率基线（Coverage Baseline）

> **文档职责**：本文件是覆盖率**数值权威**。§1～§10 是 M8-A 初始审计测量（历史）；§11 是 Foundation Closure 正式 run、正式候选基线、Changed-code 与 Artifact 的最终数值；§12 是 Accepted Baseline 身份与状态汇总。当前状态：**Candidate = FORMAL CANDIDATE COMMITTED；Accepted = ACCEPTED（2026-12-03，MD-01）；Changed-code = UNCOVERED / exit 1（一次性 M8-A 例外，不延续至 M8-B～G）**。综合入口见 [m8-a-final-report.md](./m8-a-final-report.md)。

**初始候选身份（历史）**：`main@4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` 工作树 + M8-A 初始工程基础设施改动。
**测量时间**：2026-12-03。**方法权威**：[覆盖率范围与统计方法](./m8-coverage-scope-and-methodology.md)。

机器可读历史基线：`scripts/coverage/baseline.json`（初始逐文件计数）；当前正式候选：`scripts/coverage/baseline.candidate.json`（对象级、formal candidate）。原始报告：`coverage/`（gitignored）。运行日志：`evidence/m8-a/coverage/` 与 `evidence/m8-a-foundation-closure/`。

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
| 多层采集 | **初始审计：PARTIAL** → **FC-03 后：Node 子进程 19/19、Chromium 15/15（代表性实验，已验证）**；全量多层合并仍未成为正式基线 |
| 防退化机制 | **ESTABLISHED（M8-A 初始）**；Foundation Closure FC-02 已升级为对象级比较，最终正式验证见 §11 |
| 覆盖率目标 | 100%（M8-E 闭合） |

**A-07 判定（初始审计，历史）：PASS WITH RECORDED GAPS。** 低覆盖率本身不是失败原因；本轮不存在「无法获得可信完整基线」的情况。当时记录的缺口是：多层采集（E2P 子进程、Chromium `Profiler.*`）未接入、Mutation Testing 未运行、Diff/Changed-code 覆盖率尚未建立。后续 Closure 已补齐多层采集代表性实验与 Changed-code 能力；Mutation 与正式全量多层合并仍属 M8-E。最终状态见 §11～§12。

## 10. 证据身份与 Foundation Closure 状态（2026-12-03 补记）

本节只补注身份与当前状态，不改写 §1～§9 的历史测量数字。

- **基线性质**：`scripts/coverage/baseline.json` 是 M8-A 初始测量（`note` 与 `measurementContext` 已声明包含 2 项环境阻塞），**不是维护者已接受的正式基线**。Foundation Closure FC-02 已完成 candidate / accepted 两阶段生命周期；正式候选见 §11，Accepted 身份见 §12。FC-Final 时点的「PENDING」是历史状态，已由 2026-12-03 MD-01 接受取代。
- **Run Identity**：M8-A 覆盖率运行没有 runId / run manifest / report digest；`coverage/report-identity.json` 只在 Collection 阶段按当时工作树写出（这正是 M8A-R01 的问题）。FC-01 的 `run-manifest.json` 已完成，最终正式运行见 §11；身份由真实采集运行产生，事后 Collection 不得重新赋予。
- **源码身份漂移**：本文 §1 的 `8ccb8ede…` 与当前 `coverage/report-identity.json` / `baseline.json` 的 `5f012b84…`（134 文件）不是同一源码状态；前者无保留工件可复算，状态 **UNCONFIRMED（历史值）**。完整对账与十项身份维度见[证据索引 §8](./m8-evidence-index.md)。
- **测试计数**：79 文件 / 637 passed 属于覆盖率运行；保存的普通运行日志为 78 文件 / 601 passed（差 `tests/engineering/coverage-tooling.spec.ts` 的 1 文件 / 36 用例）。对账见证据索引 §8。
- **成本数字**：§7 覆盖率列的 30.39 s / 600.7 MB 无法绑定到保存的运行——`vitest-coverage.time.txt` 记录 30.81 s / 727,318,528 B，且其 mtime 早于 `vitest-coverage.log`；该历史值保留，状态 **UNCONFIRMED**（见证据索引 §8.6）。
- **最终验证状态（2026-12-03 FC-Final）**：Run Identity、对象级防退化、merge/多层采集、全仓库 Scope 审计、Changed-code Coverage 与测试质量整改均已完成最终独立验证；正式 run `caa03602…` 四门全 PASS，正式候选基线已提交（`792d120b…`）。FC-Final 时点的 Accepted Baseline = PENDING 是历史状态；维护者随后于 2026-12-03 以 MD-01 接受，见 §12。详见[最终独立验证报告](./m8-a-final-independent-validation-report.md)。

## 11. Foundation Closure 正式候选基线（2026-12-03 最终独立验证）

本节记录 M8A-R01/R02/R04 与 FC-Final 之后的**正式候选基线**。它由独立验证实例中的一次真实、已 seal 的 formal Coverage Run 产生，不是 Collection 阶段补写的身份；它是候选，不是维护者已接受的正式基线。

### 11.1 身份与运行

| 项 | 值 |
| --- | --- |
| Run Manifest | 独立验证归档 `coverage/run-caa03602/run-manifest.json`（`manifestVersion: 1`，`status: sealed`） |
| Run ID | `caa03602-b465-453f-a352-ac8f347dba6a` |
| Git | `commit=21d0272fd6a2beeba0c150e9f38083a86e1f9590`、`dirty=false`、`statusDigest=e3b0c442…` |
| Product Source Fingerprint | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| Coverage Source Fingerprint | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件 = 92 + 54） |
| Test Harness Fingerprint | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |
| Transformation Contract | provider `v8` / `@vitest/coverage-v8` 4.1.12 / `vite-ts-instrument` / sourceMaps + includeUnloadedFiles / `vite-ts-instrument/source-map` |
| 环境 | macOS Darwin arm64、Node v24.18.0、vitest 4.1.12、Chrome 158.0.8127.91、非嵌套宿主（维护者 Environment Waiver） |
| 命令 | `node scripts/coverage/run.mjs`（内部执行 `vitest run --coverage --coverage.clean=false --reporter=default --reporter=json`） |
| 报告摘要 | `coverage-final.json` `63ae78e1…`、`coverage-summary.json` `f1a4d07d…`、`lcov.info` `9496c61a…`、`vitest-results.json` `2705d6ab…`；完整摘要见[最终验证证据附件 §2](./m8-a-final-independent-validation-evidence-index.md#2-正式-run-身份) |

> 历史诊断 run `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d`（旧 Engineering/Coverage/Harness 指纹 `cf2c94bf…` / `0ca7d3db…` / `dd190090…`；Test Execution Gate FAIL；候选 `diagnosticOnly=true`）保留为 Git 历史证据（`39ffe03…` 及此前），不再是当前正式候选身份。

### 11.2 四道正式资格门

| 门 | 结果 |
| --- | --- |
| Test Execution Gate | **PASS**——83 文件 / 775 用例：774 passed、0 failed、1 skipped、`success=true` |
| Test Suite Completeness | **PASS**——`plan.kind=full-suite`、`forwardedArgs=[]`、真实 `vitest-results.json` 摘要/解析/计数一致 |
| Coverage Evidence Integrity | **PASS**——sealed manifest、四份 REQUIRED 报告摘要校验通过、`usable=true` |
| Formal Baseline Eligibility | **PASS**——`formal=true`；`--verify --require-formal` 返回 `usable: true formal: true` |

Coverage Gate 与 Test Execution Gate 分开报告；`coverage:check` 的 PASS-CANDIDATE 不表示测试通过。

### 11.3 正式候选基线真实计数

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Product（92 文件） | 6,993 / 9,170（76.26%） | 5,265 / 7,660（68.73%） | 1,308 / 1,702（76.85%） | 6,264 / 7,643（81.96%） |
| Engineering（54 文件） | 4,173 / 8,744（47.72%） | 3,196 / 6,761（47.27%） | 558 / 1,144（48.78%） | 3,733 / 7,480（49.91%） |

机器可读文件：`scripts/coverage/baseline.candidate.json`（baselineVersion 2、kind candidate、diagnosticOnly **false**、runId `caa03602…`、1,307,754 B、SHA-256 `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37`）。它保存每个文件已覆盖对象的源码位置 key、四项总计与映射指纹，因此可以逐对象比较，而不是只比较计数。

`pnpm coverage:check` = **PASS-CANDIDATE（exit 0）**：严格配对、0 object regressions / deletions / anomalies。该结论只表示新报告与新候选基线一致，**不表示相对历史诊断基线零退化**。

### 11.4 与历史测量的迁移说明

- `scripts/coverage/baseline.json` 原样保留为 **M8-A 初始测量**（d0ccc47 时代，逐文件计数、无对象身份）；它不是接受基线，Git blob `f3d44ca3…`。
- 历史诊断候选（run `3c5ff8ea…`）为 `diagnosticOnly=true`、1,307,672 B、SHA-256 `e1e1b52e…`、Git blob `752c6dcd…`；其 Engineering 计数为 4,176 / 8,743（statements）。该文件已由正式候选取代，历史身份保留在 Git 与本文档。
- Product 域四项计数与历史初始测量**完全一致**：生产源码未改，Artifact 也逐字节一致（见 §11.6）。
- Engineering 从历史诊断的 4,176 / 8,743 变为 4,173 / 8,744：本候选修复 `scripts/coverage/diff-coverage.mjs` 的 DIAGNOSTIC 渲染并新增 CLI 回归测试，test harness 与运行分支随之变化。差异不作为统计范围缩减。
- 新旧基线逐对象 diff 为 **132 lost / 134 gained**：`diff-coverage.mjs` 89/89（源码变化）、`run-manifest.mjs` 1 lost（执行差异）、`e2e/browser.mjs` 42 lost / 45 gained（执行差异）；Product 无变化。完整核查见[最终验证报告 §5–§6](./m8-a-final-independent-validation-report.md#5-正式候选基线与历史对比)。

### 11.5 Changed-code Coverage 自检

对候选相对 `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc` 的改动，正式 run 的默认判定为：

| 对象 | 覆盖 |
| --- | ---: |
| Statements | 2,636 / 3,726（70.75%） |
| Branches | 1,783 / 2,961（60.22%） |
| Functions | 327 / 402（81.34%） |
| Lines | 2,335 / 3,128（74.65%） |

判定 **UNCOVERED（exit 1）**，不是 PASS；逐对象缺口按一次性 [Coverage Bootstrap Exception](./m8-coverage-bootstrap-exception.md) 记录，闭合义务归 M8-E E-01。新快照 `scripts/coverage/bootstrap-exception-gaps.json`（62,020 B，SHA-256 `ec008496…`）来源为正式 run `caa03602…`；旧诊断快照（run `3c5ff8ea…`、DIAGNOSTIC、61,792 B、SHA-256 `e71d3f31…`、blob `0538cd27…`）保留在 Git 历史。

### 11.6 正式 Artifact 不变量

本轮重新构建并打包 `packages/bundle`：SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`、476,306 B、114 members，与 M8-A 参考 Artifact 完全一致。这证明本轮只改工程基础设施与文档，没有改变正式生产内容。

### 11.7 状态

| 项 | 状态 |
| --- | --- |
| Coverage Infrastructure | **IMPLEMENTED & VERIFIED**（对象级基线、run identity、merge/多层、scope audit、diff coverage） |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED**（runId `caa03602…`，`diagnosticOnly=false`） |
| Coverage Accepted Baseline | **ACCEPTED（2026-12-03，MD-01）**；见 §12 |
| Changed-code Gate | **UNCOVERED**（一次性 M8-A Bootstrap Exception；不延续至 M8-B～G） |
| 重新生成正式候选的命令 | 在非嵌套宿主执行 `node scripts/coverage/run.mjs` → `node scripts/coverage/collect.mjs --write-baseline` → `node scripts/coverage/baseline.mjs diff` → 维护者 `accept` |

### 11.8 正式基线资格合同（M8A-R01-F1）

正式资格必须同时满足四道独立门：完整测试计划、真实 `vitest-results.json`、sealed 身份与报告摘要、provider exit 0 且 failed 0。局部/过滤/分片/配置替换/报告覆盖运行只作诊断证据；`collect --write-baseline` 与 `baseline accept` 拒绝非 formal 运行。最终独立验证已按此合同取得四门全 PASS；Accepted Baseline 由维护者在 2026-12-03 以真实 CLI 接受，见 §12。

## 12. Accepted Baseline 与状态汇总

### 12.1 接受操作

维护者 MD-01 于 2026-12-03 批准接受正式候选基线，使用仓库真实 CLI（未手工修改 JSON）：

```bash
node scripts/coverage/baseline.mjs accept \
  --reference "M8-A MD-01 maintainer approval 2026-12-03: accept formal coverage baseline run caa03602-b465-453f-a352-ac8f347dba6a (verified source candidate 21d0272fd6a2beeba0c150e9f38083a86e1f9590, candidate SHA-256 792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37)" \
  --approved-by "maintainer"
```

| 项 | 值 |
| --- | --- |
| 输入候选 | `scripts/coverage/baseline.candidate.json`；1,307,754 B；SHA-256 `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37` |
| 接受产物 | `scripts/coverage/baseline.accepted.json`；1,308,202 B；SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |
| Run ID | `caa03602-b465-453f-a352-ac8f347dba6a` |
| 批准引用 | 记录在 accepted 文件 `approval.reference`；`approvedBy = maintainer`、`candidateRunId = caa03602…` |
| 正式资格 | `diagnosticOnly=false`；Test Execution / Test Suite Completeness / Coverage Evidence Integrity / Formal Baseline Eligibility 全 **PASS** |

> 说明：`baseline.mjs accept` 会原样保留候选的 `note` 文本；判定权威是 `kind: "accepted"` 与 `approval` 字段，不是该说明文字。不得手工修改 accepted JSON 来改写 `note`。

### 12.2 完整性验证

- 将 accepted 与 candidate 去掉 `kind` / `approval` 后做规范化 JSON 比较：**COVERAGE-OBJECTS-IDENTICAL**（coverage 对象、统计范围、逐文件计数、sourceSha256、对象映射指纹与测量上下文一致）。
- `node scripts/coverage/baseline.mjs diff --base scripts/coverage/baseline.accepted.json --candidate scripts/coverage/baseline.candidate.json`：files +0 / -0；objects +0 gained / -0 lost；statements / branches / functions / lines covered 与 total 全部 **+0**。
- 初始历史基线 `scripts/coverage/baseline.json` **未修改**；历史诊断候选身份保留在 Git 历史；`scripts/coverage/bootstrap-exception-gaps.json` **未修改**。
- Approved Coverage Ignore = **0**；Changed-code Gate = **UNCOVERED / exit 1**；Bootstrap Exception 仍为 **M8-A ONLY**。
- 仓库七项源码/测试/配置内容指纹未因接受操作变化（accepted 为 JSON 数据，不进入 Coverage 源码域）。

### 12.3 状态

| 项 | 状态 |
| --- | --- |
| Coverage Accepted Baseline | **ACCEPTED**（run `caa03602…`，`diagnosticOnly=false`） |
| Initial historical baseline | 保留为历史材料，**NOT accepted**，未修改 |
| Historical diagnostic candidate | 保留在 Git 历史，不重新赋予身份 |
| Bootstrap Exception | **M8-A ONLY**；不延续至 M8-B～G |
| Changed-code Gate | **UNCOVERED / exit 1**（不是 PASS） |
| M8-E E-01 | 继续负责覆盖率缺口闭合与四项精确计数 100% 目标 |
| M8-B 起点 | 使用 Accepted Baseline；新增代码不得引用 Bootstrap Exception |

## 13. M8-E 最终覆盖率（2026-12-13）

> 本节是 M8-E 的最终数值记录；§1～§12 的历史测量、正式候选与 Accepted Baseline（MD-01）保持不变。M8-E **未**重设 Accepted Baseline。

### 13.1 最终正式 run

| 项 | 值 |
| --- | --- |
| Run ID | `0ac93f76-5f3c-4a00-8997-ac8f788f70b2` |
| Git | `commit=3da2a296714273a3f12dd11de0462d65e5c205a8`，working tree dirty（M8-E 未提交变更） |
| 测试 | 260 files / 3,393 tests：3,392 passed、0 failed、1 skipped |
| 四门 | Test Execution / Test Suite Completeness / Coverage Evidence Integrity / Formal Baseline Eligibility 全 **PASS** |
| `coverage:gate` | **PASS**（逐 domain / 逐 file 四指标精确相等） |
| `coverage:check` | **PASS**：0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact historical mappings |
| 报告摘要 | `coverage-final.json` `abc02edb…`、`coverage-summary.json` `faa20050…`、`lcov.info` `8b191e4d…`、`vitest-results.json` `7afc5199…` |
| 证据 | `evidence/m8-e/e7/formal-run-4/` |

### 13.2 计数

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Product（103 文件） | **11,016 / 11,016（100%）** | **9,266 / 9,266（100%）** | **2,037 / 2,037（100%）** | **9,177 / 9,177（100%）** |
| Engineering（76 文件） | **11,083 / 11,083（100%）** | **8,510 / 8,510（100%）** | **1,567 / 1,567（100%）** | **9,431 / 9,431（100%）** |

分母相对 E0 增长来自 behavior-preserving 测试性提取/导出（新增 helper 对象被真实测试覆盖），不是范围扩大；scope manifest 仅新增 `scripts/coverage/policies/*.mjs` 的 Engineering include，scope audit 0 problems，approved ignore = 0。

### 13.3 Changed-code

| 基线 | Statements | Branches | Functions | Lines | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| Incremental `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` | 3,085 / 3,085 | 1,919 / 1,919 | 512 / 512 | 2,362 / 2,362 | **CLEAN**（exit 0） |
| Cumulative `01ebeae7924aa33a8c16e87595fe7bbb72c41403` | 5,474 / 5,474 | 4,065 / 4,065 | 959 / 959 | 4,282 / 4,282 | **CLEAN**（exit 0） |

### 13.4 平台边界

macOS arm64：以上结果 **PASS**。Linux/Windows：未在本会话运行（无真实主机/VM），E-13 **BLOCKED**；交接包在 `evidence/m8-e/platform-handoff/`。三平台 Formal Evidence Set 必须在真实 lane 回传后由 `formal-evidence inspect/build/verify --policy m8-e` 生成，不得用单平台结果替代。

### 13.5 工具行为修正（已审查）

`keyIntersectsLines` 的旧判别把 5 段 branch key 当作 statement range，导致 branch location line 被误用为范围终点。M8-E 修正为：5 段 key 只与 branch 行及其 location 行相交，不再覆盖中间行。E-06 独立确认该修正（14,765 sampled differences；无现存 baseline 对象被误分类），回归测试保留。Accepted Baseline 未变。
