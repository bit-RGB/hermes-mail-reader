import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
try:
    from mail_reader.service import MailService
    from mail_reader.errors import MailError
    from mail_reader.parsing import sanitize_html, safe_filename
    from mail_reader.cache import account_tag
except ImportError:
    MailService = None

ACCOUNT = 'fake-test@163.com'

def tid(uid, email=ACCOUNT, validity='77'):
    return account_tag(email) + ':' + validity + ':' + str(uid)


class FakeClient:
    validity = '77'
    rows = {1: {'uid': 1, 'sender': 'Alice', 'address': 'a@example.org', 'subject': 'Hello', 'date': '2026-10-01T00:00:00+00:00', 'unread': True, 'starred': False}, 2: {'uid': 2, 'sender': 'Bob', 'address': 'b@example.org', 'subject': 'World', 'date': '2026-10-02T00:00:00+00:00', 'unread': False, 'starred': True}}
    def __init__(self, email, code):
        self.validity = type(self).validity
        self.data = {k: dict(v) for k, v in type(self).rows.items()}
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def uids(self): return list(self.data)
    def metadata(self, uids): return [dict(self.data[u]) for u in uids if u in self.data]
    def search(self, q): return [1]
    def body(self, uid): return {'text': 'Body', 'html': '<p>Body</p>', 'links': [], 'attachments': []}
    def set_flag(self, uid, flag, value):
        return {'unread': not value if flag == 'seen' else self.data[uid]['unread'], 'starred': value if flag == 'starred' else self.data[uid]['starred']}
    def attachment(self, uid, aid): return {'data': b'attachment', 'name': 'safe.txt'}


class CoreTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(MailService, 'mail_reader core is not implemented')
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        FakeClient.validity = '77'
        self.s = MailService(self.tmp.name, client_factory=FakeClient)
        self.s.save_account('fake-test@163.com', 'unit-only-not-real')
    def test_save_never_connects(self):
        with patch.object(self.s, 'client_factory', side_effect=AssertionError('connected')):
            a = self.s.save_account('new-test@126.com', 'unit-only')
            self.assertEqual(a['provider'], '126')
            self.assertNotIn('authorization_code', a)
            self.assertEqual(self.s.messages(account_id=a['id'])['items'], [])
    def test_reject_provider_and_bad_code(self):
        for email, code in [('a@gmail.com','x'),('a@yeah.net','x'),('bad\n@163.com','x'),('a@163.com','')]:
            with self.assertRaises(MailError): self.s.save_account(email, code)
    def test_refresh_sort_and_counts(self):
        r = self.s.refresh()
        self.assertEqual([m['id'] for m in r['items']], [tid(2), tid(1)])
        self.assertEqual(r['counts'], {'inbox':2,'unread':1,'starred':1})
        self.assertTrue(r['last_refresh'])
    def test_cached_restart_offline_and_body(self):
        self.s.refresh(); self.s.body(tid(1))
        s = MailService(self.tmp.name, client_factory=lambda *a: (_ for _ in ()).throw(OSError('offline secret')))
        self.assertEqual(s.messages()['total'],2)
        self.assertEqual(s.body(tid(1))['text'],'Body')
        with self.assertRaises(MailError) as cm: s.body(tid(2))
        self.assertNotIn('secret', cm.exception.message)
    def test_account_isolation(self):
        self.s.refresh(); selected=self.s.save_account('other@126.com','test-only')
        self.assertEqual(self.s.messages(account_id=selected['id'])['total'],0)
    def test_refresh_removes_disappeared(self):
        self.s.refresh()
        with patch.object(FakeClient, 'rows', {1: FakeClient.rows[1]}):
            self.assertEqual(self.s.refresh()['total'],1)
    def test_refresh_failure_preserves_snapshot(self):
        self.s.refresh()
        with patch.object(FakeClient,'metadata',side_effect=OSError('offline')):
            with self.assertRaises(MailError): self.s.refresh()
        self.assertEqual(self.s.messages()['total'],2)
    def test_uidvalidity_rejects_all_stale_operations(self):
        self.s.refresh(); FakeClient.validity = '88'
        with self.assertRaises(MailError): self.s.body(tid(1))
        self.assertEqual(self.s.messages()['total'],0)
        r = self.s.flags([tid(1)],'seen',True)
        self.assertFalse(r['results'][0]['ok'])
        with self.assertRaises(MailError): self.s.attachment(tid(1),'1')
    def test_flags_readback_and_partial_failure(self):
        self.s.refresh()
        def change(client, uid, flag, value):
            if uid == 2: raise MailError('SYNC_FAILED','回读失败')
            return {'unread': False, 'starred': False}
        with patch.object(FakeClient,'set_flag',change):
            r = self.s.flags([tid(1),tid(2)],'seen',True)['results']
        self.assertTrue(r[0]['ok']); self.assertFalse(r[1]['ok'])
        self.assertFalse(self.s.messages()['items'][1]['unread'])
        self.assertTrue(self.s.messages()['items'][0]['starred'])
    def test_search_never_falls_back(self):
        self.s.refresh()
        self.assertEqual(self.s.search('中文')['total'],1)
        with patch.object(FakeClient,'search',side_effect=OSError('offline')):
            with self.assertRaises(MailError): self.s.search('中文')
    def test_attachment_only_on_click_and_temporary(self):
        self.s.refresh()
        with patch.object(FakeClient,'attachment',side_effect=AssertionError('download')):
            self.s.body(tid(1))
        a = self.s.attachment(tid(1),'1')
        self.assertEqual(Path(a['path']).read_bytes(),b'attachment')
        self.assertEqual(a['size'],10)
    def test_invalid_ids_and_request_limits(self):
        for token in ['1', '77:1,2','77:01','0:1','77:0','77:1\r\n','77:1',tid(1,'other@126.com')]:
            with self.assertRaises(MailError): self.s.body(token)
        with self.assertRaises(MailError): self.s.flags(['77:1'],'deleted',True)
        with self.assertRaises(MailError): self.s.messages(page=0)
        with self.assertRaises(MailError): self.s.search('a\r\nALL')
    def test_opened_search_result_caches_body_without_inbox_insertion(self):
        # Searching is not an inbox refresh, but opened bodies must persist.
        result = self.s.search('Hello')
        self.assertEqual(result['total'],1)
        self.s.body(tid(1))
        self.assertEqual(self.s.messages()['total'],0)
        offline = MailService(self.tmp.name, client_factory=lambda *a: (_ for _ in ()).throw(OSError('offline')))
        self.assertEqual(offline.body(tid(1))['text'],'Body')
    def test_profile_isolation(self):
        self.s.refresh()
        other = MailService(Path(self.tmp.name)/'other-profile',client_factory=FakeClient)
        self.assertFalse(other.account()['configured'])
        self.assertEqual(other.messages()['total'],0)
    def test_expired_download_cleaned_on_next_click(self):
        import os, time
        result = self.s.attachment(tid(1),'1')
        old=Path(result['path']); os.utime(old,(time.time()-90000,time.time()-90000))
        self.s.attachment(tid(1),'1')
        self.assertFalse(old.exists())
    def test_remote_page_does_not_discover_new_mail(self):
        self.s.refresh()
        extra = dict(FakeClient.rows); extra[3] = dict(extra[1],uid=3)
        with patch.object(FakeClient,'rows',extra):
            self.assertEqual(self.s.messages(remote=True)['total'],2)


class ParsingTests(unittest.TestCase):
    def setUp(self): self.assertIsNotNone(MailService, 'mail_reader parsing is not implemented')
    def test_html_allowlist_and_links(self):
        result = sanitize_html('<p style="background:url(https://track)">Hi<img src="https://track"><script>alert(1)</script><a href="https://example.org">go</a><a href="javascript:alert(1)">bad</a></p>')
        self.assertNotIn('script', result['html']); self.assertNotIn('style', result['html']); self.assertNotIn('<img', result['html'])
        self.assertNotIn('href',result['html'])
        self.assertEqual(result['links'],[{'label':'go','url':'https://example.org'}])
    def test_nested_active_content_is_dropped(self):
        result = sanitize_html('<svg><foreignObject><p>evil</p></foreignObject></svg><form><input><div>hidden</div></form><p>safe</p>')
        self.assertNotIn('evil',result['html']); self.assertNotIn('hidden',result['html']); self.assertIn('safe',result['html'])
    def test_malformed_nested_parser_does_not_reenable_content(self):
        result = sanitize_html('<script><svg></script><img src=x onerror=evil><p>text</p>')
        self.assertNotIn('<img',result['html']); self.assertNotIn('onerror',result['html'])
    def test_filename_portable(self):
        for name in ['../../CON', 'C:\\folder\\evil.txt', '..', 'NUL.txt', 'a\x00b.txt']:
            n = safe_filename(name)
            self.assertNotIn('/',n); self.assertNotIn('\\',n); self.assertNotIn('\x00',n)
            self.assertNotIn(n.upper(),['CON','NUL.TXT','..'])
