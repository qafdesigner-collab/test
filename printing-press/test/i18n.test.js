import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { hasArabic, setLangSource, t } from '../public/i18n.js';
import { TYPES, MARGIN } from '../public/calc.js';
import { STATUS, ROLES, METHODS, EXPENSES, MOVES, PRODUCTS, DIE_KINDS } from '../src/util.js';
import { DAYS } from '../src/plan.js';
import { EMIRATES, REASONS } from '../src/einvoice.js';

test('every visible string has an Arabic translation', () => {
  const root = new URL('..', import.meta.url), keys = [];
  for (const f of ['public/calc.js', 'public/app.js', ...readdirSync(new URL('src', root)).map(f => `src/${f}`)])
    for (const m of readFileSync(new URL(f, root), 'utf8').matchAll(/(?<![\w.])t\('((?:[^'\\]|\\.)*)'/g)) keys.push(m[1].replace(/\\'/g, "'"));
  for (const m of [STATUS, ROLES, MOVES, EMIRATES, REASONS]) keys.push(...Object.values(m));
  keys.push(...METHODS, ...EXPENSES, ...PRODUCTS, ...DIE_KINDS, ...DAYS, 'Customers', 'Suppliers', 'Owes you', 'You owe', 'Logo', 'Mockup', 'Die line file');
  for (const f of [MARGIN, ...Object.values(TYPES).flatMap(x => [x, ...x.fields])]) keys.push(f.label, ...f.unit && f.unit !== '%' ? [f.unit] : []);
  assert.deepEqual([...new Set(keys)].filter(k => !hasArabic(k)), []);
});
test('arguments are filled in either language', () => {
  setLangSource(() => 'ar');
  assert.match(t('Enter “{0}”', 'X'), /[\u0600-\u06ff].*X/);
  setLangSource(() => 'en');
  assert.equal(t('Enter “{0}”', 'X'), 'Enter “X”');
});
