# M7 Implementation 证据索引（M7-B～G）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-EVIDENCE |
| 状态 | M7 Implementation（M7-B～G）可复现命令与原始证据目录；G7 判定见 [M7 验证报告](./m7-verification-report.md) |
| 基线 | `47c2c2d512e422a39bac6fa8749891512228e204`（`main`），本轮在同一工作树推进 |
| 环境 | macOS 15.8 arm64；Node v24.18.0；pnpm 11.25.0；DSH 精确 `0.2.2-rc.5`；真实 headless Chrome；M7 Implementation 当轮为外层 DSH 文件沙箱 workspace-write；**2026-11-30 外部验证为非嵌套环境（`sandbox-exec` exit 0，见 §5）** |

> 运行前提：本环境 `node_modules` 的 pnpm store 元数据与当前 store 解析不一致，直接 `pnpm` 会触发交互式 purge 并失败。所有命令均以 `pnpm_config_verify_deps_before_run=false` 前缀运行（只禁用 pnpm 的运行前依赖检查，不改变任何构建/测试语义）。这是环境适配，不是仓库配置修改。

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

Artifact：`dsh-fusion-mode-0.0.0.tgz`，SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`，364,594 bytes，104 members。2026-11-30 外部验证在最终工作树（新增证据脚本与文档后）重新构建，SHA-256 仍完全一致。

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
