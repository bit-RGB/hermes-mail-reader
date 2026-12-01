# 当前 profile 安装记录

用户明确回复「直接安装」后执行。

- 安装器：`python scripts/install.py --apply` → `applied: true`。
- Hermes home：`C:/Users/dell/AppData/Local/hermes`，未修改其他 profile。
- 前端：`desktop-plugins/mail-reader/plugin.js`。
- 后端：`plugins/mail-reader/`（含 dashboard/mail_reader 核心包）。
- 配置备份：`config.yaml.mail-reader-20261029-094854-e3d4b4.bak`。
- 独立回读：plugins.enabled 含 mail-reader，plugins.disabled 不含 mail-reader；前端、API和全部7个核心Python文件与项目源文件SHA256一致，备份存在。
- 安装前 Python 回归：77 tests，OK。
- 本轮前端回归：22 tests，22 pass，0 fail（直接调用 node.exe；Git Bash 的 node wrapper 曾报 stdin is not a tty，改用真实exe后通过）。
- 已安装目录直接导入API并使用隔离FastAPI TestClient：GET /account → 200、configured:false；GET /messages → 200、total:0。仅创建空本地缓存，未连接真实邮箱。
- 尚未确认真实桌面renderer挂载与运行中gateway路由加载；未重启应用/网关。若桌面侧栏未出现邮件，需插件重新加载或用户检查插件设置。
- 后续在邮件设置页填写授权码，不在聊天发送。真实163/126账号验收仍未执行。
