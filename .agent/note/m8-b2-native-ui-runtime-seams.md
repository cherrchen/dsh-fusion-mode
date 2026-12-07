<div align="center">

# M8-B2 原生 UI 运行时接缝事实

中文 | [English](./m8-b2-native-ui-runtime-seams.en.md)

</div>

本笔记沉淀 M8-B2 之后仍长期有效、重新考古成本较高的 rc.5 运行时事实。权威验收证据在 `docs/reference/m8-b2-verification-report.md`；这里只保留工程知识。

## 1. ApprovalCard 交互语义

- rc.5 `dsh-client-ui-approval` 的 native Approval Card 语义是：调用方拥有授权与持久化；卡片只负责呈现与回传用户选择。
- Enter 是否真实触发结算必须在 harness 中记录 provenance，例如 `enter-key` / `fallback-click`；只看到 focus ring 或最终状态变化不能证明键盘激活。
- Escape 与 Always/allow-always 等语义应直接复查 rc.5 源，不能从 Fusion M7 自定义卡片经验推断。

## 2. Ordered PTC 会序列化审批暴露

- 在同一个 Sidekick / 同一个 ordered PTC lane 中用 `Promise.all` 发起两个 `run_code` 探测，不代表两个审批会同时暴露。
- 上游会按 ordered lane 序列化 pending approval exposure；因此单 lane 场景最多证明 first/second 独立卡片，不能证明 simultaneous card stacking。
- 若未来必须验证同时堆叠，需要真实独立执行主体或独立 approval lane；不要通过篡改 projection、DOM 或时序伪造。

## 3. Fusion projection 是边界发布，不是每次 durable mutation 都实时发布

- M8-B2 实测：task durable audit 可从 `running→blocked→implemented`，但 projection stream 可直接从 running 跳到 implemented。
- `taskProgress` 只提交 durable state / coordinator 内部状态；projection 由 service 在 turn/model/approval/control 等合法边界发布。
- 用户“观察”prompt 不是中性边界：它可能被域记录为 user steering，取消 active activation 并打断 batch。
- 因此视觉/E2E harness 不得假称看到了 blocked live projection；必须记录实际可见状态。是否应为中间进度态显式发布 projection 是产品决策，不是 harness 可修补事实。
- **DEC-B2-04（2026-12-06）确认了边界语义**：只要求“持续到合法 Projection 发布边界的真实 blocked”可见。`tests/native/m7-projection.spec.ts` 的 E2 Oracle 已证明：真实 `collab_task_progress({status:'blocked'})` 持久化后调用真实 `publishProjection`，Host projection 与已发布 record 均包含 blocked；Client 的 blocked 行渲染由 E1 surface Oracle 覆盖。未跨边界的瞬时 blocked 不显示不是缺陷。

## 4. TodoPanel / StatsPills / nested sandbox

- rc.5 `TodoPanel` 源码存在但未从包入口导出，也没有内容替换接口；Fusion Plan 只能注册自己的 `conversation.input.dock` entry 并做有限 P3 视觉复刻，不能写 native Todo store。
- rc.5 StatsPills 的 cache-hit denominator 是 `uncachedInputTokens + cacheReadTokens + cacheWriteTokens`；不要误用 output 或 total tokens。
- 本机 nested sandbox 可能拒绝进程侦察或长 browser/e2e 命令；形式化证据必须在允许的非嵌套/维护者上下文运行，后台 agent 的 auto-deny 不是产品失败。

## 5. Fusion Status Dock DOM 接缝（2026-12-07）

- FR-Closeout 的 Status Dock 整改删除了旧的 `[data-fusion-controls]` / `data-fusion-online` 钩子；当前唯一稳定探针是 `[data-fusion-panel][data-fusion-phase][data-fusion-offline][data-fusion-archived-notice]`。
- e2e/visual harness 必须查询当前产品接缝；旧 M7 archive harness 因仍查询已删除的 controls 属性，产生 4 项假失败。修正为读取 panel 的 `data-fusion-offline` 后真实重跑 159/159。
- `data-fusion-offline` 为 `'false'` 才表示在线；`sessionArchived` 由 `[data-fusion-archived-notice]` 的存在表示。不要把“面板存在”误当成“在线”或“未归档”。
