# ADR-0015：原生工具证据的发生身份与完整性

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M4） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M4 正式开发授权）+ M4 源码与门禁实测 |
| Scope | 原始工具证据的事件归一化、发生身份、调用/结果配对、状态与完整性、重启与乱序、归属与控制类工具分类 |
| 关联 | ADR-0005、ADR-0007、ADR-0016；DEC-014、DEC-043、DEC-050；AC-04、AC-06、AC-12 |
| 需求基线 | [REQ-007、REQ-008、REQ-015、REQ-020](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §8.1、§10.1](../architecture/dsh-fusion-preset.md) |
| 计划 | [M4 通信池、工具证据与续接组装实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| 路线图 | [M4](../roadmap/README.md) |

## Context

REQ-020 与 DEC-050 要求原始工具证据来自真实原生事件，外层 `run_code` 的返回值不得冒充内部工具证据。M1 的实现是进程内 `Map` 配对：只索引内层 PTC 事件，以 `(sessionId, subCallId)` 为键；缺失 start 时用 result 的事件序号冒充；没有持久查询面、没有字节预算、没有归属记录。进程重启后这些证据全部丢失，乱序事件可能把两次调用配错，而「调用已成功」与「保留的原文是否完整」也被混为一谈。

M4-B 要把证据升级为持久的唯一权威：以原生 Session 日志为来源，索引外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`，在重启、重复事件、结果先到与迟到结果等情况下都给出可解释、可复核的记录。

## Decision

1. **发生身份是四元组，不是全局调用 id。** 一条证据由 `(leadSessionId, nativeSessionId, nativeCallId, occurrenceSeq)` 确定，其中 `occurrenceSeq` 是该调用第一次被观察到的事件序号；`evidenceId` 等于 `ev_` 加该四元组 SHA-256 的前 32 位十六进制。数据库唯一键 `(lead_session_id, native_session_id, native_call_id, occurrence_seq)` 保证重放幂等；同一 `nativeCallId` 出现在两个 Session 或两个域不会碰撞，身份也绝不从 `rootCallId` 等全局值推导。
2. **调用事件与结果事件各自记录序号。** 记录分别保存可空的 `callEventSeq` 与 `resultEventSeq`，`occurrenceSeq` 只表示「首次观察」；配对键是 `(leadSessionId, nativeSessionId, nativeCallId)`，不使用可能被复用的 `rootCallId` 单独配对。归一化模块 `packages/host/src/evidence/occurrence.ts` 只做纯事件到发生记录的转换，不读写存储、不持有状态，也不读取外层程序返回值。
3. **业务结果状态与内容完整性是两个独立维度。** 状态取 `pending`/`success`/`failure`/`cancelled`/`unknown`：`pending` 不是成功，`cancelled` 也不是成功；PTC 的结构化错误中出现 abort/cancel 信号时判为 `cancelled`，其余错误为 `failure`。完整性取 `full`/`truncated`/`pruned`/`preview`/`unavailable`，描述保留副本而非业务结果；成功调用也可能因预算被截断或因原生剪枝而不可用。未完成调用不得作为验收通过证据（REQ-007），模型自述也不能被提升为证据。
4. **重启、重复与乱序都有确定规则。** 首次观察决定身份；正常顺序下 call 事件先写入 `pending` 行（身份取 call 事件序号），result 事件按配对键找到该行并在 `result_event_seq IS NULL` 的条件下一次性结算。重复的 call 事件命中唯一键，保留既有行；重复或迟到的 result 不重写已记录结果；结果先于调用到达时由 result 事件以自身事件序号创建发生记录，随后到达的 call 事件是独立观察，不会把已结算记录改回 `pending`，也不会改写其结果。所有规则落在 SQL 唯一键与条件更新上，重启重放与并发重复都不会产生第二种身份；历史无法恢复时不伪造，按 `unknown`/`unavailable` 如实记录。
5. **工作类与控制类工具分开。** 名称以 `collab_` 开头的调用是协作控制面，归类为 `control`，不进入工作证据索引——它们的行为已由 Audit/Handoff/Effect/Communication 自身记录追溯；其余工具为 `work`，只有 `category = 'work'` 对检索可见。外层 `tool/result` 事件不携带工具名，归一化时留空并判为 `work`；正常顺序下名称与分类由先到的调用事件确定，结果事件只结算业务状态与内容，不再改写名称/分类。
6. **归属在调用时确定，迟到结果沿用原归属。** 调用发生时按持久 RoleBinding 记录 `sourceRole`、`userTaskId`、`batchId`、`activationId`；结果到达时优先沿用尚未结算调用记录的归属，而不是取结果到达时域内的「当前批次」。无法证明历史归属的记录标记 `originKnown = 0`，不归属任何任务/批次，也不因查询而改变归属。
7. **检索面有界且显式。** `collab_search_tool_calls` 支持 `query`、`toolName`、`status`、`batchId`、`sourceRole`、`cursor`、`limit`，按 `(occurrence_seq, evidence_id)` 稳定排序；`collab_query_tool_calls` 按引用整批授权后读取。两者返回原生参数、结果或可取得的表示、错误文本、调用/结果事件序号、`rootCallId`/`parentCallId`/`subCallId` 关联、状态、完整性、内容哈希、字节数与归属，并受 ADR-0016 的响应预算与引用数量上限约束。
8. **保留副本按 UTF-8 字节预算截断。** 单条发生记录的参数与结果合计受响应预算约束；超限时在 UTF-8 字符边界截断并附加 `[truncated]` 标记，完整性记 `truncated`，绝不静默裁剪后声称 `full`。内容哈希覆盖保留的参数/结果对，用于复核完整性。
9. **M1 历史表保留但不写入。** Schema v4 新建 `tool_evidence` 作为唯一证据权威；`ptc_tool_calls` 原样保留为 M1 历史，不再写入。查询不得回填或改写历史表。

## Alternatives Considered

- **继续进程内 `Map` 配对**：重启即丢失，乱序会配错，缺失 start 时只能伪造序号；否决。
- **只按全局 `rootCallId` 或 `callId` 配对**：跨 Session/跨域存在同 id 串线风险；否决。
- **以外层 `run_code` 返回值作为证据**：REQ-020 明确禁止，且返回值是程序输出而非原始调用记录；否决。
- **把成功状态当作完整性**：业务成功与「原文是否保留完整」无关，会掩盖剪枝与截断；否决。
- **重复结果覆盖已有结果**：破坏审计与幂等；否决。
- **把控制类工具也写入工作证据**：与 Audit/Handoff 等记录重复，增加噪声与预算消耗；否决。

## Consequences

- 证据查询必须显式按引用或过滤条件发起；`pending` 记录可见但不能作为验收证据。
- 原生剪枝后的原文无法由插件恢复，只能如实报告 `pruned`/`unavailable`；rc.5 未装配 `ctx.sessionQuery` 的完整历史枚举，重启恢复只覆盖已持久化证据，这是记录在案的能力边界。
- Schema v4 迁移必须保留 v1～v3 数据；查询与投影只读 `tool_evidence`。
- 预算、归属与控制类过滤都需要负例测试：重复/乱序/迟到、跨域同 id、无归属、控制类工具不出现在工作检索、超限截断标记。
- 证据身份一旦写入即不可变；同一真实调用的后续事件只能补充其结算字段，不能产生第二条身份。

## Related Documents

- [ADR-0005：PTC 原始证据与 SQLite](./ADR-0005-ptc-evidence-and-sqlite.md)
- [ADR-0014：通信池检索与永久作用域引用](./ADR-0014-communication-pool-search-and-permanent-scope.md)
- [ADR-0016：引用授权、预算与大对象 Artifact 存储](./ADR-0016-reference-authorization-budget-and-artifacts.md)
- [M4 实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md)
- [验收标准 AC-04、AC-06](../requirements/dsh-fusion-preset-acceptance.md)
