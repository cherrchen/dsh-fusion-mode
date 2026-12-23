# M8-F 证据索引（Evidence Index）

> 本文是 M8-F（Release Engineering & Supply Chain）全部证据的唯一导航。验收账本见 [m8-f-acceptance-ledger.md](./m8-f-acceptance-ledger.md)；最终报告见 [m8-f-final-report.md](./m8-f-final-report.md)；决策权威见[决策包](./m8-f-release-decision-package.md)；实施计划见 [active plan](../plans/active/2026-12-22-m8-f-release-engineering.md)。
>
> **证据等级总原则**：E4（npmjs.com / github.com 真实 mutation）在 M8-F **全部 NOT RUN**——真实 tag / Release / publish 授权保留到 M8-G 之后。凡本文标注 PASS 的证据均为 E0～E3；任何条目不得以本地 registry 或 API double 冒充真实生产行为。
>
> **整改说明（2026-12-23）**：独立审查后的整改提交 `05e93dc`、`ddd5a71` 修复了 draft 查找端点、读回顺序、receipt/publish 校验、checker、weekly 审计、bootstrap 前置、测试解耦与 matrix 重建；下列证据均为整改后最终代码（`ddd5a71`）或明确标注的历史证据。

## 1. 证据等级总表（发布域专用口径，RDR-05）

| Level | 定义 | M8-F 实际产出 | 状态 |
| --- | --- | --- | --- |
| E0 | 静态配置、只读 production reconnaissance、文档/CLI 事实 | npmjs 元数据探针（`pnpm@11.25.0` 真实 packument/attestation 结构）；npm CLI 版本事实；GitHub 仓库设置 reconnaissance | 已产出 |
| E1 | pure function / virtual adapter unit tests | 状态机纯核、oracle 提取器、receipt/SBOM/audit 全部纯函数分支测试 | 已产出 |
| E2 | 本地 HTTP API double（真实 HTTP 客户端，服务端语义由测试实现） | GitHub Release API double（draft 对 `/tags/{tag}` 返回 404、认证列表分页含 draft、asset/state/eventual consistency） | 已产出 |
| E3 | 独立进程 end-to-end：真实 tarball、真实 npm/pnpm client、真实离线 Verdaccio registry、受控 fault proxy | 恢复矩阵 15/15、故障注入、SIGKILL 四断点重跑、幂等/no-op | 已产出 |
| E4 | npmjs.com / github.com 真实 mutation | **无** | **NOT RUN（未授权）** |

## 2. 形式化覆盖证据（E0/E1）

| 证据 | 值 |
| --- | --- |
| sealed run id | `668ec8d8-a902-4074-8d9c-67c3992c7da8`（clean `ddd5a71`，`dirty=false`，本地 macOS） |
| test execution gate | PASS — 274 files / 3,871 passed / 1 skipped / 0 failed（共 3,872 tests） |
| completion gate（exact 100%×4） | PASS — lanes required `["vitest"]` present；Product 103/103 与 Engineering 90/90 文件四指标精确 100% |
| object-level anti-regression | PASS（regressions 0 / unresolved 0；historical 11 精确映射） |
| 新增工程模块覆盖 | `release-orchestrator` / `release-state-machine` / `release-adapters` / `release-publish` / `release-rehearse` / `release-verdaccio` / `release-github-double` / `release-fault-proxy` / `release-prepare` / `release-closure` / `generate-sbom` / `security-audit` / `artifact-receipt` / `artifact-identity` / `check-workflow-security` / `sync-bundle-metadata` 全部四指标精确 100% |

## 3. 恢复矩阵证据（E3 主链 + E2 GitHub 面）

| 证据 | 位置（本地，不入库） | 结果 |
| --- | --- | --- |
| 最终全矩阵（最终代码） | `evidence/m8-f/recovery-matrix-final/matrix.json` | **15/15 PASS**；`source` 内嵌 10 个执行脚本摘要 + node/platform/arch 身份 |
| 场景构成 | S01 完整首发流（含 rerun noop）/ S02 npm exact 跳过重复 publish / S03 npm 不匹配硬冲突 / S04a-b publish 409 后读回 exact（幂等恢复）与 mismatch（冲突）/ S05 publish 响应丢失（fault proxy 注入"服务端已 mutation 但 response 丢失"；`attempts` 记录抛错尝试）/ S06 部分 draft 补齐 / S07 draft asset 不匹配冲突 / S08 starter asset 清理恢复 / S09 全 exact 零 mutation noop / S10a-d SIGKILL 四断点（draft 后 / asset 上传后 / npm publish 后 / release publish 后→零 mutation noop）/ S11 bootstrap 干净停止 | 每场景含 mutations/attempts/trace/finalState/proxyLog；S01 含 rerun；S10a-d 含 killedRun |

矩阵关键真实性约束：全部场景使用真实 tarball 字节、真实 npm CLI 传输、真实 Verdaccio 进程（**无 uplink，离线本地 404，不依赖 npmjs.org**）、真实 TCP/HTTP fault proxy；GitHub 面为 E2 double（语义由测试实现，含真实 draft 404 语义；不得冒充真实 GitHub）；orchestrator 以独立进程运行并接受真实 SIGKILL。

## 4. Artifact 身份链证据（E1/E3）

| 证据 | 位置 | 内容 |
| --- | --- | --- |
| Phase 1 三门 rehearsal + receipt 往返 | `evidence/m8-f/phase-1-rehearsal/` | 同一借用 tarball 过 `pack:check` / `types:packed` / `smoke:packed` 三道 `--tarball` 门禁（历史 Phase 1 执行）；2026-12-23 重新以当前 receipt schema 生成并正向校验：`write-out.log` / `verify-out.log`（此前误存的 MISMATCH 负向日志已替换） |
| receipt 合同 | `scripts/artifact-receipt.mjs`（精确 100% 覆盖） | compressed/uncompressed/member/key-member 多层摘要 + SHA-512 integrity + control repack 一致性 + 全部 release 资产清单 + SBOM/NOTICE SHA-256 与生成器版本 + verification/audit 摘要 + provenance 期望（含 `v0.0.0` 精确例外）；`verify` 校验资产/tarball NOTICE 成员/control repack 并拒绝自相矛盾 receipt |
| 确定性实证 | 本地探针 + control repack 门禁 | 同树连续两次 `pnpm pack` compressed SHA-256 一致（1 unique digest）；workflow 中 control repack 不匹配即拒绝候选 |
| publish 端校验 | `scripts/release-publish.mjs` + `release.yml` | publish job 逐文件核对 candidate 输出 digest（tarball/SBOM/receipt/notes）与远端 tag 指针；driver 在进入编排器前 `validateReceipt` + `verifyReceipt` 并核对 tag/commit/sbom 摘要 |

## 5. npm oracle 探针证据（E0 只读 reconnaissance）

| 证据 | 内容 |
| --- | --- |
| `pnpm@11.25.0` 真实 packument | `_npmUser.name="GitHub Actions"`、`trustedPublisher.id="github"`、`dist.signatures`、`dist.attestations.url` + `provenance.predicateType` |
| 真实 attestation bundle 结构 | `attestations[]` 数组含 publish attestation 与 SLSA v1 provenance；`dsseEnvelope.payload` 为 base64 in-toto statement |
| SLSA payload 提取路径 | `subject[0].digest.sha512`（hex）= `dist.integrity`（base64 sha512）的 hex 解码（已逐字节验证一致）；`buildDefinition.externalParameters.workflow` = repository/path/ref；`resolvedDependencies[0].digest.gitCommit` = release commit |
| 限制声明 | 探针只读、针对他人包；`dsh-fusion-mode` 自身的真实 attestation 只能由首发后的 E4 产出 |

## 6. CI/CD 静态与远程验证证据

| 证据 | 结果 |
| --- | --- |
| workflow policy checker | `check-workflow-security.mjs` 精确 100% 覆盖；AST/raw `uses:` 交叉校验（引号/注释/flow 语法 fail-closed）、pin/permissions/trigger（scalar/array/mapping 归一化）/release 拓扑（guard + needs 链 + remote tag 步骤审查 + OIDC action/命令白名单 + timeout）在 CI `verify` 强制执行 |
| final-main CI `51273527534`（`ddd5a71`） | **SUCCESS** — verify×3 / releases / coverage（sealed run + exact-100%×4 completion gate）/ gate 全绿 |
| final-main CI `51254874115`（`4dc4430`） | **SUCCESS**（历史基线）— verify×3/coverage/gate 全绿 |
| final-main CI `51256790863`（`447a162`） | **SUCCESS**（历史基线） |
| final-main evidence `51273527562`（`ddd5a71`） | **SUCCESS** — linux-lanes + **windows-lanes** 全绿（win32 平台 skip 已登记至 m8-e policy） |
| final-main evidence `51256790948`（`447a162`） | **SUCCESS**（历史基线）— linux-lanes + windows-lanes 全绿 |
| 可移植性负向证据 | 首版 evidence run 暴露 win32/干净检出失败（5+1 测试）——修复后 `13a21ff` 入库，属于诚实的负向→正向闭环 |
| 历史 CI 赤红记录 | `b83c4f4` 的 coverage lane 因 release-rehearse S11 间歇失败而红（`3803 passed / 1 failed`）；整改后离线 Verdaccio + 30s 就绪预算 + 失败详情输出 + 动态端口已消除根因，`ddd5a71` 全绿 |
| 非 tag dispatch 负向证据 | **NOT RUN** —— 需要真实 dispatch（未授权）；当前静态证据为 guard job 纯 shell 实现 + checker guard/依赖链规则 + yaml 审查 |

## 7. 供应链资产证据

| 资产 | 证据 |
| --- | --- |
| SBOM | CycloneDX 1.6 strict schema 校验通过；确定性输出（同输入 byte-identical）；shipped closure 全量覆盖（2 个直接依赖 → 4 包闭包）；作为 Release 资产发布、不嵌入 tarball；负路径（篡改/非法 SPDX/schema 失败）验证 |
| NOTICE | 含项目自身（`dsh-fusion-mode@<version>`、MIT 及 license 文本）+ shipped closure 4 个包（名称/版本/license/作者/文本）；`check-pack` 强制 `package/NOTICE` 成员存在；未知/非法 license 在 `licenseFacts` fail-closed |
| 漏洞审计 | 21 条 advisory 分层归因：0 条 shipped / 19 条 tier-2（dsh 链）/ 2 条 tier-3（vite/parse5 dev-test 链）；shipped fail-closed 实证（合成 shipped advisory 即 exit 1）；8 条 critical/high peer-host 例外已物化至 `security/audit-exceptions.json`（owner `cherrchen`，expiry `2027-06-30`，2026-12-23 维护者修复授权；registry 校验 schemaVersion 与严格日历日期）；triage 记录 [m8-f-advisory-triage.md](./m8-f-advisory-triage.md)；weekly scheduled audit [security-audit.yml](../../.github/workflows/security-audit.yml) |
| Actions pinning | 全部外部 actions 固定 40 字符 SHA + `# vX.Y.Z` 注释；Dependabot weekly（github-actions only）已激活并产出首个成功 run；M8-DEBT-04 = CLOSED / VERIFIED |

## 8. 证据的诚实边界

1. **Verdaccio ≠ npmjs.com**：dist-tag 语义（`--tag` 隐式写 latest）、OIDC/trusted publishing、provenance/attestation 服务端行为在 Verdaccio 全部不可证；这些只由 E0 探针结构 + E1 提取器测试 + 生产驱动的脚本化端到端测试支撑，真实验证属于首发 E4。
2. **GitHub double 最高 E2**：draft/asset/state/eventual-consistency 语义由测试实现（现包含 `/releases/tags/{tag}` 对 draft 返回 404 与认证列表分页的真实契约）；真实 API 行为（上传竞态、digest 报告时机）只能由 E4 证实。
3. **provenance 深度 oracle 的生产证据为零**：提取路径经真实 npmjs 数据（他人包）验证，oracle 逻辑经全分支单元测试与脚本化端到端测试覆盖，但没有任何一次真实 `dsh-fusion-mode` publish 存在。
4. **覆盖证据的单平台性**：exact-100 覆盖测量于 macOS（本地 clean sealed run + CI coverage lane）；win32 上 release-rehearse 的 POSIX 进程语义测试诚实跳过并已登记 m8-e policy；平台采集由 evidence workflow 的 linux/windows lanes 覆盖。
