<div align="center">

# 决策记录（Architecture Decision Records）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

Architecture Decision Records（ADR），用于记录重要架构与工程决策：

- Context（背景）；
- Decision（决策）；
- Alternatives（备选方案）；
- Consequences（影响）。

## 不应该存放什么

- 未形成决策的讨论或提案；
- 日常开发计划（放入 `../plans/`）。

## 当前状态

- [ADR-0001-dsh-fusion-mode-decision-baseline.md](./ADR-0001-dsh-fusion-mode-decision-baseline.md) — 立项决策基线：将 DEC-001～048 固化为可追溯的决策记录，区分已确认、候选与已替代方案（Accepted；项目立项评审待完成）。
- [ADR-0002-fusion-mode-as-native-agent-preset.md](./ADR-0002-fusion-mode-as-native-agent-preset.md) — 独立 Fusion Mode 以原生 Agent Preset 程序化注册，含模式隔离与 headless 降级（M1 冻结）。
- [ADR-0003-native-ptc-and-handoff-termination.md](./ADR-0003-native-ptc-and-handoff-termination.md) — 复用原生 PTC 呈现协作工具，并冻结 Handoff 两阶段终止与单调守卫合同（M1 冻结）。
- [ADR-0004-sidekick-independent-approval.md](./ADR-0004-sidekick-independent-approval.md) — Sidekick 独立审批走原生 `ask` 策略恢复 + 原生 UI，不自动批准、不转交 Lead（M1 冻结；产品化留待 M6）。
- [ADR-0005-ptc-evidence-and-sqlite.md](./ADR-0005-ptc-evidence-and-sqlite.md) — PTC 原始证据以会话事件配对，插件私有 SQLite 以 `node:sqlite` 承载（M1 冻结；完整索引留待 M4）。
- [ADR-0006-client-extension-surface.md](./ADR-0006-client-extension-surface.md) — M1 客户端只交付 client module 骨架；不新增 Remote endpoint 的既有接口限制与 M7 前置条件（M1 冻结）。
- [ADR-0007-durable-session-scoped-state.md](./ADR-0007-durable-session-scoped-state.md) — 以 Lead Session 为作用域的持久化事务状态服务；SQLite 是业务状态唯一权威，生产 fail closed，进程内句柄不成为业务状态（M2 冻结）。
- [ADR-0008-storage-migration-and-lifecycle.md](./ADR-0008-storage-migration-and-lifecycle.md) — Schema 单调迁移、M1 旧证据保留但不归属任何域、私有路径/权限/单写者锁与关闭生命周期（M2 冻结）。
- [ADR-0009-handoff-effect-journal-and-recovery.md](./ADR-0009-handoff-effect-journal-and-recovery.md) — Handoff 两阶段持久化、Effect 写前日志、Operation Key 幂等与保守恢复/Uncertain（M2 冻结）。
- [ADR-0010-native-session-multi-activation-lifecycle.md](./ADR-0010-native-session-multi-activation-lifecycle.md) — 同一 Native Session 可在同一 Batch 内拥有多个先后有效的 Activation；Schema v3 以部分唯一索引保证同时最多一个有效激活（M3）。
- [ADR-0011-formal-handoff-kinds-and-native-resume.md](./ADR-0011-formal-handoff-kinds-and-native-resume.md) — 五类模型自主 Handoff 共用两阶段状态机；同批升级/返工通过原生 Agent resume 恢复原 Sidekick Session；Completion 后保留、终态后终止（M3）。
- [ADR-0012-unified-native-effect-dispatch.md](./ADR-0012-unified-native-effect-dispatch.md) — 统一 Effect Dispatch：prepare 可等待、finalize+invoke 同一同步块、取消句柄先登记、回执按代际核验（M3）。
- [ADR-0013-schema-v3-and-single-writer-lock.md](./ADR-0013-schema-v3-and-single-writer-lock.md) — Schema v3 单调迁移与单写者锁修正：原子发布、不可确认即拒绝接管、单写者陈旧接管、身份校验释放（M3）。
- [ADR-0014-communication-pool-search-and-permanent-scope.md](./ADR-0014-communication-pool-search-and-permanent-scope.md) — 通信池 Search/Query 与永久域隔离：`<scopeTag>~<rawId>` 作用域引用、读取前授权、keyset 游标、UTF-8 字节预算与语义重复/事务幂等（M4 冻结）。
- [ADR-0015-native-tool-evidence-identity-and-completeness.md](./ADR-0015-native-tool-evidence-identity-and-completeness.md) — 原生工具证据的发生身份与完整性：v4 `tool_evidence` 唯一权威、四元组发生身份、call/result 事件序号分离、业务状态与内容完整性分离、控制类工具不入索引（M4 冻结）。
- [ADR-0016-reference-authorization-budget-and-artifacts.md](./ADR-0016-reference-authorization-budget-and-artifacts.md) — 引用授权、统一预算与大对象 Artifact 存储：读取前作用域比对、单一 UTF-8 字节预算真源、内容寻址 Artifact 的原子发布/哈希复核/孤儿回收，且内容地址不构成访问授权（M4 冻结）。
- [ADR-0017-continuation-joint-submission-and-resolution.md](./ADR-0017-continuation-joint-submission-and-resolution.md) — Continuation 联合提交、版本生命周期与 Fresh/Continue 解析：仅原生安全边界后发布、Lead 只收引用、显式解析矩阵与激活上下文快照关闭 TOCTOU、存储异常不静默降级（M4 冻结）。
- [ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md) — Lead 修复补充与激活上下文快照：复用验收扩展、真实操作幂等、绑定基准 Continuation 版本、确定性装配（Continuation 在前、最新修复最后）与启动前哈希校验（M4 冻结）。
- [ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md](./ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md) — M3 遗留四项工程修复：真正的 Uncertain 持久化与进程内 fail-closed、Resume 的最终同步 Stop 核验、迟到句柄清理与诊断、接管锁的 rename-quarantine 复核协议（M4 冻结）。
- 实施期其余架构决策（Runtime 兜底、客户端角色视图、打包发布等）仍未冻结；计划与编号映射见[路线图](../roadmap/README.md)。

不要提前创建空的 ADR 文件；仅在做出真实决策时新增。

## 推荐命名

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

编号递增，标题使用小写中划线。