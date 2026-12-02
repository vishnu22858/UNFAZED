import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPaiseForInput, parseInrInputToPaise } from './money.js';
import { buildPackagePayload, packagePriceInputFromPaise } from './packagePricing.js';

test('single-session ₹100 remains exactly 10000 paise', () => {
  assert.equal(parseInrInputToPaise('100'), 10000);
  assert.equal(formatPaiseForInput(10000), '100');
});

test('3, 6, and 12-session package rupee totals convert to integer paise', () => {
  const packages = [3, 6, 12].map((sessionsCount) => ({
    sessionsCount,
    name: `${sessionsCount} session package`,
    totalPriceInr: String(sessionsCount * 100),
    validityDays: '365',
    active: true,
  }));

  assert.deepEqual(buildPackagePayload(packages).map((item) => item.totalPricePaise), [30000, 60000, 120000]);
  assert.ok(buildPackagePayload(packages).every((item) => Number.isSafeInteger(item.totalPricePaise)));
});

test('editing and reloading saved package pricing preserves INR values', () => {
  const editedInput = '450.25';
  const payload = buildPackagePayload([{ sessionsCount: 3, name: '3 session package', totalPriceInr: editedInput, validityDays: 365, active: true }]);
  const apiPackage = { total_price_paise: payload[0].totalPricePaise };

  assert.equal(apiPackage.total_price_paise, 45025);
  assert.equal(packagePriceInputFromPaise(apiPackage.total_price_paise), editedInput);
  assert.equal(buildPackagePayload([{ sessionsCount: 3, name: '3 session package', totalPriceInr: packagePriceInputFromPaise(apiPackage.total_price_paise), validityDays: 365, active: true }])[0].totalPricePaise, 45025);
});

test('scientific notation and tiny values cannot enter a package save payload', () => {
  for (const totalPriceInr of ['4.223e-8', '3e-8', '3.232e-85']) {
    assert.throws(() => buildPackagePayload([{ sessionsCount: 3, totalPriceInr, validityDays: 365, active: true }]));
  }
  assert.throws(() => buildPackagePayload([{ sessionsCount: 3, totalPriceInr: '0.99', validityDays: 365, active: true }]));
});
