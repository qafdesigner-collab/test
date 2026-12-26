import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync } from 'node:fs';
import { MIGRATIONS } from './migrations.js';
import { POSTS, postRow, postMissing } from './ledger.js';

// Collects what one request changed, for the change log (see app.js).
export const changes = new AsyncLocalStorage();
// Salaries and personal data of staff: the change log says that they changed and by whom, never what they were.
export const PRIVATE = ['employees', 'employee_docs', 'pay_rates', 'pay_items', 'payruns', 'paylines', 'wage_pays', 'advances', 'commission_statements', 'requests', 'leave_adjust'];
const HIDDEN = ['pass', 'token_hash', 'token'], UNLOGGED = ['sessions', 'audit', 'journals', 'journal_lines', 'notices'];

// All money columns are integers in 1/1000 of the currency unit, so 3-decimal currencies (KWD) work.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','manager','orders','accountant','designer','production','die','sales','customer')),
  party_id INTEGER REFERENCES parties(id), commission REAL NOT NULL DEFAULT 0, target INTEGER NOT NULL DEFAULT 0,
  pass TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS parties(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('customer','supplier')),
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '', emirate TEXT NOT NULL DEFAULT '',
  tax_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  opening INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES parties(id), title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'quote', date TEXT NOT NULL, due TEXT NOT NULL DEFAULT '',
  discount INTEGER NOT NULL DEFAULT 0, vat_rate REAL NOT NULL, notes TEXT NOT NULL DEFAULT '',
  designer_id INTEGER REFERENCES users(id), salesman_id INTEGER REFERENCES users(id),
  h_design REAL, h_printing REAL, h_finishing REAL);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), type TEXT NOT NULL,
  description TEXT NOT NULL, qty INTEGER NOT NULL, spec TEXT NOT NULL,
  material_id INTEGER REFERENCES materials(id), material_qty REAL NOT NULL DEFAULT 0,
  cost INTEGER NOT NULL, price INTEGER NOT NULL, manual_price INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS status_log(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), status TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS invoices(
  id INTEGER PRIMARY KEY, no INTEGER NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES orders(id),
  customer_id INTEGER NOT NULL REFERENCES parties(id), date TEXT NOT NULL,
  net INTEGER NOT NULL, vat INTEGER NOT NULL, total INTEGER NOT NULL, snapshot TEXT NOT NULL,
  uuid TEXT NOT NULL, sent TEXT,
  salesman_id INTEGER REFERENCES users(id), commission INTEGER NOT NULL DEFAULT 0,
  void_date TEXT, void_reason TEXT, void_code TEXT, void_uuid TEXT, void_sent TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_invoice ON invoices(order_id) WHERE void_date IS NULL;
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), order_id INTEGER REFERENCES orders(id),
  direction TEXT NOT NULL CHECK(direction IN ('in','out')), amount INTEGER NOT NULL CHECK(amount>0),
  method TEXT NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  user_id INTEGER NOT NULL REFERENCES users(id), voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS expenses(
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
  method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id),
  voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS materials(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL, min_qty REAL NOT NULL DEFAULT 0);
-- Stock on hand and its value are always the sum of the moves; nothing is stored twice.
-- payable is what the move adds to the supplier's account.
CREATE TABLE IF NOT EXISTS moves(
  id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id),
  kind TEXT NOT NULL CHECK(kind IN ('opening','purchase','use','adjust')),
  qty REAL NOT NULL, value INTEGER NOT NULL, payable INTEGER NOT NULL DEFAULT 0,
  supplier_id INTEGER REFERENCES parties(id), order_id INTEGER REFERENCES orders(id),
  item_id INTEGER, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  user_id INTEGER NOT NULL REFERENCES users(id), reversal_of INTEGER UNIQUE REFERENCES moves(id));
CREATE TABLE IF NOT EXISTS stock_orders(
  id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), supplier_id INTEGER NOT NULL REFERENCES parties(id),
  order_id INTEGER REFERENCES orders(id), qty REAL NOT NULL, date TEXT NOT NULL, expected TEXT, note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','received','cancelled')),
  move_id INTEGER REFERENCES moves(id), user_id INTEGER NOT NULL REFERENCES users(id));
CREATE TABLE IF NOT EXISTS dies(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, l REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS designs(
  id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), title TEXT NOT NULL, kind TEXT NOT NULL,
  l REAL, w REAL, h REAL, die_id INTEGER REFERENCES dies(id), notes TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_designs(
  order_id INTEGER NOT NULL REFERENCES orders(id), design_id INTEGER NOT NULL REFERENCES designs(id), PRIMARY KEY(order_id, design_id));
-- The bytes are in the files directory under the random name in "disk"; "<disk>-t" is the preview.
CREATE TABLE IF NOT EXISTS files(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('logo','mockup','dieline')), disk TEXT NOT NULL,
  party_id INTEGER REFERENCES parties(id), design_id INTEGER REFERENCES designs(id), die_id INTEGER REFERENCES dies(id),
  name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, has_thumb INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_files ON files(design_id);
CREATE INDEX IF NOT EXISTS i_designs ON designs(party_id);
CREATE INDEX IF NOT EXISTS i_items ON items(order_id);
CREATE INDEX IF NOT EXISTS i_orders ON orders(status);
CREATE INDEX IF NOT EXISTS i_pay ON payments(party_id);
CREATE INDEX IF NOT EXISTS i_moves ON moves(material_id);
`;

export function openDb(path) {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  // Version 1 (before staff roles, designs and dies) was never put into use, so there is no upgrade path from it.
  let version = raw.prepare('PRAGMA user_version').get().user_version;
  if (!version && raw.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get()) throw new Error(`${path} was made by an older version. Start with a new DB_PATH.`);
  if (!version) { raw.exec(SCHEMA + 'PRAGMA user_version=2;'); version = 2; }
  else if (version > MIGRATIONS.length + 2) throw new Error(`${path} was made by a newer version of this system.`);
  else if (version < MIGRATIONS.length + 2) {
    const copy = `${path}.v${version}.bak`;
    if (path !== ':memory:' && !existsSync(copy)) raw.prepare('VACUUM INTO ?').run(copy);
  }
  for (; version < MIGRATIONS.length + 2; version++) {
    raw.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;'); // off so that a table can be rebuilt; checked before committing
    try {
      raw.exec(MIGRATIONS[version - 2]);
      if (raw.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Upgrade left broken links');
      raw.exec(`PRAGMA user_version=${version + 1}; COMMIT;`);
    } catch (e) { raw.exec('ROLLBACK'); throw e; }
    raw.exec('PRAGMA foreign_keys=ON;');
  }
  const cache = new Map();
  const prep = sql => {
    if (!cache.has(sql)) cache.set(sql, raw.prepare(sql));
    return cache.get(sql);
  };
  const insert = (table, row) => {
    row = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined));
    const k = Object.keys(row);
    const id = Number(prep(`INSERT INTO ${table}(${k}) VALUES(${k.map(() => '?')})`).run(...Object.values(row)).lastInsertRowid);
    if (!UNLOGGED.includes(table)) changes.getStore()?.push({ table, id, new: true });
    return id;
  };
  const update = (table, id, row) => {
    const k = Object.keys(row);
    const log = changes.getStore(), old = log && prep(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (old) {
      const diff = Object.fromEntries(k.filter(c => old[c] !== row[c]).map(c => [c, HIDDEN.includes(c) || PRIVATE.includes(table) ? ['', '***'] : [old[c], row[c]]]));
      if (Object.keys(diff).length) log.push({ table, id: old.id, diff });
    }
    prep(`UPDATE ${table} SET ${k.map(c => `${c}=?`)} WHERE id=?`).run(...Object.values(row), id);
  };
  const db = {
    all: (sql, ...p) => prep(sql).all(...p),
    get: (sql, ...p) => prep(sql).get(...p),
    run: (sql, ...p) => prep(sql).run(...p),
    // Records that change money write their entry in the books in the same step (ledger.js), so neither can exist without the other.
    insert: (table, row) => POSTS[table] ? db.tx(() => { const id = insert(table, row); postRow(db, table, id); return id; }) : insert(table, row),
    update: (table, id, row) => POSTS[table] ? db.tx(() => { update(table, id, row); postRow(db, table, id); }) : update(table, id, row),
    remove(table, id) {
      const old = prep(`SELECT * FROM ${table} WHERE id=?`).get(id);
      if (old) changes.getStore()?.push({ table, id: old.id, gone: true, diff: Object.fromEntries(Object.entries(old).filter(([k, v]) => k !== 'id' && v != null && v !== '').map(([k, v]) => [k, [HIDDEN.includes(k) || PRIVATE.includes(table) || old.doc_id ? '***' : v, null]])) });
      prep(`DELETE FROM ${table} WHERE id=?`).run(id);
    },
    // Inside another transaction only this part is undone when it fails, and its lines leave the change log too.
    tx(fn) {
      if (raw.isTransaction) {
        const log = changes.getStore(), size = log?.length;
        raw.exec('SAVEPOINT part');
        try { const r = fn(); raw.exec('RELEASE part'); return r; } catch (e) { raw.exec('ROLLBACK TO part; RELEASE part'); if (log) log.length = size; throw e; }
      }
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
    settings: () => Object.fromEntries(db.all('SELECT key,value FROM settings').map(r => [r.key, r.value])),
    set(key, value) {
      const log = changes.getStore(), old = log && db.get('SELECT value FROM settings WHERE key=?', key)?.value;
      if (log && old !== String(value)) log.push({ table: 'settings', id: key, diff: { value: [old ?? null, String(value)] } });
      prep('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
    },
  };
  postMissing(db); // records from before upgrade 8; afterwards there is nothing to find
  return db;
}
