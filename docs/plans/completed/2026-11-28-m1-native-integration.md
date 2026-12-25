# M1 原生集成与独立 Fusion Mode 实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-28-M1 |
| 状态 | 已完成（2026-11-28） |
| 里程碑 | [M1](../../roadmap/README.md) |
| 关联需求 | [REQ-019、REQ-020](../../requirements/dsh-fusion-preset.md) 与既有 REQ-007/009/010/011/015/016 |
| 关联决策 | [DEC-049～052](../../decisions/README.md)（[ADR-0002～0006](../../decisions/README.md)） |
| 验证报告 | [m1-verification-report.md](../../reference/m1-verification-report.md) |
| 证据索引 | [m1-evidence-index.md](../../reference/m1-evidence-index.md) |

## 1. 目标与范围

在 DSH `0.2.2-rc.5`（最低 `0.2.2-rc.1`）上，以 out-of-tree 插件实现并验证：

1. **独立 Fusion Mode**：原生 Agent Preset 注册（`fusion` / `fusion-sidekick`），拥有独立角色定义、System Prompt、协作工具可见性、模型/Reasoning Effort 配置与客户端入口；与 Standard/PTC 平级且零侵入。
2. **原生 PTC 集成**：Lead 与 Sidekick 都只直调 `run_code`，`collab_*` 以生成 SDK 绑定暴露；复用原生执行器/Runtime/Sandbox/审批/事件，不自建第二套执行或权限体系。
3. **M1-A** Sidekick 独立审批通道；**M1-B** 整体协作 Stop；**M1-C** 首次激活预绑定 + System Prompt 组装 + PTC Handoff 终止；**M1-D** 最小客户端扩展、PTC 原始证据接口、`node:sqlite` 与打包验证。

不在本次范围：M2～M9 的领域状态、完整通信池、Plan/Batch、Runtime 兜底、正式 UI、真实模型基准（E4）。

## 2. 实施步骤

| 步骤 | 内容 | 产出 |
| :--- | :--- | :--- |
| 1 | 原生接口调研（Mode/Preset、PTC、审批/Stop、生命周期/Handoff、客户端/证据/SQLite） | 结论固化到 ADR-0002～0006 与兼容矩阵 |
| 2 | 工程骨架扩展：四包结构、bundle 子路径、版本门禁、patch 四行 | `packages/{contracts,host,client,bundle}`、`cordis.patch.yml` |
| 3 | Mode/Preset 与角色协议 | `mode.ts`、`presets.ts`、`roles.ts`、`role-row.ts`、`collab-tools-row.ts` |
| 4 | PTC 集成与协作工具 | `tools.ts`、`service.ts`（guard、两阶段 handoff、Stop latch） |
| 5 | 真实 testkit 装配（E2） | `tests/native/support/fusion-harness.ts` + 4 个 spec |
| 6 | 证据与 SQLite（M1-D） | `evidence.ts`、`sqlite.ts` + 单元/原生测试 |
| 7 | 真实 Web Host + 浏览器（E3） | `scripts/e2e/{cdp,drive,m1-web}.mjs`、截图与 capture |
| 8 | 打包与门禁 | `scripts/build-bundle.mjs`、`smoke:packed`、全门禁运行 |
| 9 | 文档同步与 G1 | RDR/ADD/AC/追踪/兼容/路线图/ADR/报告/证据索引 |

## 3. 退出验收（可度量）

- [x] `pnpm compat:check`、`lint`、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check` 全部通过。
- [x] `pnpm test` 含 4 个原生 spec（10 用例）：PTC 集成、handoff、审批、Stop 的真实断言。
- [x] `pnpm e2e:m1` 在真实 Web Host + headless Chrome 上 33/33 断言通过，证据落盘。
- [x] Fusion 模式在真实客户端可识别/选择；Standard/PTC/Minimal 组合零改动。
- [x] Lead/Sidekick 请求 tools 均为 `["run_code"]`；SDK 含协作工具；Sidekick 独立路由生效。
- [x] Sidekick 会话头记录 `agentPreset/parentSession/origin/delegationDepth`；continuation 进入其系统提示词。
- [x] 审批、Stop、handoff 终止、证据配对、SQLite 迁移/重启、打包安装均有实测证据。
- [x] 明确记录未验证项与限制（嵌套沙箱、跨会话审批 UI、真实模型、Windows/Linux）。

## 4. 执行结果

- G1 判定：**通过（含明示限制）**，详见 [M1 验证报告](../../reference/m1-verification-report.md)。
- 测试规模：15 个测试文件、88 passed / 1 skipped（26 unit + 10 native + 既有 53）。
- 合成/打包冒烟：各 32/32 通过（真实 `dsh plugin add`，四行 patch 组合）。
- 关键证据：E3 capture 5 条请求（Lead/标题/Sidekick×2/Lead 续答）、两个持久化 Session、浏览器截图 3 张。

## 5. 遗留与交接

| 项 | 去向 |
| :--- | :--- |
| 内存协作域 → 事务 SQLite 领域 Schema | M2（复用 `sqlite.ts` 迁移机制与调用点） |
| 完整通信池/证据查询/续接组装 | M4（复用 `evidence.ts` 配对规则与事件字段） |
| 审批产品化、跨会话聚合、整体 Stop 正式控件、正式 UI | M6 / M7（限制与前置条件见 ADR-0004/0006） |
| 沙箱强制路径、真实模型基准、跨平台 | M8 / M9 或因授权/环境独立安排 |
| Fusion preset 在 roster 的隐藏/分组 | M7 UI 决策 |