# M8-E 会话交接（2026-12-21 最终状态）

> **归档注记（2026-12-21）**：M8-E 已获维护者最终签收（MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS），会话交接文档使命完成归档。最终状态以 [m8-e-final-report.md](../../reference/m8-e-final-report.md) 与 [m8-e-acceptance-ledger.md](../../reference/m8-e-acceptance-ledger.md) 为准。

> 用途：在上下文压缩、Agent 更换或隔日继续时，凭本文件恢复 M8-E 的准确状态、证据路径与下一步。**本文件不是签收记录**。M8-E 三平台联合证据已 PASS，待维护者最终签收；push 已执行，tag/release/publish 未授权，未进入 M8-F。

## 0. 一句话状态

**M8-E 三平台联合验收完成（2026-12-21）：证据 revision `576f602f320e608982e0bd0ab2eb0d161ef1fbcb`，macOS 本地 + GitHub Actions hosted runners（ubuntu-24.04 / windows-2025）三平台 15 条 lane 同 revision 采集，联合 inspect/build/verify `--policy m8-e` 十门全 PASS / verdict PASS / eligibility ELIGIBLE。剩余唯一事项：维护者最终签收。**

## 1. 当前正式结果（唯一权威）

| 项 | 值 |
| --- | --- |
| 证据 revision | `576f602f320e608982e0bd0ab2eb0d161ef1fbcb`（program `2ca3a341…`；test harness `205701cd…`） |
| 联合证据 | `evidence/m8-e/e8/`：15 lanes + `input-all.json` + `evidence-set-{inspect,build,verify}-all.log` + `windows-identity/` + `handoff/`；明细 `lanes/README.md` |
| 联合 verify | 十门全 PASS（inputExecution/evidenceIntegrity/sourceIdentity/mappingCompatibility/mergeIntegrity/matrix/platformObligations/changedCode/complete/historical），`576f602` 干净 eval worktree 执行 |
| final sealed run（macOS） | run `536dbc0a-8496-4633-8321-340fd14b82d7`；260 files / 3,409 tests：3,408 passed / 0 failed / 1 skipped；Product 103/103、Engineering 76/76 逐文件四指标精确 100% |
| 三平台 vitest 对照 | macOS 3,408/0/1、linux 3,403/0/6、windows 3,395/0/14（passed/failed/skipped；skip 全为 policy 授权平台项） |
| packed lanes | stop 63/63、sandbox 46/46、m2 19/19、m3 41/41 × 3 平台；cleanup 全 PASS |
| changed-code | incremental（base `9923c0a`）102/102 S、58/58 B、7/7 F、72/72 L CLEAN；cumulative（base `01ebeae`）5,560/5,560 S、4,117/4,117 B、966/966 F、4,346/4,346 L CLEAN |
| 跨平台候选 | member manifest `2d18d7a5ef292cbf46cf518433c1e3883de5bbd3afe3be5abbe64b72c821234a` 三平台一致（126 members）；compressed 各异符合合同 |
| win32 标准用户 | `lane-worker`（SID-1003，仅 `BUILTIN\Users` 等，无 Administrators）采集全部 5 条 windows lanes；`evidence/m8-e/e8/windows-identity/` |
| Linux sandbox | `enforcement:"full"` 实锤（`linux-sandbox/runtime/capture.jsonl`） |
| CI 采集 | `.github/workflows/evidence.yml`；run `50802186229`（pin `576f602`） |

## 2. e7→e8 历史（压缩）

e7（`9923c0a`）macOS-only 验收完成后，首次真实 Windows lane 暴露系统性 win32 不合规（102 failed）。win32-compat 专项 9 轮真实标准用户（DEVINBOX）烧穿至 0：产品修复 `database.ts`（own-id 缓存/探针链/close 重试）、`windows-private-acl.ts`（DACL-only + icacls grant 梯队，7ms 替代 2.2s/对象 powershell fallback）、`browser.mjs`（ntdll 探针/argv/ memo）；合并 `ec065c7` → 覆盖率注入闭合 `6fa6cb8` → tar fixture 重设计 `b79823e` → EPERM retry `576f602`（终态）。CI 采集自动化 4 轮 harness 迭代（bsdtar `--force-local` 缺失/空 PSModulePath/CHROME_PATH/anchor 目录名/staging 守卫）。全部细节：finding ledger F26～F30 + final report §2A。

## 3. 剩余事项（维护者）

1. 审阅 final report §11 六项判定与 `git diff`（win32 remediation 产品变更）。
2. 最终签收后：归档本计划与 handoff 至 `docs/plans/completed/`、决定 M8-F 授权、tag/release/publish 另行授权。

## 4. 关键警告（给后续 Agent）

- **不要再修改任何测试/产品源文件**：任何改动都会改变 testHarness/program 指纹，`576f602` 的 15 条 lane 全部作废。
- lanes/verify 的修订一致性是字符串精确匹配；候选 compressed digest 跨平台**允许**不同（member manifest 必须一致）。
- macOS lanes 采集必须在仓库内目录（collector 强制）；用隔离 worktree 采集后拷贝出库。
- CI 采集 repro：`gh workflow run evidence.yml -f revision=<sha>`；`.github` 非指纹域，workflow 变更不污染证据身份。
