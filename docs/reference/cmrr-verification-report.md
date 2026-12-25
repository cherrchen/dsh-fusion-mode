# CMRR 验证报告

> **2026-12-03 正式签收**见 [§10.4 M1～M7 维护者最终签收](#104-维护者最终签收)。§1～10.3 按阶段保留实施方判定、当时的候选与实测结果。
>
> Finding 的唯一追踪表见 [CMRR Finding Ledger](./cmrr-finding-ledger.md)，原始材料见 [CMRR 证据索引](./cmrr-evidence-index.md)，跨模块不变量见 [CMRR 跨模块不变量矩阵](./cmrr-cross-package-invariants.md)。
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

## 9. CMRR-CC 合同闭合复核

### A. 执行摘要

这是 CMRR 合同整改，不是新里程碑。F1～F10、R02-C、R05 的实施方定点判定见 Ledger；最终产物通过工程门禁、16 个 Packed 场景和非嵌套 macOS 原生 Sandbox。交付维护者复核，不代表 M1～M7 已签收或 M8 已准入。四项 M8 技术债仍按原处置；本节分别标明定点、新鲜、历史和未执行证据。

### B. Finding Closure Matrix

逐项原 Finding、反例、根因、合同、实现、回归、组合、Gate、判定和限制见 [唯一 Finding Ledger](./cmrr-finding-ledger.md#cmrr-cc-合同闭合复核2026-12-02)。

### C. Recovery 与执行权威

[恢复/执行权威设计](../architecture/cmrr-cc-recovery-authority.md) 以 `effective`、`sent` 和未确认 `uncertain` 的实际集合准入。一个历史 Case 无显式 ID 就不授权任何未知事实；同一发生实例可复用 open Case，后来发现的新事实需要自己的 Case。原生结束可把 Activation 标为 `cancelled`，这不撤销外部 Effect；用户确认不把未知变成原生成功。E1 实际关闭并重开 SQLite 检验仅 Activation 未知、两类并存、再次重启不重复开 Case、后续新一轮合法 Pause→Resume 以及永久 Stop。测试不把协调器的收敛通知当作外部模型运行。

F7 E2 中存储恢复但进程仍撤权：Resume 不在 `legalActions`，可信命令返回失败，零新 Interrupt、Effect、模型请求。已提交但未到送达 seam 的 Effect 记已知未发送；已经发布但无回执仍未知，命令不报告成功也不重放。R05 的 Native Testkit 阳性保留正常同 Session Resume；拒绝路径中，真实追加直接输入即使退休写失败也不会进入模型请求。冷读已添加未信任消息的 Session 时，对照确认的初始消息 ID，拒送、精确退休，不新建 Sidekick；另一个 Lead 正常。

### D. Plan、Acceptance 与历史库

末轮 `cmrr-plan` 核实了 A→B→A 不准旧批次发出 Activation/Effect，按现行修订重新冻结后才准委派；可审计的过期实施不再投影为当前实施；全局失败→通过后重放失败，返回原结论且无新增验收或 Effect。

[任务与证据资格设计](../architecture/cmrr-cc-plan-acceptance.md) 区分任务 ID、状态 revision 和语义世代。旧实现不会跨世代；Lead 单任务能在批次未闭合时独立验收；相反依赖必须先完成正式批次验收。依赖递归判断当前资格，冻结批次不跟随 Plan 改写，同批允许原子验收，最终交付仍需要全局合格结论。真实 PTC/Git 的 Lead-only E2 中，核验工作记录在精确 Lead/用户任务上，随后分别产生 `task` 与 `global`，无 Batch、Activation 或 Sidekick 请求。

原始 `v10-h3.sqlite` 和 `v10-replay.sqlite` 用独立副本打开，首次应用 `[11,12]`，再次打开不迁移；原件 SHA-256 未变。H3 历史状态仍是 `accepted`，现行投影为 `pending`，新全局验收因 T1/T2 当前不合格被拒，旧结论不变。原 replay 头为 3，但同操作重放是 `running`, `revision: null`, `revisionSource: historical-unprovable`；改 payload 冲突，Progress/Effect 不增加。旧写入得到的 2 有历史日志佐证，不等于该数据库自己可证明 2。无工具证据要求且有可复核解释、不可变快照与当前依赖的历史通过有 E1 正向对照；旧因果不明的 evidence 不获得正向资格。

### E. Approval、Evidence 与 Handoff

- 审批只在完整实际操作可见时允许 Host 作 allow-once 决定；不可完整展示仍可 Deny/Stop。完整性、scope、有效 workdir、操作指纹和观察 token 不由模型理由代替。原生 held ask 的 E2 反例中，命令和直接入口均拒绝批准，Deny 成功，工具 body 执行计数为零。
- 结果只归唯一匹配的原生 occurrence。歧义和 result-first 原始事实仍可查看，但不能当当前验收证据。Call 时记录的任务/Plan 事实不由晚到 Result 改写；明确区分 Lead 工作、当前批次的 Sidekick 工作及全局集成。
- `delegate`、`escalate`、`return_to_batch`、`complete`、`rework`、`interrupt`、`forced` 共用展示对账。F8 的实际补偿测试针对 delivered Interrupt：展示失败时零卡，修复后同 ID/phase 一卡，反复同步后仍是 2 个原生请求、1 个已确认 Interrupt Effect；已 append 后再抛异常的分支保留原有 `committed`/`delivered` 各一条。不把七类映射等同于七类均取得新鲜故障注入。

### F. 资源所有权

Parent Runner 持有 Browser、RunContext 和 Lease。Profile 参数按 argv 边界和完整路径比较；信号前重核实例、依据和归属，不用同名前缀或裸 PID。若组为空仍有已知或身份不明的监听者、原 CDP 路径仍可达或退出不能证明，保持非 clean 并保留 lease/profile。S24～S31、S33 和 Host 生命周期的信号观测使用受控 fixture，不能当作向无关真实进程发过信号。S32 单独检验 Darwin 可读当前进程强实例身份。真实资源的结论仅及各 Run 的观测范围，不做全机推论。

独立对账最终产物的 17 份 `browser-run.json`：29 份 Browser report 均记录主实例退出、进程组空、端点释放、profile/lease 删除、可枚举、无已知残留及待核实 PID；对应 Run 与 Chrome profile 路径均已不存在，隔离的 registry/chrome 根为空。Host 的正常 `stopHost` 仅证明所属进程/监听端口释放，不提前删除仍用于重启或取证的 DSH Home；不以全机扫描或清理测试证据目录替代联合证明。

### G. 测试与门禁证据

| 层 | 证据 |
| --- | --- |
| 原始 Closure Oracle | 固定 `0451b4ea` 的独立 Oracle 及 v10 生成日志原样保留；其中的通过表示观察到预期反例，不是候选通过。F4/F6 在原始 v10 副本上有本轮独立正向断言，其余以正式正确性回归与实际状态观察判定 |
| E1/E2 | 最终 `CI=true pnpm verify:all` exit 0：77 文件，589 passed / 1 skipped；含真实 SQLite 与 Native Testkit。Compose smoke 32/32；正式构建、pack、strict packed types、packed smoke 通过 |
| 兼容 | 精确 DSH `0.2.2-rc.5`；开发 pin、允许列表、peer、lockfile、真实安装树一致；Node v24.18.0，Darwin arm64。未扩大支持版本 |
| E2P | 本轮前置候选 M2 19/19、M5 锁 33/33（含故障恢复后的 v12）、M6 crash 11/11；末轮只改 Plan/验收准入及重放，不改这些跨进程合同，未重复执行这三项 |
| Packed E3 | M7 主场景 71/71、deny 52/52、stop 53/53、simple 23/23、dual 57/57、Lead 原生审批 25/25、非 Fusion 原生审批 28/28、menu 45/45、stats 37/37、connection 71/71 |
| Packed E3（其余场景） | Recovery 36/36、M6 Pause 43/43、settings 52/52、长工具 lifecycle 54/54、uninstall/archive 159/159 + 1 N/A；全部安装最终 SHA-256 的 Tarball |
| Native OS Sandbox | 最终产物，非嵌套 macOS `workspace-write` 46/46：两次未授权外部写入被拒，仅一次独立授权命中，授权不延续；拒绝靶点不在 workspace 或任一可写临时根 |

实测发现原 Runner 把普通 Host stop 当成最终清理，过早删除重启依赖的 Profile 或尚待读取的 SQLite/日志；保留原失败日志。修复在 `RunContext.stopHost` 恢复默认保留 DSH Home，继续要求显式许可、进程退出和端口联合证明才删除注册路径；H11 实际停止、重启并最终显式清理一个测试 Host。另一次 OS Sandbox 在 `/tmp` 误把上游允许写的临时根内路径作为拒绝靶点，43/46 是无效布置，不是通过也不是产品绕过；保留该记录并在非临时卷用原命令重验。

| 门槛 | 本轮直接证据与历史复用边界 |
| --- | --- |
| G1 | 新鲜 compose/packed smoke、Native Testkit 与主 E3；其余历史 M1 细目未全量逐项重跑 |
| G2 | 新鲜原 v10→v12/真实 SQLite、M2 19/19、M6 crash、F1/F6；存储恢复、真实未知状态不重放 |
| G3 | `m3-chain`、R05 live/cold、恢复生命周期及实际 E3 请求；M3 独立全套 E3 未重跑 |
| G4 | E1 原生事件因果、歧义与历史拒绝、E2 真 PTC 读取及验收；M4 独立全套 E3 未重跑 |
| G5 | E1 混合依赖、正式内容和 v10 样本、E2 两批及 Lead-only 真 Git/Oracle、E2P 单写者；混合计划没有独立 Packed 浏览器全拓扑重跑 |
| G6 | E1/E2 Stop/Pause/Recovery/审批准入，E2P crash、E3 Pause、Stop、allow/deny；OS 强制见本节独立条目 |
| G7-01～03 | 新鲜 main/simple/dual/menu/settings、R05 和 E2 routing；保留历史其他尺寸、导航细项作为历史证据 |
| G7-04～06 | 新鲜 M6 Pause、M7 Stop/审批/Recovery、多域/撤权及未知事实；未将原生命令的 Pause/Resume 测试表述成两个紧凑按钮的独立 E3 |
| G7-07 | F8 E2 原生事件与请求精确对账、同一 Tarball 的 E3 主链；未运行七类各自的独立 Packed 展示故障注入 |
| G7-08～10 | E1/E2 资格与只读状态，实际 E3 main/stats/connection/dual 的统计、重连与无重放 |
| G7-11 | 新鲜 closeout 54/54、uninstall/archive 159/159、packed smoke；rc.5 独立删除能力仍 1 N/A |
| G7-12 | 工程门禁、精确兼容、受影响 E2P、真实实例与清理对账；OS 强制必须以同产物非嵌套运行判断 |

没有执行 E4、正式跨平台 Sandbox、真实模型阈值校准或旧矩阵重跑。Closure Review 当时观测到固定基线远端汇总为 failure、macOS job 为 cancelled；提交前复核时，基线的 [CI run 46674840511](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/46674840511) 已显示完成且全部 job 成功。两个时间点都不是新候选的 CI，也未修改 CI 矩阵。

### H. 候选身份

| 字段 | 值 |
| --- | --- |
| 原始双路 Review / CMRR 起点 / Closure Review | `23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb` / `352c550958a7085694a236d4e5b413a301f248bf` / `0451b4ea47c9dd6f2682c0711d2abadb9f888721` |
| Production source SHA-256（106 文件） | `90a881c317b8d87a860e3cd0a0ab869c977aec26e59fb807be407c2eb6137395` |
| Test harness SHA-256（157 文件） | `a86dae1294834c11719e069c5d6c19862df1ca08207bfe7d2dadd98b64cf0b12` |
| Lockfile SHA-256 | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f` |
| Tarball SHA-256 | `f6dddcfad01f870dfba619c7a30edc4e0ef7cf10276c819c460975c984f0c3d0` |
| Tarball / 版本 | 475,372 bytes / 114 members；`v0.0.0` 未发布 |
| Schema / Wire / Handoff | SQLite v12 单调迁移 / Projection v2 / Handoff schema v1 |

指纹输入是 Git 跟踪及未忽略的现存文件：生产源为 `packages/` 除包 `lib/`、`dist/`；测试为 `tests/`、`scripts/`、`vitest.config.ts`、`tsconfig.base.json`。排序后逐行拼接 `<文件 SHA-256><两个空格><相对路径><LF>` 并再次 SHA-256。不包含报告及忽略的 evidence。

### I. 工作树

候选冻结时，本地 `HEAD`、`origin/main` 及远端 `refs/heads/main` 均是固定 Closure Review SHA。最终提交前工作树含 43 个修改、5 个新增、零删除；保留既有改动，无新依赖，无上游、CI 矩阵、版本、发布行为修改。资源治理与其 fixture 独立提交；共享运行时、v12 数据合同、工具接口、相关回归及闭环文档作为一个整体提交。

### J. 外部专项复验

当前 macOS 非嵌套专项已在最终产物上取得新鲜证据；不另发 Sandbox 复验 Prompt。未逐项重跑的历史细目和延期平台见 G 节。为方便另一位维护者核验，最终日志和可重建身份见[证据索引](./cmrr-evidence-index.md#cmrr-cc-最终候选证据)。

### K. 提交前定点复核

源码、测试驱动、锁文件与最终 Tarball 指纹重新比对一致；本轮未更改已冻结的生产或测试输入。前置 E2P 与最终生产源的差异仅在协调器的计划投影、冻结批次准入与验收重放；未触及锁、恢复、Sidekick 历史或原生派发。因此前置全套 E2P 不视为最终产物重跑；以下独立 OS 进程补证使用最终候选源码的隔离镜像及受控合成 fixture，不计入 Packed 场景数。

- F1：一个进程生成已持久 Pause、仅 Activation 未知的 SQLite 状态，另一进程恢复；案例只列该 Activation、无未知 Effect、拒绝旧 Resume。重开复用原 Case；确认不改变客观未知，随后新的合法暂停与 Resume 可完成。最终 Packed Recovery 36/36 另证真实 Host 重启与 EXTV-01；EXTV-02 的真实模型菜单回归保持通过。
- R05：第一次补证误期待启动后绑定仍为 retained；保留失败日志。恢复按设计把旧绑定收为 ended，保留批次审计状态。独立两进程复核确认同批返回被拒，无新增 Activation 或 Effect；原生直接打开时重新从自己的持久历史识别并隔离，Sidekick 请求与替代绑定均为零，普通 Session 请求仍正常。原 E2 另证同一 Host 冷加载时的精确失败原因和合法同 Session Resume。
- v11→v12：向迁移日志写入注入错误（五个 ALTER 后），回滚后版本、列与历史任务进度不变；撤除注入后只迁移一次，原任务 revision 7 保留，未补造内容世代。v10 原始历史样本结果见本节 D。

实施方结论：CMRR-CC Implementation = COMPLETED；CMRR-CC Verification = PASS（本轮合同与定点证据范围）；M7 Maintainer Acceptance = PENDING FINAL REVIEW；M8 Readiness = READY AFTER MAINTAINER ACCEPTANCE；Release Readiness = NOT READY。

## 10. CMRR-CC-TC 定点合同与最终候选

本节保留各阶段实测及原候选限制。三项外部验证结论见 [§10.3](#103-最终外部闭合与签收状态)，维护者最终判定见 [§10.4](#104-维护者最终签收)。

### A. 结论

本地 `main`、`origin/main` 与远端 `refs/heads/main` 的起点均为 `eec0d5e9e6a7fd83ed1af47126af98e36a461880`，起始工作树干净。CC-R01 为 **CLOSED — VERIFIED**，CC-R02 为 **CLOSED — BY CONTRACT**，CC-R03 为 **BLOCKED — ENVIRONMENT**。生产变更限于冻结批次的历史内容资格与新 Progress 世代证明。计划和证据仍链接到[原 Finding Ledger](./cmrr-finding-ledger.md#cmrr-cc-tc-最终复审子项)，保留原 21 项已整改及四项 M8 延期记录。

### B. CC-R01 历史冻结批次

从 `0451b4ea47c9dd6f2682c0711d2abadb9f888721` 隔离源码运行 v11 生产 Coordinator 生成真实 SQLite 数据库。v12 Oracle 使用不覆盖原件的独立副本，首次迁移 `[12]`。固定 `eec0d5e` 和候选各运行同一组八项 Oracle，基线的通过表示观测到预定义反例，原种子的 SHA-256 校验一致。

| 历史状态 | 固定基线观测 | 本地候选观测 |
| --- | --- | --- |
| 批次与 Plan 都在 Rev 1 | `NULL → 1`。委派、进度、批次通过和任务资格均成功 | 相同正例通过 |
| 批次冻结 Rev 1，当前 Rev 2 只改 T2 | 委派写入 Activation 与已确认 Start Effect。T1 首次 `running` 成功，`NULL → 2`，随后 `implemented` 与 Batch Acceptance 因冻结不匹配均被拒 | `NULL → 1`，两次 Progress 均为 1。完成 Handoff，批次通过，T1 投影为 `accepted`。正式回归随后完成 T2 的独立批次、全局通过和最终交付 |
| 迁移前 A→B | 委派拒绝 | 委派拒绝，零 Activation/Effect |
| 迁移前 A→B→A | 旧冻结发出 Start。已保留批次的 Rework 另增 Resume Effect。已启动样本的旧进度通过 | 委派、Rework 与 Progress 拒绝。旧批次的通过先在内容关口拒绝。Effect、Activation 和 Progress 事实无额外写入 |
| 缺失旧 Plan Revision 或 Batch Revision | schema 等价受控夹具可错误派发 | 在派发前拒绝，无新 Activation/Effect 或推测世代 |

验证还覆盖 Rev 3 合法重新冻结后委派及验收、retained 批次在合法内容上复用原 Sidekick 并重新提供实施证明、旧批次显式放弃、重开 SQLite 读回原新世代、v12 的 A→B→A 以及符合条件的历史接受结果。保留态 Oracle 在 Coordinator 上单独验证合同关口，因为原生绑定冷启动退役可先拒绝恢复。实现复用现有历史通过的连续性判断和语义比较。迁移保留原 NULL；合格 Sidekick 第一次提交新 Progress 时记录可连续证明的最早 Plan Revision。旧 Progress 和 Acceptance 保留。

### C. CC-R02 历史 Global Acceptance 出口

真实 v11 Native Testkit 通过原生 PTC、真实工作文件及独立 Oracle 完成两批工作，最后一种 PTC 回执停在既有 `collab_global_accept`。源库含两次 Batch fail、两次 Batch pass 和一次 Global pass，Plan/UserTask 均为 `accepted`，活动指针仍指向该任务，无 `user-task.completed`。v12 重启无不确定恢复项，三个任务因旧原生证据无 v12 因果证明读作 `pending`，Final Delivery 拒绝。真实旧库再次打开后，可信 Lead 用户输入把新核验任务设为活动，三条原任务、五份验收以及原 Plan、Activation、Effect 仍可审计，没有为旧任务新增完成记录。重复输入沿用已打开的新任务。

旧生产 Coordinator 另生成有效、失效和已交付对照。证据可复核的历史通过允许原任务正常交付。失效样本拒绝 Plan Revision、终态 Batch 的重验及放弃和新的 Global Acceptance。正式结案的原任务缺少活动指针，重启后保持原状。无新生产入口。用户明确发起独立核验是现有产品出口。在永久 Stop 下，重启后用户输入仍无法开启新任务。

### D. CC-R03 代表性 Packed E3

| 场景 | 已有证据 | 本轮新鲜证据 | 判定和边界 |
| --- | --- | --- | --- |
| TC-E3-01 实际 Pause/Resume | 旧包 M6 Pause 43/43，截图中的按钮可见，`command-log.json` 记载两个 Slash 命令。捕获的对话请求为 Lead 5、Sidekick 2 | 新驱动点击正式 Pause/Resume 按钮，按原生请求、同批次和同 Session 对账 | 浏览器待专项运行 |
| TC-E3-02 长操作审批 | 旧包 M7 主链 71/71 的短操作批准正例。Native Testkit 验证不完整操作的拒绝路径 | 候选 Native Testkit 重新通过。新驱动配原生长 `bash`、浏览器不完整提示及可信拒绝、随后 Deny 和未写 marker | 真实 Client/OS 待专项运行 |
| TC-E3-03 Mixed Plan | 旧包有常规计划投影。既有 E1/E2 证明两种依赖及独立 Lead 任务验收 | 新驱动的实际 PTC 程序在 Native Testkit 成功写入两份工作文件，记录 `task`、`batch`、`global` 各一份通过，恰好一个 Sidekick Activation | Native Testkit 通过，Packed 工具装配和浏览器 2/2 投影待专项运行 |
| TC-E3-04 Handoff | 旧包主链可见 Handoff 卡片。既有 E2 在已交付 Interrupt 上实际注入 append 前失败和成功后异常 | 候选 E2 再验同一 ID/phase 的补写和去重、无追加模型请求与重复 Effect。新 Pause 驱动同时对账同一 Interrupt 的 SQLite、原生记录和刷新前后 DOM | 同候选正常 Packed 卡片待专项运行。使用共享的 `appendMissingHandoffs` / `reconcileHandoffCards` 与正式 Client renderer 作跨层证明，Packed 不注入展示故障 |

### E. 门禁与候选身份

| 项目 | 实测结果 |
| --- | --- |
| `CI=true pnpm verify:all` | 退出 1。lint、四包 typecheck、低内存 build 成功。77 文件中 75 通过，582 项通过、18 项失败、1 项既有跳过。失败仅在 `e2e-browser-lifecycle` / `e2e-process-ownership` 两套依赖真实进程可见性的 Runner 夹具，隔离 `eec0d5e` 的 S32 也因强实例 ID 为 null 失败。原断言保留 |
| 剩余工程步骤单独运行 | `pnpm compat:check`、`pnpm smoke`、`pnpm pack:check`、`pnpm types:packed`、`pnpm smoke:packed` 均退出 0。Compose/Packed smoke 各 32/32，七个公开入口通过 strict packed types |
| 定点历史、证据、Native Testkit | 七文件 95/95，退出 0。另有旧生产种子与独立 Oracle，结果见 [证据索引](./cmrr-evidence-index.md#cmrr-cc-tc-定点证据) |
| 环境最小复现 | Darwin arm64 / Node v24.18.0。空操作 `sandbox-exec` 退出 71，`sandbox_apply: Operation not permitted`。现有 inspector 读自己仍无法取得 argv/实例 ID，进程组枚举失败。本轮未启动真实 E3 Chromium/Host/Proxy。失败的进程夹具不报告已验证清理，已有清理结论归其历史运行 |
| 基线 / 工作 HEAD | `eec0d5e9e6a7fd83ed1af47126af98e36a461880` / 同 SHA，`main` 上未提交候选 |
| 生产 / 驱动指纹 | `a37394f9075d14c952b3fc8dee1f911f64d85ac61591fc84f5969abbc3af640a`（106 文件） / `1d7a558adb1dc9709ad1797447cbf6807f466b04433b6c7df150e9fdcbdc187d`（158 文件），算法见 §9.H |
| Lockfile | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f` |
| 正式 Tarball | `d53d899c7b77ca1085145626d5987a0a2d3781c9727a7ff78ef4467f47430a72`，475,656 B / 114 members，DSH exact `0.2.2-rc.5`。再次构建并打包字节一致 |
| Schema / Wire / Handoff | v12 / v2 / v1。沿用现有迁移数字和发布结构 |

远端 Run `46912458595` 对应 `eec0d5e`。Workflow 已完成，macOS、ubuntu-latest、ubuntu-22.04、releases 和 gate 均为 success。当前未提交候选的门禁见上表。[GitHub Actions](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/46912458595)

### F. 工作树与签收条件

生产限于 Host Coordinator 和现有语义比较函数。本轮扩展 `cmrr-plan` 正式回归、M7 驱动和场景定义，同步六份现有文档及一份定点计划。无新依赖、无新增迁移、无删除文件。建议把生产修复、对应回归与合同文档作为一个提交，把代表性 Packed 驱动及专项取证作为另一个。实际文件及可应用补丁记录在候选证据目录。

实现已完成。完整验证 **BLOCKED — ENVIRONMENT**，提交就绪 **READY WITH CONDITIONS**，M7 签收 **PENDING EXTERNAL VALIDATION**，M8 与发布 **NOT READY**。此前的旧包 macOS workspace-write 46/46 及资源对账仍属旧包记录。取得 [非嵌套专项证据](./cmrr-external-validation-prompt.md#cmrr-cc-tc-最终候选非嵌套验证) 后复核当前候选。

### 10.1 外部复核与 Resume 后续候选

2026-12-03 非嵌套 macOS 上，隔离 checkout 核对了原候选的 13 项工作树差异与三份指纹，重建 `d53d899c…`（475,656 B / 114 members）逐字节一致。完整 `verify:all` 退出 0，77 个文件、600 通过、1 跳过。两项环境预检、compat、文档、diff、pack 均退出 0。本地先前失败的 18 项 Runner 断言在原候选的非嵌套环境全部通过。

TC-E3-01 首轮发出了 Pause。SQLite 确认审批撤销、原生结束及 settled。用多帧解码重读 Lead 的 45 条持久原生事件，命令只有 Pause 的 `command/run` 与 `command/done`。最后两份投影（`stateVersion` 20、21）均允许 Resume，没有版本 22。驱动派发了鼠标事件，原记录缺少实际 DOM 目标和执行返回值，因而无法判定 Resume 是在命中、客户端围栏还是原生 RPC 处被拒。TC-E3-01 的送达反例仍待真实产品复跑。

同一候选后续尝试，以及 TC-E3-02、03 和原生 Sandbox，均在 Chromium 主框架 HTTP `Page.navigate` 超时，未进入各自业务断言。独立本地 HTTP 服务可复现，DSH Host 经 curl 可访问。现有证据未确认具体系统组件是根因。所有实际 Runner 的清理报告及已登记资源均为 `VERIFIED_CLEAN`。真实 Packed Interrupt 呈现和 Sandbox 46 项仍待执行。

后续候选只处理可独立证明的缺陷。紧凑控件以前丢弃执行结果，拒绝和传输异常均无反馈。DOM 回归先复现缺口，再验证处理失败、由用户手动再次操作、保持 Stop 可达和跨操作/跨 Lead 的反馈隔离。现有 readiness 与 Host 准入仍是权威。M7 Runner 改用既有多帧原生日志读取器，旧一帧解压在首轮只读到 Session header。驱动补采点击目标、可信 click 及命令结果。浏览器复跑需要辨识实际首次丢失位置。

原候选的非嵌套门禁属于 `d53d899c…`。后续候选冻结身份、独立门禁和待补内容另存于 `evidence/cmrr-cc-tc/resume-followup/`。原始四项记录见[证据索引](./cmrr-evidence-index.md#cmrr-cc-tc-定点证据)。

后续候选为 `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d`，476,671 B / 114 members，仍基于 `eec0d5e9e6a7fd83ed1af47126af98e36a461880`。本地 lint、typecheck、build、compat、Compose/Packed smoke、Pack Check、strict Packed Types 均通过。排除当前环境无法证明进程归属的两套 Runner 夹具后，76 个文件、555 通过、1 跳过。两套断言原样保留，完整非嵌套门禁与 Packed E3 继续待复验。[后续专项任务](./cmrr-external-validation-prompt.md#2026-12-03-resume-后续候选专项)

### 10.2 后续候选外部复验与审批断言修正

2026-12-03，非嵌套 macOS 对 `a55eff9d…` 重建字节一致，完整 `verify:all` 退出 0，78 文件、603 通过、1 跳过。Chrome、Edge 本地 HTTP 门与 CDP 导航通过。

| 专项 | 实测结果 |
| --- | --- |
| TC-E3-01 Pause / Resume | 31/31。两次按钮点击均可信，Pause 请求数 3→3，Resume 后为 8。同一 Sidekick 仅新增一次 Resume Activation，Batch 与 Global 验收通过。既有首轮未送达反例在此候选未重现。 |
| TC-E3-04 Interrupt | 同轮验证。唯一 confirmed Effect，原生 committed seq 45、delivered seq 51。刷新前后卡片 ID 相同，请求数 8→8。 |
| TC-E3-02 不完整审批 | 原驱动 24/25。原生长命令触发 `complete=false`，可信 Allow 被拒，Deny 可用且落盘，未执行 marker。唯一失败为误要求字段截断产生整份摘要超限文案。 |
| TC-E3-03 Mixed Plan | 28/28。任务、批次、全局三个通过均有对应角色的因果证据，刷新前后 2/2，恰好一个 Sidekick。 |
| 原生 Sandbox | 46/46。非嵌套 `workspace-write` / full enforcement，两次未授权外部写入被拒，一次授权仅作用于对应操作。 |

四个正式 Runner 的清理报告均为 `VERIFIED_CLEAN`，两次开场导航超时也单独保留。原始资料位于 `evidence/cmrr-cc-tc/resume-followup/`。

审批断言现在把原生长命令的前后段与持久摘要、卡片中的同一截断字段对账，并独立断言审批确为 `denied`、marker 不存在。存档证据离线重放从 6/7 到 7/7，错误字段、Allow 可用和已写 marker 的反向对照均被拒。生产指纹、锁文件及 tarball 保持外部已测身份，驱动指纹更新为 `0eefd3f4901257f75f3505575899447e85762d5ef06dad165c79edc945d13867`。历史 24/25 记录保留。下一轮使用同一包和修正后的驱动单跑 TC-E3-02，结果见 §10.3。其余已通过专项沿用本轮证据。[审批复验指令](./cmrr-external-validation-prompt.md#tc-e3-02-断言修正后复验)

### 10.3 最终外部闭合与签收状态

2026-12-03，TC-E3-02 在非嵌套 macOS 使用修正后的驱动通过 **25/25**，退出 0，报告为 `VERIFIED_CLEAN`。隔离 checkout 应用单文件补丁后指纹一致。生产包 SHA-256 为 `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d`，476,671 B / 114 members。生产指纹、锁文件与上一轮相同，实际审批驱动指纹为 `0eefd3f4901257f75f3505575899447e85762d5ef06dad165c79edc945d13867`。

原生 `bash` 调用 seq 18 的命令为 4,512 字节，可见卡片与持久摘要含相同的两段截断事实。卡片标示不完整且无有效 Allow，可信 Allow 请求被拒，审批身份与模型请求计数 3→3 保持不变。Deny 持久化为唯一审批决议，marker 未写入。24/25 原始运行保留。补跑中诊断到 Chrome 系统钥匙串提示阻断导航，外部测试以仅用于隔离浏览器的 `--use-mock-keychain` 启动参数排除该阻断，CDP 探针完成真实 HTTP 请求并验证清理。

同包证据包括完整非嵌套工程门禁 **78 文件、603 通过、1 跳过**，TC-E3-01 **31/31**，TC-E3-04 同轮通过，TC-E3-03 **28/28**，原生 Sandbox **46/46**，以及补跑的 TC-E3-02 **25/25**。四个正式 Runner 合计 **130/130**，各自完成进程、端口、profile 和 lease 的联合清理证明。旧 Resume 未送达轮次保留供追溯，后续候选已取得实际控件与原生送达的正向证据。

**提交前实施方判定为 CMRR-CC-TC Verification = PASS，Commit Readiness = READY FOR MAINTAINER REVIEW。** 所需外部复验在本阶段闭合。[实施计划归档](../plans/completed/2026-12-02-cmrr-cc-targeted-closure.md) · [原始证据索引](./cmrr-evidence-index.md#cmrr-cc-tc-定点证据)

### 10.4 维护者最终签收

维护者于 **2026-12-03** 签收 `cherrchen/dsh-fusion-preset` 的提交 `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f`。该提交的 CI 已完成，结论为 **SUCCESS**。[签收提交](https://github.com/cherrchen/dsh-fusion-preset/commit/4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f) · [GitHub Actions #47045113620](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/47045113620)

| 签收基线 | 记录 |
| --- | --- |
| Artifact SHA-256 | `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d` |
| Artifact 大小 / 成员数 | 476,671 B / 114 |
| 版本 / DSH 支持 | `v0.0.0`（未发布）/ 精确 `0.2.2-rc.5` |
| SQLite Schema / Projection Wire / Handoff Record Schema | v12 / v2 / v1 |
| 架构 | Native-first、四包 Monorepo、单一可发布 Bundle |

| 维护者验收项 | 判定 |
| --- | --- |
| M1–M7 Architecture | **ACCEPTED** |
| G1–G7 | **ACCEPTED WITH RECORDED LIMITATIONS** |
| M7 Product Contract | **ACCEPTED** |
| M7 Safety Contract | **ACCEPTED WITH RECORDED LIMITATIONS** |
| CMRR / CMRR-CC / CMRR-CC-TC | **CLOSED** |
| CC-R01 | **CLOSED — VERIFIED** |
| CC-R02 | **CLOSED — BY CONTRACT** |
| CC-R03 | **CLOSED — FRESH EVIDENCE** |
| Original In-scope Findings | **21/21 CLOSED** |
| M8 Deferred Findings | **4/4 PRESERVED** |
| External Validation Required | **NO** |
| Remote CI | **SUCCESS** |

最终生产包的非嵌套外部专项为 **130/130**，四个正式 Runner 均为 `VERIFIED_CLEAN`。原始 25 项 Finding、已记录限制与四项 M8 延期事项继续适用。M7 无需额外整改阶段。[外部证据与口径](#103-最终外部闭合与签收状态) · [Finding Ledger](./cmrr-finding-ledger.md#cmrr-cc-tc-最终复审子项)

**M7 Maintainer Acceptance = ACCEPTED。M8 Readiness = READY。M8 Implementation = NOT STARTED。Release Readiness = NOT READY。** M8 实施须由维护者单独明确授权。版本升级、tag、GitHub Release 和 npm 发布仍须独立授权。[路线图与进度总账](../roadmap/README.md)
