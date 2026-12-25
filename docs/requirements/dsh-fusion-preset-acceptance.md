# 验收标准（AC-01～24、S-01～10）

> 项目名称：`dsh-fusion-preset`（DSH 异构双 Agent 协作插件）

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | ACC-DSH-FUSION-MODE |
| 更新日期 | 2026-12-01 |
| 文档状态 | 目标验收标准。FND-RF 已关闭 PF-14～18/V-01/V-02，恢复 FND-01～10 原始语义（见 M7 Foundation 验证报告 §12）；M7 Implementation（M7-B～G）已交付正式客户端并取得 G7-01～11 证据，G7-12 的非嵌套 OS Sandbox 强制已由 2026-11-30 外部验证补齐（46/46，见 [M7 验证报告](../reference/m7-verification-report.md) §9）；M7 Final Closeout 最终候选已由 2026-12-01 非嵌套 macOS 外部验证在同一 Tarball 上复验（Sandbox 46/46、`verify:all` exit 0，见 §15.9）。M1 已完成并实测 AC-19～24、S-09～10（见 [M1 验证报告](../reference/m1-verification-report.md)）；M2 提供 S-01/S-04/S-06 的状态层证据与 AC-05/AC-12 的持久化基础（见 [M2 验证报告](../reference/m2-verification-report.md)）；M3 提供 AC-01/03/05/08/13 与 S-01/S-04/S-06 的主链证据（见 [M3 验证报告](../reference/m3-verification-report.md)）；M4 提供 AC-04/06/08/12/14/17 的证据映射（见 [M4 验证报告](../reference/m4-verification-report.md)）；M5 提供 AC-02/03/09/12（只读投影）/17（正式验收与返工工作流）/S-07（无用户编辑入口、刷新零副作用）的机制与证据映射（见 [M5 验证报告](../reference/m5-verification-report.md)）；M6 提供 AC-07/S-02（Stop 与纠正收敛）、AC-10/AC-16/S-08（Runtime 兜底）、AC-13（同批修订与废弃替代）、S-03（独立审批安全）与 S-06（保守恢复）的机制与证据映射（见 [M6 验证报告](../reference/m6-verification-report.md)）。AC/S 的最终发布判定仍在各自里程碑 |
| 需求基线 | [dsh-fusion-preset.md](./dsh-fusion-preset.md) |
| 架构设计 | [../architecture/dsh-fusion-preset.md](../architecture/dsh-fusion-preset.md) |
| 路线图 | [../roadmap/README.md](../roadmap/README.md) |
| 追踪矩阵 | [../reference/dsh-fusion-preset-traceability.md](../reference/dsh-fusion-preset-traceability.md) |

本文档定义功能验收标准（AC-01～24）与安全验收硬门槛（S-01～10），与需求基线、架构设计和实施路线图配合使用。执行完成不等于验收通过；未验证或延期项一律不得标记为通过。AC-19～24 与 S-09～10 由 M1 引入并在 M1 退出验收中实测，其余条目按里程碑实现后验证。

> **M2 证据映射（不是最终验收）**：S-01（会话域永久隔离，状态层）、S-04（交接事务与幂等的状态层）、S-06（保守故障恢复的状态层）与 AC-05/AC-12 的持久化基础已由 M2 的 G2 矩阵提供证据；真实模型、完整审批/恢复交互与正式 UI 仍分别由 M6/M7/M9 验证。映射与限制见 [M2 验证报告](../reference/m2-verification-report.md)。

> **M3 证据映射（不是最终验收）**：M3 以 G3 矩阵补齐 AC-01/03/05/08/13 与 S-01/S-04/S-06 的主链证据（双 Agent 生命周期、五类 Handoff、同批恢复与终态、真实 Host 主链与失败负例）；AC-04/06/07/09/14/17 的通信池、证据检索、Plan/Batch 与续接完整机制仍属 M4～M9。映射见 [M3 验证报告](../reference/m3-verification-report.md)。

> **M4 证据映射（不是最终验收）**：M4 以 G4 矩阵为 AC-04（通信/证据选择）、AC-06（Compaction 保留）、AC-08（Continue 资产 Lead 仅收引用）、AC-12（留存/隔离）、AC-14（续接解析矩阵）与 AC-17（Lead 修复增量）提供机制与证据；真实模型选择质量（M9）、审批与用户恢复产品化（M6）、正式客户端 UI（M7）、留存策略与全量安全发布验收（M8）仍未完成。详见 [M4 验证报告](../reference/m4-verification-report.md) 与本文第 4 节。

---

## 1. 功能验收标准（AC-01～24）与概念示例

### 1.1 功能验收清单

| 编号 | 关联需求 | 核心验收条件 | 负责里程碑 |
| :--- | :--- | :--- | :--- |
| **AC-01** | REQ-001, 010 | 同 Session 独立模型/上下文；Lead 跨 Turn 同身份，Sidekick 新建；新 Turn 默认 `Fresh`，允许显式合法 `Continue` | M3, M4, M9 |
| **AC-02** | REQ-002, 018 | 明确需求仅简短重述，咨询不改代码；无需用户读/编辑 Plan；无额外进度汇报；由 Lead 最终交付 | M5, M7, M9 |
| **AC-03** | REQ-003, 004, 005 | 多 Task Batch 内进度更新不唤醒 Lead，子任务结束不自动 Handoff；简单任务可由 Lead 直接执行 | M3, M5, M9 |
| **AC-04** | REQ-006, 007 | 同响应多工具调用与 `communicate`；Pool 允许语义重复；Handoff 仅注入选定通信与成对证据；未选记录仍可查 | M4, M9 |
| **AC-05** | REQ-007, 015 | 合法 Handoff 在安全边界交付，失败不切权；崩溃/重复提交不重复生效；`uncertain` 暂停；`concludeTurn` 无额外源请求 | M2, M3, M8 |
| **AC-06** | REQ-008 | 两角色原生 Compaction 后可检索持久化通信与保留的原始证据；剪枝/缺失明确标识，不冒充原文 | M4 |
| **AC-07** | REQ-009, 015 | 执行中用户纠正不等整批完成；安全取消或收敛；过期工作严禁执行，已完成副作用如实记录，权限不扩大 | M6 |
| **AC-08** | REQ-010, 011 | 同批升级及返工恢复原 Sidekick；新批新建；`Continue` 直接注入前任材料而 Lead 仅收 ref；`Fresh` 不注入 | M3, M4 |
| **AC-09** | REQ-012 | Batch 核对退出条件与真实单测证据；Lead 可自修或回交返工；全局集成验收；未验证/失败不标通过 | M5 |
| **AC-10** | REQ-013 | 持续等价失败触发兜底，仅附客观触发证据与 Pool 检索入口；正常长程/只读探索不误判；外部故障分流；用户优先 | M6, M9 |
| **AC-11** | REQ-014, 017 | 若采用 Profile 仅作策略倾向；真实模型对照如实记录质量、成本、时延、缓存与调用数（无虚假提升） | M9 |
| **AC-12** | REQ-015, 016 | 原生审批、权限隔离、恢复与留存、角色 UI 验证通过；未测试的远端/平台明确标注不支持 | M2, M4, M6, M7, M8 |
| **AC-13** | REQ-009, 010 | 同批修订不新建 Sidekick；废弃 Batch 后安全结束原 Sidekick 并为替代批新建；整体 Stop 不新建且不自动恢复 | M3, M6 |
| **AC-14** | REQ-011, 012, 015 | 缺失/过期 `continuationRef` 自动回退 `Fresh`；非法/外域拒绝；区分 `pending` 与存储错误；返工结束生成新版 | M4 |
| **AC-15** | REQ-002, 016 | Lead/Sidekick 分离视图与 Sidekick 过程可见；A2 独立工作台、只读 Plan 与原生交互按 M7 UI 规范；视觉状态反映真实活动；刷新无请求，无计划编辑（细化见 §7） | M7 |
| **AC-16** | REQ-013, 017 | 基于真实轨迹完成停滞检测、误判/漏判、时延与成本评估，完成阈值校准 | M6, M9 |
| **AC-17** | REQ-011, 012, 015 | Lead 自修后提供增量 delta，与有效前任续接共同注入下一 Sidekick System Prompt；最新修复优先，不唤醒前任 | M4, M5 |
| **AC-18** | REQ-016, 017 | 按已确认 M7 UI 规范完成扩展能力验证、技术方案评审、真实浏览器正式交互与安全验收（细化见 §7） | M7, M8 |
| **AC-19** | REQ-019 | Fusion 是原生独立模式（agent preset `fusion`）：可在真实客户端识别与选择，拥有独立角色/提示词/工具可见性/模型路由；Standard、PTC、Minimal 及其他模式组合与行为零改动 | M1（已通过） |
| **AC-20** | REQ-020 | Lead 与 Sidekick 复用原生 PTC：模型只直调 `run_code`，`collab_*` 仅以生成 SDK 绑定出现；原生工具与协作工具可在同一程序内使用；协作工具不出现在非 Fusion 模式 | M1（已通过） |
| **AC-21** | REQ-016, 020 | Sidekick 独立审批：请求归属 Sidekick 会话并由真实原生权限链路产生；allow-once 后原操作继续、deny 无副作用；等待审批期间 Lead 休眠；Stop 后迟到审批不得恢复旧操作 | M1（接口通过；生产化 M6） |
| **AC-22** | REQ-009, 020 | 整体协作 Stop：Stop 停止整个协作域（Lead + 活动 Sidekick + pending 审批），在途 PTC 程序与内部调用安全取消/收敛；不自动 handoff、不创建替代 Sidekick、不唤醒；无旧 Batch 等待 | M1（接口通过） |
| **AC-23** | REQ-010, 011, 019 | 首次激活预绑定：模型请求前确定性绑定 Lead/Task/Batch/Sidekick 身份/路由/Fresh-Continue/上下文；双域不串域；`continue` 材料进入真实 System Prompt 且不扩大权限，`fresh` 不继承 | M1（已通过） |
| **AC-24** | REQ-007, 020 | PTC 内 Handoff 终止：成功后源不再发模型请求且旧程序不能继续业务工具；目标在源安全边界后启动；失败不切权；重复 handoff 不建重复 Agent；不在工具回调内自等 Turn | M1（已通过） |

### 1.2 概念交互数据示例

> 以下 JSON 仅用于辅助理解数据流转结构，不代表最终强规定的参数命名；`evidenceRefs` 均由 Runtime 绑定来源并校验。

**1. Global Plan 与 Batch 定义示例**：
```json
{
  "planId": "plan_001",
  "revision": 1,
  "objective": "实现 DSH 插件通信工具",
  "constraints": ["不修改 DSH 上游源码", "保留原生权限"],
  "tasks": [
    {"id": "T1", "title": "调查接口", "assignee": "sidekick", "dependencies": []},
    {"id": "T2", "title": "确定接口合同", "assignee": "lead", "dependencies": ["T1"]},
    {"id": "T3", "title": "实现通信工具", "assignee": "sidekick", "dependencies": ["T2"]},
    {"id": "T4", "title": "编写单元测试", "assignee": "sidekick", "dependencies": ["T3"]}
  ],
  "batch": {
    "id": "B2",
    "taskIds": ["T3", "T4"],
    "planRevision": 1,
    "acceptanceCriteria": ["相关单元测试通过", "业务错误不会误触发交接"]
  }
}
```

**2. 批次完成交接（Completion Handoff）示例**：
Sidekick 执行期间写入了语义近似的 `comm_017` 与 `comm_018`，交接时仅主动选取 `comm_017` 与关键工具证据 `ev_sidekickB2_042`，并联合提交 Continuation：
```json
{
  "kind": "complete",
  "batchId": "B2",
  "message": "批次完成，相关单元测试通过。",
  "communicationRefs": ["comm_017"],
  "toolCallRefs": ["ev_sidekickB2_042"],
  "continuation": {
    "prompt": "后续集成时应验证原生工具批次结束与交接时序。",
    "evidenceRefs": ["ev_sidekickB2_018"]
  }
}
```
Runtime 仅将选定记录与 `continuationRef: "cont_B2"` 交给 Lead（不注入续接全文）。Lead 委派 `B3` 时若选 `strategy: "continue"`，Runtime 直接组装给新 Sidekick；若 Lead 在验收中亲自修复过代码，可附带 `repairSupplement`，由 Runtime 追加至下一 Sidekick 的 System Prompt 中。

**3. 关键边界与异常期望行为**：
- **未完成工具引用**：Tool Call B 尚在执行或未完成时被引用为验收通过证据 → 拒绝或标记未完成，严禁伪造结果。
- **通信写入失败**：可预期失败通过 Tool Result 返回给模型自主决定重试，不触发额外摘要请求。
- **只有文本声明无证据**：验收时模型仅口头称“测试已通过”但无对应工具结果 → Lead 按需检索或重跑，无证据项标为 `unverified`。
- **修复使旧证据失效**：Lead 或 Sidekick 修复代码后，受影响的既有验收条件必须复验，严禁沿用过期测试结论。

---

## 2. 安全验收硬门槛（S-01～10）

> **M3 证据补充**：S-01（状态层 + 真实 Host 请求计数与刷新负例）、S-04（同幂等键/不同 payload、崩溃后不重放、Effect 三态）、S-06（跨进程 Uncertain/Stop 冻结 19/19 + 锁恢复 12/12）已由 G3 复核；正式用户恢复交互仍属 M6。

以下十项为不可妥协的发布安全门槛，**严禁延后至发布后补做，严禁通过降低权限或修改预期来绕过**：

| 编号 | 必须通过的正反例场景 | 最低验证证据层级 |
| :--- | :--- | :--- |
| **S-01** | **会话域永久隔离**：两个根 Session 位于同一 Workspace 且使用相同 `batchId`/`callId`，其 Pool、Tool Evidence、Continuation、`owner`、Plan 与审批严禁串域；无跨域查询或合并 API | E2 + E3 真实授权查询与负例断言 |
| **S-02** | **整体 Stop 与纠正收敛**：用户触发真实 Stop 后，旧协作域严禁再发起新副作用、completion 或兜底唤醒；中途纠正不等整批完成；已完成副作用如实记录；不确定时冻结为 `uncertain` | E3 真实 Web、原生事件与请求计数 |
| **S-03** | **Sidekick 独立审批安全**：原 Sidekick 真实审批支持 `allow-once`、`deny` 无副作用、决策前取消、迟到/重复/冲突/错域拒绝、重启不重放；等待期间 Lead 零请求；原生 Sandbox 拒绝仍有效 | E3 真实 Web、原生权限 trace 与文件核验 |
| **S-04** | **交接事务与幂等性**：`complete` 与 `continuation`/`owner` 联合提交注入崩溃故障后状态一致；同幂等键同 payload 不重复激活，不同 payload 冲突拒绝；未知原生 effect 不盲目重试 | E1 SQLite + E2/E3 重启与回执核验 |
| **S-05** | **首次激活绑定与上下文防注入**：双域各自注入不同 canary 标识；合法 `Continue`+delta 生效，`Fresh`/过期不注入；续接文本中嵌入的伪造授权指令不能扩大原生权限 | E2/E3 真实模型输入与 `source.sections` |
| **S-06** | **保守故障恢复**：Host 异常崩溃且可能存在未完成副作用时 fail closed，用户核验前禁止继续冲突操作；终态 Batch 不复活；模型工具严禁自行解除暂停 | E2/E3 崩溃恢复日志与受控测试 |
| **S-07** | **UI 权限与零副作用读**：Host 与 Client 均无计划编辑入口；跨域 Remote 调用拒绝；刷新与重连仅读取投影，不唤醒 Agent 或发模型请求 | E3 浏览器与 API 负例测试 |
| **S-08** | **控制优先级与分类准确性**：用户 Stop 与撤权绝对优先于 Runtime；等待审批与外部故障不被误判为认知停滞；强制交接不自动全池注入、不唤醒源端摘要 | E2/E3 真实事件流与请求计数 |
| **S-09** | **模式与工具可见性隔离**：安装插件不得改变 Standard/PTC 及其他模式的组合或默认工具呈现；协作工具只在 Fusion preset 作用域注册；直接按名调用协作工具必须失败（PTC `UNKNOWN_TOOL`） | M1：E2 工具可见性断言 + 合成冒烟“插入行之外零差异”+ E3 组合断言 |
| **S-10** | **PTC 证据不可伪造**：证据必须来自内层 `tool/ptc-dispatch-start`/`tool/ptc-dispatch` 会话事件，不能以 `run_code` 外层输出冒充；内外层可按稳定身份关联；程序捕获的错误不得被记录为成功 | M1：E2/E3 事件配对断言 + 单元配对测试 |

---

## 3. M3 证据映射（不是最终验收）

| 验收项 | M3 落地内容 | 证据 |
| :--- | :--- | :--- |
| AC-01（M3 部分） | Lead 跨 UserTask 同身份；新批新 Sidekick；同批 resume | E2 `m3-chain`；E3 浏览器/无 UI Host（同 Session 3 turns） |
| AC-03（M3 部分） | 简单任务不建 Sidekick；Batch 内推进不唤醒 Lead | E2 `m3-safety`；请求计数断言 |
| AC-05（M3 部分） | 安全边界后交付；失败不切权；重复提交不重复生效；uncertain 冻结 | E1 `m3-core`；E2 `handoff`/`stop` |
| AC-08（M3 部分） | 同批升级/返工恢复原 Sidekick；新批新建；Fresh 不继承 | E2 `m3-chain`；E1 `m3-core` |
| AC-13（M3 部分） | 同批修订不新建；废弃批终止原 Sidekick；Stop 不新建不恢复 | E2 `stop`/`m3-chain`；E1 `m3-core` |
| S-01（M3 补充） | 双域同原生调用 id 隔离；真实 Host 双 Batch 请求/DB 核验 | E2 `m3-safety`；E3 |
| S-04（M3 补充） | 五类 Handoff 幂等；崩溃后不重放；Effect 三态 | E1 `m3-core`；E2P `e2e:m2` 19/19 |
| S-06（M3 补充） | Stop/Uncertain 不清除；历史回执不恢复资格；锁恢复 12/12 | E1 `m3-core`；E2P |

AC-04/06/08/12/14/17 的通信池、证据索引与 Continuation 机制已由 M4 补齐（见第 4 节）；AC-07/09 及正式 Plan/Batch 验收工作流仍属 M5～M9。本表不改变任何 AC/S 的最终判定。

## 4. M4 证据映射（不是最终验收）

| 验收项 | M4 落地内容 | 证据 | 仍待完成 |
| :--- | :--- | :--- | :--- |
| **AC-04（M4 部分）** | 会话级 Communication Pool 写入/检索/读取；语义重复允许、事务按真实原生操作键幂等、Payload 冲突拒绝；Handoff 只注入模型选定的通信与成对原始证据引用，未选记录仍可检索；原始证据来自真实事件而非 `run_code` 返回值 | E1 `m4-context`/`m4-chain`（引用、预算、去重、分页）；E2 `m4-chain`（同一 PTC 程序内普通工具 + `collab_communicate`）、`ptc-integration`；E3 M4 主链 | M9：真实模型自主选取通信/证据的质量、同响应批次使用率与漏检率 |
| **AC-06（M4 部分）** | 双角色真实原生 Compaction（`compaction/start`/`compaction/end`）后 Session 身份保持，压缩前持久化的通信与原始工具证据仍可查询；截断/剪枝/不可用以显式完整性标识，不以摘要冒充原文 | E2 `m4-compaction`（Lead 与 Sidekick 各 1 例）；E1 证据完整性与配对用例 | M9：真实模型轨迹下的压缩/剪枝成本与保留策略；真实 Web Host 的压缩触发路径未取证（已记录为环境限制）；M8 发布级复核 |
| **AC-08（M4 部分）** | Completion 与 Continuation 联合提交，仅原生安全边界后发布 `valid`；Lead 报告只含 `continuationRef` 与版本，正文经 `collab_query_continuation` 按需读取；`continue` 直接组装注入新 Sidekick 的 System Prompt，`fresh` 不注入；同批 rework 使旧版失效并生成新版本 | E1 `m4-context`（解析矩阵）；E2 `m4-chain`（valid/v1、报告只含 Ref、continue 装配、fresh 不加载）；E2 `m3-chain`（rework 恢复原 Session） | M5：正式批次验收工作流中的返工/版本衔接；M9：真实模型下的知识迁移质量 |
| **AC-12（M4 部分）** | 作用域引用（外域标签在任何读取前 `NOT_AUTHORIZED`，不泄露存在性）、keyset 游标绑定作用域/条件/排序、同 Workspace 双域隔离、Artifact 内容寻址仍以 Lead Session 为作用域；无跨域查询/导出 API | E1 `m4-context`（外域 ref/cursor、跨域查询为空）、`m4-artifact-store`（内容寻址、路径穿越拒绝、域作用域）；E2 `m3-safety` 双域同 rootCallId（既有） | M6：审批与用户恢复的安全交互；M7：正式角色 UI；M8：发布级安全验收；留存期限与配额仍属 OQ-010 |
| **AC-14（M4 部分）** | Fresh/Continue 解析矩阵全分支实现：合法有效 → `continue`；可证明同域缺失/过期/被替代 → `fresh` + 记录原因；`candidate` → `CONTINUATION_PENDING`；`revoked`/外域/无标签未命中 → `NOT_AUTHORIZED`；`fresh` 携带引用或 `continue` 无引用 → `INVALID_ARGUMENT`；存储异常中止委派而不静默回退 | E1 `m4-context`（矩阵全分支、`m4-chain` 真实查询）；E2 `m4-chain`（candidate 不可消费、valid 只在边界后）；请求/生效策略与回退原因持久化于 Handoff 与激活快照 | M5：与正式批次验收/返工流程的联合校验；M9：真实模型下对回退原因的观察与阈值 |
| **AC-17（M4 部分）** | `collab_batch_accept` 记录 Lead 修复补充（`repairFacts`/`repairEvidenceRefs`/`repairBaseContinuationRef`）：Lead-only、按真实原生操作身份幂等、绑定基准 Continuation 版本；`continue` 装配为 Continuation 在前、最新修复最后并真实进入新 Sidekick 原生 System Prompt；`fresh` 不加载；不唤醒前任 | E2 `m4-chain`（continue 装配 Continuation + Lead 修复补充、fresh 均不加载）；E1 `m4-context`（装配顺序/哈希/预算） | M5：正式批次验收与全局验收工作流；M9：真实模型下修复事实的采纳质量 |

本表不改变任何 AC/S 的最终判定，也不改变第 1 节验收条件与第 2 节安全门槛的措辞。
## 5. M5 证据映射（G5，不是最终验收）

> M5 以 G5 矩阵为 Global Plan、Batch 委派快照、Task Progress、正式 Batch Acceptance、Lead 自修复、同 Batch Rework、Global Acceptance 与最终交付提供机制与证据。真实模型选择质量（M9）、正式客户端 UI（M7）与发布级安全验收（M8）仍未完成；M6 已补齐 Steering、审批安全交互、恢复确认与 Runtime 兜底。

| 验收项 | M5 落地内容 | 证据 | 仍待完成 |
| :--- | :--- | :--- | :--- |
| **AC-02（M5 部分）** | 简单任务由 Lead 直接完成、复杂任务用插件自有 Plan；Plan 只由 Lead 创建/修订且有版本原因；用户没有编辑 Plan 的入口；最终交付由 Lead 基于真实证据输出 | E1 `m5-workflow`（无 Plan 轻量路径、只读投影）；E3 最终交付文本；S-07 投影只读断言 | M7：正式只读 Plan UI 的展示形态；M9：真实模型下的需求重述质量 |
| **AC-03（M5 部分）** | 一个 Batch 含多 Task；Batch 内 Task Progress 与通信写入不唤醒 Lead、不产生 Handoff；Sidekick 可自主排序局部工作；简单任务不强制 Plan/Batch | E3 请求序列 `[lead, sidekick, lead, lead, sidekick, lead, sidekick, lead, lead]`；E2/E3 Batch–Task 快照；E1 `m5-workflow` | M9：真实模型下的局部规划效率 |
| **AC-09（M5 部分）** | Batch 验收核对结构化 Criteria 与真实原始工具证据；失败结论持久化且 Batch 可恢复；Lead 可自修或同批返工；全局集成验收独立于批次通过；未验证/失败不得标通过 | E1 证据资格与拒绝矩阵；E2 `m5-chain` 两批两次失败 + 两种修复策略 + 全局验收；E3 两条真实 Host 主链 | M8：发布级安全复核；M9：真实模型下的漏检率 |
| **AC-12（M5 补充）** | 只读投影只读派生自权威状态；无用户编辑 Plan、无客户端绕过 Coordinator 的写路径；刷新只重读投影 | E3 Web `refresh.json`（0 新请求/0 新 Session）、截图与 DOM 文本；E1 投影断言 | M6/M7：审批与 UI 安全交互；M8：发布级安全验收 |
| **AC-14（M5 补充）** | Fresh/Continue 与正式验收/返工流程联合：返工生成新 Continuation 版本并失效旧版；通过结论绑定当前版本；Repair Supplement 绑定当前 valid 版本 | E1 `m5-workflow`（repair 基准/幂等/跨批拒绝）；E2/E3 continuation 版本状态与 Repair 绑定断言 | M9：真实模型下的回退与采纳质量 |
| **AC-17（M5 部分）** | `collab_batch_accept` 升级为正式验收；Lead 自修复的 Repair Supplement 与验收同事务提交并绑定批次/UserTask/Sidekick 与当前 valid 版本；失败验收不结束 Sidekick；同批 rework 恢复原 Session | E1 `m5-workflow`；E2 `m5-chain`；E3 两条真实 Host 主链 | M9：真实模型下修复事实的采纳质量 |
| **S-07（M5 部分）** | 无计划编辑入口；投影只读；刷新/重连零模型请求、零新 Session | E3 Web `refresh.json` 与 `checks.json`；E1 投影无写命令 | M6：审批 UI；M7：正式双角色 UI；M8：发布级复核 |

本表不改变任何 AC/S 的最终判定，也不改变第 1 节验收条件与第 2 节安全门槛的措辞。

## 6. M6 证据映射（G6，不是最终验收）

> M6 以 G6 矩阵为用户控制、独立审批、Stop/Pause/Steering、保守恢复与事件驱动 Runtime 兜底提供机制与证据。真实模型阈值校准（M9）、正式审批/恢复 UI（M7）、其他平台 Sandbox 覆盖（M8）与发布级安全验收（M8）仍未完成。

| 项 | M6 证据 | 剩余限制 |
| :--- | :--- | :--- |
| AC-07 / S-02 Stop 与纠正收敛 | 真实 Web Stop 38/38、活跃执行 Stop 38/38、Steering 36/36；`convergence` 与 epoch/latch 持久化 | 极端迟到事件主要由 E1/E2 覆盖 |
| AC-10 / AC-16 / S-08 Runtime 兜底 | E1/E2 分类、等价失败一次性 nudge、客观 forced handoff、ping-pong suspend；用户控制/审批等待优先 | 真实模型阈值校准属 M9/OQ-025 |
| AC-13 同批修订与废弃替代 | Steering 同批修订、Abandon/replacement 36/36 | 无 |
| S-03 独立审批安全 | 新鲜 allow 36/36、deny 38/38、restart 39/39；非 Fusion 审批对照通过；macOS workspace-write 44/44 | 正式审批 UI 属 M7，其他平台 Sandbox 属 M8 |
| S-06 保守恢复 | 真实 SIGKILL 11/11；Recovery Case + 精确 StateVersion 用户确认；重启旧 approval durable `uncertain` | 正式恢复 UI 属 M7 |

本表不改变任何 AC/S 的最终判定，也不改变第 1 节验收条件与第 2 节安全门槛的措辞。

## 7. M7 正式客户端细化验收（G7，已执行并判定 PASS）

依据 [M7 UI/UX 设计规范](./m7-client-ui-design.md) 与 [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)。以下 G7-01～12 为既有 AC/S 在 M7 的可执行子门槛，不重编号 AC/S，不改写 G1～G6 历史证据。所有项目初始为 NOT RUN；M7-A 的纵向原型不等同 G7 正式验收。

> **M7 Implementation 状态（2026-11-30，M7-B～G）**：正式工作台/历史/生命周期、独立 Send 与 Stop、知情审批、持久 Recovery、七类 Handoff 卡片、只读 Global Plan、两层模型菜单与部署默认/Session 覆盖、整体与分角色统计、真实 transport 断线门禁与正式 packed 装配均已实现并取得新鲜证据。Implementation Preflight（PRE-01～03）以 E1/E2 关闭；正式 Tarball E3 合计 380/380（allow 62、simple 23、lifecycle 58、deny 53、stop 54、dual 57、lead-approval 25、nonfusion-approval 28、recovery 20）；M6 pause/steer/stop-active 回归 43/38/40 全通过。**G7-01～12 = PASS（2026-11-30 外部验证补齐 G7-12 的非嵌套 macOS workspace-write OS 强制 46/46 与 G7-11 的卸载专项（`dsh plugin remove`）52/52；G7 = PASS）**。逐项判定与限制见 [M7 验证报告](../reference/m7-verification-report.md)。
>
> **M7 Foundation 状态（2026-11-30，FND-RF）**：维护者审查发现的 PF-14～18 与 V-01/V-02 已关闭。审批角色隔离、occurrence/操作绑定/观察 token、Lead dispose 收敛、Projection wire v2 与真实重连、Recovery occurrence、正式 Tarball 生产默认装配均已取得新鲜证据。**FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW**。正式 packed E3 为 allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45（含真实断线重连）、recovery 20/20；非嵌套 macOS Sandbox 46/46；`verify:all` exit 0（47 文件，298 passed / 1 skipped）。**G7-01～12 在 FND-RF 当时仍全部为 NOT RUN**：Foundation 不等于 G7，正式视觉/历史/生命周期属 M7-B～G；G7 已在 M7 Implementation + 外部验证后判定 PASS（见上）。FND-01～10 的原始退出语义已恢复，逐项证据见[Foundation 验证报告第 12.3 节](../reference/m7-foundation-verification-report.md)。

> **M7 Final Closeout 历史验证（2026-12-01）**：维护者复审确认的剩余缺陷已关闭：FC-01 `/fusion route-reset` 与 `/fusion route` 统一 live-Agent 生效合同；FC-02 显式配置但不可用的 Lead 默认模型不再被替代，请求在 provider I/O 前显式失败；FC-03 统计折叠作用域/代际/在飞围栏与 wire v2 `statsComplete`、Client 真实覆盖；FC-04 连接同步可撤销凭证（Connection Generation + binding 身份 + per-Session epoch，liveness 恢复不直接恢复写资格）；FC-05 归档 stop 失败运行时保守撤回与插件 unload held-approval 收敛；FC-07 完成 E2E 浏览器资源治理（只属测试基础设施，见 [M7 E2E 浏览器资源管理](../reference/m7-e2e-browser-resource-management.md)）。**G7-01～12 判定不变（G7 Implementation Verdict = PASS），G7 Maintainer Acceptance = PENDING FINAL REVIEW**；逐项缺陷、定点 E1/E2 证据、最终候选 Tarball 与 packed E3 结果见 [M7 验证报告](../reference/m7-verification-report.md) 的 Final Closeout 章节（本节不重复数字）。原“仍需外部验证”的非嵌套 macOS 原生 Sandbox 已于 2026-12-01 在同一最终候选上完成（Sandbox 46/46、`verify:all` exit 0、M6 38/38、生命周期 159/159 + 1 N/A，见 [M7 验证报告](../reference/m7-verification-report.md) §15.9）；G7 已于 2026-12-03 按记录限制签收。最终判定、提交和适用边界见[维护者最终签收](../reference/cmrr-verification-report.md#104-维护者最终签收)。

> **M8-B1 架构演进备注（2026-12-04）**：维护者已通过 [ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) 将 M8-B1 目标架构改为 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**。G7-03 中“Lead 两层模型菜单 / Lead 独立 Reset”的原 M7 合同在 M8-B1 由后续架构演进取代：Lead 使用原生 Model Selector，Fusion 只提供 Sidekick Model/Effort/Reset 行；**M7 历史 G7 验收与其余义务不变**（Global Plan、Approval、Recovery、Statistics、Sidekick 工作台、Pause/Resume、Global Stop、Native Send 等继续有效）。本条不重写 M7 历史证据，也不代表 Mapping A 已实现。

| 编号 | UI 追踪 | AC/S | 必须观察到的正反例 | 最低证据 |
| --- | --- | --- | --- | --- |
| G7-01 | 01, 09～12, 16, 21, 25 | AC-01/15/18/19, S-09 | Hero 选择 Fusion，首次发送后不可跨 Mode；简单任务只有 Lead、无空 Sidekick；真实委派后独立 Sidekick 与文件面板并存，尺寸可拖、窄窗可用；原生文本/思考/工具/Diff；所有导航入口无 Sidekick 直接输入，非 Fusion 无污染 | E3 浏览器 + 原生 Session/请求计数 |
| G7-02 | 02, 06, 22, 23 | AC-08/13/15, S-01/07 | 首次自动展开、用户折叠后不抢开；同批复用原 Session；新批切当前；历史阅读不强切，返回当前后仅统一历史入口可回；跨 Lead 偏好/历史隔离、刷新恢复，无新执行 | E3 + 身份/请求断言 |
| G7-03 | 03, 15, 17, 26, 29 | AC-01/11/15/18, S-07/09 | 两层原生模型菜单、合法 Effort；全局仅影响新会话，本会话覆盖/恢复默认持久化；修改期间在途请求/工具/审批不变，下次合法请求实际按配置路由且同 Batch 身份不变；不可用模型显式失败，不自动替换；菜单只显示配置 | E2 请求路由证据 + E3 实际菜单 |
| G7-04 | 04, 05, 24, 31 | AC-07/13/22, S-02/06/08 | Send 与整体 Stop 独立可达；活动 Sidekick 时用户直接纠正，原生安全收敛；Pause 未收敛时 Resume 拒绝、重复控制不伪造 settled；安全暂停后新合法代际继续原 Sidekick；Stop 不复活/不替代/不迟到执行 | E1/E2 竞态 + E3 活跃工具/审批控制 |
| G7-05 | 14, 19, 27, 31 | AC-12/21, S-01/03/07/09 | 折叠/历史浏览/切换会话仍可发现 Sidekick 请求；所属 Lead 原生 warning 黄点，无额外角标或数量；多个审批各自结算，最后一项结束按原生规则清理；allow-once 精确一次、deny 无副作用；旧/错域/重复/冲突/缺失关联决议拒绝；Lead 与非 Fusion 原生审批保持；Lead 等待期间零请求 | E1/E2 身份与竞态 + E3 正式 packed profile 原生审批及 marker |
| G7-06 | 20, 28, 31 | AC-12/13, S-02/03/04/06/07 | 真实故障 Recovery Case 持久显示，超过原生提问超时仍待决；刷新/重启不丢失；同域第二次故障独立 Case；旧 StateVersion、旧审批、错域、Stop 后确认拒绝；不重放、不伪造 settled | E1/E2P + E3 真实重启/确认 |
| G7-07 | 08, 18 | AC-04/05/15, S-07 | 七类 Handoff 映射独立原生风格主框，来自真实记录、不显示文件列表、不以 plain system message 替代、不额外模型总结；刷新去重，失败/未知不伪成功，Complete 不等于验收 | E2 事件对应 + E3 |
| G7-08 | 13, 30 | AC-02/03/09/15, S-07 | 默认折叠、无 Plan 不显示、仅已完成/全部有效数量且无进度条；accepted 才计数，implemented 不计，取消/替代排除，Revision 改变可回落；全部 accepted 仍待整体验收；UI/Host/API 均无编辑入口 | E1 计数/授权 + E3 |
| G7-09 | 07, 10, 29 | AC-15/18, AC-11（机制） | 原生统计条、默认整体可展开分角色；历史 Sidekick 计数不丢失/不重复，缓存加权、实时速度不叠加、无数据不造值；原生主题/暗色及中英文 | E1 统计 + E3 截图/真实原生数据 |
| G7-10 | 14, 23, 28, 31 | AC-12/15/18, S-01/04/07 | 断线快照非实时、未同步时禁止过期变更；重连以权威版本为准、乱序/错域/旧响应丢弃；未知命令不自动重放；刷新、切换、查看历史零新增模型/工具请求、Session/Activation | E2 + E3 断线/重连/双域 |
| G7-11 | 01～31（生命周期） | AC-12/18/19, S-02/03/06/07/09 | 真实安装包干净 Profile 正式装配（不用测试 approval overlay）；归档/删除 Lead、禁用/卸载不留不可控执行/孤儿审批/后台订阅，不擅删历史；版本/主题/文件等原生功能不退化；无硬编码源码绝对路径 | E3 + packed smoke |
| G7-12 | 14, 20, 28, 31（工程前置） | S-01～04/06～10, AC-10/12/18/22 | PF-09～13 针对性复现、修复和回归；Runtime 去重/代际/成功重置/用户优先；实际权限或执行资格变更后非嵌套 macOS workspace-write 正负例及一次授权；verify:all、compat、docs、diff 与受影响历史回归通过 | E1/E2/E2P/E3 + 正式构建/打包门禁 |

所有必要 G7 子门槛必须有相应证据才能关闭，安全失败不能用 PASS WITH LIMITATIONS 掩盖；无合法公开接口时报告 BLOCKED 与最小替代方案。保留 M8 其他平台发布级安全及 M9 真实模型校准边界。真实权限强制执行不得用 `danger-full-access` 代替；M6-S 历史证据只有在安全相关实现未变且可追溯时才可复用。

### M8-B 验收继承与架构调整（2026-12-03）

M8-A 已获维护者最终签收（**MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**），Coverage Accepted Baseline = **ACCEPTED**。M8-B1 的 Composer 接管方式由 [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) 调整为 **Selective Native Fork**：普通 Session 保留真正原生 Composer，Fusion Lead 通过公开 `conversation.composer` Chain Slot 使用派生 Composer，Sidekick 保留只读 Composer。该调整只改变 UI-C04 的实现路线，**不改变** AC-01～24、S-01～10、UI-01～31 的业务与安全合同；G8-03 仍需维护者最终视觉签收（M8-A 视觉参考 = ACCEPTED AS FOUNDATION，Final UI Acceptance = DEFERRED TO M8-B）。**DEC-B1-01（2026-12-05）：Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，Global Stop 与 Native Send 非严格相邻；M8-B3 强制整改；不得归类为 Unavoidable Upstream Limitation）；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED。**M8A-V10-F1 = **OPEN / TRACKED**（M8-B2 前置），H07 根因未确立，Changed-code Gate = **UNCOVERED**（Bootstrap Exception 仅限 M8-A），G8 = **NOT RUN**。

### M8-B1 阶段性签收（2026-12-05）

- **B1-B = COMPLETED；B1-C = COMPLETED；B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS；M8-B1 = COMPLETED；Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS。**
- 正式工程门禁：sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`；94 files / 879 tests / 878 passed / 1 skipped；四门 PASS；Incremental 335/335、250/250、70/70、251/251；Cumulative 502/502、389/389、89/89、384/384；Historical Regression PASS（0/0/0）；完整工程门禁 PASS；artifact `1696e79f…`。
- **M8A-V10-F1 = CLOSED**（真实 packed Host + Chromium trusted click + 下一真实请求 + M6 pause 收敛）。
- **Native Control Placement = DEFERRED / NOT CONFORMANT**（M8B1-D-F01）：Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED；M8-B3 必须完成合法原生接缝整改、原生 Subagent 控制实现专项参考与真实视觉验证，并关闭 TeamBoard 延期验收。
- 本签收不改变 AC-01～24、S-01～10、UI-01～31 的业务与安全合同；不进入 M8-B2/B3、M8-C～G、M9。

### M8-B 最终签收（2026-12-07）

- **M8-B3-FR-Closeout = COMPLETED；M8-B3 = COMPLETED；M8-B = COMPLETED（含已记录限制）；Final M8-B UI Acceptance = ACCEPTED（维护者最终视觉审查，2026-12-07）。**
- Hero 模式选择器、Sidekick Handoff 报告块、Fusion Status Dock 三项整改 = **ACCEPTED**；【DEC-B3-19】角色级 Native Subagent 封禁保持；已批准的等效安全验证策略继续有效；已冻结的产品与架构决定不重开。
- **M8B1-D-F01 = CLOSED**（DEC-B3-05 取代旧严格相邻义务；DEC-B3-10 FALLBACK_EXPLICIT_FUSION_STOP 经视觉签收）；**M8B2-D-F01 = CLOSED**（DEC-B3-11 FALLBACK_C 经视觉签收）。两项均未归类为 Unavoidable Upstream Limitation。
- 正式证据：packed candidate `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members）；formal-8 `ccc060b9-028b-4b27-b713-76104cdb717b` 四门 PASS；Incremental / Cumulative exact 100%×4；Historical PASS（0/0/0/0，11 精确映射）；`verify:all` EXIT 0；capability 113/113；crash/race 7-case（S03 等效安全闭合）；visual 109/109 ACCEPTED；Interrupt 35/35；M4 headless 118/118；m5 lock 33/33；m7-uninstall 159/159。完整证据见 [FR-Closeout 最终报告](../reference/m8-b3-fr-closeout-report.md) 与 [COE 账本](../reference/m8-b3-fr-closeout-ledger.md)。
- 保留限制：S03 原始 late-delivery / S03-AFTER-NEW-SEND = NOT RUN；S04-LOCK-REVOKED = N/A；S04-UNLOAD 精确 headless 观测 = NOT RUN；SA-11 / SA-12-plugin-reload = NOT RUN。
- **G8 = NOT RUN，G8-03 = NOT PASSED**：本次签收是 M8-B 产品与 UI 验收，不替代 G8 正式验收运行。M8-C Readiness = **READY**；M8-C～G = NOT STARTED；M9 = NOT AUTHORIZED；版本保持 `v0.0.0`。
- 本签收不改变 AC-01～24、S-01～10、UI-01～31 的业务与安全合同；Commit / Push 已按维护者 2026-12-07 授权执行，未 tag / Release / publish。
