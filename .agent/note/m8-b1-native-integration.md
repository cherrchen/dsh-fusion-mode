<div align="center">

# M8-B1 原生融合集成契约（B1-B/C/D/E）

中文 | [English](./m8-b1-native-integration.en.md)

</div>

本笔记沉淀 M8-B1-B/C/D/E 之后仍然长期有效的集成事实，避免后续 Agent 重新考古。

## 1. 角色识别读 durable preset selection，不读创建 header

- DSH Session 的 `header.agentPreset` 只是创建时的初始 preset；用户在 Hero 选择其它 preset 时，原生 preset registry 追加 durable `agent-preset/selected` 事件，上游自身也按 `agentPreset` Session projection 重建。
- Fusion Host 必须以最后一次 durable selection 识别 Lead/Sidekick 角色（`packages/host/src/effective-preset.ts`）。若只看 header，部署默认 preset 非 Fusion 时 "Hero 选择 Fusion → 发送" 会以 Fusion 组合运行但永远不绑定 collaboration domain（F1，已修复）。
- Sidekick 是 host 创建的 child Session，其创建 preset 即身份；用户 preset picker 不会 retarget 它。

## 2. Sidekick 配置进入原生 Model Selector 的唯一合法方式

- 只使用公开 `conversation.input.model.options`（list/session）。owner `{locked,dismiss,reportFailure}`：`dismiss()` 同步关闭原生根菜单并恢复 trigger focus；`reportFailure` 在原生菜单卸载后仍可显示（ModelSelect 仍挂载）。
- 二级菜单不能在原生根 panel 内展开（root pane 不是滚动视口，且原生菜单在 DOM blur 时关闭）。合法模式是：行点击 → `dismiss()` → 持久 overlay host（与 Fusion run controls 同生命周期）用公开 `Menu` primitive（portal + `anchorRef` 指向 native trigger）渲染。不要在原生菜单组件内部用 React 状态承载二级菜单——根菜单关闭会卸载它。
- 模型/Effort 数据只来自 native Host catalog（`session.modelCatalog` Remote）；不要为 Sidekick 复制模型注册表，也不要用 `modelDirectories.select()`（那是 Lead writer，会触发 GD-B 原生全局默认副作用）。

## 3. 控制接缝与位置（rc.5）

- `conversation.input.right` 是公开 list/session slot，位于原生 Model/Effort seat 与原生 Stop/Send 之前；因此 `[Pause/Resume][Global Stop]` 在 Native Send 左侧但**不严格相邻**。
- 二者之间只剩 `conversation.input.activity`（single，语音输入）等原生条目；不要用 Composer Fork、CSS 隐藏、DOM 注入或重新声明原生子 Slot 去"修正"位置。
- 控件必须由 Host projection 的 `legalActions` + readiness credential 门控；client 不推断执行资格。按钮使用公开 `Button`/icons/Tooltip，保留 `data-fusion-action` 证据锚点。

## 4. GD-B 的验证方式

- 真实验证应比较 native plugin patch（`profiles/<profile>/cordis.patch.yml` 的 `agent-default-model`）时间线，而不是只看最终值；Fusion 初始化、Sidekick Model/Effort/Reset、Pause/Resume/Stop、restart、内部派生都不得产生 patch 变化，也不得事后恢复默认值。
- 本机沙箱可能拒绝 `/bin/ps`，导致 process-ownership 测试无法 PASS；这属于环境限制，不得据此修改测试或宣称 formal coverage PASS。

## 5. Hero 模式选择的生命周期与 Fusion Lead 初始化接缝

- `header.agentPreset` 是创建事实且不可变；Hero 选择由原生 `agentPresets.select` 在 recompose 之后追加 durable `agent-preset/selected`（选择事件在首次发送前即已持久化，实测 JSONL 可见）。角色识别读该 selection（第 1 节），但**绑定时机**还有独立约束。
- 空 Hero Session 的 native Agent 在用户选择之前就已创建，因此 `agent/created` 必然早于最终 preset 选择：Fusion Lead 不能在该钩子里完成初始化（否则默认 Fusion + 用户改选普通 Mode 会留下 stale domain，F1-B）。
- `agent/pre-step` 晚于 `model.current()` / `tools.resolve` / `systemPrompt.assemble`，且 `agent/request` 明确拒绝在 step preparation 之后改变路由，所以 pre-step 只能补授权/守卫，不能修正首个请求的 Lead 路由。
- Session append 在发布栈内禁止重入（`session append cannot reenter`）：任何 `session/event` 监听器内都不能同步 append；需要 append 的初始化不能放在选择事件或 turn/start 事件里同步执行。
- 唯一满足"最终 preset 已确定 + 首个请求路由尚未固定 + 允许同步 append"的公开接缝是 `agent/inbox/claimed`：它在 preStep 读取 `model.current()` 之前同步 emit，且不在 append 发布栈内。Fusion Host 在该 seam 同步执行两阶段 durable initialization（intent → `agent.model.select` → completion），并记录 turn 归属；`agent/created` 只负责 resume 且已有 pending input/intent 的 Session。
- pending intent 是恢复材料，不是新的决策：再次 claim 时必须复用 intent 完成初始化，不能重写 intent。
- 部署默认的 native 归一化（如 adapter 默认 reasoning effort）是异步的；服务启动时预热归一化缓存，claim 同步路径使用缓存值，避免在同步 seam 内 await。缓存缺失或配置变更时先退回 configured route 并异步刷新。
- F1-B 方向：blank Fusion-default Session 在用户改选 standard 后，第一次 claim 的 effective preset 为 standard，因此不会产生任何 collaboration domain、selection 或 projection 写入。

## 6. Historical Coverage 与 Changed-code 的比较边界（CRG 经验）

- Accepted Baseline 只序列化 covered object key 集合与 totals/fingerprints，**不保存命中次数**；失败/最终计数必须从各自 sealed 的 `coverage-final.json` 读取。
- Changed-code gate 只对 diff base 的**新增/修改行**生成 obligation；Historical Regression 则对 Accepted Baseline 的全部 covered objects 做 Git hunk 映射，并要求在候选上仍被覆盖。因此四项 100% 与 Historical Regression FAIL 可以同时成立。
- `packages/host/src/service.ts` 的三个 `cond-expr` 对象（`1369:cond-expr:0`、`1621:cond-expr:1`、`4073:cond-expr:1`）由 4 项真实 native 行为测试补齐；产品源码未改，只有 Test Harness 指纹变化（`7ec0fd5f…` → `a127d66c…`）。
- 最终正式 run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`：四门 PASS、94 files / 879 tests / 878 passed / 1 skipped、Historical Regression 0/0/0、artifact `1696e79f…`。历史失败 run `298657a4…` 保留，不覆盖、不重新挂接。
- 本机 agent shell 的 `$$` 可能是虚拟大 PID，`ps -p $$` 会被 macOS 拒绝；判断非嵌套宿主应使用 `/bin/ps -p 1` 与 `/bin/ps -p "$PPID"`。

## 7. M8-B1 最终签收与 M8-B3 强制义务

- M8-B1 已于 2026-12-05 正式阶段性签收：**B1-B = COMPLETED；B1-C = COMPLETED；B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS；M8-B1 = COMPLETED；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**。计划已归档至 `docs/plans/completed/2026-12-05-m8-b1-b-e-native-integration.md`。
- 正式工程证据：sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`；四门 PASS、879 tests / 878 passed / 1 skipped、Historical Regression PASS、Changed-code 100%×4、完整工程门禁 PASS、artifact `1696e79f…`。历史失败 run `298657a4…` 保留。
- **M8B1-D-F01 Native Control Placement = CLOSED（2026-12-07）**：旧严格相邻义务由 DEC-B3-05 取代；DEC-B3-10 批准 **FALLBACK_EXPLICIT_FUSION_STOP**，唯一显式 Fusion Global Stop 保留在合法 `conversation.input.dock` Status 区域，原生 Composer/Editor/Draft/Attachment/SubmitMachine/Steering 保持；维护者最终视觉签收 = ACCEPTED。未归类为 Unavoidable Upstream Limitation，禁止 Composer Fork、上游修改、Monkey Patch、DOM/CSS 绕过。
- **M8B2-D-F01 Statistics = CLOSED（2026-12-07）**：DEC-B3-11 **FALLBACK_C** 经维护者视觉签收。原生 Subagent 控制 = DEC-B3-19 角色级封禁；TeamBoard 114/114 为历史保留；M8-B3 / M8-B = COMPLETED（含已记录限制）。**G8 = NOT RUN、G8-03 = NOT PASSED**。
