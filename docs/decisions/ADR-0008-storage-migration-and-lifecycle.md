# ADR-0008：Schema 迁移、M1 旧数据归属与私有存储生命周期

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M2 基线） |
| Date | 2026-11-28 |
| Deciders | 项目维护者（M2 正式开发授权）+ M2 迁移/故障注入实测 |
| Scope | 迁移策略、旧证据归属、数据路径、权限、单写者约束、卸载与关闭 |
| 需求基线 | [REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5.2](../architecture/dsh-fusion-preset.md) |
| 路线图 | [M2](../roadmap/README.md) |

## Context

M1-D 用一个占位数据库验证了 `node:sqlite`、`schema_migrations`、WAL、事务与更高版本 fail-closed；v1 只有 `ptc_tool_calls` 表，且行内没有可信的协作域归属。M1 的证据数据库是可选配置，打开失败时降级为内存索引。M2 需要在不丢失 M1 证据的前提下引入正式领域 Schema，并明确数据路径、权限、生命周期与多进程边界。

## Decision

1. **迁移单调递增。** v1 保持 M1 的证据表字节兼容；v2 新增正式领域 Schema（`collaborations`、`role_bindings`、`activation_intents`、`handoffs`、`effects`、`communications`、`continuations`、`plans`、`plan_tasks`、`batches`、`acceptances`、`approvals`、`audit_events` 等）并给 `ptc_tool_calls` 增加 `lead_session_id`。新库按 v1→v2 顺序建立，已有 v1 库只执行 v2，重复打开不重复迁移。
2. **迁移有事务边界。** 每个版本在单独事务内应用；任一步失败回滚、关闭句柄并返回 `STORAGE_UNAVAILABLE`，数据库停留在上一版本。未知更高版本在写入前拒绝；损坏文件、非本插件的 SQLite 文件（`PRAGMA application_id` 冲突）一律拒绝，不删除、不重建、不用空库掩盖。
3. **旧证据保留但不对域公开。** v1 行没有可信 Lead Session 归属，迁移后 `lead_session_id` 保持 NULL；不通过 Workspace、最近 Batch 或时间来猜归属，也不把旧证据导入任何 Communication Pool。新证据写入时按已持久化 RoleBinding / 已知协作域归属。
4. **路径与权限。** 数据库位于 DSH 用户数据目录下的插件私有子目录：默认 `$DSH_HOME/fusion-mode/<profile-scope>/state.sqlite`（`DSH_HOME` 缺省为 `~/.dsh`，profile scope 由加载器 baseUrl 的 `profiles/<name>` 推导）；部署可用 `databasePath` 显式覆盖。目录 0700、数据库与 WAL/SHM 文件 0600，不写入用户工作区、不依赖 cwd。
5. **单 Host 写者。** 打开时创建 `<db>.lock`（JSON：pid、时间、路径）。若锁存在且 pid 仍存活则拒绝打开（`locked`）；pid 已死亡则视为陈旧锁并接管（崩溃恢复）。锁在 close 时释放。SQLite 自身的写锁只保证事务原子性，不冒充协作执行资格。
6. **生命周期。** 数据库在服务构造时打开，并通过 Cordis `ctx.effect` 在插件卸载时关闭（WAL checkpoint + 释放锁）。没有独立 shutdown 事件可用；disposer 是文档化的关闭钩子。
7. **显式记录的偏差。** 目标 DSH 提供 `dshHomePath()`，但它是可选 peer 包中的同步函数；在同步构造期使用它需要引入静态 peer 导入或异步 init。M2 采用与其文档一致的优先级（显式配置 > `$DSH_HOME` > `~/.dsh`）在本地实现路径解析，并在验证报告中列为限制；M8 可在 peer 面稳定后切换为公开 helper。

## Alternatives Considered

- **复用 v1 编号改写 Schema**：会让既有 M1 数据库被误读为新结构；否决。
- **删除旧库重新初始化**：丢失 M1 证据；否决。
- **按 Workspace/时间推断旧证据归属**：无可靠证据，且会违反永久隔离；否决。
- **使用 `dsh-storage-domain` 承载迁移**：该抽象没有迁移执行器与跨表事务（见 `evidence/m2/e0/storage-investigation.md`（原始调查记录，写入 Git 忽略的 `evidence/` 树；关键结论已内联））；否决。
- **分布式租约 / 多写者**：超出单 Host 假设且无收益；否决。

## Consequences

- M1 证据索引测试改为断言 v2 数据库中的域归属；旧行只作保留记录。
- 同一 profile 上的第二个 Host 进程会被拒绝（fail closed），不同 profile 使用不同子目录。
- 锁是 pid + 存活探测，不是内核租约；pid 复用属于已知理论边角，记录为限制。
- 路径解析偏差与“无公开 profile context 注入”记录为已知限制，不阻塞 G2 的存储权威合同。

## Related Documents

- [ADR-0007](./ADR-0007-durable-session-scoped-state.md)
- [M2 状态与迁移参考](../reference/m2-state-schema.md)
- [M2 验证报告](../reference/m2-verification-report.md)
