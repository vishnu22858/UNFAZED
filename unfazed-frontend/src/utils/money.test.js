import test from 'node:test';
import assert from 'node:assert/strict';
import { formatInrFromPaise, formatPaiseForInput, parseInrInputToPaise } from './money.js';

test('ordinary whole-rupee values round-trip without shifting decimal places', () => {
  for (const rupees of ['100', '500', '1500']) {
    const paise = parseInrInputToPaise(rupees);
    assert.equal(formatPaiseForInput(paise), rupees);
    assert.equal(paise, Number(rupees) * 100);
  }
});

test('decimal rupee input converts exactly to integer paise', () => {
  assert.equal(parseInrInputToPaise('100.5'), 10050);
  assert.equal(parseInrInputToPaise('100.50'), 10050);
  assert.equal(parseInrInputToPaise('0.01'), 1);
  assert.equal(formatPaiseForInput(10050), '100.5');
});

test('scientific notation, excess decimals and non-INR text are rejected', () => {
  assert.equal(parseInrInputToPaise('1e-5'), null);
  assert.equal(parseInrInputToPaise('1e-820000'), null);
  assert.equal(parseInrInputToPaise('100.001'), null);
  assert.equal(parseInrInputToPaise('1,500'), null);
  assert.equal(parseInrInputToPaise(''), null);
});

test('payment history formats integer paise as INR', () => {
  assert.equal(formatInrFromPaise(10000), '₹100.00');
  assert.equal(formatInrFromPaise(150050), '₹1,500.50');
  assert.equal(formatInrFromPaise(Number.NaN), '—');
});
