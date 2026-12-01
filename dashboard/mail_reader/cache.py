"""SQLite cache; atomic snapshots, account/INBOX/UIDVALIDITY isolation."""
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import sqlite3

from .errors import MailError
from .imap_client import validate_uid

PAGE_SIZE = 50


def account_tag(account):
    return hashlib.sha256(account.lower().encode()).hexdigest()[:16]


def message_id(account, validity, uid):
    return account_tag(account)+':'+validate_uid(validity)+':'+validate_uid(uid)


def validate_page(view='inbox', page=1):
    if view not in ('inbox','unread','starred') or type(page) is not int or page < 1 or page > 1000000:
        raise MailError('INVALID_PAGE','视图或页码无效。')


class Cache:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._db() as db:
            db.executescript('''
              CREATE TABLE IF NOT EXISTS state(account TEXT PRIMARY KEY, validity TEXT NOT NULL, refreshed TEXT);
              CREATE TABLE IF NOT EXISTS messages(account TEXT NOT NULL, id TEXT NOT NULL, uid INTEGER NOT NULL, data TEXT NOT NULL, body TEXT, PRIMARY KEY(account,id));
              CREATE INDEX IF NOT EXISTS account_uid ON messages(account,uid DESC);
              CREATE TABLE IF NOT EXISTS opened_bodies(account TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(account,id));
            ''')

    @contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=30)
        try:
            with db: yield db
        finally:
            db.close()

    def validity(self, account):
        with self._db() as db:
            row = db.execute('SELECT validity FROM state WHERE account=?',(account,)).fetchone()
            return row[0] if row else None

    def ensure_validity(self, account, validity):
        validity = validate_uid(validity)
        with self._db() as db:
            row = db.execute('SELECT validity FROM state WHERE account=?',(account,)).fetchone()
            if row and row[0] != validity:
                db.execute('DELETE FROM messages WHERE account=?',(account,))
                db.execute('DELETE FROM opened_bodies WHERE account=?',(account,))
                db.execute('UPDATE state SET validity=?,refreshed=NULL WHERE account=?',(validity,account))
            elif not row:
                db.execute('INSERT INTO state(account,validity) VALUES (?,?)',(account,validity))

    def replace(self, account, validity, rows, refreshed):
        validity = validate_uid(validity)
        prepared = []
        seen = set()
        for row in rows:
            uid = int(validate_uid(row['uid']))
            ident = message_id(account, validity, uid)
            if ident in seen:
                raise MailError('MESSAGE_INVALID','服务器返回重复邮件。')
            seen.add(ident)
            item = {k:row[k] for k in ('sender','address','subject','date','unread','starred')}
            item.update(id=ident, uid=uid)
            if 'recipient' in row:
                item['recipient'] = row['recipient']
            prepared.append((account,ident,uid,json.dumps(item,ensure_ascii=False)))
        with self._db() as db:
            current = db.execute('SELECT validity FROM state WHERE account=?',(account,)).fetchone()
            if current and current[0] != validity:
                db.execute('DELETE FROM messages WHERE account=?',(account,))
                db.execute('DELETE FROM opened_bodies WHERE account=?',(account,))
            db.execute('INSERT INTO state(account,validity,refreshed) VALUES(?,?,?) ON CONFLICT(account) DO UPDATE SET validity=excluded.validity,refreshed=excluded.refreshed',(account,validity,refreshed))
            db.execute('CREATE TEMP TABLE retained(id TEXT PRIMARY KEY)')
            db.executemany('INSERT INTO retained VALUES(?)',[(v[1],) for v in prepared])
            db.execute('DELETE FROM messages WHERE account=? AND id NOT IN (SELECT id FROM retained)',(account,))
            db.execute('DELETE FROM opened_bodies WHERE account=? AND id NOT IN (SELECT id FROM retained)',(account,))
            db.executemany('INSERT INTO messages(account,id,uid,data) VALUES(?,?,?,?) ON CONFLICT(account,id) DO UPDATE SET uid=excluded.uid,data=excluded.data',prepared)

    def list(self, account, view='inbox', page=1):
        validate_page(view,page)
        with self._db() as db:
            items = [json.loads(row[0]) for row in db.execute('SELECT data FROM messages WHERE account=? ORDER BY uid DESC',(account,))]
            row = db.execute('SELECT refreshed FROM state WHERE account=?',(account,)).fetchone()
        counts = {'inbox':len(items),'unread':sum(bool(v['unread']) for v in items),'starred':sum(bool(v['starred']) for v in items)}
        filtered = items if view == 'inbox' else [v for v in items if v[view]]
        return {'items':filtered[(page-1)*PAGE_SIZE:page*PAGE_SIZE],'total':len(filtered),'page':page,'page_size':PAGE_SIZE,'counts':counts,'last_refresh':row[0] if row else None}

    def uids(self, account):
        with self._db() as db:
            return [r[0] for r in db.execute('SELECT uid FROM messages WHERE account=? ORDER BY uid DESC',(account,))]

    def body(self, account, ident):
        with self._db() as db:
            row=db.execute('SELECT data FROM opened_bodies WHERE account=? AND id=?',(account,ident)).fetchone()
            return json.loads(row[0]) if row else None

    def put_body(self, account, ident, body):
        with self._db() as db:
            state=db.execute('SELECT validity FROM state WHERE account=?',(account,)).fetchone()
            fields = ident.split(':')
            if not state or len(fields) != 3 or fields[0] != account_tag(account) or fields[1] != state[0]:
                raise MailError('STALE_UID','邮件有效期改变，请手动刷新。')
            db.execute('INSERT INTO opened_bodies(account,id,data) VALUES(?,?,?) ON CONFLICT(account,id) DO UPDATE SET data=excluded.data',(account,ident,json.dumps(body,ensure_ascii=False)))

    def flags(self, account, ident, flags):
        with self._db() as db:
            row=db.execute('SELECT data FROM messages WHERE account=? AND id=?',(account,ident)).fetchone()
            if row:
                item=json.loads(row[0]); item.update(flags)
                db.execute('UPDATE messages SET data=? WHERE account=? AND id=?',(json.dumps(item,ensure_ascii=False),account,ident))

    def update(self, account, validity, rows):
        """Update already-known metadata without adding newly discovered mail."""
        with self._db() as db:
            state=db.execute('SELECT validity FROM state WHERE account=?',(account,)).fetchone()
            if not state or state[0] != validity:
                raise MailError('STALE_UID','邮件有效期改变，请手动刷新。')
            for row in rows:
                uid=int(validate_uid(row['uid'])); ident=message_id(account, validity, uid)
                item=dict(row,id=ident,uid=uid)
                db.execute('UPDATE messages SET data=? WHERE account=? AND id=?',(json.dumps(item,ensure_ascii=False),account,ident))
