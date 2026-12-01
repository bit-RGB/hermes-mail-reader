# 0.1.1 视觉修订与安装记录

## 本次交付

按用户五项反馈更新：图标导航且仅选中高亮；删除列表四个批量按钮；行星标无外围背景/边框；原生主题配色（含隔离HTML正文）；A版右侧详情卡片，增加关闭/Escape、展开收起动画和关闭恢复列表全宽。

## 实际证据

- 最终运行 Python unittest：77 tests，OK；Node：29 tests，29 pass，0 fail；node --check：exit 0。
- 新增7项回归用已安装旧0.1.0前端重跑：7 fail；新版通过，见 visual-red-baseline.txt。
- 独立只读复核：无可复现阻塞，29项前端测试通过。之后父代理针对浏览器发现的正文绘制问题补容器非零宽挂载、按主题重挂载及观察器清理，并重新执行全量回归。
- 真实React/Chromium + SDK/REST fixtures：12项功能检查及16项视觉/动画检查通过。阴影、字体、组件控件仍以真实Hermes SDK挂载为最终视觉验收，不用fixture冒充真实宿主。
- 隔离正文曾出现 onLoad 已触发但body宽高为0、截图空白；重建iframe能恢复。修订后真实frame可见布局588×182.28125，暗色文字/背景与宿主一致；截图已能看到正文。
- 明暗截图：mail-reader-0.1.1-light.png、mail-reader-0.1.1-dark.png；均为模拟邮件。
- reduced-motion 分支已有支持；本轮额外浏览器操作因测试页目标/元素失效未完成，不将其列为额外已通过的浏览器验收。

## 安装与回读

最终测试通过后已执行 `python scripts/install.py --apply`，applied:true。

当前home：`C:/Users/dell/AppData/Local/hermes`。

- 前端两处路径、plugin.yaml、API及7个核心Python文件已与源码逐一SHA256比较，一致。
- config.yaml 中 mail-reader 已启用且未禁用。
- 配置备份：`config.yaml.mail-reader-20261029-110848-250bd4.bak`。
- 原插件备份：`plugin-backups/mail-reader-20261029-110848-250bd4/`，已检查存在。
- 完整回读结果：install-checks-0.1.1.json。

没有读取授权码、连接真实邮箱、刷新或变更真实邮件、重启应用/网关、修改桌面核心或提交Git。

真实renderer热重载尚未直接确认（桌面CDP端口拒绝连接）；如仍显示旧界面，使用 Reload desktop plugins。163/126真实账号和系统另存现场验收仍待用户配置、授权专用测试邮件。
