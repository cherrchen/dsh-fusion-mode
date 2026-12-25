# ADR-0025：单写者锁接管保守化与修复补充业务绑定

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5）；取代 [ADR-0019](./ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md) 的 Decision 9–11 |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权，PF-05/PF-06 工程修复授权）+ M5 源码与门禁实测 |
| Scope | PF-05 单写者锁与 takeover 标记的所有权合同；PF-06 修复补充与 Batch、UserTask、Sidekick Session 及 Continuation 版本的绑定，以及基于完整 Payload 的幂等 |
| 关联 | ADR-0013、ADR-0018、ADR-0019；DEC-039、DEC-045；AC-05、AC-12、AC-17 |
| 需求基线 | [REQ-011、REQ-012、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

ADR-0019 的 Decision 9–11 用「隔离 → 复核 → 丢弃或还原」的 rename-quarantine 协议修复 M3 接管锁，但 M5 的 E0 调查确认仍有竞争窗口：已存在的 takeover 标记在 pid 不可达时仍会被自动 reaping 并重新发布，竞争清理者可能删除另一个进程刚刚发布的标记。正确的方向不是增加锁层，而是把清理权收敛为「只有当前标记的发布者才能清理」。

Repair Supplement 在 M4 用 facts 文本哈希做幂等，基准只检查存在性，审计写入伪造的 audit-repair id：相同文本但不同证据或不同基准版本会被静默合并，基准还可能指向已替代、已撤销、外域或错误批次的 Continuation。PF-06 要把修复补充变成绑定真实业务对象、按完整 payload 幂等的持久事实。

## Decision

（a）PF-05 单写者接管：

1. 主锁与 takeover 标记仍通过临时文件 + fsync + 排他硬链接发布，保证记录原子可见。
2. 只有发布当前 takeover 标记的进程可以清理陈旧主锁；已存在的 takeover 标记永不被自动删除或接管——无论其持有者存活、已死还是不可读，打开都以 reason "locked" fail closed，并指出主锁与标记两个文件及手工清理步骤。
3. 删除陈旧记录之前立即重读该记录，确认 pid 与 nonce 与观察到的陈旧记录一致，并重新检查该 pid 不存活；所有权在此之间变化则返回 locked 让调用方重试。
4. releaseLock 只释放自己的 pid 与 nonce；releaseTakeover 只释放自己的标记；身份不符时不做任何删除。
5. 主锁持有者被普通 SIGKILL 杀死且不存在 takeover 标记时仍自动恢复；这是必须保留的正常恢复路径。
6. 不引入额外锁层、跨进程仲裁服务或分布式租约。
7. POSIX 没有 compare-and-unlink；残留暴露是 inode 检查之后的一次 unlink 系统调用，takeover 所有权使其在协议上不可达（残余窗口只在人为绕过 marker 时存在）。
8. 运维后果：清理者崩溃会留下 takeover 标记，下一次陈旧锁恢复需要执行文档化的手工步骤（确认无 Host 进程后手工清理两个文件）；这是保守策略的代价。

（b）PF-06 修复补充：

9. 修复补充与通过验收在同一事务记录，并绑定该 Batch 与 UserTask；命名 base continuation 时，必须是同一 Batch、由该 Batch 同一 Sidekick 产生、且当前已发布（state valid）的 Continuation 版本。
10. 无效、已替代、已撤销或属于外域/其他 Batch 的 Continuation 一律拒绝；没有 Continuation 的 Batch 仍可记录未绑定修复事实，但不参与下一任装配。
11. 幂等来自真实原生操作发生身份加对完整修复 payload 的哈希（facts、证据引用、base 引用、base 版本）：相同文本但不同证据或不同基准版本是不同事实；复用同一 key 但内容不同返回 CONFLICT。
12. 审计事件必须引用真实存储的 supplementId，不再使用伪造 id。

## Alternatives Considered

- 自动 reap 已死持有者的 takeover 标记（M4 行为）：仍可能删除竞争进程刚发布的新标记，无法证明清理权；否决。
- 按 pid 直接删除陈旧主锁：M2 已证伪的竞态；否决。
- 增加额外锁层或分布式租约：没有跨主机仲裁需求，复杂度与故障面更大；否决。
- 继续用 facts 文本哈希做修复幂等：会静默丢弃不同证据或不同基准的事实；否决。
- 基准只检查存在性：可能绑定已替代版本或错误批次；否决。

## Consequences

- 清理者崩溃后需要人工清理标记；自动恢复只在没有 marker 时成立，这是有意的保守取舍。
- 锁协议不再猜测「谁死得干净」，而是把清理权限制在单一标记发布者。
- 修复补充可以区分证据差异、绑定版本，并作为 continue 装配的真实输入（ADR-0018）。
- M4 旧 repair 行没有 payload_hash 与 base_* 列，迁移只加列，旧行不参与新的幂等判定。
- ADR-0019 的 Decision 9–11 被本 ADR 取代，其余 Decision 与结论保持 Accepted；M3/M4 验证报告作为历史证据不重写。
- 测试必须覆盖：活动/陈旧/不可读 takeover 均 fail closed、release 身份校验、无 marker 时 SIGKILL 自动恢复、repair 基准版本/批次/来源拒绝、同 key 不同 payload 为 CONFLICT，以及审计引用真实 supplementId。

## Related Documents

- [ADR-0013：Schema v3 迁移与单写者锁修正](./ADR-0013-schema-v3-and-single-writer-lock.md)
- [ADR-0018：Lead 修复补充与激活上下文快照](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md)
- [ADR-0019：M3 遗留修复：Effect 不确定性、Resume Stop 窗口、迟到句柄与接管锁](./ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md)
- [ADR-0024：Lead 自修复、同批返工与全局整体验收](./ADR-0024-lead-self-fix-rework-and-global-acceptance.md)
- [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)
- [M5 状态参考（Schema v5）](../reference/m5-state-schema.md)
