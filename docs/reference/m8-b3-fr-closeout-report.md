# M8-B-FR-Closeout — Final Report（2026-12-07，Final Revalidation & Acceptance）

**MAINTAINER ACCEPTED / COMMITTED / PUSHED.** 本轮为维护者授权的 `M8-B-FR-Closeout`（Final Revalidation & Acceptance）：不是新 Milestone，不新增 M8-B3-R5，不新增产品功能。固定账本 = [m8-b3-fr-closeout-ledger.md](./m8-b3-fr-closeout-ledger.md) 的 COE-01～32。维护者已完成最终视觉审查并正式接受当前 M8-B UI 实现（Hero 模式选择器、Sidekick Handoff 报告块、Fusion Status Dock 三项整改均 ACCEPTED），授权在有限核查后执行本地 Commit 与 `origin/main` Push。本报告记录实际执行的证据；未执行的安全门禁不填写 PASS，已接受的原生限制与 NOT RUN 项全部保留。

## A. 总体判定

- 唯一权威候选：packed SHA-256 `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members；双 pack、`verify:all` 后复包与提交前复包均字节一致）。
- 唯一权威 formal run：`ccc060b9-028b-4b27-b713-76104cdb717b`（`.work/m8-b3/fr-closeout/formal-8`），四门 PASS；Incremental / Cumulative 均 CLEAN exact 100%×4；Historical PASS（0/0/0/0，11 精确映射）。formal-6（`729ce5a5…`）保留为 archive harness 修正前的 sealed 记录，两者 source / engineering / coverage identity 相同。
- 适用 engineering gates 全 PASS；真实 packed Host / Chromium lanes 全部绑定该候选（或同一 build）。
- 三项 UI 整改完成并通过维护者最终视觉签收；Final M8-B UI Acceptance = **ACCEPTED（2026-12-07）**；M8-B3 = **COMPLETED**、M8-B = **COMPLETED（含已记录限制）**；M8B1-D-F01 / M8B2-D-F01 的整改义务按维护者批准的替代方案关闭；G8 未运行，G8-03 保持 **NOT PASSED**。
- Commit / Push = **EXECUTED per maintainer authorization（2026-12-07）**；commit 身份由 Git 历史记录，本文不在同一提交内自引用 SHA。

## B. Runtime Safety（真实 Host / Provider SIGKILL 与竞态）

**状态 = 同候选 7-case lane：S01-A/B/C、S02、S04-DUP、S04-LOCK PASS；S03 = NOT RUN（物理不可达，按等效安全策略闭合）；S03-AFTER-NEW-SEND、S04-LOCK-REVOKED、S04-UNLOAD = NOT RUN / N/A（如实记录）。** 权威 run：`.work/m8-b3/fr-closeout/crash/2026-12-07T13-24-44-961Z/`（run-report verdict `PASS WITH NOT RUN`）。

- **S01-A / S01-B / S01-C = PASS**：真实 Host child PID 60835 / 60906 / 61000；父进程实际 SIGKILL（exit `signal:SIGKILL`, `code:null`）；同 `DSH_HOME` restart PID 60864 / 60946 / 61032。S01-A：provider 4→4（无旧请求重放）→ 新可信 send 后仅 1 个新请求；UserTask 同 ID 保持 active、epoch 不变、crashed turn 以 interrupted 关闭且无 assistant。S01-B：activation→uncertain、batch→cancelled、domain uncertain、owner cleared、recovery case awaiting-user，无 Sidekick 请求重放、无伪造 completion/acceptance。S01-C：surviving native queue 不自动授权，仅新可信 send 后按原生 FIFO 领取，C2 不重放、无 acceptance。
- **S02 = PASS（27 checks）**：真实 Host PID 61076；两次 trusted `/fusion stop`；epoch 递增、admission 覆盖全部 pending id、Q1→Q2 FIFO、已 claim 的 Q3 被 Stop 中止且不重放、无伪造 acceptance。限制：未逐项标注 S02-A～F 全顺序矩阵。
- **S04-DUP = PASS（14 checks，PID 62849）**：同一 requestId 重放 4 次仅 1 request / 1 user message / 1 user task / 0 admission。
- **S04-LOCK = PASS（18 checks，PID 62893）**：外部 SQLite writer 造成 `database is locked` → fail-closed（无 provider request、无 admission、Stop latch 保留），锁释放后合法重试成功，无伪造 acceptance。
- **S03 / late Sidekick completion = PASS WITH EQUIVALENT SAFETY EVIDENCE（原始路径 NOT RUN）**：真实 Host PID 61154。旧 Sidekick provider stream 在 release 前被真实 Host cancellation 关闭（`stream-closed`，`dispatchObserved=false`，无 late dispatch）；Stop 已撤回代际（Stop epoch 3、activation epoch 2 `uncertain→cancelled`、batch `cancelled`、owner=null），无伪造 complete handoff / acceptance；随后唯一可信新 send 以 `stoppedEpoch 3` 精确 admit 一次，最终 epoch 5 `lead-active`，同一 UserTask ID 保持 active。生产 fence / stale-result guard 证据：`tests/native/m7-role-isolation.spec.ts`（Pause 撤回代际后拒绝 late approval）、`m7-pf.spec.ts` / `m7-sidekick-input-isolation.spec.ts`（Stop latch 不被后续输入清除）；visual A-08 证明 Stop 后 queue 保留且 0 自动 provider 请求。**不把不可达伪装为“真实交付后拒绝”。**
- **S04-LOCK-REVOKED = N/A / NOT PROVIDED + 等效闭合**：无公开 seam 撤销 plugin writer lock；复用已验证的 single-writer lock / ownership / fail-closed 合同（M2/M3 + `e2e:m5:lock` 真实跨进程 **33/33** + S04-LOCK）；queue admission / release 写入走同一事务，新增路径未绕过该 guard。
- **S04-UNLOAD = NOT RUN（精确 headless 观测）**：无公开 loader disposal 路径在保留 in-Host driver 的同时观测 unload 后续状态；最小合法生命周期验证以 `m7-uninstall` 真实重跑补充（**159/159 PASS，archive 97/97，1 N/A**）。
- **Archive-restore harness 修正（提交前核查发现并修复）**：FR-Closeout 首轮 `m7-uninstall` 记录 155/159，4 项 archive-restore 断言返回 `null`。复核确认历史保留证据（CMRR-CC、M8-B2 final）为 **159/159 PASS**，因此该 4 项不是既有原生限制，而是本轮已批准的 Status Dock 重做删除了 `[data-fusion-controls]` / `data-fusion-online` 钩子后，旧 harness 仍在查询已不存在的 DOM 属性。产品安全断言（无重放、旧审批不可决、无陈旧 archived notice、stop-and-archive 语义、恢复后 paused 相位）在同一 run 内全部 PASS。已在 `scripts/e2e/drive-m7-archive.mjs` 将就绪探针改为当前产品接缝 `[data-fusion-panel][data-fusion-offline]`，重跑真实 packed Host lane = **159/159 PASS**（日志 `.work/closeout/logs/e2e-uninstall-4.log`）。该修正只触及测试 oracle，不改变产品源码或 packed 候选。

## C. Native Subagent Restriction（DEC-B3-19）

- **已登记**：[ADR-0038 §7](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md)：Lead 永久禁止、Sidekick 在 M8-B 禁止、Host-owned Sidekick creation 保留、普通 Native Session / Agent Team 不变、未来 Sidekick = DEFERRED；Native Subagent UI 研究 = WITHDRAWN / NOT REQUIRED。
- **实现**：`packages/host/src/native-capabilities.ts`（精确 rc.5 禁止工具集合、scope deny list、execution denial）与 `packages/host/src/service.ts`（Fusion-role Agent 创建/重装时安装 Agent-scope restriction；`executionDenial` Layer 2；Host `ctx.subagents` 创建路径不受影响）。
- **真实 packed Host 证据 = PASS（capability lane 113/113）**：当前候选真实安装后 SA-01～SA-10、SA-12～SA-14 全 PASS（SA-11 不在 lane brief 内 = NOT RUN）：Lead/Sidekick 请求仅 `run_code`、PTC SDK 无禁止键；Scripted Provider 的 PTC 程序与 raw direct `subagent` 调用均被 Host 以 DEC-B3-19 文本拒绝且无 child/durable 副作用；普通 standard Session 仍成功创建真实原生 child；独立 Host restart 后旧 Lead rehydrate 仍受限制；两 Fusion 域独立受限无泄漏。证据：`.work/m8-b3/fr-closeout/capabilities/2026-12-07T13-37-41-897Z/`。限制：lane 另记 `SA-12-plugin-reload` = NOT RUN（in-process unload/reinstall 未演练；限制以独立 Host restart 证明）。
- **Fusion lawful 调度保持**：`e2e:m4:headless` 118/118；Interrupt lane 35/35（resume 续接同批 Sidekick）。

## D. UI Revalidation（维护者最终签收）

### D.1 Hero 模式选择器 = ACCEPTED（native visual mapping）

- 删除 Fusion 自有“模式/胶囊”皮肤，改为 shipped rc.5 `AgentPresetSeat` 的精确视觉/交互映射：16px 模式图标 + 13px/20px/500 标签 + 14px chevron；按钮 28px 高、`0 8px` 内边距、`--dsw-radius-sm`、透明底，hover 与 `[aria-expanded]` 使用原生 hover token，标签以省略号收缩；菜单行 = “名称 13/20 + 描述 12/16”，anchor min-width 54px。仍是同一 native Menu primitive / agentPresets Remote / Session selection 语义；普通 Native Session 的 preset 选择不变。
- 证据：visual `B-00`（关闭，zh/light/1440）、`B-00b`（打开菜单，zh/light/1440）、`B-00c`（打开菜单，en/dark/390）；checks `hero.closed-native-seat` / `hero.menu-native-rows` / `hero.narrow-en-dark-open`；unit `tests/unit/m8-b3-fr-hero-seat.spec.tsx`（4/4）。

### D.2 Sidekick 交接报告块 = ACCEPTED（native disclosure row）

- 删除带边框的自制卡片与“验收由主导智能体独立决定”长句；改为单条原生 `DisclosureRow`：24px 行、图标 14 + 标题 13/24 + 圆点分隔 + 交付状态 13/20；摘要保留在该行 disclosure 内容中；标题“协作智能体已完成 / Sidekick completed”，状态“已交付 / delivered”。durable handoff identity / kind / phase 与事件归属不变；不再渲染“请 Lead 审核/决定”语义。
- 证据：visual `B-03b`；checks `handoff.delivered-native-row` / `handoff.delivered-durable-identity`；unit 全七类断言无 acceptance 节点、prepared/completed 状态与 tone 正确。
- 审批相关状态：本场景的审批由原生 Approval 卡片呈现（`B-02`，“等待你的审批”），不是 handoff report block；handoff 的 escalate 已在七类生成器与 unit 中覆盖，但本浏览器场景未产生该卡 = 不冒充。

### D.3 Fusion Status Dock = ACCEPTED（原生行语言）

- 从“融合 • 状态文字”的裸文本行改为原生 Todo / Queue 行语言：16px 图标 + “融合”13/24/500 primary + 状态 13/20/400 tertiary + 右端 ghost Stop；body `6px 12px`、gap 8、header gap 10，去掉 StateDot。运行中 / 正在中断 / 已停止 / 等待审批 / 任务完成五态均有实拍与结构断言；不新增 Pause/Resume 常规入口，唯一显式 Fusion Global Stop 保持。
- 证据：visual `A-02` / `A-07` / `A-08` / `B-02` / `B-03`；checks `status.running-native-row` / `status.interrupting-native-row` / `status.stopped-native-row` / `status.waiting-approval-native-row` / `status.completed-native-row`。

### D.4 视觉矩阵总账与签收

- 当前候选真实 Chromium：**109 checks / 0 failed / 0 NOT RUN**，24 张 CURRENT 截图；统一 HTML index `evidence/m8-b3/fr-closeout-review/index.html`；artifact 绑定 `2656ad2c…`；Cleanup **VERIFIED_CLEAN**。
- Goal / Plan / Status / Queue 共存 = PASS（PROVEN NATIVE CONSTRAINT）：不可达组合由同 run 四重证据证明；可达组合 Plan+Status+Queue+Composer（Stop 后 + native Todo）全量断言；原生 Goal 在普通 Session 实拍。
- **Final M8-B UI Acceptance = ACCEPTED（维护者，2026-12-07）。** G8-03 是正式 G8 验收项，不能仅凭本次视觉签收或 Commit 自动通过；G8 整体仍未运行，G8-03 = **NOT PASSED**。

## E. Formal Coverage / Historical / Engineering

- **Formal sealed run = PASS（四门）**：runId `ccc060b9-028b-4b27-b713-76104cdb717b`（`.work/m8-b3/fr-closeout/formal-8`），117 files / 1183 tests = 1182 passed / 1 skipped / 0 failed；test execution、suite completeness、evidence integrity、formal baseline eligibility 全 PASS；manifest `status=sealed`。
- **Incremental changed-code（base `4f7f9477…`）= CLEAN exact 100%×4**：1596/1596 statements、1499/1499 branches、272/272 functions、1267/1267 lines；unverified 0、invalid 0。
- **Cumulative changed-code（base `01ebeae7…`）= CLEAN exact 100%×4**：2277/2277、2088/2088、411/411、1810/1810；unverified 0、invalid 0。
- **Historical = PASS**：0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 raw 全部精确映射；仅 `scope-policy-additive-change`（新增已注册 scenario drivers，合法）。Accepted Baseline `38f2d170…` 未变（SHA-256 复核一致）。
- **Engineering = PASS**：`pnpm verify:all` EXIT 0（lint 0 errors / typecheck / build / test / compose+packed smoke / pack:check / types:packed / smoke:packed）；`compat:check`、`docs:check`（0/0）、`coverage:scope --audit`（0 problems）、`git diff --check` 全 PASS。
- 失败/诊断 run 保留：formal-4（sandbox 阻断 `ps`）、formal-5（hero onClose 未覆盖 → UNCOVERED）、formal-6（archive harness 修正前）、formal-7（macOS CI 超时修正前）；旧候选 `cecf9d0c…` 的 lane 证据作为历史保留，不作为最终候选证据。
- **CI 稳定性修正**：首个 post-push macOS CI run 在 `m8-b3-native-task-decision-queue.spec.ts > keeps queue admission and Stop epochs independent across two Fusion Leads` 触发 30 s 全局超时（ubuntu 同 run PASS，本机 168 ms）。该测试挂载两个真实 Fusion 域与 Stop 边界；为其显式增加 60 s 预算（语义与断言不变），test harness fingerprint 变为 `dc4c2e62…`，重新封印 formal-8。产品源码与 packed candidate 未变。

## F. Real Host / Browser / Packed 摘要

| Lane | 结果 | 证据 |
| :--- | :--- | :--- |
| capability（DEC-B3-19） | 113/113 PASS（SA-01～10、12～14；SA-11 NOT RUN） | `.work/m8-b3/fr-closeout/capabilities/2026-12-07T13-37-41-897Z/` |
| crash / race（S01-A/B/C、S02、S04-DUP、S04-LOCK；S03 equivalent/NOT RUN） | PASS WITH NOT RUN | `.work/m8-b3/fr-closeout/crash/2026-12-07T13-24-44-961Z/` |
| visual（UI 收口） | 109/109 ACCEPTED，24 shots | `.work/m8-b3/fr-closeout/visual/2026-12-07T13-20-52-776Z/`；`evidence/m8-b3/fr-closeout-review/index.html` |
| Interrupt `tc-pause` | 35/35 PASS | `evidence/cmrr-cc-tc/tc-pause`；日志 `.work/closeout/logs/interrupt-tc-pause-4.log` |
| `e2e:m4:headless` | 118/118 PASS | `evidence/m4/e2e-headless`；日志 `.work/closeout/logs/e2e-m4-headless-2.log` |
| `e2e:m5:lock` | 33/33 PASS | `evidence/m3/pf-04-lock/run-2026-12-07T13-29-28-787Z` |
| `m7-uninstall`（最小生命周期） | **159/159 PASS**（archive 97/97，1 N/A）；harness oracle 修正后重跑 | `evidence/m7/uninstall-lifecycle`、`evidence/m7/archive-lifecycle`；日志 `.work/closeout/logs/e2e-uninstall-4.log` |

## G. Retained 证据（明确来源与兼容性）

- TeamBoard 114/114、Recovery browser 44/44、七类 Handoff 主链（历史 FR/R4 run） = **RETAINED**：本轮生产改动仅在 Fusion client 呈现层（Hero 文本/几何、handoff 卡片呈现、status dock 呈现）与 locale 文案；Host 业务、控制、handoff、queue、approval、recovery 路径未变。**逐成员验证**：历史候选 `cecf9d0c…` 与当前候选 `2656ad2c…` 的 tarball 成员只有 `package/lib/client.js`、`package/lib/client.js.map`、`package/lib/types/client/locales.d.ts` 三个成员不同，其余成员（含全部 host/service/bundle patch 与声明）字节一致；因此 Host-only lane 的语义不受影响，UI lane 已全部同候选重跑。
- R4 Queue Release / R3 相关证据 = 历史保留；本轮以 S01-C / S02 / S04 与 visual A-08 覆盖 queue 安全边界。
- 历史失败 run（formal-4/5、旧候选 lanes、旧 Interrupt 失败、archive harness 首轮 155/159）全部保留，不得与 current authority 混写。

## H. Remaining Limitations

- S03 原始物理 late-delivery 路径 NOT RUN（equivalent safety 闭合）；S03-AFTER-NEW-SEND NOT RUN。
- S04-LOCK-REVOKED 无公开 seam（equivalent guard 闭合）；S04-UNLOAD 精确 headless 观测 NOT RUN（以 `m7-uninstall` 真实生命周期补充）。
- 能力 lane `SA-11` 不在 brief 内 = NOT RUN；`SA-12-plugin-reload` 的 in-process unload/reinstall = NOT RUN（独立 Host restart 已证）。
- G8 整体未运行，G8-03 = NOT PASSED；M8-C～G = NOT STARTED；M9 = NOT AUTHORIZED；项目版本 `v0.0.0`。

## I. 维护者最终签收与关闭记录（2026-12-07）

- **Final M8-B UI Acceptance = ACCEPTED**；Hero 模式选择器、Sidekick Handoff 报告块、Fusion Status Dock 三项整改 = ACCEPTED；已批准的等效安全验证策略继续有效；DEC-B3-19 保持；已冻结的产品与架构决定不重开。
- **M8-B3-FR-Closeout = COMPLETED；M8-B3 = COMPLETED；M8-B = COMPLETED（含已记录限制）**；实施计划已从 `docs/plans/active/` 迁入 `docs/plans/completed/`。
- **M8B1-D-F01 = CLOSED**：旧严格相邻义务由 DEC-B3-05 取代，替代方案 DEC-B3-10（FALLBACK_EXPLICIT_FUSION_STOP）已由维护者视觉签收；未归类为 Unavoidable Upstream Limitation。
- **M8B2-D-F01 = CLOSED**：DEC-B3-11（FALLBACK_C）信息架构已由维护者视觉签收；未标记为 FINAL DESIGN 之外的新架构。
- **M8-C Readiness = READY**；M8-C～G 尚未开始，M9 未授权。
- **Commit / Push = EXECUTED per maintainer authorization**；未 tag、未 Release、未发布 npm、未调用真实付费 Provider。
