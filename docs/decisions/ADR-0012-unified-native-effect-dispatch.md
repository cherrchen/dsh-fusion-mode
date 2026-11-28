# ADR-0012：统一原生 Effect Dispatch 与安全边界

| 属性 | 内容 |
| :--- | :--- |
| 编号 | ADR-0012 |
| 状态 | Accepted（M3） |
| 日期 | 2026-11-28 |
| 关联 | ADR-0003、ADR-0009、AC-05、AC-22、AC-24 |

## Context（背景）

M2 在业务 Effect 标记 `sent` 之后、真正调用原生接口之前仍存在异步边界（动态 import、Agent 句柄查找、参数准备）。用户 Stop 可以插入该窗口，造成“已记为已发送但未真正执行”或“Stop 后仍发起原生调用”。Activation Handle 的登记也依赖 Activation 成功返回，启动中的操作缺少可取消句柄。

## Decision（决策）

1. **单一 Effect Dispatch 合同**（`application/effect-executor.ts`）：
   - **prepare**：所有可能等待的准备（动态 import、Agent/服务查找、参数组装），可被 AbortSignal 取消；
   - **finalize**：同步重读持久状态并核验 Scope、目标身份、Effect 状态、Owner、Epoch、Stop；通过后在同一同步块写入 `sent`；
   - **invoke**：同步发起原生调用；
   - **accepted/failed/uncertain**：回执重新进入域队列，按当前代际写入。
2. **finalize 与 invoke 之间不得存在 await**：Stop 是同步写入并立即 abort 的活动，无法插入同步块。
3. **取消句柄先登记**：每次尝试在 prepare 前登记 AbortController 到 Activation Handle Registry，Stop 可取消尚未返回回执的启动；不依赖 Activation 成功返回后才登记的 live handle。
4. **三态区分**：尚未调用（intended→failed）、已取得可信回执（sent→confirmed）、已尝试但无法确认（uncertain，禁止重放）。公开 seam 在发布前 reject 视为已知失败；发布后的异常结算走回执路径。
5. **回执代际核验**：所有 receipt 在域队列内重新核对 Epoch/Stop 后写库；过期回执只补审计，不恢复执行资格。

## Alternatives（备选方案）

- **在每次原生调用前 sleep/延迟等待**：不可证明且浪费，被否决。
- **依赖 Activation 返回后再登记取消句柄**：无法取消启动中的操作，被否决。
- **把 reject 一律视为 uncertain**：会把可证明未发生的副作用误判为不确定，降低可用性；改为区分发布前/后。

## Consequences（影响）

- Effect 执行路径多一层抽象，但所有 Handoff 类型共享同一可靠性论证。
- 测试需同时断言原生调用次数/请求数与数据库字段；仅查字段不足以证明 Stop 竞态。
- 运行时异常仍可能需要 Uncertain 冻结；M6 的用户恢复交互可在此基础上实现。
