# M8-E Final Report — Test Coverage & Quality Engineering

> 状态：**COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-21 维护者最终签收）。证据 revision `576f602f320e608982e0bd0ab2eb0d161ef1fbcb`；macOS 本地工作站 + GitHub Actions hosted runners（`ubuntu-24.04` / `windows-2025`）三平台 15 条 lane 全部采集于同一 revision，联合 inspect/build/verify `--policy m8-e` **十门全 PASS / verdict PASS / eligibility ELIGIBLE**。win32 不合规烧穿（9 轮真实标准用户验证，102/88 failed → 0）、覆盖率缺口闭合（四指标精确 100%）与 CI 采集自动化（`.github/workflows/evidence.yml`）均在本阶段完成。e7 时代（`9923c0a`）的"Linux/Windows 不可达"阻塞已由 CI 采集架构解除；E-13 闭合。push 已执行；计划已归档；tag / release / publish 未授权、未执行；M8-F 待维护者授权。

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

## 2. Final formal run（证据 revision `576f602`）

| 项 | 值 |
| --- | --- |
| Run manifest | `evidence/m8-e/e8/lanes/macos-vitest/run-manifest.json`；runId `536dbc0a-8496-4633-8321-340fd14b82d7`；status sealed；commit `576f602…` |
| Test execution gate | **PASS** — 260 files / 3,409 tests: 3,408 passed, 0 failed, 1 skipped |
| Test suite completeness | **PASS**（full-suite，无选择器） |
| Coverage evidence integrity | **PASS**（sealed manifest、报告摘要、映射合同） |
| Formal baseline eligibility | **PASS** |
| Completion gate (`coverage:gate`) | **PASS**（逐 domain / 逐 file，四指标精确相等） |
| Coverage gate (anti-regression) | **PASS** — 0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact historical mappings |
| Scope audit | **PASS** — 0 domain problems / 0 audit problems；approved ignore = 0 |

| 域 | 文件 | Statements | Branches | Functions | Lines |
| --- | ---: | --- | --- | --- | --- |
| Product | 103 | **11,042 / 11,042** | **9,282 / 9,282** | **2,039 / 2,039** | **9,198 / 9,198** |
| Engineering | 76 | **11,125 / 11,125** | **8,554 / 8,554** | **1,571 / 1,571** | **9,468 / 9,468** |

三平台 sealed vitest 对照（同一 revision、同一 program fingerprint `2ca3a341…`）：macOS 3,408/0/1、Linux 3,403/0/6、Windows 3,395/0/14（passed/failed/skipped；skip 全部为 policy 授权的平台差异项）。计数差全部来自平台条件 skip，非失败。

**changed-code（`576f602`）**：incremental（base `9923c0a`）**CLEAN**——11 files，102/102 statements、58/58 branches、7/7 functions、72/72 lines（正是 win32 remediation 触及的产品文件集）；cumulative（base `01ebeae`）**CLEAN**——102 files，5,560/5,560 statements、4,117/4,117 branches、966/966 functions、4,346/4,346 lines。报告：`evidence/m8-e/e8/changed-code/{incremental,cumulative}.json`。

**联合验收独立环境（2026-12-21）**：联合 inspect/build/verify 在 `576f602` 的干净 eval worktree（独立 `pnpm install` + `pnpm build`）上执行，十门全 PASS（§9）。e7 时代（`9923c0a`）的 macOS 正式 run `5c8a98d9…`（3,392 passed / 1 skipped）与独立复核 `06b9a1fc…` 为历史证据，由本轮取代——win32 remediation 合并后套件规模 3,393 → 3,409 tests。

## 2A. win32 remediation 与 CI 采集自动化（e7 → e8 的核心增量）

e7 首次真实 Windows lane 暴露系统性 win32 不合规（DEVINBOX 标准用户下 102 failed）。本阶段经 `win32-compat` 专项 9 轮烧穿至 **0 failed** 并 fast-forward 合并（`ec065c7`）：

- **产品修复**：`database.ts` own-id 进程级缓存 + Get-Process 探针链 + close 重试；`windows-private-acl.ts` DACL-only SDDL + icacls `/grant` 梯队（标准用户 7-8ms 路径替代原来每对象一次 powershell `/restore` 调用，全套件 win32 时长 2,135s → 540s）；`browser.mjs` ntdll 探针 / native argv 直读 / 250ms memo（工程工具）；`chromium-cdp.mjs` posix key。全部经真实标准用户行为证据驱动，mock 注入式回归锁定。
- **覆盖率闭合（`6fa6cb8`）**：win32-only 分支经平台注入（mockedModule / env 策略上移）覆盖，四指标精确 100%×4。
- **CI 采集自动化（`.github/workflows/evidence.yml`）**：`.github/**` 非指纹域，workflow/脚本变更不影响 program/test-harness 指纹，候选 revision 不因 harness 迭代漂移。Windows job 创建专用标准用户 `lane-worker`（runneradmin 仅建用户/工作区/回收产物），全部 collect 经 `Start-Process -Credential` 降权执行；`whoami /all` 完整回传（仅 `BUILTIN\Users` 等标准组，无 Administrators——M8-D 标准用户合同实锤）。4 轮 harness 迭代修复：bsdtar 3.8.9 无 `--force-local`（fixture 改 cwd-relative 输出）、空 `PSModulePath` 破坏 powershell autoload（harness 规范化）、Chrome 机器专属路径（`CHROME_PATH` 解析注入）、仓库目录名 anchor（clone 目标目录名）、win32 删除竞态 EPERM（`576f602` mutation-block 清理 retry）。
- **provenance 诚实性**：CI lane manifest 如实记录 `ci: true`（macOS 本地 lane 为 `ci: false`）；验证器合同不拒绝 CI 环境，e7 Linux lane 本就在云 VM 采集，hosted runner 是同类真实 Azure VM（非容器）。

## 3. Before / after（E0 → final）

| 域 | 指标 | E0 | Final | Δ |
| --- | --- | ---: | ---: | ---: |
| Product | Statements | 9,281 / 10,995 (84.41%) | 11,042 / 11,042 (100%) | +1,761 |
| Product | Branches | 7,394 / 9,264 (79.81%) | 9,282 / 9,282 (100%) | +1,888 |
| Product | Functions | 1,744 / 2,012 (86.68%) | 2,039 / 2,039 (100%) | +295 |
| Product | Lines | 8,139 / 9,161 (88.84%) | 9,198 / 9,198 (100%) | +1,059 |
| Engineering | Statements | 6,156 / 10,329 (59.60%) | 11,125 / 11,125 (100%) | +4,969 |
| Engineering | Branches | 4,724 / 8,031 (58.82%) | 8,554 / 8,554 (100%) | +3,830 |
| Engineering | Functions | 881 / 1,434 (61.44%) | 1,571 / 1,571 (100%) | +690 |
| Engineering | Lines | 5,418 / 8,832 (61.35%) | 9,468 / 9,468 (100%) | +4,050 |

说明：分母增长来自为闭合防御性分支而进行的 behavior-preserving 提取/导出（新增 helper 对象被真实测试覆盖），不是范围扩大；scope manifest 仅新增 `scripts/coverage/policies/*.mjs` 的 Engineering include（Additive Change，E-06 审查）。 e7→e8 的进一步分母增长来自 win32 remediation 的真实产品修复（`windows-private-acl.ts` grant 梯队、`database.ts` 探针链等，+26 statements），同样被真实测试覆盖。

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
| `packages/host/src/infrastructure/persistence/windows-private-acl.ts` | 53/53 S、27/27 B、4/4 F、47/47 L | CLOSED（含 ACL SDDL oracle + win32 真实 lanes；grant 梯队后计数 46→53） |
| `packages/host/src/infrastructure/artifacts/artifact-store.ts` | 144/144 S、71/71 B、21/21 F、124/124 L | CLOSED（dev/ino、always-reharden） |
| `scripts/e2e/browser.mjs` | 1,936/1,936 S、1,795/1,795 B、290/290 F、1,643/1,643 L | CLOSED（behavior-preserving extraction + win32 探针注入覆盖） |
| `scripts/e2e/m8-d-fc-queue-fifo.mjs` | Scenario Driver（不计入 Engineering） | 行为证据保留 |
| FC delta 三平台联合 | 三平台 15 lanes 全部 PASS（`576f602`） | **CLOSED** |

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

## 9. Platform evidence（三平台联合证据 — 本阶段闭合）

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| macOS arm64 | **PASS** | 5 lanes at `576f602`：vitest `536dbc0a…`（3,408 passed / 0 failed / 1 skipped，四指标精确 100%）、packed Stop 63/63、packed Sandbox 46/46、m2 19/19、m3 41/41；cleanup 全 PASS；`ci=false` |
| Linux x64 | **PASS** | 5 lanes at `576f602`，GitHub Actions `ubuntu-24.04` hosted runner（真实 Azure VM）：vitest `07fd18dc…`（3,403/0/6）、Stop 63/63、Sandbox 46/46、m2 19/19、m3 41/41；cleanup 全 PASS；sandbox enforcement `"full"` 实锤（`runtime/capture.jsonl`）；`ci=true` 如实记录 |
| Windows x64 | **PASS** | 5 lanes at `576f602`，GitHub Actions `windows-2025` hosted runner，**专用标准用户 `lane-worker` 采集**（`whoami /all` 完整回传：仅 `BUILTIN\Users` 等标准组、无 Administrators；runneradmin 未执行任何 collect）：vitest `2e93596c…`（3,395/0/14）、Stop 63/63、Sandbox 46/46、m2 19/19、m3 41/41；cleanup 全 PASS；`ci=true` 如实记录 |
| 三平台 Formal Evidence Set | **PASS / ELIGIBLE** | 15 inputs（`evidence/m8-e/e8/input-all.json`）；联合 inspect/build/verify `--policy m8-e` 在 `576f602` 干净 eval worktree 执行，**十门全 PASS** |

联合 verify 终值（2026-12-21，`evidence/m8-e/e8/evidence-set-{inspect,build,verify}-all.log`）：

| gate | outcome | | gate | outcome |
| --- | --- | --- | --- | --- |
| inputExecution | PASS | | matrix | PASS |
| evidenceIntegrity | PASS | | platformObligations | PASS |
| sourceIdentity | PASS | | changedCode | PASS |
| mappingCompatibility | PASS | | complete | PASS |
| mergeIntegrity | PASS | | historical | PASS |

- matrix：15/15 单元格 PASS（5 检查组 × 3 平台），含 win32 专属 `CGE-ACL-CODE`——`windows-private-acl.ts` 在 win32 vitest lane 53/53 语句真实覆盖（标准用户上下文）。
- changedCode：incremental / cumulative 双 CLEAN、exact 100%×4（§2）。
- historical：11 项精确历史映射复核通过。
- 跨平台候选一致性：三平台 packed candidate 的 member manifest **完全一致**（`2d18d7a5ef292cbf46cf518433c1e3883de5bbd3afe3be5abbe64b72c821234a`，126 members）；compressed 字节因平台 tar 实现差异各异（macOS `f45f8dd3…` / linux `e4019bad…` / windows `25b6e011…`），符合验证合同（比对 member manifest，不比对 compressed 字节）。
- 采集与索引明细：`evidence/m8-e/e8/lanes/README.md`；身份交接包：`evidence/m8-e/e8/handoff/`（bundle + source archive + candidate + identity，含独立复核路径）。
- 负向控制：macOS+Linux 10-lane 输入（`input-macos-linux.json`）inspect 显示非平台门全 PASS、darwin/linux obligations 全 PASS、win32 单元格全部 INCOMPLETE 且无 FAIL——证明 matrix/obligations 门对缺失平台确实不满足，15-lane PASS 不是门失效。

E-13 = **CLOSED**。

## 10. Remaining limitations / risks

1. **CI 采集 provenance**：Linux/Windows lanes 在 GitHub Actions hosted runners 采集（`ci=true`），macOS 为本地工作站（`ci=false`）——provenance 差异如实记录在 lane manifests，不构成合规差异（验证器合同不拒绝 CI 环境；e7 Linux lane 同为云 VM 先例）。hosted runner 是 ephemeral 真实 VM，非长期受控硬件。
2. **Chrome win32 路径**：win32 默认 Chrome 路径为机器专属（`C:\devin\chrome\...` 不存在于 fresh runner）；CI harness 经 `CHROME_PATH` 解析注入常规安装位置（finding ledger M8E-F27）。这是工程工具链的机器适配，非产品语义。
3. **Windows sandbox enforcement 合同**：win32 无 Linux bubblewrap 等价物，sandbox lane 在 win32 按 policy 既有记录接受平台原生边界；Linux `"enforcement":"full"` 实锤、macOS seatbelt 实锤，win32 的对应 enforcement 语义以 lane 证据为准。
4. **真实 Chromium packed source-object mapping**：browser 覆盖以 fake CDP/HTTP fixture 与真实 packed Stop/Sandbox lanes 为主；真实 packed Chromium 的 canonical mapping 按 M8-D 合同由平台 lane 提供（本轮已三平台闭合）。
5. **Mutation campaign 全量结果**：高风险谓词已逐项验证；全仓库 mutation score 不作为目标。
6. **E-01 工具行为修正**：`keyIntersectsLines` 是正确的行为修复（F17），已由 E-06 独立确认；不改变 Accepted Baseline。
7. **服务/客户端 testability extraction**：所有生产 diff 为 behavior-preserving；E-06 逐项审查；仍建议维护者在最终签收前审阅 `git diff packages/`。

## 11. Readiness verdicts

| 判定 | 结果 |
| --- | --- |
| M8-E Technical Validation | **PASS**（三平台 15-lane 联合证据，十门全 PASS） |
| Product Coverage | **PASS**（`576f602` 四指标精确 100%，三平台联合复核） |
| Engineering Coverage | **PASS**（同上） |
| Test Quality Acceptance | **PASS**（高风险谓词证据完整；final campaign 54 KILLED + 1 EQUIVALENT + 0 SURVIVED） |
| G8-07 Evidence Readiness | **READY**（三平台 Evidence Set PASS / ELIGIBLE） |
| Commit / Push Readiness | **Commit = EXECUTED；Push = EXECUTED**（win32 remediation 链 `ec065c7` → 覆盖闭合 `6fa6cb8` → tar fixture `b79823e` → EPERM retry `576f602` 均已推送 `main`；evidence/文档收尾随 `ci-evidence` 合并）；tag / release / publish 未执行、未授权 |
| M8-F Readiness | 待维护者授权（M8-E 已签收） |
| **M8-E overall** | **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-21）** |

维护者已于 2026-12-21 最终签收；tag/release/publish 未授权，M8-F 进入待维护者授权。
