# M8-A 证据索引

本文件索引 M8-A 的全部原始证据。原始证据存放在 gitignored `evidence/m8-a/`，**不提交到仓库**；本文件记录路径、结论与可复核方式。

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

机器可读基线：`scripts/coverage/baseline.json`；范围清单：`scripts/coverage/scope.manifest.json`；分域汇总：`coverage/domain-summary.json`（gitignored）。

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

## 5. 测试质量证据

| 证据 | 路径 |
| --- | --- |
| 测试清单 | `evidence/m8-a/test-quality/inventory.json`（78 文件） |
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

## 7. 本轮未交付的证据（诚实记录）

| 证据 | 状态 | 说明 |
| --- | --- | --- |
| 原生参考截图 NUI-01～10 | **已交付（NUI-01～07 完整；08/09 部分；10 未捕获）** | `evidence/m8-a/native-ui/native*` |
| Fusion 对照截图 | **已交付（含审批、Sidekick、Handoff、连接状态）** | `fusion/`、`fusion-m7/` |
| 视觉差异矩阵 | **已交付（D-01～D-11）** | [视觉基线](./m8-native-ui-visual-baseline.md) §4 |
| Fusion 暂停/Recovery、Sidekick 历史、插件设置页 | **未捕获** | 需 pause/stop 场景与多批次场景 |
| SP-01 真实 Chromium 单入口证据 | **已交付接缝证据** | `fusion-04`（原生菜单无角色项）+ `fusion-05`（角色菜单在自有入口）+ `native/nui-03a`（`conversation.input.model.options` 真实被 Agent Team 占用） |
| Chromium 精确覆盖率序列 | **未完成** | WebSocket 命令往返成功，`Page.enable` 前连接被关闭 |
| Projection `EXPLAIN QUERY PLAN` | **未取证** | 缺代表性历史数据形态 |
| Mutation Testing 运行结果 | **未运行** | 工具未安装，基线存在环境耦合失败 |

这些缺口构成 **External Validation Required = YES** 的依据，见[外部验证 Prompt](./m8-external-validation-prompt.md)。
