import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, roundMills, can } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, post, money, cash, n, fmt } from './layout.js';
import { keyField, readKey } from './invoices.js';
import { moneyAccounts, closedUntil } from './ledger.js';
import { toCsv } from './masters.js';
import { ask, asks, decides, dropAsks, onApproved, onRefused } from './approvals.js';
import { person, scopeOf, payOn, ALLOWANCES } from './staff.js';
import { balanceOf, hhmm, OT } from './attendance.js';
import { isMonth } from './commission.js';
import { payOf, endOf, lastDay, openAdvances, rulesOn } from './pay.js';

/* Payroll of a month: worked out, sent for approval, final, paid. What a payroll uses (overtime, commission, bonuses, advances) is tied to it, so it is never paid twice, and a payslip never changes. */
export const RUN = { waiting: 'Waiting for approval', final: 'Final', refused: 'Refused', void: 'Cancelled' };
export const LINE = { ...ALLOWANCES, absent: 'Absent', leave: 'Leave', late: 'Late or left early', overtime: 'Overtime', commission: 'Commission', bonus: 'Bonus', deduction: 'Deduction', gratuity: 'End of service', advance: 'Advance paid back' };
export const lineText = l => html`${l.kind === 'leave' && l.amount > 0 ? t('Leave not taken') : t(LINE[l.kind])}${l.kind === 'overtime' ? html` · ${t(OT[l.text])} · ${n(l.hours)} ${t('hours')}` : l.text && html` · ${t(l.text)}`}${l.days > 0 && ` · ${t('Days: {0}', l.days)}`}${l.paid != null && l.kind === 'leave' && html` · ${t('paid')} ${n(`${l.paid}%`)}`}${l.minutes > 0 && html` · ${n(hhmm(l.minutes))} ${t('hours')}`}`;
export const RULE = { off_base: 'The pay of a day is counted on', day_div: 'Days in a month for the pay of one day', hours_day: 'Working hours in a normal day', late: 'Take late and early minutes off the pay', grace: 'Minutes a day that are forgiven', ot_base: 'Overtime is counted on', ot_normal: 'Normal overtime', ot_night: 'At night', ot_off: 'On a day off or holiday', eos_first: 'Days of basic salary for each of the first years', eos_years: 'Number of first years', eos_later: 'Days for each later year', eos_min: 'Only after this many years', eos_div: 'Days in a month for this sum', eos_cap: 'Not more than this many monthly salaries' };
// Only offered as an example to check. Federal Decree-Law 33 of 2021 and its regulation; day_div, eos_div and hours_day are common choices, not taken from it.
const EXAMPLE = { off_base: 'full', day_div: '', hours_day: 8, late: 0, grace: '', ot_base: 'basic', ot_normal: 125, ot_night: 150, ot_off: 150, eos_first: 21, eos_years: 5, eos_later: 30, eos_min: 1, eos_div: 30, eos_cap: 24 };

export function payrollRoutes(app, db) {
  const boss = need('payroll'), runOf = req => { const r = db.get('SELECT r.*, u.name who FROM payruns r JOIN users u ON u.id=r.user_id WHERE r.id=?', req.params.id); if (!r) throw new UserError(t('Record not found'), 404); return r; };
  // One payroll covers the whole press, so somebody tied to a branch cannot make it.
  const whole = (req, res, next) => { if (req.user.branch_id) throw new UserError(t('Payroll covers every branch. Your login belongs to one branch only.'), 403); next(); };
  app.use('/payroll', boss, whole);
  const LINES = "SELECT l.*, e.name, e.person_no, e.bank, e.iban, e.job FROM paylines l JOIN employees e ON e.id=l.employee_id";
  const done = (id, month) => db.get("SELECT 1 FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND l.month=? AND r.status IN ('waiting','final')", id, month);
  const people = month => db.all("SELECT * FROM employees e WHERE joined<=? AND (left_on='' OR left_on>=?) ORDER BY name", lastDay(month), `${month}-01`).filter(e => !done(e.id, month));
  // Everyone, with their pay or with what is missing.
  const work = (req, month) => people(month).map(e => { try { return { e, p: payOf(db, req.s, e, month, req.today) }; } catch (x) { if (!(x instanceof UserError)) throw x; return { e, error: x.message }; } });
  const staff = () => db.all("SELECT id, name FROM employees WHERE left_on='' OR left_on>=date('now','-90 days') ORDER BY name").map(e => [e.id, e.name]);
  const nextMonth = req => { const last = db.get("SELECT MAX(month) v FROM payruns WHERE status IN ('waiting','final')").v; return last && last < req.today.slice(0, 7) ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : req.today.slice(0, 7); };

  app.get('/payroll', (req, res) => {
    const runs = db.all('SELECT * FROM payruns ORDER BY month DESC, id DESC LIMIT 60'), month = nextMonth(req), items = db.all('SELECT i.*, e.name FROM pay_items i JOIN employees e ON e.id=i.employee_id WHERE run_id IS NULL ORDER BY i.month, i.id'), adv = db.all('SELECT DISTINCT a.employee_id id, e.name FROM advances a JOIN employees e ON e.id=a.employee_id ORDER BY e.name').flatMap(x => openAdvances(db, x.id).map(a => ({ ...a, name: x.name }))), unpaid = r => db.get('SELECT COALESCE(SUM(net),0) v FROM paylines WHERE run_id=? AND pay_id IS NULL', r.id).v;
    res.page(t('Payroll'), html`<div class="head"><h1>${t('Payroll')}</h1><div class="actions"><a class="btn" href="/payroll/new?month=${month}">${t('Make the payroll')}</a><a class="btn ghost" href="/payroll/rules">${t('Payroll rules')}</a><a class="btn ghost" href="/commission">${t('Commission')}</a></div></div>
      ${!rulesOn(db, req.today) && html`<p class="card late">${t('The payroll rules are empty. Enter how overtime and unpaid days are paid before the first payroll.')} <a href="/payroll/rules">${t('Payroll rules')}</a></p>`}
      ${table([t('Month'), t('Status'), t('To pay out'), t('Not paid yet')], runs.map(r => html`<tr class="${['refused', 'void'].includes(r.status) ? 'void' : ''}"><td><a href="/payroll/${r.id}">${n(r.month)}</a>${r.note && ` · ${r.note}`}</td><td>${t(RUN[r.status])}</td><td>${money(req, r.net)}</td><td>${r.status === 'final' && money(req, unpaid(r))}</td></tr>`), t('No payroll yet'))}
      <section class="card"><h2>${t('Bonuses and deductions')}</h2>${table([t('Name'), t('Month'), t('Type'), t('Amount'), t('Reason'), ''], items.map(i => html`<tr><td>${i.name}</td><td>${n(i.month)}</td><td>${t(i.kind === 'leave' ? 'Leave not taken' : LINE[i.kind])}</td><td>${money(req, i.kind === 'deduction' ? -i.amount : i.amount)}</td><td>${i.note}</td><td>${post(`/payroll/items/${i.id}/delete`, t('Delete'), { cls: 'link danger', confirm: t('Delete this entry?') })}</td></tr>`), t('Nothing for the next payroll'))}
        ${staff().length > 0 && html`<form method="post" action="/payroll/items" class="row">${keyField()}${field(t('Name'), select('employee_id', staff()))}${field(t('Type'), select('kind', [['bonus', t('Bonus')], ['deduction', t('Deduction')]]))}${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('Month'), input('month', month, { type: 'month', required: true }))}${field(t('Reason'), input('note', '', { required: true }))}<button class="btn">${t('Add')}</button></form>`}</section>
      <section class="card"><h2>${t('Advances to staff')}</h2>${table([t('Name'), t('Date'), t('Amount'), t('Still open'), t('Back per month'), ''], adv.map(a => html`<tr><td>${a.name}</td><td>${n(a.date)}</td><td>${money(req, a.amount)}</td><td>${money(req, a.open)}</td><td>${money(req, a.per_month)}</td><td>${a.open === a.amount && post(`/payroll/advances/${a.id}/void`, t('Cancel'), { cls: 'link danger', confirm: t('Cancel this advance? The money counts as given back today.') })}</td></tr>`), t('No open advances'))}
        ${staff().length > 0 && html`<form method="post" action="/payroll/advances" class="row">${keyField()}${field(t('Name'), select('employee_id', staff()))}${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('Back per month'), numInput('per_month', '', { required: true }), req.s.currency)}${field(t('Paid from'), select('money', moneyAccounts(db).map(a => [a.id, t(a.name)])))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}<button class="btn">${t('Give an advance')}</button></form>`}</section>`);
  });
  const who = req => person(db, req.user, req.body.employee_id), amountOf = (req, k, l) => { const v = toMills(num(req.body[k], l), req.s.dec); if (v <= 0) throw new UserError(t('The amount must be more than zero')); return v; };
  const moneyOf = b => moneyAccounts(db).find(a => a.id === Number(b.money))?.id ?? (() => { throw new UserError(t('Choose “{0}”', t('Cash or bank account'))); })(), past = (req, l) => { const d = date(req.body.date, l); if (d > req.today) throw new UserError(t('The date cannot be in the future')); return d; };
  const monthIn = v => { if (!isMonth(v)) throw new UserError(t('Choose “{0}”', t('Month'))); return v; };
  app.post('/payroll/items', (req, res) => {
    const key = readKey(req.body); db.tx(() => { if (key && db.get('SELECT 1 FROM pay_items WHERE key=?', key)) return; const e = who(req), month = monthIn(req.body.month); if (done(e.id, month)) throw new UserError(t('The payroll of {0} is made. Choose a later month.', month));
      db.insert('pay_items', { employee_id: e.id, month, kind: oneOf(req.body.kind, ['bonus', 'deduction'], t('Type')), amount: amountOf(req, 'amount', t('Amount')), note: str(req.body.note, t('Reason')), key, user_id: req.user.id, at: req.now }); }); res.redirect('/payroll');
  });
  app.post('/payroll/items/:id/delete', (req, res) => { const i = db.get('SELECT * FROM pay_items WHERE id=? AND run_id IS NULL', req.params.id); if (!i) throw new UserError(t('Record not found'), 404); db.remove('pay_items', i.id); res.redirect('/payroll'); });
  app.post('/payroll/advances', (req, res) => {
    const key = readKey(req.body); db.tx(() => { if (key && db.get('SELECT 1 FROM advances WHERE key=?', key)) return; const amount = amountOf(req, 'amount', t('Amount')); db.insert('advances', { employee_id: who(req).id, date: past(req, t('Date')), amount, per_month: Math.min(amount, amountOf(req, 'per_month', t('Back per month'))), money_id: moneyOf(req.body), note: str(req.body.note, t('Note'), { required: false }), key, user_id: req.user.id, at: req.now }); }); res.redirect('/payroll');
  });
  app.post('/payroll/advances/:id/void', (req, res) => { db.tx(() => { const a = db.get('SELECT * FROM advances WHERE id=? AND void_date IS NULL', req.params.id); if (!a) throw new UserError(t('Record not found'), 404); if (openAdvances(db, a.employee_id).find(x => x.id === a.id)?.open !== a.amount) throw new UserError(t('Part of this advance is already paid back')); db.update('advances', a.id, { void_date: req.today }); }); res.redirect('/payroll'); });

  // ---- rules ----
  app.get('/payroll/rules', (req, res) => {
    const example = req.query.example === '1', all = db.all('SELECT r.*, u.name FROM hr_rules r JOIN users u ON u.id=r.user_id ORDER BY starts DESC'), v = example ? EXAMPLE : rulesOn(db, '9999') ?? {}, num1 = (k, unit) => field(t(RULE[k]), numInput(k, v[k]), unit), base = k => field(t(RULE[k]), select(k, [['', t('Choose')], ['basic', t('Basic salary')], ['full', t('Salary with allowances')]], v[k]));
    res.page(t('Payroll rules'), html`<h1>${t('Payroll rules')}</h1><p class="sub">${t('You decide these rules, and nothing is assumed. Have them checked by your accountant or HR adviser before the first real payroll. A change is a new set with a later start; finished payrolls stay as they are.')}</p>
      ${example ? html`<p class="card late">${t('These are examples and are not saved yet. The overtime and end-of-service numbers follow Federal Decree-Law 33 of 2021 as we read it; the 8 hours and the 30 days are common choices. Check every field, then save.')}</p>` : html`<p><a class="btn ghost" href="?example=1">${t('Fill in examples from UAE law')}</a></p>`}
      <form method="post"><section class="card"><h2>${t('Unpaid days')}</h2><div class="grid">${base('off_base')}${num1('day_div', t('Empty means the real days of the month'))}${num1('hours_day')}${num1('grace', t('minutes'))}</div><label class="tick"><input type="checkbox" name="late" value="1" ${v.late === 1 && html`checked`}> ${t(RULE.late)}</label></section>
      <section class="card"><h2>${t('Overtime')}</h2><div class="grid">${base('ot_base')}${['ot_normal', 'ot_night', 'ot_off'].map(k => num1(k, t('% of the normal hour. 100 is the hour alone')))}</div></section>
      <section class="card"><h2>${t('End of service')}</h2><div class="grid">${['eos_first', 'eos_years', 'eos_later', 'eos_min', 'eos_div'].map(k => num1(k))}${num1('eos_cap', t('Empty means no limit'))}</div></section>
      <section class="card"><div class="grid">${field(t('These rules count from'), input('starts', `${req.today.slice(0, 8)}01`, { type: 'date', required: true }))}${field(t('Note'), input('note', '', { placeholder: t('Example: who checked them') }))}</div><button class="btn big">${t('Save')}</button><p class="sub">${t('Fixed in the system: who joins or leaves during a month is paid for the days of the calendar.')}</p></section></form>
      ${all.length > 0 && html`<section class="card"><h2>${t('Rules so far')}</h2>${all.map(r => { const d = JSON.parse(r.data); return html`<details><summary>${t('From')} ${n(r.starts)} · ${r.name}${r.note && ` · ${r.note}`}</summary><dl class="specs">${Object.entries(RULE).filter(([k]) => d[k] != null && d[k] !== '').map(([k, l]) => html`<div><dt>${t(l)}</dt><dd>${typeof d[k] === 'string' ? t(d[k] === 'full' ? 'Salary with allowances' : 'Basic salary') : k === 'late' ? t(d[k] ? 'Yes' : 'No') : n(d[k])}</dd></div>`)}</dl></details>`; })}</section>`}`);
  });
  app.post('/payroll/rules', (req, res) => {
    const b = req.body, starts = date(b.starts, t('These rules count from')), data = { late: b.late === '1' ? 1 : 0 }, base = k => b[k] ? oneOf(b[k], ['basic', 'full'], t(RULE[k])) : null;
    data.off_base = base('off_base'); data.ot_base = base('ot_base');
    for (const [k, o] of Object.entries({ day_div: { min: 1, max: 31 }, hours_day: { min: 1, max: 24 }, grace: { max: 600 }, ot_normal: { max: 1000 }, ot_night: { max: 1000 }, ot_off: { max: 1000 }, eos_first: { max: 366 }, eos_years: { max: 60 }, eos_later: { max: 366 }, eos_min: { max: 60 }, eos_div: { min: 1, max: 31 }, eos_cap: { max: 1000 } })) data[k] = num(b[k], t(RULE[k]), { ...o, empty: null });
    if (data.late && (!data.hours_day || !data.off_base)) throw new UserError(t('To take minutes off, enter the working hours of a day and what unpaid days are taken off'));
    db.tx(() => {
      const last = db.get("SELECT MAX(month) v FROM payruns WHERE status IN ('waiting','final')").v; if (last && starts.slice(0, 7) <= last) throw new UserError(t('The payroll of {0} is made. Choose a later start.', last));
      const row = { data: JSON.stringify(data), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id, at: req.now }, old = db.get('SELECT id FROM hr_rules WHERE starts=?', starts); if (old) db.update('hr_rules', old.id, row); else db.insert('hr_rules', { starts, ...row });
    });
    res.redirect('/payroll/rules');
  });

  // ---- a new payroll ----
  app.get('/payroll/new', (req, res) => {
    const month = isMonth(req.query.month) ? req.query.month : nextMonth(req), list = work(req, month), ok = list.filter(x => x.p), waits = db.all("SELECT u.name FROM users u JOIN employees e ON e.user_id=u.id WHERE EXISTS(SELECT 1 FROM commission_rules c WHERE (c.user_id=u.id OR (c.user_id IS NULL AND u.role='sales')) AND c.starts<=?) AND NOT EXISTS(SELECT 1 FROM commission_statements s WHERE s.user_id=u.id AND s.void=0 AND s.month>=?)", lastDay(month), new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7));
    res.page(t('Make the payroll'), html`<h1>${t('Make the payroll')}</h1><form class="filter">${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>
      ${waits.length > 0 && html`<p class="card late">${t('The commission of last month is not fixed yet for: {0}', waits.map(x => x.name).join(', '))} <a href="/commission">${t('Commission')}</a></p>`}
      ${list.length ? html`<form method="post" action="/payroll/new">${keyField()}<input type="hidden" name="month" value="${month}"><input type="hidden" name="seen" value="${ok.reduce((a, x) => a + x.p.net, 0)}">
        ${table(['', t('Name'), t('How it is made up'), t('To pay out')], list.map(({ e, p, error }) => html`<tr><td>${p && html`<input type="checkbox" name="e_${e.id}" value="1" checked aria-label="${e.name}">`}</td><td>${e.name}<br><small>${p && t('Days: {0}', p.days)}</small></td><td>${error ? html`<span class="late">${error}</span>` : html`${p.lines.map(l => html`<div>${lineText(l)}: ${money(req, l.amount)}</div>`)}${p.warn.map(w => html`<div class="late">${w}</div>`)}`}</td><td>${p && html`<b>${money(req, p.net)}</b>`}</td></tr>`))}
        <dl class="facts"><div><dt>${t('Everyone together')}</dt><dd>${cash(req, ok.reduce((a, x) => a + x.p.net, 0))}</dd></div></dl>${field(t('Note'), input('note'))}
        ${ok.length > 0 && html`<button class="btn big">${asks(req, 'payroll') ? t('Send for approval') : t('Make it final')}</button><p class="sub">${t('Untick people you want to pay later. After this, the days, overtime and commission used here cannot change.')}</p>`}</form>` : html`<p class="empty card">${t('Everyone is already in a payroll of this month.')}</p>`}`);
  });
  const finish = (req, id) => { const r = db.get('SELECT * FROM payruns WHERE id=?', id), end = lastDay(r.month), day = end < req.today ? end : req.today; db.update('payruns', id, { status: 'final', posted: day <= closedUntil(db) ? req.today : day }); };
  const release = id => { for (const [table, col] of [['requests'], ['pay_items'], ['commission_statements']]) for (const x of db.all(`SELECT id FROM ${table} WHERE run_id=?`, id)) db.update(table, x.id, { run_id: null }); };
  app.post('/payroll/new', (req, res) => {
    const id = db.tx(() => {
      const b = req.body, key = readKey(b), same = key && db.get('SELECT id FROM payruns WHERE key=?', key); if (same) return same.id;
      const month = monthIn(b.month); if (`${month}-01` > req.today) throw new UserError(t('This month has not started yet'));
      const all = work(req, month), list = all.filter(x => x.p && b[`e_${x.e.id}`] === '1'); if (!list.length) throw new UserError(t('Choose at least one person'));
      // Somebody changed a time, a salary or a bonus since the page was opened.
      if (b.seen !== undefined && Number(b.seen) !== all.reduce((a, x) => a + (x.p?.net ?? 0), 0)) throw new UserError(t('Something changed since you opened this page. Look at the new amounts and try again.'));
      const sum = f => list.reduce((a, x) => a + f(x.p), 0), of = (...k) => sum(p => p.lines.filter(l => k.includes(l.kind)).reduce((a, l) => a + l.amount, 0)), net = sum(p => p.net), back = -of('advance'), com = of('commission'), eos = of('gratuity');
      const run = db.insert('payruns', { month, status: 'waiting', note: str(b.note, t('Note'), { required: false }), totals: JSON.stringify([['salaries', net + back - com - eos], ['commission', com], ['eos', eos], ['advances', -back], ['wages_due', -net]]), net, key, user_id: req.user.id, at: req.now });
      for (const { e, p } of list) {
        db.insert('paylines', { run_id: run, employee_id: e.id, month, salary: p.salary, net: p.net, data: JSON.stringify({ name: e.name, job: e.job, person_no: e.person_no, days: p.days, lines: p.lines }) });
        for (const [table, ids] of [['requests', p.used.requests], ['commission_statements', p.used.statements], ['pay_items', p.used.items]]) for (const x of ids) db.update(table, x, { run_id: run });
        for (const x of p.used.backs) db.insert('advance_backs', { ...x, run_id: run });
      }
      if (asks(req, 'payroll')) ask(db, req, 'payroll', { info: ['payroll', month, `${fmt(net, req.s.dec)} ${req.s.currency}`], data: { id: run, link: `/payroll/${run}` } }); else finish(req, run);
      return run;
    });
    res.redirect(`/payroll/${id}`);
  });
  onApproved.payroll = (req, a) => { const id = JSON.parse(a.data).id; if (db.get("SELECT 1 FROM payruns WHERE id=? AND status='waiting'", id)) finish(req, id); };
  onRefused.payroll = (req, a) => { const id = JSON.parse(a.data).id; if (db.get("SELECT 1 FROM payruns WHERE id=? AND status='waiting'", id)) { release(id); db.update('payruns', id, { status: 'refused' }); } };

  // ---- somebody leaves ----
  app.get('/payroll/end/:id', (req, res) => {
    const e = person(db, req.user, req.params.id), day = req.query.day ? date(req.query.day, t('Last day of work')) : '', types = db.all('SELECT * FROM leave_types WHERE days_year>0'); let r, error;
    if (e.left_on) throw new UserError(t('This person has already left')); if (day && day < e.joined) throw new UserError(t('The end is before the start'));
    if (day) try { r = endOf(db, req.s, e, day); } catch (x) { if (!(x instanceof UserError)) throw x; error = x.message; }
    const rest = day ? types.map(y => ({ y, left: Math.max(0, balanceOf(db, req.s, e, y, day).left) })) : [], one = r?.one ?? 0, pay = day && payOn(db, e.id, day);
    res.page(t('This person leaves'), html`<h1>${t('This person leaves')}: ${e.name}</h1><form class="card"><div class="row">${field(t('Last day of work'), input('day', day, { type: 'date', required: true }))}<button class="btn">${t('Work it out')}</button></div></form>
      ${error && html`<p class="card late">${error}. <a href="/payroll/rules">${t('Payroll rules')}</a></p>`}
      ${day && html`${r && html`<section class="card"><h2>${t('End of service by your rules')}</h2><dl class="specs"><div><dt>${t('Days from the first to the last')}</dt><dd>${n(r.total)}</dd></div><div><dt>${t('Unpaid days, not counted')}</dt><dd>${n(r.unpaid)}</dd></div><div><dt>${t('Years that count')}</dt><dd>${n(Math.round(r.served * 1000) / 1000)}</dd></div><div><dt>${t('Basic salary of one day')}</dt><dd>${money(req, r.one)}</dd></div><div><dt>${t('Days to pay')}</dt><dd>${n(Math.round(r.counted * 100) / 100)}</dd></div><div><dt>${t('Amount')}</dt><dd><b>${cash(req, r.sum)}</b>${r.capped && html` · ${t('limited by your rules')}`}</dd></div></dl></section>`}
        <form method="post" class="card" data-confirm="${t('Save the last day and put these amounts into the last payroll?')}">${keyField()}<input type="hidden" name="day" value="${day}"><div class="grid">${field(t('End of service'), numInput('gratuity', r ? r.sum / 1000 : ''), req.s.currency)}${field(t('Leave not taken'), numInput('leave', one ? roundMills(rest.reduce((a, x) => a + x.left, 0) * one, req.s.dec) / 1000 : ''), rest.length ? html`${rest.map(x => `${t(x.y.name)}: ${t('Days: {0}', x.left)}`).join(', ')}` : req.s.currency)}${field(t('Why'), input('why', '', { required: true }))}</div><p class="sub">${t('Check both amounts with your adviser; you can change them. The last payroll also takes back what is open of advances.')}</p><button class="btn big" ${!pay && html`disabled`}>${t('Save')}</button></form>`}`);
  });
  app.post('/payroll/end/:id', (req, res) => {
    db.tx(() => {
      const e = person(db, req.user, req.params.id), b = req.body, day = date(b.day, t('Last day of work')), month = day.slice(0, 7), why = str(b.why, t('Why')); if (e.left_on) throw new UserError(t('This person has already left')); if (day < e.joined) throw new UserError(t('The end is before the start'));
      if (db.get("SELECT 1 FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND l.month>=? AND r.status IN ('waiting','final')", e.id, month)) throw new UserError(t('The payroll of {0} is made. Cancel it first, so that the last month is worked out again.', month));
      db.update('employees', e.id, { left_on: day, left_why: why });
      for (const [kind, note] of [['gratuity', ''], ['leave', '']]) { const v = toMills(num(b[kind], t(kind === 'leave' ? 'Leave not taken' : LINE.gratuity), { empty: 0 }), req.s.dec); if (v > 0) db.insert('pay_items', { employee_id: e.id, month, kind, amount: v, note, user_id: req.user.id, at: req.now }); }
    });
    res.redirect(`/payroll/new?month=${req.body.day.slice(0, 7)}`);
  });

  // ---- one payroll ----
  app.get('/payroll/:id', (req, res) => {
    const r = runOf(req), list = db.all(`${LINES} WHERE run_id=? ORDER BY e.name`, r.id), pays = db.all('SELECT w.*, a.name account FROM wage_pays w JOIN accounts a ON a.id=w.money_id WHERE run_id=? ORDER BY w.id', r.id), open = list.filter(l => !l.pay_id && l.net > 0);
    res.page(`${t('Payroll')} ${r.month}`, html`<div class="head"><h1>${t('Payroll')} ${n(r.month)}</h1><div class="actions"><b>${t(RUN[r.status])}</b>${r.status === 'final' && html`<a class="btn ghost" href="/payroll/${r.id}/list.csv">${t('Salary list as CSV')}</a>`}</div></div>
      <dl class="facts"><div><dt>${t('To pay out')}</dt><dd>${cash(req, r.net)}</dd></div><div><dt>${t('Not paid yet')}</dt><dd>${cash(req, r.status === 'final' ? open.reduce((a, l) => a + l.net, 0) : 0)}</dd></div></dl><p class="sub">${t('Made by')} ${r.who} · ${n(r.at)}${r.note && ` · ${r.note}`}${r.void_why && ` · ${r.void_why}`}</p>
      ${r.status === 'final' && open.length > 0 ? html`<form method="post" action="/payroll/${r.id}/pay" class="card" data-confirm="${t('Record these salaries as paid?')}"><h2>${t('Record the payment')}</h2>${keyField()}` : html`<section class="card">`}
        ${table(['', t('Name'), t('How it is made up'), t('To pay out'), t('Paid'), ''], list.map(l => html`<tr><td>${r.status === 'final' && !l.pay_id && l.net > 0 && html`<input type="checkbox" name="l_${l.id}" value="1" checked aria-label="${l.name}">`}</td><td>${l.name}</td><td>${JSON.parse(l.data).lines.map(x => html`<div>${lineText(x)}: ${money(req, x.amount)}</div>`)}</td><td><b>${money(req, l.net)}</b></td><td>${l.pay_id ? n(pays.find(p => p.id === l.pay_id).date) : ''}</td><td><a href="/payslips/${l.id}">${t('Payslip')}</a></td></tr>`))}
      ${r.status === 'final' && open.length > 0 ? html`<div class="row">${field(t('Paid from'), select('money', moneyAccounts(db).map(a => [a.id, t(a.name)]), moneyAccounts(db).find(a => a.key === 'bank')?.id))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}<button class="btn">${t('Record as paid')}</button></div></form>` : html`</section>`}
      ${pays.length > 0 && html`<section class="card"><h2>${t('Payments')}</h2>${table([t('Date'), t('Account'), t('Amount'), ''], pays.map(p => html`<tr class="${p.void_date ? 'void' : ''}"><td>${n(p.date)}</td><td>${t(p.account)}</td><td>${money(req, p.amount)}</td><td>${p.void_date ? t('Cancelled') : post(`/payroll/pays/${p.id}/void`, t('Cancel'), { cls: 'link danger', confirm: t('Cancel this payment?') })}</td></tr>`))}</section>`}
      ${r.status === 'final' && !list.some(l => l.pay_id) && decides(req.user, req.s, 'payroll') && html`<details class="card"><summary>${t('Cancel this payroll')}</summary><form method="post" action="/payroll/${r.id}/void" class="row">${field(t('Reason'), input('why', '', { required: true }))}<button class="btn danger">${t('Cancel this payroll')}</button></form></details>`}
      ${r.status === 'waiting' && r.user_id === req.user.id && post(`/payroll/${r.id}/back`, t('Take back'), { cls: 'btn ghost' })}`);
  });
  app.post('/payroll/:id/back', (req, res) => { db.tx(() => { const r = runOf(req); if (r.status !== 'waiting' || r.user_id !== req.user.id) throw new UserError(t('This cannot be taken back')); dropAsks(db, "kind='payroll' AND json_extract(data,'$.id')=?", r.id); release(r.id); db.update('payruns', r.id, { status: 'refused' }); }); res.redirect('/payroll'); });
  app.post('/payroll/:id/pay', (req, res) => {
    db.tx(() => {
      const r = runOf(req), key = readKey(req.body); if (key && db.get('SELECT 1 FROM wage_pays WHERE key=?', key)) return; if (r.status !== 'final') throw new UserError(t('This payroll is not final'));
      const list = db.all('SELECT * FROM paylines WHERE run_id=? AND pay_id IS NULL AND net>0', r.id).filter(l => req.body[`l_${l.id}`] === '1'); if (!list.length) throw new UserError(t('Choose at least one person'));
      const id = db.insert('wage_pays', { run_id: r.id, date: past(req, t('Date')), money_id: moneyOf(req.body), amount: list.reduce((a, l) => a + l.net, 0), key, user_id: req.user.id, at: req.now }); for (const l of list) db.update('paylines', l.id, { pay_id: id });
    });
    res.redirect(`/payroll/${req.params.id}`);
  });
  app.post('/payroll/pays/:id/void', (req, res) => { const p = db.get('SELECT * FROM wage_pays WHERE id=? AND void_date IS NULL', req.params.id); if (!p) throw new UserError(t('Record not found'), 404); db.tx(() => { db.update('wage_pays', p.id, { void_date: req.today }); for (const l of db.all('SELECT id FROM paylines WHERE pay_id=?', p.id)) db.update('paylines', l.id, { pay_id: null }); }); res.redirect(`/payroll/${p.run_id}`); });
  app.post('/payroll/:id/void', (req, res) => {
    db.tx(() => { const r = runOf(req); if (!decides(req.user, req.s, 'payroll')) throw new UserError(t('You do not have permission for this change'), 403); if (r.status !== 'final' || db.get('SELECT 1 FROM paylines WHERE run_id=? AND pay_id IS NOT NULL', r.id)) throw new UserError(t('First cancel the payments of this payroll')); release(r.id); db.update('payruns', r.id, { status: 'void', void_date: req.today, void_why: str(req.body.why, t('Reason')) }); });
    res.redirect(`/payroll/${req.params.id}`);
  });
  app.get('/payroll/:id/list.csv', (req, res) => {
    const r = runOf(req); if (r.status !== 'final') throw new UserError(t('This payroll is not final')); const kinds = Object.keys(LINE), rows = db.all(`${LINES} WHERE run_id=? ORDER BY e.name`, r.id);
    res.attachment(`salaries-${r.month}.csv`).type('text/csv').send(toCsv([['number', 'name', 'bank', 'iban', 'month', 'days', ...kinds, 'net'], ...rows.map(l => { const d = JSON.parse(l.data); return [l.person_no, l.name, l.bank, l.iban, l.month, d.days, ...kinds.map(k => d.lines.filter(x => x.kind === k).reduce((a, x) => a + x.amount, 0) / 1000), l.net / 1000]; })]));
  });
  // A payslip is for the person it belongs to and for those who make the payroll.
  app.get('/payslips/:id', (req, res) => {
    const l = db.get(`${LINES} WHERE l.id=?`, req.params.id), r = l && db.get('SELECT * FROM payruns WHERE id=?', l.run_id), boss = can(req.user, 'payroll') && !req.user.branch_id; if (!l || !(boss || (l.employee_id === req.user.employee_id && r.status === 'final'))) throw new UserError(t('Record not found'), 404);
    const d = JSON.parse(l.data), plus = d.lines.filter(x => x.amount > 0), minus = d.lines.filter(x => x.amount < 0), part = (title, rows) => rows.length > 0 && html`<h3>${title}</h3>${table([t('What'), t('Amount')], rows.map(x => html`<tr><td>${lineText(x)}</td><td>${money(req, x.amount)}</td></tr>`))}`, paid = l.pay_id && db.get('SELECT date FROM wage_pays WHERE id=?', l.pay_id).date;
    res.page(t('Payslip'), html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a class="btn ghost" href="${boss ? `/payroll/${r.id}` : '/me'}">${t('Back')}</a></div>
      <article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p></div><div><h1>${t('Payslip')}</h1><p>${n(l.month)}</p></div></header><i class="bar"></i><p class="to"><b>${d.name}</b>${d.job && html`<br>${d.job}`}${d.person_no && html`<br>${t('Staff number')}: ${n(d.person_no)}`}<br>${t('Days: {0}', d.days)}</p>
      ${part(t('Pay'), plus)}${part(t('Taken off'), minus)}<dl class="totals"><div class="grand"><dt>${t('To pay out')}</dt><dd>${cash(req, l.net)}</dd></div>${paid && html`<div><dt>${t('Paid')}</dt><dd>${n(paid)}</dd></div>`}</dl>${r.status !== 'final' && html`<p class="stamp">${t(RUN[r.status])}</p>`}</article>`, { print: true });
  });
}
