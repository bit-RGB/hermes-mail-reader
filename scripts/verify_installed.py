"""Read back installed code; exercise it in a synthetic temp home, never live mail data."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[1]


class FixtureIMAP:
    validity = '77'
    connections = []

    def __init__(self, email, code):
        self.email = email
        type(self).connections.append(email)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def uids(self):
        return [1]

    def metadata(self, uids):
        return [{'uid': uid, 'sender': 'Synthetic Sender', 'address': 'sender@example.test',
                 'subject': self.email + ' fixture', 'date': '2026-10-29T00:00:00Z',
                 'unread': True, 'starred': False} for uid in uids]


def verify():
    from hermes_constants import get_hermes_home
    from ruamel.yaml import YAML
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    home = Path(get_hermes_home())
    backend = home / 'plugins/mail-reader'
    pairs = [(ROOT / 'desktop/plugin.js', home / 'desktop-plugins/mail-reader/plugin.js'),
             (ROOT / 'desktop/plugin.js', backend / 'desktop/plugin.js'),
             (ROOT / 'plugin.yaml', backend / 'plugin.yaml'),
             (ROOT / 'dashboard/manifest.json', backend / 'dashboard/manifest.json'),
             (ROOT / 'dashboard/plugin_api.py', backend / 'dashboard/plugin_api.py')]
    pairs += [(source, backend / 'dashboard/mail_reader' / source.name) for source in sorted((ROOT / 'dashboard/mail_reader').glob('*.py'))]
    hashes = []
    for source, target in pairs:
        expected = hashlib.sha256(source.read_bytes()).hexdigest()
        actual = hashlib.sha256(target.read_bytes()).hexdigest() if target.is_file() else None
        hashes.append({'target': str(target), 'sha256': actual, 'matches': actual == expected})
    assert all(row['matches'] for row in hashes), 'Installed files do not match approved source'
    config = YAML().load((home / 'config.yaml').read_text(encoding='utf-8-sig')) or {}
    enabled = 'mail-reader' in config.get('plugins', {}).get('enabled', []) and 'mail-reader' not in config.get('plugins', {}).get('disabled', [])
    assert enabled, 'Current-profile plugin not enabled'
    version = YAML().load((ROOT / 'plugin.yaml').read_text(encoding='utf-8'))['version']
    install = json.loads((ROOT / f'docs/install-{version}-result.json').read_text(encoding='utf-8'))
    assert install['applied'] and Path(install['home']) == home
    assert install.get('backup') and Path(install['backup']).is_file()
    package_backup = home / 'plugin-backups' / Path(install['backup']).name.replace('config.yaml.mail-reader-', 'mail-reader-').removesuffix('.bak')
    assert (package_backup / 'backend').is_dir() and (package_backup / 'desktop').is_dir()
    spec = importlib.util.spec_from_file_location('installed_mail_014_smoke', backend / 'dashboard/plugin_api.py')
    api = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(api)
    service_type = api.MailService
    # Never instantiate against home: dependency override is applied before requests.
    scratch = Path(os.environ.get('TMPDIR') or str(home / 'cache/scratch'))
    with tempfile.TemporaryDirectory(prefix='mail-installed-014-', dir=scratch) as synthetic_home:
        FixtureIMAP.connections.clear()
        api.MailService = lambda target: service_type(target, client_factory=FixtureIMAP)
        app = FastAPI()
        app.include_router(api.router, prefix='/api/plugins/mail-reader')
        app.dependency_overrides[api.current_home] = lambda: Path(synthetic_home)
        prefix = '/api/plugins/mail-reader'
        with TestClient(app) as client:
            def post(path, payload):
                response = client.post(prefix + path, json=payload)
                assert response.status_code == 200, (path, response.status_code)
                assert 'synthetic-code' not in response.text
                return response.json()
            a = post('/accounts', {'email': 'installed-fixture-a@163.com', 'authorization_code': 'synthetic-code-a'})
            first = a['id']
            added = post('/accounts', {'email': 'installed-fixture-b@126.com', 'authorization_code': 'synthetic-code-b'})
            assert added['id'] == first and len(added['accounts']) == 2 and not FixtureIMAP.connections
            second = next(row['id'] for row in added['accounts'] if row['id'] != first)
            post('/accounts/select', {'account_id': second})
            readback = client.get(prefix + '/account')
            assert readback.status_code == 200 and readback.json()['id'] == second
            cached = client.get(prefix + '/messages', params={'account_id': second})
            assert cached.status_code == 200 and cached.json()['items'] == []
            refreshed = post('/refresh', {'account_id': second})
            assert refreshed['total'] == 1 and refreshed['items'][0]['id'].startswith(second + ':')
            assert FixtureIMAP.connections == ['installed-fixture-b@126.com']
            for payload, code in [({}, 'ACCOUNT_SCOPE_REQUIRED'), ({'account_id': first}, 'STALE_ACCOUNT')]:
                denied = client.post(prefix + '/refresh', json=payload)
                assert denied.status_code == 409 and denied.json()['detail']['code'] == code
            assert len(FixtureIMAP.connections) == 1
    return {'version': version, 'home': str(home), 'enabled': enabled, 'file_count': len(hashes), 'files': hashes,
            'config_backup': install['backup'], 'package_backup': str(package_backup),
            'isolated_installed_api': {'passed': True, 'add_preserves_selection': True, 'select_readback': True,
                                      'cache_then_fixture_refresh': True, 'stale_and_missing_scopes_rejected': True},
            'real_credentials_read': False, 'live_provider_tested': False, 'host_restarted': False,
            'live_backend_status': 'Live host mounting is not probed; installed API is exercised only in a synthetic temporary home.'}


if __name__ == '__main__':
    result = verify()
    target = ROOT / f"docs/install-checks-{result['version']}.json"
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({key: value for key, value in result.items() if key != 'files'}, ensure_ascii=False, indent=2))
