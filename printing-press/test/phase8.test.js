// Phase 8: customer login, alerts, messages, reports, dashboard and the connection for other programs. All people and amounts are invented.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as tcp } from 'node:net';
import { createServer as http } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { report, unposted } from '../src/ledger.js';
import { runReport, REPORTS } from '../src/reports.js';
import { capsOf } from '../src/util.js';
import { scan, noticeText } from '../src/notices.js';
import { fill, waNumber } from '../src/messages.js';
import { ticks } from '../src/charts.js';

const dir = mkdtempSync(join(tmpdir(), 'press8-')), db = openDb(join(dir, 'p.db')), who = {}, x = { a: '1' }, SECRET = 'smtp-Secret-1', TOKEN = 'wa-Token-2';
let server, base, app, mail, wa, mails = [], how = 'ok', was = [], waSays = () => [200, { messages: [{ id: 'wamid.1' }] }];
class Client {
  async req(path, body, more = {}) {
    const form = body instanceof FormData, r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && (form ? body : new URLSearchParams(body)), headers: { cookie: this.cookie ?? '', ...more } });
    const c = r.headers.getSetCookie().find(v => v.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text(), head: r.headers };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  async no(status, path, body, says) { const r = await this.req(path, body); assert.equal(r.status, status, path); if (says) assert.match(r.text, says); return r; }
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(), now = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dubai', dateStyle: 'short', timeStyle: 'short' }).format(), plus = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const last = t => db.get(`SELECT * FROM ${t} ORDER BY id DESC LIMIT 1`), uid = n => db.get('SELECT id FROM users WHERE username=?', n).id, party = n => db.get('SELECT id FROM parties WHERE name=?', n).id, key = () => randomUUID(), S = () => ({ ...db.settings(), dec: 2 });
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]), file = (name = 'art.png', b = PNG) => { const f = new FormData(); f.append('file', new Blob([b]), name); return f; };
const TICKS = Object.fromEntries(['size', 'bleed', 'resolution', 'colours', 'fonts', 'overprint'].map(k => [`c_${k}`, '1']));
async function job(title, { customer = 'Alpha', price = 1000, agree = true, ...more } = {}) {
  const p = (await who.desk.ok('/orders/new', { customer_id: party(customer), title, designer_id: uid('des'), ...more })).to;
  await who.desk.ok(`${p}/items/new`, { type: 'other', description: title, qty: '1000', price: String(price), unitCost: '0.77', margin: '0' });
  if (agree) await who.desk.ok(`${p}/agreed`, x); return Number(p.split('/').at(-1));
}
const quote = async id => { const so = db.get('SELECT so_id v FROM orders WHERE id=?', id).v; await who.desk.ok(`/sales-orders/${so}/quotation`, x); return last('quotations').id; };
const artwork = async id => { await who.des.ok(`/upload/artwork/${id}`, file()); const a = last('artworks').id; await who.des.ok(`/artworks/${a}/check`, TICKS); return a; };
const news = (u, kind) => db.all('SELECT * FROM notices WHERE user_id=? AND over=0 AND kind=? ORDER BY id', uid(u), kind).map(r => ({ ...r, text: noticeText(JSON.parse(r.info)) }));
const look = () => scan(db, { today: today(), now: now() }), box = where => db.all(`SELECT * FROM outbox WHERE ${where} ORDER BY id`);
const as = u => { const r = db.get('SELECT * FROM users WHERE username=?', u); return { user: { ...r, caps: capsOf(db, r.role) }, s: S(), today: today() }; };

before(async () => {
  // A small mail server: enough of the protocol to take a message, refuse it, or hang up in the middle.
  mail = tcp(s => { let data = false, text = ''; s.on('error', () => {}); s.write('220 test\r\n'); s.on('data', d => { for (const l of d.toString().split(/(?<=\r\n)/)) {
    if (data) { text += l; if (l === '.\r\n') { data = false; if (how === 'hangup') return s.destroy(); mails.push(text); s.write('250 kept\r\n'); } continue; }
    if (/^EHLO/i.test(l)) s.write('250-test\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH/i.test(l)) s.write(how === 'badpass' ? `535 wrong ${SECRET}\r\n` : '235 ok\r\n'); else if (/^RCPT/i.test(l)) s.write(how === 'later' ? '451 try later\r\n' : how === 'never' ? '550 no such person\r\n' : '250 ok\r\n'); else if (/^DATA/i.test(l)) { data = true; text = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else s.write('250 ok\r\n');
  } }); }); await new Promise(r => mail.listen(0, '127.0.0.1', r));
  wa = http((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { was.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); const [status, answer] = waSays(); if (!status) return res.destroy(); res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer)); }); }); await new Promise(r => wa.listen(0, '127.0.0.1', r));
  const env = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mail.address().port), SMTP_USER: 'u', SMTP_PASS: SECRET, SMTP_PLAIN: '1', MAIL_FROM: 'Press <press@example.com>', WHATSAPP_TOKEN: TOKEN, WHATSAPP_PHONE_ID: '555', WHATSAPP_URL: `http://127.0.0.1:${wa.address().port}` };
  app = createApp(db, { setupCode: '1', filesDir: join(dir, 'files'), env }); await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`; const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  await a.ok('/branches', { name: 'Second' }); const second = last('branches').id;
  for (const [u, role, more] of [['manager', 'manager'], ['desk', 'orders'], ['des', 'designer'], ['des2', 'designer'], ['prod', 'production'], ['sup', 'supervisor'], ['sales', 'sales'], ['sales2', 'sales'], ['acc', 'accountant'], ['store', 'storekeeper'], ['hr', 'hr'], ['driver', 'driver'], ['far', 'manager', { branch_id: second }]]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role, ...more }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const [name, more] of [['Alpha', { email: 'alpha@example.com', msg_email: '1', msg_whatsapp: '1' }], ['Beta', { email: 'beta@example.com' }], ['Arabia', { email: 'ar@example.com', msg_email: '1', lang: 'ar' }]]) await a.ok('/customers', { name, phone: '050 123 4567', address: 'Street 1', city: 'Dubai', emirate: 'DXB', tax_no: '100000000000003', kind_customer: '1', ...more });
  for (const p of ['Alpha', 'Beta', 'Arabia']) db.run("UPDATE parties SET email=?, phone='050 123 4567' WHERE name=?", `${p.toLowerCase()}@example.com`, p);
  db.run("UPDATE parties SET msg_email=1, msg_whatsapp=1 WHERE name='Alpha'"); db.run("UPDATE parties SET msg_email=1, lang='ar' WHERE name='Arabia'"); db.run("UPDATE parties SET salesman_id=? WHERE name='Alpha'", uid('sales'));
  await a.ok('/settings', { name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', address: 'Road 1', tax_no: '100000000000003' });
  await a.ok('/einvoices/settings', { e_licence: '123', e_authority: 'DET', e_city: 'Dubai', e_emirate: 'DXB', e_terms: '0' });
  for (const [u, p, money] of [['cust', 'Alpha', '1'], ['plain', 'Alpha'], ['other', 'Beta', '1']]) { await a.ok(`/customers/${party(p)}/logins`, { username: u, password: 'longpass1', ...money ? { money } : {} }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  await a.ok('/stock', { name: 'Board', form: 'sheet', gsm: '300', width: '70', height: '100', qty: '1000', cost: '1' });
  await a.ok('/machines', { name: 'Press 1', kind: 'Offset press', status: 'working', speed: '5000', hour_rate: '120', hours_day: '8' });
  who.guest = new Client();
});
after(() => { server.close(); server.closeAllConnections(); mail.close(); wa.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('a customer answers quotation and artwork in the login; another customer finds nothing', async () => {
  const id = await job('Gift box', { agree: false }), q = await quote(id), url = `/portal/quotations/${q}`;
  await who.cust.no(404, url); assert.doesNotMatch((await who.cust.ok('/portal')).text, /Q-/); // not sent yet
  await who.desk.ok(`/quotations/${q}/sent`, { how: 'portal' }); const page = (await who.cust.ok(url)).text; assert.match(page, /Gift box/); assert.match(page, /1,050\.00/); assert.doesNotMatch(page, /770|0\.77|Cost/);
  assert.match((await who.cust.ok('/portal')).text, new RegExp(url));
  for (const u of ['other', 'plain']) for (const body of [undefined, { answer: 'yes', name: 'Thief' }]) await who[u].no(u === 'other' ? 404 : 403, url, body); assert.equal(last('quotations').accepted_at, null);
  assert.doesNotMatch((await who.plain.ok('/portal')).text.replace(/<head>.*?<\/head>/s, ''), /Q-\d|1,050|Quotations|Statement/);
  await who.cust.no(400, url, { answer: 'yes' }); await who.cust.ok(url, { answer: 'yes', name: 'Aisha' }); await who.cust.ok(url, { answer: 'no', name: 'Aisha' });
  const row = last('quotations'); assert.deepEqual([row.accepted_how, row.accepted_name, row.refused_at], ['portal', 'Aisha', null]);
  // A person of the press cannot pretend that the customer pressed the button.
  const two = await quote(await job('Other box', { agree: false })); await who.desk.no(400, `/quotations/${two}/accept`, { how: 'portal', name: 'X' });
  const mine = await job('Art job'), a = await artwork(mine); await who.cust.no(404, `/portal/jobs/${mine}/artwork`, { answer: 'yes', name: 'A' }); await who.cust.no(404, `/files/${last('files').id}`);
  await who.desk.ok(`/artworks/${a}/sent`, { how: 'portal' }); const f = db.get('SELECT file_id v FROM artworks WHERE id=?', a).v; await who.cust.ok(`/files/${f}`); await who.other.no(404, `/files/${f}`); await who.other.no(404, `/portal/jobs/${mine}`); await who.other.no(404, `/portal/jobs/${mine}/artwork`, { answer: 'yes', name: 'Thief' });
  await who.cust.no(400, `/portal/jobs/${mine}/artwork`, { answer: 'changes', name: 'A' }); await who.cust.ok(`/portal/jobs/${mine}/artwork`, { answer: 'yes', name: 'Aisha' }); assert.deepEqual([last('artworks').answer, last('artworks').answer_how], ['yes', 'portal']);
  await who.des.ok(`/upload/source/${mine}`, file('work.ai', Buffer.from('%!PS secret'))); await who.cust.no(404, `/files/${last('files').id}`); // the working file stays inside
});

test('requests, files, messages, complaints and the same job again', async () => {
  const k = key(); const to = (await who.cust.ok('/portal/ask', { title: '5,000 bags', qty: '5000', notes: 'Matt', key: k })).to; assert.equal((await who.cust.ok('/portal/ask', { title: '5,000 bags', key: k })).to, to); // pressed twice
  const l = last('leads'); assert.deepEqual([l.customer_id, l.source, l.salesman_id], [party('Alpha'), 'Customer login', uid('sales')]); assert.match(l.notes, /5,000/);
  const up = (await who.cust.ok(`/upload/request/${l.id}`, file('logo.ai', Buffer.from('%!PS drawing')))).to; assert.equal(up, to); const f = last('files').id; await who.cust.ok(`/files/${f}`); await who.other.no(404, `/files/${f}`); await who.sales.ok(`/files/${f}`); await who.sales2.no(404, `/files/${f}`); await who.prod.no(403, `/files/${f}`);
  await who.other.no(404, to); await who.other.no(404, `/upload/request/${l.id}`, file()); await who.cust.no(302, `/upload/mockup/1`, file()); assert.match((await who.sales.ok(`/leads/${l.id}`)).text, /logo\.ai/);
  await who.cust.no(400, `/upload/request/${l.id}`, file('x.exe', Buffer.from('MZ')));
  await who.cust.ok('/portal/messages', { text: 'Hello <b>press</b>', key: key() }); assert.match((await who.sales.ok(`/inbox/${party('Alpha')}`)).text, /Hello &#60;b&#62;/); await who.sales2.no(404, `/inbox/${party('Alpha')}`); await who.prod.no(403, '/inbox');
  await who.sales.ok(`/inbox/${party('Alpha')}`, { text: 'We call you', key: key() }); const talk = (await who.plain.ok('/portal/messages')).text; assert.match(talk, /We call you/); assert.doesNotMatch(talk, /sales ·/); assert.doesNotMatch((await who.other.ok('/portal/messages')).text, /We call you/);
  const id = await job('Cards'); await who.cust.no(400, `/portal/jobs/${id}/again`, x); await who.cust.no(400, `/portal/jobs/${id}/complaint`, { item: db.get('SELECT id FROM items WHERE order_id=?', id).id, reason: 'Bad' });
  db.run("UPDATE orders SET status='delivered' WHERE id=?", id); db.insert('status_log', { order_id: id, status: 'delivered', user_id: 1, at: now() });
  const again = (await who.cust.ok(`/portal/jobs/${id}/again`, x)).to; assert.equal((await who.cust.ok(`/portal/jobs/${id}/again`, x)).to, again); await who.other.no(404, `/portal/jobs/${id}/again`, x);
  const lead = last('leads'); assert.equal(lead.order_id, id); const so = db.get('SELECT so_id v FROM orders WHERE id=?', id).v, made = (await who.desk.ok(`/sales-orders/${so}/repeat`, { job: id, lead: lead.id })).to; assert.ok(db.get('SELECT so_id v FROM leads WHERE id=?', lead.id).v); assert.ok((await who.desk.ok(`/sales-orders/${so}/repeat`, { job: id, lead: lead.id })).to !== made); assert.equal(db.get("SELECT COUNT(*) v FROM orders WHERE title='Cards'").v, 2, 'one copy only');
  const item = db.get('SELECT id FROM items WHERE order_id=?', id).id, ck = key(), c = (await who.cust.ok(`/portal/jobs/${id}/complaint`, { item, reason: 'Colour is wrong', key: ck })).to; assert.equal((await who.cust.ok(`/portal/jobs/${id}/complaint`, { item, reason: 'Colour is wrong', key: ck })).to, c);
  await who.other.no(404, c); await who.other.no(404, `/portal/jobs/${id}/complaint`, { item, reason: 'x' }); await who.cust.ok(`/upload/complaint/${last('complaints').id}`, file('photo.png')); await who.other.no(404, `/files/${last('files').id}`); await who.other.no(404, `/upload/complaint/${last('complaints').id}`, file());
});

test('invoices, notes and statement: only with the permission, only their own', async () => {
  const id = await job('Bill me', { price: 2000 }); await who.acc.ok(`/orders/${id}/invoice`, { how: 'all', key: key() }); const v = last('invoices'); await who.manager.ok(`/invoices/${v.id}/credit`, { how: 'amount', amount: '100', code: 'DL8.61.1.D', reason: 'Small fault', key: key() });
  const paths = [`/portal/invoices/${v.id}`, '/portal/invoices', '/portal/statement'], page = (await who.cust.ok(paths[0])).text; assert.match(page, /2,100\.00/); assert.doesNotMatch(page, /\/send\/|\/void|Record a payment/); assert.match((await who.cust.ok(paths[1])).text, new RegExp(paths[0])); assert.match((await who.cust.ok(paths[2])).text, /Alpha/);
  for (const p of paths) await who.plain.no(403, p); await who.other.no(404, paths[0]); assert.doesNotMatch((await who.other.ok('/portal/statement')).text, /Alpha|2,100/);
  const c = db.get('SELECT id FROM credit_notes LIMIT 1'); { await who.cust.ok(`/portal/credit-notes/${c.id}`); await who.other.no(404, `/portal/credit-notes/${c.id}`); await who.plain.no(403, `/portal/credit-notes/${c.id}`); }
  db.run("UPDATE orders SET status='ready' WHERE id=?", id); await who.desk.ok('/deliveries', { job: id, place: 'collect', date: today(), [`q_${db.get('SELECT id FROM items WHERE order_id=?', id).id}`]: '1000' });
  const d = last('deliveries'); { await who.cust.ok(`/portal/deliveries/${d.id}`); await who.plain.ok(`/portal/deliveries/${d.id}`); await who.other.no(404, `/portal/deliveries/${d.id}`); }
  // Every inside address, export and file sends a customer back to the portal or finds nothing.
  for (const p of ['/', '/reports/all', '/reports/list/sales', '/reports/list/sales/file', '/dashboard', '/notices', '/outbox', '/inbox', '/api-keys', '/messages/settings', `/send/invoice/${v.id}`, `/invoices/${v.id}`, '/customers/file', '/Portal/../orders', '/backup']) { const r = await who.cust.req(p); assert.ok(r.status === 302 && r.to === '/portal', `${p} ${r.status}`); }
  for (const p of ['/views', '/notices/seen', '/api-keys', `/send/invoice/${v.id}/email`, `/inbox/${party('Alpha')}`]) assert.equal((await who.cust.req(p, { a: 1 })).to, '/portal', p);
  await who.manager.ok(`/customers/${party('Alpha')}/logins/${uid('cust')}/money`, x); await who.cust.no(403, paths[0]); await who.manager.no(404, `/customers/${party('Beta')}/logins/${uid('cust')}/money`, x); await who.manager.no(404, `/customers/${party('Alpha')}/logins/${uid('desk')}/money`, x); await who.manager.ok(`/customers/${party('Alpha')}/logins/${uid('cust')}/money`, x);
  assert.equal((await who.desk.req('/portal/jobs')).to, '/');
});

test('alerts: right people, once, and gone when dealt with', async () => {
  look(); const late = await job('Late job', { due: plus(today(), -1) }); look(); look();
  const of = u => news(u, 'late').filter(r => r.link === `/orders/${late}`); assert.equal(of('desk').length, 1); assert.match(of('desk')[0].text, /“Late job” is late/); assert.equal(of('des').length, 1); assert.equal(of('des2').length, 0); assert.equal(of('far').length, 0, 'another branch'); assert.equal(of('store').length, 0);
  assert.equal(news('des', 'artwork').filter(r => r.link.includes(`/${late}#`)).length, 1);
  db.run('UPDATE orders SET due=? WHERE id=?', plus(today(), 20), late); look(); assert.equal(of('desk').length, 0, 'closed by itself');
  db.run('UPDATE orders SET due=? WHERE id=?', plus(today(), -1), late); look(); assert.equal(of('desk').length, 1, 'and reported again when it happens again'); db.run("UPDATE orders SET due='' WHERE id=?", late);
  // Customers.
  assert.ok(news('desk', 'customer').some(r => /agreed to quotation/.test(r.text))); assert.ok(news('des', 'customer').some(r => /approved the artwork of “Art job”/.test(r.text))); assert.ok(news('desk', 'customer').some(r => /Colour is wrong/.test(r.text))); assert.ok(news('sales', 'customer').some(r => /New request from Alpha/.test(r.text))); assert.equal(news('sales2', 'customer').length, 0);
  await who.cust.ok('/portal/messages', { text: 'Still there?', key: key() }); look(); assert.ok(news('sales', 'customer').some(r => /New message/.test(r.text))); await who.sales.ok(`/inbox/${party('Alpha')}`); look(); assert.ok(!news('sales', 'customer').some(r => /New message/.test(r.text)));
  // Stock, machine, money, papers.
  db.run("UPDATE materials SET min_qty=5000 WHERE name='Board'"); await who.sup.ok('/repairs', { machine_id: last('machines').id, kind: 'broken', starts: today(), reason: 'Belt' });
  await who.hr.ok('/staff', { name: 'Asha Demo', job: 'Printer', joined: '2020-01-01', person_no: 'A' }); await who.hr.ok(`/staff/${last('employees').id}/docs`, { kind: 'visa', number: 'V-1', expires: plus(today(), 5) });
  look(); scan(db, { today: plus(today(), 40), now: now() }); // forty days later the invoice is overdue
  assert.match(news('store', 'stock')[0].text, /Board is running low/); assert.match(news('sup', 'machine')[0].text, /Press 1 is broken down: Belt/); assert.match(news('hr', 'expiry')[0].text, /Residence visa of Asha Demo ran out/); assert.equal(news('manager', 'expiry').length, 0, 'private papers'); assert.match(news('acc', 'overdue')[0].text, /Alpha owes/); assert.equal(news('desk', 'overdue').length + news('store', 'overdue').length + news('prod', 'overdue').length, 0);
  for (const u of ['prod', 'des', 'store', 'driver']) assert.doesNotMatch(JSON.stringify(db.all('SELECT info FROM notices WHERE user_id=?', uid(u))), /AED/, u);
  // Reading.
  const n = news('acc', 'overdue')[0]; await who.desk.no(404, `/notices/${n.id}`); assert.equal((await who.acc.req(`/notices/${n.id}`)).to, n.link); assert.ok(db.get('SELECT seen_at v FROM notices WHERE id=?', n.id).v); assert.match((await who.acc.ok('/notices')).text, /Alpha owes/);
  await who.store.ok('/notices/seen', x); assert.equal(db.get('SELECT COUNT(*) v FROM notices WHERE user_id=? AND seen_at IS NULL', uid('store')).v, 0);
  await who.acc.no(400, '/notices/settings', { email: 'no address', lang: 'en', on_overdue: '1' }); await who.store.ok('/notices/settings', { email: '', lang: 'en' }); look(); assert.equal(news('store', 'stock').length, 0, 'switched off'); await who.store.ok('/notices/settings', { email: '', lang: 'en', on_stock: '1' });
});

test('email: sent once, tried again when that is safe, never when unsure', async () => {
  await who.desk.ok('/notices/settings', { email: 'desk@example.com', lang: 'en', on_late: '1', mail_late: '1', on_customer: '1', on_artwork: '1' }); mails = []; await app.locals.tick(); mails = [];
  for (const k of ['One', 'Two']) await job(`Mail ${k}`, { due: plus(today(), -2) }); await app.locals.tick(); await app.locals.tick(); assert.equal(mails.length, 1, 'one email for both'); assert.match(mails[0].replace(/=\r\n/g, ''), /Mail One[^]*Mail Two/); assert.match(mails[0], /To: desk@example\.com/);
  // By hand, from the invoice.
  const v = last('invoices'), go = `/send/invoice/${v.id}`, page = (await who.acc.ok(go)).text; assert.match(page, /wa\.me\/971501234567\?text=/); await who.prod.no(403, go); await who.desk.no(403, go); await who.desk.no(403, `${go}/email`, { subject: 'x', body: 'y' });
  await who.acc.ok(`${go}/email`, { subject: 'Your\r\nBcc: thief@example.com', body: 'Hello' }); await app.locals.tick(); let m = last('outbox'); assert.equal(m.status, 'sent'); assert.doesNotMatch(mails.at(-1), /^Bcc:/m); assert.deepEqual([m.party_id, m.addr], [party('Alpha'), 'alpha@example.com']);
  const send = async state => { how = state; const id = db.insert('outbox', { channel: 'email', kind: 'invoice', ref: v.id, party_id: party('Alpha'), addr: 'alpha@example.com', subject: 's', body: 'b', at: now() }); await app.locals.tick(); return db.get('SELECT * FROM outbox WHERE id=?', id); };
  m = await send('later'); assert.deepEqual([m.status, m.tries], ['queued', 1]); assert.ok(m.next_at > Date.now()); await app.locals.tick(); assert.equal(db.get('SELECT tries v FROM outbox WHERE id=?', m.id).v, 1, 'waits first');
  for (let i = 0; i < 6; i++) { db.run('UPDATE outbox SET next_at=0 WHERE id=?', m.id); await app.locals.tick(); } m = db.get('SELECT * FROM outbox WHERE id=?', m.id); assert.deepEqual([m.status, m.tries], ['failed', 5]);
  m = await send('never'); assert.deepEqual([m.status, m.tries], ['failed', 1]); m = await send('badpass'); assert.equal(m.status, 'failed'); assert.doesNotMatch(m.error, new RegExp(SECRET)); assert.match(m.error, /\*\*\*/);
  m = await send('hangup'); assert.equal(m.status, 'unsure'); const before = mails.length; how = 'ok'; await app.locals.tick(); assert.equal(mails.length, before, 'not sent twice by itself'); assert.match((await who.acc.ok(`/outbox/${m.id}`)).text, /may have arrived/i); await who.acc.ok(`/outbox/${m.id}/again`, x); await app.locals.tick(); assert.equal(db.get('SELECT status v FROM outbox WHERE id=?', m.id).v, 'sent');
  look(); assert.ok(news('acc', 'failed').length >= 2); await who.prod.no(403, '/outbox'); await who.sales.no(403, `/outbox/${m.id}`);
  // Stopped in the middle: the next start does not send it again.
  const id = db.insert('outbox', { channel: 'email', kind: 'test', addr: 'a@example.com', body: 'b', status: 'sending', at: now() }); createApp(db, { filesDir: join(dir, 'files'), env: {} }); assert.equal(db.get('SELECT status v FROM outbox WHERE id=?', id).v, 'unsure');
});

test('automatic messages: only what is switched on, agreed and new; the text in the language of the customer', async () => {
  const count = () => db.get('SELECT COUNT(*) v FROM outbox WHERE auto=1 AND party_id IS NOT NULL').v, texts = k => Object.fromEntries(['en', 'ar'].flatMap(l => [[`subject_${l}`, `S {number}`], [`body_${l}`, l === 'en' ? 'Hello {customer}\n{link}\n{amount}' : 'مرحبا {customer} {amount}']])), ready = async (t, customer) => { const id = await job(t, { customer }); db.run("UPDATE orders SET status='ready' WHERE id=?", id); db.insert('status_log', { order_id: id, status: 'ready', user_id: 1, at: now() }); return id; };
  await app.locals.tick(); assert.equal(count(), 0, 'off until switched on'); await who.manager.no(403, '/messages/settings');
  await who.admin.ok('/messages/address', { public_url: 'https://press.example.com', phone_country: '971' }); await who.admin.no(400, '/messages/address', { public_url: 'javascript:alert(1)', phone_country: '971' }); await who.admin.no(400, '/messages/settings/invoice', { whatsapp: '1', ...texts() }, /template/);
  await who.admin.ok('/messages/settings/invoice', { email: '1', whatsapp: '1', template: 'invoice_new', words: 'customer number amount', ...texts() }); await app.locals.tick(); assert.equal(count(), 0, 'nothing from before');
  was = []; for (const c of ['Alpha', 'Beta', 'Arabia']) { const id = await job(`Auto ${c}`, { customer: c }); await who.acc.ok(`/orders/${id}/invoice`, { how: 'all', key: key() }); } await app.locals.tick(); await app.locals.tick();
  const rows = box("auto=1 AND kind='invoice'"); assert.deepEqual(rows.map(r => [r.addr, r.status]), [['alpha@example.com', 'sent'], ['971501234567', 'sent'], ['arabia@example.com', 'sent']], 'Beta did not agree'); assert.match(rows[0].body, /^Hello Alpha\nhttps:\/\/press\.example\.com\/portal\/invoices\/\d+\n1,050\.00 AED$/); assert.match(rows[2].body, /^مرحبا Arabia/);
  assert.equal(was.length, 1); assert.deepEqual([was[0].url, was[0].auth, was[0].body.to, was[0].body.type, was[0].body.template.name, was[0].body.template.components[0].parameters.map(p => p.text)], ['/v26.0/555/messages', `Bearer ${TOKEN}`, '971501234567', 'template', 'invoice_new', ['Alpha', String(last('invoices').no - 2), '1,050.00 AED']]);
  const wa1 = async says => { waSays = () => says; const id = db.insert('outbox', { channel: 'whatsapp', kind: 'invoice', party_id: party('Alpha'), addr: '971501234567', body: 'b', template: JSON.stringify({ name: 't', lang: 'en', params: [] }), at: now() }); await app.locals.tick(); return db.get('SELECT * FROM outbox WHERE id=?', id); };
  assert.equal((await wa1([429, { error: { code: 130429, message: 'slow' } }])).status, 'queued'); let m = await wa1([401, { error: { code: 190, message: `expired ${TOKEN}` } }]); assert.equal(m.status, 'failed'); assert.doesNotMatch(m.error, new RegExp(TOKEN)); assert.equal((await wa1([500, {}])).status, 'unsure'); assert.equal((await wa1([0])).status, 'unsure'); waSays = () => [200, { messages: [{ id: 'wamid.2' }] }];
  // Payment reminder: at most one in the chosen number of days.
  const rem = { email: '1', days: '7', ...texts() }; await who.admin.ok('/messages/settings/reminder', rem); await who.admin.ok('/messages/settings/ready', { email: '1', ...texts() }); await ready('Ready one', 'Alpha'); await app.locals.tick(); assert.equal(box("auto=1 AND kind='ready'").length, 1);
  // No secret anywhere in the database.
  const all = JSON.stringify(['settings', 'audit', 'outbox', 'notices'].map(t => db.all(`SELECT * FROM ${t}`))); for (const k of [SECRET, TOKEN]) assert.ok(!all.includes(k));
  assert.equal(fill('A {customer}\n{link}\nB {evil} {number}', { customer: '{number}', number: '7' }), 'A {number}\nB {evil} 7'); assert.deepEqual(['050 123 4567', '+971 50 123 4567', '00966512345678', '12'].map(v => waNumber(v, {})), ['971501234567', '971501234567', '966512345678', '']);
});

test('sending the link of a quotation by hand', async () => {
  const id = await job('Send me', { agree: false }), q = await quote(id); await who.prod.no(403, `/send/quote/${q}`); await who.desk.ok(`/send/quote/${q}`, x); const token = db.get('SELECT token v FROM quotations WHERE id=?', q).v, page = (await who.desk.ok(`/send/quote/${q}`)).text; assert.ok(page.includes(`https://press.example.com/q/${token}`));
  await who.desk.ok(`/send/quote/${q}/whatsapp`, { subject: 's', body: `Look: https://press.example.com/q/${token}` }); assert.equal(db.get('SELECT sent_how v FROM quotations WHERE id=?', q).v, 'whatsapp'); assert.equal(last('outbox').status, 'byhand'); assert.ok(!JSON.stringify(db.all('SELECT body, path, changes FROM audit')).includes(token), 'the change log never holds a working link');
  await who.guest.ok(`/q/${token}`, { answer: 'no', name: 'Aisha', note: 'Too much' }); assert.equal(last('quotations').refused_how, 'link'); await who.desk.no(400, `/send/quote/${q}`, x);
});

test('reports: totals equal the books and their own records; everybody sees only what they may', async () => {
  const range = { from: plus(today(), -60), to: today() }, r = as('manager'), sales = runReport(db, r, 'sales', range); assert.equal(sales.total.net, report(db, range.from, range.to).sales); assert.ok(sales.total.net > 0);
  const paid = await who.acc.ok('/payments', { party_id: party('Alpha'), direction: 'in', amount: '300', method: 'Cash', date: today(), key: key() }); assert.ok(paid); assert.equal(runReport(db, r, 'collections', range).total.amount, 300000);
  for (const [k, R] of Object.entries(REPORTS)) for (const by of [...Object.keys(R.by), 'all']) {
    const u = as('admin'), z = runReport(db, u, k, { ...range, by }); for (const [m, s] of Object.entries(R.sums)) if (!s[2] && by !== 'all') assert.equal(z.groups.reduce((a, g) => a + g[m], 0), z.total[m], `${k} ${by} ${m}`);
    for (const g of z.groups.slice(0, 3)) { const deep = runReport(db, u, k, { ...range, by: 'all', [`f_${by}`]: g.name }); for (const m of Object.keys(R.sums)) assert.equal(deep.total[m], g[m], `${k} ${by} ${g.name}`); }
    await who.admin.ok(`/reports/list/${k}?by=${by}`);
  }
  const csv = (await who.manager.ok(`/reports/list/sales/file?from=${range.from}&to=${range.to}&by=customer`)); assert.match(csv.head.get('content-type'), /csv/); assert.equal(Number(csv.text.trim().split('\r\n').at(-1).split(',')[1]), sales.total.net / 1000); assert.match(last('audit').path, /reports\/list\/sales\/file/);
  for (const u of ['desk', 'prod', 'des', 'store', 'sales', 'hr', 'driver', 'sup']) for (const p of ['', '/file']) await who[u].no(403, `/reports/list/sales${p}`); await who.sup.ok('/reports/list/production'); await who.sup.no(403, '/reports/list/production/file'); await who.acc.no(403, '/reports/list/attendance'); await who.hr.ok('/reports/list/attendance');
  await who.admin.ok('/permissions', { role: 'supervisor', plan: '1', export: '1' }); await who.sup.ok('/reports/list/production/file'); await who.admin.ok('/permissions/reset', { role: 'supervisor' });
  assert.equal(runReport(db, as('far'), 'sales', range).total.net, 0, 'another branch'); assert.equal(runReport(db, as('far'), 'orders', range).rows.length, 0); assert.ok(runReport(db, as('sales'), 'leads', range).rows.length > 0); assert.equal(runReport(db, as('sales2'), 'leads', range).rows.length, 0);
  await who.manager.no(400, `/reports/list/sales?from=${today()}&to=${range.from}`); await who.manager.no(404, '/reports/list/constructor'); await who.manager.ok('/reports/list/sales?by=constructor&f_customer=%3Cscript%3E');
  await who.manager.ok('/views', { name: 'Mine', url: '/reports/list/sales?from=2026-01-01&to=2026-12-31&by=customer' }); for (const url of ['https://evil.example', '//evil.example', '/logout', 'javascript:1', '/reports/../logout']) await who.manager.no(400, '/views', { name: 'x', url }); const v = last('views').id; assert.match((await who.manager.ok('/reports/all')).text, /Mine/); assert.doesNotMatch((await who.acc.ok('/reports/all')).text, />Mine</); await who.acc.no(404, `/views/${v}/delete`, x); await who.manager.ok(`/views/${v}/delete`, x);
  const boss = (await who.manager.ok('/dashboard')).text; assert.match(boss, /Sales and profit by month/); for (const u of ['sup', 'store', 'sales', 'prod']) assert.doesNotMatch((await who[u].ok('/dashboard')).text, /AED|Sales this month|Profit/, u); assert.doesNotMatch((await who.far.ok('/dashboard')).text, /Profit this month/); for (const u of ['des', 'driver']) await who[u].no(403, '/dashboard');
  for (const [lo, hi] of [[0, 0], [0, 7], [-300, 1200], [0, 1e6], [-5, -1]]) { const l = ticks(lo, hi); assert.ok(l[0] <= Math.min(lo, 0) && l.at(-1) >= Math.max(hi, 0) && l.includes(0) && l.length < 9, `${l}`); }
  assert.deepEqual(unposted(db), []);
});

test('the connection for other programs reads only what its key allows', async () => {
  await who.manager.no(403, '/api-keys', { name: 'x', a_jobs: '1' }); await who.admin.no(400, '/api-keys', { name: 'x' });
  const made = async b => /name="new_key" value="([\w-]{43})"/.exec((await who.admin.req('/api-keys', b)).text)[1], k = await made({ name: 'Shop', a_jobs: '1', a_invoices: '1' }), far = await made({ name: 'Far', a_jobs: '1', a_invoices: '1', a_stock: '1', a_customers: '1', branch_id: db.get("SELECT id FROM branches WHERE name='Second'").id }), get = (p, t = k) => who.guest.req(`/api/v1/${p}`, undefined, t ? { authorization: `Bearer ${t}` } : {});
  const jobs = JSON.parse((await get('jobs?limit=2')).text); assert.equal(jobs.data.length, 2); assert.doesNotMatch(JSON.stringify(jobs), /cost|price|margin/); const next = JSON.parse((await get(`jobs?limit=2&after=${jobs.next}`)).text); assert.ok(next.data[0].id > jobs.data[1].id);
  const inv = JSON.parse((await get('invoices')).text).data; assert.equal(inv.length, db.get('SELECT COUNT(*) v FROM invoices').v); assert.equal(inv[0].total, 2100);
  assert.deepEqual([(await get('stock')).status, (await get('customers')).status, (await get('users')).status, (await get('jobs', '')).status, (await get('jobs', 'x'.repeat(43))).status], [403, 403, 404, 401, 401]); assert.deepEqual(JSON.parse((await get('jobs', far)).text).data, []); assert.equal(JSON.parse((await get('stock', far)).text).data[0].name, 'Board'); assert.doesNotMatch((await get('stock', far)).text, /value|cost/);
  assert.equal((await who.guest.req('/api/v1/jobs', { a: 1 }, { authorization: `Bearer ${k}` })).status, 405); assert.ok(!JSON.stringify(db.all('SELECT * FROM audit')).includes(k)); assert.ok(!JSON.stringify(db.all('SELECT * FROM api_keys')).includes(k)); assert.equal((await who.admin.req('/api/v1/jobs')).status, 401, 'a login is not a key');
  await who.admin.ok(`/api-keys/${db.get("SELECT id FROM api_keys WHERE name='Shop'").id}/stop`, x); assert.equal((await get('jobs')).status, 401); let s; for (let i = 0; i < 125; i++) s = (await get('jobs', far)).status; assert.equal(s, 429);
});
