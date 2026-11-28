# M3 证据索引

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M3 |
| 判定 | PASS WITH LIMITATIONS（G3） |
| 工作树 | 基于 `44ad63fec36d036a630ffebfbb750213bdfd2f1e` 的未提交 M3 变更（未 commit/push/tag） |
| DSH | 最低 `0.2.2-rc.1`；开发 Pin `0.2.2-rc.5`；本机安装 `0.2.2-rc.5` |
| 环境 | macOS；Node v24.18.0；pnpm 11.25.0；PTC 使用隔离临时环境的 `danger-full-access`（嵌套 seatbelt 限制） |
| 原始产物 | `evidence/m3/`（gitignored） |
| 报告 | [m3-verification-report.md](./m3-verification-report.md) |

## 运行清单

| Run ID | 层级 | 命令 | 结果 | 产物 |
| :--- | :--- | :--- | :--- | :--- |
| m3-baseline | E1 | `pnpm build && pnpm test` | 18 文件 110 passed / 1 skipped | `evidence/m3/baseline/` |
| m3-unit | E1 | `pnpm test` | 22 文件 135 passed / 1 skipped | 终端输出；用例见下 |
| m3-e2-native | E2 | `pnpm exec vitest run tests/native` | 22 passed（含 m3-chain 2、m3-safety 4、routing 3、handoff 4、approval 3、stop 2、ptc 2、fail-closed 2） | 终端输出 |
| m3-e2p-lock | E2P | `pnpm e2e:m3:lock` | 12/12 | `evidence/m3/pf-04-lock/run-*/summary.json` |
| m3-e2p-m2 | E2P | `pnpm e2e:m2` | 19/19 | `evidence/m3/e2e-m2.log`；`evidence/m2/g2-08-09/…` |
| m3-e3-m1 | E3 | `pnpm e2e:m1` | 全部检查通过（M1 回归；overlay/脚本按 M3 合同更新） | `evidence/m3/e2e-m1.log`；`evidence/m1/e3-web/` |
| m3-e3-web | E3 | `pnpm e2e:m3` | 52/52 检查通过 | `evidence/m3/e3-web/`（capture.jsonl、sessions.json、checks.json、web.log、截图）、`evidence/m3/e3-final.log` |
| m3-e3-headless | E3 | `pnpm e2e:m3:headless` | 33/33 检查通过（真实 Host，无 UI/浏览器） | `evidence/m3/e2e-headless/`（capture.jsonl、sessions.json、checks.json、driver-result.json、host.log）、`evidence/m3/e2e-headless.log` |
| m3-gates | 门禁 | 见验证报告 §7 | 见报告 | `evidence/m3/gates.log`、`evidence/m3/gates-final.log` |
| m3-final | 收尾 | `pnpm docs:check`、`git diff --check`、lint/typecheck/test | docs PASS、diff clean、135 passed / 1 skipped | 见验证报告 §11 |

## 关键断言（本索引摘要）

- E1：Schema v3 迁移与部分唯一索引；锁不可确认拒绝接管/陈旧接管/身份校验释放；Effect Dispatch 的 refused/failed/cancelled/uncertain 与 finalize+invoke 同步块；Handle Registry 新旧 Activation 隔离；同批多 Activation、终态不可恢复、旧 continuation 失效；Lead 身份/UserTask/重载拒绝。
- E2：两域同 rootCallId 隔离；同批 escalate→return→complete→rework→complete；新批次新 Session；简单任务无 Sidekick；选定 canary 进入目标、未选定不进入；无 Handoff 结束不伪造；独立路由与 Effort；PTC 取消与 Stop。
- E2P：并发首开单写者、半写锁拒绝、陈旧接管、错误归属释放、SIGKILL 恢复、正常重开；M2 跨进程恢复 19/19。
- E3：真实 Web Host 两个 Batch、两个 Sidekick Session（第一个 3 turns、第二个 1 turn）、4 Activation（2 fresh + 2 resume）全部 delivered、Handoff 时间线 `[delegate, escalate, return_to_batch, complete, rework, complete, delegate, complete]`、两 Batch/两 UserTask accepted、Sidekick binding ended、Effect 全 confirmed、刷新 0 请求 0 Session、Fusion 预设与 shipped presets 共存。

## 失败与限制

- E3 首次运行 5 项失败（第二个 Batch 的 batchId 捕获取了历史第一条、报告计数预期错误），修正 fixture 捕获语义与断言后 52/52 通过；失败日志保留于 `evidence/m3/e3-run.log`。
- M3 开始前的 M2 E2P 19/19 与 M1 E3 33/33 为历史证据；本轮均以当前 HEAD 重跑（M2 19/19、M1 全通过）。
- `pnpm build` 与 E3 并发运行会导致 bundle 竞态（M2 已记录）；本轮构建完成后再运行 E3。
- E4 真实 Provider 未授权未运行；Windows/Linux、SSH/WSL、multi-root、非嵌套 sandbox 强制路径未验证。
- 内置 `dsh headless` 应用拒绝 preset 会话；无 UI 证据使用 Web-profile 真实 Host 组合（见验证报告 §9/§11）。
