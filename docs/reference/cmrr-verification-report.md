# CMRR 验证报告

> 本报告是**实施方推荐判定**，不代表维护者已经签收。历史 M1～M7 报告中的 PASS 与测试数只作为
> 历史事实引用，不构成本轮新鲜证据。唯一追踪表见 [CMRR Finding Ledger](./cmrr-finding-ledger.md)，
> 证据位置见 [CMRR 证据索引](./cmrr-evidence-index.md)，跨模块不变量见
> [CMRR 跨模块不变量矩阵](./cmrr-cross-package-invariants.md)。
>
> **2026-12-01 外部专项复验更新**：非嵌套 Sandbox 46/46、E2P 与生命周期专项通过，候选身份
> 与 Tarball 字节一致；但外部复验发现 **EXTV-01**（仅剩 uncertain Activation 时恢复确认后
> `convergence` 被标为 `settled`），AUTH-01 因此重新打开，本报告 §8 的 CMRR 判定不能维持。
> 另确认 **EXTV-02** 是 E3 主场景的驱动选择器缺陷、不是产品缺失。完整记录见
> [CMRR 外部专项复验报告](./cmrr-external-validation-report.md)。

## 1. 基线与候选身份

| 项 | 值 |
|---|---|
| 审查基线 | 23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb |
| 审查后续文档提交 / 本轮实现基线 | 352c550958a7085694a236d4e5b413a301f248bf |
| 分支 | main（HEAD 与 origin/main 一致，未 commit / 未 push） |
| 审查基线 → HEAD 差异 | 8 个文件，全部为文档；产品源码、测试、构建输入未变（已核实） |
| 工作树 | 66 个条目（40 修改 + 26 新增），未提交 |
| 生产源码指纹 | b071ff16a036779b967c65cd39a183f8bc26b79d16706607829b9f1a444ce771（105 文件） |
| 测试驱动指纹 | 47ccc674a1254b7bcd691f0b8b18448b60753e1b0dbbf2dbf4d467b362b4b8e9（156 文件） |
| Lockfile SHA-256 | 9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f |
| 外部专项复验基线 Tarball | c190ae7c…（453,416 B / 113 members，EXTV-01 修复前） |
| 候选 Tarball SHA-256 | b7d2921e8785eeb8c65f1db7dc2a4de3fff6175a6f2bc7327d44d583040f69c9 |
| 候选大小 / 成员 | 453,439 bytes / 113 members |
| 环境 | macOS Darwin 24.6.0 arm64、Node v24.18.0、pnpm 11.25.0、DSH 精确 0.2.2-rc.5 |
| 外层 Sandbox | 本 Agent 运行在 DSH workspace-write、enforcement full 内；sandbox-exec 返回 sandbox_apply: Operation not permitted；/bin/ps 被禁止，pgrep 可用 |
| 版本 / Schema / Wire | v0.0.0 / SQLite v11（CMRR 迁移）/ Projection wire v2（无字段变化） |

## 2. Finding 处置

| 项 | 结果 |
|---|---|
| 合并后 Finding | 25 |
| 本轮范围 | 21 |
| 已修复并验证 | 21（AUTH-01～04、APR-01、EVD-01、PLAN-01～05、UI-DEF-01～05、ISO-01～02、RES-01～03） |
| 以合同反证排除 | 0 |
| 真实阻塞 | 0（产品层） |
| M8 延期 | 4（M8-DEBT-01～04，只登记） |

九份 Astra 原始反例全部在本轮处理：修复前 9/9 复现（基线 worktree 上 9/9 通过 = 观察到错误
行为），修复后同一批断言 9/9 失败 = 错误行为消失；其内容已转化为正式正确性回归，原始 spec 只
作为历史证据保留，不进入产品测试套件。见 evidence/cmrr/counterexample-reverse-control.md。

## 3. 新鲜证据（按层）

| 层 | 内容 | 结果 |
|---|---|---|
| E0 | 上游 rc.5 合同核实 | dsh-token-meter 的 wire: state => state.totals（扁平）；dsh-tool-bash 的 resolveWorkdir(modelWorkdir, sessionCwd)；dsh-working-directory 的 working-directory/change 事件与 workingDirectory 投影；subagents / approval 事件面 |
| E1 | 真实 SQLite / 单元回归 | 本轮新增 7 个 CMRR 单元 spec + 更新既有 spec |
| E2 | Native Testkit（真实 Agent / 审批 / 工具管线，脚本化 Provider） | 本轮新增 6 个 CMRR 原生 spec（cmrr-admission、cmrr-approval、cmrr-client、cmrr-isolation、cmrr-revocation、cmrr-teardown） |
| E2P | 跨进程 | 本轮未新增 E2P 场景；既有 pnpm e2e:m2（19/19）与 pnpm e2e:m5:lock（28/28）合同未变，属历史证据复用，本轮未重跑 |
| E3 | 真实 packed artifact + 真实 Web Host + 真实 Chromium | M7 simple 23/23；M6 pause 43/43；M7 主场景见 §4 |
| Native OS Sandbox | 非嵌套 workspace-write | **本环境不可执行**（嵌套 sandbox_apply: Operation not permitted），列入 External Validation |

### 3.1 全量单元 + 原生

    npx vitest run tests/unit tests/native
    Test Files  73 passed (73)
    Tests       486 passed (486)

### 3.2 工程门禁

    CI=true pnpm verify:all   → exit 0
      lint                    → 0 warnings, 0 errors（243 files）
      typecheck               → 4/4 packages Done
      build                   → 串行低内存构建 + 模块化声明装配
      test                    → 77 test files, 541 passed / 1 skipped
      smoke:compose           → 32 passed, 0 failed, 0 skipped
      pack:check              → the packed artifact is complete
      types:packed            → strict consumer type-check passed（skipLibCheck 关闭）
      smoke:packed            → the packed artifact passed the composition smoke

    pnpm compat:check         → allowlist / peerDependencies / dev pin / installed tree 一致
    pnpm docs:check           → 0 errors, 0 warnings
    git diff --check          → clean

与本轮历史候选对比：历史 Final Closeout 为 64 files / 453 passed / 1 skipped、packed E3 607/607；
本轮为 77 files / 541 passed / 1 skipped（新增 CMRR 回归）。两者不是同一候选，数字不可互换。

## 4. Packed E3 结果

全部场景都安装 `pnpm pack` 的候选 Tarball，在仓库外隔离 `DSH_HOME` 中运行真实 Web Host +
真实 Chromium；EXTV-01 / EXTV-02 修复后重跑。

| 场景 | 检查 | 结果 | 证据 |
|---|---|---|---|
| M7 simple（真实 packed + Web Host + Chromium） | 23 | **23/23 PASS** | `evidence/cmrr/e3-m7-simple.log` |
| M6 Pause/Resume（真实浏览器操作） | 43 | **43/43 PASS** | `evidence/cmrr/e3-m6-pause.log` |
| M7 main（allow + 双角色 + 计划 / 统计 / 菜单 / 连接 / 刷新） | 71 | **71/71 PASS**（EXTV-02 修复后） | `evidence/cmrr/e3-m7-full-postfix.log` |
| M7 deny | 52 | **52/52 PASS** | `evidence/cmrr/e3-m7-deny-postfix.log` |
| M7 stop | 53 | **53/53 PASS** | `evidence/cmrr/e3-m7-stop-postfix.log` |
| M7 dual | 57 | **57/57 PASS** | `evidence/cmrr/e3-m7-dual-postfix.log` |
| M7 recovery（真实 SIGTERM 重启 + Recovery 确认） | 36 | **36/36 PASS**（EXTV-01 修复后） | `evidence/cmrr/e3-m7-recovery-postfix.log` |

外部复验发现的两项已关闭：

- **EXTV-01（产品回归，AUTH-01）**：`confirmRecoveryTx` 恢复为同时统计 `uncertain` Effect 与
  `uncertain` Activation；Effect 转 `acknowledged` 后，activation-only 的 Case 仍保持
  `convergence=uncertain`。回归测试先失败（`expected 'settled' to be 'uncertain'`）后通过；
  E1 6/6、E2 恢复回归通过、packed E3 recovery 36/36。
- **EXTV-02（驱动缺陷，非产品）**：`scripts/e2e/drive-m7.mjs` 改用已有的
  `openModelMenu` / `openMenuSubmenu` 前缀路径打开角色子菜单；断言未改动，未降低 Oracle；
  主场景 71/71、deny 52/52、stop 53/53、dual 57/57。

M7 simple 的真实浏览器 UI 快照给出 UI-DEF-01 证据：新建域 controls 为
{`stop`:`disabled:false`,`pause`:`disabled:false`,`resume`:null}，即新域可 Pause、不可 Resume；
M6 pause 场景 43/43 覆盖 Pause → 收敛 → Resume 的真实点击链。

## 5. G1～G7 复验

| Gate | 本轮重点 | 判定 |
|---|---|---|
| G1 | 原生基础、角色身份、失败关闭 | REVERIFIED（AUTH-02 新增失败关闭证据） |
| G2 | 持久化、Recovery、幂等、事务 | REVERIFIED（AUTH-01、PLAN-05 v11 迁移） |
| G3 | Native Effect、Activation、生命周期 | REVERIFIED（AUTH-03 卸载围栏） |
| G4 | Evidence occurrence、归属与隔离 | REVERIFIED（EVD-01） |
| G5 | Plan / Batch / Task / Acceptance | REVERIFIED（PLAN-01～05） |
| G6 | 控制、审批、Runtime Revocation、Recovery | REVERIFIED（AUTH-01/04、APR-01） |
| G7 | 正式 Client、统计、交接、生命周期、资源门禁 | REVERIFIED（UI-DEF-01～05、ISO-01～02、RES-01～03），E3 见 §4 |

G7-01～12：G7-01 Fusion / 普通 Mode 隔离（ISO-01、AUTH-04 对照）REVERIFIED；G7-03 模型配置总体设计
保持已接受，实际模型统计修复（UI-DEF-04）REVERIFIED；G7-04 控制资格（UI-DEF-01）REVERIFIED；
G7-05 知情审批（APR-01）REVERIFIED；G7-06 保守 Recovery（AUTH-01）REVERIFIED；G7-07 Handoff 卡片
（UI-DEF-05）REVERIFIED；G7-08 Plan 权威状态（PLAN-01/02/04）REVERIFIED；G7-09 逐 Session 统计
（UI-DEF-02/03）REVERIFIED；G7-11 生命周期安全（AUTH-03）REVERIFIED；G7-12 工程 / 原生 Sandbox /
测试资源安全：工程门禁与测试资源所有权 REVERIFIED，**原生 Sandbox 待外部验证**。G7-10 及此前正确
实现只做必要受影响回归，不重新设计。精确 rc.5 无独立 Disable / Session Delete 的已接受限制不变
（G7-11 delete = NOT APPLICABLE）。

## 6. 安全专项结论

| 事实 | 证据 |
|---|---|
| Execution authority revoked | AUTH-04：注入 Pause 持久化失败后下一代工具零执行；DB 恢复后资格不恢复 |
| Native execution ended | AUTH-03：卸载时在途 start 收到 abort，invoke 零调用 |
| External effect observed | 未声称：未知原生效果保持未知，不伪造 settled |
| Durable outcome persisted | AUTH-01：Pause 已写 uncertain 后重启不被标成 settled |
| Outcome unknown | uncertain / acknowledged 语义分离；acknowledged 永不是 confirmed |
| Recovery acknowledged | 确认解决**决策**，不改变客观原生事实；二次重启不重复建 Case |
| Approval operation facts | APR-01：bash 真实 workdir、run_code program 与 sandbox scope；模型理由分离 |
| Stop 不可逆 | AUTH-01 与既有 Stop 回归：Stop 后无 Pause / Resume / Recovery |
| 双域 / 普通 Mode 隔离 | AUTH-04：另一 Fusion 域与普通 Agent 不受影响 |
| 首次绑定失败 | AUTH-02：无 durable identity 零执行；普通 Mode 对照执行 |

## 7. 剩余限制与外部验证

### 7.1 外部专项复验结果（2026-12-01）

外部 Agent 在非嵌套 macOS 环境完成了全部专项，发现的两项已修复并复验：

1. **非嵌套原生 Sandbox — PASS**：`pnpm e2e:m6:sandbox` **46/46**；真实 `workspace-write`、
   enforcement `full`、两个越界写被拒绝、一次 Allow-once 只放行一次、之后越界写仍被拒绝。
2. **Native OS enforcement 组合 — PASS**：同一 packed artifact 上 M6 stop 40/40、pause 43/43、
   restart 41/41、crash 11/11。
3. **E2P 跨进程 — PASS**：m2 19/19、m5:lock 33/33、m6:crash 11/11。
4. **生命周期中间阶段 — PASS**：pending-approval 卸载 62/62、archive 97/97 + 1 N/A、长时工具
   热卸载 54/54；卸载后副作用未发生、没有伪造 `settled`、没有新 Session/模型请求。
5. **WP-07 真实进程行为 — PASS**：自有进程 0 残留、外部进程 0 误清理，lease/profile 根为空，
   `reap-browsers.mjs` 扫描 0 个残留；失败 run 的恢复材料保留（并被用于 EXTV-01 证据）。
6. **EXTV-01（产品回归）— 已修复并复验**：修复后 packed E3 recovery **36/36**。
7. **EXTV-02（驱动缺陷）— 已修复并复验**：主场景 **71/71**，deny 52/52、stop 53/53、dual 57/57。

### 7.2 已接受 / 记录的限制（非阻塞）

- 未知原生效果的客观结果在用户确认后仍未知；不重放、不伪造。
- 进程身份「最终核验 → process.kill」之间无原子接口；只有复用 pid + 同秒 lstart + argv run 标记
  才可能误杀，代码已把该窗口降到最小并记录。
- v10 及更早的 task_progress 行无法证明原始 revision，重放回落当前头。
- 历史数据中可能存在的错误 accepted 状态不被迁移猜测；没有被自动重写。

## 8. 判定

    CMRR-A                       = PASS
    CMRR-B                       = PASS
    CMRR-C                       = PASS
    CMRR-D                       = PASS
    CMRR-E                       = PASS

    In-scope Findings            = 21/21 resolved（含 EXTV-01 修复后复验）
    M8 Deferred Findings         = 4/4 recorded

    CMRR Implementation          = COMPLETED
    CMRR Verification            = PASS（环境内 + 外部专项复验 + EXTV 修复复验）

    M7 Product Contract          = 实施方判定 PASS（待维护者最终签收）
    M7 Safety Contract           = 实施方判定 PASS（Recovery convergence 诚实性已修复复验）

    M7 Maintainer Acceptance     = PENDING FINAL REVIEW
    M8 Readiness                 = READY AFTER MAINTAINER ACCEPTANCE
    Release Readiness            = NOT READY（M8/M9 独立范围）

    External Validation Required = NO（已完成；EXTV-01 / EXTV-02 已关闭）
    Commit Readiness             = READY WITH CONDITIONS（待维护者授权 commit）

实施方推荐：维护者签收 M1～M7 并批准 M8 准入。本节不是维护者决定。
