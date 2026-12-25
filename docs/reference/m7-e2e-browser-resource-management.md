# M7 E2E 浏览器资源管理（FC-07）

> 文档状态：已实现并验证（M7 Final Closeout · FC-07）。
> 范围：`scripts/e2e/` 下全部真实浏览器 E2E 的 Chrome 生命周期与资源治理。
> 证据：`evidence/fc07/`（被 .gitignore 忽略的运行产物）；所有权矩阵：`evidence/fc07/ownership-matrix.json`；测量：`evidence/fc07/measurement.json`。

## 1. 目的

E2E 层级使用真实安装的 Google Chrome 驱动真实 Web 客户端。FC-07 之前，Chrome 由 Driver 自行启动：

- Driver 的成功分支大量使用 `process.exit(0)`，绕过 `finally`，导致 Chrome 主进程、GPU/Utility/Renderer Helper、DevTools 端口与本次临时 Profile 全部残留；一次模拟旧正常退出的基线实测残留 10 个进程、footprint 合计 187,572 KB、端口仍可访问、Profile 目录残留（`evidence/fc07/baseline/old-normal-exit-leak.json`）。
- Driver 失败路径只对 Chrome 主进程发 `SIGKILL`，Helper、端口与 Profile 仍未回收。
- 父 Runner 只强杀 Driver，没有 Chrome 兜底；Driver 被终止、超时或 Runner 自身被信号终止时同样残留。
- `m7-uninstall.mjs` 与 `archive-lifecycle.mjs` 各自维护一份 `reapChrome(profileDir)`，以路径子串匹配 `pgrep` 后直接 `SIGKILL`，没有进程组/端点/归属证明。
- DevTools 端口是写死的（9343/9345/9346/9347/9446/9546），并发或残留时会连到错误的浏览器。

FC-07 的目标：所有真实浏览器 E2E 共享一个可验证、零残留的 Managed Browser 生命周期，业务断言不变。

## 2. 术语

| 术语 | 含义 |
| --- | --- |
| Run ID | 每次浏览器启动的唯一标识，形如 `label-<时间36>-<pid>-<随机hex>`；同时是 Profile 目录名与归属 token。 |
| Managed Browser | `scripts/e2e/browser.mjs` 中的 `ManagedBrowser`：拥有 Chrome 进程组、DevTools 端点、临时 Profile 与所有权 Lease。 |
| Attached Browser | Driver 视角的父 Runner 浏览器（`AttachedBrowser`）：只持有 CDP 会话，不拥有进程。 |
| Lease | `<runDir>/*.lease.json` 所有权记录：Run ID、pid/pgid、端口、Profile、浏览器 WebSocket 路径、owner pid。 |
| 归属证明 | 唯一 Run ID 的一致性：Profile 内 owner marker、`DevToolsActivePort` 的端口与 WebSocket 路径、录制进程实例身份（创建时间，v3 起含强 `instanceId`）与原生命 argv 中精确的 `--user-data-dir=<profile>`。早期版本的"监听 pid 属于进程组 + 命令行子串"合同已由 §17 取代。 |
| Cleanup Report | 一次 `dispose()` 的正面证据：`mainExited`、`processGroupEmpty`、`endpointReleased`、`profileRemoved`、`leaseRemoved` 与 `ok`。 |

## 3. 所有权模型

- **父 Runner 持有浏览器**。Runner 创建 `RunContext`，由它启动/回收 Chrome；Driver 只接收已验证 endpoint 与 Lease 路径并 attach。这样 Driver 正常、非零、超时或被 `SIGKILL` 时，父进程都能回收。
- **Driver 仍可独立运行**（历史证据命令）：没有父 endpoint 环境变量时，`acquireBrowser` 以 standalone Run ID 自建 Managed Browser，并在 `withManagedBrowser` 的 awaited 包装中释放；其 Lease 同样可被定点回收。
- **子进程环境接口**（稳定）：

| 变量 | 方向 | 含义 |
| --- | --- | --- |
| `FUSION_E2E_BROWSER_ENDPOINT` | Runner → Driver | 已验证的 `http://127.0.0.1:<动态端口>`。 |
| `FUSION_E2E_BROWSER_LEASE` | Runner → Driver | 该浏览器的 Lease 文件路径（Driver 必须可读，否则拒绝）。 |
| `FUSION_E2E_BROWSER_RUN_ID` | Runner → Driver | 浏览器 Run ID，必须与 Lease 一致。 |
| `FUSION_E2E_ROOT_RUN_ID` / `FUSION_E2E_ROOT_RUN_DIR` | Runner → Driver | 父 Run 身份与注册目录。 |
| `FUSION_E2E_REGISTRY_ROOT` / `FUSION_E2E_CHROME_ROOT` | 任意 | Lease 注册表与 Profile 根目录（默认在 `os.tmpdir()` 下）。 |

Runner 使用 `context.envForBrowser(browser, extra)` 生成上述环境；Driver 通过 `withManagedBrowser` 自动选择 attach 或 standalone。

## 4. 启动

1. 唯一临时 Profile：`<chromeRoot>/<runId>`，内部写入 `.fusion-e2e-owner.json`（含 Run ID 与 owner pid）。若目标路径已被存活进程使用，启动失败而不是复用。
2. Chrome 以 `--remote-debugging-port=0` 启动（**动态端口**，禁止写死端口），`detached: true` 创建独立进程组（pgid = 主进程 pid）。
3. 等待 Profile 内 `DevToolsActivePort` 出现，解析端口与浏览器 WebSocket 路径。
4. **端点归属验证**（不以 `/json/list` 可达为准）：
   - `/json/version` 返回的 `webSocketDebuggerUrl` 路径必须等于 `DevToolsActivePort` 写入的路径；
   - `lsof` 显示该端口的监听 pid 属于本进程组（`lsof` 不可用时降级为 token 证明并记录 warning）；
   - 主 pid 的命令行必须携带本 Profile 的 `--user-data-dir`；
   - 失败即 `BrowserLaunchError`，并先对本次启动执行一次完整清理，再抛出带 bounded 诊断的错误。
5. 写入 Lease 后返回 `ManagedBrowser`；`connectPage()` 每次连接前重新验证归属。

## 5. 正常退出（正面证据链）

`dispose()` 是幂等的（重复调用返回同一 Promise/同一 Report），顺序固定：

1. 关闭所有 Driver/父进程持有的 CDP 会话（拒绝未完成请求、移除监听器）。
2. 通过浏览器级 CDP 发送 `Browser.close` 并等待主进程真实退出。**WebSocket 关闭不算 Browser 退出证据**，只有进程 `exit` 事件才算。
3. 联合验证进程释放：受控进程组为空（`pgrep -g` 仅为观察）**且**全部录制进程实例已退出——逃出组的已录制成员与普查级遗留后代也计入残留/不可验证（§17）。
4. 联合验证端口释放：端口监听枚举可用且为空，并且该端口不再服务本浏览器的 WebSocket 路径（`/json/version` 失败，或返回不同路径/不同监听者）。
5. 删除本次 Profile 与 Lease，重新检查不存在。
6. 产出 Cleanup Report；任一字段不满足 `ok=false`，调用方必须把它记为 FAIL，也必须检查 report（不允许"清理失败但 E2E 仍 PASS"）。

## 6. 异常退出与有界降级

- 优雅关闭（`Browser.close`）超时 → 对每个重新验证通过的录制实例逐个发送 `SIGTERM` → 等待超时 → 对仍验证通过的实例逐个发送 `SIGKILL` → 等待并验证。**自 CC-06 起不存在进程组信号**：历史版本曾对组发 `kill(-pgid)`（本节下方原描述已作废，现合同见 §17）。
- 发信号前校验：每个目标 pid 在信号系统调用前重新验证实例身份；身份无法复核的录制成员、未知组成员与普查级遗留后代一律不发信号，只报告。
- 所有等待都有上限（默认 graceful 5s / SIGTERM 3s / SIGKILL 3s / 验证 5s / 总预算 30s），可逐项覆盖；总超时会写入 report.errors 并使 `ok=false`。
- 清理错误不吞原始失败：`withManagedBrowser` 在 Driver 已抛错时把清理失败追加到原错误信息；只有"仅清理失败"才抛 `BrowserCleanupError`。
- Chrome stdout/stderr 以 16 KiB 有界尾部保留，仅用于失败诊断。

## 7. 父 Runner 责任

每个真实浏览器 Runner 在启动阶段创建 `RunContext` 并 `installSignalHandlers()`：

| 场景 | 行为 |
| --- | --- |
| Driver 正常退出 | 该 phase 的 finally 立即 `dispose()` 并检查 report。 |
| Driver 非零退出 | 同上；失败仍保留 Driver 的截图/诊断证据。 |
| Driver 超时 | `runChildProcess` 超时后 TERM→KILL 该 Driver，finally 回收 Browser，并抛超时错误。 |
| Driver 被强杀 | 父 Runner 不依赖 Driver 的 finally；phase finally / Runner shutdown 回收 Browser（测试 T09）。 |
| Runner SIGINT/SIGTERM | 信号处理器 `await context.shutdown()`：回收全部 Browser、终止仍在运行的 Host/Driver 子进程、清理 Lease 与 Profile，然后以 130/143 退出（测试 T13；真实 Chrome 场景见 measurement）。 |
| 部分启动失败 | 启动失败方在抛错前完成自身清理；RunContext 继续服务后续 phase（测试 T15）。 |
| 多阶段中途失败 | 每个 phase 独立 Browser；finally 逐个回收；Runner 末尾 shutdown 兜底。 |
| Runner 自身启动的 DSH Host | `startHost` 在 spawn 后立即把 Host 与其 cleanupPaths 一并注册到 RunContext；`stopHost`/shutdown 走联合释放证明：进程终止 + 端口拒绝连接 + 监听枚举为空后，shutdown 与显式登记的 cleanupPaths 子集才删除临时路径；普通中途 `stopHost` 只证明进程/端口释放并为重启取证保留 DSH Home。非 clean 保留注册与材料供重试，成功后经终态报告幂等（§17）。transport proxy 为进程内对象，按原有 `finally` 停止。 |

## 8. 父级 SIGKILL 的保证边界与定点回收

Runner 被 `SIGKILL`（或宿主机崩溃）时**无法捕获信号**，因此不能声称 `finally` 能处理 `SIGKILL`。FC-07 的边界与补偿是：

1. 每个浏览器在启动时写入 Lease（`<registryRoot>/run-<id>/*.lease.json`），记录归属证明所需全部事实。
2. 下一次运行或维护者可执行定点回收：

   ~~~
   node scripts/e2e/reap-browsers.mjs --root <registryRoot> --max-age-ms 0 --all
   ~~~

3. 回收器**先证明后终止**：Lease schema（接受 v1/v2/v3）、Profile owner marker、`DevToolsActivePort` 端口/WebSocket 路径、录制实例身份（创建时间；v3 后代还需强 `instanceId`）、原生命 argv 中精确的 `--user-data-dir`，以及 `mainProcess.pid`/`pgid` 与 `lease.pid` 的一致性全部成立，才对验证通过的录制实例逐个发 TERM→KILL——**不再对进程组发信号，命令行子串也不再是证明**；否则状态为 `unverified`/`residual`，只报告、不动进程。最终闭合是联合证明：进程审计 + 端口监听审计 + 原 WebSocket 路径，且录制主进程必须已退出（§17）。
4. 已知存活的 owner 进程默认跳过，避免误杀并发运行；`--all` 用于人工确认后的强制回收。
5. Driver 侧的"父 Runner 被 SIGKILL"同理：Driver 继续 attach 的浏览器由后续 Lease 回收；Driver 自身 standalone 启动的浏览器由下一轮/回收器处理。

## 9. 安全约束

- 禁止 `killall` / `pkill` / 进程名匹配 / PID 范围清理；只终止本次创建且归属证明成立的**已验证录制进程实例**（逐 PID；历史合同中的 `kill(-pgid)` 组信号已移除）。
- 无法证明归属（例如端口被外来监听者占用、组内出现未知成员、Lease 与实例身份/argv 不一致）时**只报告不终止**。
- PID 复用防护：每个录制实例在每次信号前重新验证创建时间；v3 后代与录制了强 id 的实例还必须匹配 `instanceId`，复核失败即拒绝信号。
- 本机用户自己的 Chrome 不受影响：不使用 Chrome 进程名/默认 Profile，也不做全量扫描；测量与清理都以唯一 Run ID 路径为 token（真实 Chrome 验收中验证：用户 Chrome 进程数与 pid 前后不变，且未收到任何信号）。

## 10. 有限复用与隔离

- 每个 E2E phase 冷启动一个全新 Browser + 全新 Profile；**不复用 Browser Context**，因此不存在 Cookie / LocalStorage / IndexedDB / Service Worker / CDP Session / 已关闭 Target / 不同 Host Token / 截图归属跨场景串扰的问题。
- 同一 E3 场景的多个 phase（M6 restart、M7 settings、M7 recovery 三阶段、uninstall/archive 多阶段）也各自独立 Profile，保持"冷启动验收"语义；不以换页代替冷启动。
- 同一场景内允许顺序复用同一个 Browser（父 Runner 在 phase 内可多次 `connectPage()`），但跨场景/跨 phase 不复用。

## 11. CDP 治理

`scripts/e2e/cdp.mjs` 的会话是自包含的：

- 连接有超时；`send` 每个请求有超时（默认 20s），超时拒绝并清理 pending。
- Socket `close`/`error` 会拒绝所有未完成请求（调用方未 await 的 Promise 内部已挂空 catch，避免 unhandled rejection）。
- 会话关闭时移除 message/close/error 监听器并清空事件监听表；晚到帧被忽略；无法解析的帧被丢弃而不是破坏会话。
- Driver 只通过 `browser.connectPage()` 取得会话；Browser dispose 时统一关闭。

## 12. 测量口径

本机外层 DSH 沙箱为 `workspace-write`：`ps`、`top`、`sandbox-exec` 被拒绝，`pgrep`、`lsof`、`footprint`、`curl`、`kill` 可用。测量单位与限制：

| 指标 | 口径 | 限制 |
| --- | --- | --- |
| Chrome 启动次数 | Lease 注册表中不同浏览器 Run ID 数 | 每个 Run ID 对应一次冷启动。 |
| 进程树峰值 | 所有 owned 进程组的 pid 数之和，每 500ms 采样取最大值 | 含 GPU/Utility/Renderer Helper。 |
| RSS/Footprint 峰值 | 对 owned pid 逐个执行 `footprint -p <pid>`，解析 Footprint（B/KB/MB/GB 自动换算）后求和，每采样取最大值 | `footprint` 是**进程 footprint 汇总**（dirty+clean+reclaimable 区域），不是精确物理 RSS；求和会重复计量共享内存。`ps/top` 被外层沙箱拒绝，这是本机唯一可用的近似口径。 |
| 退出后残留 | 命令行包含唯一 `chromeRoot` 的进程数、`chromeRoot` 下 Profile 目录数、Lease 注册项数、仍服务本浏览器 WebSocket 路径的端点端口数 | 仅统计本次 Run ID 归属资源。 |
| 基线对照 | `evidence/fc07/baseline/old-normal-exit-leak.json`（旧正常退出：10 进程 / 187,572 KB / 端口开放 / Profile 残留） | 旧代码已被替换，基线由 Lead 在替换前安全复现。 |

## 13. 测试与验收

### 13.1 确定性进程级测试（15 项，`tests/unit/e2e-browser-lifecycle.spec.ts`）

用自写最小 DevTools HTTP+WS 协议夹具 `tests/fixtures/e2e-chrome/fake-chrome.mjs` 做确定性夹具（不引入 Playwright/Puppeteer）：

| 编号 | 行为 | 对应要求 |
| --- | --- | --- |
| T01 | 正常启动/动态端口/归属验证/优雅退出，零残留 | 正常启动退出 |
| T02 | 重复 dispose 幂等，返回同一报告 | 重复 dispose |
| T03 | 启动失败（退出早于 DevTools）抛错且无残留 | 启动失败 |
| T04 | DevTools 超时明确报错并清理已启动进程 | DevTools timeout |
| T05 | CDP 异常（握手失败 / 端点伪造）拒绝且仍能清理 | CDP 异常 |
| T06 | Browser.close 失败 → SIGTERM 降级 | SIGTERM 降级 |
| T07 | SIGTERM 被忽略 → SIGKILL 降级 | SIGKILL 降级 |
| T08 | 无法证明清理完成时明确失败（BrowserCleanupError）；不杀未拥有的端点进程 | 清理超时明确报错 |
| T09 | Driver 被 SIGKILL 后父 Runner 回收其拥有的 Browser | Driver 非正常退出父级回收 |
| T10 | 清理失败不吞原始 Driver 失败 | 清理错误不吞原始失败 |
| T11 | 两个独立 Browser 端口/Profile 隔离，互不干扰 | 两个独立 Browser 隔离 |
| T12 | 伪造 Lease / 外来进程不误清理（只报告） | 不误清理其他进程 |
| T13 | 父 Runner 收 SIGTERM：回收全部 Browser + 受管子进程，退出 143 | 父级 SIGINT/SIGTERM |
| T14 | 父进程被 SIGKILL 后的定点回收（reap-browsers） | 父级 SIGKILL 边界 |
| T15 | 部分启动失败 + 多阶段中途失败仍全部清理 | 部分启动失败/多阶段 |

运行：`pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/unit/e2e-browser-lifecycle.spec.ts`。

### 13.2 真实 Chrome 验收与 3 轮测量

~~~sh
# 代表性场景连续 3 轮：完整 M1 E2E、Driver SIGKILL、Runner SIGTERM（真实 Chrome）
FC07_ROUNDS=3 node scripts/e2e/fc07-acceptance.mjs
~~~

一次性验收（真实 Chrome）：M6 restart/early-exit（41/41）、M7 simple（23/23）、M7 recovery（36/36，三阶段）、M7 uninstall（52/52）、M7 archive lifecycle（97/97 + 1 NOT APPLICABLE）、M3 driver class、故意失败、以及运行中的 Runner SIGTERM。结果、残留、端口、Profile 与硬门槛全部写入 `evidence/fc07/measurement.json`。

### 13.3 硬门槛

| 门槛 | 结果 |
| --- | --- |
| Owned Chrome residual after Driver cleanup | 0（PASS） |
| Owned Chrome residual after Runner exit | 0（PASS） |
| Owned CDP endpoints | 0（PASS） |
| Foreign processes terminated | 0（PASS；T08/T12 + 真实运行无外来进程） |
| normal / failure / interrupt / forced-exit cleanup | PASS |
| E2E business assertions | PRESERVED（既有断言未改动；见 §15 关于 M1/M3 旧 console 断言的说明） |

## 14. 证据索引

| 路径 | 内容 |
| --- | --- |
| `evidence/fc07/ownership-matrix.json` | 全部浏览器入口的 Owner/启动数/退出路径/父级兜底/修复状态。 |
| `evidence/fc07/baseline/old-normal-exit-leak.json` | 旧正常退出路径残留基线（10 进程 / 187,572 KB / 端口开放 / Profile 残留）。 |
| `evidence/fc07/measurement.json` | 3 轮测量、验收矩阵、硬门槛与测量口径。 |
| `evidence/fc07/measurement/round-*/` | 每轮每场景的 stdout/stderr 与 metrics.json。 |
| `evidence/fc07/runs/m6-restart` / `m3-web` / `m1-web` | 真实 Chrome E3 证据与 browser-run.json。 |
| `evidence/m7/e2e-web-simple` / `recovery-web` / `uninstall-lifecycle` / `archive-lifecycle` | M7 真实 Chrome E3 证据（含 browser-run.json 清理报告）。 |

## 15. 已知限制

- **父级 SIGKILL 不可捕获**：进程级即时清理无法做到；依靠 Lease + `reap-browsers.mjs` 定点回收（§8）。这是明确边界，不是承诺。
- 跨平台：真实 Chrome 验收仅在本机 macOS arm64 / Chrome 158 上执行；Windows/Linux/SSH/WSL 未验证（与 M8 边界一致）。
- M4/M5 的真实浏览器 lane 本轮未重跑：它们共用 drive-m3/browser.mjs 同一代码路径，已由 M3 真实运行与单元测试覆盖；重跑它们属于后续 E3 回归，不在 FC-07 验收证据内。
- Chrome 自身崩溃（非本治理路径）表现为主进程已退出、租约仍在：dispose 会命中 already-exited 分支并回收 Helper/Profile/端口；未专门构造真实 Chrome 崩溃场景。
- M1/M3 Runner 曾存在一条**既有**过期断言（期望 `[dsh-fusion-preset] client module loaded`，而产品自 eec9770 起输出 `[dsh-fusion-preset] workspace services ready`）。该断言与本工作包无关；2026-12-01 提交前有限核查证明其仅为过时日志文本后，按维护者授权最小修正 oracle 并执行真实回归（m1-web 33/33、m3-web 52/52）。M4/M5 runner 仍保留同一过时文本（历史 E3 不在本轮范围）。本工作包始终未修改业务断言。
- 浏览器 Context 复用未启用（§10），因此 §"有限复用"中关于 Cookie/LocalStorage/IndexedDB/Service Worker 的验证项**不适用**；若未来引入同 Browser 跨场景复用，必须补充上述验证。

## 16. 扩展接口（FC-05 及后续）

`scripts/e2e/browser.mjs` 对外稳定接口：

| 导出 | 用途 |
| --- | --- |
| `launchManagedBrowser(options)` | 启动一个 owned Managed Browser（动态端口 + 归属验证）。 |
| `withManagedBrowser(options, main)` | Driver 包装：attach 或 standalone，始终 awaited dispose，保留原始错误。 |
| `acquireBrowser(options)` | 仅获取（环境有父 endpoint 时 attach）。 |
| `createRunContext(options)` | Runner 级 Run：launchBrowser / envForBrowser / trackChild / shutdown / installSignalHandlers。 |
| `runChildProcess(context, options)` | 有界子进程（超时 TERM→KILL，自动向 Run 注册）。 |
| `describeCleanupFailure(report, label)` | 将 not-ok 报告转成 check 失败文案。 |
| `reapStaleBrowserRuns(options)` / `reapRunDir(dir, options)` | 定点回收（先证明后终止）。 |
| `proveLeaseOwnership(lease)` | 归属证明（供排查/扩展复用）。 |
| `summarizeCleanupReport(report)` / `assertCleanReport(report)` | 报告摘要与严格校验。 |

Cleanup Report 的稳定字段：`label`、`runId`、`pid`、`pgid`、`port`、`endpoint`、`profileDir`、`strategy`（`browser-close|sigterm|sigkill|already-exited|launch-failed|attached`）、`attempts`、`warnings`、`errors`、`mainExited`、`exitCode`、`exitSignal`、`processGroupEmpty`、`residualPids`、`endpointReleased`、`profileRemoved`、`leaseRemoved`、`timedOut`、`durationMs`、`diagnostics`、`ok`、`summary`。

## 17. CC-06：进程实例身份与联合闭合证明（F9/F10 修复）

本轮只收紧 `scripts/e2e/browser.mjs` 的测试治理面与新增 `scripts/e2e/darwin-process-argv.py`；Host、service 与业务断言均未改动。

- **严格边界**：进程实例身份 = 精确 argv + 创建时间（`startTime`）+ 父进程 + 强 `instanceId`。压平后的 `ps`/`pgrep`/`commandLine` 子串只作观察，永不作授权依据；`listMatching()` 不再参与任何归属证明。升级只发逐 PID 信号，不再存在进程组信号，避免观察与组杀之间成员变动；升级与审计期间不吸纳任何新进程进入可信集合。
- **精确 argv 读取 API**：macOS 经 `darwin-process-argv.py`（ctypes `sysctl(KERN_PROCARGS2)`，先查大小后读取，任何错误失败关闭返回 `null`）；Linux 读 `/proc/<pid>/cmdline`，要求 NUL 结尾且 UTF-8 严格解码，否则不可用。读取前后各取一次 `ps -o ppid=,lstart=`，创建时间或父进程变化即视为身份不稳定、argv 不可用；无压平 argv 兜底。
- **强实例身份来源**：Linux 为 `linux:<bootId>:<startTicks>`（`/proc/<pid>/stat` comm 之后字段 22 的 starttime + `/proc/sys/kernel/random/boot_id`，两者均有效才下发）；macOS 为 `darwin:<startSec>:<startUsec>`（helper 内 `proc_pidinfo(PROC_PIDTBSDINFO)` 在 KERN_PROCARGS2 前后各采一次，`(pid,ppid,sec,usec)` 不一致即整体失败）。Node 侧只在 helper/`stat` 观察到的 ppid 与 ps 样本一致时才采纳 native 身份。`lstart` 仍是 legacy 主记录的下限：v2 根实例可凭精确 profile argv + lstart 复核；但 lineage 后代必须有非空且跨双读一致的 `instanceId` 才能入账，复核时无强 id 一律拒绝（不做乐观降级）。
- **`--user-data-dir` 边界**：`profileArgument()` 按 argv 边界解析（`--` 终止、`--user-data-dir <v>` 与 `=v` 两种形式、重复或空值即不可知）。`profile+'0'`、`profile+'-other'`、`--label=--user-data-dir=…` 与 `argv=null` 均不能冒充归属。
- **租约 schema v3**：v3 记录携带 `origin`/`proof`/`instanceId`（`lineage` 仅由 `snapshotVerified()` 在已验证父级存活时显式捕获：读子进程身份→校验 `startTime`/`parentPid`/argv/强 id→复核父级→复读子进程不变才入账）；v1/v2 租约仍被接受，但其后代记录仅为普查用途，永不接收信号；录制 token 一律取 canonical profileDir。录制主记录还要求 `mainProcess.pid` 与 `pgid` 均等于 `lease.pid`（detached 启动合同），不一致即证明失败。
- **录制但仅普查的成员**：逃出录制组后仍存活的 legacy 后代此前会从闭合结论中消失；现在凡是已录制却只能分类为 unknown 的成员一律并入 unverified 集合，闭合只有在录制主进程已退出（`mainStatus === EXITED`）且所有集合为空时才成立。
- **临时根包含**：`isInsideTemporaryRoot` 先做 lexical `relative` 包含，路径存在时还要求 lstat 为非符号链接目录且 realpath 仍落在 realpath 化临时根内（符号链接父级不可把删除引向外侧）；`cleanReapedArtifacts` 在删除前一刻重新校验包含与 owner marker，marker 变动即报错保留。
- **Host 端点**：`RunContext` 以精确 ChildProcess 为键登记 `{host, cleanupPaths}`；`stopHost`/shutdown 对 Host 走联合释放——进程退出 + 端口拒连 + `lsof` 监听枚举为空后才删除已注册路径（枚举不可用 ⇒ UNVERIFIABLE，残留监听 ⇒ RESIDUAL），非 clean 保留登记与全部材料供调用方重试，成功后经 WeakMap 终态报告幂等；请求的删除路径必须是已注册子集。**普通 `stopHost` 是中途重启/取证操作，不是删除授权**：其 VERIFIED_CLEAN 只证明进程与端口释放，不声明也不统计 DSH Home 的存废；不带 `cleanupPaths` 的停止删除空集，DSH Home（SQLite、Session 日志、marker 证据）为重启与取证保留。只有显式传入的已注册子集在联合证明成立后被终态删除；启动失败的 error-catch 回收与 run 末尾 shutdown 的 `#releaseHost` 仍以登记的完整 cleanupPaths 做终态清理。任一子项结局非 clean 时 runDir 保留。`waitForReady` 的超时计时器在首次同步扫描前武装，立即 ready 也会清掉它。
- **联合闭合证明**：`waitForClosure()` 独立采样 `ownership.audit()`、`auditListener(port)` 与 loopback `/json/version`（URL 由记录的端口构造，不信任租约 endpoint）。已验证残留、匹配的 CDP 路径或未释放监听 ⇒ RESIDUAL；枚举不可用或任何身份无法复核 ⇒ UNVERIFIABLE；全空才算 VERIFIED_CLEAN。只有 VERIFIED_CLEAN 才删除 Profile 与租约；Profile 删除失败保留租约并记 CLEANUP_ERROR；证明失败一律保留全部材料。
- **非原子性残余**：PID 身份复核与信号发送之间不是原子操作——复核通过到信号到达之间进程仍可能被替换。缓解手段是每次 TERM/KILL 前都重新复核实例身份，但该窗口只能缩小不能消除；被替换的实例可能已收到信号，这是已知残余而非缺陷。
- **证据性质**：S01–S32、T01–T15、H01–H10（57/57 通过，见 `evidence/cmrr-cc/resource-fixtures-final.log`）覆盖的是合成 fixture、FakeChrome 与自 spawn 的 fake Host；真实 Chrome、真实 DSH Host/proxy 集成与脱离进程组的 detached lineage 在本轮未实际运行，保持未验证。
