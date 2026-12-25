# M8-B3-FR Final Revalidation & Acceptance

> **历史入口记录 / SUPERSEDED FOR FINAL STATUS。** 本文件保留 FR 轮次的入口证据与 FRE-01～32 历史账本，不再代表当前权威状态。当前最终状态以 [M8-B-FR-Closeout Final Report](./m8-b3-fr-closeout-report.md) 与 [COE-01～32 Ledger](./m8-b3-fr-closeout-ledger.md) 为准（最终候选 `2656ad2c…`、formal run `729ce5a5…`）；FRE 账本中的 PARTIAL/NOT RUN 项已由 FR-Closeout 的真实或等效证据取代，并逐项记录在 COE 账本中。R4 历史结果见 [R4 report](./m8-b3-r4-final-report.md)，不计为 FR 候选重跑。

**历史状态（FR 轮次，非当前权威）：IN PROGRESS / NOT READY FOR COMMIT。** 本报告记录已执行证据及开放义务，不是维护者签收。冻结架构见 [ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) 与 [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md)。

## 入口、覆盖及原生接缝

- `main` @ `4f7f9477e063033cb6eb831df0997572d66b28c2`，入口 96 条 porcelain、无 staged；R4 packed SHA `3e2089fe6956b3f8496aaef5728cdebed1142272e1560132d2324b5fb4328c28`，537,709 B / 121 members。复算的 source fingerprints 与 R4 manifest `efd21be5-8b5b-4e83-8c92-e743ab0f4afd` 一致；R4 report、patch 与 untracked archive 存在 `.work/m8-b3/fr-entry/`。Accepted Baseline SHA `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`。
- [FR Historical Object Mapping](./m8-b3-fr-historical-object-ledger.md) 保存 11 个原始对象、两端真实 provider 命中及校正依据。FR 的最终 sealed run 必须独立验证，不沿用 R4 例外 verdict。
- 精确 rc.5 release `9bf478edde5b14e6a15d3802a8834bdca83f2d97`：`TodoPanel.module.css`、`GoalBar.module.css` 均使用 Composer clearance 和 4 倍 dock inset；`QueueDock.module.css` outer 扣 2 倍 inset、内边距再扣 2 倍，Queue panel 底部与 Composer 相接；`InputBar` 提供共同的垂直栈。原生 Todo / Goal / Queue 顺序分别为 0 / 10 / 20，Fusion Plan / Status 为 1 / 5。无公开通用 Dock panel，复用公开 `Button`、`Tooltip`、`StateDot` 和既有 Plan 主题几何，不复制完整组件。
- R4 最终 Queue 的 SQLite 记录显示原 UserTask 仍 active、owner 为 Lead、phase 为 `lead-active`；native `session/state` 显示已回到 idle，脚本 Provider 完成回复但未执行任务完成工具。旧文字取自 phase，不是运行证据。FR 用公开 Agent activity、收敛、审批与 Host 确认的任务终态呈现，不改变 Stop authority。

## FR 候选与实测

- 双独立 `pnpm pack` SHA-256 均为 `0a95d96d25b7e64390bd2b53b6eac8b16a55bff2739e0ba982dd883f8575d91a`（538,941 B / 121 members），见 `.work/m8-b3/fr/final-candidate/pack-identity.json`。候选安装使用 `pack-a/dsh-fusion-preset-0.0.0.tgz`。
- Queue run `2026-12-07T09-38-40-785Z`（`.work/m8-b3/r4/queue-probe/evidence/`）：真实安装，浏览器两次可信 Global Stop，新 Composer Send 释放 B/C/D 原生 FIFO，remove 移除 E 不释放、后续新 Send 只执行 F/G；SQLite 确认 admission 绑定与 Continue A 单一 active UserTask。不是 New B 或同次 Release 内任务边界证据。
- 同一个 Queue run 的真实截图与 native `session/state` 分别显示执行中、已停止且仍有 Queue、Native Queue drain 后「任务尚未结束，等待继续」；390px 截图中 Status Dock、Stop 与 Composer 均可见。这个样本不是完整主题、语言、焦点或状态矩阵。
- Queue 边界 run `2026-12-07T09-49-06-304Z`（`.work/m8-b3/fr/queue-boundary/evidence/`）：Continue A 保留原 Task/Plan；第二次 release 内 F 选择 New B、H 在获准的业务 turn 完成 B、G 以原生 FIFO 进入独立新 UserTask。SQLite 证实 A 与其 Plan 取消、B accepted、G 的任务 active，两次 release 仅各有一次 admission。前一次测试把完成工具放进仅允许 task selection 的原生 turn，Host 正确拒绝；其失败证据保留。此 run 同时测得 Plan 与 Status 等宽对齐，并按 Plan → Status → Queue → Composer 顺序排列；没有实测 Goal。
- Queue 正常重启 run `2026-12-07T09-54-34-457Z`（`.work/m8-b3/fr/queue-restart/evidence/`）：Stop 后保留两条 Native Queue ID；真实 Host 正常退出后以同一 DSH Home 启动，同一 Session 仍 stopped、Queue 未重建、Provider 请求数 4→4；可信新 Send 只授权并执行新 occurrence，且 Continue A 复用原 UserTask。此运行不证明异常退出后仍存续的 Queue 行为。
- 无排队的实际 Fusion Stop 运行 `2026-12-07T09-52-01-648Z`（`.work/m8-b3/fr/stop-visual/evidence/`）：可信点击撤回代际，收敛前显示「正在中断」且无重复 Stop；收敛后保持 Composer，Provider 请求 2→2。真实设置切换取得亮/暗、中文/英文与窄窗截图；Tab 可到达唯一 Stop，具可访问名称及可见轮廓。不是 Sidekick/approval/竞态全矩阵。
- 同包 Handoff 主链 `handoff-main` 与 `handoff-forced` 均 PASS：`delegate`、`escalate`、`return_to_batch`、`complete`、`rework` 及 `forced`。第七类 `interrupt` 在 `.work/m8-b3/fr/interrupt-browser-20703/` 验证：真实 `/fusion pause` 与 `/fusion resume` 撤回旧审批、同 Sidekick 同 Batch 新 Activation，唯一 durable Interrupt 与已确认 native effect、Session log、刷新前后卡片同 ID。历史 runner 两条要求 Pause/Resume 按钮存在的断言仍失败；FR 不提供这两个按钮，不作为产品通过证据。该 lane 同时观察到「等待你的审批」「已暂停」「任务已完成」。
- TeamBoard `2026-12-07T09-41-34-138Z`（`.work/m8-b3/revalidation/evidence/`）同包 **114/114**，普通原生基线、Fusion 共存、切换、卸载/重装都复测；没有在 TeamBoard 场景执行 Fusion Stop 竞态。
- 同包 Recovery Browser **44/44**（`.work/m8-b3/fr/recovery-browser/`，含 1 项包身份校验）：真实审批挂起、Host 重启、拒绝陈旧确认、合法确认、刷新及第二次重启；不重放审批或请求。
- 同包 Resize 原始数据与分析见 `.work/m8-b3/fr/resize-native-subagent/resize-summary.json`：普通 Files 与 Fusion Sidekick 右栏量得相同的 `648 → 568 → 568 → 648 → 728 → 648 px`，期间无新增请求；Native Subagent lane A 未找到目录行而超时，不能按外层 runner 的 `COMPLETE` 记作通过。
- 本地视觉入口：`evidence/m8-b3/fr-review/index.html`。`pnpm compat:check` 通过：实际解析的核心 DSH 包、精确 peers、开发 pin 及 allowlist 一致为 `0.2.2-rc.5`，未扩大支持范围。

## 正式覆盖

Sealed run `bb131ba6-bd96-4499-b240-6e8bfade8d13`（`.work/m8-b3/fr/formal-4/`，比较报告 `.work/m8-b3/fr/logs/{historical,incremental,cumulative}-4.json`）。四项资格门均 PASS；114 files，1172 passed、1 skipped、0 failed。Accepted Baseline 原字节不变。Historical verdict **PASS**：raw 11 → exact mappings 11，真实命中 `[424, 109, 109, 18, 9, 9, 9, 9, 9, 9, 9]`；regressions / unresolved unverified / anomalies / exceptions 均 0。历史 scope 146 个文件（145 存续，1 个有证明的删除，0 缺失），policy 只新增两条已有 R4 的 crash driver 声明及对应审计模式，未移除历史义务。

| Changed-code | Statements | Branches | Functions | Lines | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| Incremental `4f7f9477…` | 1554/1554 | 1475/1475 | 260/260 | 1237/1237 | CLEAN exact 100% ×4 |
| Cumulative `21d0272f…` | 2237/2237 | 2064/2064 | 399/399 | 1780/1780 | CLEAN exact 100% ×4 |

Product SHA 指纹 `26ab18d13681ca249a6e7d3d97224e446c2505f46958ea43866028d30fe4e572`；Engineering `13e8dfa745b6f1e29e5f20dc430350225133e3f3893b23ee9df4403df69108f6`；Coverage `7c0d8bac03b4518b277a6b0a689634778cdf90954e74883d2d69e4f85ee9c8fe`；Test harness `be718553e1fe1a9392be9fb2a6d9e736faf421d98c358fb1964207b1a5724179`。完整配置、scope、Git、lockfile 及报告摘要见 sealed manifest。

## FRE 验收账本

`R4` 指保留的旧 artifact；`source` 指源码、fixture 或工程工具证据而非已安装包；未执行的最终候选不填写 PASS。重跑证据以各 runner 的 artifact、native Session、provider capture、durable DB 与清理结果为准。

| ID | 合同 / Oracle | 证据与身份 | Verdict / 阻塞 |
| --- | --- | --- | --- |
| FRE-01 | 入口身份与工作树快照 | R4 tar / manifest 与已核对源指纹，见入口 | PASS / 否 |
| FRE-02 | Manual Queue Send 不存在 | DEC-B3-13 修订；R4 源码审计保留 | NOT APPLICABLE / 否 |
| FRE-03 | 11 项真实源与目标 | Accepted Baseline + R4 provider，见对象账本 | PASS / 否 |
| FRE-04 | 限定校正、非豁免 | `EXACT_OBJECT_MAPPING`；ADR-0039 | PASS / 否 |
| FRE-05 | 唯一对象与真实命中 | 正式 FR 11 项均命中；见 Sealed run | VERIFIED / 否 |
| FRE-06 | 零命中及 identity drift 不放行 | `coverage-historical-mapping.spec.ts`，工程测试 | PASS / 否 |
| FRE-07 | Accepted Baseline 不变 | 入场实际 SHA-256，见入口 | PASS / 否 |
| FRE-08 | 正式 Historical 无例外 | 正式 Historical PASS，0 unresolved / anomalies / regressions / exceptions | VERIFIED / 否 |
| FRE-09 | 精确 rc.5 原生接缝 | release source；见入口 | PASS / 否 |
| FRE-10 | 真实视觉对照 | Queue 实际截图含 Status Dock / Queue / Composer；缺完整对照 | PARTIAL / 是 |
| FRE-11 | 宽度/顺序/对齐 | 两面板桌面 DOM 等宽且同起点；Goal 与多宽度精测待补 | PARTIAL / 是 |
| FRE-12 | 唯一 Stop，原生作用域不变 | Queue Chromium 两次仅命中唯一 Fusion Stop；其余作用域待复验 | PARTIAL / 是 |
| FRE-13 | 状态与 runtime 事实一致 | Queue Chromium 三态与 native state、持久化 UserTask 交叉证实；非全矩阵 | PARTIAL / 是 |
| FRE-14 | Plan / Queue / Goal 共存 | Plan + Status + Queue + Composer 实拍与布局断言；Goal 未测 | PARTIAL / 是 |
| FRE-15 | 主题 / Locale / 窄窗 / 键盘 | 同包亮暗 / 中英 / 390px 实拍，桌面 Tab 焦点可见；尚非全状态矩阵 | PARTIAL / 是 |
| FRE-16 | Q04 New B | 同包 Chromium 真实 New B，原任务与 Plan 被取消 | VERIFIED / 否 |
| FRE-17 | Q06 claim/Stop/release | R4 局部 native harness，最终竞态矩阵未闭合 | PARTIAL / 是 |
| FRE-18 | Q09 late completion | 未绑定同候选的真实迟到 Sidekick 结果 | NOT RUN / 是 |
| FRE-19 | Q16 授权失败、撤回与卸载 | R4 durable failure 测试；其余缺证 | PARTIAL / 是 |
| FRE-20 | Q17 同 Release 的独立任务边界 | 单次 F/H/G admission：选 B、完成 B、打开新的 UserTask；顺序与持久化相符 | VERIFIED / 否 |
| FRE-21 | 原生跨重启 lifecycle parity | 同包真实正常重启不重建、不重放；异常退出及存续 Queue 待验证 | PARTIAL / 是 |
| FRE-22 | 新增持久化 SIGKILL | `2026-12-07T09-50-04-455Z` 生产 Coordinator / SQLite 独立 PID 11/11；未覆盖 service 边界 | PARTIAL / 是 |
| FRE-23 | Native Request 独立进程 SIGKILL | coordinator 结果不代替实际 Provider | NOT RUN / 是 |
| FRE-24 | Explicit Fusion Stop 全矩阵 | R4 Lead + Queue，未覆盖全部状态和竞态 | PARTIAL / 是 |
| FRE-25 | 七类 Handoff，含 interrupt | 七类各自真实身份断言通过；历史 Interrupt runner 的两条按钮断言保留为失败，区分于交付行为 | VERIFIED / 否 |
| FRE-26 | Native Subagent / TeamBoard 非干扰 | 同包 TeamBoard 114/114；Native Subagent 独立 lane 超时 | PARTIAL / 是 |
| FRE-27 | 受影响 B1/B2 非回归 | 同包重复验证 Recovery 44/44；全量 suite 覆盖现有定向用例，非全浏览器矩阵 | PARTIAL / 是 |
| FRE-28 | Statistics / Footer / Workbench | Files/Fusion Sidekick Resize 等效；Native Subagent 对照缺失，Statistics 未全量重跑浏览器 | PARTIAL / 是 |
| FRE-29 | Changed-code exact 100% ×4 | 两条正式基线均 CLEAN，4 个维度均无缺口 | VERIFIED / 否 |
| FRE-30 | 统一 packed artifact | 双 pack 字节一致，见候选身份；已运行的 Queue 绑定该包 | VERIFIED / 否 |
| FRE-31 | 最终视觉证据包 | FR review index 已可审阅，仍缺部分伴随状态及 Goal | PARTIAL / 是 |
| FRE-32 | 文档/证据/清理/提交 | 待复验，未请求签收或授权提交 | PARTIAL / 是 |

## 当前 Q / Crash / Handoff 边界

Q01～Q18 的历史基线及原生证据见 [R4 report §B](./m8-b3-r4-final-report.md#b-queue-release-implementation--verification)。Q04 / Q17 已通过同包实测，Q13 为 N/A；Q06 / Q09 / Q16 和 Q10 异常退出尚未闭合。R4 8/8 保留；新增三项与原八项共 11 次独立 SIGKILL 通过。初次 Oracle 失败运行 `2026-12-07T09-34-09-670Z` 保留。真实 Host 如何处理仍存续的 Native Queue、已提交但尚未释放 Hold 的时窗及在途 Provider 崩溃不能从 coordinator harness 推论。

当前不请求维护者将未执行安全用例当作已接受限制。G8 未运行，G8-03 NOT PASSED，未进入 M8-C～G / M9。

## Commit Readiness

- 已具备：`pnpm verify:all` 全部通过（114 files，1172 passed、1 skipped；compose 与 packed smoke 各 32/32；严格 packed consumer type-check 通过）。验证后独立 pack 与冻结包 SHA-256 完全一致。`pnpm docs:check` 为 0 errors / 0 warnings，scope audit 无问题。日志见 `.work/m8-b3/fr/logs/`。
- 已具备：可复现 tarball、基线与候选证据、正式精准覆盖、已验证的运行路径和视觉样本。
- 仍阻塞：真实 Host/Provider 的 claim/Stop/admission 竞态与异常退出、Sidekick late completion、授权回滚/卸载交错；Native Subagent 三方对照仍未通过，Status/Stop 与 Goal 等最终视觉义务未闭合。
- 未请求最终签收或提交授权。即使工程门通过，也不替代运行安全证据与维护者的最终视觉签收。
