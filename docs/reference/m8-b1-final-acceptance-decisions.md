# DEC-B1-01～03 — M8-B1 最终验收限定合同调整

> 决策来源：维护者 2026-12-05《M8-B1 — Final Maintainer Acceptance & Conditional Commit》。
> 决策性质：**已正式作出**；其中 DEC-B1-01 为延期整改，DEC-B1-02/03 为对既有验收口径的明确/限定，均不改变底层架构（ADR-0037 / Mapping A）与安全合同。
> 正式签收（2026-12-05）：FR-B1 正式外部硬门禁已全部 PASS（CRG-01～07 最终正式 run `91427446…`）；维护者已正式作出阶段性签收，记录见本文末节。

## DEC-B1-01 — Native Control Placement: Temporary Deviation & Deferred Remediation

- 维护者**不接受** Global Stop 与 Native Send 非严格相邻作为最终产品设计；当前实现仅作为 M8-B1 阶段性生产候选保留。
- 本次授权是**整改时点延期**，不是产品合同修改或永久豁免；不得归类为 **Unavoidable Upstream Limitation**。
- 正式目标：`[Pause / Resume] [Global Stop] [Native Send]`——Pause/Resume 与 Global Stop 紧凑组合、Global Stop 与 Native Send 严格相邻、Stop/Send 独立可达；保持 Native Send/Steering、原生 Composer/Editor/Draft/Attachment/SubmitMachine 与权限选择器。
- 独立 Finding：**M8B1-D-F01 — DEFERRED REMEDIATION / NOT CONFORMANT**（[Finding](../reference/m8b1-d-f01-native-control-placement.md)）。
- 必须纳入 **M8-B3 强制整改工作包**：审查精确 DSH 0.2.2-rc.5 原生 Subagent 控制实现（组件/Slot/Factory/控制权威/布局组合），优先通过合法原生接缝完成整改；禁止恢复 Composer Fork、修改上游、Monkey Patch、DOM/CSS 绕过；整改后执行真实 Chromium/运行状态/可信用户操作/视觉验证。
- 约束：不降低或修改 UI-C04、UI-04、UI-05、UI-24；未关闭前 Native Control Placement = DEFERRED / NOT CONFORMANT、Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED；不得标记 CLOSED / ACCEPTED VISUAL DIFFERENCE / 永久上游限制。
- 该 Finding 不阻塞 M8-B1 提交与 M8-B2 实施，但必须在 M8-B3 关闭；M8-B1 可在其他全部正式硬门禁通过后，以带有明确延期整改义务的阶段性状态完成签收。

## DEC-B1-02 — Blank Hero Configuration Boundary

- 接受以**首个合法 `agent/inbox/claimed`** 作为 Fusion durable initialization 边界。
- Blank Hero 阶段：允许选择 Native Mode；允许配置 Native Lead Model/Effort；**不提前建立 Fusion Domain**；**不建立临时 Sidekick Session 配置权威**。
- Sidekick 首次配置依据已批准的 **Deployment Default / Native Lead inheritance** 合同，在合法 Fusion 初始化（首个 claimed）完成后完成初始化。
- 当前 Session 的 Sidekick Model/Effort/Reset 在合法 Fusion 初始化完成后开放。
- 此前"发送前 Sidekick 配置"要求按上述合同解释，**不再标记为无依据的 NOT APPLICABLE**。
- 不改变 ADR-0037 的 Lead/Sidekick 权威划分、durable initialization 两阶段语义与 GD-B 边界。

## DEC-B1-03 — Agent Team Remaining Evidence

- 接受当前 **Agent Team 菜单贡献、启用、停用确认、取消及普通 Session 兼容证据**。
- **TeamBoard 专项仍为 NOT RUN**：scripted provider 组合下未 materialise durable team task；不得宣称已经通过。
- 明确纳入 **M8-B3 的真实第三方工作台兼容回归**（真实 Host + Chromium、真实团队任务/看板路径）；不取消最终验收义务。

## 状态

- M8-B1-B/C/D/E、FR 最终验证、F1-Closure 生产实现：维护者**原则接受**。
- 正式记录已写入：**B1-B = COMPLETED；B1-C = COMPLETED；B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS；M8-B1 = COMPLETED；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS。**
- **2026-12-05 历史正式外部验证 = FAIL（唯一阻断项 = Historical Regression）**：sealed run `298657a4-1ea8-41d7-a011-dfe8d0c9b69c` 四门 PASS、测试 874 passed / 0 failed / 1 skipped、Changed-code 100%×4、工程门禁 PASS；`coverage:check --json` = REGRESSION-FAIL / exit 1 / regressions=3（`packages/host/src/service.ts` 三个分支对象）。该原始失败记录保留，不删除、不重新挂接。
- **2026-12-05 CRG-01～07 整改后最终正式复验 = PASS**：sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`；四门 PASS；94 files / 879 tests / 878 passed / 0 failed / 1 skipped；Incremental 335/335、250/250、70/70、251/251；Cumulative 502/502、389/389、89/89、384/384；Historical Regression PASS（regressions=0、unverified=0、anomalies=0）；工程门禁全部 PASS；artifact `1696e79f…`（492,310 B / 116）。测试仅新增 4 项，产品源码未变；仅 Test Harness 指纹变化。
- 当前 M8-B1 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**；Commit / Push = **completed per maintainer authorization**；M8-B2 = **NOT AUTHORIZED**。Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 必须关闭），Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。


## 正式签收记录（2026-12-05）

维护者基于 B1-B/C/D/E Implementation Report、FR Final Closure Report、F1 Lifecycle Remediation Report、FR-B1 历史失败记录、CRG-01～07 整改与最终正式验证报告，正式签收：

```text
B1-B = COMPLETED
B1-C = COMPLETED
B1-D = COMPLETED WITH DEFERRED REMEDIATION
B1-E = COMPLETED WITH RECORDED LIMITATIONS
M8-B1 = COMPLETED
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

- 本签收是 M8-B1 阶段性签收，不是完整 M8-B 视觉签收。
- `M8B1-D-F01` Native Control Placement = **DEFERRED / NOT CONFORMANT**；Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**。
- M8-B3 强制义务：D-F01 整改、原生 Subagent 控制实现专项参考与真实验证、TeamBoard 验收；必须在 M8-B 最终 UI 验收前关闭。
- DEC-B1-02（Blank Hero Configuration Boundary）与 DEC-B1-03（Agent Team Remaining Evidence）按本文正文执行，不新增产品合同豁免。
