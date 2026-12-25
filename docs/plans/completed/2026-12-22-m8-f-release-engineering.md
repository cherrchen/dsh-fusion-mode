# M8-F — Release Engineering & Supply Chain（实施计划）

> **状态（2026-12-24）：COMPLETED / MAINTAINER ACCEPTED（2026-12-24）。** 历史状态：2026-12-23 IMPLEMENTATION + REVIEW REMEDIATION COMPLETE / PENDING MAINTAINER ACCEPTANCE；维护者于 2026-12-24 签收 M8-F 并归档本计划。M8F-RDR-01～08 维护者裁决已记录于 [决策包 §11](../../reference/m8-f-release-decision-package.md)，本计划已按裁决修订。裁决总原则：**"一切简化，简单普通的单人小项目"**——无 environment 审批、无 digest 评论机制、无任何 GitHub 平台加固设置；推 tag 即显式发布授权；首发 `v0.0.0` 直发 `latest`。**M8-F 全阶段仍不执行真实 npm publish、不创建真实 GitHub Release、不向远端推送 tag；真实首发授权保留到 M8-G 之后。** 2026-12-23 独立审查整改（提交 `05e93dc`、`ddd5a71`）已关闭审查发现：draft 列表查找、读回前置、receipt 资产/摘要/期望字段与 publish 校验、checker 加固、审计例外物化与 weekly workflow、bootstrap 前置文档、矩阵 15/15（含 source identity）、测试解耦、m4 driver 覆盖确定性。
>
> **2026-12-24 补充：** 非 tag `workflow_dispatch` 真实负向对照已执行（run `51499968792`，guard 拒绝非 tag ref，零 npm/GitHub mutation；E4 仍 NOT RUN）；SC-19 本地源码目录安装关闭（根 `prepare` 在本地 install 后 build；scoped 单测 9 passed，干净检出经真实 `dsh plugin add <abs>/packages/bundle` smoke 32/32 PASS，GHA-skip 路径实测不构建 lib；raw git / GitHub 托管源安装仍不支持，记录为残余限制）；最终验证（working tree @ `148a6ce` + 未提交改动，`dirty=true`）：`pnpm verify:all` EXIT 0（275 files / 3,880 passed / 1 skipped / 0 failed；smoke:compose 32/32；pack:check 127 members；types:packed / smoke:packed passed），`pnpm test:coverage` + `pnpm coverage:gate` EXIT 0，sealed run `d82db14e-1cbc-461a-a245-7196686b9c36`（Product 103/103、Engineering 92/92 四指标精确 100%，新脚本完整覆盖精确 100%，anti-regression PASS；coverage manifest `git dirty=true`，非 clean 检出），静态门禁 compat/docs/workflow/security-audit 全 exit 0；收尾提交 `062965a7eb30835517fbd62b07a29ba7e1bf1aaa` 已于 2026-12-24 推送 origin/main，final-main CI `51502997383` SUCCESS（verify×3 ubuntu-latest/macos-latest/ubuntu-22.04 / releases / coverage lane clean-checkout sealed run + exact-100% completion gate / gate 全绿，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997383 ）与 evidence `51502997259` SUCCESS（linux-lanes + windows-lanes，https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51502997259 ）——本地 sealed run `d82db14e…` 仍为 dirty working tree 采集，CI coverage lane 为 `062965a` 的 clean-checkout 验证；当时状态为 PENDING MAINTAINER ACCEPTANCE（后于 2026-12-24 获维护者签收，见上），E4 仍 NOT RUN。

> **归档（2026-12-24）：** 本计划已迁移至 `docs/plans/completed/` 归档；M8-F = **COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**。真实 tag / npm publish / GitHub Release 仍未授权（保留到 M8-G 之后）；E4 仍全部 NOT RUN。

## Goal

在 `cherrchen/dsh-fusion-preset` 当前 `main`（入口 `7d540d283f2de07a4791132564fecbb51939c9ec`，M8-F-PRE 已推送）上实现 m8-technical-design §F 合同的唯一正式发布 Artifact 链：

```text
Pinned Source → Approved Version → Build/Pack（一次）→ Immutable Artifact
Identity（SHA-256 记录）→ Verification（pack:check / types:packed /
smoke:packed / coverage / security）→ Explicit Release Authorization →
Publish Exact Verified Artifact（npm + GitHub Release 同一文件）→
Remote Reconciliation（读回比对）
```

具体目标：

1. **唯一 Artifact**：全流水线只打包一次；验证、发布、对账绑定同一文件的多层摘要身份。
2. **显式授权（裁决口径）**：maintainer 推送 release tag 的刻意动作即授权；workflow 验证 tag 名精确等于 `v`+manifest version 后才允许任何远端 mutation。
3. **恢复状态机**：覆盖 npm 未发布/已发布匹配/已存在不匹配、Release 不存在/草稿/已发布、asset 缺失/匹配/冲突/starter、中途失败、回执丢失、重复运行。
4. **供应链闭合**：SC-01～SC-20 中属 M8-F 范围的每一项关闭或显式裁决延期；actions 升级并 pin 完整 SHA（关闭 M8-DEBT-04）；SBOM、NOTICE/license、漏洞审计通道、SECURITY.md/dependabot/CODEOWNERS 就位。
5. **证据**：本地 Verdaccio 端到端矩阵 + 故障注入矩阵 + artifact 身份链证据 + CI 静态/负向验证；证据等级 E0～E4 如实标注，E4 全部 NOT RUN。

## Background

- 合同权威：[m8-technical-design.md §F](../../architecture/m8-technical-design.md)；缺口清单权威：[m8-platform-release-audit.md §5 SC-01～SC-20](../../reference/m8-platform-release-audit.md)。
- 决策权威：[m8-f-release-decision-package.md](../../reference/m8-f-release-decision-package.md)（M8F-RDR-01～08，本文简引不复制）。
- 既定前提：DEC-M8F-01（0.2.2-rc.5 peer pin 首发，不启动 0.3.x 兼容）；DEC-M8F-02（ci/evidence concurrency 已完成）。
- 已核实事实全部记录在 RDR §2，本计划不再重复，只引用结论。

## Current State（2026-12-22 核实）

- PRE commit `7d540d2` 已推送；CI/evidence concurrency 远端行为验证通过（push/dispatch 互不取消、同 ref 旧运行自动取消）。
- `release.yml` 现状：tag `v*` 触发 → reusable ci.yml verify → publish job 内 install/build/**重新打包** → `pnpm publish --provenance`（OIDC job 内执行依赖安装与打包，SC-06）→ `gh release create` 附 tarball；无 environment、无 concurrency、无 timeout、无恢复语义。
- 三道 packed gates（`check-pack` / `check-packed-types` / `smoke-packed`）各自独立 `packTarball()`，不接受预打包 tarball——单 artifact 重构的首要对象。
- `scripts/check-pack.mjs` 已有 `artifactIdentity()`（compressed/uncompressed/member/key-member 多层摘要），可扩展为 receipt 权威，不需要重写 tar reader。
- 全部 5 个 workflow、17 个第三方 actions 使用可变 `@v4` tag（node20 runtime，SC-05）；pin 目标版本/SHA 已在 RDR §2.3 核实。
- npm 上 `dsh-fusion-preset` 为 E404（首发 bootstrap 是真实约束）；仓库无 environments/rulesets/immutable releases/SECURITY.md/dependabot/CODEOWNERS。
- 漏洞基线：21 条 advisory，全部经上游 `@deepseek-ai/dsh*` transitive 或 dev/test 链；bundle 直接 runtime deps（zod、schemastery）路径上无 advisory。

## Scope

1. 唯一 artifact 重构：三道 packed gates 接受 `--tarball`；artifact receipt schema 与生成/验证脚本。
2. 恢复状态机 orchestrator（`scripts/release-*.mjs` 系列）：纯函数决策核心 + npm/registry adapter + GitHub adapter + approvals 验证 + 幂等恢复。
3. 本地证据设施：Verdaccio 7.2.0 端到端 harness、GitHub API double（真实 HTTP 客户端/服务端语义由测试实现，E2 级）、fault-injection proxy、SIGKILL 断点矩阵。
4. `release.yml` 重设计：verify（reusable）→ candidate（ubuntu-24.04 固定，build/pack 一次+控制重打包对照+三道 gates 同一 tarball+receipt+artifact 上传）→ publish（environment 保护、OIDC、无 install/build/pack、精确 tarball 发布、GitHub Release draft-first、读回对账）；`workflow_dispatch` 恢复通道（以目标 tag 为 ref）。
5. 供应链资产：actions 升级+SHA pin+版本注释+静态 policy checker+dependabot；SBOM（CycloneDX 1.6 deterministic generator）；NOTICE/license 补全；三层分级漏洞审计门禁+exceptions registry；SECURITY.md；CODEOWNERS。
6. 操作 runbook 文档 + CODEOWNERS（**裁决后 GitHub 侧无任何外部设置需要配置**，原外部设置脚本取消）。
7. 证据索引、验收账本、最终报告（readiness verdicts）；文档双语同步。

## Non-goals

- 不执行真实 npm publish / 真实 GitHub Release / 远端 tag push（含 alpha bootstrap）；M8-F 退出 = 机制与证据签收，真实首发授权保留到 M8-G 之后。
- 不启动 0.3.x 兼容迁移（DEC-M8F-01）。
- 不改变 `main` 分支的直接推送/PR 工作流（更大范围的开发流程决策，超出 SC-07 关闭所需）。
- 不引入 npm 依赖自动更新通道（dependabot 仅 github-actions ecosystem）；不自动升级 `@deepseek-ai/dsh*`。
- 不以验收为名做无边界重构；发现真实缺陷走"复现+最小整改+独立审查+回归"。
- 不把 Verdaccio/GitHub double 行为冒充 npmjs.com/github.com E4 证据。
- 不降低 coverage/changed-code/historical/docs 任何门禁。
- 不配置任何 GitHub 平台加固设置（RDR-04 裁决：immutable releases / rulesets / 签名验证都不做）；不实现 environment 审批与 digest 评论机制（RDR-03 裁决）。

## Design

### 1. 目标流水线拓扑

```text
push tag v* 或 workflow_dispatch(ref=tag)
  └─ verify      : reusable ci.yml（现有门禁全集，无改动复用）
  └─ candidate   : ubuntu-24.04 / Node 24.22.3 / pnpm 11.25.0 固定
                   checkout(tag↔commit 一致性验证) → install --frozen-lockfile
                   → build → pack 一次 → 同 runner 控制重打包对照
                   → pack:check / types:packed / smoke:packed --tarball <同一文件>
                   → security-audit → sbom/notice 生成 → receipt 生成
                   → upload-artifact(tarball + receipt + sbom + notice)
  └─ publish     : 无 environment 门（RDR-03 裁决：推 tag 即授权）
                   permissions: id-token+contents 最小化；无 install/build/pack
                   download-artifact(digest 校验) → orchestrator 恢复状态机：
                   preflight 只读分类 → 冲突预检（任何 mutation 之前）
                   → draft release（私有、可逆）→ asset 上传+轮询对账
                   → npm publish 精确 tarball → registry 读回对账
                   → release publish（公开固化点）→ 最终对账+receipt 输出
```

关键边界：

- **OIDC publish job 不执行 `pnpm install`、不 build/test/pack、不安装 pnpm**（关闭 SC-06）；npm CLI 仅作 registry 传输层（RDR-01-A）。
- **授权一致性**：orchestrator 在任何远端 mutation 前验证 tag 名精确等于 `v`+manifest version、checkout commit 与 tag 指向一致；不一致 → 零 mutation 退出（RDR-03 裁决：不设 environment 审批，推 tag 即授权）。
- **concurrency**：`release.yml` 自身 group 必须与 ci.yml 在 reusable-call 路径的有效 group 不同。ci.yml 注释已记录：workflow_call 内 `github.workflow` 解析为调用方名称 `Release`，有效 group = `Release-refs/tags/v*`。release.yml 采用 `group: release-publish-${{ github.ref }}`、`cancel-in-progress: false`——发布操作永远不可被中途取消，重复触发排队而非抢占；全 job 设置 timeout-minutes。
- **trigger**：tag push + `workflow_dispatch`（必须显式选择目标 tag 作为运行 ref），两通道语义一致。

### 2. Artifact receipt schema

`release-candidate.json`（随 artifact 上传、随 Release 归档）：

| 字段组 | 内容 |
| --- | --- |
| schemaVersion / generator | 版本化 schema + 生成器版本 |
| source | commit SHA、tag 名、tag 引用解析 SHA、tag↔commit 一致性验证结果、manifest version 一致性 |
| artifact | compressed SHA-256/bytes、SHA-512 hex+base64（= npm `dist.integrity` 口径）、uncompressed tar SHA-256/bytes、sorted member-manifest digest、member count、key member hashes |
| reproducibility | 同 runner 控制重打包 compressed SHA-256 对照结果 |
| toolchain | runner os/arch、Node/pnpm/npm 版本、lockfile digest |
| verification | verify run id/result、三道 gates 结果、security-audit 摘要、SBOM/NOTICE digest |
| provenance-expectation | 预期的 workflow path/repository/ref；`0.0.0` manual bootstrap 例外标记 |

自引用限制：receipt 不包含自身 digest；npm tarball 本体 digest 是身份链主锚点，其余 asset 由 artifact immutable handoff + receipt 清单防护。

### 3. 恢复状态机决策表

```text
输入：本地 receipt + npm registry 状态 + GitHub release/asset 状态 + approvals 状态
```

| npm 状态 | GitHub 状态 | 行动 |
| --- | --- | --- |
| absent | absent/draft | preflight → draft/assets → publish npm → readback → publish release |
| absent | published+assets exact | 异常次序（先 Release 后 npm）→ conflict/manual，不猜测 |
| exact match | 任意非冲突 | **不重复 publish**；继续 GitHub 恢复 |
| mismatch | 任意 | hard conflict，零 mutation |
| unknown（回执丢失） | 任意 | bounded readback 重试分类后才行动；分类不出 → manual |

GitHub 侧：draft 可修改/补齐；published + asset digest mismatch → conflict（immutable 不可修，如实报告）；`state=starter` asset → 仅删除该未完成 asset 后重传（draft 内唯一允许的自动删除）；asset 上传后 eventual consistency 轮询（有界 backoff）；重复运行终态 exact → no-op success 且测试断言零新增 mutation。

### 4. npm 读回对账（oracle）

- metadata：`dist.integrity`（SHA-512 base64）与本地 receipt 相等；版本存在；dist-tag 指向正确 channel。
- 下载 tarball 重新计算 compressed SHA-256 与 receipt 相等。
- trusted publishing 结构验证（`0.0.1` 起）：`_npmUser.trustedPublisher.id=github`、`dist.signatures` 非空、`dist.attestations` subject sha512 = artifact、workflow repository/path/ref/gitCommit 指向本仓库 `release.yml` 与本 tag commit。
- `0.0.0` manual bootstrap 例外：该版本（首发，manual publish）无 provenance/trustedPublisher，orchestrator 仅在 exact-version 硬编码例外 + 显式输入确认下接受，并在 receipt/final report 永久记录。
- dist-tag 不做 post-hoc mutation；读回错误 → conflict/manual。

### 5. 供应链资产设计

- **Actions pin**：全部第三方 actions 升级到 RDR §2.3 核实的受支持 majors 并 pin 40-char SHA + `# vX.Y.Z` 注释；实现时重新解析最新受支持版本再固化。`scripts/check-workflow-security.mjs` 静态门禁：mutable ref、缺失注释、OIDC job 内 install/build/pack、过宽 permissions、`pull_request_target` 一律 fail。dependabot 仅 github-actions、weekly。
- **SBOM**：CycloneDX 1.6 JSON，deterministic generator 从 bundle manifest + pnpm lockfile 推导 shipped runtime closure；DSH peers 以 machine-readable properties 区分 `runtime`/`peer`/`dev-test-excluded`，绝不冒充 shipped；schema validation（ajv 系列 exact pin）；pack 后生成、含 artifact digest、作为 Release asset 不嵌入 tarball。
- **NOTICE/license**：bundle `package.json` 补 `license: "MIT"`；`files` 加 `NOTICE`；`sync-bundle-metadata.mjs` 生成 bundle 内 LICENSE+NOTICE（项目自身+zod+schemastery 的 license/copyright 文本）；缺失/未知 license fail closed。
- **漏洞审计**：`scripts/security-audit.mjs` 三层分级——shipped runtime closure moderate+ 硬门禁；peer/host closure 完整报告，critical/high 需 maintainer-accepted exception 或修复；dev/test 完整报告+weekly scheduled audit 不阻塞主线。`security/audit-exceptions.json` machine-readable，每条含 advisory/package/scope/path/reason/owner/expiry/link，过期即 fail。
- **SECURITY.md / CODEOWNERS**：SECURITY.md 定义漏洞报告渠道与支持版本口径；CODEOWNERS 最小化（`* @cherrchen`），如实标注单人仓库边界。

### 6. 继承成本结构的落法

- 全部新增/修改 `scripts/*.mjs` 与 `security/*.json` 校验逻辑进 coverage 范围，四指标精确 100%（含分支：每个恢复分支、每个冲突分支、每个故障注入路径都有测试）。
- workflow yaml 保持薄壳：decision logic 全部在 scripts；yaml 只做 job 编排、permissions、artifact handoff。
- 测试/产品源变更会移动 testHarness/program 指纹 → evidence.yml 三平台 lane 按标准流程重采（预期内）。
- 每 Phase 独立可审查提交，不混合其他里程碑内容；提交一律无 AI 署名。

## Implementation

### Phase 1 — 唯一 artifact 基础设施（独立提交）

1. `check-pack.mjs` / `check-packed-types.mjs` / `smoke-packed.mjs` 增加 `--tarball` 模式；默认行为不变（自打包），candidate 模式验证传入文件。
2. 扩展 `artifactIdentity()` + `scripts/artifact-receipt.mjs`：schema 定义、生成、校验（含 SHA-512 base64 口径）。
3. `scripts/release-prepare.mjs`：tag 名/manifest version/CHANGELOG/working-tree 一致性静态验证的纯函数核心（workflow 与本地 rehearsal 共用；RDR-04 裁决：不含签名验证）。
4. 测试：`--tarball` 正/负例、receipt schema 全分支、控制重打包不一致负例。四指标 100%。

退出判据：本地 rehearsal 中同一 tarball 过三道 gates 且 receipt 生成/校验通过；`pnpm coverage:gate` 绿。

### Phase 2 — SBOM / NOTICE / license / 漏洞审计（独立提交）

1. `scripts/generate-sbom.mjs` + CycloneDX library/validation exact pins（dev-only）。
2. `sync-bundle-metadata.mjs` 扩展 NOTICE 生成；bundle manifest `license`/`files` 修正。
3. `scripts/security-audit.mjs` + `security/audit-exceptions.json` 空 registry + 当前 21 条 advisory 的首次 maintainer triage 草稿（裁决后定稿）。
4. SECURITY.md（双语口径按文档规范）。
5. 测试：确定性输出（两次生成 byte-identical）、peer 分类、未知 license 负例、exception 过期/缺字段负例。

### Phase 3 — 恢复状态机核心（独立提交）

1. `scripts/release-state-machine.mjs`：纯函数决策核心（输入状态快照 → 行动序列/conflict/no-op）。
2. `scripts/release-orchestrator.mjs`：adapter 接口（registry、github、artifact store）、bounded retry/backoff、mutation 计数器、receipt 输出；首次 bootstrap 条件（package 不存在）的结构化 `MANUAL_BOOTSTRAP_REQUIRED` 干净停止。
3. 单元测试覆盖决策表全分支（含 unknown/冲突/幂等/no-op/bootstrap）。

### Phase 4 — 本地证据设施与端到端矩阵（独立提交）

1. Verdaccio 7.2.0 exact dev pin + harness manager（独立进程、 ephemeral storage、真实 npm/pnpm client）。
2. GitHub API double（node HTTP，真实客户端；语义由测试实现，标注 E2）。
3. Fault-injection proxy（连接中断/响应丢失/部分写入）+ orchestrator SIGKILL 断点重跑 harness。
4. RDR §7 最低恢复矩阵 10 项全部自动化；每项含正向断言与 mutation-counter 零新增对照；`pnpm release:rehearse` 入口。
5. 证据输出：matrix 结果 + 每次 mutation 序列日志 + artifact 身份链 JSON，归档 `evidence/m8-f/`。

### Phase 5 — Actions 升级 + SHA pinning + dependabot（独立提交）

1. 5 个 workflow 全部第三方 actions 升级/pin/注释；`scripts/check-workflow-security.mjs` + 测试接入 CI。
2. `.github/dependabot.yml`（github-actions weekly）。
3. 远端验证：CI/evidence 在 pinned actions 下跑绿（只读观察，无 release 触发）。

### Phase 6 — release.yml 重设计（独立提交）

1. verify/candidate/publish 三 job 拓扑、environment 引用、concurrency/timeout/permissions、artifact handoff（digest 校验）。
2. `workflow_dispatch` 恢复通道（ref=tag 约束）。
3. CI 负向静态验证：workflow policy checker 覆盖新拓扑；非 tag ref dispatch 必须 fail-fast 在任何 mutation 之前（远程预期失败运行作为负向证据，如实记录）。
4. 本地 `release:rehearse` 以同一 orchestrator 跑通全矩阵 = yaml 薄壳断言。

### Phase 7 — runbook + CODEOWNERS（独立提交）

1. `docs/development/release-process.md`（+`.en.md`）：首发 runbook（`0.0.0` bootstrap 简化 6 步序列，见决策包 §5）、恢复操作、故障处置、E4 operational validation 清单、npm trusted publisher 配置指引（`npm trust` CLI 或 web UI）。
2. CODEOWNERS + roadmap/release state 口径更新。
3. 原外部设置脚本已按 RDR-04 裁决取消——GitHub 侧无任何待配置项。

### Phase 8 — 证据索引、验收账本、最终报告（独立提交）

1. `evidence/m8-f/` index；SC-01～SC-20 逐项关闭状态对账；E0～E4 证据等级总表（E4 全部 NOT RUN 及原因）。
2. 验收账本 + readiness verdicts + 最终报告；M8-F 退出裁决包提交维护者签收。
3. plans/roadmap/reference 索引双语同步终态。

## Validation

- 每 Phase：`pnpm verify:all && pnpm coverage:gate && pnpm docs:check` 全绿；changed-code incremental/cumulative CLEAN exact 100%×4；Historical 11 项精确映射不回归。
- Phase 4 矩阵是恢复语义的主验收：10/10 PASS + 反向 mutation 对照全零。
- artifact 身份链证据：同一 compressed SHA-256 贯穿 pack→gates→receipt→（模拟）publish→registry readback→release asset digest。
- CI 负向：policy checker 对注入的 mutable ref/OIDC-job-install 模式 fail；非 tag dispatch fail-fast。
- 三平台 lane 重采按 evidence.yml 标准流程（指纹移动属预期）。

## Risks

| 风险 | 缓解 |
| --- | --- |
| Verdaccio dist-tag 等行为与 npmjs.com 偏离 | 只作协议对端证据；差异写入证据限制；E4 留待授权首发 operational validation |
| 100% 覆盖率成本高（orchestrator 分支多） | 纯函数决策核心与 adapter 分层，分支在纯函数层可测；逐 Phase 门禁不累积债务 |
| actions major 升级引入行为回归 | Phase 5 独立提交+全 CI 观察；pin 前重新解析版本；artifact upload/download v7/v8 迁移语义逐条核对 |
| 无平台加固（RDR-04 裁决）：published assets/tag 可被替换 | orchestrator 按政策冻结 published（mismatch=conflict，绝不自动覆盖）；平台不强制的事实写入证据限制 |
| npm trusted publishing 配置 48h 过期窗口 | runbook 明确配置时机=首个 automated publish（`0.0.1`）前 2 天内 |

## Documentation Impact

- 新增：`docs/development/release-process.md`（+`.en.md`）、SECURITY.md、本计划归档注记、`evidence/m8-f/` 索引、验收账本、最终报告。
- 更新：`docs/reference/m8-platform-release-audit.md` SC 状态对账、roadmap M8-F 行进 ledger、plans/reference/development README 双语索引、`.agent/note/` 如有 durable 知识。
- CHANGELOG：首发内容在真实发布前按既有规则更新（不在本计划执行）。

## Remediation (2026-12-23)

独立审查发现全部整改并回归（证据见 [证据索引](../../reference/m8-f-evidence-index.md)、[验收账本](../../reference/m8-f-acceptance-ledger.md)）：

1. **恢复机制**：GitHub 列表端点分页查找（真实 draft 可寻；double 对 `/tags/{tag}` draft 返回 404）；provenance/dist-tag 读回先于任何后续 mutation（含 publish-release）；缺失 `dist.integrity` 可重试绝不判 exact；`package-absent` 仅 `v0.0.0` bootstrap，published-vs-npm 次序冲突；`attempts` 记录抛错尝试、mutation 仅计完成。
2. **Artifact 身份链**：receipt 新增 release 资产清单、SBOM/NOTICE SHA-256 与生成器版本、gates/audit 摘要、control repack 一致性、provenanceExpectation（含 `v0.0.0` 例外）；publish 驱动 validate/verify receipt、核对 tag/commit 与 SBOM/tarball；workflow 逐文件校验 handoff digest 并复核远端 tag 指针。
3. **供应链**：8 条阻塞例外物化（expiry `2027-06-30`）、registry schemaVersion/严格日期校验、weekly scheduled audit workflow、NOTICE 含项目自身信息、SPDX 校验、closure optionalDependencies/peer-suffixed snapshot、SBOM closure edges；checker 加固（AST/raw uses、write-all、OIDC 白名单、trigger、guard/链/timeout、远端 tag 步骤）；各 workflow job 补齐 timeout。
4. **证据与测试**：恢复矩阵新增 S10d（release publish 后 SIGKILL → 零 mutation noop）共 15/15 并内嵌 source identity；真实 registry 离线（无 uplink）+ 30s 就绪预算 + 动态端口 + 失败诊断输出；win32 skips 登记 m8-e policy；`release-prepare`/`release-rehearse` 测试与仓库版本/changelog 解耦；m4 driver `satisfied` 分支确定性覆盖；clean `ddd5a71` sealed run `668ec8d8…` 三门 PASS + CI `51273527534` / evidence `51273527562` SUCCESS。

## Completion Criteria

1. M8F-RDR-01～08 维护者裁决全部入档，计划按裁决修订一致。
2. Phase 1～8 各自独立提交合入，门禁全绿。
3. SC-01～SC-20 属 M8-F 范围项全部 CLOSED 或维护者显式裁决延期；M8-DEBT-04 = CLOSED。
4. 恢复矩阵 10/10 + 故障注入 + 幂等/no-op 证据归档，证据等级如实标注。
5. artifact 身份链证据闭合；唯一 artifact 合同可被第三方按 receipt 独立复算。
6. 最终报告含 readiness verdicts；维护者签收 = M8-F 退出；真实发布授权仍保留到 M8-G 之后。
