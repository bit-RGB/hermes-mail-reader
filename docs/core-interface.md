# Python 核心接线契约

`from mail_reader import MailService, MailError`

全部为同步方法，FastAPI 请用普通 `def` endpoint 在线程池执行。`home` 必须是当前请求对应的 Hermes profile home；不要硬编码 default，也不要跨 profile 全局复用 service。构造和 account/messages 默认操作均不联网。数据目录为 `<home>/mail-reader/`。同一 profile 的多个 service 实例共享进程内锁。

## 精确公共签名

```python
MailService(home: str | pathlib.Path, client_factory=IMAPClient)
service.account() -> dict
service.save_account(email: str, authorization_code: str) -> dict  # legacy upsert+select
service.accounts() -> dict
service.add_account(email: str, authorization_code: str) -> dict
service.select_account(account_id: str) -> dict
service.messages(view: str = 'inbox', page: int = 1, remote: bool = False, account_id=None) -> dict
service.refresh(account_id=None) -> dict
service.search(q: str, page: int = 1, account_id=None) -> dict
service.body(id: str, account_id=None) -> dict
service.flags(ids: list[str], flag: str, value: bool, account_id=None) -> dict
service.attachment(id: str, attachment_id: str, account_id=None) -> dict
```

`MailError(code: str, message: str)` 带 `.code`、`.message`、`.detail() -> {code,message}`。捕获后抛 `HTTPException(status_code=..., detail=exc.detail())`。不要把 IMAP 原始异常、请求凭证或完整正文写日志。首次未配置的 messages 返回空列表；需要服务器的动作抛 ACCOUNT_REQUIRED。

## REST 逐项映射

|REST|调用|返回|
|---|---|---|
|GET `/account`|`account()`|`{configured,id,email,provider,cache_notice,accounts:[{id,email,provider}]}`；provider 为 `163` / `126`，未配置为 `''`|
|PUT `/account`|`save_account(body.email, body.authorization_code)`|旧兼容：更新/添加并选择，保留其他账号，不联网|
|GET `/accounts`|`accounts()`|同 GET/account，只返回公开信息|
|POST `/accounts`|`add_account(body.email,body.authorization_code)`|新增不切换/不联网；首次设为当前；重复ACCOUNT_EXISTS，不覆盖|
|POST `/accounts/select`|`select_account(body.account_id)`|原子保存当前选择，返回账号集合的公开读回；不联网|
|GET `/messages`|`messages(view,page,remote)`|标准列表；默认只本地缓存，remote 仅按需更新已知页，不发现新邮件|
|POST `/refresh`|`refresh()`|标准列表第一页；全 INBOX 快照，更新状态、移除消失 UID|
|GET `/search`|`search(q,page)`|标准列表，items 来自全 INBOX 的服务端 FROM OR SUBJECT 搜索，不冒充本地全量|
|GET `/messages/{id}/body`|`body(id)`|`{id,text,html,links:[{label,url}],attachments:[{id,name,size,content_type}]}`|
|POST `/flags`|`flags(body.ids,body.flag,body.value)`|`{results:[{id,ok,unread,starred,error?}]}`；逐封操作，失败保留缓存原值；失败行 unread/starred 为 null，前端不可用 null 覆盖已确认状态|
|POST `/messages/{id}/attachments/{attachment_id}`|`attachment(id,attachment_id)`|`{path,name,size}`；path 是绝对临时文件名，不是 URL|

邮件请求的`account_id`：GET messages/search/body通过query传入，POST refresh/flags/attachment通过JSON传入，严格16位小写十六进制。显式null/错误格式拒绝INVALID_ACCOUNT_ID400，与当前选择不符拒绝STALE_ACCOUNT409；校验在同一次profile锁内、早于缓存/联网。仅未配置/唯一账号允许旧省略请求，两个及以上账号省略必拒绝ACCOUNT_SCOPE_REQUIRED409。新前端始终绑定标识，先选账号读回再读缓存和刷新一次。

标准列表：`{items,total,page,page_size:50,counts:{inbox,unread,starred},last_refresh}`。items 每项 `{id,uid,sender,address,subject,date,unread,starred,recipient?}`，`id='<accountTag>:UIDVALIDITY:UID'`，最大 38 字符；`accountTag = sha256(email.lower()).hexdigest()[:16]`，对前端 opaque，禁止解析或拼接，原 2 段 `UIDVALIDITY:UID` id 一律按 `INVALID_ID` 拒绝；uid 是 int。`recipient` 是 To 头显示串，服务器未提供时该键缺失。counts 为本地 INBOX 快照计数（search 的 total 是全服务器搜索结果总数），last_refresh 为 ISO UTC 字符串或 null。按 UID 降序即邮箱到达顺序。账号切换后，旧账号的 id 在锁内先于任何联网/缓存读取校验：accountTag 不匹配抛 `STALE_ACCOUNT`，不能展示/下载/改新账号的同号邮件。

`body()` 不标已读，前端成功挂载后单独调用 `flags([id], 'seen', True)`。正文已缓存可离线返回；所有联网操作 SELECT INBOX 校验 UIDVALIDITY，变化时清旧关联、拒绝旧 id，需手动 refresh。离线缓存无法预知服务器有效期改变，直到下一次主动联网检查。body/attachment/flags 均在 profile 锁内先校验 id 的 accountTag 与当前账号一致，再访问缓存或网络。

flags 仅 `seen` / `starred`，value 仅 bool，ids 1–100 条，每个 id 不超过 38 字符；每封仅 +FLAGS.SILENT / -FLAGS.SILENT 目标 flag，再 FETCH UID FLAGS，失败不乐观更新本地。回读只接受与目标 UID 同属一条 FETCH 记录的完整 FLAGS 确认；目标 UID 之外的 unsolicited FETCH 记录不参与判定。

## 前端必须负责

- HTML 已过滤为无属性严格允许列表，无 scripts/form/SVG/style/外部资源；仍需 sandbox iframe + CSP，禁止 active navigation。
- links 是单独返回的 http(s) 显式用户操作按钮，不能把原始 href 重新插入正文。
- attachment path 仅传原生下载接口另存，name 是安全下载文件名；禁止当 html 页面或脚本自动打开。
- 授权码只设置页输入；不在聊天索取、不返回前端、不记录日志。
- 新增账号只保存，不切换或刷新；首次添加设为当前，提示重新进入页面收信。点击其他账号先作废旧异步回调、清空旧正文/搜索/选择，POST选择后GET/account读回确认，再显示所选账号缓存并刷新一次；重复选择当前账号不联网。
- 进入页面先确认账号，再显示该账号缓存并自动收信一次；不做后台轮询。旧格式凭证只在成功变更时迁移，账号集合仍由DPAPI整体保护，不回传授权码。

## 依赖与测试入口

标准库，无全局依赖安装。`python -m unittest discover -s tests -v`。DPAPI 测试在本 Windows 当前用户实际加密/解密，仅合成测试字符串；未读取任何已有邮箱凭证，163/126 真实账号验收均尚未执行。
