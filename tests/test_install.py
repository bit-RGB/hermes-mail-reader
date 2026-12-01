import importlib.util
from pathlib import Path
import tempfile
import unittest
import json
from ruamel.yaml import YAML

ROOT=Path(__file__).resolve().parents[1]

class InstallTests(unittest.TestCase):
    def setUp(self):
        path=ROOT/'scripts/install.py'
        self.assertTrue(path.exists(),'installer missing')
        spec=importlib.util.spec_from_file_location('mail_installer',path)
        self.module=importlib.util.module_from_spec(spec); spec.loader.exec_module(self.module)
        self.temp=tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.home=Path(self.temp.name)/'profile'
        self.home.mkdir()
        self.config=self.home/'config.yaml'
        self.original='# keep comment\nmodel:\n  default: unchanged\nplugins:\n  enabled: [hindsight]\n  disabled: [other, mail-reader]\n'
        self.config.write_text(self.original,encoding='utf-8')
        self.source=Path(self.temp.name)/'source'
        (self.source/'desktop').mkdir(parents=True)
        (self.source/'desktop/plugin.js').write_text('export default {};',encoding='utf-8')
        (self.source/'dashboard/mail_reader').mkdir(parents=True)
        (self.source/'dashboard/manifest.json').write_text('{"name":"mail-reader","api":"plugin_api.py"}',encoding='utf-8')
        (self.source/'dashboard/plugin_api.py').write_text('# synthetic installer fixture',encoding='utf-8')
        (self.source/'dashboard/mail_reader/__init__.py').write_text('# core fixture',encoding='utf-8')
        (self.source/'plugin.yaml').write_text('name: mail-reader',encoding='utf-8')
        (self.source/'__init__.py').write_text('# backend package fixture',encoding='utf-8')
    def test_dry_run_no_writes(self):
        result=self.module.install(self.home,source=self.source,apply=False)
        self.assertFalse(result['applied'])
        self.assertEqual(self.config.read_text(encoding='utf-8'),self.original)
        self.assertFalse((self.home/'plugins').exists())
    def test_install_readback_preserve_config_and_profile(self):
        self.module.install(self.home,source=self.source,apply=True)
        config=YAML().load(self.config)
        self.assertEqual(config['model']['default'],'unchanged')
        self.assertEqual(config['plugins']['enabled'],['hindsight','mail-reader'])
        self.assertEqual(config['plugins']['disabled'],['other'])
        self.assertIn('# keep comment',self.config.read_text(encoding='utf-8'))
        self.assertTrue((self.home/'plugins/mail-reader/dashboard/mail_reader/__init__.py').exists())
        self.assertTrue((self.home/'desktop-plugins/mail-reader/plugin.js').exists())
        self.assertTrue(list(self.home.glob('config.yaml.mail-reader-*.bak')))
        self.assertFalse((self.home.parent/'plugins').exists())
    def test_reinstall_does_not_duplicate_or_touch_mail_cache(self):
        (self.home/'mail-reader').mkdir(); (self.home/'mail-reader/private.db').write_bytes(b'private-fixture')
        self.module.install(self.home,source=self.source,apply=True)
        self.module.install(self.home,source=self.source,apply=True)
        self.assertEqual(YAML().load(self.config)['plugins']['enabled'].count('mail-reader'),1)
        self.assertEqual((self.home/'mail-reader/private.db').read_bytes(),b'private-fixture')
    def test_invalid_config_fails_before_copy(self):
        self.config.write_text('plugins: no-list-here',encoding='utf-8')
        with self.assertRaises(ValueError):self.module.install(self.home,source=self.source,apply=True)
        self.assertFalse((self.home/'plugins').exists())
    def test_missing_source_fails_without_writes(self):
        (self.source/'desktop/plugin.js').unlink()
        with self.assertRaises(FileNotFoundError):self.module.install(self.home,source=self.source,apply=True)
        self.assertEqual(self.config.read_text(encoding='utf-8'),self.original)
        self.assertFalse((self.home/'plugins').exists())

if __name__=='__main__':unittest.main()
