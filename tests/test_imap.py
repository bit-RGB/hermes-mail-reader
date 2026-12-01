import unittest
import socket
import threading
import imaplib
from contextlib import contextmanager
from unittest.mock import patch
import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
try:
    from mail_reader.imap_client import IMAPClient
    from mail_reader.errors import MailError
except ImportError:
    IMAPClient = None


class Transport:
    def __init__(self):
        self.calls=[]; self.utf8_enabled=False; self.literal=None
        self.capabilities=(b'IMAP4rev1',b'ID')
        self.validity=b'77'; self.fail_flags=False
        # The fake BODY.PEEK[2] literal is 8 base64 bytes, so the declared
        # single-part size must be exactly 8 (review issue 4).
        self.size=8
    def login(self,*args): self.calls.append(('login',args)); return 'OK',[]
    def _simple_command(self,*args): self.calls.append(('simple',args)); return 'OK',[]
    def identify(self): return self._simple_command('ID', 'static-client-identification')
    def uid_search_utf8(self, query): return self.uid('SEARCH', 'UTF-8-LITERAL', query)
    def select(self, mailbox, readonly=False): self.calls.append(('select',mailbox,readonly)); return 'OK',[b'2']
    def response(self,key): return key,[self.validity]
    def logout(self): self.calls.append(('logout',)); return 'BYE',[]
    def uid(self, command,*args):
        self.calls.append((command,)+args)
        if command == 'SEARCH': return 'OK',[b'1 2']
        if command == 'STORE': return 'OK',[]
        query = args[1]
        if query == '(UID FLAGS)':
            if self.fail_flags: return 'NO',[b'failure']
            return 'OK',[b'1 (UID 1 FLAGS (\\Seen \\Flagged $Other))']
        if 'BODYSTRUCTURE' in query:
            return 'OK',[b'1 (UID 1 BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 4 1)("APPLICATION" "OCTET-STREAM" ("NAME" "test.bin") NIL NIL "BASE64" '+str(self.size).encode()+b' NIL ("ATTACHMENT" ("FILENAME" "test.bin"))) "MIXED"))']
        if 'HEADER.FIELDS' in query:
            header=b'From: =?utf-8?b?5rWL6K+V?= <sender@example.org>\r\nSubject: Test\r\nDate: Thu, 1 Oct 2026 00:00:00 +0000\r\n\r\n'
            return 'OK',[(b'1 (UID 1 FLAGS () BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {100}',header),b')']
        if 'BODY.PEEK[1]' in query: return 'OK',[(b'1 (UID 1 BODY[1] {4}',b'body'),b')']
        if 'BODY.PEEK[2]' in query: return 'OK',[(b'1 (UID 1 BODY[2] {8}',b'YWJjZA=='),b')']
        raise AssertionError(query)


class IMAPTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(IMAPClient,'real IMAP client not implemented')
        self.t=Transport(); self.c=IMAPClient('unit@163.com','test-only',transport_factory=lambda *a,**kw:self.t)
        self.c.__enter__(); self.addCleanup(self.c.__exit__,None,None,None)
    def test_tls_endpoint_and_id_select_inbox(self):
        self.assertEqual(self.c.validity,'77')
        self.assertIn(('select','INBOX',False),self.t.calls)
        self.assertTrue(any(c[0]=='simple' and c[1][0]=='ID' for c in self.t.calls))
    def test_all_metadata_uses_peek(self):
        r=self.c.metadata([1]); self.assertEqual(r[0]['sender'],'测试')
        query=next(c[2] for c in self.t.calls if c[0]=='FETCH')
        self.assertIn('BODY.PEEK[HEADER.FIELDS',query)
        self.assertNotIn('RFC822)',query)
    def test_search_utf8_literal_cannot_inject(self):
        q='中文" \\ test'
        self.c.search(q)
        call=next(c for c in self.t.calls if c[0]=='SEARCH')
        self.assertEqual(call[1],'UTF-8-LITERAL')
        self.assertEqual(call[2],q.encode('utf-8'))
    def test_search_bad_rejected(self):
        with self.assertRaises(MailError): self.c.search('x\r\nALL')
    def test_literal_aggregate_budget_prevents_many_literal_oom(self):
        from mail_reader.imap_client import _BoundedIMAP
        from mail_reader.parsing import MAX_ATTACHMENT_BYTES
        transport=object.__new__(_BoundedIMAP)
        with patch.object(imaplib.IMAP4_SSL,'read',return_value=b''):
            transport.read(MAX_ATTACHMENT_BYTES)
            with self.assertRaises(MailError): transport.read(MAX_ATTACHMENT_BYTES)
    def test_body_part_identity_mismatch_is_rejected(self):
        original=self.t.uid
        def reply(command,*args):
            if command=='FETCH' and 'BODY.PEEK[2]' in args[1]:
                return 'OK',[(b'1 (UID 1 BODY[3] {4}',b'abcd'),b')']
            return original(command,*args)
        self.t.uid=reply
        with self.assertRaises(MailError): self.c.attachment(1,'2')
    def test_rfc2231_attachment_filename(self):
        original=self.t.uid
        def reply(command,*args):
            if command=='FETCH' and 'BODYSTRUCTURE' in args[1]:
                return 'OK',[b'1 (UID 1 BODYSTRUCTURE ("APPLICATION" "OCTET-STREAM" NIL NIL NIL "7BIT" 4 NIL ("ATTACHMENT" ("FILENAME*0*" "UTF-8\'\'%E6%B5%8B" "FILENAME*1*" "%E8%AF%95.txt"))))']
            return original(command,*args)
        self.t.uid=reply
        self.assertEqual(self.c.body(1)['attachments'][0]['name'],'测试.txt')
    def test_multipart_attachment_is_not_fetched_as_body(self):
        original=self.t.uid
        def reply(command,*args):
            if command=='FETCH' and 'BODYSTRUCTURE' in args[1]:
                return 'OK',[b'1 (UID 1 BODYSTRUCTURE (("TEXT" "PLAIN" NIL NIL NIL "7BIT" 4 1)(("TEXT" "PLAIN" NIL NIL NIL "7BIT" 4 1) "MIXED" NIL ("ATTACHMENT" ("FILENAME" "bundle.mime"))) "MIXED"))']
            return original(command,*args)
        self.t.uid=reply
        result=self.c.body(1)
        self.assertEqual(result['text'],'body')
        self.assertEqual(result['attachments'][0]['id'],'2')
    def test_protocol_log_never_retains_login_secret(self):
        from mail_reader.imap_client import _BoundedIMAP
        transport=object.__new__(_BoundedIMAP)
        transport._cmd_log={}; transport._cmd_log_idx=0; transport._cmd_log_len=10
        transport._log('LOGIN unit@163.com not-real-test-only')
        self.assertEqual(transport._cmd_log,{})
    def test_only_target_flag_and_readback(self):
        r=self.c.set_flag(1,'seen',True)
        self.assertEqual(r,{'unread':False,'starred':True})
        self.assertIn(('STORE','1','+FLAGS.SILENT','(\\Seen)'),self.t.calls)
        self.assertIn(('FETCH','1','(UID FLAGS)'),self.t.calls)
    def test_flag_readback_failure_is_error(self):
        self.t.fail_flags=True
        with self.assertRaises(MailError): self.c.set_flag(1,'starred',False)
        self.assertIn(('STORE','1','-FLAGS.SILENT','(\\Flagged)'),self.t.calls)
    def test_body_fetches_only_text_and_lists_attachment(self):
        r=self.c.body(1)
        self.assertEqual(r['text'],'body'); self.assertEqual(r['attachments'][0]['id'],'2')
        self.assertFalse(any(c[0]=='FETCH' and 'BODY.PEEK[2]' in c[2] for c in self.t.calls))
    def test_attachment_click_fetches_only_requested_part(self):
        r=self.c.attachment(1,'2')
        self.assertEqual(r['data'],b'abcd'); self.assertEqual(r['name'],'test.bin')
    def test_oversize_attachment_refused_before_fetch(self):
        self.t.size=100_000_000
        with self.assertRaises(MailError): self.c.attachment(1,'2')
        self.assertFalse(any(c[0]=='FETCH' and 'BODY.PEEK[2]' in c[2] for c in self.t.calls))
    def test_invalid_uidvalidity_fails_closed(self):
        self.t.validity=None
        with self.assertRaises(MailError):
            with IMAPClient('unit@126.com','test',transport_factory=lambda *a,**kw:self.t): pass
    def test_server_search_failure_never_local_fallback(self):
        original=self.t.uid
        self.t.uid=lambda command,*a: ('NO',[b'restricted']) if command=='SEARCH' else original(command,*a)
        with self.assertRaises(MailError): self.c.search('foo')


@contextmanager
def wire_server(capability_id=True):
    client, server = socket.socketpair()
    server.settimeout(3)
    transcript=[]; errors=[]
    def serve():
        try:
            stream=server.makefile('rb')
            server.sendall(b'* OK test transport only\r\n')
            while True:
                line=stream.readline()
                if not line: break
                transcript.append(line)
                tag, command, *rest=line.rstrip(b'\r\n').split(b' ',2)
                if command==b'CAPABILITY':
                    server.sendall(b'* CAPABILITY IMAP4rev1'+(b' ID' if capability_id else b'')+b'\r\n'+tag+b' OK capabilities\r\n')
                elif command==b'LOGIN': server.sendall(tag+b' OK login\r\n')
                elif command==b'ID': server.sendall(b'* ID NIL\r\n'+tag+b' OK identified\r\n')
                elif command==b'SELECT': server.sendall(b'* 2 EXISTS\r\n* OK [UIDVALIDITY 77] current\r\n'+tag+b' OK [READ-WRITE] selected\r\n')
                elif command==b'UID' and rest[0].startswith(b'SEARCH'):
                    if b'{' in line:
                        server.sendall(b'+ send literal\r\n')
                        first=stream.readline(); transcript.append(first)
                        server.sendall(b'+ send second literal\r\n')
                        transcript.append(stream.readline())
                    server.sendall(b'* SEARCH 1 2\r\n'+tag+b' OK search\r\n')
                elif command==b'LOGOUT':
                    server.sendall(b'* BYE closing\r\n'+tag+b' OK logout\r\n'); break
                else: raise AssertionError(line)
            stream.close()
        except Exception as error: errors.append(repr(error))
        finally: server.close()
    thread=threading.Thread(target=serve,daemon=True); thread.start()
    try:
        with patch.object(imaplib.IMAP4_SSL,'_create_socket',lambda self,timeout: client):
            yield transcript
    finally:
        client.close(); thread.join(4)
        if thread.is_alive(): raise AssertionError('fake wire server did not finish')
        if errors: raise AssertionError(errors)


class RealIMAPWireTests(unittest.TestCase):
    def test_id_extension_runs_on_real_imaplib_without_global_patch(self):
        self.assertIsNotNone(IMAPClient)
        before=dict(imaplib.Commands)
        with wire_server() as transcript:
            with IMAPClient('unit@163.com','not-real') as c:
                self.assertEqual(c.validity,'77')
        self.assertTrue(any(b' ID ' in line for line in transcript))
        self.assertEqual(before,imaplib.Commands)
    def test_utf8_uses_synchronizing_literals_on_real_imaplib(self):
        with wire_server(False) as transcript:
            with IMAPClient('unit@126.com','not-real') as c:
                self.assertEqual(c.search('中文"\\ sample'),[1,2])
        search=next(line for line in transcript if b'UID SEARCH' in line)
        self.assertIn(b'CHARSET UTF-8 OR FROM {',search)
        self.assertTrue(all(byte < 128 for byte in search))
        literals=[line for line in transcript if '中文'.encode() in line]
        self.assertEqual(len(literals),2)
