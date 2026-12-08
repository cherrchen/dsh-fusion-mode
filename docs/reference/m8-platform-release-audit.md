# M8 平台、数据生命周期与发布工程审计

> **适用身份**：本文件是 M8-A 初始审计的静态事实记录（源码、CI 配置与已取得的平台证据），不是 M8-D/M8-F 的实施结果。Foundation Closure 未扩大平台范围；Windows/WSL/SSH、数据保留与供应链缺口仍属后续阶段。综合状态见 [m8-a-final-report.md](./m8-a-final-report.md)。

覆盖未来 M8-D（跨平台安全与兼容）、M8-F（发布工程与供应链）。原始材料：`evidence/m8-a/platform-release/`（`platform-matrix.md`、`data-lifecycle.md`、`release-engineering.md`、`supply-chain.md`、`audit.json`）。

## 1. 平台矩阵

区分 **Host 操作系统 / Client 操作系统 / 执行环境 / Sandbox Backend / 远程连接 / Profile 生命周期**。

| 环境 | 当前证据 | 判定 |
| --- | --- | --- |
| **macOS arm64 Native Host** | packed E3 607/607、非嵌套 Seatbelt Sandbox 46/46、生命周期 159/159 + 1 N/A、`verify:all` exit 0 | **Supported — Verified** |
| **Linux Native Host** | CI 在 `ubuntu-latest` / `ubuntu-22.04` 跑 compat / lint / typecheck / build / unit / pack smokes，含真实 SQLite 迁移与锁测试、packed 安装/移除冒烟 | **Candidate Support — Not Yet Verified**（无 Linux Host、浏览器、Sandbox、审批或跨进程锁运行） |
| **Windows Native Host** | CI 通道挂在 `vars.DSH_WINDOWS_CI` 后已停用；插件含 POSIX 依赖行为（pid 锁、硬链接、0700/0600） | **Not Verified**（零证据） |
| **WSL** | 无运行器、范围未定（DEP-004 初始范围外；OQ-015 开放） | **Not Verified** |
| **SSH Remote** | 无运行器、范围未定 | **Not Verified** |
| **Web Client** | 仅 Chrome 158 / macOS arm64；浏览器 E3 不在 CI 内 | **Supported with Recorded Limitations**（无 Firefox/Safari/Edge） |

**纪律**：不得因为 Linux CI 通过就宣称 Linux 原生 Sandbox 通过；不得为跨平台支持另建一套未授权 Sandbox。

本轮审计环境本身处于 DSH Sandbox 内（`/bin/ps`、`sandbox-exec` 被拒），因此任何 macOS 强制复验必须在非嵌套宿主上进行。

## 2. 数据迁移、留存与生命周期

| 项 | 现状 | 风险 |
| --- | --- | --- |
| SQLite Schema | **v12**，30 张表（29 插件 + `schema_migrations`） | — |
| 迁移策略 | 仅向前、加法式；每步事务回滚；**无降级** | 回滚依赖备份，而备份不存在 |
| 迁移前备份 | **无** | 迁移失败只能前向修复 |
| 单写者锁 | JSON pid 锁 + takeover marker + witness hardlink 协议；不删除不可读锁 | pid 复用是已记录的理论边角 |
| 崩溃恢复 | 从不重放：`intended`→failed、`sent`→uncertain、pending approval→uncertain、prepared handoff→rejected、sidekick phase→uncertain；convergence 从不伪造 `settled` | 符合保守恢复合同 |
| **保留策略** | **无**：没有部署级 TTL（TTL 仅是未使用的 coordinator 选项）、没有 prune/VACUUM/配额 | OQ-010 / NFR-08 未决（M8-D）；M8-DEBT-01/02 已由 M8-C 推进为 **VERIFIED / CLOSURE CANDIDATE**（2026-12-08） |
| 脱敏 | 审批操作事实有界且脱敏；**持久化的 tool evidence 是原始内容**（64 KiB 上限）；数据库未加密；无通用日志脱敏层 | 记录为 M8 TODO |
| 卸载 | 只移除插件目录与 profile 条目；**数据库与全部 durable 行保留**；除异常消息外没有文档化的用户清理路径 | 需在 M8-D 给出正式清理路径 |
| 归档准入 | 普通 archive 被 `fusion` activity family 拒绝；stop-and-archive 走 durable Pause；Pause 无法持久化时只在运行时撤回（不写假 `settled`） | 符合已接受合同 |

**不得删除**：未决 Recovery、正式 Acceptance、审计、合法历史证据、仍被引用的 Continuation、用户要求保留的历史。

## 3. 唯一发布 Artifact（对应 M8-DEBT-03）

当前发布流水线**从未真正执行过**（0 tag、未 npm 发布、无 GitHub Release）。本地 `pnpm pack` 的确定性是唯一证据。

实测到的事实：

| 事实 | 证据 |
| --- | --- |
| 一次发布运行会打包 **7 次**（verify 中 3 次、发布中 4 次） | `release.yml:53-79`；`check-pack.mjs:196`；`check-packed-types.mjs:229` |
| 只有 dist 包的产物进入 GitHub Release，**另一个包被发布到 npm** | `release.yml` |
| **没有任何地方记录 SHA-256** | 同上 |
| 因此"已验证 Tarball ≠ 已发布 Tarball ≠ GitHub Asset"只靠观察到的确定性来防止 | 即 CR-07 / M8-DEBT-03 |

绑定关系：**只强制 tag↔manifest version**；tag 祖先关系、CHANGELOG 内容、commit↔artifact、artifact↔registry 均未强制；tag 是 annotated 但**未签名**。

## 4. 部分发布成功恢复（对应 M8-DEBT-03）

| 语义 | 现状 |
| --- | --- |
| 顺序 | 先 npm，后 GitHub Release |
| 幂等预检 | **无** |
| `workflow_dispatch` | **无** |
| `concurrency` | **无** |
| 发布超时 | **无** |
| 环境门禁 / 必需评审 | **无** |
| 因此 | 「已发布到 npm、但没有 GitHub Release」**无法通过重跑恢复** |
| 回执不确定性 | 无 registry 读回、无 asset digest 校验 → 上传成功后丢响应与失败**不可区分** |

必须覆盖的状态机（M8-F）：npm 未发布 / 已发布且内容匹配 / 已存在但内容不匹配；GitHub Release 不存在 / 已存在；Asset 不存在 / 已存在且匹配 / 冲突；workflow 中途失败；远端成功但本地回执未知；重复运行。**npm 与 GitHub Release 不构成原子事务**，恢复前必须核实远端真实状态。

## 5. 供应链

| 项 | 事实 |
| --- | --- |
| GitHub Actions 引用 | **18 个 `uses:`，17 个第三方，0 个 SHA 固定**（全部 `@v4` 等可变 major tag） |
| Permissions | 整体最小权限（默认 `contents: read`，仅发布 job 有 write + `id-token: write`） |
| Fork / PR 边界 | 仅 `pull_request`（无 `pull_request_target`）、GitHub 托管 runner、fork 只读 token |
| 风险点 | PR 运行会执行依赖安装脚本与 PR 构建代码 |
| 凭据 | 无静态 npm token；`id-token: write` 限于发布 job；trusted publishing 与 `--provenance` 只在注释中声明，无法在仓库内核实 |
| 依赖 | 82 个 HEAD devDeps、34 个 peers（26 optional）、2 个运行时依赖、875 个锁定包 |
| SBOM | **无** |
| License / NOTICE 清单 | **无**；`packages/bundle/package.json` 缺 `license` 字段（实际 MIT） |
| 漏洞审计通道 | **无**（无 `pnpm audit` / OSV / Dependabot / CodeQL） |
| 升级通道 | 是发布门禁的严格子集（无 pack 门禁、无 E2E），并明确声明不构成提升依据 |

### 5.1 编号缺口（摘要）

| ID | 严重度 | 缺口 |
| --- | --- | --- |
| SC-01 | HIGH | npm 发布的 Tarball 从未是门禁验证的那个；7 次打包、无 digest |
| SC-02 | HIGH | 发布不幂等；npm→Release 顺序使部分状态无法恢复 |
| SC-03 | HIGH | 无 registry 读回、无 asset digest 校验 |
| SC-04 | HIGH | 发布范围 vs 平台证据不匹配（只有 macOS arm64 有运行证据） |
| SC-05 | MEDIUM | 17 个第三方 action 全部可变 tag，3 个位于 OIDC 发布 job |
| SC-06 | MEDIUM | `id-token: write` job 内运行 `pnpm install` 与允许的安装脚本 |
| SC-07 | MEDIUM | 任何能推 `v*` tag 的人都能发布；无环境保护、无 concurrency |
| SC-08 | MEDIUM | 只强制 tag↔version；tag 未签名 |
| SC-09 | MEDIUM | `bump-version`、`release-notes`、pack 门禁无测试 |
| SC-10 | MEDIUM | 无 SBOM |
| SC-11 | MEDIUM | 无 license/NOTICE 清单；bundle 缺 license 字段 |
| SC-12 | MEDIUM | 无漏洞审计通道 |
| SC-13 | MEDIUM | 升级通道不构成发布证据 |
| SC-14 | MEDIUM | 无 `workflow_dispatch` 回退 |
| SC-15 | MEDIUM | 无发布超时与 concurrency |
| SC-16 | LOW | 无 dist-tag 策略 |
| SC-17 | LOW | HEAD 未接入覆盖率（本轮已补基础设施，CI 接入待 M8-E） |
| SC-18 | LOW | 无 CODEOWNERS / SECURITY.md / dependabot 配置 |
| SC-19 | LOW | 源码目录不能直接 `dsh plugin add`（无 `prepare`） |
| SC-20 | LOW | 无 provenance 验证文档 |

## 6. 对 M8-D / M8-F 的输入

| 目标 | 输入 |
| --- | --- |
| M8-D | 平台声明纪律（不得把未验证平台标为支持）、Windows/WSL/SSH 的范围决策、保留策略与清理路径、日志脱敏、平台专属覆盖率采集 |
| M8-F | 唯一 Artifact 状态机（构建→固定→校验→授权→发布同一文件→远端对账）、部分发布恢复状态机、Actions SHA 固定、最小权限、SBOM、License、漏洞通道、发布逻辑 100% 覆盖 |

## 7. 判定

| 项 | 状态 |
| --- | --- |
| 平台矩阵 | **ESTABLISHED**（含明确的未验证标记） |
| 数据生命周期 | **ESTABLISHED**（含保留策略缺失与卸载边界） |
| 唯一 Artifact 现状 | **ESTABLISHED**（7 次打包、无 digest） |
| 部分发布恢复现状 | **ESTABLISHED**（不可恢复） |
| 供应链 | **ESTABLISHED**（20 条编号缺口） |
| M8-DEBT-03 / 04 | **OPEN — 实施延后至 M8-F** |
| 判定 | **PASS（审计完成）** |
