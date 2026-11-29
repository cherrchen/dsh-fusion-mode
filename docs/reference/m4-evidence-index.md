# M4 证据索引

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M4 |
| 判定 | PASS WITH LIMITATIONS（G4） |
| 参考 HEAD | `b6b3270b4a9e49c38d172724166ed71442502820`（M3 完成提交）+ M4 工作树变更（未 commit） |
| DSH | 最低 `0.2.2-rc.1`；开发 Pin `0.2.2-rc.5`；本机安装 `0.2.2-rc.5` |
| 环境 | macOS（宿主自身在 DSH 沙箱内，PTC 使用隔离临时环境的 `danger-full-access`）；Node `v24.18.0`；pnpm `11.25.0` |
| 原始产物 | `evidence/m4/`（gitignored，不入库） |
| 报告 | [m4-verification-report.md](./m4-verification-report.md) |
| Schema | [m4-state-schema.md](./m4-state-schema.md) |

## 运行清单

| Run ID | 层级 | 命令 | 结果 | 产物 |
| :--- | :--- | :--- | :--- | :--- |
| m4-baseline | E1 | `pnpm build && pnpm test` | 22 文件 135 passed / 1 skipped（M3 基线） | `evidence/m4/baseline/build-test.log` |
| m4-unit | E1 | `pnpm test` | 28 文件 206 passed / 1 skipped | 终端输出 |
| m4-e2-native | E2 | `pnpm exec vitest run tests/native` | PASS（m4-chain 3、m4-compaction 2、evidence-occurrence 27、ptc-integration 等） | 终端输出 |
| m4-e2p-m2 | E2P | `pnpm e2e:m2` | PASS（19/19） | `evidence/m4/regressions.log` |
| m4-e2p-lock | E2P | `pnpm e2e:m3:lock` | PASS（12/12） | `evidence/m4/regressions.log` |
| m4-e3-m1 | E3 | `pnpm e2e:m1` | PASS | `evidence/m4/regressions.log` |
| m4-e3-m3 | E3 | `pnpm e2e:m3` | PASS（52/52） | `evidence/m4/regressions.log` |
| m4-e3-m3-headless | E3 | `pnpm e2e:m3:headless` | PASS（33/33） | `evidence/m4/regressions.log` |
| m4-e3-web | E3 | `pnpm e2e:m4` | PASS（52/52） | `evidence/m4/e2e-web/`、`evidence/m4/e2e-web.log` |
| m4-e3-headless | E3 | `pnpm e2e:m4:headless` | PASS（118/118） | `evidence/m4/e2e-headless/`、`evidence/m4/e2e-headless.log` |
| m4-gates | 门禁 | 见报告 §9 | PASS（compat/lint/typecheck/build/test/smoke/pack/smoke:packed/docs） | `evidence/m4/gates.log` |
| m4-e3-final | E3 | `pnpm e2e:m4:headless && pnpm e2e:m4`（最终构建产物上复跑） | PASS（headless + web） | `evidence/m4/e2e-final.log` |

## 关键断言（本索引摘要）

- **E1（单元与真实 SQLite）**：Schema v4 迁移（v1/v2/v3 → v4、历史行保留、重复迁移、未知更高版本拒绝）；作用域引用授权（同域命中、外域拒绝、旧无标签引用的保守处理）；不透明 cursor（往返、篡改、外域、条件不匹配）；通信池语义重复、事务幂等、Payload 冲突、UTF-8 字节预算；Continuation 解析矩阵（有效/缺失/过期/被替代/pending/撤销/外域）；Activation Context 装配（顺序、不可信标注、hash 稳定性、预算）；证据发生身份、配对字段、截断与完整性；Artifact 内容寻址、幂等落盘、篡改检测、孤儿回收、路径穿越拒绝。
- **E2（真实 Native Testkit）**：真实 `tool/call`/`tool/result` 与 `tool/ptc-dispatch*` 事件索引；控制工具不入工作证据；Continuation 以 Ref 发布、正文不进入 Lead 报告；Continue 装配进入新 Sidekick 的真实系统提示；Lead Repair Supplement 装配且最新优先；Fresh 不加载旧材料；双角色真实原生 Compaction（`compaction/start`/`compaction/end`）后 Session 身份与早期证据保持。
- **E3（真实 Host）**：见报告 §8。
- **E2P（真实跨进程）**：见报告 §9。

## 失败与限制

- 见报告 §10。原始失败日志保留在 `evidence/m4/` 对应目录。
