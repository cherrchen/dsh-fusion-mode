# M8-A Foundation Closure — 最终独立验证证据附件

> **文档职责**：本文件是最终独立验证的**证据附件**，记录该次运行的摘要、身份、命令退出码与截图清单。M8-A 的**统一证据导航**是 [m8-evidence-index.md](./m8-evidence-index.md)；综合入口是 [M8-A 综合交付报告](./m8-a-final-report.md)；验证结论是[最终独立验证报告](./m8-a-final-independent-validation-report.md)。本文件不另立第三套证据总账，也不重复维护跨阶段身份对账。

<div align="right">

**验证源码候选**：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`
**正式 Coverage Run**：`caa03602-b465-453f-a352-ac8f347dba6a`
**报告**：[m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md)

</div>

本索引记录正式文档引用的证据路径、身份与摘要。原始日志、Coverage 报告、截图、浏览器 Profile/运行目录与临时数据库不进入 Git；它们保留在维护者控制的独立验证归档中。

> **后续状态（2026-12-03，MD-01～03）**：本索引是验证时点的证据快照。验证完成后，正式候选已由真实 CLI 接受为 **Coverage Accepted Baseline**（`scripts/coverage/baseline.accepted.json`）；M8-B1 架构调整为 **Composer Selective Native Fork**（ADR-0036）；视觉参考 = **ACCEPTED AS FOUNDATION**，最终 UI 验收延后至 M8-B。原始验证证据与摘要不改写；当前状态见[M8-A 综合交付报告 §12](./m8-a-final-report.md#12-维护者最终签收记录md-01md-06)。

## 1. 独立验证归档

原始证据保留在仓库外的维护者控制归档（不进入 Git）。**归档标识**：`external-validation-21d0272`；**归档相对根**：`external-validation-21d0272/evidence/external-validation-21d0272/`（相对于维护者外部验证工作区根目录；绝对根由维护者交接记录持有，文档不固化开发者机器路径）。按此相对根即可定位 `coverage/run-caa03602/`、`screenshots/manifest.json`、失败帧与逐命令日志。归档内相对结构：

| 路径 | 内容 |
| --- | --- |
| `REPORT.md` | 独立验证完整报告 |
| `EVIDENCE_INDEX.md` | 独立验证原始证据索引 |
| `coverage/run-caa03602/` | 原始 Run Manifest 与四份报告 |
| `coverage/baseline/` | 新正式候选副本、历史诊断候选副本、初始 baseline 副本、历史对比 JSON |
| `coverage/changed-code/` | Changed-code JSON、新缺口快照、历史缺口对比 |
| `screenshots/` | V-10 截图、manifest、失败/限制帧 |
| `sp01/` | SP-01 隔离 PoC 证据 |
| `logs/` | V-01～V-12 逐命令日志 |

## 2. 正式 Run 身份

| 项 | 值 |
| --- | --- |
| Run ID | `caa03602-b465-453f-a352-ac8f347dba6a` |
| Status | `sealed` |
| Git | `commit=21d0272…`、`dirty=false`、`statusDigest=e3b0c442…` |
| Test Execution Gate | PASS（83 files / 775 tests / 774 passed / 1 skipped / 0 failed / success true） |
| Test Suite Completeness | PASS（`full-suite`，`forwardedArgs=[]`） |
| Coverage Evidence Integrity | PASS（`usable=true`） |
| Formal Baseline Eligibility | PASS（`formal=true`） |
| Product / Engineering 文件数 | 92 / 54 |

原始报告摘要：

| 文件 | SHA-256 |
| --- | --- |
| `run-manifest.json` | `c2c28140e1396821db2159808f1a7667988d5c94697a982f771ce0cc53cf41d9` |
| `coverage-final.json` | `63ae78e1ca94a44aa1ead74683ff838adb8222b08d31f90db5fb3cd97df2cdbf` |
| `coverage-summary.json` | `f1a4d07d32e2a93bbb1fb24e12d03240a8e40a71a317847bfd216e2536efad21` |
| `lcov.info` | `9496c61acef99b77ade9f33ff07702d9a56d6cb778f4e42cb6c361fb18593261` |
| `vitest-results.json` | `2705d6abb639b659ffad86702e929e81dd924001370f9758341fc2470a7bee6f` |

## 3. 候选基线与历史

| 项 | 值 |
| --- | --- |
| 正式候选 | `scripts/coverage/baseline.candidate.json` |
| 正式候选 SHA-256 / 大小 | `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37` / 1,307,754 B |
| 正式候选 Git blob | `0e7940ab96c16006f63b2e9d12aaca1d5029fde9` |
| 历史诊断候选 | run `3c5ff8ea…`、`diagnosticOnly=true`、SHA-256 `e1e1b52e…`、1,307,672 B |
| 历史诊断候选 Git blob | `752c6dcd1cf155914d0e717e935e82727360c547`（`39ffe03…` 及此前） |
| 初始历史测量 | `scripts/coverage/baseline.json`、SHA-256 `a564e9be…`、Git blob `f3d44ca3…`（`d0ccc47…`） |
| Accepted Baseline（验证时点） | 不存在；未执行 `baseline.mjs accept`（后续 MD-01 生成 `scripts/coverage/baseline.accepted.json`） |

历史诊断 → 正式候选的逐对象差异保存在归档 `coverage/baseline/diff-historical-to-formal.json`：132 lost / 134 gained；Product 无变化；`diff-coverage.mjs` 89/89（源码变化）、`run-manifest.mjs` 1 lost、`e2e/browser.mjs` 42 lost / 45 gained。**不宣称历史零退化。**

## 4. Changed-code 与缺口快照

| 项 | 值 |
| --- | --- |
| 判定 | **UNCOVERED / exit 1** |
| Statements | 2,636 / 3,726（70.75%） |
| Branches | 1,783 / 2,961（60.22%） |
| Functions | 327 / 402（81.34%） |
| Lines | 2,335 / 3,128（74.65%） |
| 快照 | `scripts/coverage/bootstrap-exception-gaps.json` |
| 快照 SHA-256 / 大小 / blob | `ec0084962fb6365b74941369137e8bd700fa5700109b1c184401b5a5dec5d206` / 62,020 B / `19927916bbbc694444ea278e4ab48374853e795a` |
| 历史诊断快照 | run `3c5ff8ea…`、DIAGNOSTIC、61,792 B、SHA-256 `e71d3f31…`、blob `0538cd27…`（`39ffe03…` 及此前） |

## 5. 命令与退出码

| 项 | 命令 | Exit |
| --- | --- | ---: |
| V-01 | install / compat / docs / identity | 0 / 0 / 0 / 0 |
| V-02 | `pnpm test`（clean checkout 未 build） | 1（6 个 client-bundle 用例缺构建产物） |
| V-02 | `pnpm build` → `pnpm test` | 0 → 0 |
| V-03 | `node scripts/coverage/run.mjs` | 0 |
| V-04 | `collect.mjs --write-baseline` / `coverage:check` | 0 / 0（PASS-CANDIDATE） |
| V-04 | `baseline.mjs diff`（无 accepted） | 1（预期 `baseline-missing`） |
| V-05 | `coverage:diff --base d0ccc47…` | 1（UNCOVERED） |
| V-06 | denominator control | 0 |
| V-07 | Node child coverage | 0（19/19） |
| V-08 | Chromium coverage | 0（15/15） |
| V-09 | SP-01 | 0（75/75） |
| V-10 | M7 recovery / lifecycle / settings | 0 / 0 / 0（36/36、57/57、52/52） |
| V-10 | M7 tc-pause（两次） | 1（Pause 后 Resume trusted click 失败） |
| V-11 | build + pack | 0（Artifact 精确一致） |
| V-12 | `CI=true pnpm verify:all` | 0 |
| 追加 | `pnpm e2e:m6:sandbox` | 0（46/46） |
| 追加 | `git diff --check` | 0 |

## 6. V-10 截图

| 类别 | 截图 |
| --- | --- |
| 原生 Agent Team / Team Board（NUI-08） | `screenshots/native-agent-team/nui-08-native-agent-team.png` |
| 原生 Plugin Settings（NUI-10） | `screenshots/native-plugin-settings/nui-10-native-plugin-settings.png` |
| Fusion 配置页 | 同一 native Plugins 页面（manifest 条目 `fusion-plugin-config-page`） |
| Fusion Pause | `screenshots/fusion-pause/04-before-pause.png`、`05-paused.png` |
| Fusion Recovery | `screenshots/fusion-recovery/01-pending-before-restart.png`、`02-recovery-presented.png`、`03-recovery-confirmed.png` |
| Fusion Sidekick 历史 | `screenshots/fusion-history/12a-history.png`、`12b-returned-current.png` |
| 限制证据 | `screenshots/native-plugin-settings-no-plugin/`、`screenshots/fusion-pause/failure.png`、`body-on-failure.txt` |

截图 manifest 在归档 `screenshots/manifest.json`（6 个编目条目，12 张 PNG，含失败/尝试帧）。验证时点的视觉参考 = PENDING MAINTAINER REVIEW；后续 MD-03 = **ACCEPTED AS FOUNDATION**，Final UI Acceptance = **DEFERRED TO M8-B**。

## 7. Artifact 与清理

| 项 | 值 |
| --- | --- |
| Artifact SHA-256 | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` |
| 大小 / Members | 476,306 B / 114 |
| Cleanup | M7/M6/SP-01/V-06～V-08 全部 `VERIFIED_CLEAN`；Owned 临时 home 已删除；无残留 Owned 进程；未知/历史临时目录未清理 |

## 8. 状态与义务

| 项 | 状态 |
| --- | --- |
| External Validation | **PASS WITH LIMITATIONS** |
| Independent Environment Waiver | **APPROVED**（同一物理宿主，非第二台机器） |
| Formal Baseline Eligibility | **PASS** |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED** |
| Coverage Accepted Baseline | **ACCEPTED（2026-12-03，MD-01）**（验证时点为 PENDING） |
| Coverage Bootstrap Exception | **M8-A ONLY** |
| Changed-code Gate | **UNCOVERED / exit 1** |
| M8A-V10-F1 | **OPEN / TRACKED**（M8-B2 前置） |
| SP-01 Final Menu Architecture | **SUPERSEDED BY MD-02**（验证时点为 PENDING） |
| Visual Reference Acceptance | **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B**（验证时点为 PENDING） |
| M8-A Maintainer Acceptance | **ACCEPTED WITH RECORDED LIMITATIONS**（验证时点为 PENDING） |
| M8-B Authorization | **NOT AUTHORIZED** |
| G8 / Release Readiness / Version | **NOT RUN / NOT READY / v0.0.0** |
