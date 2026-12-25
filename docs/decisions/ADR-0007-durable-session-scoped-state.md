# ADR-0007：以 Lead Session 为作用域的持久化事务状态服务与数据库权威

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M2 基线） |
| Date | 2026-11-28 |
| Deciders | 项目维护者（M2 正式开发授权）+ M2 源码审计与实测 |
| Scope | 领域状态权威、作用域隔离、命令串行化、原生运行句柄边界、Fail Closed |
| 需求基线 | [REQ-003、REQ-010、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §3、§5、§6、§10.2](../architecture/dsh-fusion-preset.md) |
| 路线图 | [M2](../roadmap/README.md) |

## Context

M1 为验证原生接口引入了 `FusionCoordinator`：协作域、激活、通信、交接与 Stop 全部保存在进程内 Map 中，执行撤回是一个 `Set`。`evidence/m2/e0/m2a-state-source-audit.md`（原始审计记录，写入 Git 忽略的 `evidence/` 树；关键结论已内联）确认了由此带来的问题：Host 重启后业务状态全部丢失；`domainOf` 把未绑定 Session 当作自身根域；`actorOf` 在无绑定时信任调用方声明的角色；`delegate`/`complete` 在工具回调内就标记 committed；外层程序失败后仍会启动目标；执行撤回是永久内存标记且没有恢复路径；证据数据库打开失败会静默降级为内存。

M2 的合同（DEC-043 永久隔离、DEC-045 保守恢复、REQ-015 可靠持久化）要求业务状态在重启后仍可恢复、故障时 fail closed，且原生运行句柄永远不能成为业务权威。

## Decision

1. **SQLite 是插件业务状态的唯一权威。** 真 Fusion Host 不提供内存降级：数据库无法打开、迁移失败、损坏、未知更高版本或关键事务失败时，拒绝一切新的 Fusion 业务操作（`STORAGE_UNAVAILABLE`），并保留诊断；Standard/PTC/Minimal 等非 Fusion 模式不受影响。
2. **作用域是 Lead Session。** 每张业务表以 `lead_session_id` 为复合主键首列并外键到 `collaborations`；Repository 只暴露 scoped read / scoped transaction；唯一的全局读取是启动恢复与权限投影使用的 `listCollaborations()`，不对模型或客户端开放。原生 Session 绑定全局唯一，保证保留的 Sidekick Session id 不能被其它域复用。
3. **单域串行命令队列。** 每个协作域一条队列，命令按提交顺序执行；不同域互不阻塞。Stop 是唯一绕过队列的控制路径：它在一个短同步事务里写 Stop Latch，因此等待原生 Effect 或用户审批的命令无法延迟用户的 Stop。
4. **短同步事务 + 事务外原生 Effect。** 事务内只做同步状态变更与 Journal 写入；原生激活、消息投递、取消在事务提交后执行。Effect 回执作为新命令重新进入所属域的队列，并重新校验 `epoch` 与 Stop。
5. **执行资格来自持久状态。** 业务工具准入读取 `owner_session_id`、`phase`、`epoch`、binding 生命周期与 Stop Latch；进程内的 authority projection 只是这些已提交状态的缓存，重启后从 SQLite 重建。M1 的全局 revocation Set 被删除。
6. **可信 Actor。** 角色来自挂载的 preset 行，身份来自原生 Session 与持久 RoleBinding；未绑定、角色不一致、错误父 Session/Preset 的 Sidekick 一律拒绝。模型参数中的 role/scope/epoch/owner 不参与授权。
7. **运行句柄边界。** Agent、AbortController、Promise、审批 settle callback、activation dispose、工具 Guard 只存在于进程内，不写入数据库；恢复不把旧状态字符串伪造成仍在运行的 Native Agent。

## Alternatives Considered

- **继续使用内存状态 + 定期快照**：无法提供跨实体原子性、唯一约束与重启恢复，且会把 M1 的不变量缺陷带入后续里程碑；否决。
- **接入 `@deepseek-ai/dsh-storage-domain`**：定向调查确认目标安装树只提供 JSON backend，且该抽象明确不提供跨表事务与迁移执行器（见 `evidence/m2/e0/storage-investigation.md`（原始调查记录，写入 Git 忽略的 `evidence/` 树；关键结论已内联））；无法满足“PTC Handoff 与 continuation/owner 联合提交”的合同；否决。
- **引入 ORM / Redis / 独立服务**：违反工程约束与单 Host 部署假设；否决。
- **JSONL 双写**：查询、事务与唯一约束能力不足，且与“消息权威在 DSH Session 日志、业务权威在插件库”的划分冲突；否决。

## Consequences

- 所有 Fusion 业务写路径都要经过 scoped repository；SQL 不再出现在领域/应用层。
- 生产装配必须能打开数据库；测试与工具可以显式提供临时路径。数据库路径与生命周期见 [ADR-0008](./ADR-0008-storage-migration-and-lifecycle.md)。
- 证据与业务状态共用同一个私有数据库，但证据查询仍按域过滤；M1 遗留证据不向任何域公开。
- 单 Host 写者由私有锁文件保证（见 ADR-0008），SQLite 事务锁只保证写入原子性，不被解释为执行资格。
- 状态机、Handoff 与恢复细节见 [ADR-0009](./ADR-0009-handoff-effect-journal-and-recovery.md) 与 [M2 状态参考](../reference/m2-state-schema.md)。

## Related Documents

- [ADR-0008](./ADR-0008-storage-migration-and-lifecycle.md)
- [ADR-0009](./ADR-0009-handoff-effect-journal-and-recovery.md)
- [M2 验证报告](../reference/m2-verification-report.md)
