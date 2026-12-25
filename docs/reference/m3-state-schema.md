# M3 协作状态与 Schema 参考（v3）

> 本文档描述 M3 交付的插件私有 SQLite Schema（v1→v3）与当前 Activation 语义的唯一权威；M2 的 v2 说明保留在 [m2-state-schema.md](./m2-state-schema.md) 作为历史记录。

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | REF-M3-STATE |
| 更新日期 | 2026-11-28 |
| 数据库 | `<DSH_HOME>/fusion-mode/<profile-scope>/state.sqlite`（或 `dsh-fusion-preset-service` 的 `databasePath`） |
| 迁移实现 | `packages/host/src/infrastructure/persistence/sqlite/migrations.ts` |
| 访问入口 | `FusionStore` / `FusionTransaction`（除启动恢复与受信 `agent/created` 外全部按 Lead Session 作用域） |

## 1. 版本与迁移

| 版本 | 内容 | M 里程碑 |
| :--- | :--- | :--- |
| v1 | PTC 原始工具证据 `ptc_tool_calls` | M1 |
| v2 | 持久协作域（collaborations、user_tasks、role_bindings、batches、activation_intents、handoffs、effects、communications、continuations、audit_events、plans/plan_tasks/acceptances/approvals/repair_supplements 预留表） | M2 |
| v3 | 多 Activation 解耦：删除 `activation_intents_native_unique`；新增 `activation_intents_session` 与部分唯一索引 `activation_intents_active_unique`；`handoffs.strategy`、`effects.payload_text` | M3 |

迁移规则（不变）：只增不改；失败整步回滚；未知更高版本在写入前拒绝（`schema-too-new`）；迁移在单写者锁内执行。

## 2. v3 关键约束

```sql
CREATE INDEX activation_intents_session
  ON activation_intents (native_session_id, created_at);

CREATE UNIQUE INDEX activation_intents_active_unique
  ON activation_intents (native_session_id)
  WHERE state IN ('prepared', 'starting', 'started');
```

- **同一 Native Session 同时最多一个有效 Activation**（prepared/starting/started）；历史状态不受限。
- **一个 Native Session 永久归属一个域**：`role_bindings_native_unique`（M2 已有）。
- **一个 Batch 一个 Sidekick Session**：`batches(lead_session_id, batch_id)` 主键 + `sidekick_session_id` 唯一（M2 已有）。
- `role_bindings.activation_id` 表示“当前有效 Activation”；历史查询走 `activation_intents`。

## 3. 当前 Activation 的确定性读取

```sql
SELECT * FROM activation_intents WHERE native_session_id = ?
ORDER BY CASE state WHEN 'starting' THEN 0 WHEN 'prepared' THEN 1 WHEN 'started' THEN 2 ELSE 3 END,
         created_at DESC, activation_id DESC
LIMIT 1
```

同一规则有作用域版本（附加 `lead_session_id = ?`）。**禁止**“随便返回一条 Activation”。

## 4. 新增列

| 表 | 列 | 语义 |
| :--- | :--- | :--- |
| `handoffs` | `strategy TEXT NOT NULL DEFAULT 'fresh'` | fresh / continue / resume；M2 行按 `continuation_id` 回填 |
| `effects` | `payload_text TEXT` | 报告投递的持久文本；结算时写入，Dispatch 前读取 |

## 5. 单写者锁格式（v3 起）

- 路径：`<db>.lock`（普通文件），内容：`{ pid, nonce, startedAt, databasePath }`。
- 获取：写临时文件 + fsync，再硬链接到锁路径（原子发布）。
- 占用中的判定：记录可解析且 pid 存在；`EPERM`/未知错误按存活处理。
- 陈旧接管：记录可解析且 pid 不可达；`<db>.lock.takeover` 独占标记串行化清理，删除前复核 nonce。
- 不可解析（空、半写、非法 JSON、无效 pid）：报告 `locked`，拒绝接管；恢复方式是确认无 Host 进程后手工删除锁文件（限制记录于验证报告）。
- 释放：pid 与 nonce 均与本次获取一致才删除。

## 6. Effect 与状态

`effect.state`：`intended → sent → confirmed | failed | uncertain`。`sent` 在“最终校验 + 原生调用”的同一同步块写入；`sent` 无回执重启后转 `uncertain`，永不重放。Stop 把 `intended`→`failed`、`sent`→`uncertain`。

## 7. 只读投影与作用域

- 全局读取仅限：`listCollaborations`（启动恢复/投影）、`findRoleBindingBySession`（受信 `agent/created`）、`findActivationBySession`（受信 claim）、`findActivationDomain`/`findEffectDomain`（受信原生回执定位）。
- 模型工具与客户端投影不得做跨域查询；跨域引用一律拒绝（`INVALID_ARGUMENT`/`NOT_AUTHORIZED`）。
