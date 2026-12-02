# CMRR 证据索引

本文件索引 CMRR 的原始证据位置。`evidence/` 目录按仓库约定被 gitignore，因此这些文件不出现在
tracked 树中，但路径与内容可在工作区核实。产品合同与判定见
[CMRR 验证报告](./cmrr-verification-report.md)、[Finding Ledger](./cmrr-finding-ledger.md)。

## 审查输入（历史，非本轮新鲜证据）

| 证据 | 路径 |
|---|---|
| Astra 独立审查报告与运行日志 | `evidence/full-review-23e5d8a5/`（`report.md`、`inventory.md`、`gates.md`、`module-graph.json`、`*.log`、`artifact-identity.json`） |
| Astra 九个原始反例源码 | `evidence/full-review-23e5d8a5/cases/tests/{unit,native}/` |
| ChatGPT 原始 Finding 记录（已入库） | [docs/reference/cross-review/chatgpt-independent-findings.md](./cross-review/chatgpt-independent-findings.md) |
| 历史最终候选 tarball 身份 | `evidence/full-review-23e5d8a5/artifact-identity.json`（SHA-256 `54542d06…`，439,745 B，111 members） |

## CMRR-CC 最终候选证据

| 证据 | 路径 |
| --- | --- |
| 最终 Tarball 和指纹 | `evidence/cmrr-cc/dsh-fusion-mode-0.0.0.tgz`、`evidence/cmrr-cc/final-candidate-identity.json` |
| 工程、兼容 | `evidence/cmrr-cc/final-verify-all.log`、`evidence/cmrr-cc/final-compat.log` |
| 原 Closure 反例及 v10 副本复核 | `evidence/cmrr-closure-0451b4ea/oracles/`、`evidence/cmrr-cc/original-v10-current.log`、`evidence/cmrr-cc/baseline-checksums.txt` |
| 最终 Packed 和原生 Sandbox | `evidence/cmrr-cc/final-packed-*.log`、`evidence/cmrr-cc/final-packed.39nTqO/candidate/evidence/`（原生计数、SQLite/Session 状态、`checks.json`、`browser-run.json`） |
| 前置候选 E2P 和 Runner 反向证据 | `evidence/cmrr-cc/candidate-e2e-m{2,5-lock,6-crash}.log`、`evidence/cmrr-cc/candidate-exit-results.csv`、`evidence/cmrr-cc/recheck-*.log`；不可当作最终产物的 Packed 证据 |
| 提交前独立进程与迁移回滚补证 | `evidence/cmrr-cc/precommit-f1-{seed,check}.log`、`evidence/cmrr-cc/precommit-r05-boundary-{seed,check}.log`、`evidence/cmrr-cc/precommit-v12-rollback.log`；旧 R05 夹具的判定错误保留在 `evidence/cmrr-cc/precommit-r05-check.log`。 |

逐项意义与限制见[验证报告 §9](./cmrr-verification-report.md#9-cmrr-cc-合同闭合复核)。

## 本轮新鲜证据

| 证据 | 路径 | 内容 |
|---|---|---|
| 基线与候选身份 | `evidence/cmrr/baseline.txt` | 分支/HEAD/origin、审查基线差异文件数、Node/pnpm/OS、tarball SHA-256/大小/成员数、工作树条目数 |
| 候选指纹 | `evidence/cmrr/candidate-identity.json` | production source fingerprint（105 文件）、test harness fingerprint（156 文件）、lockfile SHA-256 |
| 反例复现（基线） | `evidence/cmrr/counterexamples-baseline-9of9-reproduced.log` | 未修改基线上 9/9 通过 = 9/9 观察到错误行为 |
| 反例反向对照 | `evidence/cmrr/counterexamples-repro.log` | 修复后同一批断言 9/9 失败 = 错误行为消失 |
| 反向对照说明 | `evidence/cmrr/counterexample-reverse-control.md` | 两次运行的对照表与解释 |
| 单元 + 原生全量 | `evidence/cmrr/unit-native.log` | 73 test files / 486 passed |
| 工程门禁 | `evidence/cmrr/verify-all.log` | `CI=true pnpm verify:all` 全量输出（exit 0） |
| Packed E3（M7 简单场景） | `evidence/cmrr/e3-m7-simple.log` + `evidence/m7/e2e-web-simple/` | 真实 packed artifact + 真实 Web Host + 真实 Chromium，23/23 |
| Packed E3（M6 Pause/Resume） | `evidence/cmrr/e3-m6-pause.log` + `evidence/m6/e2e-web-pause/` | 43/43 |
| Packed E3（M7 主场景） | `evidence/cmrr/e3-m7-full.log`、`e3-m7-full-rerun.log` + `evidence/m7/e2e-web/` | 主场景检查结果与失败项 |
| 迁移证据 | `tests/unit/sqlite.spec.ts` 的 v10→v11 用例 | 历史 `task_progress` 行保留、`task_revision` 为 NULL |
| 进程资源普查 | 本轮结束时 `pgrep` 输出 | 0 个自有 fixture 进程、0 个 Fusion Host 残留 |
| 候选重建一致性 | EXTV 修复前重跑 `pnpm pack` | 字节一致：`c190ae7c…`、453,416 B、113 members |
| EXTV-01 修复回归（E1） | `tests/unit/cmrr-authority.spec.ts` | activation-only 恢复确认：修复前 `settled`，修复后 `uncertain` |
| EXTV-01 复验（E3） | `evidence/cmrr/e3-m7-recovery-postfix.log` | 真实 packed artifact + 真实 Host 重启，36/36 |
| EXTV-02 复验（E3） | `evidence/cmrr/e3-m7-{full,deny,stop,dual}-postfix.log` | 71/71、52/52、53/53、57/57 |
| 修复后候选身份 | `evidence/cmrr/candidate-identity-postfix.json` | production `b071ff16…`、harness `47ccc674…`、Tarball `b7d2921e…`（453,439 B / 113） |
| 外部专项复验报告 | [cmrr-external-validation-report.md](./cmrr-external-validation-report.md) | 2026-12-01 非嵌套 Sandbox、WP-07、E3、生命周期与 EXTV-01/02 |
| 外部专项复验原始证据 | `evidence/external-validation-2026-12-01/` | `candidate-identity.json`（三指纹 + Tarball 重算）、`summary.json`（命令/退出码/计数）、`verify-all.log`、`e2e-*.log`、`recovery-regression-state.json` |
| 外部专项复验复用的 packed E3 证据 | `evidence/m6-s/sandbox-e2e/`、`evidence/m6/e2e-web-{restart,pause,stop}/`、`evidence/m7/e2e-web*/`、`evidence/m7/recovery-web/`、`evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/`、`evidence/fc05/lifecycle/` | 真实 Host + Chromium + packed artifact 的原始 JSON/截图/日志 |
| 外部专项复验 Prompt | [cmrr-external-validation-prompt.md](./cmrr-external-validation-prompt.md) | 可直接复制给外部 Agent |

## 本轮的正式回归测试

| 文件 | 层 | 主题 |
|---|---|---|
| `tests/unit/cmrr-authority.spec.ts` | E1 | AUTH-01 启动恢复、Replay 防护、确认语义 |
| `tests/native/cmrr-admission.spec.ts` | E2 | AUTH-02 无 durable identity 的执行准入 |
| `tests/native/cmrr-teardown.spec.ts` | E1/E2 | AUTH-03 卸载围栏与在途 Effect |
| `tests/native/cmrr-revocation.spec.ts` | E2 | AUTH-04 运行期撤权、域隔离、普通 Mode 对照 |
| `tests/unit/cmrr-approval-facts.spec.ts` | E1 | APR-01 真实操作事实提取 |
| `tests/native/cmrr-approval.spec.ts` | E2 | APR-01 真实 hold 投影与单次结算 |
| `tests/unit/cmrr-evidence.spec.ts` | E1 | EVD-01 结果去重与因果归属 |
| `tests/unit/cmrr-plan.spec.ts` | E1 | PLAN-01～05 |
| `tests/unit/cmrr-client.spec.ts` | E1 | UI-DEF-02/03/04 |
| `tests/native/cmrr-client.spec.ts` | E2 | UI-DEF-01/05 |
| `tests/native/cmrr-isolation.spec.ts` | E2 | ISO-01/02 |
| `tests/unit/e2e-process-ownership.spec.ts` | E1 | RES-01/02（S01～S23） |
| `tests/unit/e2e-host-lifecycle.spec.ts` | E1 | RES-03（H01～H09） |
| `tests/unit/e2e-browser-lifecycle.spec.ts` | E1 | FC-07 生命周期（T01～T14，按新结果类型更新） |

## 取证方式说明

- 所有 E1/E2 证据都来自真实 SQLite 文件、真实 Coordinator/Service、真实原生 Agent 与脚本化
  Provider；没有 mock 掉被测事务或被测门禁。
- 进程所有权证据来自 fake process inspector / fake signal sink 与**本测试自己 spawn 的**
  fixture 子进程；未在任何真实无关进程上做破坏性实验。
- 反向对照在 `/tmp` 的独立 baseline worktree 中完成（只读复用仓库 node_modules 链接），
  不反复覆盖主工作树。
- 历史 M1～M7 报告中的 PASS 与测试数只作为历史实施方事实引用，不构成本轮新鲜证据。
