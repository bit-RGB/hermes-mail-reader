![Mail Reader — NetEase 163 / 126 inboxes in Hermes Desktop on Windows](docs/mail-reader-cover.png)

# 📬 Mail Reader

**Read NetEase 163 / 126 inboxes inside Hermes Desktop on Windows.**

在 Windows 版 Hermes Desktop 内读取网易 163 / 126 邮件，支持多账号切换和中英文界面。

- 搜索发件人或主题，查看正文并按需下载附件。
- 已读和星标状态同步到邮箱服务器；不发送、不删除邮件，不使用 AI。

## ⚡ 快速安装 / Quick install

```bash
hermes plugins install mail-reader --no-enable
hermes plugins enable mail-reader
```

在 Hermes Desktop 的插件设置中启用 **Mail Reader**，然后从侧栏打开 **Mail / 邮件**。首次使用请[配置邮箱授权码](#配置邮箱)。

In Hermes Desktop, enable **Mail Reader** in Plugins, then open **Mail** from the sidebar. Use **Account settings** to add your mailbox with a NetEase IMAP client authorization code, not your webmail password.

## 功能与边界

- 进入「邮件」页面时先确认当前账号，再显示其缓存并自动刷新一次；打开单封正文不重刷列表，无定时轮询。顶部邮件/手动刷新栏已移除；字体继承 Hermes，收藏星标直接使用当前主题强调色填充。
- 搜索服务器整个 INBOX 的发件人或标题；不搜索正文或附件，不把本地搜索当作服务器结果。
- 打开正文后自动同步已读；详情页可标为未读；点击行内星标立即同步。每封写回后读取服务器 flags 确认，失败显示明确结果。列表不显示已读、未读、加星、取消星标四个批量操作按钮。
- 正文读取使用 PEEK；只有前端成功显示后才单独申请标为已读。
- 列表按 50 封分批，滚动接近底部自动追加后续邮件，不显示底部分页栏或总数/页码；加载失败保留现有行，可重试，不自动轮询。复选框和星标不打开正文；全选作用于已加载邮件。
- 缓存列表和已打开正文，断网可看缓存。附件只在点击时从服务器获取，由原生保存窗口另存。
- 点击当前账号就地展开已添加账号并高亮当前项，选择其他账号后清空旧详情、加载其缓存并刷新一次；重复选择当前账号不联网。
- 点击账号设置打开Hermes原生应用内弹窗，显示已添加账号和新增表单；不占用列表空间，关闭或Esc退出并清空输入。新增只保存，不自动切换，不刷新现有列表或正文，结果在弹窗内显示。
- 不包含发送、回复、转发、删除、移动、归档、Gmail、AI 分析。

## 开发与测试

在 Hermes 运行环境中执行（系统 Python 需要自行提供 FastAPI、httpx、ruamel.yaml；不要误用另一个 pip）：

```bash
python -m unittest discover -s tests -v
node --test tests/frontend.test.mjs
node --check desktop/plugin.js
```

生产核心 `mail_reader/` 仅使用 Python 标准库；REST 使用 Hermes 自带 FastAPI；安装器使用 Hermes 自带 ruamel.yaml。前端是无构建的 ESM，仅使用 Hermes SDK 和宿主 React。

## 界面语言与升级

Open **Mail → Account settings → Language** in Hermes Desktop. The default follows the desktop locale (Chinese on zh-* systems, English otherwise); the choice is saved on this desktop and does not change Hermes' language or translate email content.

界面语言默认跟随桌面端系统语言（中文系统为简体中文，其余为英文）；可在 Hermes Desktop 打开 **Mail → Account settings → Language** 随时切换。该选择仅影响插件界面，不改变 Hermes 全局语言或邮件原文。

升级后如果仍加载旧的后台接口，请在合适时间重启负责该接口的 Hermes 进程。**Reload desktop plugins** 只重载前端，不更新已挂载的后台接口。

## 配置邮箱

1. 网易网页版邮箱开启 IMAP 客户端服务，并创建客户端授权码（不是网页登录密码）。
2. 点击插件「账号设置」打开应用内弹窗，查看已添加账号，在下方填写完整的 `@163.com` 或 `@126.com` 地址与授权码并保存。**不要在聊天中发送授权码。**
3. 新增只保存，已有当前账号时不会自动切换；从左侧当前账号菜单选择新账号后，加载其缓存并刷新一次。首次添加会设为当前账号，重新进入邮件页面自动收信；未配置时不连接。重复邮箱会提示已存在，不覆盖原授权码。
4. 原单账号格式自动兼容，正常读取不重写；首次成功添加或切换时写入加密账号集合，旧邮件缓存保留。账号列表、授权码和邮件状态按当前profile隔离。
5. 真实状态测试必须使用专用测试邮件，用户先授权，再验证自动已读、手动未读和星标，并在网易网页版核对。

## 🔒 隐私与安全 / Privacy & security

- **Network:** IMAPS on port 993 to NetEase `imap.163.com` / `imap.126.com` only for mailbox operations. No telemetry, no AI, no polling, no agent tools, and no hooks. Read and star flags sync back to the mail server; links open in your browser only when clicked.
- **Credentials:** NetEase client authorization codes are stored per profile in `<hermes-home>/mail-reader/credentials.bin`, encrypted with Windows DPAPI, with no plaintext fallback.
- **Local data:** Mail lists and opened bodies are cached **unencrypted** in `<hermes-home>/mail-reader/mail.sqlite3`. On-demand attachment downloads use `<hermes-home>/mail-reader/downloads/`; files older than 24 hours are pruned on a later download.
- **Updates:** No self-updating code; the Hermes plugin catalog pins the reviewed version.

- 授权码使用 Windows 当前用户 DPAPI 加密，保存在 `<home>/mail-reader/credentials.bin`；不可用时拒绝保存，不回退明文。
- `<home>/mail-reader/mail.sqlite3` 中的列表和已打开正文**未加密**，属于敏感邮件数据；不要上传或共享该文件。
- HTML 严格允许列表过滤，并在前端 sandbox/CSP 隔离；脚本、表单、外部图片和远程资源不加载。外链单独显示，仅用户点击后交系统浏览器。
- 附件安全限制：正文合计 2 MiB、单附件编码数据和解码结果各不超过 20 MiB。较大的 base64 附件可能先达到编码上限；此时明确报错，不静默截断。
- 附件临时文件位于 `<home>/mail-reader/downloads/`，24 小时后在下次下载时清理。原生保存取消后，临时文件仍按此规则保留。
- 不自动执行附件，不把邮件或凭证发送给 AI；无代理工具能够读取邮箱。
- 账号切换后缓存按账号隔离保留；服务器 UIDVALIDITY 变化会使旧标识失效，重新进入邮件页面刷新。

## 停用与清理

在桌面插件设置关闭邮件界面；如需停用后端，从当前 profile 的 `plugins.enabled` 移除 mail-reader（不要移除其他插件）。关闭后可保留缓存。若确认不再需要数据，先停用，再由用户删除当前 home 下的 `mail-reader/` 数据目录；不要误删其他目录。DPAPI 密文不保证可迁移到另一 Windows 用户或机器。

## 验收状态

自动测试、界面验证、安装及提供商实测分别记录在 `docs/verification.md`。
**模拟协议测试和 DPAPI 往返不代表 163 / 126 真实账号验收通过。**

设计：`docs/superpowers/specs/2026-10-28-mail-reader-design.md`；接口：`docs/core-interface.md`。
