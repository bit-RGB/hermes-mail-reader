"""Hermes authenticated plugin namespace; no independent listener or mail polling."""
from pathlib import Path
import hashlib
import importlib.util
import json
import re
import sys

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool

# Import the shipped package without mutating sys.path or shadowing other plugins.
_package = Path(__file__).resolve().parent/'mail_reader'
if not _package.is_dir():
    _package = Path(__file__).resolve().parents[2]/'mail_reader'  # source checkout
_name = '_hermes_mail_reader_' + hashlib.sha256(str(_package).encode()).hexdigest()[:16]
if _name not in sys.modules:
    _spec = importlib.util.spec_from_file_location(_name, _package/'__init__.py', submodule_search_locations=[str(_package)])
    _mod = importlib.util.module_from_spec(_spec)
    sys.modules[_name] = _mod
    try:
        _spec.loader.exec_module(_mod)
    except Exception:
        sys.modules.pop(_name, None)
        raise
MailService = sys.modules[_name].MailService
MailError = sys.modules[_name].MailError
router = APIRouter()


def current_home():
    from hermes_constants import get_hermes_home
    return Path(get_hermes_home())


def _error(code, message, status=400):
    raise HTTPException(status_code=status, detail={'code':code, 'message':message})


def _call(home, method, *args):
    try:
        return getattr(MailService(home), method)(*args)
    except MailError as exc:
        status = (409 if exc.code in {'ACCOUNT_REQUIRED','ACCOUNT_SCOPE_REQUIRED','STALE_ACCOUNT','STALE_UID','UIDVALIDITY_INVALID'} else
                  503 if exc.code in {'NETWORK_ERROR','AUTH_FAILED','CLIENT_RESTRICTED','SEARCH_FAILED','SYNC_FAILED'} else
                  404 if exc.code in {'MESSAGE_NOT_FOUND','ATTACHMENT_NOT_FOUND'} else 400)
        raise HTTPException(status_code=status, detail=exc.detail()) from None
    except OSError:
        _error('STORAGE_ERROR', '邮件本地存储不可用，请检查目录权限和磁盘空间。', 503)


async def _payload(request):
    # Read incrementally with a hard bound; never echo invalid credential input.
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data)>32768:
            _error('PAYLOAD_TOO_LARGE','请求过大。',413)
    try:
        value = json.loads(data or b'{}')
    except (ValueError, UnicodeError):
        _error('INVALID_REQUEST','请求必须是有效 JSON 对象。')
    if not isinstance(value, dict):
        _error('INVALID_REQUEST','请求必须是 JSON 对象。')
    return value


def _scope_value(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{16}', value):
        _error('INVALID_ACCOUNT_ID', '账号标识无效，请重新选择账号。')
    return (value,)


def _scope_payload(data):
    return _scope_value(data['account_id']) if 'account_id' in data else ()


@router.get('/accounts')
def accounts(home=Depends(current_home)):
    return _call(home, 'accounts')


@router.post('/accounts')
async def add_account(request: Request, home=Depends(current_home)):
    data = await _payload(request)
    if not isinstance(data.get('email'), str) or not isinstance(data.get('authorization_code'), str):
        _error('INVALID_ACCOUNT', '请填写邮箱地址和客户端授权码。')
    return await run_in_threadpool(_call, home, 'add_account', data['email'], data['authorization_code'])


@router.post('/accounts/select')
async def select_account(request: Request, home=Depends(current_home)):
    data = await _payload(request)
    scope = _scope_value(data.get('account_id'))
    return await run_in_threadpool(_call, home, 'select_account', *scope)


@router.get('/account')
def account(home=Depends(current_home)):
    return _call(home, 'account')


@router.put('/account')
async def save_account(request: Request, home=Depends(current_home)):
    data=await _payload(request)
    if not isinstance(data.get('email'),str) or not isinstance(data.get('authorization_code'),str):
        _error('INVALID_ACCOUNT','请填写邮箱地址和客户端授权码。')
    return await run_in_threadpool(_call,home,'save_account',data['email'],data['authorization_code'])


@router.get('/messages')
def messages(view: str='inbox', page: int=Query(1,ge=1,le=1000000), remote: bool=False, account_id: str | None=None, home=Depends(current_home)):
    return _call(home,'messages',view,page,remote,*(_scope_value(account_id) if account_id is not None else ()))


@router.post('/refresh')
async def refresh(request: Request, home=Depends(current_home)):
    data = await _payload(request)
    return await run_in_threadpool(_call,home,'refresh',*_scope_payload(data))


@router.get('/search')
def search(q: str=Query(...,min_length=1,max_length=500),page: int=Query(1,ge=1,le=1000000),account_id: str | None=None,home=Depends(current_home)):
    return _call(home,'search',q,page,*(_scope_value(account_id) if account_id is not None else ()))


@router.get('/messages/{ident}/body')
def body(ident: str,account_id: str | None=None,home=Depends(current_home)):
    return _call(home,'body',ident,*(_scope_value(account_id) if account_id is not None else ()))


@router.post('/flags')
async def flags(request: Request,home=Depends(current_home)):
    data=await _payload(request)
    ids,flag,value=data.get('ids'),data.get('flag'),data.get('value')
    if not isinstance(ids,list) or not 1<=len(ids)<=100 or not all(isinstance(i,str) and len(i)<=38 for i in ids) or flag not in ('seen','starred') or type(value) is not bool:
        _error('INVALID_FLAGS','请选择 1–100 封邮件，只能修改已读或星标状态。')
    return await run_in_threadpool(_call,home,'flags',ids,flag,value,*_scope_payload(data))


@router.post('/messages/{ident}/attachments/{attachment_id}')
async def attachment(ident: str,attachment_id: str,request: Request,home=Depends(current_home)):
    data = await _payload(request)
    return await run_in_threadpool(_call,home,'attachment',ident,attachment_id,*_scope_payload(data))
