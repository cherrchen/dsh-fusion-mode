# M8-A Foundation Closure — 最终独立验证报告

> **文档职责**：本文件是最终独立验证（V-01～V-12）的权威摘要。M8-A 的综合入口是 [M8-A 综合交付报告](./m8-a-final-report.md)；统一证据导航与历史身份对账见 [m8-evidence-index.md](./m8-evidence-index.md)；原始证据附件见[最终验证证据附件](./m8-a-final-independent-validation-evidence-index.md)。本文件不维护第二套状态总账。

<div align="right">

**阶段**：M8-A Foundation Closure 最终独立验证与证据归档（FC-Final）
**验证源码候选**：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`
**正式 Coverage Run**：`caa03602-b465-453f-a352-ac8f347dba6a`
**日期**：2026-12-03
**结论（验证时点）**：**External Validation = PASS WITH LIMITATIONS**；Formal Baseline Eligibility = **PASS**；Implementation Review = **ACCEPTED**；M8-A Maintainer Acceptance = **PENDING FINAL DECISIONS**

</div>

> **后续状态（2026-12-03，MD-01～03）**：本报告是最终独立验证时点的历史权威摘要，其验证结果不改写。验证完成后，维护者已接受 Coverage Accepted Baseline（`baseline.mjs accept`，run `caa03602…`）、将 M8-B1 架构调整为 **Composer Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)），并将视觉参考定为 **ACCEPTED AS FOUNDATION**、最终 UI 验收延后至 M8-B。M8-A 随后获 **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**。当前状态以[路线图](../roadmap/README.md)与[M8-A 综合交付报告 §12](./m8-a-final-report.md#12-维护者最终签收记录md-01md-06)为准。

本报告是本轮独立验证的正式摘要；原始日志、Coverage 报告、浏览器运行目录与临时 Profile 不进入 Git。机器可读证据、逐命令日志与截图索引见[证据索引](./m8-a-final-independent-validation-evidence-index.md)。

## 1. 候选与验证环境

| 项 | 值 |
| --- | --- |
| 验证源码候选 | `21d0272fd6a2beeba0c150e9f38083a86e1f9590` |
| 独立 Checkout | 独立 clean checkout；HEAD 等于验证源码候选；工作树 clean |
| Independent Checkout | **VERIFIED** |
| Non-nested Host | **VERIFIED**（`ps`、`sandbox-exec` 可用；`pnpm e2e:m6:sandbox` 46/46） |
| Separate Physical Machine | **NOT USED**（同一物理宿主上的独立实例） |
| Maintainer Environment Waiver | **APPROVED**（仅适用于本次 Foundation Closure 独立复验，不替代 M8-D） |
| Cross-platform GitHub CI | **PASS**（维护者提供：[CI Run 47101821771](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/47101821771) 五个 Job SUCCESS；三个环境均为 83 files / 774 passed / 1 skipped / 0 failed） |
| DSH / Node / pnpm | 精确 `0.2.2-rc.5` / `v24.18.0` / `11.25.0` |
| vitest / coverage | `4.1.12` / `@vitest/coverage-v8` `4.1.12` |
| Chrome | `158.0.8127.91` |
| OS / 架构 | macOS 15.8 / arm64 |

七项内容指纹（与验证源码候选 `21d0272` 一致）：

| 字段 | 值 |
| --- | --- |
| Product Source Fingerprint | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| Coverage Source Fingerprint | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件） |
| Test Harness Fingerprint | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |

> 本轮之后的文档、候选基线、Bootstrap 快照与证据索引提交只改变仓库证据材料，不改变上述源码/测试/配置内容指纹；这些后续提交不是 Coverage 的测量对象，也不是新的“验证源码候选”。

## 2. V-01～V-12 判定

| 项 | 判定 | 关键事实 |
| --- | --- | --- |
| V-01 候选与环境 | **PASS** | 独立 checkout；七指纹一致；`compat:check` / `docs:check` exit 0 |
| V-02 完整测试 | **PASS** | `pnpm build` 后 `pnpm test`：83 files / 775 tests / 774 passed / 1 skipped / 0 failed |
| V-03 正式 sealed run | **PASS** | runId `caa03602…`；`status=sealed`；四门全 PASS |
| V-04 正式候选基线 + 门禁 | **PASS** | 正式候选写入；`coverage:check` = PASS-CANDIDATE（exit 0） |
| V-05 Changed-code | **PASS WITH LIMITATIONS** | 正式 run 判定 UNCOVERED / exit 1；新缺口快照已生成；一次性例外未自行批准或扩大 |
| V-06 分母完整性 | **PASS** | 0% → 真实计数 → 回 0%，不累积 |
| V-07 Node 子进程采集 | **PASS** | 19/19；merge 完整；`VERIFIED_CLEAN` |
| V-08 Chromium 采集 | **PASS** | 15/15；Source Map 回映；`VERIFIED_CLEAN` |
| V-09 SP-01 隔离 PoC | **PASS** | 75/75；三阶段 `capturedRequests=0`；`VERIFIED_CLEAN` |
| V-10 视觉参考 | **PASS WITH LIMITATIONS** | 5 类真实截图已取得；原生无插件 Plugins 路由与 Pause→Resume 驱动有限制；最终接受待维护者 |
| V-11 Artifact | **PASS** | SHA-256 / 476,306 B / 114 members 完全一致 |
| V-12 完整门禁 | **PASS** | `CI=true pnpm verify:all` exit 0；M6 sandbox 46/46；资源 `VERIFIED_CLEAN` |

> V-02 的 clean checkout 首次执行缺少构建产物（6 个 client-bundle 用例因 `packages/bundle/lib/client.js` 不存在而失败）；按仓库 gate 顺序先 `pnpm build` 后重跑通过。外部验证执行合同已补充该前置。

## 3. 正式基线四门

| 门 | 结果 | 证据 |
| --- | --- | --- |
| Test Execution Gate | **PASS** | exit 0；83 files / 775 tests / 774 passed / 0 failed / 1 skipped / `success=true` |
| Test Suite Completeness | **PASS** | `plan.kind=full-suite`；`forwardedArgs=[]`；真实 `vitest-results.json`，摘要/解析/计数一致 |
| Coverage Evidence Integrity | **PASS** | `status=sealed`；`usable=true`；四份报告摘要校验通过 |
| Formal Baseline Eligibility | **PASS** | `formal=true`；`--verify --require-formal` → `usable: true formal: true` |

原始报告摘要（原始文件保留在独立验证归档，不进入 Git）：

| 文件 | SHA-256 |
| --- | --- |
| `run-manifest.json` | `c2c28140e1396821db2159808f1a7667988d5c94697a982f771ce0cc53cf41d9` |
| `coverage-final.json` | `63ae78e1ca94a44aa1ead74683ff838adb8222b08d31f90db5fb3cd97df2cdbf` |
| `coverage-summary.json` | `f1a4d07d32e2a93bbb1fb24e12d03240a8e40a71a317847bfd216e2536efad21` |
| `lcov.info` | `9496c61acef99b77ade9f33ff07702d9a56d6cb778f4e42cb6c361fb18593261` |
| `vitest-results.json` | `2705d6abb639b659ffad86702e929e81dd924001370f9758341fc2470a7bee6f` |

## 4. Coverage 计数

| Scope | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| Product（92 文件） | 6,993 / 9,170（76.26%） | 5,265 / 7,660（68.73%） | 1,308 / 1,702（76.85%） | 6,264 / 7,643（81.96%） |
| Engineering（54 文件） | 4,173 / 8,744（47.72%） | 3,196 / 6,761（47.27%） | 558 / 1,144（48.78%） | 3,733 / 7,480（49.91%） |

Product 与历史期望完全一致。Engineering 与历史诊断计数（4,176 / 8,743 等）不同，原因是本候选修复了 `diff-coverage.mjs` 的 DIAGNOSTIC 渲染并新增 CLI 回归测试；同时 test harness 与运行分支计数变化。差异不作为统计范围缩减。

## 5. 正式候选基线与历史对比

| 项 | 值 |
| --- | --- |
| 候选文件 | `scripts/coverage/baseline.candidate.json` |
| SHA-256 | `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37` |
| 大小 | 1,307,754 B |
| Run ID | `caa03602-b465-453f-a352-ac8f347dba6a` |
| diagnosticOnly | **false** |
| formalBaselineEligibility | **PASS** |
| Accepted Baseline（验证时点） | **不存在；未执行 `baseline.mjs accept`**（后续 MD-01 已接受，见页首说明） |

`pnpm coverage:check`：**PASS-CANDIDATE（exit 0）**；`regressions=0`、`deletedObjects=0`、`addedObjects=0`、`unverified=0`、`anomalies=0`。

历史诊断候选（run `3c5ff8ea…`，`diagnosticOnly=true`，SHA-256 `e1e1b52e…`，1,307,672 B）保留在 Git 历史中（`39ffe03…` 及此前）；新正式候选与其对比为 **132 lost / 134 gained objects**，不是历史零退化。差异：

- `scripts/coverage/diff-coverage.mjs`：源码与映射变化，89 lost / 89 gained；
- `scripts/coverage/run-manifest.mjs`：源码不变，1 个 branch lost；
- `scripts/e2e/browser.mjs`：源码不变，42 lost / 45 gained；
- Product 域无变化。

## 6. 历史对象变化有限核查

对源码不变文件中的 43 个 lost objects 做了逐项核查：

- `run-manifest.mjs` 的 1 个 lost branch 位于 `environment.ci` 的布尔表达式；新 run 使用 `CI=true`，未执行 `CI === '1'` 的另一分支。属于运行上下文差异，不涉及 Run Identity、拒绝路径或安全合同。
- `e2e/browser.mjs` 的 42 个 lost objects 集中在进程身份/父进程一致性、`ps`/`pgrep`/`lsof` 权限失败诊断、launch 失败、endpoint 释放回退、lease lineage 等**失败与清理路径**。这些路径在非嵌套宿主的新 run 中不再被环境触发，但仍由独立单元 Oracle 覆盖：`tests/unit/e2e-process-ownership.spec.ts` 的 S01–S33、`tests/unit/e2e-browser-lifecycle.spec.ts` 的 T01–T15。新 run 的完整测试门禁 83 files / 774 passed 已执行这些 Oracle。
- 未发现 Run Identity、拒绝路径、资源所有权、安全清理、Lease、Sandbox 或异常恢复的关键合同失去有效独立验证；因此不触发停止提交条件。上述对象缺口保留为 **M8-E E-01** 的覆盖率闭合义务，不新增本轮测试开发。

**PASS-CANDIDATE 只表示新报告与新候选基线一致，不表示相对旧诊断基线零退化。**

## 7. Changed-code Coverage 与 Bootstrap Exception

正式 run 的 Changed-code 判定为 **UNCOVERED / exit 1**（不是 PASS，也不是 DIAGNOSTIC）：

| 对象 | 覆盖 |
| --- | ---: |
| Statements | 2,636 / 3,726（70.75%） |
| Branches | 1,783 / 2,961（60.22%） |
| Functions | 327 / 402（81.34%） |
| Lines | 2,335 / 3,128（74.65%） |

- 新快照：`scripts/coverage/bootstrap-exception-gaps.json`，62,020 B，SHA-256 `ec0084962fb6365b74941369137e8bd700fa5700109b1c184401b5a5dec5d206`。
- 来源：正式 run `caa03602…`；`measuredFrom.verdict=UNCOVERED`、`exitCode=1`。
- 旧诊断快照（run `3c5ff8ea…`、DIAGNOSTIC、61,792 B、SHA-256 `e71d3f31…`、Git blob `0538cd27…`）保留在 Git 历史（`39ffe03…` 及此前）。
- 例外范围仍为 **M8-A Foundation Closure only**；不扩大到 M8-B～G，不降低 M8-E 四项 100% 目标，不把 UNCOVERED 改写为 PASS。新快照纳入 M8-E E-01 的闭合义务。

## 8. V-10 视觉参考与限制

截图清单见[证据索引](./m8-a-final-independent-validation-evidence-index.md)与独立归档中的 `screenshots/manifest.json`。本轮保留：

- 原生 Agent Team / Team Board（真实 scripted worker + 共享任务）；
- 原生 Plugins 页面 / Fusion 配置页（真实 native settings 页面）；
- Fusion Pause、Recovery、Sidekick 历史。

新增 Finding **M8A-V10-F1 — Pause-to-Resume Trusted Click Failure**：

- 连续两次复现；
- Resume 控件 `disabled=false`；
- 点击事件坐标 `inControls=false`；
- Root Cause = **NOT ESTABLISHED**；
- Product Defect = **NOT CONFIRMED**；
- Harness Defect = **NOT CONFIRMED**；
- 纳入 M8-B2 前置调查与回归验收；若确认生产功能缺陷，另立 Regression Finding；
- 不在本轮修复生产 UI。

同时保留两项限制：原生无插件 Plugins 页面在空 Session 中点击后未离开 composer（两次尝试）；Team Board 截图中的子智能体最终响应为 `scripted: no remaining steps`（脚本队列耗尽，不是产品 verdict）。视觉参考的最终接受仍待维护者实际查看截图。

## 9. Artifact 与资源清理

| 项 | 实测 |
| --- | --- |
| Artifact SHA-256 | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` |
| 大小 / Members | 476,306 B / 114 |
| 构造 | `pnpm build` + `pnpm pack`，与 M8-A 参考逐字节一致 |

Cleanup：M7 lifecycle / settings / recovery / tc-pause、M6 sandbox、SP-01、V-06～V-08 的 Owned browser/host/profile/lease 均为 `VERIFIED_CLEAN`；本次外部验证拥有的临时 home 已删除；未发现残留 Owned 进程；未知/历史临时目录未按名称清理、未发信号。

## 10. 剩余义务（验证时点）

1. Coverage Accepted Baseline = **PENDING MAINTAINER APPROVAL**（本报告不执行 accept；后续 MD-01 已接受）。
2. SP-01 Final Menu Architecture = **PENDING MAINTAINER APPROVAL**（后续由 MD-02 Composer Fork 取代）。
3. 视觉参考接受 = **PENDING MAINTAINER REVIEW**（后续 MD-03 = ACCEPTED AS FOUNDATION；Final UI Acceptance = DEFERRED TO M8-B）。
4. M8A-V10-F1 = **OPEN / TRACKED**（M8-B2 前置；仍然有效）。
5. Changed-code Gate = **UNCOVERED**；M8-E E-01 闭合义务保留（仍然有效）。
6. M8-A Maintainer Acceptance = **PENDING FINAL DECISIONS**（后续已签收）；M8-B = **NOT AUTHORIZED**（仍然有效）。
7. G8 = **NOT RUN**；Release Readiness = **NOT READY**；Project Version = `v0.0.0`（仍然有效）。

## 11. 证据归档

原始证据保留在维护者控制的**独立验证归档**（仓库外目录，不进入 Git）。**归档标识**：`external-validation-21d0272`；**归档相对根**：`external-validation-21d0272/evidence/external-validation-21d0272/`（相对于维护者外部验证工作区根目录；绝对根由维护者交接记录持有，文档不固化开发者机器路径）。按此相对根可定位 `REPORT.md`、`EVIDENCE_INDEX.md`、`coverage/run-caa03602/`、基线副本、Changed-code JSON、`screenshots/manifest.json`、SP-01/实验证据与逐命令日志。正式文档只记录身份、摘要与归档内相对路径；不提交原始日志、Coverage 报告、Profile、数据库或浏览器运行目录。
