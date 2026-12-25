# ADR-0032：低内存构建——模块化声明装配替代 DTS Bundling

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6-R 实施期决策） |
| Date | 2026-11-29 |
| Scope | 发布包声明文件构建、串行构建调度与声明合同门禁 |
| 关联需求 | REQ-016 |
| 关联决策 | DEC-041、DEC-047 |
| 基础 | [ADR-0012](./ADR-0012-unified-native-effect-dispatch.md)、[ADR-0025](./ADR-0025-single-writer-takeover-and-repair-binding.md) |

## Context

M6 交付后 `pnpm build` 在 8GB 物理内存（构建时可用约 0.1～2GB）的开发机上失败：

- 失败发生在 `packages/bundle` 的 **host 声明 bundling** 阶段（rolldown-plugin-dts），退出信号为 **SIGABRT（exit 134）**，属于 V8 Journal 的"Reached heap limit"主动 abort，不是 OS OOM Killer；
- 该阶段在默认堆（约 2.2GB）下 max RSS ≈ 1.93GB 即 abort，在 8GB 堆下同样 abort（实测进程无法在 8GB 机器上取得所需常驻内存）；
- 单入口 probe（仅 `src/service.ts`）、stub 掉 M6-F 模块、`isolatedDeclarations`、清理泄漏 Chrome/释放内存后重试，全部复现；
- 同一工作区的 JS bundling（host ESM + client closure）毫秒级完成，四包 `tsc` 声明构建正常。结论：内存热点在"把五包声明图一次性打包"的声明 bundler，而不是类型本身。

维护者明确要求：不得以换大内存机器、把 Node Heap 提到 8GB/16GB、删除声明文件或降低发布验收标准作为解决方案。

## Decision

1. **正式放弃全量 DTS Bundling。** `packages/bundle/tsdown.config.ts` 的 host / client 两个 JS face 均设 `dts: false`；删除独立 client-types 声明打包配置。
2. **声明来源是各 Workspace 自己的 `tsc` 输出。** contracts/host/client 的 `tsconfig.build.json` 继续生成真实 `.d.ts`；这些文件就是发布类型的唯一来源，不手写、不生成空声明、不使用 `any`。
3. **模块化装配。** 新增 `scripts/assemble-declarations.mjs`：逐文件复制 `.d.ts` 到 `packages/bundle/lib/types/{contracts,host,client}/`，用 TypeScript AST 定位每个 import/export/import-type 的字符串字面量并按精确 offset 替换：
   - 私有 `@dsh-fusion-preset/*` specifier → 包内相对路径（严格按各 Workspace 的 `exports` 合同映射）；
   - 源码扩展名 `.ts/.tsx` → `.js`（NodeNext 发布包不允许源码扩展名）；
   - 文档注释中的私有模块路径改为公开包名。
   不创建全项目 TypeScript Program，不引入第二个声明 bundler。
4. **公开入口用轻量 re-export 声明保持。** `lib/{index,compat,service,mode,role,collab-tools,client}.d.ts` 分别 re-export `lib/types/...` 中对应模块，公开 API、泛型、模块增强与声明依赖关系原样保留。
5. **小内存串行调度。** 根构建先清理生成目录，再用 `pnpm -r --workspace-concurrency=1 run build` 拓扑串行；`packages/bundle` 的 build 脚本把 clean / host JS / client JS / 声明装配拆成四个顺序子进程，上一阶段退出后才启动下一阶段。`DSH_FUSION_BUILD_HEAP_MB` 保留（默认 1536MB，实测足够），不再以 8192MB 为默认需求。
6. **发布合同不放松。** 仍是唯一发布包 `dsh-fusion-preset`、不发布内部 Workspace 包；`files` 白名单包含完整 `lib/` 声明目录。`pack:check` 新增：声明文件数量、相对引用闭包、外部类型依赖必须在 peer/dependencies 中声明、禁止私有 Workspace specifier、禁止源码扩展名、禁止绝对路径。新增 `pnpm types:packed`：仓库外独立临时项目安装真实 Tarball 与固定版本 Peer Dependencies（`skipLibCheck` 关闭），编译覆盖全部七个公开入口、代表性 Host/Contracts/Client 类型与 Cordis/DSH 模块增强。
7. **门禁化。** `verify:all`、CI、Release 均加入 `types:packed`。

## Alternatives Considered

- **更大内存机器 / 提高 heap**：被任务授权明确禁止，且掩盖结构性内存问题。
- **删除声明文件或只发布 JS**：降低发布验收标准，禁止。
- **手写/生成空声明、`any` 兜底**：违反类型真实性要求，且必然与实现漂移。
- **换成另一个声明 bundler**：任务禁止，且同样存在大图内存风险。
- **手工维护 `lib/*.d.ts`**：重复且易漂移，无法通过声明闭包检查。

## Consequences

- 发布包声明文件数量从少量打包文件变为约 66 个模块化文件（Tarball ≈ 231KB），换取可在 8GB 机器上稳定、可复现的构建。
- 声明重写依赖 Workspace `exports` 合同；合同变化时 `assemble-declarations` 与 `pack:check` 会失败，必须同步更新映射。
- `types:packed` 需要网络安装固定版本依赖；CI/发布环境必须可访问 npm registry（smoke 已要求）。
- 低内存默认 Heap 1536MB 仅是构建实现细节，不改变运行时/发布合同；大机器可用环境变量覆盖。

## Related Documents

- [构建与发布流水线](../development/build-pipeline.md)
- [开发流程](../development/implementation-workflow.md)
- [M6 验证报告](../reference/m6-verification-report.md)
- [AGENTS.md](../../AGENTS.md)
