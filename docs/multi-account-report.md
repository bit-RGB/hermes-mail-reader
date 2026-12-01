# 0.1.4 多账号与星标修订验收

## 已交付

- 星标第二列关闭文字省略并加宽，完整容纳按钮；发件人和标题仍保留正常省略。
- 左侧当前账号可点击，就地弹出已添加账号，排他高亮；选择其他账号先清空旧正文、筛选、选择与续载状态，再读回所选账号、显示其缓存、刷新一次。选择当前账号不联网。
- 账号设置内直接显示「已添加账号」和「添加账号」邮箱/授权码/保存，不使用新窗口或Dialog。添加已有当前账号之外的新账号只保存，不切换、不刷新、不关闭当前正文；首次添加设为当前，重新进入页面收信。
- 原单账号DPAPI格式读取不改写，成功变更时迁移为加密账号集合，保留原账号授权码和按账号隔离的SQLite缓存；重复添加不覆盖原授权码。
- 作用域绑定覆盖列表、刷新、搜索、正文、flags和附件。仅零/单账号兼容旧省略调用；两个及以上账号省略也在同一profile锁内拒绝ACCOUNT_SCOPE_REQUIRED409。显式null/错误格式拒绝400，旧账号scope拒绝STALE_ACCOUNT409。

## 实际验证

|层次|结果|证据|
|---|---|---|
|Python全量|95 tests，OK|python-tests-0.1.4.txt|
|前端唯一聚合入口|71 tests，71 pass，0 fail|frontend-tests-0.1.4.txt|
|JS语法|node --check成功|最终安装验证组合命令exit0|
|React/Chromium账号、内联设置、原生滚轮与键盘|21项通过|multi-account-browser-results.json|
|进入刷新与字体/星标主题|12项通过|multi-account-browser-regressions.json|
|详情开合、主题与视觉|16项通过|同上|
|滚动续载、表头与原生CDP拖动|13项通过|multi-account-scroll-drag-results.json|
|浏览器合计|62项，按文件解析汇总，无重复Node入口相加|multi-account-test-summary.json|
|已安装代码哈希|12个目标全部与源码一致|install-checks-0.1.4.json|
|已安装API隔离临时home运行|添加不切换、选择读回、缓存/合成刷新、拒绝缺失与过期scope通过|scripts/verify_installed.py及安装校验JSON|

测试使用合成账号/transport，DPAPI只处理测试生成的字符串。浏览器使用真实React/Chromium，但SDK、REST及保存器为fixtures，不冒充真实Hermes SDK或提供商验收。

## 回归与独立复核

- 新功能先执行RED，之后实现；星标单元格CSS、旧账号/旧正文/旧iframe/旧行事件/旧搜索/旧下载、初始化身份门控均有回归。保存不切换的新契约替代旧PUT覆写语义，保留其他原回归断言。
- 同模型gpt-6.1-sol-900k独立审查发现I-1（多账号允许省略scope）和M-1（捕获内部滚动关闭菜单）。两项均先复现失败，再修复，定向复检确认关闭、无新增Critical/Important。见multi-account-independent-review.md与multi-account-independent-recheck.md，实际模型/provider见两个usage.json。
- 追加旧flags迟到回包和多账号全家族动作scope检查；真实浏览器验证17个账号时菜单内部滚动不关闭。原生滚轮滚动180px保持展开；原生ArrowDown/Enter选择下一账号后恰有选择/读回/缓存/刷新四次请求。
- 星标在20px字体、150%缩放下实测单元格57px、按钮36px，text-overflow为clip且按钮完整容纳；文本列仍为ellipsis。
- 截图mail-reader-0.1.4-account-menu.png与mail-reader-0.1.4-inline-settings.png均为标明合成数据的浏览器证据。

## 安装与备份

仅安装当前home：C:/Users/dell/AppData/Local/hermes。前端两处、清单/manifest/API和七个核心文件共12个目标回读哈希通过，插件启用、配置与包备份存在。具体最终路径见install-checks-0.1.4.json；首次升级的0.1.3备份路径也保存在install-initial-0.1.4-result.json。未读取真实授权码、未清理邮件缓存、未修改其他profile、未重启、未提交Git。

## 尚需用户操作与验证边界

当前有效plugins.isolation为in_process。已运行旧插件的路由不会因未知子路径而重新扫描，因此新增多账号后端接口需要用户在合适时间重启Hermes/其后台进程。安装器没有重启；单独Reload desktop plugins不等于更新后端。已安装新版代码已在隔离home实际运行通过，不代表当前旧后端已热更新。

未测试真实163/126登录、服务器搜索/状态写回、真实授权码迁移、原生系统保存框或跨进程并发写同一profile。不得将本报告的合成验证解释为真实账号验收。
