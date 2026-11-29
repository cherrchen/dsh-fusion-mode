<div align="center">

# M4 通信池、工具证据与续接组装的必守事实（Agent 知识）

中文 | [English](./m4-communication-evidence-continuation.en.md)

</div>

## 背景

M4（2026-11-29）在 M3 的原生双 Agent 主链、Schema v3 与统一 Effect Dispatch 之上，建立可检索的会话级通信池、以真实原生事件为准的工具证据索引、Continuation 联合提交与版本解析、Lead 修复补充与确定性 System Prompt 装配，并真正装配双角色原生 Compaction；同时完成四项 M3 遗留工程修复（PF-01～PF-04）。以下事实供 M5 及后续里程碑复用，避免重新踩坑与重复代码考古；完整证据见 [M4 验证报告](../../docs/reference/m4-verification-report.md)、[M4 状态与 Schema 参考](../../docs/reference/m4-state-schema.md) 与 ADR-0014～0019。

## 必须保持的事实与不变量

1. **Schema v4 是一次权威切换，不是叠加。** 新建 `tool_evidence` 作为原始工具证据的唯一权威；M1 的 `ptc_tool_calls` 原样保留为历史表、不再写入，也不回填或改写；v4 迁移只新增表/列与回填派生值（字节数、`requested_strategy`/`effective_strategy`），不重写历史业务语义；未知更高版本在写入前拒绝。
2. **发生身份是四元组，不是全局调用 id。** 一条证据由 `(leadSessionId, nativeSessionId, nativeCallId, occurrenceSeq)` 确定，`occurrenceSeq` 是该调用首次被观察到的事件序号；`evidenceId = ev_ + sha256(四元组)[0..32]`；唯一键 `(lead_session_id, native_session_id, native_call_id, occurrence_seq)` 保证重放幂等。`nativeCallId` 可跨 Session/代际复用，身份绝不能从 `rootCallId` 等全局值推导。
3. **Call 与 Result 各自记录事件序号。** `call_event_seq` 与 `result_event_seq` 不相等、不可互替；配对键是 `(leadSessionId, nativeSessionId, nativeCallId)`；结果先到时先以结果事件建行，迟到的 call 事件是独立观察、不把已结算行降级为 `pending`；重复/迟到 result 只在 `result_event_seq IS NULL` 条件下结算一次。
4. **业务状态与内容完整性是两个独立维度。** `result_status` 的 `pending` 与 `cancelled` 都不是成功；`completeness` 的 `truncated/pruned/unavailable` 只描述保留副本，成功调用也可能不完整。`collab_*` 是控制类工具，不进入工作证据索引；外层 `run_code` 的返回值永不作为证据。
5. **引用先比对作用域，再读取。** 模型可见引用统一为 `<12 位小写十六进制 scopeTag>~<rawId>`（`rawId` 前缀 `comm_`/`ev_`/`cont_`/`rep_`）；宿主顺序固定为「解析 → 记录族校验 → 作用域标签比对 → 同域读取」，外域标签立即 `NOT_AUTHORIZED`，不读取也不泄露其它域是否存在该记录。标签由 Lead Session id 的纯 JS FNV-1a-64 前 12 位派生，是路由提示而非秘密或凭据。
6. **旧的无标签引用只在「同域命中」时被接受。** M1～M3 引用没有标签，无法证明作用域：同域读取命中即接受，未命中归类为「作用域不可确认」并保守拒绝，绝不当作域内缺失，也不能因此回退 `fresh`。
7. **Fresh/Continue 是显式矩阵，不是静默回退。** `fresh` 携带引用、或 `continue` 缺少引用 → `INVALID_ARGUMENT`；外域、`revoked`、无标签且未命中 → `NOT_AUTHORIZED`；`candidate` → `CONTINUATION_PENDING`（pending 不是缺失）；可证明的同域缺失 → `fresh`（原因 `missing`）、`superseded` → `fresh`（`superseded`）、`expired`/超过 `expiresAt` → `fresh`（`expired`）、正文完整性 unavailable 按 `missing`；其余非 `valid` 状态 → `fresh`（`invalid`）。回退原因随激活上下文快照持久化；存储异常中止整个委派，绝不静默降级。
8. **Continuation 只在原生安全边界发布，Lead 只收引用。** Completion 与 Continuation 在同一事务联合提交；candidate 只在外层程序结果提交的安全边界事务内转 `valid`；源程序失败或 Handoff 被拒则保持未发布、不可消费。版本每 Batch 单调递增（`candidate → valid → superseded | expired | revoked`），rework 使旧版 `superseded` 并生成新版；Lead 报告只含 `continuationRef` 与版本，正文经 `collab_query_continuation` 按需读取，`revoked` 材料永不因回退重新可读。
9. **激活上下文快照关闭 TOCTOU 窗口。** 委派事务内完成「解析策略 → 读取材料 → 装配 → 持久化快照」（`contentHash`、预算、`continuationId/version`、`repairIds`）；激活启动前从持久记录重新装配并比对 `contentHash`，不一致则 `CONTINUATION_PENDING` 拒绝启动，绝不注入与快照不同的内容；恢复路径执行同一校验。
10. **修复补充是 Lead 的持久事实，不新增工具。** `collab_batch_accept` 以 `repairFacts/repairEvidenceRefs/repairBaseContinuationRef` 扩展记录修复，Lead-only、与验收同事务、按真实原生操作身份幂等（`operation_key` 唯一）、绑定 `baseContinuationVersion`；只有绑定基准的修复参与 `continue` 装配，顺序固定为 Continuation 在前、修复按 revision 升序且最新在最后；`fresh` 不加载任何材料。
11. **预算只有一个真源，且按真实 UTF-8 字节计量。** 所有限制来自 `packages/contracts/src/budget.ts` 的 `FUSION_BUDGET`（search 默认 20/上限 100、单次响应 64 KiB、单条 communication 16 KiB、单条 continuation 32 KiB、单次交接材料 128 KiB、单次 Query 引用 64）；字节一律 `utf8ByteLength`，禁止用 `.length`；超限返回 `EVIDENCE_BUDGET_EXCEEDED`，绝不静默截断后仍标记 `full`。
12. **PF-01～PF-04 的行为不可回退。** 发布标记区分「可证明未产生副作用」的已知失败与 uncertain；uncertain 永不恢复旧 owner、永不重放、永不投递，数据库无法记录时进程内 fail-closed 冻结且重启后以持久状态为准；resume 在末尾同步核验 Stop/owner/epoch/Handoff 后才在同一同步块投递 followup，失败安全释放已恢复 Agent；release 之后迟到的 disposer 仍执行且只执行一次、清理失败可诊断；锁与 takeover 标记通过「临时文件 + fsync + 排他硬链接」发布；只有成功发布当前 takeover 标记的进程可以清理陈旧主锁，删除前复核记录归属（pid+nonce 未变且 pid 不存活）；已存在的 takeover 标记永不自动删除或接管，否则 fail closed 并要求人工清理（完整合同见 ADR-0025，ADR-0019 的锁部分已被其替代）。
13. **Artifact 内容地址不是访问授权。** 内容寻址只证明「字节就是记录声称的字节」；读取仍须先经作用域授权。发布是原子的（临时文件 + fsync + 排他硬链接），已存在对象只校验不覆盖；每次读取复核哈希；孤儿回收必须由掌握完整引用集的调用方发起。
14. **Compaction 需要显式接线，且只能压缩空闲 Agent。** 组合需挂载 `@deepseek-ai/dsh-compaction` + `dsh-compaction-basic` + `dsh-token-meter`（devDependencies 固定同一 Pin，`compat:check` 仍须通过）；E2 组合里引擎 `auto: false`，测试用 `ctx.compaction.compactNow(agent, signal)` 显式触发，被压缩的 Agent 必须处于空闲（idle）状态。压缩不替换 Session 身份，早于压缩的证据仍可查询。M1～M3 从未装配原生 Compaction，不得把 M4 的压缩证据回溯为 M1～M3 的结论。

## 常用验证入口

```sh
pnpm test                    # E1 单元 + 真实 SQLite（Schema v4 迁移、引用授权、预算、证据身份、Artifact、PF 回归）
pnpm e2e:m4                  # 真实 Web Host + 浏览器 M4 主链（脚本化 Provider）
pnpm e2e:m4:headless         # 无 UI 的真实 Host（Web profile 组合 + sessionController）
pnpm e2e:m1                  # M1/M2/M3 回归
pnpm e2e:m2                  # 跨进程恢复
pnpm e2e:m3                  # 双批主链回归
pnpm e2e:m3:headless         # 无 UI 主链回归
pnpm e2e:m3:lock             # 单写者锁回归
pnpm docs:check && git diff --check
```

## 容易踩的坑

- **E4 真实 Provider 未授权未运行。** 脚本化 Provider 只证明检索、引用、装配与压缩机制；不要据此宣称模型自主选择能力、缓存收益或成本结论。
- **`dsh headless` 不能承载 preset 会话。** 上游 `assertAdoptable` 显式拒绝 `agentPreset` 会话；无 UI 证据必须用真实 Host 组合（Web profile + `ctx.sessionController`）驱动，不能改上游，也不能拿 Native Testkit 冒充真实 Host。
- **rc.5 没有 `ctx.sessionQuery` 具体实现。** 公开 API 无法枚举完整原生历史；M4 只保证已持久化证据的重启恢复，不宣称全量回填，也不要计划从 Session 日志重建全部旧证据。
- **Artifact 尚未自动外置超大载荷。** 证据查询路径不会自动把超大正文转 Artifact；超限仍以 `EVIDENCE_BUDGET_EXCEEDED` 明确拒绝，不要假设查询会自动转存。
- **Compaction 是组合层能力。** 生产 Host 自己装配压缩；testkit 只有 `compaction: true` 才挂载，且 `compactNow` 必须对空闲 Agent 调用——有在途 turn 时先等待空闲，否则触发的是运行中状态而非可压缩状态。
- **`collab_*` 仍然只是 PTC 程序内 SDK 绑定。** 新增的五个检索工具不得出现在直接工具面、Standard/PTC preset 或客户端可调用列表中。
- **不要手写裸引用。** 模型或测试传入的引用必须带正确 `scopeTag`；外域 id、伪造标签或篡改 cursor 都会被 `NOT_AUTHORIZED`/`INVALID_ARGUMENT` 拒绝，无标签裸 id 只在同域命中时被接受。
- **预算断言要按字节。** CJK 与辅助平面字符的 UTF-8 字节数大于 `.length`；用字符串长度写断言会放过真实超限。
- **快照不一致导致拒绝启动是正确行为。** 不要为了「能跑」跳过重新装配或哈希校验，也不要手工改 `content_hash`；正确做法是重新发起委派。
- **锁文件可能需要人工清理。** 清理者崩溃可能残留 `.lock.takeover`；此时任何自动接管都会 fail closed。先确认没有 Host 进程，再按错误提示删除 `.lock` 与 `.lock.takeover`，绝不删除活动 writer 的记录。
