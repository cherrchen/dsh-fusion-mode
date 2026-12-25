# M8 H07 非确定性失败专项调查

**调查对象**：CI Run `47066209781` attempt 1（`ubuntu-22.04`）中 `tests/unit/e2e-host-lifecycle.spec.ts > H07` 的 `expected 'RESIDUAL' to be 'VERIFIED_CLEAN'` 失败。
**调查性质**：事实记录与根因调查，不改变任何产品合同。
**最终分类**：`Failure Classification = NON-DETERMINISTIC`；`Root Cause = NOT ESTABLISHED`；`Failure Path = ESTABLISHED（listener 枚举分支）`；`Regression = NOT CONFIRMED`；`VERIFIED_CLEAN 合同 = 未修改`；`H07 = 保留`。
**结论级别建议**：FC-08 = `PASS WITH LIMITATIONS`（有界实验未复现；失败路径已推定；诊断能力已补齐；根因与剩余风险如实保留）。最终判定由 FC-09 汇总。

## 1. 事实基线

### 1.1 失败事实（来自 CI 工件，已独立核对）

| 项 | 值 |
| --- | --- |
| CI Run | `47066209781`（push，head `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`） |
| Attempt | 1（Attempt 2 全绿；attempt 1 的另外两个 OS job 也通过） |
| 失败 Job | `verify (0.2.2-rc.5, ubuntu-22.04)` |
| 失败测试 | `tests/unit/e2e-host-lifecycle.spec.ts > run-owned Host lifecycle > H07 a ready URL arriving after the timeout is a timeout, never a ready` |
| 断言位置 | 第 275 行 `expect(failure.report.outcome).toBe('VERIFIED_CLEAN')` |
| 断言消息 | `AssertionError: expected 'RESIDUAL' to be 'VERIFIED_CLEAN'`（无附带报告字段） |
| 该测试耗时 | 411ms（通过的 CI 运行中为 382ms / 405ms / 430ms，本地为 388～391ms） |
| 失败文件耗时 | 3076ms（11 个测试，1 个失败） |
| 失败 attempt 的 suite | 79 files / 1 failed + 78 passed；640 tests / 1 failed + 638 passed + 1 skipped；50.58s |
| 通过 attempt 的 suite | 79 files passed；639 passed + 1 skipped；58.11s |

失败 attempt 的 vitest 日志：`.work/ci-logs/15699447775/vitest.log`；通过 attempt / 其他 OS 的日志：`.work/ci-logs/15699629912/vitest.log`（ubuntu-22.04 attempt 2）、`.work/ci-logs/15698369740/vitest.log`（macos-latest）、`.work/ci-logs/15700090084/vitest.log`（ubuntu-latest）。四个工件均只包含 `vitest.log`，不含子进程输出或 release report。

### 1.2 出现频率（只统计 H07 存在后的 CI 历史）

H07 由 `99d0d9f`（2026-12-01 23:01 +0800）引入。用 `gh api repos/cherrchen/dsh-fusion-preset/actions/runs` 与各 run 的 `attempts/<n>/jobs` 逐个核对（`.agent`/维护者可用同法复核）：

| 项 | 值 |
| --- | ---: |
| 含 H07 的 CI run | 7（`46674840511`、`46681500074`、`46912458595`、`47045113620`、`47048990652`、`47065833284`、`47066209781`） |
| Attempt 总数 | 10 |
| 执行过 H07 的 verify job | 28（ubuntu-22.04 = 10、ubuntu-latest = 10、macos-latest = 8） |
| 观察到的 H07 失败 | 1（`47066209781` attempt 1，ubuntu-22.04） |
| 点估计 | 1/28 ≈ 3.6%（ubuntu-22.04 为 1/10）；样本过小，不能据此断言稳定失效率 |

## 2. 源码路径与失败分支判定

H07 走 `host-runner-child.mjs`：`freeTcpPort()` → `context.startHost({ readyTimeoutMs: 300 })` → fake Host 以 `ready-late` 模式先 listen、900ms 后才打印 URL → `waitForReady` 在 300ms 超时 → `HostStartError.details.report = #releaseHost(host)` → runner 以 `HOST-RUNNER-FAILURE` 标记回传 report。

`scripts/e2e/browser.mjs > RunContext.#releaseHost` 只有以下路径能产生 `RESIDUAL`：

| 分支 | 产生条件 | 最短耗时（按源码） | 与 411ms 观测是否相容 |
| --- | --- | --- | --- |
| `processExited=false` | TERM 后 2s 未退出 → KILL 后再等 2s | ≥ 2000ms | 不相容 |
| `portReleased=false`（TCP 探测） | `waitForPortReleased` 轮询到 deadline | `min(5000, max(1000, stopTimeoutMs ?? 5000))` = 5000ms | 不相容 |
| listener 枚举不可用 | `lsof` 不可用 | 立即 | 产生的 outcome 是 `UNVERIFIABLE`，不是 `RESIDUAL` |
| **listener pid(s) > 0** | `listeningPids(port)` 返回 ≥1 个 pid | 立即；置 `portReleased=false` 且 errors 含 `still has listener pid(s) <pids>` | **相容** |
| 未注册 cleanup path | 请求路径不在注册集合内 | 立即 | 本例 cleanupPaths 与注册数组元素相同，按构造不成立 |
| 临时路径删除失败 | `rmSync` 抛错 | 立即 | 该目录在本场景无并发写入方，且实测 225 次重复均成功删除；缺乏支持证据 |

本地实测：`HOST-RUNNER-WAIT` → `HOST-RUNNER-FAILURE` 的 release 阶段为 315～370ms（其中 300ms 是就绪超时本身），即真正的 release 工作约 15～70ms；CI 失败测试总耗时 411ms 也与"正常 release 时长 + 立即失败"一致。

**由此推定**：失败报告来自 listener 枚举分支，即 `#releaseHost` 在 TCP 探测判定端口已释放之后，`lsof` 仍在记录的端口上枚举到至少一个 TCP LISTEN socket。**其余分支均被耗时或构造事实排除。**

为什么无法从 CI 工件直接确认是哪个 pid：H07 当时只断言 `failure.report.outcome`，没有把 report 写进断言消息；runner 的 stdout 被测试捕获后不打印，CI 工件只保留 vitest 日志。**该证据缺口已由本次变更补齐**（见 §4.1）。

## 3. 有界重复实验（真实结果，未做任何结果筛选）

所有实验只运行 H07 场景本身或本文件，不跑整套 suite；失败即记录完整 report 与端口诊断，绝不重试掩盖。

| # | 实验 | 规模 | 实际结果 |
| --- | --- | --- | ---: |
| E1 | `.work/h07/repeat-h07.mjs`：按 H07 原样 spawn `host-runner-child.mjs`（串行） | 60 次 | 60/60 `VERIFIED_CLEAN`；releaseMs 315～370 |
| E2 | `tests/fixtures/e2e-chrome/h07-repetition.mjs --iterations=40 --concurrency=4` | 40 次 / 并发 4 | 40/40 `VERIFIED_CLEAN`；releaseMs 323～339 |
| E3 | 同上 `--iterations=100 --concurrency=4` | 100 次 / 并发 4 | 100/100 `VERIFIED_CLEAN`；releaseMs 331～629（另有 4 次 1612～1836ms 的调度延迟，仍为 clean） |
| E4 | 同上 `--iterations=25 --concurrency=2 --negative-oracle` | 25 次 + 负向 oracle | 25/25 `VERIFIED_CLEAN`；负向 oracle = `PASS`（见下） |
| E5 | `.work/h07/window-probe.mjs`：包一层 process inspector 计时 `listeningPids`，并做端口取证 | 15 次场景 | 全部 `VERIFIED_CLEAN`；listener 枚举跨度 16.07～25.27ms（均值 18.50ms）；每次 pids 均为 `[]`；release 后 `127.0.0.1:P` 均拒绝连接 |
| E6 | lsof 状态过滤对照：构造"已关闭 listener + 客户端 TIME_WAIT（远端端口 = P）" | 1 次 | `lsof -nP -a -iTCP:P -sTCP:LISTEN -Fp` 退出码 1、无输出 → 状态过滤正常，TIME_WAIT 客户端 socket 不会伪造 LISTEN |
| E7 | 观测口径对照：`[::1]:P` 上放一个真实 IPv6 listener，同时 `127.0.0.1:P` 为空 | 1 次 | `isPortListening(P)` = `false`，但 `listeningPids(P)` = `[pid]` → **同一端口的两个观测口径并不等价** |
| E8 | 真实 listener 负向 oracle（E4 的 `--negative-oracle` 步骤，非 fake inspector） | 1 次 | `RESIDUAL` + listener pid + 路径保留；移除 listener 后重试 `VERIFIED_CLEAN`，见 §3.1 |

合计：**225 次 H07 场景重复 + 15 次插桩场景，非 clean = 0**。实验环境为 `darwin-arm64`、Node v24.18.0；本机无法执行 Linux/ubuntu-22.04（实测 Docker daemon 不可用），因此**未能**在 CI 的同一平台复现。CI 侧的触发条件无法本地重放（本轮不得 push）。

### 3.1 负向 oracle：人工制造端口占用仍必须是 RESIDUAL

`h07-repetition.mjs --negative-oracle` 用真实 inspector（非 fake inspector）构造并断言：

1. 正常启动并 ready 的 fake Host（占用 `127.0.0.1:P`）；
2. 在 `[::1]:P` 上绑定一个真实的外部 listener（同一端口号、不同地址族）；
3. `stopHost` 结果：`outcome = RESIDUAL`、`ok = false`、`portReleased = false`、`errors = ["the fake-host Host port <P> still has listener pid(s) <pid>"]`、`removedPaths = []`（临时路径保留）；
4. 关闭外部 listener 后对同一 Host 重试：`outcome = VERIFIED_CLEAN`、`ok = true`、仅删除注册的临时路径。

结论：`VERIFIED_CLEAN` 没有被弱化；真实端口占用仍然得到 `RESIDUAL`；E7 同时说明该分支的两种观测（IPv4 环回 TCP 探测 vs 任意地址/地址族的 lsof 枚举）**口径不同**——只要同一端口号在其它地址上有真实 listener，就会得到 `RESIDUAL`，即使被记录的端点已释放。

## 4. 根因判定

### 4.1 已确立的部分

1. **失败路径已确立**：只有 listener 枚举分支能在观测时长内给出 `RESIDUAL`（§2 的排除过程）。
2. **失败类是"端口释放证明的瞬时冲突"**：`#releaseHost` 先做 `127.0.0.1:P` 连接探测，再做 `lsof -iTCP:P -sTCP:LISTEN` 枚举；两者时间与口径都不重合。E7/E8 证明：只要枚举时该端口号上存在真实 LISTEN socket，就会 `RESIDUAL`。
3. **不是产品源码回归**：H07 不加载 `packages/` 生产代码；失败发生在测试资源治理 harness 的判定上；未修改任何产品合同。

### 4.2 未确立的部分与候选机制

| 候选机制 | 支持证据 | 反对/缺口 | 判定 |
| --- | --- | --- | --- |
| (a) 环境中的外部 listener 在"探测→枚举"窗口内占用同一端口号（可能在其它地址/地址族上） | E4/E7/E8 证明该机制可产生完全相同的 `RESIDUAL` 症状；CI runner 与整套 suite 并发运行，端口/进程活动远超本机实验 | 需要同一端口号巧合：本机 lsof 窗口仅 16～25ms，按 ephemeral 端口范围与随机分配估算，真正的随机同端口冲突概率极低；且本地 225 次重复 0 次再现；无法在 Linux 上复核 | 可能但**未证实** |
| (b) ubuntu-22.04 的 `lsof` 枚举异常（伪 LISTEN 条目） | 失败只出现在 ubuntu-22.04 job（10 次中 1 次） | 无直接证据；同一 job 上其它使用同一 release 路径的测试（H02 等）未失败；本地 macOS lsof 行为正确（E6） | 未证实 |
| (c) 本 run 自己的 fake Host 监听 socket 在进程退出后仍被枚举到 | 无 | 与 `terminateTrackedChild` 的 exit 等待、进程退出即关闭 fd 的顺序矛盾；225 次重复未出现 | 不支持 |
| (d) 时钟跳变使 `waitForPortReleased` 提前到 deadline | 无 | 需要 `Date.now()` 向前跳 ≥5s；无日志支持；其余计时断言正常 | 不支持 |

**根因 = NOT ESTABLISHED**。诚实结论：可以证明"哪一条代码分支失败了"，不能证明"是哪一个进程/哪一次观测导致的"，因为失败时的 report 没有被 CI 工件保留。把 (a) 直接写成"环境问题"属于未经证实的免责，因此不这样做；同样不把任何候选机制写成已修复。

## 5. 变更（不改变合同）

### 5.1 测试诊断能力（`tests/unit/e2e-host-lifecycle.spec.ts`，+13 行）

- 新增 `reportEvidence(report)`：把完整 release report（含 `errors`、`portReleased`、`processExited`、`removedPaths`、`diagnostics`）序列化为断言消息。
- 在 H02、H03、H07 的 outcome 断言与 H07 的临时目录断言上附加该消息。**断言本身不变**（仍严格要求 `VERIFIED_CLEAN`），只是下一次同类失败会直接携带可判定的 pid/端口证据。
- 不改 H10/H11，不删除 H07，不增加重试、不引入 sleep、不按进程名清理。

### 5.2 可复现的有界实验程序（`tests/fixtures/e2e-chrome/h07-repetition.mjs`，新增）

- 复现 H07 精确场景（ready-late + 300ms 超时 + 900ms 延迟 URL），逐次记录真实 report 与 release 耗时；
- 非 `VERIFIED_CLEAN` 时打印完整 report、保留失败现场目录，并以非零退出；
- `--negative-oracle` 提供真实 listener 的负向 oracle（§3.1）；
- 程序是 fixture 级诊断工具，不属于默认测试集合、不进入产品包、不改变 harness 判定。

### 5.3 未改动的部分

- `scripts/e2e/browser.mjs` 未改：本轮**没有证明 harness 判定逻辑缺陷**（判定分支被如实触发，E8 证明合同仍按预期拒绝真实占用）。按照 FC-08 规则，只有证明 harness 缺陷才允许修改该文件。
- 未修改 `CleanupOutcome` 语义、未修改 `packages/`、未修改 Schema/Wire/Handoff 合同。
- 若后续需要把 release 诊断扩展到"枚举到 pid 时记录该 pid 的进程身份/地址族"，那属于 harness 行为变更，需另行立项与评审（不在本次授权范围内）。

## 6. 剩余风险与观察方法

1. **同类误判可能再次发生**：任何依赖 `#releaseHost` 严格 `VERIFIED_CLEAN` 的 H0x 断言（H02/H03/H07/H08 等）都可能命中同一瞬时冲突；本次只补齐诊断，没有消除触发条件。
2. **发生时的判定方法**（顺序执行，不得先重试）：
   - 读取失败断言消息中的 `release report`；
   - 若 `errors` 含 `still has listener pid(s) <pid>`：记录 pid 与端口；
   - 用 `lsof -nP -a -iTCP:<port> -sTCP:LISTEN`、`lsof -p <pid>`、`ps -o pid,ppid,args -p <pid>`（若平台允许）判断该 pid 是否属于本 run；
   - pid 属于本 run → 真实 harness/进程归属缺陷，需要独立修复与回归；
   - pid 是外部进程且位于另一地址/地址族 → 属于"联合释放证明口径"的合同问题，交由维护者决定是否收窄枚举范围（不得以放宽 `VERIFIED_CLEAN` 或加 retry 的方式"修复"）。
3. **外部复现**：在 ubuntu-22.04 / ubuntu-latest 上运行
   `node tests/fixtures/e2e-chrome/h07-repetition.mjs --iterations=200 --concurrency=4 --negative-oracle`
   （约 2～5 分钟；程序自带正向重复与真实 listener 负向 oracle，非零退出码即真实失败）。若在 CI 同平台重复 ≥200 次仍 0 失败，只能说明该触发条件概率很低，仍不等于已消除。
4. **本次未运行、不得写成已验证的部分**：未在 Linux 上执行实验；未运行整套 suite；未运行 build/pack；未 push、未触发新 CI。

## 7. 验证记录（本地实际执行）

| 命令 | 实际结果 |
| --- | --- |
| `npx vitest run tests/unit/e2e-host-lifecycle.spec.ts` × 5（连续） | 5/5 次 `11 passed`；H07 分别为 388ms / 389ms / 390ms / 389ms / 391ms；文件耗时 3.18s / 3.27s / 3.10s / 3.89s / 3.14s |
| `node tests/fixtures/e2e-chrome/h07-repetition.mjs --iterations=100 --concurrency=4` | 100/100 clean，退出码 0 |
| `node tests/fixtures/e2e-chrome/h07-repetition.mjs --iterations=25 --concurrency=2 --negative-oracle` | 25/25 clean；负向 oracle PASS；退出码 0 |
| `npx oxlint tests/unit/e2e-host-lifecycle.spec.ts tests/fixtures/e2e-chrome/h07-repetition.mjs` | 0 warnings / 0 errors |

## 8. 分类与移交

| 项 | 判定 |
| --- | --- |
| Failure Classification | `NON-DETERMINISTIC`（同 commit attempt 2 通过；本轮 225 次重复 0 次再现） |
| Root Cause | `NOT ESTABLISHED`（候选机制见 §4.2，均未证实） |
| Failure Path | `ESTABLISHED`：`#releaseHost` listener 枚举分支（`RESIDUAL` + `portReleased=false` + listener pid 错误） |
| Regression | `NOT CONFIRMED`（不涉及产品源码；无合同变更） |
| VERIFIED_CLEAN 合同 | `UNCHANGED`（H10/H11 未改，真实占用仍为 `RESIDUAL`，见 §3.1） |
| H07 | `RETAINED`（未删除、未跳过、未放宽） |
| 剩余风险 | 已记录（§6）：同类瞬时冲突仍可能使 H0x 失败；诊断能力已补齐，可在下次发生时直接判定 pid/端口 |
| 移交 Lead | ① 在 FC-08 汇总与 FCE 中采用本文件判定；② `docs/reference/README.md` 的 reference 索引条目不在本次写作用域内，需 FC-07 文档负责人登记本文件；③ 如需在 CI 同平台做外部复现，使用 §6 第 3 条的命令 |

## 9. 证据索引

| 证据 | 路径（仓库相对） | 说明 |
| --- | --- | --- |
| 失败 attempt vitest 日志 | `.work/ci-logs/15699447775/vitest.log` | 含 H07 411ms 与行 275 断言 |
| 通过 attempt / 其他 OS 日志 | `.work/ci-logs/15699629912/vitest.log`、`.work/ci-logs/15698369740/vitest.log`、`.work/ci-logs/15700090084/vitest.log` | attempt 2 与其它 OS 均通过 |
| 60 次串行重复原始结果 | `.work/h07/repeat-results.json` | E1，含每次 releaseMs 与完整 report |
| 40 次并发重复原始结果 | `.work/h07/h07-repetition.json` | E2 |
| 100 次并发重复原始结果 | `.work/h07/h07-repetition-100.json` | E3 |
| 25 次重复 + 负向 oracle | `.work/h07/h07-repetition-oracle.json` | E4/E8 |
| 插桩测量脚本与输出 | `.work/h07/window-probe.mjs`（输出为运行日志，结论见本文件 E5～E7） | 仅本地 scratch |
| 可复现实验程序 | `tests/fixtures/e2e-chrome/h07-repetition.mjs` | 随仓库提交，可在 CI 同平台复跑 |
| 测试诊断变更 | `tests/unit/e2e-host-lifecycle.spec.ts` | `reportEvidence()` 与 4 处断言消息 |

`.work/` 为 gitignored 的本地研究材料；需要长期保留的证据以本文件与 `tests/fixtures/e2e-chrome/h07-repetition.mjs` 的原始输出为准。
