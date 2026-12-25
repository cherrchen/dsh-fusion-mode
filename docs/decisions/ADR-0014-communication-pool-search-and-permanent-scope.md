# ADR-0014：通信池检索与永久作用域引用

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M4） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M4 正式开发授权）+ M4 源码与门禁实测 |
| Scope | Communication Pool 的 Search/Query、稳定引用、keyset 分页、UTF-8 预算、域隔离与写入幂等 |
| 关联 | ADR-0007、ADR-0016；DEC-012、DEC-013、DEC-014、DEC-043；AC-04 |
| 需求基线 | [REQ-006、REQ-007、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §4、§8.1、§10.1](../architecture/dsh-fusion-preset.md) |
| 计划 | [M4 通信池、工具证据与续接组装实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| 路线图 | [M4](../roadmap/README.md) |

## Context

REQ-006 要求通信池允许语义重复、按需检索、不自动全量注入；DEC-043 要求每个 Lead Session 的通信池永久隔离。M1～M3 已经落地 `communications` 表、写入工具与交接时的显式选取，但没有面向模型的 Search/Query：模型只能看到交接中选定的少量记录，无法主动定位同域历史；引用只是记录 id 字符串，没有作用域标记；返回条数、单条大小与响应大小都没有统一预算。

这也带来三个工程问题。第一，作用域授权必须发生在读取之前：如果先按 id 读取再判断归属，拒绝路径就会暴露外域记录是否存在。第二，分页必须对并发追加稳定：通信池的 `seq` 在并发写入下持续增长，offset 分页会重复或跳过同一条记录。第三，预算必须按真实 UTF-8 字节计算：以 JavaScript 字符串长度代替字节数会低估 CJK 与辅助平面字符，使「未超限」的判定失真。

M4-A 的目标因此是在不改变「池只追加、允许语义重复」的前提下，提供有界、确定、可拒绝的检索面。

## Decision

1. **模型可见引用统一为 `<scopeTag>~<rawId>`。** `scopeTag` 是 Lead Session id 的纯 JS FNV-1a-64 摘要的前 12 位小写十六进制字符（`contracts` 不依赖 Node）；`rawId` 保留记录族的稳定前缀（`comm_`、`ev_`、`cont_`、`rep_`）。标签是路由提示而非秘密，真正的权威仍是随后的同域数据库读取。
2. **授权顺序固定为「解析 → 记录族校验 → 作用域标签比对 → 同域读取」。** 标签与本域不一致时立即返回 `NOT_AUTHORIZED`，不读取任何其它域数据、不泄露其存在性。缺少分隔符的引用是 M1～M3 旧标识（`scopeTag = null`）：只在同域读取命中时被接受；未命中无法证明是「本域缺失」，归类为作用域不可确认并保守拒绝，不自动回退 `fresh`（回退语义见 ADR-0017）。
3. **两个只读工具覆盖检索面。** `collab_search_communications` 接受 `query`（对保留内容与标签做不区分大小写的子串匹配）、`batchId`、`userTaskId`、`sourceRole`、`cursor`、`limit`，返回稳定 `ref`、域内 `seq`、来源角色/Session、归属、时间、完整性、UTF-8 字节数、是否为全文以及 `nextCursor`。`collab_query_communications` 接受引用列表，**先整批授权、再读取**；同域缺失的记录不出现在结果中，无标签且未命中的引用拒绝。两者都在受信 Actor 的作用域事务内执行。
4. **分页是 keyset，游标绑定作用域、查询与排序。** 搜索按域内 `seq` 升序，页面用上一页最后一条的 `seq` 作为下界；游标编码 `scopeTag`、规范化过滤条件的指纹（SHA-256 前 16 位十六进制，片段以 NUL 连接）、排序语义标识与位置，并附自校验摘要。篡改/损坏的游标 `INVALID_ARGUMENT`；外域游标 `NOT_AUTHORIZED`；同一域内但过滤器不同的游标 `INVALID_ARGUMENT`；绝不静默从第一页重来。
5. **预算是单一真源，按真实 UTF-8 字节计量。** 所有限制来自 `packages/contracts/src/budget.ts` 的 `FUSION_BUDGET`，宿主与工具不各自复制常量；字节一律用 `utf8ByteLength` 计算。搜索默认 20 条、单页至多 100 条；单次响应至多 64 KiB（按整条记录裁剪，保留前缀并给出 `nextCursor`；单条即超限则失败）；单条通信记录写入时至多 16 KiB；单次 Query 至多 64 个引用。超限返回 `EVIDENCE_BUDGET_EXCEEDED` 并附可执行建议，绝不静默截断后仍标记 `full`。
6. **不存在跨域查询。** 所有检索谓词以 `lead_session_id` 起始；同一 Workspace、相同模型或物理上共用一个 SQLite 文件都不构成共享通信池。模型工具、客户端投影与未来 Remote 都不得提供跨域搜索或导出；域隔离与「不泄露存在性」由第 2 条的作用域比对和本条的查询作用域共同保证。
7. **允许语义重复，事务幂等按真实原生操作身份。** 不同调用提交相同内容会得到两条独立记录；同一真实原生调用的重复投递返回既有 `ref` 与 `seq`；同一操作键携带不同内容或标签则返回 `CONFLICT`。记录只追加，`seq` 每域单调递增，检索使用参数化 SQL 与确定性排序，不使用向量、embedding 或语义打分。
8. **检索结果不参与权限判定。** 命中记录只是参考数据；它不提高角色权限、不改变所有权，也不自动注入任何上下文。被选入交接的材料仍需按引用逐条校验（ADR-0016）。

## Alternatives Considered

- **offset/limit 分页**：并发追加会重复或跳过记录，无法给出稳定视图；否决。
- **游标只携带 `seq`**：可被跨查询、跨域重放，进而枚举未请求的视图；否决。
- **共享池或跨域检索（同 Workspace 合并）**：直接违反 DEC-043 的永久隔离；否决。
- **按内容哈希去重或自动语义打分**：引入框架对「重要性」的判断，并丢失有意保留的语义重复；否决（DEC-013、DEC-029）。
- **全量注入通信池或订阅式推送**：增加上下文与唤醒成本，违反「按需检索」与 Lead 休眠；否决。
- **用 `.length` 计量预算**：低估 CJK 与辅助平面字符的字节数；否决。

## Consequences

- 受响应预算影响，一页可能在记录数未满时提前结束；调用方必须消费 `nextCursor` 继续，不能把「本页结束」当作「视图结束」。
- 引用格式与游标格式都是模型可见的持久合同；修改需要迁移或兼容层。M1～M3 旧记录以 `scope_tag = ''` 保留，只能按第 2 条的「命中即接受」读取。
- 检索不是全文索引：子串匹配与 `seq`/角色/批次索引足以支撑会话级池，但不是搜索排序或相关性系统；M4 不引入新的存储引擎。
- 写入幂等依赖真实原生调用身份；模型无法用自报 id 制造重复或冒充他域记录。
- 测试必须覆盖：外域引用/游标拒绝、篡改游标、过滤器指纹不匹配、UTF-8 超限、并发追加下的分页稳定性与重复投递幂等。

## Related Documents

- [ADR-0007：以 Lead Session 为作用域的持久化事务状态服务](./ADR-0007-durable-session-scoped-state.md)
- [ADR-0016：引用授权、预算与大对象 Artifact 存储](./ADR-0016-reference-authorization-budget-and-artifacts.md)
- [ADR-0017：Continuation 联合提交、版本生命周期与 Fresh/Continue 解析](./ADR-0017-continuation-joint-submission-and-resolution.md)
- [M3 协作状态与 Schema 参考](../reference/m3-state-schema.md)
- [验收标准 AC-04](../requirements/dsh-fusion-preset-acceptance.md)
