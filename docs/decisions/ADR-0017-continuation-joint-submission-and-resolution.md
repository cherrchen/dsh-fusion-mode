# ADR-0017：Continuation 联合提交、版本生命周期与 Fresh/Continue 解析

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M4） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M4 正式开发授权）+ M4 源码与门禁实测 |
| Scope | Completion 与 Continuation 的联合提交、安全边界发布、版本状态机、Lead 只收引用、Fresh/Continue 解析矩阵与 TOCTOU 关闭 |
| 关联 | ADR-0009、ADR-0011、ADR-0016、ADR-0018；DEC-020、DEC-032、DEC-036、DEC-044；AC-01、AC-08、AC-14 |
| 需求基线 | [REQ-010、REQ-011、REQ-012、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §4、§8.2、§10.1](../architecture/dsh-fusion-preset.md) |
| 计划 | [M4 通信池、工具证据与续接组装实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| 路线图 | [M4](../roadmap/README.md) |

## Context

REQ-011 与 DEC-020/044 要求 Sidekick 在 Completion Handoff 中联合提交 Continuation（提示词与证据引用），Runtime 持久化并只把引用交给 Lead；Lead 委派下一批时选择 `continue`（Runtime 直接组装注入）或 `fresh`（不注入）。M3 只建立了合法引用合同与最小 `continue` 接线：没有版本失效、没有回退原因、没有候选与已发布状态区分，也没有 Lead 侧按需读取正文的入口。

这会产生三类风险。第一，如果 Continuation 在工具调用内立即发布，而源程序随后没有到达安全边界或 Handoff 被拒绝，Lead 就可能消费到一份从未真正生效的材料。第二，如果解析把「缺失」「过期」「被替代」「未发布」「外域」「存储异常」混为一谈，权限问题会被伪装成文件缺失，撤销的材料也可能借回退重新注入。第三，如果在启动时才重新读取材料而不校验，快照与真正注入的内容之间会出现 TOCTOU 窗口。

## Decision

1. **Completion 与 Continuation 在同一事务联合提交，分两阶段发布。** Sidekick 只在 `complete` handoff 中提交 `ContinuationSubmission { prompt, evidenceRefs? }`；第一阶段写 prepared handoff、candidate Continuation 与覆盖全部业务字段的 payload hash（同时校验证据引用属于本域），第二阶段只在原生安全边界（外层程序结果提交）的同一事务内把 candidate 发布为 `valid`。源程序失败、Handoff 被拒绝或事务失败时，candidate 保持未发布，永远不可被消费；不存在只发布 Continuation 而 Handoff 未成立的中间状态。
2. **版本按 Batch 单调递增，状态只前进。** 每个 Batch 的 Continuation 版本由 `nextContinuationVersion` 取当前最大值加一，正文与元数据一经写入不再原地修改。状态机为 `candidate → valid → superseded / expired / revoked`：同批 rework 在准备返工交接时把仍可消费的旧版本置为 `superseded`；批次废弃或整体 Stop 把 candidate/valid 置为 `revoked`；过期由状态或可信时间判定。每次变更记录 `state_reason` 与 `superseded_by`，返工完成后生成新版本。
3. **Lead 默认只收到引用与版本元数据。** 报告文本只包含 `continuationRef` 与版本号，并明确说明正文未包含、需要时用 `collab_query_continuation` 读取；正文不进入 Lead 的上下文。读取按作用域引用授权；`revoked` 的 Continuation 一律 `NOT_AUTHORIZED`，不因查询而重新可读。
4. **Fresh/Continue 使用显式解析矩阵。** `resolveContinuationStrategy` 的判定顺序与结果固定为：`fresh` 不得携带引用；`continue` 必须携带引用，否则 `INVALID_ARGUMENT`；引用先按 ADR-0016 授权（外域引用在该阶段 `NOT_AUTHORIZED`）；同域读取未命中时，无标签旧引用因作用域不可证明而 `NOT_AUTHORIZED`，可证明的同域缺失回退 `fresh`（原因 `missing`），`superseded` 回退 `fresh`（原因 `superseded`），`expired` 或可信时间已超过 `expiresAt` 回退 `fresh`（原因 `expired`），`revoked` 直接 `NOT_AUTHORIZED`（回退不得重新放行已撤销材料），`candidate` 返回 `CONTINUATION_PENDING`（pending 不是缺失），正文完整性不可用按 `missing` 回退，其余非 `valid` 状态按 `invalid` 回退。回退原因随激活上下文快照持久化（ADR-0018）。
5. **存储异常绝不静默降级。** 解析与读取发生在委派事务内；数据库读取/事务失败会中止整个委派（不切换 owner、不注入部分材料），而不是假设材料缺失并回退 `fresh`。同理，组装阶段的预算超限是显式失败（`EVIDENCE_BUDGET_EXCEEDED`），不是截断后继续。
6. **过期使用可信 Host 时间，默认无期限。** `expiresAt` 只能由 Host 时钟写入；默认值为 `null`（不自动过期），部署可通过服务配置的有期限 TTL 打开；解析时以 Host 当前时间比较。文档必须明示默认无期限，避免把「未设置过期」误解为「永久承诺可用」——失效仍可由 rework、废弃与 Stop 触发。
7. **快照关闭 TOCTOU 窗口。** 委派事务内完成「解析策略 → 读取材料 → 组装激活上下文 → 持久化快照」，并把快照身份写入 Handoff 与 Activation；激活启动前从持久记录重建材料并与快照的 `contentHash` 比对，不一致则拒绝启动（`CONTINUATION_PENDING`），绝不注入与快照不同的内容。恢复路径执行相同校验，失败则不给启动计划。
8. **作用域与生命周期边界不变。** Continuation 只属于一个 Batch；跨 Batch 使用必须由 Lead 显式 `continue` 引用，`fresh` 不加载旧内容；新 Batch 永远新建 Sidekick；同批 resume（升级返回/返工）不重新注入跨批材料，原有初始化材料属于第一次激活。检索同域历史材料仍是允许的（ADR-0014/0015），但不会自动进入 System Prompt。

## Alternatives Considered

- **工具调用成功后立即发布 Continuation**：源程序可能未达安全边界，Handoff 可能失败，产生孤儿可用材料；否决。
- **Handoff 与 Continuation 分两个事务写**：破坏联合提交与幂等，崩溃时留下部分状态；否决。
- **Lead 默认接收正文**：增加上下文成本，违背 DEC-020 的「Lead 仅收 ref」；否决。
- **把缺失/过期当作未授权**：会让正常的回退路径变成权限错误，无法区分用户/运维问题；否决。
- **存储异常时静默回退 `fresh`**：掩盖数据丢失与事务失败；否决。
- **rework 后继续保留旧版本为 valid**：旧正文可能被再次注入，造成知识回退；否决。
- **启动时现读材料、不做快照校验**：存在 TOCTOU 窗口，且无法审计实际注入内容；否决。
- **使用客户端或模型提供的时间判断过期**：不可信；否决。

## Consequences

- 边界失败会留下 `candidate` 记录，它们不可消费、可审计；清理与留存策略不在 M4 冻结（OQ-010）。
- Lead 需要多一次显式查询才能阅读正文；这是上下文成本与知识迁移质量之间的取舍，默认路径不自动读取。
- 版本号是 Batch 内语义，不是全局序号；消费方必须使用引用与版本元数据，不能猜测下一个版本。
- 由于快照校验按内容哈希进行，任何在快照之后改变材料的写入都会让该激活拒绝启动，需要重新委派；这是正确性优先的代价。
- 迁移 v4 需要为 `continuations` 增加状态原因/被替代者/字节/完整性/作用域列并回填版本与字节数；旧记录没有 tag，按 ADR-0016 的命中规则读取。
- 测试必须覆盖：边界前不可消费、失败不发布、重复提交幂等、Lead 仅收 ref、解析矩阵各分支、rework 旧版失效与新版生成、存储失败不回退、快照不一致拒绝启动。

## Related Documents

- [ADR-0009：Handoff 两阶段持久化与 Effect Journal](./ADR-0009-handoff-effect-journal-and-recovery.md)
- [ADR-0011：正式 Handoff 类型与原生 resume](./ADR-0011-formal-handoff-kinds-and-native-resume.md)
- [ADR-0016：引用授权、预算与大对象 Artifact 存储](./ADR-0016-reference-authorization-budget-and-artifacts.md)
- [ADR-0018：Lead 修复补充与激活上下文快照](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md)
- [验收标准 AC-08、AC-14](../requirements/dsh-fusion-preset-acceptance.md)
