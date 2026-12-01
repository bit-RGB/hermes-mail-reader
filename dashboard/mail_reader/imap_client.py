"""Real TLS IMAP implementation. All content reads use BODY.PEEK."""
from email import policy
from email.parser import BytesHeaderParser
from email.utils import parseaddr, parsedate_to_datetime, decode_params, collapse_rfc2231_value
import imaplib
import re
import ssl

from .errors import MailError
from .parsing import (MAX_ATTACHMENT_BYTES, MAX_TEXT_BYTES, decode_payload,
                      decode_text, decode_words, safe_filename, sanitize_html)

SERVERS = {'163.com': 'imap.163.com', '126.com': 'imap.126.com'}


def validate_account(email: str, code: str) -> tuple[str, str]:
    if not isinstance(email, str) or not re.fullmatch(r'[A-Za-z0-9.!#$%&\'*+/=?^_`{|}~-]+@(163\.com|126\.com)', email) or len(email) > 254:
        raise MailError('INVALID_ACCOUNT', '仅支持个人 163.com / 126.com 邮箱地址。')
    if not isinstance(code, str) or not code.strip() or len(code) > 4096 or any(ord(c) < 32 or ord(c) == 127 for c in code):
        raise MailError('INVALID_ACCOUNT', '请输入有效的客户端授权码（不是网页登录密码）。')
    return email, email.split('@')[1].split('.')[0]


def validate_uid(value) -> str:
    text = str(value)
    if not re.fullmatch(r'[1-9][0-9]{0,9}', text) or int(text) > 4294967295:
        raise MailError('INVALID_ID', '邮件标识无效，请刷新列表。')
    return text


def validate_query(value: str) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > 500 or any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise MailError('INVALID_QUERY', '搜索词不能为空、不能含控制字符，且不得超过 500 字符。')
    return value


class _BoundedIMAP(imaplib.IMAP4_SSL):
    def _log(self, line):
        """Never retain protocol bytes (LOGIN and message contents are private)."""
        return None

    def _mesg(self, message, secs=None):
        """Also suppress imaplib's direct stderr debug path."""
        return None

    def read(self, size):
        consumed = getattr(self, '_literal_bytes', 0)
        if size < 0 or consumed + size > MAX_ATTACHMENT_BYTES + 65536:
            raise MailError('MESSAGE_TOO_LARGE', '服务器返回的数据超过安全限制。')
        self._literal_bytes = consumed + size
        return super().read(size)

    def identify(self):
        # ID is not in imaplib.Commands. Issue this fixed extension without
        # changing that process-global table or accepting user command bytes.
        tag = self._new_tag()
        self.send(tag + b' ID ("name" "Hermes-Mail-Reader" "version" "1.0" "vendor" "local-client")\r\n')
        return self._command_complete('ID', tag)

    def uid_search_utf8(self, query: bytes):
        # RFC3501 quoted strings are ASCII. Synchronizing literals permit
        # UTF-8 and eliminate command syntax injection, including quotes.
        self.untagged_responses.pop('SEARCH', None)
        tag = self._new_tag()
        marker = b'{' + str(len(query)).encode('ascii') + b'}\r\n'
        self.send(tag + b' UID SEARCH CHARSET UTF-8 OR FROM ' + marker)
        for payload in (query + b' SUBJECT ' + marker, query + b'\r\n'):
            while self.tagged_commands[tag] is None:
                if self._get_response() is None:
                    break
            if self.tagged_commands[tag] is not None:
                typ, data = self._command_complete('UID', tag)
                return self._untagged_response(typ, data, 'SEARCH')
            self.send(payload)
        typ, data = self._command_complete('UID', tag)
        return self._untagged_response(typ, data, 'SEARCH')


def _fetch_records(data):
    """Rebuild individual FETCH responses from imaplib's data list.

    imaplib returns untagged FETCH lines as dat bytes with the leading
    ``* type`` stripped, literals as ``(dat, literal)`` tuples, and the
    post-literal trailer as the next bytes element. A new record starts
    with an alphabetic or numeric token (sequence number / response type);
    elements starting with whitespace are trailers of the open record.
    Returns a list of ``(frame, literals)`` where ``frame`` holds only the
    non-literal wire text (metadata such as UID, FLAGS, BODY[...]) and
    ``literals`` the opaque content payloads, keeping record boundaries
    intact so unsolicited updates can never be mixed with the target.
    """
    records = []
    for item in data or []:
        if isinstance(item, tuple) and len(item) == 2 and isinstance(item[0], bytes) and isinstance(item[1], bytes):
            head, literal = item
            if records and head[:1].isspace():
                records[-1][1].append(literal)
                continue
            records.append(([head], [literal]))
        elif isinstance(item, bytes):
            if records and item[:1].isspace():
                records[-1][0].append(item)
                continue
            records.append(([item], []))
    built = []
    total = 0
    for frame, literals in records:
        wire = b'\r\n'.join(frame)
        size = len(wire) + sum(len(l) for l in literals)
        total += size
        if total > 1024 * 1024:
            raise MailError('MESSAGE_INVALID', '邮件结构过大。')
        built.append((wire, literals))
    return built


def _record_uid(frame: bytes):
    match = re.search(rb'\bUID\s+(\d+)\b', frame, re.I)
    return match[1].decode('ascii') if match else None


def _flags_from(frame: bytes, uid: str) -> dict:
    flags = re.search(rb'\bFLAGS\s*\(([^)]*)\)', frame, re.I)
    if not flags:
        raise MailError('SYNC_FAILED', '服务器未确认邮件状态，请手动刷新后重试。')
    tokens = flags[1].lower().split()
    return {'unread': b'\\seen' not in tokens, 'starred': b'\\flagged' in tokens}


def _parse_structure(wire: bytes):
    match = re.search(rb'\bBODYSTRUCTURE\s+', wire, re.I)
    if not match:
        raise MailError('MESSAGE_INVALID', '服务器未返回邮件结构。')
    pos = match.end()
    count = 0

    def item(depth=0):
        nonlocal pos, count
        count += 1
        if depth > 40 or count > 50000:
            raise ValueError('structure limit')
        while pos < len(wire) and wire[pos:pos+1].isspace(): pos += 1
        if pos >= len(wire): raise ValueError('truncated')
        ch = wire[pos]; pos += 1
        if ch == 40:
            out = []
            while True:
                while pos < len(wire) and wire[pos:pos+1].isspace(): pos += 1
                if pos >= len(wire): raise ValueError('truncated')
                if wire[pos] == 41:
                    pos += 1
                    return out
                out.append(item(depth + 1))
        if ch == 34:
            out = bytearray()
            while pos < len(wire):
                c = wire[pos]; pos += 1
                if c == 34: return out.decode('utf-8', errors='replace')
                if c == 92:
                    if pos >= len(wire): raise ValueError('escape')
                    c = wire[pos]; pos += 1
                out.append(c)
            raise ValueError('quote')
        if ch == 123:
            end = wire.index(b'}\r\n', pos)
            size = int(wire[pos:end]); pos = end + 3
            if size < 0 or pos + size > len(wire): raise ValueError('literal')
            out = wire[pos:pos+size]; pos += size
            return out.decode('utf-8', errors='replace')
        start = pos - 1
        while pos < len(wire) and wire[pos] not in b' ()\r\n': pos += 1
        token = wire[start:pos].decode('ascii', errors='replace')
        return None if token.upper() == 'NIL' else token
    try:
        result = item()
        if not isinstance(result, list): raise ValueError('not body')
        return result
    except (ValueError, IndexError, RecursionError):
        raise MailError('MESSAGE_INVALID', '无法解析服务器邮件结构。') from None


def _parameters(value):
    if not isinstance(value, list): return {}
    pairs = [('x', 'x')] + [(str(value[i]).lower(), str(value[i+1] or '')) for i in range(0, len(value)-1, 2)]
    try:
        return {key.upper(): collapse_rfc2231_value(val).strip('"') for key, val in decode_params(pairs)[1:]}
    except (ValueError, TypeError, LookupError):
        raise MailError('MESSAGE_INVALID', '附件名称编码无效。') from None


def _parts(node, prefix=''):
    if not node or not isinstance(node, list):
        raise MailError('MESSAGE_INVALID', '邮件 MIME 结构无效。')
    if isinstance(node[0], list):
        child_count = next((i for i, child in enumerate(node) if not isinstance(child, list)), len(node))
        disposition = node[child_count+2] if len(node) > child_count+2 else None
        dparams = _parameters(disposition[1]) if isinstance(disposition, list) and len(disposition)>1 else {}
        if isinstance(disposition, list) and str(disposition[0]).upper() == 'ATTACHMENT':
            # A MIME bundle is one attachment; never fetch its children as body.
            # The aggregated size is not the exact MIME body length, so the
            # exact encoded-length check must not be applied to it.
            children = [p for child in node[:child_count] for p in _parts(child)]
            return [{'id':prefix or '1','section':prefix or 'TEXT','content_type':'multipart/'+str(node[child_count]).lower(),'charset':'utf-8','encoding':'7bit','size':sum(p['size'] for p in children),'name':safe_filename(dparams.get('FILENAME') or 'attachment.mime'),'attached':True,'exact':False}]
        result = []
        for index, child in enumerate(node):
            if not isinstance(child, list): break
            result.extend(_parts(child, (prefix + '.' if prefix else '') + str(index + 1)))
        return result
    if len(node) < 7:
        raise MailError('MESSAGE_INVALID', '邮件 MIME 结构不完整。')
    major, minor = str(node[0]).lower(), str(node[1]).lower()
    params = _parameters(node[2])
    di = 9 if major == 'text' else 11 if (major, minor) == ('message', 'rfc822') else 8
    disposition = node[di] if len(node) > di else None
    dparams = _parameters(disposition[1]) if isinstance(disposition, list) and len(disposition) > 1 else {}
    name = dparams.get('FILENAME') or params.get('NAME')
    attached = bool(name) or (isinstance(disposition, list) and str(disposition[0]).upper() == 'ATTACHMENT') or major != 'text'
    try:
        size = int(node[6])
        if size < 0: raise ValueError()
    except (TypeError, ValueError):
        raise MailError('MESSAGE_INVALID', '服务器邮件大小无效。') from None
    return [{'id': prefix or '1', 'content_type': major+'/'+minor, 'charset': params.get('CHARSET','utf-8'), 'encoding': str(node[5] or '7bit'), 'size': size, 'name': safe_filename(name or ('attachment-'+(prefix or '1'))), 'attached': attached}]


def _section_match(frame: bytes):
    return re.search(rb'\bBODY(?:\.PEEK)?\[(?P<section>[^\]]+)\](?:<(?P<start>\d+)(?:\.(?P<end>\d+)>)?)?', frame, re.I)


class IMAPClient:
    def __init__(self, email: str, authorization_code: str, *, transport_factory=None):
        validate_account(email, authorization_code)
        self.email = email
        self._code = authorization_code
        self.transport_factory = transport_factory or _BoundedIMAP
        self.transport = None
        self.validity = None

    def __enter__(self):
        try:
            self.transport = self.transport_factory(SERVERS[self.email.split('@')[1]], 993, ssl_context=ssl.create_default_context(), timeout=20)
            self._ok(self.transport.login(self.email, self._code), 'AUTH_FAILED')
            # NetEase requires an explicit client ID on some accounts. ID is
            # a registered extension; do not mutate imaplib's global Commands.
            caps = {c.decode().upper() if isinstance(c, bytes) else c.upper() for c in self.transport.capabilities}
            if 'ID' in caps:
                self._ok(self.transport.identify(), 'CLIENT_RESTRICTED')
            self._ok(self.transport.select('INBOX', readonly=False), 'CLIENT_RESTRICTED')
            _, values = self.transport.response('UIDVALIDITY')
            if not values or not isinstance(values[0], bytes):
                raise MailError('UIDVALIDITY_INVALID', '服务器未提供有效 UIDVALIDITY，已停止访问。')
            self.validity = validate_uid(values[0].decode('ascii'))
            return self
        except MailError:
            self.__exit__(None,None,None)
            raise
        except imaplib.IMAP4.error:
            self.__exit__(None,None,None)
            raise MailError('AUTH_FAILED', '邮箱登录或客户端服务受限，请检查授权码、IMAP 开关和客户端授权。') from None
        except Exception:
            self.__exit__(None,None,None)
            raise MailError('NETWORK_ERROR', '无法连接邮箱，请检查网络及 IMAP 服务后重试。') from None

    def __exit__(self, *args):
        if self.transport is not None:
            try: self.transport.logout()
            except Exception: pass
        self.transport = None

    @staticmethod
    def _ok(response, code='IMAP_FAILED'):
        status, data = response
        if status != 'OK':
            messages = {'SEARCH_FAILED': '服务器搜索失败或不支持 UTF-8；未退回本地搜索。', 'SYNC_FAILED': '状态同步或服务器回读失败，请刷新后重试。'}
            raise MailError(code, messages.get(code, '邮箱服务器拒绝请求，请检查客户端服务和账号权限。'))
        return data

    def _uid(self, command, *args, code='IMAP_FAILED'):
        try:
            if isinstance(self.transport, _BoundedIMAP):
                self.transport._literal_bytes = 0
            return self._ok(self.transport.uid(command, *args), code)
        except MailError: raise
        except Exception:
            raise MailError('NETWORK_ERROR', '连接中断或请求超时，请联网后重试。') from None

    def uids(self) -> list[int]:
        data = self._uid('SEARCH', None, 'ALL')
        try:
            return [int(validate_uid(x.decode('ascii'))) for x in (data[0] or b'').split()]
        except (IndexError, AttributeError, UnicodeError):
            raise MailError('IMAP_FAILED', '服务器未返回有效邮件列表。') from None

    def search(self, q: str) -> list[int]:
        q = validate_query(q)
        try:
            data = self._ok(self.transport.uid_search_utf8(q.encode('utf-8')), 'SEARCH_FAILED')
        except MailError:
            raise
        except Exception:
            raise MailError('SEARCH_FAILED', '服务器 UTF-8 搜索失败，请检查网络或客户端范围限制。') from None
        try:
            return [int(validate_uid(x.decode('ascii'))) for x in (data[0] or b'').split()]
        except (IndexError, AttributeError, UnicodeError):
            raise MailError('SEARCH_FAILED', '服务器未返回完整搜索结果。') from None

    def metadata(self, uids: list[int]) -> list[dict]:
        rows = []
        for start in range(0, len(uids), 100):
            batch = [validate_uid(u) for u in uids[start:start+100]]
            batch_set = set(batch)
            data = self._uid('FETCH', ','.join(batch), '(UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE)])')
            for frame, literals in _fetch_records(data):
                if not literals:
                    # Unsolicited FLAGS/EXISTS update without header content.
                    continue
                uid = _record_uid(frame)
                if not uid or uid not in batch_set:
                    raise MailError('MESSAGE_INVALID', '服务器返回了不匹配的邮件标识。')
                raw = literals[0]
                if len(raw) > 256 * 1024:
                    raise MailError('MESSAGE_TOO_LARGE', '邮件头超过安全限制。')
                message = BytesHeaderParser(policy=policy.default).parsebytes(raw)
                sender, address = parseaddr(str(message.get('From','')))
                recipient = str(message.get('To',''))
                date = ''
                try: date = parsedate_to_datetime(str(message.get('Date',''))).isoformat()
                except (TypeError, ValueError, OverflowError): pass
                row = {'uid':int(uid),'sender':decode_words(sender) or address,'address':address,'subject':decode_words(str(message.get('Subject',''))),'date':date}
                if recipient:
                    row['recipient'] = decode_words(recipient)
                row.update(_flags_from(frame, uid))
                rows.append(row)
        return rows

    def set_flag(self, uid: int, flag: str, value: bool) -> dict:
        uid = validate_uid(uid)
        if flag not in ('seen','starred') or not isinstance(value, bool):
            raise MailError('INVALID_FLAG','仅支持已读和星标状态。')
        target = '\\Seen' if flag == 'seen' else '\\Flagged'
        self._uid('STORE',uid,'+FLAGS.SILENT' if value else '-FLAGS.SILENT','('+target+')',code='SYNC_FAILED')
        data = self._uid('FETCH',uid,'(UID FLAGS)',code='SYNC_FAILED')
        matches = []
        for frame, literals in _fetch_records(data):
            if _record_uid(frame) == uid:
                flags = re.search(rb'\bFLAGS\s*\(([^)]*)\)', frame, re.I)
                if flags:
                    matches.append(flags[1])
        if len(matches) != 1:
            raise MailError('SYNC_FAILED', '服务器未确认邮件状态，请手动刷新后重试。')
        state = {'unread': b'\\seen' not in matches[0].lower().split(), 'starred': b'\\flagged' in matches[0].lower().split()}
        observed = not state['unread'] if flag == 'seen' else state['starred']
        if observed != value:
            raise MailError('SYNC_FAILED','服务器未确认目标状态，请刷新后重试。')
        return state

    def _descriptors(self, uid):
        uid = validate_uid(uid)
        data = self._uid('FETCH',uid,'(UID BODYSTRUCTURE)')
        structure = None
        for frame, literals in _fetch_records(data):
            if not re.search(rb'\bBODYSTRUCTURE\b', frame, re.I):
                continue
            if _record_uid(frame) != uid:
                raise MailError('MESSAGE_NOT_FOUND','邮件已不在收件箱，请刷新。')
            if structure is not None:
                raise MailError('MESSAGE_INVALID','服务器返回了不一致的邮件结构。')
            structure = frame
        if structure is None:
            raise MailError('MESSAGE_NOT_FOUND','邮件已不在收件箱，请刷新。')
        return _parts(_parse_structure(structure))

    def _part(self, uid, desc, limit):
        if desc['size'] > limit:
            raise MailError('MESSAGE_TOO_LARGE','邮件正文或附件超过安全大小限制（正文 2 MiB、附件 20 MiB）。')
        part_id = desc.get('section', desc['id'])
        query = '(UID BODY.PEEK['+part_id+']<0.'+str(limit+1)+'>)'
        data = self._uid('FETCH',validate_uid(uid),query)
        candidates = []
        for frame, literals in _fetch_records(data):
            if _record_uid(frame) != str(uid):
                continue
            section = _section_match(frame)
            if not section or section['section'].decode('ascii',errors='replace') != part_id:
                continue
            if section['start'] is not None and section['start'] != b'0':
                continue
            candidates.append((frame, literals))
        if not candidates:
            raise MailError('MESSAGE_NOT_FOUND','邮件内容不可用，请刷新。')
        if len(candidates) > 1:
            raise MailError('MESSAGE_INVALID','服务器返回了不匹配的内容。')
        _, literals = candidates[0]
        if len(literals) != 1:
            raise MailError('MESSAGE_NOT_FOUND','邮件内容不可用，请刷新。')
        raw = literals[0]
        if len(raw) > limit:
            raise MailError('MESSAGE_TOO_LARGE','服务器内容超过安全大小限制。')
        # A single-part BODYSTRUCTURE declares the exact encoded length;
        # multipart aggregates do not, so only exact parts are compared.
        if desc.get('exact', True) and len(raw) != desc['size']:
            raise MailError('MESSAGE_INVALID','服务器返回的内容长度与声明不一致，已拒绝。')
        decoded = decode_payload(raw,desc['encoding'])
        if len(decoded) > limit:
            raise MailError('MESSAGE_TOO_LARGE','解码后的内容超过安全大小限制。')
        return decoded

    def body(self, uid: int) -> dict:
        descriptors = self._descriptors(uid)
        texts, htmls, attachments = [], [], []
        total = 0
        for desc in descriptors:
            if desc['attached']:
                attachments.append({k:desc[k] for k in ('id','name','size','content_type')})
            elif desc['content_type'] in ('text/plain','text/html'):
                raw = self._part(uid,desc,MAX_TEXT_BYTES)
                total += len(raw)
                if total > MAX_TEXT_BYTES:
                    raise MailError('MESSAGE_TOO_LARGE','正文总大小超过 2 MiB。')
                text = decode_text(raw,desc['charset'])
                (htmls if desc['content_type']=='text/html' else texts).append(text)
        sanitized = sanitize_html('\n'.join(htmls))
        return {'text':'\n'.join(texts),'html':sanitized['html'],'links':sanitized['links'],'attachments':attachments}

    def attachment(self, uid: int, attachment_id: str) -> dict:
        if not isinstance(attachment_id,str) or not re.fullmatch(r'[1-9][0-9]*(?:\.[1-9][0-9]*)*',attachment_id) or len(attachment_id)>120:
            raise MailError('INVALID_ATTACHMENT','附件标识无效。')
        for desc in self._descriptors(uid):
            if desc['id'] == attachment_id and desc['attached']:
                return {'data':self._part(uid,desc,MAX_ATTACHMENT_BYTES),'name':desc['name']}
        raise MailError('ATTACHMENT_NOT_FOUND','该邮件不存在此附件。')
