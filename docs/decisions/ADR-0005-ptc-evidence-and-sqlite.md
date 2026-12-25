# ADR-0005：PTC 原始工具证据接口与会话外私有 SQLite 存储

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M1 基线；完整证据索引留待 M4） |
| Date | 2026-11-28 |
| Deciders | 项目维护者 + M1-D 实测 |
| Scope | 证据来源、配对规则、SQLite 可用性、迁移与私有目录 |
| 需求基线 | [REQ-014/REQ-015](../requirements/dsh-fusion-preset.md)、[AC-20](../requirements/dsh-fusion-preset-acceptance.md) |
| 架构设计 | [ADD §8.1、§12.2](../architecture/dsh-fusion-preset.md) |

## Context

“严格区分模型陈述与事实证据”是项目核心不变量。PTC 下，外层 `run_code` 的返回值不足以证明内部做过什么：程序可以捕获内部错误并返回成功。

M1 在 pin 上确认：

- 内部调用有独立的 durable 会话事件：`tool/ptc-dispatch-start` 与 `tool/ptc-dispatch`，字段 `{rootCallId, parentCallId, subCallId, name, arguments, isError, content, error?}`，`subCallId` 形如 `<parentCallId>:ptc:<n>`；outer `tool/call`/`tool/result` 仍是普通工具事件。
- 目标 Node 运行时自带 `node:sqlite`（`DatabaseSync`，同步、WAL、事务可用）；DSH 安装树里可用的 storage 后端只有 JSON，`dsh-storage-sqlite` 未随 pin 安装。
- 插件私有目录没有专用 API；`dshHomePath()`（`@deepseek-ai/dsh-home-paths`）是 profile/home 相对路径的公开入口，插件需自行建子目录并收紧权限。

## Decision

1. **证据来源固定为会话事件**，不索引 `run_code` 输出：
   - `PtcEvidenceIndex` 以 `(sessionId, subCallId)` 为主键配对 start/settle；
   - 记录包含 `rootCallId`（与外层调用关联）、工具名、参数、状态、渲染内容、失败文本与事件序；
   - start 无 settle 时保持 `pending`，重启/重放由同一事件流重建一致结果。
2. **持久化**：`EvidenceSqliteStore` 使用 `node:sqlite`，schema 版本单调递增（当前 v1），未知新版本 fail-closed；目录 0700、文件 0600、`BEGIN IMMEDIATE` 事务、WAL；M2 用正式领域 schema 替换占位表，但迁移机制与存储合同不变。
3. 证据映射写入 host 服务（`ctx.dshFusionPreset.evidenceRecords(sessionId)`），供 M4 的 Tool Evidence Index 直接扩展。
4. 不把 JSONL 双写当权威，不引入 ORM/MQ；不依赖未安装的 `dsh-storage-sqlite`。

## Alternatives Considered

- **解析 `run_code` 输出作为证据**：无法区分被程序捕获的失败，被否决。
- **自建 JSONL 证据文件**：与既有 P0 反模式一致，查询/事务能力不足，被否决为主要实现（仅作降级内存索引）。
- **依赖 `dsh-storage-domain` + sqlite backend**：目标安装树未安装该 backend，且会引入上游包选择；M1 选择直接使用 `node:sqlite`（M2 再评估 storage-domain 适配层）。

## Consequences

- 内部失败只有 message 文本可入库（PTC 只回传 message），结构化 `code` 仅在外层结果上可用；M4 需按需扩展。
- SQLite 不可用时 host 记录警告并降级为内存索引，不阻断会话（M1 的 fail-closed 仅约束“已打开的 DB 出现未知 schema”）。
- 私有目录路径需由调用方提供（默认 `dshHomePath` 派生），M2 统一封装。

## Related Documents

- [ADR-0003](./ADR-0003-native-ptc-and-handoff-termination.md)
- [M1 验证报告](../reference/m1-verification-report.md)
