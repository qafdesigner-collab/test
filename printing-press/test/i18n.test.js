import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { hasArabic, setLangSource, t } from '../public/i18n.js';
import { TYPES, MARGIN } from '../public/calc.js';
import { STATUS, ROLES, METHODS, EXPENSES, MOVES, PRODUCTS, DIE_KINDS, CAPS } from '../src/util.js';
import { DAYS } from '../src/plan.js';
import { SEEDED, TEMPLATE_WORDS, FLOW_WORDS } from '../src/migrations.js';
import { TILES } from '../src/home.js';
import { NAV_LABELS } from '../src/layout.js';
import { PART_KINDS, LEVELS, OPTIONAL, GRAIN_RULES } from '../src/templates.js';
import { REASONS as CHECKS } from '../src/quotes.js';
import { KINDS as ASK_KINDS, LIMITS, ASKS, OUTCOME } from '../src/approvals.js';
import { STATES, HOW } from '../src/quotations.js';
import { LEAD_STAGES, ACTIVITIES, SOURCES } from '../src/crm.js';
import { COPY_NOTES } from '../src/orders.js';
import { EVENTS } from '../src/designs.js';
import { TOOLS, REUSE, CONDITION, MASTERS, MACHINE_KINDS, MACHINE_STATUS, CUSTOMER_TYPES, MATERIAL_KINDS, FORMS, GRAINS, BASES, UNITS } from '../src/masters.js';
import { ART, ART_HOW, CHECKS as ART_CHECKS } from '../src/artwork.js';
import { STEP } from '../src/floor.js';
import { DEFECTS, EVENT } from '../src/work.js';
import { KINDS as STEP_KINDS, USES } from '../src/workflows.js';
import { STOPS } from '../src/repairs.js';
import { PO } from '../src/purchasing.js';
import { OUT, PER } from '../src/outwork.js';
import { TRIP, CLAIMS, ANSWERS } from '../src/delivery.js';
import { SHAPE } from '../src/offcuts.js';
import { EMIRATES, REASONS } from '../src/einvoice.js';

test('every visible string has an Arabic translation', () => {
  const root = new URL('..', import.meta.url), keys = [];
  for (const f of ['public/calc.js', 'public/app.js', ...readdirSync(new URL('src', root)).map(f => `src/${f}`)])
    for (const m of readFileSync(new URL(f, root), 'utf8').matchAll(/(?<![\w.])t\('((?:[^'\\]|\\.)*)'/g)) keys.push(m[1].replace(/\\'/g, "'"));
  for (const m of [STATUS, ROLES, MOVES, EMIRATES, REASONS, CAPS, MACHINE_STATUS, CUSTOMER_TYPES, FORMS, GRAINS, UNITS, PART_KINDS, LEVELS, OPTIONAL, GRAIN_RULES, CHECKS, EVENTS, TOOLS, REUSE, CONDITION, ASK_KINDS, LIMITS, ASKS, OUTCOME, STATES, HOW, LEAD_STAGES, ACTIVITIES, COPY_NOTES, ART, ART_HOW, ART_CHECKS, STEP, EVENT, STEP_KINDS, USES, STOPS, PO, OUT, PER, TRIP, CLAIMS, ANSWERS, SHAPE]) keys.push(...Object.values(m));
  keys.push(...METHODS, ...EXPENSES, ...PRODUCTS, ...DIE_KINDS, ...DAYS, 'Customers', 'Suppliers', 'Owes you', 'You owe', 'Logo', 'Mockup', 'Die line file', 'Photo, scan or PDF', 'Photo', 'Printed', ...SOURCES, ...SEEDED, ...TEMPLATE_WORDS, ...FLOW_WORDS, ...DEFECTS, 'sheets', 'm', 'Artwork for printing', 'Working file or file from the customer', 'Reserved', 'Released', 'Main store', ...NAV_LABELS, ...TILES.map(x => x[1]), ...MACHINE_KINDS, ...MATERIAL_KINDS, ...Object.values(BASES).map(b => b[0]));
  for (const m of Object.values(MASTERS)) keys.push(m.title, ...m.add ? [m.add] : [], ...m.fields.flatMap(x => [x.label, x.unit, x.hint, x.placeholder]).filter(Boolean));
  for (const f of [MARGIN, ...Object.values(TYPES).flatMap(x => [x, ...x.fields])]) keys.push(f.label, ...f.unit && f.unit !== '%' ? [f.unit] : []);
  const left = [...new Set(keys)].filter(k => !hasArabic(k));
  assert.deepEqual(left, [], left.join('\n'));
});
test('arguments are filled in either language', () => {
  setLangSource(() => 'ar');
  assert.match(t('Enter “{0}”', 'X'), /[\u0600-\u06ff].*X/);
  setLangSource(() => 'en');
  assert.equal(t('Enter “{0}”', 'X'), 'Enter “X”');
});
