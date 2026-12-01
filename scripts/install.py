"""Install only into the explicitly selected Hermes home; dry-run by default."""
import argparse
from datetime import datetime
from io import StringIO
import json
import os
from pathlib import Path
import shutil
import tempfile
import uuid
from ruamel.yaml import YAML

ROOT=Path(__file__).resolve().parents[1]


def install(home, *, source=ROOT, apply=False):
    home,source=Path(home).resolve(),Path(source).resolve()
    package,core=source,source/'dashboard/mail_reader'
    required=[package/'plugin.yaml',package/'desktop/plugin.js',package/'dashboard/manifest.json',package/'dashboard/plugin_api.py',core/'__init__.py']
    for file in required:
        if not file.is_file():raise FileNotFoundError(f'缺少安装源文件：{file}')
    path=home/'config.yaml'
    original=path.read_bytes() if path.exists() else b''
    yaml=YAML(); yaml.preserve_quotes=True
    config=yaml.load(original.decode('utf-8-sig')) or {}
    if not isinstance(config,dict):raise ValueError('config.yaml 顶层必须为映射。')
    plugins=config.setdefault('plugins',{})
    if not isinstance(plugins,dict):raise ValueError('plugins 必须为映射，未修改配置。')
    for key in ('enabled','disabled'):
        if key in plugins and (not isinstance(plugins[key],list) or any(not isinstance(v,str) for v in plugins[key])):
            raise ValueError(f'plugins.{key} 必须为字符串列表，未修改配置。')
    enabled=plugins.setdefault('enabled',[])
    if 'mail-reader' not in enabled:enabled.append('mail-reader')
    disabled=plugins.get('disabled',[])
    while 'mail-reader' in disabled:disabled.remove('mail-reader')
    stream=StringIO(); yaml.dump(config,stream); updated=stream.getvalue().encode('utf-8')
    result={'applied':False,'home':str(home),'backend':str(home/'plugins/mail-reader'),'desktop':str(home/'desktop-plugins/mail-reader'),'configuration':'仅启用当前 home 的 mail-reader，保留其他插件和设置','network':'不连接邮箱，不收信，不修改邮件'}
    if not apply:return result
    home.mkdir(parents=True,exist_ok=True)
    stamp=datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:6]
    staging=Path(tempfile.mkdtemp(prefix='.mail-reader-stage-',dir=home))
    backups=home/'plugin-backups'/('mail-reader-'+stamp)
    moved=[]; installed=[]; config_committed=False
    try:
        ignore=shutil.ignore_patterns('__pycache__','*.pyc','.git')
        shutil.copytree(package/'dashboard',staging/'backend/dashboard',ignore=ignore)
        shutil.copytree(package/'desktop',staging/'backend/desktop',ignore=ignore)
        for name in ('plugin.yaml','__init__.py'):shutil.copy2(package/name,staging/'backend'/name)
        shutil.copytree(package/'desktop',staging/'desktop',ignore=ignore)
        (staging/'config.yaml').write_bytes(updated)
        if (path.read_bytes() if path.exists() else b'')!=original:
            raise RuntimeError('配置被其他进程修改，安装已停止，请重试。')
        for kind,target in [('backend',home/'plugins/mail-reader'),('desktop',home/'desktop-plugins/mail-reader')]:
            target.parent.mkdir(parents=True,exist_ok=True)
            if target.exists():
                backups.mkdir(parents=True,exist_ok=True)
                old=backups/kind
                target.replace(old); moved.append((old,target))
            (staging/kind).replace(target); installed.append(target)
        if (path.read_bytes() if path.exists() else b'')!=original:
            raise RuntimeError('配置被其他进程修改，安装回滚，请重试。')
        backup=home/('config.yaml.mail-reader-'+stamp+'.bak')
        if original:backup.write_bytes(original)
        (staging/'config.yaml').replace(path); config_committed=True
        # Read back exact targets before reporting success.
        actual=yaml.load(path.read_text(encoding='utf-8'))
        if 'mail-reader' not in actual['plugins']['enabled'] or 'mail-reader' in actual['plugins'].get('disabled',[]):
            raise RuntimeError('安装配置回读校验失败。')
        for expected,target in [(package/'desktop/plugin.js',home/'desktop-plugins/mail-reader/plugin.js'),(core/'__init__.py',home/'plugins/mail-reader/dashboard/mail_reader/__init__.py')]:
            if expected.read_bytes()!=target.read_bytes():raise RuntimeError('安装文件回读校验失败。')
        result.update(applied=True,backup=str(backup) if original else None)
        return result
    except Exception:
        for target in reversed(installed):shutil.rmtree(target)
        for old,target in reversed(moved):old.replace(target)
        if config_committed:
            if original:path.write_bytes(original)
            else:path.unlink(missing_ok=True)
        raise
    finally:
        shutil.rmtree(staging,ignore_errors=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true',help='实际安装；默认仅预览')
    args=parser.parse_args()
    from hermes_constants import get_hermes_home
    result=install(get_hermes_home(),apply=args.apply)
    print(json.dumps(result,ensure_ascii=False,indent=2))

if __name__=='__main__':main()
