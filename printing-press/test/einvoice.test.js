import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXml, missing } from '../src/einvoice.js';
import { orderTotals } from '../src/util.js';

const party = { name: 'A & <B>', address: 'S', city: 'Dubai', emirate: 'DXB', tax_no: '100000000000003', phone: '' };
const items = [{ description: 'x', qty: 3, price: 100000, hs: '' }, { description: 'y', qty: 700000, price: 50010, hs: '490110' }];
const d = { company: { ...party, licence: '1', authority: 'DET', iban: '' }, customer: party, items, vat_rate: 5, t: orderTotals(items, 10000, 5, 2), prepaid: 20000, due: '2027-01-31' };
const v = { no: 7, uuid: 'u', date: '2027-01-01', void_uuid: 'w', void_date: '2027-01-02', void_code: 'DL8.61.1.A', void_reason: 'r' };
const get = (x, tag) => [...x.matchAll(new RegExp(`<cbc:${tag}[^>]*>([^<]*)`, 'g'))].map(m => m[1]);

test('invoice amounts and identifiers', () => {
  const x = buildXml(v, d);
  assert.equal(get(x, 'EndpointID')[0], '1000000000');
  assert.deepEqual(get(x, 'TaxExclusiveAmount'), ['140.01']);
  assert.deepEqual(get(x, 'TaxInclusiveAmount'), ['147.01']);
  assert.deepEqual(get(x, 'PayableAmount'), ['127.01']);
  assert.ok(x.includes('A &#38; &#60;B&#62;'));
  assert.equal(get(x, 'BaseQuantity')[0], '1');
});
test('credit note refers to its invoice and ignores the prepayment', () => {
  const x = buildXml(v, d, { credit: true });
  assert.deepEqual(get(x, 'ID').slice(0, 2), ['CN-7', '7']);
  assert.deepEqual(get(x, 'PayableAmount'), ['147.01']);
});
test('incomplete details are reported instead of producing a bad file', () => {
  const s = { currency: 'AED', dec: 2 };
  assert.equal(missing(d, s).length, 0);
  assert.equal(missing({ ...d, customer: { ...party, tax_no: '123', city: '' } }, s).length, 2);
  assert.equal(missing({ ...d, vat_rate: 0 }, s).length, 1);
});
