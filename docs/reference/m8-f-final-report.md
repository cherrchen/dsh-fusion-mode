# M8-F 最终报告（Release Engineering & Supply Chain）

> 本文是 M8-F 的收尾报告，提交维护者签收。验收账本（SC-01～20 对账与 readiness verdicts）见 [m8-f-acceptance-ledger.md](./m8-f-acceptance-ledger.md)；证据导航见 [m8-f-evidence-index.md](./m8-f-evidence-index.md)；操作手册见[发布流程](../development/release-process.md)。
>
> **底线事实**：M8-F 交付的是机制、证据与运营就绪。**没有执行任何真实发布行为**——无 tag、无 npm publish、无 GitHub Release、无 production mutation。E4 证据全部 NOT RUN，这是设计使然而非缺陷。

## 1. 交付总览

| Phase | 内容 | 提交 |
| --- | --- | --- |
| 决策入档 | M8F-RDR-01～08 维护者裁决记录与计划修订 | `a23241f` |
| Phase 1 | 唯一 artifact 验证基础设施：`--tarball` 三门禁、receipt、`release-prepare` | `396eaaf` |
| Phase 2 | 供应链资产：确定性 SBOM（CycloneDX 1.6 严格校验）、NOTICE、分层漏洞审计、SECURITY.md | `71ecc3a` |
| Phase 3 | 恢复状态机纯核 + reconcile 编排器（bounded retry、mutation 记账、机器可核验报告） | `59a76a6` |
| Phase 4 | 本地证据基础设施：真实 adapters、Verdaccio harness、GitHub API double、fault proxy、14 场景矩阵 | `5d0282d` |
| Phase 5 | Actions 供应链：全量 SHA pin + 受支持 major 升级、policy checker、Dependabot | `3f2e4ab` |
| 可移植性修复 | 干净检出/win32 负向修复（覆盖剧场消除） | `13a21ff` |
| Phase 6 | `release.yml` 重设计（guard/verify/candidate/publish）、生产驱动、深度 provenance + dist-tag oracle、拓扑断言 | `4dc4430` |
| Phase 7 | 发布 runbook 双语、CODEOWNERS、M8-DEBT-04 关闭入档 | `447a162` |
| Phase 8 | 证据索引、验收账本、最终报告（本文） | 本批 |

## 2. 验证摘要

| 门禁 | 结果 |
| --- | --- |
| sealed run `fca04fd2-a717-44d9-b790-c0b9fc5823d0` | test execution PASS（274 files / 3,804 passed / 1 skipped）；completion gate exact-100%×4 PASS；object-level anti-regression PASS |
| 恢复矩阵（最终代码） | **14/14 PASS** — 完整首发流 / 幂等 / noop / 硬冲突与 asset 冲突零 mutation / publish 409 读回两分支 / starter 清理 / SIGKILL 三断点恢复 / bootstrap 干净停止 / publish 响应丢失故障注入（S05：服务端已 mutation 但 response 丢失，全部流量经 fault proxy） |
| final-main CI `51254874115`（`4dc4430`） | SUCCESS — 全 lane + coverage completion gate |
| final-main CI `51256790863`（`447a162`） | SUCCESS |
| final-main evidence `51256790948`（`447a162`） | SUCCESS — linux-lanes + **windows-lanes** 全绿（此前 win32 失败的 6 个测试由 `13a21ff` 修复并远端验证闭合） |
| lint / typecheck / docs:check / scope audit | 全绿（每次提交前） |

## 3. 关键设计裁决的实现落点

1. **唯一 artifact**：candidate 打包一次，digest 交接，publish 校验后发布同一个文件。receipt 多层身份（compressed/uncompressed/member/key-member + SHA-512 integrity）支持第三方独立复算。
2. **YAML 薄壳**：publish job 的全部逻辑是 `release-publish.mjs` 一个文件（wiring, not policy），编排器/状态机/adapters 全部精确 100% 覆盖。
3. **读回对账，绝不修补**：字节、integrity、dist-tag、trusted publisher、provenance 五层读回；provenance 深度 oracle 经真实 npmjs 数据探针建立提取路径（subject sha512 ↔ integrity 逐字节验证一致）；异常一律 manual/conflict，无 post-hoc dist-tag mutation。
4. **推 tag 即授权（RDR-03 裁决）**：无 environment、无 digest 评论；tag↔commit↔manifest 一致性在任何 mutation 之前。
5. **首发 bootstrap（RDR-02/03 裁决）**：`v0.0.0` 手动例外干净停止（`bootstrap-required`），绝不发起注定失败的 OIDC publish；`0.0.1` 起全自动。
6. **供应链加固（RDR-07/08 裁决）**：SHA pin + checker + Dependabot；OIDC job 无 install/build/pack；ubuntu-24.04 固定；缓存禁令；分层漏洞审计。

## 4. 诚实边界与残余风险

1. **E4 全部 NOT RUN**：所有 PASS 证据为 E0～E3。Verdaccio 不是 npmjs.com 克隆（dist-tag/OIDC/provenance 服务端行为不可证）；GitHub double 最高 E2；provenance oracle 的生产证据为零（提取路径经他人包验证）。首发时必须按 runbook §9 清单现场取证。
2. **裁决接受的模型残余**：单人仓库无 branch protection——能推 `v*` tag 者即能发布（RDR-03 裁决接受）；tag 不签名（RDR-04 REJECT ALL）；`v0.0.0` 永久无 provenance（硬编码精确版本例外，已记录于 receipt/报告设计）。
3. **非 tag dispatch 负向证据 NOT RUN**：需要真实 dispatch（未授权）；现有静态证据为 guard 实现 + checker 拓扑断言。建议获得授权后作为首发前的低成本取证项补做（秒级失败、零 mutation 风险）。
4. **两项 SC 判定请维护者确认**：SC-13 以"发布不依赖升级通道证据"结构性关闭；SC-19（`dsh plugin add` 人体工学）建议延期出 M8-F。详见验收账本。
5. **21 条 advisory 全部在传递链**（0 shipped）：triage 草稿已备，上游修复版本均存在但经 pinned host 树引入无法自主升级；例外注册表目前为空——首个发布前维护者需审阅 triage 并决定是否登记例外。

## 5. Readiness Verdicts（引用验收账本）

| 能力 | Verdict |
| --- | --- |
| 机制就绪 | **READY** |
| 运营就绪 | **READY-WITH-PREREQUISITES**（bootstrap 序列 + trusted publisher 2 天时效窗） |
| 证据就绪 | **E0-E3 COMPLETE / E4 ABSENT-BY-DESIGN** |
| M8-F 退出 | **提请维护者签收**；真实首发授权仍保留到 M8-G 之后 |

## 6. 维护者签收清单（建议）

1. 审阅验收账本的 SC-01～20 对账，重点确认 SC-07/08（裁决口径关闭）、SC-13、SC-19 两项待确认判定；
2. 审阅 runbook 的 bootstrap 序列与 trusted publisher 配置指引的可操作性；
3. 审阅 triage 草稿并决定 21 条传递链 advisory 的例外登记口径；
4. 决定是否授权补做"非 tag dispatch 负向取证"（秒级、零风险）；
5. 签收后 M8-F = COMPLETED；首发授权仍在 M8-G 之后另行授予。
