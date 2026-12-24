# M8-E 验收账本（Acceptance Ledger）

> 本文是 M8-E 验收条目的唯一真源。实施计划见 [M8-E plan（已归档）](../plans/completed/2026-12-13-m8-e-test-coverage-quality.md)；Findings 见 [m8-e-finding-ledger.md](./m8-e-finding-ledger.md)；证据见 [m8-e-evidence-index.md](./m8-e-evidence-index.md)。

## 入口与状态

| 项 | 值 |
| --- | --- |
| 入口 revision | `3da2a296714273a3f12dd11de0462d65e5c205a8`（`main`，clean） |
| DSH / Node / pnpm | `0.2.2-rc.5` / `v24.22.3` / `11.25.0` |
| Accepted Baseline | `scripts/coverage/baseline.accepted.json`，SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（未修改） |
| E0 sealed run | `bc26271c-9eff-413e-ab9d-3441ddc1a679`，四门 PASS，141 files / 1464 tests / 1463 passed / 1 skipped |
| 当前状态 | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-21 维护者最终签收）；证据 revision `576f602f320e608982e0bd0ab2eb0d161ef1fbcb`；联合 verify 十门全 PASS / verdict PASS / eligibility ELIGIBLE；计划已归档 `docs/plans/completed/` |

## E0 基线（用于缺口闭合判定，不是验收结论）

| 域 | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| Product（103 文件） | 9,281 / 10,995 | 7,394 / 9,264 | 1,744 / 2,012 | 8,139 / 9,161 |
| Engineering（70 文件） | 6,156 / 10,329 | 4,724 / 8,031 | 881 / 1,434 | 5,418 / 8,832 |

## 验收条目

| ID | 要求 | 权威 | 状态 |
| --- | --- | --- | --- |
| E-00 | E0 正式基线、逐文件缺口账本、质量审计刷新、所有权与任务板 | 本账本 §E0；`evidence/m8-e/e0/` | DONE |
| E-01a | 通用 Coverage Policy（里程碑无关）+ lane 合同冻结 | `policy.mjs` + `policies/m8-d.mjs`/`m8-e.mjs`；`--policy`；接口已冻结并用于 E7 | DONE |
| E-01b | 通用 `node-command` L2 工程 lane，直接 PID 准入与精确对象映射 | `layers/node-command.mjs` + lane/pids 合同 + 负向矩阵；`cwd:"."` 回归 | DONE |
| E-01c | `coverage:check --require-complete` 四指标逐文件精确 100% 门禁 | `completion.mjs` + `--require-complete` + 真实 CLI 负向测试 | DONE |
| E-01d | M8-A Bootstrap Exception 与 M8-D-FC delta 覆盖义务闭合 | Bootstrap 对象已由真实工具测试全量覆盖；D-FC 三个源文件在最终 run 中精确 100%（平台联合见 E-13，已闭合） | **PASS** |
| E-01e | Coverage 工具自身覆盖与负向验证 | 最终 formal run Engineering 76/76 files 精确 100%；35 个 coverage specs / 588 tests；E-06 F19 逐项审查，发现并修复 scope.mjs owners guard / check.mjs unmeasured guard 两个真实 regression；F18 layer extraction 反例 killed | PASS |
| E-01f | 连续 CI 强制门禁（失败不可静默放行） | `.github/workflows/ci.yml` 新增 `coverage` job（macos-latest，pinned DSH）；`gate` 要求 releases/verify/coverage 均 success；synthetic checkout 一个 uncovered branch → exit 1，完整 run → exit 0 | PASS |
| E-02 | Contracts / Domain / Persistence（含真实 SQLite）逐文件精确 100% | 最终 formal run 全部文件精确 100%；WG-02 40 files；E-06 phase 2A/2B 确认 M1/M4/M5/N1/M14/M14b/OBV-terminal/OBV-acl 全部 killed | PASS |
| E-03 | Host / Runtime / Safety（coordinator、service、支撑模块）逐文件精确 100% | 最终 formal run：coordinator/service/全部 host 文件精确 100%；service S 2572/2572、B 2180/2180、F 367/367；E-06 F12/F13/F16/F20/F21 审查 + reverse controls | PASS |
| E-04 | Client / UI 全模块逐文件精确 100%，不改变已签收 UI 合同 | 最终 formal run 全部 client 文件精确 100%；420 combined tests；F7/F10/F13 整改；F08-R1/R2/R3 killed；build/declaration gate 修复 `SidebarRightOpenTab` 泄漏 | PASS |
| E-05 | Engineering 全脚本精确 100%（含真实子进程 lane 与平台分支） | 最终 formal run Engineering 76/76 files 精确 100%；WG-05A 22 scripts、WG-05B browser/E2E、WG-05C process drivers、Python harness 5/5；E-06 F09/F10/F11/F15 审查（TOCTOU guard 恢复、browser extraction 反例 killed） | PASS（macOS） |
| E-06 | 独立测试质量审查、Mutation/负向对照、Flaky/Skip 治理 | 最终 campaign：55 base → 54 KILLED + 1 EQUIVALENT + 0 SURVIVED；M10b/M12/M12b 缺失 Oracle 经 WG-03A 返工后 recheck 3/3 KILLED；19 supplemental → 16 KILLED + 3 SUPERSEDED；13/13 historical survivors 解决；F08/F10/F11/F12/F13/F15/F16/F17/F18/F20 审查与返工；S32/S29/T11/T13/H07 bounded repetition | **PASS** |
| E-07 | Product 四项精确 100%（逐文件） | 最终 formal run `536dbc0a-8496-4633-8321-340fd14b82d7`（e8）：103 files · S 11042/11042 · B 9282/9282 · F 2039/2039 · L 9198/9198；e7 run `5c8a98d9-191e-4973-85a4-f26df8f872a7` 为历史记录，已由 e8 取代 | **PASS** |
| E-08 | Engineering 精确 100%（正式语言合同） | 最终 formal run `536dbc0a-8496-4633-8321-340fd14b82d7`（e8）：76 files · S 11125/11125 · B 8554/8554 · F 1571/1571 · L 9468/9468；Python 以 RDR-01 等价验收独立报告；e7 计数为历史记录，已由 e8 取代 | **PASS（macOS）** |
| E-09 | Incremental/Cumulative 精确 100% × 4 | 最终 formal run `536dbc0a-8496-4633-8321-340fd14b82d7`（e8）：Incremental（base `9923c0a`）S 102/102 · B 58/58 · F 7/7 · L 72/72；Cumulative（base `01ebeae`）S 5560/5560 · B 4117/4117 · F 966/966 · L 4346/4346；均 CLEAN exit 0；e7 run 与旧 changed-code 值为历史记录，已由 e8 取代 | **PASS** |
| E-10 | Historical Regression PASS（0/0/0/0，11 项精确映射） | 最终 formal run：0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact mappings；M8E-RDR-06 re-anchor + E-06 审查 | **PASS** |
| E-11 | Scope Audit 无未分类可执行源码、无未批准 Ignore/Skip | `coverage:scope`：0 domain problems / 0 audit problems；approved ignore = 0；唯一授权 skip 为 compat warn lane，Python 平台 skip 已登记 policy | **PASS** |
| E-12 | M8-D-FC delta 正式 Coverage 身份 | 三个源文件在最终 formal run 精确 100%；三平台联合身份已由 E-13 闭合 | **PASS** |
| E-13 | macOS/Linux/Windows 真实平台联合验证 | 证据 revision `576f602f…`：macOS 本地 worktree 5 lanes + GitHub Actions ubuntu-24.04 5 lanes + windows-2025 5 lanes（lane-worker 标准用户，`whoami /all` 回传）；采集自动化 `.github/workflows/evidence.yml`；win32 烧穿与 CI harness 修复见 finding-ledger F26～F30；联合 inspect/build/verify `--policy m8-e`（`576f602` 干净 eval worktree）**十门全 PASS / verdict PASS / eligibility ELIGIBLE**——matrix 15/15、platformObligations 含 win32 `CGE-ACL-CODE`、changedCode 双 CLEAN、historical 11 精确映射；证据 `evidence/m8-e/e8/`（lanes + input-all.json + inspect/build/verify logs + handoff） | **PASS** |
| E-14 | 关键安全合同 Oracle + Mutation/负向对照通过 | E-06 Phase 1/2A–2D：高风险谓词均有 killed 反例；最终全量 campaign 见 `evidence/m8-e/e06/final-campaign/` | **PASS（macOS 范围，含记录项）** |
| E-15 | `verify:all` / compat / coverage / packed / docs / diff 全部门禁 | `verify:all` exit 0；compat PASS；coverage:check PASS；coverage:gate PASS；scope OK；`docs:check` 0 errors / 0 warnings（`.work` 移出后运行）；git diff --check clean；packed gates 32/32、types:packed、smoke:packed PASS | **PASS** |
| E-16 | 100% 强制门禁在真实失败时非零退出（负向验证） | synthetic checkout：完整 → exit 0；一个 uncovered branch → exit 1 `COMPLETION-FAIL`；测试门禁独立 PASS | **PASS** |
| E-17 | 最终报告六项判定（Technical / Product / Engineering / Quality / G8-07 / Commit / M8-F） | [m8-e-final-report.md](./m8-e-final-report.md) §11 | **DONE（verdict: PASS——三平台联合证据完成，待维护者最终签收；push executed；tag/release/publish 未授权）** |

## §D-FC M8-D-FC delta 覆盖义务

| 文件 | 变更 | 覆盖状态 |
| --- | --- | --- |
| `packages/host/src/infrastructure/persistence/windows-private-acl.ts` | FC-01 原子 ACL `/restore` | E0: 44/46 st、23/25 br、40/40 ln（2 st / 2 br 缺口） |
| `packages/host/src/infrastructure/artifacts/artifact-store.ts` | FC-02 dev/ino 身份与 always-reharden | E0: 136/144 st、64/71 br、124/124 ln |
| `scripts/e2e/browser.mjs` | joined-argv `profileArgument` | E0: 1,486/1,871 st（385 缺口） |
| `scripts/e2e/m8-d-fc-queue-fifo.mjs` | FC-03 lane（Scenario Driver 分类） | 行为证据保留；不进入 Engineering 分母 |
| `tests/unit/sqlite-coverage.spec.ts`、`tests/unit/artifact-coverage.spec.ts` | FC-01/02 oracle | 已执行 |

正式三平台联合 Coverage 必须显式包含这些文件的真实对象计数；不得沿用 `9b9c064…` 的 measured PASS。

## 阻塞与裁决

- M8-E-RDR-01～05 见 [m8-e-finding-ledger.md](./m8-e-finding-ledger.md) §RDR。等待裁决只暂停依赖该裁决的任务。

## §E-09 Changed-code（最终 formal run `536dbc0a…`）

| 基线 | Statements | Branches | Functions | Lines | Verdict |
| --- | --- | --- | --- | --- | --- |
| Incremental `9923c0a…` | 102 / 102 | 58 / 58 | 7 / 7 | 72 / 72 | CLEAN (exit 0) |
| Cumulative `01ebeae7…` | 5,560 / 5,560 | 4,117 / 4,117 | 966 / 966 | 4,346 / 4,346 | CLEAN (exit 0) |

> 历史说明：e7 final run `5c8a98d9-191e-4973-85a4-f26df8f872a7` 及其旧计数（Product 103 · S 11016/11016 · B 9266/9266 · F 2037/2037 · L 9177/9177；Engineering 76 · S 11083/11083 · B 8510/8510 · F 1567/1567 · L 9431/9431；Incremental `905b5fb9…` 3085/1919/512/2362；Cumulative 5474/4065/959/4282）保留为历史记录，已由最终 e8 run `536dbc0a-8496-4633-8321-340fd14b82d7` 取代。

## §最终门禁（macOS，2026-12-13）

| 门禁 | 结果 |
| --- | --- |
| `pnpm verify:all` | **PASS**（lint/typecheck/build/test/smoke/pack/types/smoke-packed） |
| `pnpm compat:check` | **PASS** |
| `pnpm coverage:check` | **PASS**（0 regressions / 0 unverified / 11 mappings） |
| `pnpm coverage:gate` | **PASS**（Product + Engineering 逐文件四指标精确 100%） |
| `pnpm coverage:scope` | **PASS**（0 problems） |
| `git diff --check` | **clean** |
| 三平台联合 Evidence Set | **PASS / ELIGIBLE**（15 lanes @ `576f602`；联合 verify 十门全 PASS，`evidence/m8-e/e8/`） |
