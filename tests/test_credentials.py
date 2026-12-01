import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
try:
    from mail_reader.credentials import CredentialStore, DPAPI
    from mail_reader.errors import MailError
except ImportError:
    CredentialStore = DPAPI = None


class CredentialTests(unittest.TestCase):
    def setUp(self): self.assertIsNotNone(DPAPI, 'DPAPI not implemented')
    def test_real_windows_dpapi_roundtrip(self):
        raw = b'unit-test-only-not-a-real-credential\x00utf8'
        encrypted = DPAPI.protect(raw)
        self.assertNotEqual(encrypted,raw)
        self.assertNotIn(raw,encrypted)
        self.assertEqual(DPAPI.unprotect(encrypted),raw)
    def test_store_never_plaintext_and_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            s = CredentialStore(Path(d)/'credentials.bin')
            s.save('unit@163.com','test-only-secret')
            self.assertEqual(s.load(),{'email':'unit@163.com','authorization_code':'test-only-secret'})
            self.assertNotIn(b'test-only-secret',(Path(d)/'credentials.bin').read_bytes())
    def test_dpapi_unavailable_never_plaintext_fallback(self):
        with tempfile.TemporaryDirectory() as d:
            s = CredentialStore(Path(d)/'credentials.bin')
            with patch.object(DPAPI,'protect',side_effect=OSError('unavailable')):
                with self.assertRaises(MailError): s.save('unit@163.com','secret')
            self.assertFalse((Path(d)/'credentials.bin').exists())
    def test_corrupt_credentials_fail_closed(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'credentials.bin'; p.write_bytes(b'invalid')
            with self.assertRaises(MailError): CredentialStore(p).load()
