# 邮件插件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development. Steps use checkbox syntax for tracking.

**Goal:** 按已确认设计和 A 紧凑列表，交付可安装的 mail-reader 原生插件、独立邮件模块及真实可运行测试。

**Architecture:** 原生 React ESM → Hermes 插件 REST → Python 标准库 IMAP/邮件解析/SQLite。凭证使用 Windows DPAPI，只缓存列表和主动打开的正文；附件仅点击时获取并临时落盘供原生下载器另存。

**Tech Stack:** Python 3.11+、FastAPI（Hermes 自带）、SQLite、imaplib、Windows DPAPI、React / @hermes/plugin-sdk、unittest、Node test。

## Global Constraints
- 仅单账号 163/126、INBOX；不发送、不删除、不移动、不归档；不接入 AI。
- 五列紧凑列表、三栏布局，以 sketches/01-compact-table/index.html 为基准。
- 初始只显示缓存，新邮件仅手动刷新；服务器搜索和按需翻页不变更已读。
- 正文成功挂载后显式调用已读；状态增减仅目标 flag，必须 STORE 后 FETCH 回读；逐封报告批量结果。
- 账号/profile/INBOX/UIDVALIDITY 隔离；更换有效期先清空旧关联。
- 授权码仅设置页输入、DPAPI 不可用则失败，不落明文、不进日志。缓存敏感但不加密，设置页明确告知。
- HTML 使用允许列表过滤及 sandbox+CSP 二次隔离；禁脚本、表单、导航、外链资源；外部链接由用户点击按钮走 ctx.os.openExternal。
- 不改桌面核心；不提交 Git；不读取现有邮箱凭证；真实账号验收需要用户在设置填写并授权测试邮件。
- 官方 SDK https://hermes-agent.nousresearch.com/docs/developer-guide/desktop-plugin-sdk 已核对；本机提供插件后端挂载和原生下载接口。

## 文件与接口契约
- `mail_reader/`: errors.py、credentials.py、parsing.py、imap_client.py、cache.py、service.py，按安全、协议、持久化、协调职责划分。
- `plugin/dashboard/plugin_api.py`: APIRouter，使用包内 mail_reader；`plugin/dashboard/manifest.json` name=mail-reader、api=plugin_api.py；`plugin/plugin.yaml` 注册常规插件；`plugin/desktop/plugin.js` 为唯一前端 ESM。
- `tests/`: Python 单元/协议/API 测试；`tests/frontend.test.mjs` 与浏览器 smoke 测试。
- `scripts/install.py` 默认只预览目标；`--apply` 安装到当前 HERMES_HOME，只启用当前 profile 的 mail-reader，保留其余配置；`README.md`、`docs/verification.md`。

### REST 契约（全部 JSON）
所有邮件标识使用字符串 `id=UIDVALIDITY:UID`，账号由后端当前设置决定。列表元数据：`{id,uid,sender,address,subject,date,unread,starred}`。
- GET `/account` → `{configured,email,provider,cache_notice}`；不返回秘密。
- PUT `/account` body `{email,authorization_code}` → 同 GET。保存不联网、不收信。
- GET `/messages?view=inbox|unread|starred&page=1` → `{items,total,page,page_size:50,counts:{inbox,unread,starred},last_refresh}`；默认只缓存。可选 `remote=true` 供用户翻页按需获取。
- POST `/refresh` body `{}` → 同 messages 第一页，并同步全 INBOX 标志及移除已消失 UID。
- GET `/search?q=...&page=1` → 同列表，整个服务器 INBOX FROM OR SUBJECT 搜索，失败绝不退回本地冒充。
- GET `/messages/{id}/body` → `{id,text,html,links:[{label,url}],attachments:[{id,name,size,content_type}]}`；PEEK 不改已读，缓存已打开正文。
- POST `/flags` body `{ids:[id...],flag:"seen"|"starred",value:boolean}` → `{results:[{id,ok,unread,starred,error?}]}`；禁止跨 UIDVALIDITY 写入。
- POST `/messages/{id}/attachments/{attachment_id}` body `{}` → `{path,name,size}`；仅点击时下载，原生 captureGatewayFileDownload()(path,name) 另存，后端限制大小并清理过期临时文件。
- 所有业务异常 JSON `detail:{code,message}`，不包含 imap 原始异常或秘密。

### Task 1: 安全、协议与缓存
Files: mail_reader/*.py, tests/test_*.py。
- [ ] 先编写并执行失败测试：DPAPI 往返/不可用不降级、账号约束、HTML 攻击过滤、附件安全名称、只用 PEEK、UTF8 搜索转义、UIDVALIDITY、目标 flag 操作及 FETCH 回读。
- [ ] 实现最小模块，测试服务器用可控 fake transport，不碰真实账号。
- [ ] 实现 Cache(path) 事务式刷新/失效/正文持久化、MailService(home,client_factory=...)，明确首次不联网及断网缓存。
- [ ] 执行 `python -m unittest discover -s tests -v` 并记录真实输出。

### Task 2: 原生界面
Files: plugin/desktop/plugin.js, tests/frontend.test.mjs。
- [ ] 先写测试证明只缓存初始化、复选框/星标不打开正文、正文渲染后已读、服务器搜索、分页、批量逐封错误。
- [ ] 实现侧栏入口、原生控件、三栏、五列、搜索、手动刷新、选中状态、右侧正文、附件和设置。
- [ ] 消除异步陈旧响应/重复操作；profile 或 gateway 变化时卸载重建界面，清空内存邮件和凭证输入。
- [ ] 执行 `node --test tests/frontend.test.mjs`，在真实 renderer 或等价浏览器 harness 中交互验证。

### Task 3: API 与安装
Files: plugin/dashboard/*, plugin/plugin.yaml, scripts/install.py, tests/test_api.py, tests/test_install.py。
- [ ] 先写 API 与安装器失败测试；同步 endpoint 放线程池（FastAPI def），验证参数与批量上限。
- [ ] 将上述契约接到 MailService，按请求作用域获取 Hermes profile home，禁止跨 profile 使用全局服务。
- [ ] 安装器复制 package，mail_reader 包放入 dashboard，必要时独立安装 desktop/plugin.js；支持 dry-run，默认不改安装。
- [ ] 使用 TestClient 端到端模拟；测试安装只改临时配置，真实安装后读回精确目标。

### Task 4: 回归与交付
Files: README.md, docs/verification.md。
- [ ] 运行全量 Python/Node 测试和语法检查；独立审查安全与需求覆盖，修复后再跑。
- [ ] 可访问真实桌面时检查入口、设置、空状态与原型一致；不主动访问真实邮箱。
- [ ] 说明安装/启用/授权码/缓存/清理/已知限制，明确 163 和 126 真实账号尚未验证，绝不用模拟通过替代。
- [ ] 真实账号测试待用户授权；开发交付不能宣称全部验收完成。
