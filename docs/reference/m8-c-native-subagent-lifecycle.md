# M8-C Native Subagent Restriction Lifecycle（C0 / M8CE-05）

> 问题来源：M8-B 提交后的独立源码审查。测试：[`tests/native/m8-c-native-subagent-lifecycle.spec.ts`](../../tests/native/m8-c-native-subagent-lifecycle.spec.ts)。

## 1. 真实 rc.5 作用域合同

`@deepseek-ai/dsh-tools` 的 `tools.restrict(filter)`：

- 必须通过 **Agent scoped context**（`agent.ctx`）调用；全局 Context 调用直接抛错；
- 返回的 disposer 是 **Context-scoped effect**，随该 Agent Context 结束而释放；
- 它不是 Session-scoped，也不会自动跟随 durable preset 变化。

因此，用 `Set<sessionId>` 记录“已安装 restriction”与真实所有权不匹配。

## 2. 入口缺陷（已复现）

Entry 实现 `restrictNativeDelegation(agent)`：

```ts
if (!isFusionRolePreset(preset)) return
const sessionId = String(agent.session.id)
if (this.nativeDelegationRestricted.has(sessionId)) return
this.nativeDelegationRestricted.add(sessionId)
restrictNativeSubagentTools(agent.ctx)
```

| 场景 | 结果 | 性质 |
| --- | --- | --- |
| **F1-A**：默认 Standard → blank Hero 选择 Fusion → 第一次请求 | `agent/created` 时 preset 还是 Standard，restriction 未安装；之后 preset 改为 Fusion 也没有重新评估 | Layer 1 缺失；仅靠 Layer 2 execution denial 兜底 |
| **F1-B**：默认 Fusion → blank Hero 选择 Standard → 第一次请求 | `agent/created` 已安装 restriction；preset 改为 Standard 后 restriction 仍在同一个 Agent Context | **普通 Session 丢失 native delegation 工具的 capability leak** |
| **Dispose/resume 同一 Session id** | 新 Agent 的 `restrictNativeDelegation` 被旧 Session-id `Set` 去重，restriction 不安装 | 新 Context 缺失 Layer 1 |
| 插件 unload/reinstall | 旧 restriction 不随插件释放；新实例也无法识别旧 filter | disposer 所有权不清晰 |
| 普通 Native Session / Agent Team | Entry 不会主动限制普通 Session；但 F1-B 的 stale restriction 会污染切回 Standard 的 Session | 角色隔离被破坏 |

## 3. 修复

1. **per-Agent 所有权**：`Map<Agent, () => void>` 记录本实例在该 Agent Context 上安装的精确 disposer。
2. **preset 变更调和**：`session/event` 观察到 `agent-preset/selected` 时，用 live Agent 重新评估：
   - Fusion role → 无则安装；
   - 非 Fusion role → 有则 lift。
3. **首次 claimed 输入**：`agent/inbox/claimed` 在 step 准备前再次调和（覆盖 F1-A）。
4. **Agent dispose**：释放并移除该 Agent 的记录；resume 的新 Agent 重新安装。
5. **插件 unload**：释放本实例安装的全部 restriction 并清空 map；reinstall 时遍历 `agents.list()` 重新评估。
6. **Layer 2 不变**：`executionDenial` 仍按 durable effective preset 拒绝 native delegation 调用，独立于 Layer 1。

## 4. 验证

真实 native testkit（真实 Agent loop、tool registry、PTC、preset selection；仅 provider scripted）：

| Oracle | 断言 | 结果 |
| --- | --- | --- |
| F1-A | Standard blank Agent → 选择 Fusion → 在第一次发送前 delegation 工具消失；binding 最终为 lead | PASS |
| F1-B | Fusion blank Agent → 选择 Standard → delegation 工具恢复；无 durable binding | PASS |
| Dispose/resume | 同一 Session id 的新 Agent 重新安装 restriction；旧 map 记录为 0 后恢复 1 | PASS |
| Unload/reinstall | unload 后 restriction 0；reinstall 后 Fusion Agent 重新 restricted；ordinary Agent 从未在 map 中 | PASS |
| 既有 M8-B3 restriction | 两个 Fusion 角色不可见 delegation；ordinary Session 保留；PTC SDK 不声明；Layer 2 denial；child creation = 0 | PASS（`tests/native/m8-b3-native-subagent-restriction.spec.ts`） |
| 单元 capability 合同 | `isFusionRolePreset` / deny list / denial | PASS（`tests/unit/m8-b3-native-capabilities.spec.ts`） |

## 5. 结论

| 项 | 判定 |
| --- | --- |
| Native Subagent restriction 生命周期风险 | **FIXED / VERIFIED** |
| F1-A / F1-B | CLOSED |
| Dispose/resume | CLOSED |
| Unload/reinstall | CLOSED（disposer 释放 + reinstall 重新评估） |
| 普通 Native Session / Agent Team | 不污染（existing + new Oracle） |
| Upstream DSH 修改 | 无 |
| 产品合同变更 | 无（DEC-B3-19 保持） |
