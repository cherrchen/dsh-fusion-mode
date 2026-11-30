# M7 协作状态、SQLite v10 与 Projection Wire v2 扩展

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-STATE-SCHEMA |
| 状态 | M7 Implementation（M7-B～G）实现参考；M7 Foundation 的 v7～v9 与 wire v2 历史见 [Foundation 验证报告 §12](./m7-foundation-verification-report.md) |
| 适用版本 | 插件 `v0.0.0`（未发版）；DSH 精确 `0.2.2-rc.5` |
| 依据 | [M7 Client 技术架构](../architecture/m7-client-technical-design.md)、[能力矩阵](./m7-native-client-capability-matrix.md) |
| 权威 | SQLite 仍是 Fusion 业务状态唯一权威；原生 Session Projection 是唯一读通道；`/fusion` 是唯一可信命令通道 |

本文只记录 M7 Implementation 新增/扩展的持久化与 wire 字段，不重写 v1～v9 历史。v1～v9 的迁移语义见各里程碑 schema 文档与 [Foundation 验证报告 §12](./m7-foundation-verification-report.md)。

## 1. SQLite Schema v10

`FUSION_SCHEMA_VERSION = 10`。v10 是单调追加迁移，不修改 v1～v9 已提交表结构：

```sql
CREATE TABLE IF NOT EXISTS fusion_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

| 用途 | Key | Value |
| :--- | :--- | :--- |
| 部署级 Lead 默认路由 | `routing.default.lead` | JSON `{ provider, model, reasoningEffort? }` |
| 部署级 Sidekick 默认路由 | `routing.default.sidekick` | 同上 |

语义约束：

1. **部署默认不是业务状态**：它只作为**新 Session** 的初始路由来源；既有 Session 保留自己的 `route_overrides`（v8）或创建时的路由快照，修改默认值不会回写既有 Session。
2. **读取保守**：非法 JSON、缺 `provider`/`model` 的值按"未设置"处理，不回退到其他模型，也不伪造生效。
3. **Session 覆盖优先**：同一角色的解析顺序为 显式 Session 覆盖 → 部署默认 → 声明式 `routing` 配置；都不完整时新 Activation 报错而不是静默换模型。
4. **重置只删除 Session 覆盖**：`/fusion route-reset` 删除该域 `route_overrides`，不删除部署默认；随后对 live Agent 应用当前默认。
5. **迁移失败回滚**：v10 与其他迁移一样在独立事务中执行；更旧的构建打开 v10 数据库时以 `FusionSchemaTooNewError` 拒绝写入。
6. **历史数据兼容**：v9 数据库迁移到 v10 只新增空表；不读取、不重写任何既有行。

## 2. Projection Wire v2 的最小扩展

Wire 主版本保持 `schemaVersion = 2`。新增字段是**向后兼容的追加**：Host 新值始终携带这些字段；回放旧记录（缺少字段）时共享 validator 归一化为空值，不把缺失解释为其他 Session 的数据。

| 字段 | 类型 | 语义 | 旧记录归一化 |
| :--- | :--- | :--- | :--- |
| `sidekickHistory` | `FusionSidekickEntry[]`，最多 20，按 `boundAt` 升序 | 该域真实创建过的 Sidekick 身份（`sessionId`/`batchId`/`state`/`boundAt`/`endedAt`）。客户端历史选择器的唯一数据源；地址本身不是授权 | 缺失 → `[]` |
| `defaultRouting` | `{ lead: Route \| null, sidekick: Route \| null }` | 当前部署默认路由（只读展示；改变默认只影响新 Session） | 缺失 → 双 null |
| `plan.tasks` | `{ taskId, title, status }[]`，最多 40 | 只读任务列表，供折叠条展开；计数仍以 `accepted`/`total` 为准 | 缺失 → `[]` |

不变量：

1. `stateVersion` 仍是业务聚合版本；`projectionRevision` 仍是发布顺序版本；两者都不因上述只读字段改变语义。
2. 每条历史条目必须来自持久化 `role_bindings`（`role='sidekick'`），不从 UI 记录反推；`state` 取值 `created/live/retained/ended`。
3. 客户端只用 `sidekickHistory` 判定"该 Session 是否为本域真实创建过的 Sidekick"；普通 Agent Team 子会话（即使 Native Parent 相同）不在列表中，因此不能打开 Fusion 工作台。
4. `plan.tasks` 只读；`accepted` 计数只统计正式 `accepted` 任务，`implemented`/待验收不计入；被取消/替代的任务不进入分母。
5. 任何新字段都不含通信池全文、Continuation Prompt、Effect Journal、原始工具结果或模型上下文。

## 3. 语义去重与兼容

- Host 端语义去重排除 `updatedAt` 与 `projectionRevision`；新增字段参与比较，因此历史/计划/默认值变化会正常发布新 revision。
- Host fold 与 Client Store 复用同一个 `parseFusionProjectionView`；旧记录缺字段时归一化为空值，不使整条投影失效。
- 持久化记录仍是 log-only `plugin:fusion/projection`，永不进入模型上下文。

## 4. 与旧证据的关系

- v7（approval occurrence）、v8（`route_overrides`）、v9（`operation_summary`）语义不变；M7 Implementation 只扩展 `route_overrides` 的使用方式（部署默认 + Session 覆盖 + 重置），不改变其表结构。
- M6/M7 Foundation 的迁移与回滚证据继续有效；v10 的新鲜证据见 [M7 验证报告](./m7-verification-report.md)。
