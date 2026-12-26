import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, readVat, METHODS, can, jobScope } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, post, money, cash, n, orderNo, fmt } from './layout.js';
import { settle } from './settle.js';
import { moneyAccounts, moneyFor } from './ledger.js';
import { jobMoney, keyField, readKey } from './invoices.js';
import { visible } from './jobs.js';
import { ask, asksAbove, onApproved } from './approvals.js';

/* Money that comes in and goes out: payments of customers and to suppliers, and expenses. */
export const payNo = y => `${y.direction === 'in' ? 'R' : 'P'}-${String(y.id).padStart(4, '0')}`;
const monthOf = req => /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : req.today.slice(0, 7);

export function paymentRoutes(app, db) {
  const billing = need('billing');
  // A payment for a job belongs to the branch of that job.
  const SQL = `SELECT y.*, p.name party, p.kind, a.name account, u.name who, v.no inv_no FROM payments y JOIN parties p ON p.id=y.party_id JOIN users u ON u.id=y.user_id LEFT JOIN accounts a ON a.id=y.money_id LEFT JOIN invoices v ON v.id=y.invoice_id LEFT JOIN orders o ON o.id=COALESCE(y.order_id, v.order_id)`;
  const scope = u => { const s = jobScope(u); return s && `AND (o.id IS NULL OR (1 ${s}))`; };
  const find = req => db.get(`${SQL} WHERE y.id=? ${scope(req.user)}`, req.params.id) ?? (() => { throw new UserError(t('Payment not found'), 404); })();
  const into = (b, method) => { if (!b.money) return moneyFor(db, method); const a = moneyAccounts(db).find(x => x.id === Number(b.money)); if (!a) throw new UserError(t('Choose “{0}”', t('Cash or bank account'))); return a.id; };
  const moneySelect = () => { const list = moneyAccounts(db); return field(t('Cash or bank account'), select('money', [['', t('Cash for cash, else bank')], ...list.map(a => [a.id, t(a.name)])])); };

  app.get('/payments', billing, (req, res) => {
    const month = monthOf(req), show = ['in', 'out'].includes(req.query.show) ? req.query.show : '';
    const rows = db.all(`${SQL} WHERE substr(y.date,1,7)=? AND (?='' OR y.direction=?) ${scope(req.user)} ORDER BY y.date DESC, y.id DESC`, month, show, show), sum = d => rows.reduce((a, y) => a + (y.direction === d && !y.voided ? y.amount : 0), 0);
    res.page(t('Payments'), html`<div class="head"><h1>${t('Payments')}</h1><div class="actions"><a class="btn" href="/payments/new?direction=in">${t('Money received')}</a><a class="btn ghost" href="/payments/new?direction=out">${t('Money paid')}</a></div></div>
      <dl class="facts"><div><dt>${t('Received')}</dt><dd>${cash(req, sum('in'))}</dd></div><div><dt>${t('Paid out')}</dt><dd>${cash(req, sum('out'))}</dd></div></dl>
      <nav class="pills" aria-label="${t('Show')}">${[['', t('All')], ['in', t('Received')], ['out', t('Paid out')]].map(([k, l]) => html`<a href="?month=${month}&amp;show=${k}" ${k === show && html`aria-current="true"`}>${l}</a>`)}</nav>
      <form class="filter"><input type="hidden" name="show" value="${show}">${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('No.'), t('Date'), t('Name'), t('Amount'), t('Method'), t('Account'), t('Note')], rows.map(y => html`<tr class="${y.voided ? 'void' : ''}"><td><a href="/payments/${y.id}">${n(payNo(y))}</a></td><td>${n(y.date)}</td><td><a href="/${y.kind}s/${y.party_id}">${y.party}</a></td><td>${money(req, y.direction === 'in' ? y.amount : -y.amount)}</td><td>${t(y.method)}</td><td>${y.account && t(y.account)}</td><td>${y.note}</td></tr>`), t('No payments this month'))}`);
  });

  app.get('/payments/new', billing, (req, res) => {
    const inv = req.query.invoice && (db.get(`SELECT i.id, i.no, i.customer_id FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=? ${jobScope(req.user)}`, req.query.invoice) ?? (() => { throw new UserError(t('Invoice not found'), 404); })()), o = req.query.order && visible(db, req, req.query.order);
    const party = db.get('SELECT * FROM parties WHERE id=?', inv ? inv.customer_id : o ? o.customer_id : Number(req.query.party) || 0), cust = party?.kind === 'customer', direction = party ? cust ? 'in' : 'out' : req.query.direction === 'out' ? 'out' : 'in';
    const st = cust && settle(db, party.id), m = o && jobMoney(db, req.s, o), open = inv ? st.invoices.find(v => v.id === inv.id)?.open ?? 0 : o ? m.open : cust ? Math.max(st.balance, 0) : 0;
    const types = party ? cust ? [['in', t('Received from customer')], ['out', t('Refund to customer')]] : [['out', t('Paid to supplier')], ['in', t('Refund from supplier')]] : null;
    res.page(t('Record a payment'), html`<h1>${t('Record a payment')}</h1><p class="sub">${party && html`<a href="/${party.kind}s/${party.id}">${party.name}</a>`}${inv && html` · <a href="/invoices/${inv.id}">${t('Invoice')} ${n(inv.no)}</a>`}${o && html` · <a href="/orders/${o.id}">${o.title}</a>`}</p>
      ${open > 0 && html`<dl class="facts"><div><dt>${t('Not paid yet')}</dt><dd>${cash(req, open)}</dd></div></dl>`}${o && m.left > 0 && html`<p class="sub">${t('This job is not completely invoiced. What is paid too early is kept as an advance for it.')}</p>`}
      <form method="post" action="/payments" class="card">${keyField()}${inv && html`<input type="hidden" name="invoice_id" value="${inv.id}">`}${o && html`<input type="hidden" name="order_id" value="${o.id}">`}
        <div class="grid">${party ? html`<input type="hidden" name="party_id" value="${party.id}">${field(t('Type'), select('direction', types, direction))}` : html`<input type="hidden" name="direction" value="${direction}">${field(direction === 'in' ? t('Received from') : t('Paid to'), select('party_id', [['', t('Choose')], ...db.all('SELECT id, name, kind FROM parties WHERE active=1 ORDER BY kind=?, name', direction === 'in' ? 'supplier' : 'customer').map(p => [p.id, `${p.name} (${p.kind === 'customer' ? t('Customer') : t('Supplier')})`])], '', { required: true }))}`}
        ${field(t('Amount'), numInput('amount', open > 0 ? open / 1000 : '', { required: true }), req.s.currency)}${field(t('Method'), select('method', METHODS.map(x => [x, t(x)])))}${moneySelect()}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note', '', { placeholder: t('Example: cheque number') }))}</div><button class="btn big">${t('Save payment')}</button></form>`);
  });
  const save = (row, key) => db.insert('payments', { ...row, key });
  app.post('/payments', billing, (req, res) => {
    const go = db.tx(() => {
      const b = req.body, key = readKey(b), same = key && db.get('SELECT id FROM payments WHERE key=?', key); if (same) return `/payments/${same.id}`;
      const p = db.get('SELECT * FROM parties WHERE id=?', Number(b.party_id)); if (!p) throw new UserError(t('Account not found'));
      const order = b.order_id ? db.get(`SELECT id FROM orders o WHERE id=? AND customer_id=? ${jobScope(req.user)}`, Number(b.order_id), p.id) : null, inv = b.invoice_id ? db.get(`SELECT i.id, i.void_date FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=? AND i.customer_id=? ${jobScope(req.user)}`, Number(b.invoice_id), p.id) : null;
      if (b.order_id && !order) throw new UserError(t('Order not found'));
      if (b.invoice_id && (!inv || inv.void_date)) throw new UserError(t('Invoice not found'));
      const amount = toMills(num(b.amount, t('Amount')), req.s.dec); if (amount <= 0) throw new UserError(t('The amount must be more than zero'));
      const method = oneOf(b.method, METHODS, t('Method')), row = { party_id: p.id, order_id: order?.id ?? null, invoice_id: inv?.id ?? null, direction: oneOf(b.direction, ['in', 'out'], t('Type')), amount, method, money_id: into(b, method), date: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id };
      if (row.date > req.today) throw new UserError(t('The date cannot be in the future'));
      if (row.direction === 'out' && asksAbove(req, 'pay', amount)) {
        if (key && db.get("SELECT 1 FROM approvals WHERE kind='pay' AND json_extract(data,'$.key')=?", key)) return '/approvals';
        ask(db, req, 'pay', { info: ['pay', p.name, `${fmt(amount, req.s.dec)} ${req.s.currency}`], reason: row.note, data: { row, key, link: `/${p.kind}s/${p.id}` } }); return '/approvals';
      }
      return `/payments/${save(row, key)}`;
    });
    res.redirect(go);
  });
  // The day of the last yes counts when the books of the first day are closed by then.
  onApproved.pay = (req, a) => { const d = JSON.parse(a.data); save({ ...d.row, date: d.row.date <= (req.s.books_closed || '') ? req.today : d.row.date }, d.key); };

  app.get('/payments/:id', billing, (req, res) => {
    const y = find(req), cust = y.kind === 'customer', got = y.direction === 'in', p = db.get('SELECT * FROM parties WHERE id=?', y.party_id), title = got ? t('Receipt') : t('Payment voucher');
    res.page(title, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> ${y.order_id && html`<a class="btn ghost" href="/orders/${y.order_id}">${t('Back to the job')}</a> `}<a href="/${y.kind}s/${y.party_id}#tab-money">${cust ? t('Customer account') : t('Supplier account')}</a>${!y.voided && can(req.user, 'void') && html` ${post(`/payments/${y.id}/void`, t('Cancel this payment'), { cls: 'link danger', confirm: t('Void this payment?') })}`}</div>
      <article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p><p>${n(req.s.phone ?? '')}</p>${req.s.tax_no && html`<p>${t('TRN:')} ${n(req.s.tax_no)}</p>`}</div><div><h1>${title}</h1><p>${t('No.')}: ${n(payNo(y))}</p><p>${t('Date')}: ${n(y.date)}</p></div></header><i class="bar"></i>
      <p class="to">${got ? t('Received from') : t('Paid to')}: <b>${p.name}</b>${p.tax_no && html`<br>${t('TRN:')} ${n(p.tax_no)}`}</p>
      <dl class="specs"><div><dt>${t('Amount')}</dt><dd><b>${cash(req, y.amount)}</b></dd></div><div><dt>${t('Method')}</dt><dd>${t(y.method)}</dd></div>${y.inv_no && html`<div><dt>${t('For invoice')}</dt><dd>${n(y.inv_no)}</dd></div>`}${y.order_id && html`<div><dt>${t('Order no.')}</dt><dd>${n(orderNo(y.order_id))}</dd></div>`}${y.note && html`<div><dt>${t('Note')}</dt><dd>${y.note}</dd></div>`}<div><dt>${t('Recorded by')}</dt><dd>${y.who}</dd></div></dl>
      <div class="signs"><p>${t('Received by')}</p><p>${t('Signature')}</p></div>${y.voided === 1 && html`<p class="stamp">${t('Cancelled')} ${n(y.void_date ?? '')}</p>`}</article>`, { print: true });
  });
  app.post('/payments/:id/void', need('void'), (req, res) => {
    const y = find(req);
    if (y.voided) throw new UserError(t('This payment is already cancelled'));
    db.update('payments', y.id, { voided: 1, void_date: req.today });
    res.redirect(`/${y.kind}s/${y.party_id}#tab-money`);
  });

  // ---- expenses ----
  const kinds = () => db.all("SELECT * FROM accounts WHERE type='expense' AND active=1 AND (key IS NULL OR key<>'wear') AND (key IS NULL OR key NOT IN ('salaries','commission','eos') OR NOT EXISTS(SELECT 1 FROM payruns WHERE status='final')) ORDER BY code"); // salaries come from the payroll once it is used
  app.get('/expenses', billing, (req, res) => {
    const month = monthOf(req), job = Number(req.query.job) || '';
    const rows = db.all('SELECT e.*, a.name account FROM expenses e LEFT JOIN accounts a ON a.id=e.money_id WHERE substr(date,1,7)=? ORDER BY date DESC, id DESC', month);
    res.page(t('Expenses'), html`<div class="head"><h1>${t('Expenses')}</h1><dl class="facts"><div><dt>${t('Month total')}</dt><dd>${cash(req, rows.reduce((sum, e) => sum + (e.voided ? 0 : e.amount), 0))}</dd></div></dl></div>
      <section class="card" id="add"><h2>${t('New expense')}</h2><form method="post">${keyField()}<div class="grid">${field(t('Type'), select('category', kinds().map(a => [a.name, t(a.name)])))}${field(t('Amount'), numInput('amount', '', { required: true }), `${req.s.currency}, ${t('with VAT')}`)}
      ${field(t('VAT in it'), numInput('vat'), t('Only from a tax invoice'))}${field(t('Method'), select('method', METHODS.map(m => [m, t(m)])))}${moneySelect()}${field(t('Only for job number'), numInput('order_id', job), t('Empty for general costs'))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Save')}</button></form>
      <p class="sub">${t('Record material purchases on the Stock page, not here.')} ${t('Supplier invoices for stock and outside work are entered on their orders.')}</p></section>
      <form class="filter">${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Date'), t('Type'), t('Amount'), t('VAT in it'), t('Method'), t('Account'), t('Job'), t('Note'), ''], rows.map(e => html`<tr class="${e.voided ? 'void' : ''}"><td>${n(e.date)}</td><td>${t(e.category)}</td><td>${money(req, e.amount)}</td><td>${e.vat > 0 && money(req, e.vat)}</td><td>${t(e.method)}</td><td>${e.account && t(e.account)}</td><td>${e.order_id && html`<a href="/orders/${e.order_id}">${n(orderNo(e.order_id))}</a>`}</td><td>${e.note}</td>
      <td>${e.voided ? t('Cancelled') : can(req.user, 'void') && post(`/expenses/${e.id}/void`, t('Void'), { cls: 'link danger', confirm: t('Void this expense?') })}</td></tr>`), t('No expenses this month'))}`);
  });
  app.post('/expenses', billing, (req, res) => {
    const b = req.body, key = readKey(b);
    db.tx(() => {
      if (key && db.get('SELECT 1 FROM expenses WHERE key=?', key)) return;
      const amount = toMills(num(b.amount, t('Amount')), req.s.dec), account = kinds().find(a => a.name === b.category), method = oneOf(b.method, METHODS, t('Method')), day = date(b.date, t('Date'));
      if (amount <= 0) throw new UserError(t('The amount must be more than zero'));
      if (!account) throw new UserError(t('Choose “{0}”', t('Type')));
      if (day > req.today) throw new UserError(t('The date cannot be in the future'));
      const vat = readVat(b, req, Math.floor(amount / 2)), job = b.order_id ? visible(db, req, Number(b.order_id) || 0) : null;
      db.insert('expenses', { date: day, category: account.name, account_id: account.id, amount, vat, method, money_id: into(b, method), order_id: job?.id ?? null, note: str(b.note, t('Note'), { required: false }), key, user_id: req.user.id });
    });
    res.redirect('/expenses');
  });
  app.post('/expenses/:id/void', need('void'), (req, res) => {
    const e = db.get('SELECT * FROM expenses WHERE id=?', req.params.id);
    if (!e || e.voided) throw new UserError(t('Record not found'), 404);
    db.update('expenses', e.id, { voided: 1, void_date: req.today }); res.redirect('/expenses');
  });
}
