"""Multi-account regression tests; only synthetic credentials and temp homes."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
from mail_reader.cache import account_tag
from mail_reader.credentials import DPAPI
from mail_reader.errors import MailError
from mail_reader.service import MailService
from test_core import FakeClient, tid

A, B = 'first-unit@163.com', 'second-unit@126.com'


class MultiAccountTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR') or str(Path.home() / 'AppData/Local/hermes/cache/scratch'))
        self.addCleanup(self.tmp.cleanup)
        FakeClient.validity = '77'
        self.s = MailService(self.tmp.name, client_factory=FakeClient)
        self.s.save_account(A, 'synthetic-code-a')

    def need(self, name):
        self.assertTrue(callable(getattr(self.s, name, None)), 'missing multi-account operation: ' + name)
        return getattr(self.s, name)

    def add_b(self):
        return self.need('add_account')(B, 'synthetic-code-b')

    def test_public_metadata_includes_id_and_no_secrets(self):
        result = self.s.account()
        self.assertEqual(result.get('id'), account_tag(A))
        self.assertEqual(result.get('accounts'), [{'id': account_tag(A), 'email': A, 'provider': '163'}])
        self.assertNotIn('synthetic-code', json.dumps(result))

    def test_add_preserves_selection_credentials_and_never_connects(self):
        with patch.object(self.s, 'client_factory', side_effect=AssertionError('network')):
            result = self.add_b()
            self.assertEqual(result['id'], account_tag(A))
            self.assertEqual(len(result['accounts']), 2)
            self.assertEqual(self.s.credentials.load()['authorization_code'], 'synthetic-code-a')
            self.need('select_account')(account_tag(B))
            self.assertEqual(self.s.credentials.load()['authorization_code'], 'synthetic-code-b')
            self.s.select_account(account_tag(A))
            self.assertEqual(self.s.credentials.load()['authorization_code'], 'synthetic-code-a')

    def test_first_add_selects_without_network(self):
        s = MailService(Path(self.tmp.name) / 'second', client_factory=lambda *a: self.fail('network'))
        self.assertTrue(callable(getattr(s, 'add_account', None)), 'missing add_account')
        self.assertEqual(s.add_account(B, 'synthetic-code')['id'], account_tag(B))
        self.assertEqual(s.messages()['total'], 0)

    def test_duplicate_add_does_not_replace_code_or_ciphertext(self):
        self.add_b()
        before = self.s.credentials.path.read_bytes()
        with self.assertRaises(MailError) as cm:
            self.s.add_account(A.upper().replace('@163.COM', '@163.com'), 'replacement')
        self.assertEqual(cm.exception.code, 'ACCOUNT_EXISTS')
        self.assertEqual(before, self.s.credentials.path.read_bytes())

    def test_legacy_single_blob_read_only_until_write_then_retained(self):
        old = DPAPI.protect(json.dumps({'email': A, 'authorization_code': 'legacy-code'}).encode())
        self.s.credentials.path.write_bytes(old)
        self.assertEqual(self.s.account().get('id'), account_tag(A))
        self.assertEqual(self.s.credentials.path.read_bytes(), old)
        self.add_b()
        self.s.select_account(account_tag(A))
        self.assertEqual(self.s.credentials.load()['authorization_code'], 'legacy-code')
        self.assertNotIn(b'legacy-code', self.s.credentials.path.read_bytes())

    def test_legacy_save_retains_other_accounts(self):
        self.add_b()
        result = self.s.save_account(A, 'updated-synthetic')
        self.assertEqual(len(result['accounts']), 2)
        self.assertEqual(self.s.credentials.load()['authorization_code'], 'updated-synthetic')
        self.s.select_account(account_tag(B))
        self.assertEqual(self.s.credentials.load()['authorization_code'], 'synthetic-code-b')

    def test_unknown_and_malformed_selection_preserve_state(self):
        self.add_b()
        for value, code in [('f' * 16, 'ACCOUNT_NOT_FOUND'), (' ' + account_tag(B), 'INVALID_ACCOUNT_ID'), (None, 'INVALID_ACCOUNT_ID'), (1, 'INVALID_ACCOUNT_ID')]:
            with self.subTest(value=value), self.assertRaises(MailError) as cm:
                self.s.select_account(value)
            self.assertEqual(cm.exception.code, code)
            self.assertEqual(self.s.account()['id'], account_tag(A))

    def test_account_caches_and_same_uid_bodies_are_isolated(self):
        self.add_b()
        self.s.refresh(account_tag(A))
        self.s.body(tid(1, A), account_tag(A))
        self.s.select_account(account_tag(B))
        self.assertEqual(self.s.messages(account_id=account_tag(B))['total'], 0)
        self.s.refresh(account_tag(B))
        self.assertTrue(all(x['id'].startswith(account_tag(B) + ':') for x in self.s.messages(account_id=account_tag(B))['items']))
        with self.assertRaises(MailError):
            self.s.body(tid(1, A), account_tag(B))
        self.s.select_account(account_tag(A))
        self.assertEqual(self.s.messages(account_id=account_tag(A))['total'], 2)
        self.assertEqual(self.s.body(tid(1, A), account_tag(A))['text'], 'Body')

    def test_stale_scope_rejected_before_network_for_every_mail_operation(self):
        self.add_b()
        self.s.select_account(account_tag(B))
        calls = [lambda scope: self.s.messages('inbox', 1, True, scope), lambda scope: self.s.refresh(scope), lambda scope: self.s.search('hello', 1, scope), lambda scope: self.s.body(tid(1, B), scope), lambda scope: self.s.flags([tid(1, B)], 'seen', True, scope), lambda scope: self.s.attachment(tid(1, B), '1', scope)]
        with patch.object(self.s, 'client_factory', side_effect=AssertionError('wrong-account network')):
            for call in calls:
                with self.subTest(call=call), self.assertRaises(MailError) as cm:
                    call(account_tag(A))
                self.assertEqual(cm.exception.code, 'STALE_ACCOUNT')
                with self.assertRaises(MailError) as cm:
                    call(' ' + account_tag(B))
                self.assertEqual(cm.exception.code, 'INVALID_ACCOUNT_ID')

    def test_missing_scope_in_multi_account_mode_rejects_all_mail_operations(self):
        self.add_b()
        self.s.select_account(account_tag(B))
        calls = [lambda: self.s.messages(), lambda: self.s.refresh(), lambda: self.s.search('old-tab'), lambda: self.s.body(tid(1, B)), lambda: self.s.flags([tid(1, B)], 'seen', True), lambda: self.s.attachment(tid(1, B), '1')]
        with patch.object(self.s, 'client_factory', side_effect=AssertionError('unscoped network')):
            for call in calls:
                with self.subTest(call=call):
                    with self.assertRaises(MailError) as cm:
                        call()
                    self.assertEqual(cm.exception.code, 'ACCOUNT_SCOPE_REQUIRED')

    def test_atomic_replace_failure_retains_both_accounts(self):
        self.add_b()
        before = self.s.credentials.path.read_bytes()
        with patch('mail_reader.credentials.os.replace', side_effect=OSError('synthetic-private')):
            with self.assertRaises(MailError) as cm:
                self.s.select_account(account_tag(B))
        self.assertNotIn('synthetic-private', str(cm.exception))
        self.assertEqual(self.s.credentials.path.read_bytes(), before)
        self.assertEqual(list(self.s.root.glob('.credentials-*')), [])
        self.assertEqual(self.s.account()['id'], account_tag(A))

    def test_dpapi_failure_cannot_fall_back_to_cleartext(self):
        self.add_b()
        before = self.s.credentials.path.read_bytes()
        with patch.object(DPAPI, 'protect', side_effect=OSError('synthetic-private')):
            with self.assertRaises(MailError):
                self.s.add_account('third@163.com', 'third-synthetic')
        self.assertEqual(self.s.credentials.path.read_bytes(), before)
        self.assertEqual(list(self.s.root.glob('.credentials-*')), [])

    def test_corrupt_registry_fails_closed(self):
        self.add_b()
        self.s.credentials.path.write_bytes(DPAPI.protect(json.dumps({'version': 2, 'active_id': account_tag(A), 'accounts': []}).encode()))
        with self.assertRaises(MailError):
            self.s.account()

    def test_profile_isolation_and_restart_persistence(self):
        self.add_b()
        self.s.select_account(account_tag(B))
        fresh = MailService(self.tmp.name, client_factory=FakeClient)
        self.assertEqual(fresh.account()['id'], account_tag(B))
        other = MailService(Path(self.tmp.name) / 'other')
        self.assertEqual(other.account().get('accounts'), [])
        self.assertFalse(other.account()['configured'])


class MultiAccountAPITests(unittest.TestCase):
    def setUp(self):
        import importlib.util
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        spec = importlib.util.spec_from_file_location('multi_account_api_test', Path(__file__).resolve().parents[1] / 'dashboard/plugin_api.py')
        self.api = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.api)
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR') or str(Path.home() / 'AppData/Local/hermes/cache/scratch'))
        self.addCleanup(self.tmp.cleanup)
        real = self.api.MailService
        self.s = real(self.tmp.name, client_factory=FakeClient)
        self.mock = patch.object(self.api, 'MailService', lambda home: self.s)
        self.mock.start()
        self.addCleanup(self.mock.stop)
        app = FastAPI()
        app.include_router(self.api.router, prefix='/api/plugins/mail-reader')
        app.dependency_overrides[self.api.current_home] = lambda: self.tmp.name
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.base = '/api/plugins/mail-reader'

    def test_add_select_readback_and_no_secret_in_responses(self):
        for email in [A, B]:
            result = self.client.post(self.base + '/accounts', json={'email': email, 'authorization_code': 'synthetic-private-code'})
            self.assertEqual(result.status_code, 200, result.text)
            self.assertNotIn('synthetic-private-code', result.text)
        current = self.client.get(self.base + '/accounts').json()
        self.assertEqual(current['id'], account_tag(A))
        result = self.client.post(self.base + '/accounts/select', json={'account_id': account_tag(B)})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.client.get(self.base + '/account').json()['id'], account_tag(B))

    def test_duplicate_and_invalid_input_never_echo_code(self):
        self.s.save_account(A, 'synthetic-original')
        result = self.client.post(self.base + '/accounts', json={'email': A, 'authorization_code': 'synthetic-private-code'})
        self.assertEqual(result.status_code, 400, result.text)
        self.assertEqual(result.json()['detail']['code'], 'ACCOUNT_EXISTS')
        self.assertNotIn('synthetic-private-code', result.text)
        result = self.client.post(self.base + '/accounts', json={'email': ['synthetic-private-code'], 'authorization_code': {'secret': 'synthetic-private-code'}})
        self.assertEqual(result.status_code, 400)
        self.assertNotIn('synthetic-private-code', result.text)

    def test_missing_scope_after_switch_is_rejected_at_rest_boundary(self):
        self.s.save_account(A, 'synthetic-a')
        self.s.add_account(B, 'synthetic-b')
        self.s.select_account(account_tag(B))
        for method, path, payload in [('GET', '/messages', None), ('POST', '/refresh', {}), ('GET', '/search?q=old-tab', None), ('GET', '/messages/' + tid(1, B) + '/body', None), ('POST', '/flags', {'ids': [tid(1, B)], 'flag': 'seen', 'value': True}), ('POST', '/messages/' + tid(1, B) + '/attachments/1', {})]:
            with self.subTest(path=path):
                result = self.client.request(method, self.base + path, **({'json': payload} if payload is not None else {}))
                self.assertEqual(result.status_code, 409, result.text)
                self.assertEqual(result.json()['detail']['code'], 'ACCOUNT_SCOPE_REQUIRED')

    def test_scope_forwarding_and_invalid_null_are_rejected(self):
        self.s.save_account(A, 'synthetic-original')
        for path, options in [('/refresh', {'method': 'POST', 'json': {'account_id': account_tag(B)}}), ('/messages?account_id=' + account_tag(B), {'method': 'GET'}), ('/search?q=hello&account_id=' + account_tag(B), {'method': 'GET'}), ('/messages/' + tid(1, A) + '/body?account_id=' + account_tag(B), {'method': 'GET'}), ('/flags', {'method': 'POST', 'json': {'ids': [tid(1, A)], 'flag': 'seen', 'value': True, 'account_id': account_tag(B)}}), ('/messages/' + tid(1, A) + '/attachments/1', {'method': 'POST', 'json': {'account_id': account_tag(B)}})]:
            method = options.pop('method')
            with self.subTest(path=path):
                result = self.client.request(method, self.base + path, **options)
                self.assertEqual(result.status_code, 409, result.text)
                self.assertEqual(result.json()['detail']['code'], 'STALE_ACCOUNT')
        result = self.client.post(self.base + '/refresh', json={'account_id': None})
        self.assertEqual(result.status_code, 400)
        self.assertEqual(result.json()['detail']['code'], 'INVALID_ACCOUNT_ID')
