import tempfile
import unittest
from pathlib import Path
import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parents[1] / 'dashboard'))
try:
    from mail_reader.cache import Cache, message_id
except ImportError:
    Cache = None


class CacheTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(Cache,'SQLite cache not implemented')
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.p=Path(self.tmp.name)/'mail.sqlite3'; self.c=Cache(self.p)
    def row(self,uid): return {'uid':uid,'sender':'a','address':'a@x','subject':'s','date':'','unread':True,'starred':False}
    def test_atomic_refresh_body_survives_and_missing_removed(self):
        self.c.replace('a','77',[self.row(1),self.row(2)],'now')
        self.c.put_body('a',message_id('a','77',1),{'id':message_id('a','77',1),'text':'persisted'})
        self.c.replace('a','77',[self.row(1)],'later')
        self.assertEqual(Cache(self.p).body('a',message_id('a','77',1))['text'],'persisted')
        self.assertEqual(self.c.list('a')['total'],1)
    def test_account_and_validity_isolation(self):
        self.c.replace('a','77',[self.row(1)],'now')
        self.c.put_body('a',message_id('a','77',1),{'text':'old'})
        self.assertEqual(self.c.list('b')['items'],[])
        self.c.ensure_validity('a','88')
        self.assertIsNone(self.c.body('a',message_id('a','77',1))); self.assertEqual(self.c.list('a')['total'],0)
    def test_refresh_validation_rolls_back(self):
        self.c.replace('a','77',[self.row(1)],'now')
        with self.assertRaises(Exception): self.c.replace('a','77',[{'broken':True}],'bad')
        self.assertEqual(self.c.list('a')['total'],1)
    def test_filter_and_paging(self):
        self.c.replace('a','77',[self.row(x) for x in range(1,102)],'now')
        self.assertEqual(len(self.c.list('a',page=3)['items']),1)
        self.assertEqual(self.c.list('a',view='starred')['total'],0)
        self.assertEqual(self.c.list('a',view='unread')['total'],101)
