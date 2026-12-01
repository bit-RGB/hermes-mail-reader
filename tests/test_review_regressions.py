"""Synthetic review regressions: no real account, network, or credentials."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
from mail_reader import MailService, MailError
from mail_reader.imap_client import IMAPClient
from mail_reader.parsing import sanitize_html, decode_payload
from test_core import FakeClient
from test_imap import Transport


def token(email, uid=1, validity='77'):
    return hashlib.sha256(email.lower().encode()).hexdigest()[:16]+':'+validity+':'+str(uid)


class MemoryCredentials:
    def __init__(self, *a): self.record = None
    def save(self, email, code): self.record = {'email':email, 'authorization_code':code}
    def load(self): return self.record
    def registry(self):
        return {'version': 2, 'active_id': token(self.record['email']).split(':')[0] if self.record else '', 'accounts': [self.record] if self.record else []}


class AccountRegressionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        FakeClient.validity = '77'
        with patch('mail_reader.service.CredentialStore', MemoryCredentials):
            self.s = MailService(self.tmp.name, client_factory=FakeClient)
        self.s.save_account('a@163.com', 'synthetic')

    def test_public_ids_bind_account_in_refresh_search_and_cache(self):
        self.assertEqual(self.s.refresh()['items'][-1]['id'], token('a@163.com'))
        self.assertEqual(self.s.search('x')['items'][0]['id'], token('a@163.com'))
        self.assertEqual(self.s.messages()['items'][-1]['id'], token('a@163.com'))

    def test_old_account_cannot_read_download_or_modify_new_account(self):
        old = self.s.refresh()['items'][-1]['id']
        self.s.body(old)
        self.s.save_account('b@126.com', 'synthetic')
        self.s.refresh(); new = self.s.messages()['items'][-1]['id']; self.s.body(new)
        with patch.object(self.s.cache, 'body', side_effect=AssertionError('cache consulted')), patch.object(self.s, 'client_factory', side_effect=AssertionError('network consulted')):
            with self.assertRaises(MailError): self.s.body(old)
            with self.assertRaises(MailError): self.s.attachment(old, '1')
            results = self.s.flags([old], 'seen', True)['results']
            self.assertFalse(results[0]['ok']); self.assertIsNone(results[0]['unread'])
            self.assertEqual(results[0]['error']['code'], 'STALE_ACCOUNT')
        self.assertTrue(self.s.messages()['items'][-1]['unread'])

    def test_legacy_two_segment_id_rejected_before_network(self):
        with patch.object(self.s, 'client_factory', side_effect=AssertionError('network consulted')):
            with self.assertRaises(MailError): self.s.body('77:1')
            with self.assertRaises(MailError): self.s.attachment('77:1', '1')
            self.assertEqual(self.s.flags(['77:1'], 'seen', True)['results'][0]['error']['code'], 'INVALID_ID')

    def test_recipient_survives_refresh_and_remote_cache(self):
        with patch.object(FakeClient, 'metadata', return_value=[dict(FakeClient.rows[1], recipient='Reader <r@example.org>')]):
            self.assertEqual(self.s.refresh()['items'][0]['recipient'], 'Reader <r@example.org>')
            self.assertEqual(self.s.messages(remote=True)['items'][0]['recipient'], 'Reader <r@example.org>')


class FetchRegressionTests(unittest.TestCase):
    def setUp(self):
        self.t = Transport()
        self.c = IMAPClient('unit@163.com', 'synthetic', transport_factory=lambda *a, **kw:self.t)
        self.c.__enter__(); self.addCleanup(self.c.__exit__, None, None, None)
        self.original = self.t.uid

    def reply(self, predicate, data):
        self.t.uid = lambda command, *args: ('OK', data) if command == 'FETCH' and predicate(args[1]) else self.original(command, *args)

    def test_unsolicited_flags_cannot_confirm_target(self):
        self.reply(lambda q:q=='(UID FLAGS)', [b'2 (FLAGS (\\Seen))', b'1 (UID 1 FLAGS ())'])
        with self.assertRaises(MailError) as cm: self.c.set_flag(1, 'seen', True)
        self.assertEqual(cm.exception.code, 'SYNC_FAILED')

    def test_target_flags_after_other_uid(self):
        self.reply(lambda q:q=='(UID FLAGS)', [b'2 (UID 2 FLAGS ())', b'1 (FLAGS (\\Seen) UID 1)'])
        self.assertEqual(self.c.set_flag(1, 'seen', True), {'unread':False, 'starred':False})

    def test_header_trailer_uid_flags_and_recipient(self):
        raw = b'From: Sender <s@example.org>\r\nTo: Reader <r@example.org>\r\nSubject: UID 99 FLAGS (\\Seen)\r\n\r\n'
        self.reply(lambda q:'HEADER.FIELDS' in q, [(b'1 (BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {'+str(len(raw)).encode()+b'}',raw), b' UID 1 FLAGS ())', b'2 (FLAGS (\\Seen))'])
        result = self.c.metadata([1])[0]
        self.assertEqual(result['uid'], 1); self.assertTrue(result['unread'])
        self.assertEqual(result['recipient'], 'Reader <r@example.org>')

    def test_metadata_requests_to_header(self):
        self.c.metadata([1])
        self.assertTrue(any('FROM TO SUBJECT DATE' in call[2] for call in self.t.calls if call[0]=='FETCH'))

    def test_body_and_attachment_uid_in_trailer_with_other_literal(self):
        def reply(command, *args):
            if command=='FETCH' and 'BODY.PEEK[1]' in args[1]:
                return 'OK', [(b'2 (UID 2 BODY[1] {4}',b'fake'), b')', (b'1 (BODY[1]<0> {4}', b'body'), b' UID 1)']
            if command=='FETCH' and 'BODY.PEEK[2]' in args[1]:
                return 'OK', [(b'1 (BODY[2]<0> {8}', b'YWJjZA=='), b' UID 1)']
            return self.original(command,*args)
        self.t.uid=reply; self.t.size=8
        self.assertEqual(self.c.body(1)['text'], 'body')
        self.assertEqual(self.c.attachment(1,'2')['data'], b'abcd')

    def test_uid_from_next_record_cannot_authorize_literal(self):
        self.reply(lambda q:'BODY.PEEK[1]' in q, [(b'2 (BODY[1] {4}',b'body'), b')', b'1 (UID 1 FLAGS ())'])
        with self.assertRaises(MailError): self.c.body(1)

    def test_structure_uses_target_record_not_unsolicited_uid(self):
        structure = self.original('FETCH','1','(UID BODYSTRUCTURE)')[1]
        self.reply(lambda q:'BODYSTRUCTURE' in q, [b'2 (UID 2 FLAGS ())']+structure)
        self.assertEqual(self.c.body(1)['text'], 'body')

    def test_single_attachment_encoded_size_must_match(self):
        self.t.size=100
        with self.assertRaises(MailError) as cm: self.c.attachment(1,'2')
        self.assertEqual(cm.exception.code, 'MESSAGE_INVALID')

    def test_exact_length_corrupt_base64_is_not_silently_repaired(self):
        self.t.size=9
        self.reply(lambda q:'BODY.PEEK[2]' in q, [(b'1 (UID 1 BODY[2] {9}',b'YWJj$ZA=='), b')'])
        with self.assertRaises(MailError): self.c.attachment(1,'2')

    def test_base64_allows_mime_whitespace(self):
        self.assertEqual(decode_payload(b'YWJj\r\n ZA==\t', 'base64'), b'abcd')

    def test_multipart_attachment_aggregate_is_not_exact_wire_size(self):
        def reply(command,*args):
            if command=='FETCH' and 'BODYSTRUCTURE' in args[1]:
                return 'OK',[b'1 (UID 1 BODYSTRUCTURE (("TEXT" "PLAIN" NIL NIL NIL "7BIT" 4 1) "MIXED" NIL ("ATTACHMENT" ("FILENAME" "bundle.mime"))))']
            if command=='FETCH' and 'BODY.PEEK[TEXT]' in args[1]:
                raw=b'--boundary\r\nbody\r\n--boundary--'
                return 'OK', [(b'1 (UID 1 BODY[TEXT] {'+str(len(raw)).encode()+b'}', raw), b')']
            return self.original(command,*args)
        self.t.uid=reply
        self.assertIn(b'boundary', self.c.attachment(1,'1')['data'])


class HTMLRegressionTests(unittest.TestCase):
    def test_384kb_attack_is_rejected_without_timing_assertions(self):
        payload='<div>'*32000+'</span>'*32000
        self.assertEqual(len(payload.encode()),384000)
        with self.assertRaises(MailError) as cm: sanitize_html(payload)
        self.assertNotIn('<div>',cm.exception.message)

    def test_flat_nodes_and_suppressed_depth_are_bounded(self):
        for payload in ('<br>'*20001, '<svg>'*257):
            with self.subTest(payload=payload[:10]), self.assertRaises(MailError): sanitize_html(payload)

    def test_allowed_depth_remains_usable(self):
        self.assertIn('ok', sanitize_html('<div>'*256+'ok'+'</div>'*256)['html'])
