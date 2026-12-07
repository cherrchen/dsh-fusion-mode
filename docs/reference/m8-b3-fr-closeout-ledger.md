# M8-B-FR-Closeout Ledger — Final Safety Closure, Acceptance & Commit

本轮为 **M8-B-FR-Closeout — Final Revalidation & Acceptance**（2026-12-07，维护者授权），不是新 Milestone，不新增 M8-B3-R5，不新增产品功能。固定账本 COE-01～32 来源：维护者 FR-Closeout 授权；[ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) §7 登记 DEC-B3-19；执行计划为 [M8-B3 completed plan](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) 的 FR-Closeout 节。FRE-01～32、R4E / R3E / R2E / B3E 历史账本保留为历史，不视为本轮结果。

**最终状态（2026-12-07）**：Final M8-B UI Acceptance = **ACCEPTED**（维护者最终视觉审查）；M8-B-FR-Closeout / M8-B3 / M8-B = **COMPLETED**；M8B1-D-F01 / M8B2-D-F01 整改义务 = **CLOSED**（按维护者批准的替代方案）；M8-C Readiness = **READY**；M8-C～G = **NOT STARTED**；G8 = **NOT RUN**，G8-03 = **NOT PASSED**；M9 = **NOT AUTHORIZED**；Project Version = `v0.0.0`。

**Verdict 词汇**：PASS / PASS WITH EQUIVALENT SAFETY EVIDENCE / PASS WITH RECORDED LIMITATIONS / RETAINED WITH JUSTIFICATION / SUPERSEDED / NOT APPLICABLE / NOT RUN / FAIL。PASS WITH EQUIVALENT SAFETY EVIDENCE 表示维护者冻结的等效验证策略（§2.1）已被采用：原始物理路径不可达，但真实运行事实 + 生产 fence/handler + 既有 guard 证据共同证明同一安全义务；绝不把“不可达”伪装成“真实交付后拒绝”。RETAINED 表示合同与受影响生产路径未变、原 artifact/source 可追溯且当前 impact analysis 明确，不等于本轮重跑。未实际执行的安全门禁不填写 PASS。

## 入口身份（Entry preservation）

- `main` @ `4f7f9477e063033cb6eb831df0997572d66b28c2`；入口工作树保留 FR 生产实现、失败记录与全部历史证据。
- R4 packed artifact `3e2089fe6956b3f8496aaef5728cdebed1142272e1560132d2324b5fb4328c28`（537,709 B / 121 members）= 历史保留。
- FR packed artifact `0a95d96d25b7e64390bd2b53b6eac8b16a55bff2739e0ba982dd883f8575d91a`（538,941 B / 121 members）= 历史保留。
- FR-Closeout 第一候选 `cecf9d0c3ecd9339973fbe0488db0d8d87df123b5c8d5b257174ff22ab98944c`（541,535 B / 122 members）= 本轮前序候选，历史保留；其 capability/crash/visual 证据均为历史，不作为最终候选证据。
- Accepted Baseline SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（run `caa03602-b465-453f-a352-ac8f347dba6a`）；本轮实际复核未变，不重设、不重接受。
- FR historical objects：11 项原始对象在 [FR Historical Object Ledger](./m8-b3-fr-historical-object-ledger.md)；R4 精确翻译结论保留。
- 当前唯一权威候选、formal run 与真实 lane 绑定见 §统一候选。

## 冻结决定的本轮执行边界

- **A. 等效安全验证**：CO-S03 / late Sidekick completion 与 lock-revoked 允许按“真实不可达事实 + 生产 fence/handler + 复用既有 guard”闭合，但必须诚实标注 equivalent；不得伪造原始路径。
- **B. Lock / authority fencing**：复用已验证的 single-writer lock / ownership / fencing 合同；明确新增路径未绕过该 guard；新窗口补测。
- **C. Native manual queue send**：该“第二个 release 入口”在当前原生版本不存在，正式撤回为 **N/A / WITHDRAWN / NOT PROVIDED**。
- **D. Native Subagent restriction**：M8-B 内 Lead 永久禁止、Sidekick 禁止、Host-owned Sidekick creation 保留、普通 Native Session / Agent Team 不变、未来 Sidekick subagent = DEFERRED；Native Subagent UI 研究 = WITHDRAWN / NOT REQUIRED。
- **E. 现有合同不变**：FALLBACK_EXPLICIT_FUSION_STOP；Queue 合同保持（Global Stop 保留独立排队 occurrence；新的可信 Native Send 统一释放 pending occurrence；不重建 Fusion-owned Queue）。

## 固定 COE-01～32 账本

| ID | 验收 | 当前 Verdict | 证据 / Oracle / 限制 |
| :--- | :--- | :--- | :--- |
| COE-01 | FR candidate 与历史证据保留 | **PASS（RECORDED）** | R4 / FR / 第一候选 artifact、sealed run、失败 lane 与工作树均保留；无 reset/discard |
| COE-02 | DEC-B3-19 正式登记 | **PASS（RECORDED）** | [ADR-0038 §7](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) |
| COE-03 | Lead Native Subagent 永久封禁 | **PASS** | 当前候选 `2656ad2c…` 真实 packed Host 的 capability lane **113/113**；SA-01/03/04 请求仅 `run_code`、PTC SDK 无禁止键、直接/间接调用被 Host 以 DEC-B3-19 文本拒绝、0 child creation；证据 `.work/m8-b3/fr-closeout/capabilities/2026-12-07T13-37-41-897Z/`；限制：lane 另记 `SA-12-plugin-reload` = NOT RUN（in-process unload/reinstall 未演练，限制以独立 Host restart 证明） |
| COE-04 | Sidekick Native Subagent 当前封禁 | **PASS** | 同 lane SA-02/05/06：Sidekick 请求仅 `run_code`、程序与直接调用均拒绝、无 child |
| COE-05 | Model capability filtering | **PASS** | 同 lane SA-01/02/05：Lead/Sidekick 请求 `options.tools == ["run_code"]`，SDK 文本无禁止键；native test 同证 |
| COE-06 | Host execution rejection / PTC | **PASS** | 同 lane SA-03/04/05/06：PTC 程序与 raw direct `subagent` 均被拒（拒绝文本可见、无 dispatch、无 child、durable 0 副作用） |
| COE-07 | Fusion lawful Sidekick creation 保持 | **PASS** | 同候选 `e2e:m4:headless` **118/118** + Interrupt lane **35/35**（含 resume 续接） |
| COE-08 | Ordinary Native Subagent 最小非干扰 | **PASS** | 同 lane SA-09/10：普通标准 Session 仍见并成功调用 `subagent`、真实 child Session 运行、无 Fusion 拒绝；与活动 Fusion 域共存不受影响 |
| COE-09 | Native Subagent UI research supersession | **SUPERSEDED** | ADR-0038 §7.3；Fusion Native Subagent UI = WITHDRAWN；Workbench/Resize/Catalog/Aside = NOT REQUIRED/CLOSED；历史 timeout 证据保留 |
| COE-10 | 真实 Lead Host / Provider in-flight SIGKILL | **PASS** | 同候选 crash lane：S01-A 真实 Host PID 60835 → 父进程实际 SIGKILL（exit signal=SIGKILL/code=null）→ 同 HOME restart PID 60864；provider 4→4（无旧请求重放）→ 新 send 后仅 1 个新请求；UserTask 同 ID active、epoch 不变、crashed turn 以 interrupted 关闭且无 assistant；证据 `.work/m8-b3/fr-closeout/crash/2026-12-07T13-24-44-961Z/S01-A` |
| COE-11 | 真实 Sidekick execution crash safety | **PASS** | S01-B 真实 Host PID 60906 / SIGKILL；重启 PID 60946 后 activation→uncertain、batch→cancelled、domain uncertain、owner cleared、recovery case awaiting-user；无 Sidekick 请求重放、无伪造 completion/acceptance；28 checks |
| COE-12 | Service-level Queue admission / release crash | **PASS** | S01-C 真实 Host PID 61000 / SIGKILL；重启 PID 61032 后 queue 存续但不自动授权，仅新可信 send 后按原生 FIFO 领取，C2 不重放、无 acceptance；28 checks |
| COE-13 | Stop / Claim / Admission races | **PASS（WITH RECORDED LIMITATION）** | S02 同候选真实 Host PID 61076、27 checks PASS（两次 trusted `/fusion stop`、FIFO/claim/epoch/无伪造 acceptance）；已执行顺序子集不逐项标注为 S02-A～F 全矩阵，按限制记录 |
| COE-14 | Late Sidekick completion | **PASS WITH EQUIVALENT SAFETY EVIDENCE** | 维护者冻结策略 2.1.A 实际采用：S03 真实 Host PID 61154 中旧 Sidekick provider stream 在 release 前被真实 Host cancellation 关闭（classification=`stream-closed`，dispatchObserved=false，late dispatch 未发生）；Stop 已撤回代际（Stop epoch 3、activation epoch 2 `uncertain→cancelled`、batch `cancelled`、owner=null）；无伪造 complete handoff / acceptance；随后唯一可信新 send 以 `stoppedEpoch 3` 精确 admit 一次，最终 epoch 5 `lead-active`、同一 UserTask ID 保持 active。生产 fence/handler 与既有 guard 证据：`tests/native/m7-role-isolation.spec.ts`（Pause 撤回代际后拒绝 late approval）、`tests/native/m7-pf.spec.ts` / `m7-sidekick-input-isolation.spec.ts`（Stop latch 不被后续输入清除）、visual A-08（Stop 后 queue 保留且 0 自动 provider 请求）。**结论不把不可达伪装为“真实交付后拒绝”**；S03-AFTER-NEW-SEND 同物理限制 |
| COE-15 | Authorization failure / lock / unload | **PASS WITH EQUIVALENT SAFETY EVIDENCE（含 NOT RUN 精确窗口）** | S04-DUP PASS（真实 Host PID 62849，14 checks：同一 requestId 重放 4 次仅 1 request/1 user message/1 user task/0 admission）；S04-LOCK PASS（真实 Host PID 62893，18 checks：外部 SQLite writer 造成 `database is locked` → 无 provider request、无 admission、Stop latch 保留、锁释放后合法重试成功、无伪造 acceptance）。**S04-LOCK-REVOKED = N/A / NOT PROVIDED**（无公开 headless/seam 撤销 writer lock）；等效闭合复用已验证的 single-writer lock / ownership / fail-closed 合同（M2/M3 writer lock + `e2e:m5:lock` 真实跨进程 33/33 + S04-LOCK），queue admission / release 写入走同一事务、未绕过该 guard。**S04-UNLOAD = NOT RUN**（无法在保留 in-Host driver 的同时观测 unload 后续状态）；最小合法生命周期验证 = `m7-uninstall` 本轮最终重跑 **159/159 PASS**（archive 97/97，1 N/A；pending-approval 卸载/重装/重启不重放旧审批）。**修正记录**：首轮 155/159 的 4 项 archive-restore 失败经复核为旧 harness 查询已被 Status Dock 整改删除的 `[data-fusion-controls]`/`data-fusion-online` 钩子，不是原生限制或历史既有失败；历史保留证据（CMRR-CC、M8-B2 final）均为 159/159。已在 `scripts/e2e/drive-m7-archive.mjs` 改为当前产品接缝 `[data-fusion-panel][data-fusion-offline]` 并重跑通过；该修正只改测试 oracle，不改产品源码或 packed 候选 |
| COE-16 | Unknown Effect no replay | **PASS** | S01-A/B/C 证明 in-flight 请求/activation 崩溃后不重放且保守（interrupted/uncertain/cancelled）；S04-DUP 证明 replay 不产生第二 occurrence；S04-LOCK 证明存储失败 fail-closed 且不伪造效果 |
| COE-17 | Interrupt stale assertions correction | **PASS** | `scripts/e2e/drive-m7.mjs` + `scripts/e2e/cmrr-targeted-scenarios.mjs` 验证当前产品合同（无常规 Pause/Resume、Status Dock、独立 Stop、Composer、Interrupt 身份保留）；DEC-B3-05/10 supersession 见 ADR-0038 |
| COE-18 | Interrupt runner actual PASS | **PASS** | 同候选 `M7_SCENARIO=tc-pause node scripts/e2e/m7-web.mjs` = **35/35 PASS，exit 0**；证据 `evidence/cmrr-cc-tc/tc-pause`、日志 `.work/closeout/logs/interrupt-tc-pause-4.log`；历史失败记录保留 |
| COE-19 | Remaining Stop matrix closure | **PASS WITH RECORDED LIMITATION** | 同候选真实 Stop 证据：S02（两次 trusted Stop）、S04-LOCK（Stop latch 保留）、visual A-06～A-10（焦点/中断/停止/Composer/队列保留/零自动请求）；不宣称逐状态全组合矩阵 |
| COE-20 | Seven Handoff / Sidekick creation regression | **PASS** | 同候选 `e2e:m4:headless` 118/118（delegate/complete/continue/acceptance）与 Interrupt lane 35/35；handoff UI 本轮仅呈现层重做（保留 durable identity/kind/phase 与 native DisclosureRow），语义回归由 unit/native 测试与 24 张 CURRENT 视觉证据覆盖 |
| COE-21 | Queue / UserTask targeted regression | **PASS/RETAINED** | S01-C / S02 / S04-DUP / S04-LOCK 本轮真实重跑覆盖 admission/queue 边界；Queue release/Continue A/New B 合同与 R4 证据保留（生产 queue 事务本轮未改）；visual A-08 证明 Stop 后 queue 保留且不自动释放 |
| COE-22 | Native Session / Agent Team non-interference | **PASS** | capability SA-09/10（真实普通 Session 原生 subagent）+ visual phase C（普通 Session 无 Fusion 表面、原生 Goal/Todo/Composer 正常）；TeamBoard 114/114 为历史保留证据（本轮未触碰 TeamBoard 路径） |
| COE-23 | Goal / Plan / Status / Queue coexistence | **PASS（PROVEN NATIVE CONSTRAINT）** | 同候选真实 rc.5 Host + Chromium：Goal+Plan+Status+Queue 同 Fusion Session 不可达，由同 run 四重证据证明；可达组合 Plan+Status+Queue+Composer（Stop 后 + native Todo）全量断言；原生 Goal 在普通 Session 实拍 |
| COE-24 | Representative visual matrix | **PASS / MAINTAINER ACCEPTED** | 同候选真实 Chromium **109 checks / 0 failed / 0 NOT RUN**（24 张 CURRENT 截图，新增 Hero 关闭/打开/窄窗暗色、handoff delivered、approval/completed status）；HTML index `evidence/m8-b3/fr-closeout-review/index.html`（identity/状态/Locale/Theme/Viewport 标注）；Cleanup VERIFIED_CLEAN。Final M8-B UI Acceptance = **ACCEPTED（维护者，2026-12-07）**；G8-03 不因视觉签收自动通过 |
| COE-25 | Historical PASS without exceptions | **PASS** | formal-8（run `ccc060b9-028b-4b27-b713-76104cdb717b`）`check.mjs`：**PASS**，0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 raw 全部精确映射（exactHistoricalMappings=11，acceptedInvalidHistoricalAnchors=0）；仅 `scope-policy-additive-change`（新增已注册 scenario drivers，合法） |
| COE-26 | Accepted Baseline unchanged | **PASS（CHECKED）** | 入场与实际复核 SHA-256 均为 `38f2d170…`；未重设 Baseline |
| COE-27 | Incremental / Cumulative exact 100%×4 | **PASS** | 同一 sealed run `ccc060b9…`：Incremental `4f7f9477…` = **CLEAN 100%×4**（1596/1596 stmts、1499/1499 branches、272/272 functions、1267/1267 lines）；Cumulative `01ebeae7…` = **CLEAN 100%×4**（2277/2277、2088/2088、411/411、1810/1810）；unverified 0 |
| COE-28 | Formal sealed run / four gates | **PASS** | runId `ccc060b9-028b-4b27-b713-76104cdb717b`（`.work/m8-b3/fr-closeout/formal-8`）：117 files / 1183 tests = 1182 passed / 1 skipped / 0 failed；test execution、suite completeness、evidence integrity、formal baseline eligibility **四门 PASS**；manifest `status=sealed`。formal-6（`729ce5a5…`）与 formal-7（`e66ea645…`）分别为 archive harness 与 macOS CI 超时修正前的 sealed 记录；formal-8 的 harness fingerprint 因显式 60 s 测试预算变为 `dc4c2e62…`，product/engineering/coverage identity 不变；formal-4（sandbox 阻断 `ps`）与 formal-5（hero onClose 未覆盖）失败记录保留，不用于通过 |
| COE-29 | Engineering verification | **PASS** | `pnpm verify:all` EXIT 0（lint 0 errors / typecheck / build / test / compose+packed smoke / pack:check / types:packed / smoke:packed）；`compat:check` / `docs:check` / `coverage:scope --audit` / `git diff --check` 全部 PASS |
| COE-30 | Unified reproducible packed candidate | **PASS** | 生产冻结后两次独立 `pnpm pack` 字节一致：**SHA-256 `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`，543,027 B / 122 members**；`.work/m8-b3/fr-closeout/final-candidate-3/pack-identity.json`；`verify:all` 重建后与提交前复包仍完全一致（archive harness 修正不进入 tarball） |
| COE-31 | Documentation / evidence / cleanup | **PASS（RECORDED）** | closeout ledger/report、FR final report、evidence index、UI matrix/conformance、technical design、roadmap（zh/en）、AGENTS 已同步且 `docs:check` 0/0；全部 lane 的 Host/Chromium/端口清理均报告 VERIFIED_CLEAN；失败 run 与历史证据保留在 `.work` |
| COE-32 | Final acceptance and commit readiness | **PASS / COMMITTED / PUSHED** | 维护者最终视觉签收 = ACCEPTED；本地 Commit 与 `origin/main` Push 已按 2026-12-07 授权执行；未 tag / Release / publish；项目版本 `v0.0.0` |

## 统一候选（Revalidation 后记录）

| 项 | 值 |
| :--- | :--- |
| Product source fingerprint | `89227fcdc107fea375c797859c49eec54e53d072d69ef69eacdda3a19fde69aa` |
| Engineering source fingerprint | `13e8dfa745b6f1e29e5f20dc430350225133e3f3893b23ee9df4403df69108f6` |
| Coverage source fingerprint | `3df79d09d5dd29fcb78be31eec3bccd22995345d066d4c77bf4da08f782a9031` |
| Test harness fingerprint | `dc4c2e62329086b82e46eaa2364c170690eb1a9959922eb62a798c24da3dbfe8` |
| Scope manifest / policy / resolved | `87db392f…` / `52b0dc21…` / `1fbc2d06…` |
| Coverage configuration / lockfile | `5067f9c3…` / `656e6b19…` |
| Sealed runId | `ccc060b9-028b-4b27-b713-76104cdb717b`（formal-8；formal-6 `729ce5a5…` 与 formal-7 `e66ea645…` 保留为修正前记录） |
| Formal Historical | PASS（0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact mappings） |
| Incremental / Cumulative | CLEAN 100%×4（1596/1499/272/1267；2277/2088/411/1810） |
| Engineering gates | `verify:all` EXIT 0（117 files / 1183 tests：1182 passed / 1 skipped）；lint 0 errors / 0 warnings（visual driver 的 finally 控制流已修正）；快速门禁全 PASS |
| Packed SHA-256 | `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6` |
| Bytes / Members | 543,027 / 122 |
| 真实安装 lane | capability 113/113（SA-01～10/12～14；SA-11 NOT RUN）、crash 7-case（S01-A/B/C、S02、S04-DUP、S04-LOCK PASS；S03 NOT RUN/equivalent）、visual 109/109 ACCEPTED（24 shots）、Interrupt 35/35、M4 headless 118/118、m5 lock 33/33、m7-uninstall **159/159**（archive 97/97，1 N/A），均绑定该 identity 或同一 build |
| 双 pack 可复现 | YES（pack-a 与 pack-b 字节一致；`verify:all` 后与提交前复包仍一致） |
| Real install | `dsh plugin add` 真实隔离 HOME 安装，插件路径在仓库外 |

## UI 整改（本轮产品变更）

| 面 | 整改 | 证据 | 签收 |
| :--- | :--- | :--- | :--- |
| Hero 模式选择器 | 去掉 Fusion 自有“模式/胶囊”皮肤，改为 shipped rc.5 `AgentPresetSeat` 的精确视觉/交互映射：16px 模式图标 + 13/20/500 标签 + 14px chevron；28px 高、0 8px 内边距、`--dsw-radius-sm`、透明底、hover/`[aria-expanded]` 用原生 hover token、标签省略号收缩、菜单为“名称 13/20 + 描述 12/16”两行、anchor min-width 54；不再出现第二套组件观感 | visual `B-00` / `B-00b` / `B-00c`（zh/en、light/dark、1440/390）；checks `hero.closed-native-seat` / `hero.menu-native-rows` / `hero.narrow-en-dark-open`；unit `tests/unit/m8-b3-fr-hero-seat.spec.tsx` | **ACCEPTED** |
| Sidekick 交接报告块 | 删除带边框的自制卡片与“验收由主导智能体独立决定”长句；改为单条原生 `DisclosureRow`（24px，图标 14 + 标题 13/24 + 圆点分隔 + 交付状态 13/20），摘要仍在该行的 disclosure 内容中；标题“协作智能体已完成 / Sidekick completed”，状态“已交付 / delivered”；保留 durable handoff identity/kind/phase | visual `B-03b`；checks `handoff.delivered-native-row` / `handoff.delivered-durable-identity`；unit `tests/unit/m8-b2-native-surface-matrix.spec.tsx` | **ACCEPTED** |
| Fusion Status Dock | 从“融合 • 状态文字”的裸文本行改为原生 Todo/Queue 行语言：16px 图标 + “融合”13/24/500 primary + 状态 13/20/400 tertiary + 右端 ghost Stop；body 6/12、gap 8、header gap 10，去掉 StateDot 语义；不新增 Pause/Resume，保留唯一显式 Fusion Global Stop | visual `A-02`（运行）/ `A-07`（中断）/ `A-08`（停止）/ `B-02`（等待审批）/ `B-03`（任务完成）；checks `status.running-native-row` / `status.interrupting-native-row` / `status.stopped-native-row` / `status.waiting-approval-native-row` / `status.completed-native-row` | **ACCEPTED** |

## 关闭的延期整改义务（2026-12-07）

| Finding | 原义务 | 关闭依据 |
| :--- | :--- | :--- |
| **M8B1-D-F01** Native Control Placement | 旧 `[Pause/Resume] [Global Stop] [Native Send]` 严格相邻整改 | 旧义务由 DEC-B3-05 取代；DEC-B3-10 批准 **FALLBACK_EXPLICIT_FUSION_STOP**，唯一显式 Fusion Global Stop 保留在合法 `conversation.input.dock` Status 区域，原生 Composer/Editor/Draft/Attachment/SubmitMachine/Steering 保持；维护者最终视觉签收 = ACCEPTED。**未归类为 Unavoidable Upstream Limitation** |
| **M8B2-D-F01** Statistics Information Architecture | 统计双入口的最终信息架构 | DEC-B3-11 批准 **FALLBACK_C**：Lead 保留原生 Activity/Usage/ContextMeter，仅增加单一 Fusion 胶囊，Dialog 使用 Overview/Lead/Sidekick 互斥页面；维护者最终视觉签收 = ACCEPTED；既有聚合、去重、Unknown/Partial、Cache Hit 与非干扰合同保持 |

## 未关闭项（诚实清单）

- **COE-14 的原始物理路径（S03 late completion 真实交付后拒绝、S03-AFTER-NEW-SEND）= NOT RUN**：Host cancellation 在 release 前关闭迟到 stream，headless 无法制造 stale dispatch；按维护者冻结的等效策略记 **PASS WITH EQUIVALENT SAFETY EVIDENCE**，未冒充原始路径。
- **S04-LOCK-REVOKED = N/A / NOT PROVIDED**：无公开 seam 撤销 plugin writer lock；等效复用 single-writer lock / ownership / fail-closed guard（M2/M3 + `e2e:m5:lock` 33/33 + S04-LOCK）。
- **S04-UNLOAD 精确 headless 观测 = NOT RUN**：无公开 loader disposal 路径；最小合法生命周期以 `m7-uninstall` 真实重跑补充（159/159，1 N/A）。
- **能力 lane SA-11 / SA-12-plugin-reload = NOT RUN**：不在 brief 内 / in-process unload-reinstall 未演练；独立 Host restart 已证 rehydrate 限制。
- **G8 = NOT RUN，G8-03 = NOT PASSED**：最终 M8-B UI Acceptance 是 M8-B 产品签收，不等同于 G8 正式验收运行。
- **Commit / Push = EXECUTED**：本地 commit 与 `origin/main` push 已按授权执行；未 tag / Release / publish，未进入 M8-C+ 或 M9。
