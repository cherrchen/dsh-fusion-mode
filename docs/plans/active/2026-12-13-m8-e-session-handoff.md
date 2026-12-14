# M8-E 会话交接（2026-12-14 状态 → 下次继续）

> 用途：在上下文压缩、Agent 更换或隔日继续时，凭本文件恢复 M8-E 的准确状态、证据路径与下一步。**本文件不是签收记录**；M8-E 已本地 commit（`7276f24a…` 实现 + `9923c0a…` docs/evidence revision），未 push，未进入 M8-F。

## 0. 一句话状态

**macOS 正式验收已完成：Product 103/103、Engineering 76/76 文件四指标精确 100%，changed-code 100%×4，Historical PASS，`verify:all` PASS；E-06 最终 mutation campaign 54 KILLED + 1 EQUIVALENT + 0 SURVIVED；macOS 五条平台 lane 已采集并通过预检。三平台联合证据（Linux/Windows 真实 lane）仍未运行，E-13 BLOCKED。** 维护者已授权本地 commit（`7276f24a…` + `9923c0a…`）；push 未授权。

## 1. 当前正式结果（唯一权威）

| 项 | 值 |
| --- | --- |
| 最终 sealed run | `5c8a98d9-191e-4973-85a4-f26df8f872a7`（`coverage/run-manifest.json`，status sealed） |
| 入口 / Git | `3da2a296714273a3f12dd11de0462d65e5c205a8` + 未提交 M8-E 工作树 |
| 测试 | 260 files / 3,393 tests：3,392 passed、0 failed、1 skipped |
| 四门 | Test Execution / Test Suite Completeness / Coverage Evidence Integrity / Formal Baseline Eligibility 全 **PASS** |
| Product | 103 files · S **11,016/11,016** · B **9,266/9,266** · F **2,037/2,037** · L **9,177/9,177** |
| Engineering | 76 files · S **11,083/11,083** · B **8,510/8,510** · F **1,567/1,567** · L **9,431/9,431** |
| `coverage:gate` | **PASS** |
| `coverage:check` | **PASS**：0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact historical mappings |
| Incremental `905b5fb9…` | S 3,085/3,085 · B 1,919/1,919 · F 512/512 · L 2,362/2,362 · **CLEAN** |
| Cumulative `01ebeae7…` | S 5,474/5,474 · B 4,065/4,065 · F 959/959 · L 4,282/4,282 · **CLEAN** |
| `verify:all` | **PASS**（lint / typecheck / build / test / smoke 32/32 / pack:check / types:packed / smoke:packed） |
| `coverage:scope` | **PASS**（0 domain / 0 audit problems；approved ignore = 0） |
| `docs:check` | **PASS**（0 errors / 0 warnings；需把 `.work` 临时移出仓库） |
| 候选 tarball | `170b8f2c09f31436f48daff0ebc3b79be24139ae93a310fc6902624a1734f70c`，589,289 B，126 members；双 pack 一致；测试/文档变更不影响 tarball |
| 证据归档 | `evidence/m8-e/e7/formal-run-5/`、`changed-code/`、`lanes/`、`input-macos.json`、`independent-verification.md`（上一轮） |

## 2. 已完成

- **E0**：正式 sealed baseline `bc26271c…`；逐文件缺口账本；四份治理文档。
- **E-01**：通用 policy、`node-command` lane、`coverage:gate`、hermetic evidence-set、CI `coverage` job + aggregate gate；工具与 layers 全部 100%。
- **E-02**：Contracts/Domain/Persistence 40 files 100%；真实 SQLite/迁移/事务；M1/M4/M5/N1/M14/M14b 等 killed。
- **E-03**：coordinator 100%；service 100%（S 2572/2572、B 2180/2180、F 367/367）；host support 7 files 100%；E-06 oracles M7/N2/N5/N6/M10/M10b/M12/M13/N3。
- **E-04**：24 client files 100%（420 tests）；F7/F10/F13 整改；F08 reverse controls killed；声明闭包修复。
- **E-05**：22 build/pack/docs/compat/release scripts 100%；browser/cdp/session-log/packed/reap/drive-a03/a03-visual 100%；m2/m3/m4/m5/crash drivers 100%；Python harness 5/5。
- **E-06 最终 campaign**：55 base mutants → **54 KILLED + 1 EQUIVALENT + 0 SURVIVED**；M10b/M12/M12b 先判缺失 Oracle，WG-03A 新增 5 个测试后 recheck 全部 KILLED；19 supplemental → 16 KILLED + 3 SUPERSEDED；13/13 historical survivors 解决。证据：`evidence/m8-e/e06/final-campaign/`。
- **macOS 平台 lanes**（最终测试集）：vitest `16789905…`（3,393 tests）、stop `c16577e0…`（63/63）、sandbox `be2e0f0b…`（46/46）、m2 `8818efd3…`（19/19）、m3 `d76f8222…`（41/41），cleanup 全 PASS。
- **macOS Evidence Set 预检**：`inspect --policy m8-e` 的非平台门全 PASS、darwin obligations 全 PASS；matrix/obligations 仅因 linux/win32 缺失而 INCOMPLETE（预期）。
- **M8E-RDR-01～06** 已裁决；RDR-06 的历史映射再锚定已完成。

## 3. 工作树与文件状态

- 工作树约 206 个未提交/未跟踪条目，全部属于 M8-E；**没有 commit / push / tag / release**。
- `scripts/coverage/baseline.accepted.json` 未修改（SHA-256 `38f2d170…`）。
- `scripts/coverage/baseline.candidate.json` 仍为 `uchg`（不可变）；任何合法写 baseline 前：
  ```bash
  chflags nouchg scripts/coverage/baseline.candidate.json
  # ... 合法操作 ...
  chflags uchg scripts/coverage/baseline.candidate.json
  ```
- `coverage/` 是最终 sealed run；`evidence/m8-e/e7/formal-run-5/` 是同一 run 的归档。实验前先复制。
- 测试已隔离（`coverage-*` specs 不写真实 `coverage/`）；仍建议实验用 `.work/` 或 `--report-dir`。
- `docs:check` 会扫描 `.work`；运行前移出、运行后移回：
  ```bash
  mv .work ../dsh-m8e-work-tmp && pnpm docs:check; code=$?; mv ../dsh-m8e-work-tmp .work; exit $code
  ```

## 4. 下次恢复顺序

### Step 1 — 最终独立复核（已完成）

- Round 2 已完成：独立 sealed run `8cbd7101…`（3,393 tests）四门 PASS；Product/Engineering 精确 100%；5 个新 Oracle 测试通过；changed-code、候选双 pack、scope/docs/diff、macOS evidence-set 预检均与主报告一致。
- 报告：`evidence/m8-e/e7/independent-verification.md`（Round 2 节）。Product/Engineering/Test Quality = PASS；G8-07 / Commit / M8-F 仍 BLOCKED（E-13）。

### Step 2 — 平台证据（E-13，唯一真正缺口）

- 交接包：`evidence/m8-e/platform-handoff/`（source tar、candidate.tgz `170b8f2c…`、README、SHA256SUMS）。**macOS 五条 lane 已完成，只需 Linux/Windows 的 vitest + m7-stop + m6-sandbox（可选 m2/m3）。**
- 外部 Worker 在真实 Linux/Windows 上执行 README 的 `collect` 命令，回传 layer 目录 + 环境身份 + 日志。
- 回传后：合并 `evidence/m8-e/e7/input-macos.json` 与 Linux/Windows lane 为新的 input index，执行：
  ```bash
  node scripts/coverage/formal-evidence.mjs inspect <index.json> candidate.tgz --policy m8-e
  node scripts/coverage/formal-evidence.mjs build <index.json> candidate.tgz <set-dir> --policy m8-e
  node scripts/coverage/formal-evidence.mjs verify <index.json> candidate.tgz <set-dir> --policy m8-e
  ```
- 必须 matrix / platformObligations / changedCode / historical / completion 全 PASS；否则 E-13 仍 BLOCKED。不得用 macOS 单平台、模拟或旧候选替代。

### Step 3 — 最终文档与门禁

- 用独立复核结果更新 `docs/reference/m8-e-final-report.md`、`m8-e-acceptance-ledger.md`、`m8-e-evidence-index.md`、本交接。
- 平台 lane 回传后更新 E-13/E-17 与 readiness；只有全部义务满足才可 `READY FOR MAINTAINER REVIEW`。
- 运行 `pnpm docs:check`（移出 `.work`）、`git diff --check`、`pnpm verify:all`；确认最终候选 tarball 双 pack 一致。
- 平台回传后若测试/源码有变，必须重新跑 sealed 全量、changed-code 与全部 lane；旧 run 不得复用。

### Step 4 — 停止并等待维护者

- **不得** commit / push / tag / release / publish / 归档 M8-E 计划 / 改版本 / 进入 M8-F。
- 只有维护者授权后才可提交；E-13 未关闭前整体保持 BLOCKED。

## 5. 关键文件与证据导航

| 内容 | 路径 |
| --- | --- |
| 最终报告 | `docs/reference/m8-e-final-report.md` |
| 验收账本 | `docs/reference/m8-e-acceptance-ledger.md` |
| Finding / RDR | `docs/reference/m8-e-finding-ledger.md`（F01～F25） |
| 证据索引 | `docs/reference/m8-e-evidence-index.md` |
| Active 计划 | `docs/plans/active/2026-12-13-m8-e-test-coverage-quality.md` |
| 最终 sealed run | `evidence/m8-e/e7/formal-run-5/` |
| 独立复核 | `evidence/m8-e/e7/independent-verification.md`（上一轮；新一轮待补） |
| macOS lanes | `evidence/m8-e/e7/lanes/` + `lanes/README.md` |
| macOS 预检 index/log | `evidence/m8-e/e7/input-macos.json`、`evidence-set-inspect-macos.log` |
| Changed-code | `evidence/m8-e/e7/changed-code/` |
| E-06 campaign | `evidence/m8-e/e06/final-campaign/`（`results.json`、`recheck.json`、`report.md`） |
| 平台 handoff | `evidence/m8-e/platform-handoff/` |
| 各 Worker Handoff | `.work/m8-e/wg*/` |

## 6. 已知限制 / 不要误报为 PASS

1. **E-13 三平台联合证据 = BLOCKED**：Linux/Windows 真实 lane 未运行；E-10/E-12/E-17 的平台部分未关闭。
2. **独立复核**：Round 2 已完成（`8cbd7101…`），见 `evidence/m8-e/e7/independent-verification.md`；结论为 Product/Engineering/Test Quality PASS，G8-07/Commit/M8-F BLOCKED。
3. **CI `coverage` job 未在远端运行**（已本地 commit，未 push）；本地 YAML 已校验、负向 CLI 已验证。
4. Recorded limitations 保持：macOS same-second PID-reuse、F03 ancestor canonical trust、F04 workspace hardlink、F34 evidence tooling 噪声等。
5. 真实 Chromium packed canonical mapping 由平台 lane 提供；本机 browser 覆盖以 fake CDP/HTTP fixture + packed Stop/Sandbox lanes 为主。

## 7. 维护者待办 / 授权

- 审阅最终报告、`git diff packages/` 与 E-06 final-campaign/recheck。
- 提供真实 Linux/Windows 环境（或授权外部 Worker 执行 handoff）。
- 批准后才可 push/tag/release/publish 或进入 M8-F（本地 commit 已执行）。
