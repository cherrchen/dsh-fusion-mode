# M8B1-D-F01 — Native Control Placement：延期整改 Finding

> 状态：**DEFERRED / NOT CONFORMANT — NATIVE CONTROL PLACEMENT**（维护者 Decision DEC-B1-01）。
> 建立日期：2026-12-05。关闭里程碑：**M8-B3 强制整改工作包**。
> **本 Finding 不得标记为 CLOSED、ACCEPTED VISUAL DIFFERENCE 或 Unavoidable Upstream Limitation；未关闭前 Native Control Placement = DEFERRED / NOT CONFORMANT，Final M8-B UI Acceptance = BLOCKED，G8-03 = NOT PASSED。**

## 1. 维护者裁决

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

## 3. 合同边界（不得降低或改写）

- **UI-C04**（Native Composer Conformance）、**UI-04**（整体 Stop 位于发送按钮左侧）、**UI-05**（Stop 附近紧凑 Pause/Resume）、**UI-24**（Send 与整体 Stop 独立）的原有布局要求**继续有效，不降低、不修改**。
- 本 Finding 只延期**整改时点**；不构成对布局合同的豁免，也不构成对任意截图/视觉差异的批准。
- 当前实现可保留为阶段性候选；不得据此把 Native Control Placement 描述为已满足最终设计。

## 4. 整改工作包（M8-B3 强制，未关闭）

1. 审查精确 **DSH 0.2.2-rc.5** 的原生 Subagent 控制实现：其组件、Slot、Factory、控制权威与布局组合方式，确认真实可复用接缝。
2. **优先通过合法原生接缝**完成正式布局整改，使 Global Stop 与 Native Send 严格相邻，同时保持 Pause/Resume 紧凑、独立可达、Native Send/Steering 与原生 Composer/Editor/Draft/Attachment/SubmitMachine/权限选择器不变。
3. 禁止路线：恢复 Composer Fork、修改上游、Monkey Patch、DOM/CSS 绕过或重新声明原生子 Slot 的 hack。
4. 整改后重新执行真实 Chromium、运行状态、可信用户操作与视觉验证，覆盖 Pause/Resume/Stop/Send/Steering 与普通 Session 非干扰。
5. 关闭条件：维护者基于真实证据进行 **G8-03 视觉签收**；在关闭前：
   - Native Control Placement = **DEFERRED / NOT CONFORMANT**
   - Final M8-B UI Acceptance = **BLOCKED**
   - G8-03 = **NOT PASSED**

## 5. 对 M8-B1 的影响

- 该 Finding **不阻塞** M8-B1 提交及后续 M8-B2 实施（维护者授权），但必须在 **M8-B3 关闭**。
- M8-B1 可在其他全部正式硬门禁通过后，以"带有明确延期整改义务"的阶段性状态完成签收；签收不代表布局合同已满足。
