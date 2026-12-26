import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, can, jobScope } from './util.js';
import { need } from './auth.js';
import { options, field, input, numInput, select, area, table, post, cash, badge, n, orderNo, tabs } from './layout.js';
import { filesOf, fileCard, uploadForm } from './files.js';
import { visible } from './jobs.js';

export const LEAD_STAGES = { new: 'New', contacted: 'Contacted', pricing: 'Waiting for a price', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
export const ACTIVITIES = { call: 'Call', visit: 'Visit', message: 'Message', meeting: 'Meeting', task: 'Task' };
export const SOURCES = ['Existing customer', 'Recommendation', 'Phone or walk-in', 'Website', 'Social media', 'Salesman', 'Customer login', 'Other'];

// People who see every job see every lead of their branch. The others see the leads given to them or made by them.
export const leadScope = (u, a = 'l') => (can(u, 'alljobs') ? '' : ` AND (${a}.salesman_id=${Number(u.id)} OR ${a}.user_id=${Number(u.id)})`) + (u.branch_id ? ` AND (${a}.branch_id IS NULL OR ${a}.branch_id=${Number(u.branch_id)})` : '');
export const leadOf = (db, req, id) => db.get(`SELECT l.*, u.name salesman FROM leads l LEFT JOIN users u ON u.id=l.salesman_id WHERE l.id=? ${leadScope(req.user)}`, Number(id)) ?? (() => { throw new UserError(t('Record not found'), 404); })();
export const mayCustomer = (db, u, id) => Boolean(db.get(`SELECT 1 FROM parties WHERE id=? AND kind='customer' ${can(u, 'customers') ? '' : `AND salesman_id=${Number(u.id)}`}`, Number(id)));
const reach = (db, req, a) => a.lead_id ? leadOf(db, req, a.lead_id) : mayCustomer(db, req.user, a.party_id) || (() => { throw new UserError(t('Record not found'), 404); })();
export const activityOf = (db, req, id) => {
  if (!can(req.user, 'crm')) throw new UserError(t('You do not have permission for this page'), 403);
  const a = db.get('SELECT * FROM activities WHERE id=?', Number(id)); if (!a) throw new UserError(t('Record not found'), 404);
  reach(db, req, a); return a;
};
const homeOf = (u, a) => a.lead_id ? `/leads/${a.lead_id}` : can(u, 'customers') ? `/customers/${a.party_id}#tab-crm` : `/my-customers/${a.party_id}`;

const SQL = `SELECT a.*, u.name who, l.title lead, l.name lead_name, COALESCE(p.name, l.name) customer, COALESCE(NULLIF(p.phone,''), l.phone, '') phone FROM activities a JOIN users u ON u.id=a.user_id LEFT JOIN leads l ON l.id=a.lead_id LEFT JOIN parties p ON p.id=a.party_id`;
// Follow-ups still to do. whose: "mine", or "all" for people who see the whole team.
export const dueList = (db, req, whose, until = '9999') => db.all(`${SQL} WHERE done_at IS NULL AND a.due<=? ${whose === 'all' && can(req.user, 'team') ? req.user.branch_id ? `AND u.branch_id=${Number(req.user.branch_id)}` : '' : `AND a.user_id=${Number(req.user.id)}`} ORDER BY a.due, a.id`, until);
export const taskCard = (req, a, back) => html`<article class="todo ${a.due < req.today ? 'is-late' : ''}"><div><b>${t(ACTIVITIES[a.kind])}: ${a.note}</b><br><span class="sub"><a href="${homeOf(req.user, a)}">${a.lead ?? a.customer}</a>${a.lead && ` · ${a.lead_name}`} · ${n(a.phone)} · <span class="${a.due < req.today ? 'late' : ''}">${n(a.due)}</span>${a.user_id !== req.user.id && ` · ${a.who}`}</span></div>
  <details><summary class="btn">${t('Done')}</summary><form method="post" action="/activities/${a.id}/done" class="row">${back && html`<input type="hidden" name="back" value="${back}">`}${field(t('What happened?'), input('result', '', { required: true }))}${field(t('Next follow-up'), input('next', '', { type: 'date' }), t('if any'))}<button class="btn ghost">${t('Save')}</button></form></details></article>`;

/* Everything said and planned with a lead or a customer, with forms to add more. */
export function crmPanel(db, req, { lead_id = null, party_id = null }) {
  // A customer's page also shows what was noted on the leads they came from.
  const rows = db.all(`${SQL} WHERE ${lead_id ? 'a.lead_id=?' : `(a.party_id=? OR l.customer_id=?${leadScope(req.user)})`} ORDER BY a.done_at IS NULL DESC, a.due, a.id DESC LIMIT 100`, ...lead_id ? [lead_id] : [party_id, party_id]);
  const open = rows.filter(a => !a.done_at), past = rows.filter(a => a.done_at).sort((a, b) => a.done_at < b.done_at ? 1 : -1), hidden = html`<input type="hidden" name="${lead_id ? 'lead_id' : 'party_id'}" value="${lead_id ?? party_id}">`, kinds = select('kind', options(ACTIVITIES));
  const team = can(req.user, 'team') ? db.all("SELECT id, name FROM users WHERE active=1 AND role<>'customer' ORDER BY name") : null;
  return html`${open.map(a => taskCard(req, a))}
    <section class="card"><h2>${t('Plan a follow-up')}</h2><form method="post" action="/activities" class="row">${hidden}${field(t('Type'), kinds)}${field(t('What to do'), input('note', '', { required: true, placeholder: t('Example: Ask about the sample') }))}${field(t('On date'), input('due', req.today, { type: 'date', required: true }))}${team && field(t('Who'), select('user_id', team.map(u => [u.id, u.name]), req.user.id))}<button class="btn">${t('Save')}</button></form></section>
    <section class="card"><h2>${t('Write down a call or visit')}</h2><form method="post" action="/activities" class="row">${hidden}<input type="hidden" name="done" value="1">${field(t('Type'), kinds)}${field(t('What was said'), input('note', '', { required: true }))}${field(t('Place'), input('place', '', { 'data-place': true }), t('only if you want to'))}<button type="button" class="btn ghost" data-locate hidden>${t('Add where I am')}</button>${field(t('Next follow-up'), input('next', '', { type: 'date' }), t('if any'))}<button class="btn">${t('Save')}</button></form></section>
    <section class="card"><h2>${t('What happened so far')}</h2>${past.length ? past.map(a => html`<article class="piece"><b>${t(ACTIVITIES[a.kind])}: ${a.note}</b>${a.result && html`<br>${a.result}`}<br><span class="sub">${a.who} · ${n(a.done_at)}${a.place && html` · ${/^-?\d+\.\d+, -?\d+\.\d+$/.test(a.place) ? n(a.place) : a.place}`}</span>
      ${a.kind === 'visit' && html`<div class="gallery">${filesOf(db, 'visit', a.id).map(f => fileCard(req, f))}</div>${a.user_id === req.user.id && html`<details class="quick"><summary>${t('Add a photo')}</summary>${uploadForm(req, 'visit', a.id)}</details>`}`}</article>`) : html`<p class="empty">${t('Nothing written down yet')}</p>`}</section>`;
}

export function crmRoutes(app, db) {
  const gate = need('crm');
  const salesmen = v => [['', t('Not set')], ...db.all("SELECT id, name FROM users WHERE role='sales' AND (active=1 OR id=?) ORDER BY name", v ?? 0).map(u => [u.id, u.name])];
  // Office people choose from all customers, a salesman from their own.
  const customers = (u, v) => db.all(`SELECT id, name FROM parties WHERE kind='customer' AND (active=1 OR id=?) ${can(u, 'customers') ? '' : `AND salesman_id=${Number(u.id)}`} ORDER BY name`, v ?? 0).map(c => [c.id, c.name]);
  const form = (req, l, action) => html`<form method="post" action="${action}" class="card" ${l.id ? html`data-tab="details"` : html`id="add"`}><h2>${l.id ? t('Edit details') : t('New lead')}</h2><div class="grid">${field(t('What do they want?'), input('title', l.title, { required: true, placeholder: t('Example: 5,000 sweet boxes') }))}${field(t('Company or name'), input('name', l.name), t('or choose a customer'))}${!l.so_id && field(t('Customer'), select('customer_id', [['', t('New')], ...customers(req.user, l.customer_id)], l.customer_id))}
    ${field(t('Contact person'), input('person', l.person))}${field(t('Phone'), input('phone', l.phone, { type: 'tel', dir: 'ltr' }))}${field(t('Email'), input('email', l.email, { type: 'email', dir: 'ltr' }))}${field(t('How did they find us?'), select('source', [['', t('Not set')], ...SOURCES.map(x => [x, t(x)])], l.source))}${field(t('Expected value'), numInput('value', l.value ? l.value / 1000 : ''), req.s.currency)}
    ${can(req.user, 'alljobs') && field(t('Salesman'), select('salesman_id', salesmen(l.salesman_id), l.salesman_id))}${field(t('Notes'), area('notes', l.notes))}</div><button class="btn">${t('Save')}</button></form>`;
  const read = (req, old) => {
    const b = req.body, u = req.user, opt = (k, l, max) => str(b[k], l, { required: false, max }), c = b.customer_id ? db.get("SELECT * FROM parties WHERE id=? AND kind='customer'", Number(b.customer_id)) : null;
    if (b.customer_id && !(c && (mayCustomer(db, u, c.id) || c.id === old?.customer_id))) throw new UserError(t('Choose a customer'));
    const name = opt('name', t('Company or name')) || c?.name; if (!name) throw new UserError(t('Enter “{0}”', t('Company or name')));
    const s = b.salesman_id ? db.get("SELECT id FROM users WHERE id=? AND role='sales'", Number(b.salesman_id)) : null; if (b.salesman_id && !s) throw new UserError(t('Choose “{0}”', t('Salesman')));
    return { title: str(b.title, t('What do they want?')), name, person: opt('person', t('Contact person')), phone: opt('phone', t('Phone')) || c?.phone || '', email: opt('email', t('Email')) || c?.email || '', source: b.source ? oneOf(b.source, SOURCES, t('How did they find us?')) : '', value: toMills(num(b.value, t('Expected value'), { empty: 0 }), req.s.dec), notes: opt('notes', t('Notes'), 2000),
      ...old?.so_id ? {} : { customer_id: c?.id ?? null }, ...can(u, 'alljobs') ? { salesman_id: s?.id ?? (old ? null : c?.salesman_id ?? null) } : old ? {} : { salesman_id: u.role === 'sales' ? u.id : null } };
  };

  // The customer asked for an old job again. Whoever may make orders copies it with one press.
  const again = (req, l) => { let o; try { o = visible(db, req, l.order_id); } catch (e) { if (!(e instanceof UserError)) throw e; } if (!o) return html`<p>${n(orderNo(l.order_id))}</p>`; return html`<p><a href="/orders/${o.id}">${n(orderNo(o.id))} ${o.title}</a></p>${!l.so_id && can(req.user, 'orders') && can(req.user, 'prices') && post(`/sales-orders/${o.so_id}/repeat`, t('Copy it into a new order'), { cls: 'btn', fields: { job: o.id, lead: l.id }, confirm: t('Copy this job into a new order, with today’s prices?') })}`; };
  app.get('/leads', gate, (req, res) => {
    const all = db.all(`SELECT l.*, u.name salesman, (SELECT MIN(due) FROM activities WHERE lead_id=l.id AND done_at IS NULL) next FROM leads l LEFT JOIN users u ON u.id=l.salesman_id WHERE 1 ${leadScope(req.user)} ORDER BY l.id DESC LIMIT 1000`), open = Object.keys(LEAD_STAGES).slice(0, 4), done = all.filter(l => !open.includes(l.stage)).slice(0, 50);
    const late = l => !l.next || l.next < req.today, sum = l => l.reduce((a, x) => a + x.value, 0);
    res.page(t('Leads'), html`<div class="head"><h1>${t('Leads')}</h1><a class="btn" href="#add">${t('New lead')}</a></div><p class="sub">${t('Everyone who may order from you, from the first call to the order.')}</p>
      <div class="board">${open.map(s => { const list = all.filter(l => l.stage === s); return html`<section class="col l-${s}"><h2>${t(LEAD_STAGES[s])} ${n(list.length)}</h2>${sum(list) > 0 && html`<p class="sub">${cash(req, sum(list))}</p>`}${list.slice(0, 40).map(l => html`<article class="job"><a href="/leads/${l.id}"><b>${l.title}</b><span>${l.name}</span></a><footer><span class="${late(l) ? 'late' : ''}">${l.next ? html`${t('Next')}: ${n(l.next)}` : t('No follow-up planned')}</span> ${l.salesman}</footer></article>`)}${!list.length && html`<p class="empty">${t('None')}</p>`}</section>`; })}</div>
      ${done.length > 0 && html`<details class="card"><summary>${t('Won and lost')}</summary>${table([t('What do they want?'), t('Customer'), t('Status'), t('Why')], done.map(l => html`<tr><td><a href="/leads/${l.id}">${l.title}</a></td><td>${l.name}</td><td>${t(LEAD_STAGES[l.stage])}</td><td>${l.lost_why}</td></tr>`), '')}</details>`}
      ${form(req, {}, '/leads')}`);
  });
  app.post('/leads', gate, (req, res) => { res.redirect(`/leads/${db.insert('leads', { ...read(req), branch_id: req.user.branch_id, user_id: req.user.id, created: req.today })}`); });
  app.get('/leads/:id', gate, (req, res) => {
    const l = leadOf(db, req, req.params.id), go = `/leads/${l.id}`, keys = Object.keys(LEAD_STAGES), at = keys.indexOf(l.stage), office = can(req.user, 'orders'), open = !['won', 'lost'].includes(l.stage), stage = (s, label, cls = 'btn big') => post(`${go}/stage`, label, { cls, fields: { stage: s } });
    const files = filesOf(db, 'request', l.id);
    const say = { new: [t('Have you talked to them?'), stage('contacted', t('Yes, contacted'))], contacted: [t('Do they want a price?'), !office && stage('pricing', t('Ask the office for a price'))], pricing: [t('The price is not made yet.')], quoted: [t('The price was made. The lead is won when the customer agrees.')] }[l.stage];
    res.page(l.title, html`<div class="head"><div><h1>${l.title}</h1><p class="sub">${l.customer_id && can(req.user, 'customers') ? html`<a href="/customers/${l.customer_id}">${l.name}</a>` : l.name} ${l.person && `· ${l.person}`} · ${l.phone ? html`<a href="tel:${l.phone.replace(/[^\d+]/g, '')}">${n(l.phone)}</a>` : ''} ${l.salesman && html`· ${t('Salesman')}: ${l.salesman}`}</p></div><div class="actions">${l.value > 0 && html`<b>${cash(req, l.value)}</b>`}${l.so_id && html`<a class="btn ghost" href="/sales-orders/${l.so_id}">${t('Open the order')}</a>`}</div></div>
      <ol class="line">${keys.slice(0, 5).map((s, i) => html`<li class="${l.stage !== 'lost' && i <= at ? 'done' : ''} ${i === at ? 'now' : ''}"><b>${t(LEAD_STAGES[s])}</b></li>`)}</ol>
      ${say && html`<section class="next"><div><small>${t('Next step')}</small><h2>${say[0]}</h2></div><div class="actions">${say[1]}${office && !l.so_id && html`<a class="btn ${l.stage === 'new' ? 'ghost' : 'big'}" href="/orders/new?lead=${l.id}">${t('Make a quotation')}</a>`}${l.so_id && html`<a class="btn big" href="/sales-orders/${l.so_id}">${t('Open the order')}</a>`}</div></section>`}
      ${l.stage === 'lost' && html`<section class="next"><div><small>${t('Lost')}</small><h2>${l.lost_why}</h2></div>${stage('contacted', t('Open it again'), 'btn ghost')}</section>`}
      ${tabs([['talk', t('Follow-ups')], ['details', t('Details')]])}${l.notes && html`<p class="card pre">${l.notes}</p>`}${l.order_id && html`<section class="card"><h2>${t('The same as before')}</h2>${again(req, l)}</section>`}
      ${(files.length > 0 || l.source === 'Customer login') && html`<section class="card"><h2>${t('Files from the customer')}</h2>${files.length ? html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>` : html`<p class="empty">${t('No files were added')}</p>`}</section>`}
      <div data-tab="talk">${crmPanel(db, req, { lead_id: l.id })}</div>${form(req, l, go)}
      ${open && html`<details class="card"><summary>${t('We lost it')}</summary><form method="post" action="${go}/stage" class="row"><input type="hidden" name="stage" value="lost">${field(t('Why?'), input('why', '', { required: true, placeholder: t('Example: Too expensive') }))}<button class="btn ghost">${t('Save')}</button></form></details>`}`);
  });
  app.post('/leads/:id', gate, (req, res) => { const l = leadOf(db, req, req.params.id); db.update('leads', l.id, read(req, l)); res.redirect(`/leads/${l.id}`); });
  app.post('/leads/:id/stage', gate, (req, res) => {
    const l = leadOf(db, req, req.params.id), to = oneOf(req.body.stage, ['contacted', 'pricing', 'lost'], t('Status'));
    if (l.stage === 'won' || (l.so_id && to === 'pricing')) throw new UserError(t('This status change is not allowed'));
    db.update('leads', l.id, { stage: to === 'contacted' && l.so_id ? 'quoted' : to, lost_why: to === 'lost' ? str(req.body.why, t('Why?')) : '' });
    res.redirect(`/leads/${l.id}`);
  });

  // ---- follow-ups ----
  app.get('/follow-ups', gate, (req, res) => {
    const team = can(req.user, 'team'), whose = team && req.query.who === 'all' ? 'all' : 'mine', all = dueList(db, req, whose), today = req.today;
    const part = (title, l) => l.length > 0 && html`<section><h2>${title} <span class="count">${n(l.length)}</span></h2>${l.map(a => taskCard(req, a, '/follow-ups'))}</section>`;
    res.page(t('Follow-ups'), html`<h1>${t('Follow-ups')}</h1>${team && html`<nav class="pills"><a href="/follow-ups" ${whose === 'mine' && html`aria-current="page"`}>${t('Mine')}</a><a href="?who=all" ${whose === 'all' && html`aria-current="page"`}>${t('Whole team')}</a></nav>`}
      ${part(t('Late'), all.filter(a => a.due < today))}${part(t('Today'), all.filter(a => a.due === today))}${part(t('Later'), all.filter(a => a.due > today))}${!all.length && html`<p class="empty card">${t('Nothing planned. Open a lead or a customer to plan a follow-up.')}</p>`}`);
  });
  app.post('/activities', gate, (req, res) => {
    const b = req.body, a = { lead_id: b.lead_id ? Number(b.lead_id) : null, party_id: b.lead_id ? null : Number(b.party_id) || null }, done = b.done === '1'; reach(db, req, a);
    const who = b.user_id && can(req.user, 'team') ? db.get("SELECT id FROM users WHERE id=? AND active=1 AND role<>'customer'", Number(b.user_id))?.id : req.user.id; if (!who) throw new UserError(t('Choose “{0}”', t('Who')));
    const row = { ...a, kind: oneOf(b.kind, Object.keys(ACTIVITIES), t('Type')), note: str(b.note, done ? t('What was said') : t('What to do'), { max: 1000 }), user_id: done ? req.user.id : who, created_by: req.user.id, at: req.now };
    db.tx(() => {
      db.insert('activities', { ...row, ...done ? { done_at: req.now, place: str(b.place, t('Place'), { required: false }) } : { due: date(b.due, t('On date')) } });
      const next = done && date(b.next, t('Next follow-up'), { required: false });
      if (next) db.insert('activities', { ...row, kind: 'call', due: next });
      if (done && a.lead_id) { const l = leadOf(db, req, a.lead_id); if (l.stage === 'new') db.update('leads', l.id, { stage: 'contacted' }); }
    });
    res.redirect(homeOf(req.user, a));
  });
  app.get('/activities/:id', gate, (req, res) => res.redirect(homeOf(req.user, activityOf(db, req, req.params.id))));
  app.post('/activities/:id/done', gate, (req, res) => {
    const a = activityOf(db, req, req.params.id), result = str(req.body.result, t('What happened?'), { max: 1000 }), next = date(req.body.next, t('Next follow-up'), { required: false });
    if (a.user_id !== req.user.id && !can(req.user, 'team')) throw new UserError(t('You do not have permission for this change'), 403);
    db.tx(() => {
      if (db.get('SELECT done_at v FROM activities WHERE id=?', a.id).v) return; // pressed twice
      db.update('activities', a.id, { done_at: req.now, result });
      if (next) db.insert('activities', { lead_id: a.lead_id, party_id: a.party_id, kind: a.kind, note: a.note, due: next, user_id: a.user_id, created_by: req.user.id, at: req.now });
      if (a.lead_id) { const l = db.get('SELECT * FROM leads WHERE id=?', a.lead_id); if (l.stage === 'new') db.update('leads', l.id, { stage: 'contacted' }); }
    });
    res.redirect(['/', '/follow-ups'].includes(req.body.back) ? req.body.back : homeOf(req.user, a));
  });

  // ---- a salesman's own customers: who to call and what they ordered, without the account ----
  app.get('/my-customers', gate, (req, res) => {
    const rows = db.all(`SELECT p.*, (SELECT MAX(date) FROM orders WHERE customer_id=p.id) last, (SELECT MIN(due) FROM activities WHERE party_id=p.id AND done_at IS NULL) next FROM parties p WHERE kind='customer' AND active=1 AND salesman_id=? ORDER BY name`, req.user.id);
    res.page(t('My customers'), html`<h1>${t('My customers')}</h1>${table([t('Name'), t('Phone'), t('Last order'), t('Next follow-up')], rows.map(p => html`<tr><td><a href="/my-customers/${p.id}">${p.name}</a></td><td>${n(p.phone)}</td><td>${n(p.last ?? '')}</td><td>${n(p.next ?? '')}</td></tr>`), t('No customers are given to you yet. The office sets the salesman on the customer page.'))}`);
  });
  app.get('/my-customers/:id', gate, (req, res) => {
    const p = db.get("SELECT * FROM parties WHERE id=? AND kind='customer' AND salesman_id=?", req.params.id, req.user.id); if (!p) throw new UserError(t('Record not found'), 404);
    const jobs = db.all(`SELECT * FROM orders o WHERE customer_id=? ${jobScope(req.user)} ORDER BY id DESC LIMIT 30`, p.id), people = db.all('SELECT * FROM contacts WHERE party_id=? ORDER BY name', p.id);
    res.page(p.name, html`<h1>${p.name}</h1><p class="sub">${n(p.phone)} ${p.address} ${p.city}</p>${people.length > 0 && html`<ul class="list card">${people.map(c => html`<li><b>${c.name}</b> <span>${c.job} ${n(c.phone)}</span></li>`)}</ul>`}
      <p><a class="btn ghost" href="/inbox/${p.id}">${t('Messages')}</a></p>${crmPanel(db, req, { party_id: p.id })}<section class="card"><h2>${t('Recent orders')}</h2>${table([t('No.'), t('Job'), t('Status'), t('Due')], jobs.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${badge(o.status)}</td><td>${n(o.due)}</td></tr>`), t('No jobs'))}</section>`);
  });
}
