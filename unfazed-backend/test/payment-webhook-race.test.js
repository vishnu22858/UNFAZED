const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Payment = require('../src/models/Payment');
const Package = require('../src/models/Package');
const ClientPackage = require('../src/models/ClientPackage');
const controller = require('../src/controllers/paymentController');
const paymentService = require('../src/services/paymentService');
const notificationService = require('../src/services/notificationService');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function webhookStore(t, { type = 'single_session', beforeStatusUpdate } = {}) {
  const oldWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const oldFindOne = Payment.findOne;
  const oldFindById = Payment.findById;
  const oldUpdateOne = Payment.updateOne;
  const oldApplyCaptured = paymentService.applyCaptured;
  const oldPaymentCaptured = notificationService.paymentCaptured;
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';

  const state = {
    _id: 'payment-test-id', razorpay_order_id: 'order-test-id', gross_amount_paise: 5000,
    currency: 'INR', status: 'created', type, razorpay_payment_id: null,
    client_package_id: null, status_history: [], processed_webhook_events: [],
  };
  let capturedCalls = 0;
  let packageGrants = 0;
  let injectBeforeStatusUpdate = beforeStatusUpdate;

  Payment.findOne = async () => ({
    ...state,
    status_history: [...state.status_history],
    processed_webhook_events: [...state.processed_webhook_events],
  });
  Payment.findById = async () => ({
    ...state,
    status_history: [...state.status_history],
    processed_webhook_events: [...state.processed_webhook_events],
  });
  Payment.updateOne = async (filter, update) => {
    if (filter.processed_webhook_events) {
      const eventId = filter.processed_webhook_events.$ne;
      if (state.processed_webhook_events.includes(eventId)) return { modifiedCount: 0 };
      state.processed_webhook_events.push(eventId);
      return { modifiedCount: 1 };
    }

    if (filter.status?.$in) {
      if (injectBeforeStatusUpdate) {
        const inject = injectBeforeStatusUpdate;
        injectBeforeStatusUpdate = null;
        inject(state);
      }
      if (!filter.status.$in.includes(state.status)) return { modifiedCount: 0 };
      Object.assign(state, update.$set);
      state.status_history.push(update.$push.status_history);
      return { modifiedCount: 1 };
    }

    throw new Error('Unexpected Payment.updateOne query in webhook test.');
  };
  paymentService.applyCaptured = async (_payment, gatewayPayment) => {
    capturedCalls += 1;
    if (state.status === 'captured') {
      if (state.razorpay_payment_id !== gatewayPayment.id) throw new Error('Order already captured by another payment.');
      return { ...state };
    }
    state.status = 'captured';
    state.razorpay_payment_id = gatewayPayment.id;
    state.status_history.push({ status: 'captured', source: 'webhook' });
    if (state.type === 'package' && !state.client_package_id) {
      state.client_package_id = 'client-package-test-id';
      packageGrants += 1;
    }
    return { ...state };
  };
  notificationService.paymentCaptured = async () => undefined;

  t.after(() => {
    Payment.findOne = oldFindOne;
    Payment.findById = oldFindById;
    Payment.updateOne = oldUpdateOne;
    paymentService.applyCaptured = oldApplyCaptured;
    notificationService.paymentCaptured = oldPaymentCaptured;
    if (oldWebhookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = oldWebhookSecret;
  });

  return { state, get capturedCalls() { return capturedCalls; }, get packageGrants() { return packageGrants; } };
}

async function deliver(eventName, { eventId = `event-${eventName}`, status, errorDescription } = {}) {
  const entity = {
    order_id: 'order-test-id', id: 'payment-gateway-id', amount: 5000, currency: 'INR',
    status: status || (eventName === 'payment.captured' ? 'captured' : eventName.slice('payment.'.length)),
    ...(errorDescription ? { error_description: errorDescription } : {}),
  };
  const body = Buffer.from(JSON.stringify({ event: eventName, payload: { payment: { entity } } }));
  const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
  const req = {
    body,
    get(name) {
      if (name === 'x-razorpay-signature') return signature;
      if (name === 'x-razorpay-event-id') return eventId;
      return undefined;
    },
  };
  const res = responseRecorder();
  await controller.webhook(req, res);
  assert.equal(res.statusCode, 200);
  return res.body;
}

test('authorized followed by captured ends captured', async (t) => {
  const store = webhookStore(t);
  await deliver('payment.authorized');
  await deliver('payment.captured');
  assert.equal(store.state.status, 'captured');
});

test('failed followed by captured ends captured', async (t) => {
  const store = webhookStore(t);
  await deliver('payment.failed');
  await deliver('payment.captured');
  assert.equal(store.state.status, 'captured');
});

test('late authorized event cannot reverse a previously failed payment', async (t) => {
  const store = webhookStore(t);
  await deliver('payment.failed');
  await deliver('payment.authorized', { eventId: 'late-authorized-event' });
  assert.equal(store.state.status, 'failed');
  assert.deepEqual(store.state.status_history.map(({ status }) => status), ['failed']);
});

test('captured followed by failed cannot downgrade status', async (t) => {
  const store = webhookStore(t);
  await deliver('payment.captured');
  await deliver('payment.failed', { eventId: 'late-failed-event' });
  assert.equal(store.state.status, 'captured');
  assert.deepEqual(store.state.status_history.map(({ status }) => status), ['captured']);
});

test('captured followed by authorized cannot downgrade status', async (t) => {
  const store = webhookStore(t);
  await deliver('payment.captured');
  await deliver('payment.authorized', { eventId: 'late-authorized-event' });
  assert.equal(store.state.status, 'captured');
  assert.deepEqual(store.state.status_history.map(({ status }) => status), ['captured']);
});

test('duplicate captured webhook is deduplicated and package grant remains single', async (t) => {
  const store = webhookStore(t, { type: 'package' });
  await deliver('payment.captured', { eventId: 'captured-event' });
  const duplicate = await deliver('payment.captured', { eventId: 'captured-event' });
  assert.equal(duplicate.duplicate, true);
  assert.equal(store.capturedCalls, 1);
  assert.equal(store.packageGrants, 1);
});

test('stale authorized webhook update loses safely to a concurrent capture', async (t) => {
  const store = webhookStore(t, {
    beforeStatusUpdate(state) {
      state.status = 'captured';
      state.razorpay_payment_id = 'payment-gateway-id';
      state.status_history.push({ status: 'captured', source: 'concurrent-webhook' });
    },
  });

  await deliver('payment.authorized');
  assert.equal(store.state.status, 'captured');
  assert.deepEqual(store.state.status_history.map(({ status }) => status), ['captured']);
});

test('concurrent captured events create one package entitlement', async (t) => {
  const oldStartSession = mongoose.startSession;
  const oldFindOne = Payment.findOne;
  const oldFindById = Payment.findById;
  const oldPackageFindOne = Package.findOne;
  const oldClientPackageCreate = ClientPackage.create;

  let databasePayment = {
    _id: 'payment-test-id', razorpay_order_id: 'order-test-id', gross_amount_paise: 5000,
    currency: 'INR', status: 'created', type: 'package', razorpay_payment_id: null,
    client_package_id: null, therapist_id: 'therapist-test-id', client_id: 'client-test-id',
    package_id: 'package-test-id', status_history: [],
  };
  let packageGrants = 0;
  let transactionQueue = Promise.resolve();

  const documentFromDatabase = () => ({
    ...databasePayment,
    status_history: [...databasePayment.status_history],
    async save() {
      databasePayment = { ...this, status_history: [...this.status_history] };
      return this;
    },
  });

  mongoose.startSession = async () => ({
    withTransaction(callback) {
      const result = transactionQueue.then(callback);
      transactionQueue = result.then(() => undefined, () => undefined);
      return result;
    },
    async endSession() {},
  });
  Payment.findOne = () => ({ session: async () => documentFromDatabase() });
  Payment.findById = async () => documentFromDatabase();
  Package.findOne = () => ({ session: async () => ({ _id: 'package-test-id', sessions_count: 3, validity_days: 30 }) });
  ClientPackage.create = async () => {
    packageGrants += 1;
    return [{ _id: 'client-package-test-id' }];
  };
  t.after(() => {
    mongoose.startSession = oldStartSession;
    Payment.findOne = oldFindOne;
    Payment.findById = oldFindById;
    Package.findOne = oldPackageFindOne;
    ClientPackage.create = oldClientPackageCreate;
  });

  const staleOrder = { ...databasePayment, status_history: [] };
  const gatewayPayment = { order_id: 'order-test-id', id: 'payment-gateway-id', amount: 5000, currency: 'INR', status: 'captured' };
  const results = await Promise.all([
    paymentService.applyCaptured(staleOrder, gatewayPayment, 'webhook'),
    paymentService.applyCaptured(staleOrder, gatewayPayment, 'webhook'),
  ]);

  assert.equal(databasePayment.status, 'captured');
  assert.equal(databasePayment.client_package_id, 'client-package-test-id');
  assert.equal(packageGrants, 1);
  assert.ok(results.every((payment) => payment.status === 'captured'));
});

test('authorized gateway lookup cannot overwrite a concurrent capture', async (t) => {
  const oldUpdateOne = Payment.updateOne;
  const oldFindById = Payment.findById;
  let state = { _id: 'payment-test-id', status: 'created', razorpay_payment_id: null };
  Payment.updateOne = async (filter, update) => {
    state = { ...state, status: 'captured', razorpay_payment_id: 'payment-gateway-id' };
    if (!filter.status.$in.includes(state.status)) return { modifiedCount: 0 };
    state = { ...state, ...update.$set };
    return { modifiedCount: 1 };
  };
  Payment.findById = async () => ({ ...state });
  t.after(() => { Payment.updateOne = oldUpdateOne; Payment.findById = oldFindById; });

  const payment = await paymentService.applyCaptured(
    { _id: state._id, status: 'created', razorpay_order_id: 'order-test-id', currency: 'INR', gross_amount_paise: 5000 },
    { order_id: 'order-test-id', id: 'payment-gateway-id', amount: 5000, currency: 'INR', status: 'authorized' },
    'status_lookup',
  );
  assert.equal(state.status, 'captured');
  assert.equal(payment.status, 'captured');
});

test('failed gateway lookup cannot overwrite a concurrent capture', async (t) => {
  const oldUpdateOne = Payment.updateOne;
  const oldFindById = Payment.findById;
  const oldFetch = global.fetch;
  const oldKeyId = process.env.RAZORPAY_KEY_ID;
  const oldKeySecret = process.env.RAZORPAY_KEY_SECRET;
  let state = { _id: 'payment-test-id', status: 'created', razorpay_payment_id: null };
  process.env.RAZORPAY_KEY_ID = 'rzp_test_disposable';
  process.env.RAZORPAY_KEY_SECRET = 'disposable-secret';
  global.fetch = async () => ({ ok: true, json: async () => ({ items: [{ status: 'failed', id: 'payment-gateway-id' }] }) });
  Payment.updateOne = async (filter, update) => {
    state = { ...state, status: 'captured', razorpay_payment_id: 'payment-gateway-id' };
    if (!filter.status.$in.includes(state.status)) return { modifiedCount: 0 };
    state = { ...state, ...update.$set };
    return { modifiedCount: 1 };
  };
  Payment.findById = async () => ({ ...state });
  t.after(() => {
    Payment.updateOne = oldUpdateOne;
    Payment.findById = oldFindById;
    global.fetch = oldFetch;
    if (oldKeyId === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = oldKeyId;
    if (oldKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = oldKeySecret;
  });

  const payment = await paymentService.syncStatus({ _id: state._id, status: 'created', razorpay_order_id: 'order-test-id' });
  assert.equal(state.status, 'captured');
  assert.equal(payment.status, 'captured');
});
