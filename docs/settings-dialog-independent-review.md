# 账号设置弹窗独立审查

## 范围与结论

仅审查由内联设置改为 Hermes SDK 应用内弹窗的小变更，依据 docs/superpowers/specs/2026-10-30-settings-dialog-design.md。检查项目 plugin/desktop/plugin.js、tests/frontend-settings-dialog.test.mjs，并与指定的已安装 mail-reader/plugin.js 前端基线对照；intelligence-feed/plugin.js 第 281–285 行仅用作 Dialog 组合方式参考，未修改。

Critical：未发现。
Important：发现一项关闭时焦点恢复缺陷，见下文。除该项外，在本次审查范围内未发现其他 Critical / Important 问题。测试通过不等于真实 SDK 验收通过。

## Important：保存未完成时关闭弹窗，焦点恢复目标仍被禁用

证据：

- plugin/desktop/plugin.js:499 的 onCloseAutoFocus 无条件 event.preventDefault()，随后查找外部“账号设置”按钮并调用 focus()，没有可聚焦性判断或备用焦点目标。
- 第 532 行将该按钮的 disabled 设置为 saving || switching || !account。
- 第 466、478 行表明 saving 从提交保存到请求 finally 才解除；第 483、517 行允许在请求进行中关闭设置，但不会解除 saving。这符合“不取消已提交保存”的要求，却使关闭自动聚焦的目标暂时不可聚焦。
- tests/frontend-settings-dialog.test.mjs:44–48 已覆盖关闭 pending save 后不会重新打开；第 50–54 行焦点测试仅注入始终可调用的假 focus()，未覆盖禁用触发按钮的组合场景。

影响：保存请求尚未完成时点击“关闭设置”，或由 SDK 关闭弹窗，回调试图聚焦被禁用的原生按钮，同时阻止默认恢复行为，无法保证键盘焦点回到页面内可操作位置。请求长期未返回时该状态可持续。弹窗内主动切换账号期间也存在相同的目标禁用条件。

建议：保持保存锁和多账号逻辑不变，仅在关闭焦点回调中为禁用或已不存在的外部触发按钮提供页面内可聚焦的备用目标；补充 pending save 关闭时的组合测试。实际 SDK 回调时序和最终焦点位置仍需真实桌面环境验证，本次未将静态缺陷判定冒充原生运行复现。

## 其余重点检查

- SDK 组合：第 1、498–501 行使用 Dialog、DialogContent、DialogHeader、DialogTitle、DialogDescription，与指定 intelligence-feed 参考组合一致；使用受控 open，SDK 关闭统一进入 closeSettings。
- Portal 样式：第 500 行在内容内部增加 mail-reader 类，使第 30–41 行的表单后代选择器不依赖原页面 DOM 祖先关系。内部容器以 inline 样式解除 height、minHeight、padding、border 的页面约束；DialogContent 只设置尺寸、最大高度、纵向滚动和字体，没有覆盖 SDK 弹窗背景或定位。实际 portal 布局、主题及窄屏视觉效果未实测。
- 私密字段：第 483 行关闭清空邮箱与授权码，第 484 行打开也清空；第 468、478 行保存提交及结束清空授权码。关闭不会取消已提交请求；异步函数中的 secret 与请求载荷仍可能存活至请求结束，不能把清空 UI 状态解释为清除进程内所有秘密副本。完成路径没有重新打开弹窗。
- 无隐式刷新或选择：打开和关闭设置不调用 REST；成功添加的合成测试在操作后仅观测到 /accounts。原 selectAccount、saveAccount、scope 与异步守卫代码逐段比较一致。已有 saveAccount 在服务端返回不同当前账号标识时清理正文的防护仍保留（第 474 行），不是本次新增行为；未对后端契约另作扩展审查。
- 正文不因开关弹窗被主动拆除：工作区与正文仍位于设置条件之外，正文渲染代码与基线完全相同；合成测试检查打开设置和成功保存后纯文本正文仍存在。未将文本存在断言当作真实 iframe 挂载身份的证明。

## 实际执行命令与结果

工作目录：C:/Users/dell/Desktop/邮件读取插件

命令一：

    node --test tests/frontend-settings-dialog.test.mjs

结果：退出码 0；tests 7，pass 7，fail 0，cancelled 0，skipped 0，todo 0；duration_ms 127.7414。覆盖受控弹窗、显式关闭字段清理、模拟 SDK 关闭、成功添加无刷新/选择、错误展示、保存期间关闭，以及外部触发按钮焦点回调。

命令二（仅读取两份指定前端源码，比较指定连续代码段）：

    node --input-type=module -e 'import fs from "node:fs"; const a=fs.readFileSync("C:/Users/dell/AppData/Local/hermes/desktop-plugins/mail-reader/plugin.js","utf8"); const b=fs.readFileSync("plugin/desktop/plugin.js","utf8"); for (const [name,start,end] of [["account scope / async guards","function MailScope(","  const disabled ="],["reader rendering","    h(\u0027article\u0027, {","    h(\u0027footer\u0027,"]]) { const slice=s=>s.slice(s.indexOf(start),s.indexOf(end,s.indexOf(start))); console.log(name+": "+(slice(a)===slice(b)?"IDENTICAL":"DIFFERENT")); }'

结果：退出码 0，输出：

    account scope / async guards: IDENTICAL
    reader rendering: IDENTICAL

另通过只读文件工具查看设计、指定源码和测试；报告目标原先不存在。未读取测试 harness 源码或其他未授权文件。

## 限制与操作边界

- Node 测试使用 SDK 替身；直接调用 onOpenChange(false) 并非真实 Esc / X 的事件验证，直接调用 onCloseAutoFocus 并非真实 FocusScope 验证。
- 本次未运行浏览器或真实桌面 SDK。HTML dialog fixture 中 Tab 可以落到 body；不能据此声称真实 SDK 的焦点圈定、Tab 循环、自动聚焦或关闭焦点恢复已经验收。
- 未执行全量前端、Python、安装或哈希回读，也不追认设计中历史 RED/GREEN 或验收记录；本报告只记录本次实际执行。
- 未读取真实凭证、用户邮件数据、config/auth；未连接邮箱提供商、安装、重启、使用 Git、调用模型或子代理。唯一写入为本报告，未修改项目源码、测试或任何已安装插件。
