"""Untrusted message parsing: passive HTML and portable filenames only."""
import base64
from email.header import decode_header, make_header
from html import escape
from html.parser import HTMLParser
import quopri
import re
from urllib.parse import urlsplit

from .errors import MailError

MAX_TEXT_BYTES = 2 * 1024 * 1024
MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024


def decode_words(value: str) -> str:
    try:
        return str(make_header(decode_header(value or '')))
    except (LookupError, UnicodeError, ValueError):
        return str(value or '')


def safe_filename(value: str) -> str:
    value = decode_words(value or 'attachment').replace('\\', '/').rsplit('/', 1)[-1]
    value = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]', '_', value).strip(' .')[:180]
    if not value:
        value = 'attachment'
    if re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', value, re.I):
        value = '_' + value
    return value


def decode_payload(raw: bytes, encoding: str) -> bytes:
    try:
        if encoding.lower() == 'base64':
            stripped = re.sub(rb'\s+', b'', raw)
            # MIME allows CRLF/blank between base64 lines, but corrupt bytes
            # or a non-canonical stream must fail, never be skipped silently.
            if len(stripped) % 4 or not re.fullmatch(rb'[A-Za-z0-9+/]+={0,2}', stripped):
                raise ValueError('invalid base64')
            return base64.b64decode(stripped, validate=True)
        if encoding.lower() == 'quoted-printable':
            return quopri.decodestring(raw)
        return raw
    except (ValueError, TypeError):
        raise MailError('MESSAGE_INVALID', '邮件编码损坏，无法读取。') from None


def decode_text(raw: bytes, charset: str) -> str:
    try:
        return raw.decode(charset or 'utf-8', errors='replace')
    except (LookupError, UnicodeError):
        return raw.decode('utf-8', errors='replace')


class _PassiveHTML(HTMLParser):
    allowed = frozenset('p br div span b strong i em u s blockquote pre code ul ol li table thead tbody tfoot tr td th hr h1 h2 h3 h4 h5 h6 dl dt dd sub sup'.split())
    void = frozenset(('br', 'hr'))
    blocked = frozenset('script style svg math form iframe object embed applet template noscript textarea title xmp plaintext noembed noframes button select video audio canvas'.split())
    MAX_DEPTH = 256
    MAX_NODES = 20000

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.links = []
        self.suppressed = []
        self.anchor = None
        self.opened = []
        self.open_count = {}
        self.nodes = 0

    def _count(self):
        # Every tag token the untrusted document offers counts toward the
        # budget, so deep suppression or nesting cannot hide work.
        self.nodes += 1
        if self.nodes > self.MAX_NODES:
            raise MailError('MESSAGE_INVALID', '邮件内容结构超出安全限制。')

    def _check_depth(self):
        if len(self.opened) > self.MAX_DEPTH or len(self.suppressed) > self.MAX_DEPTH:
            raise MailError('MESSAGE_INVALID', '邮件内容结构超出安全限制。')

    def handle_starttag(self, tag, attrs):
        self._count()
        if self.suppressed:
            if tag in self.blocked:
                self.suppressed.append(tag)
                self._check_depth()
            return
        if tag in self.blocked:
            self.suppressed.append(tag)
            self._check_depth()
            return
        if tag == 'a':
            url = dict(attrs).get('href') or ''
            try:
                parsed = urlsplit(url)
                valid = parsed.scheme.lower() in ('http', 'https') and bool(parsed.hostname) and not parsed.username and not any(ord(c) < 32 or ord(c) == 127 for c in url)
            except ValueError:
                valid = False
            self.anchor = {'url': url, 'label': ''} if valid else None
        if tag in self.allowed:
            self.out.append('<' + tag + '>')
            if tag not in self.void:
                self.opened.append(tag)
                self.open_count[tag] = self.open_count.get(tag, 0) + 1
                self._check_depth()

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.void:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        self._count()
        if self.suppressed:
            if tag == self.suppressed[-1]:
                self.suppressed.pop()
            return
        if tag == 'a' and self.anchor:
            self.links.append({'label': self.anchor['label'].strip() or self.anchor['url'], 'url': self.anchor['url']})
            self.anchor = None
        # Counter lookup is O(1); the pop loop below is amortized O(1) per
        # element, so unmatched end tags no longer scan the open stack.
        if not self.open_count.get(tag):
            return
        while self.opened:
            current = self.opened.pop()
            self.open_count[current] -= 1
            self.out.append('</' + current + '>')
            if current == tag:
                break

    def handle_data(self, data):
        if not self.suppressed:
            self.out.append(escape(data))
            if self.anchor:
                self.anchor['label'] += data


def sanitize_html(value: str) -> dict:
    if len(value.encode('utf-8')) > MAX_TEXT_BYTES:
        raise MailError('MESSAGE_TOO_LARGE', '正文超过 2 MiB 显示限制。')
    parser = _PassiveHTML()
    parser.feed(value)
    parser.close()
    for tag in reversed(parser.opened):
        parser.out.append('</' + tag + '>')
    return {'html': ''.join(parser.out), 'links': parser.links}
