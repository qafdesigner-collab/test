import { t } from '../public/i18n.js';
import { UserError, html, str, date, roundMills, STAGES, can, jobScope } from './util.js';
import { need } from './auth.js';
import { field, input, select, area, table, post, money, cash, n, orderNo, badge } from './layout.js';
import { visible, itemsOf } from './jobs.js';
import { leftOf, creditsOfJob } from './invoices.js';
import { hourCost } from './work.js';
import { report } from './ledger.js';

/* What a job was planned to cost and what it really cost. Everything comes from records: material issued, minutes on the clock, supplier invoices, trips and expenses.
   Machine time, wages and overhead are the job's share of rent, salaries and so on. Those are in the books already as running costs, so nothing here is posted to the books. */
export const PARTS = { material: 'Materials', outside: 'Outside work', machine: 'Machine time', wages: 'Wages', own: 'Work in our press', direct: 'Delivery and other direct costs', overhead: 'Overhead', quick: 'Quick price, not split' };
export const WHY_OPEN = { status: 'The job is not delivered yet', invoice: 'The agreed price is not invoiced completely', steps: 'Some steps on the job card are not finished', outside: 'Outside work without a supplier invoice: {0}', rate: '{0} hours of work have no cost per hour', goods: 'Material was used without a price: {0}' };
const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;

export function jobCost(db, s, o) {
  const one = (sql, ...p) => db.get(sql, ...p)?.v ?? 0, items = itemsOf(db, o.id), est = { material: 0, outside: 0, own: 0, direct: 0, overhead: 0, quick: 0 }, plans = [], needs = new Map();
  for (const i of items) {
    const e = i.estimate_id && db.get('SELECT * FROM estimates WHERE id=?', i.estimate_id);
    if (!e) { est.quick += i.cost; continue; }
    const r = JSON.parse(e.result), steps = [...r.parts.flatMap(p => p.steps.map(x => ({ ...x, part: p.name }))), ...r.steps], out = steps.filter(x => x.supplier).reduce((a, x) => a + x.cost, 0);
    est.material += r.material; est.outside += out; est.own += r.work - out; est.overhead += r.overhead ?? 0; est.direct += e.cost - r.material - r.work - (r.overhead ?? 0);
    plans.push(...steps.map(x => ({ ...x, item: i.id })));
    for (const p of r.parts) if (!p.own && p.material) { const x = needs.get(p.material) ?? { name: p.material_name, unit: p.unit, qty: 0, cost: 0 }; x.qty += p.material_qty; x.cost += p.material_cost; needs.set(p.material, x); }
  }
  // ---- what was recorded ----
  const steps = db.all("SELECT s.*, m.name machine_name, d.hour_rate wage FROM job_steps s LEFT JOIN machines m ON m.id=s.machine_id LEFT JOIN departments d ON d.id=s.department_id WHERE s.order_id=? ORDER BY s.no, s.id", o.id), free = [...plans];
  let blank = 0;
  const rows = steps.filter(x => x.status !== 'skipped' || x.worked > 0).map(x => {
    const c = { machine: 0, wages: 0, minutes: 0 };
    for (const e of db.all('SELECT e.*, m.hour_rate rate FROM step_events e LEFT JOIN machines m ON m.id=e.machine_id WHERE step_id=? AND minutes<>0', x.id)) {
      // Work done before a rate was known is charged at the rate of today.
      const a = e.machine_cost ?? hourCost(e.rate, e.minutes), b = e.wage_cost ?? hourCost(x.wage, e.minutes);
      c.minutes += e.minutes; c.machine += a ?? 0; c.wages += b ?? 0; if (a == null && b == null) blank += e.minutes;
    }
    const k = x.rework_of ? -1 : free.findIndex(p => p.op_id && p.op_id === x.operation_id && (!x.item_id || p.item === x.item_id)), plan = k >= 0 ? free.splice(k, 1)[0] : null;
    return { ...x, ...c, plan: plan?.cost ?? null, outside: one('SELECT SUM(b.amount) v FROM bills b JOIN outwork w ON w.id=b.outwork_id WHERE w.step_id=? AND b.void_at IS NULL', x.id) };
  });
  const sum = (l, k) => l.reduce((a, x) => a + x[k], 0), used = db.all("SELECT material_id id, x.name, x.unit, -SUM(m.qty) qty, -SUM(m.value) cost, x.owner_id FROM moves m JOIN materials x ON x.id=m.material_id WHERE order_id=? AND kind IN ('use','return') GROUP BY material_id", o.id);
  const materials = [...new Set([...needs.keys(), ...used.map(u => u.id)])].map(id => { const a = needs.get(id), b = used.find(u => u.id === id); return { id, name: b?.name ?? a.name, unit: b?.unit ?? a.unit, plan: a ?? null, qty: b?.qty ?? 0, cost: b?.cost ?? 0 }; });
  // A trip with several jobs is shared by the pieces it carried.
  const trips = db.all("SELECT d.cost, SUM(CASE WHEN l.order_id=? THEN l.qty ELSE 0 END) mine, SUM(l.qty) every FROM deliveries d JOIN delivery_lines l ON l.delivery_id=d.id WHERE d.status<>'cancelled' AND d.cost>0 GROUP BY d.id HAVING mine>0", o.id).reduce((a, d) => a + roundMills(d.cost * d.mine / d.every, s.dec), 0);
  const spent = one('SELECT SUM(amount-vat) v FROM expenses WHERE order_id=? AND voided=0', o.id);
  const act = { material: sum(used, 'cost'), outside: one('SELECT SUM(b.amount) v FROM bills b JOIN outwork w ON w.id=b.outwork_id WHERE w.order_id=? AND b.void_at IS NULL', o.id), machine: roundMills(sum(rows, 'machine'), s.dec), wages: roundMills(sum(rows, 'wages'), s.dec), direct: trips + spent };
  const straight = est.material + est.outside + est.own, rate = straight > 0 ? est.overhead / straight * 100 : Number(s.overhead || 0);
  act.overhead = roundMills((act.material + act.outside + act.machine + act.wages) * rate / 100, s.dec);
  const total = k => Object.values(k).reduce((a, v) => a + v, 0), cost = total(act), planned = total(est);
  // ---- money from the customer, without VAT ----
  const l = leftOf(db, o), extra = one('SELECT SUM(j.extra) v FROM invoice_jobs j JOIN invoices v ON v.id=j.invoice_id WHERE j.order_id=? AND v.void_date IS NULL', o.id), credits = creditsOfJob(db, o.id), revenue = l.billed + extra - credits + (o.status === 'cancelled' ? 0 : l.net), pieces = items.reduce((a, i) => a + i.qty, 0);
  const waits = [], late = db.all("SELECT w.what FROM outwork w WHERE w.order_id=? AND w.status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM bills b WHERE b.outwork_id=w.id AND b.void_at IS NULL)", o.id), zero = used.filter(u => u.qty > 0 && u.cost === 0 && !u.owner_id);
  if (!['delivered', 'cancelled'].includes(o.status)) waits.push(['status']);
  if (l.net > 0 && o.status !== 'cancelled') waits.push(['invoice']);
  if (o.route === 'released' && steps.some(x => !['done', 'skipped'].includes(x.status)) && o.status !== 'cancelled') waits.push(['steps']);
  if (late.length) waits.push(['outside', late.map(w => w.what).join(', ')]);
  if (blank > 0) waits.push(['rate', Math.round(blank / 6) / 10]);
  if (zero.length) waits.push(['goods', zero.map(u => u.name).join(', ')]);
  return { est, act, planned, cost, rate, rows, materials, revenue, invoiced: l.billed + extra - credits, extra, credits, profit: revenue - cost, margin: pct(revenue - cost, revenue), planProfit: l.agreed - planned, planMargin: pct(l.agreed - planned, l.agreed), agreed: l.agreed, pieces, each: pieces ? cost / pieces : 0, waits,
    again: rows.filter(x => x.rework_of).reduce((a, x) => a + x.machine + x.wages + x.outside, 0), bad: sum(rows, 'bad') };
}
export const finalOf = (db, id) => { const r = db.get('SELECT r.*, u.name who FROM job_results r JOIN users u ON u.id=r.user_id WHERE order_id=? ORDER BY r.id DESC LIMIT 1', id); return r && !r.open ? { ...r, data: JSON.parse(r.data) } : null; };
const signed = (req, v) => html`<span class="${v > 0 ? 'late' : ''}">${v > 0 ? '+' : ''}${money(req, v)}</span>`;
// While a job is still being made the cost is not complete, so what is left is not called profit yet.
const gain = c => c.waits.some(w => w[0] === 'status') ? t('Left after the cost so far') : t('Profit');
const share = v => v == null ? '–' : n(`${v}%`);

export const profitCard = (db, req, o) => {
  const c = jobCost(db, req.s, o), done = finalOf(db, o.id);
  return html`<section class="card"><div class="head"><h2>${t('Cost and profit')}</h2><span class="badge ${done ? 'p-paid' : 'p-part'}">${done ? t('Final') : t('Provisional')}</span></div>
    <dl class="facts"><div><dt>${t('Price without VAT')}</dt><dd>${cash(req, c.revenue)}</dd></div><div><dt>${t('Planned cost')}</dt><dd>${cash(req, c.planned)}</dd></div><div><dt>${t('Cost so far')}</dt><dd>${cash(req, c.cost)}</dd></div><div class="${c.profit < 0 ? 'late' : ''}"><dt>${gain(c)}</dt><dd>${cash(req, c.profit)} <small>${share(c.margin)}</small></dd></div></dl>
    <a class="btn ghost" href="/orders/${o.id}/profit">${t('See where the cost comes from')}</a></section>`;
};

export function profitRoutes(app, db) {
  const prices = need('prices'), close = need('books');
  app.get('/orders/:id/profit', prices, (req, res) => {
    const o = visible(db, req), c = jobCost(db, req.s, o), done = finalOf(db, o.id), changed = done && (done.data.cost !== c.cost || done.data.revenue !== c.revenue), own = c.act.machine + c.act.wages;
    const row = (k, plan, real) => (plan || real) > 0 && html`<tr><td>${t(PARTS[k])}</td><td>${plan == null ? '' : money(req, plan)}</td><td>${real == null ? '' : money(req, real)}</td><td>${plan != null && real != null && signed(req, real - plan)}</td></tr>`;
    const hours = m => n(Math.round(m / 6) / 10);
    res.page(t('Cost and profit'), html`<div class="head"><div><h1>${t('Cost and profit')}</h1><p class="sub"><a href="/orders/${o.id}">${o.title}</a> · ${o.customer} ${badge(o.status)}</p></div><span class="badge ${done ? 'p-paid' : 'p-part'}">${done ? t('Final') : t('Provisional')}</span></div>
      ${changed && html`<section class="card warn"><h2>${t('Something changed after this result was made final')}</h2><p>${t('Final profit')}: ${cash(req, done.data.profit)} · ${t('Now')}: ${cash(req, c.profit)}</p></section>`}
      <dl class="facts"><div><dt>${t('Price without VAT')}</dt><dd>${cash(req, c.revenue)}</dd></div><div><dt>${t('Cost')}</dt><dd>${cash(req, c.cost)}</dd></div><div class="${c.profit < 0 ? 'late' : ''}"><dt>${gain(c)}</dt><dd>${cash(req, c.profit)}</dd></div><div><dt>${t('Share of the price')}</dt><dd>${share(c.margin)}</dd></div><div><dt>${t('Cost of one piece')}</dt><dd>${n((c.each / 1000).toFixed(3))}</dd></div></dl>
      <section class="card"><h2>${t('Planned and real cost')}</h2>${table([t('Kind of cost'), t('Planned'), t('Real'), t('Difference')], [row('material', c.est.material, c.act.material), row('outside', c.est.outside, c.act.outside), row('own', c.est.own, own), own > 0 && html`<tr><td class="in">${t(PARTS.machine)}</td><td></td><td>${money(req, c.act.machine)}</td><td></td></tr><tr><td class="in">${t(PARTS.wages)}</td><td></td><td>${money(req, c.act.wages)}</td><td></td></tr>`, row('direct', c.est.direct, c.act.direct), row('overhead', c.est.overhead, c.act.overhead), c.est.quick > 0 && row('quick', c.est.quick, null),
        html`<tr class="sum"><th>${t('Total')}</th><td>${money(req, c.planned)}</td><td>${money(req, c.cost)}</td><td>${signed(req, c.cost - c.planned)}</td></tr>`, html`<tr class="sum"><th>${gain(c)}</th><td>${money(req, c.planProfit)} <small>${share(c.planMargin)}</small></td><td>${money(req, c.profit)} <small>${share(c.margin)}</small></td><td></td></tr>`])}
        <p class="sub">${t('Overhead is {0}% of the other costs, as on the cost sheet.', Math.round(c.rate * 10) / 10)} ${t('Machine time, wages and overhead are this job’s share of salaries, rent and other running costs. They are not added to the books a second time.')}</p>
        ${(c.again > 0 || c.bad > 0) && html`<p><b class="late">${t('Lost on this job')}</b>: ${c.bad > 0 && html`${n(c.bad)} ${t('bad sheets or pieces')}`}${c.again > 0 && html` · ${t('making again cost')} ${cash(req, c.again)}`}</p>`}</section>
      ${c.materials.length > 0 && html`<section class="card"><h2>${t('Materials')}</h2>${table([t('Material'), t('Planned'), t('Used'), t('Planned cost'), t('Real cost'), t('Difference')], c.materials.map(m => html`<tr><td>${can(req.user, 'stock') ? html`<a href="/stock/${m.id}">${m.name}</a>` : m.name}</td><td>${m.plan && html`${n(m.plan.qty)} ${m.unit}`}</td><td>${n(m.qty)} ${m.unit}</td><td>${m.plan && money(req, m.plan.cost)}</td><td>${money(req, m.cost)}</td><td>${signed(req, m.cost - (m.plan?.cost ?? 0))}</td></tr>`))}</section>`}
      ${c.rows.length > 0 && html`<section class="card"><h2>${t('Work, step by step')}</h2>${table([t('Step'), t('Planned hours'), t('Real hours'), t('Bad'), t('Planned cost'), t('Real cost'), t('Difference')], c.rows.map(x => { const real = x.machine + x.wages + x.outside; return html`<tr><td>${t(x.name)}${x.rework_of && html` <small class="late">${t('made again')}</small>`}${x.machine_id && html`<br><small>${x.machine_name}</small>`}</td><td>${x.plan_min != null && hours(x.plan_min)}</td><td>${x.minutes > 0 && hours(x.minutes)}</td><td>${x.bad > 0 && n(x.bad)}</td><td>${x.plan != null && money(req, x.plan)}</td><td>${money(req, real)}</td><td>${x.plan != null && signed(req, real - x.plan)}</td></tr>`; }))}</section>`}
      <section class="card"><h2>${t('Money from the customer')}</h2><dl class="totals wide"><div><dt>${t('Agreed price before VAT')}</dt><dd>${money(req, c.agreed)}</dd></div>${c.extra > 0 && html`<div><dt>${t('Extra charge')}</dt><dd>${money(req, c.extra)}</dd></div>`}${c.credits > 0 && html`<div><dt>${t('Credit notes')}</dt><dd>${money(req, -c.credits)}</dd></div>`}<div><dt>${t('Invoiced already')}</dt><dd>${money(req, c.invoiced)}</dd></div></dl></section>
      <section class="card"><h2>${done ? t('Final result') : t('Make this result final')}</h2>${done ? html`<p>${t('Profit')} <b>${cash(req, done.data.profit)}</b> · ${done.who} · ${n(done.at)}</p>${done.reason && html`<p class="pre">${done.reason}</p>`}${can(req.user, 'books') && post(`/orders/${o.id}/profit/open`, t('Open it again'), { cls: 'btn ghost', confirm: t('Open this result again?') })}`
        : html`${c.waits.length > 0 ? html`<p>${t('It is still provisional because:')}</p><ul>${c.waits.map(([k, ...a]) => html`<li>${t(WHY_OPEN[k], ...a)}</li>`)}</ul>` : html`<p>${t('Everything is recorded. You can close the calculation.')}</p>`}
        ${can(req.user, 'books') && !c.waits.some(w => ['status', 'invoice'].includes(w[0])) && html`<form method="post" action="/orders/${o.id}/profit/final">${field(t('Why was it more or less than planned?'), area('reason'), c.waits.length ? t('needed, because something is missing') : t('Optional'))}<button class="btn">${t('Make it final')}</button></form>`}`}</section>`);
  });
  app.post('/orders/:id/profit/final', close, (req, res) => {
    db.tx(() => {
      const o = visible(db, req), c = jobCost(db, req.s, o), stop = c.waits.find(w => ['status', 'invoice'].includes(w[0]));
      if (finalOf(db, o.id)) throw new UserError(t('This result is already final'));
      if (stop) throw new UserError(t(WHY_OPEN[stop[0]]));
      const reason = str(req.body.reason, t('Why was it more or less than planned?'), { required: c.waits.length > 0, max: 2000 });
      db.insert('job_results', { order_id: o.id, data: JSON.stringify({ est: c.est, act: c.act, planned: c.planned, cost: c.cost, revenue: c.revenue, profit: c.profit, margin: c.margin, waits: c.waits }), reason, user_id: req.user.id, at: req.now });
    });
    res.redirect(`/orders/${req.params.id}/profit`);
  });
  app.post('/orders/:id/profit/open', close, (req, res) => { const o = visible(db, req), r = finalOf(db, o.id); if (r) db.update('job_results', r.id, { open: 1 }); res.redirect(`/orders/${o.id}/profit`); });

  app.get('/job-profit', need('reports'), (req, res) => {
    const from = req.query.from ? date(req.query.from, t('From')) : `${req.today.slice(0, 8)}01`, to = req.query.to ? date(req.query.to, t('To')) : req.today, BY = { job: t('Job'), customer: t('Customer'), salesman: t('Salesman'), branch: t('Branch'), product: t('Product') }, by = Object.hasOwn(BY, req.query.by ?? '') ? req.query.by : 'job';
    // A job belongs to the period in which it was delivered. Jobs still in work are shown when asked for.
    const live = req.query.live === '1', list = db.all(`SELECT * FROM (SELECT o.*, p.name customer, u.name salesman, b.name branch, (SELECT substr(MAX(at),1,10) FROM status_log WHERE order_id=o.id AND status='delivered') done FROM orders o JOIN parties p ON p.id=o.customer_id LEFT JOIN users u ON u.id=o.salesman_id LEFT JOIN branches b ON b.id=o.branch_id) o WHERE ${live ? `status IN (${Object.keys(STAGES).filter(k => k !== 'delivered').map(k => `'${k}'`).join(',')})` : "status='delivered' AND done BETWEEN ? AND ?"} ${jobScope(req.user)} ORDER BY id DESC LIMIT 500`, ...live ? [] : [from, to]);
    const rows = list.map(o => ({ o, c: jobCost(db, req.s, o), final: finalOf(db, o.id) })), sum = k => rows.reduce((a, r) => a + r.c[k], 0), act = k => rows.reduce((a, r) => a + r.c.act[k], 0);
    const label = { customer: r => r.o.customer, salesman: r => r.o.salesman ?? t('Not set'), branch: r => r.o.branch ? t(r.o.branch) : t('Not set'), product: r => { const i = db.get('SELECT spec, type FROM items WHERE order_id=? ORDER BY price DESC LIMIT 1', r.o.id); return i ? i.type === 'product' ? t(JSON.parse(i.spec).template) : t('Quick price') : '–'; } }[by];
    const groups = by === 'job' ? [] : [...Map.groupBy(rows, label)].map(([name, l]) => ({ name, count: l.length, revenue: l.reduce((a, r) => a + r.c.revenue, 0), planned: l.reduce((a, r) => a + r.c.planned, 0), cost: l.reduce((a, r) => a + r.c.cost, 0) })).sort((a, b) => (b.revenue - b.cost) - (a.revenue - a.cost));
    const left = live ? t('Left after the cost so far') : t('Profit'), profit = sum('revenue') - sum('cost'), books = report(db, from, to), taken = act('machine') + act('wages') + act('overhead'), href = o => `?${new URLSearchParams({ from, to, by, ...live ? { live: 1 } : {}, ...o })}`;
    res.page(t('Profit by job'), html`<div class="head"><h1>${t('Profit by job')}</h1></div><form class="filter"><input type="hidden" name="by" value="${by}">${field(t('Delivered from'), input('from', from, { type: 'date' }))}${field(t('To'), input('to', to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button><a href="/job-profit?by=${by}${live ? '' : '&live=1'}">${live ? t('Show delivered jobs') : t('Show jobs still in work')}</a></form>
      <nav class="pills" aria-label="${t('Group by')}">${Object.entries(BY).map(([k, l]) => html`<a href="${href({ by: k })}" ${k === by && html`aria-current="true"`}>${l}</a>`)}</nav>
      <dl class="facts"><div><dt>${t('Price without VAT')}</dt><dd>${cash(req, sum('revenue'))}</dd></div><div><dt>${t('Planned cost')}</dt><dd>${cash(req, sum('planned'))}</dd></div><div><dt>${t('Real cost')}</dt><dd>${cash(req, sum('cost'))}</dd></div><div class="${profit < 0 ? 'late' : ''}"><dt>${left}</dt><dd>${cash(req, profit)} <small>${share(pct(profit, sum('revenue')))}</small></dd></div></dl>
      ${live && html`<p class="card warn">${t('These jobs are not finished. Only the cost recorded so far is taken off, so their profit will be lower at the end.')}</p>`}
      ${by === 'job' ? table([t('Job'), t('Customer'), t('Price'), t('Planned cost'), t('Real cost'), t('Difference'), left, '%', t('Result')], rows.map(({ o, c, final }) => html`<tr><td>${n(orderNo(o.id))} <a href="/orders/${o.id}/profit">${o.title}</a></td><td>${o.customer}</td><td>${money(req, c.revenue)}</td><td>${money(req, c.planned)}</td><td>${money(req, c.cost)}</td><td>${signed(req, c.cost - c.planned)}</td><td class="${c.profit < 0 ? 'late' : ''}">${money(req, c.profit)}</td><td>${share(c.margin)}</td><td>${final ? t('Final') : t('Provisional')}</td></tr>`), t('No jobs in this period'))
        : table([BY[by], t('Jobs'), t('Price'), t('Planned cost'), t('Real cost'), left, '%'], groups.map(g => html`<tr><td>${g.name}</td><td>${n(g.count)}</td><td>${money(req, g.revenue)}</td><td>${money(req, g.planned)}</td><td>${money(req, g.cost)}</td><td class="${g.revenue < g.cost ? 'late' : ''}">${money(req, g.revenue - g.cost)}</td><td>${share(pct(g.revenue - g.cost, g.revenue))}</td></tr>`), t('No jobs in this period'))}
      ${!live && html`<section class="card"><h2>${t('Do the jobs carry the running costs?')}</h2><dl class="totals wide"><div><dt>${t('Machine time, wages and overhead charged to these jobs')}</dt><dd>${money(req, taken)}</dd></div><div><dt>${t('Running costs in the books, same dates')}</dt><dd>${money(req, books.expenses)}</dd></div><div class="grand"><dt>${taken >= books.expenses ? t('Covered, with more left') : t('Not covered by these jobs')}</dt><dd>${cash(req, taken - books.expenses)}</dd></div></dl><p class="sub">${t('If much is not covered, the costs per hour or the overhead are too low, or there is too little work.')}</p></section>`}`);
  });
}
