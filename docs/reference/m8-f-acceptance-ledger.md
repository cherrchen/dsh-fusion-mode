# M8-F 验收账本（Acceptance Ledger）

> 本文是 M8-F 验收条目与 SC-01～SC-20 关闭状态的唯一真源。证据导航见 [m8-f-evidence-index.md](./m8-f-evidence-index.md)；最终报告见 [m8-f-final-report.md](./m8-f-final-report.md)；缺口清单权威原文见 [m8-platform-release-audit.md §5](./m8-platform-release-audit.md)。

## 入口与状态

| 项 | 值 |
| --- | --- |
| 实施基线 | `main` `447a162`（docs commit；机制代码 frozen 于 `4dc4430`） |
| 决策 | M8F-RDR-01～08 全部维护者裁决入档（2026-12-22，[决策包](./m8-f-release-decision-package.md) §11） |
| sealed run | `fca04fd2-a717-44d9-b790-c0b9fc5823d0` — 三门分离全部 PASS |
| 恢复矩阵 | 14/14 PASS（最终代码） |
| final-main CI | `51254874115` SUCCESS（`4dc4430`，含 coverage lane completion gate PASS）；`51256790863` SUCCESS（`447a162`） |
| final-main evidence | `51256790948` SUCCESS（`447a162`）— linux + windows lanes 全绿 |
| 授权边界 | **真实 tag / npm publish / GitHub Release 全部 NOT RUN / 未授权** |

## SC-01～SC-20 逐项对账

判定图例：**CLOSED** = 机制实现且有本地证据；**CLOSED-BY-RULING** = 维护者裁决明确不接受该机制，缺口以裁决口径关闭；**CLOSED-ELSEWHERE** = 由其他里程碑实质关闭；**DEFERRED** = 显式延期，需维护者确认。

| ID | 缺口（摘要） | 判定 | 依据 |
| --- | --- | --- | --- |
| SC-01 | npm 发布的 tarball 从未是门禁验证的那个 | **CLOSED** | candidate 打包一次 + digest 交接 + publish 下载校验 + 全部 `--tarball` 门禁 + receipt 多层身份；驱动发布绝对路径精确文件；E3 矩阵全链验证 |
| SC-02 | 发布不幂等；部分状态无法恢复 | **CLOSED** | reconcile 状态机 + 编排器；14 场景矩阵含 SIGKILL 三断点、starter 清理、冲突零 mutation、幂等 noop；E4 行为证据 NOT RUN 如实标注 |
| SC-03 | 无 registry 读回、无 asset digest 校验 | **CLOSED** | `classifyNpm`/`classifyGitHub` 字节级读回（integrity + compressed sha256 + API digest）；深度 provenance oracle（subject/repo/path/ref/commit）；dist-tag 读回；读回失败一律 retry/manual 绝不静默 |
| SC-04 | 发布范围 vs 平台证据不匹配 | **CLOSED-ELSEWHERE** | M8-D 跨平台验证程序已完成 macOS/Linux/Windows 同候选验证（15-input federated set，roadmap M8-D 行）；发布侧不新增平台声明，仅继承 M8-D 纪律 |
| SC-05 | 17 个第三方 action 全部可变 tag | **CLOSED** | 全部 pin 40 字符 SHA + 版本注释并升级受支持 major；checker CI 强制；Dependabot weekly；M8-DEBT-04 = CLOSED / VERIFIED；final-main CI SUCCESS |
| SC-06 | `id-token: write` job 内运行 install/build | **CLOSED** | publish job 不安装/不构建/不打包/无 pnpm；仅 checkout + download + 编排器（Node 标准库 + npm CLI）；checker 拓扑规则静态强制 |
| SC-07 | 任何能推 `v*` 的人都能发布；无环境保护、无 concurrency | **CLOSED-BY-RULING / 部分 CLOSED** | RDR-03 裁决：单人仓库**推 tag 即授权**，environment 审批明确拒绝；concurrency + cancel-in-progress:false + guard/timeout 已实现。遗留如实记录：仓库无 branch protection，能推 tag 者即能发布——这是裁决接受的单人模型 |
| SC-08 | tag 未签名 | **CLOSED-BY-RULING** | RDR-04 **REJECT ALL**：签名/验证要求被维护者明确拒绝；替代链为 tag↔commit↔manifest 一致性 + provenance gitCommit 读回（0.0.1 起） |
| SC-09 | `bump-version`、`release-notes`、pack 门禁无测试 | **CLOSED** | pack 三门禁 `--tarball` 模式全分支测试；`release-notes`/`release-prepare` 精确 100%；`bump-version` 在新流程中不存在（版本 bump 为维护者手动 + release-prepare 校验），无遗留不可测逻辑 |
| SC-10 | 无 SBOM | **CLOSED** | CycloneDX 1.6 严格校验 + 确定性生成器；shipped closure 全量；SBOM 入包 + 入 release 资产 + receipt 记录其 digest |
| SC-11 | 无 license/NOTICE；bundle 缺 license 字段 | **CLOSED** | `sync-bundle-metadata` 生成 NOTICE 并修正 bundle manifest；`check-pack` 强制 `package/NOTICE` 成员；NOTICE 覆盖 shipped closure |
| SC-12 | 无漏洞审计通道 | **CLOSED** | 分层审计引擎（shipped fail-closed / 传递链 report-only / 例外注册表）+ SECURITY.md + triage 草稿；candidate 门禁接线 |
| SC-13 | 升级通道不构成发布证据 | **CLOSED（结构性）/ 请维护者确认** | actions 升级通道已建（Dependabot weekly + 全 CI）；**发布不依赖任何升级通道证据**——每次发布在 tag 上从零重证全部门禁，升级证据是否充分因此不构成发布风险；npm 依赖升级策略按 RDR-07 明确不属 M8-F 范围 |
| SC-14 | 无 `workflow_dispatch` 回退 | **CLOSED** | dispatch 恢复通道实现；tag-ref 约束 + guard 秒级拒绝非 tag；恢复幂等性矩阵验证 |
| SC-15 | 无发布超时与 concurrency | **CLOSED** | 全 job timeout-minutes；concurrency per-ref + cancel-in-progress:false；checker 拓扑强制 |
| SC-16 | 无 dist-tag 策略 | **CLOSED** | RDR-02 裁决直发 latest；dist-tag 读回 oracle（divergence=manual，绝不事后修补）；Verdaccio 语义差异已如实标注 |
| SC-17 | HEAD 未接入覆盖率 | **CLOSED-ELSEWHERE** | M8-E E-01f 已实现 CI coverage 硬门禁并在本轮持续执行（coverage lane PASS） |
| SC-18 | 无 CODEOWNERS / SECURITY.md / dependabot | **CLOSED** | 三者就位（P2/P5/P7）；CODEOWNERS 无 enforcement 的事实如实写入文件头 |
| SC-19 | 源码目录不能直接 `dsh plugin add` | **DEFERRED — 请维护者裁决** | 开发期人体工学项，与发布供应链无耦合；M8-F 各 phase 未覆盖；建议转入 M8-G 或独立 backlog |
| SC-20 | 无 provenance 验证文档 | **CLOSED** | runbook §5/§8/§9 完整记录 trusted publisher 配置、oracle 链与 E4 清单；oracle 本身已实现并经真实 npmjs 数据结构探针验证 |

## 验收条目（计划 Completion Criteria 逐条）

| # | 判据 | 状态 | 依据 |
| --- | --- | --- | --- |
| 1 | M8F-RDR-01～08 维护者裁决全部入档，计划按裁决修订一致 | **PASS** | `a23241f`；决策包 §11 裁决表 |
| 2 | Phase 1～8 各自独立提交合入，门禁全绿 | **PASS（8/8 提交）** | `396eaaf`/`71ecc3a`/`59a76a6`/`5d0282d`/`3f2e4ab`/`13a21ff`+`4dc4430`/`447a162`/本批；每次提交前 sealed/四门全绿 |
| 3 | SC-01～20 属 M8-F 范围项全部 CLOSED 或显式延期；M8-DEBT-04 = CLOSED | **PASS（待签收确认两项）** | 上表；SC-13 结构性关闭与 SC-19 延期需维护者确认；M8-DEBT-04 = CLOSED / VERIFIED |
| 4 | 恢复矩阵 10/10 + 故障注入 + 幂等/no-op 证据归档，证据等级如实标注 | **PASS（超额 14/14）** | `evidence/m8-f/recovery-matrix-final/`；E0～E4 总表 |
| 5 | artifact 身份链证据闭合；唯一 artifact 合同可被第三方按 receipt 独立复算 | **PASS** | receipt 多层身份 + 三门 rehearsal + control repack 实证 |
| 6 | 最终报告含 readiness verdicts；维护者签收 = M8-F 退出；真实发布授权仍保留 | **待签收** | [m8-f-final-report.md](./m8-f-final-report.md) |

## Readiness Verdicts（ readiness ≠ 已验证的生产行为）

| 能力 | Verdict | 诚实限定 |
| --- | --- | --- |
| 机制就绪（mechanism readiness） | **READY** | 全部机制实现、测试、矩阵验证；无任何一项经过生产端真实运行 |
| 运营就绪（operational readiness） | **READY-WITH-PREREQUISITES** | runbook 完整；首发依赖维护者执行 §4 bootstrap 序列与 §5 trusted publisher 配置（2 天时效窗） |
| 证据就绪（evidence readiness） | **E0-E3 COMPLETE / E4 ABSENT-BY-DESIGN** | E4 全部 NOT RUN；首发时必须按 runbook §9 清单现场取证 |
| 风险残余 | **如实记录** | Verdaccio/double 与生产的语义差、单人仓库无 branch protection（裁决接受）、`v0.0.0` 无 provenance（裁决接受的硬编码例外） |
