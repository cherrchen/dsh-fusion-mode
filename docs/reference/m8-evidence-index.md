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
| Projection `EXPLAIN QUERY PLAN` | **未取证** | 缺代表性历史数据形态；M8-C 第一项 |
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
| Composer Target Architecture | **SELECTIVE NATIVE FORK / APPROVED**；Feasibility = PENDING M8-B1 PREFLIGHT（MD-02） |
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
