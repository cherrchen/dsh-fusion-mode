# M8-F 验收账本（Acceptance Ledger）

> 本文是 M8-F 验收条目与 SC-01～SC-20 关闭状态的唯一真源。证据导航见 [m8-f-evidence-index.md](./m8-f-evidence-index.md)；最终报告见 [m8-f-final-report.md](./m8-f-final-report.md)；缺口清单权威原文见 [m8-platform-release-audit.md §5](./m8-platform-release-audit.md)。**维护者签收（2026-12-24）：COMPLETED / MAINTAINER ACCEPTED；真实 tag / npm publish / GitHub Release 仍 NOT AUTHORIZED，E4 全部 NOT RUN。**

## 入口与状态

| 项 | 值 |
| --- | --- |
| 实施基线 | `main` `ddd5a71`（独立审查整改后机制/测试冻结；本批为 docs 收尾） |
| 整改提交 | `05e93dc`（审查发现修复）、`ddd5a71`（m4 driver 覆盖分支确定性） |
| 决策 | M8F-RDR-01～08 全部维护者裁决入档（2026-12-22，[决策包](./m8-f-release-decision-package.md) §11）；SC-13/SC-19 由整改授权确认 |
| sealed run | `668ec8d8-a902-4074-8d9c-67c3992c7da8` — clean `ddd5a71`（`dirty=false`）三门分离全部 PASS |
| 恢复矩阵 | **15/15 PASS**（最终代码；`matrix.json` 内嵌 source identity） |
| final-main CI | `51502997383` SUCCESS（`062965a`，2026-12-24，verify×3 ubuntu-latest/macos-latest/ubuntu-22.04 / releases / coverage lane clean-checkout sealed run + exact-100% completion gate / gate 全绿，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997383 ）；`51273527534` SUCCESS（`ddd5a71`，含 coverage lane sealed run + completion gate PASS）；`51254874115` SUCCESS（`4dc4430`）；`51256790863` SUCCESS（`447a162`） |
| final-main evidence | `51502997259` SUCCESS（`062965a`，linux-lanes + windows-lanes 全绿，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997259 ）；`51273527562` SUCCESS（`ddd5a71`）— linux + windows lanes 全绿；`51256790948` SUCCESS（`447a162`） |
| 授权边界 | **真实 tag / npm publish / GitHub Release 全部 NOT RUN / 未授权** |
| 维护者签收 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；真实首发授权仍保留到 M8-G 之后；E4 全部 NOT RUN |
| 2026-12-24 补充 | 维护者授权真实 `gh workflow run release.yml --ref main`：run `51499968792`（event `workflow_dispatch`，headSha `148a6ce`）guard 拒绝非 tag ref（`release runs require a tag ref (refs/tags/v*), got refs/heads/main`，exit 1），candidate/verify/publish skipped，零 npm/GitHub mutation；这是负向对照执行，不是 E4 mutation/provenance 证据，真实发布授权边界不变 |
| 2026-12-24 补充（SC-19） | 本地源码目录安装人体工学已修复：根 `package.json` `prepare` → `scripts/prepare-workspace.mjs` 在本地 `pnpm install` 后执行 `pnpm run build`（`GITHUB_ACTIONS=true` 默认跳过，`DSH_FUSION_PREPARE=1` 强制）；单测 scoped 9 passed；本地最终验证（working tree @ `148a6ce` + 未提交改动，`dirty=true`）：`pnpm verify:all` EXIT 0（275 files / 3,880 passed / 1 skipped / 0 failed；smoke:compose 32/32；pack:check 127 members；types:packed / smoke:packed passed），`pnpm test:coverage` + `pnpm coverage:gate` EXIT 0（sealed run `d82db14e-1cbc-461a-a245-7196686b9c36`；Product 103/103、Engineering 92/92 四指标精确 100%；object-level anti-regression PASS），静态门禁 compat/docs/workflow/security-audit 全 exit 0；该本地 coverage manifest `git dirty=true`，非 clean 检出；收尾提交 `062965a7eb30835517fbd62b07a29ba7e1bf1aaa` 已于 2026-12-24 推送 origin/main，final-main CI `51502997383` SUCCESS（coverage lane 在 clean checkout 上完成 sealed run + exact-100% completion gate）与 evidence `51502997259` SUCCESS（linux-lanes + windows-lanes），即提交 `062965a` 的 clean 检出验证在 CI 完成；干净检出经真实 `dsh plugin add <abs>/packages/bundle` + `smoke-compose` 32/32 PASS；GHA-skip 路径干净检出不构建 lib 已实测；残余限制：raw git/GitHub 托管源码安装仍不支持（请用 npm 包或 packed tarball）；当时状态为 PENDING MAINTAINER ACCEPTANCE（后于 2026-12-24 获维护者签收，见上） |

## SC-01～SC-20 逐项对账

判定图例：**CLOSED** = 机制实现且有本地证据；**CLOSED-BY-RULING** = 维护者裁决明确不接受该机制，缺口以裁决口径关闭；**CLOSED-ELSEWHERE** = 由其他里程碑实质关闭；**DEFERRED** = 显式延期。

| ID | 缺口（摘要） | 判定 | 依据 |
| --- | --- | --- | --- |
| SC-01 | npm 发布的 tarball 从未是门禁验证的那个 | **CLOSED** | candidate 打包一次 + digest 交接 + publish 逐文件校验（tarball/SBOM/receipt/notes）+ 全部 `--tarball` 门禁 + receipt 多层身份与资产清单；驱动发布绝对路径精确文件；E3 矩阵全链验证 |
| SC-02 | 发布不幂等；部分状态无法恢复 | **CLOSED** | reconcile 状态机 + 编排器；15 场景矩阵含 SIGKILL 四断点（draft/上传/npm/release publish 后）、starter 清理、冲突零 mutation、幂等 noop、真实 draft 列表查找（double 对齐真实 GitHub 404 语义）；E4 行为证据 NOT RUN 如实标注 |
| SC-03 | 无 registry 读回、无 asset digest 校验 | **CLOSED** | `classifyNpm`/`classifyGitHub` 字节级读回（integrity 必须存在且匹配 + compressed sha256 + API digest + tag 名）；深度 provenance oracle（subject/repo/path/ref/commit/trusted publisher/signatures）；dist-tag 读回；读回在每一后续 mutation（含发布 Release）之前执行；失败一律 retry/manual/conflict 绝不静默 |
| SC-04 | 发布范围 vs 平台证据不匹配 | **CLOSED-ELSEWHERE** | M8-D 跨平台验证程序已完成 macOS/Linux/Windows 同候选验证（15-input federated set，roadmap M8-D 行）；发布侧不新增平台声明，仅继承 M8-D 纪律 |
| SC-05 | 17 个第三方 action 全部可变 tag | **CLOSED** | 全部 pin 40 字符 SHA + 版本注释并升级受支持 major；加固 checker（AST/raw uses 交叉校验、引号/注释/flow fail-closed、write-all 拒绝、OIDC job action/命令白名单、trigger 归一化、guard/依赖链/timeout 规则）CI 强制；Dependabot weekly；M8-DEBT-04 = CLOSED / VERIFIED |
| SC-06 | `id-token: write` job 内运行 install/build | **CLOSED** | publish job 不安装/不构建/不打包/无 pnpm；仅 checkout + download + 校验 + 编排器（Node 标准库 + npm CLI）；checker 白名单与拓扑规则静态强制 |
| SC-07 | 任何能推 `v*` 的人都能发布；无环境保护、无 concurrency | **CLOSED-BY-RULING / 部分 CLOSED** | RDR-03 裁决：单人仓库**推 tag 即授权**，environment 审批明确拒绝；concurrency + cancel-in-progress:false + guard/timeout 已实现；publish 前以远端 tag 指针复核拒绝中途移动。遗留如实记录：仓库无 branch protection，能推 tag 者即能发布——这是裁决接受的单人模型 |
| SC-08 | tag 未签名 | **CLOSED-BY-RULING** | RDR-04 **REJECT ALL**：签名/验证要求被维护者明确拒绝；替代链为 tag↔commit↔manifest 一致性 + 远端 tag 指针复核 + provenance gitCommit 读回（0.0.1 起） |
| SC-09 | `bump-version`、`release-notes`、pack 门禁无测试 | **CLOSED** | pack 三门禁 `--tarball` 模式全分支测试；`release-notes`/`release-prepare` 精确 100%；`bump-version.mjs` 仍保留并 100% 覆盖但**不被 tag 流水线使用**（版本 bump 为维护者手动 + release-prepare 校验）；`release-prepare` 测试已与当前仓库 changelog 状态解耦 |
| SC-10 | 无 SBOM | **CLOSED** | CycloneDX 1.6 严格校验 + 确定性生成器；shipped closure 全量；SBOM 作为 **GitHub Release 资产**发布（不嵌入 tarball）；receipt 记录全部 release 资产清单 + SBOM/NOTICE 的 SHA-256 与生成器版本（RDR-06-A #5）；第三方可按 receipt 独立复算 |
| SC-11 | 无 license/NOTICE；bundle 缺 license 字段 | **CLOSED** | `sync-bundle-metadata` 生成 NOTICE（含项目自身名称/版本/license 文本 + shipped closure 依赖名称/版本/license/版权文本）并修正 bundle manifest；SPDX 表达式校验 fail-closed；`check-pack` 强制 `package/NOTICE` 成员 |
| SC-12 | 无漏洞审计通道 | **CLOSED** | 分层审计引擎（shipped moderate+ 硬门禁 / peer-host critical·high 必须未过期例外 / dev-test 仅报告）+ 例外注册表严格 schemaVersion/ISO 日期/过期校验 + SECURITY.md；8 条阻塞例外已按审查整改物化为 `security/audit-exceptions.json`（owner `cherrchen`，expiry `2027-06-30`）+ triage 记录；每周 scheduled audit `.github/workflows/security-audit.yml` 上传报告 artifact |
| SC-13 | 升级通道不构成发布证据 | **CLOSED（结构性；维护者确认）** | actions 升级通道已建（Dependabot weekly + 全 CI）；**发布不依赖任何升级通道证据**——每次发布在 tag 上从零重证全部门禁，升级证据是否充分因此不构成发布风险；npm 依赖升级策略按 RDR-07 明确不属 M8-F 范围。维护者整改授权（2026-12-23）确认该结构性关闭 |
| SC-14 | 无 `workflow_dispatch` 回退 | **CLOSED** | dispatch 恢复通道实现；tag-ref 约束 + guard 秒级拒绝非 tag + checker guard/依赖链静态强制；恢复幂等性矩阵验证；**非 tag dispatch 真实负向证据已执行（2026-12-24）**：run `51499968792`（`gh workflow run release.yml --ref main`，headSha `148a6ce`）conclusion failure，guard 在 `Fail fast unless this run targets a release tag` 以 `release runs require a tag ref (refs/tags/v*), got refs/heads/main` exit 1 拒绝，candidate/verify/publish skipped，零 npm/GitHub mutation，`origin/main` 未变；E4 仍 NOT RUN（该负向执行不构成 mutation/provenance 证据） |
| SC-15 | 无发布超时与 concurrency | **CLOSED** | release.yml 全 job timeout-minutes（reusable workflow call job 按 GitHub actionlint 规则豁免）+ 其他 workflow job 补齐；concurrency per-ref + cancel-in-progress:false；checker 强制 |
| SC-16 | 无 dist-tag 策略 | **CLOSED** | RDR-02 裁决直发 latest；dist-tag 读回 oracle（divergence=manual，绝不事后修补，且在公开 Release 发布前检查）；Verdaccio 语义差异已如实标注 |
| SC-17 | HEAD 未接入覆盖率 | **CLOSED-ELSEWHERE** | M8-E E-01f 已实现 CI coverage 硬门禁并在本轮持续执行（coverage lane sealed run + exact-100% gate PASS，`51273527534`） |
| SC-18 | 无 CODEOWNERS / SECURITY.md / dependabot | **CLOSED** | 三者就位（P2/P5/P7）；CODEOWNERS 无 enforcement 的事实如实写入文件头 |
| SC-19 | 源码目录不能直接 `dsh plugin add` | **CLOSED（本地源码目录，2026-12-24；含残余限制）** | 根 `package.json` `prepare` → `scripts/prepare-workspace.mjs` 在本地 `pnpm install` 后运行 `pnpm run build`，`GITHUB_ACTIONS=true` 默认跳过、`DSH_FUSION_PREPARE=1` 强制；`tests/engineering/prepare-workspace.spec.ts` scoped 9 passed；最终 formal coverage（working tree @ `148a6ce` + 未提交改动，`dirty=true`，sealed run `d82db14e-1cbc-461a-a245-7196686b9c36`）确认新脚本四指标精确 100%、Engineering 92/92 四指标精确 100%（Product 103/103；anti-regression PASS）；干净检出（无已构建 lib）非 GHA `pnpm install --frozen-lockfile` 经根 prepare 构建 `packages/bundle/lib/index.js`，`node scripts/smoke-compose.mjs` 32 passed / 0 failed / 0 skipped（经真实 `dsh plugin add /abs/.../packages/bundle`）；GHA-skip 路径干净检出不构建 lib 已观察；**残余限制**：raw git / GitHub 托管源安装仍不支持（git-hosted prepare 不运行根 workspace build；pnpm allowBuilds；包非自包含），应使用 npm 包或 packed tarball |
| SC-20 | 无 provenance 验证文档 | **CLOSED** | runbook §5/§8/§9 完整记录 trusted publisher 配置、oracle 链与 E4 清单；oracle 本身已实现并经真实 npmjs 数据结构探针验证；runbook 已与实现同步（mutation 顺序、读回前置、attempts、审计分级、SBOM 非嵌入、bootstrap 前置） |

## 验收条目（计划 Completion Criteria 逐条）

| # | 判据 | 状态 | 依据 |
| --- | --- | --- | --- |
| 1 | M8F-RDR-01～08 维护者裁决全部入档，计划按裁决修订一致 | **PASS** | `a23241f`；决策包 §11 裁决表；SC-13/19 整改授权确认 |
| 2 | Phase 1～8 各自独立提交合入，门禁全绿 | **PASS（8/8 + 整改）** | `396eaaf`/`71ecc3a`/`59a76a6`/`5d0282d`/`3f2e4ab`/`13a21ff`+`4dc4430`/`447a162`/`b83c4f4`；整改 `05e93dc`/`ddd5a71`；clean `ddd5a71` sealed/CI/evidence 全绿 |
| 3 | SC-01～20 属 M8-F 范围项全部 CLOSED 或显式延期；M8-DEBT-04 = CLOSED | **PASS** | 上表；SC-13 结构性关闭、SC-19 本地源码目录关闭（git-hosted 源安装残余限制已记录，无显式延期项）；M8-DEBT-04 = CLOSED / VERIFIED；本地最终验证（working tree @ `148a6ce` + 未提交改动，`dirty=true`）：`pnpm verify:all` / `pnpm test:coverage` / `pnpm coverage:gate` / 静态门禁全 EXIT 0，sealed run `d82db14e-1cbc-461a-a245-7196686b9c36` exact 100%×4 + anti-regression PASS（dirty，非 clean 检出）；收尾提交 `062965a` 已于 2026-12-24 推送，final-main CI `51502997383` / evidence `51502997259` SUCCESS（CI coverage lane 为 clean checkout 验证）；M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**（维护者签收，见 [m8-f-final-report.md](./m8-f-final-report.md) §6），E4 仍 NOT RUN |
| 4 | 恢复矩阵 10/10 + 故障注入 + 幂等/no-op 证据归档，证据等级如实标注 | **PASS（超额 15/15）** | `evidence/m8-f/recovery-matrix-final/matrix.json`（source identity 内嵌；S10a-d 四断点 + S05 故障注入） |
| 5 | artifact 身份链证据闭合；唯一 artifact 合同可被第三方按 receipt 独立复算 | **PASS** | receipt 多层身份 + 资产清单/SBOM/NOTICE 摘要/生成器版本 + 三门 rehearsal + control repack 一致性校验 + 独立复算测试 |
| 6 | 最终报告含 readiness verdicts；维护者签收 = M8-F 退出；真实发布授权仍保留 | **PASS（已签收，2026-12-24）** | 维护者签收 M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；[m8-f-final-report.md](./m8-f-final-report.md) §5/§6；真实发布授权仍保留到 M8-G 之后，E4 NOT RUN |

## Readiness Verdicts（ readiness ≠ 已验证的生产行为）

| 能力 | Verdict | 诚实限定 |
| --- | --- | --- |
| 机制就绪（mechanism readiness） | **READY（整改后）** | 全部机制实现、测试、矩阵验证；修复了真实 GitHub draft 查找、读回顺序、receipt 校验链路；无任何一项经过生产端真实运行 |
| 运营就绪（operational readiness） | **READY-WITH-PREREQUISITES** | runbook 完整；首发依赖：写入 `## [0.0.0]` 双语 CHANGELOG 段落、确认 `security/audit-exceptions.json` 覆盖且未过期（8 条，expiry `2027-06-30`）、执行 §4 bootstrap 序列与 §5 trusted publisher 配置（2 天时效窗） |
| 证据就绪（evidence readiness） | **E0-E3 COMPLETE / E4 ABSENT-BY-DESIGN** | E4 全部 NOT RUN；首发时必须按 runbook §9 清单现场取证 |
| M8-F 退出 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）** | 机制/运营/证据就绪判定如上；真实首发授权仍保留到 M8-G 之后；E4 全部 NOT RUN |
| 风险残余 | **如实记录** | Verdaccio/double 与生产的语义差、单人仓库无 branch protection（裁决接受）、`v0.0.0` 无 provenance（裁决接受的硬编码例外）、8 条例外 2027-06-30 到期需续期（非 tag dispatch 真实负向对照已于 2026-12-24 执行，run `51499968792`，零 mutation；E4 仍 NOT RUN） |
