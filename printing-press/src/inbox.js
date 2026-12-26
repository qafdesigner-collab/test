import { t } from '../public/i18n.js';
import { UserError, html, str, can } from './util.js';
import { field, area, table, n } from './layout.js';
import { keyField, readKey } from './invoices.js';
import { mayCustomer } from './crm.js';

/* The conversation between a customer and the press. Customers see "the press", never the name of the person who wrote. */
export const markRead = (db, party, from, now) => db.run('UPDATE messages SET seen_at=? WHERE party_id=? AND from_customer=? AND seen_at IS NULL', now, party, from);
export function say(db, req, party, from) {
  const key = readKey(req.body), text = str(req.body.text, t('Message'), { max: 3000 });
  if (key && db.get('SELECT 1 FROM messages WHERE key=?', key)) return;
  db.insert('messages', { party_id: party, from_customer: from, text, user_id: req.user.id, at: req.now, key });
}
export function talk(db, req, party, action) {
  const rows = db.all('SELECT m.*, u.name who FROM messages m JOIN users u ON u.id=m.user_id WHERE m.party_id=? ORDER BY m.id DESC LIMIT 100', party).reverse(), out = req.user.role === 'customer';
  return html`<section class="card talk">${rows.map(m => html`<article class="${Boolean(m.from_customer) === out ? 'mine' : ''}"><p class="pre">${m.text}</p><small>${m.from_customer || !out ? m.who : t('The press')} · ${n(m.at)}</small></article>`)}${!rows.length && html`<p class="empty">${t('No messages yet')}</p>`}
    <form method="post" action="${action}">${keyField()}${field(t('Your message'), area('text'))}<button class="btn">${t('Send')}</button></form></section>`;
}
export const seesInbox = u => can(u, 'customers') || can(u, 'crm');

export function inboxRoutes(app, db) {
  const gate = (req, res, next) => next(seesInbox(req.user) ? undefined : new UserError(t('You do not have permission for this page'), 403));
  const find = req => { if (!mayCustomer(db, req.user, req.params.id)) throw new UserError(t('Record not found'), 404); return db.get('SELECT id, name FROM parties WHERE id=?', Number(req.params.id)); };
  app.get('/inbox', gate, (req, res) => {
    const own = can(req.user, 'customers') ? '' : ` AND p.salesman_id=${Number(req.user.id)}`, rows = db.all(`SELECT p.id, p.name, m.text, m.at, m.from_customer, (SELECT COUNT(*) FROM messages x WHERE x.party_id=p.id AND x.from_customer=1 AND x.seen_at IS NULL) fresh FROM parties p JOIN messages m ON m.id=(SELECT MAX(id) FROM messages WHERE party_id=p.id) WHERE 1=1 ${own} ORDER BY fresh>0 DESC, m.id DESC LIMIT 200`);
    res.page(t('Messages'), html`<h1>${t('Messages')}</h1><p class="sub">${t('What customers write in their login, and your answers.')}</p>${table([t('Customer'), t('Last message'), t('Date')], rows.map(r => html`<tr><td><a href="/inbox/${r.id}">${r.fresh > 0 ? html`<b>${r.name}</b> <span class="count">${n(r.fresh)}</span>` : r.name}</a></td><td>${!r.from_customer && html`<small>${t('You')}:</small> `}${r.text.slice(0, 120)}</td><td>${n(r.at)}</td></tr>`), t('No messages yet'))}`);
  });
  app.get('/inbox/:id', gate, (req, res) => { const p = find(req); markRead(db, p.id, 1, req.now); res.page(p.name, html`<h1>${can(req.user, 'customers') ? html`<a href="/customers/${p.id}">${p.name}</a>` : p.name}</h1>${talk(db, req, p.id, `/inbox/${p.id}`)}`); });
  app.post('/inbox/:id', gate, (req, res) => { const p = find(req); db.tx(() => { say(db, req, p.id, 0); markRead(db, p.id, 1, req.now); }); res.redirect(`/inbox/${p.id}`); });
}
