import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, roundMills, share, can, jobScope } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, options, table, post, money, cash, n, orderNo } from './layout.js';
import { settle } from './settle.js';
import { jobCost, finalOf } from './profit.js';

/* Commission. Each invoice follows the rule of its own date for as long as it exists. For a month the system works out what every invoice is worth up to the last day of it,
   and takes off what earlier statements counted already. So part payments, credit notes, refunds, cancelled invoices and late entries come right by themselves, and nothing is counted twice. */
export const BASIS = { invoiced: 'What was invoiced', collected: 'What the customer paid', profit: 'Final profit of the job' };
export const WAITS = { none: 'No commission on this job', open: 'The profit of the job is not final yet', low: 'The profit is below the minimum' };
const lastDay = m => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const isMonth = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v ?? '');
export const ruleFor = (db, user, day) => db.get('SELECT * FROM commission_rules WHERE starts<=? AND (user_id=? OR user_id IS NULL) ORDER BY user_id IS NULL, starts DESC, id DESC LIMIT 1', day, user);
export const targetOf = (db, user, day) => db.get('SELECT * FROM targets WHERE user_id=? AND starts<=? ORDER BY starts DESC LIMIT 1', user, day) ?? { month: 0, quarter: 0, year: 0 };
const billed = (db, user, from, to) => {
  const sum = (sql, ...p) => db.get(sql, ...p).v;
  return sum('SELECT COALESCE(SUM(net),0) v FROM invoices WHERE salesman_id=? AND date BETWEEN ? AND ?', user, from, to) - sum('SELECT COALESCE(SUM(net),0) v FROM invoices WHERE salesman_id=? AND void_date BETWEEN ? AND ?', user, from, to)
    - sum('SELECT COALESCE(SUM(c.net),0) v FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id WHERE i.salesman_id=? AND c.date BETWEEN ? AND ?', user, from, to);
};
// Commission of a rule on an amount of one month.
export function byRule(rule, base, dec) {
  const steps = [[0, rule.rate], ...JSON.parse(rule.tiers)];
  if (base <= 0) return 0;
  if (rule.whole) return roundMills(base * steps.findLast(([from]) => base >= from)[1] / 100, dec);
  return roundMills(steps.reduce((a, [from, rate], i) => a + Math.max(0, Math.min(base, steps[i + 1]?.[0] ?? Infinity) - from) * rate / 100, 0), dec);
}
export function worksOut(db, s, user, month) {
  const to = lastDay(month), dec = s.dec, rows = [], cache = new Map(), settled = c => { if (!cache.has(c)) cache.set(c, new Map(settle(db, c, to).invoices.map(v => [v.id, v]))); return cache.get(c); };
  const list = db.all(`SELECT v.id, v.no, v.date, v.void_date, v.total, v.customer_id, v.salesman_id, p.name customer, j.order_id, j.net+j.extra net, o.title, c.second_id, c.second_share, c.none, c.allow
    FROM invoices v JOIN invoice_jobs j ON j.invoice_id=v.id JOIN orders o ON o.id=j.order_id JOIN parties p ON p.id=v.customer_id LEFT JOIN order_commission c ON c.order_id=j.order_id
    WHERE v.date<=? AND (v.salesman_id=? OR c.second_id=? OR EXISTS(SELECT 1 FROM commission_lines l JOIN commission_statements t ON t.id=l.statement_id AND t.void=0 WHERE l.user_id=? AND l.invoice_id=v.id AND l.order_id=j.order_id)) ORDER BY v.date, v.id, j.order_id`, to, user, user, user);
  const credits = id => db.all('SELECT jobs FROM credit_notes WHERE invoice_id=? AND date<=?', id, to), left = (v, id) => v.void_date && v.void_date <= to ? 0 : v.net - credits(id).reduce((a, c) => a + (JSON.parse(c.jobs)[v.order_id] ?? 0), 0);
  for (const v of list) {
    const rule = ruleFor(db, v.salesman_id ?? user, v.date) && ruleFor(db, user, v.date); if (!rule) continue; // from before the first rule
    const had = db.get('SELECT COALESCE(SUM(l.base),0) base, COALESCE(SUM(l.amount),0) amount FROM commission_lines l JOIN commission_statements t ON t.id=l.statement_id AND t.void=0 WHERE l.user_id=? AND l.invoice_id=? AND l.order_id=?', user, v.id, v.order_id);
    const part = (v.salesman_id === user ? 100 - (v.second_id && v.second_id !== user ? v.second_share : 0) : v.second_id === user ? v.second_share : 0) / 100, net = left(v, v.id);
    let base = 0, wait = null;
    if (v.none) wait = 'none';
    else if (net > 0 && part > 0) {
      const o = db.get('SELECT * FROM orders WHERE id=?', v.order_id), final = finalOf(db, v.order_id), done = final && final.at.slice(0, 10) <= to ? final.data : null;
      if ((rule.basis === 'profit' || (rule.min_margin != null && !v.allow)) && !done) wait = 'open';
      else if (rule.min_margin != null && !v.allow && (done.margin ?? 0) < rule.min_margin) wait = 'low';
      else if (rule.basis === 'invoiced') base = net;
      else if (rule.basis === 'collected') { const x = settled(v.customer_id).get(v.id); base = x ? Math.min(net, Math.round(x.paid / v.total * v.net)) : 0; }
      else { // the profit of a job is spread over its invoices
        const all = db.all('SELECT j.net+j.extra net, j.order_id, v.id, v.void_date FROM invoice_jobs j JOIN invoices v ON v.id=j.invoice_id WHERE j.order_id=? AND v.date<=?', o.id, to), sum = all.reduce((a, x) => a + left(x, x.id), 0);
        base = Math.max(0, Math.round(done.profit * net / sum));
      }
    }
    base = Math.round(base * part); const delta = base - had.base;
    if (delta || wait) rows.push({ invoice_id: v.id, order_id: v.order_id, no: v.no, customer: v.customer, title: v.title, basis: rule.basis, rule, base, had: had.base, delta, part: part * 100, wait, amount: delta < 0 ? (base ? Math.round(had.amount * delta / had.base / 10 ** (3 - dec)) * 10 ** (3 - dec) : -had.amount) : 0 });
  }
  // New amounts are added up per rule, because steps and the highest amount count for the whole month.
  let cut = 0;
  for (const l of Map.groupBy(rows.filter(r => r.delta > 0), r => r.rule.id).values()) {
    const rule = l[0].rule, sum = l.reduce((a, r) => a + r.delta, 0), full = byRule(rule, sum, dec), v = rule.cap != null ? Math.min(full, rule.cap) : full; cut += full - v;
    share(v, l.map(r => r.delta), dec).forEach((x, i) => { l[i].amount = x; });
  }
  const sales = billed(db, user, `${month}-01`, to), target = targetOf(db, user, to), rule = ruleFor(db, user, to), bonus = rule?.bonus > 0 && target.month > 0 && sales >= target.month ? rule.bonus : 0;
  return { month, sales, target, bonus, cut, rule, rows: rows.map(({ rule: r, ...x }) => x), total: rows.reduce((a, r) => a + r.amount, 0) + bonus };
}
const statementOf = (db, user, month) => { const x = db.get('SELECT s.*, u.name who FROM commission_statements s JOIN users u ON u.id=s.made_by WHERE s.user_id=? AND month=? AND void=0', user, month); return x && { ...x, data: JSON.parse(x.data) }; };
// The figures of a month: as they were fixed, or worked out now. Invoices from before the first rule show the commission that was written on them.
export function monthOf(db, s, user, month) {
  const fixed = statementOf(db, user, month), r = fixed ? fixed.data : worksOut(db, s, user, month), old = col => db.all(`SELECT date, commission v FROM invoices WHERE salesman_id=? AND substr(${col},1,7)=? AND commission<>0`, user, month).filter(x => !ruleFor(db, user, x.date)).reduce((a, x) => a + x.v, 0);
  return { ...r, fixed, old: old('date') - old('void_date') - db.all('SELECT i.date, c.commission v FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id WHERE i.salesman_id=? AND substr(c.date,1,7)=? AND c.commission<>0', user, month).filter(x => !ruleFor(db, user, x.date)).reduce((a, x) => a + x.v, 0) };
}
export const periodSales = (db, user, today) => { const y = today.slice(0, 4), q = String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0'); return { quarter: billed(db, user, `${y}-${q}-01`, today), year: billed(db, user, `${y}-01-01`, today) }; };

export const commissionBox = (req, r) => html`${r.fixed && html`<p class="sub">${t('Fixed by {0} on', r.fixed.who)} ${n(r.fixed.at)}</p>`}
  ${table([t('Invoice'), t('Job'), t('Counted on'), t('Until now'), t('Before'), t('New'), t('Commission')], r.rows.map(x => html`<tr><td>${n(x.no)}</td><td><a href="/orders/${x.order_id}">${x.title}</a><br><small>${x.customer}${x.part < 100 && html` · ${t('share')} ${n(`${x.part}%`)}`}</small></td><td>${t(BASIS[x.basis])}${x.wait && html`<br><small class="late">${t(WAITS[x.wait])}</small>`}</td><td>${money(req, x.base)}</td><td>${money(req, x.had)}</td><td>${money(req, x.delta)}</td><td>${money(req, x.amount)}</td></tr>`), t('Nothing new in this month'))}
  <dl class="totals wide">${r.bonus > 0 && html`<div><dt>${t('Bonus for reaching the target')}</dt><dd>${money(req, r.bonus)}</dd></div>`}${r.cut > 0 && html`<div><dt>${t('Above the highest amount, not paid')}</dt><dd>${money(req, r.cut)}</dd></div>`}<div class="grand"><dt>${t('Commission')}</dt><dd>${cash(req, r.total)}</dd></div></dl>`;

// On the page of a job, for the people who decide about commission.
export const commissionCard = (db, req, o) => {
  if (!can(req.user, 'payroll') || !o.salesman_id) return null;
  const c = db.get('SELECT * FROM order_commission WHERE order_id=?', o.id), others = db.all("SELECT id, name FROM users WHERE role='sales' AND (active=1 OR id=?) AND id<>? ORDER BY name", c?.second_id ?? 0, o.salesman_id);
  return html`<details class="card" data-tab="money" ${c && html`open`}><summary>${t('Commission of this job')}</summary><form method="post" action="/orders/${o.id}/commission"><div class="grid">${field(t('Second salesman'), select('second_id', [['', t('Nobody')], ...others.map(u => [u.id, u.name])], c?.second_id))}${field(t('Share of the second salesman'), numInput('second_share', c?.second_share || ''), '%')}${field(t('Reason'), input('reason', c?.reason, { required: true }))}</div>
    <label class="tick"><input type="checkbox" name="none" value="1" ${c?.none === 1 && html`checked`}> ${t('No commission on this job')}</label><label class="tick"><input type="checkbox" name="allow" value="1" ${c?.allow === 1 && html`checked`}> ${t('Pay commission although the profit is below the minimum')}</label><button class="btn ghost">${t('Save')}</button></form></details>`;
};

export function commissionRoutes(app, db) {
  const boss = need('payroll'), sees = u => can(u, 'payroll') || can(u, 'team');
  const sellers = u => db.all("SELECT * FROM users u WHERE (role='sales' OR EXISTS(SELECT 1 FROM commission_rules r WHERE r.user_id=u.id)) AND (? IS NULL OR branch_id=?) ORDER BY name", u.branch_id ?? null, u.branch_id ?? null);
  const seller = (req, id) => sellers(req.user).find(u => u.id === Number(id)) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  app.get('/commission', (req, res) => {
    if (!sees(req.user)) throw new UserError(t('You do not have permission for this page'), 403);
    const now = req.today.slice(0, 7), prev = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5)) - 2, 1)).toISOString().slice(0, 7), month = isMonth(req.query.month) ? req.query.month : prev, list = sellers(req.user).map(u => ({ u, r: monthOf(db, req.s, u.id, month) }));
    res.page(t('Commission'), html`<div class="head"><h1>${t('Commission')}</h1>${can(req.user, 'payroll') && html`<a class="btn ghost" href="/commission/rules">${t('Rules and targets')}</a>`}</div><form class="filter">${field(t('Month'), input('month', month, { type: 'month' }))}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Salesman'), t('Invoiced before VAT'), t('Target'), t('Commission'), t('Status'), ''], list.map(({ u, r }) => html`<tr><td><a href="/commission/${u.id}?month=${month}">${u.name}</a></td><td>${money(req, r.sales)}</td><td>${r.target.month > 0 && money(req, r.target.month)}</td><td>${money(req, r.total + r.old)}</td><td>${!r.rule ? t('No rule') : r.fixed ? r.fixed.run_id ? t('In the payroll') : t('Fixed') : t('Not fixed')}</td><td>${can(req.user, 'payroll') && r.rule && !r.fixed && month < now && post(`/commission/${u.id}/fix`, t('Fix'), { cls: 'btn small', fields: { month }, confirm: t('Fix the commission of this month? It then goes into the next payroll.') })}</td></tr>`), t('No salesmen yet. Add them in Settings.'))}
      <p class="sub">${t('A month can be fixed when it is over. Later payments, credit notes and refunds then count in the next one.')}</p>`);
  });
  app.get('/commission/rules', boss, (req, res) => {
    const rules = db.all('SELECT r.*, u.name FROM commission_rules r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.starts DESC, r.id DESC'), who = sellers(req.user).filter(u => u.active).map(u => [u.id, u.name]), goals = db.all('SELECT g.*, u.name FROM targets g JOIN users u ON u.id=g.user_id ORDER BY g.starts DESC, g.id DESC');
    res.page(t('Rules and targets'), html`<h1>${t('Rules and targets')}</h1><p class="sub">${t('You decide how commission is worked out. An invoice always follows the rule of the day it was issued; a change is a new rule with a later start.')}</p>
      <section class="card"><h2>${t('Commission rules')}</h2>${table([t('For'), t('From'), t('Counted on'), t('Rate'), t('Conditions')], rules.map(r => html`<tr><td>${r.name ?? t('Every salesman without an own rule')}</td><td>${n(r.starts)}</td><td>${t(BASIS[r.basis])}</td><td>${n(`${r.rate}%`)}${JSON.parse(r.tiers).map(([from, p]) => html`<br><small>${t('from')} ${money(req, from)}: ${n(`${p}%`)}</small>`)}${r.whole === 1 && html`<br><small>${t('for the whole month')}</small>`}</td><td>${[r.min_margin != null && t('Profit at least {0}%', r.min_margin), r.cap != null && html`${t('At most')} ${money(req, r.cap)}`, r.bonus > 0 && html`${t('Bonus')} ${money(req, r.bonus)}`, r.note].filter(Boolean).map(x => html`${x}<br>`)}</td></tr>`), t('No rule yet, so nobody earns commission.'))}</section>
      <form method="post" class="card"><h2>${t('New rule')}</h2><div class="grid">${field(t('For'), select('user_id', [['', t('Every salesman without an own rule')], ...who]))}${field(t('From'), input('starts', `${req.today.slice(0, 8)}01`, { type: 'date', required: true }))}${field(t('Commission is counted on'), select('basis', options(BASIS), 'collected'))}${field(t('Rate'), numInput('rate', '', { required: true }), '%')}</div>
        <h3>${t('Higher rates for more sales')}</h3><div class="grid">${[1, 2, 3].map(i => html`${field(t('From an amount of'), numInput(`from_${i}`), `${req.s.currency}, ${t('Optional')}`)}${field(t('Rate'), numInput(`rate_${i}`), '%')}`)}</div><label class="tick"><input type="checkbox" name="whole" value="1"> ${t('The highest rate reached counts for the whole month, not only for the part above')}</label>
        <h3>${t('Conditions')}</h3><div class="grid">${field(t('Only when the profit is at least'), numInput('min_margin'), t('% of the price. The job’s result has to be final.'))}${field(t('Not more in a month than'), numInput('cap'), req.s.currency)}${field(t('Bonus for reaching the monthly target'), numInput('bonus'), req.s.currency)}${field(t('Note'), input('note'))}</div><button class="btn">${t('Add rule')}</button></form>
      <section class="card"><h2>${t('Sales targets')}</h2>${table([t('Salesman'), t('From'), t('Month'), t('Quarter'), t('Year')], goals.map(g => html`<tr><td>${g.name}</td><td>${n(g.starts)}</td>${['month', 'quarter', 'year'].map(k => html`<td>${g[k] > 0 && money(req, g[k])}</td>`)}</tr>`), t('No targets yet'))}
        ${who.length > 0 && html`<form method="post" action="/commission/targets" class="row">${field(t('Salesman'), select('user_id', who))}${field(t('From'), input('starts', `${req.today.slice(0, 8)}01`, { type: 'date', required: true }))}${field(t('Month'), numInput('month'))}${field(t('Quarter'), numInput('quarter'))}${field(t('Year'), numInput('year'))}<button class="btn">${t('Save')}</button></form>`}</section>`);
  });
  // A rule may not reach back into a month that is fixed for somebody it is for.
  const notFixed = (starts, user) => { const last = db.get('SELECT MAX(month) v FROM commission_statements WHERE void=0 AND (? IS NULL OR user_id=?)', user, user).v; if (last && starts.slice(0, 7) <= last) throw new UserError(t('The commission is fixed until {0}. Choose a later start.', last)); };
  app.post('/commission/rules', boss, (req, res) => {
    const b = req.body, dec = req.s.dec, user = b.user_id ? seller(req, b.user_id).id : null, starts = date(b.starts, t('From')), rate = num(b.rate, t('Rate'), { max: 100 }), amt = (k, l) => { const v = num(b[k], l, { empty: null }); return v === null ? null : toMills(v, dec); };
    const tiers = [1, 2, 3].map(i => [amt(`from_${i}`, t('From an amount of')), num(b[`rate_${i}`], t('Rate'), { max: 100, empty: null })]).filter(([a, r]) => a !== null || r !== null);
    if (tiers.some(([a, r]) => a === null || r === null || a <= 0)) throw new UserError(t('A higher rate needs both an amount and a percentage'));
    if (tiers.some(([a], i) => i && a <= tiers[i - 1][0])) throw new UserError(t('Enter the higher rates in rising order'));
    db.tx(() => { notFixed(starts, user); db.insert('commission_rules', { user_id: user, starts, basis: oneOf(b.basis, Object.keys(BASIS), t('Commission is counted on')), rate, tiers: JSON.stringify(tiers), whole: b.whole === '1' ? 1 : 0, min_margin: num(b.min_margin, t('Only when the profit is at least'), { min: -100, max: 100, empty: null }), cap: amt('cap', t('Not more in a month than')), bonus: amt('bonus', t('Bonus')) ?? 0, note: str(b.note, t('Note'), { required: false }), made_by: req.user.id, at: req.now }); });
    res.redirect('/commission/rules');
  });
  app.post('/commission/targets', boss, (req, res) => {
    const b = req.body, u = seller(req, b.user_id), starts = date(b.starts, t('From')), row = Object.fromEntries([['month', t('Month')], ['quarter', t('Quarter')], ['year', t('Year')]].map(([k, l]) => [k, toMills(num(b[k], l, { empty: 0 }), req.s.dec)]));
    db.tx(() => { notFixed(starts, u.id); const old = db.get('SELECT id FROM targets WHERE user_id=? AND starts=?', u.id, starts); if (old) db.update('targets', old.id, row); else db.insert('targets', { user_id: u.id, starts, ...row }); });
    res.redirect('/commission/rules');
  });
  app.get('/commission/:id', (req, res) => {
    const own = Number(req.params.id) === req.user.id; if (!own && !sees(req.user)) throw new UserError(t('You do not have permission for this page'), 403);
    const u = own ? req.user : seller(req, req.params.id), month = isMonth(req.query.month) ? req.query.month : req.today.slice(0, 7), r = monthOf(db, req.s, u.id, month), last = db.get('SELECT * FROM commission_statements WHERE user_id=? AND void=0 ORDER BY month DESC LIMIT 1', u.id);
    res.page(t('Commission'), html`<div class="head"><h1>${t('Commission')}: ${u.name}</h1></div><form class="filter">${field(t('Month'), input('month', month, { type: 'month' }))}<button class="btn ghost">${t('Show')}</button></form><section class="card"><h2>${n(month)}</h2>${r.rule ? commissionBox(req, r) : html`<p class="empty">${t('No rule for this month')}</p>`}${r.old !== 0 && html`<p>${t('On invoices from before the first rule')}: ${cash(req, r.old)}</p>`}</section>
      ${can(req.user, 'payroll') && last && last.month === month && !last.run_id && post(`/commission/${u.id}/open`, t('Open this month again'), { cls: 'btn ghost', fields: { month }, confirm: t('Open the commission of this month again?') })}`);
  });
  app.post('/commission/:id/fix', boss, (req, res) => {
    const u = seller(req, req.params.id), month = req.body.month; if (!isMonth(month) || month >= req.today.slice(0, 7)) throw new UserError(t('A month can be fixed when it is over'));
    db.tx(() => {
      const last = db.get('SELECT MAX(month) v FROM commission_statements WHERE user_id=? AND void=0', u.id).v; if (last && month <= last) throw new UserError(t('This month or a later one is already fixed'));
      const r = worksOut(db, req.s, u.id, month); if (!r.rule && !r.rows.length) throw new UserError(t('No rule for this month'));
      const id = db.insert('commission_statements', { user_id: u.id, month, amount: r.total, data: JSON.stringify(r), made_by: req.user.id, at: req.now });
      for (const x of r.rows) if (x.delta) db.insert('commission_lines', { statement_id: id, user_id: u.id, invoice_id: x.invoice_id, order_id: x.order_id, base: x.delta, amount: x.amount });
    });
    res.redirect(`/commission?month=${month}`);
  });
  app.post('/commission/:id/open', boss, (req, res) => {
    db.tx(() => { const u = seller(req, req.params.id), last = db.get('SELECT * FROM commission_statements WHERE user_id=? AND void=0 ORDER BY month DESC LIMIT 1', u.id); if (!last || last.month !== req.body.month || last.run_id) throw new UserError(t('Only the last fixed month can be opened, and only while it is not in a payroll')); db.update('commission_statements', last.id, { void: 1 }); });
    res.redirect(`/commission/${req.params.id}?month=${req.body.month}`);
  });
  app.post('/orders/:id/commission', boss, (req, res) => {
    const o = db.get(`SELECT * FROM orders o WHERE id=? ${jobScope({ ...req.user, caps: ['alljobs'] })}`, req.params.id), b = req.body; if (!o) throw new UserError(t('Record not found'), 404);
    const second = b.second_id ? db.get("SELECT id FROM users WHERE id=? AND role='sales' AND id<>?", Number(b.second_id), o.salesman_id ?? 0)?.id : null, part = num(b.second_share, t('Share of the second salesman'), { max: 100, empty: 0 });
    if (b.second_id && (!second || !part)) throw new UserError(t('Choose the second salesman and enter the share'));
    const row = { second_id: second, second_share: second ? part : 0, none: b.none === '1' ? 1 : 0, allow: b.allow === '1' ? 1 : 0, reason: str(b.reason, t('Reason')), user_id: req.user.id, at: req.now }, old = db.get('SELECT id FROM order_commission WHERE order_id=?', o.id);
    if (old) db.update('order_commission', old.id, row); else db.insert('order_commission', { order_id: o.id, ...row });
    res.redirect(can(req.user, 'alljobs') ? `/orders/${o.id}#tab-money` : '/commission');
  });
}
