# 核心五项问题修复报告

修复日期：2026-10-28。对应 `docs/core-review.md` 的 5 项重要问题及"阅读区显示收件人"需求缺口。范围：`mail_reader/*.py`、`tests/test_core.py`、`test_cache.py`、`test_imap.py`、新增 `tests/test_review_regressions.py`、`docs/core-interface.md`。未改 API/前端/安装器及其测试；未连接真实邮箱；未读取任何已有凭证；全部测试为合成替身、本地 SQLite 与 socketpair。逐项 TDD：先写回归并确认红（18 项新回归首轮 9 失败 + 5 错误），再改实现至绿，最后全量绿。

## 问题 1：旧账号邮件标识可操作新账号同号邮件

**实现：** 公开 id 改为 `accountTag:UIDVALIDITY:UID`（38 字符），`accountTag = sha256(email.lower().encode()).hexdigest()[:16]`，对前端 opaque：

- `mail_reader/cache.py`：新增 `account_tag()`、`message_id()`；`replace`/`update`/`put_body` 全部使用新 id；`put_body` 校验 tag 与 validity 两段；`replace` 透传可选 `recipient`。
- `mail_reader/service.py`：`_token()` 严格匹配 3 段格式，原 2 段 id 一律 `INVALID_ID`；新增 `_check_account()`（tag 不匹配抛 `STALE_ACCOUNT`）；`body`/`attachment` 在访问缓存或网络前校验；`flags` 在建立连接前逐封完成账号绑定，旧账号 id 不触网；`refresh`/`search`/`messages(remote)` 生成与校验均带账号上下文。校验全部在 profile 锁内。
- 内部缓存 key 同步换新 id（现有改动未安装、无 cache 迁移负担）。

**回归（test_review_regressions.AccountRegressionTests）：** refresh/search/messages 返回新格式 id；双账号同 validity `77`/UID `1` 时，切换账号后旧 token 的 body（含缓存命中路径）/attachment/flags 全部拒绝且确认缓存与网络均未咨询，flags 行 `ok:false`、状态 null、错误码 `STALE_ACCOUNT`，新账号邮件状态不变；2 段旧 id 在联网前即被拒；`recipient` 经 refresh 与 remote 缓存传递。

**接线：** `docs/core-interface.md` 已改 id 契约（38 字符、opaque、`STALE_ACCOUNT`/`INVALID_ID` 语义、recipient 可选键、每 id 38 字符限制，API 侧长度校验由父代理改为 38）。

## 问题 2 + 3：FLAGS 回读混淆记录 / literal 后 trailer 被拒绝

**实现（mail_reader/imap_client.py）：** 删除跨记录 `_wire()` 拼接，新增 `_fetch_records()`：按 imaplib 的数据形状（行 dat、`(dat, literal)` 元组、后续 trailer bytes）重建单条 FETCH 记录，保留记录边界——以空白开头的元素是未闭合记录的 trailer，否则是新记录；返回 `(frame, literals)`，frame 只含非 literal 线路文本（UID/FLAGS/BODY[...] 只能来自 frame，literal 内容永不参与身份判定）。

- `set_flag`：回读只接受"与目标 UID 同属一条记录且含 FLAGS"的记录，恰好 1 条才确认；目标 UID 之外的 unsolicited FETCH（含无 UID 的 `* 2 FETCH (FLAGS (\Seen))`）不参与判定，目标实际未读时抛 `SYNC_FAILED`。
- `metadata`：literal 记录要求 frame 内 UID 属于请求批次（否则 `MESSAGE_INVALID`），FLAGS 取同条记录；无 literal 的纯状态更新记录忽略。
- `_part`（正文/附件）与 `_descriptors`（BODYSTRUCTURE）：UID/section/range 全部取自 frame，literal 只作内容；trailer 中的 `UID 1`（header、正文、附件场景）现在可正确认证；下一条记录的 UID 不能授权本条 literal；section 正则接受 `BODY.PEEK[...]` 回显。

**回归（FetchRegressionTests）：** unsolicited FLAGS 不能确认目标（抛错）；目标 FLAGS 位于另一 UID 记录之后仍成功；header literal 后 trailer 携带 UID/FLAGS 且 subject 内容里的 `UID 99 FLAGS (\Seen)` 字样不干扰判定；正文/附件 UID 在 trailer 且与他封 literal 混杂时正确取内容；结构请求先收到他封 unsolicited 记录时仍按目标记录取 BODYSTRUCTURE。

## 问题 4：单体附件长度不一致被成功交付

**实现：** `_part` 对声明了精确编码长度的单体部件（`_parts` 单体 leaf）增加 `len(raw) == desc['size']` 校验，不一致抛 `MESSAGE_INVALID`（脱敏、不交付）；multipart 聚合条目标记 `exact: False`，不套用精确比较（聚合 size 非 MIME body 精确长度）。base64 解码收紧：允许 CRLF/空白（MIME 合法），但非字母表字节、长度非 4 倍数、非规范流一律 `MESSAGE_INVALID`，不再用 `validate=False` 静默跳坏字节。

**回归：** 声明 100 实际 8 → 拒绝；等长但含 `$` 的 base64（9 字节声明 9 字节）→ 拒绝；`YWJj\r\n ZA==\t` → 正常解码；multipart 附件按聚合条目整体交付（31 字节 MIME body 对聚合 size 4 不误杀）。

**fixture 修正：** `tests/test_imap.py` 假 transport 的单体附件声明 size 由 20 改为与实际 8 字节 base64 一致的 8（原测试默认接受长度不一致）。

## 问题 5：HTML 二次复杂度攻击

**实现（mail_reader/parsing.py）：** `_PassiveHTML` 增加有界预算：节点预算 20000（所有 start/end 标签 token 计数，含被压制/阻止的标签）、打开栈与压制栈深度均 256；结束标签匹配由 `tag in self.opened` 的线性扫描改为 `open_count` 字典 O(1) 计数（弹出循环保持摊还 O(1)）；超限抛脱敏 `MailError('MESSAGE_INVALID','邮件内容结构超出安全限制。')`，错误消息不含任何输入内容。无属性白名单、活动标签压制策略不变。

**回归：** 384 KB 合成攻击（`<div>`*32000 + `</span>`*32000）以 `MailError` 快速失败，断言不含时间阈值；实测从约 10.4 s 降到 0.0007 s；20001 个平铺 `<br>` 与 257 层 `<svg>` 压制栈均超限拒绝；256 层合法嵌套仍可用。

## 需求缺口：阅读区收件人

metadata FETCH 改为 `HEADER.FIELDS (FROM TO SUBJECT DATE)`；`IMAPClient.metadata` 行新增可选 `recipient`（To 头显示串，缺失则无键）；缓存 `replace`/`update` 透传；标准列表 items 增加可选 `recipient`，前端父代理负责显示。回归覆盖 refresh 与 remote 缓存路径。

## 既有测试适配（语义保留）

- `tests/test_core.py`：`tid()` 辅助生成新格式 id；全部原用例改为 3 段 id 运行；`test_invalid_ids_and_request_limits` 增加 2 段旧格式与他账号 tag 的拒绝项。
- `tests/test_cache.py`：改用 `message_id()` 构造 id。
- `tests/test_imap.py`：仅修正上述 size fixture，其余断言原样通过。
- 未动：`test_api.py`、`test_install.py`、`frontend.test.mjs`、API/安装器源码。

## 全量测试实际输出

命令：`python -m unittest discover -s tests -v`（Python 3.14.9，Windows 11，项目目录执行）

```
test_account_save_no_network_no_secret_return (test_api.APITests.test_account_save_no_network_no_secret_return) ... ok
test_bad_flags_and_large_payload_rejected (test_api.APITests.test_bad_flags_and_large_payload_rejected) ... ok
test_contract_dispatch (test_api.APITests.test_contract_dispatch) ... ok
test_initial_read_only_empty (test_api.APITests.test_initial_read_only_empty) ... ok
test_invalid_input_never_echoes_credentials (test_api.APITests.test_invalid_input_never_echoes_credentials) ... ok
test_missing_account_actionable (test_api.APITests.test_missing_account_actionable) ... ok
test_profile_isolation (test_api.APITests.test_profile_isolation) ... ok
test_account_and_validity_isolation (test_cache.CacheTests.test_account_and_validity_isolation) ... ok
test_atomic_refresh_body_survives_and_missing_removed (test_cache.CacheTests.test_atomic_refresh_body_survives_and_missing_removed) ... ok
test_filter_and_paging (test_cache.CacheTests.test_filter_and_paging) ... ok
test_refresh_validation_rolls_back (test_cache.CacheTests.test_refresh_validation_rolls_back) ... ok
test_account_isolation (test_core.CoreTests.test_account_isolation) ... ok
test_attachment_only_on_click_and_temporary (test_core.CoreTests.test_attachment_only_on_click_and_temporary) ... ok
test_cached_restart_offline_and_body (test_core.CoreTests.test_cached_restart_offline_and_body) ... ok
test_expired_download_cleaned_on_next_click (test_core.CoreTests.test_expired_download_cleaned_on_next_click) ... ok
test_flags_readback_and_partial_failure (test_core.CoreTests.test_flags_readback_and_partial_failure) ... ok
test_invalid_ids_and_request_limits (test_core.CoreTests.test_invalid_ids_and_request_limits) ... ok
test_opened_search_result_caches_body_without_inbox_insertion (test_core.CoreTests.test_opened_search_result_caches_body_without_inbox_insertion) ... ok
test_profile_isolation (test_core.CoreTests.test_profile_isolation) ... ok
test_refresh_failure_preserves_snapshot (test_core.CoreTests.test_refresh_failure_preserves_snapshot) ... ok
test_refresh_removes_disappeared (test_core.CoreTests.test_refresh_removes_disappeared) ... ok
test_refresh_sort_and_counts (test_core.CoreTests.test_refresh_sort_and_counts) ... ok
test_reject_provider_and_bad_code (test_core.CoreTests.test_reject_provider_and_bad_code) ... ok
test_remote_page_does_not_discover_new_mail (test_core.CoreTests.test_remote_page_does_not_discover_new_mail) ... ok
test_save_never_connects (test_core.CoreTests.test_save_never_connects) ... ok
test_search_never_falls_back (test_core.CoreTests.test_search_never_falls_back) ... ok
test_uidvalidity_rejects_all_stale_operations (test_core.CoreTests.test_uidvalidity_rejects_all_stale_operations) ... ok
test_filename_portable (test_core.ParsingTests.test_filename_portable) ... ok
test_html_allowlist_and_links (test_core.ParsingTests.test_html_allowlist_and_links) ... ok
test_malformed_nested_parser_does_not_reenable_content (test_core.ParsingTests.test_malformed_nested_parser_does_not_reenable_content) ... ok
test_nested_active_content_is_dropped (test_core.ParsingTests.test_nested_active_content_is_dropped) ... ok
test_corrupt_credentials_fail_closed (test_credentials.CredentialTests.test_corrupt_credentials_fail_closed) ... ok
test_dpapi_unavailable_never_plaintext_fallback (test_credentials.CredentialTests.test_dpapi_unavailable_never_plaintext_fallback) ... ok
test_real_windows_dpapi_roundtrip (test_credentials.CredentialTests.test_real_windows_dpapi_roundtrip) ... ok
test_store_never_plaintext_and_roundtrip (test_credentials.CredentialTests.test_store_never_plaintext_and_roundtrip) ... ok
test_all_metadata_uses_peek (test_imap.IMAPTests.test_all_metadata_uses_peek) ... ok
test_attachment_click_fetches_only_requested_part (test_imap.IMAPTests.test_attachment_click_fetches_only_requested_part) ... ok
test_body_fetches_only_text_and_lists_attachment (test_imap.IMAPTests.test_body_fetches_only_text_and_lists_attachment) ... ok
test_body_part_identity_mismatch_is_rejected (test_imap.IMAPTests.test_body_part_identity_mismatch_is_rejected) ... ok
test_flag_readback_failure_is_error (test_imap.IMAPTests.test_flag_readback_failure_is_error) ... ok
test_invalid_uidvalidity_fails_closed (test_imap.IMAPTests.test_invalid_uidvalidity_fails_closed) ... ok
test_literal_aggregate_budget_prevents_many_literal_oom (test_imap.IMAPTests.test_literal_aggregate_budget_prevents_many_literal_oom) ... ok
test_multipart_attachment_is_not_fetched_as_body (test_imap.IMAPTests.test_multipart_attachment_is_not_fetched_as_body) ... ok
test_only_target_flag_and_readback (test_imap.IMAPTests.test_only_target_flag_and_readback) ... ok
test_oversize_attachment_refused_before_fetch (test_imap.IMAPTests.test_oversize_attachment_refused_before_fetch) ... ok
test_protocol_log_never_retains_login_secret (test_imap.IMAPTests.test_protocol_log_never_retains_login_secret) ... ok
test_rfc2231_attachment_filename (test_imap.IMAPTests.test_rfc2231_attachment_filename) ... ok
test_search_bad_rejected (test_imap.IMAPTests.test_search_bad_rejected) ... ok
test_search_utf8_literal_cannot_inject (test_imap.IMAPTests.test_search_utf8_literal_cannot_inject) ... ok
test_server_search_failure_never_local_fallback (test_imap.IMAPTests.test_server_search_failure_never_local_fallback) ... ok
test_tls_endpoint_and_id_select_inbox (test_imap.IMAPTests.test_tls_endpoint_and_id_select_inbox) ... ok
test_id_extension_runs_on_real_imaplib_without_global_patch (test_imap.RealIMAPWireTests.test_id_extension_runs_on_real_imaplib_without_global_patch) ... ok
test_utf8_uses_synchronizing_literals_on_real_imaplib (test_imap.RealIMAPWireTests.test_utf8_uses_synchronizing_literals_on_real_imaplib) ... ok
test_dry_run_no_writes (test_install.InstallTests.test_dry_run_no_writes) ... ok
test_install_readback_preserve_config_and_profile (test_install.InstallTests.test_install_readback_preserve_config_and_profile) ... ok
test_invalid_config_fails_before_copy (test_install.InstallTests.test_invalid_config_fails_before_copy) ... ok
test_missing_source_fails_without_writes (test_install.InstallTests.test_missing_source_fails_without_writes) ... ok
test_reinstall_does_not_duplicate_or_touch_mail_cache (test_install.InstallTests.test_reinstall_does_not_duplicate_or_touch_mail_cache) ... ok
test_legacy_two_segment_id_rejected_before_network (test_review_regressions.AccountRegressionTests.test_legacy_two_segment_id_rejected_before_network) ... ok
test_old_account_cannot_read_download_or_modify_new_account (test_review_regressions.AccountRegressionTests.test_old_account_cannot_read_download_or_modify_new_account) ... ok
test_public_ids_bind_account_in_refresh_search_and_cache (test_review_regressions.AccountRegressionTests.test_public_ids_bind_account_in_refresh_search_and_cache) ... ok
test_recipient_survives_refresh_and_remote_cache (test_review_regressions.AccountRegressionTests.test_recipient_survives_refresh_and_remote_cache) ... ok
test_base64_allows_mime_whitespace (test_review_regressions.FetchRegressionTests.test_base64_allows_mime_whitespace) ... ok
test_body_and_attachment_uid_in_trailer_with_other_literal (test_review_regressions.FetchRegressionTests.test_body_and_attachment_uid_in_trailer_with_other_literal) ... ok
test_exact_length_corrupt_base64_is_not_silently_repaired (test_review_regressions.FetchRegressionTests.test_exact_length_corrupt_base64_is_not_silently_repaired) ... ok
test_header_trailer_uid_flags_and_recipient (test_review_regressions.FetchRegressionTests.test_header_trailer_uid_flags_and_recipient) ... ok
test_metadata_requests_to_header (test_review_regressions.FetchRegressionTests.test_metadata_requests_to_header) ... ok
test_multipart_attachment_aggregate_is_not_exact_wire_size (test_review_regressions.FetchRegressionTests.test_multipart_attachment_aggregate_is_not_exact_wire_size) ... ok
test_single_attachment_encoded_size_must_match (test_review_regressions.FetchRegressionTests.test_single_attachment_encoded_size_must_match) ... ok
test_structure_uses_target_record_not_unsolicited_uid (test_review_regressions.FetchRegressionTests.test_structure_uses_target_record_not_unsolicited_uid) ... ok
test_target_flags_after_other_uid (test_review_regressions.FetchRegressionTests.test_target_flags_after_other_uid) ... ok
test_uid_from_next_record_cannot_authorize_literal (test_review_regressions.FetchRegressionTests.test_uid_from_next_record_cannot_authorize_literal) ... ok
test_unsolicited_flags_cannot_confirm_target (test_review_regressions.FetchRegressionTests.test_unsolicited_flags_cannot_confirm_target) ... ok
test_384kb_attack_is_rejected_without_timing_assertions (test_review_regressions.HTMLRegressionTests.test_384kb_attack_is_rejected_without_timing_assertions) ... ok
test_allowed_depth_remains_usable (test_review_regressions.HTMLRegressionTests.test_allowed_depth_remains_usable) ... ok
test_flat_nodes_and_suppressed_depth_are_bounded (test_review_regressions.HTMLRegressionTests.test_flat_nodes_and_suppressed_depth_are_bounded) ... ok

----------------------------------------------------------------------
Ran 76 tests in 1.481s

OK
```

## 未验证事项（与审查报告一致，不因合成通过而宣称）

- 163/126 真实账号验收仍未执行：实际 UID/FLAGS 返回顺序、literal 后 trailer 采用情况、中文搜索、真实 MIME/附件长度行为均需各自验证。
- 前端展示 recipient、API id 长度改 38、旧 2 段 id 的调用方清理由父代理接线；本修复保证核心对旧格式 fail-closed。
