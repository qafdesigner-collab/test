// UAE e-invoice files: Peppol PINT AE 1.0 (UBL 2.1), standard-rated domestic invoices and their credit notes.
// Sending is done by an Accredited Service Provider; this module only builds the document.
import { t } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, esc, toMills, can, jobScope } from './util.js';
import { need } from './auth.js';
import { options, field, input, numInput, select, table, post, n, cash } from './layout.js';
import { TYPES } from '../public/calc.js';

export const EMIRATES = { AUH: 'Abu Dhabi', DXB: 'Dubai', SHJ: 'Sharjah', AJM: 'Ajman', UAQ: 'Umm Al Quwain', RAK: 'Ras Al Khaimah', FUJ: 'Fujairah' };
// Credit note reasons: clauses of Article 61(1) of the VAT law, as coded by PINT AE.
export const REASONS = {
  'DL8.61.1.A': 'Supply cancelled', 'DL8.61.1.B': 'Tax treatment of the supply changed', 'DL8.61.1.C': 'Agreed price changed',
  'DL8.61.1.D': 'Goods or services returned', 'DL8.61.1.E': 'VAT charged in error',
};
const AED = ['درهم', 'د.إ', 'AED'];
const isTrn = t => /^1\d{12}03$/.test(t ?? '');
const isHs = c => /^\d{6,12}$/.test(c);

export const companySnapshot = s => ({
  name: s.name, phone: s.phone, address: s.address, tax_no: s.tax_no, city: s.e_city, emirate: s.e_emirate,
  licence: s.e_licence, authority: s.e_authority, iban: s.e_iban,
});
// Blanks in an issued invoice may be completed later; values already on it never change.
const fill = (old, now) => Object.fromEntries(Object.keys({ ...now, ...old }).map(k => [k, old[k] || now[k] || '']));
export function invoiceData(db, s, v) {
  const d = JSON.parse(v.snapshot);
  const { name, phone, address, tax_no, city, emirate } = db.get('SELECT * FROM parties WHERE id=?', v.customer_id);
  return { ...d, company: fill(d.company, companySnapshot(s)), customer: fill(d.customer, { name, phone, address, tax_no, city, emirate }) };
}

export function missing(d, s) {
  const out = [], c = d.company, b = d.customer;
  if (!AED.includes(s.currency) || s.dec !== 2) out.push(t('The system currency must be AED with two decimals'));
  if (d.vat_rate !== 5) out.push(t('The file is available for 5% VAT invoices only'));
  if (!isTrn(c.tax_no)) out.push(t('The press TRN is not valid (15 digits, starting with 1 and ending with 03)'));
  for (const [k, l] of [['address', t('Press address')], ['city', t('Press city')], ['emirate', t('Press emirate')], ['licence', t('Trade licence number')], ['authority', t('Licence issuing authority')]]) if (!c[k]) out.push(l);
  if (!isTrn(b.tax_no)) out.push(t('The customer TRN is missing or not valid'));
  for (const [k, l] of [['address', t('Customer address')], ['city', t('Customer city')], ['emirate', t('Customer emirate')]]) if (!b[k]) out.push(l);
  return out;
}

// XML 1.0 forbids most control characters even when escaped.
const clean = v => esc(String(v).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ''));
const el = (name, value, attrs = {}) => {
  if (value === '' || value == null) return '';
  const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${clean(v)}"`).join('');
  return `<${name}${a}>${Array.isArray(value) ? value.join('') : clean(value)}</${name}>`;
};
const cbc = (name, value, attrs) => el(`cbc:${name}`, value, attrs);
const cac = (name, ...kids) => el(`cac:${name}`, kids);
const dec = mills => (mills / 1000).toFixed(2);
const amt = (name, mills) => cbc(name, dec(mills), { currencyID: 'AED' });

const vatScheme = cac('TaxScheme', cbc('ID', 'VAT'));
const category = (tag, rate) => cac(tag, cbc('ID', 'S'), cbc('Percent', rate.toFixed(2)), vatScheme);

const party = (p, legalAttrs, legalId) => cac('Party',
  cbc('EndpointID', p.tax_no.slice(0, 10), { schemeID: '0235' }), // the participant ID is the TIN: first 10 digits of the TRN
  cac('PartyName', cbc('Name', p.name)),
  cac('PostalAddress', cbc('StreetName', p.address), cbc('CityName', p.city), cbc('CountrySubentity', p.emirate), cac('Country', cbc('IdentificationCode', 'AE'))),
  cac('PartyTaxScheme', cbc('CompanyID', p.tax_no), vatScheme),
  cac('PartyLegalEntity', cbc('RegistrationName', p.name), cbc('CompanyID', legalId, legalAttrs)),
  ...p.phone ? [cac('Contact', cbc('Telephone', p.phone))] : []);

function line(item, i, rate, tag, qtyTag) {
  const vat = toMills(item.price / 1000 * rate / 100, 2);
  // A rounded unit price must still multiply back to the line amount; if it cannot, quote the price for the whole quantity.
  const unit = Number((item.price / 1000 / item.qty).toFixed(6));
  const exact = Math.abs(unit * item.qty - item.price / 1000) < 0.005;
  const price = exact ? unit.toFixed(6).replace(/0{1,4}$/, '') : dec(item.price), base = exact ? 1 : item.qty;
  return cac(tag, cbc('ID', i + 1), cbc(qtyTag, item.qty, { unitCode: 'C62' }), amt('LineExtensionAmount', item.price),
    cac('Item', cbc('Description', item.description), cbc('Name', item.description.slice(0, 100)),
      item.hs ? cac('CommodityClassification', cbc('CommodityCode', 'G'), cbc('ItemClassificationCode', item.hs, { listID: 'HS' })) : cac('CommodityClassification', cbc('CommodityCode', 'S')),
      category('ClassifiedTaxCategory', rate)),
    cac('Price', cbc('PriceAmount', price, { currencyID: 'AED' }), cbc('BaseQuantity', base, { unitCode: 'C62' }),
      cac('AllowanceCharge', cbc('ChargeIndicator', 'false'), cbc('Amount', '0.00', { currencyID: 'AED' }), cbc('BaseAmount', price, { currencyID: 'AED' }))),
    cac('ItemPriceExtension', amt('Amount', item.price + vat), cac('TaxTotal', amt('TaxAmount', vat))));
}

export function buildXml(v, d, { credit = false } = {}) {
  const { t: sum, vat_rate: rate } = d, root = credit ? 'CreditNote' : 'Invoice';
  const prepaid = credit ? 0 : d.prepaid ?? 0;
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + el(root, [
    cbc('CustomizationID', 'urn:peppol:pint:billing-1@ae-1'), cbc('ProfileID', 'urn:peppol:bis:billing'), cbc('ProfileExecutionID', '00000000'),
    cbc('ID', credit ? v.cn ?? `CN-${v.no}` : v.no), cbc('UUID', credit ? v.void_uuid : v.uuid), cbc('IssueDate', credit ? v.void_date : v.date),
    credit ? '' : cbc('DueDate', d.due), cbc(`${root}TypeCode`, credit ? '381' : '380'),
    credit ? cbc('Note', v.void_reason) : '', cbc('DocumentCurrencyCode', 'AED'),
    credit ? cac('DiscrepancyResponse', cbc('ResponseCode', v.void_code)) + cac('BillingReference', cac('InvoiceDocumentReference', cbc('ID', v.no), cbc('IssueDate', v.date))) : '',
    cac('AccountingSupplierParty', party(d.company, { schemeAgencyID: 'TL', schemeAgencyName: d.company.authority }, d.company.licence)),
    cac('AccountingCustomerParty', party(d.customer)),
    credit ? '' : d.company.iban ? cac('PaymentMeans', cbc('PaymentMeansCode', '30'), cac('PayeeFinancialAccount', cbc('ID', d.company.iban))) : cac('PaymentMeans', cbc('PaymentMeansCode', '1')),
    sum.discount ? cac('AllowanceCharge', cbc('ChargeIndicator', 'false'), cbc('AllowanceChargeReasonCode', '95'), cbc('AllowanceChargeReason', 'Discount'), amt('Amount', sum.discount), category('TaxCategory', rate)) : '',
    cac('TaxTotal', amt('TaxAmount', sum.vat), cac('TaxSubtotal', amt('TaxableAmount', sum.net), amt('TaxAmount', sum.vat), category('TaxCategory', rate))),
    cac('LegalMonetaryTotal', amt('LineExtensionAmount', sum.sub), amt('TaxExclusiveAmount', sum.net), amt('TaxInclusiveAmount', sum.total),
      sum.discount ? amt('AllowanceTotalAmount', sum.discount) : '', prepaid ? amt('PrepaidAmount', prepaid) : '', amt('PayableAmount', sum.total - prepaid)),
    ...d.items.map((x, i) => line(x, i, rate, `${root}Line`, credit ? 'CreditedQuantity' : 'InvoicedQuantity')),
  ], {
    xmlns: `urn:oasis:names:specification:ubl:schema:xsd:${root}-2`,
    'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
    'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  });
}

export function einvoiceRoutes(app, db) {
  const office = need('billing'), admin = need('settings');
  const find = req => db.get(`SELECT i.* FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=? ${jobScope(req.user)}`, req.params.id) ?? (() => { throw new UserError(t('Invoice not found'), 404); })();

  // A part credit note is written like the one of a cancelled invoice, with its own number and lines.
  const NOTES = 'SELECT c.*, i.no inv_no, i.date inv_date FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id JOIN orders o ON o.id=i.order_id WHERE 1';
  const asNote = c => ({ no: c.inv_no, date: c.inv_date, cn: `CN-${c.inv_no}-${c.no}`, void_uuid: c.uuid, void_date: c.date, void_reason: c.reason, void_code: c.code }), dataOf = (req, c) => invoiceData(db, req.s, c);
  const findNote = req => db.get(`${NOTES} AND c.id=? ${jobScope(req.user)}`, req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  app.get('/credit-notes/:id/xml', office, (req, res) => {
    const c = findNote(req), v = asNote(c), d = dataOf(req, c), gaps = missing(d, req.s);
    if (gaps.length) throw new UserError(t('Missing details: {0}', gaps.join(t(', '))));
    res.attachment(`credit-note-${v.cn}.xml`).type('application/xml').send(buildXml(v, d, { credit: true }));
  });
  app.post('/credit-notes/:id/sent', office, (req, res) => {
    const c = findNote(req);
    if (missing(dataOf(req, c), req.s).length) throw new UserError(t('The file for this invoice is not complete'));
    db.update('credit_notes', c.id, { sent: req.today }); res.redirect('/einvoices');
  });
  app.get('/einvoices', office, (req, res) => {
    const rows = db.all(`SELECT i.* FROM invoices i JOIN orders o ON o.id=i.order_id WHERE 1 ${jobScope(req.user)} ORDER BY i.id DESC LIMIT 200`), notes = db.all(`${NOTES} ${jobScope(req.user)} ORDER BY c.id DESC LIMIT 200`);
    const cell = (v, credit) => {
      const col = credit ? 'void_sent' : 'sent', q = credit ? '?credit=1' : '';
      return html`<a href="/invoices/${v.id}/xml${q}">${t('Download XML')}</a><br>${v[col] ? html`<span class="sub">${t('Sent on')} ${n(v[col])}</span>` : post(`/invoices/${v.id}/sent${q}`, t('Mark as sent'), { confirm: t('Have you actually sent it to your service provider?') })}`;
    };
    res.page(t('E-invoicing'), html`<h1>${t('E-invoicing')}</h1>
      <p>${t('Files in the UAE PINT AE format. This system only prepares the file. Sending goes through an Accredited Service Provider (ASP) that you sign up with.')}</p>
      ${table([t('Invoice'), t('Customer'), t('Total'), t('Invoice file'), t('Credit note')], rows.map(v => {
        const d = invoiceData(db, req.s, v), gaps = missing(d, req.s);
        return html`<tr><td><a href="/invoices/${v.id}">${n(v.no)}</a><br><span class="sub">${n(v.date)}</span></td><td>${d.customer.name}</td><td>${cash(req, v.total)}</td>
          ${gaps.length ? html`<td colspan="2"><b class="late">${t('Missing details')}</b><ul>${gaps.map(g => html`<li>${g}</li>`)}</ul><a href="/customers/${v.customer_id}">${t('Customer details')}</a></td>`
            : html`<td>${cell(v)}</td><td>${v.void_date && cell(v, true)}</td>`}</tr>`;
      }), t('No invoices issued yet'))}
      ${notes.length > 0 && html`<h2>${t('Credit notes')}</h2>${table([t('No.'), t('Customer'), t('Total'), t('Credit note')], notes.map(c => { const v = asNote(c), gaps = missing(dataOf(req, c), req.s); return html`<tr><td><a href="/credit-notes/${c.id}">${n(v.cn)}</a><br><span class="sub">${n(c.date)}</span></td><td>${dataOf(req, c).customer.name}</td><td>${cash(req, c.total)}</td><td>${gaps.length ? html`<b class="late">${t('Missing details')}</b> ${gaps.join(t(', '))}` : html`<a href="/credit-notes/${c.id}/xml">${t('Download XML')}</a><br>${c.sent ? html`<span class="sub">${t('Sent on')} ${n(c.sent)}</span>` : post(`/credit-notes/${c.id}/sent`, t('Mark as sent'), { confirm: t('Have you actually sent it to your service provider?') })}`}</td></tr>`; }))}`}
      ${can(req.user, 'settings') && html`<form method="post" action="/einvoices/settings" class="card"><h2>${t('Press details for e-invoicing')}</h2><div class="grid">
        ${field(t('Trade licence number'), input('e_licence', req.s.e_licence, { dir: 'ltr' }))}${field(t('Licence issuing authority'), input('e_authority', req.s.e_authority, { placeholder: t('Example: Dubai Economy and Tourism') }))}
        ${field(t('City'), input('e_city', req.s.e_city))}${field(t('Emirate'), select('e_emirate', [['', t('Choose an emirate')], ...options(EMIRATES)], req.s.e_emirate))}
        ${field(t('IBAN'), input('e_iban', req.s.e_iban, { dir: 'ltr' }), t('Optional'))}${field(t('Payment terms'), numInput('e_terms', req.s.e_terms ?? 0), t('days'))}</div>
        <h3>${t('HS code for goods')}</h3><p class="sub">${t('Items are classed as goods when you enter a code, and as services when you leave it empty. Ask your accountant which is right. This applies to new invoices.')}</p>
        <div class="grid">${Object.entries(TYPES).map(([k, x]) => field(t(x.label), input(`e_hs_${k}`, req.s[`e_hs_${k}`], { dir: 'ltr', inputmode: 'numeric' })))}</div><button class="btn">${t('Save')}</button></form>`}`);
  });
  app.post('/einvoices/settings', admin, (req, res) => {
    const b = req.body, opt = (k, l) => str(b[k], l, { required: false });
    const iban = opt('e_iban', 'IBAN').replace(/\s/g, '').toUpperCase();
    if (iban && !/^AE\d{21}$/.test(iban)) throw new UserError(t('The IBAN must start with AE followed by 21 digits'));
    const terms = num(b.e_terms, t('Payment terms'), { max: 365, empty: 0 });
    if (!Number.isInteger(terms)) throw new UserError(t('Payment terms must be a whole number of days'));
    const row = { e_licence: opt('e_licence', t('Licence number')), e_authority: opt('e_authority', t('Issuing authority')), e_city: opt('e_city', t('City')), e_emirate: oneOf(b.e_emirate, ['', ...Object.keys(EMIRATES)], t('Emirate')), e_iban: iban, e_terms: terms };
    for (const k of Object.keys(TYPES)) {
      const hs = row[`e_hs_${k}`] = opt(`e_hs_${k}`, t('HS code')).replace(/\./g, '');
      if (hs && !isHs(hs)) throw new UserError(t('The HS code must be 6 to 12 digits'));
    }
    db.tx(() => { for (const [k, v] of Object.entries(row)) db.set(k, v); });
    res.redirect('/einvoices');
  });
  app.get('/invoices/:id/xml', office, (req, res) => {
    const v = find(req), credit = req.query.credit === '1', d = invoiceData(db, req.s, v), gaps = missing(d, req.s);
    if (credit && !v.void_date) throw new UserError(t('This invoice has no credit note'), 404);
    if (gaps.length) throw new UserError(t('Missing details: {0}', gaps.join(t(', '))));
    res.attachment(credit ? `credit-note-CN-${v.no}.xml` : `invoice-${v.no}.xml`).type('application/xml').send(buildXml(v, d, { credit }));
  });
  app.post('/invoices/:id/sent', office, (req, res) => {
    const v = find(req), credit = req.query.credit === '1';
    if (missing(invoiceData(db, req.s, v), req.s).length || (credit && !v.void_date)) throw new UserError(t('The file for this invoice is not complete'));
    db.update('invoices', v.id, { [credit ? 'void_sent' : 'sent']: req.today });
    res.redirect('/einvoices');
  });
}
