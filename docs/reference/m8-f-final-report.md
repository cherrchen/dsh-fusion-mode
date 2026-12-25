# M8-F 最终报告（Release Engineering & Supply Chain）

> 本文是 M8-F 的收尾报告，**已获维护者签收：COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**。验收账本（SC-01～20 对账与 readiness verdicts）见 [m8-f-acceptance-ledger.md](./m8-f-acceptance-ledger.md)；证据导航见 [m8-f-evidence-index.md](./m8-f-evidence-index.md)；操作手册见[发布流程](../development/release-process.md)。
>
> **底线事实**：M8-F 交付的是机制、证据与运营就绪。**没有执行任何真实发布行为**——无 tag、无 npm publish、无 GitHub Release、无 production mutation。E4 证据全部 NOT RUN，这是设计使然而非缺陷。
>
> **整改记录（2026-12-23）**：独立审查发现并已修复：GitHub draft Release 查找端点错误（真实 GitHub 对 `/releases/tags/{tag}` 的 draft 返回 404）、读回顺序晚于公开提交点、receipt 缺少 RDR-06-A #5 要求的资产/SBOM/NOTICE/验证/provenance 期望字段、publish 未校验 receipt、恢复矩阵归档早于最终代码、weekly 审计工作流缺失、workflow policy checker 可绕过、bootstrap 前置缺失、测试与版本绑定及 m4 driver 覆盖分支的计时依赖、win32 skip 未登记。整改提交 `05e93dc`、`ddd5a71`（本批为文档收尾）；无真实发布授权变更。
>
> **2026-12-24 补充**：真实非 tag `workflow_dispatch` 负向对照已执行（run `51499968792`，guard 拒绝非 tag ref、零 npm/GitHub mutation；E4 仍 NOT RUN）；SC-19 本地源码目录安装已修复并关闭（根 `prepare` 在本地 install 后 build；`tests/engineering/prepare-workspace.spec.ts` scoped 9 passed，干净检出经真实 `dsh plugin add <abs>/packages/bundle` + `smoke-compose` 32/32 PASS，GHA-skip 路径实测不构建 lib）；raw git / GitHub 托管源码安装仍不支持（残余限制，请用 npm 包或 packed tarball）；本地最终验证（working tree @ `148a6ce` + 未提交改动，`dirty=true`）：`pnpm verify:all` / `pnpm test:coverage` + `pnpm coverage:gate` / 静态门禁全 EXIT 0，sealed run `d82db14e-1cbc-461a-a245-7196686b9c36` 确认四指标精确 100%×4（Product 103/103、Engineering 92/92）与 anti-regression PASS，新脚本完整覆盖精确 100%；该本地 coverage run 为 dirty working tree（非 clean 检出）；收尾提交 `062965a7eb30835517fbd62b07a29ba7e1bf1aaa` 已于 2026-12-24 推送 origin/main，final-main CI `51502997383` SUCCESS（verify×3 / releases / coverage clean-checkout sealed run + exact-100% completion gate / gate 全绿，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997383 ）与 evidence `51502997259` SUCCESS（linux-lanes + windows-lanes，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997259 ），即 clean-checkout 验证已在 CI 完成；维护者已于 2026-12-24 签收 M8-F（COMPLETED / MAINTAINER ACCEPTED）；E4 仍 NOT RUN。

## 1. 交付总览

| Phase | 内容 | 提交 |
| --- | --- | --- |
| 决策入档 | M8F-RDR-01～08 维护者裁决记录与计划修订 | `a23241f` |
| Phase 1 | 唯一 artifact 验证基础设施：`--tarball` 三门禁、receipt、`release-prepare` | `396eaaf` |
| Phase 2 | 供应链资产：确定性 SBOM（CycloneDX 1.6 严格校验）、NOTICE、分层漏洞审计、SECURITY.md | `71ecc3a` |
| Phase 3 | 恢复状态机纯核 + reconcile 编排器（bounded retry、mutation/attempt 记账、机器可核验报告） | `59a76a6` |
| Phase 4 | 本地证据基础设施：真实 adapters、Verdaccio harness、GitHub API double、fault proxy、恢复矩阵 | `5d0282d` |
| Phase 5 | Actions 供应链：全量 SHA pin + 受支持 major 升级、policy checker、Dependabot | `3f2e4ab` |
| 可移植性修复 | 干净检出/win32 负向修复（覆盖剧场消除） | `13a21ff` |
| Phase 6 | `release.yml` 重设计（guard/verify/candidate/publish）、生产驱动、深度 provenance + dist-tag oracle、拓扑断言 | `4dc4430` |
| Phase 7 | 发布 runbook 双语、CODEOWNERS、M8-DEBT-04 关闭入档 | `447a162` |
| Phase 8 | 证据索引、验收账本、最终报告 | `b83c4f4` |
| 独立审查整改 | 恢复/供应链/证据/测试全部审查发现的最小修复与重证 | `05e93dc`、`ddd5a71`、本批 |

## 2. 验证摘要

| 门禁 | 结果 |
| --- | --- |
| sealed run `668ec8d8-a902-4074-8d9c-67c3992c7da8`（clean `ddd5a71`，`dirty=false`） | test execution PASS（274 files / 3,871 passed / 1 skipped / 0 failed，共 3,872 tests）；completion gate exact-100%×4 PASS；object-level anti-regression PASS（regressions 0）；historical 11 精确映射 PASS |
| 恢复矩阵（最终代码，source identity 内嵌） | **15/15 PASS** — 完整首发流 / 幂等 / noop / 硬冲突与 asset 冲突零 mutation / publish 409 读回两分支 / starter 清理 / SIGKILL 四点恢复（S10d：release publish 后 killed→零 mutation noop）/ bootstrap 干净停止 / publish 响应丢失故障注入（全部流量经本地离线 fault proxy；本地 Verdaccio 无 npmjs uplink） |
| final-main CI `51273527534`（`ddd5a71`） | **SUCCESS** — verify×3 / coverage（sealed run + exact-100%×4 gate）/ releases / gate 全绿 |
| final-main evidence `51273527562`（`ddd5a71`） | **SUCCESS** — linux-lanes + **windows-lanes**（含 win32 skip policy 登记后的采集） |
| 本地全链 `pnpm verify:all`（`ddd5a71`） | exit 0 — lint / typecheck / build / test（274 files / 3,870 passed / 1 skipped）/ smoke:compose 32/32 / pack:check / types:packed / smoke:packed |
| 静态门禁 | `workflow:check` / `docs:check` / `compat:check` / `security-audit` 全 PASS（8 条例外未过期，expiry `2027-06-30`） |
| 收尾提交 CI `51502997383` / evidence `51502997259`（`062965a`，2026-12-24） | **SUCCESS** — 提交 `062965a7eb30835517fbd62b07a29ba7e1bf1aaa` 已推送 origin/main；final-main CI `51502997383`：verify×3（ubuntu-latest/macos-latest/ubuntu-22.04）/ releases / coverage lane（**clean checkout** sealed run + exact-100% completion gate）/ gate 全绿（https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997383 ）；evidence `51502997259`：linux-lanes + windows-lanes 均 success（https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997259 ）；本地 sealed run `d82db14e…` 的 dirty working tree 采集与 CI clean-checkout 验证如实区分 |
| 本地最终验证（2026-12-24，working tree @ `148a6ce` + 未提交改动，`dirty=true`） | `pnpm verify:all` **EXIT 0** — lint / typecheck / build / test（275 files / 3,880 passed / 1 skipped / 0 failed）/ smoke:compose 32/32 / pack:check（127 members）/ types:packed / smoke:packed；`pnpm test:coverage` + `pnpm coverage:gate` **EXIT 0**，sealed run `d82db14e-1cbc-461a-a245-7196686b9c36`：275 files / 3,881 tests = 3,880 passed / 1 skipped / 0 failed，Product 103/103 与 Engineering 92/92 四指标精确 100%，object-level anti-regression PASS（regressions 0 / historical 11 / anomalies 0）；`compat:check` / `docs:check` / `workflow:check` / `security-audit` 全 exit 0（shipped clean，21 advisories，verdict PASS）；该 run 的 coverage manifest `git dirty=true`，**非 clean 检出** |

## 3. 关键设计裁决的实现落点

1. **唯一 artifact**：candidate 打包一次，digest 交接，publish 校验后发布同一个文件。receipt 记录多层身份（compressed/uncompressed/member/key-member + SHA-512 integrity）、完整 release 资产清单（tarball/SBOM/NOTICE 摘要 + 生成器版本 + 自引用 receipt）、验证与审计摘要、control repack 一致性、以及 provenance 期望（`v0.0.0` 手动例外显式记录），支持第三方按 receipt 独立复算。
2. **YAML 薄壳**：publish job 全部逻辑是 `release-publish.mjs`（先验证 receipt 结构/tag/commit/tarball+SBOM 摘要，再驱动同一恢复编排器）；编排器/状态机/adapters 全部精确 100% 覆盖。
3. **读回对账，绝不修补**：draft Release 经认证的 releases 列表端点分页查找（真实 GitHub `/releases/tags/{tag}` 对 draft 返回 404，double 已如实建模）；字节、integrity、dist-tag、trusted publisher、provenance 全链读回在**每一后续 mutation（含发布 GitHub Release 的公开提交点）之前**执行；provenance 深度 oracle 经真实 npmjs 数据探针建立提取路径；异常一律 manual/conflict，无 post-hoc dist-tag mutation。
4. **推 tag 即授权（RDR-03 裁决）**：无 environment、无 digest 评论；tag↔commit↔manifest 一致性在任何 mutation 之前，并在 publish 前以 `git ls-remote` 复核远端 tag 指向本次 commit；handoff 逐文件验证 tarball/SBOM/receipt/notes digest。
5. **首发 bootstrap（RDR-02/03 裁决）**：仅精确 `v0.0.0` 在包不存在时干净停止（`bootstrap-required`，零 mutation）；其他版本 package-absent 为 manual；`0.0.1` 起全自动。
6. **供应链加固（RDR-07/08 裁决）**：SHA pin + 加固 checker（AST/raw `uses` 交叉校验、拒绝 write-all、OIDC job action/命令白名单、trigger 归一化、guard/依赖链/timeout 规则）+ Dependabot；OIDC job 无 install/build/pack；ubuntu-24.04 固定；缓存禁令；分层漏洞审计（shipped moderate+ 硬门禁 / peer-host critical·high 未过期例外 / dev/test 仅报告）+ 每周 scheduled audit workflow；8 条阻塞例外已登记（owner `cherrchen`，expiry `2027-06-30`）。

## 4. 诚实边界与残余风险

1. **E4 全部 NOT RUN**：所有 PASS 证据为 E0～E3。Verdaccio 不是 npmjs.com 克隆（dist-tag/OIDC/provenance 服务端行为不可证）；GitHub double 最高 E2；provenance oracle 的生产证据为零（提取路径经他人包验证）。首发时必须按 runbook §9 清单现场取证。
2. **裁决接受的模型残余**：单人仓库无 branch protection——能推 `v*` tag 者即能发布（RDR-03 裁决接受）；tag 不签名（RDR-04 REJECT ALL）；`v0.0.0` 永久无 provenance（硬编码精确版本例外，已记录于 receipt `provenanceExpectation` 与 publish report `provenanceExemption`）。
3. **非 tag dispatch 负向证据已真实执行（2026-12-24）**：维护者授权后执行 `gh workflow run release.yml --ref main`，GitHub Actions run `51499968792`（event `workflow_dispatch`，headBranch `main`，headSha `148a6ce8656764bcad1d7c37a0ea147b69e04b2d`）conclusion **failure**；guard job 在 `Fail fast unless this run targets a release tag` 步骤以 `release runs require a tag ref (refs/tags/v*), got refs/heads/main` exit 1 拒绝，candidate / verify / publish 全部 skipped，**零 npm/GitHub mutation**，`origin/main` 未变；URL https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51499968792 。**该执行是真实 GitHub Actions 负向对照，不是 E4 mutation / provenance 证据；E4 仍全部 NOT RUN。**
4. **漏洞例外到期风险**：21 条 advisory 全部在传递链（0 shipped）；8 条 critical/high 例外于 `2027-06-30` 到期，未续期则 candidate 审计门禁自动 fail-closed；undici 组列为 0.3.x 兼容评估最高优先级动因。dev+test 2 条不阻塞、本轮未修复。
5. **两项 SC 判定**：维护者整改授权（2026-12-23）确认 SC-13 按结构性关闭；SC-19 本地源码目录安装已于 2026-12-24 关闭（根 `prepare` 在本地 `pnpm install` 后 build；scoped 单测 9 passed、最终验证（working tree @ `148a6ce` + 未提交改动，`dirty=true`）确认脚本完整覆盖四指标精确 100% 且 `verify:all` / `coverage:gate` / 静态门禁全 EXIT 0、干净检出真实 `dsh plugin add <abs>/packages/bundle` smoke 32/32 PASS、GHA-skip 实测不构建 lib），**残余限制**：raw git / GitHub 托管源码安装仍不支持（git-hosted prepare 不运行根 workspace build；pnpm allowBuilds；包非自包含），请改用 npm 包或 packed tarball。

## 5. Readiness Verdicts（引用验收账本）

| 能力 | Verdict |
| --- | --- |
| 机制就绪 | **READY（整改后）** |
| 运营就绪 | **READY-WITH-PREREQUISITES**（首发前：写入 `## [0.0.0]` CHANGELOG 双语段落、确认 `security/audit-exceptions.json` 未过期、执行 bootstrap 序列、配置 trusted publisher 2 天时效窗） |
| 证据就绪 | **E0-E3 COMPLETE / E4 ABSENT-BY-DESIGN** |
| M8-F 退出 | **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；真实首发授权仍保留到 M8-G 之后 |

## 6. 维护者签收记录（2026-12-24）

维护者已于 2026-12-24 审阅并签收 M8-F（**COMPLETED / MAINTAINER ACCEPTED**），确认：

1. 验收账本的 SC-01～20 对账（SC-13 结构性关闭；SC-19 本地源码目录关闭，git-hosted 源安装残余限制已记录）；
2. runbook 的 bootstrap 序列与 trusted publisher 配置指引（含 CHANGELOG 与审计例外前置）；
3. `security/audit-exceptions.json`（8 条，expiry `2027-06-30`）与 weekly audit workflow；
4. 非 tag dispatch 负向取证已于 2026-12-24 真实执行（run `51499968792`，guard 拒绝非 tag ref、candidate/verify/publish skipped、零 mutation；E4 仍 NOT RUN）。

**签收结论**：M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；真实 tag / npm publish / GitHub Release 仍未授权，首发授权保留到 M8-G 之后另行授予；E4 仍全部 NOT RUN。
