# 验收标准（AC-01～24、S-01～10）

> 项目名称：`dsh-fusion-mode`（DSH 异构双 Agent 协作插件）

| 文档属性 | 内容 |
| :--- | :--- |
| 文档编号 | ACC-DSH-FUSION-MODE |
| 更新日期 | 2026-11-28 |
| 文档状态 | 目标验收标准。M1 已完成并实测 AC-19～24、S-09～10（见 [M1 验证报告](../reference/m1-verification-report.md)）；M2 提供 S-01/S-04/S-06 的状态层证据与 AC-05/AC-12 的持久化基础（见 [M2 验证报告](../reference/m2-verification-report.md)）；M3 提供 AC-01/03/05/08/13 与 S-01/S-04/S-06 的主链证据（见 [M3 验证报告](../reference/m3-verification-report.md)）。AC/S 的最终发布判定仍在各自里程碑 |
| 需求基线 | [dsh-fusion-mode.md](./dsh-fusion-mode.md) |
| 架构设计 | [../architecture/dsh-fusion-mode.md](../architecture/dsh-fusion-mode.md) |
| 路线图 | [../roadmap/README.md](../roadmap/README.md) |
| 追踪矩阵 | [../reference/dsh-fusion-mode-traceability.md](../reference/dsh-fusion-mode-traceability.md) |

本文档定义功能验收标准（AC-01～24）与安全验收硬门槛（S-01～10），与需求基线、架构设计和实施路线图配合使用。执行完成不等于验收通过；未验证或延期项一律不得标记为通过。AC-19～24 与 S-09～10 由 M1 引入并在 M1 退出验收中实测，其余条目按里程碑实现后验证。

> **M2 证据映射（不是最终验收）**：S-01（会话域永久隔离，状态层）、S-04（交接事务与幂等的状态层）、S-06（保守故障恢复的状态层）与 AC-05/AC-12 的持久化基础已由 M2 的 G2 矩阵提供证据；真实模型、完整审批/恢复交互与正式 UI 仍分别由 M6/M7/M9 验证。映射与限制见 [M2 验证报告](../reference/m2-verification-report.md)。

> **M3 证据映射（不是最终验收）**：M3 以 G3 矩阵补齐 AC-01/03/05/08/13 与 S-01/S-04/S-06 的主链证据（双 Agent 生命周期、五类 Handoff、同批恢复与终态、真实 Host 主链与失败负例）；AC-04/06/07/09/14/17 的通信池、证据检索、Plan/Batch 与续接完整机制仍属 M4～M9。映射见 [M3 验证报告](../reference/m3-verification-report.md)。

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
| **AC-15** | REQ-002, 016 | Lead/Sidekick 分离视图与 Sidekick 过程可见；视觉状态反映真实活动；刷新无请求，无计划编辑 | M7 |
| **AC-16** | REQ-013, 017 | 基于真实轨迹完成停滞检测、误判/漏判、时延与成本评估，完成阈值校准 | M6, M9 |
| **AC-17** | REQ-011, 012, 015 | Lead 自修后提供增量 delta，与有效前任续接共同注入下一 Sidekick System Prompt；最新修复优先，不唤醒前任 | M4, M5 |
| **AC-18** | REQ-016, 017 | 完成扩展能力验证后，正式 UI 布局与交互通过产品评审并完成安全验收 | M7, M8 |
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

AC-04/06/07/09/14/17 的通信池、证据检索、Plan/Batch 与 Continuation 完整机制仍属 M4～M9；本表不改变任何 AC/S 的最终判定。
