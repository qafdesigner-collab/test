import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, can } from './util.js';
import { need } from './auth.js';
import { options, field, input, numInput, select, table, post, money, cash, n, fmt } from './layout.js';
import { KINDS, CONTROL, balances, balanceAt, closedUntil, moneyAccounts, accountOf, postEntry, unposted, report, wornOf } from './ledger.js';
import { settle, BUCKETS, bucket } from './settle.js';
import { keyField, readKey } from './invoices.js';
import { payNo } from './payments.js';
import { ledger, owingCustomers } from './parties.js';
import { toCsv } from './masters.js';
import { ask, asksAbove, onApproved, onRefused } from './approvals.js';

/* The accountant's pages. Entries come from the records themselves (ledger.js); here they are read, checked, closed and completed with entries written by hand. */
export const SOURCES = { invoices: 'Invoice', credit_notes: 'Credit note', payments: 'Payment', expenses: 'Expense', moves: 'Stock', bills: 'Supplier invoice', parties: 'Previous balance', manual_entries: 'Manual entry', assets: 'Machines and equipment', payruns: 'Payroll', wage_pays: 'Salaries paid', advances: 'Advance to staff' };
export const ENTRY = { manual: 'Manual entry', transfer: 'Money moved' };
const DAY = /^\d{4}-\d\d-\d\d$/;
const monthEnd = m => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
const addMonth = (m, k) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);
const nextDay = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
const yearStart = (today, month) => { const y = Number(today.slice(0, 4)), m = String(month || 1).padStart(2, '0'); return `${today.slice(5, 7) >= m ? y : y - 1}-${m}-01`; };
// Where an entry comes from: the page of its record and a short name.
function origin(db, j) {
  const id = j.src_id, one = sql => db.get(sql, id);
  switch (j.src) {
    case 'invoices': return [`/invoices/${id}`, String(one('SELECT no v FROM invoices WHERE id=?').v)];
    case 'credit_notes': { const c = one('SELECT c.no, i.no inv FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id WHERE c.id=?'); return [`/credit-notes/${id}`, `CN-${c.inv}-${c.no}`]; }
    case 'payments': return [`/payments/${id}`, payNo(one('SELECT id, direction FROM payments WHERE id=?'))];
    case 'expenses': { const e = one('SELECT date, category, note FROM expenses WHERE id=?'); return [`/expenses?month=${e.date.slice(0, 7)}`, [t(e.category), e.note].filter(Boolean).join(' · ')]; }
    case 'moves': { const m = one('SELECT m.material_id, x.name FROM moves m JOIN materials x ON x.id=m.material_id WHERE m.id=?'); return [`/stock/${m.material_id}`, m.name]; }
    case 'bills': { const b = one('SELECT * FROM bills WHERE id=?'); return [b.outwork_id ? `/outwork/${b.outwork_id}` : `/purchasing/${b.po_id}`, b.no]; }
    case 'parties': { const p = one('SELECT kind, name FROM parties WHERE id=?'); return [`/${p.kind}s/${id}`, p.name]; }
    case 'payruns': return [`/payroll/${id}`, one('SELECT month v FROM payruns WHERE id=?').v];
    case 'wage_pays': { const w = one('SELECT r.id, r.month FROM wage_pays w JOIN payruns r ON r.id=w.run_id WHERE w.id=?'); return [`/payroll/${w.id}`, w.month]; }
    case 'advances': return ['/payroll', ''];
    case 'assets': return ['/assets', one('SELECT name v FROM assets WHERE id=?').v];
    default: return [`/entries/${id}`, one('SELECT note v FROM manual_entries WHERE id=?')?.v ?? ''];
  }
}

export function bookRoutes(app, db) {
  const books = need('books'), reports = need('reports');
  const range = (req, start) => ({ from: DAY.test(req.query.from) ? req.query.from : start, to: DAY.test(req.query.to) ? req.query.to : req.today });
  const dates = (r, more) => html`<form class="filter">${more}${field(t('From'), input('from', r.from, { type: 'date' }))}${field(t('To'), input('to', r.to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>`;
  const accounts = () => db.all('SELECT * FROM accounts WHERE active=1 ORDER BY code'), nameOf = a => `${a.code} ${t(a.name)}`;
  const dr = (req, v) => v > 0 && money(req, v), cr = (req, v) => v < 0 && money(req, -v);

  // ---- overview and checks ----
  const checks = () => {
    const sum = db.get('SELECT COALESCE(SUM(amount),0) v FROM journal_lines').v, parts = (kind, key, sign) => { const own = db.all('SELECT * FROM parties WHERE kind=?', kind).reduce((a, p) => a + (ledger(db, p).at(-1)?.balance ?? 0), 0); return [own, sign * balanceAt(db, key)]; };
    const [c1, c2] = parts('customer', 'customers', 1), [s1, s2] = parts('supplier', 'suppliers', -1), k1 = db.get('SELECT COALESCE(SUM(value),0) v FROM moves').v, k2 = balanceAt(db, 'stock');
    return [[t('Debit and credit are equal'), sum === 0, sum], [t('Customer accounts agree with the books'), c1 === c2, c1 - c2], [t('Supplier accounts agree with the books'), s1 === s2, s1 - s2], [t('Stock value agrees with the books'), k1 === k2, k1 - k2], [t('Every record has its entry'), unposted(db).length === 0, null]];
  };
  app.get('/books', books, (req, res) => {
    const list = checks(), all = moneyAccounts(db), closed = closedUntil(db), wait = db.all("SELECT * FROM manual_entries WHERE status='waiting'"), vat = -balanceAt(db, 'vat_out') - balanceAt(db, 'vat_in');
    const go = [['/journal', t('All entries')], ['/accounts', t('Chart of accounts')], ['/entries/new', t('Write an entry')], ['/trial-balance', t('Trial balance')], ['/vat', t('VAT')], ['/assets', t('Machines and equipment')], ['/reports', t('Reports')], ['/job-profit', t('Profit by job')]];
    res.page(t('Accounts'), html`<div class="head"><h1>${t('Accounts')}</h1></div><p class="sub">${t('Invoices, payments, stock and expenses write their own entries here. You only add what the system cannot know.')}</p>
      <dl class="facts">${all.map(a => html`<div><dt><a href="/accounts/${a.id}">${t(a.name)}</a></dt><dd>${cash(req, balanceAt(db, a.id))}</dd></div>`)}<div><dt>${t('Owed by customers')}</dt><dd>${cash(req, balanceAt(db, 'customers'))}</dd></div><div><dt>${t('Owed to suppliers')}</dt><dd>${cash(req, -balanceAt(db, 'suppliers'))}</dd></div><div><dt>${vat < 0 ? t('VAT to get back') : t('VAT to pay')}</dt><dd>${cash(req, Math.abs(vat))}</dd></div></dl>
      <div class="actions wrap">${go.filter(([h]) => !['/reports', '/job-profit'].includes(h) || can(req.user, 'reports')).map(([h, l]) => html`<a class="btn ghost" href="${h}">${l}</a>`)}</div>
      ${wait.length > 0 && html`<p class="card">${t('Entries waiting for approval')}: ${wait.map(e => html`<a href="/entries/${e.id}">${e.note}</a> `)}</p>`}
      <div class="cols"><section class="card"><h2>${t('Checks')}</h2><ul class="list">${list.map(([l, ok, diff]) => html`<li><span class="badge ${ok ? 'p-paid' : 'p-late'}">${ok ? t('OK') : t('Problem')}</span> ${l} ${!ok && diff != null && cash(req, diff)}</li>`)}</ul></section>
      <section class="card"><h2>${t('Move money')}</h2><p class="sub">${t('From one account to another: cash to the bank, owner’s money, a loan, VAT paid to the tax authority.')}</p>${transfer(req)}</section>
      <section class="card"><h2>${t('Compare with the bank')}</h2><ul class="list">${all.map(a => { const last = db.get('SELECT * FROM statements WHERE account_id=? ORDER BY date DESC, id DESC LIMIT 1', a.id); return html`<li><a href="/bank/${a.id}">${t(a.name)}</a> <span>${last ? html`${t('Agreed until')} ${n(last.date)}` : t('Never compared')}</span></li>`; })}</ul></section>
      <section class="card"><h2>${t('Close a month')}</h2><p>${closed ? html`${t('The books are closed until')} <b>${n(closed)}</b>` : t('Nothing is closed yet.')}</p><form method="post" action="/books/close" class="row" data-confirm="${t('Nothing can be entered or changed up to this date afterwards. Continue?')}">${field(t('Close everything until'), input('until', monthEnd(addMonth(req.today.slice(0, 7), -1)), { type: 'date', required: true }))}<button class="btn">${t('Close')}</button></form>
        ${closed && can(req.user, 'void') && html`<details><summary>${t('Open a closed month')}</summary><form method="post" action="/books/open" class="row">${field(t('Closed only until'), input('until', '', { type: 'date' }), t('Empty opens everything'))}${field(t('Reason'), input('reason', '', { required: true }))}<button class="btn ghost">${t('Open')}</button></form></details>`}
        <form method="post" action="/books/year" class="row">${field(t('The business year starts in'), select('month', Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1).padStart(2, '0')]), req.s.year_month || 1), t('month'))}<button class="btn ghost">${t('Save')}</button></form></section></div>`);
  });
  app.post('/books/close', books, (req, res) => {
    const until = date(req.body.until, t('Close everything until')), closed = closedUntil(db);
    if (until >= req.today) throw new UserError(t('Only days that are over can be closed'));
    if (closed && until <= closed) throw new UserError(t('The books are already closed until {0}', closed));
    if (checks().some(c => !c[1])) throw new UserError(t('One of the checks on this page shows a problem. It has to be solved before closing.'));
    db.set('books_closed', until); res.redirect('/books');
  });
  app.post('/books/open', need('void'), (req, res) => {
    const until = date(req.body.until, t('Closed only until'), { required: false }), closed = closedUntil(db); str(req.body.reason, t('Reason')); // the change log keeps the reason
    if (!closed || until >= closed) throw new UserError(t('Choose an earlier date'));
    db.set('books_closed', until); res.redirect('/books');
  });
  app.post('/books/year', books, (req, res) => { db.set('year_month', Number(oneOf(req.body.month, Array.from({ length: 12 }, (_, i) => String(i + 1)), t('The business year starts in')))); res.redirect('/books'); });

  // ---- chart of accounts and one account ----
  app.get('/accounts', books, (req, res) => {
    const all = balances(db, '', '9999');
    res.page(t('Chart of accounts'), html`<h1>${t('Chart of accounts')}</h1><p class="sub">${t('This is an example to start with. Ask your accountant which accounts you need.')}</p>
      ${Object.entries(KINDS).map(([k, l]) => html`<section class="card"><h2>${t(l)}</h2>${table([t('Number'), t('Name'), t('Balance'), ''], all.filter(a => a.type === k).map(a => html`<tr class="${a.active ? '' : 'void'}"><td>${n(a.code)}</td><td><a href="/accounts/${a.id}">${t(a.name)}</a></td><td>${money(req, ['asset', 'cost', 'expense'].includes(k) ? a.v : -a.v)}</td><td>${!a.key && post(`/accounts/${a.id}/active`, a.active ? t('Switch off') : t('Switch on'))}</td></tr>`))}</section>`)}
      <form method="post" class="card"><h2>${t('Add an account')}</h2><div class="grid">${field(t('Number'), numInput('code', '', { required: true }))}${field(t('Name'), input('name', '', { required: true }))}${field(t('Type'), select('type', options(KINDS), 'expense'))}</div><label class="tick"><input type="checkbox" name="money" value="1"> ${t('It is a cash or bank account')}</label><button class="btn">${t('Add')}</button></form>`);
  });
  app.post('/accounts', books, (req, res) => {
    const b = req.body, type = oneOf(b.type, Object.keys(KINDS), t('Type')), code = str(b.code, t('Number'), { max: 10 }); if (!/^\d{3,10}$/.test(code)) throw new UserError(t('The number needs 3 to 10 digits'));
    if (b.money === '1' && type !== 'asset') throw new UserError(t('A cash or bank account belongs to “{0}”', t(KINDS.asset)));
    try { db.insert('accounts', { code, name: str(b.name, t('Name'), { max: 80 }), type, money: b.money === '1' ? 1 : 0 }); } catch (e) { if (/UNIQUE/.test(e.message)) throw new UserError(t('There is already an account with this number or name')); throw e; }
    res.redirect('/accounts');
  });
  app.post('/accounts/:id/active', books, (req, res) => {
    const a = accountOf(db, Number(req.params.id)); if (!a) throw new UserError(t('Record not found'), 404);
    if (a.key) throw new UserError(t('The system itself uses this account'));
    if (a.active && ['asset', 'liability', 'equity'].includes(a.type) && balanceAt(db, a.id)) throw new UserError(t('This account still has a balance'));
    db.update('accounts', a.id, { active: a.active ? 0 : 1 }); res.redirect('/accounts');
  });
  const linesOf = (id, from, to) => db.all('SELECT l.*, j.date, j.src, j.src_id, j.part, j.note, p.name party FROM journal_lines l JOIN journals j ON j.id=l.journal_id LEFT JOIN parties p ON p.id=l.party_id WHERE l.account_id=? AND j.date BETWEEN ? AND ? ORDER BY j.date, j.id', id, from, to);
  const about = j => { const [href, text] = origin(db, j); return html`<a href="${href}">${t(SOURCES[j.src])} ${text}</a>${j.part === 'void' && html` <small class="late">${t('cancelled')}</small>`}${j.note && html` <small>${j.note}</small>`}`; };
  app.get('/accounts/:id', books, (req, res) => {
    const a = accountOf(db, Number(req.params.id)); if (!a) throw new UserError(t('Record not found'), 404);
    const r = range(req, `${req.today.slice(0, 8)}01`), before = db.get('SELECT COALESCE(SUM(amount),0) v FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE account_id=? AND date<?', a.id, r.from).v, sign = ['asset', 'cost', 'expense'].includes(a.type) ? 1 : -1; let bal = before;
    res.page(t(a.name), html`<div class="head"><h1>${n(a.code)} ${t(a.name)}</h1>${a.money === 1 && html`<a class="btn ghost" href="/bank/${a.id}">${t('Compare with the bank')}</a>`}</div>${dates(r)}
      ${table([t('Date'), t('Entry'), t('Name'), t('Debit'), t('Credit'), t('Balance')], [html`<tr><td>${n(r.from)}</td><td>${t('Balance before')}</td><td></td><td></td><td></td><td>${money(req, sign * before)}</td></tr>`, ...linesOf(a.id, r.from, r.to).map(l => { bal += l.amount; return html`<tr><td><a href="/journal/${l.journal_id}">${n(l.date)}</a></td><td>${about(l)}</td><td>${l.party}</td><td>${dr(req, l.amount)}</td><td>${cr(req, l.amount)}</td><td>${money(req, sign * bal)}</td></tr>`; })])}`);
  });

  // ---- the journal ----
  app.get('/journal', books, (req, res) => {
    const r = range(req, `${req.today.slice(0, 8)}01`), src = Object.hasOwn(SOURCES, req.query.src ?? '') ? req.query.src : '', page = Math.max(1, Number.parseInt(req.query.page) || 1), size = 50;
    const rows = db.all("SELECT * FROM journals WHERE date BETWEEN ? AND ? AND (?='' OR src=?) ORDER BY date DESC, id DESC LIMIT ? OFFSET ?", r.from, r.to, src, src, size + 1, (page - 1) * size), more = rows.length > size; if (more) rows.pop();
    const link = p => `?${new URLSearchParams({ ...r, src, page: p })}`;
    res.page(t('All entries'), html`<div class="head"><h1>${t('All entries')}</h1><div class="actions"><a class="btn" href="/entries/new">${t('Write an entry')}</a><a class="btn ghost" href="/journal.csv?from=${r.from}&amp;to=${r.to}">${t('Download for Excel')}</a></div></div>${dates(r, field(t('Kind'), select('src', [['', t('All')], ...options(SOURCES)], src)))}
      ${rows.map(j => html`<section class="card entry"><div class="head"><b>${about(j)}</b><a href="/journal/${j.id}">${n(j.date)}</a></div>${entryTable(req, j.id)}</section>`)}${!rows.length && html`<p class="empty">${t('No entries in this period')}</p>`}
      <p class="pager">${page > 1 && html`<a href="${link(page - 1)}">${t('Newer')}</a>`} ${more && html`<a href="${link(page + 1)}">${t('Older')}</a>`}</p>`);
  });
  const entryTable = (req, id) => table([t('Account'), t('Debit'), t('Credit')], db.all('SELECT l.*, a.code, a.name, p.name party FROM journal_lines l JOIN accounts a ON a.id=l.account_id LEFT JOIN parties p ON p.id=l.party_id WHERE journal_id=? ORDER BY amount<0, l.id', id).map(l => html`<tr><td><a href="/accounts/${l.account_id}">${n(l.code)} ${t(l.name)}</a>${l.party && html` <small>${l.party}</small>`}</td><td>${dr(req, l.amount)}</td><td>${cr(req, l.amount)}</td></tr>`));
  app.get('/journal.csv', books, (req, res) => {
    const r = range(req, ''), rows = db.all('SELECT j.id, j.date, j.src, j.src_id, j.part, a.code, a.name, p.name party, l.amount FROM journal_lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.id=l.account_id LEFT JOIN parties p ON p.id=l.party_id WHERE j.date BETWEEN ? AND ? ORDER BY j.date, j.id, l.id', r.from, r.to);
    res.attachment(`journal-${r.from || 'start'}-${r.to}.csv`).type('text/csv').send(toCsv([['entry', 'date', 'source', 'number', 'part', 'account', 'account_name', 'party', 'debit', 'credit'], ...rows.map(x => [x.id, x.date, x.src, x.src_id, x.part, x.code, x.name, x.party ?? '', x.amount > 0 ? x.amount / 1000 : '', x.amount < 0 ? -x.amount / 1000 : ''])]));
  });
  app.get('/journal/:id', books, (req, res) => {
    const j = db.get('SELECT j.*, u.name who FROM journals j LEFT JOIN users u ON u.id=j.user_id WHERE j.id=?', req.params.id); if (!j) throw new UserError(t('Record not found'), 404);
    res.page(t('Entry {0}', j.id), html`<h1>${t('Entry {0}', j.id)}</h1><p>${about(j)}</p><p class="sub">${n(j.date)}${j.who && ` · ${j.who}`}</p>${entryTable(req, j.id)}<p class="sub">${t('An entry never changes. A mistake is corrected on the record it comes from, which adds a second entry.')}</p>`);
  });

  // ---- entries written by hand ----
  const free = () => accounts().filter(a => !CONTROL.includes(a.key));
  function transfer(req) {
    const list = accounts().filter(a => ['asset', 'liability', 'equity'].includes(a.type) && !CONTROL.includes(a.key)).map(a => [a.id, t(a.name)]), id = k => accountOf(db, k).id;
    return html`<form method="post" action="/entries/transfer">${keyField()}<div class="grid">${field(t('From'), select('from', list, id('cash')))}${field(t('To'), select('to', list, id('bank')))}${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Move money')}</button></form>`;
  }
  const saveEntry = (req, { day, note, lines, kind, key }) => {
    if (key) { const same = db.get('SELECT id, status FROM manual_entries WHERE key=?', key); if (same) return `/entries/${same.id}`; }
    if (day > req.today) throw new UserError(t('The date cannot be in the future'));
    const size = lines.reduce((a, [, v]) => a + Math.max(v, 0), 0), wait = asksAbove(req, 'entry', size), closed = closedUntil(db);
    if (closed && day <= closed) throw new UserError(t('The books are closed until {0}. Use a later date.', closed));
    const id = db.insert('manual_entries', { date: day, note, lines: JSON.stringify(lines), kind, status: wait ? 'waiting' : 'posted', key, user_id: req.user.id, at: req.now });
    if (wait) ask(db, req, 'entry', { info: ['entry', note, `${fmt(size, req.s.dec)} ${req.s.currency}`], data: { id, link: `/entries/${id}` } });
    return `/entries/${id}`;
  };
  onApproved.entry = (req, a) => { const e = db.get('SELECT * FROM manual_entries WHERE id=?', JSON.parse(a.data).id); if (e.status === 'waiting') db.update('manual_entries', e.id, { status: 'posted', ...e.date <= closedUntil(db) ? { date: req.today } : {} }); };
  onRefused.entry = (req, a) => db.update('manual_entries', JSON.parse(a.data).id, { status: 'refused' });
  app.get('/entries/new', books, (req, res) => {
    const list = [['', '–'], ...free().map(a => [a.id, nameOf(a)])];
    res.page(t('Write an entry'), html`<h1>${t('Write an entry')}</h1><p class="sub">${t('Only for what no other page records, such as money the business started with. Customers, suppliers, stock and machines have their own pages.')}</p>
      <form method="post" action="/entries" class="card">${keyField()}<div class="grid">${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('What is it?'), input('note', '', { required: true }))}</div>
      ${table([t('Account'), t('Debit'), t('Credit')], [0, 1, 2, 3, 4, 5, 6, 7].map(i => html`<tr><td>${select(`a_${i}`, list)}</td><td>${numInput(`d_${i}`, '', { 'aria-label': t('Debit') })}</td><td>${numInput(`c_${i}`, '', { 'aria-label': t('Credit') })}</td></tr>`))}<p class="sub">${t('Both sides must add up to the same amount. Debit is where the money goes, credit is where it comes from.')}</p><button class="btn big">${t('Save')}</button></form>`);
  });
  app.post('/entries', books, (req, res) => {
    const b = req.body, lines = [];
    for (let i = 0; i < 8; i++) {
      const d = toMills(num(b[`d_${i}`], t('Debit'), { empty: 0 }), req.s.dec), c = toMills(num(b[`c_${i}`], t('Credit'), { empty: 0 }), req.s.dec); if (!d && !c && !b[`a_${i}`]) continue;
      const a = free().find(x => x.id === Number(b[`a_${i}`])); if (!a) throw new UserError(t('Choose “{0}”', t('Account')));
      if (!d === !c) throw new UserError(t('“{0}”: enter either debit or credit', nameOf(a)));
      lines.push([a.id, d - c]);
    }
    const diff = lines.reduce((a, [, v]) => a + v, 0);
    if (lines.length < 2) throw new UserError(t('An entry needs at least two accounts'));
    if (diff) throw new UserError(t('Debit and credit differ by {0}', fmt(Math.abs(diff), req.s.dec)));
    if (new Set(lines.map(l => l[0])).size !== lines.length) throw new UserError(t('Use each account only once'));
    res.redirect(db.tx(() => saveEntry(req, { day: date(b.date, t('Date')), note: str(b.note, t('What is it?')), lines, kind: 'manual', key: readKey(b) })));
  });
  app.post('/entries/transfer', books, (req, res) => {
    const b = req.body, pick = k => free().find(a => a.id === Number(b[k]) && ['asset', 'liability', 'equity'].includes(a.type)) ?? (() => { throw new UserError(t('Choose “{0}”', t('Account'))); })(), from = pick('from'), to = pick('to'), v = toMills(num(b.amount, t('Amount')), req.s.dec);
    if (from.id === to.id) throw new UserError(t('Choose two different accounts'));
    if (v <= 0) throw new UserError(t('The amount must be more than zero'));
    res.redirect(db.tx(() => saveEntry(req, { day: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }) || `${from.name} → ${to.name}`, lines: [[to.id, v], [from.id, -v]], kind: 'transfer', key: readKey(b) })));
  });
  app.get('/entries/:id', books, (req, res) => {
    const e = db.get('SELECT e.*, u.name who FROM manual_entries e JOIN users u ON u.id=e.user_id WHERE e.id=?', req.params.id); if (!e) throw new UserError(t('Record not found'), 404);
    res.page(e.note, html`<h1>${e.note}</h1><p class="sub">${t(ENTRY[e.kind])} · ${n(e.date)} · ${e.who}${e.status === 'waiting' && html` · <b class="late">${t('Waiting for approval')}</b>`}${e.status === 'refused' && html` · <b class="late">${t('Refused')}</b>`}${e.void_date && html` · <b class="late">${t('Cancelled')} ${n(e.void_date)}</b>`}</p>
      ${table([t('Account'), t('Debit'), t('Credit')], JSON.parse(e.lines).map(([a, v]) => html`<tr><td>${nameOf(accountOf(db, a))}</td><td>${dr(req, v)}</td><td>${cr(req, v)}</td></tr>`))}
      ${e.status === 'posted' && !e.void_date && can(req.user, 'void') && post(`/entries/${e.id}/void`, t('Cancel this entry'), { cls: 'link danger', confirm: t('Write the opposite entry with the date of today?') })} <a href="/books">${t('Back')}</a>`);
  });
  app.post('/entries/:id/void', need('void'), (req, res) => {
    const e = db.get("SELECT * FROM manual_entries WHERE id=? AND status='posted' AND void_date IS NULL", req.params.id); if (!e) throw new UserError(t('Record not found'), 404);
    db.update('manual_entries', e.id, { void_date: req.today }); res.redirect(`/entries/${e.id}`);
  });

  app.get('/trial-balance', books, (req, res) => {
    const to = DAY.test(req.query.to) ? req.query.to : req.today, rows = balances(db, '', to).filter(a => a.v), side = f => rows.reduce((a, r) => a + Math.max(f * r.v, 0), 0);
    if (req.query.csv === '1') return res.attachment(`trial-balance-${to}.csv`).type('text/csv').send(toCsv([['account', 'name', 'debit', 'credit'], ...rows.map(a => [a.code, a.name, a.v > 0 ? a.v / 1000 : '', a.v < 0 ? -a.v / 1000 : ''])]));
    res.page(t('Trial balance'), html`<div class="head"><h1>${t('Trial balance')}</h1><a class="btn ghost" href="?to=${to}&amp;csv=1">${t('Download for Excel')}</a></div><form class="filter">${field(t('Until'), input('to', to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Account'), t('Debit'), t('Credit')], [...rows.map(a => html`<tr><td><a href="/accounts/${a.id}?from=${yearStart(to, req.s.year_month)}&amp;to=${to}">${n(a.code)} ${t(a.name)}</a></td><td>${dr(req, a.v)}</td><td>${cr(req, a.v)}</td></tr>`), html`<tr class="sum"><th>${t('Total')}</th><td>${money(req, side(1))}</td><td>${money(req, side(-1))}</td></tr>`])}`);
  });

  // ---- bank statement ----
  app.get('/bank/:id', books, (req, res) => {
    const a = accountOf(db, Number(req.params.id)); if (!a?.money) throw new UserError(t('Record not found'), 404);
    const to = DAY.test(req.query.to) ? req.query.to : req.today, done = db.get('SELECT COALESCE(SUM(l.amount),0) v FROM statement_lines s JOIN journal_lines l ON l.id=s.line_id WHERE l.account_id=?', a.id).v, open = linesOf(a.id, '', to).filter(l => !db.get('SELECT 1 FROM statement_lines WHERE line_id=?', l.id)), past = db.all('SELECT s.*, u.name who FROM statements s JOIN users u ON u.id=s.user_id WHERE account_id=? ORDER BY s.id DESC LIMIT 12', a.id);
    res.page(t('Compare with the bank'), html`<h1>${t('Compare with the bank')}: ${t(a.name)}</h1><form class="filter">${field(t('Statement until'), input('to', to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>
      <dl class="facts"><div><dt>${t('Already agreed')}</dt><dd>${cash(req, done)}</dd></div><div><dt>${t('Balance in the books')}</dt><dd>${cash(req, balanceAt(db, a.id, to))}</dd></div></dl>
      <form method="post" class="card"><input type="hidden" name="date" value="${to}"><h2>${t('Tick what is on the bank statement')}</h2>${table(['', t('Date'), t('Entry'), t('Name'), t('In'), t('Out')], open.map(l => html`<tr><td><input type="checkbox" name="l_${l.id}" value="1" aria-label="${t('On the statement')}"></td><td>${n(l.date)}</td><td>${about(l)}</td><td>${l.party}</td><td>${dr(req, l.amount)}</td><td>${cr(req, l.amount)}</td></tr>`), t('Everything is agreed'))}
      <div class="row">${field(t('Balance on the statement'), numInput('balance', '', { required: true }), req.s.currency)}<button class="btn">${t('Compare and save')}</button></div><p class="sub">${t('It is saved only when the ticked amounts lead exactly to this balance. Bank charges that are missing here are entered under Expenses.')}</p></form>
      ${past.length > 0 && html`<section class="card"><h2>${t('Agreed before')}</h2>${table([t('Until'), t('Balance on the statement'), t('User')], past.map(s => html`<tr><td>${n(s.date)}</td><td>${money(req, s.balance)}</td><td>${s.who}</td></tr>`))}</section>`}`);
  });
  app.post('/bank/:id', books, (req, res) => {
    db.tx(() => {
      const a = accountOf(db, Number(req.params.id)); if (!a?.money) throw new UserError(t('Record not found'), 404);
      const to = date(req.body.date, t('Date')), balance = toMills(num(req.body.balance, t('Balance on the statement'), { min: -1e9 }), req.s.dec), lines = linesOf(a.id, '', to).filter(l => req.body[`l_${l.id}`] === '1' && !db.get('SELECT 1 FROM statement_lines WHERE line_id=?', l.id));
      const got = db.get('SELECT COALESCE(SUM(l.amount),0) v FROM statement_lines s JOIN journal_lines l ON l.id=s.line_id WHERE l.account_id=?', a.id).v + lines.reduce((x, l) => x + l.amount, 0);
      if (got !== balance) throw new UserError(t('The ticked amounts lead to {0}, the statement says {1}. The difference is {2}.', fmt(got, req.s.dec), fmt(balance, req.s.dec), fmt(balance - got, req.s.dec)));
      const id = db.insert('statements', { account_id: a.id, date: to, balance, user_id: req.user.id, at: req.now }); for (const l of lines) db.insert('statement_lines', { line_id: l.id, statement_id: id });
    });
    res.redirect(`/bank/${req.params.id}`);
  });

  // ---- VAT ----
  app.get('/vat', books, (req, res) => {
    const m = Number(req.today.slice(5, 7)), r = range(req, `${req.today.slice(0, 5)}${String(m - (m - 1) % 3).padStart(2, '0')}-01`), dec = req.s.dec;
    const sales = db.all(`SELECT rate, SUM(net) net, SUM(vat) vat FROM (SELECT json_extract(snapshot,'$.vat_rate') rate, net, vat FROM invoices WHERE date BETWEEN ? AND ? UNION ALL SELECT json_extract(snapshot,'$.vat_rate'), -net, -vat FROM invoices WHERE void_date BETWEEN ? AND ? UNION ALL SELECT json_extract(snapshot,'$.vat_rate'), -net, -vat FROM credit_notes WHERE date BETWEEN ? AND ?) GROUP BY rate ORDER BY rate DESC`, r.from, r.to, r.from, r.to, r.from, r.to);
    const book = report(db, r.from, r.to), all = balances(db, r.from, r.to), out = -all.find(a => a.key === 'vat_out').v, inn = all.find(a => a.key === 'vat_in').v, list = sales.reduce((a, x) => a + x.vat, 0), rates = db.all('SELECT * FROM vat_rates ORDER BY starts DESC');
    res.page(t('VAT'), html`<h1>${t('VAT')}</h1>${dates(r)}<div class="cols"><section class="card"><h2>${t('Sales')}</h2>${table([t('Rate'), t('Before VAT'), t('VAT')], sales.map(x => html`<tr><td>${n(`${x.rate}%`)}</td><td>${money(req, x.net)}</td><td>${money(req, x.vat)}</td></tr>`), t('No sales in this period'))}</section>
      <section class="card"><h2>${t('Result of the period')}</h2><dl class="totals wide"><div><dt><a href="/accounts/${accountOf(db, 'vat_out').id}?from=${r.from}&amp;to=${r.to}">${t('VAT charged to customers')}</a></dt><dd>${money(req, out)}</dd></div><div><dt><a href="/accounts/${accountOf(db, 'vat_in').id}?from=${r.from}&amp;to=${r.to}">${t('VAT paid to suppliers')}</a></dt><dd>${money(req, -inn)}</dd></div><div class="grand"><dt>${out - inn < 0 ? t('VAT to get back') : t('VAT to pay')}</dt><dd>${cash(req, Math.abs(out - inn))}</dd></div></dl>
        ${out !== list && html`<p class="sub">${t('The books also hold {0} of VAT entered by hand, such as payments to the tax authority.', fmt(out - list, dec))}</p>`}</section></div>
      <p class="card">${t('This adds up what is recorded here. It is not a tax return: some purchases do not allow VAT to be claimed, and special cases have their own rules. Have your accountant check it before you file.')}</p>
      <section class="card"><h2>${t('VAT rate')}</h2><p>${t('Today')}: <b>${n(`${req.s.vat}%`)}</b></p>${rates.length > 0 && table([t('From'), t('Rate'), t('Note')], rates.map(x => html`<tr><td>${n(x.starts)}</td><td>${n(`${x.rate}%`)}</td><td>${x.note}</td></tr>`))}
        ${can(req.user, 'settings') && html`<form method="post" action="/vat/rate" class="row">${field(t('New rate'), numInput('rate', '', { required: true }), '%')}${field(t('From'), input('starts', '', { type: 'date', required: true }))}${field(t('Note'), input('note', '', { placeholder: t('Example: the law or decision') }))}<button class="btn ghost">${t('Save')}</button></form><p class="sub">${t('New jobs get the rate of the day they are entered. Jobs and invoices that exist keep theirs.')}</p>`}</section>`);
  });
  app.post('/vat/rate', need('settings'), (req, res) => {
    const starts = date(req.body.starts, t('From')), rate = num(req.body.rate, t('New rate'), { max: 100 });
    if (starts < req.today) throw new UserError(t('A rate cannot start in the past'));
    db.tx(() => setRate(db, starts, rate, str(req.body.note, t('Note'), { required: false }), req.user.id)); res.redirect('/vat');
  });

  // ---- machines and equipment ----
  const each = a => a.cost - a.rest - (a.money_id ? 0 : a.used), upTo = (a, k) => Math.round(each(a) * Math.min(k, a.months) / a.months);
  // The months that are over and not written off yet. A closed month is written on the first open day.
  const due = (a, today) => { const out = [], done = new Set(db.all("SELECT part FROM journals WHERE src='assets' AND src_id=? AND part LIKE 'm%'", a.id).map(j => j.part)), closed = closedUntil(db); for (let k = 0; k < a.months; k++) { const m = addMonth(a.starts, k), end = monthEnd(m); if (end > today || (a.gone && end > a.gone)) break; if (!done.has(`m${m}`)) out.push({ part: `m${m}`, date: end > closed ? end : nextDay(closed), v: upTo(a, k + 1) - upTo(a, k) }); } return out; };
  const writeOff = (req, a, today) => { for (const x of due(a, today)) postEntry(db, { src: 'assets', src_id: a.id, part: x.part, date: x.date, lines: [['wear', x.v], ['worn', -x.v]], user_id: req.user.id }); };
  app.get('/assets', books, (req, res) => {
    const list = db.all('SELECT * FROM assets ORDER BY gone IS NOT NULL, id'), open = list.filter(a => !a.gone).flatMap(a => due(a, req.today)), moneys = [['', t('It was there before this system')], ...moneyAccounts(db).map(a => [a.id, t(a.name)])];
    res.page(t('Machines and equipment'), html`<h1>${t('Machines and equipment')}</h1><p class="sub">${t('A machine loses value every month. The system spreads its price evenly over the months you enter; the number of months is your accountant’s decision.')}</p>
      ${open.length > 0 && html`<article class="todo"><div><b>${t('Months not written off yet: {0}', open.length)}</b></div><div class="do"><span class="sub">${cash(req, open.reduce((a, x) => a + x.v, 0))}</span>${post('/assets/write-off', t('Write them off now'), { cls: 'btn' })}</div></article>`}
      ${table([t('Name'), t('Bought on'), t('Price'), t('Used up'), t('Worth now'), t('Months'), ''], list.map(a => { const w = a.gone ? a.cost : wornOf(db, a); return html`<tr class="${a.gone ? 'void' : ''}"><td>${a.name}</td><td>${n(a.date)}</td><td>${money(req, a.cost)}</td><td>${!a.gone && money(req, w)}</td><td>${!a.gone && money(req, a.cost - w)}</td><td>${n(a.months)}</td><td>${a.gone ? html`${t('Sold or scrapped')} ${n(a.gone)}` : html`<details><summary>${t('Sold or scrapped')}</summary><form method="post" action="/assets/${a.id}/gone" class="row" data-confirm="${t('Take this out of the books?')}">${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Sold for'), numInput('price'), `${req.s.currency}, ${t('before VAT')}`)}${field(t('VAT on it'), numInput('vat'))}${field(t('Cash or bank account'), select('money', moneys.slice(1)))}<button class="btn small">${t('Save')}</button></form></details>`}</td></tr>`; }), t('Nothing entered yet'))}
      <form method="post" class="card" id="add"><h2>${t('Add a machine or equipment')}</h2><div class="grid">${field(t('Name'), input('name', '', { required: true }))}${field(t('Machine'), select('machine_id', [['', t('Not set')], ...db.all('SELECT id, name FROM machines ORDER BY name').map(m => [m.id, m.name])]))}${field(t('Bought on'), input('date', req.today, { type: 'date', required: true }))}${field(t('Price'), numInput('cost', '', { required: true }), `${req.s.currency}, ${t('before VAT')}`)}${field(t('VAT on it'), numInput('vat'), t('Empty means none'))}${field(t('Paid from'), select('money', moneys))}
        ${field(t('Already used up'), numInput('used'), t('Only when it was there before this system'))}${field(t('Worth at the end'), numInput('rest'), t('Empty means nothing'))}${field(t('Months to spread it over'), numInput('months', '', { required: true, placeholder: '60' }))}${field(t('First month'), input('starts', req.today.slice(0, 7), { type: 'month', required: true }))}</div><button class="btn">${t('Add')}</button></form>`);
  });
  app.post('/assets', books, (req, res) => {
    const b = req.body, amt = (k, l) => toMills(num(b[k], l, { empty: 0 }), req.s.dec), cost = toMills(num(b.cost, t('Price')), req.s.dec), day = date(b.date, t('Bought on')), months = num(b.months, t('Months to spread it over'), { min: 1, max: 600 }), acc = b.money ? moneyAccounts(db).find(a => a.id === Number(b.money)) : null, starts = String(b.starts ?? '');
    const row = { used: amt('used', t('Already used up')), rest: amt('rest', t('Worth at the end')), vat: amt('vat', t('VAT')) };
    if (cost <= 0) throw new UserError(t('The amount must be more than zero'));
    if (b.money && !acc) throw new UserError(t('Choose “{0}”', t('Paid from')));
    if (!Number.isInteger(months)) throw new UserError(t('“{0}” must be a whole number', t('Months to spread it over')));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(starts) || starts < day.slice(0, 7)) throw new UserError(t('The first month cannot be before it was bought'));
    if (day > req.today) throw new UserError(t('The date cannot be in the future'));
    if (acc && row.used) throw new UserError(t('Something bought now cannot be used up already'));
    if (!acc && row.vat) throw new UserError(t('VAT is only entered for what is bought now'));
    if (row.used + row.rest > cost) throw new UserError(t('What is used up and what is left cannot be more than the price'));
    const m = b.machine_id ? db.get('SELECT id FROM machines WHERE id=?', Number(b.machine_id))?.id ?? null : null;
    // What was there before is entered with the first open day, so that no closed month changes.
    db.insert('assets', { name: str(b.name, t('Name')), machine_id: m, date: day, cost, ...row, months, starts, money_id: acc?.id ?? null, user_id: req.user.id, at: req.now });
    res.redirect('/assets');
  });
  app.post('/assets/write-off', books, (req, res) => { db.tx(() => { for (const a of db.all('SELECT * FROM assets WHERE gone IS NULL')) writeOff(req, a, req.today); }); res.redirect('/assets'); });
  app.post('/assets/:id/gone', books, (req, res) => {
    db.tx(() => {
      const a = db.get('SELECT * FROM assets WHERE id=? AND gone IS NULL', req.params.id), b = req.body; if (!a) throw new UserError(t('Record not found'), 404);
      const day = date(b.date, t('Date')), price = toMills(num(b.price, t('Sold for'), { empty: 0 }), req.s.dec), vat = toMills(num(b.vat, t('VAT'), { empty: 0 }), req.s.dec), acc = moneyAccounts(db).find(x => x.id === Number(b.money));
      if (day > req.today || day < a.date) throw new UserError(t('The date is not possible'));
      if (vat > price) throw new UserError(t('The VAT is more than the amount before VAT. Please check it.'));
      if (price && !acc) throw new UserError(t('Choose “{0}”', t('Cash or bank account')));
      writeOff(req, a, day); db.update('assets', a.id, { gone: day, gone_for: price, gone_vat: vat, gone_money: acc?.id ?? null });
    });
    res.redirect('/assets');
  });

  // ---- reports ----
  app.get('/reports', reports, (req, res) => {
    const VIEWS = { profit: t('Profit and loss'), sheet: t('Balance sheet'), flow: t('Cash flow'), customers: t('Who owes us'), suppliers: t('Whom we owe') }, view = Object.hasOwn(VIEWS, req.query.view ?? '') ? req.query.view : 'profit', r = range(req, `${req.today.slice(0, 8)}01`);
    const line = (l, v, c = '', a) => html`<div class="${c}"><dt>${a && can(req.user, 'books') ? html`<a href="/accounts/${a}?from=${r.from}&amp;to=${r.to}">${l}</a>` : l}</dt><dd>${money(req, v)}</dd></div>`, group = (title, rows, sign, sumLabel) => html`<h3>${title}</h3><dl class="totals wide">${rows.map(a => line(t(a.name), sign * a.v, '', a.id))}<div class="grand"><dt>${sumLabel}</dt><dd>${cash(req, sign * rows.reduce((s, a) => s + a.v, 0))}</dd></div></dl>`;
    const body = { profit, sheet, flow, customers: () => ageing('customer'), suppliers: () => ageing('supplier') }[view];
    res.page(t('Reports'), html`<div class="head"><h1>${t('Reports')}</h1><div class="actions"><a class="btn ghost" href="/job-profit">${t('Profit by job')}</a><button class="btn ghost" data-print>${t('Print')}</button></div></div>
      <nav class="pills" aria-label="${t('Reports')}">${Object.entries(VIEWS).map(([k, l]) => html`<a href="?view=${k}&amp;from=${r.from}&amp;to=${r.to}" ${k === view && html`aria-current="true"`}>${l}</a>`)}</nav>
      ${['profit', 'flow'].includes(view) && html`${dates(r, html`<input type="hidden" name="view" value="${view}">`)}<nav class="pills small" aria-label="${t('Period')}">${periods(req).map(([l, a, b]) => html`<a href="?view=${view}&amp;from=${a}&amp;to=${b}" ${a === r.from && b === r.to && html`aria-current="true"`}>${l}</a>`)}</nav>`}
      ${view === 'sheet' && html`<form class="filter"><input type="hidden" name="view" value="sheet">${field(t('On'), input('to', r.to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>`}${body()}`);
    function profit() {
      const p = report(db, r.from, r.to), losses = accountOf(db, 'losses');
      return html`<section class="card"><h2>${t('Profit and loss')}</h2><dl class="totals wide">${p.income.map(a => line(a.key === 'sales' ? t('Sales before VAT') : t(a.name), -a.v, '', a.id))}${p.costs.map(a => line(t(a.name), -a.v, '', a.id))}<div class="grand"><dt>${t('Gross profit')}</dt><dd>${cash(req, p.gross)}</dd></div>${p.byCat.map(e => line(t(e.category), -e.amount, '', e.id))}<div class="grand ${p.profit < 0 ? 'late' : ''}"><dt>${p.profit < 0 ? t('Net loss') : t('Net profit')}</dt><dd>${cash(req, p.profit)}</dd></div></dl>
        <p class="sub">${t('Sales count when the invoice is issued. Materials count when they are issued from stock.')} ${t('“{0}” holds waste, stock counts and price differences of suppliers.', t(losses.name))}</p></section>`;
    }
    function sheet() {
      const all = balances(db, '', r.to), of = type => all.filter(a => a.type === type && a.v), start = yearStart(r.to, req.s.year_month), result = to => -balances(db, '', to).filter(a => ['income', 'cost', 'expense'].includes(a.type)).reduce((s, a) => s + a.v, 0), before = result(new Date(Date.parse(start) - 864e5).toISOString().slice(0, 10)), now = result(r.to) - before, sum = (l, s) => s * l.reduce((x, a) => x + a.v, 0), equity = sum(of('equity'), -1) + before + now;
      return html`<div class="cols"><section class="card"><h2>${t(KINDS.asset)}</h2>${group('', of('asset'), 1, t('Total'))}</section><section class="card"><h2>${t('Where it comes from')}</h2>${group(t(KINDS.liability), of('liability'), -1, t('Total'))}<h3>${t(KINDS.equity)}</h3><dl class="totals wide">${of('equity').map(a => line(t(a.name), -a.v, '', a.id))}${before !== 0 && line(t('Profit of earlier years'), before)}${line(t('Profit since {0}', start), now)}<div class="grand"><dt>${t('Total')}</dt><dd>${cash(req, equity)}</dd></div></dl><dl class="totals wide"><div class="grand"><dt>${t('What you owe and owner’s share')}</dt><dd>${cash(req, sum(of('liability'), -1) + equity)}</dd></div></dl></section></div>
        ${balanceAt(db, 'cash', r.to) + balanceAt(db, 'bank', r.to) < 0 && html`<p class="card warn">${t('Cash and bank are below zero. Usually the money the business started with is not entered yet. Write it under Accounts, with “{0}” on the other side.', t(accountOf(db, 'opening').name))}</p>`}`;
    }
    function flow() {
      const rows = db.all("SELECT j.src, j.src_id, SUM(l.amount) v, (SELECT p.kind FROM journal_lines x JOIN parties p ON p.id=x.party_id WHERE x.journal_id=j.id LIMIT 1) kind FROM journal_lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.id=l.account_id WHERE a.money=1 AND j.date BETWEEN ? AND ? GROUP BY j.id", r.from, r.to), of = f => rows.filter(f).reduce((s, x) => s + x.v, 0), first = moneyAccounts(db).concat(db.all('SELECT * FROM accounts WHERE money=1 AND active=0')).reduce((s, a) => s + balanceAt(db, a.id, new Date(Date.parse(r.from) - 864e5).toISOString().slice(0, 10)), 0), net = of(() => true);
      const parts = [[t('Customers'), x => x.kind === 'customer'], [t('Suppliers'), x => x.kind === 'supplier'], [t('Expenses'), x => x.src === 'expenses'], [t('Salaries and advances to staff'), x => ['wage_pays', 'advances'].includes(x.src)], [t('Machines and equipment'), x => x.src === 'assets'], [t('Entries written by hand'), x => x.src === 'manual_entries']], f = report(db, r.from, r.to);
      return html`<section class="card"><h2>${t('Cash flow')}</h2><dl class="totals wide">${line(t('Cash and bank at the start'), first)}${parts.map(([l, g]) => of(g) !== 0 && line(l, of(g)))}<div class="grand"><dt>${t('Cash and bank at the end')}</dt><dd>${cash(req, first + net)}</dd></div></dl><p class="sub">${t('In')}: ${money(req, f.cashIn)} · ${t('Out')}: ${money(req, f.cashOut)}</p></section>`;
    }
    function ageing(kind) {
      const ids = kind === 'customer' ? owingCustomers(db).map(id => db.get('SELECT * FROM parties WHERE id=?', id)) : db.all("SELECT * FROM parties WHERE kind='supplier'"), rows = [];
      for (const p of ids) {
        const x = [0, 0, 0, 0, 0], out = [];
        if (kind === 'customer') { const s = settle(db, p.id); for (const v of s.invoices) if (v.open > 0) out.push([v.due, v.open]); if (s.start.rest > 0) out.push([s.start.date, s.start.rest]); for (const y of s.refunds) out.push([y.date, y.rest]); }
        else { const all = ledger(db, p); let paid = -all.reduce((a, y) => a + Math.min(y.amount, 0), 0); for (const y of all) if (y.amount > 0) { const k = Math.min(paid, y.amount); paid -= k; if (y.amount > k) out.push([y.date, y.amount - k]); } }
        for (const [d, v] of out) x[bucket(d, req.today)] += v; const sum = x.reduce((a, v) => a + v, 0); if (sum > 0) rows.push({ p, x, sum });
      }
      const first = kind === 'customer' ? BUCKETS.map(l => t(l)) : [t('Today'), t('1 to 30 days'), t('31 to 60 days'), t('61 to 90 days'), t('More than 90 days')], sum = i => rows.reduce((a, y) => a + (i < 0 ? y.sum : y.x[i]), 0);
      return html`${table([kind === 'customer' ? t('Customer') : t('Supplier'), ...first, t('Total')], [...rows.sort((a, b) => b.sum - a.sum).map(({ p, x, sum }) => html`<tr><td>${can(req.user, 'billing') ? html`<a href="/${p.kind}s/${p.id}#tab-money">${p.name}</a>` : p.name}</td>${x.map((v, i) => html`<td class="${i > 2 && v ? 'late' : ''}">${v > 0 && money(req, v)}</td>`)}<td><b>${money(req, sum)}</b></td></tr>`), ...rows.length ? [html`<tr class="sum"><th>${t('Total')}</th>${[0, 1, 2, 3, 4].map(i => html`<td>${money(req, sum(i))}</td>`)}<td>${money(req, sum(-1))}</td></tr>`] : []], t('Nobody'))}
        <p class="sub">${kind === 'customer' ? t('Counted from the day each invoice had to be paid. Advances are not taken off.') : t('Counted from the date of the purchase. Payments cover the oldest first.')}</p>`;
    }
  });
  const periods = req => { const m = req.today.slice(0, 7), last = addMonth(m, -1), y = yearStart(req.today, req.s.year_month); return [[t('This month'), `${m}-01`, req.today], [t('Last month'), `${last}-01`, monthEnd(last)], [t('This year'), y, req.today]]; };
}
export function setRate(db, starts, rate, note, user) { const old = db.get('SELECT id FROM vat_rates WHERE starts=?', starts); if (old) db.update('vat_rates', old.id, { rate, note }); else db.insert('vat_rates', { starts, rate, note, user_id: user }); }
export const rateOn = (db, day) => db.get('SELECT rate FROM vat_rates WHERE starts<=? ORDER BY starts DESC LIMIT 1', day)?.rate;
