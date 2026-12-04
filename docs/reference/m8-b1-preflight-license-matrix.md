# M8-B1-PRE 许可证与派生再分发资格矩阵（PRE-01）

| 文档属性 | 内容 |
| :--- | :--- |
| 工作包 | M8-B1-PRE / **PRE-01**（rc.5 源码与安装产物身份、许可证与派生再分发资格） |
| 判定编号 | **B1PE-01**（源码与安装产物身份）、**B1PE-02**（许可证及派生再分发资格） |
| 基线 | DSH 精确 `0.2.2-rc.5`；上游 tag `dsh-v0.2.2-rc.5` = commit `9c2670d3bce5275e0d1610272958121af87787bb`（轻量 tag；2026-11-18 17:45:47 +0800） |
| 证据 | `evidence/m8-b1-preflight/pre01/2026-12-04T11-31-44+0800/`（gitignored；含 `commands.log`、`SUMMARY.md`、`evidence-sha256.txt`） |
| 相关决策 | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)（目标架构 APPROVED；可行性 PENDING PREFLIGHT）、[M8 技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition) |
| 性质 | 工程许可证判定，依据真实许可证文本、仓库声明与真实安装产物；**不构成法律意见**。商业再分发前应由维护者安排法务复核 |

## 1. 结论

| 维度 | 判定 |
| --- | --- |
| **B1PE-01 源码与安装产物身份** | **VERIFIED**（限制见 §2.7：dist 字节未离线重建、tag 签名未验证、2 个 experimental tarball 无 LICENSE 文本） |
| **B1PE-02 许可证与派生再分发资格** | **PERMITTED WITH OBLIGATIONS**（MIT 允许复制、修改、派生与再分发，义务是保留版权与许可文本；另有字体、lexical patch、第三方 NOTICE 与品牌边界；见 §5） |
| **是否阻塞 B1-A** | **不阻塞**，前提是 §5 的义务清单随 B1-A 一并落地，且**不复制 DeepSeek 品牌资产**。若维护者要求「零义务」再分发，则结论只能记为 NOT ESTABLISHED（MIT 必然带署名义务） |

核心事实：

1. 安装树中 **334 个** `@deepseek-ai/dsh*` 包全部为 `0.2.2-rc.5`，`package.json` 全部声明 `license: MIT`，**全部随 tarball 发布 `src`**（318 个包同时导出 `./src/*`）。
2. 上游仓库根 `LICENSE` 为 MIT（Copyright (c) 2026 DeepSeek）；每个 DSH 包 tarball 内注入的 `LICENSE` 与该根 `LICENSE` **逐字节相同**（SHA-256 `ebb4f09972aee8608be255debaf78451a68e95c290f55c240dec2ecfa16ea6be`）。
3. **3,070 / 3,070** 个随包 `src` 文件与上游 tag 逐文件字节一致；**0** 不一致、**0** 额外、**0** 缺失（全量口径，非抽样）。
4. Composer 客户端 bundle 实际内联的第三方代码只有 **MIT** 代码：lexical 与 8 个 `@lexical/*`（Meta）、clsx（Luke Edwards）、mime（Robert Kieffer）、use-sync-external-store（Meta）与 vendored cosmokit/schemastery（Shigma）。
5. **品牌资产不能按 MIT 自由复用**：`BRAND_GUIDELINES.md` 明确 "DeepSeek Harness" 是 DeepSeek 的注册商标，要求项目名避免直接使用完整商标、避免以可能造成官方背书误解的方式使用官方品牌素材。品牌与商标权独立于版权许可。

## 2. 身份核实（B1PE-01）

### 2.1 上游基线

| 项 | 值 | 证据 |
| --- | --- | --- |
| tag | `dsh-v0.2.2-rc.5` | `git rev-parse dsh-v0.2.2-rc.5^{commit}` |
| tag 类型 | 轻量 tag（直接指向 commit，无 tag 对象/签名） | `git cat-file -t` = `commit` |
| commit | `9c2670d3bce5275e0d1610272958121af87787bb` | 同上 |
| commit 时间/标题 | 2026-11-18 17:45:47 +0800，`Merge pull request #8728 from deepseek-harness/worktree-release-dsh-0.2.2-rc.5` | `git log -1` |
| 上游 checkout HEAD | `4b399c39a6d1479cd84ca591b4d7c88e24d38a96`（`dsh-v0.2.3-alpha.2`），**不是**本基线 | `git rev-parse HEAD` |
| 根许可证 | MIT，Copyright (c) 2026 DeepSeek，1,065 B，SHA-256 `ebb4f099…` | `git show dsh-v0.2.2-rc.5:LICENSE` |
| 第三方声明 | 根 `THIRD_PARTY_NOTICES.md`（323 行，提交入库） | `git show dsh-v0.2.2-rc.5:THIRD_PARTY_NOTICES.md` |

对账只使用 tag，不使用上游 HEAD；本仓库安装树来自 npm registry tarball（见 §2.4）。

### 2.2 安装树

| 项 | 值 |
| --- | --- |
| 唯一 `@deepseek-ai/dsh*` 包 | 334 个，全部 `0.2.2-rc.5` |
| 声明的许可证 | 334/334 `license: MIT` |
| 随 tarball 发布 `src` | 334/334（`files` 均含 `"src"`） |
| 导出 `./src/*` 子路径 | 318/334（16 个不导出，源码仍在 tarball 内；见 `installed-tree-inventory.json`） |
| tarball 内 LICENSE 文件 | 332/334；其中 330 个 = 上游根 MIT 文本；2 个为包内特殊文本（`dsh-fs-patch` 为 MIT+Apache-2.0 双段，`dsh-hmr` 为 MIT Copyright Shigma）；2 个缺失（`dsh-experimental-cua-macos`、`dsh-experimental-inspector`） |
| 安装树全部包（含第三方） | 732 个；MIT 624 个，非 MIT 108 个（见 §3.7） |

`@deepseek-ai/dsh` 元包的 `repository.directory` 是 `apps/cli`（不是 `packages/`），`@deepseek-ai/dsh-web-frontend` 是 `apps/web`；对账已把 `apps/` 纳入 tag 树范围。

### 2.3 逐文件对账（全量口径）

方法：对每个安装包，按 `repository.directory` 定位 tag 树；把 tarball 内每个文件（排除 `node_modules/`）与 tag 中同路径文件做 **git blob SHA-1 字节比较**；`package.json` 与 `LICENSE` 单独分类；`lib/**` 为构建产物；`apps/cli/docs/**` 与仓库 `docs/` 对账。

| 指标 | 结果 |
| --- | --- |
| 包数 | 334 |
| tarball 文件总数 | 18,024 |
| 与 tag 逐字节一致的文件 | **6,974**（含 3,070 个 `src` 文件、locale JSON、README、图片/字体资源、`apps/cli/docs` 中 494 个文档） |
| 分类为发布生成物 | 10,214（`lib/**` 构建输出、`apps/cli/docs/upgrade-guide/README.md` 生成索引等） |
| 分类为 publish 重写清单 | 334（`package.json`；字段级核对见下） |
| 分类为注入 LICENSE | 330 |
| 分类为发布附加物 | 172（`dsh-experimental-cua-macos` 原生 helper 17 个、`dsh-web-frontend` `dist/` 155 个） |
| vendored 包对账（`@deepseek-ai/cordis`、`schemastery`、`cosmokit` 与 4 个 `cordis-plugin-*`） | 7 个包、125 个 tarball 文件：48 个非 `package.json` 文件（LICENSE/README/src）与 tag `vendor/<name>/` 逐字节一致；7 个 `package.json` 为发布重写；70 个 `lib/**` 为构建产物 |
| **不一致** | **0** |
| `src` 文件 | 3,070 shipped / 3,070 matched / 0 mismatch / 0 extra / 0 missing |
| 结论 | 安装树中不存在来自 tag 之外的源码文件；发布差异仅为构建产物、清单重写、注入 LICENSE 与发布附加物 |

`package.json` 字段级核对：`name`、`version`、`license`、`main`、`types`、`exports`、`files`、`dsh`、`repository`、`publishConfig`、`description`、`type` **334/334 与 tag 完全一致**；差异只在依赖段（`dependencies` 207、`devDependencies` 334、`peerDependencies` 332、`optionalDependencies` 1 个包被改写），即 `workspace:*`/`workspace:~` 在发布时替换为精确版本，属预期。

### 2.4 安装产物来源与 dist 身份

| 项 | 证据 |
| --- | --- |
| 安装来源 | 全部为 registry tarball：`pnpm-lock.yaml`（v9）中 345 条相关 resolution 均带 `integrity: sha512-…`，**0 条**无 integrity（无 `link:`/`file:`） |
| 注入 LICENSE 机制 | 隔离实验（`/tmp`，pnpm 11.25.0）证明 `pnpm pack` 会把 workspace 根 `LICENSE` 复制进每个包 tarball（`--filter` 与包目录内打包两种方式均如此）；330 个注入 LICENSE 的 SHA-256 与上游根 LICENSE 完全一致 |
| dist 产物身份 | 99 个随包浏览器 bundle（91 个包）的 `lib/client*.js.map` 内嵌 `sourcesContent`：**1,287 / 1,287** 条仓库源码条目与 tag 字节一致；**67 / 67** 条内联的第一方 `lib`/vendor 构建产物与同版本安装包文件一致；**193 / 193** 条内联第三方文件与上游 pnpm store 一致；**0** 代码不一致；15 个内嵌二进制资源（`.webp`）因 source map 以文本保存而无法按 UTF-8 比较（这些资源文件本身已在 §2.3 中与 tag 逐字节一致） |
| vendored 包源码身份 | 7 个 registry 安装的 vendor 包（cordis/schemastery/cosmokit/cordis-plugin-*）的 48 个非 `package.json` 文件与 tag `vendor/<name>/` 树逐字节一致（0 不一致）；它们是 composer 客户端 bundle 内联 schemastery/cosmokit 的来源 |
| 无法从 source map 验证的部分 | 宿主侧 `lib/index.js` 无 source map；`lib/types/**/*.js.map` 无 `sourcesContent`，因此 tsc 产物的字节无法由 tag 离线证明 |

### 2.5 发布时差异（回答「是否可能由 tag 之外的内容构建」）

| 类别 | 事实 | 是否构成「tag 之外的内容」 |
| --- | --- | --- |
| 源码 | 3,070/3,070 `src` 文件字节一致 | 否 |
| 清单 | 发布字段 334/334 一致；仅依赖段按发布规则改写 | 否（规则性改写） |
| 注入 LICENSE | 330 个 = 上游根 LICENSE | 否（发布机制注入） |
| 构建产物 `lib/**` | 未在 git 中提交；由 tag 源码构建 | 字节级不可离线复现（工具链差异可能）；但 source map 证明其内嵌源码与 tag 一致 |
| 发布附加物 | CUA 原生 helper 二进制、Web `dist/` | 是（由独立构建/打包流程生成，非源码）；均在 composer 闭包之外 |
| 文档 | `apps/cli/docs` 494 个文件与仓库 `docs/` 一致 + 1 个生成索引 | 否 |

结论：**不存在「从 tag 之外取源码」的证据**；存在的差异全部可归入「发布时点生成物」（构建输出、清单改写、LICENSE 注入、独立构建的原生/前端产物）。无法离线证明的只有构建字节的可复现性与 tag 签名，二者不影响许可证判定。

### 2.6 证据等级

- 全量口径：334 个包、18,024 个 tarball 文件、3,070 个 `src` 文件全部参与比较（非抽样）。
- 机器可读清单：`source-reconciliation-manifest.json`（逐包 `srcFiles/srcGitFiles/srcMismatch/srcExtra/shippedFiles/byteMatched/mismatch/extra/generatedArtifacts/status`；334 行，332 行 `MATCH`，2 行 `REVIEW`——`dsh-experimental-cua-macos`（extra=17，CUA 原生 helper 发布物）与 `dsh-web-frontend`（extra=155，`dist/` 发布物），二者 `srcMismatch` 均为 0）。
- 抽样展示（完整清单见 JSON）：

| 包 | repoDir | src 文件（shipped/git/mismatch） | shipped 文件 | 字节一致 | 生成物 | 注入 LICENSE | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `@deepseek-ai/dsh-client-ui-conversation` | `packages/client/ui-conversation` | 96 / 96 / 0 | 367 | 107 | 258 | 是 | MATCH |
| `@deepseek-ai/dsh-client-ui-model-selection` | `packages/client/ui-model-selection` | 11 / 11 / 0 | 54 | 22 | 30 | 是 | MATCH |
| `@deepseek-ai/dsh-client-ui-primitives` | `packages/client/ui-primitives` | 158 / 158 / 0 | 538 | 161 | 375 | 是 | MATCH |
| `@deepseek-ai/dsh`（元包） | `apps/cli` | 10 / 10 / 0 | 536 | 507 | 27 | 是 | MATCH |
| `@deepseek-ai/dsh-experimental-cua-macos` | `packages/experimental/cua-macos` | 7 / 7 / 0 | 122 | 82 | 22 | 否 | REVIEW（仅发布附加物 17 个） |

- 全量 `src` 逐文件 SHA-256 双端表：`closure-sha256.json`（48 个已安装 composer 候选包、1,149 个文件，0 不一致）。
- 复现命令：`evidence/m8-b1-preflight/pre01/2026-12-04T11-31-44+0800/commands.log`。

### 2.7 限制（NOT VERIFIED）

1. **tag 签名**：`dsh-v0.2.2-rc.5` 是轻量 tag，未做 GPG 签名验证；身份依赖 commit SHA 与内容对账。
2. **构建字节可复现性**：未在上游 checkout 重新构建 `lib/**`（需要完整上游工具链与依赖安装），因此「tarball 的 `lib` 字节 = 该 tag 源码的构建输出」只有 source map 内嵌源码与第三方内联文件的旁证，没有逐字节重建证明。
3. **registry 元数据/来源证明**：未查询 npm registry 的 provenance/attestation（本轮无网络核验需求）；以 `pnpm-lock.yaml` 的 sha512 integrity 为准。
4. **2 个 experimental tarball 缺 LICENSE 文本**：`dsh-experimental-cua-macos` 与 `dsh-experimental-inspector` 的 tarball 根无 LICENSE 文件（前者带 `native/LICENSE.cua-driver`/`LICENSE.computer-use-icon`，后者带 `lib/devtools/LICENSE`）；二者均不在 composer 闭包内，缺失原因（独立发布流程）未建立，作为观察记录。
5. **品牌/商标**：`BRAND_GUIDELINES.md` 是使用规范而非许可合同；商标权边界最终由权利人解释，本文只记录规范文本要求。

## 3. 许可证矩阵（B1PE-02）

能力维度定义（与 UI-C01 的「源码存在 / 公开导出 / 可直接复用」区分）：

- **读源码**：可阅读、可审计；
- **公开 API 使用**：通过包入口/Slot/Service 在运行时使用，不复制实现；
- **复制源码**：把文件内容纳入本仓库；
- **派生作品**：修改后形成衍生实现；
- **再分发**：随本插件 tarball 或源码仓库对外分发（含编译进 bundle）。

### 3.1 代码 — 第一方 DSH（MIT）

| 来源 | 适用文件范围 | 许可证 / 权利依据 | 读源码 | 公开 API 使用 | 复制源码 | 派生作品 | 再分发 | 义务 | 不确定项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DSH 上游仓库 tag `dsh-v0.2.2-rc.5`（commit `9c2670d3…`） | 全部第一方源码（`packages/**/src`、`apps/**/src`、`vendor/**/src`、locale JSON、README、CSS） | MIT，Copyright (c) 2026 DeepSeek（根 `LICENSE`） | 允许 | 允许（仅经公开入口/Slot/Service） | 允许 | 允许 | 允许 | 保留版权声明与 MIT 许可文本（"included in all copies or substantial portions"） | 无（MIT 为宽许可） |
| 334 个 `@deepseek-ai/dsh*` npm tarball | 各包 `src`、`locale/*.json`、README；`lib/**` 为构建产物 | 同上（包内注入 `LICENSE` = 根 MIT 文本） | 允许 | 允许 | 允许 | 允许 | 允许 | 同上；若从 tarball 复制，记录来源包名/版本 | 16 个包未导出 `./src/*`（源码可读但不宜按包入口导入）；不影响 MIT 权利 |
| 源码内嵌的 DSH 品牌资产（`ui-brand-official` 的 sidebar artwork、PixelWhale 像素鲸、`ui-chat` 的 `running-whale@2x.png`、settings-account onboarding 图） | 上述图片/美术代码 | 版权层面 MIT（属仓库内容）；**商标/品牌层面受 `BRAND_GUIDELINES.md` 约束** | 允许 | 允许（运行时由原生 Host 提供，不需要复制） | **不建议复制**（见 §3.5） | **不建议** | **不建议** | 不把官方品牌素材用于派生 UI 或宣传，避免造成官方背书误解；项目名不用完整 "DeepSeek Harness" 商标 | 商标边界由权利人解释 |

### 3.2 代码 — 内联进 composer 客户端 bundle 的第三方（再分发时必须处理）

来源：解析 99 个随包 `lib/client*.js.map` 得到（`client-bundle-inlined-third-party.json`），并与上游 tag 的 `pnpm-lock.yaml` 版本/integrity 及 `THIRD_PARTY_NOTICES.md` 交叉核对。

| 来源 | 实际版本 | 内联于 | 许可证 / 版权 | 读源码 | 公开 API 使用 | 复制源码 | 派生作品 | 再分发 | 义务 | 不确定项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `lexical` + `@lexical/clipboard`、`extension`、`history`、`html`、`plain-text`、`selection`、`text`、`utils` | `0.49.0` | `dsh-client-ui-conversation` | MIT，Copyright (c) Meta Platforms, Inc. and affiliates | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 Meta 版权声明与 MIT 文本；上游对 lexical **打了 patch**（`patches/lexical@0.49.0.patch`，`patchedDependencies` 哈希 `54c4413d…`，改的是 `dist/Lexical.prod.mjs`），若派生 bundle 使用 lexical 需记录 patch 来源与修改 | patch 针对构建产物；能否等价复现属 B1-B/B1-A 行为等价问题，不改变许可证 |
| `clsx` | `2.1.1` | ui-conversation、ui-attachment、ui-commands、ui-model-selection、ui-permission-presets、ui-theme、ui-user-questions、ui-workspace 等 | MIT，Copyright (c) Luke Edwards | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 Luke Edwards 版权声明与 MIT 文本 | 无 |
| `mime` | `4.1.1` | `dsh-client-ui-attachment`（MIME 表内联） | MIT，Copyright (c) 2023 Robert Kieffer | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 Robert Kieffer 版权声明与 MIT 文本 | 无 |
| `use-sync-external-store` | `1.6.0` | `dsh-client-ui-renderer` | MIT，Copyright (c) Meta Platforms, Inc. and affiliates | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 Meta 版权声明与 MIT 文本 | 无 |
| `@deepseek-ai/cosmokit`、`@deepseek-ai/schemastery`（vendor 后重新发布） | 1.9.0 / 3.19.0 | 多个客户端 bundle（vendor 内联） | MIT，Copyright (c) 2021-present Shigma；上游 `vendor/README.md` 记录 upstream commit，目录保留上游 LICENSE | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 Shigma 版权声明与 MIT 文本；记录 vendor 来源 | 无 |

说明：内联代码以**编译后形式**进入 `lib/client.js`。派生发布时义务不变：MIT 要求版权声明与许可文本随「副本或实质部分」提供，编译进 bundle 属于再分发副本，应在分发物的 NOTICE/许可证文件中列出。

### 3.3 代码 — module-table 外部依赖（宿主提供，不随插件分发）

`packages/client/web/src/platform.ts` 的 `PLATFORM_MODULES` 定义浏览器模块表：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`。这些由宿主提供，插件只按公开入口引用。

| 来源 | 版本 | 许可证 / 版权 | 读源码 | 公开 API 使用 | 复制源码 | 派生作品 | 再分发 | 义务 | 不确定项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `react`、`react-dom` | 18.3.1 | MIT，Copyright (c) Meta Platforms, Inc. and affiliates | 允许 | 允许 | 允许 | 允许 | 不随插件分发（宿主提供）；若未来打包则需 MIT 义务 | 不复制即可无义务；如复制则保留 Meta MIT 文本 | 无 |
| `zod` | 4.6.6 | MIT，Copyright (c) 2025 Colin McDonnell | 允许 | 允许 | 允许 | 允许 | 同上 | 同上 | 无 |
| `@tanstack/react-virtual` | 3.14.10 | MIT，Copyright (c) 2021-present Tanner Linsley | 允许 | 允许 | 允许 | 允许 | 同上 | 同上 | 无 |
| `@deepseek-ai/dsh-client-ui-primitives`（含 `simple-icons` CC0 的 `SiteGlyph`） | 0.2.2-rc.5 / simple-icons 16.31.0 | ui-primitives 为 MIT（DeepSeek）；`simple-icons` 为 CC0-1.0 | 允许 | 允许 | 允许 | 允许 | 若只经 module-table 使用，则不复制、无义务 | 若派生 ui-primitives，需处理 `simple-icons`（CC0 无署名义务，但应保留其 LICENSE.md） | 无 |
| `@deepseek-ai/cordis` | 4.1.0 | MIT，Copyright (c) 2021-present Shigma | 允许 | 允许 | 允许 | 允许 | 不复制即可无义务 | 如复制保留 Shigma MIT 文本 | 无 |

### 3.4 资源 — 字体、图标、图片、locale、CSS

| 资源 | 位置 / 范围 | 许可证 / 权利依据 | 读 | 公开 API 使用 | 复制 | 派生 | 再分发 | 义务 | 不确定项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Montserrat 字体（Light/Regular/Medium woff2） | `dsh-client-ui-theme` 的 `src/styles/montserrat-*.woff2` 与 `lib/styles/` | **SIL Open Font License 1.1**，Copyright 2024 The Montserrat.Git Project Authors；随包提供 `Montserrat-OFL.txt`（`src/styles/` 与 `lib/styles/` 均有） | 允许 | 允许（原生 Host 已加载） | 允许（OFL 允许随软件复制） | 允许（修改后不得使用保留字体名；OFL §3 只对声明了 Reserved Font Name 的名称生效，Montserrat 声明未指定 RFN） | 允许（须随附 OFL 文本；不得单独出售字体） | 保留 `Montserrat-OFL.txt` 与版权行；不得把字体本身作为独立商品分发 | 若 B1-A 不复制 ui-theme 字体（推荐：用原生 theme token/系统字体栈），则无此义务 |
| DSH 自有功能图标（`ui-primitives` `ICON_SYMBOLS`、`ui-theme` `icon-sprite.ts` 的 SVG 路径） | 第一方源码 | MIT（DeepSeek） | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 MIT 文本（随仓库 LICENSE/NOTICE） | 若图标包含第三方来源需逐个核对；当前 composer 候选包内未见第三方图标来源标注 |
| `simple-icons`（站点图标库） | `ui-primitives/src/SiteGlyph.tsx` | **CC0-1.0** | 允许 | 允许 | 允许 | 允许 | 允许 | CC0 不要求署名；建议保留 `LICENSE.md` | 仅在派生 ui-primitives 时才涉及 |
| locale JSON（`locale/*.json`） | 各 client 包 | MIT（DeepSeek 自撰翻译） | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 MIT 文本 | 若派生 Composer 复用 locale 文本，建议保留原 key/文件来源记录（产品文案本地化由原生 locale 机制提供） |
| CSS / CSS Modules | 各 client 包 | MIT（DeepSeek）；构建时经 lightningcss 编译 | 允许 | 允许 | 允许 | 允许 | 允许 | 保留 MIT 文本 | lightningcss 为构建工具（MPL-2.0），不随产物分发 |
| KaTeX 字体（仅 `apps/web` `dist/`） | `@deepseek-ai/dsh-web-frontend` 发布物 | KaTeX MIT + 字体 OFL | 允许 | 允许 | 不适用（不在 composer 闭包） | 不适用 | 不适用 | 若复制需 OFL 文本 | 不在 B1-A 范围 |
| CUA 图标 / Lucide 图标（`dsh-experimental-cua-macos`） | 原生 helper 资源 | Lucide ISC（图标适配声明在 `native/LICENSE.computer-use-icon`） | 允许 | 不适用 | 不建议 | 不建议 | 不建议 | 不在 composer 闭包 | 不在 B1-A 范围 |
| Chromium DevTools（`dsh-experimental-inspector`） | `lib/devtools/` | Chromium BSD-3-Clause + 其自带第三方 notices | 允许 | 不适用 | 不建议 | 不建议 | 不建议 | 不在 composer 闭包 | 不在 B1-A 范围 |

### 3.5 品牌与商标（单列，不并入 PERMITTED）

| 对象 | 权利性质 | 结论 | 依据 |
| --- | --- | --- | --- |
| "DeepSeek Harness" 名称、DeepSeek/DSH 标识、官方 sidebar 美术、像素鲸、官方 onboarding 图片 | 商标 + 品牌素材；版权层面属 MIT 仓库内容 | **不得直接复制进派生 Fusion UI 或用于宣传**；项目名不得直接使用完整 "DeepSeek Harness" 商标；描述性使用（如 "built on DeepSeek Harness" / "compatible with"）允许 | `BRAND_GUIDELINES.md`；MIT 许可不授予商标权 |
| 原生 UI 主题 token、CSS 变量、设计 token | 第一方代码/设计资产（MIT） | 可复用（经原生 theme/Slot，或按 ADR-0036 在派生 Composer 中保持原生样式） | ADR-0036 §2.3「保持非 Fusion 相关原生逻辑、行为、结构与样式」 |
| 功能图标（非品牌 logo） | MIT 代码 | 可复用（建议经 module-table 使用 `ui-primitives`，而不是复制 glyph） | §3.4 |

B1-A 的替代方案：派生 Composer 中**不复制任何官方品牌素材**；Hero/空白页品牌区沿用原生 Host 渲染（原生 Composer 之外的品牌展示不属于 Composer Fork 范围），Fusion 自有入口使用中性图标与原生 theme token；不得使用 DeepSeek logo/wordmark 暗示官方背书。

### 3.6 第一方包内嵌非 MIT 代码（不在 composer 闭包，但逐项记录）

| 包 | 非 MIT 内容 | 许可证 | 是否 composer 闭包 | 处理 |
| --- | --- | --- | --- | --- |
| `@deepseek-ai/dsh-fs-patch` | 适配自 OpenAI Codex（`codex-rs/apply-patch`）的 patch 解析/文本更新代码 | 包内 `LICENSE`：DeepSeek 贡献 MIT + OpenAI 部分 Apache-2.0 | 否 | 不复制；若未来闭包包含，需同时满足 Apache-2.0（NOTICE、变更声明） |
| `@deepseek-ai/dsh-experimental-cua-macos` | Cua AI 原生 driver（MIT）、Lucide 图标（ISC） | 见包内 `native/LICENSE.*` | 否 | 不复制 |
| `@deepseek-ai/dsh-experimental-inspector` | Chromium DevTools（BSD-3-Clause） | 包内 `lib/devtools/LICENSE` | 否 | 不复制 |
| `@deepseek-ai/dsh-hmr` | 上游 Cordis HMR（MIT, Shigma） | MIT | 否 | 不复制 |

### 3.7 安装树非 MIT 包清单（完整性核对）

对 732 个已安装包（含第三方）按 `package.json license` 分组：MIT 624；**非 MIT 108**，其中 Apache-2.0 56、BSD-3-Clause 21、ISC 13、MPL-2.0 5、BSD-2-Clause 4、MIT-0 2、LGPL-3.0-or-later 1、Python-2.0 1、Unlicense 1、BlueOak-1.0.0 1、CC0-1.0 1、0BSD 1、`MIT OR CC0-1.0` 1。`@deepseek-ai` scope 内的非 MIT 包只有 `@deepseek-ai/libreoffice-kit*`（MPL-2.0，含 `NOTICE`）与 `@deepseek-ai/node-addon-system*`（BSD-3-Clause）。

这些包均为 DSH 宿主/其他插件的依赖（AWS SDK、OpenTelemetry、sharp/libvips、LibreOffice Kit、pdfjs、xterm 等），**没有一个进入 composer 客户端 bundle 的内联集合**（内联集合见 §3.2，全部 MIT）；B1-A 不得把它们纳入 Fork 闭包。若 PRE-02 的最终闭包意外包含其中任何一项，必须按对应许可证重新判定（MPL-2.0 为文件级 copyleft，需单独评估）。

## 4. npm tarball 的 LICENSE / NOTICE 现状与派生发布要求

### 4.1 现状（rc.5 安装产物）

| 项 | 现状 |
| --- | --- |
| 每包 LICENSE | 330/334 tarball 含注入的 MIT LICENSE（= 上游根 LICENSE，SHA-256 `ebb4f099…`）；2 个特殊文本（`dsh-fs-patch`、`dsh-hmr`）；2 个缺失（2 个 experimental 包） |
| NOTICE / THIRD_PARTY | **不随包发布**：仓库根 `THIRD_PARTY_NOTICES.md` 是提交入库的生成物，但 `files` 数组未包含它，安装树中除 `@deepseek-ai/libreoffice-kit` 等第三方包自带的 NOTICE 外，DSH 包不携带 |
| 第三方内联代码的署名 | 只存在于仓库根 `THIRD_PARTY_NOTICES.md` 与各第三方包自身 LICENSE；DSH tarball 的 `lib/client.js` 内联了 lexical/clsx/mime 等，但 tarball 内没有对应的第三方声明文件 |
| 结论 | 派生再分发**不能依赖** DSH tarball 提供第三方署名；B1-A 必须自行生成并随插件分发 NOTICE/许可证清单 |

### 4.2 派生发布（B1-A）要求

1. **保留 MIT 义务**：在派生分发物中保留 (a) DSH 上游 MIT 文本与 "Copyright (c) 2026 DeepSeek"；(b) 本仓库自身 LICENSE（MIT, Cherry Chen）；(c) 所有被复制/内联的第三方 MIT 文本与版权行（Meta、Luke Edwards、Robert Kieffer、Shigma）。
2. **放置位置（可行性已核对）**：
   - 仓库根新增 `THIRD_PARTY_NOTICES.md`（或在 `LICENSE` 之外新增 `NOTICE`），并在 `packages/bundle/package.json` 的 `files` 中列出——npm/pnpm 对 `package.json`、`README*`、`LICENSE*`/`LICENCE*` 自动发布，其他文件名必须显式列入 `files`；
   - 派生源码文件所在目录保留 `UPSTREAM.md`（上游 tag/commit、源路径、SHA-256、修改清单）与 `LICENSE` 副本（ADR-0036 §2.3 要求「保留上游版本、源码来源、许可证、文件身份与可审计修改记录」）；
   - 若 B1-A 复制 ui-theme 的 Montserrat 字体，必须把 `Montserrat-OFL.txt` 与字体一同保留并列入 `files`。
3. **编译进 bundle 的内联代码**：按 MIT「copies or substantial portions」的要求，随分发物提供上述 NOTICE 即可满足工程合规；不建议只依赖 bundle 内注释（minify 后不可读）。
4. **不得移除或弱化上游版权行**；不得把派生代码声明为「非派生」以规避署名。
5. **若未来发布 npm 包**：建议同时使用 npm provenance / SBOM（属 M8-D 供应链范围，不在本轮）。

## 5. B1-A 义务清单（必须落地）

| 编号 | 义务 | 触发条件 | 验收 |
| --- | --- | --- | --- |
| LIC-01 | 仓库根与 `packages/bundle` tarball 内提供 `THIRD_PARTY_NOTICES.md`（含 DSH MIT 文本与版权行） | B1-A 复制任何原生源码 | `pack:check` 成员清单含该文件；内容与 §3 矩阵一致 |
| LIC-02 | 列出所有被复制/内联的第三方包、实际版本、许可证与版权行（lexical+@lexical/*、clsx、mime、use-sync-external-store、cosmokit/schemastery；按最终闭包增删） | 同上 | NOTICE 与 `source maps` 内联集合一一对应 |
| LIC-03 | 每个派生文件目录保留 `UPSTREAM.md`：上游 tag `dsh-v0.2.2-rc.5`、commit `9c2670d3…`、源路径、文件 SHA-256、修改清单 | B1-A 复制/修改原生源码 | 审计可追溯到 tag 与本文证据 |
| LIC-04 | 记录 lexical patch 来源（`patches/lexical@0.49.0.patch`，patch hash `54c4413d…`）与是否复现 | 派生 bundle 使用 lexical | B1-B 行为等价记录 |
| LIC-05 | **不复制 DeepSeek 品牌资产**（sidebar artwork、像素鲸、官方 logo/wordmark、onboarding 品牌图）；项目名不使用完整 "DeepSeek Harness" 商标；不暗示官方背书 | 任何 UI 组装 | 视觉验收检查 + 代码审查 |
| LIC-06 | 若复制 Montserrat：随附 `Montserrat-OFL.txt`，不单独售卖字体，修改后遵守 OFL 命名条款 | 复制 ui-theme 字体 | `pack:check` 含 OFL 文本 |
| LIC-07 | 若派生 `ui-primitives`：保留 `simple-icons` `LICENSE.md`（CC0 无署名义务，但建议保留） | 派生 ui-primitives | 代码审查 |
| LIC-08 | 不把 §3.7 的 108 个非 MIT 包纳入 Fork 闭包；若最终闭包包含任何非 MIT 包，重新判定并更新本文 | PRE-02 闭包定稿 | 闭包清单复核 |
| LIC-09 | Fork 源码纳入 Coverage Scope（不得用「派生自原生」豁免）；派生代码按项目规则 100% 覆盖 | B1-A 新增派生代码 | PRE-07 Coverage 合同 + `coverage:check` |

## 6. 不确定项与 NOT VERIFIED

1. **tag 签名**：轻量 tag，无签名验证（NOT VERIFIED）。
2. **dist 字节可复现性**：未离线重建 `lib/**`（NOT VERIFIED；source map 内嵌源码提供旁证）。
3. **npm registry provenance**：未查询 registry 签名/来源证明（NOT VERIFIED）。
4. **2 个 experimental tarball 缺 LICENSE 的原因**：未建立（观察记录；不在 composer 闭包）。
5. **商标边界**：`BRAND_GUIDELINES.md` 的商标解释权在权利人；本文只记录规范文本要求，不构成法律意见。
6. **最终闭包**：本文使用 48 个 composer 候选包做 SHA-256 对账与许可证调查；**最终 R1/R2/F1/F2 闭包由 PRE-02 定稿**。任何新增包必须按本文矩阵模板补行；若新增非 MIT 包，必须重新判定。
7. **lexical patch 的等价性**：patch 针对 `dist/Lexical.prod.mjs`；B1-A 能否在不复制该 dist 的前提下保持行为等价，属 B1-B 行为等价问题（不是许可证问题）。
8. **未来 DSH 版本**：本判定只覆盖精确 `0.2.2-rc.5`；升级必须重新对账（见 PRE-07 上游同步合同）。

## 7. 证据与复现

| 证据 | 路径（相对仓库根） |
| --- | --- |
| 证据目录 | `evidence/m8-b1-preflight/pre01/2026-12-04T11-31-44+0800/` |
| 命令与退出码 | `commands.log` |
| 摘要 | `SUMMARY.md` |
| 安装树清单 | `installed-tree-inventory.json` |
| 全量对账（明细） | `source-reconciliation.json`、`source-reconciliation-manifest.json` |
| 闭包 SHA-256 | `closure-sha256.json` |
| dist 身份 | `dist-source-identity.json` |
| vendored 包对账 | `vendor-source-reconciliation.json` |
| 内联第三方 | `client-bundle-inlined-third-party.json` |
| 导入图 | `import-graph.json` |
| 第三方许可证 | `third-party-licenses.json`、`upstream-lockfile-third-party.json` |
| 安装树许可证全扫 | `installed-tree-license-scan.json` |
| lockfile integrity | `lockfile-integrity.json` |
| 证据哈希 | `evidence-sha256.txt` |

复现：按 `commands.log` 的 [03]～[12] 重新运行 `.work/m8-b1-preflight/pre01/scripts/` 下的脚本（脚本在 gitignored `.work/`，实现即证据生成过程）；全部命令只读，不修改 `packages/`、`package.json`、`pnpm-lock.yaml`、覆盖率基线或任何 tracked 文件。

## 9. MSF round 补充（2026-12-04）— Model Selector 闭包的许可影响

- 派生闭包仍只来自精确 rc.5 的 MIT 包：`ModelSelect.tsx`、`ModelSelect.module.css`、`provider-order.ts`（3 文件/1,071 行）全部属于同一 MIT 许可；`locales.ts`/`.options` 类型等**不复制**（复用原生 locale 与公开类型）。
- 不新增非 MIT 依赖、字体、品牌或图像资源；CSS 与组件源码随插件分发时保留上游版权与 MIT 文本，并按 LIC-04/LIC-05 的 NOTICE/UPSTREAM 治理登记（上游 tag `9c2670d3…`、逐文件 sha256、Patch Manifest）。
- 临时 PoC 的派生源码只存在于 gitignored `.work/` 装置，不随本仓库提交；正式落地前需按 LIC-01～09 完成 NOTICE/UPSTREAM/品牌不复制审查。无额外第三方资源限制。

## 8. 相关文档

- [ADR-0036 — Fusion Composer：选择性原生 Fork](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)
- [M8 技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition)
- [M8 Native UI Conformance（UI-C04）](../requirements/m8-native-ui-conformance.md#ui-c04--native-composer-conformance)
- [DSH 兼容性矩阵](./dsh-compatibility-matrix.md)
- [M8-B1-PRE 依赖闭包审计](./m8-b1-preflight-dependency-closure.md)（PRE-02，最终闭包权威）
