# M7 Implementation 证据索引（M7-B～G）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-EVIDENCE |
| 状态 | 本索引记录 M7-B～G、M7-IRF 和 M7 Final Closeout 的可复现命令与原始材料。实施轮次见 [M7 验证报告](./m7-verification-report.md)，签收候选见 [CMRR 定点证据索引](./cmrr-evidence-index.md#cmrr-cc-tc-定点证据)与[维护者最终签收](./cmrr-verification-report.md#104-维护者最终签收)。 |
| 基线 | M7-B～G：`47c2c2d512e422a39bac6fa8749891512228e204`；M7-IRF：`82e499659b069a7965796a40089ec2025564255a`；M7 Final Closeout：`3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`（`main`，未提交工作树）；同一工作树推进，未 reset/stash |
| 环境 | macOS 15.8 arm64；Node v24.18.0；pnpm 11.25.0；DSH 精确 `0.2.2-rc.5`；真实 headless Chrome；M7 Final Closeout 实施轮为外层 DSH 文件沙箱 workspace-write（嵌套，`sandbox-exec` exit 71），2026-12-01 已在非嵌套 macOS 同一最终候选上完成外部验证（`sandbox-exec` 真实强制，见 §0.7）；2026-11-30 外部验证与 2026-12-01 IRF 最终候选补证为非嵌套环境（`sandbox-exec` exit 0，见 §0.3/§5） |

> 运行前提：本环境 `node_modules` 的 pnpm store 元数据与当前 store 解析不一致，直接 `pnpm` 会触发交互式 purge 并失败。所有命令均以 `pnpm_config_verify_deps_before_run=false` 前缀运行（只禁用 pnpm 的运行前依赖检查，不改变任何构建/测试语义）。这是环境适配，不是仓库配置修改。


## 0. M7-IRF（2026-12-01）审查修复证据

统一环境：macOS 15.8 arm64；Node v24.18.0；pnpm 11.25.0；DSH 精确 `0.2.2-rc.5`；真实 headless Chrome；当前会话运行在 DSH 外层文件沙箱内（`workspace-write`），未取得非嵌套 OS Sandbox 强制的新鲜证据。所有 E3 都使用正式 `pnpm pack` Tarball 装入仓库外隔离 `DSH_HOME`，生产默认 `approvalBridge: hold` 来自安装包 `cordis.patch.yml`。

### 0.1 定点证据（E1/E2，本轮新鲜）

| 命令 | 覆盖 | 结果 |
| :--- | :--- | ---: |
| `CI=true node_modules/.bin/vitest run` | 全量 E1/E2（含 IRF 新增回归） | 60 files / 405 passed / 1 skipped |
| `vitest run tests/unit/m7-settings.spec.ts` | 部署默认来自原生配置、Session 快照跨重启、设置 namespace 与 bundle patch 行一致 | 4 passed |
| `vitest run tests/unit/m7-settings-catalog.spec.ts` | 未配置部署仍渲染原生模型目录；失效 provider 不造模型 | 3 passed |
| `vitest run tests/unit/m7-model-menu.spec.ts` | 两层菜单 id → 可信命令（Effort 独立、默认 Effort、Reset、拒绝/忽略） | 6 passed |
| `vitest run tests/unit/m7-recovery.spec.ts` | 观察值冻结、陈旧/离线拒绝确认、旧 Case 不绑定新 Case | 3 passed |
| `vitest run tests/unit/m7-stats.spec.ts` | 响应式重算、Lead 订阅、聚合+历史合并、coverage、缓存率加权、dispose | 18 passed |
| `vitest run tests/unit/m7-connection.spec.ts` | 首次未知/代际/同步围栏/探针超时/旧结果丢弃/引用计数/dispose | 19 passed |
| `vitest run tests/unit/m7-workbench.spec.ts` | Binding 替换、程序性收尾 vs 用户关闭、历史选择、偏好合并、dispose | 31 passed |
| `vitest run tests/native/m7-model-defaults.spec.ts` | 创建时冻结部署默认、Session 覆盖、Reset 复制默认、Sidekick 继承 | 3 passed |
| `vitest run tests/native/m7-archive.spec.ts` | 空闲域不报活动、归档后拒绝控制、stop-and-archive 走 Pause、unarchive 后投影清除 | 3 passed |
| `pnpm typecheck` / `oxlint` / `docs:check` / `compat:check` | 工程静态门禁 | 全部 exit 0（0 warning） |
| `CI=true pnpm verify:all` | 最终工作树全量门禁（lint、typecheck、build、test、smoke:compose 32/32、pack:check、types:packed 34 peers、smoke:packed）；提交前 2026-12-01 复跑 | **exit 0** |

### 0.2 正式 Packed E3（真实 Web Host + Chromium + 生产 Tarball）

| 场景 | 命令（统一前缀 `CI=true`） | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| allow（含真实 TCP transport 中断/恢复、操作事实、黄点、独立 Stop、Plan、统计、模型菜单、Handoff、设置页入口） | `node scripts/e2e/m7-web.mjs` | **71/71** | `evidence/m7/e2e-web/` |
| simple（无 Sidekick、无额外请求） | `M7_SCENARIO=simple node scripts/e2e/m7-web.mjs` | **23/23** | `evidence/m7/e2e-web-simple/` |
| deny（拒绝无副作用） | `M7_SCENARIO=deny node scripts/e2e/m7-web.mjs` | **52/52** | `evidence/m7/e2e-web-deny/` |
| stop（永久 Stop、无替代 Sidekick、无 marker） | `M7_SCENARIO=stop node scripts/e2e/m7-web.mjs` | **53/53** | `evidence/m7/e2e-web-stop/` |
| dual（双 Lead 隔离 + 真实重连） | `M7_SCENARIO=dual node scripts/e2e/m7-web.mjs` | **57/57** | `evidence/m7/e2e-web-dual/` |
| lifecycle（双 Batch：历史 Sidekick + 当前审批；历史选择器/返回当前/零请求） | `M7_SCENARIO=lifecycle node scripts/e2e/m7-web.mjs` | **57/57** | `evidence/m7/e2e-web-lifecycle/` |
| lead-approval（Lead 原生审批保持） | `M7_SCENARIO=lead-approval node scripts/e2e/m7-web.mjs` | **25/25** | `evidence/m7/e2e-web-lead-approval/` |
| nonfusion-approval（非 Fusion 原生审批保持） | `M7_SCENARIO=nonfusion-approval node scripts/e2e/m7-web.mjs` | **28/28** | `evidence/m7/e2e-web-nonfusion-approval/` |
| settings（E3-RF-02：原生插件设置页保存/刷新/Host 重启/新旧 Session 隔离/自动展开） | `M7_SCENARIO=settings node scripts/e2e/m7-web.mjs` | **52/52** | `evidence/m7/e2e-web-settings/` |
| menu（E3-RF-01：两层模型菜单、Role 分离、Model/Effort 独立生效、Reset、无全局项） | `M7_SCENARIO=menu node scripts/e2e/m7-web.mjs` | **45/45** | `evidence/m7/e2e-web-menu/` |
| stats（E3-RF-04：整体/分角色、历史合并、刷新前后一致、coverage） | `M7_SCENARIO=stats node scripts/e2e/m7-web.mjs` | **37/37** | `evidence/m7/e2e-web-stats/` |
| connection（E3-RF-05：真实断线/恢复、READY 门禁、不排队、计数不变） | `M7_SCENARIO=connection node scripts/e2e/m7-web.mjs` | **71/71** | `evidence/m7/e2e-web-connection/` |
| recovery（E3-RF-03：真实 Host 重启 + 持久 Case + 观察版本确认 + 二次重启保持） | `node scripts/e2e/m7-recovery.mjs` | **36/36** | `evidence/m7/recovery-web/` |

合计 **571/571**（12 个浏览器场景）＋ recovery 36/36 = **607/607**。所有场景的 `checks.json` 记录 packed Tarball SHA-256 `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 bytes，111 members）、隔离 `DSH_HOME`、Host PID 与逐项断言；`ui.json`/截图保留驱动观测。

> 提交后为保证“提交树 = 证据 artifact”，在 HEAD 上重新构建并重跑了全部 E3、生命周期、M6 控制与 Sandbox 证据（whitespace hook 删除的一个文件末尾空行使构建产物少 1 byte；无语义变化）；以下所有数字均为该最终 artifact 上的新鲜结果。

### 0.3 M6 控制回归（本轮在最终候选上重跑，E3）

| 场景 | 命令 | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| allow | `CI=true node scripts/e2e/m6-web.mjs` | 38/38 | `evidence/m6/e2e-web/` |
| deny | `M6_SCENARIO=deny` | 40/40 | `evidence/m6/e2e-web-deny/` |
| stop | `M6_SCENARIO=stop` | 40/40 | `evidence/m6/e2e-web-stop/` |
| pause | `M6_SCENARIO=pause` | 43/43 | `evidence/m6/e2e-web-pause/` |
| steer | `M6_SCENARIO=steer` | 38/38 | `evidence/m6/e2e-web-steer/` |
| stop-active | `M6_SCENARIO=stop-active` | 40/40 | `evidence/m6/e2e-web-stop-active/` |
| restart | `M6_SCENARIO=restart` | 41/41 | `evidence/m6/e2e-web-restart/` |
| sandbox（非嵌套 `workspace-write` + 一次 allow-once） | `M6_SCENARIO=sandbox` | 46/46 | `evidence/m6-s/sandbox-e2e/` |

sandbox 行于 2026-12-01 在非嵌套环境补跑（`sandbox-exec` 预检 exit 0），并已随全部证据在提交后的最终 artifact 上重跑；使用 Tarball `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 B / 111 members）与生产默认装配：`workspace-write` / `enforcement=full`；工作区内写入恰好一次；两次未授权越界写 `denied=true` + `Operation not permitted`；allow-once 精确执行一次；审批后越界写仍拒绝；durable approval `allowed` 且单一决策命令身份；domain 未 Stop、convergence settled；刷新前后 capture 与 Session 数不变。`sandbox-driver.json` 是独立 marker oracle。

### 0.4 生命周期专项（IRF-06，E3）

| 命令 | 覆盖 | 结果 | 证据目录 |
| :--- | :--- | ---: | :--- |
| `CI=true node scripts/e2e/m7-uninstall.mjs` | 既有 pending-approval 生命周期（未改动）+ 归档生命周期（E3-RF-07） | **149/149 passed + 1 NOT APPLICABLE** | `evidence/m7/uninstall-lifecycle/`（52/52）、`evidence/m7/archive-lifecycle/`（97/97 + 1 N/A） |

最终 artifact：`46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 bytes，111 members）。归档 pass 覆盖：plain archive 被 `fusion` 活动族拒绝并列出原因；stop-and-archive 使原生 archive set `false→true→false` 一次、审批 cancelled、activation uncertain、batch interrupted、域 paused、capture 3→3；运行中 `dsh plugin remove` 后同一 Host reload 无任何 Fusion DOM 且无遗留审批；无插件重启与重装重启保持 paused、不新开 Recovery case；归档中 banner 记为 N/A（rc.5 关闭归档视图），恢复后 2597 ms 内有界重发清除。

### 0.5 本轮发现并修复的真实产品缺陷（浏览器 E3 暴露）

| 缺陷 | 暴露场景 | 修复 | 回归 |
| :--- | :--- | :--- | :--- |
| 原生插件设置页模型下拉在未配置部署下为空（无法保存默认模型） | E3-RF-02 | `catalogSelectionOf` 用首个 provider 推导模型列表；显式未配置占位；选模型同时写入 provider | `tests/unit/m7-settings-catalog.spec.ts` 3 passed；E3-RF-02 复跑 52/52 |
| 模型菜单 Effort 选择被解析为模型默认（id 段数不符） | E3-RF-01 | 新 `menu.ts` 统一定义 id 构造/解析（Effort 5 段） | `tests/unit/m7-model-menu.spec.ts` 6 passed；E3-RF-01 复跑 45/45 |
| 离线/归档提示的 DOM hook 被原生 `Tag` 丢弃（不可观测） | E3-RF-05 | 提示改为携带 data 属性的 span 包裹 | E3-RF-05 复跑 71/71 |
| unarchive 后客户端保留陈旧 archived 投影（提示+控制禁用直到无关发布） | E3-RF-07 | Host 在 `workspace/session-unarchiving` 后有界重发投影（25/150ms，≤5 次，随插件清理） | `tests/native/m7-archive.spec.ts` 第 3 例 |

### 0.6 未执行 / 环境限制

- 非嵌套 macOS `workspace-write` OS 强制：已补证。2026-12-01 在同一最终候选上执行 `sandbox-exec` 预检（exit 0）与 `pnpm e2e:m6:sandbox` 46/46，见 §0.3；不再依赖 2026-11-30 历史证据的影响分析复用。
- G7-11 的 Session 删除：精确 rc.5 无删除操作（`api-session-controller` 无 delete、侧栏无删除项、`api-workspace-controller.delete` 只删 workspace 注册），记为 NOT APPLICABLE 并附上游依据。


### 0.7 M7 Final Closeout（2026-12-01，FC-01～07）

统一环境：macOS 15.8 arm64（Darwin 24.6.0）、Node v24.18.0、pnpm 11.25.0、DSH 精确 `0.2.2-rc.5`、真实 headless Google Chrome 158；本会话运行在外层 DSH 文件沙箱 `workspace-write`（嵌套）中。**最终候选**：Tarball SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`（439,745 bytes / 111 members），构建于当前工作树，`verify:all` 重建后 byte-identical。全部 E3 使用正式 `pnpm pack` Tarball 装入仓库外隔离 `DSH_HOME`，生产默认 `approvalBridge: hold` 来自安装包 `cordis.patch.yml`。

| 命令（统一前缀 `CI=true pnpm_config_verify_deps_before_run=false`） | 覆盖 | 结果 |
| :--- | :--- | ---: |
| `pnpm verify:all` | lint / typecheck / build / test / smoke:compose / pack:check / types:packed（34 peers, strict）/ smoke:packed | **exit 0**；vitest **64 files / 453 passed / 1 skipped**；smoke:compose 32/32 |
| `pnpm compat:check` | allowlist / peers / dev pin / installed tree | exit 0（一致） |
| `pnpm docs:check` | 文档结构 | 0 errors / 0 warnings |
| `node scripts/e2e/m7-web.mjs` 及 11 个 `M7_SCENARIO` | M7 正式 packed E3（真实 Web Host + Chromium） | **571/571**（allow 71、simple 23、deny 52、stop 53、dual 57、lifecycle 57、lead-approval 25、nonfusion-approval 28、settings 52、menu 45、stats 37、connection 71） |
| `node scripts/e2e/m7-recovery.mjs` | 真实 Host 重启 + 持久 Recovery | **36/36** |
| `node scripts/e2e/m7-uninstall.mjs` | pending-approval + archive 生命周期（含 FC-05 新增 10 项 Host 存活断言） | **159/159 + 1 NOT APPLICABLE**（pending 62、archive 97） |
| `FUSION_EXPECTED_SHA256=54542d06… node scripts/e2e/m7-closeout-lifecycle.mjs` | 活动长时工具在途直接 `dsh plugin remove` + 无插件重启 + 重装恢复 | **54/54** |
| `node scripts/e2e/m6-web.mjs` 及 6 个 `M6_SCENARIO` | M6 控制回归（真实 Web Host + Chromium） | **280/280**（allow 38、deny 40、stop 40、pause 43、steer 38、stop-active 40、restart 41） |
| `pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/unit/e2e-browser-lifecycle.spec.ts` | FC-07 进程级测试（真实 OS 进程 + 自写最小 DevTools 夹具） | **15 passed** |

合计 **820/820 + 1 NOT APPLICABLE** E3 检查（571 + 36 + 159 + 54）与 M6 **280/280**，全部 exit 0、串行执行；运行后测试拥有的 Chrome 残留 0、CDP 端点 0、DSH Host 残留 0，用户本机 Chrome 未受影响。证据目录：`evidence/m7/e2e-web*/`、`evidence/m7/recovery-web/`、`evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/`、`evidence/fc05/lifecycle/`、`evidence/m6/e2e-web*/`、`evidence/fc06/`（E3 日志与 `e3-summary.txt`）、`evidence/fc07/`（基线、3 轮测量、所有权矩阵、进程级测试证据）。

**FC-07 资源治理（E3，同口径 `pgrep -fl <唯一 profile>` + `footprint -p`）**：旧正常退出路径基线残留 10 个 Chrome 进程、footprint 187,572 KB、DevTools 端口开放、Profile 残留（`evidence/fc07/baseline/old-normal-exit-leak.json`）→ 新实现 Driver/Runner 正常、失败、中断（SIGTERM ×3 + SIGINT ×1）、强杀（Driver SIGKILL ×3 + 父 SIGKILL + reaper）清理后残留全部 **0**；3 轮代表性场景（m1-web 完整 E2E + Driver SIGKILL + Runner SIGTERM）每轮残留 0。测量口径与限制见 `docs/reference/m7-e2e-browser-resource-management.md`。

**外部验证（2026-12-01，非嵌套 macOS 15.8 arm64）**：

| 命令（统一前缀 `CI=true pnpm_config_verify_deps_before_run=false`） | 结果 | 证据 |
| :--- | :--- | :--- |
| `pnpm e2e:m6:sandbox` | **46/46，exit 0**；`workspace-write` / `enforcement=full`、两次越界写真实拒绝、一次 allow-once 精确执行、审批后越界仍拒绝、单一决策命令身份、刷新 7→7 / Session 2→2、Chrome 残留 0 | `evidence/m6-s/sandbox-e2e/` |
| `pnpm verify:all` | exit 0；64 files / 453 passed / 1 skipped；smoke:compose 32/32；pack 111 members；types:packed / smoke:packed 通过 | `evidence/fc06/external-2026-12-01/verify-all.log` |
| `pnpm pack`（重建前后各一次） | 同一 SHA-256 `54542d06…`（439,745 B / 111 members） | — |
| `pnpm e2e:m6` | 38/38，exit 0 | `evidence/m6/e2e-web/` |
| `pnpm e2e:m6:restart` | 41/41，exit 0（旧审批不可决议、不重放、零新增模型请求） | `evidence/m6/e2e-web-restart/` |
| `node scripts/e2e/m7-uninstall.mjs` | 159/159 + 1 NOT APPLICABLE，exit 0 | `evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/` |

环境预检：`sandbox-exec -p '(version 1)(allow default)' /usr/bin/true` exit 0；deny profile 写入 `/tmp` 返回 `Operation not permitted`，allow profile 成功。本机 macOS 无 `/bin/true`，任务书原命令以 `execvp()` 失败（exit 71），属环境二进制差异；profile 真实生效由 deny/allow 对照证明。候选身份：Tarball 两次 `pnpm pack` 一致；交接 patch 反向应用通过；`git diff` 实测 `080dba68…` 与 patch `2f3cd306…` 的差异仅为 5 个文档文件（产品源码一致）。详见验证报告 §15.9。

**仍保留的限制**：

- M1/M3 各 1 条自 `eec9770` 起即存在的 stale console 断言（产品现输出 `workspace services ready`），如实标注、未修改业务断言。
- 真实 Provider（E4）、Windows/Linux/SSH/WSL、M8/M9 未授权/未执行。


## 1. Implementation Preflight（E1/E2）

| 命令 | 覆盖 | 结果 |
| :--- | :--- | :--- |
| `pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/native/m7-sidekick-input-isolation.spec.ts tests/native/m7-sidekick-input.spec.ts` | PRE-01 双 Batch/历史/retained/Stop 后输入隔离 + 当前活动 Sidekick 整域撤回 | 3 passed |
| `pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/unit/m7-operation-facts.spec.ts` | PRE-02 Turn 边界/唯一候选/畸形参数/长敏感参数 | 5 passed |
| `pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/native/m7-approval-facts.spec.ts` | PRE-02 真实操作事实 ≠ 模型理由；allow-once 一次；不可重决 | 1 passed |
| `pnpm_config_verify_deps_before_run=false node_modules/.bin/vitest run tests/unit/m7-resource.spec.ts tests/unit/m7-projection-fold.spec.ts` | PRE-03 资源归属（当前/历史/普通子会话/伪造/错误 Lead）+ wire 旧记录归一化 | 7 + 4 passed |

## 2. M7-B～F 定点证据（E1/E2）

| 命令 | 覆盖 | 结果 |
| :--- | :--- | :--- |
| `vitest run tests/unit/m7-client-surfaces.spec.ts` | 连接门禁、状态措辞、统计折叠/缓存率/速率/缺失不造值 | 5 passed |
| `vitest run tests/unit/m7-settings.spec.ts` | Schema v10 迁移、全局默认持久化、Session 覆盖与重置隔离 | 1 passed |
| `vitest run tests/native/m7-model-defaults.spec.ts` | 新 Session 继承默认、既有 Session 不变、Session 覆盖、重置、Sidekick 默认 | 2 passed |
| `vitest run tests/unit/m7-client-projection.spec.ts tests/unit/m7-projection-fold.spec.ts` | 投影 version fence/旧字段归一化/畸形历史拒绝 | 4 + 4 passed |
| `vitest run tests/unit/sqlite.spec.ts` | v10 迁移与回滚、v8→v9→v10 | 13 passed |
| `pnpm_config_verify_deps_before_run=false pnpm test` | 全量 E1/E2 回归 | 见 §6 最终门禁 |

## 3. 正式 Packed E3（真实 Web Host + Chromium + 生产 Tarball）

统一前缀：`pnpm_config_verify_deps_before_run=false pnpm e2e:m7`（可加 `M7_SCENARIO=<场景>`）。

| 场景 | 命令 | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| allow（含真实 TCP transport 中断/恢复、操作事实、黄点、独立 Stop、Plan、统计、两层菜单、Handoff 卡片） | `pnpm e2e:m7` | **62/62** | `evidence/m7/e2e-web/` |
| simple（无 Sidekick、无额外请求） | `M7_SCENARIO=simple pnpm e2e:m7` | **23/23** | `evidence/m7/e2e-web-simple/` |
| lifecycle（双 Batch：历史 Sidekick + 当前审批；历史选择器/返回当前/零请求） | `M7_SCENARIO=lifecycle pnpm e2e:m7` | **58/58** | `evidence/m7/e2e-web-lifecycle/` |
| deny（拒绝无副作用） | `M7_SCENARIO=deny pnpm e2e:m7` | **53/53** | `evidence/m7/e2e-web-deny/` |
| stop（永久 Stop、无替代 Sidekick、无 marker） | `M7_SCENARIO=stop pnpm e2e:m7` | **54/54** | `evidence/m7/e2e-web-stop/` |
| dual（双 Lead 隔离 + 真实重连） | `M7_SCENARIO=dual pnpm e2e:m7` | **57/57** | `evidence/m7/e2e-web-dual/` |
| lead-approval（Lead 原生审批保持） | `M7_SCENARIO=lead-approval pnpm e2e:m7` | **25/25** | `evidence/m7/e2e-web-lead-approval/` |
| nonfusion-approval（非 Fusion 原生审批保持） | `M7_SCENARIO=nonfusion-approval pnpm e2e:m7` | **28/28** | `evidence/m7/e2e-web-nonfusion-approval/` |
| recovery（真实 Host 重启 + 持久 Case + 陈旧版本 + 合法确认） | `pnpm e2e:m7:recovery` | **20/20** | `evidence/m7/recovery-web/` |

合计 **380/380**。每个目录的 `checks.json` 记录逐项 label/结果、UI 观测（含 offline gating、history、plan、stats、handoff）、routes、capture 数、tarball 摘要、安装位置与数据库路径；`ui.json` 记录驱动原始观测与截图（`01-client-loaded.png` … `12b-returned-current.png`、`05c-transport-lost.png`）。

Artifact：`dsh-fusion-preset-0.0.0.tgz`，SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`，364,594 bytes，104 members。2026-11-30 外部验证在最终工作树（新增证据脚本与文档后）重新构建，SHA-256 仍完全一致。

## 4. M6 控制回归（本轮重跑，E3）

| 场景 | 命令 | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| pause | `M6_SCENARIO=pause pnpm e2e:m6` | **43/43** | `evidence/m6/e2e-web-pause/` |
| steer | `M6_SCENARIO=steer pnpm e2e:m6` | **38/38** | `evidence/m6/e2e-web-steer/` |
| stop-active | `M6_SCENARIO=stop-active pnpm e2e:m6` | **40/40** | `evidence/m6/e2e-web-stop-active/` |

## 5. 外部验证（2026-11-30，非嵌套 macOS）

M7 Implementation 当轮的外层嵌套沙箱阻塞（`sandbox_apply: Operation not permitted`，exit 71）已由非嵌套 macOS 15.8 arm64 环境补齐。产品代码未改；新增 `scripts/e2e/m7-uninstall.mjs` 作为生命周期证据驱动。

### 5.1 预检与候选一致性

| 命令 | 结果 |
| :--- | :--- |
| `/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny file-write*)' /bin/sh -c 'echo sandbox-ok'` | `sandbox-ok`，exit 0 |
| `env pnpm_config_verify_deps_before_run=false pnpm compat:check` | exit 0（精确 `0.2.2-rc.5`） |
| `env pnpm_config_verify_deps_before_run=false pnpm build` | exit 0 |
| `env pnpm_config_verify_deps_before_run=false node -e "…packTarball()…"` | SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`；364,594 B；104 members（与候选字节一致） |

### 5.2 G7-12 与副作用 oracle（E3）

| 场景 | 命令 | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| 原生 `workspace-write` 正负例 + 一次 allow-once | `M6_SCENARIO=sandbox pnpm e2e:m6`（即 `pnpm e2e:m6:sandbox`） | **46/46** | `evidence/m6-s/sandbox-e2e/` |
| deny 无副作用 | `M6_SCENARIO=deny pnpm e2e:m6` | **40/40** | `evidence/m6/e2e-web-deny/` |
| Stop 无副作用 | `M6_SCENARIO=stop pnpm e2e:m6` | **40/40** | `evidence/m6/e2e-web-stop/` |
| 旧审批不重放 | `M6_SCENARIO=restart pnpm e2e:m6` | **41/41** | `evidence/m6/e2e-web-restart/` |

关键事实：`sandbox.mode=workspace-write`、`enforcement=full`；工作区内写成功；两次未授权越界写 `denied=true` + `Operation not permitted`；审批后仅被授权 marker 精确写一次，后续越界写仍被拒绝；`sandbox-driver.json` 是独立 marker oracle。deny/Stop 均无 marker，restart 后旧审批不再提供且决议被拒绝（capture 3→3）。

### 5.3 卸载（`dsh plugin remove`）期间活动 Sidekick 生命周期（E3）

命令：`node scripts/e2e/m7-uninstall.mjs` → **52/52**，证据 `evidence/m7/uninstall-lifecycle/`。

| 阶段 | 证据 |
| :--- | :--- |
| A 待决审批 | `evidence/m7/uninstall-lifecycle/phase-a-pending/`（`domain.json`：approval `pending`、binding `live`、activation `started`、batch `active`；marker 不存在） |
| B 运行中移除 | `phase-b-removed/`（`remove.log` exit 0；Host 存活；capture 3→3；审批未改写；无残留进程） |
| C 无插件重启 | `phase-c-without-plugin/`（客户端正常加载；Fusion DOM 0；capture 3→3；旧审批仍 `pending`；marker 不存在） |
| D 重装 + Recovery | `phase-d-reinstalled/`（旧审批 `uncertain`；`recovery-…` Case `awaiting-user`；旧决议 refused；capture 3→3；无残留进程） |

汇总：`evidence/m7/uninstall-lifecycle/checks.json`（52/52）与 `summary.json`（四阶段数据库快照、marker、进程检查、Tarball 摘要）。

## 6. 最终工程门禁（本轮）

| 命令 | 结果 |
| :--- | :--- |
| `pnpm_config_verify_deps_before_run=false pnpm verify:all` | 见验证报告 §8（lint/typecheck/build/test/smoke:compose/pack:check/types:packed/smoke:packed） |
| `pnpm_config_verify_deps_before_run=false pnpm compat:check` | 见验证报告 §8 |
| `pnpm_config_verify_deps_before_run=false pnpm docs:check` | 见验证报告 §8 |
| `git diff --check` / `git status --short` | 见验证报告 §8 |
| 外部验证：`node --check scripts/e2e/m7-uninstall.mjs` | 通过 |
| 外部验证：`pnpm_config_verify_deps_before_run=false pnpm lint` | exit 0 |
| 外部验证：`pnpm_config_verify_deps_before_run=false pnpm docs:check` | 0 errors / 0 warnings |
| 外部验证：`git diff --check` | exit 0 |

## 7. 未执行

1. E4 真实 Provider、M8 跨平台、M9 阈值校准（未授权）。
2. 外部验证未重跑当轮 380/380 正式 packed E3；Tarball 字节一致且产品代码未改，该证据继续有效（见 [M7 验证报告 §9.5](./m7-verification-report.md)）。
