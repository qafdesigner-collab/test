import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, STAGES, STATUS } from './util.js';
import { field, input, numInput, select, area, table, n, money, cash, orderNo, post } from './layout.js';
import { handOver, linesOf, notePage, newClaim, countsOf, dnNo } from './delivery.js';
import { designsOf, designsOfOrder, size } from './designs.js';
import { artworkOf } from './work.js';
import { artAnswerForm, answerAlone } from './artwork.js';
import { filesOf, logoOf, logoImg, thumb, uploadForm, fileCard } from './files.js';
import { quotePaper, quoteAnswerForm, answerQuote, stateOf, STATES } from './quotations.js';
import { quoteNo, itemsOf } from './jobs.js';
import { billPage, keyField, readKey, PAID, stateOf as billState } from './invoices.js';
import { settle } from './settle.js';
import { statementPage } from './parties.js';
import { talk, say, markRead } from './inbox.js';

/* What a customer sees after signing in: only their own jobs, papers and messages. Every page looks its record up together with the customer's number,
   so another customer's address in the browser finds nothing. No costs, dies or staff names; prices only for logins that may see them. */
export const portalUsers = (db, party, money = false) => db.all("SELECT id, name, lang FROM users WHERE party_id=? AND role='customer' AND active=1 AND (?=0 OR money=1)", party, money ? 1 : 0);
const OPEN = /^\/(portal(\/[a-z-]+(\/\d+(\/[a-z]+)?)?)?|files\/\d+)\/?$/, WRITE = /^\/(portal\/[a-z-]+(\/\d+(\/[a-z]+)?)?|upload\/(request|complaint)\/\d+)\/?$/;
const ASKED = { new: 'We have received it', contacted: 'We are looking at it', pricing: 'We are working on the price', quoted: 'We are working on the price', won: 'Ordered', lost: 'Closed' };
export const PORTAL_WORDS = Object.values(ASKED);
const none = () => { throw new UserError(t('Record not found'), 404); };

export function portalRoutes(app, db) {
  app.use((req, res, next) => {
    if (req.user.role !== 'customer') return req.path.startsWith('/portal') ? res.redirect('/') : next();
    return (OPEN.test(req.path) && ['GET', 'HEAD'].includes(req.method)) || (WRITE.test(req.path) && req.method === 'POST') ? next() : res.redirect('/portal');
  });
  const paid = (req, res, next) => next(req.user.money ? undefined : new UserError(t('You do not have permission for this page'), 403));
  const mine = (req, table, id, column = 'customer_id') => db.get(`SELECT * FROM ${table} WHERE id=? AND ${column}=?`, Number(id), req.user.party_id) ?? none();
  const jobOf = req => { const o = mine(req, 'orders', req.params.id); return o.status === 'cancelled' ? none() : o; };
  const keys = Object.keys(STAGES), shown = a => Boolean(a?.sent_at);
  const track = o => { const at = keys.indexOf(o.status); return at < 0 ? html`<p><span class="badge">${t(STATUS[o.status])}</span></p>` : html`<ol class="track">${keys.map((s, i) => html`<li class="c-${s} ${i <= at ? 'done' : ''}" ${i === at && html`aria-current="step"`}>${t(STAGES[s])}</li>`)}</ol>`; };
  const trips = o => db.all("SELECT d.*, SUM(l.qty) qty FROM deliveries d JOIN delivery_lines l ON l.delivery_id=d.id WHERE l.order_id=? AND d.status<>'cancelled' GROUP BY d.id ORDER BY d.id", o.id);
  const tripLine = d => html`<p class="sent"><b>${n(d.qty)} ${t('pcs')}</b> ${{ planned: t('planned for {0}', d.date), out: t('on the way'), delivered: t('delivered on {0}', d.got_at?.slice(0, 10)) }[d.status]} <a href="/portal/deliveries/${d.id}">${t('Delivery note')}</a> ${d.status === 'out' && post(`/portal/received/${d.id}`, t('I have received it'), { cls: 'btn small', confirm: t('Did you receive these goods?') })}</p>`;
  const mockups = d => filesOf(db, 'mockup', d.id).map(f => thumb(f));
  const card = o => html`<section class="card"><div class="head"><div><h3><a href="/portal/jobs/${o.id}">${o.title}</a></h3><p class="sub">${n(orderNo(o.id))} ${o.due && html`${t('· Due')} ${n(o.due)}`}</p></div></div>${track(o)}${trips(o).map(tripLine)}</section>`;
  // Every version that was sent. Only the newest one of an order can still be answered.
  const quotes = req => db.all('SELECT * FROM quotations q WHERE (sent_at IS NOT NULL OR accepted_at IS NOT NULL) AND EXISTS(SELECT 1 FROM orders WHERE so_id=q.so_id AND customer_id=?) ORDER BY q.id DESC', req.user.party_id).map(q => ({ ...q, st: stateOf(db, req.s, q, req.today) }));
  const label = st => ['sent', 'accepted', 'refused', 'expired'].includes(st) ? { sent: t('Waiting for your answer'), accepted: t('You agreed'), refused: t('You said no'), expired: t(STATES.expired) }[st] : t('No longer valid');

  // The customer says that a delivery has come.
  app.post('/portal/received/:id', (req, res) => {
    db.tx(() => {
      const d = mine(req, 'deliveries', req.params.id);
      if (d.status === 'out') handOver(db, req, { ...d, lines: linesOf(db, d.id) }, req.user.name, t('Confirmed by the customer'));
    });
    res.redirect('/portal');
  });
  app.get('/portal', (req, res) => {
    const p = db.get('SELECT * FROM parties WHERE id=?', req.user.party_id), jobs = db.all("SELECT * FROM orders WHERE customer_id=? AND status<>'cancelled' ORDER BY status='delivered', id DESC LIMIT 12", p.id), art = db.all("SELECT * FROM orders WHERE customer_id=? AND status='design' ORDER BY due='', due", p.id).filter(o => { const a = artworkOf(db, o.id); return shown(a) && !a.answer; });
    const open = req.user.money ? quotes(req).filter(q => q.st === 'sent') : [], coming = db.all("SELECT * FROM deliveries WHERE customer_id=? AND status='out' ORDER BY id", p.id), unread = db.get('SELECT COUNT(*) v FROM messages WHERE party_id=? AND from_customer=0 AND seen_at IS NULL', p.id).v;
    const todo = (text, sub, button) => html`<article class="todo"><div><b>${text}</b><br><span class="sub">${sub}</span></div><div class="do">${button}</div></article>`, waits = open.length + art.length + coming.length + unread;
    res.page(p.name, html`<div class="profile">${logoImg(logoOf(db, p.id))}<div><h1>${t('Hello, {0}', p.name)}</h1></div></div>
      <div class="actions wrap"><a class="btn" href="/portal/ask">${t('Ask for a price')}</a>${req.user.money === 1 && html`<a class="btn ghost" href="/portal/invoices">${t('Invoices and statement')}</a>`}<a class="btn ghost" href="/portal/messages">${t('Write to us')}</a></div>
      ${waits > 0 && html`<section><h2>${t('Waiting for you')} <span class="count">${n(waits)}</span></h2>${open.map(q => todo(t('Quotation {0}', quoteNo(q)), html`${cash(req, q.total)}${q.valid_until && html` · ${t('Valid until')} ${n(q.valid_until)}`}`, html`<a class="btn" href="/portal/quotations/${q.id}">${t('Read and answer')}</a>`))}
        ${art.map(o => todo(o.title, t('Please look at the artwork. We print only after you agree.'), html`<a class="btn" href="/portal/jobs/${o.id}#artwork">${t('Look at the artwork and answer')}</a>`))}${coming.map(d => todo(t('A delivery is on the way'), html`${n(dnNo(d.id))}`, post(`/portal/received/${d.id}`, t('I have received it'), { cls: 'btn', confirm: t('Did you receive these goods?') })))}${unread > 0 && todo(t('New messages: {0}', unread), t('From the press'), html`<a class="btn" href="/portal/messages">${t('Read')}</a>`)}</section>`}
      <h2>${t('Your jobs')}</h2>${jobs.map(card)}${jobs.length ? html`<p><a href="/portal/jobs">${t('See all jobs')}</a></p>` : html`<p class="empty">${t('No jobs')}</p>`}
      <h2>${t('Made for you')}</h2><div class="gallery">${designsOf(db, p.id).slice(0, 24).map(d => html`<figure class="file">${mockups(d)}<figcaption>${d.title}<br><span class="sub">${t(d.kind)} ${size(d)}</span></figcaption></figure>`)}</div>`);
  });

  // ---- jobs ----
  app.get('/portal/jobs', (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page) || 1), rows = db.all("SELECT * FROM orders WHERE customer_id=? AND status<>'cancelled' ORDER BY id DESC LIMIT 26 OFFSET ?", req.user.party_id, (page - 1) * 25), more = rows.length > 25; if (more) rows.pop();
    res.page(t('Your jobs'), html`<h1>${t('Your jobs')}</h1>${table([t('No.'), t('Job'), t('Date'), t('Due'), t('Status')], rows.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/portal/jobs/${o.id}">${o.title}</a></td><td>${n(o.date)}</td><td>${n(o.due)}</td><td><span class="badge s-${o.status}">${t(STATUS[o.status])}</span></td></tr>`), t('No jobs'))}
      <p class="pager">${page > 1 && html`<a href="?page=${page - 1}">${t('Newer')}</a>`}${more && html`<a href="?page=${page + 1}">${t('Older')}</a>`}</p>`);
  });
  app.get('/portal/jobs/:id', (req, res) => {
    const o = jobOf(req), a = artworkOf(db, o.id), items = itemsOf(db, o.id), claims = db.all('SELECT * FROM complaints WHERE order_id=? AND user_id IN (SELECT id FROM users WHERE party_id=?) ORDER BY id DESC', o.id, req.user.party_id), got = countsOf(db, o).filter(c => c.delivered > 0 || (o.status === 'delivered' && !c.sent));
    const past = [[o.date, t('Ordered')], ...db.all('SELECT * FROM status_log WHERE order_id=? AND status<>\'quote\' ORDER BY id', o.id).filter(x => STAGES[x.status]).map(x => [x.at, t(STAGES[x.status])]), ...db.all('SELECT * FROM artworks WHERE order_id=? AND sent_at IS NOT NULL', o.id).flatMap(x => [[x.sent_at, t('Artwork version {0} sent to you', x.no)], ...x.answer ? [[x.answer_at, x.answer === 'yes' ? t('You agreed to the artwork') : t('You asked for changes')]] : []]), ...trips(o).filter(d => d.left_at).map(d => [d.left_at, t('{0} pieces left our press', d.qty.toLocaleString('en-US'))])].sort((x, y) => x[0] < y[0] ? 1 : -1);
    res.page(o.title, html`<div class="head"><div><h1>${o.title}</h1><p class="sub">${n(orderNo(o.id))} · ${n(o.date)}${o.due && html` · ${t('Due')} ${n(o.due)}`}</p></div>${['delivered', 'ready'].includes(o.status) && post(`/portal/jobs/${o.id}/again`, t('Order again'), { cls: 'btn', confirm: t('Send us a request for the same job again?') })}</div>${track(o)}
      ${items.length > 0 && html`<section class="card"><h2>${t('What we make')}</h2><ul class="list">${items.map(i => html`<li>${i.description} <span>${n(i.qty)} ${t('pcs')}</span></li>`)}</ul></section>`}
      ${shown(a) && o.status !== 'quote' && html`<section class="card" id="artwork"><h2>${t('Artwork')}</h2><p>${t('Please look at the artwork carefully: words, numbers, colours and size. We print exactly this file.')}</p>${artAnswerForm(db, a, `/files/${a.file_id}`, `/portal/jobs/${o.id}/artwork`, req.user.name)}</section>`}
      ${trips(o).length > 0 && html`<section class="card"><h2>${t('Deliveries')}</h2>${trips(o).map(tripLine)}</section>`}
      ${designsOfOrder(db, o.id).length > 0 && html`<section class="card"><h2>${t('Mockups')}</h2><div class="gallery">${designsOfOrder(db, o.id).map(mockups)}</div></section>`}
      <section class="card"><h2>${t('What happened so far')}</h2><ul class="list">${past.map(([d, x]) => html`<li>${x} <span>${n(d)}</span></li>`)}</ul></section>
      ${(got.length > 0 || claims.length > 0) && html`<section class="card"><h2>${t('Something wrong with the goods?')}</h2>${claims.length > 0 && html`<ul class="list">${claims.map(c => html`<li><a href="/portal/complaints/${c.id}">${c.reason}</a> <span>${n(c.at.slice(0, 10))} · ${c.status === 'open' ? t('We are looking at it') : t('Answered')}</span></li>`)}</ul>`}
        ${got.length > 0 && html`<form method="post" action="/portal/jobs/${o.id}/complaint">${keyField()}<div class="grid">${field(t('Item'), select('item', got.map(c => [c.item.id, c.item.description])))}</div>${field(t('What is wrong'), area('reason'), t('You can add photos in the next step'))}<button class="btn ghost">${t('Tell us')}</button></form>`}</section>`}`);
  });
  app.post('/portal/jobs/:id/artwork', (req, res) => {
    db.tx(() => { const o = jobOf(req), a = artworkOf(db, o.id); if (!shown(a) || o.status === 'quote') none(); answerAlone(db, req, a, o, 'portal'); });
    res.redirect(`/portal/jobs/${req.params.id}`);
  });
  app.post('/portal/jobs/:id/complaint', (req, res) => {
    const id = db.tx(() => {
      const o = jobOf(req), key = readKey(req.body), same = key && db.get('SELECT c.id FROM complaints c JOIN orders o ON o.id=c.order_id WHERE c.key=? AND o.customer_id=?', key, req.user.party_id); if (same) return same.id;
      few('complaints', req, 20); return newClaim(db, req, o, 'complaint');
    });
    res.redirect(`/portal/complaints/${id}`);
  });
  app.get('/portal/complaints/:id', (req, res) => {
    const c = db.get('SELECT c.*, o.title job, i.description item FROM complaints c JOIN orders o ON o.id=c.order_id LEFT JOIN items i ON i.id=c.item_id JOIN users u ON u.id=c.user_id WHERE c.id=? AND o.customer_id=? AND u.party_id=o.customer_id', req.params.id, req.user.party_id) ?? none(), files = filesOf(db, 'complaint', c.id).filter(f => db.get('SELECT 1 FROM users WHERE id=? AND party_id=?', f.user_id, req.user.party_id));
    res.page(t('Your complaint'), html`<h1>${t('Your complaint')}</h1><section class="card"><p><a href="/portal/jobs/${c.order_id}">${c.job}</a> · ${c.item}</p><p class="pre">${c.reason}</p><p class="sub">${n(c.at)}</p><p><b>${c.status === 'open' ? t('We are looking at it') : t('Answered')}</b>${c.status !== 'open' && html` · <a href="/portal/messages">${t('Write to us')}</a>`}</p></section>
      <section class="card"><h2>${t('Photos')}</h2>${files.length > 0 && html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>`}${c.status === 'open' && uploadForm(req, 'complaint', c.id)}</section>`);
  });
  app.get('/portal/deliveries/:id', (req, res) => { const d = mine(req, 'deliveries', req.params.id); if (d.status === 'cancelled') none(); notePage(db, req, res, { ...d, customer: db.get('SELECT name v FROM parties WHERE id=?', d.customer_id).v, to: JSON.parse(d.place), lines: linesOf(db, d.id) }, '/portal'); });

  // ---- asking for a price ----
  // Nobody can fill our lists from a login: a few per day are plenty.
  const few = (table, req, max) => { if (db.get(`SELECT COUNT(*) v FROM ${table} WHERE user_id IN (SELECT id FROM users WHERE party_id=?) AND at>=?`, req.user.party_id, req.today).v >= max) throw new UserError(t('That is a lot for one day. Please call us.'), 429); };
  const request = (req, row, key) => {
    const same = key && db.get('SELECT id FROM leads WHERE key=? AND customer_id=?', key, req.user.party_id); if (same) return same.id;
    few('leads', req, 20);
    const p = db.get('SELECT * FROM parties WHERE id=?', req.user.party_id);
    return db.insert('leads', { name: p.name, person: req.user.name === p.name ? '' : req.user.name, phone: p.phone, email: p.email, source: 'Customer login', salesman_id: p.salesman_id, customer_id: p.id, user_id: req.user.id, created: req.today, at: req.now, key, ...row });
  };
  app.get('/portal/ask', (req, res) => {
    const list = db.all('SELECT l.* FROM leads l JOIN users u ON u.id=l.user_id WHERE l.customer_id=? AND u.party_id=l.customer_id ORDER BY l.id DESC LIMIT 50', req.user.party_id);
    res.page(t('Ask for a price'), html`<h1>${t('Ask for a price')}</h1><form method="post" action="/portal/ask" class="card">${keyField()}${field(t('What do you need?'), input('title', '', { required: true, placeholder: t('Example: 5,000 sweet boxes') }))}<div class="grid">${field(t('How many?'), numInput('qty'), t('if you know'))}${field(t('Size'), input('size', '', { placeholder: '20 × 15 × 8 cm' }), t('if you know'))}${field(t('When do you need it?'), input('due', '', { type: 'date' }), t('if you know'))}</div>${field(t('Anything else we should know?'), area('notes'))}<button class="btn big">${t('Next: add files')}</button></form>
      ${list.length > 0 && html`<h2>${t('What you asked for')}</h2>${table([t('Date'), t('What do you need?'), t('Status')], list.map(l => html`<tr><td>${n(l.created)}</td><td><a href="/portal/requests/${l.id}">${l.title}</a></td><td>${t(ASKED[l.stage])}</td></tr>`), '')}`}`);
  });
  app.post('/portal/ask', (req, res) => {
    const b = req.body, opt = (k, l, max) => str(b[k], l, { required: false, max }), qty = num(b.qty, t('How many?'), { empty: 0 }), due = date(b.due, t('When do you need it?'), { required: false });
    const notes = [qty > 0 && `${t('How many?')} ${qty.toLocaleString('en-US')}`, b.size && `${t('Size')}: ${opt('size', t('Size'))}`, due && `${t('When do you need it?')} ${due}`, opt('notes', t('Notes'), 1500)].filter(Boolean).join('\n');
    res.redirect(`/portal/requests/${db.tx(() => request(req, { title: str(b.title, t('What do you need?')), notes }, readKey(b)))}`);
  });
  app.post('/portal/jobs/:id/again', (req, res) => {
    const id = db.tx(() => {
      const o = jobOf(req); if (!['ready', 'delivered'].includes(o.status)) throw new UserError(t('This is not possible now: {0}', t(STATUS[o.status])));
      const open = db.get("SELECT id FROM leads WHERE order_id=? AND customer_id=? AND so_id IS NULL AND stage NOT IN ('won','lost')", o.id, req.user.party_id);
      return open?.id ?? request(req, { title: t('Again: {0}', o.title).slice(0, 200), order_id: o.id }, null);
    });
    res.redirect(`/portal/requests/${id}`);
  });
  app.get('/portal/requests/:id', (req, res) => {
    const l = db.get('SELECT l.* FROM leads l JOIN users u ON u.id=l.user_id WHERE l.id=? AND l.customer_id=? AND u.party_id=l.customer_id', req.params.id, req.user.party_id) ?? none(), files = filesOf(db, 'request', l.id).filter(f => db.get('SELECT 1 FROM users WHERE id=? AND party_id=?', f.user_id, req.user.party_id));
    res.page(l.title, html`<h1>${l.title}</h1><p class="stamp ok">${t(ASKED[l.stage])}</p>${l.notes && html`<p class="card pre">${l.notes}</p>`}
      <section class="card"><h2>${t('Files')}</h2><p class="sub">${t('Drawings, logos or photos help us to give you the right price.')}</p>${files.length > 0 && html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>`}${!['won', 'lost'].includes(l.stage) && uploadForm(req, 'request', l.id)}</section><a class="btn" href="/portal">${t('Finished')}</a>`);
  });

  // ---- quotations, invoices, statement ----
  app.get('/portal/quotations', paid, (req, res) => res.page(t('Quotations'), html`<h1>${t('Quotations')}</h1>${table([t('No.'), t('Date'), t('For'), t('Total'), t('Valid until'), t('Status')], quotes(req).slice(0, 200).map(q => html`<tr><td><a href="/portal/quotations/${q.id}">${n(quoteNo(q))}</a></td><td>${n(q.at.slice(0, 10))}</td><td>${JSON.parse(q.data).jobs.map(j => j.title).join(', ')}</td><td>${money(req, q.total)}</td><td>${n(q.valid_until)}</td><td>${q.st === 'sent' ? html`<b>${label(q.st)}</b>` : label(q.st)}</td></tr>`), t('No quotations yet'))}`));
  const quoteOf = req => quotes(req).find(q => q.id === Number(req.params.id)) ?? none();
  app.get('/portal/quotations/:id', paid, (req, res) => {
    const q = quoteOf(req), live = ['sent', 'accepted', 'refused'].includes(q.st);
    res.page(`${t('Quotation')} ${quoteNo(q)}`, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a href="/portal/quotations">${t('Back')}</a></div>${!live && html`<p class="stamp">${label(q.st)}</p>`}${quotePaper(db, req, q)}${live && quoteAnswerForm(q, q.st, req.user.name)}`, { print: true });
  });
  app.post('/portal/quotations/:id', paid, (req, res) => { db.tx(() => answerQuote(db, req, quoteOf(req), 'portal')); res.redirect(`/portal/quotations/${req.params.id}`); });
  app.get('/portal/invoices', paid, (req, res) => {
    const st = settle(db, req.user.party_id), books = new Map(st.invoices.map(v => [v.id, v])), rows = db.all('SELECT * FROM invoices WHERE customer_id=? ORDER BY id DESC LIMIT 300', req.user.party_id).map(r => { const v = books.get(r.id) ?? { ...r, open: 0, due: r.date, credited: 0 }; return { ...r, open: v.open, due: v.due, st: billState({ ...r, open: v.open, due: v.due, credited: v.credited }, req.today) }; });
    res.page(t('Invoices'), html`<div class="head"><h1>${t('Invoices')}</h1><a class="btn ghost" href="/portal/statement">${t('Account statement')}</a></div><dl class="facts"><div><dt>${st.balance < 0 ? t('You have paid in advance') : t('You owe us')}</dt><dd>${cash(req, Math.abs(st.balance))}</dd></div></dl>
      ${table([t('No.'), t('Date'), t('Total'), t('Remaining'), t('Payment due'), t('Status')], rows.map(r => html`<tr class="${r.void_date ? 'void' : ''}"><td><a href="/portal/invoices/${r.id}">${n(r.no)}</a></td><td>${n(r.date)}</td><td>${money(req, r.total)}</td><td>${r.open > 0 && money(req, r.open)}</td><td class="${r.st === 'late' ? 'late' : ''}">${r.open > 0 && n(r.due)}</td><td><span class="badge p-${r.st}">${t(PAID[r.st])}</span></td></tr>`), t('No invoices here'))}`);
  });
  app.get('/portal/invoices/:id', paid, (req, res) => billPage(db, req, res, mine(req, 'invoices', req.params.id), { back: '/portal/invoices' }));
  app.get('/portal/credit-notes/:id', paid, (req, res) => { const c = mine(req, 'credit_notes', req.params.id), v = mine(req, 'invoices', c.invoice_id); billPage(db, req, res, v, { back: `/portal/invoices/${v.id}`, credit: c }); });
  app.get('/portal/statement', paid, (req, res) => statementPage(db, req, res, db.get('SELECT * FROM parties WHERE id=?', req.user.party_id), '/portal/invoices'));

  // ---- messages ----
  app.get('/portal/messages', (req, res) => { markRead(db, req.user.party_id, 0, req.now); res.page(t('Messages'), html`<h1>${t('Messages')}</h1>${talk(db, req, req.user.party_id, '/portal/messages')}`); });
  app.post('/portal/messages', (req, res) => { db.tx(() => { few('messages', req, 50); say(db, req, req.user.party_id, 1); }); res.redirect('/portal/messages'); });
}
