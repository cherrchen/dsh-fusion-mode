# DSH 版本兼容矩阵

> 状态：Post-M8 兼容基线（2026-12-24，ADR-0041；前序 M6 基线 ADR-0033）
>
> 本文档记录 `dsh-fusion-mode` 对 DSH 版本的实际验证结果。它不是“支持范围”的承诺：`SUPPORTED_DSH_RELEASES` 是精确版本 allowlist，版本号落在下限之上并不代表兼容。

## 结论

> **当前合同（2026-12-24，ADR-0041）**：正式支持与最低支持版本均为精确版本 `0.3.0-rc.4`；`0.2.2` 全线（rc.1～rc.5）已退出正式支持，`0.3.0` 其余 RC（rc.1～rc.3、rc.5）未逐版实测、不在 allowlist。下文 `0.2.2-rc.5` 及更早的调查、安装阻塞与历史验证记录全部保留为历史证据，不再构成当前支持承诺。逐接缝实测与证据索引见 [Post-M8 兼容台账](./post-m8-dsh-compat.md)。

M8-B3-FR 未扩大 allowlist。实际安装树复核、同包原生集成结果及未覆盖范围见 [FR 验收账本](./m8-b3-fr-final-report.md)。


| DSH 版本 | 角色 | 实际验证 | 结果 | 证据范围与限制 |
| :--- | :--- | :--- | :--- | :--- |
| `0.3.0-rc.4` | 开发 Pin / 当前唯一支持版本 | 干净树（HEAD + 未提交迁移改动，无 warn、无未跟踪 spec）`pnpm install --frozen-lockfile` → `pnpm compat:check` → `pnpm verify:all` → `pnpm docs:check`；e2e（warn 候选车道）：M4-headless / M5-headless 经源码目录安装驱动真实 Host 118/118、54/54，M6-web 经 packed tarball 驱动真实 Host + Chromium 38/38；rc.5 冻结历史 **Lead** Session resume 探针 PASS（仅 Lead，未覆盖持久化 Sidekick 历史） | **PASS（2026-12-24，ADR-0041 verified-only 提升）** | macOS arm64 本地车道；`verify:all` = lint / 四包 typecheck / build / 275 测试文件 / 3891 passed / 1 skipped / compose 32/32 / pack / types:packed / packed smoke 32/32 / docs:check 0 errors；逐接缝实测与诊断记录见 [Post-M8 兼容台账](./post-m8-dsh-compat.md)（接缝 2/3/7/9 = PARTIAL）；**不继承** M8-G 覆盖率/测试结论，正式 15-lane 覆盖率与三平台 CI 未在本轮执行；`0.3.0-rc.1`～`rc.3`/`rc.5` 未逐版实测 |
| `0.2.2-rc.5` | 已退出正式支持的历史基线 | `pnpm compat:check`、`pnpm verify:all`、`pnpm smoke:packed` | **RETIRED（2026-12-24，ADR-0041）**：M1～M7 全部历史证据保留 | macOS arm64；M6-Final 重新执行完整工程门禁（37 测试文件、252 passed/1 skipped、compose 32/32、pack/types/packed smoke 通过），并保留 M1～M6/M6-R/M6-S 的分层证据；历史 lint / 四包 typecheck / build / M4 单元与真实 SQLite 套件（数量以 [M4 证据索引](./m4-evidence-index.md) 的 m4-unit 行为准）/ 组合+禁用+卸载与打包冒烟 / M1+M2+M3 真实 Host 与跨进程证据（E3 52/52、无 UI Host 33/33、锁 12/12、M2 19/19）/ M4 通信池、证据索引、续接与双角色 Compaction 见下节与 [M4 证据索引](./m4-evidence-index.md)；M7 Final Closeout（2026-12-01）复核 Connection/Binding 生命周期、archive stop 与 plugin unload 的原生合同（见下文“M7 Final Closeout 原生合同复核”） |
| `0.2.2-rc.1` | 已退出正式支持的历史最低目标 | 在独立的 DSH `0.2.2-rc.1` 环境中执行完整 `pnpm verify:all`，并对打包产物执行 `smoke:packed` | **RETIRED（2026-11-29，ADR-0033）**：历史 M1～M5 曾 PASS；但 rc.1 正式开发车道受根 `devDependencies` 中未在 rc.1 发布的 `@deepseek-ai/dsh-error` 阻塞，且未完成 M1～M6 完整运行时与安全矩阵，维护者据此将其退出正式支持 | lint / 四包 typecheck / build / 52 单测 / 组合+禁用+卸载 30 项 / 打包 19 成员 / 打包冒烟 30 项；真实 Web 与原生 Agent 行为仍未验证；M2～M4 完整行为矩阵未在 rc.1 重跑 |
| 其他未列入 allowlist 的版本 | 未验证 | 运行时门禁判定为 `unsupported` | **拒绝启动** | 精确 allowlist，不做范围推断 |
| `0.2.2-rc.4` 及更早 | 不支持 | 门禁拒绝 | **拒绝启动** | 低于当前最低支持版本 |
| `0.2.3-alpha.2` | 历史 P0 基线 | 早期 P0 调研与 Spike | **仅历史证据** | 不属于当前开发基线，不改变支持清单；不得把其结论当作当前版本的验证结果 |

## 环境与依赖基线

| 项 | 值 |
| :--- | :--- |
| Node.js | `>=24.22.3`（插件与工作区下限；迁移备份使用 `DatabaseSync.serialize()`） |
| pnpm | `11.25.0` |
| 验证平台 | Stage B 在 macOS、Linux、Windows 使用 Node `24.22.3`；CI 同样固定为 `24.22.3` |
| Cordis | `4.2.1`（DSH `0.3.0` 声明 `~4.2.1`） |
| 最低支持 DSH | `0.3.0-rc.4` |
| 开发 Pin | `0.3.0-rc.4` |
| 运行时门禁 | `packages/host/src/compat/dsh-version.ts` 的 `SUPPORTED_DSH_RELEASES = ['0.3.0-rc.4']` |
| peer 声明 | 每个 DSH peer 均为精确版本 `0.3.0-rc.4`，不写宽范围 |

## 验证方法

### 开发 Pin（`0.3.0-rc.4`）

```sh
pnpm install
pnpm compat:check
pnpm verify:all
```

其中 `pnpm verify:all` 覆盖 lint、四包 typecheck、四包 build、单测、组合/生命周期冒烟、打包门禁与打包冒烟。

### 历史最低目标（`0.2.2-rc.1`，已退役）

在一个独立的临时目录安装 DSH `0.2.2-rc.1`，把仓库复制为该基线的工作副本（devDependencies 与 release-age 豁免改为 `0.2.2-rc.1`），然后执行完整门禁：

```sh
pnpm install --no-frozen-lockfile --config.minimumReleaseAge=0
pnpm verify:all
```

另用该版本的 CLI 对打包产物单独执行生命周期冒烟：

```sh
DSH_CLI=/path/to/rc1/node_modules/@deepseek-ai/dsh/lib/bin.js pnpm smoke:packed
```

冒烟使用独立 `$DSH_HOME` 与打包 tarball，因此验证的是真实安装产物，而不是仓库内的链接检出。临时环境还需要允许 `koffi`、`node-pty`、`@deepseek-ai/dsh-subprocess-local` 的构建脚本。

## 已验证内容

- 宿主版本门禁：`unsupported` / `mixed` / `incomplete` 的拒绝路径，以及 `supported` 放行路径。
- 组合结构：四行 patch（compat / service / mode / client anchor）的 id、顺序、启用状态与模块归属；除插件行外不改变上游行。
- 生命周期：安装、加载、从 profile 的 `dsh.profile.bundles` 移除后禁用、`dsh plugin remove` 卸载。
- 打包：tarball 成员、`exports` 目标、patch 引用的模块、packed 产物冒烟。
- 工程边界：四包依赖方向、无循环依赖、单一发布包、bundle 不引用私有 workspace 包。
- M3 真实 Host：浏览器 E3 52 项、无 UI Host 驱动 33 项、单写者锁跨进程 12/12、M1/M2 回归通过；Schema v3 迁移、多 Activation、Effect Dispatch 与独立路由均有正负例。
- M4：Schema v4 迁移、作用域引用授权、UTF-8 预算、原始工具证据索引、Continuation 联合提交与解析矩阵、激活上下文快照、双角色原生 Compaction 与四项 M3 遗留修复；运行清单与证据见 [M4 证据索引](./m4-evidence-index.md)。
- M5：Schema v5 迁移（含 `plan_tasks` 重建）、Global Plan 修订快照、Batch 委派快照与 Batch–Task 关系、Task Progress、正式 Acceptance 与证据资格、Lead 自修复/同 Batch Rework/Global Acceptance、只读投影；PF-05 单写者接管与 PF-06 修复补充关联/幂等；真实 Host 两层证据 54/54 与 65/65、跨进程锁 28/28。运行清单与证据见 [M5 证据索引](./m5-evidence-index.md)。

## 原生接口兼容矩阵（M1 实测，DSH `0.2.2-rc.5`）

| 原生接口 | 用途 | M1 判定 | 证据 |
| :--- | :--- | :--- | :--- |
| `ctx.agentPresets.register/list/resolve/mount`（`@deepseek-ai/dsh-agent-preset-registry`） | 注册/挂载/选择 Fusion 与 Fusion Sidekick preset | 已验证 | E3 真实 Web Host；会话头 `agentPreset` |
| `PresetDefinition.plugins` 子行（按 profile 目录解析） | preset 组合（角色 prompt、工具、PTC executor） | 已验证 | E3 激活无错误；合成冒烟 |
| `@deepseek-ai/dsh-tool-executor-ptc` + `@deepseek-ai/dsh-ptc-runtime-node` | `run_code` 传输、SDK 生成、内部调度 | 已验证（`danger-full-access` 路径） | E2/E3；沙箱强制路径待非嵌套环境 |
| `tools.register` / `tools.guard` / `tools/pre-execute` / `concludeTurn()` | 协作工具、Handoff 终止与准入控制 | 已验证 | E2 handoff/stop |
| `agent/created` + `ctx.systemPrompt.section` | 首次激活预绑定与 activation 材料注入 | 已验证 | E2/E3：child 首请求含 continuation |
| `setApprovalPolicy` / `approval/request` / `approval/asked|decided`（`@deepseek-ai/dsh-user-approval`） | Sidekick 独立审批（归属、allow/deny、取消） | 已验证（原生 answerer 替身） | E2；浏览器跨会话聚合待 M6/M7 |
| `ctx.subagents.startActivation/interrupt`、`agent.cancel({kind:'user'})` | Sidekick 启停与整体 Stop | 已验证 | E2/E3 |
| `tool/ptc-dispatch-start` / `tool/ptc-dispatch` 会话事件 | 内层原始工具证据 | 已验证 | E2/E3 配对断言 |
| `node:sqlite`（`DatabaseSync`） | 插件私有证据库 | 已验证 | 单元测试 + E2 跨重启 |
| `dsh.client` + client-module 扫描（裸包名） | 浏览器模块加载 | 已验证 | E3 浏览器 console + 截图 |
| out-of-tree 客户端新增 Remote endpoint / forwarded 事件 | 自绘审批与 Stop 面板 | **不可用（上游限制）** | 见 [ADR-0006](../decisions/ADR-0006-client-extension-surface.md) |

相关的 bundle peer 新增：`@deepseek-ai/dsh-agent-preset-registry`、`@deepseek-ai/dsh-subagent`、`@deepseek-ai/dsh-system-prompt`、`@deepseek-ai/dsh-user-approval`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-tool-executor-ptc`，均为 optional peer（按需动态加载/仅类型/由组合提供），并由门禁按 allowlist 校验。

## M2 领域状态与持久化（同一 pin，未改变 allowlist）

| 原生接口 / 行为 | M2 判定 | 证据 |
| :--- | :--- | :--- |
| `node:sqlite` `DatabaseSync` + WAL + `BEGIN IMMEDIATE` 短事务 + `PRAGMA journal_mode/synchronous/foreign_keys/application_id/quick_check` | 已验证 | E1 迁移/事务/锁/损坏用例；跨进程真实 SQLite 文件 |
| Cordis `ctx.effect` disposer 作为数据库关闭钩子 | 已验证 | 服务装配与卸载路径；无独立 shutdown 事件（源码调查） |
| `ctx.baseUrl` 用于推导 profile scope | 已验证 | 真实 Web Host E3 装配；E1 路径解析 |
| `tools/result` 安全边界提交、`agent/created` 身份认领、`subagents.startActivation` 回执、`approval/asked|decided` 会话事件 | 已验证（与 M1 同一批接口） | E2 handoff/approval/stop；行为与 M1 合同一致 |
| 跨进程 SQLite 恢复（两个真实进程共享同一数据目录） | 已验证（进程级；不恢复 Native Agent） | `pnpm e2e:m2` 19/19（M3 复跑） |
| 生产数据库不可用 → Fusion fail closed，非 Fusion 不受影响 | 已验证 | E1/E2 fail-closed 用例 |

当时版本基线为 `0.2.2-rc.1`（历史最低目标）与 `0.2.2-rc.5`（开发 Pin）；M2 未新增 DSH peer 依赖，也未修改当时 allowlist。该基线已由 ADR-0033 替代。

## M3 原生双 Agent 主链（同一 pin，未改变 allowlist）

| 原生接缝 / 行为 | M3 判定 | 证据 |
| :--- | :--- | :--- |
| 同批恢复：`ctx.agents.resume` + preset 重挂载 + `followup` 投递 `fusion-decision` | 已验证 | E2 `m3-chain`；E3 浏览器/无 UI Host（同 Session 3 turns） |
| 多 Activation：Schema v3 部分唯一索引 + 确定性当前 Activation | 已验证 | E1 `sqlite.spec`/`m3-core` |
| 统一 Effect Dispatch：prepare 可取消、finalize+invoke 同步块、receipt 代际核验 | 已验证 | E1 `m3-core`；E2 `stop.spec`/`handoff.spec` |
| `ActivationHandleRegistry` 与 Stop 启动中取消 | 已验证 | E1 `m3-core`；E2 `stop.spec` |
| 双角色独立 model/`reasoningEffort` 与持久快照 | 已验证（脚本化 Adapter 真实请求） | E2 `routing.spec`；E3 capture（`mock-sidekick` + `high`） |
| 单写者锁：并发首开/半写拒绝/陈旧接管/身份释放/SIGKILL 恢复 | 已验证 | `pnpm e2e:m3:lock` 12/12 |
| 真实无 UI Host 主链（公共 `ctx.sessionController` 驱动） | 已验证；`dsh headless` 应用显式拒绝 preset 会话，故采用最小真实 Host 组合 | `pnpm e2e:m3:headless` 33/33 |

M3 未新增 DSH peer 依赖，未修改 allowlist。

## M4 通信池、工具证据与续接（同一 pin，未改变 allowlist）

| 原生接缝 / 行为 | M4 判定 | 证据 |
| :--- | :--- | :--- |
| `session/event` 的 `tool/call` + `tool/result`（外层） | 已验证：原始工具证据持久索引的唯一来源 | M4：E1 `m4-evidence-occurrence`；E2 `m4-chain`/`ptc-integration`；[M4 证据索引](./m4-evidence-index.md) |
| `tool/ptc-dispatch-start` / `tool/ptc-dispatch`（内层 PTC 调用） | 已验证：发生身份、调用/结果事件序、状态与完整性两轴、重启/重复/乱序 | M4：E1 `m4-evidence-occurrence`；E2 `ptc-integration`；[M4 证据索引](./m4-evidence-index.md) |
| `ctx.compaction.compactNow`（组合 `@deepseek-ai/dsh-compaction-basic` + `dsh-token-meter`，`0.2.2-rc.5` 根 `devDependencies`） | 已验证（仅 E2 testkit 组合）：双角色真实 `compaction/start`/`compaction/end`，Session 身份与早期证据保留 | M4：E2 `tests/native/m4-compaction.spec.ts`；生产 profile 未挂载 Compaction 插件；[M4 证据索引](./m4-evidence-index.md) |
| `ctx.systemPrompt.section`（`fusion:activation-context`，`order` 9010） | 已验证：激活上下文快照确定性装配、内容哈希与启动前复核 | M4：E1 `m4-context`；E2 `m4-chain` |
| `tools.register` / `tools/pre-execute` / `concludeTurn`（扩展五个只读检索工具与 Handoff 证据参数） | 已验证 | M4：E1/E2；E3 `pnpm e2e:m4` |
| `node:sqlite` v1～v3 → v4 单调迁移 | 已验证 | M4：E1 `sqlite.spec`；[M4 状态参考](./m4-state-schema.md) |
| 真实无 UI Host 与真实 Web Host 的 M4 主链（Continue/Rework/Lead 修复补充/按需查询） | 已验证（E3 证据层级；脚本化 Provider） | M4：`pnpm e2e:m4` / `pnpm e2e:m4:headless`；[M4 证据索引](./m4-evidence-index.md) |

M4 未新增 DSH peer 依赖，未修改 allowlist；`@deepseek-ai/dsh-compaction`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/dsh-token-meter` 只作为根 `devDependencies` 进入测试组合，pin 不变，`pnpm compat:check` 仍通过。M4 的运行清单、逐项断言与限制以 [M4 证据索引](./m4-evidence-index.md) 和 [M4 验证报告](./m4-verification-report.md) 为准，本文不重复抄录逐项通过数（M3 的 52/52、33/33、12/12 保留为历史基线）。



## M6-S rc.1～rc.5 发布事实核验（2026-11-29）

本轮使用隔离 npm cache 重新核验，排除了早期 `~/.npm/_cacache` 重命名错误造成的假阴性：当前 bundle 正式 peer 在 `0.2.2-rc.1`～`0.2.2-rc.5` 均有对应发布。E0 类型检查还确认 rc.1 已存在 M6 所需关键公开接口：`Session.snapshotEvents()/ownEvents()`、`approval/policy` override 的 `source?: 'delegation'`、命令注册 `register(definition)` 与 `remote.commands.execute(...)`。

| 版本 | 正式 peer 可安装性 | 运行时必要 API | 真实验证 | 建议 |
| :--- | :--- | :--- | :--- | :--- |
| `0.2.2-rc.1` | npm 元数据存在；仓库 rc.1 开发车道仍被根 devDependency `@deepseek-ai/dsh-error@0.2.2-rc.1` 未发布阻塞 | 关键接口在 rc.1 类型中存在（E0） | **未完成安装/运行时矩阵** | 已退役（ADR-0033）：不作为支持版本；记录仅用于说明决策依据 |
| `0.2.2-rc.2` | npm 元数据存在 | 未逐项差分 | 未实测 | 不扩大 allowlist |
| `0.2.2-rc.3` | npm 元数据存在 | 未逐项差分 | 未实测 | 不扩大 allowlist |
| `0.2.2-rc.4` | npm 元数据存在 | 未逐项差分 | 未实测 | 不扩大 allowlist |
| `0.2.2-rc.5` | 已安装并作为开发 Pin | 已验证 | M1～M6/M6-R/M6-S 门禁与 E3 证据 | 当前唯一有完整证据的版本 |

原始事实：`evidence/m6-s/compatibility/npm-peer-matrix.json`。本核验不宣称 rc.1 源码兼容等于实测通过；它是 ADR-0033 的输入事实之一。当前最低版本、allowlist 与 peerDependencies 已按 ADR-0033 调整为仅 rc.5。

## 尚未验证

- Windows、Linux、SSH/WSL、multi-root 等工作区/平台差异。
- `dsh headless` 内置应用不能承载 preset 会话（上游 `assertAdoptable` 显式拒绝）；M3/M4 以 Web profile 的真实 Host 组合 + `ctx.sessionController` 无 UI 驱动取证，未修改上游。
- 浏览器内原生审批卡片跨会话聚合、自绘角色视图与整体 Stop 控件（M6/M7）；真实模型 E4 未授权（M9）。
- PTC `workspace-write` 在 Windows/Linux/SSH/WSL 等平台的强制路径；macOS arm64 非嵌套证据已在 M6-S 取得。
- 原生历史回填：rc.5 工作区未装配 `ctx.sessionQuery` 具体实现，M4 只恢复已持久化证据，不宣称全量回填。
- 真实 Web Host 的原生 Compaction 触发路径：M4 只在 E2 testkit 组合中真实触发，Host 侧路径未取证。
- 证据查询路径的超大载荷尚未自动外置到 Artifact（超限以 `EVIDENCE_BUDGET_EXCEEDED` 明确拒绝）。
- 浏览器内原生审批卡片的跨会话聚合、自绘角色视图与整体 Stop 控件（M6/M7）。
- 真实模型行为、模型路由质量、Handoff/Compaction 的真实轨迹与性能（M9，未授权）。
- npm 发布、GitHub Release 与真实用户安装链路。

## 维护规则

- 版本差异只放在 `packages/host/src/compat/`；业务代码不做版本判断。
- 提升支持版本是人工决策，必须同时更新：`SUPPORTED_DSH_RELEASES`、`packages/bundle/package.json` 的每个 DSH peer、根 `devDependencies` 的开发 Pin、`pnpm-workspace.yaml` 的 release-age 豁免、CI/Release 合同以及本矩阵，并新增 ADR。`pnpm compat:check` 在漂移时失败。
- 未实测的版本不得仅因“版本号满足下限”而加入 allowlist；升级车道的绿灯只是“可以支持”的证据，不是授权。
## M5 计划、批次与验收（同一 pin，未改变 allowlist）

| 原生接口 / 行为 | M5 判定 | 证据 |
| :--- | :--- | :--- |
| 原生 PTC SDK 绑定扩增（`collab_plan_get/set`、`collab_batch_define`、`collab_task_progress`、`collab_batch_accept` 升级、`collab_global_accept`） | 已验证 | E1 `contracts`/`m5-workflow`；E2/E3 真实成功与拒绝路径 |
| 真实原生启动消息携带不可变 Batch Brief | 已验证 | E2/E3 捕获的 Sidekick 首次请求文本（目标/约束/任务/依赖/退出标准） |
| 原生文件/命令工具（`write`/`bash`）在 Fusion preset 内的真实执行 | 已验证 | E3 真实工作树变化与真实 oracle 输出进入 `tool_evidence` |
| 真实原生调用发生身份 + Payload Hash 幂等（Plan/Batch/Progress/Acceptance/Repair） | 已验证 | E1 重放/冲突用例；E3 数据库 `operation_key`/`payload_hash` |
| 单写者锁保守接管（不自动 reap 已存在 takeover；清理前复核） | 已验证 | `tests/unit/m4-pf.spec.ts` 12/12；`pnpm e2e:m5:lock` 28/28；`pnpm e2e:m2` 19/19 |
| 只读投影 `FusionModeView.plan`（无写入入口、刷新零副作用） | 已验证 | E3 Web 刷新前后 0 新请求 / 0 新 Session、截图与 DOM 文本 |

当时版本基线为 `0.2.2-rc.1`（历史最低目标）与 `0.2.2-rc.5`（开发 Pin）；M5 未新增 DSH peer 依赖，也未修改当时 allowlist。该基线已由 ADR-0033 替代。真实 Provider（E4）仍未授权。

## M7-IRF 新增的宿主接缝（同一 pin `0.2.2-rc.5`，未改变 allowlist）

M7-IRF 依据维护者决策接入原生插件设置与生命周期接缝；allowlist、peer 精确版本与 dev pin 均未改变，`SUPPORTED_DSH_RELEASES` 仍是 `['0.2.2-rc.5']`。

### 新增 peer（全部精确 `0.2.2-rc.5`，仅类型/宿主服务读取）

| 包 | 用途 | 运行时读取方式 |
| :--- | :--- | :--- |
| `@deepseek-ai/dsh-client-ui-plugin-manager` | `plugins.bundle.config` 槽位与 `PluginConfigViewProps` | 仅 type-only 导入；槽位由浏览器 composition 提供 |
| `@deepseek-ai/dsh-client-ui-settings` | `ctx.configForms` 与 `ConfigForm` | 仅 type-only 导入；服务由 web profile 提供 |
| `@deepseek-ai/dsh-client-connection` | `ConnectionHandle`（`state`/`generation`） | 仅 type-only 导入；服务由 web profile 提供 |
| `@deepseek-ai/dsh-session-query` | `filterSessions` 批量 header | `ctx.get('sessionQuery')`，缺失即降级 |
| `@deepseek-ai/dsh-session-projection-cache` | `cachedSnapshot` 零 I/O 持久投影 | `ctx.get('sessionProjectionCache')`，缺失即降级 |
| `@deepseek-ai/dsh-session-stats` | `sessionStats`（summary-excluded） | 仅 type-only；注册由 web profile 的 `session-stats` 行提供 |
| `@deepseek-ai/dsh-token-meter` | `tokenUsage` projection | 仅 type-only；注册由 base 层提供 |
| `@deepseek-ai/dsh-workspace` | `workspace/session-activity|stop|archived|unarchiving` 事件与 `workspaceRegistry.archivedSessionIds` | 事件监听与 `ctx.get`；未组合时监听不触发 |

以上包全部进入 `HOST_SERVICE_PACKAGES`/`OPTIONAL_CORE_PACKAGES`（`packages/host/src/compat/dsh-version.ts`），`pnpm compat:check` 会核对已安装版本一致性；它们在运行时不通过插件私有副本 testify。

### 新增运行时库依赖

`@deepseek-ai/schemastery ~3.19.0`（与 rc.5 宿主同一版本线）作为 `dsh-fusion-mode` 的 dependency，用于在 `packages/bundle/lib/service.js` 中声明 `static Config`。它是 schema 声明库，不是 DSH 服务定义包，因此不参与 service identity 去重；已由 `pack:check` 的 external type dependency 检查覆盖。

### 原生行为依据（精确 rc.5 代码位置）

- `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`：`plugins.bundle.config`、`plugins.item`、`plugins.row.config` 槽位与 `PluginConfigViewProps`。
- `dsh-client-ui-settings/src/client/config-form.ts` + `dsh-settings/src/index.ts`：`ConfigForms` / `SettingsForms.describe|update|mutate` 与 revision fence。
- `vendor/loader/src/config/entry.ts`：仅 volatile 字段变化不重挂 fiber。
- `dsh-client-connection/src/client/index.ts`：`ConnectionHandle.state|generation`、`connection/reset` 的发布顺序。
- `dsh-api-session-controller/src/client/sessions/manager.ts`：`handleConnected` 清空投影 store、`refreshProjections` 语义。
- `dsh-workspace/src/index.ts`：`archiveSession` 的 activity/stop/archived 合同与 `archivedSessionIds`。
- `dsh-hmr/src/index.ts` + `dsh-plugin-manager/src/operations.ts`：web profile 下 `dsh plugin remove` 的 live recompose 路径。

证据见 [M7 验证报告](./m7-verification-report.md) 的 M7-IRF 章节与 [能力矩阵](./m7-native-client-capability-matrix.md) C-28～C-31。

## M7 Final Closeout 原生合同复核（2026-12-01，同一 pin `0.2.2-rc.5`，未改变 allowlist）

M7 Final Closeout 只复核既有接缝在精确 `0.2.2-rc.5` 上的合同边界：未新增 peer、未改变 allowlist、未新增运行时库依赖，`SUPPORTED_DSH_RELEASES` 仍是 `['0.2.2-rc.5']`。

| 原生合同 | 精确 rc.5 事实 | 对 Fusion 的影响 | 证据 |
| :--- | :--- | :--- | :--- |
| Connection / Binding / Projection 生命周期独立 | `ConnectionGeneration.id` 只随物理传输的建立/丢失推进；`SessionBinding` 是客户端本地引用计数对象，重新 retain 会得到新的 Session / SessionBinding 对象而 generation 不变；per-Session projection store 归 SessionManager 所有，跨 binding 存活，只有新 generation（`handleConnected()`）或 Session 被移除才清空。 | 同步凭证必须绑定 generation + binding 对象身份 + per-Session synchronization epoch，不能仅凭 generation。 | `evidence/fc04/report.md`（E1 27 项：19 既有 + 8 新增） |
| Workspace archive stop 不回滚 | `ArchiveSessionOptions.stopActivity`：归档记录先写入，随后并行分发 `workspace/session-stop`；不等待 running work 收敛，provider 失败只 `logger.warn`，归档不回滚。 | durable Pause 未持久化时必须运行时可靠撤回执行，不能以 stop 失败否决归档，也不能伪造 settled。 | `evidence/fc05/report-phase-a.md`、`evidence/fc05/report-phase-b.md` |
| Plugin unload 与 fiber dispose 顺序 | web profile 的 `dsh plugin remove` 由 `dsh-hmr` 监听 profile 清单后 live recompose；Cordis 4.1.0 的 fiber `_unload()` 按逆注册顺序执行 disposer（最后注册最先 dispose），Host 原生服务与 Agent 生命周期保持。 | held-approval 清理 effect 最后注册、最先 dispose，在数据库 effect 关闭前同步 settle 全部 held approvals。 | `evidence/fc05/report-phase-a.md` |
| 插件卸载保留 Agent 归属 | 插件 fiber 创建的 Agent 由该 fiber 归属；fiber 卸载时 Agent 被 dispose，不存在“UI 消失但 Sidekick 仍可执行”。 | 运行中卸载不得留下失去控制入口的可执行 Sidekick；证据必须区分 live unload 与需要重启的 Profile。 | `evidence/fc05/report-phase-a.md`；[能力矩阵](./m7-native-client-capability-matrix.md) C-31 |

上述源码位置与 M7-IRF 小节列出的包路径同源（`@deepseek-ai/dsh-client-connection`、`@deepseek-ai/dsh-api-session-controller`、`@deepseek-ai/dsh-workspace`、`@deepseek-ai/cordis` 与 `@deepseek-ai/dsh-hmr`）；证据目录被 `.gitignore` 忽略，提交后的逐项记录以 [M7 验证报告](./m7-verification-report.md) 的 Final Closeout 章节与 [能力矩阵](./m7-native-client-capability-matrix.md) 为准。
