# M8-E 证据索引（Evidence Index）

> 本文是 M8-E 全部正式证据的导航。原始证据保存在 gitignored `evidence/m8-e/`；正式身份必须能从本索引定位并复算。最终状态：macOS 正式验收完成；Linux/Windows 平台 lane 未运行（E-13 BLOCKED）。

## E0 — Preflight & Baseline

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| 正式 sealed run manifest | `evidence/m8-e/e0/run-manifest.json` | run `bc26271c-9eff-413e-ab9d-3441ddc1a679`；commit `3da2a29…`；四门 PASS |
| 基线汇总 | `evidence/m8-e/e0/baseline-summary.json` | Product / Engineering 四指标与缺口 |
| 域汇总 | `evidence/m8-e/e0/domain-summary.json` / `.md` | 逐文件计数 |
| 逐文件缺口 | `evidence/m8-e/e0/deficits.txt` | 从 E0 `coverage-final.json` 重新计算 |
| 运行日志 | `evidence/m8-e/e0/coverage-run.log` | 141 files / 1464 tests / 1463 passed / 1 skipped |

> E0 的原始 `coverage/coverage-final.json` 被后续诊断运行覆盖；sealed manifest、coverage-summary、domain-summary 与缺口账本已单独保存，E0 身份与派生数值可复算。最终正式 run 以新身份取代 E0。

## E-01 — Coverage Governance

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| 通用 policy | `scripts/coverage/policy.mjs` + `policies/m8-d.mjs` / `m8-e.mjs` | 里程碑无关；`--policy`；归档 M8-D 默认 |
| node-command lane | `scripts/coverage/layers/node-command.mjs` + `tests/engineering/coverage-node-command.spec.ts` | 描述符、pids、直接 PID 准入、负向矩阵、`cwd:"."` 回归 |
| 100% completion gate | `scripts/coverage/completion.mjs` + `coverage:gate` | 逐 domain/file 四指标相等；真实 CLI 负向测试 |
| 历史映射 | `scripts/coverage/historical-mapping.mjs` + `historical-exceptions.json` | 11 项 DEC-B3-15 再锚定（M8E-RDR-06）；fixture 测试 |
| 工具自覆盖 | `tests/engineering/coverage-*.spec.ts` | 35 files / 588 tests；Engineering 最终 100% |
| CI gate | `.github/workflows/ci.yml` `coverage` job | sealed run + `coverage:gate`；`gate` 要求 releases/verify/coverage 均 success |
| 证据 | `evidence/m8-e/e7/formal-run-5/`、`evidence/m8-e/e7/changed-code/` | 正式 run 与 changed-code |

## E-02 — Contracts / Domain / Persistence

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Worker Handoff | `.work/m8-e/wg02/`（临时）/ 本账本 | 40 files 100%；140 tests；真实 SQLite |
| E-06 审查 | `evidence/m8-e/e06/audit-phase1.json`、`crosscheck-wg02.json`、`phase2a.json` | export-only 等价；M1/M4/M5/N1/M14/M14b/OBV-terminal/OBV-acl killed |

## E-03 — Host / Runtime / Safety

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Coordinator | `.work/m8-e/wg03a/handoff.md` | 17 specs / 389 tests；6 个 behavior-preserving helpers；100% |
| Service | `.work/m8-e/wg03b*/handoff.md`（各 Worker） | 7+7+4 specs；service 100%；archive/3 helper extractions |
| Host support | `.work/m8-e/wg03c/handoff.md` | 7 files 100%；13 exports/extractions |
| E-06 审查 | `evidence/m8-e/e06/phase2b.json`、`phase2d.json` | F12/F13/F16/F20/F21 等价 + reverse controls |

## E-04 — Client / UI

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Worker Handoff | `.work/m8-e/wg04/handoff.md` | 24 files 100%；420 combined tests；F7/F10/F13；F08-R1/R2/R3 killed |
| 生产 diff | `git diff packages/client/src/` | behavior-preserving 提取/导出；build/declaration gate 修复 |
| E-06 审查 | `evidence/m8-e/e06/phase2b.json`、`crosscheck-f08.json` | 6 文件等价；reverse controls |

## E-05 — Engineering / Platform

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Tooling Handoff | `.work/m8-e/wg05a/handoff.md` | 22 scripts 100%；3 组授权删除；TOCTOU guard 恢复 |
| Browser/E2E Handoff | `.work/m8-e/wg05b/handoff.md` | browser/cdp/session-log 等 100%；Python 5/5 |
| Process/Driver Handoff | `.work/m8-e/wg05c/handoff.md` | m2/m3/m4/m5/crash 驱动 100%；2 行 dead-code |
| E-06 审查 | `evidence/m8-e/e06/audit-phase1.json`、`phase2b.json` | F09/F10/F11/F15 |

## E-06 — Test Quality / Independent Review

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Phase 1 audit | `evidence/m8-e/e06/audit-phase1.json`、`mutants-phase1.json`、`audit-phase1b.json` | 15 findings + 30 mutants + independent recheck |
| Phase 2A-2D | `evidence/m8-e/e06/phase2a.json` … `phase2d.json`、`phase2b-controls.json`、`phase2c-controls.json`、`phase2d-controls.json` | targeted controls、F08/F10/F11/F12/F13/F15/F16/F17/F18/F19/F20 审查；逐 mutant 临时树在 `.work`，非正式证据 |
| Cross-checks | `evidence/m8-e/e06/crosscheck-f08.json`、`crosscheck-obvious.json`、`crosscheck-wg02.json` | OBV/reverse controls |
| Repetition | `evidence/m8-e/e06/repetition.json` | S32/S29/T11/T13/H07 |
| Final campaign | `evidence/m8-e/e06/final-campaign/results.json` | 冻结树 30 mutants + targeted controls |
| Flaky/skip | 本账本 §6.3 | 唯一授权 skip；timeout/isolation 修复 |

## E7 — Formal Acceptance

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| 最终 formal run | `evidence/m8-e/e7/formal-run-5/` | run `5c8a98d9-191e-4973-85a4-f26df8f872a7`；四门 PASS；collect/gate/identity |
| 独立复核 | `evidence/m8-e/e7/independent-verification.md` | 最终独立 sealed 复测（re-cut `9923c0a`；run `06b9a1fc-53a9-4f9d-83ba-8270f8556cf4`，3,393 tests）四门 PASS、179/179 逐文件 100%、5 个新 Oracle 测试通过、changed-code 与候选复现一致；上一轮 `8cbd7101…` 为 pre-re-cut |
| macOS 平台 lanes | `evidence/m8-e/e7/lanes/` | vitest `16789905…`（manifest `3214936c…`）；stop `c16577e0…`（63/63）；sandbox `be2e0f0b…`（46/46）；m2 `8818efd3…`（19/19）；m3 `d76f8222…`（41/41）；均 cleanup PASS |
| macOS Evidence Set 预检 | `evidence/m8-e/e7/input-macos.json` + `evidence-set-inspect-macos.log` | 非平台门全 PASS；darwin 全部 obligations PASS；matrix/obligations 仅因 linux/win32 缺失而 INCOMPLETE（预期负向控制） |
| Changed-code | `evidence/m8-e/e7/changed-code/incremental.json` / `cumulative.json` | 精确 100% ×4，CLEAN |
| 工程门禁 | `evidence/m8-e/e7/verify-all.log`、`coverage-check.log`、`scope.log`、`compat.log`、`docs-check.log` | 全 PASS |
| 候选 | `evidence/m8-e/platform-handoff/candidate.tgz` + `candidate-identity.json` | `170b8f2c…`，589,289 B，126 members，双 pack 一致 |
| 平台 handoff | `evidence/m8-e/platform-handoff/` | source tar + README + candidate + SHA256SUMS |
| 三平台 Evidence Set | **NOT PRODUCED** | Linux/Windows lanes 未运行；E-13 BLOCKED |
| 最终报告 | [m8-e-final-report.md](./m8-e-final-report.md) | 六项 readiness 判定 |
