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
| 源码指纹 | `8ccb8ede22b5ac3365379d072c589391786d8e3f7bcd55305f887b96b2d5fb66`（见 `coverage/report-identity.json`） |
| 范围清单指纹 | 见同一文件的 `scopeManifestFingerprint` |

## 2. 测试执行结果

| 项 | 值 |
| --- | ---: |
| 测试文件 | 79（2 个文件因环境阻塞失败） |
| 通过 | 637 |
| 失败 | **2（环境阻塞，非产品回归）** |
| 跳过 | 1 |

> 相比 M7 接受基线（78 files / 603 passed / 1 skipped）：本轮新增 `tests/engineering/coverage-tooling.spec.ts`（36 项）与 `tests/bench/`（不进入默认套件），并按计划清理了两个临时对照文件。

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
| Statements | 1,656 | 5,220 | 3,564 | 31.72% | no |
| Branches | 1,282 | 3,672 | 2,390 | 34.91% | no |
| Functions | 246 | 767 | 521 | 32.07% | no |
| Lines | 1,470 | 4,494 | 3,024 | 32.71% | no |

文件：42 个，全部被 Provider 测量（A-03 采集运行器与驱动纳入 Engineering 域）。

### 分域

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Contract 包 | 见 `coverage/domain-summary.json` 逐文件明细 | | | |
| Host 包 | 同上 | | | |
| Client 包 | 同上 | | | |
| Bundle 包 | 同上 | | | |
| **Product Total** | **76.26%** | **68.73%** | **76.85%** | **81.96%** |
| **Engineering** | **31.72%** | **34.91%** | **32.07%** | **32.71%** |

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

覆盖率运行与普通运行结果一致（同 78 文件 / 601 通过 / 2 环境阻塞 / 1 跳过），因此一次 `test:coverage` 运行可以同时承担普通测试门禁；不得为了省时间取消必要测试。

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
| 完整 Coverage Scope Manifest | **ESTABLISHED**（132 个文件，28 条带理由排除，3 条语言边界） |
| 未加载源码进入分母 | **PROVEN**（正负对照） |
| Product 四项基线 | **ESTABLISHED**（见 §3） |
| Engineering 基线 | **ESTABLISHED**（见 §3） |
| 逐文件报告 | **ESTABLISHED**（`coverage/domain-summary.json`） |
| 未覆盖分类 | **ESTABLISHED**（见 §4 与 M8-E 计划） |
| 合并方案与 Oracle | **PROVEN**（8 项） |
| 多层采集 | **PARTIAL**——单层已证明，E2P/E3 待接入（M8-E） |
| 防退化机制 | **ESTABLISHED**（`pnpm coverage:check` 已在基线上返回 PASS） |
| 覆盖率目标 | 100%（M8-E 闭合） |

**A-07 判定：PASS WITH RECORDED GAPS。** 低覆盖率本身不是失败原因；本轮不存在「无法获得可信完整基线」的情况。记录在案的缺口是：**多层采集（E2P 子进程、Chromium `Profiler.*`）未接入**，**Mutation Testing 未运行**，**Diff/Changed-code 覆盖率尚未建立**（后者由 AR-04 要求作为 M8-B 前置）。
