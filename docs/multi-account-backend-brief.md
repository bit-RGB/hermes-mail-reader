## Global Constraints

- 源码C:/Users/dell/Desktop/邮件读取插件；仅当前profile安装，不改Hermes核心、不重启、不提交Git。
- 不读取用户真实credentials.bin；测试在临时home使用合成账号；安装不连接真实邮箱。
- 保持单INBOX、仅163/126，不发送、删除、移动、归档，不调用AI，不增删原缓存。
- 新增只保存不切换；首次添加设为当前但不联网；点击其他账号切换后缓存优先并刷新一次；重复选择当前账号不联网。
- 设置区显示已添加账号和邮箱/授权码/保存；无Dialog或系统新窗口。关闭/切换profile清空授权码。
- 正文sandbox/CSP/nonce、按账号opaque邮件ID、下载作用域守卫、滚动续载/主题/详情拖动全部保留。

## Exact API contract (both implementers must use)

Public account summary: `{id: account_tag(email), email: string, provider: '163'|'126'}`.

Account response envelope (GET/account, GET/accounts, POST/accounts, POST/accounts/select, legacy PUT/account):
```json
{"configured":true,"id":"16 lowercase hex chars","email":"unit@163.com","provider":"163","cache_notice":"existing notice","accounts":[{"id":"same id","email":"unit@163.com","provider":"163"}]}
```
Unconfigured: id/email/provider empty strings, configured false, accounts empty array.

- GET `/account`: current public state and list, no migration write/network.
- GET `/accounts`: same envelope, no secret.
- POST `/accounts`: body `{email,authorization_code}`; add without changing existing current account. First addition sets current. Duplicate email fails `ACCOUNT_EXISTS`, no overwrite. Return current envelope plus list, no network.
- POST `/accounts/select`: `{account_id}`; validate exact ID and registered entry, persist active, no network, return envelope. Frontend reads GET/account to verify exact selection before cache/refresh.
- Legacy PUT `/account`: keep save/upsert-and-select semantics for compatibility but retain all other accounts. UI addition uses POST/accounts, never PUT/account.
- Optional `account_id` scope: GET messages/search/body in query; POST refresh/flags/attachments in JSON. If supplied, validate exact 16-lowercase-hex string and match active account inside same serialized service operation before network/cache mutation. Bad format INVALID_ACCOUNT_ID400, stale STALE_ACCOUNT409, no secrets echoed. Omitted scope is compatible only while unconfigured or with exactly one registered account. With two or more accounts, reject omission as ACCOUNT_SCOPE_REQUIRED409 inside the same profile lock before cache/network access.
- Service method signatures extend existing positional args with `account_id=None`: messages(view,page,remote,account_id=None), refresh(account_id=None), search(q,page,account_id=None), body(ident,account_id=None), flags(ids,flag,value,account_id=None), attachment(ident,attachment_id,account_id=None). Add accounts(), add_account(email,authorization_code), select_account(account_id).
- API dispatch passes extra scope arg only if present, so legacy Fake test service signatures remain compatible.
- New API routes request bounds/error sanitization follow existing _payload; do not let validation echo JSON authorization codes.

## Task 1: Encrypted registry + service/API (backend implementer)

Files: mail_reader/credentials.py, mail_reader/service.py, plugin/dashboard/plugin_api.py; create tests/test_multi_accounts.py. Existing tests may only be updated when semantically superseded; no frontend edits.

- [ ] Write tests first using real temp CredentialStore/DPAPI and test_core.FakeClient.
```python
s.save_account('a@163.com','synthetic-a')
a=s.account()['id']
s.add_account('b@126.com','synthetic-b')
assert s.account()['id']==a
assert len(s.accounts()['accounts'])==2
b=next(x['id'] for x in s.accounts()['accounts'] if x['email']=='b@126.com')
s.select_account(b)
assert s.account()['id']==b
```
- [ ] Run `python -m unittest discover -s tests -p test_multi_accounts.py -v`; capture expected RED before production code.
- [ ] Implement encrypted registry read/validation/atomic writes, accept existing `{email,authorization_code}` bytes without rewriting on read; load() continues returning active credential record for old callers. Validate registry shape, uniqueness and current selection; corrupt format fails closed. DPAPI protect/replace failure preserves old bytes and removes staging temp.
- [ ] Implement public summaries and optional expected-account guard under _serialized profile lock; registry mutation methods also serialized. Preserve source account email and cache keys; don't normalize malformed account IDs.
- [ ] Add exact routes and query/JSON scoping. Calls that fail scope validation must not instantiate client or write cache.
- [ ] Test old DPAPI blob migration, duplicate add/no overwrite, retained A/B codes, first addition, switching/no network, wrong/malformed scope before transport, stale IDs and same-UID cross-account, API no secret/error echo, profile and atomic failure boundaries.
- [ ] Run `python -m unittest discover -s tests -q`, report exact counts and RED/GREEN evidence in docs/multi-account-backend-report.md. No install/commit/real credentials.

