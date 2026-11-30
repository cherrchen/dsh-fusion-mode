# M7 Foundation 证据索引（FND-R）

> 对应验证报告：[m7-foundation-verification-report.md](./m7-foundation-verification-report.md)。证据等级沿用项目口径：E0 源码/公开接口；E1 单测/真实 SQLite/确定性竞态；E2 Native Testkit + Scripted Provider；E2P 真实 OS 进程；E3 真实 Host + 浏览器；E4 真实 Provider（未授权）。`/evidence/` 按 ADD §13 归档、不进提交；本索引是这些运行的可复现入口与结果记录。

## 1. 环境与门禁（2026-11-30 收尾）

| 项目 | 实测 |
| :--- | :--- |
| HEAD / 分支 | `33c0abacc82fcf8c5e000936439813e87339f45b` / `main`；继承上一轮未提交成果 |
| Node / pnpm | v24.18.0 / 11.25.0 |
| DSH / Cordis | 全部 `@deepseek-ai/dsh*` `0.2.2-rc.5`；Cordis `4.1.0` |
| 浏览器 | Playwright 缓存 Chromium，真实页面（CDP），headless:false 驱动 |
| Web Host | 真实 `@deepseek-ai/dsh` Web profile，临时 `DSH_HOME` + `dsh plugin add` 正式 Tarball |
| 非嵌套 Sandbox | 被测 DSH 进程无外层嵌套；DSH 原生 Sandbox 保持启用 |

| 门禁 | 结果 |
| :--- | :--- |
| `pnpm lint` | 0 errors / 0 warnings |
| `pnpm typecheck` | 四包通过 |
| `pnpm build` | exit 0；JS bundling + 模块化 DTS；heap 1536 MB |
| `pnpm test` | **42 文件，281 passed / 1 skipped** |
| `pnpm smoke` / `pnpm smoke:packed` | **32/32** composition checks；packed 工件通过 |
| `pnpm pack:check` | 通过（成员/导出/声明闭包） |
| `pnpm types:packed` | 291 KB Tarball + **27 peers**；`skipLibCheck:false` 严格消费者通过；负例 exit 1 |
| `pnpm compat:check` | allowlist / peers / dev pin / 实装树一致 |
| `pnpm docs:check` | 通过 |
| `git diff --check` | 通过 |
| `pnpm verify:all` | **exit 0** |

## 2. E3：M7 真实浏览器纵向原型

共同环境：真实 Web Host + Chromium + Scripted Provider + 生产默认 `approvalBridge: hold` + 临时 packed profile。驱动 `scripts/e2e/m7-web.mjs` → `drive-m7.mjs`。证据目录（gitignored）各有 `checks.json`、`driver.log`、逐步骤截图。

| 场景 | 入口 | 结果 | 证据目录 | 关键截图 |
| :--- | :--- | :--- | :--- | :--- |
| 默认 allow | `pnpm e2e:m7` | **34/34** | `evidence/m7/e2e-web` | `01-client-loaded.png`、`02-fusion-selected.png`、`03-task-sent.png`、`04-sidekick-pane.png`、`05-approval-pending.png`、`06-sidekick-and-files.png`、`07-sidekick-hidden.png`、`08-approval-decided.png`、`09-final.png` |
| deny | `pnpm e2e:m7:deny` | **32/32** | `evidence/m7/e2e-web-deny` | 同上（`08-approval-decided.png` 为拒绝） |
| Stop | `pnpm e2e:m7:stop` | **34/34** | `evidence/m7/e2e-web-stop` | 同上 |
| simple（无委派） | `pnpm e2e:m7:simple` | **19/19** | `evidence/m7/e2e-web-simple` | `01-client-loaded.png`、`03-task-sent.png`、`04-simple-final.png`、`10-after-refresh.png` |
| dual（双 Lead） | `pnpm e2e:m7:dual` | **36/36** | `evidence/m7/e2e-web-dual` | 同上（两个 Session 行/面板） |
| 重启 Recovery | `pnpm e2e:m7:recovery` | **18/18** | `evidence/m7/recovery-web` | `01-pending-before-restart.png`、`02-recovery-presented.png`、`03-stale-refused.png`、`04-recovery-confirmed.png` |

### 2.1 allow 的 34 项覆盖（节选）

- Hero：Fusion 可选；`fusion-sidekick` 不出现在 Hero roster。
- Sidekick pane：资源地址 `dsh-resource://fusionchat/...`；原生消息文本；只读 composer（无 textarea/contenteditable）；与原生 Files 同屏。
- 审批：真实 occurrence `approval_...`；Lead 行原生黄点出现；面板折叠后审批仍可决议；allow 后黄点消失；durable 状态 `allowed`；受控操作只执行一次（marker 内容正确）；正式 batch/global acceptance 2 条；恰好 1 个真实审批。
- 刷新：投影重建；刷新前后模型请求计数不变（0）。
- 模型菜单：两层（Lead/Sidekick）；模型列表来自真实 catalog。
- 无额外模型请求：除主会话与原生标题外无 Fusion 辅助请求。

### 2.2 deny / stop / simple / dual

- deny：durable `denied`；受控操作无 marker；无替换 Sidekick。
- stop：`stop_requested=1`、phase `stopped`；受控操作无 marker；`activations.length===1`（无替换）。
- simple：无 Sidekick pane；恰好 1 个会话请求；无 Fusion 辅助请求。
- dual：两个独立 Lead 投影/原生行，互不混合。

> 说明：最终驱动只接受 allow/deny/stop/simple/dual；早期探索性场景名会回落为 allow，未被本索引引用。控制生命周期的 Pause/Resume/Steering 证据来自 M6（§4），统计聚合证据来自 E2（§3）。

## 3. E1/E2：工程与原生 Testkit

| 证据 | 入口 | 覆盖 |
| :--- | :--- | :--- |
| 客户端投影 store | `tests/unit/m7-client-projection.spec.ts` | 接受新版本、拒绝旧帧、拒绝异域/异形、dispose 后停止 |
| Projection 生命周期 | `tests/native/m7-projection.spec.ts` | 初始订阅、增量、双 Lead 隔离、畸形记录忽略、同库重建、模型上下文零注入 |
| 同 Session 路由 | `tests/native/m7-routing.spec.ts` | 真实 Native Session：Lead 模型/Effort 与 Sidekick 模型切换，下一请求生效；在途工具不中断；新 Batch 用当前配置；v8 覆盖 |
| 统计聚合 | `tests/native/m7-stats.spec.ts` | 跨域不合并、缓存率用原始分子/分母、速率按活动角色 |
| PF-09/10/11/12/13 | `tests/native/m7-pf.spec.ts` | 双 occurrence、allow-once 一次、deny 无副作用、取消回执、Recovery Case |
| Recovery 发生实例/CAS 单测 | `tests/unit/m6-control.spec.ts`、`tests/native/m7-pf.spec.ts` | Case 复用/独立、缺失/陈旧/未来版本拒绝、确认保留 uncertain |
| Recovery 两次真实故障 | `node scripts/e2e/m7-recovery-crash.mjs` | **28/28**：四个真实 OS 进程、两次 SIGKILL、Case A/B、迟到确认拒绝、不重放 |
| PF 单测 | `tests/unit/m6-control.spec.ts`、`tests/unit/sqlite.spec.ts` | v7 迁移、occurrence、CAS/epoch、终态幂等、早到回执 |
| Detector | `tests/unit/m6-fallback.spec.ts`、`tests/native/m6-fallback.spec.ts` | 去重、成功重置、跨 scope 隔离、一次 nudge 不新增请求 |

## 4. M6 真实 Host 回归（除注明外本轮重新运行）

> M6 allow 36/36 与 restart 39/39 采用 FND-R 早段/上一轮归档的新鲜证据，收尾段未重跑；Stop 36/36 为 M6-Final 证据。

| 场景 | 入口 | 结果 | 证据目录 |
| :--- | :--- | :--- | :--- |
| 审批 allow | `pnpm e2e:m6` | 36/36 | `evidence/m6/e2e-web` |
| 审批 deny | `pnpm e2e:m6:deny` | 38/38 | `evidence/m6/e2e-web-deny` |
| Stop | `pnpm e2e:m6:stop` | （非本轮新鲜；M6-Final 36/36） | `evidence/m6/e2e-web-stop` |
| Stop during active tool | `pnpm e2e:m6:stop-active` | 38/38 | `evidence/m6/e2e-web-stop-active` |
| Pause/Resume | `pnpm e2e:m6:pause` | 38/38 | `evidence/m6/e2e-web-pause` |
| Steering | `pnpm e2e:m6:steer` | 36/36 | `evidence/m6/e2e-web-steer` |
| Restart | `pnpm e2e:m6:restart` | 39/39 | `evidence/m6/e2e-web-restart` |
| Abandon | `pnpm e2e:m6:abandon` | 36/36 | `evidence/m6/e2e-web-abandon` |
| SIGKILL crash | `pnpm e2e:m6:crash` | 11/11 | `evidence/m6/crash-recovery` |
| 非嵌套 Sandbox SEC | `pnpm e2e:m6:sandbox` | 44/44 | `evidence/m6-s/sandbox-e2e` |

Steer 本轮曾因 "previous generation has not converged" 失败；根因是 steering 的 correction turn 被误计入被撤回代际。修复后 `e2e:m6:steer` 36/36、stop-active 38/38、pause 38/38。

## 5. FND-R4 非嵌套 Sandbox（SEC-01～24）

```bash
pnpm e2e:m6:sandbox
```

结果 44/44，覆盖：配置事实（权限/可写根/审批通道/无静默降级）、写边界（工作区内成功、工作区外失败、路径逃逸/符号链接拒绝、拒绝后无后果）、真实审批（allow-once 一次、deny 无效果、allow-always 范围）、读取、真实工具/有界命令/失败退出/diff 归属、并行调用隔离、无宿主机密注入、无残留审批/未收敛 effect。被测 DSH 原生 Sandbox 真实执行；未使用 `danger-full-access` 替代强制测试。

## 6. PF-12 两次真实故障

| 证据 | 入口 | 结果 |
| :--- | :--- | :--- |
| 两次 SIGKILL（四个 OS 进程） | `node scripts/e2e/m7-recovery-crash.mjs` | 28/28（Case A/B、迟到拒绝、不重放） |
| E3 重启 Recovery | `pnpm e2e:m7:recovery` | 18/18 |
| M6 重启旧审批 | `pnpm e2e:m6:restart` | 39/39 |
| M6 crash | `pnpm e2e:m6:crash` | 11/11 |

## 7. 复现命令

```bash
# 工程门禁
pnpm verify:all
pnpm docs:check

# M7 E3（需真实 Chromium；scripts 使用真实 Web Host + 临时 profile）
pnpm e2e:m7          # allow 34/34
pnpm e2e:m7:deny     # 32/32
pnpm e2e:m7:stop     # 34/34
pnpm e2e:m7:simple   # 19/19
pnpm e2e:m7:dual     # 36/36
pnpm e2e:m7:recovery # 18/18

# M6 回归 / 安全
pnpm e2e:m6:deny
pnpm e2e:m6:pause
pnpm e2e:m6:steer
pnpm e2e:m6:stop-active
pnpm e2e:m6:restart
pnpm e2e:m6:abandon
pnpm e2e:m6:crash
pnpm e2e:m6:sandbox          # 非嵌套 44/44

# PF-12 进程级
node scripts/e2e/m7-recovery-crash.mjs   # 28/28 两次真实故障
```

## 8. 证据目录约定

- E3 每次运行在 `evidence/m7/<scenario>/` 与 `evidence/m6/<scenario>/` 写 `checks.json`、`driver.log`、截图。
- 截图至少包含 Hero、会话、Sidekick pane、审批、Files 同屏、隐藏/恢复、刷新后状态；Recovery 额外含重启前后与陈旧版本拒绝。
- `/evidence/` 按仓库约定不提交；本索引记录运行入口、结果与截图名称，报告记录断言与限制。

## 9. 未执行项

| 项目 | 状态 | 原因 |
| :--- | :--- | :--- |
| E4 真实 Provider | 未授权 / 未执行 | 本轮授权明确排除 |
| M8 Windows/Linux/SSH/WSL | 未执行 | 属 M8 |
| M9 Runtime 阈值校准 | 未执行 | 属 M9/OQ-025 |
| M7-B～G 正式 UI | 未开始 | Foundation 退出后停止，等待维护者审查 |
| G7 判定 | NOT RUN | 不在 Foundation 授权范围 |
