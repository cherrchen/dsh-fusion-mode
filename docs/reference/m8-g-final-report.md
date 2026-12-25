# M8-G 最终报告（Integrated Acceptance & G8）

> 本文是 M8-G 的收尾报告，**状态：COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**。验收账本（G8-01～09 判定、完成判据、readiness verdicts）见 [m8-g-acceptance-ledger.md](./m8-g-acceptance-ledger.md)；证据导航见 [m8-g-evidence-index.md](./m8-g-evidence-index.md)；固定追踪矩阵见 [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md)；实施计划见 [M8-G 计划](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md)。
>
> **底线事实**：M8-G 在唯一最终候选 `3fd5789` 上重新采集/核实 G8-01～09 联合证据并修复文档漂移。**维护者已于 2026-12-24 验收**：M8-G = COMPLETED / MAINTAINER ACCEPTED（带记录限制），`G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）`，`G8 总体 = PASS WITH RECORDED LIMITATIONS`（不是无条件 PASS）。**没有执行任何真实发布或真实模型行为**：E4 全部 NOT RUN，真实 tag / GitHub Release / npm publish 未授权且延期，M9 未授权、延期（not in this round）。

## 1. 摘要

- 最终候选冻结为 clean `main @ 3fd5789ef1ff9533862b916408001f3e9aa90c1c`（前置 docs/acceptance 提交 `0d0b5d0…`、`014cc9c…` 均先于候选）；M8-F 已签收（COMPLETED / MAINTAINER ACCEPTED，2026-12-24）。
- 候选 CI run `51511918894` **SUCCESS**（verify×3 ubuntu-latest / macos-latest / ubuntu-22.04、releases、coverage、gate）；evidence run `51511918993` **SUCCESS**（linux-lanes + windows-lanes）。
- 三平台联合证据（15 lanes：macOS 本地 + Ubuntu 24.04 + Windows 2025 standard user lane-worker）Evidence Set ID `cca82be5330b302272c9996978b9ab21382d4402ca2e4ed5968ee938dd65f8bc`，verdict **PASS / eligibility ELIGIBLE**，十门禁（inputExecution / evidenceIntegrity / sourceIdentity / mappingCompatibility / mergeIntegrity / matrix / platformObligations / changedCode / complete / historical）**ALL PASS**。
- 本地 sealed run `008751be-c1d0-44e9-ab8c-9ff1cdb69d6c`：275 files / 3881 tests = 3880 passed / 1 skipped / 0 failed；覆盖率 exact 100%×4（Product 103 files、Engineering 92 files）；changed-code Incremental / Cumulative 均 CLEAN；Historical 映射 11 精确、regressions 0 / anomalies 0 / unresolved 0。
- G8-03 最终候选视觉 lane：109 checks / 0 failed / 0 NOT RUN，24 screenshots，artifact identical，cleanup `VERIFIED_CLEAN`；索引 `evidence/m8-g/visual-review/index.html`；**G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**（维护者审阅 24 张截图索引后签收）。
- G8-08：唯一 artifact 多层身份冻结；Fresh release rehearsal 15/15 PASS；vendor audit shipped clean（21 advisories、8 exceptions expiry 2027-06-30）；SBOM/NOTICE/workflow checker 通过；**E4 NOT RUN**。

## 2. 候选身份

| 项 | 值 |
| --- | --- |
| 最终候选源码提交 | `3fd5789ef1ff9533862b916408001f3e9aa90c1c`（clean，`main`） |
| 前置 docs/acceptance 提交 | `0d0b5d0b9c2eaf6666dd5f7c71c2eb46eda1bae8`、`014cc9c4307b7c4691ec717caf17314cbdee9ed2` |
| Runtime | DSH `0.2.2-rc.5`；Node `v24.22.3`；pnpm `11.25.0` |
| 候选 artifact（compressed） | `9cca39a8732aac60e839aa33cbe920e29ffdc55061e795f62bb57a52e134c7ca`，591022 B，127 members |
| Member manifest | `da072203f80a214fd7efcc2d5c05b2da9f2975ec5c756ef5201c8267f53d5318` |
| Uncompressed / integrity | `c52091eb80378669e6b25d472dd39e30fc5704a8eef4a5e7aa61d97bb1bf5c8c`，2578432 B；`sha512-TJOvwhi6VnitiE7YP/TbngP0g8gMS7Yo6RsYrhYxj618kMJ8mi4pxnJj5tn2Eo7CxVCbnbNXuTXZZyEn0t6Ifg==` |
| 跨平台 artifact | Linux compressed `275373b2249ef6fe0312cccd3764562186c0ced8456d52e45977872503927392`；Windows compressed `41aecd066ed93ae2a29d192021f969c0fb208e8f2e42d5f55aaf4f86022a6b44`；均 127 members / 同一 member manifest |
| 源码指纹 | product `63498a4f…`；engineering `ad7c3063…`；coverage source `fcf15026…`；test harness `ec5917c7…`；scope manifest `f6b33f40…`；scope policy `e409033d…`；scope resolved `3398e2d4…`；coverage config `d1f892b5…`；lockfile `d4d7ce2b…`；program `4b5bd34e…`（完整值见证据索引 §1） |

## 3. G8-01～09 判定表

| Gate | 判定 | Evidence Level | Runtime | Fresh / Historical | M9-only | 限制摘要 |
| --- | --- | --- | --- | --- | --- | --- |
| G8-01 功能完整性 | **PASS WITH RECORDED LIMITATION** | E1–E3 | macOS + Ubuntu 24.04 + Windows 2025 | Fresh @ `3fd5789` | 含 | AC-11、AC-16 M9-only NOT RUN；真实模型质量面 NOT RUN |
| G8-02 安全与执行权威 | **PASS WITH RECORDED LIMITATION** | E1–E3 | 三平台 lanes | Fresh @ `3fd5789` | 无 | 已批准等效安全边界与 NOT RUN 项如实记录 |
| G8-03 Native UI Conformance | **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）** | E3 | macOS 本地 Chromium（packed Host） | Fresh（artifact `9cca39a…`）；M8-B 2026-12-07 `2656ad2c` 仅 Historical | 无 | 维护者 2026-12-24 审阅 24 张截图索引并签收（PASS）；不得复用历史 M8-B 签收 |
| G8-04 性能与资源稳定性 | **PASS WITH RECORDED LIMITATION** | E1/E3 | macOS 本地 | Fresh `bench:m8`；M8-C 基准 Historical | 无 | 保留诊断 interface 限制，不把诊断 snapshot 当高频路径 |
| G8-05 平台及执行环境兼容性 | **PASS WITH RECORDED LIMITATION** | E3 | macOS + Ubuntu 24.04 + Windows 2025 | Fresh @ `3fd5789` | 无 | WSL / SSH / multi-root OUT OF SCOPE；平台 skip 全 policy 登记 |
| G8-06 持久化、迁移与生命周期 | **PASS WITH RECORDED LIMITATION** | E1–E3 | 三平台 lanes + 本地浏览器 | Fresh @ `3fd5789` | 无 | 保留 D-RDR-02/03 边界 |
| G8-07 覆盖率与测试质量 | **PASS WITH RECORDED LIMITATION** | E1/E3 | macOS sealed run + 三平台 lanes | Fresh @ `3fd5789`；mutation Historical @ `576f602` | 无 | M8-E mutation 未在最终候选重跑 |
| G8-08 发布包与供应链 | **PASS WITH RECORDED LIMITATION** | E0–E3 | macOS 本地 | Fresh 候选 artifact + Fresh rehearsal 15/15；M8-F Historical | 无 | **E4 全部 NOT RUN**；真实发布未授权 |
| G8-09 最终证据、CI 与文档一致性 | **PASS WITH RECORDED LIMITATION** | E0 | GitHub Actions + 本地 | Fresh @ `3fd5789` | 无 | 文档收尾晚于候选（docs-only）；G8-03 于 2026-12-24 视觉签收、M8-G 于 2026-12-24 验收（带记录限制） |

## 4. 关键证据

| 证据 | 结果 | 位置 |
| --- | --- | --- |
| 候选 CI / evidence | `51511918894` SUCCESS（verify×3 / releases / coverage / gate）；`51511918993` SUCCESS（linux-lanes + windows-lanes） | https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51511918894 、/51511918993 |
| 联合证据集（G8-05/07） | 15 lanes；Evidence Set ID `cca82be5…`；PASS / ELIGIBLE；十门禁 ALL PASS | `evidence/m8-g/candidate/`（`input-all.json`、`set/`、`evidence-set-inspect.log` / `-build.log` / `-verify.log`）；诊断目录 `evidence/m8-g/diag-014cc9c/` |
| sealed run | `008751be-c1d0-44e9-ab8c-9ff1cdb69d6c` — 275 files / 3880 passed / 1 skipped / 0 failed；lane 合计 macOS 3880/0/1、Linux 3875/0/6、Windows 3853/0/28 | `evidence/m8-g/candidate/set/` |
| 覆盖率 | exact 100%×4：Product 103 files（S 11042/11042、B 9282/9282、F 2039/2039、L 9198/9198）；Engineering 92 files（S 13238/13238、B 10070/10070、F 1903/1903、L 11212/11212） | `evidence/m8-g/candidate/set/coverage-final.json`、`coverage-summary.json` |
| changed-code | Incremental CLEAN（5345/5345 S、3506/3506 B、856/856 F、4217/4217 L）；Cumulative CLEAN（7733/7733 S、5652/5652 B、1303/1303 F、6137/6137 L） | `evidence/m8-g/candidate/set/changed-code.json` |
| Historical | regressions 0、unverified 0、anomalies 0、unresolved 0、exact historical mappings 11 | `evidence/m8-g/candidate/set/historical.json` |
| 其他 lanes | m7-stop 63/63、m6-sandbox 46/46、m2-cross-process 19/19、m3-lock 41/41（全平台）；Fresh m7-uninstall 159/159 checks、archive 97/97、1 N/A | `evidence/m7/uninstall-lifecycle`、`evidence/m7/archive-lifecycle`、`evidence/m8-g/lifecycle/` |
| bench | Fresh `bench:m8` 6 files / 7 tests PASS | `evidence/m8-g/bench-m8.log` |
| 发布 rehearsal | Fresh 15/15 PASS；`realBytes` SHA-256 `4d55605f2b81504ad500bc5db7e5cbf580065f034d7da453958694357b91c837` 来自 `npm pack`，**不是**候选 pnpm artifact `9cca39a…` | `evidence/m8-g/recovery-matrix/matrix.json` |
| 供应链 | vendor audit shipped clean（21 advisories、8 exceptions expiry 2027-06-30）；SBOM / NOTICE / compat / docs / workflow / security-audit PASS | 候选打包与审计日志 |
| 视觉（G8-03） | 109 checks / 0 failed / 0 NOT RUN；24 screenshots；artifact identical；cleanup `VERIFIED_CLEAN` | `evidence/m8-g/visual-review/index.html` |

## 5. 诚实的限制与边界

1. **E4 全部 NOT RUN**：真实 npmjs.com / github.com mutation、真实 tag / GitHub Release / npm publish 与真实 provenance 均未执行（未授权、延期 / DEFERRED）；本地 Verdaccio、GitHub API double 与 scripted provider 不冒充 E4。
2. **M9 未授权、延期（DEFERRED）**：AC-11、AC-16 为 **M9-only / NOT RUN**；真实模型基准、Provider/预算/阈值校准及 AC-01/02/03/04/10 的真实模型质量面未运行（not in this round）。
3. **G8-03 已签收但保留记录限制**：最终候选视觉证据齐备（109/0/0、24 screenshots、artifact identical、VERIFIED_CLEAN），维护者已于 2026-12-24 审阅 24 张截图索引并签收，G8-03 = **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**；G8 总体 = **PASS WITH RECORDED LIMITATIONS**（不是无条件 PASS），E4 仍 NOT RUN。
4. **Historical 证据**：M8-E 质量/变异（54 killed + 1 equivalent + 0 survived @ `576f602`）未在最终候选重跑，标注 **Historical**；M8-B 视觉验收（2026-12-07，artifact `2656ad2c`）仅 **Historical**（其后存在真实 UI/产品变更，不得复用）；M8-C 基准、M8-D 安全/平台/生命周期矩阵与 M8-F 机制证据均按 Historical 引用并配候选 Fresh 证据。
5. **范围外**：WSL / SSH / multi-root 保持 **OUT OF SCOPE**；D-RDR-02/03 持久化裁决边界保留；8 条审计例外于 2027-06-30 到期，未续期则门禁 fail-closed。
6. **诊断目录**：`evidence/m8-g/diag-014cc9c/` 为前置提交上的失败诊断，仅历史诊断，不参与候选判定。
7. **`realBytes` 区分**：release rehearsal 的 `realBytes`（`4d55605f…`）来自 `npm pack`，与候选 pnpm artifact（`9cca39a…`）不同，不得混用。
8. **文档收尾提交**：M8-G 文档收尾提交晚于候选 `3fd5789`（docs-only，不改变程序/测试/锁文件指纹）。

## 6. 维护者决定记录（Maintainer Decision Record，2026-12-24）

| 决定 | 结果 | 说明 |
| --- | --- | --- |
| G8-03 视觉验收 | **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）** | 维护者审阅 `evidence/m8-g/visual-review/index.html`（24 screenshots；109 checks / 0 failed / 0 NOT RUN；artifact identical `9cca39a…`；cleanup `VERIFIED_CLEAN`），视觉验收通过 |
| M8-G 最终验收 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）** | G8 总体 = PASS WITH RECORDED LIMITATIONS；G8-01/02/04/05/06/07/08/09 保留各自已记录限制 |
| 真实发布（tag / GitHub Release / npm publish） | **DEFERRED / NOT AUTHORIZED** | 不在本轮；首发 E4 取证与真实发布按发布流程另行授权 |
| M9（真实模型 / 校准 / M9-only AC） | **DEFERRED / NOT AUTHORIZED** | 不在本轮；AC-11、AC-16 等仍 M9-only NOT RUN |
| 计划归档 | **已完成** | M8-G 计划归档至 `docs/plans/completed/2026-12-24-m8-g-integrated-acceptance.md` |

## 7. Readiness Verdicts

| 能力 | Verdict | 说明 |
| --- | --- | --- |
| 机制就绪（mechanism readiness） | **ACCEPTED WITH RECORDED LIMITATIONS** | 候选机制门禁与三平台证据全绿；G8-03 已于 2026-12-24 视觉签收，M8-G 已于 2026-12-24 验收；E4 NOT RUN（无生产端真实运行） |
| 证据就绪（evidence readiness） | **ACCEPTED WITH RECORDED LIMITATIONS** | G8-03 已签收；证据集 `cca82be5…` PASS / ELIGIBLE；E4 NOT RUN；Mutation 为 Historical @ `576f602`；M9-only 未运行 |
| 发布就绪（release readiness） | **DEFERRED / NOT AUTHORIZED** | M8-G 已验收，但真实发布未授权且延期；E4 NOT RUN；首发需另行授权 |
| M8-G 退出 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）** | 维护者 2026-12-24 验收（带记录限制）；真实发布与 M9 延期（not in this round） |

## 8. 维护者签收清单（已签收）

- [x] **G8-03 视觉签收**：审阅 `evidence/m8-g/visual-review/index.html`（24 screenshots；109 checks / 0 failed / 0 NOT RUN；artifact identical `9cca39a…`；cleanup VERIFIED_CLEAN）——**PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**。
- [x] **M8-G 最终验收**：审阅 [证据索引](./m8-g-evidence-index.md)、[验收账本](./m8-g-acceptance-ledger.md)、本报告与[追踪矩阵](./m8-g-tracking-matrix.md)——**COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**。
- [x] **计划归档**：M8-G 计划已归档至 `docs/plans/completed/`。
- [ ] **真实发布授权（另行，DEFERRED）**：真实 tag / GitHub Release / npm publish 仍 **NOT AUTHORIZED**；首发 E4 按发布流程另行授权与取证。
- [ ] **M9 授权（另行，DEFERRED）**：M9 真实模型与校准未授权、未启动（not in this round）。

**当前结论**：M8-G = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**；G8-03 = **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**；G8 总体 = **PASS WITH RECORDED LIMITATIONS**；E4 NOT RUN；真实发布与 M9 未授权且延期（not in this round）。
