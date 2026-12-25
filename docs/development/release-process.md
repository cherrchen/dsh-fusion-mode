<div align="center">

# 发布流程（Release Process）

中文 | [English](./release-process.en.md)

</div>

> 状态：执行规范（M8-F，2026-12-23）。本文是"如何发布 `dsh-fusion-preset`"的唯一现行说明；决策背景与维护者裁决见[决策包](../reference/m8-f-release-decision-package.md)，实施计划见 [已完成计划](../plans/completed/2026-12-22-m8-f-release-engineering.md)（M8-F = COMPLETED / MAINTAINER ACCEPTED，2026-12-24；已归档）。
>
> **授权边界**：真实首发（`v0.0.0`）授权保留到 M8-G 之后。本文描述的是已实现的机制；在获得首发授权前，不得推送任何 `v*` tag、不得执行任何 npm publish、不得创建任何 GitHub Release。
>
> **版本语义（`0.x`）**：`0.x` 版本的 minor / patch 均可能包含 breaking change，项目不承诺稳定 API。

## 1. 设计原则

1. **唯一 Artifact**：整个发布流水线只产生一个 tarball。candidate job 打包一次、跑全部门禁、写入 receipt；publish job 下载同一个文件（digest 校验后），绝不重新打包。
2. **YAML 是薄壳**：workflow 只做编排；一切决策在 `scripts/*.mjs` 中，可本地测试、可精确覆盖。
3. **读回对账，绝不修补**：编排器在每一次后续 mutation 之前（包括发布 GitHub Release 这一公开提交点之前）读回 npm 与 GitHub 的真实状态并结构化验证（字节、dist-tag、trusted publisher、provenance 全链）。任何异常都是**人工裁决**（`manual`/`conflict`），流水线绝不做事后修复（不允许 post-hoc `npm dist-tag` mutation）。
4. **推 tag 即授权**：维护者推送 `v*` tag 这个刻意动作本身就是显式发布授权；无 environment 审批、无 digest 评论机制。
5. **发布永不被抢占**：release concurrency `cancel-in-progress: false`——重触发的运行排队等待，绝不杀死进行中的 publish。

## 2. 流水线拓扑

```
guard ──→ verify ──→ candidate ──→ publish
(秒级)    (完整 CI)    (打包+取证)     (编排器)
```

| Job | 职责 | 关键约束 |
| --- | --- | --- |
| `guard` | 非 tag ref 的 dispatch 在秒级失败 | 纯 shell，无 actions |
| `verify` | 通过 `workflow_call` 复用 `ci.yml` 全部门禁 | 与 main 同一套 lint/typecheck/build/test/smoke/docs |
| `candidate` | checkout 全史 → 一致性校验 → 安装 → 构建 → **打包一次** → 同一 tarball 过全部 `--tarball` 门禁 → 分层漏洞审计（JSON 报告）→ SBOM → release notes → receipt（资产清单 + SBOM/NOTICE 摘要与生成器版本 + 验证摘要 + provenance 期望）→ control repack 字节比对 → receipt 校验 → 对 tarball/SBOM/receipt/notes 逐个记录 digest 交接 | `ubuntu-24.04` 固定镜像；**无任何依赖缓存** |
| `publish` | 逐个校验下载件 digest → 校验远端 tag 仍指向本次 commit → 运行 `scripts/release-publish.mjs`（先验证 receipt 结构、tag/commit、tarball 与 SBOM 摘要，再进入恢复编排器） | `contents: write` + `id-token: write`；**不安装、不构建、不打包、无 pnpm**；`NODE_AUTH_TOKEN` 绝不设置 |

一致性校验（candidate 内，全部在任何远程 mutation 之前）：

- tag 必须等于 `v` + `packages/bundle/package.json` 版本；
- tag 解析的 commit 必须等于 checkout commit；
- `scripts/release-prepare.mjs` 证明 changelog 双语段落、lockstep 版本等输入一致性；
- `scripts/security-audit.mjs` 对当前 advisory inventory 执行分层门禁：shipped runtime closure 的 moderate+ 为硬失败（只接受修复）；peer-host 的 critical/high 必须由 `security/audit-exceptions.json` 中未过期的维护者例外覆盖；dev/test 只报告。首个 release 前必须完成一次显式 triage（当前 8 条阻塞项例外已登记，expiry `2027-06-30`；到期未续期则门禁自动 fail-closed）。

## 3. 常规发布（`v0.0.1` 起，全自动）

前提：trusted publisher 已配置（见 §5），首发 bootstrap 已完成（见 §4），`security/audit-exceptions.json` 覆盖当前全部 peer-host critical/high advisory 且未过期。

1. 在 `main` 上完成发布准备：更新 `CHANGELOG.md` / `CHANGELOG.en.md` 新版本段落；bump `packages/bundle/package.json` 版本（保持 lockstep 规则）；确认 `node scripts/security-audit.mjs` 通过；本地 `pnpm verify:all` 全绿。
2. 推送包含上述准备的 commit 到 `main`。
3. 在准备就绪的 commit 上创建并推送 tag：`git tag vX.Y.Z <commit> && git push origin vX.Y.Z`。
4. 流水线自动执行：guard → verify → candidate → publish。publish 的编排器：读回分类 → 创建 draft GitHub Release（附 release notes）→ 上传全部资产（tarball / SBOM / receipt）→ npm publish（trusted publishing 自动产生 provenance）→ 读回验证字节/integrity/provenance/dist-tag（失败则 manual，绝不越过公开提交点）→ 发布 Release → 终态读回对账。
5. 绿色运行 = 发布真正完成。检查 run 的 `publish-report` artifact 中的机器可核验报告（`expectedProvenance`、`provenanceExemption`、`mutations` 仅计已完成 mutation，`attempts` 记录全部尝试含抛错项）。

## 4. 首发 Bootstrap（`v0.0.0`，一次性手动序列）

首个版本是唯一的例外：包不存在时无法配置 trusted publisher，因此 `v0.0.0` 由维护者手动发布同一个 tarball，且它**没有 provenance/trusted publisher**——这是公开记录的、仅限精确版本 `0.0.0` 的硬编码例外。

0. 先完成首发输入准备：在 `CHANGELOG.md` 与 `CHANGELOG.en.md` 写入 `## [0.0.0]` 段（否则 candidate 的 `release-prepare` 必然失败），确认 `security/audit-exceptions.json` 覆盖当前 advisory 且未过期（`node scripts/security-audit.mjs` 通过），并保证本地 `pnpm verify:all` 全绿。
1. 维护者推送 `v0.0.0` tag → 流水线跑 guard + verify + candidate（唯一 tarball、全部门禁、receipt）。
2. 编排器在只读分类时识别出包不存在 = bootstrap 条件，以结构化 `bootstrap-required` outcome **干净停止**（绝不发起注定失败的 OIDC publish）；run 显示红色是**预期行为**。若 draft GitHub Release 已创建，它保持 draft/private，可被后续恢复采用。
3. 维护者从该 run 下载 candidate artifact + receipt，本地核对 digest 后用交互 npm 凭据对**同一个 tarball 文件**执行手动发布：
   ```bash
   npm publish /absolute/path/dsh-fusion-preset-0.0.0.tgz --access public
   ```
   不得 repack、不得改文件名内容；发布后立即读回核对：`npm view dsh-fusion-preset@0.0.0 dist.integrity` 必须等于 receipt 中的 integrity。
4. 包存在后创建 trusted publisher（见 §5）。**时间窗约束**：新建配置必须在 2 天内完成首次成功 OIDC publish 否则过期，而本序列中 `v0.0.0` 的 GitHub Release 恢复（第 5 步）不涉及 npm publish——真正的首个 OIDC publish 是 `v0.0.1`。因此配置应在预期发布 `v0.0.1` 的 2 天内创建，不必在 `v0.0.0` 当天完成。
5. 通过恢复 dispatch 完成 `v0.0.0` 的 GitHub Release：Actions → Release → Run workflow → **选择 `v0.0.0` tag 作为 ref**（不是 main）→ 运行。编排器读回 npm exact match 后不再 publish，只补齐 Release 侧。若 draft 已存在则复用。
6. `v0.0.1` 起进入 §3 全自动流程。可选加固（npm 官方强推荐、一次性点击、不影响流程）：`v0.0.1` 成功后在 npm package settings 开启 "Require two-factor authentication and disallow tokens"。

## 5. npm Trusted Publisher 配置指引

配置入口：npmjs.com → package `dsh-fusion-preset` → Settings → Trusted Publishers（或使用 `npm trust` CLI）。参数**必须精确**：

| 字段 | 值 |
| --- | --- |
| Owner / Repository | `cherrchen` / `dsh-fusion-preset` |
| Workflow filename | `release.yml`（只写文件名，不写路径） |
| Environment | **留空**（本设计无 environment） |
| Direct `npm publish` | 允许 |
| Post-hoc `npm dist-tag` | **不授予** |

要点：

- 新建配置必须在 **2 天内**完成首次成功 publish，否则过期且不能编辑，只能删除重建。
- trusted publishing 在公共仓库 + 公共包 + GitHub Actions 条件下自动产生 provenance，无需显式 `--provenance`。
- 工作流 job 必须持有 `id-token: write`；`NODE_AUTH_TOKEN` 环境变量**绝不能出现**（即使为空也会破坏 OIDC 交换）。
- Node `24.x` 自带的 npm `11.x` 满足最低版本要求，无需额外安装。

## 6. 恢复操作（Recovery）

任何失败/中断后的恢复入口都是同一个：**Actions → Release → Run workflow → 选择目标 tag 作为 ref → 运行**。

- **必须以目标 tag 为 workflow ref**。在 main 上 dispatch 会在 guard 秒级失败（非 tag ref）；选择错误的 tag 会被 tag↔commit↔manifest 一致性校验拒绝。
- 恢复是**幂等**的：编排器先只读分类真实世界，再按状态机补齐缺口。已完成的部分（npm 已有精确版本、Release 已发布、资产已上传）不会被重复 mutation。
- 典型场景与编排器行为：

| 场景 | 编排器行为 |
| --- | --- |
| 首次运行，世界为空 | 建 draft → 传资产（tarball / SBOM / receipt）→ npm publish → 读回核对 → 发布 Release → 终态对账 |
| publish 后中断（SIGKILL/断电/runner 丢失） | 读回 npm exact → 跳过 publish → 补齐 GitHub 侧 |
| 重复运行已完成的发布 | 全部 exact → **零 mutation**，outcome `noop` |
| 同版本不同字节已在 npm 上 | outcome `conflict`，零 mutation，人工裁决 |
| 包不存在（仅精确 `v0.0.0`） | outcome `bootstrap-required`，见 §4 |
| 非 `0.0.0` 版本但 npm 包缺失 | outcome `manual`（只有 bootstrap 版本允许干净停止） |
| Release 已发布但 npm 未发布对应版本 | outcome `conflict`（外部次序异常，零 mutation） |

## 7. 故障处置（Outcome → 行动）

每次 publish 运行都写出机器可核验的 `publish-report.json`（上传为 `publish-report` artifact，保留 90 天）。outcome 的含义与处置：

| Outcome | 含义 | 处置 |
| --- | --- | --- |
| `released` | 本次运行完成了发布，终态对账全绿 | 无需行动；归档报告 |
| `noop` | 世界已精确，零 mutation | 无需行动；发布已完成 |
| `bootstrap-required` | 首发条件，见 §4 | 执行手动 bootstrap 序列 |
| `conflict` | 远程存在**不同字节**的同版本/同 tag 资产，或 published Release 与 npm 状态次序矛盾 | **绝不强行覆盖**。人工核查远程内容来源；若确需重发，bump 版本号走新 tag |
| `manual` | 读回对账发现结构异常（provenance 缺字段、dist-tag 偏离、签名缺失等） | 阅读报告中的 findings 逐项核查；确认后在目标 tag 上恢复 dispatch |
| `preflight-failure` | 本地资产/receipt/tag 一致性预检失败 | 本地问题，未发生任何远程 mutation；修复后重跑 |

关键不变量：**编排器永远不会把异常"修成"成功**——它只报告事实并停止。红色 run 不是流水线的失败，而是流水线在正确地拒绝。

## 8. 供应链安全模型（速览）

- 全部外部 actions 固定到 40 字符 commit SHA + `# vX.Y.Z` 注释；`scripts/check-workflow-security.mjs` 在 CI 中强制（pin/permissions/trigger/release 拓扑四类规则）；Dependabot 以周频提出 actions 更新。
- candidate/publish 固定在 `ubuntu-24.04` 镜像；release 供应链内**禁止依赖缓存**（artifact 的字节绝不能欠cache正确性）。
- OIDC publish job 权限最小化（`contents` + `id-token`），且不安装任何依赖——它运行的编排器只依赖 Node 标准库与 npm CLI 本身。
- SBOM（CycloneDX 1.6 严格校验、确定性输出）作为 **GitHub Release 资产**发布，**不嵌入 tarball**；`NOTICE` 覆盖 shipped closure 全部依赖并随 tarball 发行；漏洞审计三层分级（shipped moderate+ 硬门禁 / peer-host critical/high 需未过期例外 / dev/test 仅报告），并由 `.github/workflows/security-audit.yml` 每周定时执行、产出报告 artifact。
- artifact receipt 记录多层身份（compressed/uncompressed/member/key-member 摘要 + SHA-512 integrity）、全部 release 资产清单、SBOM/NOTICE 的 SHA-256 与生成器版本、验证摘要（gates + security audit）、以及 provenance 期望（`v0.0.0` 手动 bootstrap 例外显式记录）；第三方可按 receipt 独立复算。
- OIDC publish job 的允许命令与 action 受静态策略 checker 收紧（完整 `uses:` 语法覆盖、拒绝 `write-all`、禁用构建/安装/打包工具，`node` 仅允许发布驱动脚本）；release 拓扑强制 guard ↔ verify ↔ candidate ↔ publish 链与远端 tag 校验。

## 9. E4 Operational Validation 清单（真实发布时执行）

以下证据只能在真实 npmjs/GitHub 上产生，本地 Verdaccio/ double 矩阵**不替代**其中任何一项。首发（及每次发布）时逐项核对并归档：

1. `npm view dsh-fusion-preset@<version> dist.integrity` 等于 receipt 的 integrity；
2. registry 下载的 tarball 字节 SHA-256 等于 receipt 的 compressedSha256；
3. `dist-tags.latest` 指向本次发布版本；
4. `_npmUser.trustedPublisher.id` 为 `github`（`0.0.0` 例外除外）；
5. attestation payload 解出的 subject sha512 等于 artifact integrity 的 hex 形式；
6. attestation 的 workflow repository/path/ref/gitCommit 分别等于本仓库、`.github/workflows/release.yml`、`refs/tags/<tag>`、release commit；
7. GitHub Release 三个资产（tarball / SBOM / receipt）齐全且摘要与 receipt 的资产清单一致；
8. 重复 dispatch（恢复）产生零 mutation 的 `noop`；
9. publish-report 的 outcome/finalState 与实际一致：`mutations` 仅列已完成 mutation，`attempts` 完整记录全部尝试（含抛错项）。

编排器在每次运行时自动执行 1–7 的读回核对（失败即 `manual`/`conflict`）；本清单是人工验收时的独立复核路径。
