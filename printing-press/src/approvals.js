import { t } from '../public/i18n.js';
import { UserError, html, str, num, can, jobScope, ROLES } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, n, orderNo } from './layout.js';

/* Some decisions need another person's yes. Each kind has a rule: on or off, from which percentage, and up to three roles that agree one after the other.
   The roles are copied into approval_steps when somebody asks, so changing a rule later does not change open requests. */
export const KINDS = { discount: 'Discount', margin: 'Low profit', credit: 'Over the credit limit', cancel: 'Cancelling a job in production', rates: 'New rates and prices', purchase: 'Purchase orders', adjust: 'Stock corrections', creditnote: 'Credit notes', pay: 'Money going out', entry: 'Manual entries in the books', payroll: 'Payroll', overtime: 'Overtime' };
export const LIMITS = { discount: 'More than this % off', margin: 'Profit below this % of the price', purchase: 'Orders of more than', adjust: 'Corrections worth more than', creditnote: 'Credit notes of more than', pay: 'Payments of more than', entry: 'Entries of more than' };
const MONEY = ['purchase', 'adjust', 'creditnote', 'pay', 'entry']; // their limit is an amount, and empty means every one
export const ASKS = { discount: 'Discount of {0}% on “{1}”', margin: 'Profit of {0}% of the price on “{1}”', credit: '“{0}” goes over the credit limit. Used: {1}, limit: {2}', cancel: 'Cancel the job “{0}”', rate: 'New rate for {0}', stop: 'Stop a rate for {0}', prices: 'New prices for {0} materials', purchase: 'Purchase order {0} to {1}: {2}', adjust: 'Correct the stock of “{0}” by {1} {2}', creditnote: 'Credit note on invoice {0}: {1} before VAT', pay: 'Pay {1} to {0}', entry: 'Entry in the books: {0}, {1}', payroll: 'Payroll for {0}: {1}', overtime: 'Overtime of {0} on {1}: {2} hours' };
export const OUTCOME = { open: 'Waiting', approved: 'Approved', refused: 'Refused', cancelled: 'No longer needed' };
export const APPROVERS = ['salesmanager', 'supervisor', 'accountant', 'manager', 'admin'];
const START = { credit: { on: 1 }, payroll: { on: 1, steps: ['admin'] } };
export const ruleOf = (s, kind) => ({ on: 0, limit: null, steps: ['manager'], ...START[kind], ...JSON.parse(s[`rule_${kind}`] || '{}') });
// Whoever would give the last yes does not have to ask for it.
export const decides = (u, s, kind) => u.role === 'admin' || u.role === ruleOf(s, kind).steps.at(-1) || (kind === 'credit' && can(u, 'credit'));
export const asks = (req, kind) => Boolean(ruleOf(req.s, kind).on) && !decides(req.user, req.s, kind);
export const askText = info => t(ASKS[info[0]], ...info.slice(1).map(x => typeof x === 'string' ? t(x) : x));

// What happens after the last yes. Filled in by the modules that know how: { kind: (req, approval) => {} }
export const onApproved = {}, onRefused = {};
// For kinds with an amount as limit: does this amount need a yes?
export const asksAbove = (req, kind, mills) => { const l = ruleOf(req.s, kind).limit; return asks(req, kind) && (l === null || mills > l * 1000); };
export function ask(db, req, kind, { order_id = null, quotation_id = null, info, data = null, reason = '' }) {
  const open = (order_id || quotation_id) && db.get("SELECT id FROM approvals WHERE status='open' AND kind=? AND order_id IS ? AND quotation_id IS ?", kind, order_id, quotation_id);
  if (open) return open.id;
  const id = db.insert('approvals', { kind, order_id, quotation_id, info: JSON.stringify(info), data: JSON.stringify(data), reason, user_id: req.user.id, at: req.now });
  ruleOf(req.s, kind).steps.forEach((role, i) => db.insert('approval_steps', { approval_id: id, no: i + 1, role }));
  return id;
}
export const dropAsks = (db, where, ...args) => { for (const a of db.all(`SELECT id FROM approvals WHERE status='open' AND ${where}`, ...args)) db.update('approvals', a.id, { status: 'cancelled' }); };

const nextOf = (db, id) => db.get('SELECT * FROM approval_steps WHERE approval_id=? AND ok IS NULL ORDER BY no LIMIT 1', id);
const mayDecide = (u, a, step) => Boolean(step) && (u.role === 'admin' || (a.user_id !== u.id && (u.role === step.role || (a.kind === 'credit' && can(u, 'credit')))));
// The job a request is about, so that branch limits apply to approvals too.
const SQL = `SELECT a.*, u.name who, COALESCE(a.order_id, (SELECT MIN(o.id) FROM quotations q JOIN orders o ON o.so_id=q.so_id WHERE q.id=a.quotation_id)) job FROM approvals a JOIN users u ON u.id=a.user_id`;
const inScope = (db, u, a) => a.user_id === u.id || !a.job || Boolean(db.get(`SELECT 1 FROM orders o WHERE id=? ${u.branch_id ? jobScope({ ...u, caps: ['alljobs'] }) : ''}`, a.job));
export const waitingFor = (db, u) => db.all(`${SQL} WHERE a.status='open' ORDER BY a.id`).filter(a => mayDecide(u, a, nextOf(db, a.id)) && inScope(db, u, a));

export function decide(db, req, id, ok, note) {
  const a = db.get(`${SQL} WHERE a.id=?`, id);
  if (!a || !inScope(db, req.user, a)) throw new UserError(t('Record not found'), 404);
  if (a.status !== 'open') throw new UserError(t('This request has already been answered'));
  const step = nextOf(db, a.id);
  if (!mayDecide(req.user, a, step)) throw new UserError(t('You do not have permission for this change'), 403);
  if (!ok && !note) throw new UserError(t('Write why you refuse'));
  // The admin's answer settles every step that is left.
  const mine = req.user.role === 'admin' && ok ? db.all('SELECT * FROM approval_steps WHERE approval_id=? AND ok IS NULL ORDER BY no', a.id) : [step];
  for (const s of mine) db.update('approval_steps', s.id, { user_id: req.user.id, at: req.now, ok: ok ? 1 : 0, note });
  if (!ok) { db.update('approvals', a.id, { status: 'refused' }); onRefused[a.kind]?.(req, a); return; }
  if (nextOf(db, a.id)) return;
  db.update('approvals', a.id, { status: 'approved' });
  onApproved[a.kind]?.(req, a);
}

export const approvalCard = (req, db, a, back) => {
  const steps = db.all('SELECT s.*, u.name who FROM approval_steps s LEFT JOIN users u ON u.id=s.user_id WHERE approval_id=? ORDER BY no', a.id), step = steps.find(s => s.ok === null), href = a.quotation_id ? `/quotations/${a.quotation_id}` : a.order_id ? `/orders/${a.order_id}` : JSON.parse(a.data)?.link ?? null;
  return html`<article class="todo"><div><b>${askText(JSON.parse(a.info))}</b>${href && html` <a href="${href}">${t('Open')}</a>`}<br><span class="sub">${t('Asked by')} ${a.who} · ${n(a.at)}${a.reason && ` · ${a.reason}`}</span>
    <ol class="steps">${steps.map(s => html`<li>${t(ROLES[s.role])}: ${s.ok === null ? t(a.status === 'open' ? OUTCOME.open : OUTCOME.cancelled) : html`${s.ok ? t('Yes') : t('No')} · ${s.who} · ${n(s.at)}${s.note && ` · ${s.note}`}`}</li>`)}</ol></div>
    ${a.status === 'open' && mayDecide(req.user, a, step) ? html`<form method="post" action="/approvals/${a.id}" class="do">${back && html`<input type="hidden" name="back" value="${back}">`}${input('note', '', { placeholder: t('Note. Needed when you refuse'), 'aria-label': t('Note') })}<button class="btn" name="ok" value="1">${t('Approve')}</button><button class="btn ghost" name="ok" value="0">${t('Refuse')}</button></form>` : html`<b class="${a.status === 'refused' ? 'late' : ''}">${t(OUTCOME[a.status])}</b>`}</article>`;
};
export const asksOf = (db, quotationId) => db.all(`${SQL} WHERE a.quotation_id=? ORDER BY a.id`, quotationId);
export const asksOfJob = (db, orderId) => db.all(`${SQL} WHERE a.order_id=? ORDER BY a.id`, orderId);

export function approvalRoutes(app, db) {
  app.get('/approvals', (req, res) => {
    const todo = waitingFor(db, req.user), ids = new Set(todo.map(a => a.id));
    const mine = db.all(`${SQL} WHERE a.user_id=? ORDER BY a.id DESC LIMIT 50`, req.user.id).filter(a => !ids.has(a.id));
    const past = db.all(`${SQL} WHERE a.status<>'open' AND a.user_id<>? AND (? OR EXISTS(SELECT 1 FROM approval_steps s WHERE s.approval_id=a.id AND s.user_id=?)) ORDER BY a.id DESC LIMIT 50`, req.user.id, req.user.role === 'admin' ? 1 : 0, req.user.id);
    const list = (title, l, empty) => html`<section><h2>${title}</h2>${l.map(a => approvalCard(req, db, a))}${!l.length && html`<p class="empty card">${empty}</p>`}</section>`;
    res.page(t('Approvals'), html`<div class="head"><h1>${t('Approvals')}</h1>${can(req.user, 'settings') && html`<a class="btn ghost" href="/approval-rules">${t('Approval rules')}</a>`}</div>
      ${list(t('Waiting for you'), todo, t('Nothing is waiting for you.'))}${mine.length > 0 && list(t('What you asked for'), mine)}${past.length > 0 && list(t('Answered before'), past)}`);
  });
  app.post('/approvals/:id', (req, res) => {
    db.tx(() => decide(db, req, Number(req.params.id), req.body.ok === '1', str(req.body.note, t('Note'), { required: false })));
    res.redirect(req.body.back === '/' ? '/' : '/approvals');
  });
  const admin = need('settings');
  app.get('/approval-rules', admin, (req, res) => res.page(t('Approval rules'), html`<h1>${t('Approval rules')}</h1><p class="sub">${t('Choose what needs another person’s yes, and who gives it. With several people, they answer one after the other. The last one, and the admin, can do these things without asking.')}</p>
    <form method="post">${Object.entries(KINDS).map(([k, l]) => { const r = ruleOf(req.s, k); return html`<section class="card"><h2>${t(l)}</h2><label class="tick"><input type="checkbox" name="${k}_on" value="1" ${r.on && html`checked`}> ${t('Needs approval')}</label>
      ${k === 'creditnote' && html`<p class="sub">${t('People who may not cancel invoices always need approval for a credit note.')}</p>`}
      ${k === 'credit' && html`<p class="sub">${t('When this is off, only people who may approve over the limit can start the job.')}</p>`}<div class="grid">${LIMITS[k] && field(t(LIMITS[k]), numInput(`${k}_limit`, r.limit), MONEY.includes(k) ? t('{0}. Empty means all', req.s.currency) : '%')}${[0, 1, 2].map(i => field([t('First'), t('Then'), t('Last')][i], select(`${k}_${i}`, [['', t('Nobody')], ...APPROVERS.map(x => [x, t(ROLES[x])])], r.steps[i])))}</div></section>`; })}<button class="btn big">${t('Save')}</button></form>`));
  app.post('/approval-rules', admin, (req, res) => {
    db.tx(() => {
      for (const [k, l] of Object.entries(KINDS)) {
        const steps = [...new Set([0, 1, 2].map(i => req.body[`${k}_${i}`]).filter(x => APPROVERS.includes(x)))], on = req.body[`${k}_on`] === '1' ? 1 : 0;
        if (on && !steps.length) throw new UserError(t('“{0}”: choose who approves', t(l)));
        const limit = LIMITS[k] ? num(req.body[`${k}_limit`], t(LIMITS[k]), { max: MONEY.includes(k) ? 1e9 : 100, empty: null }) : null;
        if (on && LIMITS[k] && limit === null && !MONEY.includes(k)) throw new UserError(t('“{0}”: enter the percentage', t(l)));
        db.set(`rule_${k}`, JSON.stringify({ on, limit, steps: steps.length ? steps : ['manager'] }));
      }
    });
    res.redirect('/approval-rules');
  });
}
