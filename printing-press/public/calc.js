// Costing rules. Used by the browser (live preview) and the server (authoritative).

import { t } from './i18n.js';

export class CalcError extends Error {}

export function parseNum(v) {
  const s = String(v ?? '').trim()
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/٫/g, '.')
    .replace(/[,٬](?=\d{3}(\D|$))/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

// rate: true  => default comes from the "default cost rates" settings page
// int: true   => whole number; min => smallest allowed value (default 0)
const sheetFields = [
  { k: 'w', label: 'Flat piece width', unit: 'cm', min: 0.1 },
  { k: 'h', label: 'Flat piece height', unit: 'cm', min: 0.1 },
  { k: 'sheetW', label: 'Press sheet width', unit: 'cm', min: 1, rate: true },
  { k: 'sheetH', label: 'Press sheet height', unit: 'cm', min: 1, rate: true },
  { k: 'bleed', label: 'Bleed per side', unit: 'cm', def: 0.3 },
  { k: 'gripper', label: 'Gripper margin', unit: 'cm', def: 1 },
  { k: 'front', label: 'Front colours', def: 4, int: true },
  { k: 'back', label: 'Back colours', def: 0, int: true },
  { k: 'sheetPrice', label: 'Price per sheet', money: true, rate: true, material: true },
  { k: 'platePrice', label: 'Price per plate', money: true, rate: true },
  { k: 'per1000', label: 'Printing per 1,000 sheets per colour', money: true, rate: true },
  { k: 'waste', label: 'Waste', unit: '%', def: 5 },
  { k: 'lamSides', label: 'Laminated sides', def: 0, int: true, max: 2 },
  { k: 'lamPrice', label: 'Lamination per m²', money: true, rate: true },
];
const finishing = [
  { k: 'finishUnit', label: 'Finishing per copy', money: true, def: 0 },
  { k: 'finishFixed', label: 'Finishing, fixed amount', money: true, def: 0 },
];

export const TYPES = {
  offset: {
    label: 'Offset', fields: [
      { k: 'qty', label: 'Copies', int: true, min: 1 },
      { k: 'leaves', label: 'Leaves per copy', int: true, min: 1, def: 1 },
      ...sheetFields, ...finishing],
  },
  flex: {
    label: 'Flex and banner', fields: [
      { k: 'qty', label: 'Quantity', int: true, min: 1, def: 1 },
      { k: 'w', label: 'Width', unit: 'm', min: 0.01 },
      { k: 'h', label: 'Height', unit: 'm', min: 0.01 },
      { k: 'matPrice', label: 'Material per m²', money: true, rate: true, material: true },
      { k: 'inkPrice', label: 'Ink and printing per m²', money: true, rate: true },
      { k: 'waste', label: 'Waste', unit: '%', def: 5 },
      ...finishing],
  },
  digital: {
    label: 'Digital', fields: [
      { k: 'qty', label: 'Copies', int: true, min: 1 },
      { k: 'pages', label: 'Pages per copy', int: true, min: 1, def: 1 },
      { k: 'ups', label: 'Pages per side', int: true, min: 1, def: 1 },
      { k: 'sides', label: 'Printed sides (1 or 2)', int: true, min: 1, max: 2, def: 1 },
      { k: 'sheetPrice', label: 'Price per paper sheet', money: true, rate: true, material: true },
      { k: 'click', label: 'Printing cost per side', money: true, rate: true },
      { k: 'waste', label: 'Waste', unit: '%', def: 2 },
      ...finishing],
  },
  packaging: {
    label: 'Boxes and packaging', fields: [
      { k: 'qty', label: 'Number of boxes', int: true, min: 1 },
      ...sheetFields,
      { k: 'die', label: 'Cutting die', money: true, def: 0 },
      { k: 'dieCut', label: 'Die-cutting per 1,000 sheets', money: true, rate: true },
      { k: 'glue', label: 'Gluing per 1,000 boxes', money: true, rate: true },
      ...finishing],
  },
  other: {
    label: 'Other service', fields: [
      { k: 'qty', label: 'Quantity', int: true, min: 1, def: 1 },
      { k: 'unitCost', label: 'Unit cost', money: true, def: 0 }],
  },
};

export const MARGIN = { k: 'margin', label: 'Markup on cost', unit: '%', rate: true };

export function readSpec(type, raw) {
  const spec = {};
  for (const f of [...TYPES[type].fields, MARGIN]) {
    // A typed selling price replaces the markup, so the markup may then be left empty.
    const n = f === MARGIN && !String(raw.margin ?? '').trim() && String(raw.price ?? '').trim() ? 0 : parseNum(raw[f.k]);
    if (Number.isNaN(n)) throw new CalcError(t('Enter a valid number in “{0}”', t(f.label)));
    if (n < (f.min ?? 0)) throw new CalcError(t('“{0}” is below the minimum', t(f.label)));
    if (n > (f.max ?? 1e9)) throw new CalcError(t('“{0}” is above the maximum', t(f.label)));
    if (f.int && !Number.isInteger(n)) throw new CalcError(t('“{0}” must be a whole number', t(f.label)));
    spec[f.k] = n;
  }
  return spec;
}

// 1e-9 guards against 20 / 0.1 style floating point results just under/over a whole number.
const floor = n => Math.floor(n + 1e-9);
const ceil = n => Math.ceil(n - 1e-9);

export function piecesPerSheet(s) {
  const w = s.w + 2 * s.bleed, h = s.h + 2 * s.bleed;
  const fit = (W, H) => Math.max(0, floor(W / w)) * Math.max(0, floor(H / h));
  // The gripper margin is taken along the long edge of the sheet, where the press grips.
  const long = Math.max(s.sheetW, s.sheetH), short = Math.min(s.sheetW, s.sheetH) - s.gripper;
  return Math.max(fit(long, short), fit(short, long));
}

function sheetJob(s, pieces) {
  const ups = piecesPerSheet(s);
  if (!ups) throw new CalcError(t('The piece is larger than the press sheet'));
  const net = ceil(pieces / ups);
  const total = net + ceil(net * s.waste / 100);
  const colours = s.front + s.back;
  return {
    total,
    info: [[t('Pieces per sheet'), ups], [t('Sheets including waste'), total]],
    lines: [
      [t('Paper'), total * s.sheetPrice],
      [t('Plates'), colours * s.platePrice],
      [t('Printing'), colours * Math.ceil(total / 1000) * s.per1000],
      [t('Lamination'), s.lamSides * total * s.sheetW * s.sheetH / 10000 * s.lamPrice],
    ],
  };
}

export function calc(type, s) {
  let lines, info = [], materialQty = 0;
  if (type === 'offset') {
    const j = sheetJob(s, s.qty * s.leaves);
    ({ lines, info } = j); materialQty = j.total;
  } else if (type === 'packaging') {
    const j = sheetJob(s, s.qty);
    ({ lines, info } = j); materialQty = j.total;
    lines.push([t('Cutting die'), s.die], [t('Die-cutting'), Math.ceil(j.total / 1000) * s.dieCut],
      [t('Gluing'), s.qty / 1000 * s.glue]);
  } else if (type === 'flex') {
    const area = s.w * s.h * s.qty;
    materialQty = Math.round(area * (1 + s.waste / 100) * 1000) / 1000;
    info = [[t('Area m²'), Math.round(area * 1000) / 1000], [t('Material including waste m²'), materialQty]];
    lines = [[t('Material'), materialQty * s.matPrice], [t('Ink and printing'), area * s.inkPrice]];
  } else if (type === 'digital') {
    const net = ceil(s.pages / (s.ups * s.sides)) * s.qty;
    materialQty = net + ceil(net * s.waste / 100);
    const clicks = materialQty * s.sides;
    info = [[t('Paper sheets'), materialQty], [t('Printed sides'), clicks]];
    lines = [[t('Paper'), materialQty * s.sheetPrice], [t('Printing'), clicks * s.click]];
  } else {
    lines = [[t('Cost'), s.qty * s.unitCost]];
  }
  if (type !== 'other') lines.push([t('Finishing'), s.qty * s.finishUnit + s.finishFixed]);
  const cost = lines.reduce((t, l) => t + l[1], 0);
  return { lines, info, materialQty, cost, price: cost * (1 + s.margin / 100) };
}
