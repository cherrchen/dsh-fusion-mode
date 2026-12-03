# M8-A 基础与能力审计验证报告

> 汇总性交付见 [M8-A 整体报告](./m8-a-final-report.md)；本文件保留逐项验证结果与门禁记录。

**阶段**：M8-A — Foundation & Capability Audit
**基线**：`main @ 4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`（M7 接受提交 `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f` 之后的 1 个文档提交）
**执行日期**：2026-12-03
**本轮性质**：调查、PoC、Benchmark、Coverage Experiment、架构设计。**未实施任何 M8 正式产品功能。**

## 1. 执行摘要

| 项 | 结论 |
| --- | --- |
| 实际 HEAD | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`（与 origin/main 一致） |
| M7 签收同步 | **已核实**（由 `4c6e9ea` 同步；本轮补齐 M8 七阶段路线与 M8-A 计划） |
| A-01 | **PASS** |
| A-02 | **PASS** |
| A-03 | **PASS WITH RECORDED GAPS**（43 条编目截图 + 8 张探索帧 + D-01～D-11 差异矩阵；5 项场景未捕获） |
| A-04 | **PASS WITH LIMITATIONS**（Native Capability = VERIFIED；Fusion Integration PoC = PARTIALLY VERIFIED；Final Menu Architecture = PENDING MAINTAINER APPROVAL） |
| A-05 | **PASS** |
| A-06 | **PASS WITH LIMITATIONS**（缺 SQL 查询计划取证） |
| A-07 | **PASS WITH RECORDED GAPS**（双域基线可信；多层采集与 Mutation 实验未完成） |
| A-08 | **PASS** |
| A-09 | **PASS** |
| M8-A 总体 | **COMPLETED WITH RECORDED GAPS**（缺口：SP-01 隔离运行 PoC、Fusion 暂停/Recovery / Sidekick 历史 / 插件设置截图、原生 Team Board 与 Plugin Settings、多层覆盖率采集、Mutation 实验、`smoke`/`types:packed`/`smoke:packed` 未执行） |
| M8-B Readiness | **READY FOR MAINTAINER AUTHORIZATION**（M8-A 交付时判定，前提：接受 A-03 缺口处置）。**2026-12-03 补记**：Foundation Closure 进行中、Changed-code Coverage 前置未建立、Final Menu Architecture 待批 → 该判定仅为历史记录，M8-B 当前不具备启动条件 |
| M8-C～G | **NOT STARTED** |
| M8-DEBT-01～04 | **OPEN — 实施延后** |
| External Validation Required | **YES（范围已收窄）**——仅剩 Fusion 暂停/Recovery/历史/插件设置截图与 Chromium `Profiler.*` 序列（见 §9） |
| G8 | **NOT RUN** |
| Release Readiness | **NOT READY** |

## 2. A-01 — 签收同步与 M8 立项

核实结果：

| 检查项 | 状态 | 位置 |
| --- | --- | --- |
| M1～M7 维护者签收 | 已记录 | `docs/reference/cmrr-verification-report.md#104` |
| AGENTS.md 当前状态 | 已同步（2026-12-03 签收） | `AGENTS.md` |
| Roadmap 中英文 | 已同步 M7 签收；**M8 七阶段路线由本轮补齐** | `docs/roadmap/README.md` / `.en.md` |
| Acceptance | 已同步 | `docs/requirements/dsh-fusion-mode-acceptance.md` |
| Finding Ledger | 已保留原始 25 项与 4 项 M8 延期 | `docs/reference/cmrr-finding-ledger.md` |
| CMRR 证据索引 | 已同步 | `docs/reference/cmrr-evidence-index.md` |
| M7 双语 Knowledge Notes | 已同步 | `.agent/note/m7-implementation.md` / `.en.md` |
| 文档首页与索引 | 已同步 | `docs/README.md` / `.en.md` |

**历史记录未被删除或改写**：旧 REQUEST CHANGES、旧 PASS、旧 PENDING 全部保留。

M8 Accepted Candidate 身份未被冒充：M7 接受提交固定为 `4a3098b7…`；`4c6e9ea` 只作为文档同步提交记录。

## 3. A-02 / A-04 — 原生 UI 能力

详见[原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md)。

关键结论：

1. rc.5 安装树声明合并出 **116 个 SlotMap 键**，其中与 Fusion 相关的 15 个已逐项核实 kind / scope / 声明包。
2. **`conversation.input.model.options` 是原生模型菜单根面板的合法追加点**，且上游 `dsh-client-ui-agent-team` 已在使用同一接缝（`mount.ts:57`）。
3. `ModelSelect` 组件**未从包入口导出**；`ModelDirectory` 公开导出。
4. `conversation.approval.card` 是 SlotFactory，语义为"调用方拥有授权与持久化"——与 Fusion 的审批权威切分一致。
5. rc.5 **有**原生 `TodoPanel`（在 `conversation.input.dock` 的 `id: todo` 条目内，未导出）；统计**没有**独立可注册 Slot，但原生 `ActivityPill`/`UsagePill` 是 `conversation.composer.dock` 的 id 条目、可按 id 替换/新增。
6. `single` 槽的遮蔽语义：同 priority 重复注册抛错；不同 priority 中**最低者渲染**；被遮蔽 entry 留在 ledger，dispose 后原生恢复。因此全局接管 `conversation.input.model` 会污染 Standard/PTC/Minimal，**不采用**。

**SP-01 判定（四维度，不合并；2026-12-03 由三维度更正，补充 Configuration Authority）：**

| 维度 | 判定 |
| --- | --- |
| Native Capability | **VERIFIED** |
| Fusion Integration PoC | **PARTIALLY VERIFIED**（Foundation Closure FC-06 隔离 PoC 进行中，未验证） |
| Configuration Authority | **NOT YET VERIFIED**（候选布局中同一 Session 的原生 Model 行与 Fusion 角色行存在潜在重复配置权威） |
| Final Menu Architecture | **PENDING MAINTAINER APPROVAL** |

真实 Chromium 证据（A-03）证明的是**能力与现状**，不是集成完成：

- Fusion 会话内的**原生模型菜单只有** `模型 / 推理等级 / 启用智能体团队协作`，无任何 Fusion 角色项 → 说明 `conversation.input.model.options` 是可用的空位；
- Fusion 的 `主导 / 协作 / 推理强度 / 重置` 菜单**已存在**于自有入口 → 所需能力已实现，只是位置错误；
- 原生模型菜单在普通运行中确实被第三方 `options` 条目占用（Agent Team 开关）→ 该接缝在真实运行中可用。

**未完成**：把 Fusion 角色条目实际注册进原生 `options` 并在隔离运行中验证渲染、独立选择、普通 Session 零污染。该项列入外部验证第 6 项。"删除自有按钮后只剩一个入口"仍属 M8-B1 的实现验收项。

## 4. A-05 — Evidence Index 基线

| 调用数 | 保留条目 | 摄取总耗时 | 单会话读取 |
| ---: | ---: | ---: | ---: |
| 300 | 300 | 0.48 ms | 0.028 ms |
| 3,000 | 3,000 | 1.99 ms | 0.231 ms |
| 15,000 | 15,000 | 18.39 ms | 0.435 ms |
| 30,000 | 30,000 | 42.86 ms | **3.259 ms** |

根因：`PtcEvidenceIndex` 单个扁平 Map，无容量/生命周期边界；`records(sessionId)` 为 O(全局条目数)。详见[性能基线 §1](./m8-performance-baseline.md#1-m8-debt-01--evidence-index)。

## 5. A-06 — Projection 基线

| audit 行数 | 读取次数/snapshot | 物化行数 | p50 | payload |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 22.7 | 0 | 0.342 ms | 823 B |
| 5,000 | 22.7 | 5,167 | 5.748 ms | 1,208,608 B |

根因：`coordinator.snapshot()` 每次投影执行 23 类全历史读取，且 `listBatches` ×4、`listPlans` ×3 重复。详见[性能基线 §2](./m8-performance-baseline.md#2-m8-debt-02--projection-读取)。

## 6. A-07 — 覆盖率与质量

### 6.1 基线

见[覆盖率基线 §3](./m8-coverage-baseline.md#3-f1-基线总览)。摘要（A-03 采集脚本纳入 Engineering 域后的最终基线）：

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Product | 76.26% | 68.73% | 76.85% | 81.96% |
| Engineering | 31.72% | 34.87% | 32.07% | 32.70% |

### 6.2 基础设施

| 项 | 状态 |
| --- | --- |
| Provider | `@vitest/coverage-v8` 4.1.12（与 vitest 精确同版本） |
| Scope Manifest | `scripts/coverage/scope.manifest.json`（132 文件 / 28 条理由化排除 / 3 条语言边界） |
| 采集 | `pnpm test:coverage` |
| 收集与分域 | `pnpm coverage:collect` |
| 基线写入 | `pnpm coverage:baseline` |
| 检查 | `pnpm coverage:check` → 基线 **PASS** |
| 范围自检 | `pnpm coverage:scope` → 无 scope problem |
| 合并 | `scripts/coverage/merge.mjs` + 8 项 Oracle |
| 工具自测 | `tests/engineering/coverage-tooling.spec.ts` — **36 tests passed** |

### 6.3 分母完整性对照

见 `evidence/m8-a/coverage/control/CONTROL.md`：未加载文件 0%、被加载后按真实执行计数、后续运行回到 0%。

### 6.4 多层采集

| 层 | 状态 |
| --- | --- |
| E1/E2（vitest） | 已接入 |
| E2P（NODE_V8_COVERAGE） | 机制可用，未接入合并 |
| E3（Chromium CDP） | **部分证明**：Chrome 158 启动 + DevTools HTTP + WebSocket 命令往返成功；`Profiler.*` 精确覆盖率序列未完成 |
| Packed Source Map | 未验证 |

### 6.5 成本

| 指标 | 普通测试 | 覆盖率测试 |
| --- | ---: | ---: |
| Wall | 28.67 s | 30.39 s |
| Peak RSS | 246.8 MB | 600.7 MB |
| 报告 | — | 18 MB |

### 6.6 测试质量

见[测试质量审计](./m8-test-quality-audit.md)：15 项风险发现、19 个候选 mutant、4 个预测在 100% 覆盖下存活。

## 7. A-08 — 平台与发布工程

见[平台与发布工程审计](./m8-platform-release-audit.md)。要点：

- 唯一有运行证据的平台是 macOS arm64 + Chrome 158（Web profile）；
- Linux 只有 CI 门禁，Windows/WSL/SSH 零证据；
- 一次发布运行打包 7 次、无 SHA-256 记录 → 已验证 Tarball ≠ 已发布 Tarball（M8-DEBT-03）；
- 18 个 `uses:` 中 17 个第三方、**0 个 SHA 固定**（M8-DEBT-04）；
- 部分发布状态不可恢复（无幂等预检、无读回、无 dispatch 回退）。

## 8. A-09 — 设计冻结

见[M8 技术设计](../architecture/m8-technical-design.md)：M8-B1/B2/B3、M8-C、M8-D、M8-E、M8-F、M8-G 设计，G8-01～09 分组，追踪矩阵与 8 项维护者待决策事项。

## 9. 工程验证

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 覆盖工具自测 | `npx vitest run tests/engineering/coverage-tooling.spec.ts` | 36/36 passed |
| Benchmark | `pnpm bench:m8` | 2/2 passed |
| 覆盖率基线检查 | `pnpm coverage:check` | **PASS** |
| 范围自检 | `pnpm coverage:scope` | OK（165 files under declared roots） |
| 全量测试（普通） | `npx vitest run` | **79 files / 637 passed / 2 env-blocked / 1 skipped**（该数值属于覆盖率运行；保存的普通运行日志为 78 / 601，见 §9.2） |
| A-03 视觉采集 | `node scripts/e2e/a03-visual-baseline.mjs native capture` | 8/8 checks；22 张截图；`VERIFIED_CLEAN` |
| A-03 视觉采集（en-US） | `A03_VARIANT=en A03_LOCALE=en-US …` | 8 张截图；`VERIFIED_CLEAN` |
| A-03 Fusion 采集 | `node scripts/e2e/a03-visual-baseline.mjs fusion fusionCapture` | 6 张截图；`VERIFIED_CLEAN` |
| A-03 Fusion packed E3 | `M7_SCENARIO=allow node scripts/e2e/m7-web.mjs` | **71/71 checks**；13 张截图；`VERIFIED_CLEAN` |
| 截图索引 | `node evidence/m8-a/native-ui/build-manifest.mjs` | **43 条，0 缺失** |
| **完整工程门禁** | `CI=true pnpm verify:all` | **本轮未执行**——只执行了 lint / typecheck / build / test / pack:check；`smoke`、`types:packed`、`smoke:packed` 未运行，因此不得宣称 `verify:all` 通过 |
| 全量覆盖率 | `npx vitest run --coverage` | 同上 + 报告；`pnpm coverage:check` = **PASS** |
| `pnpm compat:check` | 见 §10 | |
| `pnpm docs:check` | 见 §10 | |
| `pnpm lint` | 见 §10 | |
| `pnpm typecheck` | 见 §10 | |
| `git diff --check` | 见 §10 | |

### 9.1 环境阻塞项

| 测试 | 现象 | 判定 |
| --- | --- | --- |
| `e2e-process-ownership S32` | 强进程实例 ID 为 null | 外层 Sandbox 禁止读取进程创建时间 |
| `e2e-browser-lifecycle T14` | reaper 报 `RESIDUAL / no creation time proves pid` | 同上 |

环境证据：`/bin/ps` → `Operation not permitted`；`sandbox-exec` → `sandbox_apply: Operation not permitted`。

这两项**不是**本轮改动引入的回归：M7 接受基线在非嵌套环境为 603 passed / 1 skipped；本轮仅因进程身份检查不可用而失败。

### 9.2 证据身份对账（2026-12-03 补记）

保存的普通运行日志 `evidence/m8-a/coverage/vitest-plain.log`（14:50:55）为 **78 文件 / 601 passed / 2 failed / 1 skipped**；覆盖率运行日志 `vitest-coverage.log`（15:55:12）为 **79 文件 / 637 passed / 2 failed / 1 skipped**，差值来自后者包含 `tests/engineering/coverage-tooling.spec.ts`（+1 文件 / +36 用例）。因此本报告与整体报告中的 79 / 637 属于**覆盖率运行**，不是普通 `npx vitest run` 的计数。本报告保留历史数字；完整对账与 M8-A 十项证据身份维度见[证据索引 §8](./m8-evidence-index.md)。

## 10. 工作树与候选身份

| 项 | 值 |
| --- | --- |
| Base SHA | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` |
| Branch | `main` |
| 是否修改生产代码 | **否**（`packages/*/src` 未改动） |
| 是否修改 Schema / Wire | **否**（v12 / v2 / v1 不变） |
| 是否修改 DSH 依赖 | **否**（`@deepseek-ai/*` 全部保持 0.2.2-rc.5） |
| 新增 devDependency | `@vitest/coverage-v8@4.1.12` |
| Lockfile | 已更新 |
| 新增工程代码 | `scripts/coverage/{scope,collect,check,merge,vitest-coverage-options}`、`vitest.bench.config.ts`、`tests/engineering/coverage-tooling.spec.ts`、`tests/bench/*.bench.ts` |
| 删除文件 | 无（覆盖率对照实验的两个临时文件已移除） |
| 正式 Artifact | 已构建并核实（见 §10.1） |
| Commit Readiness | **READY FOR REVIEW**（未 commit / 未 push） |

### 10.1 Coverage 引入后的正式包验证

`pnpm build` exit 0、`pnpm pack:check` exit 0（"the packed artifact is complete"），随后对当前工作树实际打包：

| 项 | 本轮实测 | M7 接受基线 |
| --- | --- | --- |
| Artifact SHA-256 | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` | `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d` |
| 大小 | 476,306 B | 476,671 B |
| 成员数 | **114** | **114** |
| 运行时依赖 | 2（`@deepseek-ai/schemastery ~3.19.0`、`zod 4.6.6`） | 2 |
| peerDependencies | 34 | 34 |
| Coverage / vitest / istanbul / lcov 产物 | **无** | — |
| 绝对路径泄漏 | **无** | — |

结论：**成员集合完全一致（114/114），运行时依赖与 peer 数量不变，Coverage 插桩未进入 Tarball。** 字节差异（−365 B）由 `4c6e9ea` 文档提交修改根 `README.md` / `README.en.md` 后同步进 bundle 所解释，与 Coverage 基础设施无关。

⚠️ 因此**不得**将本轮 Tarball 与 M7 接受 Artifact 混用为同一候选身份；两者是不同源码树的产物。

## 11. External Validation

**External Validation Required = YES（范围已收窄）。**

A-03 视觉基线已在 M8-A 交付（43 条编目截图 + 8 张未编目探索帧 + D-01～D-11 差异矩阵）；SP-01 具备能力与现状证据，但**没有隔离集成 PoC**；Chromium `Profiler.*` 精确覆盖率序列未完成。因此仍需外部补跑的是：Fusion 暂停 / Recovery、Sidekick 历史、插件设置页截图；原生 Team Board（NUI-08 剩余）与原生 Plugin Settings（NUI-10）；SP-01 隔离运行 PoC；Chromium 覆盖率序列与 E2P 子进程覆盖率接入；以及在非嵌套宿主核实两项 `ps` 环境阻塞转为通过。这些不是产品缺陷，也不是环境硬阻塞（Chrome 158 与 CDP 命令往返已在本环境成功），但构成本轮证据缺口。

补跑清单与完整 Prompt 见[外部验证 Prompt](./m8-external-validation-prompt.md)。**Foundation Closure（2026-12-03 起，进行中）** 由 FC-07 重写该交接 Prompt；在 Closure 完成前，本报告不宣称 Closure 的外部验证结果。

## 12. 剩余限制（诚实记录）

1. A-03 视觉基线已交付（43 条编目截图 + 8 张探索帧）；Fusion 暂停 / Recovery、Sidekick 历史、插件设置页截图仍缺，这不是"未交付"。
2. SP-01 的 Fusion Integration PoC 未完成（只有能力与现状证据）；Final Menu Architecture 待维护者批准。
3. Chromium `Profiler.*` 精确覆盖率序列未完成；E2P 覆盖率未接入合并。
4. Projection 的 `EXPLAIN QUERY PLAN` 未取证。
5. Mutation Testing 未运行（工具未安装，且基线存在环境耦合失败）。
6. 全量测试有 2 项环境阻塞失败。
7. 覆盖率 Report 中的 `tool.vitest` 版本在首次采集时为 `unknown`（已修复读取逻辑，最终基线已含版本）。
