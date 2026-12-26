import test from 'node:test';
import assert from 'node:assert/strict';
import { calc, parseNum, piecesPerSheet, readSpec, CalcError } from '../public/calc.js';

const sheet = { w: 21, h: 29.7, sheetW: 70, sheetH: 100, bleed: 0, gripper: 1, front: 4, back: 4, sheetPrice: 0.5, platePrice: 20, per1000: 30, waste: 10, lamSides: 0, lamPrice: 0, finishUnit: 0, finishFixed: 100, margin: 25 };

test('parses Arabic digits and separators, rejects junk', () => {
  assert.equal(parseNum('١٢٫٥'), 12.5);
  assert.equal(parseNum('1,250'), 1250);
  for (const bad of ['', '1,2', 'abc', '1e5', 'Infinity']) assert.ok(Number.isNaN(parseNum(bad)), bad);
});
test('A4 fits 9 or fewer on 70x100 less gripper, using best rotation', () => {
  // 100x69: floor(100/21)*floor(69/29.7)=4*2=8; rotated floor(100/29.7)*floor(69/21)=3*3=9
  assert.equal(piecesPerSheet(sheet), 9);
});
test('offset cost', () => {
  const c = calc('offset', { ...sheet, qty: 9000, leaves: 1 });
  // 1000 sheets + 10% = 1100; paper 550; 8 plates 160; print 8*2*30=480; finishing 100
  assert.equal(c.materialQty, 1100);
  assert.equal(c.cost, 1290);
  assert.equal(c.price, 1612.5);
});
test('packaging adds die, die-cutting and glue', () => {
  const c = calc('packaging', { ...sheet, qty: 9000, die: 200, dieCut: 50, glue: 10 });
  assert.equal(c.cost, 1290 + 200 + 100 + 90);
});
test('flex charges ink on printed area and material including waste', () => {
  const c = calc('flex', { qty: 2, w: 3, h: 2, matPrice: 5, inkPrice: 4, waste: 10, finishUnit: 3, finishFixed: 0, margin: 0 });
  assert.equal(c.materialQty, 13.2);
  assert.ok(Math.abs(c.cost - (66 + 48 + 6)) < 1e-9);
});
test('digital: each copy starts on a new sheet', () => {
  const c = calc('digital', { qty: 10, pages: 5, ups: 1, sides: 2, sheetPrice: 0.1, click: 0.2, waste: 0, finishUnit: 0, finishFixed: 0, margin: 0 });
  assert.equal(c.materialQty, 30);
  assert.ok(Math.abs(c.cost - 15) < 1e-9);
});
test('impossible sizes and bad values are refused', () => {
  assert.throws(() => calc('offset', { ...sheet, qty: 1, leaves: 1, w: 200 }), CalcError);
  assert.throws(() => readSpec('other', { qty: '1.5', unitCost: '1', margin: '0' }), CalcError);
  assert.throws(() => readSpec('other', { qty: '1', unitCost: '-1', margin: '0' }), CalcError);
});
test('markup may be empty only when a selling price is typed', () => {
  assert.equal(readSpec('other', { qty: '1', unitCost: '10', margin: '', price: '100' }).margin, 0);
  assert.throws(() => readSpec('other', { qty: '1', unitCost: '10', margin: '', price: '' }));
});
