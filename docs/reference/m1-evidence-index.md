# M1 证据索引

本文件是 [M1 验证报告](./m1-verification-report.md) 的证据目录：每条结论对应可复现命令、原始记录位置与实际断言。运行脚本产生的原始证据写入仓库根 `evidence/m1/`（按 ADD §13 不纳入 Git）；关键浏览器截图另存于 [assets/m1/](./assets/m1/)，其余断言文本本文件内联保存，避免“证据只存在于忽略目录”。

## 1. 运行清单

| 编号 | 层级 | 命令 | 结果 | 原始证据 |
| :--- | :--- | :--- | :--- | :--- |
| E0 | 静态 | `pnpm compat:check && pnpm lint && pnpm typecheck && pnpm build && pnpm pack:check` | PASS | 本文件 §5 门禁输出；`pack:check` 打印 tarball 成员清单 |
| E1 | 单元 | `pnpm test`（`tests/unit/**`） | 26 passed | 与 E2 合并为 88 passed / 1 skipped |
| E2 | 原生 testkit | `pnpm test`（`tests/native/**`） | 10 passed | 下方 §3 测试名与断言 |
| E3 | 真实 Web Host + 浏览器 | `pnpm e2e:m1` | 33/33 checks PASS | `evidence/m1/e3-web/`（capture.jsonl、sessions.json、console.json、refresh.json、web.log、截图）→ 关键截图已复制到 `docs/reference/assets/m1/` |
| P1 | 组合冒烟 | `pnpm smoke` | 32/32 PASS | `[smoke:compose] 32 passed, 0 failed, 0 skipped` |
| P2 | 打包冒烟 | `pnpm smoke:packed` | 32/32 PASS | `[smoke:packed] the packed artifact passed the composition smoke` |
| D1 | 文档 | `pnpm docs:check` | PASS | 见 §5 |

## 2. 原生接口证据（E0）

以下为 pin（`0.2.2-rc.5`）安装树内路径（相对仓库根），用于支撑报告中“原生接口”结论。

| 结论 | 源码位置 |
| :--- | :--- |
| Mode = agent preset 定义 | `node_modules/@deepseek-ai/dsh-agent-preset-registry/lib/types/definition.d.ts`（`PresetDefinition`） |
| registry 服务与程序化注册 | `node_modules/@deepseek-ai/dsh-agent-preset-registry/lib/types/index.d.ts`（`register`/表 `mount`/`select`/`composeFrom`） |
| preset 子行按 profile 目录解析 | `node_modules/@deepseek-ai/dsh-agent-preset-registry/src/mount.ts`（`prepareProfileEntries(ctx, plugins, ctx.baseUrl)`） |
| shipped 模式组合存在 PTC 差异 | 合成 dump：`preset-ptc` 含 `@deepseek-ai/dsh-tool-executor-ptc`，`preset-standard` 不含 |
| PTC 只暴露 run_code 且 SDK 进 system prompt | `node_modules/@deepseek-ai/dsh-tool-executor-ptc/README.md`、`lib/types/index.d.ts` |
| PTC 内层事件与配对字段 | `node_modules/@deepseek-ai/dsh-tool-executor-ptc/lib/types/types.d.ts`（`tool/ptc-dispatch-start`、`tool/ptc-dispatch`） |
| `concludeTurn` 语义（仅成功结果、不中止程序） | `node_modules/@deepseek-ai/dsh-tools/lib/types/contracts.d.ts`（`ToolRunContext.concludeTurn`） |
| 单调 `tools.guard` | `node_modules/@deepseek-ai/dsh-tools/lib/types/index.d.ts`（`guard(guard: ToolGuard)`） |
| 委派子会话审批固定 `never` | `node_modules/@deepseek-ai/dsh-subagent/src/child-agent.ts`（`captureDelegatedPolicyOverrides`） |
| 公开恢复 `ask` 的 API | `node_modules/@deepseek-ai/dsh-user-approval/lib/types/index.d.ts`（`setApprovalPolicy`） |
| 审批事件与归属 | `node_modules/@deepseek-ai/dsh-user-approval/lib/types/types.d.ts`（`approval/asked`、`approval/decided`、`ApprovalRequest.agent`） |
| 子会话中断入口 | `node_modules/@deepseek-ai/dsh-subagent/lib/types/index.d.ts`（`interrupt`、`interruptByUser`） |
| Client module 发现（裸包名） | `node_modules/@deepseek-ai/dsh-client-modules/src/index.ts`（client row 扫描；subpath 永不成为 client row） |
| `node:sqlite` 使用先例 | `node_modules/@deepseek-ai/dsh-session-query-sqlite/src/schema.ts`（`DatabaseSync`、`PRAGMA application_id/user_version`） |
| 本项目实现 | `packages/host/src/{mode,presets,roles,tools,service,coordinator,evidence,sqlite}.ts`、`packages/client/src/index.ts`、`packages/bundle/cordis.patch.yml` |

## 3. E2（原生 testkit）实际断言

`tests/native/support/fusion-harness.ts` 装配真实 AgentLoop / tools / session / projection / systemPrompt / PTC executor + 真实 `ptc-runtime-node` / `sandbox-local` / `approval` / `subagent` + scripted provider。

| 用例 | 断言要点 |
| :--- | :--- |
| `ptc-integration.spec.ts` → “exposes run_code as the only transport…” | `requests[0].tools === ["run_code"]`；system prompt 含 `collab_communicate`/`collab_handoff`/`fixture_native_probe` 与 “Program-only SDK bindings”；native 与插件工具在同一程序各执行一次；外层结果含 recordRef；`tool/ptc-dispatch` 两条成对、同 `rootCallId`、`subCallId` 形如 `:ptc:<n>`；`tool/ptc-dispatch-start` 两条 |
| `ptc-integration.spec.ts` → “mirrors PTC evidence into the private SQLite store…” | 内存索引配对成功；关闭后重开 SQLite 读到 1 行、schema v1 |
| `handoff.spec.ts` → “starts the reserved Sidekick only after…” | 请求顺序 Lead→Sidekick(`mock-sidekick`)→Lead；activation strategy `continue`、continuation 落库；child 首请求 system 段含 “# Activation material (reference data)” 与 canary；after-handoff 的 communicate 未记录；handoff 结果 `isError=false`；child 首个事件晚于 source root `tool/result`；完成通知把 child 文本送进 Lead 下一次请求；只有 1 个 sidekick 请求 |
| `handoff.spec.ts` → “rejects a second handoff…” | 同等 turn 第二次 handoff 被拒，activation 仍为 1 |
| `handoff.spec.ts` → “does not transfer control…” | 非法 kind 使 `run_code` 调用失败，activation 0，Lead 继续下一请求 |
| `approval.spec.ts` → allow-once | ask 归属 child session；policy 恢复 `ask`；等待 120ms Lead 请求数不变；allow 后副作用 1 次、dispatch `isError=false` |
| `approval.spec.ts` → deny | 副作用 0；dispatch `isError=true`；`approval/decided` = `rejected` |
| `approval.spec.ts` → hold bridge（可选通道） | `pendingApprovals` 1 条，`decideApproval` 允许后副作用 1 次 |
| `stop.spec.ts` → in-flight PTC | 中断后 inner call 观察到 abort；source turn `turn/end`；150ms 内请求数不变；activation 不增；dispatch `isError=true`；latch 永久 |
| `stop.spec.ts` → pending approval | 原生 ask 的 signal abort → outcome `cancelled`；副作用 0；`approval/decided{cancelled}` 审计对闭合 |

## 4. E3（真实 Web Host + 浏览器）检查清单

命令：`pnpm e2e:m1`（DSH_HOME 为临时目录，profile 由 shipped `web` 模板初始化，插件经 `dsh plugin add` 安装，模型为 scripted provider，无真实模型调用）。

```text
[PASS] a Web profile can be initialized from the shipped template
[PASS] the plugin installs through `dsh plugin add`
[PASS] the real Web Host serves a tokenized client URL
[PASS] the host composition activates without "did not activate"
[PASS] the host composition activates without "agent-preset/invalid"
[PASS] the host composition activates without "cannot get property"
[PASS] the Lead request is recorded — mock-lead
[PASS] the Sidekick runs on the independently configured route — mock-sidekick
[PASS] Fusion Mode presents run_code as the only direct tool — ["run_code"]
[PASS] the Lead request carries the Fusion Lead protocol
[PASS] the generated PTC SDK exposes the collaboration tools
[PASS] the Sidekick request carries the Fusion Sidekick protocol
[PASS] the Sidekick Session is persisted
[PASS] the Sidekick Session records its own preset — fusion-sidekick
[PASS] the Sidekick Session records delegated origin and depth — {"origin":"subagent","depth":1}
[PASS] the Sidekick Session records the Lead as its parent — session-<uuid>
[PASS] continuation material reaches the Sidekick system prompt
[PASS] the Sidekick calls collab_communicate inside run_code
[PASS] the Lead calls collab_handoff inside run_code
[PASS] the settled Sidekick is delivered to the Lead as a host-sourced message
[PASS] the Lead produces the final answer after the Sidekick settles
[PASS] the plugin's client module executes in the browser graph
[PASS] browser screenshot 01-client-loaded.png captured
[PASS] browser screenshot 02-fusion-mode-selected.png captured
[PASS] browser screenshot 04-fusion-conversation.png captured
[PASS] browser screenshot 05-after-refresh.png captured
[PASS] a page refresh issues no model request — 5 -> 5
[PASS] a page refresh creates no Agent or Session — 2 -> 2
[PASS] the composed profile still carries preset-standard
[PASS] the composed profile still carries preset-ptc
[PASS] the composed profile still carries preset-minimal
[PASS] the composed profile still carries dsh-fusion-preset-mode
[PASS] the composed profile still carries dsh-fusion-preset-client
```

捕获的请求序列（`evidence/m1/e3-web/capture.jsonl`，每行一条真实组装请求）：

```text
mock-lead       purpose=—              tools=["run_code"]  session=<lead>
mock-lead       purpose=session-title  tools=[]            session=<lead>
mock-sidekick   purpose=—              tools=["run_code"]  session=fusion-sidekick-<uuid>
mock-sidekick   purpose=—              tools=["run_code"]  session=fusion-sidekick-<uuid>
mock-lead       purpose=—              tools=["run_code"]  session=<lead>
```

持久化的 Sidekick 会话头（`evidence/m1/e3-web/sessions.json`）：

```json
{"agentPreset":"fusion-sidekick","parentSession":"session-<lead>","origin":"subagent","delegationDepth":1}
```

Lead 会话：`agentPreset:"fusion"`，含 1 条 `tool/ptc-dispatch`（`collab_handoff`）与 1 条 `source.kind="fusion-handoff"` 的 `user/message`。
Sidekick 会话：含 2 条 `tool/ptc-dispatch`（`collab_communicate` 与完成 handoff）。

浏览器截图（由 `docs/reference/assets/m1/` 保存）：

- [fusion-mode-selected.png](./assets/m1/fusion-mode-selected.png) — 真实客户端 hero 区显示 `Fusion` 模式、composer 与权限选择。
- [fusion-conversation.png](./assets/m1/fusion-conversation.png) — 会话显示 `Fusion`、`1 个子智能体`、完成记录与最终答复。
- [after-refresh.png](./assets/m1/after-refresh.png) — 刷新后同一会话，未新增模型请求或 Agent。

## 5. 门禁输出（本次）

```text
$ pnpm compat:check
[compat] allowlist: 0.2.2-rc.1, 0.2.2-rc.5
[compat] development pin: 0.2.2-rc.5
[compat] installed tree: 0.2.2-rc.5
[compat] allowlist, peerDependencies, development pin and installed tree agree

$ pnpm lint
Found 0 warnings and 0 errors.

$ pnpm typecheck
packages/{contracts,host,client,bundle} typecheck: Done

$ pnpm build
packages/bundle build: Build complete

$ pnpm test
Test Files  15 passed (15)
Tests       88 passed | 1 skipped (89)

$ pnpm smoke
[smoke:compose] 32 passed, 0 failed, 0 skipped

$ pnpm pack:check
[pack:check] the packed artifact is complete

$ pnpm smoke:packed
[smoke:packed] the packed artifact passed the composition smoke

$ pnpm docs:check
Documentation checks passed.
```

## 6. 与历史证据的关系

- P0（DSH `0.2.3-alpha.2`）只作为接口知识与测试 fixture 参考，未作为本次基线证据；本索引全部结果均在 `0.2.2-rc.5` 上重跑。
- 未重跑的项一律标记“未验证/限制”（见验证报告 §8），不以旧证据替代当前基线。
