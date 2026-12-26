import { t } from '../public/i18n.js';
import { UserError, roundMills } from './util.js';
import { payOn, wage } from './staff.js';
import { daysOf, leavesOf, span, workdayOf, OT } from './attendance.js';

/* Working out one person's pay for one month. No page and nothing saved. The press enters its rules (hr_rules); a rule that is needed and missing stops the payroll with a clear message instead of a guess. */
export const lastDay = m => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const rulesOn = (db, day) => { const r = db.get('SELECT * FROM hr_rules WHERE starts<=? ORDER BY starts DESC LIMIT 1', day); return r ? { ...JSON.parse(r.data), id: r.id, starts: r.starts } : null; };
const need = (rules, k, label) => { if (rules?.[k] == null || rules[k] === '') throw new UserError(t('First enter “{0}” in the payroll rules', label)); return rules[k]; };
const baseOf = (r, which) => which === 'full' ? wage(r) : r.basic;
// Pay of one day. day_div empty: the real number of days of that month.
const dayPay = (rules, r, day, which) => baseOf(r, which) / (rules.day_div || Number(lastDay(day.slice(0, 7)).slice(8)));

/* Every day of approved leave with how much of it is paid. The steps of a kind of leave start again each calendar year. */
export function leaveDays(db, s, e, from, to) {
  const works = workdayOf(db, s, e), used = new Map(), out = [];
  for (const l of leavesOf(db, e.id)) for (const d of span(l.starts, l.ends)) {
    if (d > to || (l.counts === 'working' && !works(d))) continue;
    const key = `${l.type_id}/${d.slice(0, 4)}`, no = (used.get(key) ?? 0) + 1; used.set(key, no);
    let edge = 0, paid = 0; for (const [days, percent] of JSON.parse(l.tiers)) { if (no > edge && no <= edge + days) paid = percent; edge += days; }
    if (d >= from) out.push({ date: d, name: l.name, paid });
  }
  return out;
}
export function payOf(db, s, e, month, today) {
  const dec = s.dec, first = `${month}-01`, last = lastDay(month), from = e.joined > first ? e.joined : first, to = e.left_on && e.left_on < last ? e.left_on : last;
  if (from > to) return null;
  const rules = rulesOn(db, last), lines = [], warn = [], days = span(from, to), full = Number(last.slice(8)), segments = [];
  const add = (kind, text, amount, more = {}) => { const v = roundMills(amount, dec) || 0; if (v || more.keep) lines.push({ kind, text, amount: v, ...more }); return v; };
  // The salary, with a change in the middle of the month and only for the days the person worked here.
  for (const d of days) { const r = payOn(db, e.id, d); if (!r) throw new UserError(t('{0} has no salary for {1}', e.name, d)); if (segments.at(-1)?.r.id === r.id) segments.at(-1).days++; else segments.push({ r, days: 1 }); }
  for (const k of ['basic', 'housing', 'transport', 'other']) add(k, '', segments.reduce((a, x) => a + x.r[k] * x.days / full, 0));
  const salary = lines.reduce((a, l) => a + l.amount, 0), marks = daysOf(db, s, e, from, to, today, '23:59'), cut = (list, share) => list.reduce((a, d) => a + dayPay(rules, payOn(db, e.id, d.date), d.date, rules.off_base) * share(d), 0);
  const absent = marks.filter(d => d.status === 'absent'), leave = leaveDays(db, s, e, from, to), short = leave.filter(d => d.paid < 100);
  if (absent.length || short.length) need(rules, 'off_base', t('The pay of a day is counted on'));
  // Never more than the salary itself.
  let off = 0; const less = (kind, text, amount, more) => { const v = Math.min(roundMills(amount, dec), salary - off); off += v; add(kind, text, -v, more); };
  if (absent.length) less('absent', '', cut(absent, () => 1), { days: absent.length });
  for (const [key, l] of Map.groupBy(short, d => `${d.name}/${d.paid}`)) less('leave', l[0].name, cut(l, d => 1 - d.paid / 100), { days: l.length, paid: l[0].paid, key });
  if (rules?.late === 1) { const hours = need(rules, 'hours_day', t('Working hours in a normal day')), list = marks.map(d => ({ ...d, min: d.late + d.early })).filter(d => ['late', 'early', 'missing'].includes(d.status) && d.min > (rules.grace || 0)); if (list.length) { need(rules, 'off_base', t('The pay of a day is counted on')); less('late', '', cut(list, d => d.min / 60 / hours), { minutes: list.reduce((a, d) => a + d.min, 0) }); } }
  // Overtime that was approved and not paid before, also from earlier months.
  const extra = db.all("SELECT * FROM requests WHERE employee_id=? AND kind='overtime' AND status='approved' AND run_id IS NULL AND starts<=? ORDER BY starts, id", e.id, last);
  for (const [rate, l] of Map.groupBy(extra, x => x.rate)) {
    const amount = l.reduce((a, x) => { const r = rulesOn(db, x.starts) ?? rules, pay = payOn(db, e.id, x.starts); if (!pay) throw new UserError(t('{0} has no salary for {1}', e.name, x.starts)); return a + dayPay({ day_div: r?.day_div }, pay, x.starts, need(r, 'ot_base', t('Overtime is counted on'))) / need(r, 'hours_day', t('Working hours in a normal day')) * x.hours * need(r, `ot_${rate}`, t(OT[rate])) / 100; }, 0);
    add('overtime', rate, amount, { hours: l.reduce((a, x) => a + x.hours, 0) });
  }
  const coms = e.user_id ? db.all('SELECT * FROM commission_statements WHERE user_id=? AND void=0 AND run_id IS NULL AND month<=? ORDER BY month', e.user_id, month) : []; for (const c of coms) add('commission', c.month, c.amount);
  const items = db.all('SELECT * FROM pay_items WHERE employee_id=? AND run_id IS NULL AND month<=? ORDER BY id', e.id, month); for (const i of items) add(i.kind, i.note, i.kind === 'deduction' ? -i.amount : i.amount);
  let net = lines.reduce((a, l) => a + l.amount, 0); if (net < 0) throw new UserError(t('{0}: the deductions are more than the pay. Lower them and try again.', e.name));
  const backs = []; for (const a of openAdvances(db, e.id, last)) { const v = Math.min(e.left_on && e.left_on <= last ? a.open : a.per_month, a.open, net); if (v > 0) { backs.push({ advance_id: a.id, amount: v }); net -= v; add('advance', a.date, -v); } }
  const none = marks.filter(d => d.status === 'none' && d.date <= today).length, missing = marks.filter(d => d.status === 'missing').length;
  if (none) warn.push(t('Days without a record, paid: {0}', none)); if (missing) warn.push(t('Days with a missing time: {0}', missing));
  if (db.get("SELECT 1 FROM requests WHERE employee_id=? AND status IN ('open','waiting') AND starts<=?", e.id, last)) warn.push(t('Requests are not answered yet'));
  if (e.left_on && e.left_on <= last && openAdvances(db, e.id, last).reduce((a, x) => a + x.open, 0) > backs.reduce((a, x) => a + x.amount, 0)) warn.push(t('An advance is not completely paid back'));
  return { lines, salary, net, warn, days: days.length, used: { requests: extra.map(x => x.id), statements: coms.map(x => x.id), items: items.map(x => x.id), backs } };
}
export const openAdvances = (db, id, day = '9999') => db.all("SELECT a.*, a.amount - (SELECT COALESCE(SUM(b.amount),0) FROM advance_backs b JOIN payruns r ON r.id=b.run_id WHERE b.advance_id=a.id AND r.status IN ('waiting','final')) open FROM advances a WHERE employee_id=? AND void_date IS NULL AND date<=? ORDER BY date, id", id, day).filter(a => a.open > 0);

/* End of service: so many days of the last basic salary for each year, by the rules of the press. Unpaid days do not count as service. */
export function endOf(db, s, e, day) {
  const rules = rulesOn(db, day), pay = payOn(db, e.id, day); if (!pay) throw new UserError(t('{0} has no salary for {1}', e.name, day));
  const div = need(rules, 'eos_div', t('Days in a month for this sum')), a = need(rules, 'eos_first', t('Days of basic salary for each of the first years')), years = need(rules, 'eos_years', t('Number of first years')), b = need(rules, 'eos_later', t('Days for each later year')), min = need(rules, 'eos_min', t('Only after this many years'));
  const absent = db.get('SELECT COUNT(*) c FROM attendance WHERE employee_id=? AND absent=1 AND date BETWEEN ? AND ?', e.id, e.joined, day).c, unpaid = absent + leaveDays(db, s, e, e.joined, day).filter(d => d.paid === 0).length;
  const total = Math.round((Date.parse(day) - Date.parse(e.joined)) / 864e5) + 1, served = (total - unpaid) / 365, one = pay.basic / div;
  const counted = served < min ? 0 : Math.min(served, years) * a + Math.max(0, served - years) * b, sum = roundMills(one * counted, s.dec), cap = rules.eos_cap ? wage(pay) * rules.eos_cap : null;
  return { total, unpaid, served, one: roundMills(one, s.dec), counted, sum: cap === null ? sum : Math.min(sum, cap), capped: cap !== null && sum > cap, min };
}
