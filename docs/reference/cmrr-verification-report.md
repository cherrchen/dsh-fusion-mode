# CMRR 验证报告

> 2026-12-02 工作树候选及其新鲜证据见 [§9 CMRR-CC 合同闭合复核](#9-cmrr-cc-合同闭合复核)。§1～8 保留为历史记录。
>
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

没有执行 E4、正式跨平台 Sandbox、真实模型阈值校准或旧矩阵重跑。Closure Review 当时观测到固定基线远端汇总为 failure、macOS job 为 cancelled；提交前复核时，基线的 [CI run 46674840511](https://github.com/cherrchen/dsh-fusion-mode/actions/runs/46674840511) 已显示完成且全部 job 成功。两个时间点都不是新候选的 CI，也未修改 CI 矩阵。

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
