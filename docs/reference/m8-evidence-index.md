# M8-A 证据索引（统一导航）

> **文档职责**：本文件是 M8-A 的**统一证据导航与身份对账**。它索引初始审计、Foundation Closure 与最终独立验证的证据路径，并区分当前身份与历史测量；综合交付入口见 [m8-a-final-report.md](./m8-a-final-report.md)。其他报告只保留各自范围的摘要并链接回本文件，不另立第三套证据总账。

本文件索引 M8-A 的全部原始证据。原始证据存放在 gitignored `evidence/m8-a/`、`evidence/m8-a-foundation-closure/` 或仓库外的维护者控制归档，**不提交到仓库**；本文件记录路径、结论与可复核方式。

## 1. 源码与候选身份

| 项 | 值 |
| --- | --- |
| Base SHA | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` |
| M7 接受提交 | `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f` |
| Branch | `main` |
| DSH | 精确 `0.2.2-rc.5`（安装树实测） |
| Node / pnpm / vitest | v24.18.0 / 11.25.0 / 4.1.12 |
| Coverage 源码指纹 | `8ccb8ede22b5ac3365379d072c589391786d8e3f7bcd55305f887b96b2d5fb66` |
| 环境 | macOS Darwin arm64 |

## 2. 覆盖率证据

| 证据 | 路径 | 结论 |
| --- | --- | --- |
| 全量覆盖率运行日志 | `evidence/m8-a/coverage/vitest-coverage.log` | 78 files / 601 passed / 2 env-blocked / 1 skipped |
| 覆盖率运行时间/内存 | `evidence/m8-a/coverage/vitest-coverage.time.txt` | 30.39 s real / 600.7 MB peak RSS |
| 普通运行日志 | `evidence/m8-a/coverage/vitest-plain.log` | 同结果 |
| 普通运行时间/内存 | `evidence/m8-a/coverage/vitest-plain.time.txt` | 28.67 s real / 246.8 MB peak RSS |
| 分母完整性正对照 | `evidence/m8-a/coverage/control/positive.log` | 未加载文件 0% |
| 分母完整性负对照 | `evidence/m8-a/coverage/control/negative.log` | 加载后 75%/50%/100%/66.66% |
| 分母完整性配对对照 | `evidence/m8-a/coverage/control/positive-2.log` | 回到 0%（不累积） |
| 对照实验说明 | `evidence/m8-a/coverage/control/CONTROL.md` | 三步结论 |

机器可读基线：`scripts/coverage/baseline.json`（M8-A 历史初始测量，**不是**接受基线；当前候选为 `scripts/coverage/baseline.candidate.json`，见 §9）；范围清单：`scripts/coverage/scope.manifest.json`；分域汇总：`coverage/domain-summary.json`（gitignored）。

> ⚠ 证据身份治理（2026-12-03）：本表的历史结论把 `vitest-coverage.log` 记为 78 文件 / 601 passed；实际该日志是 **79 文件 / 637 passed / 2 failed / 1 skipped**，78 文件 / 601 passed 属于更早的普通运行 `vitest-plain.log`。历史数字保留不删除，完整对账见 §8.3。

## 3. 性能证据

| 证据 | 路径 | 结论 |
| --- | --- | --- |
| Evidence Index 原始数据 | `evidence/m8-a/bench/evidence-index.json` | 4 档 + 多会话对照 |
| Projection 原始数据 | `evidence/m8-a/bench/projection-snapshot.json` | 4 档 + 逐读取分解 |

可重复命令：`pnpm bench:m8`。

## 4. 原生 UI 能力证据

| 证据 | 路径 | 结论 |
| --- | --- | --- |
| 包清单 | `evidence/m8-a/native-ui/inventory.json` | 64 个 client-ui 包、公开导出、注册的 slot/factory |
| Slot 全量清单 | `evidence/m8-a/native-ui/slots.json` | **116 个 SlotMap 键** |
| Factory 清单 | `evidence/m8-a/native-ui/factories.json` | 13 个 SlotFactory |
| 模型选择深度笔记 | `evidence/m8-a/native-ui/model-selection.md` | `conversation.input.model.options` 语义、`dismiss` 行为、`ModelDirectory` 导出面 |
| 审批/Todo/Stats 深度笔记 | `evidence/m8-a/native-ui/approval-todo-stats.md` | 审批 Factory、TodoPanel 真实位置、统计 pill 机制 |
| 能力摘要 | `evidence/m8-a/native-ui/summary.md` | 19 条决策相关事实 |
| Chrome/CDP 能力 | `evidence/m8-a/native-ui/cdp-capability.log` | Chrome 158 启动、`/json/version`、WebSocket 命令往返成功；清理无残留 |
| Chromium CDP 覆盖率 PoC | `evidence/m8-a/native-ui/chromium-coverage-poc.mjs` / `.json` | `Profiler.*` 序列未完成（诚实记录） |
| Chrome 启动探针 | `evidence/m8-a/native-ui/chrome-probe.log` | 无 Chromium 打包路径，改用系统 Chrome |
| **原生参考截图（A-03）** | `evidence/m8-a/native-ui/native/`、`native-en/` | 24 张：Composer（含 dark/en）、权限选择器、模型三层菜单、原生审批、Ask User Question、TodoPanel、StatsPills、工具节点、窄视口 |
| **Fusion 对照截图（A-03）** | `evidence/m8-a/native-ui/fusion/` | 8 张：hero preset、composer 双模型入口、权限选择器（Fusion Probe）、原生模型菜单、Fusion 角色菜单、运行中 |
| **Fusion packed E3 截图（A-03 复用）** | `evidence/m8-a/native-ui/fusion-m7/` | 13 张：Fusion 选中、任务下发、Sidekick 面板、held approval、连接中断/重连、Sidekick+Files、审批决议、交付交接、刷新 |
| 截图索引 | `evidence/m8-a/native-ui/manifest.json` | 43 条，含 Artifact 身份 / DSH 版本 / 场景 / Theme / Locale / Viewport / 路径 / UI 要求 |
| 采集运行器 | `scripts/e2e/a03-visual-baseline.mjs`、`scripts/e2e/drive-a03.mjs` | 真实 Host + 真实 Chromium，隔离 DSH_HOME 与 Profile |

槽清单完整性交叉验证：独立提取的 116 键与 rc.5 随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` 键 / kind / scope 全部一致。

> ⚠ 证据身份治理（2026-12-03）：§4 三行（原生 24 + Fusion 8 + Fusion packed E3 13）按字面相加为 45，但这是**混合口径**（原生行只计编目、Fusion 行计目录文件含 2 张探索帧、packed E3 行计编目）；`manifest.json` 的编目权威是 **43 条**，磁盘原始 PNG 是 **51 张**（43 + 8 张探索帧）。历史数字保留不删除，完整对账见 §8.4。

## 5. 测试质量证据

| 证据 | 路径 |
| --- | --- |
| 测试清单 | `evidence/m8-a/test-quality/inventory.json`（78 文件 / 602 声明用例；审计快照，早于 `tests/engineering/coverage-tooling.spec.ts`，见 §8.3） |
| 弱断言清单 | `evidence/m8-a/test-quality/weak-assertions.md` |
| 缺失 Oracle | `evidence/m8-a/test-quality/missing-oracles.md` |
| Mutation 可行性 | `evidence/m8-a/test-quality/mutation-feasibility.md` |
| 摘要 | `evidence/m8-a/test-quality/summary.md` |

## 6. 平台与发布工程证据

| 证据 | 路径 |
| --- | --- |
| 平台矩阵 | `evidence/m8-a/platform-release/platform-matrix.md` |
| 数据生命周期 | `evidence/m8-a/platform-release/data-lifecycle.md` |
| 发布工程 | `evidence/m8-a/platform-release/release-engineering.md` |
| 供应链 | `evidence/m8-a/platform-release/supply-chain.md` |
| 机器可读审计 | `evidence/m8-a/platform-release/audit.json`（28 项发现） |

## 7. 证据缺口与未交付项（历史记录）

| 证据 | 状态 | 说明 |
| --- | --- | --- |
| 原生参考截图 NUI-01～10 | **初始审计：NUI-01～07 完整；08/09 部分；10 未捕获** → **FC-Final：08 与 10 已补采** | `evidence/m8-a/native-ui/native*`；补采见最终验证证据附件 §6 |
| Fusion 对照截图 | **已交付（含审批、Sidekick、Handoff、连接状态）** | `fusion/`、`fusion-m7/` |
| 视觉差异矩阵 | **已交付（D-01～D-11）** | [视觉基线](./m8-native-ui-visual-baseline.md) §4 |
| Fusion 暂停/Recovery、Sidekick 历史、插件设置页 | **初始审计：未捕获** → **FC-Final：已补采** | 最终验证证据附件 §6；Pause→Resume 另见 M8A-V10-F1 |
| SP-01 真实 Chromium 单入口证据 | **已交付接缝证据**，并已由 FC-06 隔离 PoC 75/75 补足 | `fusion-04`、`fusion-05`、`native/nui-03a`；[SP-01 报告](./m8-sp01-native-model-selector-poc.md) |
| Chromium 精确覆盖率序列 | **初始审计：未完成** → **FC-03：15/15 代表性实验通过** | `scripts/coverage/experiments/chromium-coverage.mjs` |
| Projection `EXPLAIN QUERY PLAN` | **M8-C 已取证（2026-12-08）** | 32 条真实生产 SQL、0 全表 SCAN；见 [m8-c-query-plan-audit.md](./m8-c-query-plan-audit.md) |
| Mutation Testing 运行结果 | **未运行** | 工具未安装，基线存在环境耦合失败；M8-E 决策项 |

只有仍标记为“未取证 / 未运行”的项构成后续义务。初始审计的 External Validation 缺口已由最终独立验证覆盖；复验合同保留在[外部验证 Prompt](./m8-external-validation-prompt.md)（状态 COMPLETED）。

## 8. 证据身份治理（2026-12-03）

本节是 FC-07 / M8A-R09 的带日期核对记录，也是 M8-A 证据集的身份台账。原则：能在 `evidence/m8-a/` 或仓库内工件重新计算并得到相同结果的标 **CONFIRMED**；只能解释机制、但不能绑定到同一次运行的标 **PARTIALLY VERIFIED**；无法重建来源的标 **UNCONFIRMED** 并保留。**历史数字不删除、不覆盖**。

### 8.1 维度定义与 M8-A 全局身份

十项维度：Evidence ID（稳定证据编号）、Candidate Identity（候选源码状态）、Production Source Identity（生产源码指纹）、Test Harness Identity（tests/ 与测试工具指纹）、Coverage Configuration Identity（覆盖配置指纹）、Artifact Identity（Tarball 摘要 / 大小 / 成员）、Measurement Environment（OS / Node / pnpm / vitest / DSH / Chrome / 沙箱）、Run Identity（运行身份：时间 / 命令 / 退出码 / run manifest）、Verification Status（门禁与判定）、Superseded By（被什么取代）。

M8-A 初始审计全局身份（数值保留自 M8-A 初始审计身份记录与 `evidence/m8-a/`，原始记录不删除）：

| 维度 | 值 | 状态 |
| --- | --- | --- |
| Candidate Identity | `main@4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` + M8-A 工作树（31 项：9 修改 + 22 新增），后提交为 `4d89682` / `4b3e252` / `d0f1852` / `d0ccc47` | CONFIRMED |
| Production Source Identity | `260d4ba8506aaf84a22fb4365f66524ac0e8519cc49f3d3b2427e36dff63e604`（`packages/*/src`，92 文件） | CONFIRMED WITH LIMITATION（历史记录；证据目录未保存计算输入） |
| Engineering Source Identity | `ca58e35f0db26fe554c05cf2e23fed7e73f38b6e16cd5a8298d0f4c4f984f072`（`scripts/`，42 文件） | CONFIRMED WITH LIMITATION（历史记录；后续 Engineering 扩为 54 文件） |
| Test Harness Identity | `3798fc5c9faffb4b31d0d47e931d1c34a70d8179730eb914f9256e9494461252`（`tests/`）；vitest 4.1.12 | PARTIALLY VERIFIED（指纹为历史记录；测试集合随采集阶段变化，见 §8.3） |
| Coverage Configuration Identity | `d00733ba5bb63b82693fbfd226378ef6ecb4d446e748fcecc47324f66ca65040`（历史记录）；`report-identity.json` 记录 v8 / 4.1.12 / `vite-ts-instrument` | UNCONFIRMED（无保留工件可复算该指纹） |
| Lockfile Identity | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` | CONFIRMED（与正式 run 相同） |
| Artifact Identity | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` / 476,306 B / 114 members（`evidence/m8-a/artifact/`）；不是 M7 接受 Artifact `a55eff9d…` / 476,671 B / 114 members | CONFIRMED（证据目录含 SHA-256 与大小） |
| Measurement Environment | macOS Darwin arm64；Node v24.18.0；pnpm 11.25.0；vitest 4.1.12；`@vitest/coverage-v8` 4.1.12；DSH 精确 `0.2.2-rc.5`；Chrome 158.0.8127.91；外层 DSH `workspace-write` 嵌套沙箱（`/bin/ps` 与 `sandbox-exec` 被拒） | CONFIRMED |
| Run Identity | 各证据集只有命令与本地时间，无 runId / run manifest / report digest；FC-01 的 `run-manifest.json` 尚未应用于 M8-A 证据 | NOT ESTABLISHED |
| Verification Status | A-03 = PASS WITH RECORDED GAPS；A-04 = Native Capability VERIFIED / Fusion Integration PoC VERIFIED（隔离 PoC，75/75）/ Configuration Authority NOT SINGLE AUTHORITY / Final Menu Architecture = 历史 PENDING（后由 MD-02 取代）；A-07 = PASS WITH RECORDED GAPS；M8-A Foundation Closure = 最终独立验证 PASS WITH LIMITATIONS；M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；正式 run 四门 PASS、正式候选已提交并被接受 | VERIFIED（最终验证）；历史测量保留 |
| Superseded By | Foundation Closure 正式 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 与 formal candidate baseline `792d120b…` 已产生（见 §9）；Accepted Baseline = `scripts/coverage/baseline.accepted.json`（MD-01）；M8-A 证据保持为历史测量 | SUPERSEDED FOR CURRENT RUN IDENTITY（§9）；历史测量保留 |

### 8.2 证据集清单

| Evidence ID | 证据集 | 路径 | Run Identity |
| --- | --- | --- | --- |
| E-M8A-RUN-01 | 普通测试运行 | `evidence/m8-a/coverage/vitest-plain.log`、`vitest-plain.time.txt` | 2026-12-03 14:50:55 启动；`npx vitest run`；27.68 s；exit 非 0（2 failed） |
| E-M8A-RUN-02 | 覆盖率运行 | `evidence/m8-a/coverage/vitest-coverage.log`；`scripts/coverage/baseline.json` 的 `measurementContext` | 2026-12-03 15:55:12 启动；`npx vitest run --coverage`；29.56 s；exit 非 0（2 failed）。注意：同目录 `vitest-coverage.time.txt` 的 mtime 为 15:14:10、早于该日志，且记录 30.81 s / 727,318,528 B max RSS，是另一次运行，不是本日志的计时 |
| E-M8A-RUN-03 | 分母完整性对照 | `evidence/m8-a/coverage/control/positive.log`、`negative.log`、`positive-2.log`、`CONTROL.md` | 三次单文件运行；无 runId |
| E-M8A-A03-01 | 原生 / Fusion 视觉采集 | `evidence/m8-a/native-ui/`（`manifest.json` + 4 个目录 + `web.log` / `capture.jsonl`） | 4 轮采集（native zh、native en、fusion、fusion-m7 packed E3）；无统一 runId |
| E-M8A-TQ-01 | 测试质量审计清单 | `evidence/m8-a/test-quality/inventory.json` | 2026-12-03 14:53 生成；审计快照 |
| E-M8A-BENCH-01 | Evidence Index 基准 | `evidence/m8-a/bench/evidence-index.json` | 无 runId；Node v24.18.0 / darwin-arm64 |
| E-M8A-BENCH-02 | Projection 基准 | `evidence/m8-a/bench/projection-snapshot.json` | 同上 |
| E-M8A-ART-01 | 正式 Artifact 身份 | `evidence/m8-a/artifact/artifact-sha256.txt`、`artifact-size.txt`、`artifact-members.txt` | 工作树 `pnpm pack`；无 runId |
| E-M8A-AUDIT-01 | 平台 / 发布 / 供应链审计 | `evidence/m8-a/platform-release/` | 静态源码审计；无运行身份 |

### 8.3 对账一：78 / 79 个测试文件与 601 / 637 项通过

原始日志原文（本地时间）：

| 日志 | 启动时间 | 原始 Test Files 行 | 原始 Tests 行 |
| --- | --- | --- | --- |
| `vitest-plain.log`（E-M8A-RUN-01） | 14:50:55 | `2 failed, 76 passed (78)` | `2 failed, 601 passed, 1 skipped (604)` |
| `vitest-coverage.log`（E-M8A-RUN-02） | 15:55:12 | `2 failed, 77 passed (79)` | `2 failed, 637 passed, 1 skipped (640)` |

**机制（已确认）**：两次运行相隔约 64 分钟；覆盖率日志包含 `tests/engineering/coverage-tooling.spec.ts`（日志内 `✓ tests/engineering/coverage-tooling.spec.ts (36 tests)`），普通运行不含该文件。差值为 **+1 文件 / +36 用例**，`601 + 36 = 637`、`78 + 1 = 79`；两份日志的 `tests/**/*.spec.ts` 唯一文件集合分别为 79 与 78 个，可独立重算。两份日志共享同一组 2 个失败（外层沙箱禁止读取进程创建时间）与 1 个跳过。

**结论**：

- **79 文件 / 637 passed 属于覆盖率运行（E-M8A-RUN-02），不是普通运行。**
- **78 文件 / 601 passed 属于更早的普通运行（E-M8A-RUN-01），发生在覆盖率工具自测文件创建之前。**
- 两者**不是同一测试集合**，不能写成"同左 / 一致"；可以共同成立的只有 2 项环境阻塞失败与 1 项跳过。覆盖率运行可以在最终树上同时承担测试执行门禁，但必须报告它自己的计数。
- 测试质量审计清单（E-M8A-TQ-01）为 78 文件 / 602 静态声明用例，与普通运行的 604 收集用例相差 2；该差异未在审计工件中对账 → **UNCONFIRMED**（不排除参数化 / 动态生成用例的统计口径差异）。
- `scripts/coverage/baseline.json` 的 `measurementContext` 记录 `testFiles=79 / passed=637`，与覆盖率运行一致，它记录的是覆盖率运行而不是普通运行。本文件 §2 的历史行把 78 / 601 归给覆盖率日志，属于跨运行错标；本节保留历史数字并给出更正。
- 两次运行的测试执行门禁均为 **FAIL**（2 failed）；"2 environment-blocked" 是对失败原因的解释，不是日志原文的状态。非嵌套宿主复验（期望 79 / 639）属于外部验证，本轮未执行。

### 8.4 对账二：43 / 45 / 51 张截图

| 口径 | 数值 | 来源与组成 |
| --- | --- | --- |
| 编目截图（权威） | **43** | `manifest.json`：`screenshotCount=43`、`entries=43`、`missing=[]`；由 `native` 16 + `native-en` 8 + `fusion` 6 + `fusion-m7` 13 组成 |
| 磁盘原始 PNG | **51** | `evidence/m8-a/native-ui/**/*.png`；43 + 8 张未编目探索帧 |
| 历史索引三行合计 | **45** | 本文件 §4 字面相加：原生 24（16 + 8 编目）+ Fusion 目录 8（6 编目 + 2 探索帧）+ Fusion packed E3 13（编目）= 45；这是**混合口径**的算术结果，不是一次采集的计数 |

8 张未编目探索帧清单（均不在 `manifest.json` 中）：`native/discovery-01-shell.png`、`native/nui-06-todo.png`、`native/walk-01-composer.png`、`native/walk-02-permission.png`、`native/walk-03-preset.png`、`native/walk-04-model-root.png`、`fusion/fwalk-01-hero-menu.png`、`fusion/fwalk-02-fusion-composer.png`。

**结论**：

- **43 = 编目数，51 = 磁盘文件数，差值 8 = 探索帧；不是去重或截图复用造成的缺失。**
- **没有任何工件以文字形式记录 45**；仓库内唯一能得到 45 的途径是上述历史三行的混合口径相加。因此 45 的来源 **UNCONFIRMED**。不得把探索帧计入 43，也不得为凑 45 编造采集批次。
- 43 条编目路径全部存在（`missing: []`，逐条存在性核对通过）；编目数、磁盘数与探索帧清单可从 `evidence/m8-a/native-ui/` 独立重算。

### 8.5 身份漂移：两个 Coverage Source Fingerprint

| 值 | 出现位置 | 状态 |
| --- | --- | --- |
| `8ccb8ede22b5ac3365379d072c589391786d8e3f7bcd55305f887b96b2d5fb66` | 本文件 §1；[覆盖率基线](./m8-coverage-baseline.md) §1 | **UNCONFIRMED / 历史值**：无法从保留证据复现，对应报告的身份工件未保存在 `evidence/` |
| `5f012b84747a11efb296fa6e259e9c95885f029b7bce5f4758d061648b431f78`（134 文件） | `coverage/report-identity.json`、`scripts/coverage/baseline.json`、[外部验证 Prompt](./m8-external-validation-prompt.md) | **CONFIRMED（机器可读工件）**；但该身份来自 16:23 的提交后重测（`baseline.json` / `report-identity.json` 的 mtime 为 16:23），并随提交 `d0ccc47` 记录；`evidence/m8-a/coverage/` 保存的运行日志（15:55）早于该重测，二者不能证明是同一次运行 |

**机制解释**：M8-A 采集期间源码仍在收敛（覆盖率工具与 A-03 采集脚本在提交 `d0ccc47` 前继续修改），因此同一份"源码"在不同时刻得到不同指纹；仓库没有 run manifest，无法把 `8ccb8ede` 绑定到任何一次已保存运行的计数。故不宣称两者差异已完全解释，只确认它们是不同源码状态的身份。

### 8.6 未决与无法确认项（保留不确定状态）

1. `8ccb8ede` 由哪次采集产生、对应哪份报告：UNCONFIRMED（无 run manifest，未保留该次 `report-identity.json`）。
2. 保存的 `vitest-coverage.log`（15:55）与提交后重测的 `scripts/coverage/baseline.json`（16:23）是否来自同一源码状态：UNCONFIRMED（无报告摘要绑定）。
3. 测试质量审计的 602 静态声明与普通运行 604 收集用例的 2 项差异：UNCONFIRMED。
4. 2 项失败是否在非嵌套环境全部转为通过：**已由最终独立验证关闭**——非嵌套宿主 83 文件 / 775 用例 / 774 passed / 1 skipped / 0 failed；历史“期望 79 / 639”随测试集合增长已不再是有效口径，保留为历史记录。
5. 45 张截图的来源：UNCONFIRMED（仅见混合口径算术，无工件出处）。
6. Coverage Configuration Identity `d00733ba…` 的生成输入未保留：UNCONFIRMED。
7. M8-A 证据集没有 runId / digest：Run Identity = NOT ESTABLISHED；不得把 M8-A 证据当作 sealed run 使用。（Foundation Closure 的新运行已有 sealed manifest，见 §9；该事实不改变 M8-A 历史证据的身份。）
8. 覆盖率运行成本：文档记录 30.39 s / 600.7 MB peak RSS，但保存的 `vitest-coverage.time.txt` 为 30.81 s real / 727,318,528 B max RSS，且其 mtime（15:14:10）早于覆盖率日志（15:55:41）；文档成本数字无法绑定到已保存的任一次运行 → **UNCONFIRMED**（历史值保留）。普通运行的 28.67 s / 246.8 MB 与 `vitest-plain.time.txt` 一致，可 CONFIRMED。

### 8.7 与 Foundation Closure 的关系（最终验证完成）

- **FC-01 / FC-02 / FC-03 / FC-04 / FC-05 已执行并验证**：Run Identity 由真实采集运行产生并 seal（消费者只消费已验证 manifest）；对象级防退化与 candidate / accepted 基线生命周期；merge 与真实 Node 子进程 / Chromium 多层采集；全仓库 Scope 审计（0 unclassified、Approved Ignore = 0）；Changed-code Coverage 四类对象独立判定。新运行的 sealed 身份见 §9；完整 Oracle、逐项计数与证据路径见 [Foundation Closure 报告](./m8-a-foundation-closure-report.md)，本文件不另立第二套定义。
- **FC-06 SP-01 隔离 PoC 已执行**：真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium + 隔离 `DSH_HOME`/Profile + 脚本化 Provider，**75/75** 检查通过、`VERIFIED_CLEAN`、零真实 Provider 请求、Fusion 参考 Artifact `9535513c…` 逐字节一致。四维度分开：Native Capability = VERIFIED；Fusion Integration PoC = **VERIFIED（隔离 PoC）**；Configuration Authority = **NOT SINGLE AUTHORITY（负面发现）**；Final Menu Architecture = **历史 PENDING，后由 MD-02 取代**。SP-01-B（整体替换二级面板）在 rc.5 无法合法实现。MD-02 将 M8-B1 调整为 **Composer Selective Native Fork**：目标 APPROVED，可行性 PENDING PREFLIGHT，实现 NOT STARTED。权威记录：[SP-01 隔离 PoC 报告](./m8-sp01-native-model-selector-poc.md)、[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)。
- **FC-08 H07 专项调查已执行**：分类 **NON-DETERMINISTIC**；失败路径 **ESTABLISHED**（`#releaseHost` listener 枚举分支）；根因 **NOT ESTABLISHED**（225 次有界重复 0 次再现；CI 工件只保留断言、无 report）；回归 **NOT CONFIRMED**；合同 **UNCHANGED**；H07 **RETAINED**。H02/H03/H07 失败消息现已携带完整 release report，可复现程序为 `tests/fixtures/e2e-chrome/h07-repetition.mjs`（`--iterations` / `--concurrency` / `--negative-oracle`）；不得宣称该 flake 已修复或归因于环境。权威记录：[H07 专项调查](./m8-h07-investigation.md)。
- **状态**：M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-03）；External Validation = PASS WITH LIMITATIONS；Implementation Review = ACCEPTED；Coverage Candidate = FORMAL CANDIDATE COMMITTED；Coverage Accepted Baseline = **ACCEPTED（MD-01）**；Composer Target Architecture = **SELECTIVE NATIVE FORK / APPROVED**（可行性 PENDING M8-B1 PREFLIGHT）；Visual Reference = **ACCEPTED AS FOUNDATION**，Final UI Acceptance = **DEFERRED TO M8-B**；M8A-V10-F1 = **OPEN / TRACKED**；Changed-code Gate = **UNCOVERED**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**；G8 = **NOT RUN**；Release Readiness = **NOT READY**；Project Version `v0.0.0`。
- **后续状态（2026-12-05，最新权威见 §20）**：M8-B1 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**；M8A-V10-F1 = **CLOSED**；M8-B1 Changed-code / Historical Regression = **PASS**；Native Control Placement = **DEFERRED / NOT CONFORMANT**（M8B1-D-F01，M8-B3 强制整改）；M8-B2～G 仍 **NOT AUTHORIZED**。
- 本节的核对方法：任何计数必须能从 `evidence/m8-a/` 或仓库内工件重算；重算不符即标记 UNCONFIRMED，不得四舍五入或选择性引用。见[Foundation Closure 计划](../plans/completed/2026-12-03-m8-a-foundation-closure.md) 与 [报告](./m8-a-foundation-closure-report.md)。

## 9. Foundation Closure 运行身份、正式基线与最终验证（2026-12-03）

本节记录 M8-A Foundation Closure 的最终正式 run、候选基线与外部验证结论；计数细节的权威是[覆盖率基线 §11](./m8-coverage-baseline.md)，完整验证报告见[最终独立验证报告](./m8-a-final-independent-validation-report.md)。

### 9.1 正式 sealed run 身份

| 项 | 值 |
| --- | --- |
| Run Manifest | 独立验证归档 `coverage/run-caa03602/run-manifest.json`（`status: sealed`） |
| Run ID | `caa03602-b465-453f-a352-ac8f347dba6a` |
| Git | `commit=21d0272fd6a2beeba0c150e9f38083a86e1f9590`、`dirty=false` |
| Product Source Fingerprint | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| Engineering Source Fingerprint | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| Coverage Source Fingerprint | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件） |
| Test Harness Fingerprint | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| Scope Manifest Fingerprint | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration Fingerprint | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile Fingerprint | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |
| Candidate Baseline | `scripts/coverage/baseline.candidate.json`（`diagnosticOnly: false`、`testExecutionGate: PASS`、SHA-256 `792d120b…`、1,307,754 B） |
| Artifact | `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` / 476,306 B / 114 members |

> 历史诊断 run `3c5ff8ea…`（旧指纹 `cf2c94bf…` / `0ca7d3db…` / `dd190090…`，Test Gate FAIL，diagnostic candidate）保留为 Git 历史（`39ffe03…` 及此前），不再是当前正式身份。

### 9.2 四道门禁（分开报告）

| 门禁 | 结果 |
| --- | --- |
| Test Execution Gate | **PASS**：83 文件 / 775 用例 = 774 passed、0 failed、1 skipped、success true |
| Test Suite Completeness | **PASS**：`full-suite`、无转发选择器、`vitest-results.json` 摘要/解析/计数一致 |
| Coverage Evidence Integrity | **PASS**：sealed、`usable=true`、REQUIRED 报告摘要匹配 |
| Formal Baseline Eligibility | **PASS**：`formal=true`；`--verify --require-formal` 通过 |
| Coverage Gate | **PASS-CANDIDATE（exit 0）**：严格配对、0 回归 / 删除 / 异常 |
| Changed-code Gate | **UNCOVERED（exit 1）**：一次性 M8-A Bootstrap Exception 覆盖逐对象缺口，不等于 PASS |

工程门禁（独立验证）：`compat:check` 0；`lint` 0；`typecheck` 4/4；`build` 0；`test` 83/775；`smoke` 32/32；`pack:check` 114 members；`types:packed` 严格通过；`smoke:packed` 32/32；`docs:check` 0/0；`git diff --check` clean；`CI=true pnpm verify:all` exit 0；M6 sandbox 46/46。

### 9.3 Changed-code Coverage 与 Bootstrap Exception

正式 run 判定 **UNCOVERED / exit 1**：statements 2,636 / 3,726 = 70.75%，branches 1,783 / 2,961 = 60.22%，functions 327 / 402 = 81.34%，lines 2,335 / 3,128 = 74.65%；16 个文件被判定，55 个范围外文件跳过。机器可读快照 `scripts/coverage/bootstrap-exception-gaps.json`（62,020 B，SHA-256 `ec008496…`）来源正式 run `caa03602…`；历史诊断快照（61,792 B、SHA-256 `e71d3f31…`、blob `0538cd27…`）保留在 Git 历史。例外范围仅限 M8-A，不延续至 M8-B～G；闭合义务归 M8-E E-01。

### 9.4 最终验证与状态

| 项 | 状态 |
| --- | --- |
| External Validation | **PASS WITH LIMITATIONS**（独立 checkout；同一物理宿主，维护者 Environment Waiver） |
| Independent Checkout / Non-nested Host | **VERIFIED** |
| Separate Physical Machine | **NOT USED** |
| M8-A Implementation Review | **ACCEPTED** |
| M8-A Maintainer Acceptance | **ACCEPTED WITH RECORDED LIMITATIONS**（2026-12-03） |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED** |
| Coverage Accepted Baseline | **ACCEPTED**：`scripts/coverage/baseline.accepted.json`，SHA-256 `38f2d170…`，run `caa03602…`（MD-01） |
| Composer Target Architecture | **SELECTIVE NATIVE FORK / APPROVED**；**B1-PRE = PASS WITH LIMITATIONS**，B1-A Readiness = READY WITH CONDITIONS（MD-02 + B1-PRE 2026-12-04） |
| SP-01 Final Menu Architecture | **SUPERSEDED BY MD-02**（历史状态 PENDING） |
| Visual Reference Acceptance | **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B**（MD-03） |
| M8A-V10-F1 | **OPEN / TRACKED**（M8-B2 前置） |
| Changed-code Gate | **UNCOVERED / exit 1**（M8-A-only Bootstrap Exception） |
| M8-B～G | **NOT STARTED / NOT AUTHORIZED** |
| G8 / Release Readiness / Project Version | **NOT RUN / NOT READY / v0.0.0** |

状态与发布口径的唯一真源是[路线图](../roadmap/README.md)；本节只记录 Closure 的证据身份与验证结果。

### 9.5 历史与最终证据

- 最终验证报告：[m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md)。
- 最终验证证据附件：[m8-a-final-independent-validation-evidence-index.md](./m8-a-final-independent-validation-evidence-index.md)（从属于本文件）。
- 历史诊断候选：run `3c5ff8ea…`、SHA-256 `e1e1b52e…`、Git blob `752c6dcd…`（`39ffe03…` 及此前）。
- 正式候选：SHA-256 `792d120b…`、Git blob `0e7940ab…`；未执行 `baseline.mjs accept`。
- 历史初始测量：`scripts/coverage/baseline.json`、Git blob `f3d44ca3…`（`d0ccc47…`）。
- 原始日志、Coverage 报告、截图与浏览器目录保留在独立验证归档，不入库。

### 9.6 Formal Run Eligibility（M8A-R01-F1）

- 合同与反例记录：[Foundation Closure 报告](./m8-a-foundation-closure-report.md) §21、[方法论](./m8-coverage-scope-and-methodology.md) §15、[Finding Ledger](./m8-a-foundation-closure-finding-ledger.md) M8A-R01-F1。
- 最终验证：完整计划 + 真实结果文件 + sealed 身份 → 四门全 PASS；partial/filtered/sharded 运行只作诊断。
- 回归：`tests/engineering` 170 passed；最终完整测试 83 files / 775 tests。

## 10. M8-B1-PRE 证据导航（2026-12-04）

M8-B1-PRE 的原始证据存放在 gitignored `evidence/m8-b1-preflight/`；可重建实验装置的工作副本在 gitignored `.work/m8-b1-preflight/`（不进 Coverage Scope）。权威结论见 [m8-b1-preflight-report.md](./m8-b1-preflight-report.md)，独立附件为[许可证矩阵](./m8-b1-preflight-license-matrix.md)与[依赖闭包审计](./m8-b1-preflight-dependency-closure.md)。

| 工作包 | 证据路径（gitignored） | 结论摘要 |
| --- | --- | --- |
| PRE-01 源码/许可证 | `evidence/m8-b1-preflight/pre01/2026-12-04T11-31-44+0800/`（29 文件：`source-reconciliation-manifest.json`、`dist-source-identity.json`、`installed-tree-license-scan.json`、`evidence-sha256.txt` 等） | 334 包全 MIT；3,070/3,070 src 与 tag `9c2670d3…` 一致；B1PE-02 = PERMITTED WITH OBLIGATIONS |
| PRE-02 依赖闭包 | `evidence/m8-b1-preflight/pre02/pre02-20261204T1130/`（`closure-manifest.json`、compile/bundle 实验、子槽渲染器闭包） | 闭包 VERIFIED；公开组件复用 NEGATIVE；端到端构建 NOT VERIFIED |
| PRE-03 Chain/Hero/生命周期 | `evidence/m8-b1-preflight/pre03/2026-12-04T04-15-17-973Z/`（主 run 93 checks/90 PASS）与 `.../04-24-37-577Z/`（sidekick 21/21） | 条件接管 VERIFIED WITH LIMITATIONS；普通 Session 零影响 VERIFIED；CleanupOutcome VERIFIED_CLEAN；realProviderRequests=0 |
| PRE-04 子槽/三方/待决交互 | `evidence/m8-b1-preflight/pre04/2026-12-04T04-13-48-731Z/`（113 行 checks：108 PASS/0 FAIL/5 NOT VERIFIED） | 子槽不可复用（结构性）；三方原生键扩展接管后不可见；Pending Interaction 真实可达且升序 priority 被证实 |
| PRE-05 原生行为基线 | `evidence/m8-b1-preflight/pre05/<7 个 runId>/`（编辑 50/50、附件 18/18、plan-review 27/27、busy 33/33 等） | 行为矩阵与 B1-B 差分合同；Native Behavioral Parity = NOT VERIFIED |
| PRE-06 配置权威 | `evidence/m8-b1-preflight/pre06/2026-12-04T03-54-01-312Z/`（42/42 引用文件对账、`callsites.txt`） | 调用链/接缝 VERIFIED WITH LIMITATIONS；Fork 隔离 NOT VERIFIED；`/model` 与 owner RPC 残留 |
| PRE-07 工程/Coverage | `evidence/m8-b1-preflight/pre07/20261204T033824Z/`（`composer-closure-analysis.json`、coverage identity、scope audit、docs/compat 复跑） | B1PE-18 WITH LIMITATIONS；B1PE-19 VERIFIED；coverage 七指纹与 run `caa03602…` 一致 |

所有运行工作包均记录：精确 DSH `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Host + 真实 Chrome、Scripted Provider（零真实付费请求）、临时 workspace、CleanupOutcome。未执行任何 `coverage:baseline:accept`/`--replace`，Accepted Baseline/候选/Bootstrap Exception/Scope Manifest 哈希未变。


## 11. M8-B1-PRE AUTH round 证据导航（2026-12-04）

补充调查（ARCH-02/03）的原始证据在 gitignored `evidence/m8-b1-preflight/authority-investigation/poc/`；装置副本在 `.work/m8-b1-preflight/authority-investigation/poc/`（证据目录内 `apparatus/` 有副本）；只读交叉子审计输出在 `.work/m8-b1-preflight/authority-investigation/subagents/{seam-hunt,ca-audit}/`。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| 主证据 run | `evidence/m8-b1-preflight/authority-investigation/poc/2026-12-04T05-29-43-414Z/` | `run.json`（52 checks/7 failures，失败分类见专项报告 §4.5）、`prep/checks-prep.json`、`authority/checks-authority.json`（28 checks + observations）、`capture.jsonl`、`provider-capture-analysis.json`、`patch-timeline.json`、`patch-before/after-*.json`、截图、`apparatus/` |
| 诊断迭代 run | `.../2026-12-04T05-26-05-578Z`、`05-27-55-496Z`、`05-33-24-650Z`、`05-36-24-578Z`、`05-38-08-159Z` | 用于排查探针/导航/popup 自动化缺陷；不作结论依据 |
| 可重建装置 | `.work/m8-b1-preflight/authority-investigation/poc/` | `run.mjs` + `drive.mjs` + `probe-bundle/`；env `AUTH_PHASES/AUTH_EVIDENCE_ROOT/AUTH_FUSION_TARBALL` |
| 子审计（只读源码） | `.work/m8-b1-preflight/authority-investigation/subagents/` | `seam-hunt/seam-report.md`（ARCH-02 组合接缝）、`ca-audit/write-matrix.md`（ARCH-03 写权威矩阵） |
| 报告 | [m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md) | 结论、候选比较、AUTH-E01～20、上游合同 |

## 13. M8-B1-PRE MSF round 证据导航（2026-12-04）

MSF round（Selective Native Model Selector Fork 再评估）的原始证据在 gitignored `evidence/m8-b1-preflight/model-selector-fork/`；装置副本在 `.work/m8-b1-preflight/model-selector-fork/`。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| MSF-07 主证据 run | `evidence/m8-b1-preflight/model-selector-fork/fork/2026-12-04T11-15-15-799Z/` | `run.json`（**55 checks / 0 failures**；driver 35 checks + 36 observations）、`fork/checks-fork.json`、`fork/*.png`（6 张）、`capture.jsonl`、`fork-global-default.json`、`patch-before/timeline/after*.json`、`probe-artifact.json`、`apparatus/` |
| MSF-10b 主证据 run | `evidence/m8-b1-preflight/model-selector-fork/poc/2026-12-04T10-30-07-240Z/` | `/model` 补充：**51 checks / 0 failures**；`msf/checks-msf.json`、5 张截图、`patch-timeline.json`、`provider-capture-analysis.json`、`apparatus/` |
| 可重建装置（Fork） | `.work/m8-b1-preflight/model-selector-fork/fork-probe/` + `fork-poc/` | `src/native/`（逐字节 rc.5 3 文件 + 2 处 patch）、`src/FusionModelSelect.tsx`、`src/index.tsx`、`build.mjs`、`run.mjs`+`drive.mjs`+`fork-phase.js`；env `MSF_PHASES/MSF_EVIDENCE_ROOT/MSF_FUSION_TARBALL` |
| 可重建装置（MSF-10b） | `.work/m8-b1-preflight/model-selector-fork/poc/` | runner/driver/probe + `source-audit-msf10b.md` |
| 报告 | [m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md) | §1 裁决、MSF-01～13、MSFE-01～22、D1～D8 |

所有运行：DSH 精确 `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chrome、Scripted Provider（全部 `mock`、零真实付费）；CleanupOutcome = VERIFIED_CLEAN。


## 12. M8-B1-PRE MSF-10b 证据导航（2026-12-04）

MSF-10b 补充（Native `/model` Session-aware Presentation）的原始证据在 gitignored `evidence/m8-b1-preflight/model-selector-fork/poc/`；装置副本在 `.work/m8-b1-preflight/model-selector-fork/poc/`（含逐行源码审计 `source-audit-msf10b.md`）。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| 主证据 run | `evidence/m8-b1-preflight/model-selector-fork/poc/2026-12-04T10-30-07-240Z/` | `run.json`（**51 checks / 0 failures**；driver 30 checks + 34 observations）、`msf/checks-msf.json`、`patch-before/timeline/after-all.json`、`capture.jsonl`、`provider-capture-analysis.json`、5 张截图、`apparatus/` |
| 可重建装置 | `.work/m8-b1-preflight/model-selector-fork/poc/` | `run.mjs` + `drive.mjs` + `probe-bundle/` + `source-audit-msf10b.md`；env `MSF_PHASES/MSF_EVIDENCE_ROOT/MSF_FUSION_TARBALL` |
| 运行卫生 | 同一 run | DSH exact `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chrome、Scripted Provider（3 次 mock 请求、零真实付费）；CleanupOutcome = VERIFIED_CLEAN |
| 报告 | [m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md) | §1.4 摘要 + §12 五个维度、8 问回答、MSF10B-E01～E07 |

## 14. M8-B1-PRE MSF-14 证据导航（2026-12-04）

MSF-14（Virtual Fusion Model & Native Slot Composition）的原始证据在 gitignored `evidence/m8-b1-preflight/virtual-model/`；装置副本在 `.work/m8-b1-preflight/virtual-model/`。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| 主证据 run | `evidence/m8-b1-preflight/virtual-model/2026-12-04T12-15-46-879Z/` | `run.json`（**48 checks / 0 failures**；driver 23 checks + 30 observations）、`virtual/checks-virtual.json`、5 张截图、`virtual-host-diagnostic.json`、`virtual-capture.jsonl`、`patch-timeline.json`、`patch-before/after*.json`、`apparatus/` |
| 可重建装置 | `.work/m8-b1-preflight/virtual-model/` | `run.mjs` + `drive.mjs` + `virtual-model-adapter.mjs` + `source-audit.md`；env `MSF_EVIDENCE_ROOT/MSF_FUSION_TARBALL` |
| 运行卫生 | 同一 run | DSH exact `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chrome、Scripted mock + isolated virtual adapter（零真实付费）；browser/host CleanupOutcome = VERIFIED_CLEAN |
| 报告 | [m8-b1-preflight-virtual-model.md](./m8-b1-preflight-virtual-model.md) | VM-01～12、VME-01～16、10 问回答、最终否决裁决、D9～D12 |

## 15. M8-B1-PRE Mapping A 证据导航与归档（2026-12-04）

Mapping A（Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector）已被维护者正式接受为 M8-B1 目标架构（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)，DEC-A1～A7）。原始证据在 gitignored evidence/m8-b1-preflight/mapping-a/；装置在 .work/m8-b1-preflight/mapping-a/。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| 主证据 run | evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/ | run.json（**82 checks / 0 failures**；driver mapping 37 + mapping-restart 5 + mapping-after-remove 5，runner 35）、mapping/checks-mapping.json、mapping-restart/、mapping-after-remove/、4 张截图、capture.jsonl（3 次主请求 + 1 次 title，全部 mock）、provider-capture-analysis.json、fusion-state*.json、patch-before/timeline/after*.json、host.log / host-restart.log、apparatus/ |
| 其他 run | evidence/m8-b1-preflight/mapping-a/ 下其余 10 个 run 目录 | 早期迭代与失败记录保留；未删除、未改写 |
| 临时 Fusion Patch | 主 run 的 apparatus/fusion-mapping-a.patch + patch-meta.json | 6 处最小 Dist Patch；patched tarball SHA-256 4ce775d4…；原始 chunk 与 patched chunk 均归档；不进入生产源码 |
| 可重建装置 | .work/m8-b1-preflight/mapping-a/ | patch-fusion.mjs、fusion-mapping-a.patch、probe-src/ma-options.js、probe-bundle/、build-probe.mjs、build-driver.mjs、run.mjs、drive.mjs、phase-mapping.txt |
| 运行卫生 | 同一 run | DSH exact 0.2.2-rc.5、隔离 DSH_HOME、真实 Chrome、Scripted Provider（全部 mock、零真实付费）；browser/host CleanupOutcome = VERIFIED_CLEAN；Host restart 独立 clean |
| 报告 / 架构 | [m8-b1-preflight-mapping-a.md](./m8-b1-preflight-mapping-a.md)；[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) | 调查、MAE-01～16、10 问回答、MD-A1～A7、最终状态与限制；正式目标架构 |

### 15.1 归档状态与复验

- **保存状态**：原始证据为 **gitignored、本机保存、未提交**；本索引不声称存在已提交的长期归档地址。主 run 为 188 个文件、约 4.7 MB；关键 SHA-256：run.json 781e4865…、capture.jsonl c07081bb…、provider-capture-analysis.json cbe2ac0e…、fusion-state.json / fusion-state-after-restart.json debc4b76…、patch-timeline.json ce7ece0f…、fusion-mapping-a.patch eb8ba2a4…；patched Fusion tarball 4ce775d4…（476,542 B / 114 members）；client probe bfd6d28b…（17,103 B）。
- **复验入口**：node .work/m8-b1-preflight/mapping-a/run.mjs；预期 82 checks / 0 failures、零真实付费、browser/host VERIFIED_CLEAN。
- **移交方式**：将主 run 目录与 .work/m8-b1-preflight/mapping-a/ 整体复制到受控外部存储；复制后重算上述 SHA-256 并核对 run.json 的 checks/failures；不得把 gitignored 路径本身视为已提交或长期可访问证据。
- **未执行项**：真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项、冷 Session 派生缓存、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage；状态 **FORMAL VERIFICATION PENDING / NOT RUN**。
- **负面证据**：Composer Fork、AUTH、MSF、MSF-10b、MSF-14 的失败记录与负面发现仍保留在各自证据目录；本 ADR 未删除或改写为已解决。


## 16. M8-B1-A 生产实现证据导航（2026-12-05）

B1-A（Native Lead Authority & Persistence）已获维护者签收：**COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS**。正式验证报告是 [m8-b1-a-verification-report.md](./m8-b1-a-verification-report.md)；以下证据均为 gitignored 本机保存，未伪造外部受控归档。

| 项 | 路径 | 说明 |
| --- | --- | --- |
| 权威真实 packed Host run | `evidence/m8-b1-a-real-host/2026-12-05T04-13-01-411Z/` | **82 checks / 0 failures**；正确 baseline HEAD `01ebeae…`；真实 Chromium/CDP、页面 reload、真实 Host restart、probe remove、browser/host `VERIFIED_CLEAN`；`run.json` / `capture.jsonl` / 三阶段 checks / 截图 / `apparatus/` |
| 生产候选 tarball | `.work/m8-b1-a/real-host/pack/dsh-fusion-preset-0.0.0.tgz` | SHA-256 `45a69d104d9961bbbeb299c37c3113c10e252b19b8562d110097cf35301e7618`；476,624 B / 114 members；由 B1-A 生产 worktree build 生成，不是 Mapping A 临时 Dist Patch |
| 负面/诊断 run | `evidence/m8-b1-a-real-host/2026-12-05T04-03-44-467Z/` 与 `2026-12-05T04-07-49-349Z/` | 前者保留并发负载导致 endpoint 不可 attach 的失败证据；后者行为 82/0 但 runner 曾记录错误 repoHead。两者均未删除；最终结论只以 `04-13-01` 为准 |
| Coverage sealed run | `coverage/run-manifest.json`、`coverage/report-identity.json`、`coverage/merged/` | run `2b3ad488-9900-4297-a714-70e538c55504`；85 files / 793 tests / 792 passed / 1 skipped；changed-code 四项精确 100%；historical regression gate PASS；未改 Accepted Baseline/Bootstrap Exception |
| 复验装置 | `.work/m8-b1-a/real-host/` | `run.mjs` + `drive.mjs` + `probe-bundle/`；最终 runner 动态记录真实 git provenance；证据目录内 `apparatus/` 有本次副本 |
| 运行卫生 | 权威 run `capture.jsonl` / `run.json` | DSH exact `0.2.2-rc.5`；4 次请求全 mock；`realPaidProviderRequests=0`；隔离 `DSH_HOME` 与临时 workspace |

### 16.1 归档与移交状态

- 证据仍为本机 gitignored 文件，未 commit；移交时应整体复制权威 run、保留的失败 run、`.work/m8-b1-a/real-host/` 与 sealed coverage artifacts，并重算 `run.json` / tarball / capture SHA-256。
- 未执行项仍属 B1-B：完整真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项、完整 `/model` popup 矩阵。B1-A 不宣称这些已完成。

## 17. M8-B1-A-Closeout 证据导航（2026-12-05）

Closeout = **COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS**。权威报告：[m8-b1-a-closeout-report.md](./m8-b1-a-closeout-report.md)；归档 plan：[2026-12-05-m8-b1-a-closeout](../plans/completed/2026-12-05-m8-b1-a-closeout.md)。

| 项 | 路径 / 身份 | 说明 |
| --- | --- | --- |
| 修复前 Oracle | `evidence/m8-b1-a-closeout/ba-r01-prefix-failure-vitest.log`、`ba-r02-prefix-failure-vitest.log`、`ba-r03-prefix-failure-vitest.log` | BA-R01～03 真实反例，SHA-256 见 Closeout 报告 |
| FR-01 raw capture | `evidence/m8-b1-a-closeout/fr01-sidekick-request-capture.json` | SHA-256 `dcb2301a74280fd3650ba8dbcc7c421e07f579f443c5b2c95a83cbfc5f264a85`；真实 scripted Sidekick request = `mock/mock-lead-user/high`，Sidekick session 非 Lead |
| FR-01/02 logs | `fr01-sidekick-request-vitest.log`、`closeout-final-targeted-vitest.log` | targeted closeout native suite 10/10 PASS；包含 pre-native-write、post-native-select、completion 后 rebind、changed defaults、true-legacy、malformed/pending fail-closed |
| Coverage sealed run | `coverage/run-manifest.json` | run `e691a900-2df3-44f8-99ac-8d12952d7052`；87 files / 807 tests / 806 passed / 1 skipped；formal eligibility PASS |
| Changed-code / regression | `coverage/` sealed reports | Closeout 108/108、99/99、13/13、86/86；cumulative 176/176、144/144、19/19、137/137；historical regression PASS（0/0/0） |
| Real packed Host | `evidence/m8-b1-a-real-host/2026-12-05T05-43-31-790Z/` | 82 checks / 0 failures；tarball SHA-256 `d385803a864c57b67a9efebd058b2078033cb591298a4e321b30918cdde6afda`；真实 reload/restart、zero paid、VERIFIED_CLEAN |

证据仍为 gitignored 本机保存；移交时应整体复制 closeout evidence、权威 real-Host run、`.work/m8-b1-a/real-host/` 与 sealed coverage artifacts，并重算报告列出的 SHA-256。
## 18. M8-B1-B/C/D/E 证据导航（2026-12-05）

B1-B/C/D/E = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（B1-D = COMPLETED WITH DEFERRED REMEDIATION；B1-E = COMPLETED WITH RECORDED LIMITATIONS）。权威报告：[m8-b1-b-e-verification-report.md](./m8-b1-b-e-verification-report.md)；archived plan：[2026-12-05-m8-b1-b-e-native-integration](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)。

| 项 | 路径 / 身份 | 说明 |
| --- | --- | --- |
| 最终 packed Host + Chromium run | `evidence/m8-b1-bce/2026-12-05T07-50-11-301Z/` | **70 checks / 0 failures**；tarball SHA-256 `7525477dc76e86537dbfd291cf96589f9cd92facef90a37974f2c07554ceac17`（489,902 B / 116 members）；client JS SHA-256 `def3da2a10b6659d4fd04373c0ec05fe961ce95bf0feb1b47ae9b22239b4cd1f`；restart + live remove；browser/host CleanupOutcome = VERIFIED_CLEAN；0 真实付费请求 |
| 终验截图（12 张） | `evidence/m8-b1-bce/2026-12-05T07-50-11-301Z/b1c/*.png` | 普通菜单、Fusion 菜单、模型二级菜单、改模型/Effort/Reset、暂停、恢复、停止、第一 domain 健康、窄窗口 |
| Standard-default 普通 Session run | `evidence/m8-b1-bce/2026-12-05T07-26-36-169Z/` | 普通 Session 零 Fusion rows、Agent Team 原生行、live remove 后原生菜单恢复、GD-B 零写入；Fusion 创建路径证据见报告 F1 |
| B1-B native routing oracles | `tests/native/m8-b1-b-routing.spec.ts` | 9 oracles：L-01/L-06/L-07、S-03/S-04/S-05/S-06、BB-07、BB-02 |
| F1 修复前/后真实证据 | 报告 §5；`evidence/m8-b1-bce/2026-12-05T07-23-09-770Z`（修复前诊断 run）与终验 run | effective native preset 缺陷、修复与复验 |
| Sealed coverage run | `coverage/run-manifest.json` | run `493601d1-b4f4-40c9-857e-02c46b354757`；91 files / 859 tests / 856 passed / 2 env-failed / 1 skipped；Test Execution Gate = FAIL（本机沙箱拒绝 `/bin/ps`）；Formal Eligibility = FAIL |
| Changed-code 诊断 | `.work/m8-b1-bce/diff-incremental3.json`、`diff-cumulative3.json` | Incremental 217/217、157/157、59/59、160/160；Cumulative 384/384、296/296、78/78、293/293（DIAGNOSTIC） |
| 控制/暂停运行 | `evidence/m6/e2e-web-pause/` | M6 Pause→Resume 真实运行 43/43（held approval 撤销、resume 新模型活动、刷新不重放） |
| 普通 Session / packed 回归 | `evidence/m7/e2e-web-simple/` | M7 simple E2E 23/23（packed tarball、native 菜单、Fusion 主链） |
| 装置 | `.work/m8-b1-bce/real-host/{run.mjs,drive.mjs}`、`.work/m8-b1-bce/*.log` | probe-free real Host/Chromium runner；pack/smoke/lint/docs 日志 |

证据仍为 gitignored 本机保存；移交时整体复制 evidence、sealed coverage artifacts、`.work/m8-b1-bce/real-host/` 并重算报告列出的 SHA-256。本机沙箱导致 formal Test Execution Gate 不可 PASS，需在非嵌套 shell / CI 复核（详见报告 §8）。

## 19. M8-B1 F1-Closure 最终验证证据导航（2026-12-05）

结论：F1-A = **PASS**；F1-B = **PASS**；F1 lifecycle seam = 首个 `agent/inbox/claimed`；FR-B1 = **PASS（CRG-01～07 最终正式 run `91427446…`，见 §20；本节其余状态保留为历史）**；FR-B2 = **PASS（修复后 7/7）**；FR-B3 = **功能 PASS**（Pause/Resume/Stop/Send/Steering），但 **Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 强制整改；Final M8-B UI Acceptance = BLOCKED；G8-03 = NOT PASSED）**；FR-B4 = **PASS WITH EXPLICITLY ACCEPTED LIMITATION**（TeamBoard NOT RUN 如实记录）。权威报告：[m8-b1-fr-final-closure-report.md](./m8-b1-fr-final-closure-report.md)；archived plan：[2026-12-05-m8-b1-b-e-native-integration](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)。

| 项 | 路径 / 身份 | 说明 |
| --- | --- | --- |
| F1 修复前后证据 | `evidence/m8-b1-bce/fr-f1/standard-hero-fusion-blocked/`、`.../fusion-default-hero-standard-stale-domain/`（历史失败）；`evidence/m8-b1-bce/2026-12-05T11-18-03-502Z/`（standard-default 最终矩阵）；`evidence/m8-b1-bce/2026-12-05T11-31-31-766Z/`（fusion-default 最终矩阵） | F1-A：header standard + selection fusion + 首次发送时建 domain、首轮真实请求完成；F1-B：header fusion + selection standard + 零 domain/menu/selection；probe `2026-12-05T10-53-57-727Z` / `2026-12-05T10-55-17-877Z` 提供发送前后 JSONL/SQLite 对照 |
| F1 生命周期源码结论 | `.work/recon/f1-lifecycle.md`；`.agent/note/m8-b1-native-integration.md` §5 | durable selection / agent created 时序 / pre-step 晚于路由冻结 / append reentrancy / claimed seam |
| FR-B2 SIGKILL 权威 run（修复后） | `evidence/m8-b1-bce/kill/2026-12-05T10-54-03-025Z/run.json` | 7/7 PASS（6 REAL_SIGKILL + 1 FAULT_INJECTION reused）；每 window marker/kill/pre-state/resume/post-resume/DB/JSONL |
| FR-B2 装置 | `.work/m8-b1-bce/kill/{runner,specs,lib,vitest.kill.config.mts}` + `RESULT.md` | 父进程拥有 ChildProcess、SIGKILL exit signal、changed deployment defaults、真实 resume |
| Maintainer decisions DEC-B1-01～03 | `docs/reference/m8-b1-final-acceptance-decisions.md` | 维护者 2026-12-05 最终验收限定合同调整；正式 COMPLETED/ACCEPTED 待 FR-B1 正式外部门禁；DEC-B1-01 → M8B1-D-F01、DEC-B1-02 → Blank Hero 边界、DEC-B1-03 → Agent Team/TeamBoard M8-B3 |
| Native Control Placement Finding | `docs/reference/m8b1-d-f01-native-control-placement.md`；`evidence/m8-b1-bce/2026-12-05T11-31-31-766Z/fr/fr-placement-boot.png` | 历史 DEC-B1-01 证据；该义务已由 DEC-B3-05 取代、DEC-B3-10 替代方案经维护者视觉签收，**Finding = CLOSED（2026-12-07，见 §23）**。原始记录：**M8B1-D-F01 = DEFERRED / NOT CONFORMANT**（DEC-B1-01）：Pause/Stop/Send 真实 rect、Stop→Send 185 px、原生 Model/Effort seat 位置；当前功能验证保留；M8-B3 强制整改；Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED |
| FR-B1 非嵌套执行包（最终候选） | `.work/m8-b1-bce/fr-B1/{HANDOFF.md,FORMAL_VERIFY.sh,attempt-log.md}` | 七指纹、artifact `1696e79f…`（492,310 B / 116）、879 tests 预期、Changed-code 指标、四门命令；Test Harness `a127d66c…`；历史失败 run `298657a4…` 保留 |
| 最终 packed artifact | `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6` | 真实 `pnpm pack`（packages/bundle），0 真实付费请求 |
| 最终 sealed coverage run | `91427446-4e0e-40a4-a92d-dd0259a6fdb7`（`coverage/run-manifest.json`） | 94 files / 879 tests / 878 passed / 0 failed / 1 skipped；四门 PASS；Incremental 335/335、250/250、70/70、251/251；Cumulative 502/502、389/389、89/89、384/384；Historical Regression PASS（§20）。`e51b3fe5…` / `5f88e22a…` 为历史/受干扰诊断，不作为正式证据 |
| M6 控制/Steering 证据（F1-Closure 后重跑） | `evidence/m6/e2e-web-pause`（43/43）、`e2e-web-steer`（38/38）、`e2e-web-stop-active`（40/40） | 2026-12-05 修复后实际重跑全部 PASS；日志 `.work/m8-b1-bce/fr/m6-*-f1.log` |
| FR-B1 历史正式外部验证（FAIL，已由 §20 取代） | `evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/` | 非嵌套环境；sealed run `298657a4-1ea8-41d7-a011-dfe8d0c9b69c` 四门 PASS、875/874/0/1（T04c/T14/S32 passed）、Incremental/Cumulative CLEAN 100%×4、工程门禁 PASS；**Historical Regression = FAIL / regressions=3**（`service.ts` 三个分支对象），停止签收与提交；脚本缺陷 A/B 已记录；原始失败保留 |
| Lockfile identity | base `3e45f638…` lockfile `162afdf1…` → current `2724a91c…`；唯一变化 = `packages/client` devDep `@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5`（type-only，`import type {}`）；lockfile +3 importer lines；见 FR 报告 §14.2 |
| 有限最终核查 | FR 报告 §14.1（F1 双向、claimed 顺序、ordinary 零副作用、Hero 优先、启动缓存实际行为、幂等、SIGKILL、Send/Steering、V10-F1、artifact identity） |
| 本轮 changed-code 诊断（历史） | `.work/m8-b1-bce/fr/coverage-*/`、`diff4-*.json`、`coverage-check4.json` | 见报告 §7；该轮为诊断，最终正式复验见 §20 |

证据为 gitignored 本机保存；移交时整体复制 FR 装置、SIGKILL run、最终两套 packed Host/Chromium run、sealed coverage artifacts，并按报告重算 SHA-256。**不得把 F1 或 TeamBoard 缺口以 "PASS WITH RECORDED LIMITATIONS" 表述。**

## 20. M8-B1 CRG-01～07 最终正式复验证据导航（2026-12-05）

结论：**FR-B1 = PASS；Historical Regression = PASS；Incremental/Cumulative Changed-code = PASS；Engineering Verification = PASS；M8-B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS；Commit / Push = completed per maintainer authorization。** 权威报告：[m8-b1-fr-final-closure-report.md](./m8-b1-fr-final-closure-report.md) §2.4；archived plan：[2026-12-05-m8-b1-b-e-native-integration](../plans/completed/2026-12-05-m8-b1-b-e-native-integration.md)。

| 项 | 路径 / 身份 | 说明 |
| --- | --- | --- |
| 最终正式复验 run | `evidence/m8-b1-bce/fr-formal/2026-12-05T12-50-45Z/` | `CI=true .work/m8-b1-bce/fr-B1/FORMAL_VERIFY.sh`；环境 Darwin 24.6.0 arm64 / node v24.18.0 / pnpm 11.25.0；`/bin/ps -p 1` 与 `$PPID` 可见（487 processes）；HEAD `3e45f638…`；T04c/T14/S32 passed |
| 最终 sealed run | `91427446-4e0e-40a4-a92d-dd0259a6fdb7`（`coverage/run-manifest.json`；副本在 `.../coverage/`） | 94 files / 879 tests / 878 passed / 0 failed / 1 skipped；四门 PASS；Incremental 335/335、250/250、70/70、251/251；Cumulative 502/502、389/389、89/89、384/384；Historical Regression PASS（regressions=0、unverified=0、anomalies=0） |
| 历史失败 run（保留） | `evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/` + `coverage-298657a4/` | sealed run `298657a4…`；875/874/0/1；Historical Regression = FAIL / regressions=3；原始工件未覆盖、未重新挂接 |
| CRG-01 对象身份 | 报告 §2.4.1；失败/最终 `coverage-final.json` | `1369:cond-expr:0` 0→1；`1621:cond-expr:1` 0→1；`4073:cond-expr:1` 0→2；基线 key 映射 verified=true、unverified=0；三对象均不在 changed-code obligations 中 |
| CRG-02 测试 | `tests/native/m8-b1-f1-async-creation-guards.spec.ts` | healthy `/fusion status`；真实 awaited `agent/created` + pending input；无失败诊断、无 `diagnostics=`、无额外请求/事件 |
| CRG-03 测试 | `tests/native/m8-b1-b-routing.spec.ts` | live Lead 显式 `high` effort；无 deployment Sidekick default；`route-reset` 继承 provider/model/effort；Lead selection 不被改写；下一请求 high |
| CRG-04 测试 | `tests/native/m8-b1-f1-async-creation-guards.spec.ts` | 显式 `config.routing.sidekick` 的 awaited creation 路径；provider/model/effort 完整冻结；intent/completion 各 1；第二 turn 幂等；ordinary Session 无 Fusion domain |
| 负向控制 | 同文件 | 真实不可用 configured Lead default 的 `diagnostics=` status 测试 |
| CRG-05 脚本修正 | `.work/m8-b1-bce/fr-B1/FORMAL_VERIFY.sh` | `pnpm coverage:check --json`；`pnpm pack --out …`；`/bin/ps -p 1` + `$PPID` 环境探针；退出码逐项传播 |
| 候选身份 | 报告 §2.4.4 | 仅 Test Harness `7ec0fd5f…` → `a127d66c78759e73f7fe5e5676e4ac39f596beaf7458c318cb8df992a6e5a334`；Product/Engineering/Coverage/Scope/Config/Lockfile 六项不变 |
| 最终 artifact | `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6` | 492,310 B / 116 members，最终 run 真实 `pnpm pack` |
| Accepted Baseline | `scripts/coverage/baseline.accepted.json` | SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`，未修改 |
| 中间受干扰 run | `5f88e22a-5f11-4548-ad6d-85a32dba04f5` | 与并发命令重叠，`verify-all`/pack 结果不一致；仅诊断，不作为正式证据 |

证据为 gitignored 本机保存；移交时整体复制最终 run 目录（含 `coverage/`）、历史失败 run、`.work/m8-b1-bce/fr-B1/` 与最终 tarball，并重算 SHA-256。

## 21. M8-B2 证据导航（2026-12-06）

结论：**M8-B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**。Canonical evidence report = [m8-b2-verification-report.md](./m8-b2-verification-report.md)。

| 项 | 路径 / 身份 | 说明 |
| --- | --- | --- |
| Closure formal run | `evidence/m8-b2/fr-formal/2026-12-06T09-43-26Z/` | sealed run `9ed0bdee-3e38-40ae-8f78-46786232bc91`；四门 PASS；101 files / 941 tests / 940 passed / 0 failed / 1 skipped；Incremental 232/232·273/273·66/66·185/185；Cumulative 732/732·662/662·155/155·569/569；Historical Regression PASS（0/0/0）；工程门禁 PASS |
| 实施候选 formal run（保留） | `evidence/m8-b2/fr-formal/2026-12-06T09-13-48Z/` | sealed run `00c95c24-c4d5-4f02-8d9d-805c48d878a1`；101 files / 940 tests / 939 passed / 1 skipped；四门 PASS |
| 历史失败 formal run（保留） | `evidence/m8-b2/fr-formal/2026-12-06T08-50-20Z/` | sealed run `13517457-22f8-4cfa-a3b9-0219c967dfa5`；stats resize 2 statements / 2 branches / 2 functions UNCOVERED；不删除、不重新挂接 |
| 最终 packed artifact | `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4` | 509,888 B / 120 members；真实 `pnpm pack`；零真实付费 provider |
| 最终视觉矩阵 | `evidence/m8-b2/visual/b2-visual-final-20261206T075210/` | 119 deduplicated entries / 151 raw records / 119 PNG / 27 surfaces / 78 measurement rows / 56 comparison groups / 0 deviations；全部 final artifact |
| 最终 E3 矩阵 | `.work/m8-b2/final-e3-summary.txt`；`.work/m8-b2/evidence-logs/final-*.log` | M6/M7/B1 全家族；`tc-mixed-plan` 51/0、archive-lifecycle 97/0+1 N/A residual rerun；B1 108/0 |
| Changed-code 诊断与正式闸门 | `.work/m8-b2/diff-{incremental,cumulative}-stats-resize.log`；closure run 的 `diff-*.log`、`coverage-check.log` | exact 100%×4；Historical Regression 0/0/0 |
| 维护者决策 | [m8-b2-design-decisions.md](./m8-b2-design-decisions.md) | DEC-B2-01～06；DEC-B2-03 Native Todo authority；DEC-B2-04 projection boundary；DEC-B2-05 approval concurrency；DEC-B2-06 deferred remediation |
| 延期整改 Finding | [m8b2-d-f01-statistics-information-architecture.md](./m8b2-d-f01-statistics-information-architecture.md) | 历史：M8B2-D-F01 = OPEN / M8-B3 强制整改。后续 DEC-B3-11 FALLBACK_C 经维护者视觉签收，**Finding = CLOSED（2026-12-07，见 §23）**；G8-03 仍 NOT PASSED |
| 其他 B3 强制义务 | [m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md)；roadmap | 历史：M8B1-D-F01 OPEN、Agent Team TeamBoard = NOT RUN；M8B1-D-F01 已于 2026-12-07 CLOSED，TeamBoard 114/114 为历史保留证据（见 §23） |

证据为 gitignored 本机保存；移交时整体复制 closure formal run 目录、历史失败 run、最终 visual root、最终 E3 日志与 tarball，并重算 SHA-256。

## 22. M8-B3-R4 证据导航（2026-12-07）

- **合同权威**：[ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-13/14；[ADR-0039](../decisions/ADR-0039-coverage-governance-historical-exception-scope-identity-and-crash-harness.md) DEC-B3-15/16/17；已归档计划 `plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md` 的 R4 节。
- **最终报告**：[m8-b3-r4-final-report.md](./m8-b3-r4-final-report.md)（A–H 分节、R4E-01～32 总账、最终 verdict）。
- **最终 packed candidate**：`3e2089fe6956b3f8496aaef5728cdebed1142272e1560132d2324b5fb4328c28`（537,709 B / 121 members），位于 `.work/m8-b3/r4/final-candidate/`；真实安装/运行由 Queue lane 与 Recovery lane 使用。
- **Formal sealed run**：`efd21be5-8b5b-4e83-8c92-e743ab0f4afd`；四门 PASS；Incremental / Cumulative exact 100%×4；Historical = PASS WITH EXPLICIT HISTORICAL EXCEPTION（raw 11 / accepted 11 / unresolved 0）。
- **Queue Release browser lane**：`.work/m8-b3/r4/queue-probe/evidence/2026-12-07T08-43-36-140Z/`（run-report、checks、provider-capture、domain、observations、5 张 PNG）；摘要索引（本机 gitignored）：`evidence/m8-b3/r4-review/index.html`。
- **真实 SIGKILL**：`evidence/m8-b3/task-crash-recovery/2026-12-07T08-45-41-428Z/run.json`（8/8，realParentSigkill=true）。
- **Recovery browser lane**：`evidence/m7/recovery-web`（runId `m7-recovery-mxd0ztvf-27305-d044fd09`，43/43 checks）。
- **历史账本**：[m8-b3-r4-historical-object-ledger.md](./m8-b3-r4-historical-object-ledger.md)；机器可读精确例外：`scripts/coverage/historical-exceptions.json`。
- **原生队列审计**：[m8-b3-r4-native-queue-send-audit.md](./m8-b3-r4-native-queue-send-audit.md)。
- **保留的 R3 证据**：[m8-b3-r3-final-report.md](./m8-b3-r3-final-report.md) 与本机 `evidence/m8-b3/r3-review/index.html`；R4 未全量重跑的 lane 在该报告中标为 RETAINED / PARTIAL。
- **Cleanup**：Queue / Recovery lane 均记录 `VERIFIED_CLEAN`；未 commit / push / tag / Release / publish；Project Version `v0.0.0`。

## 23. M8-B-FR-Closeout 最终复验证据导航（2026-12-07，当前权威）

- **最终报告 / 账本**：[m8-b3-fr-closeout-report.md](./m8-b3-fr-closeout-report.md)（A–H 分节、UI 三项整改、真实 lane 摘要）；固定账本 [m8-b3-fr-closeout-ledger.md](./m8-b3-fr-closeout-ledger.md)（COE-01～32）。
- **唯一权威候选**：packed SHA-256 `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members），双 pack 与 `verify:all` 后复包均字节一致；`.work/m8-b3/fr-closeout/final-candidate-3/`。
- **唯一权威 formal run**：`ccc060b9-028b-4b27-b713-76104cdb717b`（`.work/m8-b3/fr-closeout/formal-8`）四门 PASS、117 files / 1183 tests = 1182 passed / 1 skipped；Incremental / Cumulative CLEAN exact 100%×4（1596/1499/272/1267；2277/2088/411/1810）；Historical PASS（0/0/0/0，11 exact mappings）。formal-6 `729ce5a5…` 保留为 archive harness 修正前记录。
- **UI 收口视觉证据**：运行 `2026-12-07T13-20-52-776Z`，109/109 checks **ACCEPTED**（维护者最终视觉审查，2026-12-07）、24 张 CURRENT PNG；统一索引（本机 gitignored）：`evidence/m8-b3/fr-closeout-review/index.html`。新增关键截图：`B-00`（Hero 关闭）、`B-00b`（Hero 打开菜单）、`B-00c`（390 en/dark 打开）、`B-03b`（handoff delivered 原生行）、`B-02`/`B-03`（status 审批/完成）。
- **真实 Host 安全**：crash/race run `.work/m8-b3/fr-closeout/crash/2026-12-07T13-24-44-961Z/`（S01-A/B/C、S02、S04-DUP、S04-LOCK PASS；S03 物理不可达按等效安全证据闭合；S03-AFTER-NEW-SEND / S04-LOCK-REVOKED / S04-UNLOAD = NOT RUN / N/A 如实记录）。
- **能力证据**：`.work/m8-b3/fr-closeout/capabilities/2026-12-07T13-37-41-897Z/`（113/113；SA-01～10、12～14 PASS；SA-11 NOT RUN）。
- **Runtime lanes**：Interrupt `tc-pause` 35/35（`evidence/cmrr-cc-tc/tc-pause`）；`e2e:m4:headless` 118/118；`e2e:m5:lock` 33/33；`m7-uninstall` **159/159**（archive 97/97，1 N/A；首轮 155/159 为旧 harness 查询已删除的 `[data-fusion-controls]` 钩子，修正后真实重跑通过，日志 `.work/closeout/logs/e2e-uninstall-4.log`）。
- **工程门禁**：`verify:all` EXIT 0（`.work/closeout/logs/verify-all-3.log`）；`compat:check` / `docs:check` / `coverage:scope --audit` / `git diff --check` PASS；Accepted Baseline `38f2d170…` 未变。
- **状态**：**MAINTAINER ACCEPTED / COMMITTED / PUSHED（2026-12-07）**；Final M8-B UI Acceptance = **ACCEPTED**；M8-B3 = COMPLETED、M8-B = COMPLETED（含已记录限制）；M8B1-D-F01 / M8B2-D-F01 = CLOSED；M8-C Readiness = READY；G8 = NOT RUN、G8-03 = NOT PASSED；Commit / Push = EXECUTED per maintainer authorization（未 tag / Release / publish）。

## 24. M8-C 证据导航（2026-12-08，当前）

- **状态**：**COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-08）**；M8-DEBT-01/02 = **CLOSED**；Commit / Push 按授权执行；tag / release / publish = NOT EXECUTED；M8-D～G = NOT STARTED；G8 = NOT RUN。
- **最终报告**：[m8-c-final-report.md](./m8-c-final-report.md)
- **验收账本**：[m8-c-acceptance-ledger.md](./m8-c-acceptance-ledger.md)
- **Archived plan**：[2026-12-08-m8-c-runtime-resource-optimization.md](../plans/completed/2026-12-08-m8-c-runtime-resource-optimization.md)
- **Pre-commit audit**：[m8-c-precommit-audit.md](./m8-c-precommit-audit.md)
- **Entry baseline**：[m8-c-entry-baseline.md](./m8-c-entry-baseline.md)
- **Query plans**：[m8-c-query-plan-audit.md](./m8-c-query-plan-audit.md)
- **Evidence Index**：[m8-c-evidence-index.md](./m8-c-evidence-index.md)
- **Projection**：[m8-c-projection.md](./m8-c-projection.md)
- **Resource ownership**：[m8-c-resource-ownership.md](./m8-c-resource-ownership.md)
- **Native Subagent lifecycle**：[m8-c-native-subagent-lifecycle.md](./m8-c-native-subagent-lifecycle.md)
- **Performance**：[m8-c-performance-report.md](./m8-c-performance-report.md)
- **Formal sealed run**：`1043009e-9e70-4b22-a570-d4a013100e12`（四门 PASS；122 files / 1209 tests / 1208 passed / 1 skipped；Incremental & Cumulative 100%×4 CLEAN；Historical PASS 0/0/0/0，11 exact mappings）
- **Packed candidate**：`844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901`（548,338 B / 122 members；双 pack 字节一致；隔离安装 hashes 一致；packed smoke 32/32）
- **Accepted Baseline**：`38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（未改变）

## M8-D-CG 跨平台覆盖率治理

[治理规格、缺口审计和 CGE 验收记录](m8-d-coverage-governance.md) 提供原始 macOS control 及联合证据的身份和复验入口。Wave 12 行为结论见 [M8-D 实施日志](m8-d-wave2-implementation-log.md)。

## 25. M8-G 证据导航（2026-12-24，COMPLETED / MAINTAINER ACCEPTED）

- **状态**：**COMPLETED / MAINTAINER ACCEPTED（2026-12-24）**；**G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF（2026-12-24）；G8 总体 = PASS WITH RECORDED LIMITATIONS**（E4 NOT RUN；Mutation 等历史证据按 Historical 标注）；真实 tag / Release / publish 与 M9 仍 DEFERRED / NOT AUTHORIZED。
- **最终候选**：`3fd5789ef1ff9533862b916408001f3e9aa90c1c`（clean）；final-main CI `51511918894` / evidence `51511918993` SUCCESS；视觉矩阵 109/109 PASS（0 failed / 0 skipped）、24 张截图，索引 `evidence/m8-g/visual-review/index.html`。
- **联合证据集**：15-lane 联合证据集 `cca82be5…` **PASS / ELIGIBLE**；覆盖率精确 100%（Product 103/103、Engineering 92/92）。
- **最终报告 / 账本 / 追踪 / 索引**：[m8-g-final-report.md](./m8-g-final-report.md)；[m8-g-acceptance-ledger.md](./m8-g-acceptance-ledger.md)；[m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md)；[m8-g-evidence-index.md](./m8-g-evidence-index.md)。
- **实施计划**：[2026-12-24-m8-g-integrated-acceptance.md](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md)（已归档）。
- **历史身份**：本文件 §1～§24 的 M8-A～M8-C 身份与测量保持原样，仅作历史导航；不以历史 M8-B 视觉签收（`2656ad2c…`，2026-12-07）替代最终候选 G8-03 签收。
