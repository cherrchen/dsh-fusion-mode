# ADR-0013：Schema v3 迁移与单写者锁修正

| 属性 | 内容 |
| :--- | :--- |
| 编号 | ADR-0013 |
| 状态 | Accepted（M3） |
| 日期 | 2026-11-28 |
| 关联 | ADR-0008、ADR-0010、ADR-0012 |

## Context（背景）

1. v2 Schema 的 `activation_intents_native_unique` 与多 Activation 生命周期冲突（见 ADR-0010）。
2. M2 的 PID 锁实现把“无法解析的锁文件”当作陈旧锁删除。创建者尚未写完记录、多个进程同时清理陈旧锁、PID 重用等窗口都可能让第二个进程取得写入资格。
3. M2 的锁身份只在文件里保存 pid；释放时不核对本次获取的身份。

## Decision（决策）

1. **Schema v3 是单调迁移**：删除 `activation_intents_native_unique`，创建 `activation_intents_active_unique` 部分唯一索引（prepared/starting/started）；新增 `activation_intents_session` 普通索引；`handoffs.strategy` 与 `effects.payload_text` 为新增列并回填；不修改 v1/v2 已应用迁移；失败回滚；未知更高版本拒绝。
2. **锁记录原子发布**：先写私有临时文件并 fsync，再以硬链接发布到 `<db>.lock`；创建中途崩溃只会留下临时文件，不会留下可被误读的半条记录。
3. **不可确认即拒绝接管**：空文件、部分写入、非法 JSON、无效 pid 一律报告 `locked` 并要求人工清理；绝不自动删除归属不明的锁。
4. **陈旧锁单写者接管**：只有“记录可解析 + pid 不可达”才可接管；接管通过 `<db>.lock.takeover` 独占标记串行化，并在删除前复核 nonce；接管失败重试有界。
5. **释放校验身份**：释放前核对 pid 与本次获取的随机 nonce；不匹配则保留锁文件。
6. **保守进程存活判定**：只在 `ESRCH` 判为已退出；`EPERM` 与未知错误按存活处理。
7. **SQLite 事务锁 ≠ Host 协作资格**：数据库排他写锁只保护存储；协作域的 Owner/Epoch 仍由领域事务与 Effect Dispatch 合同维护。

## Alternatives（备选方案）

- **基于 PID 文件 + 自动删除陈旧锁（M2）**：已证伪其竞态，被否决。
- **引入分布式锁/数据库 advisory lock**：违反“不引入复杂协调框架”的约束，且跨进程场景不需要。
- **锁目录方案**：同样需要处理半写记录；硬链接方案在单机 POSIX 上更简单且原子。

## Consequences（影响）

- 崩溃后可能残留需要人工清理的锁（明确记录恢复操作与限制），这是保守策略的代价。
- 跨进程测试（`pnpm e2e:m3:lock`）覆盖并发首次打开、半写记录、陈旧接管、错误归属释放、SIGKILL 恢复与正常重开。
- M2 的跨进程恢复验收保持有效；锁格式变更记录在兼容矩阵与 Schema 参考中。
