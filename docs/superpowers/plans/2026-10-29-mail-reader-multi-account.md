# 多账号与星标溢出 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. No Git commits; user has already said 执行.

**Goal:** 修复星标小点，增加就地账号菜单与设置区内的多账号添加，安全兼容旧单账号。

**Architecture:** DPAPI文件由单账号扩展为含当前选择的账号集合；已有SQLite按账号隔离保持不变。API公开账号标识使用既有account_tag(email)，前端每次邮箱请求绑定account_id，后台在profile锁内验证所选账号。现有React页面增加内联设置与账号菜单，不新开窗口，不引入后台轮询。

**Tech Stack:** Python标准库/SQLite/Windows DPAPI、FastAPI、Hermes SDK React ESM、unittest/Node harness/Chromium fixtures。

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

## Task 2: UI, scoping, dot fix (parent after contract fixed)

Files: plugin/desktop/plugin.js, tests/frontend-accounts.test.mjs, tests/frontend-harness.mjs, tests/frontend.test.mjs, tests/frontend-browser-sdk.mjs; version manifest updated after tests.

- [ ] Add RED tests: current account anchor/menu, selected-only highlight, inline setting added list/form, add without switch/refresh or clearing current detail, switch readback/cache/one-refresh, duplicate current selection no requests, failure preserves committed account or fails closed, account-bound paths/body scopes, stale body/search/scroll/download/seen discarded, no dot CSS.
- [ ] Maintain separate synchronous selection/account/operation guards. On switch invalidate old revision, tokens, list locks and private state before awaiting select; serialize selection against pending flags/save/download, and stale callback must not issue old-account request after state commit. Read-back selection must equal requested ID; failure no false highlight.
- [ ] Route every mailbox call via scope helper. For account IDs supplied by production, GET appends encoded account_id; POST adds account_id. Legacy synthetic test records lacking id retain compatibility, but production always receives id. Bootstrap must reconcile cached list with current account metadata before permitting writes.
```js
const queryScope=(path,id)=>id?`${path}${path.includes('?')?'&':'?'}account_id=${enc(id)}`:path;
```
- [ ] Sidebar anchor opens account options in place; selected label/highlight, Escape/outside dismissal and keyboard reachability. Prefer SDK popover only after installed export verified; otherwise make anchor menu contained and non-clipped without core modifications.
- [ ] Inline settings list and blank add form; save POST/accounts, public envelope update, keep current detail/list when current ID unchanged, clear password success/error, first account saved without refresh. No extra window or unsolicited selection.
- [ ] Star columns1/2 get `text-overflow:clip`; star cell width/padding must fully contain 24px button, text columns keep ellipsis; browser test zoom/font baseline and whole star width.
- [ ] Run `"C:/Program Files/nodejs/node.exe" --test tests/frontend.test.mjs` and syntax check. New fixture default accounts can remain legacy id-less for old tests; dedicated account tests and browser fixture use strict real-shape IDs and account-scoped transport.

## Task 3: Integration, review, install

Files: tests/frontend-browser-accounts.mjs, README.md, CHANGELOG.md, plugin/plugin.yaml, docs/verification.md, docs/multi-account-report.md, docs/install-checks-0.1.4.json.

- [ ] Real Chromium/React fixtures exercise at least two accounts: menu anchor/highlight, switch fresh scoped requests, keep no cross-account content, inline add third no refresh, preserve first account, dot before/after geometry and screenshot. Keep old entry/visual/scroll regression suites passing or update exact superseded account-add semantics, not assertions by deletion.
- [ ] Independently review source changes against approved spec and exact API. Review read-only, no browser session sharing, no credentials/network. Fix reproducible Critical/Important findings and add regressions.
- [ ] Run full Python + Node + syntax; counts parsed from output, no duplicate Node entry imports. Record fixture versus live provider/SDK verification separately.
- [ ] Set 0.1.4 in frontend and plugin.yaml, update current docs while retaining history. `python scripts/install.py --apply`, read-back both frontend files/API/core SHA-256s and config enabled/backup existence; do not touch mail-reader data directory.
- [ ] Verify installed backend loading in isolated temp home, not the user's credentials. Do not claim new live gateway routes mounted unless read-back confirms; if gateway only discovers routes at startup, clearly report restart requirement rather than restarting.
- [ ] Update ledger and deliver concise user report; no Git commands with side effects.
