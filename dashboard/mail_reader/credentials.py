"""Windows current-user DPAPI; never fall back to cleartext storage."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import tempfile

from .errors import MailError
from .cache import account_tag
from .imap_client import validate_account
import re


class _Blob(ctypes.Structure):
    _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_ubyte))]


class DPAPI:
    @staticmethod
    def _crypt(data: bytes, decrypt: bool) -> bytes:
        if os.name != 'nt':
            raise MailError('CREDENTIALS_UNAVAILABLE', '系统安全存储不可用；不会保存明文授权码。')
        try:
            crypt = ctypes.WinDLL('crypt32', use_last_error=True)
            kernel = ctypes.WinDLL('kernel32', use_last_error=True)
            source = ctypes.create_string_buffer(data)
            blob = _Blob(len(data), ctypes.cast(source, ctypes.POINTER(ctypes.c_ubyte)))
            result = _Blob()
            name = 'CryptUnprotectData' if decrypt else 'CryptProtectData'
            fn = getattr(crypt, name)
            fn.argtypes = [ctypes.POINTER(_Blob), ctypes.c_void_p, ctypes.POINTER(_Blob), ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(_Blob)]
            fn.restype = wintypes.BOOL
            kernel.LocalFree.argtypes = [ctypes.c_void_p]
            kernel.LocalFree.restype = ctypes.c_void_p
            if not fn(ctypes.byref(blob), None, None, None, None, 1, ctypes.byref(result)):
                raise OSError('DPAPI failed')
            try:
                return ctypes.string_at(result.pbData, result.cbData)
            finally:
                kernel.LocalFree(result.pbData)
        except Exception:
            raise MailError('CREDENTIALS_UNAVAILABLE', '系统安全存储失败，请检查当前 Windows 用户权限。') from None

    @staticmethod
    def protect(data: bytes) -> bytes:
        return DPAPI._crypt(data, False)

    @staticmethod
    def unprotect(data: bytes) -> bytes:
        return DPAPI._crypt(data, True)


class CredentialStore:
    def __init__(self, path):
        self.path = Path(path)

    @staticmethod
    def validate_id(value):
        if not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{16}', value):
            raise MailError('INVALID_ACCOUNT_ID', '账号标识无效，请重新选择账号。')
        return value

    def registry(self):
        if not self.path.exists():
            return {'version': 2, 'active_id': '', 'accounts': []}
        try:
            if self.path.stat().st_size > 65536:
                raise ValueError('invalid size')
            value = json.loads(DPAPI.unprotect(self.path.read_bytes()).decode('utf-8'))
            # Read old blobs without rewriting; the next explicit change migrates.
            if isinstance(value, dict) and set(value) == {'email', 'authorization_code'}:
                validate_account(value['email'], value['authorization_code'])
                value = {'version': 2, 'active_id': account_tag(value['email']), 'accounts': [value]}
            if not isinstance(value, dict) or set(value) != {'version', 'active_id', 'accounts'} or type(value['version']) is not int or value['version'] != 2:
                raise ValueError('invalid registry')
            accounts = value['accounts']
            if not isinstance(accounts, list) or not accounts:
                raise ValueError('invalid accounts')
            ids = set()
            for record in accounts:
                if not isinstance(record, dict) or set(record) != {'email', 'authorization_code'}:
                    raise ValueError('invalid record')
                validate_account(record['email'], record['authorization_code'])
                ident = account_tag(record['email'])
                if ident in ids:
                    raise ValueError('duplicate account')
                ids.add(ident)
            self.validate_id(value['active_id'])
            if value['active_id'] not in ids:
                raise ValueError('invalid active account')
            return value
        except Exception:
            raise MailError('CREDENTIALS_UNAVAILABLE', '无法解密账号，请在本机检查安全存储。原账号文件未改动。') from None

    def _write(self, registry):
        temp = None
        try:
            encrypted = DPAPI.protect(json.dumps(registry, ensure_ascii=False).encode('utf-8'))
            if len(encrypted) > 65536:
                raise ValueError('registry too large')
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, temp = tempfile.mkstemp(prefix='.credentials-', dir=self.path.parent)
            with os.fdopen(fd, 'wb') as stream:
                stream.write(encrypted)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp, self.path)
        except Exception:
            raise MailError('CREDENTIALS_UNAVAILABLE', '无法安全保存账号，原账号保持不变；未使用明文存储。') from None
        finally:
            if temp and os.path.exists(temp):
                try:
                    os.unlink(temp)
                except OSError:
                    pass

    def save(self, email: str, authorization_code: str) -> None:
        """Compatibility: update/add and select, preserving all other accounts."""
        validate_account(email, authorization_code)
        registry = self.registry()
        ident = account_tag(email)
        existing = next((r for r in registry['accounts'] if account_tag(r['email']) == ident), None)
        if existing:
            # Preserve original cache identity (including local-part case).
            existing['authorization_code'] = authorization_code
        else:
            registry['accounts'].append({'email': email, 'authorization_code': authorization_code})
        registry['active_id'] = ident
        self._write(registry)

    def add(self, email: str, authorization_code: str) -> None:
        validate_account(email, authorization_code)
        registry = self.registry()
        ident = account_tag(email)
        if any(account_tag(r['email']) == ident for r in registry['accounts']):
            raise MailError('ACCOUNT_EXISTS', '该账号已添加，请在账号列表中选择；原授权码未改动。')
        registry['accounts'].append({'email': email, 'authorization_code': authorization_code})
        if not registry['active_id']:
            registry['active_id'] = ident
        self._write(registry)

    def select(self, ident):
        self.validate_id(ident)
        registry = self.registry()
        if not any(account_tag(r['email']) == ident for r in registry['accounts']):
            raise MailError('ACCOUNT_NOT_FOUND', '账号不存在，请重新打开账号列表。')
        if registry['active_id'] != ident:
            registry['active_id'] = ident
            self._write(registry)

    def load(self) -> dict | None:
        registry = self.registry()
        return next((r for r in registry['accounts'] if account_tag(r['email']) == registry['active_id']), None)
