<div align="center">

# 故障排查（Troubleshooting）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

已经验证、具有重复价值的问题处理经验，每条记录通常包括：

- Symptoms（症状）；
- Root Cause（根本原因）；
- Diagnostics（诊断方法）；
- Verified Solution（已验证的解决方案）。

## 不应该存放什么

不要把所有一次性报错都记录进来。

只有预期会复发、且排查成本较高的问题才值得记录。

## 当前状态

- [windows-standard-user-acl-hardening.md](./windows-standard-user-acl-hardening.md)——Windows 标准用户下私有存储 ACL 加固极慢（`icacls /restore` 1300 → grant 序列梯队）

## 推荐命名

使用小写中划线命名，例如：

```text
<symptom-or-topic>.md
```
