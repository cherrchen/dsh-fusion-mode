# M8B1-D-F01 — Native Control Placement：延期整改 Finding

> 当前状态（2026-12-07，最终）：**CLOSED — DEC-B3-05 取代旧严格相邻义务，DEC-B3-10 替代方案 FALLBACK_EXPLICIT_FUSION_STOP 已实现并由维护者最终视觉签收（ACCEPTED）；本 Finding 按“已批准的替代方案”关闭，不归类为 Unavoidable Upstream Limitation。**
> 建立日期：2026-12-05。关闭里程碑：**M8-B3（2026-12-07）**。
> **旧 DEC-B1-01 严格相邻布局义务与 §1～§7 的历史状态保留为记录；当前产品合同 = ADR-0038 DEC-B3-10（唯一显式 Fusion Global Stop），并已通过 2026-12-07 M8-B UI 签收。G8 整体未运行，G8-03 仍为 NOT PASSED（视觉签收不等同于 G8 正式验收）。**

## 1. 维护者裁决（DEC-B1-01 历史原文；当前目标已被 DEC-B3-10 取代）

维护者**不接受** "Global Stop 与 Native Send 非严格相邻" 作为最终产品设计。当前实现仅允许作为 M8-B1 阶段性生产候选保留；本次授权的是**整改时点延期**，不是产品合同修改或永久豁免。

正式产品目标布局保持：

```text
[Pause / Resume] [Global Stop] [Native Send]
```

- Pause / Resume 与 Global Stop 紧凑组合；
- Global Stop 位于 Native Send 左侧并**严格相邻**；
- Global Stop 与 Native Send 独立可达；
- 保持 Native Send / Steering 行为；
- 保持原生 Composer、Editor、Draft、Attachment、SubmitMachine 与权限选择器。

维护者指出 DSH 原生 Subagent 已存在值得参考的对应控制实现，因此**不得**把当前非相邻布局归类为 Unavoidable Upstream Limitation。

## 2. 当前实际偏差（保留真实证据，不改写）

| 证据 | 值 / 路径 |
| --- | --- |
| 最终 packed Host + Chromium placement run | `evidence/m8-b1-bce/2026-12-05T11-31-31-766Z/`（`fr-placement-boot`，fusion-default final matrix） |
| Pause / Global Stop / Native Send DOM rect | Pause `(941,933,36,28)`、Global Stop `(981,933,36,28)`、Native Send `(1202,928,34,34)`（同一 1440×1000 viewport） |
| Stop → Send 水平间距 | **185 px**（`horizontalGapStopToSend=185`，`overlap=false`） |
| 控件组 / 原生 Model·Effort seat 位置 | Fusion 控件组 `[data-fusion-controls]` `(941,933,76,28)` 位于 `conversation.input.right`；其与 Native Send 之间为原生 Model/Effort seat（rc.5 公开接缝），最终位置证据见 [m8-b1-fr-final-closure-report.md](./m8-b1-fr-final-closure-report.md) §4.1 与 `fr-placement-boot` 观测 |
| 截图 | `evidence/m8-b1-bce/2026-12-05T11-31-31-766Z/fr/fr-placement-boot.png`；历史对照 run `2026-12-05T09-42-42-555Z` 截图保留 |
| 当前功能验证（已通过，不因本 Finding 失效） | Pause/Resume trusted click、Global Stop trusted click、Send 独立可达、Editor/Draft/Keyboard、Native Send/Steering：M6 pause **43/43**、steer **38/38**、stop-active **40/40**（F1-Closure 修复后重跑）；placement checks（pause/stop/send visible、no-overlap、stop-left-of-send、aria-label、send-independent）全部 PASS |

## 3. 合同边界（历史基线；控制布局部分已被 DEC-B3-05 取代）

> 2026-12-06 更新：以下 UI-C04 / UI-04 / UI-05 / UI-24 的旧严格相邻布局义务保留为历史记录，**不再作为当前整改目标**。原生 Composer、Editor、Draft、Attachment、SubmitMachine、Steering、独立可达与真实 Runtime 安全要求继续有效；当前要求见 [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-10 与 §8。

- **UI-C04**（Native Composer Conformance）、**UI-04**（整体 Stop 位于发送按钮左侧）、**UI-05**（Stop 附近紧凑 Pause/Resume）、**UI-24**（Send 与整体 Stop 独立）的原有布局要求在 DEC-B1-01 时期**继续有效，不降低、不修改**；该历史效力已由 DEC-B3-05/10 终结，当前要求见 §8。
- 本 Finding 只延期**整改时点**；不构成对布局合同的豁免，也不构成对任意截图/视觉差异的批准。
- 当前实现可保留为阶段性候选；不得据此把 Native Control Placement 描述为已满足最终设计。

## 4. 旧整改工作包（DEC-B1-01 历史；已由 §8 R3 合同取代，未关闭）

1. 审查精确 **DSH 0.2.2-rc.5** 的原生 Subagent 控制实现：其组件、Slot、Factory、控制权威与布局组合方式，确认真实可复用接缝。
2. **优先通过合法原生接缝**完成正式布局整改，使 Global Stop 与 Native Send 严格相邻，同时保持 Pause/Resume 紧凑、独立可达、Native Send/Steering 与原生 Composer/Editor/Draft/Attachment/SubmitMachine/权限选择器不变。
3. 禁止路线：恢复 Composer Fork、修改上游、Monkey Patch、DOM/CSS 绕过或重新声明原生子 Slot 的 hack。
4. 整改后重新执行真实 Chromium、运行状态、可信用户操作与视觉验证，覆盖 Pause/Resume/Stop/Send/Steering 与普通 Session 非干扰。
5. 关闭条件：维护者基于真实证据进行 **G8-03 视觉签收**；在关闭前：
   - Native Control Placement = **DEFERRED / NOT CONFORMANT**
   - Final M8-B UI Acceptance = **BLOCKED**
   - G8-03 = **NOT PASSED**

## 5. 对 M8-B1 的影响与旧关闭条件（历史；R3 当前关闭条件见 §8）

以下 DEC-B1-01 时代的里程碑与关闭条件保留原文，不是当前状态；当前 Finding 仍 OPEN，R3 替代路径技术验证与维护者签收 PENDING。

- 该 Finding **不阻塞** M8-B1 提交及后续 M8-B2 实施（维护者授权），但必须在 **M8-B3 关闭**。
- M8-B1 可在其他全部正式硬门禁通过后，以"带有明确延期整改义务"的阶段性状态完成签收；签收不代表布局合同已满足。

## 6. M8-B3 接缝诊断：整改阻断

精确参考：上游 tag `dsh-v0.2.2-rc.5`，`packages/client/ui-conversation/src/client/skeleton/InputBar.tsx:376–381,535–574`。
`conversation.input.right` 位于原生 Model Selector 之前；`conversation.input.activity` 位于原生末级操作之前，不能插入由 `interruptible && !cancelDenied` 直接渲染的原生 Stop 与 Native Send 之间。`interruptible` 在运行中的 continuable child 或普通 Session 提交处理中成立。空草稿或受阻时，主按钮本身也可执行原生 Stop（`primaryStops`）。这两条分支都不是 slot；列表 `order` 无法跨越这些 DOM 所有者。原生 Stop 调用原生 `stopAction`，不等同于 Fusion Global Stop。

**B3-D = BLOCKED — 未找到在现有约束下覆盖全部运行态的公开接缝。** 未改写 `InputBar`、未借权限门禁或 CSS 隐藏原生控件、未以单一空闲帧代替严格相邻证明。Finding 仍开放，不归类为 `Unavoidable Upstream Limitation`，也未降低合同。解除阻断需要一个位于原生独立 Stop 之后、提交按钮之前、可按 Session 注入的操作接缝，并由原生 InputBar 继续拥有提交及取消逻辑；这是技术前置条件，不是对上游的修改或已批准方案。

## 7. R2 维护者裁决：旧相邻义务取代，替代路径待验证

**DEC-B3-05（2026-12-06）** 已取代本 Finding 的旧 `[Pause/Resume] [Global Stop] [Native Send]` 严格相邻整改义务：

- 移除 Fusion 自有 Pause / Resume / Global Stop UI；Lead 使用原生 Composer primary action；
- 内部 Pause / Resume 命令、Host legalActions、durable 状态与真实 Runtime 效果保留；
- 原生 Editor / Draft / Attachment / SubmitMachine / Model / Effort / Permission / Steering / Keyboard / Pending interactions 完整保留；
- **DEC-B3-07：Lead Stop 的产品语义 = Global Stop**，覆盖当前 Fusion 协作域全部有效执行代际；
- **DEC-B3-08：Stop 永久撤回当前执行代际，但保留 UserTask / Batch / Sidekick 逻辑身份、Lead、Plan 与历史**；显式新输入后由 Lead 选择 Continue A（同 UserTask A ID、新代际；旧 Batch 不自动复活）或 New B，Host 唯一权威且不按关键词/时间/inbox 机械选择；
- **DEC-B3-09：独立排队用户发生不得静默删除、合并或重排**；无法无损保留时停止该路径并提供最小决策包。

§1～§6 的 DEC-B1-01 原文、185 px / 176.4375 px 测量、截图路径与 B3-D 接缝诊断全部保留为历史，不覆盖、不重新挂接。

**Finding = OPEN / REPLACEMENT NOT YET VERIFIED。** DEC-B3-05 的自定义控制 UI 移除目标当前 **NOT IMPLEMENTED / BLOCKED**；source 仍渲染现有 Pause/Resume/Global Stop 控件以保留必要 stop entry，不宣称原生 primary action 替代完成。 原生 primary action 的提交与 Steering、内部 Pause/Resume、Lead Stop 的域级撤回与真实收敛、Stop 后显式续接及独立排队发生均需真实 packed Host / Chromium 证据；不得以原生 Turn cancel、按钮存在或 R2 治理文档宣称已实现。[R2 canonical decision package](./m8-b3-r2-native-architecture-decision-package.md) 记录 sentinel 33/33 activity-only 与 Stop 后 fallback 自动 wake 的失败 oracle；queue hold 16/16 只证明独立发生保存。最终维护者视觉签收仍独立，Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。

## 8. R3 当前替代合同（DEC-B3-10；待技术验证与维护者签收）

§1～§7 全部保留为 DEC-B1-01 / R2 历史，不再描述当前整改方向。2026-12-07 [ADR-0038 DEC-B3-10](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) 与 [R3 final architecture decision](./m8-b3-r3-final-architecture-decision.md) 的有限源码门禁否决 Native Stop Primary，批准 **FALLBACK_EXPLICIT_FUSION_STOP**：

- 保留原生 Composer；删除常规 Pause/Resume 用户控件；内部 Pause/Resume 命令、Host legalActions、durable 状态与真实 Runtime 效果保留；
- 在现有合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop；不要求与 Native Send 严格相邻；
- Fusion Global Stop 不是 Native Cancel，不得以单 Agent/Turn cancel 冒充域级 Stop；继续由唯一 Host `/fusion stop` authority 执行 durable-before-cancel、旧代际撤回、UserTask Continuation、Queue occurrence 保存与真实收敛；
- **Native Activity Sentinel = NOT SHIPPED**；R2 sentinel 33/33 activity-only 与 FO-04 自动 wake 失败 oracle 仅作历史证据，不作为生产活动来源；
- 原生 Send / Steering 与普通 Session、Subagent、Agent Team、第三方贡献及卸载恢复的非干扰义务保持。

**Finding = CLOSED（2026-12-07）。** DEC-B3-10 的替代合同已完成实现并由维护者最终视觉签收：Status Dock 使用原生 Todo/Queue 行语言，保留唯一显式 Fusion Global Stop；不新增常规 Pause/Resume；原生 Composer/Editor/Draft/Attachment/SubmitMachine/Steering/Send 与非干扰义务保持。原 DEC-B1-01 严格相邻义务按 DEC-B3-05 取代，**未**归类为 Unavoidable Upstream Limitation。真实证据：visual `A-02` / `A-07` / `A-08` / `B-02` / `B-03`、Interrupt `tc-pause` 35/35、`e2e:m4:headless` 118/118、`m7-uninstall` 159/159。G8 整体未运行，G8-03 仍为 NOT PASSED；本关闭是 M8-B 整改义务的终结，不是 G8 正式验收。
