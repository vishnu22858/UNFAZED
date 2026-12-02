const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const configuration = require('../src/config/razorpay');
const payments = require('../src/services/paymentService');

test('missing Razorpay credentials disable payment without exposing a key', () => {
  const oldId = process.env.RAZORPAY_KEY_ID; const oldSecret = process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET;
  const result = configuration.availability();
  assert.equal(result.configured, false); assert.equal(result.keyId, null); assert.match(result.message, /test credentials are not configured/i);
  if (oldId === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = oldId;
  if (oldSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = oldSecret;
});

test('live keys are rejected and only test key IDs are exposed', () => {
  const oldId = process.env.RAZORPAY_KEY_ID; const oldSecret = process.env.RAZORPAY_KEY_SECRET;
  process.env.RAZORPAY_KEY_ID = 'rzp_live_never-enabled'; process.env.RAZORPAY_KEY_SECRET = 'dummy';
  assert.equal(configuration.availability().configured, false);
  process.env.RAZORPAY_KEY_ID = 'rzp_test_disposable';
  assert.equal(configuration.availability().configured, true);
  assert.equal(configuration.availability().keyId, 'rzp_test_disposable');
  if (oldId === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = oldId;
  if (oldSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = oldSecret;
});

test('amount fee uses integer paise rounding', () => {
  assert.equal(payments.feeFor(10001, 250), 250);
  assert.equal(payments.feeFor(100, 0), 0);
});

test('checkout signature accepts only HMAC for its exact order and payment IDs', () => {
  const oldId = process.env.RAZORPAY_KEY_ID; const oldSecret = process.env.RAZORPAY_KEY_SECRET;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_disposable'; process.env.RAZORPAY_KEY_SECRET = 'disposable-secret';
  const signature = crypto.createHmac('sha256', 'disposable-secret').update('order_123|pay_123').digest('hex');
  assert.equal(payments.verifyCheckout('order_123', 'pay_123', signature), true);
  assert.equal(payments.verifyCheckout('order_123', 'pay_other', signature), false);
  if (oldId === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = oldId;
  if (oldSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = oldSecret;
});

test('invalid webhook signature is rejected before payment lookup', async () => {
  const controller = require('../src/controllers/paymentController');
  const oldSecret = process.env.RAZORPAY_WEBHOOK_SECRET; process.env.RAZORPAY_WEBHOOK_SECRET = 'disposable-webhook-secret';
  const result = { code: null, body: null };
  const res = { status(code) { result.code = code; return this; }, json(body) { result.body = body; return this; } };
  await controller.webhook({ body: Buffer.from('{}'), get: () => 'invalid-signature' }, res);
  assert.equal(result.code, 400); assert.match(result.body.message, /signature/i);
  if (oldSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET; else process.env.RAZORPAY_WEBHOOK_SECRET = oldSecret;
});

test('invalid order amount is rejected before any gateway call', async () => {
  await assert.rejects(payments.createOrder({ therapist: { _id: 'therapist' }, client: { _id: 'client' }, type: 'single_session', amount: 0, description: 'test' }), { status: 400 });
});
