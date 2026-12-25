# Post-M8 DSH 0.3.0 兼容台账

- 状态：五个精确 RC 已纳入支持，逐平台验证见下文。开发 Pin 仍为 rc.4。
- 决策：[ADR-0041](../decisions/ADR-0041-post-m8-dsh-compat.md)；[实施计划](../plans/completed/2026-12-24-post-m8-dsh-compat.md)；[支持合同](./dsh-compatibility-matrix.md)。

## PR #1 逐版复验

rc.1、rc.2、rc.3、rc.5 分别在独立 checkout 用 `node scripts/upgrade-dsh.mjs <version>` 重建依赖树，沿用工作区 overrides 统一私有包与传递依赖。初测 rc.1/2 使用 Cordis 4.2.0，rc.3/5 使用 4.2.1。macOS 四版均通过构建、类型检查、严格 compat:check、packed smoke 32/32、真实 Host M4 118/118，未设置 warn。rc.4 初轮结果见下。

从 `7d78a22` 在 0.2.2-rc.5 运行 retained Sidekick 场景，工具执行中暂停，收敛后保存 JSONL 和 SQLite。四个新增 RC 各自恢复独立副本中的 Lead 和 Sidekick，断言历史校验返回 true、仅一条 user 来源初始消息、epoch 不变、仍暂停、零模型请求。此探针仅覆盖干净暂停快照。

独立 npm 声明消费者揭示 rc.1/2 的 Cordis 下界 4.2.0 无法满足 include/loader 1.2.1 的 peer。统一选用五版共同允许的 4.2.1，所有 DSH peer（含仅私有子包使用的包）随 Host 精确版本安装，保留 npm 严格解析。浏览器驱动等待预览提示关闭，首条发送后取当前 Lead，执行计数排除仅含初始化设置的空白 Hero，卸载前后仍比较完整 Session 清单。

正式证据要求记录版本与实装版本一致且属于同一精确清单。两个受支持版本的证据仍不可混用。以下各节保留 rc.4 首轮历史状态，PENDING 仅指当轮。

### PR 评审修复（接缝 1、9）

`@deepseek-ai/dsh-session-store` 是安装时可选、Fusion 启动时必需的 peer。导入包根入口和 `/service` 不加载该包。缺包时兼容门禁报告 `incomplete`，即使设置 `warn` 也拒绝启动。版本检查通过后，门禁异步加载并验证 `appendPluginRecord`，成功后才注册 `dshFusionPresetCompat`。已安装包的求值错误原样抛出，缺少写入函数则明确报错。直接调用 `apply` 或 `applyCompatReport` 需等待其完成；投影和交接写入仍为同步操作。入口隔离回归见 `tests/compat.spec.ts`，下面的三平台联合结果不覆盖此修复。

### PR 评审修复（接缝 7）

Sidekick 工作区在 `ctx.inject` 中声明 `uiWorkspace`，供嵌入会话的延迟回调使用。`tests/unit/m8e-client-index.spec.ts` 通过独立 Cordis 插件提供该服务，调用实际注册的 `openWorkspace`，验证工作区 ID 与采用会话的回调。修复前该测试触发 `cannot get property "uiWorkspace" without inject`，修复后通过。当前嵌入会话设置 `hero: false`，浏览器常规路径不会显示 Hero 工作区选择器。下列联合证据仅对应评审修复前的测量提交。

### 验证结果（2026-12-25）

- 测量提交 `515cc4f3366b459f0dddc4c86e29d4bc6cf4a244`，五版每版 70/70 个直接 DSH 包版本一致。[逐版 CI](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51798819114) 两个 Ubuntu 环境各五版全部通过，macOS 另有本地验证。PR 后续文档提交的状态以 [PR #1 检查](https://github.com/cherrchen/dsh-fusion-preset/pull/1/checks) 为准。
- rc.4 同提交 macOS 本地与 [Linux / Windows 标准用户采集](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/51798814244) 各运行 Vitest、M7 Stop、M6 Sandbox、M2 跨进程、M3 锁。每平台 275 文件、3,894 项，macOS 3,893 通过 / 1 跳过，Linux 3,888 / 6，Windows 3,866 / 28，均零失败。macOS sealed run `39e5e1d9-4778-4feb-8714-e69f13dfdc0e` 四门通过，独立 `coverage:gate` PASS。
- `formal-evidence.mjs` 的 inspect / build / verify（`--policy m8-e`）通过。15 条输入，10 门全 PASS，PASS / ELIGIBLE。联合证据集 `2e01849068af181981cd5e68ea7c20a9e06c65acbaeb044b2bfa55c460bbe2f4`，打包成员清单 SHA-256 `97e58e6ca7a6cd40089275ed438e1d514eb438bf61253d99d1638b7532798388`。Product 103/103、Engineering 92/92 文件四指标精确 100%，历史与变更代码通过，沿用策略基点 `905b5fb` / `01ebeae`，未修改 Accepted Baseline。
- 新增四版及 rc.4 均通过上述旧 Sidekick 探针。rc.5 专项另通过真实进程崩溃恢复 11 项、打包 Host + Chromium Queue 22/22、Stop 63 项、沙箱审批 46 项、卸载和归档恢复 159/159（另 1 项不适用）。首次发送可能替换空白 Session；原生委派消息默认折叠，展开后核对真实文本。rc.4 的正式浏览器验证同样通过 Stop 63 项和沙箱审批 46 项。
- 边界：三平台联合结果仅属于 rc.4。其余版本未逐一运行 Windows、完整崩溃窗口及归档矩阵。旧库暂停恢复与新库崩溃恢复为独立实验，不据此承诺任意旧库中断点升级。所有模型请求均走测试替身，未发布。

## 1. 固定输入（以下为 2026-12-24 首轮历史）

| 项 | 值 |
| --- | --- |
| 入口 | `origin/main = 7d78a22347800a0735d308aa3b003f4f81aa8f52` |
| 历史测试/覆盖率 | [m8-g-final-report.md](./m8-g-final-report.md)：最终候选 `3fd5789ef1ff9533862b916408001f3e9aa90c1c`，Product 103/103、Engineering 92/92 exact 100%（15-lane `cca82be5…` PASS/ELIGIBLE）——**不继承** |
| Accepted Baseline | SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（MD-01，run `caa03602…`）——**不变** |
| 开发 Pin / 支持版本 | `0.3.0-rc.4`（ADR-0041 授权并已 verified-only 提升；`rc.1`～`rc.3`/`rc.5` 未逐版实测，不在 allowlist） |
| 支持声明 | `SUPPORTED_DSH_RELEASES = ['0.3.0-rc.4']`（已提升）；peer/dev 声明 = `0.3.0-rc.4` |

## 2. 上游变更记录

- 基线 → 候选：`9c2670d3bce5275e0d1610272958121af87787bb` → `22a53e17f6b4c38096bfa655da76c46f2f9887b3`（`0.2.2-rc.5` → `0.3.0-rc.4` 对应上游区间）。
- 已识别接缝变化（逐条待实测）：
  1. AgentLoop `appendUnstoredSuffix` 改用 SessionData；
  2. `inbox.restoreInterrupted` 将未打开 claim 按原顺序回队首并排除已排队 ID；
  3. `ToolExecutionInput.toolStep` 与父级 `ToolCallParent`。
- 包级改名（`dsh-v0.2.2-rc.5` → `dsh-v0.3.0-rc.4` tag 对照，证据 `evidence/post-m8-compat/missing-packages.md`）：`dsh-tool-executor-native` → `dsh-tool-registry-native`；`dsh-tool-executor-ptc` → `dsh-tool-registry-ptc`；`dsh-tool-working-directory` → 并入 `dsh-working-directory`；`dsh-client-ui-settings-plugins` / `dsh-client-ui-settings-plugin-inventory` 移除（传递依赖）。新增 `dsh-session-data` / `dsh-session-store` / `dsh-session-data-persisted` / `dsh-session-persistence-sqlite`。**已在候选树全部落实**（root devDeps、bundle peer+meta、host compat 清单、evidence/presets 引用、preset row id、unit spec 断言）。

## 3. 首轮接缝台账

旧基线证据统一指向 M8-G 证据体系（[m8-g-evidence-index.md](./m8-g-evidence-index.md)）；「实测路径」为该接缝在候选树上需要跑通的最小验证。

| # | 接缝 | 旧基线（rc.5）证据 | rc.4 状态 | rc.1/2/3/5 状态 |
| --- | --- | --- | --- | --- |
| 1 | SessionData / Store 写入权 | M8 全程 durable state + snapshot 验证 | PASS（`dsh-session-store`/`dsh-session-data` 接管 projection 读取；全套件 + legacy Lead resume 探针） | PENDING |
| 2 | JSONL + SQLite legacy upgrade / crash | M8-B2/B3 恢复矩阵、M8-D 恢复 15/15 | PARTIAL（rc.5 冻结历史 **Lead** Session 在 rc.4 上 resume、无重放——`legacy-resume.log` 1/1；**仅 Lead 会话**，未触达 `verifiedSidekickHistory` 的 Sidekick 持久历史路径；upgrade/crash 专项矩阵未在本轮重跑，不由其他测试推断） | PENDING |
| 3 | claim cancellation / duplicates / Stop epoch | M8-B3 Queue FIFO/claim、R4 DEC-B3-13/14 | PARTIAL（rc.4 全套件 stop/queue/unload specs PASS；claim 取消/重复与 Stop epoch 的专项 e2e 车道未在本轮重跑） | PENDING |
| 4 | Agent / Preset / Subagent isolation | M8-B1 F1-A/F1-B、DEC-B3-19 角色级封禁 | PASS（`restrictNativeSubagentTools` + `list_subagent_models` 封禁；m8-b3/c specs） | PENDING |
| 5 | Tool / PTC / Approval | M8-B2 Approval PASS、native PTC 证据链 | PASS（`scriptedProviderJson` REPL 包装、`inspect()` 输出通道、`useDocumentPortal`；e2e M6-web 38/38 审批全链，warn 候选车道） | PENDING |
| 6 | catalog / routing | M8-B1-C model options、MSF-B 派生路由 | PASS（`remote.models.catalog()`；routing.spec 含发布前 provider 拒绝→`failed`/batch `cancelled` 与发布后失败→`awaiting-decision` 双路径；缺失 provider 的可观测区分见下） | PENDING |
| 7 | Client Slot / Remote / Cordis / UI / unload | M8-B1-E packed、m7-uninstall 159/159 | PARTIAL（`openWorkspace` 注入转发、primitives `src/client/` 路径、ApprovalCard `useDocumentPortal` 已适配并经单测覆盖；e2e M6-web packed 浏览器全链在 warn 候选车道 PASS；smoke:compose 禁用/卸载在严格车道 PASS；m7-uninstall 全车道与 crash/unload 专项未在本轮重跑） | PENDING |
| 8 | Pool / Plan / Batch / Continuation / Handoff / acceptance / Effect Journal | M4–M6 全链 + M8-G 追踪矩阵 | PASS（e2e M4-headless 118/118、M5-headless 54/54 两层 Batch 链——均源码目录安装、warn 候选车道） | PENDING |
| 9 | gates / 3 OS / 15 lanes | compat gate、M8-E/M8-D 三平台 15-lane | PARTIAL（本地 `verify:all` + `docs:check` 全 PASS；三平台 CI 与正式 15-lane 覆盖率未在本轮执行，不继承 M8-G 结论） | PENDING |

接缝 1–3 与上游变更直接相关，优先实测；接缝 9 决定最终能否进入逐版提升评审。

- **缺失 provider 的可观测区分（rc.4 行为说明，不改变合同）**：provider 在 `startActivation.prepare` **发布前**缺失时，`subagents.startActivation` 从未被调用，`start-activation` effect 以 `failed`（`failureReason` 含 "provider is not registered"）落账、batch `cancelled`、phase 回到 `lead-active`——fresh delegate 从未发布，没有可恢复 Session，Lead 经工具结果获知失败；provider 在**发布后**才失败时，激活/handoff 以 `awaiting-decision` 结束（STARTED child 无 handoff 结束，符合架构 §M3），交由 Lead 决策。两条路径在 `tests/native/routing.spec.ts` 各有独立断言；旧基线（rc.5）上缺失 provider 经发布后路径呈现为 `awaiting-decision`，与 rc.4 preflight `cancelled` 可观测区分，不得混用为单一期望。

## 4. 证据与诊断

证据根：`evidence/post-m8-compat/`（gitignored，不提交）。

- `old/` — `0.2.2-rc.5` 留证：`snapshot.json`（Fusion collaboration 快照）、`state.sqlite`、`sessions/`；由未跟踪 `tests/native/compat-capture.spec.ts` 生成，`pnpm exec vitest run tests/native/compat-capture.spec.ts` = 1/1 PASS（日志 `old-capture-vitest.log`）。
- `upgrade-pin.log` — `scripts/upgrade-dsh.mjs 0.3.0-rc.4` 改写记录（70 devDeps + cordis `4.2.1` + release-age + probe overrides，后被本轮整改取代）。
- `install.log` — 首次 `pnpm install`：**FAIL** `ERR_PNPM_NO_MATCHING_VERSION @deepseek-ai/dsh-tool-executor-native@0.3.0-rc.4`（改名阻塞，已解除）。
- `version-existence-0.3.0-rc.4.txt` — 304 个 pin 名逐一 registry 核验：299 OK / 5 MISSING。
- `missing-packages.md` — 改名调查：上游 tag 对照的权威映射、插件引用面、peer/override 交互风险。
- `print-installed.log` — install 失败后 `--print-installed`：解析树仍全量 `0.2.2-rc.5` ×69（证明未半更新）。
- `install-rc4.log` — 整改后 `pnpm install --no-frozen-lockfile --ignore-scripts`：**PASS**（19.4s）；lockfile 解析 382 个 `@deepseek-ai/dsh-*` 名、全部 `0.3.0-rc.4`，cordis `4.2.1` / schemastery `3.20.1` 单副本。
- `print-installed-rc4.log` — `--print-installed`：69/69 直接 pin = `0.3.0-rc.4`，无 `0.2.2-rc.5`。
- `typecheck-rc4.log` — `pnpm typecheck`：contracts PASS；host 4 错（`ToolsService.definitions` 移除、`dsh-session` 不再导出 `appendPluginRecord`、`SessionProjectionCache.cachedSnapshot` 移除）+ `TS7006` 隐式 any；client 因 host fail 被 recursive 中止。
- `typecheck-client-rc4.log` — client 单包 typecheck：3 错（`ConversationContentInputProps` 新增必填 `onWorkspaceSelected`；`TypertRemoteNamespace` 移除 `modelCatalog` ×2）。
- `typecheck-bundle-rc4.log` — bundle 单包 typecheck：仅传递 host/client 同 7 错，无新增。
- 诊断合计：7 个独立 TS 错误（host 4 + client 3），全部为 rc.4 API 断点，属预期设计输入。
- `typecheck-rc4-adapt-2.log` / `build-rc4-adapt-2.log` / `vitest-rc4-adapt-2.log` — rc.4 适配轮：typecheck/build PASS，目标 9 spec 68/68 PASS。
- `vitest-diagnostic-full-rc4-guard.log` / `diagnostic-full-rc4-guard.md` — 全量诊断（275 文件）：relay 守卫轮后剩余失败分类（release-gate 9、PTC discardCompletion 2、PTC program-format e2e、上游搬迁 3+4、routing 1、schemastery NOTICE 1）。
- `legacy-resume.log` — rc.5 冻结历史 **Lead** Session（`legacy-compat`，无 Sidekick 激活）在 rc.4 上 resume 探针：**PASS 1/1**——持久化 `source.kind='user'` 初始输入被采纳、不重放、不合成 relay。**仅覆盖 Lead 会话**，未触达 `verifiedSidekickHistory` 的 Sidekick 持久历史路径（live runtime 只接受 `agent-message` relay 的守卫由 `m7-sidekick-input-isolation` 等套件覆盖）。
- `vitest-rc4-batch3*.log` / `vitest-rc4-batch4*.log` / `vitest-rc4-batch5-routing.log` — `scriptedProviderJson` 包装、e2e fixture 序列化、upstream API 搬迁、`roles.ts` 同名 section 守卫、`service.ts` 发布前 provider 检查（`ctx.get('llm')`，缺注入属性访问会抛 `cannot get property "llm" without inject`）与 routing 双路径用例的定向验证。
- `m4-headless-2.log`（118/118）、`m5-headless-2.log`（54/54）、`m6-approval-2.log`（38/38）— 真实 Host e2e，**warn 候选车道**（提升前 allowlist 仍为 rc.5）：M4-headless / M5-headless 经**源码目录** `dsh plugin add packages/bundle` 驱动真实 Host（headless 两层链）；M6-web 经 **packed tarball** 驱动真实 Host + Chromium（Web 审批全链）。
- `strict-verify-all.log` — **严格复跑（决定性证据）**：`.work/post-m8-strict/dsh-fusion-preset` 干净副本（git clone HEAD + 未提交改动 overlay + 3 个新文档，无未跟踪 spec、无生成树），`LC_ALL=C`、`unset DSH_FUSION_PRESET_COMPAT` 下 `pnpm install --frozen-lockfile` → `pnpm compat:check`（allowlist/peer/dev pin/installed tree 一致，`0.3.0-rc.4`）→ `pnpm verify:all`（lint、typecheck、build、**275 文件 / 3891 passed / 1 skipped**、compose 32/32、pack、types:packed、packed smoke 32/32）→ `pnpm docs:check`（0 errors）全链 **PASS**。

## 5. 首轮边界

- 不继承 M8-G 覆盖率/测试结论；`0.3.0-rc.4` 已凭本轮独立实测证据提升，`rc.1`～`rc.3`/`rc.5` 仍需各自逐版实测才可进入 allowlist。
- 不双维护 `0.2.2-rc.5`；不改业务/安全合同；无 M9 / EAR / release / upstream edits / paid requests。
- `SUPPORTED_DSH_RELEASES` 已按 verified-only 原则提升为 `['0.3.0-rc.4']`（本任务授权）；`DSH_FUSION_PRESET_COMPAT=warn` 仅用于候选探测期诊断，正式车道无常驻 warn。
