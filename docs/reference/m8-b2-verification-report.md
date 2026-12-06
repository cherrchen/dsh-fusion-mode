# M8-B2 验证报告 — Native Approval / Recovery / Plan / Statistics

> 状态日期：2026-12-06。本文是 M8-B2 实施证据的 canonical verification report。它是中文主文档；Reference 文档按仓库规则暂不要求英文副本。证据目录 `.work/` 与 `evidence/` 均为 gitignored，正文只以纯文本记录路径，不使用相对 Markdown 链接。
>
> **最终状态：M8-B2 = COMPLETED；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS。** 这是阶段性签收，不是完整 M8-B 最终视觉签收。延期整改义务：`M8B1-D-F01`、`M8B2-D-F01`、Agent Team TeamBoard。Final M8-B UI Acceptance = **BLOCKED**；G8-03 = **NOT PASSED**；M8-B3 = **NOT AUTHORIZED / NOT STARTED**。

## 1. 范围、基线与冻结事实

M8-B2 范围是 UI-C02/UI-C03 中 Approval、Recovery、Global Plan 与 Statistics 的原生 UI conformance，以及相应 E2E、视觉矩阵与 changed-code coverage 收口。正式实施基线 / HEAD：`0a193d9a712bb6e6f6db83e10c0f8a69cbd9738e`；累计覆盖率基线：`01ebeae7924aa33a8c16e87595fe7bbb72c41403`。冻结事实不变：DSH exact `0.2.2-rc.5`、SQLite Schema v12、Projection Wire v2、Handoff Contract v1、Project Version `v0.0.0`、Architecture = ADR-0037 / MAPPING A。

真实付费 provider 未使用；全部真实 Host/Chromium/packed 运行均使用 scripted/mock provider。生产 artifact 最终冻结于：

| 项 | 值 |
| --- | --- |
| Packed artifact SHA-256 | `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4` |
| bytes / tar members | `509888` / `120` |
| 重复 pack | 同 SHA、同 bytes、同 member count |
| freeze record | `.work/m8-b2/final-candidate.md` |

最终七指纹 coverage identity：

| 指纹 | SHA-256 / 值 |
| --- | --- |
| product source | `42128790e2a3a7d0d4063d862cda8aee0c604280e6045e332e2d183a99fb62a1` |
| engineering source | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260` |
| coverage source | `c14d456d22f791c369dd57fe51ec69e62118f946abfa213c67d06b8dfa1ad93a` |
| test harness | `52688f9591fb550ec445955b16df6bd50a76db0585893579fb38d5a2bd5b3de0` |
| scope manifest | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| coverage configuration | `bdba909eb1dc2c7197ca2e7d6d34e67f889ac4806c22aec3ffd13d1e8751aad1` |
| lockfile | `0e9e02a018c76e1f2166a843710166f1daad7a1715fccf80df746ff4e9a868a3` |

Transformation identity：`provider=v8`, `tool=@vitest/coverage-v8`, `providerVersion=4.1.12`, `transformation=vite-ts-instrument`, `sourceMaps=true`, `includeUnloadedFiles=true`, `mappingContract=vite-ts-instrument/source-map`。

Post-push / closure 前后只有 **test harness** 指纹因新增一个 DEC-B2-04 定向 E2 Oracle 而变化（见 §12）；product source、engineering source、coverage source、scope manifest、coverage configuration 与 lockfile 均保持不变，packed artifact 字节一致，因此真实 E3、B1 非回归与视觉矩阵证据继续对同一产品候选有效。

## 2. 维护者最终裁决与签收

2026-12-06 维护者正式裁决：

```text
DEC-B2-01 = APPROVED
DEC-B2-02 = APPROVED
DEC-B2-03 = APPROVED
DEC-B2-04 = APPROVED WITH EXPLICIT REQUIREMENT
DEC-B2-05 = APPROVED
DEC-B2-06 = DEFERRED REMEDIATION APPROVED

B2-A Approval    = COMPLETED / PASS
B2-B Recovery    = COMPLETED / PASS
B2-C Global Plan = COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY
B2-D Statistics  = COMPLETED WITH DEFERRED REMEDIATION
B2-E Integration = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS

M8-B2 = COMPLETED
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

正式决策位置：[m8-b2-design-decisions](./m8-b2-design-decisions.md)。新 Finding：[m8b2-d-f01-statistics-information-architecture](./m8b2-d-f01-statistics-information-architecture.md)。

## 3. 正式 Formal Run 记录

首次 formal run 与第二次 formal run 均保留：

| Formal record | Value |
| --- | --- |
| FR-B2 run 1 | **FAIL（历史保留）**：`evidence/m8-b2/fr-formal/2026-12-06T08-50-20Z`；sealed runId `13517457-22f8-4cfa-a3b9-0219c967dfa5`。四道测试/完整性门禁 PASS、Historical Regression PASS，但 incremental 与 cumulative changed-code diff 均 UNCOVERED，缺口同为 `packages/client/src/stats-pill.tsx` resize anchoring 的 2 statements / 2 branches / 2 functions。失败证据不删除、不重新挂接。 |
| FR-B2 run 2 | **PASS（实施候选）**：`evidence/m8-b2/fr-formal/2026-12-06T09-13-48Z`；sealed runId `00c95c24-c4d5-4f02-8d9d-805c48d878a1`；101 files / 940 tests（939 passed / 0 failed / 1 skipped）；四门 PASS；artifact `76848bfd…` / 509,888 B。 |
| FR-B2 run 3 | **PASS（closure 候选）**：`evidence/m8-b2/fr-formal/2026-12-06T09-43-26Z`；sealed runId `9ed0bdee-3e38-40ae-8f78-46786232bc91`；101 files / 941 tests（940 passed / 0 failed / 1 skipped）；四门 PASS；Incremental（base `0a193d9a…`）CLEAN 232/232、273/273、66/66、185/185；Cumulative（base `01ebeae7…`）CLEAN 732/732、662/662、155/155、569/569；Historical Regression PASS（regressions=0、unverified=0、anomalies=0）；artifact `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4` / 509,888 B。 |

Run 1 的两项 stats resize 缺口由 2 个 test-only 行为测试关闭，生产实现未改；run 2 是实施候选的正式记录。Run 3 是维护者签收与文档收尾后的 closure 候选，唯一代码差异是新增 DEC-B2-04 定向 E2 Oracle（`tests/native/m7-projection.spec.ts`），Test Harness 指纹随之更新；production source、构建输入、packed artifact 与真实 E3/B1/visual 证据身份保持一致。

## 4. Artifact chain 与生产变更原因

| Artifact | 状态与变更原因 |
| --- | --- |
| `ead2ca26…` | 初始 E3/R0 候选；保留为 68 checks / 63 passed / 5 failed 的历史部分通过证据，不作为最终 PASS。 |
| `c8cbd14bd7dc8377e5fc14c6e86a8a09dfe0c9ce046c8862ffa2612dc9659888` | R0 迁移后冻结的 E3 候选（509,244 B / 120 members）；进入视觉矩阵前的 frozen candidate。 |
| `cc182858284562440e078869c1bfc5cb7becd8b11e12c227e7fe6e6ed345510a` | 视觉修复中间候选；recovery-card 长文本换行、plan 几何修复等过程中的中间状态；不逐文件归因。 |
| `b579353fba029aaa2a8e7a3ab6bd37f6d0123ea431d2a9eb73f48523e2bed7bf` | 视觉修复中间候选；主要用于 Approval/Recovery 对照行。 |
| `df866a457344a35075e0b211c59d030ede0fdaafb9d5c09b754cf71797b4b6b6` | 视觉修复后的候选（509,885 B / 120 members）；包含 recovery-card 长文本换行、plan 几何/elevation-stroke token 修复，以及 stats-pill 的 TypeScript/nullability build fix。 |
| `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4` | 最终冻结候选；唯一新增生产语义是维护者授权的 D-02 copy-only 修复：`statsOverall` 改为 `Fusion overall` / `Fusion 整体`。 |

生产源码变更全部在 `packages/client`：

- `control.tsx` / `index.ts`：拆分四类业务呈现为独立 dock entry；stats 旧文本块移除。
- `approval.tsx` / `recovery-card.tsx` / `plan.tsx` / `stats-pill.tsx`（新增）：分别为 native Approval Factory 呈现、原生风格 Recovery 卡、`fusion-global-plan` input-dock entry、`fusion-stats` composer-dock pill。
- `recovery.ts`：跨 remount 的冻结 observation store。
- `stats.ts`：**Client 侧** cache-hit 解释与完整 scope 修正（见 §5）。
- `locales.ts`：D-02 scope copy。
- `packages/client/package.json`：新增 `@deepseek-ai/dsh-client-ui-approval` 作为 rc.5 类型/source reference 依赖；不是运行时 fork。
- `packages/host` 与 `packages/contracts` 相对正式基线 **无 diff**。

## 5. FC-B2-01 — Host / Client Statistics Change Reconciliation

结论：**D 的合法子集，实际只落在 B（Client 对 Host-folded aggregate 的消费与计算）。**

事实依据：

- `git diff 0a193d9a… -- packages/host packages/contracts` 为空；`cacheWriteTokens` 在 `packages/contracts/src/projection.ts` 与 `packages/host/src/service.ts` 的 Host aggregate 中早已存在，本阶段未修改。
- 唯一语义修改在 `packages/client/src/stats.ts`：
  - `cacheHitRatioOf` 增加 `cacheWrite` 参数，denominator 改为 `cacheRead + uncachedInput + cacheWrite`；
  - `FusionStatsStore` 的 `cacheScopeComplete` 增加 `totals.cacheWriteTokens !== null`，缺失写作 Unknown 而不是真实 0。
- 因此 "cache-write missing vs zero 修复涉及 Host aggregate" 的措辞会误导读者；正确表述是 **Client 对 Host 聚合字段的解释**。Host/contracts 无 diff 的判断成立，F1 初始化、SIGKILL Recovery、Projection、Approval/Recovery、Historical Statistics 的生产路径没有被本修复触及。

Cache Hit 语义核对（rc.5 `StatsPills.tsx`）：

```text
billedInput     = uncachedInputTokens + cacheReadTokens + cacheWriteTokens
cacheHitRatio   = cacheReadTokens / billedInput
```

- Cache-write 只进入分母一次，不重复计量；
- 缺失（undefined/null）与真实 0 区分；任一作用域 Session 缺 write 计数则整体 ratio 为 `null`（Unknown）；
- 分子与分母使用同一 Summed raw counter scope；不平均各 Session 的百分比；
- 分母为 0 时返回 `null`（既有合同）；全部历史 Sidekick 通过 Host aggregate 计入且去重；
- 正负向测试：`tests/unit/m8-b2-stats-lifecycle.spec.ts`（包含 write、排除缺失、Host aggregate 缺 write → unknown）。

## 6. FC-B2-02 — Coverage Configuration & Native Test Alias Audit

`vitest.config.ts` 相对正式基线新增两个 **test-only** alias：

| Alias | 映射目标 | 引入原因 | 生产影响 |
| --- | --- | --- | --- |
| `@deepseek-ai/dsh-client-ui-primitives` | `tests/support/primitives-real.ts` | 发布的 primitives bundle 带未打包的 bare leaf imports，本 workspace 不安装；测试需要真实 rc.5 组件 | 无 |
| `clsx` | `tests/support/clsx.ts` | 同上，唯一缺失的 leaf utility | 无 |

核查结果：

- `tests/support/primitives-real.ts` **不是 stub**：它按源文件重新导出真实 rc.5 `Button`、`StateDot`、`Tag`、`MenuSurface`、`Tooltip`、icons、`isBehindModal`、`observeComposition`、`useDismissOnOutsidePointer`、`usePointerGrace`。被测试组件仍是上游真实实现。
- `tests/support/clsx.ts` 是 `clsx` 的等价实现，只做 className 拼接；不参与审批、恢复、统计或授权逻辑。
- 两个 alias 只存在于 `vitest.config.ts`，不进入 `packages/bundle` 构建或 packed artifact；生产模块解析与 exports 未改变。
- 没有：把待覆盖 Product Source 替换为 stub、mock 核心安全逻辑、排除新增组件、改变 coverage include/exclude、放宽 instrumentation、改变历史防退化对象。
- Scope manifest 未修改（`git diff -- scripts/coverage` 为空）；`tests/engineering/coverage-scope.spec.ts` 只把 product file count 从 94 更新为 98（新增 4 个 product source file 的真实计数）。
- 证据分层：ApprovalCard/Recovery/Plan/Stats 的 DOM 行为来自 E1（jsdom + 真实上游组件）；审批发生身份、Host 权威与展平来自 E2（真实 native testkit）；真实 packed Host + Chromium 交互与 Tool Effect 来自 E3。真实产品链路不只依赖 mock 环境证据。
- 正式 run 使用的 Coverage Configuration fingerprint `bdba909e…ad1` 与最终配置一致；run 2 与 run 3 相同（仅 Test Harness 因新增测试变化）。

## 7. R0 五失败分类与 68→70 Oracle 映射（历史保留）

历史 run（artifact `ead2ca26…`，日志 `.work/m8-b2/evidence-logs/m8b2-e2e-allow6.log`）= 68 checks / 63 passed / 5 failed。五项失败全部是 **A/B 类过时 Oracle / harness 适配问题**，不是 Host 审批拒绝或 B2 引入的产品回归；没有 D（B2 产品回归）或 E（B1 遗留缺陷）证据。

| 失败检查 | 分类 | 依据 |
| --- | --- | --- |
| the model menu exposes the two role layers | A/B 过时 Oracle | M7 独立 FusionModelMenu 已被 ADR-0037 取代；Lead 现在是原生 Model Selector |
| the model menu lists the native catalog models for the chosen role | A/B 过时 Oracle | 同上 |
| the model menu is reachable from the composer | C 测试装置选择器 | B2 首轮 `选择模型` aria-label 过窄 |
| the model menu is a disabled write affordance while disconnected | A/B 过时 Oracle | 原生 trigger 断线后仍可打开；写资格看 Sidekick 行 |
| the model menu is writable again after the authoritative re-sync | A/B 过时 Oracle | 同上 |

68→70 映射：5 项旧 model-menu 检查被替换为 7 项现行检查——Sidekick 三行存在、原生 Lead 行保留、行可写、二级 catalog、原生 selector 可达、断线非写资格、重连写资格。最终 allow oracle 为 **70 checks / 70 passed**。迁移没有降低业务断言；写资格仍由 disabled 状态与真实后续请求核验。

## 8. 失败、harness 错误与修复历史（诚实记录）

1. **前五次审批 E2E 失败**：浏览器驱动适配问题（自定义选择器、SlotFactory wrapper、native decision 按钮识别）；不是产品拒绝证据。
2. **tc-pause 五次尝试**：trusted interaction 时序/选择器与真实 pause 状态同步；最终 `m7-tc-pause` 32/32 PASS。
3. **Recovery success-text stale oracle**：旧断言读取过期成功文案；修正为 durable state version、UI 状态与后续决议联合核验。最终 recovery 45/45、crash 28/28。
4. **mixed-plan projection-boundary 失败**：最初错误期待一个 batch 内由 turn-boundary projection 看到所有中间计划状态；迁移为多个真实用户 continuation turns。最终 revision/coexistence oracle 51/51。
5. **blocked plan 状态发现**：durable audit 真实记录 task B `running→blocked` 再 `blocked→implemented`；projection stream 从 revision 7 的 running 直接到 revision 8 的 implemented，没有任何 live projection revision 包含 blocked。`packages/client/src/plan.tsx` 能渲染 blocked；`coordinator.ts` 的 `taskProgress` 只提交 durable state/内部 refresh；`service.ts` 在 turn/model/approval/control 等边界发布 projection。用户 "观察" prompt 构成 user steering、取消 activation、打断 batch，不是中性证据边界。最终 harness 改为在真实 blocked-write window 中记录仍可见的 running projection；视觉文件名 `plan-state-accepted-running-during-blocked-write-live`。该案例不违反 DEC-B2-04（blocked 未跨过合法发布边界）；DEC-B2-04 要求的"持续到边界"由 §12 的 E2 Oracle 补证。
6. **Stats verifier scope bugs**：早期 verifier 作用域/`ReferenceError`；修正后统计 oracle 50/50。
7. **archive-lifecycle zero-output false success**：直接执行原本只 import module 并 exit 0；增加直接执行入口。最终 97/97 PASS + 1 N/A；runner 对 scenario step 零 PASS 记失败（artifact-identity 与 visual-index 两个 utility step 豁免）。
8. **B1 blank-Hero Oracle 迁移**：原 boot 检查在 blank Hero 期待三行 Sidekick 配置，违反 DEC-B1-02；迁移为 blank boot 无 premature Sidekick authority。B1 非回归最终 108/108。
9. **Approval Enter provenance**：早期只证明 focus ring；harness 记录 `approvalKeyboardProvenance`，最终为 `enter-key`。
10. **multi-approval simultaneous stacking**：最终矩阵有独立 first/second card captures；没有 simultaneous capture。rc.5 ordered PTC approval exposure 在单一 Sidekick/单一 ordered lane 中序列化暴露两个审批。DEC-B2-05 批准该证据边界；不伪造并发。

## 9. E3 最终执行矩阵

首个 final runner 除 `m7-tc-mixed-plan`（harness 语义错误）与 `archive-lifecycle`（zero-output invocation bug）外全绿；两项 residuals 已用单场景 rerun 修正。

| Step | PASS/FAIL | 证据日志 |
| --- | ---: | --- |
| artifact-identity | exit 0 | `.work/m8-b2/evidence-logs/final-artifact-identity.log` |
| m7-allow | 81/0 | `.work/m8-b2/evidence-logs/final-m7-allow.log` |
| m7-deny | 62/0 | `.work/m8-b2/evidence-logs/final-m7-deny.log` |
| m7-stop | 63/0 | `.work/m8-b2/evidence-logs/final-m7-stop.log` |
| m7-simple | 23/0 | `.work/m8-b2/evidence-logs/final-m7-simple.log` |
| m7-dual | 67/0 | `.work/m8-b2/evidence-logs/final-m7-dual.log` |
| m7-lead-approval | 25/0 | `.work/m8-b2/evidence-logs/final-m7-lead-approval.log` |
| m7-nonfusion-approval | 28/0 | `.work/m8-b2/evidence-logs/final-m7-nonfusion-approval.log` |
| m7-lifecycle | 67/0 | `.work/m8-b2/evidence-logs/final-m7-lifecycle.log` |
| m7-connection | 81/0 | `.work/m8-b2/evidence-logs/final-m7-connection.log` |
| m7-stats | 50/0 | `.work/m8-b2/evidence-logs/final-m7-stats.log` |
| m7-settings | 52/0 | `.work/m8-b2/evidence-logs/final-m7-settings.log` |
| m7-menu | 46/0 | `.work/m8-b2/evidence-logs/final-m7-menu.log` |
| m7-tc-pause | 32/0 | `.work/m8-b2/evidence-logs/final-m7-tc-pause.log` |
| m7-tc-incomplete-approval | 30/0 | `.work/m8-b2/evidence-logs/final-m7-tc-incomplete-approval.log` |
| m7-tc-mixed-plan | **51/0（residual rerun）** | `.work/m8-b2/evidence-logs/final-m7-tc-mixed-plan-2.log` |
| m7-tc-multi-approval | 30/0 | `.work/m8-b2/evidence-logs/final-m7-tc-multi-approval.log` |
| m7-recovery | 45/0 | `.work/m8-b2/evidence-logs/final-m7-recovery.log` |
| m7-recovery-crash | 28/0 | `.work/m8-b2/evidence-logs/final-m7-recovery-crash.log` |
| m7-closeout-lifecycle | 54/0 | `.work/m8-b2/evidence-logs/final-m7-closeout-lifecycle.log` |
| m7-uninstall | 159/0 | `.work/m8-b2/evidence-logs/final-m7-uninstall.log` |
| archive-lifecycle | **97/0 + 1 N/A（residual rerun）** | `.work/m8-b2/evidence-logs/final-archive-lifecycle-2.log` |
| m6-allow / stop / deny / steer | 38 / 40 / 40 / 38 | `.work/m8-b2/evidence-logs/final-m6-*.log` |
| m6-pause / stop-active / restart / abandon | 43 / 40 / 41 / 38 | `.work/m8-b2/evidence-logs/final-m6-*.log` |
| m6-sandbox / crash | 46 / 11 | `.work/m8-b2/evidence-logs/final-m6-*.log` |
| B1 non-regression | 108/0 | `.work/m8-b2/evidence-logs/final-b1-bce.log` |

这些均为真实 packed Host + Chromium/scripted-provider 证据；不代表真实付费模型行为已通过。`.work/m8-b2/run-final-e3.sh` 保留完整顺序 runner；residuals 修正后没有重新执行整个 60–100 分钟矩阵，这是已记录的证据边界，不是隐藏的通过声明。

## 10. 视觉矩阵与计数含义

最终单 artifact 视觉矩阵：`evidence/m8-b2/visual/b2-visual-final-20261206T075210/`；索引 `INDEX.md` / `index.json`。

计数含义（不得混用）：

| 计数 | 值 | 含义 |
| --- | ---: | --- |
| deduplicated entries | 119 | 索引去重后的 surface/变体行；与磁盘 PNG 数一致 |
| raw records | 151 | 去重前的原始捕获记录 |
| PNG files | 119 | `find … -name '*.png'` 的实际文件数 |
| surfaces | 27 | 去重后的界面 surface 种类 |
| measurement rows | 78 | `measurements.jsonl` 的 DOM 几何/排版测量行 |
| comparison groups | 56 | 与原生参考对照的分组 |
| deviations | 0 | 已记录测量偏差 |

所有 119 个去重条目均标注 final artifact `76848bfd…`；theme dark 60 / light 59，locale en-US 53 / zh-CN 52 / zh-CN-live 14，viewport narrow 60 / normal 59。关键测量：Plan/Todo collapsed control 417×24 px、font 13.3333 px、gap 10 px、icon box 14×14 px、expanded row height 20 px 与 rc.5 TodoPanel 一致；Fusion/native stats pills 高度 22 px、font 12 px / weight 400 / line-height 20 px。

真实截图人工检查：Approval 卡片几何与原生视觉语言接近；长命令换行无横向 overflow；deny-only/offline 可读；Recovery stale/offline 在 dark/narrow 可读；Plan/Todo 在 light/dark 对齐，长任务名 ellipsize；Approval、Plan toggle、Stats pill focus ring 可见；Stats dialog 在 dark/narrow 可读。视觉修复前发现并修复的缺陷：Recovery 长文本不换行、Plan checklist/chevron/row geometry 偏差、Plan elevation-stroke token 缺失；最终 INDEX 0 deviation。

证据边界：multi-approval 无 simultaneous capture；Approval Enter provenance 为 `enter-key`；blocked row 按真实 live projection 标记为 running-during-blocked-write（DEC-B2-04 的"跨边界 blocked"由 §12 E2 Oracle 补证）；未编目探索帧不计入 119。视觉矩阵不能替代维护者 G8-03 最终 UI acceptance。

## 11. D-02 Statistics 信息架构结论（M8B2-D-F01）

同 session zh-CN 实测：native activity pill = `3 轮 4 步`；native usage pill = `56 tok·缓存命中 0%`；Fusion pill 修复前为 `整体 · 2 个 Sidekick · 84 Token · 缓存命中 0%`，dialog 显示 Lead 56 / Sidekick 28 / overall 84。修复后 Fusion pill scope 词为 `Fusion 整体` / `Fusion overall`。

结论：现在 **distinguishable and legal**，但并非最终信息架构。原生 `activity` / `usage` 没有被覆盖、隐藏或篡改，Fusion 不伪造其数据；`Fusion` scope word、Sidekick 计数、84 与 native 56 的数值差异及 dialog 分角色口径使用户可区分 Fusion overall 与 Lead single-session。维护者不接受当前重复呈现作为最终设计，建立 **M8B2-D-F01 = OPEN / M8-B3 MANDATORY REMEDIATION**；Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。

## 12. DEC-B2-04 — Persistent Blocked Projection Oracle

维护者要求：持续存在至合法 Projection 发布边界的真实 blocked Task 必须在 Global Plan UI 中正确呈现为 blocked。

证据链：

| 步骤 | 证据 |
| --- | --- |
| 1. Task 真实进入 blocked | 新增 E2 Oracle：真实 Fusion 工具 `collab_task_progress({ status: 'blocked' })` 写入 durable state；`tests/native/m7-projection.spec.ts` "Persistent blocked task at a projection boundary" |
| 2. blocked 持续至合法发布边界 | 同一测试在 blocked durable 后调用真实 `service.publishProjection`（Host 的合法发布接缝），且 handoff/turn 边界也可发布 |
| 3. Host Projection 正确包含 blocked | `service.projectionOf(lead).plan.tasks` = `[['T1','blocked']]`，`accepted=0`、`total=1`；最新 `plugin:fusion/projection` record 也含 `{ taskId: 'T1', status: 'blocked' }` |
| 4. Client Global Plan 正确呈现 blocked | E1：`tests/unit/m8-b2-surfaces.spec.tsx` 渲染全部 7 种任务状态，blocked 行有正确 label 与 `data-fusion-plan-task-status="blocked"`；不把 implemented 计入 accepted |
| 5. 后续状态转换保持真实 | 既有 E3 `tc-mixed-plan` 证据证明 durable `blocked→implemented` 与后续 projection 的真实状态；§8 第 5 条诚实记录没有 blocked frame 的边界案例 |

结论：**Persistent blocked Projection = VERIFIED（跨合法发布边界）**。同一 batch 内未跨边界的瞬时 blocked 不显示，符合 DEC-B2-04 的边界语义，不是产品缺陷；本轮不授权 M8-C 的 Projection 发布频率/缓存/增量读模型重构。

## 13. DEC-B2-05 — Approval Occurrence Independence Evidence

| 层级 | 证据 | 结论 |
| --- | --- | --- |
| E2 | `tests/native/m7-pf.spec.ts`：同一 Sidekick Session 的两个真实 occurrence 独立持有；不同 `nativeRequestId` / `approvalId` / token；一 Allow 一 Deny；Allow 效果 executed=1、Deny 无效果；settlement 后各自记录独立 | 两个合法待决 occurrence 可独立存在与结算 |
| E1 | `tests/unit/m8-b2-approval-native.spec.tsx`：同一 projection 内三张审批卡按各自 identity/token 渲染，点击第二张只提交 `approval-b token-b`；stale/duplicate/wrong-token/offline 拒绝 | UI 不合并、不覆盖、不重复结算其他 occurrence |
| E3 | `tc-multi-approval` 30/0：两个独立 pending occurrences，自有 id/token/facts；一 Allow 一 Deny；Allow effect exactly once、Deny none；exactly two accepted decisions；stale command visible refusal 且不新增 decision | 真实连续独立审批 + 实际决议 + Tool Effect |

正式证据边界：

```text
Multiple Approval occurrence isolation = VERIFIED
Sequential real approval execution     = VERIFIED
Simultaneous two-card E3 capture        = NOT CAPTURED
Runtime concurrency redesign            = NOT AUTHORIZED
```

## 14. FC-B2-04 — Approval & Recovery Safety Spot Review

### Approval callback

- 每个 native card 的 `onAllow/onReject` 只提交 `/fusion approve|deny <approvalId> <observationToken>`；不调用原生 UI 对象授权。
- 点击时重新读取最新 projection（`latest.current`），按 `approvalId` 找到 occurrence，要求 **token 与渲染时完全一致**，再重新执行 `approvalDecisionOf`（在线、未归档、`decidable`、`legalActions`、operation facts 完整）；任一不满足则拒绝、显示反馈并抛出，使 native card 解锁，不产生命令。
- `inFlight` 按 approvalId 串行；fallback 双击只产生一条命令。
- 新 observation token 会 remount card（`requestKey`），detached 旧卡点击不触发 React handler；捕获的旧 callback 在 offline / deny-only / token advance 后均被拒绝（测试覆盖）。
- 原生 card 不提供 Always/allow-always；`ApprovalCardInput.canAnswer` 重新判定，Host 仍是最终授权与持久化权威。
- Enter/Escape 由真实 rc.5 ApprovalCard 处理，测试分别证明 `enter-key` allow 与 Escape deny；fallback 卡不绑定键盘结算。
- 多 Lead/跨 Session：card 由 `useFusionLead(sessions, sessionId)` 绑定当前 Lead；readiness 为 per-Session 凭据；旧命令不会跨域生效（Host 复核）。

### Recovery observation

- `RecoveryObservationStore` 以 `leadSessionId` 为 key，保存 `{caseId, stateVersion}`；同一 case 的更新保留旧冻结（可检测 stale），新 case 创建新观察，case 消失清除，`dispose()` 清空所有观察；plugin unload 注册 disposer。
- `recoveryDecisionOf` 要求 `observed.caseId === caseId` 且 `observed.stateVersion === stateVersion` 才 `canConfirm`；stale 时只显示 refresh，不自动刷新。
- 组件 remount 不重新观察同一 case 的新版本；显式 refresh 才重新冻结。
- 离线/归档禁用 confirm 与 refresh；reconnect 本身不改变冻结，只有用户重新观察后才恢复合法提交资格；Host 仍做 exact state-version compare-and-set。
- 多 Lead 隔离、新 case 不复用、case 消失清理、dispose 清理均有 E1 测试（`tests/unit/m8-b2-recovery-persist.spec.tsx`、`tests/unit/m8-b2-programmatic-guards.spec.tsx`）；真实 stale→refresh→confirm 链由 E3 `m7-recovery` 45/0 覆盖。

未新增第二套审批或恢复权威。

## 15. FC-B2-06 — Formal Coverage Acceptance

正式最终 sealed run（closure）：`9ed0bdee-3e38-40ae-8f78-46786232bc91`，`evidence/m8-b2/fr-formal/2026-12-06T09-43-26Z`。

- Test Execution：101 files / 941 tests / 940 passed / 0 failed / 1 skipped / 0 todo；T04c / T14 / S32 全部通过。
- 四门：Test Execution Gate = PASS；Suite Completeness = PASS；Evidence Integrity = PASS；Formal Baseline Eligibility = PASS。
- Incremental（base `0a193d9a…`）：Statements 232/232、Branches 273/273、Functions 66/66、Lines 185/185 → `CLEAN / EXACT 100% ×4`。
- Cumulative M8-B（base `01ebeae7…`）：Statements 732/732、Branches 662/662、Functions 155/155、Lines 569/569 → `CLEAN / EXACT 100% ×4`。
- Historical Regression：regressions=0、unverified=0、anomalies=0。
- Accepted Baseline `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` 未修改；历史 Candidate 未修改；Bootstrap Exception 未修改；Scope Manifest 未缩减；无新增未批准 Coverage Ignore；未使用 M8-A-only Bootstrap Exception；所有 coverage 消费工具使用同一 sealed run。

FR-B2 run 1 的失败保留在 §3；不删除、不重新挂接。run 2 是实施候选的正式记录，run 3 是 closure 候选，唯一 identity 变化是 Test Harness。

## 16. B2E-01～40 原始验收对账

原始维护者 M8-B2 长程任务 Prompt 的编号与语义为准；下表逐条对账，不重编号、不改写含义。`证据边界` 列记录维护者批准的限制与延期整改义务。

### 16.1 B2-A Approval

| ID | 验收语义 | Verdict | 证据 | 证据边界 / 限制 |
| --- | --- | --- | --- | --- |
| B2E-01 | 正式基线、CI、Entry Gate 与实施计划 | PASS | `.work/m8-b2/entry-gate.md`；CI run `47524624333`；正式基线 `0a193d9a…` | 历史 CI 不作为 B2 新提交的 CI 证据 |
| B2E-02 | Native Approval Factory 公开接缝及实际语义核实 | PASS | rc.5 `conversation.approval.card` 源码审计；`tests/unit/m8-b2-approval-native.spec.tsx` 挂载真实 `ApprovalCard` | Always Allow 不存在；caller 拥有授权 |
| B2E-03 | Native held approval 正式呈现 | PASS | E3 `m7-allow` 81/0；视觉 `approval-fusion-nativecard-*` | scripted provider |
| B2E-04 | Host 唯一授权与真实 occurrence 身份保持 | PASS | host token/replay 测试；E3 allow/deny；`m7-pf` E2 | UI 禁用不是安全边界 |
| B2E-05 | Operation Facts 与模型理由分离 | PASS | `m8-b2-approval-facts.spec.tsx`；`m7-approval-facts` E2 | facts 参与 fingerprint/token |
| B2E-06 | Allow Once / Deny-only 正负例 | PASS | `m8-b2-approval-native.spec.tsx`；E3 `m7-tc-incomplete-approval` 30/0 | offline/deny-only 视觉组合有限 |
| B2E-07 | Stale / duplicate / replay / wrong-domain 拒绝 | PASS | stale callback、double click、token advance 测试；E3 stale command visible refusal | Host 最终 fail-closed |
| B2E-08 | 多审批、Native Approval 与其他 pending interactions 共存 | PASS WITH APPROVED EVIDENCE BOUNDARY | E3 `tc-multi-approval` 30/0；E2 `m7-pf`；E1 多卡渲染 | DEC-B2-05：simultaneous two-card E3 capture = NOT CAPTURED；不修改原生 Runtime |
| B2E-09 | 原生 warning 与 Sidekick 面板独立性 | PASS | E3 `m7-allow` / `m7-dual` / `m7-lead-approval`；视觉 warning pill | scripted provider |
| B2E-10 | 真实 trusted click、Native decision、Tool Effect | PASS | E3 `m7-allow` 81/0、`m7-deny` 62/0；`enter-key` provenance | 不证明真实模型策略 |

### 16.2 B2-B Recovery

| ID | 验收语义 | Verdict | 证据 | 证据边界 / 限制 |
| --- | --- | --- | --- | --- |
| B2E-11 | Native-style 持久 Recovery 呈现 | PASS | E3 `m7-recovery` 45/0；视觉 `recovery-*` | 持久业务卡，不是 Native Question |
| B2E-12 | 独立 Case ID / StateVersion | PASS | `tests/native/m7-pf.spec.ts` PF12；`m8-b2-recovery-persist` | 不自动填版本 |
| B2E-13 | Observation freeze 与 stale refusal | PASS | E1 freeze/remount/stale；E3 stale→re-observe→confirm 链 | 旧观察不自动刷新 |
| B2E-14 | 真实合法恢复操作 | PASS | E3 `m7-recovery` 45/0；durable decision | scripted recovery only |
| B2E-15 | 无自动超时或模型 Question 伪造 | PASS | 代码审计（无 timeout、无 Native Question）；测试 | — |
| B2E-16 | Stop / offline / restart 保守恢复 | PASS | E3 `m7-recovery-crash` 28/0；`m7-connection` 81/0；m6 restart/pause 家族 | nested sandbox waiver 边界 |
| B2E-17 | Unknown Effect 无重放 | PASS | `m6-recovery` / `m6-crash` E2 历史证据；恢复合同测试 | 不把 unknown 改为 confirmed |

### 16.3 B2-C Global Plan

| ID | 验收语义 | Verdict | 证据 | 证据边界 / 限制 |
| --- | --- | --- | --- | --- |
| B2E-18 | Native TodoPanel 能力维度及 P3 依据 | PASS | rc.5 `TodoPanel.tsx` / CSS 审计：未从包入口导出、无内容替换接口 | DEC-B2-01 只授权有限视觉复刻 |
| B2E-19 | Fusion-owned input dock entry | PASS | `packages/client/src/plan.tsx`；E3 dock 同屏共存 | `fusion-global-plan` 与 native `todo` 并列 |
| B2E-20 | Native TodoPanel 共存，零原生 Todo 写入 | PASS WITH APPROVED EVIDENCE BOUNDARY | E3 `tc-mixed-plan` 51/0：同 Session 渲染、顺序、fold 独立、只读、零 cross-write | DEC-B2-03：test-only `todo/write` 只证明 UI composition；Fusion Lead `todo_write` = NOT PROVIDED BY DESIGN；不扩大 preset |
| B2E-21 | 默认折叠，只读，无进度条 | PASS | `m8-b2-surfaces` 展开/折叠测试；视觉矩阵 | 不提供编辑/勾选/重排 |
| B2E-22 | accepted / effective total 精确 | PASS | E1 计数测试；E3 `1/2 revision=2`；implemented 不计入 accepted | 空 Plan 不渲染 0/0 |
| B2E-23 | Revision 回落与最终验收语义 | PASS | E1 cancelled/superseded 可见、accepted 资格回落、user task concluded 后 neutral count；E3 revision 2 | 维护者批准的限制：投影只呈现权威事实，最终验收仍由 Host 事务判定；无本条专属延期义务；本条不阻塞最终 UI 验收（整体仍受 M8B1-D-F01 / M8B2-D-F01 / TeamBoard 阻塞） |
| B2E-24 | 展开/刷新/历史浏览零额外副作用 | PASS | E3 `tc-mixed-plan`：零模型请求、零工具请求、零 mutation；reload/restart 证据 | 只读投影 |

### 16.4 B2-D Statistics

| ID | 验收语义 | Verdict | 证据 | 证据边界 / 限制 |
| --- | --- | --- | --- | --- |
| B2E-25 | Native Composer dock pill 接缝 | PASS | `stats-pill.tsx`；E3 `m7-stats` 50/0；视觉 stats pills | 不覆盖 native activity/usage |
| B2E-26 | 旧重复 Statistics 呈现移除 | PASS | `control.tsx` 旧 StatsBlock 移除；`stats-pill` 替代；视觉新矩阵 | 维护者批准的限制：旧大段文本块已移除，但 `fusion-stats` 与 native Activity/Usage 的指标重复仍由 **M8B2-D-F01** 管理；延期整改义务 = M8-B3；**仍阻塞 Final M8-B UI Acceptance / G8-03** |
| B2E-27 | Lead 单 Session 与 Fusion Overall 区分 | PASS WITH APPROVED EVIDENCE BOUNDARY | `Fusion overall` / `Fusion 整体`；Sidekick count；dialog 分角色；E3 数值交叉 | DEC-B2-06：distinguishable and legal，但 **Statistics Information Layout = DEFERRED / NOT FULLY CONFORMANT**；M8B2-D-F01 OPEN |
| B2E-28 | 分角色及全部历史 Sidekick | PASS | E3 `m7-stats` 50/0：≥2 historical Sidekicks；Host aggregate；E1 lifecycle | 不跨 Lead |
| B2E-29 | Native Session 去重与 Host fold 一致 | PASS | E3 restart 不 double-count；`m8-b2-stats-lifecycle` 单 store/单计 | 两 scope 不重叠 |
| B2E-30 | Non-additive metrics 正确 | PASS | cache ratio raw counters、generation rate 测试；不平均百分比 | 不虚构 cost |
| B2E-31 | Unknown / partial / zero 区分 | PASS | `m8-b2-stats-lifecycle`；`m8-b2-native-surface-matrix` unavailable/zero | 不 invent counters |
| B2E-32 | 实际请求模型与历史证据正确 | PASS | E3 `m7-stats` 50/0：route 改变后历史 request model 仍按 provider capture | 不用当前配置改写历史 |
| B2E-33 | Reconnect / restart / unload 与 Store 生命周期 | PASS | `m8-b2-stats-lifecycle` dispose/late delivery；E3 connection/restart/uninstall 家族 | 卸载恢复由 uninstall 159/0 覆盖 |

### 16.5 B2-E Integration

| ID | 验收语义 | Verdict | 证据 | 证据边界 / 限制 |
| --- | --- | --- | --- | --- |
| B2E-34 | 最终真实 packed artifact 与 Host/Chromium | PASS | artifact `76848bfd…` / 509,888 B / 120；E3 矩阵；单 artifact 视觉 119 entries | scripted provider；非付费模型 |
| B2E-35 | 普通 Session、第三方及原生 pending interactions 非回归 | PASS WITH EXPLICIT DEFERRED | `m7-nonfusion-approval` 28/0；B1 108/0；visual ordinary Session | TeamBoard = **NOT RUN**（M8-B3 强制验证） |
| B2E-36 | B1 模型菜单、F1、Pause/Resume/Stop/Steering 非回归 | PASS | B1 108/0；m6 pause 43/0、steer 38/0、stop-active 40/0；70/70 model menu | M8A-V10-F1 = CLOSED |
| B2E-37 | Theme/Locale/Viewport/Accessibility 与真实视觉对照 | PASS WITH DEFERRED VISUAL OBLIGATIONS | 视觉矩阵 119 entries / 27 surfaces / 78 measurement rows / 0 deviations；focus ring、dark/narrow、dialog | M8B1-D-F01 与 M8B2-D-F01 未关闭；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED |
| B2E-38 | Incremental 与 Cumulative Changed-code exact 100% ×4 | PASS | 见 §15 | closure run 的 Test Harness 变化已重新封印 |
| B2E-39 | Historical Regression、Formal Coverage、工程门禁、资源清理 | PASS | 见 §15；`verify:all`、compat、lint、typecheck、build、test、pack-check、types:packed、smoke、smoke:packed、docs:check | 历史失败 run 保留 |
| B2E-40 | 文档、证据、决策与 B3 强制义务保持 | PASS | 本文、DEC-B2-01～06、M8B2-D-F01、roadmap / technical design / traceability；Plan 归档 | 不提前标记 M8-B3 授权或开始 |

## 17. 延期整改义务（M8-B3 强制）

| Finding | 状态 | 位置 |
| --- | --- | --- |
| `M8B1-D-F01` Native Control Placement | **OPEN / MANDATORY M8-B3 REMEDIATION** | [m8b1-d-f01-native-control-placement](./m8b1-d-f01-native-control-placement.md)；roadmap；technical design |
| `M8B2-D-F01` Statistics Information Architecture | **OPEN / MANDATORY M8-B3 REMEDIATION** | [m8b2-d-f01-statistics-information-architecture](./m8b2-d-f01-statistics-information-architecture.md)；roadmap；technical design |
| Agent Team TeamBoard | **NOT RUN / MANDATORY M8-B3 VERIFICATION** | roadmap；technical design；本报告 §16.5 |

未关闭前：

```text
Final M8-B UI Acceptance = BLOCKED
G8-03                    = NOT PASSED
```

三项义务不得延期至无明确归属的普通 Backlog。

## 18. 依赖、运行时与范围不变量

- `@deepseek-ai/dsh-client-ui-approval` 仅作为 type-only/source-reference 依赖边界；不 fork 原生 Approval、不 monkey patch、不用 DOM/CSS 隐藏原生 surface。
- Host 仍是唯一授权/持久化权威；client slot 只呈现 Fusion held approval/recovery/plan/stats projection。
- 未修改上游 `deepseek-harness`；未改变 Schema v12 / Wire v2 / Handoff v1；无真实付费 provider traffic。
- Scope audit：557 files / 557 classified / 0 unclassified；product source 98 files、engineering source 54 files；无 manifest/exclusion 修改。
- DSH installed tree 仍为 exact `0.2.2-rc.5`；Project Version `v0.0.0`。

## 19. 最终状态

```text
M8-A                            = CLOSED
M8-B1                           = COMPLETED
Architecture                    = ADR-0037 / MAPPING A

DEC-B2-01                       = APPROVED
DEC-B2-02                       = APPROVED
DEC-B2-03                       = APPROVED
DEC-B2-04                       = APPROVED WITH EXPLICIT REQUIREMENT
DEC-B2-05                       = APPROVED
DEC-B2-06                       = DEFERRED REMEDIATION APPROVED

B2-A Approval                   = COMPLETED / PASS
B2-B Recovery                   = COMPLETED / PASS
B2-C Global Plan                = COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY
B2-D Statistics                 = COMPLETED WITH DEFERRED REMEDIATION
B2-E Integration                = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS

Native Approval Factory         = VERIFIED
Approval Authority              = PRESERVED
Approval Safety                 = VERIFIED
Durable Recovery                = VERIFIED
Recovery Observation            = VERIFIED

Native Todo Authority           = PRESERVED
Fusion Lead todo_write          = NOT PROVIDED BY DESIGN
Native Todo / Fusion Plan       = COMPOSITION VERIFIED
Persistent blocked Projection   = VERIFIED
Simultaneous two-card E3        = NOT CAPTURED / APPROVED EVIDENCE BOUNDARY

Native Statistics Integration   = VERIFIED
Statistics Aggregation          = VERIFIED
Cache Hit Semantics             = VERIFIED
Historical Sidekick Scope       = VERIFIED
Statistics Information Layout   = DEFERRED / NOT FULLY CONFORMANT

Native Lead Authority           = PRESERVED
Sidekick Authority              = PRESERVED
Native Composer                 = PRESERVED
B1 Non-regression               = PASS
M8A-V10-F1                      = CLOSED

Real Host Verification          = PASS
Real Browser Verification       = PASS
Packed Verification             = PASS
Native Visual Evidence          = READY / WITH DEFERRED OBLIGATIONS

Test Execution Gate             = PASS
Suite Completeness              = PASS
Evidence Integrity              = PASS
Formal Baseline Eligibility     = PASS

Incremental Changed-code        = PASS / EXACT 100% ×4
Cumulative M8-B Coverage        = PASS / EXACT 100% ×4
Historical Regression           = PASS
Engineering Verification        = PASS

M8-B2                           = COMPLETED
Maintainer Acceptance           = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS

M8B1-D-F01                      = OPEN / MANDATORY M8-B3 REMEDIATION
M8B2-D-F01                      = OPEN / MANDATORY M8-B3 REMEDIATION
Agent Team TeamBoard            = NOT RUN / MANDATORY M8-B3 VERIFICATION

M8-B3 Technical Readiness       = READY WITH MANDATORY OBLIGATIONS
M8-B3 Authorization             = NOT AUTHORIZED
M8-B3                           = NOT STARTED

M8-C～G                         = NOT STARTED
M9                              = NOT AUTHORIZED

Final M8-B UI Acceptance        = BLOCKED
G8                              = NOT RUN
G8-03                           = NOT PASSED

DSH                             = 0.2.2-rc.5
SQLite Schema                   = v12
Projection Wire                 = v2
Handoff Contract                = v1
Project Version                 = v0.0.0
```

## 20. 结论

M8-B2 implementation evidence = **COMPLETE**；Maintainer Acceptance = **ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**。该签收不关闭 **M8B1-D-F01**、**M8B2-D-F01** 或 **TeamBoard**，不构成 G8-03、最终 M8-B UI acceptance、真实模型行为或发布 readiness 已通过。M8-B3 = **NOT AUTHORIZED / NOT STARTED**。
