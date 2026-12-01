"""Synchronous REST-facing mail core. No background jobs or automatic refresh."""
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import wraps
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import threading
import time

from .cache import Cache, PAGE_SIZE, validate_page, account_tag, message_id
from .credentials import CredentialStore
from .errors import MailError
from .imap_client import IMAPClient, validate_account, validate_query, validate_uid
from .parsing import MAX_ATTACHMENT_BYTES, safe_filename

_LOCKS = {}
_LOCKS_GUARD = threading.Lock()
CACHE_NOTICE = '邮件列表和已打开正文属于敏感数据，本地 SQLite 缓存未加密；授权码仅由 Windows DPAPI 加密保护。'


def _serialized(method):
    @wraps(method)
    def call(self, *args, **kwargs):
        with self._lock:
            try:
                return method(self,*args,**kwargs)
            except sqlite3.Error:
                raise MailError('CACHE_ERROR','本地邮件缓存不可用，请检查磁盘和目录权限。') from None
    return call


class MailService:
    def __init__(self, home, client_factory=IMAPClient):
        # Caller passes the current profile's home, not a process-global home.
        self.home = Path(home).resolve()
        self.root = self.home / 'mail-reader'
        self.root.mkdir(parents=True, exist_ok=True)
        key = os.path.normcase(str(self.root))
        with _LOCKS_GUARD:
            self._lock = _LOCKS.setdefault(key,threading.RLock())
        self.credentials = CredentialStore(self.root/'credentials.bin')
        self.cache = Cache(self.root/'mail.sqlite3')
        self.client_factory = client_factory

    def _record(self, account_id=None):
        if account_id is not None:
            self.credentials.validate_id(account_id)
        registry = self.credentials.registry()
        # Legacy single-account calls remain safe, but after another account is
        # registered an omitted scope has no verifiable account intent. Check
        # under this operation's profile lock, not in a separate API preflight.
        if account_id is None and len(registry['accounts']) > 1:
            raise MailError('ACCOUNT_SCOPE_REQUIRED', '多个账号时必须绑定账号标识，请重新进入邮件页面。')
        record = next((r for r in registry['accounts'] if account_tag(r['email']) == registry['active_id']), None)
        if not record:
            raise MailError('ACCOUNT_REQUIRED','请先在账号设置中保存邮箱和客户端授权码。')
        validate_account(record['email'],record['authorization_code'])
        if account_id is not None and account_tag(record['email']) != account_id:
            raise MailError('STALE_ACCOUNT', '当前账号已切换，请重新选择后重试。')
        return record

    @contextmanager
    def _connected(self, record):
        try:
            with self.client_factory(record['email'],record['authorization_code']) as client:
                validity = validate_uid(client.validity)
                self.cache.ensure_validity(record['email'],validity)
                yield client
        except MailError: raise
        except sqlite3.Error: raise
        except Exception:
            raise MailError('NETWORK_ERROR','邮箱连接失败或已断网，请联网后重试。') from None

    @staticmethod
    def _token(ident):
        if not isinstance(ident,str) or not re.fullmatch(r'[0-9a-f]{16}:[1-9][0-9]{0,9}:[1-9][0-9]{0,9}',ident):
            raise MailError('INVALID_ID','邮件标识无效，请刷新列表。')
        tag, validity, uid=ident.split(':')
        return tag,validate_uid(validity),int(validate_uid(uid))

    def _check_account(self, account, ident):
        tag, validity, uid = self._token(ident)
        if tag != account_tag(account):
            raise MailError('STALE_ACCOUNT','邮件所属账号已改变，请刷新后重新选择邮件。')
        return validity, uid

    def _check(self, client, account, ident):
        validity,uid=self._check_account(account,ident)
        if validity != str(client.validity):
            raise MailError('STALE_UID','邮件标识已失效，请手动刷新后重新选择邮件。')
        return uid

    @_serialized
    def account(self) -> dict:
        registry = self.credentials.registry()
        accounts = [{'id': account_tag(r['email']), 'email': r['email'], 'provider': r['email'].split('@')[1].split('.')[0]} for r in registry['accounts']]
        current = next((r for r in accounts if r['id'] == registry['active_id']), None)
        return {'configured': bool(current), 'id': current['id'] if current else '', 'email': current['email'] if current else '', 'provider': current['provider'] if current else '', 'cache_notice': CACHE_NOTICE, 'accounts': accounts}

    @_serialized
    def accounts(self):
        return self.account()

    @_serialized
    def add_account(self, email, authorization_code):
        self.credentials.add(email, authorization_code)
        return self.account()

    @_serialized
    def select_account(self, account_id):
        self.credentials.select(account_id)
        return self.account()

    @_serialized
    def save_account(self, email: str, authorization_code: str) -> dict:
        validate_account(email,authorization_code)
        self.credentials.save(email,authorization_code)
        return self.account()

    @_serialized
    def messages(self, view: str='inbox', page: int=1, remote: bool=False, account_id=None) -> dict:
        validate_page(view,page)
        if type(remote) is not bool:
            raise MailError('INVALID_PAGE','remote 必须为布尔值。')
        if account_id is not None:
            self.credentials.validate_id(account_id)
        if not self.credentials.load() and account_id is None:
            return {'items':[],'total':0,'page':page,'page_size':PAGE_SIZE,'counts':{'inbox':0,'unread':0,'starred':0},'last_refresh':None}
        record=self._record(account_id); account=record['email']
        result=self.cache.list(account,view,page)
        if remote:
            with self._connected(record) as client:
                # Never SEARCH ALL here: paging does not discover incoming mail.
                for item in result['items']: self._check(client,account,item['id'])
                rows=client.metadata([item['uid'] for item in result['items']])
                self.cache.update(account,str(client.validity),rows)
            result=self.cache.list(account,view,page)
        return result

    @_serialized
    def refresh(self, account_id=None) -> dict:
        record=self._record(account_id); account=record['email']
        with self._connected(record) as client:
            uids=client.uids()
            rows=client.metadata(uids)
            self.cache.replace(account,str(client.validity),rows,datetime.now(timezone.utc).isoformat())
        return self.cache.list(account)

    @_serialized
    def search(self, q: str, page: int=1, account_id=None) -> dict:
        validate_query(q); validate_page('inbox',page)
        record=self._record(account_id); account=record['email']
        with self._connected(record) as client:
            uids=sorted(set(client.search(q)),reverse=True)
            selected=uids[(page-1)*PAGE_SIZE:page*PAGE_SIZE]
            rows=client.metadata(selected)
            validity=str(client.validity)
            items=[dict(row,id=message_id(account,validity,row['uid'])) for row in rows]
            items.sort(key=lambda row:row['uid'],reverse=True)
        cached=self.cache.list(account)
        return {'items':items,'total':len(uids),'page':page,'page_size':PAGE_SIZE,'counts':cached['counts'],'last_refresh':cached['last_refresh']}

    @_serialized
    def body(self, id: str, account_id=None) -> dict:
        self._token(id)
        record=self._record(account_id); account=record['email']
        self._check_account(account,id)
        cached=self.cache.body(account,id)
        if cached:
            return cached
        with self._connected(record) as client:
            uid=self._check(client,account,id)
            body=dict(client.body(uid),id=id)
            self.cache.put_body(account,id,body)
            return body

    @_serialized
    def flags(self, ids: list[str], flag: str, value: bool, account_id=None) -> dict:
        if not isinstance(ids,list) or not ids or len(ids)>100 or flag not in ('seen','starred') or type(value) is not bool:
            raise MailError('INVALID_FLAGS','批量操作限 1–100 封，仅支持已读和星标布尔值。')
        if not all(isinstance(v,str) for v in ids):
            raise MailError('INVALID_ID','邮件标识必须为字符串。')
        record=self._record(account_id); account=record['email']
        # Bind every id to the current account before any connection so a
        # stale token from another account can never reach the wire.
        pre = {}
        for ident in ids:
            try:
                self._check_account(account, ident)
                pre[ident] = None
            except Exception as exc:
                pre[ident] = exc if isinstance(exc, MailError) else MailError('SYNC_FAILED','状态同步或服务器回读失败，请刷新后重试。')
        per_ident = {}
        try:
            with self._connected(record) as client:
                for ident in ids:
                    if pre[ident] is not None or ident in per_ident:
                        continue
                    try:
                        uid=self._check(client,account,ident)
                        state=client.set_flag(uid,flag,value)
                        if set(state) != {'unread','starred'} or not all(type(v) is bool for v in state.values()):
                            raise MailError('SYNC_FAILED','服务器回读状态不完整。')
                        self.cache.flags(account,ident,state)
                        per_ident[ident] = {'id':ident,'ok':True,**state}
                    except Exception as exc:
                        error=exc if isinstance(exc,MailError) else MailError('SYNC_FAILED','状态同步或服务器回读失败，请刷新后重试。')
                        per_ident[ident] = {'id':ident,'ok':False,'unread':None,'starred':None,'error':error.detail()}
        except MailError as error:
            for ident in ids:
                if pre[ident] is None and ident not in per_ident:
                    per_ident[ident] = {'id':ident,'ok':False,'unread':None,'starred':None,'error':error.detail()}
        return {'results':[per_ident[ident] if pre[ident] is None and ident in per_ident else {'id':ident,'ok':False,'unread':None,'starred':None,'error':pre[ident].detail()} for ident in ids]}

    def _cleanup_downloads(self, directory):
        cutoff=time.time()-24*60*60
        for path in directory.glob('download-*'):
            try:
                if path.is_file() and not path.is_symlink() and path.stat().st_mtime < cutoff:
                    path.unlink()
            except OSError: pass

    @_serialized
    def attachment(self, id: str, attachment_id: str, account_id=None) -> dict:
        self._token(id)
        record=self._record(account_id)
        self._check_account(record['email'],id)
        with self._connected(record) as client:
            uid=self._check(client,record['email'],id)
            result=client.attachment(uid,attachment_id)
            data=result['data']
            if not isinstance(data,bytes) or len(data)>MAX_ATTACHMENT_BYTES:
                raise MailError('MESSAGE_TOO_LARGE','附件超过 20 MiB 安全限制。')
            name=safe_filename(result['name'])
        try:
            directory=self.root/'downloads'
            directory.mkdir(parents=True,exist_ok=True)
            self._cleanup_downloads(directory)
            fd,path=tempfile.mkstemp(prefix='download-',dir=directory)
            with os.fdopen(fd,'wb') as file: file.write(data)
            return {'path':str(Path(path).resolve()),'name':name,'size':len(data)}
        except OSError:
            raise MailError('DOWNLOAD_FAILED','无法写入临时下载文件，请检查磁盘权限。') from None
