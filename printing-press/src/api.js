import { t } from '../public/i18n.js';
import { UserError, html, str, STATUS } from './util.js';
import { need, sha } from './auth.js';
import { field, input, select, table, post, n } from './layout.js';
import { stockOf } from './stock.js';
import { settle } from './settle.js';
import { newToken } from './app.js';

/* Read-only data for other programs (accounting, a website, a spreadsheet), with a key per program. A key opens only the areas it was made for, and one branch if it is set.
   Only a fingerprint of the key is stored. Costs, dies, files and staff data are never given out. */
export const AREAS = { jobs: 'Jobs', customers: 'Customers', invoices: 'Invoices', stock: 'Stock' };
const PER_MINUTE = 120;

export function apiRoutes(app, db) {
  const hits = new Map(), wrong = new Map();
  const count = (map, key, max) => { const now = Date.now(), x = map.get(key); if (!x || x.until < now) { if (map.size > 5000) map.clear(); map.set(key, { c: 1, until: now + 60e3 }); return true; } return ++x.c <= max; };
  const money = v => v / 1000, branch = (k, col) => k.branch_id ? ` AND ${col}=${Number(k.branch_id)}` : '';
  const LISTS = {
    jobs: (k, after, max) => db.all(`SELECT o.id, o.title, o.status, o.date, o.due, o.customer_id, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.id>? AND o.status<>'quote' ${branch(k, 'o.branch_id')} ORDER BY o.id LIMIT ?`, after, max).map(o => ({ ...o, status_name: STATUS[o.status], due: o.due || null, pieces: db.get('SELECT COALESCE(SUM(qty),0) v FROM items WHERE order_id=?', o.id).v })),
    customers: (k, after, max) => db.all("SELECT id, name, phone, email, address, city, tax_no FROM parties p WHERE kind='customer' AND id>? ORDER BY id LIMIT ?", after, max),
    invoices(k, after, max) { const seen = new Map(), of = c => { if (!seen.has(c)) seen.set(c, new Map(settle(db, c).invoices.map(v => [v.id, v]))); return seen.get(c); }; return db.all(`SELECT v.* FROM invoices v JOIN orders o ON o.id=v.order_id WHERE v.id>? ${branch(k, 'o.branch_id')} ORDER BY v.id LIMIT ?`, after, max).map(v => { const x = of(v.customer_id).get(v.id); return { id: v.id, number: v.no, date: v.date, due: x?.due ?? v.date, customer_id: v.customer_id, net: money(v.net), vat: money(v.vat), total: money(v.total), open: v.void_date ? 0 : money(x?.open ?? 0), cancelled: Boolean(v.void_date) }; }); },
    stock: (k, after, max) => stockOf(db).filter(m => m.id > after && m.active).sort((a, b) => a.id - b.id).slice(0, max).map(m => ({ id: m.id, name: m.name, unit: m.unit, on_hand: m.qty, free: m.free, minimum: m.min_qty })),
  };
  app.use('/api', (req, res) => {
    const say = (status, error) => res.status(status).json({ error });
    if (req.method !== 'GET') return say(405, 'This connection only reads');
    const token = /^Bearer ([\w-]{43})$/.exec(req.get('authorization') ?? '')?.[1], k = token && db.get('SELECT * FROM api_keys WHERE token_hash=? AND active=1', sha(token));
    if (!k) return count(wrong, req.ip, 20) ? say(401, 'Key missing or not valid') : say(429, 'Too many attempts');
    if (!count(hits, k.id, PER_MINUTE)) return res.set('Retry-After', '60') && say(429, `At most ${PER_MINUTE} requests a minute`);
    const area = /^\/v1\/(\w+)\/?$/.exec(req.path)?.[1];
    if (!Object.hasOwn(LISTS, area ?? '')) return say(404, 'Not found');
    if (!k.areas.split(' ').includes(area)) return say(403, 'This key may not read that');
    if (k.used_at !== req.now) db.run('UPDATE api_keys SET used_at=? WHERE id=?', req.now, k.id);
    const whole = (v, d) => /^\d{1,9}$/.test(v ?? '') ? Number(v) : d, max = Math.min(200, Math.max(1, whole(req.query.limit, 100))), data = LISTS[area](k, whole(req.query.after, 0), max);
    res.json({ data, next: data.length === max ? data.at(-1).id : null });
  });
}
export function keyRoutes(app, db) {
  const admin = need('settings');
  const page = (req, res, made) => {
    const keys = db.all('SELECT k.*, u.name who, b.name branch FROM api_keys k JOIN users u ON u.id=k.user_id LEFT JOIN branches b ON b.id=k.branch_id ORDER BY k.active DESC, k.id DESC'), branches = db.all('SELECT id, name FROM branches WHERE active=1 ORDER BY id'), base = `${req.protocol}://${req.get('host')}`;
    res.page(t('Connections'), html`<h1>${t('Connections with other programs')}</h1><p class="sub">${t('Another program can read lists from here with a key. It can never change anything, and it never gets costs, dies, files or data of staff.')}</p>
      ${made && html`<section class="card warn"><h2>${t('Your new key')}</h2><p>${t('Copy it now. It is shown only this once.')}</p>${field(t('Key'), input('new_key', made, { readonly: true, 'data-copy': '', dir: 'ltr' }))}</section>`}
      <form method="post" action="/api-keys" class="card"><h2>${t('New key')}</h2><div class="grid">${field(t('For which program?'), input('name', '', { required: true, placeholder: t('Example: accounting program') }))}${branches.length > 1 && field(t('Branch'), select('branch_id', [['', t('All branches')], ...branches.map(b => [b.id, t(b.name)])]), t('for jobs and invoices'))}</div><fieldset class="days"><legend>${t('What may it read?')}</legend>${Object.entries(AREAS).map(([k, l]) => html`<label><input type="checkbox" name="a_${k}" value="1"> ${t(l)}</label>`)}</fieldset><button class="btn">${t('Make a key')}</button></form>
      ${table([t('Name'), t('Reads'), t('Branch'), t('Made by'), t('Last used'), ''], keys.map(k => html`<tr class="${k.active ? '' : 'void'}"><td>${k.name}</td><td>${k.areas.split(' ').map(a => t(AREAS[a])).join(', ')}</td><td>${k.branch ? t(k.branch) : t('All branches')}</td><td>${k.who} ${n(k.at)}</td><td>${n(k.used_at ?? '–')}</td><td>${k.active ? post(`/api-keys/${k.id}/stop`, t('Switch off'), { cls: 'link danger', confirm: t('The other program stops working at once. Switch this key off?') }) : t('Switched off')}</td></tr>`), t('No keys yet'))}
      <details class="card"><summary>${t('For the person who connects the program')}</summary><pre dir="ltr">GET ${base}/api/v1/jobs
Authorization: Bearer KEY

/api/v1/jobs · /api/v1/customers · /api/v1/invoices · /api/v1/stock
?after=ID&limit=100   (limit up to 200; "next" in the answer is the value for "after")
${PER_MINUTE} requests a minute</pre></details>`);
  };
  app.get('/api-keys', admin, (req, res) => page(req, res));
  // The key is shown on the answer itself instead of after a redirect, because it must not be stored anywhere to be shown later.
  app.post('/api-keys', admin, (req, res) => {
    const areas = Object.keys(AREAS).filter(a => req.body[`a_${a}`]), token = newToken(), b = req.body.branch_id ? db.get('SELECT id FROM branches WHERE id=?', Number(req.body.branch_id)) : null; if (!areas.length) throw new UserError(t('Choose “{0}”', t('What may it read?')));
    const row = { name: str(req.body.name, t('For which program?'), { max: 80 }), areas: areas.join(' '), branch_id: b?.id ?? null };
    db.tx(() => { const id = db.insert('api_keys', { ...row, token_hash: sha(token), user_id: req.user.id, at: req.now }); db.insert('audit', { at: req.now, user_id: req.user.id, path: req.path, body: JSON.stringify(row), changes: JSON.stringify([{ table: 'api_keys', id, new: true }]) }); });
    page(req, res, token);
  });
  app.post('/api-keys/:id/stop', admin, (req, res) => { const k = db.get('SELECT id FROM api_keys WHERE id=?', Number(req.params.id)); if (!k) throw new UserError(t('Record not found'), 404); db.update('api_keys', k.id, { active: 0 }); res.redirect('/api-keys'); });
}
