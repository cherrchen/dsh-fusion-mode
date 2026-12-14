# M8-E Final Report — Test Coverage & Quality Engineering

> 状态：**BLOCKED — macOS 正式验收完成，三平台联合证据未完成**（2026-12-14）。本报告是 M8-E 的最终交付记录。维护者已授权本地 commit（`7276f24a8d9f41b11ebf5990f95b5922d44968ee` + `9923c0abddda3d3d5a70a58616fe820df2d55dc8`）；push / tag / release / publish 未执行，不进入 M8-F。Linux/Windows 真实环境在本会话不可达（无主机/VM），E-13 保持 BLOCKED；其余本地义务已闭合。

## 1. Entry & baseline

| 项 | 值 |
| --- | --- |
| Entry revision | `3da2a296714273a3f12dd11de0462d65e5c205a8`（`main`，clean at start） |
| Working tree | uncommitted M8-E changes (production + tests + coverage tooling) |
| DSH / Node / pnpm | `0.2.2-rc.5` / `v24.22.3` / `11.25.0` |
| Accepted Baseline | `scripts/coverage/baseline.accepted.json`，SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（未修改） |
| E0 sealed run | `bc26271c-9eff-413e-ab9d-3441ddc1a679`，141 files / 1464 tests / 1463 passed / 1 skipped，四门 PASS |
| E0 Product | 103 files · S 9,281/10,995 · B 7,394/9,264 · F 1,744/2,012 · L 8,139/9,161 |
| E0 Engineering | 70 files · S 6,156/10,329 · B 4,724/8,031 · F 881/1,434 · L 5,418/8,832 |

## 2. Final formal run (macOS)

| 项 | 值 |
| --- | --- |
| Run manifest | `evidence/m8-e/e7/formal-run-5/run-manifest.json`；runId `5c8a98d9-191e-4973-85a4-f26df8f872a7`；status sealed；commit `9923c0a…`（evidence revision；入口基线 `3da2a29…`） |
| Test execution gate | **PASS** — 260 files / 3,393 tests: 3,392 passed, 0 failed, 1 skipped |
| Test suite completeness | **PASS**（full-suite，无选择器） |
| Coverage evidence integrity | **PASS**（sealed manifest、报告摘要、映射合同） |
| Formal baseline eligibility | **PASS** |
| Completion gate (`coverage:gate`) | **PASS**（逐 domain / 逐 file，四指标精确相等） |
| Coverage gate (anti-regression) | **PASS** — 0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact historical mappings |
| Scope audit | **PASS** — 0 domain problems / 0 audit problems；approved ignore = 0 |

| 域 | 文件 | Statements | Branches | Functions | Lines |
| --- | ---: | --- | --- | --- | --- |
| Product | 103 | **11,016 / 11,016** | **9,266 / 9,266** | **2,037 / 2,037** | **9,177 / 9,177** |
| Engineering | 76 | **11,083 / 11,083** | **8,510 / 8,510** | **1,567 / 1,567** | **9,431 / 9,431** |

**最终独立复核（2026-12-14，re-cut `9923c0a`）**：独立 Integration/Verification Worker 在 `9923c0a` 的隔离 worktree 中重新执行 sealed 全量 run（`06b9a1fc-53a9-4f9d-83ba-8270f8556cf4`；260 files / 3,393 tests：3,392 passed / 1 skipped），四门 PASS；Product/Engineering 与上表完全一致，179/179 file entry 精确 100%；`coverage:check --require-complete` PASS（0 completion problems / 0 regressions / 0 unverified / 11 exact mappings / 0 unresolved）；5 个新 Oracle 测试通过；changed-code 两 base CLEAN，候选双 pack 与 `170b8f2c…` 一致；`verify:all`、compat、scope、docs、diff 全部通过；macOS Evidence Set 预检的非平台门与 darwin obligations 全 PASS。上一轮 `8cbd7101…` 是 pre-re-cut（`0ac93f76…` / harness `43167121…`）的独立复核，已被本轮取代。报告见 `evidence/m8-e/e7/independent-verification.md`。

## 3. Before / after（E0 → final）

| 域 | 指标 | E0 | Final | Δ |
| --- | --- | ---: | ---: | ---: |
| Product | Statements | 9,281 / 10,995 (84.41%) | 11,016 / 11,016 (100%) | +1,735 |
| Product | Branches | 7,394 / 9,264 (79.81%) | 9,266 / 9,266 (100%) | +1,872 |
| Product | Functions | 1,744 / 2,012 (86.68%) | 2,037 / 2,037 (100%) | +293 |
| Product | Lines | 8,139 / 9,161 (88.84%) | 9,177 / 9,177 (100%) | +1,038 |
| Engineering | Statements | 6,156 / 10,329 (59.60%) | 11,083 / 11,083 (100%) | +4,927 |
| Engineering | Branches | 4,724 / 8,031 (58.82%) | 8,510 / 8,510 (100%) | +3,786 |
| Engineering | Functions | 881 / 1,434 (61.44%) | 1,567 / 1,567 (100%) | +686 |
| Engineering | Lines | 5,418 / 8,832 (61.35%) | 9,431 / 9,431 (100%) | +4,013 |

说明：分母增长来自为闭合防御性分支而进行的 behavior-preserving 提取/导出（新增 helper 对象被真实测试覆盖），不是范围扩大；scope manifest 仅新增 `scripts/coverage/policies/*.mjs` 的 Engineering include（Additive Change，E-06 审查）。

## 4. E-01～E-06 交付与审查

| Worker | 交付 | 独立审查 / 返工 |
| --- | --- | --- |
| E-01 (WG-01 + WG-01B) | 通用 policy、`node-command` lane、`coverage:gate`、completion gate、负向矩阵、hermetic evidence-set、CI gate；coverage 工具与 layers 全部诊断 100% | E-06 F17（真实 comparator 缺陷修复，14,765 sampled differences）、F18（layer extraction 等价，4 反例 killed）、F19（defensive deletions：2 个真实 regression 被 E-06 发现并恢复 guard；其余逐项证明不可达） |
| E-02 (WG-02) | Contracts/Domain/Persistence 40 files 100%；M1/M4/M5/N1/M14/M14b/OBV-terminal/OBV-acl 全部 killed | E-06 phase 2A/2B：export-only 等价；WG02-01/02/03 整改（literal lifecycle、ACL SDDL、pre-v7 uniqueness） |
| E-03 (WG-03A/03B/03C/03B-2/3/4) | coordinator 100%（17 specs / 389 tests）；service 100%（S 2572/2572、B 2180/2180、F 367/367，integrated set）；host support 7 files 100%；E-06 oracles M7/N2/N5/N6/M10/M10b/M13/N3/M12 | E-06 F12/F13/F16/F20/F21：6 个 coordinator helper、7 个 host helper、service republish/3 个 service helper 均行为保持；reverse controls killed；`resolveInstalledVersion` eager-root 被 E-06 发现并改为 lazy |
| E-04 (WG-04) | 24 client files 100%（420 combined tests）；F7/F10/F13 整改；F08-R1/R2/R3 killed | E-06 F08 审查：6 个文件 behavior-preserving；F15 声明泄漏由 build gate 发现并修复（`unknown` + 内部 cast） |
| E-05 (WG-05A/B/C) | 22 build/pack/docs/compat/release scripts 100%；browser/cdp/session-log/packed/reap/drive-a03/a03-visual 100%；m2/m3/m4/m5/crash drivers 100%；Python harness 5/5 | E-06 F09/F10/F11/F15：2 行 dead-code 删除 + 3 组授权删除；TOCTOU guard 被 E-06 要求恢复为 helper；browser extraction 反例 killed；Python 分支表真实执行 |
| E-06 (WG-06) | Phase 1：30 mutants（17 killed / 13 survived at HEAD）+ 15 findings + 25 weak-oracle controls；Phase 2A：12 targeted controls 全部 killed；Phase 2B/2C/2D：F08/F10/F11/F12/F13/F15/F16/F17/F18/F20 审查 + 反例；final campaign 55 → 54 KILLED + 1 EQUIVALENT + 0 SURVIVED（3 缺失 Oracle 返工后 killed）；repetition S32/S29/T11/T13/H07 | 见 `evidence/m8-e/e06/`、`final-campaign/`、`docs/reference/m8-e-finding-ledger.md` |

## 5. M8-D-FC delta 覆盖义务

| 文件 | 最终计数 | 状态 |
| --- | --- | --- |
| `packages/host/src/infrastructure/persistence/windows-private-acl.ts` | 46/46 S、25/25 B、4/4 F、40/40 L | CLOSED（含 ACL SDDL oracle） |
| `packages/host/src/infrastructure/artifacts/artifact-store.ts` | 144/144 S、71/71 B、21/21 F、124/124 L | CLOSED（dev/ino、always-reharden） |
| `scripts/e2e/browser.mjs` | 1,898/1,898 S、1,759/1,759 B、286/286 F、1,610/1,610 L | CLOSED（behavior-preserving extraction） |
| `scripts/e2e/m8-d-fc-queue-fifo.mjs` | Scenario Driver（不计入 Engineering） | 行为证据保留 |
| FC delta 三平台联合 | macOS 已入正式 run；Linux/Windows 未运行 | **BLOCKED（E-13）** |

## 6. Test quality / mutation

- 高风险谓词反向对照：admission 7 条拒绝路径、Stop/epoch/queue、approval 完整性、recovery 资格、effect 原子性、acceptance 资格、evidence causality、process ownership。
- E-06 phase 1：30 mutants，17 killed / 13 survived；13 survivors 分为缺失 Oracle（M1/M4/M5/M7/M10/M12/M13/N1/N2/N3/M14b）与冗余 guard 等价（M12/M12b）。
- E-06 phase 2A：M1、M4、M5、N1、M14、M14b、OBV-terminal-drop-cancelled、OBV-acl-everyone、F08-R1/R2/R3a/R3b **全部 KILLED**。
- E-06 phase 2B：F15 pending/finish 反例、F16 cursor/proof 反例、F13 helper 反例均 KILLED；`communication-first` survivor 已由两行 cursor 测试杀死。
- **最终冻结树 campaign（2026-12-14）**：55 base mutants → **54 KILLED + 1 EQUIVALENT + 0 SURVIVED**；M10b/M12/M12b 先被判为缺失 Oracle，WG-03A 新增 5 个测试后 recheck 全部 KILLED；19 supplemental → 16 KILLED + 3 SUPERSEDED；13/13 historical survivors 解决。证据：`evidence/m8-e/e06/final-campaign/results.json`、`recheck.json`、`report.md`。不要求全仓库 mutation score 100%，要求高风险谓词有可重复证据。
- Flaky/skip：1 个授权 skip（compat warn 模式）；Linux/Windows 的 macOS-only Python suite 以 policy skip 登记；E-06 的 S32/S29/T11/T13/H07 bounded repetition 通过。

## 7. M8-E-RDR 决策

| ID | 决定 |
| --- | --- |
| M8E-RDR-01 | Python 脚本采用等价行为/分支验收（macOS 真实进程 + stub libproc 分支表），不并入 V8 百分比 |
| M8E-RDR-02 | 不新增 Stryker；受控错误实现 + 独立 Oracle + 反向对照 |
| M8E-RDR-03 | 批准通用 policy + `coverage:check --require-complete` + CI 100% 硬门禁 |
| M8E-RDR-04 | 后代进程/生成代码/未证明归属的 Chromium packed 对象保留 UNVERIFIED，不推测为覆盖 |
| M8E-RDR-05 | 默认零产品语义变更；真实缺陷需复现 + 最小整改 + 独立审查 + 回归 |
| M8E-RDR-06 | 批准将同一 11 项 DEC-B3-15 历史映射再锚定到新 stats.ts 坐标（无新增豁免、不改 Accepted Baseline） |

## 8. CI 门禁

`package.json`：
```json
"coverage:gate": "node scripts/coverage/check.mjs --policy m8-e --require-complete"
```
`.github/workflows/ci.yml` 新增 `coverage` job（macos-latest，pinned DSH）：
1. `pnpm install --frozen-lockfile`
2. `pnpm compat:check`
3. `pnpm build`
4. `pnpm test:coverage`（sealed full-suite）
5. `pnpm coverage:gate`

`gate` job 现在要求 `releases`、`verify`、`coverage` 三者均 `success`；coverage 失败不能静默放行。负向验证：synthetic checkout 中一个 uncovered branch 使 `coverage:gate` exit 1（`COMPLETION-FAIL`），完整 run exit 0（`PASS-CANDIDATE`），测试执行门禁仍独立 PASS。

## 9. Platform evidence

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| macOS arm64 | **PASS** | 正式 sealed run + `coverage:gate` + `verify:all`；证据 Set 的 macOS 五条 lane：vitest `16789905…`、packed Stop `c16577e0…`（63/63）、packed Sandbox `be2e0f0b…`（46/46）、m2 `8818efd3…`（19/19）、m3 `d76f8222…`（41/41），cleanup 全 PASS |
| Linux x64 | **NOT RUN** | 本会话无 Linux 主机/VM；handoff 已准备 |
| Windows x64 | **NOT RUN** | 本会话无 Windows 主机/VM；handoff 已准备 |
| 三平台 Formal Evidence Set | **NOT PRODUCED** | macOS 预检：非平台门全 PASS、darwin obligations 全 PASS；matrix/obligations 仅因 linux/win32 缺失而 INCOMPLETE（预期负向控制），见 `evidence/m8-e/e7/evidence-set-inspect-macos.log` |

平台 handoff：`evidence/m8-e/platform-handoff/`（source tar + README + 预期命令/回传格式）。E-13 = **BLOCKED**，不是 PASS。

## 10. Remaining limitations / risks

1. **三平台联合证据缺失**：Linux/Windows lanes 未运行；E-13、G8-07 不能判 PASS。
2. **真实 Chromium packed source-object mapping**：本轮 browser 覆盖以 fake CDP/HTTP fixture 与既有 packed Stop/Sandbox lanes 为主；真实 packed Chromium 的 canonical mapping 仍按 M8-D 合同由平台 lane 提供。
3. **Mutation campaign 全量结果**：高风险谓词已逐项验证；全仓库 mutation score 不作为目标。
4. **E-01 工具行为修正**：`keyIntersectsLines` 是正确的行为修复（F17），已由 E-06 独立确认；不改变 Accepted Baseline。
5. **服务/客户端 testability extraction**：所有生产 diff 为 behavior-preserving；E-06 逐项审查；仍建议维护者在最终签收前审阅 `git diff packages/`。

## 11. Readiness verdicts

| 判定 | 结果 |
| --- | --- |
| M8-E Technical Validation | macOS **PASS**；三平台 **INCOMPLETE** |
| Product Coverage | **PASS（macOS formal run；三平台联合待外部）** |
| Engineering Coverage | **PASS（macOS formal run；三平台联合待外部）** |
| Test Quality Acceptance | **PASS**（高风险谓词证据完整；final campaign 54 KILLED + 1 EQUIVALENT + 0 SURVIVED；3 个缺失 Oracle 经返工后 killed；残余文本断言清理为 follow-up） |
| G8-07 Evidence Readiness | **NOT READY**（三平台 Evidence Set 未生成） |
| Commit / Push Readiness | **Commit = EXECUTED（`7276f24a…` implementation + `9923c0a…` docs/evidence revision）；Push = NOT EXECUTED / NOT AUTHORIZED**；tag / release / publish 未执行 |
| M8-F Readiness | **BLOCKED**（M8-E 未正式完成） |
| **M8-E overall** | **BLOCKED — macOS obligations complete, platform obligations open** |

停止并等待维护者审查；不 push/归档计划/改版本/tag/release/publish，不进入 M8-F。
