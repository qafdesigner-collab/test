import { t } from '../public/i18n.js';
import { UserError, html, str, can, capsOf, inJobScope, oneOf } from './util.js';
import { field, input, select, post, n, orderNo } from './layout.js';
import { LANGS } from '../public/i18n.js';
import { inLang } from './lang.js';
import { stockOf } from './stock.js';
import { owingCustomers } from './parties.js';
import { settle } from './settle.js';
import { jobCost } from './profit.js';
import { ruleOf, waitingFor, askText } from './approvals.js';
import { expiring, DOC_KINDS } from './staff.js';
import { openRequests, REQ_STATUS } from './attendance.js';
import { dueList, leadScope } from './crm.js';
import { openClaims } from './delivery.js';
import { seesOutwork } from './outwork.js';
import { plusDays } from './schedule.js';
import { quoteNo } from './jobs.js';
import { seesInbox } from './inbox.js';

/* Alerts for the staff. Most of them follow from how things are now (a job is late, a material is short): each scan compares that with what was reported before,
   adds what is new and closes what is over. So nothing is reported twice, and an alert goes away by itself once somebody has dealt with it.
   Things that happened once (a customer answered) are reported for two days back at most, so a pause of the program loses nothing and floods nobody. */
export const NOTICES = {
  approval: 'Waiting for your approval', answered: 'Answers to what you asked for', late: 'Late jobs', artwork: 'Artwork is missing or not approved', customer: 'Customers: answers, requests, messages, complaints', stock: 'Materials running low', margin: 'Jobs that earn too little', machine: 'Machines: breakdown and maintenance',
  outside: 'Outside work not back in time', overdue: 'Overdue payments', expiry: 'Documents that run out', request: 'Requests of staff', task: 'Follow-ups', failed: 'Messages that could not be sent',
};
export const NOTE = {
  approval: 'Please decide: {0}', yes: 'Approved: {0}', no: 'Refused: {0}', wish: 'Your request from {0}: {1}', late: '{0} “{1}” is late. It was due on {2}', noart: '{0} “{1}” is due on {2} and has no artwork yet', artwait: '{0} “{1}” is due on {2} and the artwork is not approved yet',
  quoteyes: '{0} agreed to quotation {1}', quoteno: '{0} said no to quotation {1}', artyes: '{0} approved the artwork of “{1}”', artno: '{0} wants changes to the artwork of “{1}”', lead: 'New request from {0}: {1}', message: 'New message from {0}', complaint: 'Complaint about “{0}”: {1}',
  stock: '{0} is running low. Free: {1} {2}', margin: '{0} “{1}”: only {2}% of the price is left after the cost', loss: '{0} “{1}” costs more than its price', broken: '{0} is broken down: {1}', service: '{0} has maintenance from {1}: {2}',
  outside: '{0} is not back from {1}. It was promised for {2}', overdue: '{0} owes {1}, late since {2}', expiry: '{0} of {1} runs out on {2}', gone: '{0} of {1} ran out on {2}', request: '{0} asks for: {1}', task: '{0}: {1}', failed: 'A message to {0} could not be sent',
};
const WISH = { leave: 'Leave', overtime: 'Overtime', fix: 'Correct a time' };
export const WISH_WORDS = Object.values(WISH);
// Words that are themselves translated are kept as {t: key}, so each reader gets them in their own language.
const w = key => ({ t: key });
export const noticeText = info => t(NOTE[info[0]], ...info.slice(1).map(x => x?.ask ? askText(x.ask) : x?.t ? t(x.t) : x));
const DAYS_AHEAD = 3;
export const seesKind = {
  approval: () => true, answered: () => true, late: u => can(u, 'orders') || can(u, 'plan') || can(u, 'mockups'), artwork: u => can(u, 'orders') || can(u, 'mockups') || can(u, 'prepress'), customer: u => can(u, 'orders') || can(u, 'crm') || can(u, 'customers') || can(u, 'mockups') || can(u, 'quality'),
  stock: u => can(u, 'purchase') || can(u, 'store'), margin: u => can(u, 'reports') && can(u, 'prices'), machine: u => can(u, 'plan'), outside: seesOutwork, overdue: u => can(u, 'billing'), expiry: u => can(u, 'staff') || Boolean(u.employee_id), request: u => can(u, 'attendance'), task: u => can(u, 'crm'), failed: u => can(u, 'billing') || can(u, 'customers'),
};

/* Everything that is true now, as a function that gives the list for one person. The shared part is read once. */
function facts(db, s, today) {
  const soon = plusDays(today, DAYS_AHEAD), since = plusDays(today, -2), fmt = v => `${(v / 1000).toLocaleString('en-US', { minimumFractionDigits: s.dec, maximumFractionDigits: s.dec })} ${s.currency}`;
  const jobs = db.all("SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.status IN ('design','printing','finishing','ready')"), late = jobs.filter(o => o.due && o.due < today);
  const art = jobs.filter(o => o.status === 'design' && o.due && o.due <= soon).map(o => ({ o, a: db.get('SELECT answer FROM artworks WHERE order_id=? ORDER BY no DESC LIMIT 1', o.id) })).filter(x => x.a?.answer !== 'yes');
  const floor = ruleOf(s, 'margin').limit ?? 0, poor = jobs.filter(o => o.status !== 'design').map(o => ({ o, c: jobCost(db, s, o) })).filter(({ c }) => c.revenue > 0 && (c.margin < floor || c.profit < 0));
  const low = stockOf(db).filter(m => m.active && m.min_qty > 0 && m.free <= m.min_qty), stops = db.all('SELECT x.*, m.name, m.branch_id FROM machine_stops x JOIN machines m ON m.id=x.machine_id WHERE x.done_at IS NULL AND m.active=1 AND x.starts<=?', soon);
  const outside = db.all("SELECT w.id, w.what, w.due, p.name supplier, o.salesman_id, o.designer_id, o.branch_id FROM outwork w JOIN parties p ON p.id=w.supplier_id JOIN orders o ON o.id=w.order_id WHERE w.status='open' AND w.due<>'' AND w.due<?", today);
  const debts = owingCustomers(db).map(id => { const old = settle(db, id).invoices.filter(v => v.open > 0 && v.due < today).sort((a, b) => a.due < b.due ? -1 : 1); return old.length && { id, name: db.get('SELECT name v FROM parties WHERE id=?', id).v, open: old.reduce((a, v) => a + v.open, 0), first: old[0] }; }).filter(Boolean);
  const quotes = db.all("SELECT q.*, p.name customer, o.salesman_id, o.designer_id, o.branch_id FROM quotations q JOIN orders o ON o.id=(SELECT MIN(id) FROM orders WHERE so_id=q.so_id) JOIN parties p ON p.id=o.customer_id WHERE (q.accepted_at>=? AND q.accepted_how IN ('link','portal')) OR (q.refused_at>=? AND q.refused_how IN ('link','portal'))", since, since);
  const answers = db.all("SELECT a.id, a.answer, a.user_id, o.id job, o.title, p.name customer, o.salesman_id, o.designer_id, o.branch_id FROM artworks a JOIN orders o ON o.id=a.order_id JOIN parties p ON p.id=o.customer_id WHERE a.answer_at>=? AND a.answer_how IN ('link','portal')", since);
  const talk = db.all('SELECT m.party_id, MAX(m.id) id, p.name, p.salesman_id FROM messages m JOIN parties p ON p.id=m.party_id WHERE m.from_customer=1 AND m.seen_at IS NULL GROUP BY m.party_id'), failed = db.all("SELECT x.id, x.by_id, x.user_id, COALESCE(p.name, u.name, x.addr) name FROM outbox x LEFT JOIN parties p ON p.id=x.party_id LEFT JOIN users u ON u.id=x.user_id WHERE x.status IN ('failed','unsure') AND x.at>=?", plusDays(today, -14));
  return u => {
    const out = [], req = { user: u, s, today }, add = (kind, key, info, link, state = 1) => out.push({ kind, key: `${kind}:${key}`, info, link, state }), wants = k => seesKind[k](u) && !u.mutes.split(' ').includes(k), no = o => orderNo(o.id);
    if (wants('approval')) for (const a of waitingFor(db, u)) add('approval', a.id, ['approval', { ask: JSON.parse(a.info) }], '/approvals');
    if (wants('answered')) {
      for (const a of db.all("SELECT a.*, (SELECT MAX(at) FROM approval_steps WHERE approval_id=a.id) done FROM approvals a WHERE a.user_id=? AND a.status IN ('approved','refused')", u.id)) if (a.done >= since && !db.get('SELECT 1 FROM approval_steps WHERE approval_id=? AND user_id=? AND no=(SELECT MAX(no) FROM approval_steps WHERE approval_id=?)', a.id, u.id, a.id)) add('answered', a.id, [a.status === 'approved' ? 'yes' : 'no', { ask: JSON.parse(a.info) }], a.order_id ? `/orders/${a.order_id}` : a.quotation_id ? `/quotations/${a.quotation_id}` : '/approvals', 0);
      if (u.employee_id) for (const r of db.all("SELECT * FROM requests WHERE employee_id=? AND decided_at>=? AND status<>'open'", u.employee_id, since)) add('answered', `r${r.id}`, ['wish', r.starts, w(REQ_STATUS[r.status])], '/me', 0);
    }
    const mine = o => inJobScope(u, o);
    if (wants('late')) for (const o of late) if (mine(o) && (can(u, 'orders') || can(u, 'plan') || o.status === 'design')) add('late', `${o.id}:${o.due}`, ['late', no(o), o.title, o.due], `/orders/${o.id}`);
    if (wants('artwork')) for (const { o, a } of art) if (mine(o)) add('artwork', `${o.id}:${a ? 1 : 0}`, [a ? 'artwait' : 'noart', no(o), o.title, o.due], `/orders/${o.id}#tab-design`);
    if (wants('margin')) for (const { o, c } of poor) if (mine(o)) add('margin', o.id, c.profit < 0 ? ['loss', no(o), o.title] : ['margin', no(o), o.title, c.margin], `/orders/${o.id}/profit`);
    if (wants('stock')) for (const m of low) add('stock', m.id, ['stock', m.name, m.free.toLocaleString('en-US'), m.unit], `/stock/${m.id}`);
    if (wants('machine')) for (const x of stops) if (!u.branch_id || !x.branch_id || x.branch_id === u.branch_id) add('machine', x.id, x.kind === 'broken' ? ['broken', x.name, x.reason] : ['service', x.name, x.starts, x.reason], '/repairs');
    if (wants('outside')) for (const x of outside) if (mine(x)) add('outside', `${x.id}:${x.due}`, ['outside', x.what, x.supplier, x.due], `/outwork/${x.id}`);
    if (wants('overdue')) for (const d of debts) add('overdue', `${d.id}:${d.first.id}`, ['overdue', d.name, fmt(d.open), d.first.due], `/customers/${d.id}#tab-money`);
    if (wants('expiry')) {
      const seen = new Set(), tell = (x, link) => { if (seen.has(x.id)) return; seen.add(x.id); add('expiry', `${x.id}:${x.left < 0 ? 'x' : x.step}`, [x.left < 0 ? 'gone' : 'expiry', w(DOC_KINDS[x.kind]), x.name, x.expires], link); };
      if (can(u, 'staff')) for (const x of expiring(db, s, u, today)) tell(x, `/staff/${x.employee_id}`);
      if (u.employee_id) for (const x of expiring(db, s, u, today, u.employee_id)) tell(x, '/me');
    }
    if (wants('request')) for (const r of openRequests(db, u)) add('request', r.id, ['request', r.name, w(WISH[r.kind])], '/requests');
    if (wants('task')) for (const a of dueList(db, req, 'mine', today)) add('task', `${a.id}:${a.due}`, ['task', a.lead ?? a.customer, a.note], '/follow-ups');
    if (wants('customer')) {
      if (can(u, 'prices') || u.role === 'sales') for (const q of quotes) if (mine(q)) add('customer', `q${q.id}`, [q.accepted_at ? 'quoteyes' : 'quoteno', q.customer, quoteNo(q)], `/quotations/${q.id}`, 0);
      for (const a of answers) if (mine(a) && (can(u, 'orders') || can(u, 'mockups') || u.role === 'sales')) add('customer', `a${a.id}`, [a.answer === 'yes' ? 'artyes' : 'artno', a.customer, a.title], `/orders/${a.job}#tab-design`, 0);
      if (can(u, 'crm')) for (const l of db.all(`SELECT l.id, l.name, l.title FROM leads l WHERE source='Customer login' AND stage='new' ${leadScope(u)}`)) add('customer', `l${l.id}`, ['lead', l.name, l.title], `/leads/${l.id}`);
      if (seesInbox(u)) for (const m of talk) if (can(u, 'customers') || m.salesman_id === u.id) add('customer', `m${m.party_id}:${m.id}`, ['message', m.name], `/inbox/${m.party_id}`);
      if (can(u, 'orders') || can(u, 'quality')) for (const c of openClaims(db, u)) add('customer', `c${c.id}`, ['complaint', c.job, c.reason.slice(0, 120)], `/complaints/${c.id}`);
    }
    if (wants('failed')) for (const x of failed) if (!x.user_id || can(u, 'settings')) add('failed', x.id, ['failed', x.name], '/outbox?status=failed');
    return out;
  };
}

// Returns what is new, per person, so that it can also go out by email.
export function scan(db, { today, now }) {
  const s = { ...db.settings() }; s.dec = Number(s.decimals ?? 2);
  const people = db.all("SELECT u.*, (SELECT id FROM employees e WHERE e.user_id=u.id AND (e.left_on='' OR e.left_on>=?)) employee_id FROM users u WHERE active=1 AND role<>'customer'", today).map(u => ({ ...u, caps: capsOf(db, u.role) })), of = facts(db, s, today), fresh = [];
  for (const u of people) {
    const now_ = of(u), keys = new Set(now_.map(x => x.key)), news = [];
    db.tx(() => {
      const open = new Map(db.all('SELECT id, key, state, info FROM notices WHERE user_id=? AND over=0', u.id).map(x => [x.key, x]));
      for (const x of open.values()) if (x.state && !keys.has(x.key)) db.run('UPDATE notices SET over=1 WHERE id=?', x.id);
      for (const x of now_) {
        const info = JSON.stringify(x.info), old = open.get(x.key);
        if (old) { if (old.info !== info) db.run('UPDATE notices SET info=? WHERE id=?', info, old.id); continue; }
        if (!x.state && db.get('SELECT 1 FROM notices WHERE user_id=? AND key=?', u.id, x.key)) continue;
        news.push({ id: db.insert('notices', { user_id: u.id, kind: x.kind, key: x.key, info, link: x.link, state: x.state, at: now }), ...x });
      }
    });
    if (news.length) fresh.push({ user: u, news });
  }
  db.run('DELETE FROM notices WHERE (over=1 OR (state=0 AND seen_at IS NOT NULL)) AND at<?', plusDays(today, -90));
  return fresh;
}
// One email per person and scan, however much is new.
export function mailNews(db, fresh, { now, url }) {
  for (const { user: u, news } of fresh) {
    const want = u.mails.split(' '), list = news.filter(x => want.includes(x.kind)); if (!u.email || !list.length) continue;
    inLang(u.lang, () => db.insert('outbox', { channel: 'email', kind: 'alert', user_id: u.id, addr: u.email, auto: 1, at: now, subject: list.length === 1 ? noticeText(list[0].info) : t('{0} new alerts', list.length), body: [...list.slice(0, 40).map(x => `• ${noticeText(x.info)}${url ? `\n  ${url}${x.link}` : ''}`), ...list.length > 40 ? [t('… and {0} more', list.length - 40)] : []].join('\n') }));
  }
}

export function noticeRoutes(app, db) {
  const kindsOf = u => Object.entries(NOTICES).filter(([k]) => seesKind[k](u));
  app.get('/notices', (req, res) => {
    const kind = Object.hasOwn(NOTICES, req.query.kind ?? '') ? req.query.kind : '', rows = db.all(`SELECT * FROM notices WHERE user_id=? AND over=0 ${kind ? 'AND kind=?' : ''} AND (seen_at IS NULL OR state=1 OR at>=?) ORDER BY seen_at IS NOT NULL, id DESC LIMIT 300`, req.user.id, ...kind ? [kind] : [], plusDays(req.today, -14)), count = new Map(db.all('SELECT kind, COUNT(*) c FROM notices WHERE user_id=? AND over=0 AND seen_at IS NULL GROUP BY kind', req.user.id).map(x => [x.kind, x.c])), fresh = [...count.values()].reduce((a, v) => a + v, 0);
    res.page(t('Alerts'), html`<div class="head"><h1>${t('Alerts')} ${fresh > 0 && html`<span class="count">${n(fresh)}</span>`}</h1><div class="actions">${fresh > 0 && post('/notices/seen', t('Mark all as read'), { cls: 'btn ghost', fields: kind ? { kind } : {} })}<a class="btn ghost" href="/notices/settings">${t('Choose your alerts')}</a></div></div>
      <nav class="pills" aria-label="${t('Kind')}"><a href="/notices" ${!kind && html`aria-current="true"`}>${t('All')}</a>${kindsOf(req.user).filter(([k]) => count.has(k) || k === kind).map(([k, l]) => html`<a href="?kind=${k}" ${k === kind && html`aria-current="true"`}>${t(l)} ${n(count.get(k) ?? 0)}</a>`)}</nav>
      <ul class="notices">${rows.map(x => html`<li class="${x.seen_at ? '' : 'new'}"><a href="/notices/${x.id}">${noticeText(JSON.parse(x.info))}</a><small>${t(NOTICES[x.kind])} · ${n(x.at)}</small></li>`)}</ul>${!rows.length && html`<p class="empty card">${t('Nothing new. When something needs you, it shows here.')}</p>`}`);
  });
  app.get('/notices/settings', (req, res) => {
    const u = db.get('SELECT * FROM users WHERE id=?', req.user.id), off = u.mutes.split(' '), mails = u.mails.split(' ');
    res.page(t('Choose your alerts'), html`<h1>${t('Choose your alerts')}</h1><form method="post" class="card"><div class="grid">${field(t('Your email address'), input('email', u.email, { type: 'email', dir: 'ltr', autocomplete: 'email' }), t('only if you want alerts by email'))}${field(t('Language of messages'), select('lang', Object.entries(LANGS), u.lang))}</div>
      <div class="scroll"><table><thead><tr><th>${t('Alert')}</th><th>${t('Show here')}</th><th>${t('Also by email')}</th></tr></thead><tbody>${kindsOf(req.user).map(([k, l]) => html`<tr><td>${t(l)}</td><td><input type="checkbox" name="on_${k}" value="1" aria-label="${t('Show here')}: ${t(l)}" ${!off.includes(k) && html`checked`}></td><td><input type="checkbox" name="mail_${k}" value="1" aria-label="${t('Also by email')}: ${t(l)}" ${mails.includes(k) && html`checked`}></td></tr>`)}</tbody></table></div>
      ${!app.locals.post.ready.email && html`<p class="sub">${t('Emails go out once the press has connected an email account.')}</p>`}<button class="btn">${t('Save')}</button></form>`);
  });
  app.post('/notices/settings', (req, res) => {
    const b = req.body, kinds = kindsOf(req.user).map(([k]) => k), email = str(b.email, t('Your email address'), { required: false, max: 200 });
    if (email && !isEmail(email)) throw new UserError(t('The email address is not valid'));
    if (!email && kinds.some(k => b[`mail_${k}`])) throw new UserError(t('Enter “{0}”', t('Your email address')));
    db.update('users', req.user.id, { email, lang: oneOf(b.lang, Object.keys(LANGS), t('Language of messages')), mutes: kinds.filter(k => !b[`on_${k}`]).join(' '), mails: kinds.filter(k => b[`on_${k}`] && b[`mail_${k}`]).join(' ') });
    res.redirect('/notices');
  });
  app.post('/notices/seen', (req, res) => { db.run(`UPDATE notices SET seen_at=? WHERE user_id=? AND seen_at IS NULL ${req.body.kind ? 'AND kind=?' : ''}`, req.now, req.user.id, ...req.body.kind ? [String(req.body.kind)] : []); res.redirect('/notices'); });
  app.get('/notices/:id', (req, res) => {
    const x = db.get('SELECT * FROM notices WHERE id=? AND user_id=?', Number(req.params.id), req.user.id); if (!x) throw new UserError(t('Record not found'), 404);
    db.run('UPDATE notices SET seen_at=? WHERE id=? AND seen_at IS NULL', req.now, x.id); res.redirect(x.link);
  });
}
export const isEmail = v => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(v ?? '');
