# M5 证据索引

> 本文档索引 M5（Global Plan、批次与整体验收）的原始证据位置、复现命令、环境与断言。原始产物位于 `evidence/m5/`（该目录在 `.gitignore` 内，不随仓库提交）；本索引只记录路径、命令与可核对的事实，不复制大段日志。M1～M4 历史证据保持不变。

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | REF-M5-EVIDENCE |
| 更新日期 | 2026-11-29 |
| 里程碑 | M5（G5 = PASS WITH LIMITATIONS） |
| 实测 HEAD | `6702d85347c0487302a2777d0e815d57071026fd`（工作树含 M5 未提交变更） |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 运行环境 | macOS 24.6.0（Darwin arm64），Node.js `v24.18.0`，`node:sqlite` |
| 验证报告 | [m5-verification-report.md](./m5-verification-report.md) |
| 状态参考 | [m5-state-schema.md](./m5-state-schema.md) |

## 1. 证据目录总览

| 目录 | 内容 | 证据级别 |
| :--- | :--- | :--- |
| `evidence/m5/regression/` | M5 工作树上的 `pnpm test` 与 M1～M4 E2E 回归日志（`full.log`、`rerun.log`） | E1 + E3 |
| `evidence/m5/pf05/` | PF-05 隔离复现：`isolated-head/`（HEAD + PF-05 改动，`e2e:m2` 19/19、`m4-pf` 12/12）、`shared-tree/`（共享工作树结果）、`README.md` 说明 | E1 + E2P |
| `evidence/m5/e2e-headless/` | 真实 Web-profile Host（无 UI）两批闭环：`chain-result.json`（Plan/Batch/Task/Acceptance/Repair/Continuation 摘要 + Session id）、`capture.jsonl`（全部真实模型请求）、`sessions.json`（落盘 Session 摘要）、`git-status.txt`（真实工作树变化）、`host.log`、`checks.json`（54 项断言） | E3 |
| `evidence/m5/e2e-web/` | 真实 Web Host + 无头 Chrome：上述同类产物 + `01-client-loaded.png`、`02-fusion-mode-selected.png`、`03-two-batch-chain.png`、`05-after-refresh.png`、`console.json`、`refresh.json`（刷新前后请求/会话计数）、`body.txt`（渲染后的最终交付文本）、`checks.json`（65 项断言） | E3 |
| `evidence/m3/pf-04-lock/` | 单写者锁跨进程套件（PF-05 扩展后）的逐项 JSON 结果与日志 | E2P |
| `evidence/m2/g2-08-09/` | M2 跨进程恢复/锁回归（历史目录，本次重跑写入新时间戳子目录） | E2P |

## 2. 复现命令

| 证据 | 命令 |
| :--- | :--- |
| E1 单元/真实 SQLite | `pnpm build && pnpm test`（或 `pnpm vitest run`） |
| M5 E1 专项 | `pnpm vitest run tests/unit/m5-workflow.spec.ts` |
| M5 E2 原生链路 | `pnpm vitest run tests/native/m5-chain.spec.ts` |
| M5 E3 无 UI Host | `pnpm e2e:m5:headless`（需先 `pnpm build`） |
| M5 E3 真实浏览器 | `pnpm e2e:m5`（需先 `pnpm build`；使用本机 Chrome） |
| M5 E2P 锁 | `pnpm e2e:m5:lock`（等价于扩展后的 `pnpm e2e:m3:lock`） |
| M2 跨进程 | `pnpm e2e:m2` |
| M1～M4 回归 | `pnpm e2e:m1`、`pnpm e2e:m3`、`pnpm e2e:m3:headless`、`pnpm e2e:m4`、`pnpm e2e:m4:headless` |
| 门禁 | `pnpm compat:check && pnpm lint && pnpm typecheck && pnpm build && pnpm test && pnpm smoke && pnpm pack:check && pnpm smoke:packed && pnpm docs:check` |

## 3. 关键断言与事实（可核对）

### 3.1 E2 `tests/native/m5-chain.spec.ts`

- 真实 Git 工作区：`repo/` 初始化并提交基线；oracle 在 `repo/` 之外，脚本不修改它。
- 真实 oracle 运行序列：`false → true → false → true → true`。
- 真实工作树：`repo/src/a.mjs`、`b.mjs`、`c.mjs` 新增；`b.mjs` 含 `.toLowerCase()`、`c.mjs` 含 `reverse().join`。
- 状态：Plan revision 1 accepted；2 个 formal Batch accepted；`plan_revisions` 1、`batch_revisions` 2、`batch_tasks` 3；Plan Task 全部 accepted；Batch Acceptance 依次 `fail/pass/fail/pass`；Global Acceptance `pass`（planRevision 1）；Repair Supplement 1 条，绑定 Batch 1 Continuation v1；Continuation：Batch1 v1 valid、Batch2 v1 superseded、Batch2 v2 valid。
- 会话：两个 Batch 使用不同 Sidekick Session；Batch 2 的 Activation 策略为 `continue`、`resume`；全部 Sidekick binding 结束。
- 请求计数：Lead 6 次、Sidekick 3 次、总 9 次；未发生进度唤醒。

### 3.2 E3 `pnpm e2e:m5:headless`（54/54）

- 真实 Web-profile Host 组合启动、插件安装、Fusion preset 会话；Scenario 与 E2 相同，工具为真实 `write`/`bash`。
- `chain-result.json`：Plan/Batch/Task/Acceptance/Repair/Continuation 摘要与 Session id；`capture.jsonl` 记录 9 个真实模型请求与全部请求文本。
- `git-status.txt`：真实工作树 3 个新模块；oracle 证据在 `tool_evidence` 中同时包含 `ORACLE FAIL` 与 `ORACLE PASS`。
- 数据库断言：`task_progress` ≥5 行、`plan_revisions` 1 行且含全部任务、`repair_supplements` 1 行且 `operation_key`/`payload_hash` 非空。
- 组合断言：`preset-standard`/`preset-ptc`/`preset-minimal`/`dsh-fusion-preset-mode`/`dsh-fusion-preset-client` 行仍在。

### 3.3 E3 `pnpm e2e:m5`（65/65）

- 真实 Web Host + 无头 Chrome；4 张截图、渲染文本包含 Lead 最终交付说明、client module 在浏览器图中执行。
- `refresh.json`：刷新前后 capture 计数相同（10 → 10），Session 数不变（3 → 3）；刷新不唤醒 Agent、不创建 Session。
- 其余断言与无 UI Host 相同（Plan/Batch/Acceptance/Repair/Continuation/请求顺序/真实工作树）。

### 3.4 E2P `pnpm e2e:m5:lock`（28/28）

- 正常并发启动最多一个 writer（并做 `PRAGMA integrity_check`）；正常 SIGKILL 无标记时自动恢复；陈旧主锁 + 陈旧 takeover 时多进程全部拒绝并保留两文件；活动 takeover 不被删除；人工清理后恢复；正常释放后另一进程可打开。
- `tests/unit/m4-pf.spec.ts` 12/12：陈旧 takeover 保守拒绝、不可读标记拒绝、stale 主锁恢复、release/reopen。

### 3.5 PF-06

- E1：真实基准绑定、跨 Batch 基准拒绝、同 Key 不同 Payload `CONFLICT`、真实原生调用重放幂等、Audit 引用真实 `supplementId`。
- E2/E3：Batch 2 的 Sidekick 真实原生启动请求包含 Continuation 正文与 Lead Repair 正文，且 Repair 位于 Continuation 之后；数据库 `repair_supplements` 行含 `operation_key` 与 `payload_hash`。

### 3.6 复验与全局失败负例（E1）

`tests/unit/m5-workflow.spec.ts` 的 "acceptance cannot be bypassed by stale or unrelated evidence" 组实际断言：

- 失败 Acceptance 之后，仅用失败前成功证据提交 pass → `EVIDENCE_UNAVAILABLE`；
- 另一 UserTask/Batch 的成功工作记录 → `NOT_AUTHORIZED`；
- 过期 `expectedBatchRevision` 与过期 `planRevision` → `STALE_REVISION`；
- 缺项、未知项与 unverified 的 pass → `INVALID_ARGUMENT`/`INVALID_STATE`；
- 两个 Batch 均 accepted、Plan Task 均 accepted 后，独立集成验证失败 → Global Acceptance 持久化 `verdict='fail'`、Plan 保持 `awaiting-global-review`、UserTask 保持 `active`、`collab_task_complete` 拒绝；修复后以新集成证据通过才 accepted。

## 4. 环境与版本

| 项 | 值 |
| :--- | :--- |
| 操作系统 | macOS 24.6.0（Darwin arm64，Apple M1 级） |
| Node.js | `v24.18.0` |
| DSH | 开发 Pin `0.2.2-rc.5`（Web profile 由 `dsh --from-default-profile web` 组合） |
| 浏览器 | 本机 Google Chrome（无头模式，CDP 驱动） |
| 数据库 | `<DSH_HOME>/fusion-mode/<profile-scope>/state.sqlite`，Schema v5 |
| 项目版本 | `v0.0.0`（未发布） |

## 5. 证据边界与限制

- Scripted Provider 只证明机制与请求边界，不证明真实模型的规划/验收质量；E4 未授权。
- 真实 Host 证据使用 `danger-full-access` 的隔离合成工作区（临时目录），不接触真实用户工作区；生产默认安全配置未修改。
- `evidence/` 不提交到仓库；本索引是唯一允许的引用方式。M1～M4 证据目录未覆盖、未删除。
- 已知环境限制（内置 headless 不支持 preset、嵌套 seatbelt、审批 UI、Compaction 生产装配、E4 等）见验证报告第 10 节。

## 6. 哈希与完整性

- `capture.jsonl` 与 `chain-result.json` 由脚本原样写出，未人工编辑；断言脚本在写出 `checks.json` 前完成全部核对。
- 关键长文本（Continuation/Repair 正文）使用 canary 字符串，可在 `capture.jsonl` 与数据库行中直接检索。
- 证据目录为临时运行产物；如需重放，按第 2 节命令重新生成即可，不承诺跨机器逐字节一致（Host 生成的 Session/Plan/Batch ID 每次不同）。
