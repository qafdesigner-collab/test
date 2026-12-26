import { t, LANGS } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, can } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, post, n, orderNo } from './layout.js';
import { inLang } from './lang.js';
import { visible, quoteNo } from './jobs.js';
import { linkWorks, linkArt } from './artwork.js';
import { stateOf } from './quotations.js';
import { artworkOf } from './work.js';
import { dnNo, deliveryOf } from './delivery.js';
import { settle } from './settle.js';
import { owingCustomers } from './parties.js';
import { portalUsers } from './portal.js';
import { daysBetween } from './schedule.js';
import { isEmail } from './notices.js';
import { newToken } from './app.js';

/* Messages to customers. Each kind has a text in both languages with places to fill in. A person can send any of them by hand, over email or WhatsApp.
   Sending by itself is off until the admin switches a kind on, only for customers who agreed, and only for what happens after that moment. */
export const MESSAGES = {
  quote: ['A quotation is ready', 'Your quotation {number} from {press}', 'Hello {customer},\n\nyour quotation {number} for “{title}” is ready.\nTotal: {amount}\n\nPlease read and answer it here:\n{link}\n\n{press}', 'عرض السعر رقم {number} من {press}', 'مرحبًا {customer}،\n\nعرض السعر رقم {number} لـ «{title}» جاهز.\nالإجمالي: {amount}\n\nيرجى قراءته والرد عليه هنا:\n{link}\n\n{press}'],
  artwork: ['Artwork needs an answer', 'Please check the artwork for “{title}”', 'Hello {customer},\n\nplease check the artwork for “{title}”. We print only after you agree.\n{link}\n\n{press}', 'يرجى مراجعة التصميم الخاص بـ «{title}»', 'مرحبًا {customer}،\n\nيرجى مراجعة التصميم الخاص بـ «{title}». لن نطبع إلا بعد موافقتك.\n{link}\n\n{press}'],
  ready: ['A job is ready', 'Your order “{title}” is ready', 'Hello {customer},\n\nyour order {number} “{title}” is ready.\n\n{press}', 'طلبك «{title}» جاهز', 'مرحبًا {customer}،\n\nطلبك رقم {number} «{title}» جاهز.\n\n{press}'],
  delivery: ['A delivery is on the way', 'Your delivery {number} is on the way', 'Hello {customer},\n\nyour delivery {number} has left our press: {title}.\n\n{press}', 'شحنتك رقم {number} في الطريق', 'مرحبًا {customer}،\n\nخرجت شحنتك رقم {number} من مطبعتنا: {title}.\n\n{press}'],
  invoice: ['An invoice was issued', 'Invoice {number} from {press}', 'Hello {customer},\n\ninvoice {number} over {amount} was issued. Please pay by {date}.\n{link}\n\n{press}', 'الفاتورة رقم {number} من {press}', 'مرحبًا {customer}،\n\nتم إصدار الفاتورة رقم {number} بقيمة {amount}. يرجى الدفع قبل {date}.\n{link}\n\n{press}'],
  reminder: ['Payment reminder', 'Payment reminder from {press}', 'Hello {customer},\n\n{amount} is overdue (invoices {number}), the oldest since {date}. If you have paid already, please ignore this message.\n{link}\n\n{press}', 'تذكير بالدفع من {press}', 'مرحبًا {customer}،\n\nالمبلغ {amount} متأخر السداد (الفواتير {number})، وأقدمها منذ {date}. إذا كنت قد دفعت بالفعل فيرجى تجاهل هذه الرسالة.\n{link}\n\n{press}'],
};
export const WORDS = ['customer', 'number', 'title', 'amount', 'date', 'link', 'press'];
export const OUTBOX = { queued: 'Waiting to be sent', sending: 'Being sent', sent: 'Sent', failed: 'Not sent', unsure: 'May have been sent', cancelled: 'Cancelled', byhand: 'Sent by hand' };
const KIND_WORDS = { alert: 'Alert for staff', test: 'Test message' };
export const KIND_LABELS = Object.values(KIND_WORDS);
const kindName = k => t(MESSAGES[k]?.[0] ?? KIND_WORDS[k]);
export const ruleFor = (s, kind) => ({ email: 0, whatsapp: 0, since: '', from: 0, days: 7, subject_en: MESSAGES[kind][1], body_en: MESSAGES[kind][2], subject_ar: MESSAGES[kind][3], body_ar: MESSAGES[kind][4], template: '', words: '', ...JSON.parse(s[`msg_${kind}`] || '{}') });
// An empty value takes its whole line with it when it stands alone there, such as a link the customer cannot open.
export const fill = (text, v) => text.split('\n').filter(l => !WORDS.some(k => l.trim() === `{${k}}` && !v[k])).join('\n').replace(/\{(\w+)\}/g, (m, k) => WORDS.includes(k) ? v[k] ?? '' : m).replace(/\n{3,}/g, '\n\n');
// The number as WhatsApp wants it: digits with the country in front. A number that starts with one zero is from this country.
export const waNumber = (phone, s) => { const d = String(phone ?? '').replace(/[^\d+]/g, ''), x = d.startsWith('+') ? d.slice(1) : d.startsWith('00') ? d.slice(2) : d.startsWith('0') ? (s.phone_country || '971') + d.slice(1) : d; return /^\d{8,15}$/.test(x) ? x : ''; };

/* What a message is about: the customer, the words to fill in and whether it still makes sense. req is missing when the system asks by itself. */
function about(db, s, today, kind, id, req) {
  const none = () => { throw new UserError(t('Record not found'), 404); }, may = (...caps) => { if (req && !caps.some(c => can(req.user, c))) throw new UserError(t('You do not have permission for this page'), 403); };
  const fmt = v => `${(v / 1000).toLocaleString('en-US', { minimumFractionDigits: s.dec, maximumFractionDigits: s.dec })} ${s.currency}`, party = x => db.get('SELECT * FROM parties WHERE id=?', x);
  const job = x => req ? visible(db, req, x) : db.get('SELECT * FROM orders WHERE id=?', x) ?? none();
  id = Number(id);
  if (kind === 'quote') {
    may('orders'); may('prices'); const q = db.get('SELECT * FROM quotations WHERE id=?', id) ?? none(), jobs = db.all('SELECT id FROM orders WHERE so_id=?', q.so_id).map(o => job(o.id)); if (!jobs.length) none(); const st = stateOf(db, s, q, today);
    return { party: party(jobs[0].customer_id), ok: ['ready', 'sent'].includes(st), row: q, back: `/quotations/${id}`, path: q.token && `/q/${q.token}`, v: { number: quoteNo(q), title: JSON.parse(q.data).jobs.map(j => j.title).join(', '), amount: fmt(q.total), date: q.valid_until } };
  }
  if (kind === 'artwork') { may('orders', 'mockups', 'prepress'); const a = db.get('SELECT * FROM artworks WHERE id=?', id) ?? none(), o = job(a.order_id); return { party: party(o.customer_id), ok: !a.answer && o.status === 'design' && artworkOf(db, o.id).id === a.id, row: a, back: `/orders/${o.id}#tab-design`, path: linkWorks(a, today) && `/a/${a.token}`, v: { number: orderNo(o.id), title: o.title, date: o.due } }; }
  if (kind === 'ready') { may('orders', 'deliver'); const o = job(id); return { party: party(o.customer_id), ok: o.status === 'ready', back: `/orders/${id}`, path: portalUsers(db, o.customer_id).length > 0 && `/portal/jobs/${id}`, v: { number: orderNo(id), title: o.title, date: o.due } }; }
  if (kind === 'delivery') { may('deliver'); const d = req ? deliveryOf(db, req, id) : db.get('SELECT * FROM deliveries WHERE id=?', id) ?? none(); return { party: party(d.customer_id), ok: d.status === 'out', back: `/deliveries/${id}`, path: portalUsers(db, d.customer_id).length > 0 && `/portal/deliveries/${id}`, v: { number: dnNo(id), title: db.all('SELECT DISTINCT o.title v FROM delivery_lines l JOIN orders o ON o.id=l.order_id WHERE l.delivery_id=?', id).map(x => x.v).join(', '), date: d.date } }; }
  may('billing');
  if (kind === 'invoice') { const v = db.get('SELECT * FROM invoices WHERE id=?', id) ?? none(), x = settle(db, v.customer_id).invoices.find(y => y.id === id); return { party: party(v.customer_id), ok: !v.void_date, back: `/invoices/${id}`, path: portalUsers(db, v.customer_id, true).length > 0 && `/portal/invoices/${id}`, v: { number: String(v.no), title: '', amount: fmt(v.total), date: x?.due ?? v.date } }; }
  const p = db.get("SELECT * FROM parties WHERE id=? AND kind='customer'", id) ?? none(), old = settle(db, id).invoices.filter(v => v.open > 0 && v.due < today).sort((a, b) => a.due < b.due ? -1 : 1);
  return { party: p, ok: old.length > 0, back: `/customers/${id}#tab-money`, path: portalUsers(db, id, true).length > 0 && '/portal/statement', v: { number: old.map(v => v.no).join(', '), title: '', amount: fmt(old.reduce((a, v) => a + v.open, 0)), date: old[0]?.due ?? '' } };
}
function write(s, kind, x, lang, url) {
  const r = ruleFor(s, kind), v = { ...x.v, customer: x.party.name, press: s.name, link: x.path && url ? url + x.path : '' };
  return { subject: fill(r[`subject_${lang}`], v).replace(/\s+/g, ' '), body: fill(r[`body_${lang}`], v), template: r.template ? JSON.stringify({ name: r.template, lang, params: r.words.split(' ').filter(Boolean).map(k => String(v[k] || '-').replace(/\s+/g, ' ')) }) : '' };
}

/* Runs every minute. Only what happened after a kind was switched on, one message per thing and way. */
export function autoMessages(db, { today, now, ready, url }) {
  const s = db.settings(); s.dec = Number(s.decimals ?? 2);
  let count = 0;
  for (const kind of Object.keys(MESSAGES)) {
    const r = ruleFor(s, kind), ways = ['email', 'whatsapp'].filter(c => r[c] && ready[c] && (c === 'email' || r.template)); if (!ways.length) continue;
    const ids = { quote: () => db.all("SELECT id FROM quotations WHERE sent_how='portal' AND sent_at>=? AND accepted_at IS NULL AND refused_at IS NULL", r.since), artwork: () => db.all("SELECT id FROM artworks WHERE sent_how='portal' AND sent_at>=? AND answer IS NULL", r.since), ready: () => db.all("SELECT DISTINCT o.id FROM orders o JOIN status_log l ON l.order_id=o.id WHERE o.status='ready' AND l.status='ready' AND l.at>=?", r.since),
      delivery: () => db.all("SELECT id FROM deliveries WHERE status='out' AND left_at>=?", r.since), invoice: () => db.all('SELECT id FROM invoices WHERE id>? AND void_date IS NULL', r.from), reminder: () => now.slice(11, 13) >= '09' && now.slice(11, 13) < '18' ? owingCustomers(db).map(id => ({ id })) : [] }[kind]();
    for (const { id } of ids) for (const channel of ways) {
      const key = `auto:${kind}:${id}:${channel}${kind === 'reminder' ? `:${today}` : ''}`; if (db.get('SELECT 1 FROM outbox WHERE key=?', key)) continue;
      if (kind === 'reminder') { const last = db.get("SELECT MAX(at) v FROM outbox WHERE kind='reminder' AND ref=? AND channel=? AND status<>'cancelled'", id, channel).v; if (last && daysBetween(last.slice(0, 10), today) < r.days) continue; }
      const x = about(db, s, today, kind, id), p = x.party, addr = channel === 'email' ? isEmail(p.email) && p.email : waNumber(p.phone, s);
      if (!x.ok || !addr || !p[`msg_${channel}`] || !(p.active ?? 1)) continue;
      const m = inLang(p.lang, () => write(s, kind, x, p.lang, url)); db.insert('outbox', { channel, kind, ref: id, party_id: p.id, addr, subject: m.subject, body: m.body, template: channel === 'whatsapp' ? m.template : '', auto: 1, key, at: now }); count++;
    }
  }
  return count;
}

const SEES = u => can(u, 'customers') || can(u, 'billing');
const rowsOf = (db, where, ...a) => db.all(`SELECT x.*, p.name party, u.name reader, b.name who FROM outbox x LEFT JOIN parties p ON p.id=x.party_id LEFT JOIN users u ON u.id=x.user_id LEFT JOIN users b ON b.id=x.by_id WHERE ${where}`, ...a);
const outTable = (rows, empty) => table([t('Date'), t('To'), t('Message'), t('Sent by'), t('Status')], rows.map(x => html`<tr><td>${n(x.at)}</td><td>${x.party ?? x.reader ?? ''}<br><small>${n(x.addr)}</small></td><td><a href="/outbox/${x.id}">${kindName(x.kind)}</a><br><small>${x.subject}</small></td><td>${x.channel === 'email' ? t('Email') : t('WhatsApp')} · ${x.auto ? t('Automatic') : x.who}</td><td><span class="badge ${{ sent: 'p-paid', byhand: 'p-paid', failed: 'p-late', unsure: 'p-late', queued: 'p-part' }[x.status] ?? ''}">${t(OUTBOX[x.status])}</span></td></tr>`), empty);
// Money is in some of the texts: only people who see prices read those.
const shows = (u, x) => (!x.user_id || can(u, 'settings')) && (!['quote', 'invoice', 'reminder'].includes(x.kind) || can(u, 'prices') || can(u, 'billing'));
export const partyMessages = (db, req, p) => html`<p class="actions"><a class="btn ghost" href="/inbox/${p.id}">${t('Conversation in the customer login')}</a>${can(req.user, 'billing') && html`<a class="btn ghost" href="/send/reminder/${p.id}">${t('Send a payment reminder')}</a>`}</p>${outTable(rowsOf(db, 'x.party_id=? ORDER BY x.id DESC LIMIT 50', p.id).filter(x => shows(req.user, x)), t('No messages yet'))}`;

export function messageRoutes(app, db) {
  const gate = (req, res, next) => next(SEES(req.user) ? undefined : new UserError(t('You do not have permission for this page'), 403)), admin = need('settings'), ready = () => app.locals.post.ready;
  const base = req => (req.s.public_url || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const load = req => { if (!Object.hasOwn(MESSAGES, req.params.kind)) throw new UserError(t('Page not found'), 404); return about(db, req.s, req.today, req.params.kind, req.params.id, req); };
  const ok = x => { if (!x.ok) throw new UserError(t('This message is no longer right: something has changed in the meantime. Go back and look again.')); return x; };

  // ---- sending by hand ----
  app.post('/send/:kind/:id', (req, res) => {
    const { kind, id } = req.params;
    db.tx(() => { const x = ok(load(req)); if (kind === 'quote' && !x.row.token) db.update('quotations', x.row.id, { token: newToken() }); if (kind === 'artwork' && !x.path) linkArt(db, req, x.row); });
    res.redirect(`/send/${kind}/${id}`);
  });
  app.get('/send/:kind/:id', (req, res) => {
    const { kind, id } = req.params, x = load(req), lang = Object.hasOwn(LANGS, req.query.lang ?? '') ? req.query.lang : x.party.lang, m = inLang(lang, () => write(req.s, kind, x, lang, base(req))), wa = waNumber(x.party.phone, req.s), email = isEmail(x.party.email) ? x.party.email : '', go = `/send/${kind}/${id}`, before = rowsOf(db, 'x.kind=? AND x.ref=? ORDER BY x.id DESC LIMIT 10', kind, Number(id));
    res.page(t('Send to the customer'), html`<h1>${t('Send to the customer')}</h1><p class="sub"><a href="${x.back}">${t(MESSAGES[kind][0])}</a> · ${x.party.name}</p>
      ${!x.ok ? html`<p class="card warn">${t('This message is no longer right: something has changed in the meantime. Go back and look again.')}</p>` : html`<nav class="pills" aria-label="${t('Language of messages')}">${Object.entries(LANGS).map(([k, l]) => html`<a href="?lang=${k}" ${k === lang && html`aria-current="true"`}>${l}</a>`)}</nav>
      <form method="post" class="card" data-send data-wa="${wa}" data-mail="${email}">${field(t('Subject'), html`<input name="subject" value="${m.subject}" maxlength="200" dir="auto">`, t('for email'))}${field(t('Text'), html`<textarea name="body" rows="11" dir="auto" maxlength="4000">${m.body}</textarea>`)}
        <h2>${t('1. Send it')}</h2><div class="actions wrap">${wa ? html`<a class="btn" data-to="wa" href="https://wa.me/${wa}?text=${encodeURIComponent(m.body)}" target="_blank" rel="noopener noreferrer">${t('Open WhatsApp')}</a>` : html`<span class="sub">${t('No phone number that works with WhatsApp')}</span>`}
        ${email ? html`${ready().email && html`<button class="btn" formaction="${go}/email">${t('Send by email now')}</button>`}<a class="btn ghost" data-to="mail" href="mailto:${email}?subject=${encodeURIComponent(m.subject)}&amp;body=${encodeURIComponent(m.body)}">${t('Open my email program')}</a>` : html`<span class="sub">${t('No email address')}</span>`}<button type="button" class="btn ghost" data-copyfrom="body">${t('Copy the text')}</button></div>
        <h2>${t('2. Write down that it was sent')}</h2><p class="sub">${t('Needed only when you sent it yourself, with WhatsApp or your own email program.')}</p><div class="actions wrap">${wa && html`<button class="btn ghost" formaction="${go}/whatsapp">${t('Sent with WhatsApp')}</button>`}<button class="btn ghost" formaction="${go}/ownmail">${t('Sent with my own email')}</button></div></form>`}
      ${before.length > 0 && html`<h2>${t('Sent before')}</h2>${SEES(req.user) ? outTable(before, '') : html`<ul class="list">${before.map(b => html`<li>${n(b.at)} <span>${t(OUTBOX[b.status])}</span></li>`)}</ul>`}`}`);
  });
  app.post('/send/:kind/:id/:way', (req, res) => {
    const { kind, id } = req.params, way = oneOf(req.params.way, ['email', 'whatsapp', 'ownmail'], t('How'));
    const back = db.tx(() => {
      const x = ok(load(req)), p = x.party, channel = way === 'whatsapp' ? 'whatsapp' : 'email', addr = channel === 'whatsapp' ? waNumber(p.phone, req.s) : p.email;
      if (way === 'email' && (!ready().email || !isEmail(p.email))) throw new UserError(t('No email address'));
      db.insert('outbox', { channel, kind, ref: Number(id), party_id: p.id, addr, subject: str(req.body.subject, t('Subject'), { required: way === 'email' }).replace(/\s+/g, ' '), body: str(req.body.body, t('Text'), { max: 4000 }), status: way === 'email' ? 'queued' : 'byhand', by_id: req.user.id, at: req.now, ...way === 'email' ? {} : { done_at: req.now } });
      if (['quote', 'artwork'].includes(kind) && !x.row.sent_at) db.update(kind === 'quote' ? 'quotations' : 'artworks', x.row.id, { sent_at: req.now, sent_how: channel });
      return x.back;
    });
    app.locals.tick?.(); res.redirect(back);
  });

  // ---- history ----
  app.get('/outbox', gate, (req, res) => {
    const st = Object.hasOwn(OUTBOX, req.query.status ?? '') ? req.query.status : '', page = Math.max(1, Number.parseInt(req.query.page) || 1), rows = rowsOf(db, `${st ? st === 'failed' ? "x.status IN ('failed','unsure')" : 'x.status=?' : '1=1'} ORDER BY x.id DESC LIMIT 51 OFFSET ?`, ...st && st !== 'failed' ? [st] : [], (page - 1) * 50), more = rows.length > 50; if (more) rows.pop();
    res.page(t('Sent messages'), html`<div class="head"><h1>${t('Sent messages')}</h1>${can(req.user, 'settings') && html`<a class="btn ghost" href="/messages/settings">${t('Automatic messages')}</a>`}</div><nav class="pills" aria-label="${t('Status')}">${[['', t('All')], ...['queued', 'sent', 'failed', 'byhand'].map(k => [k, t(OUTBOX[k])])].map(([k, l]) => html`<a href="/outbox${k && `?status=${k}`}" ${k === st && html`aria-current="true"`}>${l}</a>`)}</nav>
      ${outTable(rows.filter(x => shows(req.user, x)), t('No messages yet'))}<p class="pager">${page > 1 && html`<a href="?status=${st}&amp;page=${page - 1}">${t('Newer')}</a>`}${more && html`<a href="?status=${st}&amp;page=${page + 1}">${t('Older')}</a>`}</p>`);
  });
  const find = req => { const x = rowsOf(db, 'x.id=?', Number(req.params.id))[0]; if (!x || !shows(req.user, x)) throw new UserError(t('Record not found'), 404); return x; };
  app.get('/outbox/:id', gate, (req, res) => {
    const x = find(req);
    res.page(kindName(x.kind), html`<h1>${kindName(x.kind)}</h1><dl class="facts"><div><dt>${t('To')}</dt><dd>${x.party_id && can(req.user, 'customers') ? html`<a href="/customers/${x.party_id}">${x.party}</a>` : x.party ?? x.reader} <small>${n(x.addr)}</small></dd></div><div><dt>${t('Status')}</dt><dd>${t(OUTBOX[x.status])}</dd></div><div><dt>${t('Date')}</dt><dd>${n(x.done_at ?? x.at)}</dd></div>${x.tries > 0 && html`<div><dt>${t('Tries')}</dt><dd>${n(x.tries)}</dd></div>`}</dl>
      ${x.status === 'unsure' && html`<p class="card warn">${t('The line broke while this was being sent. It may have arrived. Ask the customer before you send it again.')}</p>`}${x.error && html`<p class="card warn">${t('Answer of the mail or WhatsApp server')}: <span dir="ltr">${x.error}</span></p>`}
      <section class="card">${x.subject && html`<h2 dir="auto">${x.subject}</h2>`}<p class="pre" dir="auto">${x.body}</p></section><div class="actions">${['failed', 'unsure', 'cancelled'].includes(x.status) && post(`/outbox/${x.id}/again`, t('Try again'), { cls: 'btn', confirm: x.status === 'unsure' ? t('It may arrive twice. Send it again?') : undefined })}${x.status === 'queued' && post(`/outbox/${x.id}/cancel`, t('Do not send'), { cls: 'btn ghost' })}</div>`);
  });
  app.post('/outbox/:id/again', gate, (req, res) => { const x = find(req); if (!ready()[x.channel]) throw new UserError(t('Not connected yet')); db.run("UPDATE outbox SET status='queued', tries=0, next_at=0, done_at=NULL, by_id=? WHERE id=? AND status IN ('failed','unsure','cancelled')", req.user.id, x.id); app.locals.tick?.(); res.redirect(`/outbox/${x.id}`); });
  app.post('/outbox/:id/cancel', gate, (req, res) => { const x = find(req); db.run("UPDATE outbox SET status='cancelled', done_at=? WHERE id=? AND status='queued'", req.now, x.id); res.redirect(`/outbox/${x.id}`); });

  // ---- settings ----
  app.get('/messages/settings', admin, (req, res) => {
    const r = ready(), line = (on, name, vars) => html`<li>${name} <span class="badge ${on ? 'p-paid' : 'p-part'}">${on ? t('Connected') : t('Not connected yet')}</span>${!on && html`<br><small>${t('Set on the server, never here')}: <span dir="ltr">${vars}</span></small>`}</li>`, agreed = db.get("SELECT COALESCE(SUM(msg_email),0) e, COALESCE(SUM(msg_whatsapp),0) w FROM parties WHERE kind='customer'");
    res.page(t('Automatic messages'), html`<h1>${t('Automatic messages')}</h1><section class="card"><h2>${t('Accounts to send from')}</h2><ul class="list">${line(r.email, t('Email'), 'SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM')}${line(r.whatsapp, t('WhatsApp Business'), 'WHATSAPP_TOKEN, WHATSAPP_PHONE_ID')}</ul>${r.email && html`<form method="post" action="/messages/test" class="row">${field(t('Send a test email to'), input('to', '', { type: 'email', required: true, dir: 'ltr' }))}<button class="btn ghost">${t('Send')}</button></form>`}
      <p class="sub">${t('Without these accounts you can still send every message yourself: open a quotation, artwork or invoice and press “Send to the customer”.')}</p></section>
      <form method="post" action="/messages/address" class="card"><h2>${t('Address and numbers')}</h2><div class="grid">${field(t('Internet address of this system'), input('public_url', req.s.public_url, { type: 'url', dir: 'ltr', placeholder: 'https://press.example.com' }), t('for links in messages'))}${field(t('Country code for phone numbers'), input('phone_country', req.s.phone_country || '971', { required: true, dir: 'ltr' }))}</div><button class="btn ghost">${t('Save')}</button></form>
      <p class="card warn">${t('Automatic messages go only to customers who agreed. Tick it on their page under Details. Agreed so far: {0} for email, {1} for WhatsApp.', agreed.e, agreed.w)} ${!req.s.public_url && t('Links are left out until the internet address is filled in.')}</p>
      ${Object.entries(MESSAGES).map(([k, [label]]) => { const x = ruleFor(req.s, k); return html`<details class="card"><summary>${t(label)} <span class="badge ${x.email || x.whatsapp ? 'p-paid' : ''}">${x.email || x.whatsapp ? t('Automatic') : t('Only by hand')}</span></summary><form method="post" action="/messages/settings/${k}">
        <label class="tick"><input type="checkbox" name="email" value="1" ${x.email === 1 && html`checked`}> ${t('Send by itself by email')}</label><label class="tick"><input type="checkbox" name="whatsapp" value="1" ${x.whatsapp === 1 && html`checked`}> ${t('Send by itself by WhatsApp')}</label>${['quote', 'artwork'].includes(k) && html`<p class="sub">${t('Goes out when you press “Show it in the customer login”.')}</p>`}${k === 'reminder' && field(t('Days between two reminders'), numInput('days', x.days, { required: true }))}
        <p class="sub">${t('Words that are filled in')}: <span dir="ltr">${WORDS.map(w => `{${w}}`).join(' ')}</span></p><div class="cols">${Object.entries(LANGS).map(([l, name]) => html`<fieldset class="way"><legend>${name}</legend>${field(t('Subject'), html`<input name="subject_${l}" value="${x[`subject_${l}`]}" dir="auto" required>`)}${field(t('Text'), html`<textarea name="body_${l}" rows="9" dir="auto" required>${x[`body_${l}`]}</textarea>`)}</fieldset>`)}</div>
        <h3>${t('WhatsApp template')}</h3><p class="sub">${t('WhatsApp sends the first message to a customer only with a template that Meta has approved. Write its name and the words for its places, in order.')}</p><div class="grid">${field(t('Name of the template'), input('template', x.template, { dir: 'ltr' }))}${field(t('Words, in order'), input('words', x.words, { dir: 'ltr', placeholder: 'customer number link' }))}</div><button class="btn">${t('Save')}</button></form></details>`; })}`);
  });
  app.post('/messages/address', admin, (req, res) => {
    const url = str(req.body.public_url, t('Internet address of this system'), { required: false }).replace(/\/+$/, ''), cc = str(req.body.phone_country, t('Country code for phone numbers'), { max: 4 });
    if (url && !(URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) && url === new URL(url).origin)) throw new UserError(t('Write the address like https://press.example.com, without anything after it')); if (!/^[1-9]\d{0,3}$/.test(cc)) throw new UserError(t('The country code has only digits, such as 971'));
    db.tx(() => { db.set('public_url', url); db.set('phone_country', cc); }); res.redirect('/messages/settings');
  });
  app.post('/messages/settings/:kind', admin, (req, res) => {
    const kind = req.params.kind, b = req.body; if (!Object.hasOwn(MESSAGES, kind)) throw new UserError(t('Page not found'), 404);
    const old = ruleFor(req.s, kind), was = old.email || old.whatsapp, on = b.email || b.whatsapp, template = str(b.template, t('Name of the template'), { required: false, max: 100 }), words = str(b.words, t('Words, in order'), { required: false }).split(/[\s,{}]+/).filter(Boolean);
    if (template && !/^[a-z0-9_]+$/.test(template)) throw new UserError(t('A template name has only small letters, digits and _')); if (words.some(w => !WORDS.includes(w))) throw new UserError(t('Use only the words from the list')); if (b.whatsapp && !template) throw new UserError(t('Enter “{0}”', t('Name of the template')));
    // Switching on does not reach back: nothing from before this moment is sent.
    const row = { email: b.email ? 1 : 0, whatsapp: b.whatsapp ? 1 : 0, since: was ? old.since : req.now, from: was ? old.from : db.get('SELECT COALESCE(MAX(id),0) v FROM invoices').v, days: kind === 'reminder' ? num(b.days, t('Days between two reminders'), { min: 1, max: 90 }) : 7, template, words: words.join(' ') };
    for (const l of Object.keys(LANGS)) { row[`subject_${l}`] = str(b[`subject_${l}`], t('Subject')); row[`body_${l}`] = str(b[`body_${l}`], t('Text'), { max: 3000 }).replace(/\r/g, ''); }
    db.set(`msg_${kind}`, JSON.stringify(on ? row : { ...row, since: '', from: 0 })); res.redirect('/messages/settings');
  });
  app.post('/messages/test', admin, (req, res) => { const to = str(req.body.to, t('Email')); if (!ready().email || !isEmail(to)) throw new UserError(t('The email address is not valid')); const id = db.insert('outbox', { channel: 'email', kind: 'test', user_id: req.user.id, addr: to, subject: t('Test message from {0}', req.s.name), body: t('If you can read this, emails from your system work.'), by_id: req.user.id, at: req.now }); app.locals.tick?.(); res.redirect(`/outbox/${id}`); });
}
