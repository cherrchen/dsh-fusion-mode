# M8-A 整体报告 — Foundation & Capability Audit

<div align="right">

**阶段**：M8-A（内部实施阶段，非新增正式 Milestone）
**基线**：`main @ 4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`（M7 接受提交 `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f` 之后的 1 个纯文档提交）
**日期**：2026-12-03
**状态**：**M8-A = COMPLETED WITH RECORDED GAPS**；Foundation Closure 最终独立验证 = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Maintainer Acceptance = **PENDING FINAL DECISIONS**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**
**结论**：先建立可信工程基线，再进入正式实施 —— 本轮 9 个工作包中 8 个 PASS、1 个 PASS WITH RECORDED GAPS

</div>

---

> **证据身份治理补记（2026-12-03）**：本报告保留 M8-A 交付时的历史计数。其中 **79 文件 / 637 passed** 属于覆盖率运行；保存的普通运行日志为 **78 文件 / 601 passed**（差异 = `tests/engineering/coverage-tooling.spec.ts` 的 1 文件 / 36 用例）。A-03 截图口径为 **43 条编目 + 8 张未编目探索帧 = 磁盘 51 张**；45 无工件出处，保持 UNCONFIRMED。对账与 M8-A 十项证据身份维度见[证据索引 §8](./m8-evidence-index.md)。本报告不宣称 Foundation Closure（FC-01～09 + FC-Final）的最终结果；最终独立验证见[最终验证报告](./m8-a-final-independent-validation-report.md)，正式候选基线已提交，Accepted Baseline 仍待维护者。

## A. 执行摘要

### A.1 本轮做了什么

M8-A 是在不提前实施任何 M8 正式产品功能的前提下，完成能力调查、真实视觉基线、隔离 PoC、性能 Benchmark、覆盖率基础设施与实验、平台与发布工程审计，并冻结 M8-B～G 的技术设计与 G8 验收分组。

| 项 | 实际值 |
| --- | --- |
| 实际 HEAD | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`（与 `origin/main` 一致） |
| 分支 | `main` |
| 启动时工作树 | 干净（无未提交用户改动） |
| 生产源码改动 | **0**（`git status packages/` 为空） |
| Schema / Projection Wire / Handoff Schema | **未变**：v12 / v2 / v1 |
| DSH 依赖 | **未变**：全部精确 `0.2.2-rc.5` |
| 新增 development 依赖 | 仅 ```vitest/coverage-v8` 4.1.12（与已安装 vitest 精确同版本） |
| 工作树条目 | 31（9 修改 + 22 新增；全部为文档、覆盖率基础设施与采集工具） |
| Commit / Push / Tag / Release / Publish | **全部未执行** |

### A.2 M7 签收同步

维护者 2026-12-03 的正式签收已由 `4c6e9ea` 同步至权威文档（[`cmrr-verification-report.md` §10.4](./cmrr-verification-report.md#104-维护者最终签收)）。本轮**核实**而非重建第二套签收权威：

- M1–M7 Architecture = ACCEPTED；G1–G7 = ACCEPTED WITH RECORDED LIMITATIONS
- M7 Product Contract = ACCEPTED；M7 Safety Contract = ACCEPTED WITH RECORDED LIMITATIONS
- CMRR / CMRR-CC / CMRR-CC-TC = CLOSED；CC-R01/02/03 = CLOSED
- Original In-scope Findings 21/21 CLOSED；M8 Deferred Findings 4/4 PRESERVED
- Remote CI = SUCCESS（commit 签收链已核实）
- **历史记录未被删除或改写**：旧 REQUEST CHANGES / 旧 PASS / 旧 PENDING 全部保留

本轮补齐的是**M8 七阶段路线**与 **A-01～09 实施计划**，未改动 M7 接受候选身份。

### A.3 工作包状态

| 工作包 | 判定 | 核心产出 |
| --- | --- | --- |
| A-01 签收同步与 M8 立项 | **PASS** | 签收核实、七阶段 Roadmap、A-01～09 计划 |
| A-02 原生 UI 能力审计 | **PASS** | 116 个 SlotMap 键 + 13 个 Factory，与随包 `slot-catalog.ts` 交叉校验 0 diffs |
| A-03 原生视觉基线与差异分析 | **PASS WITH RECORDED GAPS** | **43 条编目截图**（另有 8 张探索帧）+ D-01～D-11 差异矩阵 |
| A-04 高风险原生 UI Spike | **PASS WITH LIMITATIONS** | SP-01：Native Capability = VERIFIED、Fusion Integration PoC = PARTIALLY VERIFIED、Final Menu Architecture = PENDING MAINTAINER APPROVAL；SP-02～05 能力核实 |
| A-05 Evidence Index 性能基线 | **PASS** | 4 档可重复基线 + 根因定位 + 两方案对比 |
| A-06 Projection 性能基线 | **PASS WITH LIMITATIONS** | 23 类全历史读取量化；缺 `EXPLAIN QUERY PLAN` |
| A-07 覆盖率基线与质量审计 | **PASS WITH RECORDED GAPS** | 双域真实基线、分母正负对照、8 项合并 Oracle、36 项工具自测、质量审计；**多层采集（E2P / Chromium）与 Mutation 实验未完成** |
| A-08 平台与发布工程审计 | **PASS** | 平台矩阵、数据生命周期、唯一 Artifact、20 条供应链缺口 |
| A-09 技术设计与 Gate 冻结 | **PASS** | M8-B～G 设计、G8-01～09、追踪矩阵、9 项待决策 |

### A.4 M8-B 就绪度

**READY FOR MAINTAINER AUTHORIZATION（M8-A 交付时判定）。** B1 的技术路径（删除自有模型按钮 → 角色菜单迁入 `conversation.input.model.options` → 子面板按原生两层结构复刻）已由真实截图证明可行；唯一待维护者拍板的是「角色子面板采用 P2+P3 组合」这一取舍（见 §H.4）。**2026-12-03 补记**：M8-A Review Checkpoint 后的 Foundation Closure 仍在进行，Changed-code Coverage 前置尚未建立，且 Final Menu Architecture = PENDING MAINTAINER APPROVAL；因此该就绪判定仅为历史记录，**M8-B 当前不具备启动条件**。

### A.5 外部验证

**External Validation Required = YES。** 已交付的是截图级与源码级证据；仍缺**Fusion Model Selector 扩展的隔离运行 PoC**（SP-01 集成维度）、Fusion 暂停/Recovery、Sidekick 历史、原生 Team Board、原生 Plugin Settings、插件设置页截图，以及 Chromium `Profiler.*` 精确覆盖率序列、E2P 子进程覆盖率接入与少量反向对照/Mutation 实验。完整可执行 Prompt 见[外部专项验证 Prompt](./m8-external-validation-prompt.md)。

### A.6 工程门禁的诚实口径

本轮**未执行** `CI=true pnpm verify:all`。实际执行并取得证据的是其组成部分：`lint`、`typecheck`、`build`、`test`、`pack:check`，外加 `compat:check`、`docs:check`、`coverage:check`、`git diff --check`。

**未执行**：`smoke`（smoke:compose）、`types:packed`、`smoke:packed`。因此本轮**不得**宣称 `verify:all` 已通过；这三项列入外部专项验证第 3 项。

测试执行结果固定为：**79 文件 / 637 passed / 2 environment-blocked / 1 skipped**；两个环境阻塞项为外层 Sandbox 拒绝读取进程创建时间（`/bin/ps` → `Operation not permitted`），非产品回归。

### A.7 待维护者决策

见 §H.5（9 项）。其中 3 项直接影响 M8-B 范围：角色子面板方案、Global Plan 的 P3 定位、统计改为「原生 pill + Fusion 聚合」而非替换。

---

## B. 原生 UI 能力矩阵

权威文档：[M8 原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md)。原始清单：`evidence/m8-a/native-ui/{inventory,slots,factories}.json`。

### B.1 能力基线

能力基线**只**取自实际安装的 DSH `0.2.2-rc.5`。rc.5 的发布包同时包含 `lib/types`（.d.ts）、`lib/*.js` 与 **原始 `src/`**，因此每条结论都能在精确源码上复核，不需要上游 `main`。

| 规模指标 | 实测 |
| --- | --- |
| `dsh-client-ui-*` 包 | **64** 个（连同 `dsh-client-*` 基础包 73 个） |
| 其中 web profile roster 的 `ui-*` 行 | **55** 行 |
| SlotMap 键 | **116** 个 |
| SlotFactory | **13** 个 |
| 完整性交叉校验 | 独立 `src` 提取结果与随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` **键/kind/scope 全部一致（0 diffs）** |

### B.2 与 Fusion 直接相关的接缝（真实源码核实）

| Slot / Factory | kind / scope | 声明包 | 结论 |
| --- | --- | --- | --- |
| `conversation.input.model` | single / session | `dsh-client-ui-conversation` | 原生模型选择器座位；**不可整槽接管** |
| `conversation.input.model.options` | **list** / session | `dsh-client-ui-model-selection` | 原生模型菜单**根面板**合法追加点；上游 Agent Team 已在用 |
| `conversation.input.model.label` | single(inline) / session | `dsh-client-ui-model-selection` | 非交互标签徽章 |
| `conversation.input.permission` | single / session | `dsh-client-ui-conversation` | 原生权限选择器（语义不可变） |
| `conversation.composer.dock` | list / session | `dsh-client-ui-conversation` | 原生 `ActivityPill` / `UsagePill` 的 id 条目，源码注释支持按 id 替换/新增单个 pill |
| `conversation.input.dock` | list / session | `dsh-client-ui-conversation` | **原生 `TodoPanel`** 就在此，id 为 `todo` |
| `conversation.approval.card` | **SlotFactory** / session | `dsh-client-ui-approval` | 语义为"caller owns authorization and persistence" |
| `conversation.chat.node` | **keyed**（封闭 `ChatNodeKind`）/ session | `dsh-client-ui-chat` | 新增节点类型需声明合并 |
| `conversation.chat.turnTail` | list / session | `dsh-client-ui-chat` | 类型安全的加法式入口 |
| `sidebar.right.pane.tab` | keyed / session | `dsh-client-ui-sidebar-right` | Fusion 侧栏工作台的现有入口 |
| `plugins.bundle.config` | keyed / root | `dsh-client-ui-plugin-manager` | 部署默认配置的唯一产品入口 |

### B.3 真实运行时证据（本轮的硬结论）

| 结论 | 证据 |
| --- | --- |
| Fusion 会话内的**原生**模型菜单只有 `模型 / 推理等级 / 启用智能体团队协作`，**没有任何 Fusion 角色项** | `fusion/fusion-04-native-model-menu.png` |
| Fusion 的 `主导 / 协作 / 推理强度 / 重置` 菜单**已存在**，但挂在**自有**入口 | `fusion/fusion-05-fusion-model-menu.png` |
| `conversation.input.model.options` 在真实运行中**确实被第三方条目占用**（Agent Team 开关） | `native/nui-03a-model-menu-root.png`、`fusion/fusion-04` |
| 整槽遮蔽会连带失去 `.label` / `.options` 子槽渲染权 | `dsh-client-ui-slots/src/index.ts`（声明排他 + 仅声明者可渲染） |
| 被遮蔽 entry 留在 ledger，dispose 后原生恢复 | `SlotCore.entriesOfSlot` 实现 |

**这三条合起来说明：所需能力已经实现，只是位置错误。** 这正是 M8-B1 的立论基础。

### B.4 复用优先级

| 优先级 | 适用接缝 |
| --- | --- |
| **P1 Native Reuse** | `dsh-client-ui-primitives`（IconButton / Tooltip / Tag / StateDot / Toast / Menu）、主题 token、locale 体系、原生右栏 tab 机制、原生权限选择器 |
| **P2 Native Extension** | `conversation.input.model.options`、`conversation.approval.card` Factory、`conversation.composer.dock` 的 pill id、`conversation.chat.turnTail`、`sidebar.right.pane.tab`、`plugins.bundle.config` |
| **P3 Native Visual Replication** | 角色模型子面板（`ModelSelect` 未导出）、Global Plan 折叠条（`TodoPanel` 未导出）、Handoff 卡片（上游无 File Change Summary） |
| **P4 Custom UI** | 仅限无法满足合同处；本轮未新增 P4 |

### B.5 真实能力限制（不可回避）

1. `ModelSelect` 组件**未从包入口导出**，只有 `ModelDirectory` / `ModelDirectoryResolver` 公开。
2. rc.5 **不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配）。
3. `conversation.chat.node` 的 key 是**封闭** `ChatNodeKind` 联合；Fusion 当前以 `as never` 注册（`handoffs.tsx:174-178`），属必须在 M8-B3 消除的类型逃逸。
4. `ContextMeter`（contextPressure）与每 Turn 用量是硬编码，不可 slot 扩展。
5. 原生 Ask User Question **没有扩展槽**，只是一个 chain 条目。

---

## C. 原生视觉基线（A-03）

权威文档：[M8 原生视觉基线与视觉差异矩阵](./m8-native-ui-visual-baseline.md)。索引：`evidence/m8-a/native-ui/manifest.json`（43 条，0 缺失）。

### C.1 采集方式（真实，无模拟）

| 项 | 值 |
| --- | --- |
| 宿主 | 真实 DSH Web Host（`dsh --profile web --no-open`），隔离 `$DSH_HOME` |
| 浏览器 | 真实 Chrome 158.0.8127.91，headless，**CDP 驱动**，父 Runner 持有的隔离 Profile |
| Provider | 脚本化 Provider fixture，**零真实付费请求** |
| 采集脚本 | `scripts/e2e/a03-visual-baseline.mjs`（运行器）、`scripts/e2e/drive-a03.mjs`（驱动） |
| Viewport | 1440×1000；窄视口 900×900 |
| Theme / Locale | light / dark；zh-CN / en-US（CDP locale override） |
| 清理 | 全部运行 **VERIFIED_CLEAN**（进程、端口、Profile、Lease 全部释放） |

### C.2 覆盖矩阵

| 类别 | 状态 |
| --- | --- |
| NUI-01 Composer（空闲/输入/执行中） | **完整**（含 dark 与 en-US） |
| NUI-02 原生权限选择器 | **完整** |
| NUI-03 原生模型选择器 + Effort（根/目录/推理强度） | **完整** |
| NUI-04 原生 Approval | **完整** |
| NUI-05 原生 Ask User Question | **完整** |
| NUI-06 原生 TodoPanel / TodoDock | **完整**（执行中 + 完成后） |
| NUI-07 原生 StatsPills | **完整** |
| NUI-08 Agent Team / Subagent | **部分**（模型菜单内的 Team 开关已捕获；Team Board 未跑） |
| NUI-09 File Change Summary / Action Card | **部分**（上游无该卡片；原生工具节点已捕获） |
| NUI-10 Plugin Settings | **未捕获** |
| Fusion 对照（Lead / Sidekick / 审批 / Handoff / Files 共存 / 连接中断与重连 / 刷新） | **已捕获**（含 13 张真实 packed E3 截图，**71/71 checks**） |
| Fusion 暂停 / Recovery / Sidekick 历史 | **未捕获** |

### C.3 视觉差异矩阵（D-01～D-11 摘要）

| ID | 差异 | 分类 | M8-B 动作 |
| --- | --- | --- | --- |
| D-01 | 工具行同时有 `模型` 与原生选择器 | Duplicate Information + Incorrect Placement + Native Component Not Reused | 删除自有按钮 |
| D-02 | 角色菜单在自有入口而非原生入口 | Incorrect Placement + Incorrect Native Semantics | 迁入 `model.options` |
| D-03 | 权限选择器显示 `Fusion Probe` | Fusion-specific Requirement（语义澄清） | 保持语义不变 |
| D-04 | 状态条多行且重复（`主导智能体: 执行中` 出现两次） | Duplicate Information + Visual Hierarchy Mismatch | 收敛为单行 |
| D-05 | 统计双入口（Fusion 文本统计 + 原生 pill） | Duplicate Information | 改用 pill 机制 |
| D-06 | Held Approval 暴露 `Tool:` / 原始 `Arguments: {...}` | Visual Hierarchy Mismatch + Unavoidable Upstream Limitation | 用原生卡片 Factory |
| D-07 | Sidekick 委派 Brief 以整段文本渲染 | Visual Hierarchy Mismatch + Fusion-specific | 结构化折叠 |
| D-08 | Handoff 卡片视觉自定义 | Visual Hierarchy Mismatch + Unavoidable Upstream Limitation | 按通用 Action Card 复刻 |
| D-09 | 暂停/停止使用 `❙❙` / `■` 文字符号 | Spacing / Typography / Icon Mismatch | 改用原生 IconButton |
| D-10 | Global Plan 为简单折叠条 | Native Component Not Reused | 依原生 `TodoPanel` 复刻 |
| D-11 | Sidekick 工作台缺头部/历史/只读 composer 一致性 | Fusion-specific Requirement | 对齐原生 subagent 面板 |

---

## D. Spike 结果

### D.1 SP-01 — Native Model Selector Replacement（强制）

**四维度判定（2026-12-03 更正；M8-A 交付时的表述为三维度，缺少 Configuration Authority）：Native Capability = VERIFIED；Fusion Integration PoC = PARTIALLY VERIFIED；Configuration Authority = NOT YET VERIFIED；Final Menu Architecture = PENDING MAINTAINER APPROVAL。** 详细依据见[能力矩阵 §4.1](./m8-native-ui-capability-matrix.md#41-sp-01--native-model-selector-replacement强制)。

| 项 | 结果 |
| --- | --- |
| 原生入口 `conversation.input.model.options` | 真实存在、公开类型、**真实运行中被 Agent Team 占用** |
| 条目 props | `{ locked, dismiss, reportFailure }`；`dismiss()` 关闭原生菜单并回焦触发按钮 |
| 模型目录 | `ModelDirectory` 公开可复用（与 `/model` 弹窗同一 store） |
| `ModelSelect` 组件 | **未导出** → 子面板必须 P3 复刻 |
| 整槽接管（SP-01-B） | 技术可行但**产品不可接受**：全局负 priority 遮蔽 + 丢失子槽 + 破坏其他插件 |
| 保留独立按钮（SP-01-D） | **明确拒绝**（维护者决定） |

**推荐生产方案（M8-B1）= SP-01-A + SP-01-C：**

```text
Native Model Selector（唯一入口）
├── 模型        → 原生 model pane（当前 Session = Lead）
├── 推理等级     → 原生 effort pane
├── [Fusion] 主导模型…    ← conversation.input.model.options 追加
├── [Fusion] 协作模型…    ← conversation.input.model.options 追加
└── [Fusion] 重置会话配置
```

约束：角色条目只在 Fusion Session 渲染；目录复用 `ModelDirectory`；选择经既有 Host 路由命令生效；部署默认仍在 `plugins.bundle.config`。

**单入口 Oracle 七项**（M8-B1 必须逐项证明）：唯一入口、无自有按钮、权限选择器语义不变、普通 Session 零污染、disposer 恢复、无 Provider 请求、无第二套模型权威。

### D.2 其余 Spike

| Spike | 判定 | 关键结论 |
| --- | --- | --- |
| SP-02 Approval / Recovery | **VERIFIED** | `conversation.approval.card` 是 SlotFactory，语义为"调用方拥有授权与持久化"，与 Fusion 的权威切分天然吻合 |
| SP-03 Plan / Statistics | **VERIFIED** | rc.5 **有**原生 `TodoPanel`（`conversation.input.dock` 的 `id: todo`）；原生统计 pill 可按 id 替换/新增；无独立 Stats Slot |
| SP-04 Sidekick Workbench | **VERIFIED WITH LIMITATIONS** | 右栏 tab 与 chat renderer 均有合法接缝；内部委派折叠需真实事件身份 |
| SP-05 Handoff / 运行控制 | **VERIFIED WITH LIMITATIONS** | Action Card 接缝存在；**上游无 File Change Summary**，只能按通用卡片复刻 |

---

## E. 性能基线

权威文档：[M8 性能基线](./m8-performance-baseline.md)。复现：`pnpm bench:m8`。环境：macOS Darwin arm64、Node v24.18.0、vitest 4.1.12、未强制 GC。

### E.1 M8-DEBT-01 Evidence Index

实现事实（`packages/host/src/evidence.ts:92`）：单个扁平 `Map`，**无容量/生命周期边界**、无 per-Session 回收；读取 `records(sessionId)` 先复制全部 values 再过滤，复杂度 **O(全局条目数)**。

| 调用数 | 保留条目 | 摄取总耗时 | p99/事件对 | 单会话读取 | Heap | RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 300 | 0.48 ms | 7.4 µs | 0.028 ms | 9.2 MB | 70.2 MB |
| 3,000 | 3,000 | 1.99 ms | 1.4 µs | 0.231 ms | 13.7 MB | 71.7 MB |
| 15,000 | 15,000 | 18.39 ms | 2.1 µs | 0.435 ms | 19.9 MB | 82.1 MB |
| 30,000 | 30,000 | 42.86 ms | 2.5 µs | **3.259 ms** | 35.6 MB | 111.6 MB |

补充序列（15,000 次调用分散在 25 个 Session）：单会话读取 **1.169 ms** —— 证明读取成本由**全局条目总数**决定，而非被查询会话的长度。

**根因**：无界容量 + 扁平跨域 Map + O(全局) 读取。**诚信口径**：这是"无界容量"而非典型引用泄漏；结论基于对象数量与持有关系，不基于 RSS 曲线。30,000 条 ≈ 26.4 MB heap 增量（≈0.9 KB/条）。

**M8-C 方案候选**：(A) 作用域生命周期 + 已完成因果关联安全回收（推荐主方案）；(B) 有界非权威辅助索引 + Durable Facts 重建（兜底）。**禁止**用 TTL 删除仍有业务意义的未决记录。

### E.2 M8-DEBT-02 Projection

调用链：`publishProjection → buildProjection → coordinator.snapshot()` → **23 类全历史 `store.list*`**。其中 **`listBatches` ×4、`listPlans` ×3** 为重复查询。

| audit 行数 | 读取次数/snapshot | 物化行数 | p50 | p95 | p99 | 序列化 payload |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 22.7 | 0 | 0.342 ms | 1.467 ms | 5.493 ms | 823 B |
| 100 | 22.7 | 103 | 0.491 ms | 1.638 ms | 1.717 ms | 24,606 B |
| 1,000 | 22.7 | 1,033 | 1.457 ms | 3.619 ms | 3.724 ms | 240,608 B |
| 5,000 | 22.7 | 5,167 | **5.748 ms** | 7.270 ms | 7.752 ms | **1,208,608 B** |

**根因**：每次投影重建整域快照 + 全历史读取 + 重复查询 + 无缓存。**已知缺口**：本轮未取得 `EXPLAIN QUERY PLAN`（列入 M8-C 第一项）。

**M8-C 优化顺序（强制按序）**：消除重复触发 → 窄读取 → 合理索引 → 活动/冷历史分离 → 语义去重 → 有失效条件的 Host Cache → 必要时增量 Read Model。

### E.3 建议阈值（待维护者确认，非承诺）

Evidence Index 按 Lead Session 分桶、读取 O(该会话)；Projection 读取次数 ≤ 22.7 且无重复、物化行数与活动事实相关；高频更新 p95 不劣于当前 7.27 ms（M8-C 后应显著改善）。**不得**承诺无测量依据的固定改进幅度。

---

## F. 覆盖率基线与质量审计

方法与范围权威：[覆盖率范围与统计方法](./m8-coverage-scope-and-methodology.md)；数值权威：[覆盖率基线](./m8-coverage-baseline.md)；机器可读：`scripts/coverage/baseline.json`。

### F.1 基线总览

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Contracts / Host / Client / Bundle（逐文件见 `coverage/domain-summary.json`） | — | — | — | — |
| **Product Total（92 文件）** | 6,993 / 9,170 = **76.26%** | 5,265 / 7,660 = **68.73%** | 1,308 / 1,702 = **76.85%** | 6,264 / 7,643 = **81.96%** |
| **Engineering（42 文件）** | 1,656 / 5,221 = **31.72%** | 1,282 / 3,676 = **34.87%** | 246 / 767 = **32.07%** | 1,470 / 4,495 = **32.70%** |

- 采集：```vitest/coverage-v8` 4.1.12（v8），sourcemap 开启，**未加载文件计入分母**。
- 测试执行：**79 文件 / 637 passed / 2 环境阻塞 / 1 skipped**。
- 两个失败项均为外层 Sandbox 禁止读取进程创建时间（`/bin/ps` → `Operation not permitted`），**非产品回归**。
- 正向控制：未加载生产文件以 **0%** 出现在分母（已验证）。
- 精确计数相等是唯一完成判据，**不接受四舍五入到 100%**。

### F.2 逐文件缺口（关键部分）

**10 个生产文件从未被任何测试导入（0%）：**

```text
packages/client/src/{build-info.ts, components.tsx, control.tsx, handoffs.tsx,
                     index.ts, settings.tsx, workbench.tsx}
packages/host/src/{index.ts, collab-tools-row.ts, role-row.ts}
```

**未覆盖分支最多的文件：**

| 未覆盖分支 | 文件 |
| ---: | --- |
| 724 | `packages/host/src/coordinator.ts`（6,301 行） |
| 516 | `packages/host/src/service.ts`（5,247 行） |
| 202 | `packages/client/src/control.tsx` |
| 80 | `packages/client/src/handoffs.tsx` |
| 79 | `packages/client/src/settings.tsx` |
| 74 | `packages/client/src/components.tsx` |

`coordinator.ts` 与 `service.ts` 合计占 Product 未覆盖分支的 **52%**，是 M8-E 的主要工作量与最高风险区。

Engineering 42 个文件中 34 个为 0%：构建、打包、发布、兼容与升级脚本只在独立进程执行，**子进程覆盖率尚未接入**。

### F.3 多层采集可行性

| 层 | 可用于最终统计 | 状态 |
| --- | --- | --- |
| E1 Unit / SQLite / DOM（vitest） | **是** | 已接入，基线来源 |
| E2 Native Testkit | **是** | 与 E1 同一份报告 |
| E2P 独立 Node 进程（`NODE_V8_COVERAGE`） | 待接入 | 机制可用，需 raw→istanbul 转换 + 合并 |
| E3 真实 Chromium（`Profiler.startPreciseCoverage`） | 待接入 | **Chrome 158 启动 + DevTools HTTP + CDP WebSocket 命令往返已成功**；`Profiler.*` 序列未完成 |
| Packed Artifact Source Map | 未验证 | 若不能可靠回映则不并入统计 |

**合并合同**（`scripts/coverage/merge.mjs`）：强制 `sourceFingerprint` / `scopeManifestFingerprint` / `provider` / `providerVersion` / `transformation` 全一致；跨平台合并默认拒绝；只合并命中计数、绝不平均百分比；`statementMap/branchMap/fnMap` 任一不一致即拒绝。**8 项 Oracle 全部通过**（互补分支合并、重复导入幂等、旧源码拒绝、未加载入分母、路径归一、映射不一致拒绝、缺报告不得 PASS、跨平台默认拒绝）。

### F.4 测试质量

权威：[M8 测试质量审计](./m8-test-quality-audit.md)（78 文件 / 602 声明用例）。

最高风险 6 项：

1. **Client 审批/控制层无测试 Oracle**：`control.tsx`（464 行）只作为 `vi.mock` 目标；Approve 门禁、Recovery 观察版本门禁只有 E3 证据。
2. **7 个执行准入拒绝中 4 个无断言**（turn-withdrawn / domain-frozen / execution-teardown / `NO_DECISION`）。
3. **Continuation 读取路径完全未测**（`queryContinuation`，含 scope-tag 授权与预算）。
4. **v7 审批 occurrence 迁移无数据 Oracle**（`applyV7` 从未对 pre-v7 表运行）。
5. **effect-executor 四个原子性分支无断言**。
6. **稳定错误码被当作消息文本断言**（91 处 `toThrow` vs 2 个 code 断言辅助）。

**Mutation Testing 可行性**：当前**不可直接运行**（Stryker 未安装、vitest 4.1.12 无 per-test coverage analysis、基线存在环境耦合失败等 8 项障碍）。已列出 19 个候选 mutant，其中 **4 个预测在 100% 覆盖率下仍存活**——证明覆盖率闭合必须与质量整改同步。

### F.5 运行成本

| 指标 | 普通 `pnpm test` | `pnpm test:coverage` | 变化 |
| --- | ---: | ---: | ---: |
| Wall Time | 28.67 s | 30.39 s | +6.0% |
| User CPU | 70.71 s | 77.60 s | +9.7% |
| Peak RSS | 246.8 MB | 600.7 MB | +143% |
| 报告体积 | — | 18 MB（`coverage-final.json` 3.76 MB、`lcov.info` 432 KB） | — |
| 测试结果 | 78 / 601 / 2 / 1（普通运行） | 79 / 637 / 2 / 1（覆盖率运行） | 不是同一测试集合；差异 = 覆盖率工具自测 +1 文件 / +36 用例（见文首证据身份补记） |

结论：一次覆盖率运行可同时承担普通测试门禁，但不得为省时间取消必要测试。

### F.6 后续闭合计划（M8-E）

| 工作包 | 范围 | 当前缺口 |
| --- | --- | --- |
| E-01 | 更新基线与缺口清单、建立 diff 覆盖率 | 无 diff 覆盖率 |
| E-02 | Contracts、领域状态机、SQLite | 24–60% 的文件、迁移与恢复分支 |
| E-03 | Host、原生集成、安全与异常 | 724 + 516 未覆盖分支 |
| E-04 | Client、UI、连接与统计 | 10 个 0% 文件、`control.tsx` 202 分支 |
| E-05 | Engineering Scripts 与平台分支 | 34 个 0% 脚本、子进程覆盖率、平台分支 |
| E-06 | 质量审计、Mutation Testing、100% 门禁 | 完成治理并切换强制门禁 |

**当前 `pnpm coverage:check` = PASS**（范围完整 + 无未测量文件 + 无未批准 Ignore + 基线不退化）。100% 硬阈值在 M8-E 切换。

---

## G. 平台与发布工程审计

权威：[平台与发布工程审计](./m8-platform-release-audit.md)。原始：`evidence/m8-a/platform-release/audit.json`（28 项发现）。

### G.1 平台矩阵

| 环境 | 证据 | 判定 |
| --- | --- | --- |
| macOS arm64 Native Host | packed E3 607/607、非嵌套 Seatbelt 46/46、生命周期 159/159+1、`verify:all` exit 0（**均为 M7 历史证据**，非本轮执行） | **Supported — Verified** |
| Linux Native Host | CI 跑 compat/lint/typecheck/build/unit/pack smokes（含真实 SQLite 迁移与锁） | **Candidate Support — Not Yet Verified**（无 Linux Host/浏览器/Sandbox/审批/跨进程锁运行） |
| Windows Native Host | CI 通道停用；插件含 POSIX 依赖行为（pid 锁、硬链接、0700/0600） | **Not Verified**（零证据） |
| WSL / SSH Remote | 无运行器、范围未定 | **Not Verified** |
| Web Client | 仅 Chrome 158 / macOS arm64；浏览器 E3 不在 CI | **Supported with Recorded Limitations** |

### G.2 数据生命周期

SQLite **schema v12**，30 张表（29 插件 + `schema_migrations`）；仅向前、加法式迁移，每步事务回滚，**无降级、无迁移前备份**；单写者锁为 JSON pid 锁 + takeover marker + witness hardlink；崩溃恢复从不重放（`intended`→failed、`sent`→uncertain、pending approval→uncertain、prepared handoff→rejected）；归档准入按已接受合同工作。

**保留策略：无。** 没有部署级 TTL、prune、VACUUM 或配额（OQ-010 / NFR-08 未决，M8-DEBT-01/02 开放）。脱敏部分：审批操作事实有界且脱敏，但持久化 tool evidence 为原始内容（64 KiB 上限），数据库未加密，无通用日志脱敏层。卸载只移除插件目录与 profile 条目，**数据库与全部 durable 行保留**，无文档化清理路径。

### G.3 唯一发布 Artifact（M8-DEBT-03）

| 事实 | 证据 |
| --- | --- |
| 一次发布运行打包 **7 次**（verify 3 次、publish 4 次） | `release.yml:53-79`、`check-pack.mjs:196`、`check-packed-types.mjs:229` |
| 只有 dist 包产物进入 GitHub Release，**另一个包被发布到 npm** | `release.yml` |
| **任何地方都不记录 SHA-256** | 同上 |
| 绑定关系只强制 tag↔version；tag 未签名 | `release.yml:37-44`、`bump-version.mjs:117` |

即"已验证 Tarball ≠ 已发布 Tarball ≠ GitHub Asset"只靠观察到的确定性来防止。

### G.4 部分发布恢复

顺序为 npm → GitHub Release；**无幂等预检、无 workflow_dispatch、无 concurrency、无发布超时、无环境保护**。因此"已发布到 npm、但没有 GitHub Release"**无法通过重跑恢复**；无 registry 读回、无 asset digest 校验，网络回执不确定与失败**不可区分**。npm 与 GitHub Release **不构成原子事务**。

### G.5 供应链

**18 个 `uses:`，17 个第三方，0 个 SHA 固定**（全部可变 major tag，其中 3 个位于 OIDC 发布 job）。权限整体最小（默认 `contents: read`，仅发布 job 有 write + `id-token: write`）。无 SBOM、无 License/NOTICE 清单（bundle 缺 `license` 字段）、无漏洞审计通道、无 dependabot/CodeQL。升级通道是发布门禁的严格子集且明确声明不构成提升依据。

编号缺口 **SC-01～SC-20**（HIGH：SC-01 发布 Tarball 未经门禁验证、SC-02 发布不幂等、SC-03 无读回校验、SC-04 发布范围 vs 平台证据不匹配）。

---

## H. M8 技术设计（冻结）

权威：[M8 技术设计](./../architecture/m8-technical-design.md)。

### H.1 七阶段路线

| 阶段 | 范围 | 状态 |
| --- | --- | --- |
| M8-A | Foundation & Capability Audit | **本轮完成** |
| M8-B | Native UI Conformance（B1 Composer/模型、B2 Approval/Recovery/Plan/Stats、B3 Sidekick/Handoff/视觉） | NOT STARTED |
| M8-C | Runtime & Resource Optimization（DEBT-01/02） | NOT STARTED |
| M8-D | Cross-platform Security & Compatibility | NOT STARTED |
| M8-E | Test Coverage & Quality Engineering | NOT STARTED |
| M8-F | Release Engineering & Supply Chain（DEBT-03/04） | NOT STARTED |
| M8-G | Integrated Acceptance & G8 | NOT STARTED |

串行主线 B → C → D → E → F → G；覆盖率治理贯穿全程；每个阶段独立可审查提交，不得混合两个阶段的正式产品改动。

### H.2 M8-B 三批

- **B1 Composer & 模型选择**：删除自有「模型」按钮；角色菜单迁入 `conversation.input.model.options`；子面板按原生两层结构复刻；保留原生权限选择器与 `[Pause/Resume][Global Stop][Native Send]` 位置。
- **B2 Approval / Recovery / Plan / Statistics**：用 `conversation.approval.card` Factory 渲染 held approval；依原生 `TodoPanel` 复刻只读折叠 Plan；经 `composer.dock` pill 承载统计聚合。
- **B3 Sidekick / Handoff / 视觉集成**：对齐原生 subagent 面板；用类型安全入口替换 `as never` 的 chat node；原生 IconButton/Icon/Tooltip 替代 Unicode 符号；深浅主题、中英文、响应式。

### H.3 G8 内部分组

| Gate | 验收范围 |
| --- | --- |
| G8-01 | 功能完整性（AC-01～24） |
| G8-02 | 安全与执行权威（S-01～10） |
| G8-03 | Native UI Conformance（UI-01～31 + UI-C01～07 + **维护者视觉签收**） |
| G8-04 | 性能与资源稳定性 |
| G8-05 | 平台与执行环境兼容性 |
| G8-06 | 持久化、迁移与生命周期 |
| G8-07 | **100% Coverage & Test Quality**（四项精确计数 + Engineering） |
| G8-08 | 发布包与供应链 |
| G8-09 | 最终证据、CI 与文档一致性 |

追踪矩阵覆盖 AC / S / UI / UI-C / M8-DEBT / Coverage 六套编号，每条记录 Evidence Level、Runtime Environment、Fresh/Historical、M9-only 标记。

### H.4 需要维护者拍板的 3 项核心取舍

1. **B1 角色子面板采用 P2+P3 组合**（原生 `options` 接缝 + 原生视觉复刻）。理由：`ModelSelect` 未导出，整槽接管会破坏其他插件。Final Menu Architecture 仍为 **PENDING MAINTAINER APPROVAL**，Configuration Authority 需先用 FC-06 的隔离 PoC 排除重复配置权威。
2. **Global Plan 依原生 `TodoPanel` 做 P3 复刻**（与原生 `id: todo` 条目并列），因为 `TodoPanel` 未导出且无内容替换接口。
3. **Fusion 统计改为「原生 pill + 聚合入口」而非替换原生语义**，因为无独立 Stats Slot 且 `ContextMeter` 硬编码。

### H.5 维护者待决策清单（9 项）

见[技术设计 §H](./../architecture/m8-technical-design.md#h-维护者待决策清单m8-a-产出)：角色子面板方案、Plan 的 P3 定位、统计信息架构、Python 工程脚本覆盖率合同、是否先补 `EXPLAIN QUERY PLAN`、跨平台支持范围、数据保留策略、是否引入 Mutation Testing 工具依赖、是否消除 `as never` 类型逃逸。

---

## I. 工程与资源证据

原始证据位置：`evidence/m8-a/`（gitignored，按 run-id 组织）。索引：[M8-A 证据索引](./m8-evidence-index.md)。

### I.1 门禁结果（全部实跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 兼容性 | `pnpm compat:check` | exit 0（allowlist / peers / dev pin / installed tree 一致） |
| 文档 | `pnpm docs:check` | 0 errors / 0 warnings |
| Lint | `pnpm lint` | 0 warnings / 0 errors（256 文件） |
| 类型 | `pnpm typecheck` | 4/4 packages Done |
| 构建 | `pnpm build` | exit 0 |
| 打包检查 | `pnpm pack:check` | exit 0（"the packed artifact is complete"） |
| 覆盖率检查 | `pnpm coverage:check` | **PASS** |
| 覆盖率范围 | `pnpm coverage:scope` | 无 scope problem |
| 覆盖率采集 | `pnpm test:coverage` | 79 / 637 / 2 环境阻塞 / 1 |
| 覆盖率工具自测 | `npx vitest run tests/engineering/coverage-tooling.spec.ts` | **36/36 passed** |
| Benchmark | `pnpm bench:m8` | 2/2 passed |
| 工作树空白 | `git diff --check` | clean |

### I.2 PoC 与实验

| 实验 | 结果 |
| --- | --- |
| 分母完整性正负对照 | 未加载 0% → 加载后 75%/50%/100%/66.66% → 后续运行回 0%（`evidence/m8-a/coverage/control/CONTROL.md`） |
| 覆盖率合并 Oracle | 8/8 通过 |
| Chromium CDP 能力 | Chrome 158 启动、DevTools HTTP、**WebSocket 命令往返成功**；`Profiler.*` 序列未完成（`cdp-capability.log`） |
| A-03 视觉采集 ×4 轮 | 原生 zh / 原生 en / Fusion 采集 / **Fusion packed E3 71/71** |

### I.3 资源治理

| 项 | 结果 |
| --- | --- |
| Managed Browser / RunContext / Lease | 全部启用（复用 M7 已接受的 E2E 资源治理） |
| 每轮清理结论 | **VERIFIED_CLEAN**（进程、端口、Profile、Lease 全部释放） |
| Chrome 残留 | 无；无 `killall`、无按名称批量清理 |
| Host / Proxy / CDP 端点 | 全部释放 |
| 证据保留 | 需要的测试 DSH Home 按 run-id 保留在 `evidence/` |

### I.4 正式包验证（Coverage 引入后）

| 项 | 本轮实测 | M7 接受基线 |
| --- | --- | --- |
| Artifact SHA-256 | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` | `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d` |
| 大小 / 成员 | 476,306 B / **114** | 476,671 B / **114** |
| 运行时依赖 | 2（```deepseek-ai/schemastery`、`zod`） | 2 |
| peerDependencies | 34 | 34 |
| Coverage / vitest / istanbul / lcov 产物 | **无** | — |
| 绝对路径泄漏 | **无** | — |

成员集合完全一致，运行时依赖不变；字节差（−365 B）由 `4c6e9ea` 的根 README 文档同步解释，**与 Coverage 基础设施无关**。⚠️ 两者是不同源码树的产物，不得混用为同一候选身份。

---

## J. 工作树与候选身份

### J.1 身份

| 项 | 值 |
| --- | --- |
| Base SHA | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` |
| M7 接受提交 | `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f` |
| Branch | `main`（与 origin/main 一致） |
| 生产源码指纹（`packages/*/src`，92 文件） | `260d4ba8506aaf84a22fb4365f66524ac0e8519cc49f3d3b2427e36dff63e604` |
| 测试 Harness 指纹（`tests/`） | `3798fc5c9faffb4b31d0d47e931d1c34a70d8179730eb914f9256e9494461252` |
| 工程脚本指纹（`scripts/`） | `ca58e35f0db26fe554c05cf2e23fed7e73f38b6e16cd5a8298d0f4c4f984f072` |
| Coverage Scope Fingerprint | `32e419b0506201d9475fbc36983f79eae6a7becd35cf63afa2871393e1c689e2` |
| Coverage 配置指纹 | `d00733ba5bb63b82693fbfd226378ef6ecb4d446e748fcecc47324f66ca65040` |
| Lockfile SHA-256 | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |
| Artifact | `9535513c…` / 476,306 B / 114 members |
| 生产源码是否改动 | **否**（指纹即 `4c6e9ea` 的值） |
| Schema / Wire 是否改动 | **否**（v12 / v2 / v1） |

> 生产源码指纹按"路径 + 内容"计算；由于 `packages/` 无改动，它等价于在 `4c6e9ea` 上的取值。

### J.2 工作树（31 项）

**修改（9）：** `.gitignore`、`AGENTS.md`、`docs/README.md`、`docs/README.en.md`、`docs/roadmap/README.md`、`docs/roadmap/README.en.md`、`package.json`、`pnpm-lock.yaml`、`vitest.config.ts`

**新增（22）：**

- 文档（14）：`docs/architecture/m8-technical-design.md`、`docs/requirements/m8-native-ui-conformance.md`、`docs/requirements/m8-test-coverage-quality.md`、`docs/reference/m8-{native-ui-capability-matrix,native-ui-visual-baseline,performance-baseline,coverage-baseline,coverage-scope-and-methodology,test-quality-audit,platform-release-audit,foundation-verification-report,evidence-index,external-validation-prompt}.md`、`docs/plans/active/2026-12-03-m8-a-foundation-capability-audit.md`
- 知识笔记（2）：`.agent/note/m8-foundation.md` / `.en.md`
- 覆盖率基础设施（1 目录）：`scripts/coverage/{scope,collect,check,merge,vitest-coverage-options}.mjs` + `scope.manifest.json` + `baseline.json`
- 采集工具（2）：`scripts/e2e/a03-visual-baseline.mjs`、`scripts/e2e/drive-a03.mjs`
- 测试（2 目录 + 1 文件）：`tests/engineering/coverage-tooling.spec.ts`、`tests/bench/*.bench.ts`、`vitest.bench.config.ts`

**删除：** 无（两个覆盖率对照实验的临时文件已移除，未进入提交候选）。

### J.3 建议提交边界（本轮不执行）

1. **feat(coverage)**: `package.json`、`pnpm-lock.yaml`、`vitest.config.ts`、`vitest.bench.config.ts`、`scripts/coverage/`、`tests/engineering/`、`tests/bench/`、`.gitignore`
2. **test(e2e)**: `scripts/e2e/a03-visual-baseline.mjs`、`scripts/e2e/drive-a03.mjs`
3. **docs(m8-a)**: M8-A 全套文档、Roadmap 中英、docs 索引中英、AGENTS、知识笔记

三个边界互不交叉；任何提交都**不得**包含 `evidence/` 或 `coverage/`（均已 gitignored）。

---

## K. 外部验证

**External Validation Required = YES（范围已收窄）。**

| 已交付 | 仍需外部补跑 |
| --- | --- |
| 43 条编目原生/Fusion 截图（另 8 张探索帧）+ D-01～D-11 差异矩阵 | Fusion 暂停 / Recovery 截图 |
| SP-01 原生菜单与角色菜单的真机对照 | Fusion Sidekick 历史截图 |
| 覆盖率基础设施与双域真实基线 | Fusion 插件设置页截图 |
| 双域合并合同与 8 项 Oracle | 原生 Team Board（NUI-08 剩余部分） |
| 平台 / 生命周期 / 发布 / 供应链审计 | 原生 Plugin Settings（NUI-10） |
| M8-B～G 技术设计与 G8 分组 | Chromium `Profiler.*` 精确覆盖率序列、E2P 子进程覆盖率接入 |

完整、已填写真实候选与命令的交接 Prompt 见[外部专项验证 Prompt](./m8-external-validation-prompt.md)。**Foundation Closure（2026-12-03 起，进行中）** 由 FC-07 重写该交接；在 Closure 完成前，本表仍以 M8-A 交付口径为准，不宣称 Closure 的外部验证结果。

---

## 附录：文档地图

| 主题 | 权威文档 |
| --- | --- |
| 本轮实施计划 | [M8-A 计划](./../plans/active/2026-12-03-m8-a-foundation-capability-audit.md) |
| M8 技术设计与 G8 | [M8 技术设计](./../architecture/m8-technical-design.md) |
| 原生化要求 | [M8 Native UI Conformance 需求](./../requirements/m8-native-ui-conformance.md) |
| 覆盖率与质量要求 | [M8 测试覆盖率与质量工程需求](./../requirements/m8-test-coverage-quality.md) |
| 原生能力 | [原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md) |
| 视觉基线与差异 | [原生视觉基线与视觉差异矩阵](./m8-native-ui-visual-baseline.md) |
| 性能 | [M8 性能基线](./m8-performance-baseline.md) |
| 覆盖率数值 | [M8 覆盖率基线](./m8-coverage-baseline.md) |
| 覆盖率方法与范围 | [M8 覆盖率范围与统计方法](./m8-coverage-scope-and-methodology.md) |
| 测试质量 | [M8 测试质量审计](./m8-test-quality-audit.md) |
| 平台与发布 | [M8 平台、生命周期与发布工程审计](./m8-platform-release-audit.md) |
| 验证与证据 | [M8-A 验证报告](./m8-foundation-verification-report.md)、[证据索引](./m8-evidence-index.md) |
| 外部验证 | [外部专项验证 Prompt](./m8-external-validation-prompt.md) |

**本报告为 M8-A 的汇总性交付；事实权威仍在上述各文档，本报告不另立第二套定义。**
