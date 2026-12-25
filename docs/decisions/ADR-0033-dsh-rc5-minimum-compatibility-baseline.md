# ADR-0033：将正式最低 DSH 兼容基线提升为 0.2.2-rc.5

- 状态：已接受
- 日期：2026-11-29
- 决策者：维护者授权，工程 Agent 实施

## 背景

项目尚未发布，版本仍为 `v0.0.0`。早期工程初始化曾把 `0.2.2-rc.1` 设为最低目标、`0.2.2-rc.5` 设为开发 Pin。后续调查显示：rc.1 的正式测试工具链安装受上游包发布状态阻塞；rc.2～rc.4 没有 M1～M6 的完整运行时、安全与发布包证据；rc.5 是当前唯一拥有完整机制验证证据的版本。

## 决策

正式运行时 allowlist 只包含精确版本 `0.2.2-rc.5`：

- `MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.2-rc.5'`
- `SUPPORTED_DSH_RELEASES = ['0.2.2-rc.5']`
- 发布包所有 `@deepseek-ai/dsh*` peerDependencies 均声明精确版本 `0.2.2-rc.5`
- 开发 Pin 与 lockfile 保持 `0.2.2-rc.5`
- `0.2.2-rc.1`～`0.2.2-rc.4` 退出正式支持，但相关 ADR、计划、验证报告与历史证据不删除、不改写

这不是 `version >= 0.2.2-rc.5` 的范围承诺。未来版本仍必须先经 Upgrade Lane 或等价验证取得证据，再由人工决策加入 allowlist。`DSH_FUSION_PRESET_COMPAT=warn` 仍只用于升级验证车道；mixed 与 incomplete 安装继续 fail-closed。

## 后果

CI 的正式矩阵由兼容合同自动收敛为 rc.5 单版本，rc.1 不再因缺少上游测试依赖而阻塞干净检出安装。升级车道机制保留。rc.5 以下或以上版本在严格模式下都不是正式支持版本；warn 模式只让 coherent-but-unlisted 候选版本进入验证，不构成支持承诺。

## 替代关系

本决策替代初始化计划与早期文档中“rc.1 是最低目标”的合同表述；那些文件中的原始记录保留为当时历史事实。当前有效合同以 `packages/host/src/compat/dsh-version.ts`、`packages/bundle/package.json` 与 `docs/reference/dsh-compatibility-matrix.md` 为准。
