# M8-B3-FR Historical Object Mapping

决定：DEC-B3-15（FR 修订）。范围：仅 `packages/client/src/stats.ts` 的 1 个 Statement 与 10 个 Branch Location。R3/R4 的原始失败与逐项语义证明仍见 [R4 ledger](./m8-b3-r4-historical-object-ledger.md#4-eleven-row-ledger)；原始 Baseline 对象均真实存在、有命中，不是异常锚点。

**设计：EXACT_OBJECT_MAPPING。** 单靠 Git 行转换无法证明分支组中两个相似操作数的唯一对应，也无法据此安全地延伸 Statement 结束区间。为三个已人工对账的表达式引入通用 AST 编辑对应超出本轮范围。当前比较仅替换下表的确切坐标，匹配 Accepted Baseline 字节摘要、runId、base、历史对象宇宙、两端文件摘要、目标 provider 对应 metric 的完整 map 摘要和唯一真实 target。旧坐标或新目标不唯一、源码或 provider 结构漂移时，不使用该映射。零命中仍进入正常 regression 判定；没有豁免。

## 对象对账

原始命中来自独立 checkout `21d0272…` 中 sealed run `caa03602-b465-453f-a352-ac8f347dba6a` 的 `coverage-final.json`（SHA-256 `63ae78e1ca94a44aa1ead74683ff838adb8222b08d31f90db5fb3cd97df2cdbf`，与其 run manifest 一致）。候选命中来自保留的 R4 sealed run `efd21be5-8b5b-4e83-8c92-e743ab0f4afd`；不是尚未执行的 FR 正式采集结果。`binary-expr` 后的数字是 provider location index，key 中的另两项是起始行、列；表内 Branch Location 结束均在同一行、`column=null`。

| Metric | Accepted key / hits | 线性转换错误 key | R4 实际 provider key / hits | 对应源码 |
| --- | --- | --- | --- | --- |
| Statement | `206:2:212:null` / 313 | `252:2:258:null` | `252:2:262:null` / 424 | `hasAnyData` 同一 return，尾部增加 4 个 `\|\|` 操作数 |
| Branch | `370:binary-expr:8:378:7` / 79 | `445:binary-expr:8:457:7` | `445:binary-expr:12:457:7` / 109 | `sameFigures` 的 `left.model === right.model` |
| Branch | `370:binary-expr:9:379:7` / 79 | `445:binary-expr:9:458:7` | `445:binary-expr:13:458:7` / 109 | `left.hasData === right.hasData` |
| Branch | `389:binary-expr:4:393:7` / 20 | `478:binary-expr:4:488:7` | `478:binary-expr:10:488:7` / 18 | `sameSnapshot` 的 `left.sidekickSessions === right.sidekickSessions` |
| Branch | `389:binary-expr:5:394:7` / 10 | `478:binary-expr:5:489:7` | `478:binary-expr:11:489:7` / 9 | `sameStrings(left.models, right.models)` |
| Branch | `389:binary-expr:6:395:7` / 10 | `478:binary-expr:6:491:7` | `478:binary-expr:13:491:7` / 9 | `left.cacheHitRatio === right.cacheHitRatio` |
| Branch | `389:binary-expr:7:396:7` / 8 | `478:binary-expr:7:492:7` | `478:binary-expr:14:492:7` / 9 | `left.generationRate === right.generationRate` |
| Branch | `389:binary-expr:8:397:7` / 8 | `478:binary-expr:8:493:7` | `478:binary-expr:15:493:7` / 9 | `left.coverage === right.coverage` |
| Branch | `389:binary-expr:9:398:7` / 7 | `478:binary-expr:9:494:7` | `478:binary-expr:16:494:7` / 9 | `left.partial === right.partial` |
| Branch | `389:binary-expr:10:399:7` / 7 | `478:binary-expr:10:495:7` | `478:binary-expr:17:495:7` / 9 | `left.missing.sessions === right.missing.sessions` |
| Branch | `389:binary-expr:11:400:7` / 7 | `478:binary-expr:11:496:7` | `478:binary-expr:18:496:7` / 9 | `sameStrings(left.missing.metrics, right.missing.metrics)` |

Statement 原始结束行为 212，零计数 insertion `@@ -212,0 +259,4 @@` 后旧结束行映射到 258，而同一表达式的真实结束行已到 262。分支的 group 起点与 location 行列本身转换正确，但 `sameFigures` 插入了 4 个前置兄弟；`sameSnapshot` 前置插入 6 个，并在 `models` 后增加 `sidekickModels`，导致 provider index 分别偏移 6 与 7。所有历史操作数源码保留；没有合并两个历史义务。

保留的 R4 provider 数据在 FR 比较器上的诊断结果：原始 Unverified 11，11 个目标各自取得实际命中，校正后此文件 regressions/unverified/anomalies 均为 0。该诊断不替代统一候选上的正式 Historical gate。
