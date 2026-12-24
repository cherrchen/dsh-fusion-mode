# M8-G 验收账本（Acceptance Ledger）

> 本文是 M8-G（Integrated Acceptance & G8）G8-01～09 判定与维护者签收状态的唯一真源。证据导航见 [m8-g-evidence-index.md](./m8-g-evidence-index.md)；最终报告见 [m8-g-final-report.md](./m8-g-final-report.md)；固定追踪矩阵见 [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md)；实施计划见 [M8-G 计划](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md)。
>
> **总状态（2026-12-24）**：M8-G = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**。`G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）`；`G8 总体 = PASS WITH RECORDED LIMITATIONS`。验收不等于无条件 PASS：**E4 全部 NOT RUN**；真实 tag / GitHub Release / npm publish 仍 **NOT AUTHORIZED / DEFERRED**；M9 未授权、延期（not in this round）。

## 入口与状态

| 项 | 值 |
| --- | --- |
| 最终候选源码提交 | `3fd5789ef1ff9533862b916408001f3e9aa90c1c`（clean，`main`） |
| 前置 docs/acceptance 提交 | `0d0b5d0b9c2eaf6666dd5f7c71c2eb46eda1bae8`、`014cc9c4307b7c4691ec717caf17314cbdee9ed2`（均先于候选） |
| 前置里程碑 | M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）** |
| Runtime | DSH `0.2.2-rc.5`；Node `v24.22.3`；pnpm `11.25.0` |
| 候选 artifact | compressed `9cca39a8732aac60e839aa33cbe920e29ffdc55061e795f62bb57a52e134c7ca`，591022 B，127 members，member manifest `da072203f80a214fd7efcc2d5c05b2da9f2975ec5c756ef5201c8267f53d5318` |
| 联合证据集 | Evidence Set ID `cca82be5330b302272c9996978b9ab21382d4402ca2e4ed5968ee938dd65f8bc`；15 lanes；verdict PASS / eligibility ELIGIBLE；十门禁全 PASS |
| 本地 sealed run | `008751be-c1d0-44e9-ab8c-9ff1cdb69d6c` — 275 files / 3881 tests = 3880 passed / 1 skipped / 0 failed |
| 候选 CI | run `51511918894` SUCCESS（verify×3 / releases / coverage / gate）；evidence run `51511918993` SUCCESS（linux-lanes + windows-lanes） |
| M8-G 状态 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）** |
| 授权边界 | 真实 tag / Release / publish 未授权（DEFERRED）；M9 未授权（DEFERRED，not in this round）；E4 NOT RUN |

## G8-01～09 判定

判定图例：**PASS WITH RECORDED LIMITATION** = 门禁与证据通过但存在如实登记的限制；**PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）** = 视觉证据经维护者审阅最终候选 24 张截图后签收；**G8 总体 = PASS WITH RECORDED LIMITATIONS**；不得出现无条件全 PASS。

| Gate | 判定 | Evidence Level | Runtime Environment | Fresh / Historical | M9-only | 限制与说明 |
| --- | --- | --- | --- | --- | --- | --- |
| G8-01 功能完整性 | **PASS WITH RECORDED LIMITATION** | E1–E3 | macOS 本地 + Ubuntu 24.04 + Windows 2025 | Fresh @ `3fd5789`（M1～M7 / M8-B～F 阶段验证为 Historical） | 含 M9-only 标注 | 工程套件 275 files / 3880 passed / 1 skipped / 0 failed；AC-01～24 逐项映射见追踪矩阵；**AC-11、AC-16 为 M9-only NOT RUN**，AC-01/02/03/04/10 的真实模型质量面未运行 |
| G8-02 安全与执行权威 | **PASS WITH RECORDED LIMITATION** | E1–E3 | 三平台 lanes | Fresh @ `3fd5789`（M8-D 安全矩阵为 Historical） | 无 | S-01～10 逐项映射见追踪矩阵；候选三平台安全/authority 测试全绿；已批准等效安全边界与 NOT RUN 项如实记录，不伪造 PASS |
| G8-03 Native UI Conformance | **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）** | E3 | macOS 本地 Chromium（真实 packed Host） | Fresh @ `3fd5789` artifact `9cca39a…`；M8-B（2026-12-07，`2656ad2c`）为 Historical only | 无 | 视觉 lane 109 checks / 0 failed / 0 NOT RUN，24 screenshots，artifact identical，cleanup `VERIFIED_CLEAN`；索引 `evidence/m8-g/visual-review/index.html`；维护者已于 2026-12-24 审阅 24 张截图索引并视觉签收（PASS）；不得复用历史 M8-B 签收 |
| G8-04 性能与资源稳定性 | **PASS WITH RECORDED LIMITATION** | E1/E3 | macOS 本地（Node v24.22.3） | Fresh `bench:m8` @ 候选；M8-C 基准与 M8-DEBT-01/02 关闭证据为 Historical | 无 | Fresh `pnpm bench:m8` 6 files / 7 tests PASS（`evidence/m8-g/bench-m8.log`）；M8-DEBT-01/02 已关闭；保留诊断 interface 限制——不把诊断 snapshot 当高频路径 |
| G8-05 平台及执行环境兼容性 | **PASS WITH RECORDED LIMITATION** | E3 | macOS + Ubuntu 24.04 + Windows 2025 standard user lane-worker（15 lanes） | Fresh @ `3fd5789`（M8-D/E 平台矩阵为 Historical） | 无 | Evidence Set ID `cca82be5…`；verdict PASS / ELIGIBLE；十门禁全 PASS；lane 合计 macOS 3880/0/1、Linux 3875/0/6、Windows 3853/0/28（所有 skip 均 policy 登记；`3fd5789` 登记了此前缺失的 win32 lefthook skip）；**WSL / SSH / multi-root 保持 OUT OF SCOPE** |
| G8-06 持久化、迁移与生命周期 | **PASS WITH RECORDED LIMITATION** | E1–E3 | 三平台 lanes + 本地浏览器生命周期 | Fresh @ `3fd5789`（M8-D 生命周期/存储证据为 Historical） | 无 | `m7-stop` 63/63、`m6-sandbox` 46/46、`m2-cross-process` 19/19、`m3-lock` 41/41（全平台）；Fresh `m7-uninstall` 159/159 checks、archive 97/97、1 N/A；保留 **D-RDR-02/03** 边界 |
| G8-07 覆盖率与测试质量 | **PASS WITH RECORDED LIMITATION** | E1/E3（mutation 结论为 Historical） | macOS 本地 sealed run + 三平台 lanes | Fresh @ `3fd5789`（M8-E Mutation/质量审计为 Historical @ `576f602`） | 无 | exact 100%×4：Product 103 files（S 11042/11042、B 9282/9282、F 2039/2039、L 9198/9198）、Engineering 92 files（S 13238/13238、B 10070/10070、F 1903/1903、L 11212/11212）；changed-code Incremental/Cumulative 均 CLEAN；Historical 11 精确映射、regressions 0 / anomalies 0 / unresolved 0；**M8-E Mutation（54 killed + 1 equivalent + 0 survived）为 Historical @ `576f602`，未在最终候选重跑**；无未批准 Ignore |
| G8-08 发布包与供应链 | **PASS WITH RECORDED LIMITATION** | E0–E3 | macOS 本地（Node v24.22.3） | Fresh 候选 artifact + Fresh release rehearsal 15/15（M8-F 机制证据与 15/15 矩阵为 Historical） | 无 | 唯一 artifact 多层身份（§1）；fresh release rehearsal 15/15 PASS（`evidence/m8-g/recovery-matrix/matrix.json`；`realBytes` SHA-256 `4d55605f…` 来自 `npm pack`，**不是**候选 pnpm artifact `9cca39a…`）；vendor audit shipped clean（21 advisories、8 exceptions expiry 2027-06-30）；**E4 全部 NOT RUN（未授权）**；真实 tag / Release / publish 未授权 |
| G8-09 最终证据、CI 与文档一致性 | **PASS WITH RECORDED LIMITATION** | E0 | GitHub Actions（候选提交）+ 本地 | Fresh @ `3fd5789` | 无 | 候选 CI `51511918894` / evidence `51511918993` SUCCESS；M8-G 证据索引 / 账本 / 报告 / 追踪矩阵交付；修复文档漂移（M8-F 签收状态、M8-DEBT-03、M8-E 账本数字、UI-C02 标签、技术设计阶段表）；`docs:check` / `workflow:check` / `compat:check` 通过；**限制**：M8-G 文档收尾提交晚于候选 `3fd5789`（docs-only，不影响程序/测试指纹）；G8-03 已于 2026-12-24 视觉签收、M8-G 已于 2026-12-24 验收（COMPLETED / MAINTAINER ACCEPTED，带记录限制）；验收后文档同步提交晚于候选属 docs-only |

## 完成判据清单（计划 Completion Criteria 逐条）

| # | 判据 | 状态 | 依据 |
| --- | --- | --- | --- |
| 1 | M8-F 签收记录与 plan 归档完成；M8-G 状态正确标记 | **已完成** | M8-F = COMPLETED / MAINTAINER ACCEPTED（2026-12-24）；M8-G = COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）；计划已归档至 `docs/plans/completed/2026-12-24-m8-g-integrated-acceptance.md` |
| 2 | 最终候选 commit / source 指纹 / packed artifact 身份唯一冻结；G8-01～09 Fresh 证据按计划采集或明确记录 Historical/限制/阻塞 | **已完成** | 候选 `3fd5789` clean；全部指纹与 artifact 身份见证据索引 §1；G8-01～09 均有 Fresh 或显式 Historical 记录 |
| 3 | 固定追踪矩阵覆盖 AC-01～24、S-01～10、UI-01～31、UI-C01～07、M8-DEBT-01～04、Coverage Requirements；每行含 Evidence Level、Runtime Environment、Fresh/Historical、M9-only | **已完成** | [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md) |
| 4 | 最终候选验证全部门禁与三平台联合证据满足要求（或如实报告未满足项） | **已完成（含记录限制）** | CI `51511918894` / evidence `51511918993` SUCCESS；Evidence Set `cca82be5…` PASS / ELIGIBLE；十门禁全 PASS；E4 NOT RUN 如实登记 |
| 5 | G8-03 视觉矩阵与截图索引交付，等待/获得维护者视觉签收；G8 总体由维护者签收 | **已完成（维护者视觉签收 2026-12-24）** | 视觉 lane 109/0/0、24 screenshots、artifact identical、cleanup VERIFIED_CLEAN；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS（2026-12-24 维护者验收） |
| 6 | 最终报告给出 G8-01～09 判定、M8-G readiness、诚实边界（E4 NOT RUN、真实发布未授权、M9 未授权）；无未登记漂移；docs/CI 一致 | **已完成（维护者验收 2026-12-24）** | [m8-g-final-report.md](./m8-g-final-report.md)；docs/workflow/compat 检查通过；M8-G = COMPLETED / MAINTAINER ACCEPTED（2026-12-24）；G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24） |

## Readiness Verdicts（readiness ≠ 已验证的生产行为）

| 能力 | Verdict | 诚实限定 |
| --- | --- | --- |
| 机制就绪（mechanism readiness） | **ACCEPTED WITH RECORDED LIMITATIONS** | 候选机制门禁与三平台证据全绿；G8-03 已于 2026-12-24 视觉签收，M8-G 已于 2026-12-24 验收；无生产端真实运行（E4 NOT RUN） |
| 证据就绪（evidence readiness） | **ACCEPTED WITH RECORDED LIMITATIONS** | G8-03 已于 2026-12-24 视觉签收（PASS）；证据集 `cca82be5…` PASS / ELIGIBLE；E4 全部 NOT RUN；M8-E Mutation 为 Historical @ `576f602`（未在最终候选重跑）；M9-only 项（AC-11、AC-16 等）NOT RUN；历史 UI/基准/平台证据仅按 Historical 引用 |
| 发布就绪（release readiness） | **DEFERRED / NOT AUTHORIZED** | M8-G 已验收 2026-12-24，但真实 tag / GitHub Release / npm publish 未授权且延期（not in this round）；E4 NOT RUN；8 条审计例外 2027-06-30 到期；真实发布与首发 E4 取证需另行授权 |
| M8-G 退出 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）** | 维护者 2026-12-24 决定：G8-03 视觉 PASS；M8-G 验收（带记录限制）；真实发布与 M9 延期（not in this round） |

## 维护者决定记录（Maintainer Decision Record，2026-12-24）

1. **G8-03 视觉签收：PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**。维护者审阅 `evidence/m8-g/visual-review/index.html`（24 张最终候选真实 Chromium 截图；109 checks / 0 failed / 0 NOT RUN；artifact identical `9cca39a…`；cleanup `VERIFIED_CLEAN`），视觉验收通过。
2. **M8-G 最终验收：COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**。G8 总体 = **PASS WITH RECORDED LIMITATIONS**：G8-03 视觉签收 PASS；G8-01/02/04/05/06/07/08/09 保留各自已记录限制；E4 全部 NOT RUN；M9-only NOT RUN；Historical 证据边界保留。
3. **真实发布延期（NOT AUTHORIZED / DEFERRED）**：真实 tag / GitHub Release / npm publish 与首发 E4 取证不在本轮，仍 **NOT AUTHORIZED**；授权独立于 M8-G，按发布流程另行安排。
4. **M9 延期（DEFERRED / NOT AUTHORIZED）**：M9 真实模型基准、Provider/预算/阈值校准与 M9-only AC 项（AC-11、AC-16 等）未授权、未启动，not in this round。
5. **计划归档**：M8-G 计划已归档至 `docs/plans/completed/2026-12-24-m8-g-integrated-acceptance.md`。
