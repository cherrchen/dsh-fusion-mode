# M8-B1-PRE — Native Composer Fork 与 Mapping A 最终架构可行性调查与工程预检报告

<div align="right">

**阶段**：M8-B1-PRE（M8-B1 前置可行性调查；不是 B1-A～E 实施）
**审查基线**：`d95eeeb7cafad116b347c3b7c18b31c626252df6`（进入条件 CI `47142138718` = success）
**DSH 基线**：精确 `0.2.2-rc.5`（上游 tag `dsh-v0.2.2-rc.5`）
**日期**：2026-12-04
**状态**：**COMPLETED — 总体裁决见 §1**（B1-A～E = NOT STARTED；本报告不构成实施授权）

</div>

> 本报告是 M8-B1-PRE 的唯一综合交付入口。许可证矩阵与依赖闭包清单是两份独立权威附件。**2026-12-04 维护者最终裁决：M8-B1-PRE = COMPLETED / PASS WITH LIMITATIONS；Architecture Decision = ACCEPTED；Selected Architecture = MAPPING A（ADR-0037，DEC-A1～A7）**。本报告保留各轮调查的历史判定；Composer Fork 实施路线已被 ADR-0037 部分取代，历史决策正文与负面发现保留。所有运行证据位于 gitignored `evidence/m8-b1-preflight/`，可重建实验装置保留在 gitignored `.work/m8-b1-preflight/`，复现命令见 §14；最终架构证据见 §20。

## 1. 总体结论

### 1.1 判定总表

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| **M8-B1-PRE** | **COMPLETED / PASS WITH LIMITATIONS** | 11 项前置问题均有真实结论与证据；2026-12-04 维护者完成最终架构裁决（DEC-A1～A7 / ADR-0037）；Selected Architecture = **MAPPING A**；无源码复制、无生产实现、无基线篡改 |
| **Architecture Decision** | **ACCEPTED（Mapping A）** | Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector；GD-B = ACCEPTED；Composer Fork = SUPERSEDED；MSF-B = VERIFIED FALLBACK；Virtual Fusion Model = REJECTED |
| **Selected Architecture POC** | **VERIFIED WITH LIMITATIONS** | 真实 Host + Chromium 82 checks / 0 failures（含页面 reload 与真实 Host restart）；正式实现 NOT STARTED |
| **Source License / 再分发** | **PERMITTED WITH OBLIGATIONS** | 334/334 DSH 包 MIT；3,070/3,070 src 与 tag 逐字节一致；NOTICE/品牌/字体/非 MIT 包义务清单 LIC-01～09 |
| **Dependency Closure** | **VERIFIED WITH LIMITATIONS** | 最小闭包已枚举分类；A = 30 文件/4,961 行；B-core ≈9,081 行；公开组件复用 = NEGATIVE；端到端 Fork 构建 NOT VERIFIED |
| **Composer Takeover** | **VERIFIED WITH LIMITATIONS** | 真实 Host+Chromium：仅 Fusion Lead 接管；Standard/PTC/Minimal 真原生；Sidekick/Subagent 隔离；限制 = 重选由 owner 渲染驱动 + 双输入壳风险 |
| **Hero Initial Creation** | **VERIFIED WITH LIMITATIONS** | 空白 Session 已存在时 Hero 即解析 chain；投影更新不自动接管、下一次渲染接管；未就绪不接管；`sessionId===undefined` 分支运行不可达（源码） |
| **Native Child Slots** | **VERIFIED WITH LIMITATIONS（结构性 NEGATIVE）** | chain entry 不能渲染/重声明原生子槽；接管后原生子槽仍挂载但不可见；必须 Fork 重组 |
| **Third-party Compatibility** | **VERIFIED WITH LIMITATIONS** | 普通 Session 零污染；Fusion Lead 接管后原生键第三方扩展全部注册但零渲染 → 需维护者裁决 |
| **Pending Interactions** | **VERIFIED WITH LIMITATIONS** | Approval/Ask/Plan Review 真实可达、占位、恢复、草稿保留；升序 priority 证明确认 M7 表述不成立；Fusion Lead 原生 Approval/Sidekick PendingApproval NOT VERIFIED |
| **Native Behavioral Baseline** | **VERIFIED WITH LIMITATIONS** | 7 次真实 run 建立编辑/草稿/附件/@//发送/Steering/权限/模型/待决交互基线；主题语言等 NOT VERIFIED |
| **Native Behavioral Parity** | **NOT VERIFIED / DEFERRED** | 完整派生 Composer 未实现；差分合同为 B1-B 口径 |
| **Configuration Authority** | **VERIFIED WITH LIMITATIONS（Fork 隔离 NOT VERIFIED；NOT SINGLE AUTHORITY 保留）** | Fusion 路径不写全局默认（源码）；`/model` 与 owner RPC 残留，替换 Composer 选择器不能消除双写者 |
| **Coverage Contract** | **VERIFIED** | 派生源码归 Product；Changed-code exit 0；Bootstrap Exception 不适用；Accepted Baseline 与原样性核对通过 |
| **B1-A Readiness** | **READY WITH CONDITIONS** | Mapping A 条件见 ADR-0037 §11/§14 与 §19.2；不再要求 Composer Fork 的 ARCH-01/02 裁决 |
| **B1-A Implementation** | **NOT STARTED** | — |
| **B1-B～E / M8-B2～G** | **NOT STARTED** | — |
| **G8** | **NOT RUN** | — |
| **Project Version** | **v0.0.0** | — |

### 1.2 B1-A 条件（进入实施前必须满足）

> **历史说明（2026-12-04）**：以下八项是 **Composer Fork 路线**的 B1-A 进入条件。维护者随后选择 **Mapping A**（ADR-0037）：ARCH-01/02 不再适用，ARCH-03 原合同已被新的角色权威合同取代；Mapping A 的 B1-A 条件以 [ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) §11/§14 与 [Mapping A 报告 §15](./m8-b1-preflight-mapping-a.md) 为准。

1. **ARCH-01 子槽所有权**：维护者决定接受"原生/第三方 composer 子槽贡献在 Fusion Lead 不可见 + Fork 自有扩展点"的结构性差异，或请求上游扩展（per-session composer bar 接管 / chain fallback 作为 children）。B1-A 必须冻结 Fork 重组清单。
2. **ARCH-02 输入权威**：维护者决定接受双输入壳风险并由 B1-A 先做隔离 PoC 证明无用户可见分歧（草稿/附件/提交/焦点/paste/卸载恢复），或请求上游 unmount/suppress 语义。
3. **ARCH-03 配置权威**：维护者裁决 `/model` 命令与 owner RPC 残留（接受登记 / Fork 输入裁决拦截 / 上游扩展），并冻结 UI-C04"唯一入口 + 单一权威"验收口径。
4. **LIC-01～09** 义务随 B1-A 落地（NOTICE、UPSTREAM、品牌资产不复制、字体 OFL、非 MIT 包排除等）。
5. **BUILD**：CSS Modules 管线 + lexical/@lexical/*/clsx 构建期 devDeps（package.json 变更授权）；端到端 Fork 构建先行证明。
6. **COV**：`nonSourceContent` CSS 声明与 `*.d.ts` 谓词修复与首批 Fork 源码同批提交（需批准）。
7. **HERO**：冻结"空白 Session 即解析 chain + 投影更新不自动重选 + 下一次 owner 渲染接管"的过渡合同与重渲染触发方案。
8. **PENDING**：派生 entry 的 priority/select 必须让位原生 Pending Interaction（select 返回 null 或 priority > 1），并更正 M7 文档的 priority 表述。

### 1.3 关键数字

- 安装树：334 个 `@deepseek-ai/dsh*` 包，全部 `0.2.2-rc.5`、全部 MIT、全部随包发 `src`；**3,070/3,070** src 文件与上游 tag `9c2670d3…` 逐字节一致。
- 闭包：A = 30 文件/4,961 行；A seam 化 29/4,313；B-core ≈9,081 行；B-full ≤14,686 行；整包 19,810 行。
- 运行证据：PRE-03 主 run 93 checks/90 PASS + sidekick run 21/21；PRE-04 113 行（108 PASS/0 FAIL/5 NOT VERIFIED）；PRE-05 7 次 run 全部 VERIFIED_CLEAN；全部零真实付费 Provider 请求。
- 基线完整性：Accepted Baseline `38f2d170…`、Candidate `792d120b…`、Bootstrap Exception `ec008496…`、Scope Manifest `f13792f5…` 全程未改；七项内容指纹与正式 run `caa03602…` 一致。

## 2. 维护者需求复述与任务边界

### 2.1 需求复述（Agent 用自己的话）

维护者已经决定：不再通过原生模型选择器的 options 追加路线解决全部 Fusion 模型选择与 Composer 级控制问题，而是对 **DSH 原生 Composer 及其最小完整相关依赖闭包**做**选择性原生 Fork**，在插件内部维护一个 **Fusion Lead 专属派生 Composer**；只在派生 Composer 内针对 Fusion 功能重新组装必要组件，其余原生实现原则上不修改。Fusion Sidekick 保留既有只读 Composer；普通 Standard/PTC/Minimal 等 Session 必须继续使用**真正的原生 Composer**，不得全局替换、DOM/CSS 伪装或 Monkey Patch。

本阶段（B1-PRE）只做**可行性调查与工程预检**：固定精确 rc.5 的源码与许可证身份、核实最小依赖闭包与构建可行性、用真实 Host + Chromium 证明 Chain 条件接管与 Hero/生命周期合同、盘点子 Slot 所有权与第三方插件兼容性、建立原生 Composer 行为基线与后续差分测试合同、核实配置权威/发送/权限/生命周期合同、设计 Fork 工程结构与 Coverage 与上游维护机制，最后给出分维度裁决与 B1-A～E 实施合同。

### 2.2 任务边界（本轮实际执行）

- **允许**：只读源码/安装产物、许可证核实、静态依赖分析、独立最小实验程序、公开接口隔离 PoC、真实 Host + Chromium 验证、截图与结构化证据、本阶段文档与证据索引更新。
- **禁止且未发生**：复制原生 Composer 源码进插件仓库；提前建立正式派生 Composer；修改 `packages/*/src` 生产功能；实施正式 Fusion Model Selector；提前实施 M8-B2（Approval/Recovery/Global Plan/Statistics）重构；修改 SQLite Schema v12 / Projection Wire v2 / Handoff Contract v1；修改 DSH 依赖基线；修改用户真实环境；发送真实付费模型请求；接受/修改 Coverage 基线或 Bootstrap Exception；新增无授权 Coverage Ignore；commit / push / tag / Release / publish。

### 2.3 已核实事实与本轮结论

| 类别 | 内容 | 状态 |
| --- | --- | --- |
| 已核实 | 审查基线 HEAD、工作树 clean、进入条件 CI run `47142138718` completed/success（headSha 与基线一致） | VERIFIED |
| 已核实 | `conversation.composer` 是 rc.5 真实公开 chain Slot；现有 Fusion Sidekick `ReadOnlyComposer` 已按 Session 条件接管 | VERIFIED（M7 历史 + 本轮复核） |
| 已核实 | 原生 Composer 仅在 `sessionId === undefined` 的纯 Hero 分支不解析 chain（`fallbackOnly`）；web profile 会物化空白 Session，因此 Hero 通常已解析 chain | VERIFIED（源码 + 运行） |
| 已核实 | Chain entry 的 `renderSlot` 只能渲染本 entry 声明的 children；子 Slot 声明排他 | VERIFIED（源码 + 运行拒绝证据） |
| 本轮结论 | 原生 Composer 最小完整闭包 → **VERIFIED WITH LIMITATIONS**（A 30/4,961；B-core ≈9,081 行；端到端构建 NOT VERIFIED） | §5 |
| 本轮结论 | 许可证与派生/再分发 → **PERMITTED WITH OBLIGATIONS**（MIT + LIC-01～09） | §4 |
| 本轮结论 | 条件接管/Hero/生命周期 → **VERIFIED WITH LIMITATIONS**（Host 重启 NOT VERIFIED） | §6 |
| 本轮结论 | 子 Slot/第三方/Pending Interaction → **VERIFIED WITH LIMITATIONS**（子槽不可复用为结构性限制；需维护者裁决） | §7 |
| 本轮结论 | 原生行为基线 → **VERIFIED WITH LIMITATIONS**（主题/语言等 NOT VERIFIED；Parity 不宣称） | §8 |
| 本轮结论 | 配置权威/Send/Steering/Permission → **VERIFIED WITH LIMITATIONS**（Fork 隔离 NOT VERIFIED；SP-01 负面发现保留） | §9 |
| 本轮结论 | Fork 工程与 Coverage/上游治理 → **VERIFIED WITH LIMITATIONS / VERIFIED（合同层）** | §10 |
| 明确不宣称 | Native Behavioral Parity（完整派生 Composer 未实现） | NOT VERIFIED / DEFERRED |

## 3. 方法、环境与证据等级

### 3.1 环境

| 项 | 值 |
| --- | --- |
| 仓库/分支 | `dsh-fusion-preset` / `main`；HEAD `d95eeeb7cafad116b347c3b7c18b31c626252df6` |
| DSH | 精确 `0.2.2-rc.5`（`node_modules/@deepseek-ai/*`；上游 tag `dsh-v0.2.2-rc.5`） |
| Node / pnpm | `v24.18.0` / `11.25.0` |
| Host | 真实 DSH Web Host（`--profile web --no-open`，隔离 `DSH_HOME`） |
| 浏览器 | 真实 Chrome through `scripts/e2e/browser.mjs` Managed Browser / RunContext / Lease |
| Provider | Scripted Provider（`tests/fixtures/scripted-llm`）；真实付费请求 = 0 |
| Workspace | 临时隔离 workspace；资源清理遵循既有所有权合同 |

### 3.2 证据等级与判定口径

- 判定分为 `VERIFIED` / `VERIFIED WITH LIMITATIONS` / `NOT VERIFIED` / `BLOCKED`；不得把源码存在当公开导出，也不得把目标架构已批准当实现可行。
- 运行实验记录：DSH 版本、Git/Artifact 身份、隔离 `DSH_HOME`、场景、命令、退出码、Oracle、实际观察、截图、Provider 请求数、CleanupOutcome。
- Native Behavioral Parity 本轮不实现完整 Fork，因此保持 **NOT VERIFIED**。

## 4. 源码身份与许可证

权威附件：[m8-b1-preflight-license-matrix.md](./m8-b1-preflight-license-matrix.md)（License Matrix + 义务清单 LIC-01～09）；证据 `evidence/m8-b1-preflight/pre01/2026-12-04T11-31-44+0800/`（全量对账 JSON、dist 身份、内联第三方清单）。

### 4.1 源码身份（B1PE-01 = VERIFIED，带记录限制）

| 项 | 值 |
| --- | --- |
| 上游基线 | tag `dsh-v0.2.2-rc.5`（轻量 tag）→ commit `9c2670d3bce5275e0d1610272958121af87787bb`（2026-11-18） |
| 安装树 | 334 个 `@deepseek-ai/dsh*` 包，全部 `0.2.2-rc.5`；**全量**对账 **3,070/3,070** 个 `src` 文件与 tag 逐字节一致（0 不一致/0 额外/0 缺失）；6,974/18,024 个 tarball 文件字节一致，其余为 `lib/**` 构建产物、发布清单改写、注入 LICENSE、CUA/Web 发布附加物 |
| package.json | 12 个发布字段 334/334 与 tag 一致；差异仅依赖段按发布规则改写（`workspace:*` → 精确版本） |
| dist 身份 | 99 个客户端 bundle 的 source map 内嵌源码 1,287/1,287 一致；内联第一方构建产物 67/67、第三方 193/193 一致；0 代码不一致 |
| 结论 | **安装树不存在来自 tag 之外的源码**；无法离线证明的只有 `lib/**` 字节可复现性与 tag 签名（记录限制，不阻塞） |

### 4.2 许可证（B1PE-02 = PERMITTED WITH OBLIGATIONS）

- 334/334 包声明 **MIT**（Copyright (c) 2026 DeepSeek）；tarball 注入的 LICENSE 与上游根 MIT 逐字节一致。MIT 允许**读、公开 API 使用、复制、派生、再分发**；义务是保留版权声明与 MIT 许可文本。
- Composer 客户端 bundle 实际内联的第三方全部为 **MIT**：`lexical@0.49.0` + 8 个 `@lexical/*`（Meta，上游带 patch）、`clsx@2.1.1`（Luke Edwards）、`mime@4.1.1`（Robert Kieffer）、`use-sync-external-store@1.6.0`（Meta）、vendored `cosmokit@1.9.0`/`schemastery@3.19.0`（Shigma）。react/zod/tanstack-virtual/ui-primitives 等由宿主模块表提供，不随插件分发。
- **单列不并入 PERMITTED**：
  - **Montserrat 字体 = OFL-1.1**（`ui-theme` 随包 OFL 文本）；若复制须随附 OFL、不得单独售卖字体、遵守命名条款——推荐不复制字体（使用原生 theme token/系统字体栈）。
  - **品牌资产不得复制**：`BRAND_GUIDELINES.md` 声明 "DeepSeek Harness" 为注册商标，禁止用完整商标命名、禁止官方品牌素材造成背书误解；B1-A 不得复制 logo/wordmark/sidebar artwork/像素鲸/onboarding 品牌图。
  - 安装树 108 个非 MIT 第三方包（Apache-2.0/BSD/MPL-2.0 等）**均不在 composer 内联集合**；B1-A 不得把它们纳入 Fork 闭包（若最终闭包意外包含，必须重新判定，MPL-2.0 为文件级 copyleft）。
- **NOTICE 现状与义务**：DSH tarball **不携带** `THIRD_PARTY_NOTICES.md`；派生发布必须自行生成 NOTICE 并显式列入 `packages/bundle/package.json` 的 `files`（npm 只自动发布 `package.json`/`README*`/`LICENSE*`）。义务清单 LIC-01～09 见许可证矩阵 §5：NOTICE、第三方清单、`UPSTREAM.md`、lexical patch 记录、不复制品牌资产、字体 OFL、非 MIT 包排除、Coverage 纳入等。

**判定：许可不阻塞 B1-A，但义务必须随 B1-A 落地；若维护者要求"零义务"则只能判 NOT ESTABLISHED（MIT 必然带署名义务）。**

## 5. 依赖闭包与构建可行性

权威附件：[m8-b1-preflight-dependency-closure.md](./m8-b1-preflight-dependency-closure.md)；逐文件清单 `evidence/m8-b1-preflight/pre02/pre02-20261204T1130/closure-manifest.json`。

### 5.1 判定

| 项 | 判定 | 依据 |
| --- | --- | --- |
| 最小完整依赖闭包已枚举、可复核 | **VERIFIED（静态）** | 96 条目（86 TS/TSX 17,721 行 + 10 CSS 2,089）逐文件分类；无循环运行时依赖；闭包内 0 个 React Context |
| 公开类型入口可被外部程序依赖 | **VERIFIED** | 隔离 TS 程序 import `/client` 公开类型 + `Config` + `ModelDirectory` + `SlotMap`，`tsc --noEmit` exit 0 |
| 公开组件入口可复用（R1） | **VERIFIED NEGATIVE** | 22 组公开导出中没有 Composer/子槽控件；唯一可直接 import 的 composer 邻接组件是 `GoalBar/GoalDock` |
| 原生浏览器产物 `lib/client.js` 可当模块 import | **VERIFIED NEGATIVE** | loader closure factory；tsdown inline 实验报 `MISSING_EXPORT "Config"` |
| `./src/*` 导出可直接消费 | **VERIFIED NEGATIVE**（当前安装树） | `tsc` exit 2 / 176 诊断：lexical 等生产未安装的 devDeps + 双模块身份 |
| Fork 端到端构建（CSS Modules / lexical / bundle 外部化） | **NOT VERIFIED** | 本轮只做类型与打包策略实验；CSS 管线与构建期依赖属 B1-A 工程 |
| 子槽在派生 Composer 内可复用 | **VERIFIED NEGATIVE（结构性）** | chain entry 的 `renderSlot` 受自身 children 声明约束；同名子槽已被原生 bar 声明（already declared） |

### 5.2 规模（核心数字）

| 口径 | 文件 | 行数 |
| --- | ---: | ---: |
| **(A) 纯 InputBar 运行时闭包** | 30（26 TS/TSX + 4 CSS） | **4,961**（4,205 + 756）；`service.ts` seam 化后 29 / **4,313** |
| **(B) 保留原生 Composer 全部可见能力的最小完整闭包（视图最小复制）** | — | **≈9,081** = A 4,961 + permission 673 + attachments 1,526 + plan 152 + command popup 视图 357 + @// menu 视图 507 + TodoPanel 242 + QueueDock 663 |
| (B) + 原生 model 控件（若不复用 Fusion 自有选择器） | — | 10,152 |
| (B) + 自包含输入壳（拿不到原生 `ComposerBarInjected`/InputHub） | — | 10,894（含 model 11,965） |
| 整控件复制（非视图最小化） | — | 11,802 / 12,873 / 14,686 |
| 可推迟/可选（B2 Statistics、GoalBar、feedback） | — | 856 / 337 / 1,240 |
| 对比：整包 / `apply.ts` 运行时闭包 | 96 / 71 | 19,810 / 15,547 |

> 注：PRE-07 的 S2（自包含输入权威）= 40 文件 / 6,891 行与 PRE-02 的自包含变体（33 TS+4 CSS / 6,730）计数口径不同（S2 追加 `stop-sequence.ts`/`stop-shortcut.ts` 等）；主报告统一表述为 **≈37–40 文件 / 6.7–6.9k 行**，以 PRE-02 逐文件清单为最终权威。

**结论：B1-A 的 Fork 规模不是"复制 InputBar 604 行"，而是"编辑器 + 输入壳 + 必需子槽控件"的派生（≈9,000 行量级，含适配层与注入面重建约 103 行 + 每控件注册逻辑）。**

### 5.3 结构性约束（决定 B1-A 形态）

1. 原生 Composer = `conversation.composer.bar` single entry 的 `InputBar`；它在注册处声明 9 个 `conversation.input.*` / `composer.dock` 子槽，并由自身 `renderSlot` 渲染（`apply.ts:465-582`）。
2. `conversation.composer` chain entry 的 owner props 只有 `sessionId/session/pendingInteraction`；`renderSlot` 只能渲染本 entry 声明的 children；同名子槽已被原生 bar 声明（`already declared`）。因此**派生 Composer 无法渲染原生子槽，也不能重复声明**；要保留控件必须复制渲染器、改用自持 slot key、重建 inject。第三方对原生子槽的贡献（如 `conversation.input.model.options` 的 Agent Team 条目）在派生 Composer 内默认不可见。
3. `overlay: true` 只保证原生 fallback **保持挂载但隐藏**（草稿/DOM 状态保留），**不是复用**；原生输入壳仍在运行（dual-authority 风险，见 §6/§11）。
4. 可减少复制量：公开类型/合同（R2）、`ModelDirectory`、`PopupSelectController/CommandDirectory`、`InputTriggerService/Controller`、`GoalBar/GoalDock`（R1）；`locales.ts` 3,191 行可复用原生命名空间而不复制。

### 5.4 构建可行性

- 原生 client 产物是模块表 closure factory，不是可 import 的 ESM/CJS；外部插件 bundle 能 `require` 的只有 `PLATFORM_MODULES`（react/cordis/zod/tanstack-virtual/client-store/ui-slots/ui-primitives/ui-dockkit 共 11 项）。
- **lexical / @lexical/* 不是模块表项**，派生 Composer 若复制编辑器必须把它们作为**构建期 devDependency 内联**进 Fusion client bundle（不产生第二份 React/Cordis 身份；编辑器实例独立）。
- **CSS Modules 管线缺失**：`packages/bundle/tsdown.config.ts` 无 CSS 处理（原生构建用 lightningcss）。B1-A 必须新增最小 CSS Modules 编译（推荐复用 pnpm 树中 lightningcss，需显式 devDependency → 维护者授权）或可测试的等价变换器。
- 结论：**类型层可依赖 rc.5 公开合同；组件层不可复用；Fork 源码必须 vendor 进本仓库并补齐构建管线。** 端到端构建 = NOT VERIFIED（B1-A 首个工程任务）。

## 6. Composer Chain 接管与 Hero

分包交付：`.work/m8-b1-preflight/pre03/section.md`；最终证据 `evidence/m8-b1-preflight/pre03/<runId>/`（run.json、checks JSON、截图、host 日志、capture、装置源码副本）。真实 DSH 0.2.2-rc.5 Web Host + 真实 Chrome + Scripted Provider（零真实付费请求）+ 隔离 `DSH_HOME`；探针 bundle 仅一条 bare-name loader row + 手写 client 模块，不复制原生 Composer。

### 6.1 Chain 合同事实（源码 + 运行）

| # | 事实 | 证据 |
| --- | --- | --- |
| 1 | `conversation.composer` = chain / session / owner `{sessionId, session, pendingInteraction}` | `contract/slots.ts:290,652-659`；ledger 7 条 entry |
| 2 | `renderSlotChain(..., { fallback: composerBar, fallbackOnly: sessionId===undefined, overlay: true })` | `ConversationContent.tsx:175-179`；`data-chain-overlay-fallback` 常驻 |
| 3 | 选举：priority 升序、同 priority 按注册顺序、首个非 null 当选、全 null 回退 fallback；抛错按 decline | `ui-slots/src/index.ts:305-316,1351-1358`；`ui-renderer/.../scoped-slots.tsx:1450-1480`；运行中 priority 0 探针可压过原生 Approval(1) |
| 4 | selector 只在 **owner 渲染**时执行；chain outlet 只订阅 slot ledger version；投影变化本身不触发重选 | `scoped-slots.tsx:1321-1335`；运行观测：preset 投影变 `fusion` 后不自动接管，下一次 owner 渲染（键入/ledger 变更）才 matched |
| 5 | `overlay:true`：fallback 常驻挂载、当选时 display:none；草稿/DOM 状态跨接管保留 | `ui-slots/src/index.ts:274-287`；运行证据 |
| 6 | `fallbackOnly: sessionId===undefined` 时 chain 完全不解析 | 源码；web profile 始终物化空白 Session，运行未出现该分支（记录限制） |
| 7 | entry disposer 移除 → ledger 变更 → 原生 fallback 恢复；重新注册 → 再次当选 | 运行证据（live remove + reload） |
| 8 | chain entry 的 `renderSlot` 只能渲染自身 children；未声明抛 SlotOwnershipError、重复声明抛 already declared | `ui-slots/src/index.ts:1314-1323`；`scoped-slots.tsx:75-89`；运行拒绝证据 |
| 9 | 原生 entries：Subagent -10、CUA -1（可选）、UserQuestions 0、Fusion Sidekick 0、Approval 1 | 各包源码 + ledger |
| 10 | `pendingInteraction` 是单一 effective 值，跨域按 precedence 取大（Approval 0 / Question 1 / PlanReview 2） | `ui-session/src/client/index.ts:392-433` |

### 6.2 Fusion Lead 条件接管（B1PE-06 = VERIFIED WITH LIMITATIONS）

- 选择条件使用可证明身份：Session 列表摘要 `projectionValues.agentPreset` + binding 投影 `faceOf('agentPreset')` === `'fusion'`；**不使用 DOM 文本/CSS 推断**。
- 运行结果：Fusion Lead Session 探针当选（`[data-m8b1-probe]`），原生 fallback display=none 但仍挂载；Standard/PTC/Minimal（含真实 Standard turn 后 active）探针 decline，原生 `data-composer-card/input/dock` 结构在线；Fusion Sidekick Session 探针 decline、既有 `ReadOnlyComposer`（`data-fusion-readonly`）当选；普通 native subagent Session 探针 decline、保留原生 Composer；同 Host Standard ↔ Fusion 切换互斥正确。
- **限制**：(a) 接管时机由 owner 渲染驱动，需 Fusion 自己提供重渲染触发（B1-A 设计必须处理，不能只依赖投影变化）；(b) selector 纯度合同与现状冲突（SessionSnapshot 不含 agentPreset，必须读外部 projection store，见 6.4）。

### 6.3 Hero 初次创建与绑定（B1PE-09 = VERIFIED WITH LIMITATIONS）

- 源码：`hero = sessionId === undefined || (blank && open)`；只要存在空白 Session，`owner.sessionId` 就是该 Session，chain **会解析**；纯未绑定（sessionId undefined）分支才 fallbackOnly。
- 运行（本 web profile 会物化空白 Session）：新建 Session 后立即 hero 相位，owner.sessionId 为该空白 Session；选 Fusion preset 后投影更新本身不触发 select 重跑，**下一次 owner 渲染**（键入/ledger 变化）才接管；Projection 未 ready 时 select 以 preset-unresolved decline，不会错误接管；reload 期间同样先 decline、ready 后在下一次渲染接管。
- 纯 `sessionId===undefined` Hero 分支在本组合不可达，仅源码核实（NOT VERIFIED for runtime）。

### 6.4 身份来源与重选触发（B1-A 前置）

- `select` 文档合同要求纯函数（owner props only、无外部可变读取）；但 `SessionSnapshot` 不含 agentPreset，Fusion 身份只能读 `sessions.list` 摘要/binding projection——与文档合同冲突。B1-A 必须定义明确身份合同（哪些 owner props 可判定、projection 读取与重渲染触发、preset 变化良性/恶性竞态），并用测试锁定。

### 6.5 生命周期（B1PE-17 = VERIFIED WITH LIMITATIONS）

- reload：接管恢复、Session 身份保持；Session 来回切换正确互斥；
- 网络断连 4s 再恢复：接管保持、单一合法当选、无崩溃/重复 entry；
- 运行中 `dsh plugin remove <probe>`：探针 DOM/entry 消失、原生 Composer 立即恢复（fallback contents），reload 后保持；
- **未覆盖：Host 重启**（NOT VERIFIED）。

### 6.6 隐藏原生输入权威（架构事实，供 ARCH-02）

运行观测：接管时 fallback wrapper 与原生 Composer 全树（card/input/dock/model/permission）仍在 DOM（不可见）；隐藏状态下原生 contenteditable 无法成为用户焦点；用临时显隐 instrumentation 向同一原生编辑器派发可信输入后，原生 draft 更新并触发 InputState → owner 重渲染（select 调用 +1）——**隐藏原生输入壳仍活着，只是视觉隐藏**。卸载 entry 后原生 Composer 恢复且 draft 保留。结论：自包含派生 Composer 会与原生 composer.bar 形成两套输入壳；B1-A 必须显式处理（上游 unmount/抑制语义，或隔离 PoC 证明双壳共存无副作用），不能默认"隐藏即安全"。

## 7. 子 Slot、第三方插件兼容与 Pending Interaction

分包交付：`.work/m8-b1-preflight/pre04/section.md` 与 handoff；最终证据 `evidence/m8-b1-preflight/pre04/2026-12-04T04-13-48-731Z/`（113 行 checks：108 PASS / 0 FAIL / 5 NOT VERIFIED；CleanupOutcome VERIFIED_CLEAN；Fusion tarball `9535513c…` 与 M8-A 参考件一致；零真实付费 Provider 请求）。真实 Host + Chromium + 探针接管 + 真实审批/提问/计划评审触发。

### 7.1 子 Slot 所有权与生命周期（B1PE-10 = VERIFIED WITH LIMITATIONS）

| 观测 | 结果 |
| --- | --- |
| 原生 composer bar 注册 | 全局 single entry（`apply.ts:465-582`，`slots.inject('main')` 内），声明 9 个 `conversation.input.*` / `composer.dock` 子槽 |
| Probe 接管后 fallback | `data-chain-overlay-fallback` 仍挂载，display=none；`conversation.composer.bar` 与 attachments/overlay/permission/left/plan/right/model/activity/input.dock 锚点 count=1 / visible=0 |
| 子槽 ledger | 接管前后逐字节不变（仅 chain ledger 增加探针 entry） |
| dispose 恢复 | fallback display=contents、原生子槽重新可见、探针自声明子槽级联释放 |
| 派生 entry 声明原生子槽 | **运行时被拒绝**：`slot "conversation.input.model" is already declared (by an entry in "conversation.composer.bar")` |
| 派生 entry 渲染原生子槽 | 抛 `SlotOwnershipError`（renderSlot 仅限自身 children） |

**明确回答**：采用 Composer Chain 接管后，**没有任何原生 Composer 子 Slot 可继续由派生 Composer 合法渲染**；全部必须"复制渲染器 + 改自持 slot key + 重建 inject"，或重新实现；原生/第三方对原生子槽的贡献默认不可见。可复用部分只有公开类型/服务/目录（PRE-02 §7.2）。这是结构性限制（ARCH-01），不是实现细节。

### 7.2 第三方插件兼容（B1PE-11 = VERIFIED WITH LIMITATIONS）

- **普通 Session（硬门槛）**：Agent Team `conversation.input.model.options` 条目、原生 todo/queue/goal（input.dock）、activity/usage pills（composer.dock）、overlay 三项（slash-menu/command-popup/feedback-dialog）、permission、附件栏全部注册且**正常渲染**；Fusion 无污染。
- **Fusion Lead 接管后**：上述条目全部仍注册（ledger 不变）但零渲染；原生模型菜单不可达（composer 内可见 trigger=0、menu=0）；Fusion 自己的 `fusion-controls`（input.right）与 `fusion-status`（input.dock）同样注册但不可见。
- 结论：Chain 接管**不能自动保留**原生键第三方 Composer 扩展；维护者需裁决"接受差异 + 登记"或"要求 Fusion 自有扩展点 + 迁移说明"。未覆盖：插件卸载/重装/注册顺序变化（PRE-03 仅覆盖探针 remove）、非默认可选 bundle（voice/liveshare/forge）。

### 7.3 Pending Interaction 优先级与可达性（B1PE-12 = VERIFIED WITH LIMITATIONS）

运行证据（真实触发）：
- **原生 Approval**：`m6_approval_probe` 产生 `PendingApproval`；priority 2 探针存在时 **ApprovalPanel 当选**、草稿 `PR04-DRAFT-KEEP` 保留、决议后 composer 恢复、Session 身份不变。
- **升序证据**：同一 pending approval 下把探针改为 priority 0 → 探针当选、原生审批卡消失（pendingInteraction 仍是 PendingApproval）→ 证明 **priority 小者先选中，低优先级 entry 可吞掉原生审批**。
- **Ask User Question**：真实 `ask_user_question` → PendingQuestion(kind=question)；QuestionComposer(0) 在 priority 2 探针之前当选；回答提交后恢复。
- **Plan Review**：真实 `/plan` + `exit_plan_mode` → PendingQuestion(kind=plan-review, precedence 2)；plan-review 面板当选；批准后恢复。
- **Held Sidekick Approval**：源码确认 `approvalBridge=hold` 下只有 live Sidekick binding 进入 Host hold；Lead 保持原生路径；客户端 Lead 只收到 `FusionPendingDisplay`（precedence -1 普通对象，非 PendingApproval 实例），不会被原生审批 entry 误当自有审批。
- **未验证**：Fusion Lead 原生 Approval 与 Sidekick 原生 PendingApproval（本环境 PTC 嵌套 sandbox-exec 不可用；生产 hold 语义也阻止 Sidekick 客户端 PendingApproval）；CUA application approval 与 Fusion recovery display 未触发。

**B1-A 合同（由本工作包冻结）**：派生 Composer 的 `select` 必须在存在**原生** pendingInteraction 时返回 null（让位给原生 Approval/Question/PlanReview），或注册 priority > 1；不得依赖"原生审批 priority 1 仍优先"的既有表述。**M7 文档该表述经实测不成立**（生产因 Host hold 掩盖），需更正（本轮只在报告中记录，不重写已接受 ADR 的决策正文）。

## 8. 原生 Composer 行为基线

分包交付：`.work/m8-b1-preflight/pre05/section.md`；证据 7 次真实 run（`evidence/m8-b1-preflight/pre05/<runId>/`），全部隔离 `DSH_HOME` + 真实 Host + 真实 Chrome + Scripted Provider（provider 路由仅 mock、零真实付费请求）、CleanupOutcome 全部 VERIFIED_CLEAN；**Fusion 插件未安装**（纯原生基线）。

### 8.1 行为矩阵（B1PE-13 = VERIFIED WITH LIMITATIONS）

- 编辑：Lexical contenteditable（`data-composer-input`），多行/Shift+Enter、全选替换、撤销/重做、21 行长文本滚动、空输入 Enter 不提交、普通 Enter 恰好 1 个会话请求、IME 引擎级 composition（`Input.imeSetComposition`，不误提交）。
- 草稿：按 Session localStorage 键 `dsh.conversation.<sessionId>`（`draft:{text,references,...}`）；reload 恢复、双 Session 互不串扰、reload 不产生模型请求；首次发送后才落库为持久 Session；只有 Host 接受后才清空草稿（断网失败保留）。
- 双通道事实：编辑器 DOM 与 InputState 投影必须分别断言——@ 引用时编辑器 innerText 为 label、投影 text 为 `@notes/alpha.md` 且 references 携带 clipboardText/offset/length/appearance。
- 限制：撤销粒度依赖编辑分组；真实 OS 输入法候选窗未验证；主题/语言切换因设置导航驱动缺陷标 NOT VERIFIED。

### 8.2 附件 / 文件引用 / 命令（B1PE-14 = VERIFIED WITH LIMITATIONS）

- 文件选择（CDP `DOM.setFileInputFiles`）→ 附件 rail → 上传完成 → 空文本可发送；多附件/删除；图片粘贴（真实系统剪贴板 + 原生 paste 键序）；拖拽（CDP dispatchDragEvent 携带真实文件路径）。
- @ 引用：suggestion → chip → 投影 references；带引用发送进入真实请求与 session log。
- / 命令：补全菜单、Escape 关闭保留草稿、**两段式提交**（菜单 Enter 只插 command chip → 再 Enter 提交）、`/plan` 生效与退出。
- 限制：OS 级拖拽/截图工具差异未覆盖；命令列表仅当前组合。

### 8.3 发送 / 运行中排队 / Steering / Stop

- 运行中 Composer 保持可编辑；空输入主按钮=停止生成；有草稿=排队发送；queue dock 出现；空输入 Cmd/Ctrl+Enter = 插话发送全部排队（steerQueue），排队文本进入下一次真实模型请求；Stop 后回 idle、无新增会话请求、turn 结束。均 VERIFIED。

### 8.4 权限 / 模型 / 环境

- 权限选择器原生选项与自定义 preset 写入、完全权限 RiskConfirmation；原生 Approval 卡链路真实触发（approval/asked、decided）。VERIFIED。
- 模型菜单来自原生目录（role=menuitemradio、aria-checked）、Effort 档位、选择生效。VERIFIED。
- a11y：textbox role/aria-multiline/aria-label、菜单 role、按钮 aria-label。VERIFIED。
- Git 分支选择器：rc.5 web 组合 DOM 与已安装 client 包源码均无实现 → **不存在**（VERIFIED）。
- 主题/语言：驱动缺陷 → NOT VERIFIED。

### 8.5 待决交互

- Approval / Ask User Question / Plan Review 三类真实触发：待决期间 **Composer 被交互卡替换、不可编辑**；交互结束后恢复并**保留进入待决前的草稿**（编辑器+投影）；Approval 允许一次后工具仅执行一次。VERIFIED。

### 8.6 B1-B 差分测试合同（摘要）

- **MUST MATCH**（16 项）：Composer a11y/编辑/多行/撤销、空输入不提交/Enter 恰好 1 请求、发送清除与失败保留、草稿按 Session/reload/零请求、运行中可编辑/queue/steer/Stop、待决交互占位与草稿保留、附件 intake/发送、@ references 全字段、/ 命令两段式、权限写入语义、模型目录、键盘可达性。逐项自动化落点 = CDP DOM/a11y + localStorage draft + Session log + Provider capture。
- **ACCEPTABLE**（6 项）：结构/class/CSS 哈希、撤销分组粒度、待决卡外观（语义不变）、Fusion 控件位置、模型菜单 Fusion 追加项、附件 chip 视觉。
- **APPROVAL REQUIRED**（5 项）：额外模型入口 / `agentDefaultModel` 写入差异、Pending Interaction 优先级/可达性变化、普通 Session 被影响、附件/引用/命令语义不一致、主题语言文案不一致。
- **Native Behavioral Parity = NOT VERIFIED**（本轮无 Fork 实现；差分合同是 B1-B 口径，不是通过结论）。

## 9. 配置权威与运行时合同

分包交付：`.work/m8-b1-preflight/pre06/section.md`；源码对账证据 `evidence/m8-b1-preflight/pre06/2026-12-04T03-46-35-277Z/source-manifest.json`（37/37 文件与安装树 sha256 一致）。本轮 PRE-06 未启动 Host/浏览器（静态合同核实），运行类断言一律 NOT VERIFIED。

### 9.1 Model Routing 与配置权威

| 子问题 | 判定 | 说明 |
| --- | --- | --- |
| `agent.model.select` 是 `model/selection` 唯一写入点 | **VERIFIED** | `packages/core/agent/src/model-selection.ts:112-115` |
| 原生 selectModel 链写两处（Session 状态 + 全局默认） | **VERIFIED** | `api/session-controller/src/commands.ts:166-195`；`agentDefaultModel.saveSelection` 后台调用 |
| Fusion `/fusion route` 链完整（freeze → applyRouteToLiveAgent → 下一次合法请求生效；重启/重开用快照物化） | **VERIFIED** | `service.ts:1304-1422, 1606-1635, 3639-3866` |
| 当前 Fusion 路径**不写** `agentDefaultModel.saveSelection` | **VERIFIED（源码）**；运行 **NOT VERIFIED** | Host 源码零命中 |
| 替换 Composer 内模型选择器即可消除用户可达双写者 | **否 / VERIFIED（源码穷举）** | `/model` 客户端命令（非 subagent Session 全部可用）与 owner Remote RPC 仍可达；rc.5 无按 Session 抑制命令或提交前 hook 的公开接缝 |
| 全局默认可写入口 | **VERIFIED** | 原生座位/E2/E3 经 selectModel、原生设置页、账户登录初始化 |
| Fork 条件隔离实现 | **NOT VERIFIED**（Fork 未实现） | B1-C 必须给出：复用目录但不复用写路径、`/model` 残留裁决、隔离测试矩阵 |

**B1PE-15 = VERIFIED WITH LIMITATIONS（合同/调用链）；Fork 隔离 NOT VERIFIED。不阻塞 B1-A；阻塞 B1-C 与 UI-C04「唯一入口 + 单一配置权威」的验收闭合**——需维护者裁决 E2/E3 残留入口（接受并记录 / Fork 输入裁决拦截 / 上游扩展）。SP-01 的 **NOT SINGLE AUTHORITY** 负面发现保留，不得宣称已修复。

### 9.2 Send / Steering

- 原生链路：InputBar → `SessionInputShell.submit(mode, source)` → SubmitMachine → 命令裁决或 `IConversation.sendSession` → `session.prompt` → Host `commands.prompt`（幂等 requestId、附件回执绑定、`mode==='steer' ? agent.steer : agent.followup`）。**VERIFIED（源码）**。
- Fusion 没有独立发送路径：用户 Send 永远是原生 `session.prompt`；Fusion 的 Steering = 观察 Lead `user/message` 后撤回 generation；`/fusion stop|pause|resume` 是可信控制命令，不是消息发送。**VERIFIED（源码）**。
- 公开接缝边界：session-scope 槽组件可获得 `useInput` / `inputActions`；`inputActions.submit()` 固定 `'queue'`，无 mode/手势参数；`ComposerKeyboard`（editor/submit(mode)/paste/arbitrate/steerQueue）明确 **package-internal, never across a plugin boundary**；`ComposerBarInjected` 只在 `conversation.composer.bar` 注册内注入。
- 结论：**仅靠 `useInput + inputActions` 不能完成原生等价发送/草稿/Steering**（缺编辑器绑定、键位/IME、@// 触发接线、附件创建与手势）。派生 Composer 必须选择性 Fork InputBar/编辑器/附件闭包，或取得上游扩展接缝。**B1PE-16 的发送/Steering 部分 = VERIFIED WITH LIMITATIONS（原生合同 + 接缝边界）；Fork 等价性 NOT VERIFIED。**

### 9.3 Permission Authority

- 原生 `conversation.input.permission` 由 `ui-permission-presets` 的 `PermissionSelect` 填充：读 `permissions` 投影 + `permissionPresets.catalog`；写通过 `live.command('/permission <preset>')` → Host `/permission` 命令 → 写 `permission/preset` 事件 + 原生 `setSandboxMode`/`setApprovalPolicy`。Host 校验 preset 名，sandbox/approval 由原生执行链强制。
- Fusion SQLite 无 permission/policy/sandbox 表；Fusion 对权限的唯一写入是 `restoreApprovalPolicy`（delegation-seeded `never` → `ask`），不构成第二套存储。**没有第二套权限存储 = VERIFIED。**
- 派生 Composer 必须保持原生权限语义与 Host 校验；组件层在 Fork 中需重建（子槽声明归属限制），但**权威层不得复制**。PermissionSelector 在派生 Composer 中的具体复用方式 = **NOT VERIFIED**（B1-A/B）。

### 9.4 生命周期合同

- **VERIFIED（源码）**：所有客户端贡献在 `ctx.effect` 内注册、卸载即移除；Host 监听器随服务 fiber 卸载；投影不在事件派发栈内重入；Session 切换按 binding 缓存/释放输入壳；草稿持久化/恢复按 Session；reload 由 Host 按需恢复并用已记录 route 覆盖；FusionReadiness 以 connection generation + binding identity + per-Session epoch 作为写资格；过期异步用 generation/attempt/AbortController 取消；订阅有 disposer；命令/监听单次注册。
- **Fork 特有时序风险（源码判定，需 B1-A/B 运行验证）**：`overlay: true` 使原生 composer bar（含隐藏 Lexical 编辑器、keymap、file-intake、focus 效果）在接管后仍挂载 → 若派生 Composer 自建第二个 contenteditable，会出现两套草稿状态与潜在重复监听/paste 路由/焦点抢占；Session 切换时派生异步不随原生 shell teardown 自动取消；卸载恢复需验证焦点/草稿/累积 effect；派生 UI 的模型菜单必须挂接 readiness 门禁。
- **B1PE-16 总体 = VERIFIED WITH LIMITATIONS（原生合同与接缝边界）/ Fork 等价性 NOT VERIFIED。不阻塞 B1-A，但 B1-B/B1-D 必须按上述合同实测。**

## 10. Fork 工程、Coverage 与上游维护

分包交付：`.work/m8-b1-preflight/pre07/section.md`；证据 `evidence/m8-b1-preflight/pre07/20261204T033824Z/`。本节只冻结设计/合同，不复制源码。

### 10.1 目录结构与公共 API

- **不新增 package**：派生代码全部放 `packages/client/src/composer/`；`packages/bundle` 已把 `@dsh-fusion-preset/client` 内联进 `lib/client.js`。
- **不新增公共 API**：不从 `packages/client/src/index.ts` 再导出 composer 内部；bundle 的七个公开 entry 不变。
- **上游路径镜像**：`composer/native/` 镜像上游包 `src/` 根（`client/...` 保持相同相对路径），复制文件的相对 import 零改写；`native/` 只放 verbatim/adapted 副本，Fusion 逻辑只放 `adapters/`、`components/` 与 `FusionLeadComposer.tsx`。
- `UPSTREAM.md` 与机器清单放在 `packages/client/`（`src` 之外），避免 `packages/*/src` 下出现未声明的非源码内容而触发 scope 硬问题；`.module.css` 随上游文件保留在 `native/` 内。

```text
packages/client/
  UPSTREAM.md                 # 上游身份、派生规则、升级/安全流程
  upstream-manifest.json      # 文件级来源 + sha256 + state + reason + patch
  composer-patches/           # adapted/modified 的 unified diff（小文本）
  src/
    index.ts                  # 既有入口；只新增 1 处内部 install 调用
    composer/
      index.ts
      select.ts               # 纯函数条件选择（Lead/Sidekick/普通 Session/readiness）
      FusionLeadComposer.tsx
      native/                 # ← 上游 src 镜像（verbatim/adapted）
      adapters/               # composer-face / lead-identity / model-catalog / control-executor / locale
      components/             # ModelSelector / SendControl / StopPauseResume / ComposerLayout
      styles/fusion.css
```

### 10.2 上游来源治理（推荐方案 D：受控 vendoring + 文件级 manifest + patch）

| 方案 | 存储 | 结论 |
| --- | --- | --- |
| A 仅目录结构 + Git diff | 1× | 拒绝：无法离线证明文件身份，无法机械发现未登记改动 |
| B pristine snapshot + patch | 2× + patch | 可行但重复存储、patch 漂移成本高 |
| C 整包 vendoring | 1×（96 文件/19,810 行） | 拒绝：违反最小闭包、把无关代码纳入 Product 分母或被迫扩排除 |
| **D 受控 vendoring 最小闭包 + manifest + patch（推荐）** | **1× 闭包 + 少量 patch** | 选择：每个文件记录 `upstreamPath + upstreamSha256 + localSha256 + state(verbatim/adapted/modified) + reason + patchPath`；上游原文可从 pin 住的 tag 重建，不重复存储 |

- 离线校验（`tests/unit/composer-upstream-provenance.spec.ts`）：本地文件必须全部登记；`verbatim` 哈希必须等于 `upstreamSha256`；`adapted/modified` 必须有 reason 与可 `git apply --check` 的 patch；含负例 Oracle。CI 不访问网络。
- 升级流程：维护者提升 DSH release（allowlist/peers/dev pin 同步）→ 从新 tag 提取闭包 → 逐文件三元 diff（旧 tag/新 tag/本地）→ 安全修复优先 → 重放 patch、重生成 manifest → provenance + build + test + changed-code + E3 对照 → PR 附上游差异报告。
- 安全修复 SLA：影响 Fork 文件的上游安全修复在下一个 release（M8-F）前合并；无法合并时升级维护者裁决，不得静默保留。

### 10.3 Coverage Scope / Changed-code 合同

| 项 | 合同 |
| --- | --- |
| 统计域 | **Product**（现有 `packages/*/src/**/*.ts|tsx` include 自动覆盖，无需新增 include；**禁止**为 `native/` 新增 exclude） |
| 对象口径 | statements / branches / functions / lines 四类独立、逐文件；B1-A～E 新增/复制可执行代码逐文件 100% |
| 原样复制部分 | **默认算 Product Source**，不得以"派生自原生/native 命名/上游已有测试"豁免 |
| Changed-code | formal sealed run + `diff-coverage.mjs --base <phase-base>`；新增文件全部对象是义务；exit 0 = CLEAN 才算 PASS；exit 1 UNCOVERED / 2 INVALID·UNVERIFIED / 3 DIAGNOSTIC（永不冒充通过） |
| 基线 | Accepted Baseline 不变（`38f2d170…`）；B1-A 后 `coverage:check` 预期报 `file-added` 漂移，只能生成并审查 **candidate**，接受是维护者行为 |
| 例外 | M8-A Bootstrap Exception 不适用于 B1-PRE/B1-A～E；M8-E E-01 义务不变；Approved Ignore 维持 0 |
| 需批准的配套变更 | ① `nonSourceContent` 增加窄前缀 `packages/client/src/composer/**/*.css`；② `*.d.ts` 可执行谓词修复（推荐修 `scope.mjs` 使其与方法论 §2.1 一致，附正负例）或经批准的精确 exclude。**不得先复制源码后补合同。** |
| 新增实验工具 | 本轮装置在 gitignored `.work/` / `evidence/`，经核实不进入 wholeRepositoryAudit 或任何域；B1-A 起被 CI/门禁调用的持久化工具必须进 Engineering 域并跑新增代码覆盖 |

### 10.4 判定与限制

| 项 | Verdict | 限制/阻塞 |
| --- | --- | --- |
| B1PE-18 Fork 工程结构与上游来源治理 | **VERIFIED WITH LIMITATIONS（设计/合同层）** | L1：派生 Composer 如何合法取得输入内核（`ComposerKeyboard` 明示 package-internal、chain props 无输入面）未证明，决定 S1（30/4,961）还是 S2（40/6,891）；L2：CSS Modules 构建缺失（需 lightningcss 显式 devDependency 或可测试变换器）；L3：许可证前提与 tarball NOTICE（`package.json files` 变更需授权） |
| B1PE-19 Coverage Scope / Changed-code / 实验工具 | **VERIFIED（合同层）** | 配套 manifest/工具变更须在 B1-A 第一批提交内完成 |

**门禁环境事实**：本会话中 `pnpm <script>` 可能因 pnpm 的无 TTY 依赖校验（`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`）失败；等价调用是 `pnpm --config.verify-deps-before-run=false <script>` 或直接 `node scripts/<gate>.mjs`；**不得设置 `CI=true` 绕过**（会触发依赖清理）。

## 11. Findings

按严重级别分组。`blocksFlag` 表示是否阻止 B1-A 无条件启动。

### 11.1 架构阻塞（需维护者裁决）

| ID | 发现 | 真实证据 | 影响 | 最小解决路径 | 需维护者裁决 |
| --- | --- | --- | --- | --- | --- |
| **ARCH-01** | Composer chain entry 不能渲染原生 `conversation.composer.bar` 及其 9 个已声明子槽，也不能重复声明；原生与第三方对这些子槽的贡献（permission/attachments/commands/input-trigger/model.options/dock/pills）在派生 Composer 内默认不可见 | PRE-02 源码 + 运行时（PRE-04）；`ui-slots/src/index.ts:1095-1133`、`renderer.ts:278-286`、`apply.ts:465-477` | UI-C04「Fusion Lead 中合法原生扩展应尽可能保留」不能无条件满足；B1-A 必须复制/重建控件（B-core ≈4,120 行另计）并登记第三方贡献丢失 | (a) 维护者接受结构性差异并登记差异矩阵；(b) 请求上游扩展（per-session composer bar 接管或 chain fallback 作为 children）；(c) 重新评估架构 | **是** |
| **ARCH-02** | `overlay:true` 使原生 composer bar（InputHub/SessionInput shell、Lexical 编辑器、keymap、file-intake、focus 效果）在 chain 接管后仍挂载（display:none）；chain entry 拿不到 `ComposerBarInjected`/`ComposerKeyboard`（`draft-editor.ts:76-108` 明示 package-internal、never across a plugin boundary），`uiSession.provide` 不接受第二个输入面提供者 → 自包含派生 Composer 必然形成同一 Session 的双输入权威（草稿 localStorage 单键、draftRev/编辑器、附件、SubmitMachine 双提交、queue、paste 路由冲突面） | PRE-06 源码（含 InputHub per-Session 单例、uiSession.provide 唯一性、hidden fallback 机制）；PRE-03 运行时可见 hidden fallback 仍挂载 | B1-A 若直接自包含 Fork 输入壳，可能出现草稿/附件/焦点/重复提交等用户可见分歧；rc.5 无 suppression 公开接缝 | (a) B1-A 先做隔离 PoC，证明派生壳与原生隐藏壳可共存且无用户可见分歧（草稿同步/卸载恢复/焦点/paste/无重复提交），并接受残余风险；(b) 请求上游扩展（unmount/suppress fallback 或把输入面交给 chain entry）；(c) 架构退回 | **是** |
| **ARCH-03** | 替换 Composer 内模型选择器只能移除 E1 主入口；`/model` 客户端命令（非 subagent Session 全部可用）与 owner Remote RPC（`session.selectModel`）仍可达，且 rc.5 无 per-session 命令抑制/提交前 hook 的公开接缝；全局默认另有原生设置页与登录初始化写入 | PRE-06 源码穷举（E1～E13 矩阵） | UI-C04「唯一模型入口 + 单一配置权威」不能仅靠 Composer Fork 闭合；SP-01 的 NOT SINGLE AUTHORITY 负面发现保留 | (a) 接受并把 UI-C04 口径限定为"产品 UI 唯一入口"，登记 API/命令残留；(b) Fork 输入裁决拦截 `/model`（B1-B 验证等价性）；(c) 上游扩展 | **是** |

### 11.2 实施前置条件

| ID | 条件 | 证据 | 处理 |
| --- | --- | --- | --- |
| **PRE-LIC** | LIC-01～09 随 B1-A 落地：THIRD_PARTY_NOTICES、内联第三方清单、UPSTREAM.md、lexical patch provenance、不复制品牌资产、字体 OFL（若复制）、非 MIT 包排除、Coverage 纳入 | PRE-01 许可证矩阵 | B1-A 首批提交 |
| **PRE-BUILD** | CSS Modules 构建管线缺失；lexical/@lexical/*/clsx 需构建期 devDependency；`packages/bundle/tsdown.config.ts` 需 client face 改造；端到端 Fork 构建 NOT VERIFIED | PRE-02 §6、PRE-07 L2 | package.json 变更需维护者授权；B1-A 首个工程里程碑 |
| **PRE-COV** | coverage scope 两处配套变更：`nonSourceContent` 增加 `packages/client/src/composer/**/*.css`；`*.d.ts` 可执行谓词修复（推荐修 `scope.mjs`，附正负例） | PRE-07 | 与首批 Fork 源码同批提交，不得先复制后补 |
| **PRE-HERO** | 只有 `sessionId===undefined` 的纯未绑定分支不解析 chain；web profile 会物化空白 Session，Hero 通常已解析，Projection 未 ready 时 select decline，ready 后在下一次 owner 渲染接管（投影更新本身不触发重选） | PRE-03 运行证据 + 源码 | B1-A 需冻结过渡合同（空白 Session 时序、重渲染触发、焦点/视觉连续性） |
| **PRE-PENDING** | 原生 Approval priority=1 排在 chain 后段；Fusion Lead entry 若 priority ≤1 且 select 不排除 pendingInteraction 会先于审批当选 | PRE-03/PRE-04 运行证据 + slot 源码 | B1-A 必须 priority>1 或 select 排除 pendingInteraction，并以真实 Approval/Ask/Plan Review 验证 |

## 16. 补充调查（2026-12-04 AUTH round）— ARCH-02 / ARCH-03 专项

> 本节是主报告的增量入口；专项权威是 [m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md)。本轮不改变主报告已交付的许可证、源码身份、依赖闭包与 B1PE-01～22 结论，只把两个架构 Finding 的根因、候选与最小上游合同闭合。

### 16.1 修订后的判定（仅本轮增量）

| 维度 | 判定 |
| --- | --- |
| Authority Investigation | **COMPLETED — PASS WITH LIMITATIONS** |
| ARCH-02（输入权威） | **ROOT CAUSE ESTABLISHED；完整解 BLOCKED BY ARCHITECTURE（需上游 R4+R5）；rc.5 回退 R1+R2 = VERIFIED WITH LIMITATIONS** |
| ARCH-03（配置权威） | **ROOT CAUSE ESTABLISHED；完整解 BLOCKED BY UPSTREAM（需 CA-E）；rc.5 NOT SINGLE AUTHORITY** |
| Input Authority（用户可见） | **VERIFIED WITH LIMITATIONS（R1+R2）** |
| Native Runtime Reuse | **PARTIAL / VERIFIED WITH LIMITATIONS** |
| Native Runtime Exclusivity | **NOT AVAILABLE ON rc.5** |
| Configuration Authority | **NOT SINGLE AUTHORITY（保留并强化）** |
| Global Default Isolation | **NOT VERIFIED（Fusion 不写；原生路径仍写）** |
| Native Command Integration | **NOT SUPPORTED（/model 是 client contribution，不可按 Session 替换）** |
| Owner RPC Integration | **NOT SUPPORTED（owner 无写前授权）** |
| Recommended Architecture | **R4+R5+CA-E（首选，需上游）** / **R1+R2（rc.5-only 回退）** |
| Upstream Change Required | **YES（首选方向）**；rc.5-only 回退为 NO |
| ADR-0036 Impact | **决策不变；建议补充 ADR 冻结接管层级/运行时所有权/配置写前授权** |
| B1-A Readiness | **READY WITH CONDITIONS（条件更新：ARCH-02/03 路线裁决）** |
| B1-C Readiness | **NOT READY** |

### 16.2 本轮新增的关键事实

1. `conversation.blocks` 是 rc.5 公开的 per-Session Composer inert 接缝（官方 LIVESHARE viewer 已用）；R2 可关闭隐藏原生壳的 paste/drop/文件选择路径（本轮真实验证）。
2. 隐藏原生 bar 在 overlay 下仍是 document file paste/drop 的合法目标（本轮真实观察到 attachmentIds 增长），这是**已观察**的双输入路径，不是推断。
3. `ctx.conversation.input.for(actx)` 的运行对象是 `SessionInputShell`（公开类型只有 `SessionInput`），原型暴露 `editor` 等（facadeProbe 记录）；属 INTERNAL-BUT-REACHABLE，不采用。
4. 模型选择单一漏斗无 hook；`/model` 是 client contribution（不可按 Session 替换/移除）；owner RPC 无写前授权；`agent/request` 改 selection 抛错；`llm/stream` 只读。
5. Fusion `/fusion route` 不写全局默认（源码 0 命中；patch timeline 支持），但原生 `/model`、owner RPC、settings RPC、登录初始化仍写。
6. rc.5 没有统一 Mode-specific Runtime Composition（Host Agent Preset 与 client 插件图不连通）；ARCH-02/03 必须分别依赖上游组合层与写前 hook。
7. Fork 边界的正确取舍：R1+R2 ≈10.2–10.9k 行（可运行但代价高）；R4+R5 ≈1.5–2.5k 行（真正优雅）；不要为压 LOC 选择语义不等价的 R3。

### 16.3 本轮证据

- 专项报告：[m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md)（含 AUTH-E01～20 与上游合同 R4/R5/CA-E）。
- 运行证据：`evidence/m8-b1-preflight/authority-investigation/poc/<runId>/`（`run.json`、`checks-*`、`capture.jsonl`、`patch-timeline.json`、截图、`apparatus/`）。
- 装置：`.work/m8-b1-preflight/authority-investigation/poc/`（`run.mjs`/`drive.mjs`/probe bundle）。
- 交叉子审计（只读源码）：`.work/m8-b1-preflight/authority-investigation/subagents/{seam-hunt,ca-audit}/`（`seam-report.md`、`write-matrix.md`）。
- 全部运行：DSH 精确 `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chrome、Scripted Provider；**零真实付费 Provider 请求**；CleanupOutcome = VERIFIED_CLEAN。

### 16.4 需维护者裁决

见专项报告 §10（D1～D10）。摘要：ARCH-02 路线（上游 R4+R5 vs rc.5-only R1+R2）、ARCH-03 路线（上游 CA-E vs 限定 UI-C04 口径并登记残余）、ARCH-01 结构性差异、许可/构建/coverage 条件、是否提出上游 issue/RFC、是否补充 ADR。**本轮不自行修改 ADR-0036。**

## 17. 补充调查（2026-12-04 MSF round）— Selective Native Model Selector Fork 再评估

> 权威入口：[m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md)。本节只记录主报告层面的状态衔接，不复制其内容。

- **背景**：维护者决定不将 DSH 上游修改作为正式开发前置条件，要求重新评估范围更小的原生 Model Selector 选择性 Fork。本轮仍属 M8-B1-PRE，不进入 B1-A～E。
- **结论**：**MSF round = COMPLETED — PASS WITH LIMITATIONS**；MSF-01～13 全部有结论、MSFE-01～22 逐项判定；真实 Host+Chromium 选择性 Fork PoC = **55 checks / 0 failures**。
- **关键判定**：按 Session 接管/委托 = **NOT SUPPORTED / NOT AVAILABLE（rc.5）**；**MSF-B（全局派生 + Session 内分派）= SUPPORTED（VERIFIED WITH LIMITATIONS）**；普通 Session = **NATIVE-DERIVED（全局）**；`.label`/`.options` 第三方贡献 = **回归，需维护者接受**；原生输入运行时 = **单一/未变（ARCH-02 AVOIDED BY SCOPE REDUCTION）**；Fusion 分支 = 角色化 Model/Effort + `/fusion route`；ARCH-03 = **NOT SINGLE AUTHORITY（不变）**。
- **推荐**：MSF-B；次选 MSF-F；**NO FULLY CONFORMING SOLUTION ON RC.5**；维护者裁决 D1～D8 见新报告 §15.5。
- **证据**：`evidence/m8-b1-preflight/model-selector-fork/fork/2026-12-04T11-15-15-799Z/`；装置 `.work/m8-b1-preflight/model-selector-fork/`。
- **工程状态**：仅文档 + gitignored 实验；无生产代码/依赖/基线变更；未 commit/push/tag/release。

## 18. 补充调查（2026-12-04 MSF-14）— Virtual Fusion Model & Native Slot Composition

> 权威入口：[m8-b1-preflight-virtual-model.md](./m8-b1-preflight-virtual-model.md)。本节只记录主报告层面的状态衔接，不复制其内容。

- **背景**：维护者提出新的候选架构：注册虚拟 Fusion 模型、完整保留原生 Composer 与 Model Selector、通过原生 options 插槽配置 Lead/Sidekick，并只在 Fusion Mode 显示/允许虚拟模型。
- **结论**：**MSF-14 = COMPLETED — NEGATIVE GATE（VM-G1 FAILED）**。rc.5 没有合法的 Session-aware 模型目录过滤接缝；虚拟模型方案被 VM-G1 阻断。
- **关键判定**：Virtual Model Registration = **VERIFIED WITH LIMITATIONS**（真实 48 checks / 0 failures）；Session Catalog Filtering / Native Model Row Disable / Native /model Filtering = **NOT SUPPORTED**；Global Default Isolation = **NOT ACHIEVED**（选择 Fusion 后部署默认 patch 变为 fusion/fusion、新 Standard Session 继承 Fusion）；Strict Configuration Authority = **NOT ACHIEVED**；Original Native Selector = **RETAINED / VERIFIED**。
- **未执行项**：VM-05～09 完整角色/执行/委托实验标记 **NOT RUN — BLOCKED BY VM-G1**，不伪造 PASS。
- **推荐**：**不改变当前候选架构**；保留 **MSF-B**，次选 **MSF-F**；虚拟模型路线不推荐。维护者新增裁决 D9～D12 见专项报告 §16。
- **证据**：`evidence/m8-b1-preflight/virtual-model/2026-12-04T12-15-46-879Z/`；装置 `.work/m8-b1-preflight/virtual-model/`。
- **工程状态**：仅文档 + gitignored 实验；无生产代码/依赖/基线变更；未 commit/push/tag/release。

## 19. Mapping A 最终架构（2026-12-04 已接受）

- **背景**：维护者重新尝试 SP-01 §6.3 Mapping A，并收缩 UI 接管范围：完整保留原生 Composer/Model Selector；Lead 配置由原生 Session Model Selection 唯一承担；仅通过原生 `conversation.input.model.options` 追加 Sidekick Model/Effort/Reset；Fusion Lead `route_overrides` 降级为派生/历史证据。
- **最终裁决**：**Mapping A = ACCEPTED**（DEC-A1～A7，[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；**GD-B = ACCEPTED BY MAINTAINER**；Composer Fork = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED**；ARCH-01/02 = NOT APPLICABLE/AVOIDED BY SELECTED ARCHITECTURE；ARCH-03 原合同 = SUPERSEDED BY APPROVED ROLE AUTHORITY CONTRACT；Production Remediation = **NOT IMPLEMENTED**。
- **真实运行**：`evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/`，**82 checks / 0 failures**；隔离 `DSH_HOME`、真实 Host + Chromium、Scripted Provider；零真实付费；browser/host CleanupOutcome = VERIFIED_CLEAN。
- **关键判定**：Native Lead Authority / Sidekick Authority / Lead Derived Projection / Lead Initialization / Recovery = **POC VERIFIED WITH LIMITATIONS**；Native Global Default Isolation = **GD-A NOT SUPPORTED / GD-B ACCEPTED**；Batch Freeze = **CONTRACT CHANGE REQUIRED**；Original Native Selector/Composer = **RETAINED**；Third-party Compatibility = **FORMAL VERIFICATION PENDING**。
- **未执行项**：真实 Sidekick activation/continuation/handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项行为、冷 Session 派生缓存、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage 标记 **NOT RUN / FORMAL VERIFICATION PENDING**，不伪造 PASS。
- **证据**：`evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/`；装置 `.work/m8-b1-preflight/mapping-a/`。
- **工程状态**：本轮只完成架构决策、文档同步、证据归档核查与 M8-B1-PRE 收尾；B1-A～E = NOT STARTED。


## 20. M8-B1-PRE 最终收尾与证据归档核查（2026-12-04）

### 20.1 最终状态

- **M8-B1-PRE = COMPLETED**；Preflight Verdict = **PASS WITH LIMITATIONS**；Architecture Decision = **ACCEPTED**；Selected Architecture = **MAPPING A**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)，DEC-A1～A7）。
- **正式实现 = NOT STARTED**；B1-A～E = **NOT STARTED**；M8-B2～G = **NOT STARTED**；G8 = **NOT RUN**；Project Version = v0.0.0。
- Plan 已归档：[2026-12-04-m8-b1-preflight.md](../plans/completed/2026-12-04-m8-b1-preflight.md)。

### 20.2 权威运行复核

- run：evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/。
- run.json：**82 checks / 0 failures**；driver mapping 37 + mapping-restart 5 + mapping-after-remove 5，runner 35；browser/host CleanupOutcome = **VERIFIED_CLEAN**；零真实付费 Provider 请求。
- 三次主请求：MAPPING-A-1 / A-2 / A-3 均捕获 provider=mock、model=mock-lead、reasoningEffort=medium、sessionId=同一 Fusion Lead；另有 1 次 title 请求（purpose=session-title，model=mock-lead），不参与主链判定。
- 真实 Host restart：mapping-restart 阶段在新 Host 进程上重新打开同一 Fusion Session；原生选择保持 mock-lead；旧快照 route_overrides.lead=mock-sidekick 未被重新应用；第二次/第三次请求均使用 mock-lead。
- Fusion 初始化窗口：patch timeline 在 Standard 恢复 mock-lead 与 owner RPC 选择 mock-sidekick 之间无变化；该窗口覆盖 Fusion Session 创建与首次绑定，证明 Fusion 初始化未写原生全局默认。
- Sidekick 独立性：Sidekick Model/Effort/Reset options 行把 Sidekick 从 mock-sidekick → mock-lead → mock-sidekick、effort high、reset medium；Lead 原生选择始终 mock-lead。
- 恢复：页面 reload 与 Host restart 后原生 mock-lead 保留；旧快照 mock-sidekick 与真实请求 mock-lead 共存。
- 卸载：probe plugin 真实 dsh plugin remove 后 window.__MA__ / __AUTH__ 消失，原生 trigger 与模型行恢复，无 Sidekick 行残留。

### 20.3 原始证据归档状态

Mapping A 运行证据为 **gitignored、本机保存、未提交**；它不是仓库内长期可访问归档。当前本机保存状态：

| 对象 | 内容 |
| --- | --- |
| 主证据目录 | evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/；**188 个文件，约 4.7 MB** |
| 全部 Mapping A 运行 | evidence/m8-b1-preflight/mapping-a/ 下保留 11 个 run 目录（含早期失败/迭代 run）；失败记录未被删除 |
| 可重建装置 | .work/m8-b1-preflight/mapping-a/（patched Dist 构建脚本、diff、probe、runner/driver、phase 文件） |
| 关键 SHA-256 | run.json = 781e4865343379784b373d844ae68c268562e23167fccfbfdb5a5642a6c60f35；capture.jsonl = c07081bb530221b21684e2f990470e835c9891a071e9a7f88072f04235c1e8e0；provider-capture-analysis.json = cbe2ac0eb6d9e234c5aff62592c0e0a190829fc8c0259a516ae0352e7726f5cd；fusion-state.json / fusion-state-after-restart.json = debc4b767799838c36756ac408e050bcd8cddce2b1a48b4c260387af52629aec；patch-timeline.json = ce7ece0f2ccd78212b9fd89a994745ef6000beaf5b16a5a8c45708e3f6367df7；fusion-mapping-a.patch = eb8ba2a48814534ee80c89883a01a527d774202f859d2145ec0b727031fe47a9；patched Fusion tarball = 4ce775d40b255fb3c68bc56ae81937d75f8e2481cde7f016fbcce75be57639dd（476,542 B / 114 members）；client probe = bfd6d28b84580cb0525ad5ffd8e3aa2d3bb187628bd743a06b14f9f56f1d5cb5（17,103 B） |
| 复验入口 | node .work/m8-b1-preflight/mapping-a/run.mjs；使用精确 DSH 0.2.2-rc.5、隔离 DSH_HOME、真实 Chrome、Scripted Provider；预期 82 checks / 0 failures、零真实付费。也见 [Evidence Index §15](./m8-evidence-index.md) |
| 移交方式 | 将 evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/ 与 .work/m8-b1-preflight/mapping-a/ 整体复制到受控外部存储；复制后重算上表 SHA-256 并核对 run.json 的 checks/failures；不要把 gitignored 路径当作已提交证据 |

其余轮次（Composer Fork、AUTH、MSF、MSF-10b、MSF-14）的原始证据仍保留在各自 evidence/m8-b1-preflight/ 目录与 .work/m8-b1-preflight/ 装置中；本 ADR 的负面发现与未执行项均以这些历史记录为准。

### 20.4 保留的负面发现与未执行项

- SP-01：Configuration Authority = **NOT SINGLE AUTHORITY**（历史负面发现保留）；SP-01-B 无法合法实现。
- ADR-0036 Composer Fork：ARCH-01 子槽所有权、ARCH-02 双输入壳、ARCH-03 配置权威残留、完整解需上游 R4+R5+CA-E；Composer Fork 实施路线 = **SUPERSEDED**，但事实未被解决。
- MSF round：普通 Session NATIVE-DERIVED、.label/.options 第三方贡献回归、MSF-B = **VERIFIED FALLBACK**。
- MSF-14：VM-G1 FAILED、虚拟模型全局可见/全局默认污染、VM-05～09 NOT RUN — BLOCKED BY VM-G1、Virtual Fusion Model = **REJECTED**。
- Mapping A 未执行：真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项、冷 Session 派生缓存、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage；全部 **NOT RUN / FORMAL VERIFICATION PENDING**，不得标记为通过。
