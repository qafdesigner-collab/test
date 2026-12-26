import { t } from '../public/i18n.js';
import { readFile, rm } from 'node:fs/promises';
import { UserError, html, str, num, date, oneOf, can } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, options, table, post, n } from './layout.js';
import { receive } from './files.js';
import { parseCsv } from './masters.js';
import { DAYS } from './plan.js';
import { plusDays } from './schedule.js';
import { ask, asks, onApproved, onRefused } from './approvals.js';
import { person, working, scopeOf, expiring, DOC_KINDS, leftText } from './staff.js';

/* Coming and going, leave and overtime. One line a day per person: when they came and when they left. */
export const OT = { normal: 'Normal overtime', night: 'At night', off: 'On a day off or holiday' };
export const REQ_STATUS = { open: 'Waiting', waiting: 'Waiting for the last approval', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' };
export const DAY_STATUS = { ok: 'Present', in: 'At work now', late: 'Late', early: 'Left early', missing: 'A time is missing', absent: 'Absent', leave: 'On leave', off: 'Day off', none: 'Nothing recorded' };
const minutes = x => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
export const hhmm = m => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const time = (v, l) => { const s = str(v, l, { required: false, max: 8 }); if (s && !/^([01]\d|2[0-3]):[0-5]\d/.test(s)) throw new UserError(t('Invalid time in “{0}”', l)); return s.slice(0, 5); };
const shiftOf = (db, e) => e.shift_id ? db.get('SELECT * FROM shifts WHERE id=?', e.shift_id) : null;
// Is this a working day of the person? Their shift says so, or the working days of the press; holidays are nobody's.
export function workdayOf(db, s, e) {
  const sh = shiftOf(db, e), days = (sh?.days ?? String(s.workdays ?? '1,2,3,4,5,6')).split(',').map(Number), off = new Set(db.all('SELECT date FROM days_off').map(x => x.date));
  return d => days.includes(new Date(d).getUTCDay()) && !off.has(d);
}
export const leavesOf = (db, id) => db.all("SELECT r.*, y.name, y.counts, y.tiers FROM requests r JOIN leave_types y ON y.id=r.type_id WHERE r.employee_id=? AND r.kind='leave' AND r.status='approved' ORDER BY r.starts, r.id", id);
export const span = (a, b) => { const out = []; for (let d = a; d <= b; d = plusDays(d, 1)) out.push(d); return out; };
export const countDays = (list, type, works) => list.filter(d => type.counts === 'calendar' || works(d)).length;
// The days of a person between two dates: planned time, what was recorded and what it means.
export function daysOf(db, s, e, from, to, today, clock) {
  const sh = shiftOf(db, e), works = workdayOf(db, s, e), marks = new Map(db.all('SELECT * FROM attendance WHERE employee_id=? AND date BETWEEN ? AND ?', e.id, from, to).map(a => [a.date, a])), leaves = leavesOf(db, e.id), night = sh && sh.ends <= sh.starts;
  return span(from < e.joined ? e.joined : from, e.left_on && e.left_on < to ? e.left_on : to).map(d => {
    const a = marks.get(d), leave = leaves.find(l => l.starts <= d && d <= l.ends), work = works(d), out = { date: d, a, leave, work, late: 0, early: 0, worked: 0 };
    if (a?.time_in && a.time_out) { let m = minutes(a.time_out) - minutes(a.time_in); if (m < 0) m += 1440; out.worked = Math.max(0, m - (sh?.break_min ?? 0)); }
    if (sh && work && a?.time_in) { const v = minutes(a.time_in) - minutes(sh.starts); out.late = Math.max(0, v < -720 ? v + 1440 : v); }
    if (sh && work && a?.time_out) { const end = minutes(sh.ends) + (night ? 1440 : 0), got = minutes(a.time_out) + (night && a.time_out <= (a.time_in || sh.starts) ? 1440 : 0); out.early = night || got >= minutes(a.time_in || '00:00') ? Math.max(0, end - got) : 0; }
    // Somebody who is still at work has no time missing yet.
    const open = a?.time_in && !a.time_out && (d === today || (night && plusDays(d, 1) === today && clock < '14:00'));
    out.status = leave ? 'leave' : a?.absent ? 'absent' : a && (a.time_in || a.time_out) ? open ? 'in' : !a.time_in || !a.time_out ? 'missing' : out.late ? 'late' : out.early ? 'early' : 'ok' : !work ? 'off' : 'none';
    return out;
  });
}
// Leave earned, corrected and taken so far. Earned evenly over the year of service; other agreements go in as a correction.
export function balanceOf(db, s, e, type, day) {
  if (!type.days_year) return null;
  const works = workdayOf(db, s, e), from = e.leave_from > e.joined ? e.leave_from : e.joined, end = e.left_on && e.left_on < day ? e.left_on : day, served = Math.max(0, (Date.parse(end) - Date.parse(from)) / 864e5 + 1), earned = type.days_year * served / 365;
  const fixed = db.get('SELECT COALESCE(SUM(days),0) v FROM leave_adjust WHERE employee_id=? AND type_id=?', e.id, type.id).v, taken = leavesOf(db, e.id).filter(l => l.type_id === type.id).reduce((a, l) => a + countDays(span(l.starts > from ? l.starts : from, l.ends), l, works), 0);
  return { earned: Math.round(earned * 10) / 10, fixed, taken, left: Math.round((earned + fixed - taken) * 10) / 10 };
}
// What a payroll has used stays as it was.
export const paidMonth = (db, id, day) => Boolean(db.get("SELECT 1 FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND l.month=? AND r.status IN ('waiting','final')", id, day.slice(0, 7)));
const notPaid = (db, id, from, to = from) => { for (const d of span(from, to)) if (paidMonth(db, id, d)) throw new UserError(t('The payroll of {0} is made, so its days cannot change. Add the difference as a bonus or deduction.', d.slice(0, 7))); };
const save = (db, req, id, day, row, source) => { const a = db.get('SELECT * FROM attendance WHERE employee_id=? AND date=?', id, day), all = { ...row, source, user_id: req.user.id, at: req.now }; if (a) db.update('attendance', a.id, all); else db.insert('attendance', { employee_id: id, date: day, ...all }); };
const openDay = (db, e, today, clock) => { const last = db.get("SELECT * FROM attendance WHERE employee_id=? AND time_in<>'' AND time_out='' AND date>=? ORDER BY date DESC LIMIT 1", e.id, plusDays(today, -1)), sh = shiftOf(db, e); return last && (last.date === today || (sh && sh.ends <= sh.starts && clock < '14:00')) ? last : null; };
export const typeName = r => r.kind === 'leave' ? r.type : r.kind === 'overtime' ? t('Overtime') : t('Correct a time');
const REQ = `SELECT r.*, e.name, e.user_id own, y.name type, u.name decider FROM requests r JOIN employees e ON e.id=r.employee_id LEFT JOIN leave_types y ON y.id=r.type_id LEFT JOIN users u ON u.id=r.decided_by`;
const what = r => r.kind === 'leave' ? html`${n(r.starts)} → ${n(r.ends)}` : r.kind === 'overtime' ? html`${n(r.starts)} · ${n(r.hours)} ${t('hours')} · ${t(OT[r.rate])}` : html`${n(r.starts)} · ${n(`${r.time_in || '–'} → ${r.time_out || '–'}`)}`;
export const openRequests = (db, u) => can(u, 'attendance') ? db.all(`${REQ} WHERE r.status='open' ${scopeOf(u)} ORDER BY r.starts, r.id`).filter(r => u.role === 'admin' || r.own !== u.id) : [];
export const requestCard = (r, back) => html`<article class="todo"><div><b>${r.name}: ${typeName(r)}</b><br>${what(r)}${r.reason && html`<br><span class="sub">${r.reason}</span>`}</div><form method="post" action="/requests/${r.id}" class="do">${back && html`<input type="hidden" name="back" value="/">`}${input('answer', '', { placeholder: t('Note. Needed when you refuse'), 'aria-label': t('Note') })}<button class="btn" name="ok" value="1">${t('Approve')}</button><button class="btn ghost" name="ok" value="0">${t('Refuse')}</button></form></article>`;
// The buttons for coming and leaving, also on the home page.
export function clockCard(db, req) {
  if (!req.user.employee_id) return null;
  const e = db.get('SELECT * FROM employees WHERE id=?', req.user.employee_id), clock = req.now.slice(11, 16), open = openDay(db, e, req.today, clock), today = db.get('SELECT * FROM attendance WHERE employee_id=? AND date=?', e.id, req.today);
  return html`<article class="todo"><div><b>${open ? t('You are at work since {0}', open.time_in) : today?.time_out ? t('You worked today from {0} to {1}', today.time_in || '–', today.time_out) : t('Not at work yet')}</b><br><a href="/me">${t('My work')}</a></div><div class="do">${open ? post('/me/clock', t('I am leaving'), { cls: 'btn', fields: { what: 'out' } }) : !today?.time_in && post('/me/clock', t('I am here'), { cls: 'btn', fields: { what: 'in' } })}</div></article>`;
}

export function attendanceRoutes(app, db, dir) {
  const hr = need('attendance'), types = () => db.all('SELECT * FROM leave_types WHERE active=1 ORDER BY id'), clockOf = req => req.now.slice(11, 16);
  const mayChange = (req, e) => { if (e.user_id === req.user.id && req.user.role !== 'admin') throw new UserError(t('Your own times have to be changed by somebody else'), 403); };
  const reqTable = (rows, act) => table([t('What'), t('When'), t('Reason'), t('Status'), ''], rows.map(r => html`<tr><td>${typeName(r)}</td><td>${what(r)}</td><td>${r.reason}</td><td>${t(REQ_STATUS[r.status])}${r.decider && html`<br><small>${r.decider}</small>`}${r.answer && html`<br><small>${r.answer}</small>`}</td><td>${act(r)}</td></tr>`), t('No requests yet'));
  const forms = (action, today) => html`<div class="cols"><form method="post" action="${action}" class="card"><h2>${t('Leave')}</h2><input type="hidden" name="kind" value="leave">${types().length ? html`${field(t('Type'), select('type_id', types().map(y => [y.id, t(y.name)])))}${field(t('First day'), input('starts', '', { type: 'date', required: true }))}${field(t('Last day'), input('ends', '', { type: 'date', required: true }))}${field(t('Reason'), input('reason'))}<button class="btn">${t('Ask for leave')}</button>` : html`<p class="empty">${t('No types of leave yet. The office adds them under Shifts and leave.')}</p>`}</form>
      <form method="post" action="${action}" class="card"><h2>${t('Overtime')}</h2><input type="hidden" name="kind" value="overtime">${field(t('Date'), input('starts', today, { type: 'date', required: true }))}${field(t('Hours'), numInput('hours', '', { required: true }))}${field(t('When'), select('rate', options(OT)))}${field(t('Reason'), input('reason', '', { required: true }))}<button class="btn">${t('Ask for overtime')}</button></form>
      <form method="post" action="${action}" class="card"><h2>${t('Correct a time')}</h2><input type="hidden" name="kind" value="fix">${field(t('Date'), input('starts', today, { type: 'date', required: true }))}${field(t('Came at'), input('time_in', '', { type: 'time' }))}${field(t('Left at'), input('time_out', '', { type: 'time' }))}${field(t('Reason'), input('reason', '', { required: true }))}<button class="btn">${t('Ask for the correction')}</button></form></div>`;
  function makeRequest(req, e) {
    const b = req.body, kind = oneOf(b.kind, ['leave', 'overtime', 'fix'], t('What')), starts = date(b.starts, t('Date')), row = { employee_id: e.id, kind, starts, ends: starts, reason: str(b.reason, t('Reason'), { required: kind !== 'leave', max: 500 }), user_id: req.user.id, at: req.now };
    if (starts < e.joined || (e.left_on && starts > e.left_on)) throw new UserError(t('This day is outside the time the person works here'));
    if (kind === 'leave') {
      const y = types().find(x => x.id === Number(b.type_id)); if (!y) throw new UserError(t('Choose “{0}”', t('Type'))); row.type_id = y.id; row.ends = date(b.ends, t('Last day'));
      if (row.ends < starts) throw new UserError(t('The end is before the start')); if (row.ends > plusDays(starts, 366)) throw new UserError(t('Leave can be at most one year long'));
      if (db.get("SELECT 1 FROM requests WHERE employee_id=? AND kind='leave' AND status IN ('open','approved') AND starts<=? AND ends>=?", e.id, row.ends, starts)) throw new UserError(t('There is already leave on these days'));
    } else if (starts > req.today && kind === 'fix') throw new UserError(t('The date cannot be in the future'));
    if (kind === 'overtime') { row.hours = num(b.hours, t('Hours'), { min: 0.25, max: 24 }); row.rate = oneOf(b.rate, Object.keys(OT), t('When')); }
    if (kind === 'fix') { row.time_in = time(b.time_in, t('Came at')); row.time_out = time(b.time_out, t('Left at')); if (!row.time_in && !row.time_out) throw new UserError(t('Enter at least one time')); }
    return db.insert('requests', row);
  }
  // A yes takes effect at once, except when overtime needs one more yes by the approval rules.
  function finish(req, r, by = req.user.id) {
    if (r.kind !== 'overtime') notPaid(db, r.employee_id, r.starts, r.ends);
    if (r.kind === 'leave') for (const a of db.all('SELECT id FROM attendance WHERE employee_id=? AND absent=1 AND date BETWEEN ? AND ?', r.employee_id, r.starts, r.ends)) db.update('attendance', a.id, { absent: 0 });
    if (r.kind === 'fix') { const a = db.get('SELECT * FROM attendance WHERE employee_id=? AND date=?', r.employee_id, r.starts); save(db, req, r.employee_id, r.starts, { time_in: r.time_in || a?.time_in || '', time_out: r.time_out || a?.time_out || '', absent: 0, note: r.reason }, 'request'); }
    db.update('requests', r.id, { status: 'approved', decided_by: by, decided_at: req.now });
  }
  onApproved.overtime = (req, a) => { const r = db.get("SELECT * FROM requests WHERE id=? AND status='waiting'", JSON.parse(a.data).id); if (r) finish(req, r); };
  onRefused.overtime = (req, a) => { const r = db.get("SELECT * FROM requests WHERE id=? AND status='waiting'", JSON.parse(a.data).id); if (r) db.update('requests', r.id, { status: 'refused', decided_by: req.user.id, decided_at: req.now }); };

  // ---- my work ----
  const me = req => { if (!req.user.employee_id) throw new UserError(t('Your login is not linked to a staff file yet. Ask the office to do it.'), 404); return person(db, { ...req.user, branch_id: null }, req.user.employee_id); };
  app.get('/me', (req, res) => {
    const e = me(req), from = `${req.today.slice(0, 8)}01`, days = daysOf(db, req.s, e, from, req.today, req.today, clockOf(req)).toReversed(), rows = db.all(`${REQ} WHERE r.employee_id=? ORDER BY r.id DESC LIMIT 30`, e.id), docs = expiring(db, req.s, req.user, req.today, e.id), slips = db.all("SELECT l.id, l.month, l.net FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND r.status='final' ORDER BY l.month DESC LIMIT 24", e.id);
    res.page(t('My work'), html`<h1>${t('My work')}</h1>${clockCard(db, req)}
      ${types().some(y => y.days_year > 0) && html`<dl class="facts">${types().filter(y => y.days_year > 0).map(y => html`<div><dt>${t(y.name)}: ${t('days left')}</dt><dd>${n(balanceOf(db, req.s, e, y, req.today).left)}</dd></div>`)}</dl>`}
      ${docs.length > 0 && html`<section class="card"><h2>${t('My documents that run out')}</h2><ul class="list">${docs.map(x => html`<li>${t(DOC_KINDS[x.kind])} <span>${n(x.expires)} · ${leftText(x)}</span></li>`)}</ul></section>`}
      ${forms('/me/requests', req.today)}<section class="card"><h2>${t('My requests')}</h2>${reqTable(rows, r => r.status === 'open' && post(`/me/requests/${r.id}/cancel`, t('Take back')))}</section>
      <section class="card"><h2>${t('This month')}</h2>${dayTable(days)}</section>
      ${slips.length > 0 && html`<section class="card"><h2>${t('My payslips')}</h2><ul class="list">${slips.map(l => html`<li><a href="/payslips/${l.id}">${n(l.month)}</a></li>`)}</ul></section>`}`);
  });
  const dayTable = days => table([t('Date'), t('Came at'), t('Left at'), t('Hours'), t('Status')], days.map(d => html`<tr><td>${n(d.date)} <small>${t(DAYS[new Date(d.date).getUTCDay()])}</small></td><td>${n(d.a?.time_in ?? '')}</td><td>${n(d.a?.time_out ?? '')}</td><td>${d.worked > 0 && n(hhmm(d.worked))}</td><td>${mark(d)}</td></tr>`), t('Nothing recorded'));
  const mark = d => html`<span class="${['missing', 'absent', 'late'].includes(d.status) ? 'late' : ''}">${t(DAY_STATUS[d.status])}</span>${d.leave && html` <small>${t(d.leave.name)}</small>`}${d.late > 0 && html` <small>${t('{0} min late', d.late)}</small>`}${d.early > 0 && html` <small>${t('{0} min early', d.early)}</small>`}`;
  app.post('/me/clock', (req, res) => {
    db.tx(() => {
      const e = me(req), clock = clockOf(req), open = openDay(db, e, req.today, clock);
      if (req.body.what === 'out') { if (!open) throw new UserError(t('You have not checked in. Ask for a correction below.')); db.update('attendance', open.id, { time_out: clock, at: req.now }); }
      else { if (db.get("SELECT 1 FROM attendance WHERE employee_id=? AND date=? AND time_in<>''", e.id, req.today)) throw new UserError(t('You have already checked in today')); save(db, req, e.id, req.today, { time_in: clock, absent: 0 }, 'self'); }
    });
    res.redirect(req.body.back === '/' ? '/' : '/me');
  });
  app.post('/me/requests', (req, res) => { db.tx(() => makeRequest(req, me(req))); res.redirect('/me'); });
  app.post('/me/requests/:id/cancel', (req, res) => { const r = db.get("SELECT * FROM requests WHERE id=? AND employee_id=? AND status='open'", req.params.id, me(req).id); if (!r) throw new UserError(t('Record not found'), 404); db.update('requests', r.id, { status: 'cancelled' }); res.redirect('/me'); });

  // ---- office ----
  app.get('/attendance', hr, (req, res) => {
    const day = /^\d{4}-\d\d-\d\d$/.test(req.query.date ?? '') && req.query.date <= req.today ? date(req.query.date, t('Date')) : req.today, list = working(db, req.user, day).map(e => ({ e, d: daysOf(db, req.s, e, day, day, req.today, clockOf(req))[0] })), count = (...k) => list.filter(x => k.includes(x.d.status)).length, left = list.filter(x => x.d.status === 'none').length;
    res.page(t('Attendance'), html`<div class="head"><h1>${t('Attendance')}</h1><dl class="facts"><div><dt>${t('Came')}</dt><dd>${n(count('ok', 'in', 'late', 'early', 'missing'))}</dd></div><div><dt>${t('Absent')}</dt><dd>${n(count('absent'))}</dd></div><div><dt>${t('On leave')}</dt><dd>${n(count('leave'))}</dd></div><div class="${left && day < req.today ? 'late' : ''}"><dt>${t('Nothing recorded')}</dt><dd>${n(left)}</dd></div></dl></div>
      <form class="filter"><a class="btn ghost small" href="?date=${plusDays(day, -1)}">${t('Day before')}</a>${input('date', day, { type: 'date', max: req.today, 'aria-label': t('Date') })}<button class="btn ghost">${t('Show')}</button>${day < req.today && html`<a class="btn ghost small" href="?date=${plusDays(day, 1)}">${t('Next day')}</a>`}</form>
      ${table([t('Name'), t('Status'), t('Came at'), t('Left at'), t('Hours'), ''], list.map(({ e, d }) => html`<tr><td><a href="/attendance/person/${e.id}">${e.name}</a><br><small>${e.department && t(e.department)}</small></td><td>${mark(d)}</td><td>${n(d.a?.time_in ?? '')}</td><td>${n(d.a?.time_out ?? '')}</td><td>${d.worked > 0 && n(hhmm(d.worked))}</td>
        <td><details><summary class="btn small ghost">${t('Change')}</summary><form method="post" class="row"><input type="hidden" name="id" value="${e.id}"><input type="hidden" name="date" value="${day}">${field(t('Came at'), input('time_in', d.a?.time_in, { type: 'time' }))}${field(t('Left at'), input('time_out', d.a?.time_out, { type: 'time' }))}${field(t('Why'), input('note', d.a?.note, { required: true }))}<button class="btn small" name="what" value="time">${t('Save')}</button><button class="btn small ghost" name="what" value="absent">${t('Absent')}</button></form></details></td></tr>`), t('Nobody works here on this day'))}
      ${left > 0 && day < req.today && post('/attendance/absent', t('Mark the {0} without a record as absent', left), { cls: 'btn ghost', fields: { date: day }, confirm: t('Mark everyone without a record on this day as absent? It is taken off their pay by your payroll rules.') })}
      <details class="card"><summary>${t('Import from an attendance machine')}</summary><p class="sub">${t('Export the times from the machine as CSV with these columns: staff number, date (2026-01-31), came, left (08:00). The first row holds the names: number, date, in, out. If any row has a mistake, nothing is saved.')}</p><form method="post" enctype="multipart/form-data" action="/attendance/import" class="upload plain">${field(t('CSV file'), html`<input type="file" name="file" accept=".csv" required>`)}<button class="btn ghost">${t('Import')}</button></form></details>`);
  });
  app.post('/attendance', hr, (req, res) => {
    const b = req.body, day = date(b.date, t('Date')), e = person(db, req.user, b.id), absent = b.what === 'absent', note = str(b.note, t('Why')); mayChange(req, e);
    if (day > req.today) throw new UserError(t('The date cannot be in the future')); if (day < e.joined || (e.left_on && day > e.left_on)) throw new UserError(t('This day is outside the time the person works here'));
    if (absent && leavesOf(db, e.id).some(l => l.starts <= day && day <= l.ends)) throw new UserError(t('There is already leave on these days'));
    const a = time(b.time_in, t('Came at')), z = time(b.time_out, t('Left at')); if (!absent && !a && !z) throw new UserError(t('Enter at least one time'));
    db.tx(() => { notPaid(db, e.id, day); save(db, req, e.id, day, absent ? { time_in: '', time_out: '', absent: 1, note } : { time_in: a, time_out: z, absent: 0, note }, 'office'); });
    res.redirect(`/attendance?date=${day}`);
  });
  app.post('/attendance/absent', hr, (req, res) => {
    const day = date(req.body.date, t('Date')); if (day >= req.today) throw new UserError(t('The day has to be over'));
    db.tx(() => { for (const e of working(db, req.user, day)) if ((e.user_id !== req.user.id || req.user.role === 'admin') && !paidMonth(db, e.id, day) && daysOf(db, req.s, e, day, day, req.today, clockOf(req))[0].status === 'none') save(db, req, e.id, day, { absent: 1 }, 'office'); });
    res.redirect(`/attendance?date=${day}`);
  });
  app.post('/attendance/import', hr, async (req, res) => {
    const { got: { file, thumb }, failed } = await receive(req, dir, 2 * 1024 * 1024); let rows;
    try {
      if (file?.tooBig) throw new UserError(t('The file is larger than {0} MB', 2), 413); if (failed || !file?.size) throw new UserError(t('Choose a file'));
      try { rows = parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file.path))); } catch { throw new UserError(t('Save the file as “CSV UTF-8” in Excel and try again')); }
    } finally { for (const x of [file, thumb]) if (x) await rm(x.path, { force: true }); }
    const [head = [], ...body] = rows, at = Object.fromEntries(['number', 'date', 'in', 'out'].map(k => [k, head.findIndex(h => h.trim().toLowerCase() === k)]));
    if (Object.values(at).some(i => i < 0)) throw new UserError(t('The first row must hold these names: number, date, in, out')); if (body.length > 5000) throw new UserError(t('Import at most 5,000 rows at a time'));
    db.tx(() => body.forEach((r, i) => {
      try {
        const no = (r[at.number] ?? '').trim(), e = no && db.get(`SELECT * FROM employees e WHERE person_no=? ${scopeOf(req.user)}`, no); if (!e) throw new UserError(t('No person has the staff number “{0}”', no));
        const day = date(r[at.date], t('Date')), a = time(r[at.in], t('Came at')), z = time(r[at.out], t('Left at')), old = db.get('SELECT * FROM attendance WHERE employee_id=? AND date=?', e.id, day); if (day > req.today) throw new UserError(t('The date cannot be in the future')); if (!a && !z) return;
        if (day < e.joined || (e.left_on && day > e.left_on)) throw new UserError(t('This day is outside the time the person works here')); mayChange(req, e); notPaid(db, e.id, day);
        // The machine fills gaps; what the office or an approved request entered stays.
        if (['office', 'request'].includes(old?.source)) return;
        save(db, req, e.id, day, { time_in: a || old?.time_in || '', time_out: z || old?.time_out || '', absent: 0 }, 'machine');
      } catch (x) { throw x instanceof UserError ? new UserError(t('Row {0}: {1}', i + 2, x.message), x.status) : x; }
    }));
    res.redirect('/attendance');
  });
  app.get('/attendance/person/:id', hr, (req, res) => {
    const e = person(db, req.user, req.params.id), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : req.today.slice(0, 7), end = plusDays(`${month}-28`, 4).slice(0, 8), to = [plusDays(`${end}01`, -1), req.today].sort()[0], days = daysOf(db, req.s, e, `${month}-01`, to, req.today, clockOf(req)), rows = db.all(`${REQ} WHERE r.employee_id=? ORDER BY r.id DESC LIMIT 50`, e.id), sum = k => days.reduce((a, d) => a + d[k], 0);
    res.page(e.name, html`<div class="head"><h1>${e.name}</h1>${can(req.user, 'staff') && html`<a class="btn ghost" href="/staff/${e.id}">${t('Staff file')}</a>`}</div><form class="filter">${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>
      <dl class="facts"><div><dt>${t('Hours worked')}</dt><dd>${n(hhmm(sum('worked')))}</dd></div><div><dt>${t('Minutes late')}</dt><dd>${n(sum('late'))}</dd></div><div><dt>${t('Days absent')}</dt><dd>${n(days.filter(d => d.status === 'absent').length)}</dd></div><div><dt>${t('Times missing')}</dt><dd>${n(days.filter(d => d.status === 'missing').length)}</dd></div></dl>
      <section class="card"><h2>${n(month)}</h2>${dayTable(days)}</section>
      <section class="card"><h2>${t('Leave')}</h2>${table([t('Type'), t('Earned'), t('Corrected'), t('Taken'), t('Left')], types().filter(y => y.days_year > 0).map(y => { const b = balanceOf(db, req.s, e, y, req.today); return html`<tr><td>${t(y.name)}</td><td>${n(b.earned)}</td><td>${n(b.fixed)}</td><td>${n(b.taken)}</td><td><b>${n(b.left)}</b></td></tr>`; }), t('No type of leave earns days yet'))}<p class="sub">${t('Counted from {0}. Add the days that were left before as a correction.', e.leave_from > e.joined ? e.leave_from : e.joined)}</p>
        ${types().length > 0 && html`<details><summary>${t('Correct the balance')}</summary><form method="post" action="/attendance/person/${e.id}/balance" class="row">${field(t('Type'), select('type_id', types().filter(y => y.days_year > 0).map(y => [y.id, t(y.name)])))}${field(t('Days'), numInput('days', '', { required: true }), t('Minus takes days away'))}${field(t('Reason'), input('note', '', { required: true, placeholder: t('Example: days from before this system') }))}<button class="btn">${t('Save')}</button></form></details>`}</section>
      <h2>${t('Enter a request for this person')}</h2>${forms(`/attendance/person/${e.id}/requests`, req.today)}<section class="card"><h2>${t('Requests')}</h2>${reqTable(rows, r => r.status === 'approved' && !r.run_id && r.kind !== 'fix' && post(`/requests/${r.id}/undo`, t('Cancel'), { confirm: t('Cancel this approved request?') }))}</section>`);
  });
  app.post('/attendance/person/:id/requests', hr, (req, res) => { const e = person(db, req.user, req.params.id); db.tx(() => makeRequest(req, e)); res.redirect('/requests'); });
  app.post('/attendance/person/:id/balance', hr, (req, res) => {
    const e = person(db, req.user, req.params.id), y = types().find(x => x.id === Number(req.body.type_id) && x.days_year > 0); mayChange(req, e); if (!y) throw new UserError(t('Choose “{0}”', t('Type')));
    db.insert('leave_adjust', { employee_id: e.id, type_id: y.id, days: num(req.body.days, t('Days'), { min: -400, max: 400 }), date: req.today, note: str(req.body.note, t('Reason')), user_id: req.user.id, at: req.now }); res.redirect(`/attendance/person/${e.id}`);
  });

  app.get('/requests', hr, (req, res) => {
    const open = openRequests(db, req.user), past = db.all(`${REQ} WHERE r.status<>'open' ${scopeOf(req.user)} ORDER BY r.id DESC LIMIT 60`), away = db.all(`${REQ} WHERE r.kind='leave' AND r.status='approved' AND r.ends>=? ${scopeOf(req.user)} ORDER BY r.starts`, req.today);
    res.page(t('Leave and overtime'), html`<h1>${t('Leave and overtime')}</h1>${open.map(r => requestCard(r))}${!open.length && html`<p class="empty card">${t('Nothing is waiting for you.')}</p>`}
      <section class="card"><h2>${t('Who is away')}</h2>${table([t('Name'), t('Type'), t('When')], away.map(r => html`<tr><td><a href="/attendance/person/${r.employee_id}">${r.name}</a></td><td>${t(r.type)}</td><td>${what(r)}</td></tr>`), t('Nobody has leave planned'))}</section>
      ${past.length > 0 && html`<details class="card"><summary>${t('Answered before')}</summary>${table([t('Name'), t('What'), t('When'), t('Status')], past.map(r => html`<tr><td>${r.name}</td><td>${typeName(r)}</td><td>${what(r)}</td><td>${t(REQ_STATUS[r.status])} <small>${r.decider}</small></td></tr>`))}</details>`}`);
  });
  const requestOf = (req, status) => { const r = db.get(`${REQ} WHERE r.id=? ${scopeOf(req.user)}`, req.params.id); if (!r) throw new UserError(t('Record not found'), 404); if (r.status !== status) throw new UserError(t('This request has already been answered')); if (r.own === req.user.id && req.user.role !== 'admin') throw new UserError(t('Your own request has to be answered by somebody else'), 403); return r; };
  app.post('/requests/:id', hr, (req, res) => {
    db.tx(() => {
      const r = requestOf(req, 'open'), ok = req.body.ok === '1', answer = str(req.body.answer, t('Note'), { required: false }); if (!ok && !answer) throw new UserError(t('Write why you refuse'));
      if (!ok) return db.update('requests', r.id, { status: 'refused', answer, decided_by: req.user.id, decided_at: req.now });
      db.update('requests', r.id, { answer });
      if (r.kind === 'overtime' && asks(req, 'overtime')) { db.update('requests', r.id, { status: 'waiting', decided_by: req.user.id, decided_at: req.now }); ask(db, req, 'overtime', { info: ['overtime', r.name, r.starts, String(r.hours)], reason: r.reason, data: { id: r.id } }); } else finish(req, r);
    });
    res.redirect(req.body.back === '/' ? '/' : '/requests');
  });
  app.post('/requests/:id/undo', hr, (req, res) => {
    const r = requestOf(req, 'approved'); if (r.run_id || r.kind === 'fix') throw new UserError(t('This request is already in a payroll'));
    db.tx(() => { if (r.kind === 'leave') notPaid(db, r.employee_id, r.starts, r.ends); db.update('requests', r.id, { status: 'cancelled', decided_by: req.user.id, decided_at: req.now }); }); res.redirect(`/attendance/person/${r.employee_id}`);
  });

  // ---- shifts, holidays and kinds of leave ----
  app.get('/shifts', hr, (req, res) => {
    const shifts = db.all('SELECT s.*, (SELECT COUNT(*) FROM employees WHERE shift_id=s.id AND left_on=\'\') people FROM shifts s ORDER BY active DESC, starts'), all = db.all('SELECT * FROM leave_types ORDER BY active DESC, id'), off = db.all('SELECT * FROM days_off WHERE date>=? ORDER BY date', req.today);
    const shiftForm = s => html`<div class="grid">${field(t('Name'), input('name', s.name, { required: true }))}${field(t('Starts'), input('starts', s.starts, { type: 'time', required: true }))}${field(t('Ends'), input('ends', s.ends, { type: 'time', required: true }), t('Earlier than the start means the next day'))}${field(t('Break'), numInput('break_min', s.break_min ?? 0), t('minutes'))}</div><fieldset class="days"><legend>${t('Working days')}</legend>${DAYS.map((d, i) => html`<label><input type="checkbox" name="d${i}" value="1" ${(s.days ?? String(req.s.workdays ?? '1,2,3,4,5,6')).split(',').includes(String(i)) && html`checked`}> ${t(d)}</label>`)}</fieldset>`;
    const tierText = y => JSON.parse(y.tiers).map(([d, p]) => d >= 365 ? t('Every day at {0}%', p) : t('{0} days at {1}%', d, p)).join(', '), typeForm = y => { const l = y.tiers ? JSON.parse(y.tiers) : []; return html`<div class="grid">${field(t('Name'), input('name', y.name, { required: true }))}${field(t('Days earned in a year'), numInput('days_year', y.days_year || ''), t('Empty when nothing is earned'))}${field(t('Which days count'), select('counts', [['calendar', t('Every day of the calendar')], ['working', t('Only working days')]], y.counts))}</div><p class="sub">${t('How it is paid in one calendar year. Days after the last line are unpaid. Leave all empty for unpaid leave.')}</p><div class="grid">${[0, 1, 2].map(i => html`${field(t('Days'), numInput(`days_${i}`, l[i]?.[0]))}${field(t('Paid'), numInput(`paid_${i}`, l[i]?.[1]), '%')}`)}</div>`; };
    res.page(t('Shifts and leave'), html`<h1>${t('Shifts and leave')}</h1>
      <section class="card"><h2>${t('Shifts')}</h2>${shifts.map(s => html`<details><summary>${s.name} · ${n(`${s.starts}–${s.ends}`)} · ${t('People: {0}', s.people)}${!s.active && ` · ${t('Disabled')}`}</summary><form method="post" action="/shifts/${s.id}">${shiftForm(s)}<button class="btn small">${t('Save')}</button> <button class="btn small ghost" name="toggle" value="1">${s.active ? t('Disable') : t('Enable')}</button></form></details>`)}<form method="post" action="/shifts"><h3>${t('New shift')}</h3>${shiftForm({})}<button class="btn">${t('Add')}</button></form></section>
      <section class="card"><h2>${t('Kinds of leave')}</h2><p class="sub">${t('Check the days and pay with your adviser. UAE law sets the smallest rights, and they can change.')}</p>${all.map(y => html`<details><summary>${t(y.name)} · ${y.days_year > 0 && html`${t('{0} days a year', y.days_year)} · `}${tierText(y) || t('Unpaid')}${!y.active && ` · ${t('Disabled')}`}</summary><form method="post" action="/leave-types/${y.id}">${typeForm(y)}<button class="btn small">${t('Save')}</button> <button class="btn small ghost" name="toggle" value="1">${y.active ? t('Disable') : t('Enable')}</button></form></details>`)}<form method="post" action="/leave-types"><h3>${t('New kind of leave')}</h3>${typeForm({})}<button class="btn">${t('Add')}</button></form>
        ${!all.length && html`<form method="post" action="/leave-types/examples"><button class="btn ghost">${t('Start with examples from UAE law')}</button><p class="sub">${t('Adds annual leave with 30 days a year, sick leave with 15 days in full, 30 days at half and 45 days unpaid, and unpaid leave. Check them before you use them.')}</p></form>`}</section>
      <section class="card"><h2>${t('Holidays and closed days')}</h2>${off.length > 0 && html`<ul class="list">${off.map(d => html`<li>${n(d.date)} ${d.name}</li>`)}</ul>`}<form method="post" action="/shifts/holidays" class="row">${field(t('Date'), input('date', '', { type: 'date', required: true }))}${field(t('Name'), input('name', '', { required: true }))}<button class="btn">${t('Add')}</button></form><p class="sub">${t('The production plan leaves these days empty too.')}</p></section>`);
  });
  const readShift = b => { const days = DAYS.map((_, i) => i).filter(i => b[`d${i}`]), row = { name: str(b.name, t('Name'), { max: 60 }), starts: time(b.starts, t('Starts')), ends: time(b.ends, t('Ends')), break_min: num(b.break_min, t('Break'), { max: 600, empty: 0 }), days: days.join(',') }; if (!row.starts || !row.ends || row.starts === row.ends) throw new UserError(t('Enter when the shift starts and ends')); if (!days.length) throw new UserError(t('Choose at least one working day')); return row; };
  const taken = (table, name, id = 0) => { if (db.get(`SELECT 1 FROM ${table} WHERE name=? AND id<>?`, name, id)) throw new UserError(t('This name is already used')); };
  const rowOf = (table, id) => db.get(`SELECT * FROM ${table} WHERE id=?`, id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  app.post('/shifts', hr, (req, res) => { const row = readShift(req.body); taken('shifts', row.name); db.insert('shifts', row); res.redirect('/shifts'); });
  app.post('/shifts/holidays', hr, (req, res) => { const day = date(req.body.date, t('Date')), name = str(req.body.name, t('Name'), { max: 80 }); if (!db.get('SELECT 1 FROM days_off WHERE date=?', day)) db.insert('days_off', { date: day, name }); res.redirect('/shifts'); });
  app.post('/shifts/:id', hr, (req, res) => { const s = rowOf('shifts', req.params.id), row = req.body.toggle ? { active: s.active ? 0 : 1 } : readShift(req.body); if (row.name) taken('shifts', row.name, s.id); db.update('shifts', s.id, row); res.redirect('/shifts'); });
  const readType = b => {
    const tiers = [0, 1, 2].map(i => [num(b[`days_${i}`], t('Days'), { max: 366, empty: null }), num(b[`paid_${i}`], t('Paid'), { max: 100, empty: null })]).filter(([d, p]) => d !== null || p !== null); if (tiers.some(([d, p]) => !d || p === null)) throw new UserError(t('Each line needs days and a percentage'));
    return { name: str(b.name, t('Name'), { max: 60 }), days_year: num(b.days_year, t('Days earned in a year'), { max: 366, empty: 0 }), counts: oneOf(b.counts, ['calendar', 'working'], t('Which days count')), tiers: JSON.stringify(tiers) };
  };
  app.post('/leave-types', hr, (req, res) => { const row = readType(req.body); taken('leave_types', row.name); db.insert('leave_types', row); res.redirect('/shifts'); });
  app.post('/leave-types/examples', hr, (req, res) => { db.tx(() => { if (db.get('SELECT 1 FROM leave_types')) return; for (const [name, days_year, tiers] of [['Annual leave', 30, [[366, 100]]], ['Sick leave', 0, [[15, 100], [30, 50]]], ['Unpaid leave', 0, []]]) db.insert('leave_types', { name, days_year, tiers: JSON.stringify(tiers), counts: 'calendar' }); }); res.redirect('/shifts'); });
  app.post('/leave-types/:id', hr, (req, res) => { const y = rowOf('leave_types', req.params.id), row = req.body.toggle ? { active: y.active ? 0 : 1 } : readType(req.body); if (row.name) taken('leave_types', row.name, y.id); db.update('leave_types', y.id, row); res.redirect('/shifts'); });
}
