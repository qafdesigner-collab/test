// Phase 7: staff files, attendance, leave, overtime, commission and payroll. All people and amounts are invented.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { unposted, balanceAt } from '../src/ledger.js';
import { settle } from '../src/settle.js';
import { worksOut, byRule } from '../src/commission.js';
import { payOf, endOf, lastDay } from '../src/pay.js';
import { daysOf, balanceOf } from '../src/attendance.js';
import { expiring } from '../src/staff.js';

const dir = mkdtempSync(join(tmpdir(), 'press7-')), db = openDb(join(dir, 'p.db')), who = {}, x = { a: '1' };
let server, base;
class Client {
  async req(path, body) {
    const form = body instanceof FormData, r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && (form ? body : new URLSearchParams(body)), headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(v => v.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text(), head: r.headers };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  async no(status, path, body, says) { const r = await this.req(path, body); assert.equal(r.status, status, path); if (says) assert.match(r.text, says); return r; }
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(), plus = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const back = k => { const d = new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 1 - k, 1)); return d.toISOString().slice(0, 7); }; // the month k months ago
const last = t => db.get(`SELECT * FROM ${t} ORDER BY id DESC LIMIT 1`), uid = n => db.get('SELECT id FROM users WHERE username=?', n).id, emp = n => db.get('SELECT * FROM employees WHERE name=?', n), acc = k => db.get('SELECT id FROM accounts WHERE key=?', k).id, S = () => ({ ...db.settings(), dec: 2 }), key = () => randomUUID();
const M = back(1), P = back(2), full = lastDay(M).slice(8);
const line = (p, kind) => p.lines.filter(l => l.kind === kind).reduce((a, l) => a + l.amount, 0), pay = (name, month = M) => payOf(db, S(), emp(name), month, today());
function sound() { assert.deepEqual(db.all('SELECT journal_id FROM journal_lines GROUP BY journal_id HAVING SUM(amount)<>0'), []); assert.deepEqual(unposted(db), []); }
const RULES = { off_base: 'full', day_div: '30', hours_day: '8', ot_base: 'basic', ot_normal: '125', ot_night: '150', ot_off: '150', eos_first: '21', eos_years: '5', eos_later: '30', eos_min: '1', eos_div: '30', eos_cap: '24' };

before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`; const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  await a.ok('/branches', { name: 'Second' }); const second = last('branches').id;
  for (const [u, role, more] of [['manager', 'manager'], ['desk', 'orders'], ['sup', 'supervisor'], ['prod', 'production'], ['sales', 'sales'], ['sales2', 'sales'], ['acc', 'accountant'], ['hr', 'hr'], ['hr2', 'hr', { branch_id: second }]]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role, ...more }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  await a.ok('/customers', { name: 'Alpha', phone: '050 1', address: 'Street 1', city: 'Dubai', emirate: 'DXB', tax_no: '100000000000003' });
  await a.ok('/settings', { name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', address: 'Road 1', tax_no: '100000000000003' });
  await a.ok('/einvoices/settings', { e_licence: '123', e_authority: 'DET', e_city: 'Dubai', e_emirate: 'DXB', e_terms: '0' });
  await who.hr.ok('/shifts', { name: 'Day', starts: '08:00', ends: '17:00', break_min: '60', d1: '1', d2: '1', d3: '1', d4: '1', d5: '1', d6: '1' });
  await who.hr.ok('/shifts', { name: 'Night', starts: '20:00', ends: '05:00', break_min: '60', d0: '1', d1: '1', d2: '1', d3: '1', d4: '1', d5: '1', d6: '1' });
  for (const [name, shift, login] of [['Asha Demo', 1, 'prod'], ['Bilal Demo', 2, ''], ['Sami Demo', 1, 'sales'], ['Hana Demo', 1, 'hr']]) {
    await who.hr.ok('/staff', { name, job: 'Printer', shift_id: shift, joined: '2020-01-01', person_no: name[0] });
    await who.hr.ok(`/staff/${emp(name).id}`, { name, job: 'Printer', shift_id: shift, joined: '2020-01-01', person_no: name[0], user_id: login ? uid(login) : '', iban: 'ae07 0331 2345 6789 0123 456' });
    await who.hr.ok(`/staff/${emp(name).id}/pay`, { starts: '2020-01-01', basic: '3000', housing: '900', transport: '300', other: '0' });
  }
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('staff files, salaries and papers are only for those allowed', async () => {
  const id = emp('Asha Demo').id;
  for (const u of ['manager', 'desk', 'sup', 'prod', 'sales', 'acc']) for (const p of ['/staff', '/staff/documents', `/staff/${id}`, '/payroll', '/payroll/rules', '/Payroll', `/payroll/end/${id}`, '/commission/rules']) assert.equal((await who[u].req(p)).status, 403, `${u} ${p}`);
  assert.equal((await who.prod.req('/attendance')).status, 403); await who.sup.ok('/attendance');
  await who.hr.ok(`/staff/${id}/docs`, { kind: 'visa', number: 'V-1', expires: plus(today(), 20) }); const doc = last('employee_docs').id;
  const form = new FormData(); form.append('file', new Blob([Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')]), 'visa.png');
  await who.hr.ok(`/upload/staffdoc/${doc}`, form); const f = last('files').id, copy = () => { const d = new FormData(); d.append('file', new Blob([Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')]), 'x.png'); return d; };
  assert.match((await who.hr.ok(`/files/${f}`)).head.get('cache-control'), /no-store/); await who.prod.ok(`/files/${f}`); // their own paper
  for (const u of ['manager', 'sup', 'sales', 'acc', 'hr2']) assert.equal((await who[u].req(`/files/${f}`)).status, 404, u);
  assert.equal((await who.prod.req(`/upload/staffdoc/${doc}`, copy())).status, 403); assert.equal((await who.hr2.req(`/upload/staffdoc/${doc}`, copy())).status, 404); assert.equal((await who.hr2.req(`/staff/${id}`)).status, 404); assert.equal((await who.hr2.req('/payroll')).status, 403);
  // Warnings follow the chosen days.
  const list = () => expiring(db, S(), { branch_id: null }, today()); assert.deepEqual([list()[0].left, list()[0].step], [20, 30]); assert.match((await who.hr.ok('/')).text, /Asha Demo/); assert.doesNotMatch((await who.manager.ok('/')).text, /Asha Demo/);
  await who.hr.ok('/staff/documents', { days: '15, 7' }); assert.equal(list().length, 0); await who.hr.ok('/staff/documents', { days: '90,60,30,15,7' });
  // The person who can edit files but not salaries must not link a login, because that opens payslips.
  await who.admin.ok('/permissions', { role: 'manager', staff: '1', audit: '1' }); await who.manager.ok(`/staff/${id}`, { name: 'Asha Demo', job: 'Printer', shift_id: 1, joined: '2020-01-01', person_no: 'A', user_id: uid('manager'), iban: 'X' });
  assert.deepEqual([emp('Asha Demo').user_id, emp('Asha Demo').iban], [uid('prod'), 'AE070331234567890123456']); assert.doesNotMatch((await who.manager.ok(`/staff/${id}`)).text, /3,000|IBAN/); await who.admin.ok('/permissions/reset', { role: 'manager' });
});
test('the change log never shows salaries or personal data', async () => {
  await who.hr.ok(`/staff/${emp('Bilal Demo').id}/pay`, { starts: `${today().slice(0, 7)}-01`, basic: '3456', housing: '900', transport: '300', other: '0' }); await who.hr.ok(`/staff/${emp('Bilal Demo').id}/pay`, { starts: `${today().slice(0, 7)}-01`, basic: '3457', housing: '900', transport: '300', other: '0' });
  const all = JSON.stringify(db.all("SELECT body, changes FROM audit WHERE path LIKE '/staff%' OR path LIKE '/upload/staffdoc%'")); assert.doesNotMatch(all, /345[67]|V-1|0331/); assert.match(all, /pay_rates/); assert.match(all, /\*\*\*/);
});
test('coming, leaving, late, missing times and corrections', async () => {
  const e = emp('Asha Demo'), mon = [...Array(28)].map((_, i) => plus(`${M}-01`, i)).filter(d => new Date(d).getUTCDay() === 1), day = d => daysOf(db, S(), e, d, d, today(), '12:00')[0], put = (d, a, b, more = {}) => who.sup.ok('/attendance', { id: e.id, date: d, time_in: a, time_out: b, note: 'sheet', what: 'time', ...more });
  await who.prod.ok('/me/clock', { what: 'in' }); await who.prod.no(400, '/me/clock', { what: 'in' }, /already checked in/); await who.prod.ok('/me/clock', { what: 'out' }); await who.prod.no(400, '/me/clock', { what: 'out' }); assert.equal(last('attendance').source, 'self');
  await put(mon[0], '08:20', '16:30'); assert.deepEqual([day(mon[0]).status, day(mon[0]).late, day(mon[0]).early, day(mon[0]).worked], ['late', 20, 30, 430]);
  await put(mon[1], '08:00', ''); assert.equal(day(mon[1]).status, 'missing');
  const s = plus(mon[0], -1).startsWith(M) ? plus(mon[0], -1) : plus(mon[0], 6); assert.equal(day(s).status, 'off'); await who.hr.ok('/shifts/holidays', { date: mon[2], name: 'Holiday' }); assert.equal(day(mon[2]).status, 'off');
  // Night shift: the end belongs to the evening before.
  const b = emp('Bilal Demo'); await who.sup.ok('/attendance', { id: b.id, date: mon[0], time_in: '20:10', time_out: '05:00', note: 'x', what: 'time' }); const n = daysOf(db, S(), b, mon[0], mon[0], today(), '12:00')[0]; assert.deepEqual([n.status, n.late, n.early, n.worked], ['late', 10, 0, 470]);
  // A correction counts only after somebody else said yes.
  await who.prod.ok('/me/requests', { kind: 'fix', starts: mon[1], time_out: '17:00', reason: 'Forgot' }); const r = last('requests').id; assert.equal(day(mon[1]).status, 'missing'); assert.equal((await who.prod.req(`/requests/${r}`, { ok: '1' })).status, 403);
  await who.sup.ok(`/requests/${r}`, { ok: '1' }); assert.equal(day(mon[1]).status, 'ok'); await who.sup.no(400, `/requests/${r}`, { ok: '1' });
  await who.hr.no(403, '/attendance', { id: emp('Hana Demo').id, date: mon[0], time_in: '08:00', time_out: '17:00', note: 'x', what: 'time' }); // their own times
  // The machine's list fills gaps, and one bad row stops all of it.
  const file = t => { const f = new FormData(); f.append('file', new Blob([t]), 'a.csv'); return f; };
  await who.sup.no(400, '/attendance/import', file(`number,date,in,out\nA,${mon[3]},08:00,17:00\nZZ,${mon[3]},08:00,17:00\n`), /Row 3/); assert.equal(day(mon[3]).status, 'none');
  await who.sup.ok('/attendance/import', file(`number,date,in,out\nA,${mon[3]},08:00,17:00\nA,${mon[0]},07:00,18:00\n`)); assert.deepEqual([day(mon[3]).status, day(mon[0]).late], ['ok', 20]);
});
test('leave: balance, overlap and steps of pay', async () => {
  await who.hr.ok('/leave-types/examples', x); const T = n => db.get('SELECT * FROM leave_types WHERE name=?', n), e = emp('Asha Demo'), send = (kind, a, b) => who.prod.ok('/me/requests', { kind: 'leave', type_id: T(kind).id, starts: a, ends: b });
  await send('Annual leave', plus(today(), 40), plus(today(), 44)); await who.prod.no(400, '/me/requests', { kind: 'leave', type_id: T('Annual leave').id, starts: plus(today(), 42), ends: plus(today(), 50) }, /already leave/);
  const before = balanceOf(db, S(), e, T('Annual leave'), today()).left; await who.sup.ok(`/requests/${last('requests').id}`, { ok: '1' }); const b = balanceOf(db, S(), e, T('Annual leave'), today()); assert.equal(b.taken, 5); assert.equal(Math.round((before - b.left) * 10) / 10, 5);
  assert.equal(balanceOf(db, S(), { ...e, joined: plus(today(), -364), leave_from: '' }, T('Annual leave'), today()).earned, 30);
  assert.equal(e.leave_from, today()); assert.equal(balanceOf(db, S(), e, T('Annual leave'), today()).earned, 0.1, 'years before the system are not guessed');
  await who.hr.ok(`/attendance/person/${e.id}/balance`, { type_id: T('Annual leave').id, days: '-3', note: 'Taken before' }); assert.equal(balanceOf(db, S(), e, T('Annual leave'), today()).fixed, -3);
  await who.sup.no(400, `/requests/${(await send('Sick leave', plus(today(), 60), plus(today(), 61)), last('requests').id)}`, { ok: '0' }, /why/); await who.prod.ok(`/me/requests/${last('requests').id}/cancel`, x);
});
test('payroll stops without rules, then works out every part', async () => {
  const e = emp('Asha Demo'), s = emp('Sami Demo'), wd = [...Array(28)].map((_, i) => plus(`${M}-01`, i)).filter(d => new Date(d).getUTCDay() === 2);
  await who.sup.ok('/attendance', { id: e.id, date: wd[0], note: 'did not come', what: 'absent' }); assert.throws(() => pay('Asha Demo'), /First enter/); assert.match((await who.hr.ok(`/payroll/new?month=${M}`)).text, /First enter/);
  assert.match((await who.hr.ok('/payroll/rules?example=1')).text, /not saved yet/); assert.equal(db.get('SELECT COUNT(*) c FROM hr_rules').c, 0);
  await who.hr.ok('/payroll/rules', { ...RULES, starts: '2020-01-01' }); let p = pay('Asha Demo'); assert.deepEqual([line(p, 'basic'), line(p, 'absent'), p.net], [3000000, -140000, 4060000]); // 4200 / 30
  // Overtime counts after approval: 2 h × 3000/30/8 × 125%.
  await who.prod.ok('/me/requests', { kind: 'overtime', starts: wd[1], hours: '2', rate: 'normal', reason: 'Rush job' }); assert.equal(line(pay('Asha Demo'), 'overtime'), 0); await who.sup.ok(`/requests/${last('requests').id}`, { ok: '1' }); assert.equal(line(pay('Asha Demo'), 'overtime'), 31250);
  // 20 sick days in two months: 15 in full, the rest at half.
  const sick = db.get("SELECT id FROM leave_types WHERE name='Sick leave'").id, year = `${M.slice(0, 4)}-01-01`, a = plus(`${M}-01`, 0);
  await who.hr.ok(`/attendance/person/${s.id}/requests`, { kind: 'leave', type_id: sick, starts: a, ends: plus(a, 19) }); await who.sup.ok(`/requests/${last('requests').id}`, { ok: '1' }); assert.ok(a >= year); assert.equal(line(pay('Sami Demo'), 'leave'), -350000); // 5 days × 140 × 50%
  // Joined, left or changed salary during the month.
  assert.equal(payOf(db, S(), { ...e, joined: plus(lastDay(M), -9), id: emp('Bilal Demo').id }, M, today()).salary, Math.round(3000000 * 10 / full / 10) * 10 + Math.round(900000 * 10 / full / 10) * 10 + Math.round(300000 * 10 / full / 10) * 10);
  assert.equal(payOf(db, S(), { ...e, left_on: `${P}-28` }, M, today()), null);
});
test('end of service follows the rules of the press', async () => {
  const e = { ...emp('Bilal Demo'), joined: '2015-01-01' }, at = d => endOf(db, S(), e, d); // 3000 basic
  assert.equal(endOf(db, S(), { ...e, joined: '2020-01-01' }, '2020-06-30').sum, 0); // under a year
  const r = endOf(db, S(), { ...e, joined: '2020-01-01' }, '2021-12-30'); assert.deepEqual([r.total, r.served, r.sum], [730, 2, 4200000]); // 2 × 21 × 100
  db.run("INSERT INTO pay_rates(employee_id,starts,basic,user_id,at) VALUES(?,'2015-01-01',3000000,1,'')", e.id); const s = at('2021-12-29'); assert.deepEqual([s.served, s.sum], [7, 16500000]); // 5 × 21 + 2 × 30 days at 100
  db.run("DELETE FROM pay_rates WHERE employee_id=? AND starts='2015-01-01'", e.id);
});
test('commission: rates, partial payments, credit notes, cancellations, nothing twice', async () => {
  assert.equal(byRule({ rate: 5, tiers: '[[1000000,10]]', whole: 0 }, 1500000, 2), 100000); assert.equal(byRule({ rate: 5, tiers: '[[1000000,10]]', whole: 1 }, 1500000, 2), 150000); assert.equal(byRule({ rate: 5, tiers: '[]', whole: 0 }, 0, 2), 0);
  await who.hr.ok('/commission/rules', { starts: `${P}-01`, basis: 'collected', rate: '10' }); await who.hr.ok('/commission/targets', { user_id: uid('sales'), starts: `${P}-01`, month: '5000', quarter: '15000', year: '60000' });
  const c = db.get("SELECT id FROM parties WHERE name='Alpha'").id, make = async (title, price) => { const p = (await who.desk.ok('/orders/new', { customer_id: c, title, salesman_id: uid('sales') })).to; await who.desk.ok(`${p}/items/new`, { type: 'other', description: title, qty: '100', price: String(price), unitCost: '0.1', margin: '0' }); await who.desk.ok(`${p}/agreed`, x); const o = Number(p.split('/').at(-1)); await who.acc.ok(`/orders/${o}/invoice`, { how: 'all', key: key() }); return [o, last('invoices').id]; };
  const got = async (v, amount, day) => { await who.acc.ok('/payments', { key: key(), party_id: c, invoice_id: v, direction: 'in', method: 'Cash', amount: String(amount), date: day }); }, run = m => worksOut(db, S(), uid('sales'), m);
  const [o1, v1] = await make('One', 1000), [, v2] = await make('Two', 2000); assert.equal(db.get('SELECT commission v FROM invoices WHERE id=?', v1).v, 0, 'the old way is off once a rule exists');
  db.run('UPDATE invoices SET date=? WHERE id IN (?,?)', `${P}-10`, v1, v2);
  await got(v1, 525, `${P}-15`); assert.deepEqual([run(P).rows.map(r => r.base), run(P).total], [[500000], 50000]);
  await who.hr.no(400, `/commission/${uid('sales')}/fix`, { month: today().slice(0, 7) }, /when it is over/); await who.hr.ok(`/commission/${uid('sales')}/fix`, { month: P }); await who.hr.no(400, `/commission/${uid('sales')}/fix`, { month: P }, /already fixed/);
  await got(v1, 525, `${M}-05`); await got(v2, 1050, `${M}-06`); let r = run(M); assert.deepEqual([r.rows.map(l => l.delta), r.total], [[500000, 1000000], 150000]); // only what is new
  await got(v1, 400, `${M}-07`); assert.equal(run(M).total, 188100, 'an overpayment goes to the next open invoice, never above an invoice');
  // A rule may not change a fixed month, and a split takes its share from the first salesman.
  await who.hr.no(400, '/commission/rules', { starts: `${P}-05`, basis: 'invoiced', rate: '50' }, /fixed until/);
  await who.hr.ok(`/orders/${o1}/commission`, { second_id: uid('sales2'), second_share: '40', reason: 'Shared' }); assert.equal(run(M).rows.find(l => l.order_id === o1).base, 600000); assert.equal(worksOut(db, S(), uid('sales2'), M).rows[0].base, 400000);
  await who.hr.ok(`/orders/${o1}/commission`, { none: '1', reason: 'House account' }); r = run(M); assert.equal(r.rows.find(l => l.order_id === o1).amount, -50000, 'what was given before is taken back'); await who.hr.ok(`/orders/${o1}/commission`, { reason: 'Normal again' });
  // Cancelling the invoice of a fixed month takes the commission back.
  await who.manager.ok(`/invoices/${v1}/void`, { reason: 'x', code: 'DL8.61.1.A' }); db.run('UPDATE invoices SET void_date=? WHERE id=?', `${M}-20`, v1); r = run(M); assert.equal(r.rows.find(l => l.invoice_id === v1).amount, -50000); assert.equal(r.rows.find(l => l.invoice_id === v2).base, 2000000); assert.equal(settle(db, c, `${P}-28`).invoices.find(v => v.id === v1).paid, 525000, 'an earlier day looks as it did then'); assert.equal(r.total, 150000);
  await who.hr.ok(`/commission/${uid('sales')}/fix`, { month: M }); await who.hr.ok(`/commission/${uid('sales')}/open`, { month: M }); await who.hr.ok(`/commission/${uid('sales')}/fix`, { month: M });
  assert.match((await who.sales.ok(`/commission/${uid('sales')}?month=${M}`)).text, /150\.00/); assert.equal((await who.sales.req(`/commission/${uid('sales2')}`)).status, 403); await who.sales.ok('/sales'); await who.manager.ok('/sales'); sound();
});
test('commission on profit waits for the final result and the lowest margin', async () => {
  const now = today().slice(0, 7), u = uid('sales2'), run = () => worksOut(db, S(), u, now), c = db.get("SELECT id FROM parties WHERE name='Alpha'").id; await who.hr.ok('/commission/rules', { user_id: u, starts: `${now}-01`, basis: 'profit', rate: '20', min_margin: '30', cap: '100', bonus: '50' }); await who.hr.ok('/commission/targets', { user_id: u, starts: `${now}-01`, month: '900' });
  const p = (await who.desk.ok('/orders/new', { customer_id: c, title: 'P', salesman_id: u })).to; await who.desk.ok(`${p}/items/new`, { type: 'other', description: 'P', qty: '100', price: '1000', unitCost: '0.1', margin: '0' }); await who.desk.ok(`${p}/agreed`, x); const o = Number(p.split('/').at(-1)); await who.acc.ok(`${p}/invoice`, { how: 'all', key: key() });
  assert.deepEqual([run().rows[0].wait, run().total], ['open', 50000]); // only the target bonus
  const final = (profit, margin) => db.run('INSERT INTO job_results(order_id,data,user_id,at) VALUES(?,?,1,?)', o, JSON.stringify({ profit, margin, revenue: 1000000, cost: 1000000 - profit }), `${today()} 10:00`);
  final(100000, 10); assert.equal(run().rows[0].wait, 'low'); final(400000, 40); assert.deepEqual([run().rows[0].base, run().total], [400000, 130000]); final(800000, 80); assert.deepEqual([run().cut, run().total], [60000, 150000]); // 160, at most 100, and the bonus
  final(100000, 10); await who.hr.ok(`/orders/${o}/commission`, { allow: '1', reason: 'Agreed with the owner' }); assert.equal(run().rows[0].base, 100000);
});
test('payroll: approval, lock, books, payment, payslips', async () => {
  const hana = emp('Hana Demo').id; await who.hr.ok('/payroll/items', { key: key(), employee_id: hana, kind: 'bonus', amount: '200', month: M, note: 'Thanks' }); await who.hr.ok('/payroll/items', { key: key(), employee_id: hana, kind: 'deduction', amount: '50', month: M, note: 'Lost badge' });
  const k = key(); for (let i = 0; i < 2; i++) await who.hr.ok('/payroll/advances', { key: k, employee_id: hana, amount: '1000', per_month: '300', money: acc('cash'), date: `${M}-02`, note: '' }); assert.equal(db.get('SELECT COUNT(*) c FROM advances').c, 1); assert.equal(balanceAt(db, 'advances'), 1000000);
  const want = ['Asha Demo', 'Bilal Demo', 'Sami Demo', 'Hana Demo'].map(n => pay(n)), net = want.reduce((a, p) => a + p.net, 0), names = ['Asha Demo', 'Bilal Demo', 'Sami Demo', 'Hana Demo'], ticks = Object.fromEntries(names.map(n => [`e_${emp(n).id}`, '1'])); assert.equal(want[3].net, 4050000); assert.equal(line(want[2], 'commission'), 200000);
  await who.hr.no(400, '/payroll/new', { month: M, seen: '1', ...ticks }, /Something changed/); const rk = key(); let id; for (let i = 0; i < 2; i++) id = Number((await who.hr.ok('/payroll/new', { month: M, key: rk, seen: String(net), ...ticks })).to.split('/').at(-1)); assert.equal(db.get('SELECT COUNT(*) c FROM payruns').c, 1);
  const run = () => db.get('SELECT * FROM payruns WHERE id=?', id); assert.equal(run().status, 'waiting'); assert.equal(balanceAt(db, 'wages_due'), 0); assert.equal((await who.hr.req(`/approvals/${last('approvals').id}`, { ok: '1' })).status, 403);
  // Refused: everything is free again. Asked again and approved: locked.
  await who.admin.ok(`/approvals/${last('approvals').id}`, { ok: '0', note: 'Check' }); assert.equal(run().status, 'refused'); assert.deepEqual(names.map(n => pay(n).net), want.map(p => p.net));
  id = Number((await who.hr.ok('/payroll/new', { month: M, key: key(), ...ticks })).to.split('/').at(-1)); await who.admin.ok(`/approvals/${last('approvals').id}`, { ok: '1' }); assert.equal(run().status, 'final'); assert.equal(run().net, net);
  assert.deepEqual([balanceAt(db, 'wages_due'), balanceAt(db, 'advances'), balanceAt(db, 'commission')], [-net, 700000, 200000]); assert.equal(balanceAt(db, 'salaries'), net + 300000 - 200000); sound();
  assert.match((await who.hr.ok(`/payroll/new?month=${M}`)).text, /already in a payroll/); await who.hr.no(400, '/payroll/new', { month: M, ...ticks }, /at least one/); assert.equal(line(pay('Asha Demo'), 'overtime'), 0); assert.equal(line(pay('Sami Demo'), 'commission'), 0);
  for (const [path, b] of [['/attendance', { id: emp('Asha Demo').id, date: `${M}-08`, what: 'absent', note: 'x' }], [`/staff/${hana}/pay`, { starts: `${M}-01`, basic: '9000' }], ['/payroll/items', { employee_id: hana, kind: 'bonus', amount: '5', month: M, note: 'x' }], ['/payroll/rules', { ...RULES, starts: `${M}-01` }], [`/commission/${uid('sales')}/open`, { month: M }]]) await who.hr.no(400, path, b);
  // Payslips: their own, only when final, and nobody else's.
  const slip = n => db.get('SELECT id FROM paylines WHERE run_id=? AND employee_id=?', id, emp(n).id).id; assert.match((await who.prod.ok(`/payslips/${slip('Asha Demo')}`)).text, /Overtime/); for (const [u, n] of [['prod', 'Sami Demo'], ['manager', 'Asha Demo'], ['acc', 'Asha Demo'], ['hr2', 'Asha Demo']]) assert.equal((await who[u].req(`/payslips/${slip(n)}`)).status, 404);
  assert.match((await who.hr.ok(`/payroll/${id}/list.csv`)).text, /AE070331234567890123456/); assert.equal((await who.acc.req(`/payroll/${id}/list.csv`)).status, 403);
  // Paid once, in two parts; cancelling a payment opens it again.
  const l = n => ({ [`l_${slip(n)}`]: '1' }), give = b => ({ key: key(), money: acc('bank'), date: today(), ...b }); await who.hr.ok(`/payroll/${id}/pay`, give(l('Asha Demo'))); await who.hr.no(400, `/payroll/${id}/pay`, give(l('Asha Demo'))); await who.hr.no(403, `/payroll/${id}/void`, { why: 'x' }); await who.admin.no(400, `/payroll/${id}/void`, { why: 'x' }, /First cancel the payments/);
  await who.hr.ok(`/payroll/${id}/pay`, give(Object.assign({}, ...names.map(l)))); assert.equal(balanceAt(db, 'wages_due'), 0); for (const w of db.all('SELECT id FROM wage_pays')) await who.hr.ok(`/payroll/pays/${w.id}/void`, x); assert.equal(balanceAt(db, 'wages_due'), -net); sound();
  await who.admin.ok(`/payroll/${id}/void`, { why: 'Test' }); assert.deepEqual([balanceAt(db, 'wages_due'), balanceAt(db, 'salaries'), balanceAt(db, 'advances')], [0, 0, 1000000]); assert.deepEqual(names.map(n => pay(n).net), want.map(p => p.net)); sound();
  // People who see the books see the total only.
  const books = (await who.acc.ok('/books')).text; assert.doesNotMatch(books, /Asha Demo/);
});
test('somebody leaves: last payroll takes back the whole advance', async () => {
  const e = emp('Hana Demo'), page = (await who.admin.ok(`/payroll/end/${e.id}?day=${M}-20`)).text; assert.match(page, /End of service by your rules/);
  await who.admin.ok(`/payroll/end/${e.id}`, { day: `${M}-20`, gratuity: '5000', leave: '600', why: 'New job' }); const p = pay('Hana Demo'); assert.deepEqual([line(p, 'gratuity'), line(p, 'leave'), line(p, 'advance'), p.days], [5000000, 600000, -1000000, 20]); await who.admin.no(400, `/payroll/end/${e.id}`, { day: `${M}-20`, why: 'x' }, /already left/);
  await who.admin.ok('/payroll/new', { month: M, key: key(), [`e_${e.id}`]: '1' }); const r = last('payruns'); assert.equal(r.status, 'final', 'the admin does not have to ask'); assert.deepEqual([balanceAt(db, 'eos'), balanceAt(db, 'advances')], [5000000, 0]); assert.equal(balanceAt(db, 'wages_due'), -r.net); sound();
});
test('overtime can need a second yes', async () => {
  await who.admin.ok('/approval-rules', { overtime_on: '1', overtime_0: 'manager', payroll_on: '1', payroll_0: 'admin' }); await who.prod.ok('/me/requests', { kind: 'overtime', starts: today(), hours: '1', rate: 'night', reason: 'x' }); const id = last('requests').id, st = () => db.get('SELECT status v FROM requests WHERE id=?', id).v;
  await who.sup.ok(`/requests/${id}`, { ok: '1' }); assert.equal(st(), 'waiting'); await who.manager.ok(`/approvals/${last('approvals').id}`, { ok: '1' }); assert.equal(st(), 'approved');
});
test('every new page opens for those who may see it', async () => {
  for (const [u, pages] of Object.entries({ hr: ['/', '/staff', '/staff?show=left', `/staff/${emp('Asha Demo').id}`, '/staff/documents', '/attendance', `/attendance?date=${plus(today(), -1)}`, `/attendance/person/${emp('Asha Demo').id}?month=${M}`, '/requests', '/shifts', '/payroll', '/payroll/rules', '/payroll/new', `/payroll/${last('payruns').id}`, '/commission', '/commission/rules', '/approvals', '/search?q=Asha'], sup: ['/', '/attendance', '/requests', '/shifts'], prod: ['/', '/me'], manager: ['/commission', '/sales', `/sales?user=${uid('sales')}`, '/audit'], sales: ['/', '/sales', '/me'], admin: ['/books', '/journal', '/orders/1', '/settings', '/permissions?role=hr', '/approval-rules'] })) for (const p of pages) { const r = await who[u].req(p); assert.equal(r.status, 200, `${u} ${p}`); assert.doesNotMatch(r.text, /undefined|NaN|\[object|>null</, `${u} ${p}`); }
});
