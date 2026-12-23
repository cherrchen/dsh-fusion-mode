# M8-F 漏洞审计首次维护者 Triage（已裁决并物化）

> **状态：RESOLVED — 8 条阻塞项例外已于 2026-12-23 按维护者修复授权物化至 `security/audit-exceptions.json`。** 本文档是 RDR-08-A 裁决所要求的"首个 release 前对当前 peer/host inventory 做一次显式 maintainer triage"的分析记录。8 条 critical/high peer-host advisory 现已全部登记例外（`owner: cherrchen`、`expiry: 2027-06-30`，到期未续期则门禁自动 fail-closed）；11 条 moderate/low peer-host 与 2 条 dev+test 条目仍按设计不阻塞发布门禁，且本轮未修复（dev+test 工具链升级留作常规依赖维护）。RDR-08-A 要求的 weekly scheduled audit 由 `.github/workflows/security-audit.yml` 执行。

## 1. 数据来源与方法

- 输入：`pnpm audit --json` 在仓库当前 lockfile 上的真实输出（2026-12-22 采集）。
- 分类：`scripts/security-audit.mjs` 三层归因（RDR-08-A）——**tier-1 shipped**（随 tarball 发布的运行时闭包，4 个包）/ **tier-2 peer+host**（经 `@deepseek-ai/dsh` peer 宿主依赖树引入）/ **tier-3 dev+test**（仅开发测试工具链）。
- 计数：**21 条 advisory，0 条在 shipped 层**；19 条 peer+host（critical 1 / high 7 / moderate 9 / low 2）；2 条 dev+test（critical 1 / high 1）。

## 2. 结构性事实（先于逐条裁决）

1. **全部 19 条 peer+host advisory 经 pinned 宿主 `@deepseek-ai/dsh@0.2.2-rc.5` 的传递依赖树引入。** 本插件无法通过修改自身依赖修复其中任何一条——修复版本虽已在上游存在（见表），但只有在 DSH 宿主发布携带修复的新版本后才会进入运行时。按 DEC-M8F-01，首发布基线维持 `0.2.2-rc.5` peer pin，0.3.x 兼容评估是发布后迭代。
2. **这些包不随 tarball 分发。** 插件 tarball 的运行时闭包（schemastery/cosmokit/standard-schema/zod，全部 clean）之外，peer 依赖由最终用户的宿主应用提供。因此发布门禁对 tier-2 的语义是"**知情显式接受**"，而不是"分发漏洞"。
3. **可达性姿态（如实陈述）**：插件运行在宿主进程内，宿主运行时中任何被 agent 驱动内容触达的脆弱路径，间接构成宿主侧风险。插件自身不引入额外的触达面（不新增网络入口、不处理上述包的数据流），但也无法缓解宿主既有触达面。
4. **2 条 dev+test advisory（vite/parse5）只存在于 vitest/jsdom 测试工具链**，从不进入 tarball 与任何运行时。按 RDR-08-A 它们永远不阻塞发布门禁，无需例外条目；是否顺手升级 dev 工具链修复属维护者自由裁量（见 §5）。

## 3. 阻塞项 — 8 条 critical/high peer+host（已裁决为 8 条例外）

| GHSA | 包 | 级别 | 受影响版本 | 上游修复 | 典型引入链 |
| --- | --- | --- | --- | --- | --- |
| GHSA-ghv9-86vm-4v8m | `cross-spawn` | critical | `>=7.0.0 <7.1.0` | `>=7.1.0` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@modelcontextprotocol/client>cros` |
| GHSA-m6qr-m48x-3xhh | `cross-spawn` | high | `>=7.0.4 <7.1.0` | `>=7.1.0` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@modelcontextprotocol/client>cros` |
| GHSA-w3gc-668g-rf8f | `cross-spawn` | high | `>=7.0.0 <7.1.1` | `>=7.1.1` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@modelcontextprotocol/client>cros` |
| GHSA-xjj6-f33q-929c | `undici` | high | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-4w7w-5xrc-9h26 | `undici` | high | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-2m5v-pch6-74hx | `undici` | high | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-qrxm-fqhp-jwvm | `undici` | high | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-37g9-w4hg-h9qr | `ws` | high | `>=8.0.0 <8.23.0` | `>=8.23.0` | `.>@ds/dsh>@ds/dsh-base>@ds/dsh-api-gateway>ws` |

### 逐条分析

**cross-spawn（critical 1 + high 2，3 条）** — 引入链：`dsh-acp → dsh-mcp-client → @modelcontextprotocol/client → cross-spawn`。漏洞类型为 **Windows 平台命令/参数注入**（批处理文件派生、双引号前反斜杠参数注入、非纯程序名派生）。触发需要攻击者影响的命令字符串进入宿主 MCP 客户端的进程派生路径，且仅在 Windows 宿主上成立；桌面 agent 场景中命令来源是用户授权的工具/MCP 配置——恶意 MCP 配置或恶意项目内容是理论上的影响通道。**草案建议**：接受为例外，理由 = pinned 宿主传递依赖、插件不可自主升级、触发以 Windows 宿主 + 受恶意影响的 MCP 配置为前提。

**undici（high 4 + moderate 4，共 8 条）** — 引入链：`dsh-acp → dsh-mcp-client → dsh-subprocess → undici`。漏洞类型**不止 DoS**：含 TLS 证书校验绕过（`tls` options 丢失）、跨源重定向缓存投毒与跨用户泄露、SRI 绕过、TLS 1.2 重协商 DoS、EventSource/解压器/WebSocket PONG 内存耗尽等。宿主网络栈构成要件，agent 驱动的网络内容理论上可触达部分路径；机密性/完整性类条目（证书校验、缓存投毒）使**这是 21 条中真实风险最高的一组**。但它是宿主核心网络栈，插件侧无任何缓解手段。**草案建议**：接受为例外并显式记录为**首发布后 0.3.x 兼容评估的最高优先级动因**；例外 expiry 建议与首次上游升级评审绑定。

**ws（high 1）** — 引入链：`dsh-base → dsh-api-gateway → ws`。WebSocket 自动 PONG 响应无界缓冲导致内存耗尽 DoS。宿主内部通信层。**草案建议**：同 undici 口径接受。

**semver（moderate 1，非阻塞）** 与 **fast-uri（moderate 2 + low 2）**、**fflate（moderate 1）**、**@modelcontextprotocol/client（moderate 1）** — 均 moderate/low，不阻塞门禁，见 §4。

## 4. 非阻塞 peer+host 项 — 11 条 moderate/low（无需例外，登记在案）

| GHSA | 包 | 级别 | 受影响版本 | 上游修复 | 典型引入链 |
| --- | --- | --- | --- | --- | --- |
| GHSA-6prh-2h8m-c8cw | `@modelcontextprotocol/client` | moderate | `>=2.0.0 <2.3.0` | `>=2.3.0` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@modelcontextprotocol/client` |
| GHSA-w74x-v6f9-j3xg | `fast-uri` | moderate | `>=3.0.0 <3.1.9` | `>=3.1.9` | `.>@ds/dsh>@ds/dsh-agent-preset>@ds/dsh-agent-preset-registry>@ds/dsh-app-boot>ajv>fast-uri` |
| GHSA-wjr9-j795-jxcr | `fast-uri` | moderate | `>=3.1.3 <3.1.9` | `>=3.1.9` | `.>@ds/dsh>@ds/dsh-agent-preset>@ds/dsh-agent-preset-registry>@ds/dsh-app-boot>ajv>fast-uri` |
| GHSA-px8p-9vwx-vf98 | `fflate` | moderate | `>=0.8.0 <0.8.3` | `>=0.8.3` | `.>@ds/dsh>@ds/dsh-sdk-app>@ds/dsh-office-kit>@ds/libreoffice-kit>fflate` |
| GHSA-rfgr-cjwv-66j6 | `semver` | moderate | `>=7.0.0 <7.8.6` | `>=7.8.6` | `.>@ds/dsh>@ds/dsh-agent-preset>@ds/dsh-agent-preset-registry>@ds/dsh-app-boot>semver` |
| GHSA-4qv8-2p9j-2685 | `undici` | moderate | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-f72v-6w45-q472 | `undici` | moderate | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-9fm3-97px-rjf6 | `undici` | moderate | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-55wc-3pg8-jfw6 | `undici` | moderate | `>=8.0.0 <8.12.2` | `>=8.12.2` | `.>@ds/dsh>@ds/dsh-acp-app>@ds/dsh-acp>@ds/dsh-mcp-client>@ds/dsh-subprocess>@ds/dsh-http-p` |
| GHSA-xhq7-xmqj-769h | `fast-uri` | low | `>=3.0.0 <3.1.9` | `>=3.1.9` | `.>@ds/dsh>@ds/dsh-agent-preset>@ds/dsh-agent-preset-registry>@ds/dsh-app-boot>ajv>fast-uri` |
| GHSA-333x-w4r6-6crp | `fast-uri` | low | `>=3.0.0 <3.1.9` | `>=3.1.9` | `.>@ds/dsh>@ds/dsh-agent-preset>@ds/dsh-agent-preset-registry>@ds/dsh-app-boot>ajv>fast-uri` |

这些条目不阻塞发布门禁（RDR-08-A 只要求 critical/high 例外裁决），但作为已知 inventory 登记；weekly audit 持续跟踪其演变。

## 5. dev+test 项 — 2 条（永不阻塞，可选修复）

| GHSA | 包 | 级别 | 受影响版本 | 上游修复 | 典型引入链 |
| --- | --- | --- | --- | --- | --- |
| GHSA-p4f5-76q4-ffq7 | `vite` | critical | `>=8.3.0 <8.3.7` | `>=8.3.7` | `.>@vitest/coverage-v8>vitest>@vitest/mocker>vite` |
| GHSA-wp8c-jm64-5g84 | `parse5` | high | `>=7.0.0 <8.1.1` | `>=8.1.1` | `.>@vitest/coverage-v8>vitest>jsdom>parse5` |

- `vite` critical 经 `vitest` 引入、`parse5` high 经 `vitest/jsdom` 引入；两者**仅存在于开发测试工具链**，不随 tarball 分发、不在任何生产路径执行。
- 按 RDR-08-A，dev+test 层永不阻塞主线，无需例外条目。
- **可选行动（维护者自由裁量，非必须）**：两者在 vite `>=8.3.7` / parse5 `>=8.1.1` 已修复，若 vitest 的依赖范围允许，一次 dev 依赖刷新即可消除。但 dev 工具链变更会移动测试基础设施行为，按 M8-E 继承成本结构应独立评估——**本轮未执行修复**，留作常规依赖维护节奏（dev+test 条目按设计不阻塞发布门禁）。

## 6. 例外条目（已物化）

维护者修复授权下，`security/audit-exceptions.json` 已于 **2026-12-23** 录入 §3 全部 8 条阻塞项的例外，统一字段口径：

- `reason`：pinned 宿主 `@deepseek-ai/dsh@0.2.2-rc.5` 传递依赖（宿主提供、不随 tarball 分发、插件不可自主升级、上游修复需宿主新版本；按 DEC-M8F-01 首次发布维持 `rc.5`），逐条附漏洞类别说明；undici 组额外记录为**发布后 0.3.x 兼容评估的最高优先级动因**
- `owner`：`cherrchen`
- `expiry`：`2027-06-30`——到期未续期则门禁自动 fail-closed
- `link`：对应 GitHub Advisory 页面 `https://github.com/advisories/<GHSA>`
- `scope`：`peer-host`；`path`：以 `pnpm audit --json` 实际链证据填写

## 7. 裁决结果（维护者修复授权，2026-12-23）

1. §3 全部 8 条阻塞项接受为例外，已物化至 `security/audit-exceptions.json`。
2. undici 组列为发布后 0.3.x 兼容评估的最高优先级动因。
3. 例外 expiry 采用固定日期 `2027-06-30`。
4. dev+test 的 vite/parse5 本阶段不修复（不阻塞发布门禁，留作常规依赖维护）。
