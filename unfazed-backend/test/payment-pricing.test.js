const assert = require('node:assert/strict');
const test = require('node:test');
const Package = require('../src/models/Package');
const controller = require('../src/controllers/paymentController');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('package pricing persists 3, 6, and 12-session totals as integer paise', async (t) => {
  const originalUpdateMany = Package.updateMany;
  const originalFindOneAndUpdate = Package.findOneAndUpdate;
  const writes = [];
  t.after(() => {
    Package.updateMany = originalUpdateMany;
    Package.findOneAndUpdate = originalFindOneAndUpdate;
  });
  Package.updateMany = async () => ({ acknowledged: true });
  Package.findOneAndUpdate = async (_filter, update) => { writes.push(update.$set); return update.$set; };

  const res = responseRecorder();
  await controller.configurePackages({
    therapistId: 'therapist-test-id',
    body: { packages: [
      { sessionsCount: 3, name: '3 session package', totalPricePaise: 30000, validityDays: 365, active: true },
      { sessionsCount: 6, name: '6 session package', totalPricePaise: 60000, validityDays: 365, active: true },
      { sessionsCount: 12, name: '12 session package', totalPricePaise: 120000, validityDays: 365, active: true },
    ] },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(writes.map((item) => item.total_price_paise), [30000, 60000, 120000]);
  assert.deepEqual(writes.map((item) => item.price_per_session_paise), [10000, 10000, 10000]);
  assert.ok(writes.every((item) => Number.isSafeInteger(item.total_price_paise)));
});

test('tiny scientific-notation package amounts are rejected before persistence', async (t) => {
  const originalUpdateMany = Package.updateMany;
  const originalFindOneAndUpdate = Package.findOneAndUpdate;
  let persisted = false;
  t.after(() => {
    Package.updateMany = originalUpdateMany;
    Package.findOneAndUpdate = originalFindOneAndUpdate;
  });
  Package.updateMany = async () => { persisted = true; };
  Package.findOneAndUpdate = async () => { persisted = true; };

  const res = responseRecorder();
  await controller.configurePackages({
    therapistId: 'therapist-test-id',
    body: { packages: [{ sessionsCount: 3, totalPricePaise: 4.223e-8, validityDays: 365, active: true }] },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(persisted, false);
});
