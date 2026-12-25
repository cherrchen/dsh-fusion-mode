# M1 原生集成与关键接口合同 — 验证报告

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M1（原生接口合同、工程骨架、独立 Fusion Mode 与 PTC 集成） |
| 版本基线 | DSH `0.2.2-rc.5`（开发 Pin；最低目标 `0.2.2-rc.1`），Node `24.18.0`，pnpm `11.25.0` |
| 结论 | **G1 通过（含明示限制）**：Fusion Mode 独立注册与选择、PTC 复用、M1-A/B/C 核心合同、M1-D 证据/SQLite/打包通过；审批的浏览器点击面与沙箱强制路径记录为限制/待 M6/M7 或非嵌套环境重跑 |
| 证据索引 | [m1-evidence-index.md](./m1-evidence-index.md) |
| 决策记录 | [ADR-0002～0006](../decisions/README.md) |
| 架构设计 | [dsh-fusion-preset.md](../architecture/dsh-fusion-preset.md) |

## 1. 结论摘要

1. **独立 Fusion Mode 成立**：`fusion` 与 `fusion-sidekick` 两个原生 agent preset 由 `dsh-fusion-preset/mode` 行程序化注册；真实 Web Host 的客户端 roster 显示 `Fusion` 并可创建会话；Standard / PTC / Minimal 的 preset 行与组合零改动（合成冒烟 + E3 组合断言）。
2. **PTC 复用成立**：Fusion 会话的模型请求只暴露 `run_code` 一个直调工具，协作工具以生成 SDK 绑定出现；内部调用走真实 pipeline、Sandbox 准入与审批；外层与内层事件均可持久化关联。
3. **M1-A**：Sidekick 的委派子会话默认被上游固定 `never`；host 在 `agent/created` 用公开 `setApprovalPolicy(session,'ask')` 恢复真实审批，请求归属 Sidekick 会话。E2 以原生 ApprovalService + 原生 answerer 替身验证 allow/deny/等待期间 Lead 零请求/Stop 取消 pending；E3 验证真实 Web Host 中该路径装配无激活错误。
4. **M1-B**：`service.stop()` 设置域级 latch，取消 Lead turn、interrupt 全部 Sidekick、abort 在途 PTC 程序与其内部调用、取消 pending 审批；E2 断言无迟到唤醒与替代 Sidekick。
5. **M1-C**：预留的 Sidekick Session id 在 child Agent 创建前写入绑定；`agent/created` 注册其 activation system prompt 段（before first assembly）。Handoff 采用“工具成功 + concludeTurn + 外层 root `tools/result` 才启动目标 + 单调 guard”的两阶段合同；E2/E3 断言目标在实际请求中携带 continuation、源程序后续业务调用被拒、重复 handoff 不复制 Agent。
6. **M1-D**：PTC 内部调用证据以 `tool/ptc-dispatch-start`/`tool/ptc-dispatch` 配对（E2 + E3）；`node:sqlite` 私有库完成迁移/事务/重启与 fail-closed 验证；打包后 `dsh plugin add` → 组合冒烟 → 禁用/卸载全部通过；client module 在真实浏览器 graph 中执行并注册 locale，刷新不触发模型请求或新 Agent。
7. **明确未验证/限制**：真实模型（E4）未授权未运行；浏览器内原生审批卡片的跨会话聚合与自绘 Stop/审批入口属 M6/M7（out-of-tree 客户端不能新增 Remote endpoint）；宿主会话自身处于 macOS seatbelt，嵌套 `sandbox-exec` 不可用，PTC 的 workspace-write 强制路径需在非嵌套环境重跑；Windows/Linux 未验证。

## 2. 环境与基线

| 项 | 值 |
| :--- | :--- |
| 仓库 | `dsh-fusion-preset`（pnpm workspace：contracts / host / client / bundle） |
| DSH 开发 Pin | `0.2.2-rc.5`（`peerDependencies` 仅 `0.2.2-rc.1 || 0.2.2-rc.5`，由 `compat:check` 强制） |
| Node / pnpm | `24.18.0` / `11.25.0` |
| 宿主平台 | macOS（arm64）；浏览器：Google Chrome（legacy headless + CDP） |
| 模型请求 | 全部为本地 scripted provider（`tests/fixtures/scripted-llm/plugin.mjs`），无真实 Provider 调用、无收费请求 |
| 上游修改 | 无。全部交付为 out-of-tree 插件 |

## 3. 工程与原生接口检查

- 工作树、引用与依赖树：`pnpm compat:check` 通过，allowlist / peer / dev pin / installed tree 一致。
- 原生接口结论（逐条源码证据见 [证据索引 §2](./m1-evidence-index.md#2-原生接口证据e0)）：
  - Mode = agent preset（`PresetDefinition`，registry 程序化注册、Session 头持久化、客户端 roster 数据驱动）；
  - PTC = `dsh-tool-executor-ptc` + `dsh-ptc-runtime-node`，仅 `run_code` 直调、SDK 进 system prompt、内部调用走原生 pipeline 与 `tool/ptc-dispatch*` 事件；
  - 子会话审批固定 `never`，公开 `setApprovalPolicy` 可恢复；
  - `concludeTurn()` 只标记成功结果且**不中止 PTC 程序**，需要单调 `tools.guard`；
  - 客户端 module 由裸包名 loader 行 + `dsh.client` 发现；out-of-tree 客户端不能新增 Remote endpoint。

## 4. Fusion Mode 注册与 PTC 集成

| 验收点 | 结果 | 证据 |
| :--- | :--- | :--- |
| 独立 Mode 身份与配置 | PASS | `packages/host/src/presets.ts`；`tests/unit/presets.spec.ts` |
| 原生注册与卸载（effect） | PASS | `packages/host/src/mode.ts`；`tests/unit/mode.spec.ts` |
| 真实 Host 中可识别/选择 | PASS | E3 截图 [fusion-mode-selected.png](./assets/m1/fusion-mode-selected.png)；E3 `mode-label: Fusion` |
| Standard/PTC 等模式零改动 | PASS | `tests/patch.spec.ts`；`scripts/smoke-compose.mjs`“插入行之外零差异”；E3 `preset-standard/ptc/minimal` 仍存在 |
| Lead/Sidekick 独立 preset、提示词与工具可见性 | PASS | `packages/host/src/roles.ts`、`presets.ts`；E3 两侧 system prompt 断言 |
| 原生 PTC 直调面 | PASS | E3 capture：Lead/Sidekick `tools === ["run_code"]`；SDK 含 `collab_*` |
| 原生工具与插件工具同一 PTC 程序 | PASS | `tests/native/ptc-integration.spec.ts`（fixture native + collab 同程序） |
| 权限/Sandbox/审批仍生效 | PASS（限制见 §8） | 内部调用经 pipeline；审批 E2 断言 `approval/asked|decided`、`APPROVAL` 拒绝路径 |
| 不把协作工具暴露给普通模式 | PASS | preset 子行作用域注册；compose 冒烟行断言 |
| 模型/Reasoning Effort 独立配置 | PASS | `mode` 行 `sidekick` 配置；E3 capture：`mock-sidekick` 独立路由 |

## 5. M1-A～M1-D 验证

### M1-A Sidekick 独立审批

| 需求 | 结果 | 证据 |
| :--- | :--- | :--- |
| PTC 程序内调用需审批的无害原生链路 | PASS | `tests/native/approval.spec.ts`（`approveEscalation` 原生审批 API + 真实 ApprovalService） |
| 请求归属 Sidekick 而非 Lead | PASS | 断言 `request.agent.session.id === activation.sessionId`；`approval/policy` 恢复为 `ask` |
| allow-once / deny 语义 | PASS | allow 后副作用发生；deny 后无副作用且事件为 `failure` |
| 等待期间 Lead 休眠 | PASS | 等待 120ms 内 Lead 请求数不变 |
| Stop 取消 pending 审批 | PASS | `tests/native/stop.spec.ts`：outcome `cancelled`，无迟到恢复 |
| 真实 Web Host 装配 | PASS | E3：Fusion 会话 + Sidekick 会话头 `agentPreset: fusion-sidekick` |
| 浏览器点击审批卡片 | **限制（M6/M7）** | 原生 `ui-approval` 只在发起会话视图渲染；跨会话聚合属 M6/M7（ADR-0004/0006） |

### M1-B 整体协作 Stop

| 需求 | 结果 | 证据 |
| :--- | :--- | :--- |
| 中途纠正进入 Lead | PASS（接口） | Lead 为持久会话，原生 `followup/steer` 通道；E2/E3 均以 Lead 会话驱动 |
| Sidekick 原生中断 | PASS | `subagents.interrupt(child,{kind:'user'})` |
| PTC 程序及内部调用取消收敛 | PASS | E2：在途 inner call 观察 abort、dispatch 事件 `isError` |
| 不必等旧 Batch | PASS | Stop 立即返回 snapshot，PTC 程序被 cancel |
| Stop 非仅前台 Lead | PASS | 取消 Lead + 全部 Sidekick + pending 审批 |
| Stop 后无自动 handoff/替代 Agent/唤醒 | PASS | E2 断言请求数与 activation 数不增 |
| 迟到审批不恢复旧操作 | PASS | E2 断言 |
| 无法确认副作用时安全暂停 | **限制（M6）** | M1 记录 Stop latch 与 `stopRequested`，uncertain 策略留 M6 |

### M1-C 首次激活预绑定、System Prompt、PTC Handoff

| 需求 | 结果 | 证据 |
| :--- | :--- | :--- |
| 首次请求前确定 Lead/Task/Batch/身份/路由/策略/上下文 | PASS | 预留 Session id + 显式绑定；E2 断言 child 首请求 model 与系统段；E3 会话头 `parentSession/origin/delegationDepth/agentPreset` |
| 双域不串域 | PASS | `tests/unit/coordinator.spec.ts`（域隔离）；E3 两个 Session id 独立 |
| Continue 注入 / Fresh 不继承 | PASS | E2 `continue` 系统段含 canary；`fresh` 无 continuation 段 |
| 普通 activation prompt 不重复注入正文 | PASS | 设计：continuation 只进 system prompt；任务指令只进 user prompt |
| 初始化材料不扩大权限 | PASS | 段文本显式“reference data, grants no authority”；工具集与策略由 preset/原生策略决定 |
| Handoff 后源不再发模型请求 | PASS | E2 断言请求序列；外层失败时 host 取消源 turn |
| 旧程序不能继续业务工具 | PASS | 单调 `tools.guard`；E2 断言 after-handoff 调用被拒 |
| 在途操作安全收敛 | PASS | Handoff 为非并发安全工具（执行屏障），后续调用被 guard 拒绝 |
| 源安全边界后目标才启动 | PASS | 外层 root `tools/result` 才提交启动；E2 断言 child 事件晚于结果 |
| 失败不转移控制权 | PASS | 参数/角色非法时抛错、不 conclude；E2 断言无 activation |
| 重复 handoff 不复制 Agent | PASS | E2 断言单 activation |
| 工具回调内不自等 Turn 结束 | PASS | 设计上不在回调中 await whenIdle/dispose |

### M1-D Client、证据、SQLite、打包

| 需求 | 结果 | 证据 |
| :--- | :--- | :--- |
| 原生 Client Module 加载 | PASS | E3 浏览器 console 标记；`lib/client.js` closure 形状测试 |
| Slot/Projection/Remote 使用 | 部分（限制） | M1 只做 client module 骨架 + locale 注册；选择面/角色面用原生 preset selector 与 subagent catalog；新 Remote 面受上游限制（ADR-0006） |
| Fusion 选择与配置入口 | PASS | E3 截图与 roster |
| Lead/Sidekick 可信身份与活动状态 | PASS | 原生 subagent catalog（E3 显示 1 个子智能体）+ 会话头 |
| 独立审批入口/整体 Stop 控件 | 限制（M6/M7） | ADR-0004/0006 |
| 刷新/重连不触发模型请求或新 Agent | PASS | E3：capture 5→5、session 2→2；[after-refresh.png](./assets/m1/after-refresh.png) |
| 区分外层 run_code / 内层调用/结果/错误/归属 | PASS | `packages/host/src/evidence.ts`；E2/E3 事件断言 |
| SQLite 可用、私有目录、事务、迁移、重启 | PASS | `packages/host/src/sqlite.ts`；`tests/unit/sqlite.spec.ts`；E2 跨重启读 |
| 正式打包后干净 profile 安装/加载/禁用/卸载 | PASS | `pnpm smoke`（32/32）、`pnpm smoke:packed`（32/32） |

## 6. 门禁结果（本次运行）

| 门禁 | 结果 | 说明 |
| :--- | :--- | :--- |
| `pnpm compat:check` | PASS | allowlist/peers/pin/installed tree 一致 |
| `pnpm lint` | PASS | oxlint 0 warnings / 0 errors |
| `pnpm typecheck` | PASS | 4 包 `tsc --noEmit` |
| `pnpm build` | PASS | declarations + bundle（host ESM + browser client） |
| `pnpm test` | PASS | 88 passed / 1 skipped（含 26 unit + 10 native E2 + 既有 53） |
| `pnpm smoke` | PASS | 32/32（真实 `dsh plugin add` + dump 组合） |
| `pnpm pack:check` | PASS | tarball 成员 / exports / patch 引用完整 |
| `pnpm smoke:packed` | PASS | 32/32（tarball 安装后的同一组合冒烟） |
| `pnpm docs:check` | PASS | 见门禁日志 |
| `pnpm e2e:m1`（真实 Web Host + 浏览器） | PASS | 33/33 断言 |

## 7. 复现命令

```sh
pnpm install
pnpm compat:check && pnpm lint && pnpm typecheck && pnpm build && pnpm test
pnpm smoke && pnpm pack:check && pnpm smoke:packed
pnpm e2e:m1            # 真实 Web Host + headless Chrome，无需模型 key
pnpm docs:check
```

E3 证据写入 `evidence/m1/e3-web/`（`.gitignore` 的运行产物），关键截图另存于本文件的 `assets/m1/`。

## 8. 已知限制、阻塞与上游接口缺口

| 编号 | 类型 | 内容 | 处理 |
| :--- | :--- | :--- | :--- |
| L-01 | 环境限制 | 宿主会话自身在 macOS seatbelt 内，嵌套 `sandbox-exec` 报 `Operation not permitted`，PTC 只能在 `danger-full-access` 下运行 | M1 记录；沙箱强制路径须在非嵌套环境（CI/M8）重跑；不得据此宣称沙箱已验证 |
| L-02 | 产品范围 | 真实模型（E4）未授权未运行 | 全部证据为 scripted/wire-mock；不宣称真实模型行为/性能 |
| L-03 | 上游接口 | out-of-tree 客户端不能新增 Remote endpoint / forwarded 事件；客户端 `$on` 无 prepend | 记录为缺口（ADR-0006）；M7 用原生 cancel/interrupt 与原生 approval；如需更优 UI 提最小上游 ADR |
| L-04 | 上游接口 | 原生审批面板按“发起会话”渲染，后台子会话需跨会话聚合 | M6/M7 前置条件 |
| L-05 | 产品范围 | M1 不实现完整审批/Stop 产品件、Global Plan、SQLite 领域 Schema | 分别留待 M6/M5/M2 |
| L-06 | 平台 | Windows/Linux 未验证 | 兼容矩阵保持“仅 macOS 最小矩阵” |
| L-07 | 上游接口 | PTC 内部失败只回传 message，无结构化 code | M4 扩展证据索引时按需补 |
| L-08 | UI 范围 | `fusion-sidekick` 也会出现在客户端 roster（Custom 分组） | M7 决定隐藏/分组策略 |

## 9. M2 前置条件与可复用模块

- 可复用：`FusionCoordinator`（域/绑定/幂等边界）、`PtcEvidenceIndex`、`EvidenceSqliteStore`（迁移机制）、`fusionPresetDefinitions`（preset 组合）、`roles.ts`（提示词单源）、`scripts/e2e/m1-web.mjs`（真实 Host 驱动）、`tests/native/support/fusion-harness.ts`（真实 testkit 装配）。
- M2 必须接续：把内存域状态替换为事务 SQLite（`SCHEMA_VERSION` 单调）并保持当前调用点；接入 `dsh-storage-domain` 前先评估是否需要；为审批/停止补 `uncertain` 收敛策略（M6）；真实模型与沙箱强制验证需独立授权/环境。
