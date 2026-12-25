# M8-B3-R3 Final Architecture Decision Package

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **FINITE ARCHITECTURE DECISION / IMPLEMENTATION IN PROGRESS**；不是最终验收 |
| 日期 | 2026-12-07 |
| 决策权威 | [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-10～12 |
| 唯一计划 | [M8-B3 active plan §R3](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) |
| R2 证据 | [R2 final report](./m8-b3-r2-final-report.md)、[R2 decision package](./m8-b3-r2-native-architecture-decision-package.md) |

## 1. Entry preservation

- HEAD：`4f7f9477e063033cb6eb831df0997572d66b28c2`。
- R2 artifact：`941bd6ed80dbbca1c74dec23cddf6acd68125da54af8b465e2d3af4bf66c5ad5`，535,638 bytes / 121 members。
- R2 sealed run：`54d6131b-ed44-41a4-8c55-57f2beb5d6ba`。
- 进入 R3 前的 tracked diff 与 untracked source 均保存在 `.work/m8-b3/r3/`；tracked `git diff --binary` SHA-256 = `5d0783bb8bdc5aeac0f545cd43282c9ba95ff5680929808cb7875a14133fbe25`。
- 不 reset、discard、覆盖失败记录或重建第二套计划。

## 2. Exact upstream identity

维护者指定的 release commit `9bf478edde5b14e6a15d3802a8834bdca83f2d97` 是本机上游仓库中的 annotated tag object，peeled commit 为其自身；`dsh-v0.2.2-rc.5` lightweight tag 指向 `9c2670d3bce5275e0d1610272958121af87787bb`。本机安装包版本为 `0.2.2-rc.5`，既有 334 包 / 3,070 源文件逐字节核对记录对应 `9c2670d3…`。因此本轮结论绑定**实际安装的 rc.5 包**；不把 `9bf478ed…` 与 `9c2670d3…` 混为同一 commit。两个对象均真实存在，差异保留为身份事实，不用于扩大接口假设。

## 3. Native Stop finite gate

以下路径均相对本机实际安装包；只使用公开源码与文档，不使用反射、私有 Registry、Shadow Handler、Monkey Patch 或上游修改。

| Gate | 实际事实 | Verdict |
| :--- | :--- | :--- |
| Authenticated request | `client-connection/src/index.ts:148-158` 先 `admit()`，再进入 `connection/request` waterfall | PASS for authentication only |
| Pre-body boundary | 同文件 waterfall 位于 `bridge()` 请求体传输之前 | CONFIRMED limitation |
| `/api` ownership | `api-gateway/src/index.ts:247-253` 注册唯一 interceptor；`client-connection/src/rpc-host.ts:270-293` 对第二个 interceptor 抛错 | **FAIL for middleware composition** |
| Validated parameters | Gateway `src/index.ts:795-829` 依次检查 endpoint、Typert arguments、resource access | PASS inside Gateway only |
| Owner identity | Browser/API Peer 均为 owner；`typert-protocol/src/principal.ts` 对 owner 不提供额外 principal | **FAIL for distinct user/request identity** |
| RemoteInvocation | 类型公开，接收 Service 可读自己的 `ctx.invocation`；具体 `GatewayInvocation` 构造与实例不公开（`api-gateway/src/index.ts:1455-1520`） | **FAIL for third-party observation/wrapping** |
| Native Lead cancel | `api-session-controller/src/commands.ts:523-539` 只接收 `{sessionId}`，解析 live Agent 后 `agent.cancel({kind:'user'},{keepInbox:true})` | PASS for native cancel only |
| Native child cancel | `subagent/src/index.ts:495-516` 的 `interruptByUser` 只带 child Session id | PASS for native cancel only |
| Keyboard Stop | `ui-conversation/src/client/stop-shortcut.ts:35-64` 复用同一 cancel callback | 无独立更强边界 |
| Direct internal `agent.cancel` | 无公开 Remote endpoint；是进程内 API | 不是可信用户控制 carrier |

`connection/request` 的认证发生在参数验证与目标资源授权之前；此时目标 SessionId 尚未由 Gateway 解析。插件不能消费私有 body buffer，不能复制原生鉴权，也不能凭 authenticated Peer 对任意 Session 执行 Global Stop。`ctx.connection.rpc.intercept` 是 endpoint ownership，不是可组合 middleware；Gateway 已占用 `/api`。

```text
Native Stop Primary Feasibility = REJECTED / CAPABILITY LIMITED
Control Architecture            = FALLBACK_EXPLICIT_FUSION_STOP
Native Activity Sentinel        = NOT SHIPPED
```

R2 的 `signal.reason`、post-abort marker、Action Group 与 Renderer 失败证据不变；本轮没有重复这些实验。历史 `provider capture 3 → 6` 继续作为 primary 的非回归 Oracle。

## 4. Selected control contract

- 原生 Composer、Send、Steering、权限、模型与输入运行时保持不变。
- 常规 Pause/Resume 用户控件删除；内部控制命令与 durable 状态保留为兼容/归档/安全机制。
- 唯一 Fusion Global Stop 位于现有合法 `conversation.input.dock` Fusion Status 区域，使用 Host `legalActions`、同步凭证、离线/归档拒绝与明确 Tooltip。
- Native Cancel 保持单 Agent 当前执行取消语义，不冒充 Global Stop。
- `aborted` / `refusal` 的 native terminal fact不会被升级为 forced handoff；这不等于确认全域收敛。
- Stop 仍由唯一 Host authority 先提交 durable generation withdrawal，再执行 native cancellation。
- UserTask Continuation 与 Queue Hold 生产路径保留；真实 SIGKILL、竞态和最终 packed 证据仍须独立完成。

## 5. Statistics finite gate

既有真实实验已证明：rc.5 的 Activity/Usage 是独立 dock entries；按 id shadow 后返回 null 不能恢复被覆盖原生条目，全局 shadow 会污染普通 Session。没有新的合法公开装配候选，故不重复大规模 Composer 探查。

```text
Statistics Architecture = FALLBACK_C
```

- Lead：原生 ActivityPill / UsagePill / ContextMeter + 单一 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 胶囊。
- Dialog：Overview（默认）/ Lead / Sidekick 三个互斥页面；Overview 只显示角色轮、步、实际模型与 Token。
- Sidekick：所选单 Native Session 的 P3 Footer，不聚合其他 Session 上下文。
- 既有聚合、去重、完整性、加权 TTFT/TPS、cache write unknown 与 actual model 数据层不重建。

## 6. Native layout

R2 的 Files/Fusion 对照为同类 root width：Initial 648、drag 568、switch 568、reload 648、restored 728、Host restart 648。接受原生 transient 行为，不建立 Fusion-specific width persistence。A2、Files/Preview 共存、历史与资源隔离继续验收；Native Subagent 第三组仅为有限复验，不把上游 catalog/aside 阻塞升级为 Fusion 缺陷。

## 7. Remaining hard gates

本决策包不宣称以下项目已通过：Queue claim/release/Stop 全竞态、真实独立进程 SIGKILL、11 项 Historical Object 合法归因、统一最终 packed candidate、最终视觉矩阵、Formal Coverage 与维护者签收。任何真实安全阻塞均按最小决策包保留，不用已批准的视觉 fallback 豁免。

## 8. Current-status addendum（2026-12-07）

本节只追加当前证据状态，不改变 §1～7 的架构裁决，也不构成最终验收。完整证据与路径见 [R3 final evidence report](./m8-b3-r3-final-report.md)。

- **Fallback control / statistics / resize：** FALLBACK_EXPLICIT_FUSION_STOP 与 FALLBACK_C 已有实现；合法 dock Stop、Host command identity、durable-before-cancel 路径、aborted/refusal 不升级为 forced handoff、原生统计保留与单一 Fusion 胶囊、三个互斥 stats 页面均有源码依据。最终 artifact 上的 Stop browser lane 与 Files/Fusion resize parity 已通过；统计非干扰全矩阵仍未完成。Native Activity Sentinel 保持 NOT SHIPPED。
- **Resize：** 最终同 artifact `.work/m8-b3/r3/final-resize/resize-summary.json`：Files 与 Fusion 均为 Initial 648、drag 568、switch 568、reload 648、restored 728、Host restart 648；同 pane/occurrence、同 resource、零新增请求、cleanup VERIFIED_CLEAN。Native Subagent lane A 仍 `timed out waiting for native catalog row`，如实记录 NOT PASS，不升级为 Fusion 缺陷。
- **Packed artifact：** 当前 `.work/m8-b3/r3/final-candidate/dsh-fusion-preset-0.0.0.tgz` 的 SHA-256 为 `f1675d7c15fd3435a9903ec0fa57bb4a3acaa4a4a0cb968a4f0013871677c8e5`，**534,275 bytes / 120 members**。exact-artifact stats run `lifecycle-23542` 为 **50/50**；trusted Stop browser run `2026-12-07T06-17-11-834Z` 为 **PASS**（唯一 trusted Stop click、durable stopped、accepted command、epoch 1→2、settled、provider 2→2、light/dark/zh-CN/en-US/narrow 截图），browser cleanup = VERIFIED_CLEAN。Queue browser lane 仍 NOT RUN。
- **Crash evidence：** `evidence/m8-b3/task-crash-recovery/2026-12-07T06-00-59-665Z/run.json` 记录真实独立进程 **SIGKILL 8/8 PASS**、`failures: []`，并保留 kill/recovery/SQLite 证据。该 harness 只覆盖 coordinator/store 持久化边界，不覆盖实际 request 执行中崩溃或 service-level queue/cancellation integration。
- **Handoff / TeamBoard：** 最终同 artifact `.work/m8-b3/r3/final-handoff/` 主链 **55/55 PASS**（durable 八次 handoff、五类浏览器卡片、refresh provider 13→13）；`.work/m8-b3/r3/final-forced/` **9/9 PASS**；`.work/m8-b3/revalidation/evidence/2026-12-07T06-24-25-656Z/` TeamBoard **114/114 PASS**（native / packed / remove / reinstall，Files 共存，cleanup VERIFIED_CLEAN）。interrupt 独立 lane 与完整 negative 矩阵仍未完成。
- **Approval / Plan / Recovery：** 最终同候选 Approval lane `lifecycle-91358` **82/82 PASS**；Global Plan lane `lifecycle-92801` **51/51 PASS**。Recovery `.work/m8-b3/r3/final-recovery/` 的运行时断言全部 PASS，但临时包装器最终 summary 缺 `members` 字段导致 exit 1，故只记录 **PARTIAL**，不宣称 browser lane PASS。
- **Queue / Q06 / Q10：** rc.5 无 atomic claim veto。较早 non-admitted occurrence 仍在 inbox head 时，后续显式输入虽可 admitted，但不会执行；当前实现保持 hold 和 `blockingOccurrenceId`，不跳过 FIFO。新增真实 restart 测试另确认 Native ready-Agent disposal 以 `keepInbox:false` 清空 held inbox。**Q06 与 Q10 均是真实安全 blocker，不得标记 PASS。**
- **Historical：** 11 项全部为 Type D engineering provider-anchor defects，**0 legal remap**；`coverage:check` 历史结果为 `regressions=0 / unverified=11 / anomalies=0`、`DIAGNOSTIC-ONLY`。必须由维护者选择一次性历史例外或新 formal Accepted Baseline，不能静默改 key。
- **当前判定：BLOCKED / PARTIAL。** 统一 packed 全矩阵、Formal Coverage、最终视觉与维护者签收未完成；Queue claim 安全、11 项 Historical 身份归因及 crash harness 的 Engineering coverage 仍需最小治理决定。真实 Chromium 视觉索引已生成于 `evidence/m8-b3/r3-review/index.html`，12 张图片均在本机浏览器加载成功。不宣称最终 PASS / READY，不授权归档或发布。
