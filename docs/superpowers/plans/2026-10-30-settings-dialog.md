# 账号设置弹窗 Implementation Plan

> Execution: 本会话按superpowers/executing-plans执行。用户已选择应用内弹窗。禁止Git提交。

**Goal:** 将已有账号设置从内联区域移至Hermes SDK弹窗。
**Architecture:** 保留MailPage全部账号状态/接口，只替换设置容器；Dialog onOpenChange统一关闭与敏感字段清理。Portal内表单独立带mail-reader样式范围，DialogContent保留原生定位/主题。测试SDK替身补充与已安装原生用法一致的组合组件。
**Tech Stack:** React ESM、Hermes Dialog组件、Node harness、unittest、Chromium fixtures。

## Task 1: RED
- tests/frontend-settings-dialog.test.mjs创建打开Dialog/无内联占位、关闭清空两字段、受控关闭、保存不切换与状态在弹窗内、pending保存关闭场景。
- node --test tests/frontend-settings-dialog.test.mjs > docs/settings-dialog-red.txt 2>&1；确认因缺少Dialog失败。

## Task 2: GREEN
- plugin/desktop/plugin.js导入Dialog、DialogContent、DialogHeader、DialogTitle、DialogDescription；外层受控Dialog，内层保留账号表单，用closeSettings统一关闭清字段；设置内显示notice，主界面仅关闭时显示notice。
- tests/frontend-harness.mjs补SDK组件替身；tests/frontend-browser-sdk.mjs补以原生HTML dialog模拟的SDK组件，明确非真实SDK。
- 修改frontend-accounts.test.mjs被需求替代的一条无Dialog断言，保留保存/账号隔离断言；聚合入口导入新增测试。
- node --test tests/frontend.test.mjs；node --check plugin/desktop/plugin.js；python -m unittest discover -s tests -q。

## Task 3: Verify/install
- Chromium合成测试检查遮罩、布局不变、Esc、焦点循环/恢复、关闭重开密码空白、保存成功/失败可见；必要时更新旧内联fixture断言。
- 版本0.1.5，更新README/CHANGELOG/verification；安装器dry-run后apply，仅当前profile、不重启；逐文件回读SHA-256及启用/备份。
- 保留真实SDK/邮箱未验收边界，简要交付。
