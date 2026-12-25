# M8-F Release Engineering & Supply Chain 决策包（M8F-RDR）

> 状态：**MAINTAINER RULED（2026-12-22）**。维护者已逐项裁决 M8F-RDR-01～08（见 §11 裁决表与各处"维护者裁决"注记），总原则为**"一切简化，简单普通的单人小项目"**：无 environment 审批、无 digest 评论机制、无任何 GitHub 平台加固设置；推 tag 即显式发布授权。本文只提交决策选项、事实基础与 Lead 建议。实施计划已按裁决修订并归档（见 [已完成计划](../plans/completed/2026-12-22-m8-f-release-engineering.md)；M8-F = **COMPLETED / MAINTAINER ACCEPTED，2026-12-24**）；真实 tag / GitHub Release / npm publish 仍未授权，E4 行为证据全部 NOT RUN。本文中的本地 registry 与 API double 结果全部是**预实施探针**，不是正式发布证据。

## 1. 决策边界与既定前提

1. **不得重开** DEC-M8F-01：首发继续以 DSH `0.2.2-rc.5` exact peer pin 为基线；`0.3.0-rc.x` 兼容迁移不在 M8-F/G。
2. **不得重开** DEC-M8F-02：`ci.yml` / `evidence.yml` concurrency 已作为 M8-F-PRE 完成，PRE commit `7d540d283f2de07a4791132564fecbb51939c9ec` 已推送。
3. M8-F 只交付机制、证据与 operational readiness；**真实首发授权仍保留到 M8-G 之后**。
4. 2026-12-22 复查：`npm view dsh-fusion-preset` 返回 E404，npm 上尚不存在该包；因此“首个 publish 如何 bootstrap trusted publishing”是真实约束，不是理论问题。
5. 2026-12-22 复查 GitHub 仓库状态：public repo；`environments=[]`；immutable releases `enabled=false`；rulesets `[]`；`main` 无 branch protection。仓库内无 CODEOWNERS、dependabot.yml、SECURITY.md。
6. 继承 M8-E 成本结构：所有新增/修改 Engineering 脚本必须维持四指标精确 100%；workflow 逻辑必须尽量下沉到可测 `scripts/*.mjs`；不得以降低覆盖率、changed-code 或 historical 门禁迁就进度。

## 2. 已核实事实基础

### 2.1 唯一 Artifact 与发布客户端

| 事实 | 2026-12-22 核实结果 | 含义 |
| --- | --- | --- |
| 当前 `release.yml` | verify/publish 多处重复打包；publish job 在 `packages/bundle` 目录执行 `pnpm publish`，会重新打包，而不是发布 dist 中已验证的同一个文件 | 违反 “Publish Exact Verified Artifact”，必须重设计 |
| 同平台重复 `pnpm pack` | macOS 上两次 pack byte-identical；M8-D 又证明 compressed gzip SHA 可跨平台不同，即使 bytes/member count 相同 | compressed SHA-256 必须记录，但不能单独充当跨平台内容身份；身份必须多层化 |
| `scripts/check-pack.mjs` | 已导出 `packTarball()` 与 `artifactIdentity()`；后者已有 compressed/uncompressed/member/key-member 多层摘要，但不持久化 receipt，也没有 SHA-512 base64/hex | 可扩展，不需要重写tar reader |
| npm 精确 tarball publish 探针 | 本地 Verdaccio 中 `npm publish <tarball>` 后，registry storage tarball 与原始文件 compressed SHA-256 均为 `482677199f0ddd7823b7185bcfd70ac2edcc8e2a06a662e9f096c393c182dd1e`；metadata `dist.integrity` 为同一 gzip 的 SHA-512 base64 `+R1mY6yUGicBeL24KK5s32f6021DikucAJjdAnY8IItlmgaspzNsE4JrYBUmDPimzyuzOHwv+efJvLOdQaPKCA==` | npm CLI 可以发布精确文件，且 registry read-back digest/digest download 可验证 |
| pnpm 精确 tarball publish 探针 | 同一 Verdaccio 中 `pnpm publish <tarball>` 后，原始与 registry storage compressed SHA-256 均为 `7e65a145d2178fcd6e09e298cb1f5d3a636ad4dcf5167e2d7156c723da5491a2`；`dist.integrity` 为对应 SHA-512 base64 | pnpm 也能发布精确文件 |
| 重复 publish 同版本 | npm CLI 非零退出：“You cannot publish over the previously published versions”；pnpm 非零退出 `[E409] 409 Conflict` | 不能只按成功/失败判断幂等恢复；必须先读 registry state，再按 digest 分类 |
| npm tarball 参数形式 | npm 文档与生态实践均显示：相对路径必须写成 `./x.tgz` 或绝对路径，否则可能被解释为 GitHub shorthand | orchestrator 必须传绝对路径 |
| npm trusted publishing/provenance | `pnpm@11.25.0` registry metadata 含 `_npmUser.name="GitHub Actions"`、`trustedPublisher.id="github"`、`dist.attestations.provenance.predicateType="https://slsa.dev/provenance/v1"` 与 `dist.signatures`；attestation payload 可解出 subject sha512、workflow repository/path/ref、gitCommit、builder、invocationId | 发布后远程对账可以结构化验证 trusted publisher 与 provenance 是否指向本仓库、本 workflow、本 tag、本 commit、本 artifact |
| Verdaccio dist-tag 探针 | `npm publish <tarball> --tag alpha` 后 Verdaccio 同时写入 `alpha` 与 `latest`；npm 官方文档则说明使用 `--tag` 时不应隐式写 `latest` | Verdaccio 是真实 npm 协议对端，但**不是 npmjs.com 行为克隆**；dist-tag 语义必须标注为本地差异，不得冒充 E4 证据 |

### 2.2 npm trusted publishing / staged publishing

以下事实来自 npm 官方文档（[Trusted publishing](https://docs.npmjs.com/trusted-publishers/)、[Staged publishing](https://docs.npmjs.com/staged-publishing/)）与本地 npm CLI 11.19.1 help 输出：

1. trusted publishing 绑定 package settings 中的 package、GitHub owner/repo、workflow filename、可选 environment。workflow filename 只写文件名（如 `release.yml`），不写路径；workflow_call 场景校验的是**调用方 workflow**。
2. `dsh-fusion-preset` 尚未存在，因而现在无法在 npm 上完成真实 trusted publisher 配置；未发现可替代的 “pending publisher” 预配置能力。
3. 新建 trusted publisher configuration 必须在 **2 天内**完成首次成功 publish，否则过期且不能编辑，只能删除重建。
4. 2026-09-03 后创建的配置默认允许 `npm stage publish`；direct `npm publish` 需要显式允许。post-hoc `npm dist-tag` 权限与 direct publish 权限独立。
5. npm 文档说明 trusted publishing 自动产生 provenance（公共仓库 + 公共包 + GitHub Actions 等条件满足时），无需显式 `--provenance`；显式传入也不会改变“必须读回验证”的要求。
6. `npm stage publish` 可用于新包；但若 package 不存在，npm 会先创建**公开的** `0.0.0-stage` placeholder。staged version 内容在 maintainer 2FA approve 前不公开。`stage approve/reject/list/view` 不能由 OIDC token 完成，必须交互认证。
7. 本地 Node `v24.22.3` 携带 npm `11.19.1`，满足 trusted publishing 的最低 npm CLI 版本；post-hoc `npm dist-tag` OIDC 操作另需 npm `11.21.0+`，因此本设计**不依赖 post-hoc dist-tag mutation**。
8. npm 推荐 trusted publishing 验证成功后，在 package settings 中选择 “Require two-factor authentication and disallow tokens”；该设置不影响 OIDC trusted publisher。

### 2.3 GitHub 与 Actions 供应链事实

1. public repo 在 GitHub Free 也可使用 environments、required reviewers 与 rulesets；成本不是阻塞项。
2. immutable releases 只在 release **published** 后冻结 assets 与关联 tag；draft release 及其 assets 仍可修改。GitHub 官方建议正是先 draft、上传全部 assets、再 publish。draft-first 是先做可逆/私有预检、再执行 npm 不可逆 publish 的最佳顺序。
3. release asset API 现在暴露 `digest="sha256:<hex>"`。上传后资产列表可能有 eventual consistency；失败上传还可能留下 `state="starter"` 的未完成 asset。恢复状态机必须显式处理 `starter`、digest match、digest mismatch 与缺失。
4. 创建 immutable release 会自动产生 GitHub release attestation；`gh release verify` / `gh release verify-asset` 可消费该证据。它可以作为最终对账的增强层，但不能替代本地 artifact digest 与 registry digest 对比。
5. GitHub tag ruleset 的 `required_signatures` 主要检查 push 新引入的 commit；公开 issue 与官方文档语义均表明它**不能可靠验证 annotated tag object 自身的签名**。因此签名 tag 必须由 release workflow 读取 Git ref/tag object 并检查 GitHub `verification.verified`。
6. 维护者 GitHub 账号已注册 SSH signing keys；本地 global git config 也有 SSH signing key、`commit.gpgsign=true`、`tag.gpgsign=true`。签名 annotated release tag 是可行低成本强化。
7. environment required reviewers 是 **per job** 审批；同一 workflow 中多个 job 引用同一 environment 会产生多次审批。`/actions/runs/{run_id}/approvals` 可读回审批人、environment、state 与 comment。由此可以把 approval comment 设计成绑定 artifact digest 的机器可验证授权证据。
8. 当前仓库 5 个 workflow 中共有 18 个 `uses:`，除本地 reusable workflow `./.github/workflows/ci.yml` 外均为可变 `@v4` tag。所涉 v4 actions 的 `action.yml` 仍以 `node20` 运行；GitHub 生态当前已转向 node24。2026-12-22 核实的当前候选版本为：

| Action | 候选版本 | Commit SHA |
| --- | --- | --- |
| `actions/checkout` | `v7.0.1` | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | `v7.2.0` | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| `actions/upload-artifact` | `v7.0.2` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/download-artifact` | `v8.0.2` | `9000827ccba6bdab643e8b6fd33ac0654aef8333` |
| `pnpm/action-setup` | `v6.1.1` | `73e46992e05b19abd31f2f3c20e0e7370d762115` |

这些值是决策时的候选，不是永久冻结值；实现时应重新解析并记录当时精确版本/SHA，再由更新通道维护。

### 2.4 漏洞审计事实

2026-12-22 只读执行 `pnpm audit --json`：exit 1，metadata 为 2 critical / 8 high / 9 moderate / 2 low，共 21 条 advisory。初步路径分类显示：

- critical `vite` / high `parse5` 位于 dev/test toolchain（vitest/jsdom 链）；
- critical/high `cross-spawn`、`ws` 主要经由根开发依赖 `@deepseek-ai/dsh` 的完整宿主树，而不是 bundle 的直接 runtime dependencies；
- moderate/high `undici`、`fast-uri`、`semver` 可经由部分 DSH peer/host 链进入运行环境；
- 没有任何 advisory path 以 bundle 直接 runtime dependencies `zod` 或 `@deepseek-ai/schemastery` 开头。

因此，“全量 `pnpm audit` 非零即阻塞主线/发布”会立即被上游与 dev-only 噪音淹没；但“完全不门禁”又会放过真正随包发行的 runtime 风险。漏洞审计必须按 shipped runtime、peer/host、dev/test 三层分级。

## 3. M8F-RDR-01 — 唯一 Artifact 机制与 npm 发布客户端

### 问题

如何满足 “Build/Pack（一次）→ Immutable Artifact Identity → Verification → Publish Exact Verified Artifact → Remote Reconciliation”，以及 production publish 使用 npm CLI 还是 pnpm CLI？

### 选项

| Option | 方案 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-01-A npm CLI 发布精确 tarball（Lead recommendation） | `pnpm pack` 只构建一次；扩展三道 packed gates 接受 `--tarball`；candidate job 上传 tarball+receipt；OIDC job 不 install/build/pack，只下载同一文件并以 `npm publish <absolute-tarball> --provenance --access public --ignore-scripts --tag <channel>` 发布；registry metadata+tarball download+provenance 全部读回验证 | npm CLI 是 trusted publishing/provenance 参考实现；publish job 无需安装 pnpm；本地探针证明 tarball byte-identical；最小化 OIDC job 供应链面 | 与仓库包管理器不同工具承担传输层，需要清楚记录；npm CLI 版本由 Node 捆绑，需验证最低版本 |
| RDR-01-B pnpm CLI 发布精确 tarball | 同上，但用 `pnpm publish <tarball> --no-git-checks --provenance` | 与仓库包管理器一致；本地探针也证明 byte-identical | publish job 必须安装 pnpm/action-setup；pnpm OIDC/provenance 行为不是 npm 参考实现且存在已知 issue 风险；供应链面更大 |
| RDR-01-C 保持目录 publish，但证明两次打包 byte-identical | publish job 仍在 bundle 目录重新打包 | 改动最小 | 审批与验证没有绑定同一不可变文件；跨 runner/toolchain gzip 差异无法控制；不符合合同精神 |
| RDR-01-D 在 OIDC job 内 install/build/pack | 只传递源码，不传 artifact | 无 artifact handoff 复杂度 | OIDC job 执行依赖安装/构建脚本，正好保留 SC-06 高风险；审批不覆盖 exact artifact；拒绝 |

### Lead recommendation

**RDR-01-A**。pnpm 仍负责 workspace 构建与 pack；npm CLI 只承担 registry 传输层。强制不变量：

1. candidate 固定在 `ubuntu-24.04`、Node `24.22.3`、pnpm `11.25.0` 构建；
2. 同一 job 内 `pnpm pack` 一次为正式 artifact；立即进行同 runner control repack，compressed SHA-256 不一致则 candidate fail；
3. artifact receipt 至少记录 compressed SHA-256/bytes、SHA-512 hex/base64、uncompressed tar SHA-256/bytes、sorted member-manifest digest、member count、key member hashes、Node/pnpm/platform/runner/toolchain、source commit/tag identity；
4. `pack:check`、`types:packed`、`smoke:packed` 都必须支持显式 `--tarball` 并在 candidate 中验证同一文件；普通开发门禁保留默认自打包行为；
5. OIDC publish job 不执行 `pnpm install`、不执行 build/test/pack、不安装 pnpm；只 checkout 薄 orchestrator、download exact candidate、setup pinned Node 并调用 npm CLI；
6. registry read-back 必须比较 `dist.integrity`、tarball 下载字节、版本存在性、dist-tag、trustedPublisher 与 provenance subject/repository/workflow/ref/gitCommit；
7. Verdaccio 的 dist-tag 偏差不得被当作 npmjs.com 证据；production dist-tag oracle 只能由 npm 文档、静态命令断言与未来真实首发读回闭合。

## 4. M8F-RDR-02 — 首个发布版本号、tag 命名与 dist-tag 策略

### 选项

| Option | 首个版本 / 策略 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-02-A `0.1.0-alpha.0`（Lead recommendation） | tag `v0.1.0-alpha.0`；npm `--tag alpha`；GitHub prerelease=true、`make_latest=false`；后续 alpha.N 递增，M8-G 签收和 ecosystem validation 后再发 `0.1.0` stable/latest | 如实表达 pre-1.0 与首轮公开验证状态；`alpha.0` 可清楚标记一次性 manual bootstrap，`alpha.1` 成为首个 fully automated trusted/provenanced release；不污染 `latest` | 用户必须显式安装 `dsh-fusion-preset@alpha`；manual bootstrap 版本无 provenance 是公开记录的限制 |
| RDR-02-B `0.1.0` 直接 stable | 直接写 latest | 简单、用户默认安装 | 过度宣称 readiness；首个发布同时承担 bootstrap、trusted publishing live validation 与 stable 信号，风险集中 |
| RDR-02-C `0.0.1-alpha.0` | 更低版本起点 | 保守 | `0.1.0` 更符合 M1～M8 功能集成语义；并未实质降低风险 |
| RDR-02-D `1.0.0-alpha.0` | 以 1.x alpha 起步 | 预留稳定 1.0 | 在上游 DSH 仍 rc、平台/真实模型限制未闭合时暗示过强的 API 稳定预期 |

### 维护者裁决（2026-12-22）：MODIFY — 首版本号使用 `v0.0.0`

维护者原话裁决：**首版本号使用 `v0.0.0`**，并按"一切简化"原则确认：首发即 `0.0.0`（当前 manifest 版本，首发连 bump 都不需要），之后 `0.0.1` / `0.0.2` 简单 patch 递增，**直发 `latest`，无 alpha/beta 预发渠道**。RDR-02-A 的 prerelease/channel 设计整体不采用。

固定规则（取代 Lead 原建议）：

- tag 永远精确为 `v` + bundle manifest version；不得存在额外 prefix/suffix；
- 全部版本直发 `latest`（`npm publish` 默认 dist-tag，无需显式 `--tag`）；无 prerelease channel 概念；GitHub Release 均为非 prerelease、latest 正常语义；
- workflow 不使用 post-hoc `npm dist-tag`；读回发现 dist-tag 错误即 conflict/manual；
- `0.x` semver 口径必须写入 release docs：minor/patch 均可含 breaking change，不承诺稳定 API；
- 首发前 CHANGELOG 双语与 roadmap release state 必须由 maintainer 按既有规则更新，release workflow 只验证不自动改写。

## 5. M8F-RDR-03 — 显式发布授权形式与首发 bootstrap

### 已核实约束

- npm 包不存在，trusted publisher 无法在包存在前配置；
- direct publish 与 stage publish 权限模型不同；
- stage bootstrap 会创建公开的 `0.0.0-stage` placeholder；
- environment approval 是 per-job；多个受保护 publish job 会重复要求审批；
- approval comment 可以通过 GitHub API 读回并机器验证。

### 选项

| Option | 授权/bootstrap 方案 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-03-A direct trusted publishing + 一次性 manual exact-artifact bootstrap + digest-bound approval（Lead recommendation） | `release` environment required reviewer=`cherrchen`；当前单人仓库下 `prevent_self_review=false`；deployment tag rule 只允许 `v*`；approval comment 必须含完整 `sha256:<compressedSha256>`；首个 `alpha.0` 由 maintainer 下载 candidate artifact、本地核对 digest 后用 npm CLI 手动 publish 同一文件，再配置 trusted publisher；`alpha.1` 起全自动 OIDC direct publish | 无长期 npm token；审批绑定 exact artifact；不引入公开 placeholder；状态机保持单次 publish 语义；local recovery matrix 可覆盖大部分路径 | `alpha.0` 无 provenance/trustedPublisher，必须如实记录；manual step 是带外操作；单人仓库 approval 是 deliberate gate 而非独立第二人审查 |
| RDR-03-B stage-only trusted publishing | 所有 CI publish 都 `npm stage publish`，maintainer 再在 npm CLI/web 2FA approve | npm 推荐的最高安全 posture；registry 侧额外 approval | 本地 Verdaccio 无法模拟 npm staging 控制面；approval 是异步私有状态，版本可能被烧毁/占用；recovery 状态机复杂且关键 E4 不可验证；workflow 完成后仍无公开 artifact |
| RDR-03-C `0.0.0-stage` placeholder bootstrap | 先 stage 一个占位包使 package 存在，再配置 trusted publisher | 首个真实 artifact 可由 OIDC 发布并带 provenance | 公开 placeholder 永久存在于版本历史；仍需一次真实 stage/manual approve； staged 机制不可本地验证；对用户造成噪音 |
| RDR-03-D automation token | repo secret 存长期 npm token，CI 直接 publish | 最简单，首发无需 manual bootstrap | 长期凭据泄露面；违背 trusted publishing 方向；拒绝 |

### 维护者裁决（2026-12-22）：MODIFY — 一切简化，推 tag 即授权

维护者裁决：**不要 environment 审批、不要 digest 评论机器验证那套**（"单人仓库审批边界这个没必要不要求这个，一切简化，简单普通的单人小项目"）。授权形式 = **maintainer 推送 release tag 这个刻意动作本身**；合同链 "Explicit Release Authorization" 由此满足。RDR-03-A 的 environment/digest-comment 机制整体不采用；RDR-03-B/C/D 均拒绝。direct trusted publishing + 一次性 manual exact-artifact bootstrap 保留。

简化后的 operational sequence（仅作为未来 runbook；本阶段不执行）：

1. maintainer 推送 `v0.0.0` tag → workflow 跑 verify + candidate（唯一 tarball、全部 gates、receipt）。
2. orchestrator 在 preflight 只读分类时识别出 package 不存在 = 首次发布 bootstrap 条件——由于 trusted publisher 在 package 存在前不可能配置，OIDC publish 在逻辑上不可执行，orchestrator 以结构化 `MANUAL_BOOTSTRAP_REQUIRED` outcome **干净停止**（而非刻意发起一次注定失败的 publish）；此停止不得造成任何公开 npm mutation。若 draft GitHub release 已创建，它保持 draft/private，可被后续 recovery 采用。
3. maintainer 从该 run 下载 candidate artifact+receipt，核对 digest 后在本地用交互 npm 凭据对**同一个 tarball 文件**执行 manual publish（绝对路径、`--access public`；默认 latest dist-tag），不得 repack；发布后立即读回 integrity/digest 并记录。
4. package 存在后，maintainer 创建 trusted publisher：owner/repo=`cherrchen/dsh-fusion-preset`、workflow filename=`release.yml`、**不绑 environment**（无 environment 存在）、允许 direct `npm publish`，不授予 post-hoc `npm dist-tag`。该配置应在首个 automated publish 前 2 天内创建，避免过期。
5. 通过 recovery workflow（在目标 tag ref 上 dispatch）完成 `v0.0.0` GitHub Release；recovery 读回 npm exact match 后不再 publish。
6. `v0.0.1` 起为 fully automated trusted/provenanced release：推 tag 即一路自动完成 npm+Release+对账。可选加固（npm 官方强推荐、一次性点击、不影响流程）：`0.0.1` 成功后 maintainer 可在 npm package settings 开启 “Require two-factor authentication and disallow tokens”。
7. recovery dispatch 必须以目标 tag 为 workflow ref，防止在 main 上选择任意 input tag 造成 ref 与版本不一致。

## 6. M8F-RDR-04 — GitHub Release/tag/source integrity 保护与外部设置执行权

### 选项

| Option | 保护组合 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-04-A immutable releases + 分层 tag rulesets + signed annotated tags（Lead recommendation） | 启用 immutable releases；`v*` creation 仅 maintainer bypass；update/delete 无 bypass；release commit 与 annotated tag 均签名；workflow 通过 GitHub API 验证 annotated tag object、`verification.verified`、tag→commit、mainline ancestry 与 manifest/changelog | 发布后 tag/assets 冻结；误删/移 tag 与账号外协作者风险显著降低；签名密钥已存在；GitHub release attestation 可进一步增强对账 | 操作错误不可轻易撤回；签名配置成为 release 前置条件；ruleset 的 required_signatures 不验证 tag object，必须靠 workflow 补充 |
| RDR-04-B immutable releases，但不要求签名 | 保留资产/tag immutability | 操作较简单 | tag 来源身份弱于签名链；SC-08 只半闭合 |
| RDR-04-C 仅 rulesets，不启用 immutable releases | 控制谁能创建/修改 tag | 配置较小 | published assets 可被替换，release attestation 缺失；不符合供应链目标 |
| RDR-04-D 维持现状 | 无外部设置 | 无即时成本 | SC-07/08 与 release asset integrity 不闭合；拒绝 |

### 维护者裁决（2026-12-22）：REJECT ALL — 都不做

维护者裁决：**immutable releases、tag rulesets、签名验证全部不做**，保持 GitHub 仓库设置现状（"一切简化，简单普通的单人小项目"）。后果与残余设计如实记录：

1. **无 immutable releases**：已发布 Release 的附件/tag 在平台层可被替换或删除。orchestrator 仍按**政策**把 published 状态视为冻结——asset digest mismatch = hard conflict/manual，**绝不自动覆盖已发布资产**；平台不强制执行该冻结的事实写入证据限制。draft-first 顺序保留：其价值（私有、可逆预检、先备齐全部 assets 再公开）独立于 immutable 特性。
2. **无 tag rulesets**：任何有 write 权限者都能推 `v*` tag——单人仓库即 maintainer 本人，残余风险接受。workflow 仍验证 tag 名精确等于 `v`+manifest version 且 checkout commit 与 tag 一致（防止误触发的最基本一致性，不涉及平台设置）。
3. **无签名验证**：不要求 tag/commit 签名，workflow 不做 signature verification；`bump-version.mjs` 不增加签名逻辑（本地 global config 若自然签名，既不影响也不依赖）。
4. **外部设置脚本取消**：`scripts/release-github-settings.mjs` 从 scope 删除——裁决后 GitHub 侧**不存在任何需要配置的外部设置**（无 environment、无 rulesets、无 immutable releases）。唯一的平台外配置是 npm 侧 trusted publisher（属 RDR-03 bootstrap 序列）。
5. SC-07（任何人推 `v*` 即可发布）以**裁决接受**方式闭合：单人仓库推 tag 权限=maintainer 本人，授权模型=推 tag 本身；SC-08（未签名 tag）以**裁决接受残余风险**方式闭合。两者在 SC 对账表中标注为 maintainer-accepted residual，不得冒充平台强制闭合。

## 7. M8F-RDR-05 — 恢复状态机证据架构与本地 registry 选型

### 发布恢复证据等级（仅适用于本发布域）

| Level | 定义 | M8-F 可用性 |
| --- | --- | --- |
| E0 | 静态配置、只读 production reconnaissance、文档/CLI 事实 | 可用，但不能证明行为 |
| E1 | pure function / virtual adapter unit tests | 可用 |
| E2 | 本地 HTTP API double：真实 HTTP 客户端，但服务端语义由测试实现 | 可用于 GitHub Release API；不得冒充真实 GitHub |
| E3 | 独立进程 end-to-end：真实 tarball、真实 npm/pnpm client、真实 Verdaccio registry、受控 fault proxy | 可用于 npm 协议主链 |
| E4 | npmjs.com / github.com 真实 mutation | **M8-F 禁止 / NOT RUN** |

### 选项

| Option | 证据架构 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-05-A Verdaccio 7.2.0 exact dev/test dependency + GitHub API double + fault injection（Lead recommendation） | Verdaccio 覆盖真实 npm 协议、publish 409、metadata/readback/download digest；node HTTP GitHub double 覆盖 draft/asset/state/eventual consistency；TCP/HTTP fault proxy注入“服务端已 mutation 但 response 丢失”；orchestrator 独立进程 SIGKILL 断点重跑 | 已有真实探针证明 exact tarball、integrity 与 409 行为；矩阵可重复、可 CI 化；证据等级清楚 | Verdaccio 不是 npmjs.com 克隆（dist-tag/OIDC/stage/provenance 不可证）；GitHub double 最高仅 E2；实现与 100% 覆盖成本较高 |
| RDR-05-B 自写最小 registry | 只实现所需 endpoints | 依赖最小、故障注入容易 | 自己写被测协议对端，最容易把 mock 误当真实 registry；拒绝作为主证据 |
| RDR-05-C mock-only unit tests | 最快 | 覆盖 pure decision logic | 不能满足用户“不得用纯 mock 充当验收”的要求 |
| RDR-05-D 临时真实 npm/GitHub Release | 证据最强 | 真 E4 | 明确违反“不执行真实发布/不创建真实 Release”硬边界；拒绝 |

### Lead recommendation

**RDR-05-A**。Verdaccio 使用 exact `7.2.0` dev/test-only pin。它是 current `latest`，Node engine `>=24` 与本仓库 Node 24 对齐；其内部依赖包含 `9.0.0-next-*` 组件的事实必须写入证据限制。若 maintainer 更重视内部稳定版本线，可改选 `6.11.5`，但现有 exact-publish 探针是在 7.2.0 上完成的，改选需要重跑全部 matrix。

最低恢复矩阵（每个 case 都要有正向断言与反向无突变对照）：

1. npm absent → draft/asset private preflight → publish → readback → release publish；
2. npm present exact → 不重复 publish，继续 GitHub recovery；
3. npm present mismatch → hard conflict，任何远端不得再 mutation；
4. same-version publish 409 → read-back digest 分类，不把 409 直接当失败或成功；
5. publish response lost / connection drop → bounded readback；只在重新读取后按 exact-state 继续，不盲目重放；
6. GitHub absent / draft exists / published exists；
7. asset absent / digest match / digest mismatch / `state=starter`；
8. kill after draft creation、after asset upload、after npm success before release publish、after release publish before final receipt；
9. repeated run → final exact state 下 no-op success，并证明零新增 mutation；
10. 首次发布 bootstrap 条件（package 不存在）→ 结构化 `MANUAL_BOOTSTRAP_REQUIRED` 干净停止，零 mutation，且不得误发起注定失败的 publish。

必须显式记录为 NOT RUN / NOT PROVEN 的 E4 项：npm OIDC token exchange、npmjs.com provenance 生成、真实 npm dist-tag 行为、真实 GitHub immutable release/API 行为、stage publish。它们只能在未来的授权 alpha 首发中作为 operational validation 闭合。

## 8. M8F-RDR-06 — SBOM、license/NOTICE 范围与格式

### 选项

| Option | 方案 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-06-A CycloneDX 1.6 JSON + deterministic exact-lockfile generator（Lead recommendation） | 使用 exact-pinned dev-only `@cyclonedx/cyclonedx-library` 与 JSON schema validation dependencies；从 bundle manifest+pnpm lockfile 推导 shipped runtime closure；peer/host contract 以明确 custom properties/scope 表达，绝不冒充 shipped；SBOM 在 pack 后生成，包含 artifact digest，作为 GitHub Release asset，不嵌入 tarball；NOTICE 由 license closure 生成并随 tarball 发行 | 输出确定、可测试、无重型扫描器；正式 schema validation；SBOM 可绑定 exact artifact；NOTICE 随用户安装传播 | 需要实现 dependency closure/license extraction；新增少量 dev dependencies；peer 语义需要文档化 |
| RDR-06-B SPDX JSON | 另一主流标准 | 与部分合规工具兼容 | 本仓库无现有 SPDX 工具链；同时维护双格式成本高 |
| RDR-06-C cdxgen 扫描 | 自动发现依赖 | 快速接入 | 依赖树庞大、输出可能含 dev/噪声与非确定性；不符合 thin/testable 成本结构 |
| RDR-06-D 不生成 SBOM | 无成本 | SC-10 不闭合；拒绝 |

### Lead recommendation

**RDR-06-A**。补充不变量：

1. `packages/bundle/package.json` 增加 `license: "MIT"`，`files` 增加 `NOTICE`；
2. root LICENSE 仍为项目 canonical license；`sync-bundle-metadata.mjs` 生成 bundle 内 LICENSE/NOTICE；
3. NOTICE 至少包含项目自身与 shipped runtime dependencies 的名称、版本、license、copyright/license text；未知或缺失 license 不得静默通过；
4. SBOM 的 canonical scope 是 **shipped runtime closure**。DSH peers 是宿主/接口合同，不是 npm 自动安装的 runtime dependencies；如纳入同一 BOM，必须以 machine-readable properties 区分 `runtime` / `peer` / `dev-test-excluded`；
5. release candidate receipt 记录 SBOM/NOTICE 的 SHA-256 与生成器版本；npm tarball 本体 digest 是身份链主锚点，receipt 同时列出全部 release assets 防止 metadata 被替换。

## 9. M8F-RDR-07 — Actions SHA pinning 与更新通道

### 选项

| Option | 方案 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-07-A 升级到当前受支持 majors 并 pin full SHA + Dependabot weekly（Lead recommendation） | 全部第三方 action 升级到实现时受支持版本，写成 40-char commit SHA + `# vX.Y.Z` comment；新增 static workflow policy checker；`.github/dependabot.yml` 每周更新 github-actions；未来外部 reusable workflow 也必须 pin full SHA | 同时关闭可变 tag 与 node20 deprecation 风险；Dependabot 已能更新 SHA pin 与版本注释； checker 防止回退 | 需要跨 5 个 workflow 验证行为变化；artifact/upload/download major 升级有迁移语义； pins 需在实现时重新解析 |
| RDR-07-B 只 pin 当前 `@v4` tips | 行为变化最小 | CI 迁移风险最低 | 继续使用 node20-era actions；安全/维护状态弱；只是“冻结现状”而不是供应链升级 |
| RDR-07-C workflow lockfile + 保留可读 tag | GitHub 2026 GA lockfile 控制实际运行 commit | 工作流可读性好，Dependabot 原生同步 lockfile | 不满足本阶段“workflow 中固定完整 commit SHA”的明确合同；引入新机制；可作为未来补充而非替代 |
| RDR-07-D 手工季度更新 | 无 Dependabot 配置 | 简单 | 容易失修；安全更新滞后；拒绝作为唯一通道 |

### Lead recommendation

**RDR-07-A**。具体约束：

- 本阶段 Dependabot 只开启 `github-actions` ecosystem；npm dependency 更新策略不在 M8-F 内扩张，尤其不得自动升级 `@deepseek-ai/dsh*` 而违反 DEC-M8F-01；
- `.github/workflows/ci.yml` 的 `uses: ./.github/workflows/ci.yml` 是同 commit local reusable workflow，不需要也不可用外部 SHA 形式固定；任何未来 `owner/repo/path@ref` reusable workflow 都必须 pin full SHA；
- checker 必须失败于 mutable branch/major tag、缺失版本注释、OIDC job 中 install/build/pack、过宽 permissions、`pull_request_target` 等高风险模式；
- candidate/publish 固定 `ubuntu-24.04`；普通 CI lane 的平台矩阵不受此限制；
- release candidate/publish 中禁用 dependency cache；普通 CI 可保留缓存，但 release 供应链不依赖 cache correctness。

## 10. M8F-RDR-08 — 漏洞审计通道与门禁级别

### 选项

| Option | 策略 | Benefits | Costs/risks |
| --- | --- | --- | --- |
| RDR-08-A 三层分级 + machine-readable exceptions（Lead recommendation） | shipped runtime closure：moderate+ hard release gate；peer/host closure：完整报告，critical/high 必须有 maintainer-accepted exception 或修复才能 release；dev/test closure：完整报告与 weekly scheduled audit，不无差别阻塞主线；exceptions 记录 advisory/package/scope/path/reason/owner/expiry/link | 不会被上游/dev CVE 噪音淹没；真正 shipped 风险 fail closed；上游风险被显式裁决而不是忽视 | 需要实现 closure attribution 与 exception expiry；初版 inventory/triage 有成本 |
| RDR-08-B 全量 audit zero tolerance | 任何 advisory 都阻塞 release/main | 表面上最严格 | 当前立即失败；上游不可控与 dev-only CVE 会造成无差别阻塞，正是用户禁止的模式 |
| RDR-08-C audit report only | 只归档不阻塞 | 不会误阻塞 | SC-12 只形式闭合；shipped runtime CVE 也可被忽视 |
| RDR-08-D 依赖 Dependabot alerts | 平台自动提醒 | 配置最少 | 非确定性、不可复算、不能作为 release receipt 证据 |

### Lead recommendation

**RDR-08-A**。建议 canonical 文件为 `security/audit-exceptions.json`（如无 exception 则为空数组）并由 `scripts/security-audit.mjs` 校验。任何 exception 必须有 expiry；过期即 fail。weekly audit workflow 的失败不阻塞 main push，但必须产生醒目 CI failure/artifact；release candidate 中的 shipped/peer gate 是硬门禁。首个 release 前必须对当前 peer/host inventory 做一次显式 maintainer triage，不得在报告中省略。

## 11. 需要 maintainer 逐项裁决的清单

请在裁决时逐项写明 `ACCEPT <option>` / `REJECT` / `MODIFY ...`：

| ID | Lead recommendation | Maintainer decision（2026-12-22） |
| --- | --- | --- |
| M8F-RDR-01 Artifact/client | RDR-01-A npm CLI exact tarball | **ACCEPT RDR-01-A** |
| M8F-RDR-02 first version/tag/channel | RDR-02-A `v0.1.0-alpha.0` / alpha dist-tag | **MODIFY**：首发 `v0.0.0`（当前 manifest 版本，无需 bump），之后 `0.0.1`/`0.0.2` patch 递增，直发 `latest`，无 alpha/beta 渠道 |
| M8F-RDR-03 authorization/bootstrap | RDR-03-A direct trusted publishing + manual exact bootstrap + digest-bound approval | **MODIFY**：推 tag 即显式授权；无 environment、无 digest 评论机制；manual exact-artifact bootstrap（仅 `0.0.0` 一次）+ direct trusted publishing 保留 |
| M8F-RDR-04 GitHub integrity protection | RDR-04-A immutable + tag rulesets + signed tags；maintainer 执行外部设置 | **REJECT ALL**：immutable/rulesets/签名验证都不做，保持仓库设置现状；SC-07/08 以 maintainer-accepted residual 闭合 |
| M8F-RDR-05 recovery evidence architecture | RDR-05-A Verdaccio 7.2.0 + doubles + fault injection | **ACCEPT RDR-05-A** |
| M8F-RDR-06 SBOM/license/NOTICE | RDR-06-A CycloneDX 1.6 + deterministic generator | **ACCEPT RDR-06-A** |
| M8F-RDR-07 Actions pinning/update | RDR-07-A supported majors + full SHA + Dependabot | **ACCEPT RDR-07-A** |
| M8F-RDR-08 vulnerability audit policy | RDR-08-A tiered scoped gates + exceptions | **ACCEPT RDR-08-A** |

裁决总原则（维护者原话）：**"一切简化，简单普通的单人小项目"**。

## 12. 明确不在本阶段授权的事项

无论上述选项如何裁决，本决策包本身仍**不授权**：

1. 真实 npm publish（包括 manual bootstrap、stage publish 或 OIDC publish）；
2. 创建/推送真实 release tag 到远端；
3. 创建真实 GitHub Release 或 draft release；
4. 修改 GitHub repository settings / rulesets / environments（除非 maintainer 在裁决中另行明确授权执行方式）；
5. 开启 0.3.x 兼容迁移；
6. 降低任何覆盖率、changed-code、historical、docs 或 CI 门禁。
