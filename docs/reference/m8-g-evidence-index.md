# M8-G 证据索引（Evidence Index）

> 本文是 M8-G（Integrated Acceptance & G8）全部证据的唯一导航。验收账本见 [m8-g-acceptance-ledger.md](./m8-g-acceptance-ledger.md)；最终报告见 [m8-g-final-report.md](./m8-g-final-report.md)；固定追踪矩阵见 [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md)；实施计划见 [M8-G 计划](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md)；合同权威见 [M8 技术设计 §G](../architecture/m8-technical-design.md#g-integrated-verification--g8-0109)。
>
> **状态（2026-12-24）**：M8-G = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24，带记录限制）**；`G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）`；`G8 总体 = PASS WITH RECORDED LIMITATIONS`。M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**。真实发布与 M9 仍 **NOT AUTHORIZED / DEFERRED**（not in this round）；E4 全部 NOT RUN。
>
> **证据等级总原则**：E4（npmjs.com / github.com 真实 mutation 与真实模型/生产验证）在 M8-G **全部 NOT RUN**——真实 tag / Release / publish 未授权，M9 未启动。任何条目不得把本地 registry、API double 或 scripted provider 冒充真实生产行为。

## 1. 候选身份（唯一最终候选）

| 项 | 值 |
| --- | --- |
| 最终候选源码提交 | `3fd5789ef1ff9533862b916408001f3e9aa90c1c`（clean，`main`） |
| 前置 docs/acceptance 提交 | `0d0b5d0b9c2eaf6666dd5f7c71c2eb46eda1bae8`、`014cc9c4307b7c4691ec717caf17314cbdee9ed2`（均先于候选） |
| Runtime | DSH `0.2.2-rc.5`；Node `v24.22.3`；pnpm `11.25.0` |
| Artifact（候选 tarball） | compressed SHA-256 `9cca39a8732aac60e839aa33cbe920e29ffdc55061e795f62bb57a52e134c7ca`，591022 B，127 members |
| Member manifest | `da072203f80a214fd7efcc2d5c05b2da9f2975ec5c756ef5201c8267f53d5318` |
| Uncompressed / integrity | SHA-256 `c52091eb80378669e6b25d472dd39e30fc5704a8eef4a5e7aa61d97bb1bf5c8c`，2578432 B；SHA-512 `sha512-TJOvwhi6VnitiE7YP/TbngP0g8gMS7Yo6RsYrhYxj618kMJ8mi4pxnJj5tn2Eo7CxVCbnbNXuTXZZyEn0t6Ifg==` |
| 跨平台 artifact 同一性 | Linux compressed `275373b2249ef6fe0312cccd3764562186c0ced8456d52e45977872503927392`；Windows compressed `41aecd066ed93ae2a29d192021f969c0fb208e8f2e42d5f55aaf4f86022a6b44`；三者均 127 members / 同一 member manifest |

### 源码身份指纹

| 域 | SHA-256 |
| --- | --- |
| product | `63498a4f37efc51a5e76709b880645009435578415de8afb168503da15b3e2c7` |
| engineering | `ad7c3063615c6bb043a3833bdf87d48cfbe8f907b10954d0d011588dbdf45d4f` |
| coverage source | `fcf150263985790bd3bb28f6e31aa2abdd9eeaf353b069c8e51e7660f281256d` |
| test harness | `ec5917c7932253d893c0834fc6c1943d6b903b666452d4a5d024da182d0687ac` |
| scope manifest | `f6b33f406e508ab005a4306da6fbc1e308fd4bb3ccfd3977991bf8c9d9ce0ffb` |
| scope policy | `e409033d32d1df2d960be523d8387340579bdf87689b203d03491106a0daa95f` |
| scope resolved | `3398e2d457c40a26d9d8b2d2d4d3cab6103fcb3ce0d73ceb2d51de6dbb7c79a3` |
| coverage config | `d1f892b50dd97ba5aff4703c821915da11c04178eae58f82ef9681d8b25589d8` |
| lockfile | `d4d7ce2b240734ccd257699c074d42ff5c88df502696b4d35b56b68041bfbfb5` |
| program | `4b5bd34eaa5feb88e2746006ebd2287b6518ac434a0a055e9c740e14d07f5257` |

## 2. 证据等级定义（E0–E4）

| Level | 定义 | M8-G 实际产出 | 状态 |
| --- | --- | --- | --- |
| E0 | 静态配置、只读 reconnaissance、文档/CLI 事实 | 候选冻结、fingerprint、scope/policy/config、workflow checker、SBOM/NOTICE/audit 静态检查 | 已产出 |
| E1 | pure function / virtual adapter unit tests | 工程套件内全部纯核与适配器分支测试（含 100% 覆盖要求域） | 已产出 |
| E2 | 本地 HTTP API double（真实客户端，服务端语义由测试实现） | GitHub Release API double（draft/asset/state 语义）；M8-F 继承 | 已产出 |
| E3 | 独立进程 end-to-end：真实 tarball、真实 Host/Chromium、真实三平台 lane、离线 Verdaccio + fault proxy | 三平台 15-lane 联合证据、视觉矩阵、生命周期、bench、packed gates、恢复矩阵 15/15 | 已产出 |
| E4 | npmjs.com / github.com 真实 mutation 与真实模型/生产验证 | **无** | **NOT RUN（未授权）** |

## 3. G8-01～09 证据总表

| Gate | Fresh 证据（候选 `3fd5789` 或其 artifact） | 位置（本地，不入库） | 等级 | Runtime | Historical 引用（仅历史） |
| --- | --- | --- | --- | --- | --- |
| G8-01 功能完整性 | 工程套件 275 files / 3881 tests（3880 passed / 1 skipped / 0 failed）；packed gates 与关键回归随候选全绿；AC-01～24 逐项映射见追踪矩阵 | `evidence/m8-g/candidate/`、`evidence/m8-g/candidate/input-all.json` | E1–E3 | macOS 本地 + Ubuntu 24.04 + Windows 2025（lane-worker） | M1～M7 / M8-B～F 阶段验证（Historical）；M9-only 项（AC-11、AC-16 及真实模型质量面）标注 NOT RUN |
| G8-02 安全与执行权威 | S-01～10 逐项映射见追踪矩阵；安全/authority 测试在候选三平台 lanes 全绿；已批准等效安全边界与 NOT RUN 项如实记录 | `evidence/m8-g/candidate/`、`evidence/m8-g/candidate/lanes/` | E1–E3 | 同上 | M8-D 安全矩阵与等效安全边界（Historical） |
| G8-03 Native UI Conformance | **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）** — 最终候选 packed Host + Chromium 视觉矩阵：109 checks / 0 failed / 0 NOT RUN，24 screenshots，artifact identical `9cca39a…`，cleanup `VERIFIED_CLEAN`；维护者已于 2026-12-24 审阅截图索引并签收；索引 `evidence/m8-g/visual-review/index.html` | `evidence/m8-g/visual-review/` | E3 | macOS 本地 Chromium（真实 packed Host） | M8-B 视觉签收（2026-12-07，artifact `2656ad2c`）仅历史，不用于最终候选 Fresh 通过 |
| G8-04 性能与资源稳定性 | 候选 `pnpm bench:m8`：6 files / 7 tests PASS；资源稳定性证据与 M8-C M8-DEBT-01/02 关闭证据交叉引用，保留诊断 interface 限制 | `evidence/m8-g/bench-m8.log` | E1/E3 | macOS 本地（Node v24.22.3） | M8-C 基准与 M8-DEBT-01/02 关闭证据（Historical） |
| G8-05 平台及执行环境兼容性 | 三平台联合证据 15 lanes（macOS 本地 + Ubuntu 24.04 + Windows 2025）；Evidence Set ID `cca82be5330b302272c9996978b9ab21382d4402ca2e4ed5968ee938dd65f8bc`，verdict PASS / eligibility ELIGIBLE，十门禁全 PASS；平台 skip 全部 policy 登记（候选 `3fd5789` 登记了此前缺失的 win32 lefthook skip） | `evidence/m8-g/candidate/input-all.json`、`evidence/m8-g/candidate/set/`、`evidence-set-inspect.log` / `evidence-set-build.log` / `evidence-set-verify.log` | E3（本地与 CI 真实 runner） | macOS + Ubuntu 24.04 + Windows 2025 standard user lane-worker | M8-D/E 平台矩阵（Historical） |
| G8-06 持久化、迁移与生命周期 | `m7-stop` 63/63、`m6-sandbox` 46/46、`m2-cross-process` 19/19、`m3-lock` 41/41（全部全平台）；Fresh `m7-uninstall` 159/159 checks、archive 97/97、1 N/A；保留 D-RDR-02/03 边界 | `evidence/m8-g/lifecycle/uninstall-lifecycle/`、`evidence/m8-g/lifecycle/archive-lifecycle/`、`evidence/m7/uninstall-lifecycle`、`evidence/m7/archive-lifecycle`、lanes | E1–E3 | 三平台 lanes + 本地浏览器生命周期 | M8-D 生命周期/存储证据（Historical） |
| G8-07 覆盖率与测试质量 | clean sealed run `008751be-c1d0-44e9-ab8c-9ff1cdb69d6c`（3880 passed / 1 skipped / 0 failed）；exact 100%×4：Product 103 files（S 11042/11042、B 9282/9282、F 2039/2039、L 9198/9198）、Engineering 92 files（S 13238/13238、B 10070/10070、F 1903/1903、L 11212/11212）；Scope Audit / changed-code CLEAN（见 §5）；Historical 11 精确映射、regressions 0、anomalies 0、unresolved 0 | `evidence/m8-g/candidate/set/formal-evidence-set.json`、`coverage-final.json`、`coverage-summary.json`、`changed-code.json`、`historical.json` | E1/E3 | macOS 本地 sealed run + 三平台 lanes | M8-E Mutation：54 killed + 1 equivalent + 0 survived（@ `576f602`，未在最终候选重跑）；M8-E 质量审计 |
| G8-08 发布包与供应链 | 唯一 artifact 身份（§1）；`pack:check` / `types:packed` / `smoke:packed` 随候选通过；fresh release rehearsal 15/15 PASS；vendor audit shipped clean（21 advisories、8 exceptions expiry 2027-06-30）；SBOM/NOTICE/workflow checker/compat/docs PASS | `evidence/m8-g/recovery-matrix/matrix.json` | E0–E3 | macOS 本地（Node v24.22.3） | M8-F 机制证据与 15/15 矩阵（Historical） |
| G8-09 最终证据、CI 与文档一致性 | 候选 CI run `51511918894` SUCCESS、evidence run `51511918993` SUCCESS；M8-G 证据索引 / 验收账本 / 最终报告 / 追踪矩阵；文档漂移修复；`docs:check` / `workflow:check` / `compat:check` | 本文档、`m8-g-acceptance-ledger.md`、`m8-g-final-report.md`、`m8-g-tracking-matrix.md` | E0 | GitHub Actions（候选提交）+ 本地 | 阶段索引/报告（Historical） |

## 4. 联合证据集（G8-05 / G8-07）

| 项 | 值 |
| --- | --- |
| 范围 | 15 lanes：macOS 本地 + Ubuntu 24.04 + Windows 2025 standard user lane-worker |
| Evidence Set ID | `cca82be5330b302272c9996978b9ab21382d4402ca2e4ed5968ee938dd65f8bc` |
| Verdict / Eligibility | **PASS / ELIGIBLE** |
| 十门禁 | `inputExecution`、`evidenceIntegrity`、`sourceIdentity`、`mappingCompatibility`、`mergeIntegrity`、`matrix`、`platformObligations`、`changedCode`、`complete`、`historical` — **ALL PASS** |
| 本地 sealed run | `008751be-c1d0-44e9-ab8c-9ff1cdb69d6c` — 275 files / 3881 tests = 3880 passed / 1 skipped / 0 failed |
| Lane 合计（passed / failed / skipped） | macOS 3880/0/1；Linux 3875/0/6；Windows 3853/0/28（所有 skip 均 policy 登记；候选 `3fd5789` 登记了此前缺失的 win32 lefthook skip） |
| 证据日志 | `evidence/m8-g/candidate/input-all.json`（同候选 input index）、`evidence/m8-g/candidate/set/formal-evidence-set.json`、`evidence-set-inspect.log`、`evidence-set-build.log`、`evidence-set-verify.log` |
| 先前失败诊断 | `evidence/m8-g/diag-014cc9c/`（前置提交 `014cc9c` 上的失败诊断候选目录，仅作历史诊断保留，不构成最终候选证据） |

### 覆盖率与 changed-code（G8-07）

| 域 | 文件 | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- | --- |
| Product | 103 | 11042/11042 | 9282/9282 | 2039/2039 | 9198/9198 |
| Engineering | 92 | 13238/13238 | 10070/10070 | 1903/1903 | 11212/11212 |

| Changed-code | 判定 | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- | --- |
| Incremental | **CLEAN** | 5345/5345 | 3506/3506 | 856/856 | 4217/4217 |
| Cumulative | **CLEAN** | 7733/7733 | 5652/5652 | 1303/1303 | 6137/6137 |

Historical object-level：regressions 0 / unverified 0 / anomalies 0 / unresolved 0 / exact historical mappings 11。

## 5. 三平台 lanes 与其他 Fresh 运行

| 证据 | 结果 | 位置 |
| --- | --- | --- |
| `m7-stop` | 63/63，全平台 | 三平台 lanes（`evidence/m8-g/candidate/lanes/`） |
| `m6-sandbox` | 46/46，全平台 | 三平台 lanes |
| `m2-cross-process` | 19/19，全平台 | 三平台 lanes |
| `m3-lock` | 41/41，全平台 | 三平台 lanes |
| Fresh `m7-uninstall` | 159/159 checks；1 N/A | `evidence/m7/uninstall-lifecycle`、`evidence/m8-g/lifecycle/uninstall-lifecycle/` |
| Fresh `archive-lifecycle` | 97/97 checks；1 N/A | `evidence/m7/archive-lifecycle`、`evidence/m8-g/lifecycle/archive-lifecycle/` |
| Fresh `bench:m8` | 6 files / 7 tests PASS | `evidence/m8-g/bench-m8.log` |
| Fresh release rehearsal | 15/15 PASS；`realBytes` SHA-256 `4d55605f2b81504ad500bc5db7e5cbf580065f034d7da453958694357b91c837`（来自 `npm pack`，**不是**候选 pnpm artifact `9cca39a…`） | `evidence/m8-g/recovery-matrix/matrix.json` |
| Vendor audit | shipped clean；21 advisories；8 exceptions expiry 2027-06-30 | `security/audit-exceptions.json`、`evidence/m8-g/…` 相关运行日志 |
| 静态检查 | compat / docs / workflow / security-audit PASS | 见验收账本 |

## 6. 视觉矩阵（G8-03）

| 项 | 值 |
| --- | --- |
| 最终候选视觉 lane | 109 checks / 0 failed / 0 NOT RUN；24 screenshots |
| Artifact 同一性 | 与候选 artifact 一致（`9cca39a8732aac60e839aa33cbe920e29ffdc55061e795f62bb57a52e134c7ca`，591022 B，127 members） |
| 清理 | `VERIFIED_CLEAN`（browser + host + run 全 clean） |
| 截图/证据索引 | `evidence/m8-g/visual-review/index.html`（同目录 `run-summary.json`、`pack-identity.json`、24 张 PNG） |
| 维护者视觉签收 | **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**（维护者审阅 24 张截图索引后签收；G8-03 = PASS） |
| Historical | M8-B 验收（2026-12-07，artifact `2656ad2c`）仅历史；因其后存在真实 UI/产品变更（`3ff3d30`、`7276f24` 及 M8-C/D/D-FC/E 修复），不得复用为最终候选通过 |

## 7. CI 证据（候选提交 `3fd5789`）

| Run | 结果 | URL |
| --- | --- | --- |
| Candidate CI `51511918894` | **SUCCESS** — verify×3（ubuntu-latest / macos-latest / ubuntu-22.04）、releases、coverage、gate | https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51511918894 |
| Evidence run `51511918993` | **SUCCESS** — linux-lanes + windows-lanes | https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51511918993 |

## 8. Historical 证据

| 证据 | 绑定 | 状态 |
| --- | --- | --- |
| M8-E 质量/变异（Mutation） | `576f602` | 54 killed + 1 equivalent + 0 survived；**Historical**，未在最终候选 `3fd5789` 重跑 |
| M8-B 视觉验收 | 2026-12-07，artifact `2656ad2c` | **Historical only**；最终候选 Fresh G8-03 已于 2026-12-24 采证并维护者视觉签收（见 §6） |
| M8-C 性能基准 / M8-DEBT-01/02 关闭证据 | M8-C 阶段提交 | Historical 引用，配 Fresh `bench:m8` |
| M8-D 安全矩阵 / 平台矩阵 / 生命周期证据 | M8-D 阶段提交 | Historical 引用，配候选 Fresh 三平台 lanes 与生命周期运行 |
| M8-F 发布机制证据与恢复矩阵 | M8-F 阶段提交（`062965a` 等） | Historical 引用，配候选 Fresh release rehearsal |

## 9. 证据的诚实边界

1. **E4 全部 NOT RUN**：真实 npmjs.com / github.com mutation、真实发布与 provenance 均未执行；真实 tag / Release / publish 未授权且延期（DEFERRED，not in this round）。Verdaccio 与 GitHub double 不冒充生产行为。
2. **M9 未授权、延期（DEFERRED）**：AC-11、AC-16 为 **M9-only / NOT RUN**；AC-01/02/03/04/10 的真实模型质量面未运行；真实模型基准、Provider/预算/阈值校准均不在 M8-G（not in this round）。
3. **G8-03 已签收但保留记录限制**：视觉 lane 证据齐备且 cleanup VERIFIED_CLEAN，G8-03 = **PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）**；G8 总体 = **PASS WITH RECORDED LIMITATIONS**（不是无条件 PASS）；E4 全部 NOT RUN；真实发布与 M9 仍 **NOT AUTHORIZED / DEFERRED**（not in this round）。
4. **Historical 不等同 Fresh**：M8-E mutation/质量审计、M8-B 视觉验收、M8-C/D 基准与矩阵均为 Historical，已按阶段身份登记；仅候选 `3fd5789` 证据列为 Fresh。
5. **范围外**：WSL / SSH / multi-root 保持 **OUT OF SCOPE**；D-RDR-02/03 持久化裁决边界保留；审计 8 条例外于 2027-06-30 到期。
6. **诊断目录**：`evidence/m8-g/diag-014cc9c/` 是前置提交上的失败诊断，仅作历史诊断记录，不参与最终候选判定。
7. **`realBytes` ≠ 候选 artifact**：Fresh release rehearsal 的 `realBytes` 来自 `npm pack`，其 SHA-256 `4d55605f…` 不得与候选 pnpm artifact `9cca39a…` 混用或互相替代。
