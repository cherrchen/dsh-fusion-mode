# M6 证据索引

> 记录 M6（用户控制、独立审批与 Runtime 兜底）、M6-R（低内存构建）、M6-S（非嵌套 Sandbox 安全专项）与 M6-Final（兼容基线与最终验收）的证据位置、复现命令与判定边界。M1～M5 的 evidence 目录不被覆盖。

## 1. 运行元数据

| 项 | 值 |
| :--- | :--- |
| Run ID | `m6-final-2026-11-29` |
| 参考 HEAD | `1834104c3e33acdb0742983950079de7cd710c72`（工作树含 M6/M6-R/M6-S/M6-Final 未提交差异） |
| DSH 合同 | 最低支持版本、开发 Pin、正式 allowlist 均为 `0.2.2-rc.5` |
| 项目版本 | `v0.0.0` |
| Node / pnpm | `v24.18.0` / `11.25.0` |
| 平台 | macOS arm64；真实 Chrome（CDP）；M6-S 为非嵌套 Seatbelt 环境 |
| 证据级别 | E1（领域单测 + 真实 SQLite）、E2（真实 Native Testkit）、E2P（真实跨进程锁 / 真实 OS 进程崩溃）、E3（真实 Web Host + 真实浏览器 + Scripted Provider） |

## 2. M6-Final 新鲜证据

| 路径 | 内容 | 级别 / 结果 |
| :--- | :--- | :--- |
| `evidence/m6-final/compat-check.log` | `pnpm compat:check`：allowlist/minimum/dev pin/installed tree 全为 rc.5 | 工程门禁，exit 0 |
| `evidence/m6-final/ci-release-axis.txt` | `node scripts/list-dsh-releases.mjs` 输出 `["0.2.2-rc.5"]` | CI 合同 |
| `evidence/m6-final/unit/focused-tests.log` | compat、审批策略来源负例、非 Fusion 原生审批对照的聚焦测试首轮记录 | E1/E2 |
| `evidence/m6-final/compat-spec.log` | compat spec 复跑，含 rc.1～rc.4 显式拒绝断言 | E1 |
| `evidence/m6-final/gates/verify-all.log` | 本轮新产物完整 `pnpm verify:all` | **exit 0；37 文件，252 passed / 1 skipped；compose 32/32；pack/types/packed smoke 通过** |
| `evidence/m6-final/allow/` + `allow-driver.log` | 新鲜真实 Web Approval Allow | E3 **36/36** |
| `evidence/m6-final/deny/` + `deny-driver.log` | 新鲜真实 Web Approval Deny | E3 **38/38** |
| `evidence/m6-final/restart/` + `restart-driver.log` | 新鲜真实 Host 重启后旧 Approval 确定性拒绝 | E3 **39/39** |
| `evidence/m6-final/restart-attempt1-navigation-fixed-stale-transcript/` | 驱动修正后的首轮诊断：命令已明确拒绝，但断言误把 transcript 历史 ID 当作当前 pending；保留为调试证据，不作为失败产品证据 | 诊断 |
| `evidence/m6-final/docs-check.log` | 文档结构与链接检查 | 工程门禁，exit 0 |

## 3. M6-S 原生安全专项（保留并继续有效）

M6-Final 未修改生产 Sandbox、权限继承、原生审批结算或工具执行资格路径，因此以下非嵌套安全证据继续适用于当前工作树。

| 路径 | 内容 | 结果 |
| :--- | :--- | :--- |
| `evidence/m6-s/environment/`、`sandbox-preflight/` | macOS Seatbelt 预检：允许写成功、越界写 `Operation not permitted`、无 danger fallback | PASS |
| `evidence/m6-s/sandbox-e2e/` | 原生 `workspace-write` E3：工作区内成功、授权前后越界写均拒绝、一次审批精确放行一次 | **44/44** |
| `evidence/m6-s/pause-resume/` | Pause 后真实业务恢复：同 UserTask/Batch/Sidekick，新 resume Activation，正式验收 | **41/41** |
| `evidence/m6-s/approval-recovery/` | M6-S Host restart 场景；M6-Final 已在 `evidence/m6-final/restart/` 用修正驱动新鲜重跑 | **39/39** |
| `evidence/m6-s/approval-deny/` | M6-S deny 回归；M6-Final 已新鲜重跑 | **38/38** |
| `evidence/m6-s/regression-verify-all-final.log` | M6-S 阶段最终 `verify:all` | exit 0；35 文件，249 passed / 1 skipped |
| `evidence/m6-s/compatibility/npm-peer-matrix.json` | rc.1～rc.5 发布事实核验；是 ADR-0033 的输入事实之一 | E0 |

## 4. M6 与 M6-R 既有证据（保留）

| 路径 / 入口 | 内容 | 结果 |
| :--- | :--- | :--- |
| `tests/unit/m6-control.spec.ts` | Stop/Pause/Steering/审批 CAS/Recovery 确认 | E1 |
| `tests/unit/m6-fallback.spec.ts` | 等价失败、故障分类、Forced Handoff、防震荡 | E1 |
| `tests/native/m6-fallback.spec.ts` | Runtime fallback 真实 testkit 接线 | E2 |
| `tests/native/m6-recovery.spec.ts` | sent-without-receipt 崩溃态恢复 | E2 |
| `tests/native/m6-pf08.spec.ts` | 非 Fusion PTC 事件不进入 Fusion 证据流 | E2 |
| `tests/unit/m6-approval-policy.spec.ts` | M6-Final 新增：用户来源/缺失来源/非 never 均不提升审批策略 | E1 |
| `tests/native/m6-nonfusion-approval.spec.ts` | M6-Final 新增：普通 Session 原生审批不被 Fusion 接管或记录 | E2 |
| `evidence/m6/e2e-web/` | M6 原始真实 Web approval allow | 36/36 |
| `evidence/m6/e2e-web-stop/` | 审批待决 Stop | 38/38 |
| `evidence/m6/e2e-web-steer/` | 用户纠正 Steering | 36/36 |
| `evidence/m6/e2e-web-stop-active/` | 活跃 PTC 执行期间 Stop | 38/38 |
| `evidence/m6/e2e-web-abandon/` | 废弃旧 Batch + 新 Sidekick 替代 | 36/36 |
| `evidence/m6/crash-recovery/` | 真实 SIGKILL 崩溃恢复 | 11/11 |
| `evidence/m6/build/` | M6-R 低内存构建实测：冷构建 4.29s、峰值 RSS 391MB、66 个 `.d.ts`、Tarball 231KB | PASS |

## 5. 复现命令

```bash
# 工程合同
pnpm compat:check
pnpm verify:all
pnpm docs:check

# M6-Final 新鲜 E3（Evidence 路径可用 DSH_FUSION_E2E_EVIDENCE 重定向）
node scripts/e2e/m6-web.mjs
M6_SCENARIO=deny node scripts/e2e/m6-web.mjs
M6_SCENARIO=restart node scripts/e2e/m6-web.mjs

# 其他 M6 场景
M6_SCENARIO=stop node scripts/e2e/m6-web.mjs
M6_SCENARIO=steer node scripts/e2e/m6-web.mjs
M6_SCENARIO=pause node scripts/e2e/m6-web.mjs
M6_SCENARIO=stop-active node scripts/e2e/m6-web.mjs
M6_SCENARIO=abandon node scripts/e2e/m6-web.mjs
M6_SCENARIO=sandbox node scripts/e2e/m6-web.mjs
node scripts/e2e/m6-crash-recovery.mjs
```

E3 依赖本机 Chrome/CDP 与构建产物；脚本在失败时仍写出 Host 日志、截图、数据库导出与检查 JSON。

## 6. 关键事实（可直接从证据核验）

- Approval allow：marker 精确一次，`approvals.state='allowed'`，`decision_command_id` 指向唯一可信控制命令。
- Approval deny：marker 未写，`approvals.state='denied'`，Batch 保持 `awaiting-review`，无 acceptance。
- Restart：重启后 `/fusion approve <old-id>` 返回明确拒绝；持久行为 `uncertain`；`pendingApprovals=none`；capture 前后均为 3，无新模型请求。
- 非 Fusion 对照：原生 answerer 收到并结算普通 Session 审批；Fusion SQLite 中 approvals/runtime_interventions/tool_evidence/control_commands 均为 0。
- 兼容性：`tests/compat.spec.ts` 显式断言 rc.1～rc.4 在 strict 合同下均为 `unsupported`。

## 7. 未作为本轮证据的项

| 项 | 状态 | 影响 |
| :--- | :--- | :--- |
| Windows/Linux/SSH/WSL Sandbox | 未运行 | M8 限制 |
| 正式审批/恢复 UI | 未实现 | M7 范围，不影响 M6 安全合同 |
| 真实模型质量、误报率、阈值校准 | 未授权/未运行 | M9/OQ-025 限制 |
| 真实 Provider E4 | 未授权/未运行 | 不是 G6 阻塞项 |
| M1～M5 全部历史 E3 机械重跑 | 本轮未重复 | 本轮未修改其生产路径；沿用 M6-R/M6-S 既有回归证据，不表述为本轮新鲜通过 |
