# 0.1.5 设置弹窗交付

用户通过clarify确认应用内独立弹窗、沿用Hermes样式。使用已安装intelligence-feed同款SDK Dialog/Content/Header/Title/Description组合；不创建系统窗口、不自制生产遮罩、不修改核心或后端。

受控Dialog不占列表空间，portal内部表单显式继承mail-reader样式及字体，解除页面高度约束，保留SDK定位/背景，限制视口宽高并可内部滚动。关闭清空两输入；保存仍只新增，不刷新/切换、不关闭正文，提示在弹窗内。保存中可关闭，已提交操作继续，不重新打开弹窗。

## 实测

- frontend-tests-0.1.5.txt：79 tests，79 pass，0 fail。新弹窗8项；最初6项0pass/6fail；外部触发恢复与禁用触发回退分别有单独RED证据。
- python-tests-0.1.5.txt：95 tests，OK；node --check成功。
- settings-dialog-browser-results.json：16项通过，真实React/Chromium与SDK/REST替身。包括portal、布局及请求不变、保留打开正文、保存及失败提示、关闭敏感字段、主题字体、原生Esc、375px视口、pending关闭回退与完成后不重开。
- accounts-browser-0.1.5.json：19项账号切换/缓存/刷新/隔离/正文/星标/菜单回归通过。
- 安装：当前home已应用0.1.5，12目标哈希一致、启用与配置/包备份存在；已安装API在合成临时home执行通过。见install-checks-0.1.5.json；未读真实凭证、未连接真实邮箱、未重启、未提交Git。

## 独立审查与修复

settings-dialog-independent-review.md：gpt-6.1-sol-900k / openai-codex，usage记录completed=true、failed=false。发现保存/切换中设置触发按钮禁用，onCloseAutoFocus无法恢复到它。父代理增加pending组合回归，RED实际0!==1；修复为触发按钮可用则聚焦，否则聚焦tabIndex=-1的邮件根元素，不解锁保存。浏览器实际观测closed=true、focus=邮件、tabIndex=-1、stillSaving=true，完成后不重开。见settings-dialog-disabled-focus-red.txt与浏览器JSON。最终修复由父代理验证，未声称再次独立复核。

## 验证限制

实际Hermes SDK挂载、FocusScope及真实邮箱未实测。HTML dialog替身的严格Tab圈定断言曾失败：12次遍历中一次焦点落到BODY，原始samples和限制保留在native_tab_observation；未修改生产逻辑迁就替身，未计为通过，也不将替身行为推断成真实SDK结果。先前一次浏览器视口未固定导致居中断言失败；固定1280x850后重跑通过，375x640另有有界布局通过。截图仅合成数据，不冒充真实宿主。

本次为前端变更；如界面仍旧，可重新加载桌面插件。若此前0.1.4新增的后端接口还未加载，其原有重启需求不由这次前端变更解决。
