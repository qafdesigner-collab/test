import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, can, ROLES } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, area, options, table, post, money, cash, n, tabs } from './layout.js';
import { filesOf, uploadForm, fileCard } from './files.js';
import { plusDays } from './schedule.js';

/* Staff files. A person here may or may not have a login. Files and personal details need "staff", salaries need "payroll", and everyone sees only their own on "My work". */
export const DOC_KINDS = { contract: 'Work contract', passport: 'Passport', eid: 'Emirates ID', visa: 'Residence visa', permit: 'Work permit', insurance: 'Medical insurance', licence: 'Driving licence', other: 'Other' };
export const ALLOWANCES = { basic: 'Basic salary', housing: 'Housing', transport: 'Transport', other: 'Other allowances' };
export const PERSONAL = { phone: 'Phone', email: 'Email', nationality: 'Nationality', sos_name: 'Emergency contact', sos_phone: 'Phone of the emergency contact' };
export const docDays = s => (s.doc_days || '90,60,30,15,7').split(',').map(Number).sort((a, b) => a - b);
export const scopeOf = u => u.branch_id ? ` AND e.branch_id=${Number(u.branch_id)}` : '';
export const working = (db, u, day) => db.all(`SELECT e.*, d.name department FROM employees e LEFT JOIN departments d ON d.id=e.department_id WHERE joined<=? AND (left_on='' OR left_on>=?) ${scopeOf(u)} ORDER BY e.name`, day, day);
export const person = (db, u, id) => db.get(`SELECT e.*, d.name department, b.name branch, s.name shift FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN branches b ON b.id=e.branch_id LEFT JOIN shifts s ON s.id=e.shift_id WHERE e.id=? ${scopeOf(u)}`, Number(id) || 0) ?? (() => { throw new UserError(t('Record not found'), 404); })();
export const payOn = (db, id, day) => db.get('SELECT * FROM pay_rates WHERE employee_id=? AND starts<=? ORDER BY starts DESC LIMIT 1', id, day);
export const wage = r => r ? r.basic + r.housing + r.transport + r.other : 0;
const daysLeft = (day, today) => Math.round((Date.parse(day) - Date.parse(today)) / 864e5);
// Documents that run out within the longest of the warning times, with the warning they have reached.
export const expiring = (db, s, u, today, own = null) => { const steps = docDays(s); return db.all(`SELECT x.*, e.name FROM employee_docs x JOIN employees e ON e.id=x.employee_id WHERE x.active=1 AND x.expires<>'' AND x.expires<=? AND (e.left_on='' OR e.left_on>=?) ${own ? 'AND e.id=?' : scopeOf(u)} ORDER BY x.expires`, plusDays(today, steps.at(-1)), today, ...own ? [own] : []).map(x => ({ ...x, left: daysLeft(x.expires, today) })).map(x => ({ ...x, step: steps.find(d => x.left <= d) })); };
export const leftText = x => x.left < 0 ? html`<span class="late">${t('Ran out {0} days ago', -x.left)}</span>` : html`<span class="${x.step <= 30 ? 'late' : ''}">${t('{0} days left', x.left)}</span>`;
export const docRow = x => html`<li>${html`<a href="/staff/${x.employee_id}#tab-docs">${x.name}</a>`} <span>${t(DOC_KINDS[x.kind])} · ${n(x.expires)} · ${leftText(x)}</span></li>`;

export function staffRoutes(app, db) {
  const hr = need('staff'), list = (table, id) => [['', t('Not set')], ...db.all(`SELECT id, name FROM ${table} WHERE active=1 OR id=? ORDER BY id`, id ?? 0).map(x => [x.id, t(x.name)])];
  const pick = (table, v, l) => { if (!v) return null; const x = db.get(`SELECT id FROM ${table} WHERE id=?`, Number(v)); if (!x) throw new UserError(t('Choose “{0}”', l)); return x.id; };
  const logins = e => db.all("SELECT id, name, role FROM users WHERE role<>'customer' AND active=1 AND (id=? OR id NOT IN (SELECT user_id FROM employees WHERE user_id IS NOT NULL)) ORDER BY name", e.user_id ?? 0).map(u => [u.id, `${u.name} (${t(ROLES[u.role])})`]);
  const work = (req, e) => html`${field(t('Name'), input('name', e.name, { required: true }))}${field(t('Job title'), input('job', e.job))}${field(t('Department'), select('department_id', list('departments', e.department_id), e.department_id))}${!req.user.branch_id && field(t('Branch'), select('branch_id', list('branches', e.branch_id), e.branch_id))}${field(t('Shift'), select('shift_id', list('shifts', e.shift_id), e.shift_id))}
    ${field(t('First day of work'), input('joined', e.joined ?? req.today, { type: 'date', required: true }))}${field(t('Staff number'), input('person_no', e.person_no), t('As on the attendance machine and the salary list'))}`;
  const readWork = (req, old) => {
    const b = req.body, no = str(b.person_no, t('Staff number'), { required: false, max: 40 });
    if (no && db.get('SELECT 1 FROM employees WHERE person_no=? AND id<>?', no, old?.id ?? 0)) throw new UserError(t('Another person has this staff number'));
    return { name: str(b.name, t('Name')), job: str(b.job, t('Job title'), { required: false }), department_id: pick('departments', b.department_id, t('Department')), branch_id: req.user.branch_id ?? pick('branches', b.branch_id, t('Branch')), shift_id: pick('shifts', b.shift_id, t('Shift')), joined: date(b.joined, t('First day of work')), person_no: no };
  };

  app.get('/staff', hr, (req, res) => {
    const gone = req.query.show === 'left', rows = db.all(`SELECT e.*, d.name department, s.name shift FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN shifts s ON s.id=e.shift_id WHERE ${gone ? "left_on<>'' AND left_on<?" : "(left_on='' OR left_on>=?)"} ${scopeOf(req.user)} ORDER BY e.name`, req.today), soon = expiring(db, req.s, req.user, req.today), docs = Map.groupBy(soon, x => x.employee_id);
    res.page(t('Staff'), html`<div class="head"><h1>${t('Staff')}</h1><div class="actions"><a class="btn" href="#add">${t('Add a person')}</a><a class="btn ghost" href="/staff/documents">${t('Documents that run out')} ${soon.length > 0 && html`<span class="count">${n(soon.length)}</span>`}</a></div></div>
      <nav class="pills" aria-label="${t('Show')}"><a href="/staff" ${!gone && html`aria-current="true"`}>${t('Working here')}</a><a href="/staff?show=left" ${gone && html`aria-current="true"`}>${t('Left')}</a></nav>
      ${table([t('Name'), t('Job title'), t('Department'), t('Shift'), t('First day of work'), t('Documents')], rows.map(e => html`<tr><td><a href="/staff/${e.id}">${e.name}</a></td><td>${e.job}</td><td>${e.department && t(e.department)}</td><td>${e.shift}</td><td>${n(e.joined)}${e.probation >= req.today && html`<br><small>${t('On probation until')} ${n(e.probation)}</small>`}</td><td>${docs.has(e.id) ? html`<span class="late">${t('{0} to renew', docs.get(e.id).length)}</span>` : ''}</td></tr>`), t('Nobody here yet'))}
      <form method="post" class="card" id="add"><h2>${t('Add a person')}</h2><p class="sub">${t('People without a login can be added too. A login is made in Settings.')}</p><div class="grid">${work(req, {})}</div><button class="btn big">${t('Add and go on')}</button></form>`);
  });
  // Somebody who joined long ago starts with no leave here, because nobody knows how much of it was taken before.
  app.post('/staff', hr, (req, res) => { const row = readWork(req), id = db.insert('employees', { ...row, leave_from: row.joined < plusDays(req.today, -31) ? req.today : row.joined, at: req.now }); res.redirect(`/staff/${id}#tab-docs`); });

  app.get('/staff/documents', hr, (req, res) => {
    const soon = expiring(db, req.s, req.user, req.today), missing = db.all(`SELECT e.id, e.name FROM employees e WHERE (left_on='' OR left_on>=?) AND NOT EXISTS(SELECT 1 FROM employee_docs x WHERE x.employee_id=e.id AND x.active=1) ${scopeOf(req.user)} ORDER BY e.name`, req.today);
    res.page(t('Documents that run out'), html`<h1>${t('Documents that run out')}</h1>
      ${table([t('Name'), t('Document'), t('Number'), t('Ends on'), t('Time left')], soon.map(x => html`<tr><td><a href="/staff/${x.employee_id}#tab-docs">${x.name}</a></td><td>${t(DOC_KINDS[x.kind])}</td><td>${n(x.number)}</td><td>${n(x.expires)}</td><td>${leftText(x)}</td></tr>`), t('No document runs out soon.'))}
      ${missing.length > 0 && html`<section class="card"><h2>${t('Without any document')}</h2><ul class="list">${missing.map(e => html`<li><a href="/staff/${e.id}#tab-docs">${e.name}</a></li>`)}</ul></section>`}
      <form method="post" class="card"><h2>${t('When to warn')}</h2><div class="row">${field(t('Days before the end'), input('days', docDays(req.s).toReversed().join(', '), { required: true, dir: 'ltr' }), t('For example 90, 60, 30, 15, 7'))}<button class="btn ghost">${t('Save')}</button></div></form>`);
  });
  app.post('/staff/documents', hr, (req, res) => {
    const list = str(req.body.days, t('Days before the end')).split(/[\s,،]+/).filter(Boolean).map(x => num(x, t('Days before the end'), { min: 1, max: 730 }));
    if (list.length > 10 || list.some(x => !Number.isInteger(x))) throw new UserError(t('Enter whole days, at most 10 of them'));
    db.set('doc_days', [...new Set(list)].sort((a, b) => b - a).join(',')); res.redirect('/staff/documents');
  });
  const docOf = req => { const d = db.get('SELECT * FROM employee_docs WHERE id=?', req.params.id); if (!d) throw new UserError(t('Record not found'), 404); person(db, req.user, d.employee_id); return d; };
  const readDoc = b => { const row = { kind: oneOf(b.kind, Object.keys(DOC_KINDS), t('Document')), number: str(b.number, t('Number'), { required: false, max: 60 }), issued: date(b.issued, t('Issued on'), { required: false }), expires: date(b.expires, t('Ends on'), { required: false }), note: str(b.note, t('Note'), { required: false }) }; if (row.issued && row.expires && row.expires < row.issued) throw new UserError(t('The end is before the start')); return row; };
  const docFields = d => html`${field(t('Document'), select('kind', options(DOC_KINDS), d.kind))}${field(t('Number'), input('number', d.number, { dir: 'ltr' }))}${field(t('Issued on'), input('issued', d.issued, { type: 'date' }))}${field(t('Ends on'), input('expires', d.expires, { type: 'date' }))}${field(t('Note'), input('note', d.note))}`;
  app.get('/staff/doc/:id', (req, res) => res.redirect(can(req.user, 'staff') ? `/staff/${docOf(req).employee_id}#tab-docs` : '/me'));
  app.post('/staff/doc/:id', hr, (req, res) => { const d = docOf(req); db.update('employee_docs', d.id, readDoc(req.body)); res.redirect(`/staff/${d.employee_id}#tab-docs`); });
  app.post('/staff/doc/:id/old', hr, (req, res) => { const d = docOf(req); db.update('employee_docs', d.id, { active: d.active ? 0 : 1 }); res.redirect(`/staff/${d.employee_id}#tab-docs`); });

  app.get('/staff/:id', hr, (req, res) => {
    const e = person(db, req.user, req.params.id), docs = db.all('SELECT * FROM employee_docs WHERE employee_id=? ORDER BY active DESC, expires', e.id), pays = can(req.user, 'payroll'), rates = pays ? db.all('SELECT * FROM pay_rates WHERE employee_id=? ORDER BY starts DESC', e.id) : [], steps = docDays(req.s), now = payOn(db, e.id, req.today);
    const card = d => html`<article class="todo"><div><b>${t(DOC_KINDS[d.kind])}</b> ${n(d.number)}<br><span class="sub">${d.expires ? html`${t('Ends on')} ${n(d.expires)}` : t('No end date')}${d.note && ` · ${d.note}`}</span> ${d.active === 1 && d.expires && daysLeft(d.expires, req.today) <= steps.at(-1) && leftText({ left: daysLeft(d.expires, req.today), step: steps.find(x => daysLeft(d.expires, req.today) <= x) })}
      <div class="files">${filesOf(db, 'staffdoc', d.id).map(f => fileCard(req, f))}</div></div><details><summary class="btn small">${t('Update')}</summary><form method="post" action="/staff/doc/${d.id}"><div class="grid">${docFields(d)}</div><button class="btn small">${t('Save')}</button></form>${uploadForm(req, 'staffdoc', d.id)}${post(`/staff/doc/${d.id}/old`, d.active ? t('Not valid any more') : t('Valid again'))}</details></article>`;
    res.page(e.name, html`<div class="head"><div><h1>${e.name}</h1><p class="sub">${[e.job, e.department && t(e.department), e.branch].filter(Boolean).join(' · ')}</p></div><div class="actions">${can(req.user, 'attendance') && html`<a class="btn ghost" href="/attendance/person/${e.id}">${t('Attendance and leave')}</a>`}${pays && !e.left_on && html`<a class="btn ghost" href="/payroll/end/${e.id}">${t('This person leaves')}</a>`}</div></div>
      ${e.left_on && html`<p class="card late">${t('Last day of work')}: ${n(e.left_on)}${e.left_why && ` · ${e.left_why}`}</p>`}
      ${tabs([['main', t('Details')], ['docs', t('Documents')], ...pays ? [['pay', t('Salary')]] : []])}
      <form method="post" class="card" data-tab="main"><h2>${t('Work')}</h2><div class="grid">${work(req, e)}${field(t('On probation until'), input('probation', e.probation, { type: 'date' }))}${field(t('Leave is counted from'), input('leave_from', e.leave_from, { type: 'date', required: true }))}${pays ? field(t('Login'), select('user_id', [['', t('No login')], ...logins(e)], e.user_id), t('With it the person sees their own attendance, leave and payslips')) : ''}</div>
        <h2>${t('Personal')}</h2><div class="grid">${Object.entries(PERSONAL).map(([k, l]) => field(t(l), input(k, e[k])))}${pays && html`${field(t('Bank or exchange house'), input('bank', e.bank))}${field(t('IBAN'), input('iban', e.iban, { dir: 'ltr' }))}`}</div>${field(t('Notes'), area('notes', e.notes))}<button class="btn big">${t('Save')}</button></form>
      <section data-tab="docs"><h2>${t('Documents')}</h2>${docs.filter(d => d.active).map(card)}${!docs.some(d => d.active) && html`<p class="empty card">${t('No documents yet')}</p>`}<form method="post" action="/staff/${e.id}/docs" class="card"><h2>${t('Add a document')}</h2><div class="grid">${docFields({})}</div><button class="btn">${t('Add')}</button><p class="sub">${t('After adding it, open “Update” to upload the scan.')}</p></form>
        ${docs.some(d => !d.active) && html`<details class="card"><summary>${t('Old documents')}</summary>${docs.filter(d => !d.active).map(card)}</details>`}</section>
      ${pays && html`<section class="card" data-tab="pay"><h2>${t('Salary')}</h2>${now ? html`<dl class="facts"><div><dt>${t('Per month now')}</dt><dd>${cash(req, wage(now))}</dd></div></dl>` : html`<p class="late">${t('No salary entered yet')}</p>`}
        ${table([t('From'), ...Object.values(ALLOWANCES).map(l => t(l)), t('Total'), t('Note')], rates.map(r => html`<tr><td>${n(r.starts)}</td>${Object.keys(ALLOWANCES).map(k => html`<td>${money(req, r[k])}</td>`)}<td>${money(req, wage(r))}</td><td>${r.note}</td></tr>`), t('No salary entered yet'))}
        <form method="post" action="/staff/${e.id}/pay"><h3>${t('New salary')}</h3><div class="grid">${field(t('From'), input('starts', rates.length ? `${req.today.slice(0, 8)}01` : e.joined, { type: 'date', required: true }))}${Object.entries(ALLOWANCES).map(([k, l]) => field(t(l), numInput(k, now ? now[k] / 1000 : '', { required: k === 'basic' }), `${req.s.currency}, ${t('a month')}`))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Save')}</button></form></section>`}`);
  });
  app.post('/staff/:id', hr, (req, res) => {
    const e = person(db, req.user, req.params.id), b = req.body, row = { ...readWork(req, e), leave_from: b.leave_from === undefined ? e.leave_from : date(b.leave_from, t('Leave is counted from')), probation: date(b.probation, t('On probation until'), { required: false }), notes: str(b.notes, t('Notes'), { required: false, max: 2000 }) };
    for (const [k, l] of Object.entries(PERSONAL)) row[k] = str(b[k], t(l), { required: false });
    // A login opens the person's payslips, so linking one needs the right to see salaries.
    if (can(req.user, 'payroll')) { row.bank = str(b.bank, t('Bank or exchange house'), { required: false }); row.iban = str(b.iban, t('IBAN'), { required: false, max: 40 }).replace(/\s/g, '').toUpperCase(); const u = Number(b.user_id) || null; if (u && !logins(e).some(([id]) => id === u)) throw new UserError(t('Choose “{0}”', t('Login'))); row.user_id = u; }
    if (row.joined !== e.joined && db.get("SELECT 1 FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND r.status IN ('waiting','final')", e.id)) throw new UserError(t('The first day cannot change after a payroll'));
    db.update('employees', e.id, row); res.redirect(`/staff/${e.id}`);
  });
  app.post('/staff/:id/docs', hr, (req, res) => { const e = person(db, req.user, req.params.id); db.insert('employee_docs', { employee_id: e.id, ...readDoc(req.body), user_id: req.user.id, at: req.now }); res.redirect(`/staff/${e.id}#tab-docs`); });
  app.post('/staff/:id/pay', need('payroll'), (req, res) => {
    const e = person(db, req.user, req.params.id), b = req.body, starts = date(b.starts, t('From')), row = Object.fromEntries(Object.entries(ALLOWANCES).map(([k, l]) => [k, toMills(num(b[k], t(l), k === 'basic' ? {} : { empty: 0 }), req.s.dec)]));
    db.tx(() => {
      const last = db.get("SELECT MAX(l.month) v FROM paylines l JOIN payruns r ON r.id=l.run_id WHERE l.employee_id=? AND r.status IN ('waiting','final')", e.id).v;
      if (last && starts.slice(0, 7) <= last) throw new UserError(t('The payroll of {0} is made. Choose a later start, or add the difference as a bonus.', last));
      const old = db.get('SELECT id FROM pay_rates WHERE employee_id=? AND starts=?', e.id, starts), all = { ...row, note: str(b.note, t('Note'), { required: false }), user_id: req.user.id, at: req.now };
      if (old) db.update('pay_rates', old.id, all); else db.insert('pay_rates', { employee_id: e.id, starts, ...all });
    });
    res.redirect(`/staff/${e.id}#tab-pay`);
  });
}
