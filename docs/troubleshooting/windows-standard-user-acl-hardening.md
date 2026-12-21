# Windows 标准用户下私有存储 ACL 加固极慢（icacls /restore 1300）

## Symptoms（症状）

- 以**标准用户**（非管理员）运行插件或测试时，每次 SQLite open / artifact put 额外花费约 2 秒，批量 artifact 操作（如数百个对象的清理预览）放大到不可用量级。
- 进程观察可见每次写入都伴随一个 `powershell.exe -EncodedCommand` 子进程，单次约 2.2–3.1 秒。
- 直接探针复现：`icacls <parent> /restore <aclfile> /Q` 立即失败，退出码 1300，stderr 为 `Not all privileges or groups referenced are assigned to the caller.`

## Root Cause（根本原因）

`icacls /restore` 打开目标对象时请求的访问位超出对象所有者天然持有的 WRITE_DAC——在标准用户令牌下必然以 ERROR_NOT_ALL_ASSIGNED（1300）失败。FC-01 引入的原子 `/restore` 路径是在**管理员上下文**验证的（M8-D-FC-04，ledger F26），对该上下文成立；但 Windows 合同要求支持不提权的标准用户，此时 `/restore` 永远失败，加固每次都回退到 PowerShell `SetAccessControl`——其进程启动成本（约 1.5–2 秒 CLR 加载）才是历史上"2 s/object"的真正构成。

## Diagnostics（诊断方法）

1. 以目标标准用户运行 `whoami /user /fo csv /nh` 取 SID（注意必须走 `System32\whoami.exe`，避免 MSYS 工具链遮蔽——见 ledger F26）。
2. 对一个自建目录依次探针两条 icacls 路径并计时：
   - `icacls <parent> /restore <aclfile> /Q`（SDDL 替换语义，需特权）
   - `icacls <path> /inheritance:r /grant:r "*<SID>:(OI)(CI)F" /Q`（grant 序列，仅需 WRITE_DAC）
3. 观察加固期间是否出现 `powershell.exe -EncodedCommand` 子进程——出现即说明仍在走最终 fallback。
4. 参考探针：`probe-acl2.cjs`（M8-E win32 burn-down round 8，Windows Server 2022 标准用户实测：restore 1300 / grant 序列 7–8 ms）。

## Verified Solution（已验证的解决方案）

`hardenWindowsPrivatePaths`（`packages/host/src/infrastructure/persistence/windows-private-acl.ts`）自 win32-compat 烧穿起按三梯队执行：

1. `icacls /restore`——精确 SDDL 替换，提权上下文首选（外显式 ACE 也被移除）；
2. `icacls /inheritance:r /grant:r`——标准用户路径：先剥离继承项（中间态为**空 DACL**，fail-closed，不同于旧 `/reset` 序列的暴露窗口），同一调用内补 owner grant；实测 7–8 ms/对象；
3. PowerShell `SetAccessControl`——最终兼容 fallback，失败仍然抛出而非放任存储未加固。

已验证边界：

- grant 序列不保证移除**外显式** ACE（`/restore` 才会）；该残留需要跨用户先写入显式 ACE，而已加固的父链在普通跨用户场景下拒绝该写入，属已记录威胁模型边界。
- `icacls` 单次调用**不接受多个路径参数**（status 87 invalid parameter），per-path 循环是必然形态，不可按路径批量合并。
- 验证证据：win32-compat burn-down round 8/9（`af470bc`），标准用户全量 vitest 3380 passed / 0 failed / 470 s；orphan-cleanup 256-candidate 用例 12.8 s（修复前 >600 s 超时）。
