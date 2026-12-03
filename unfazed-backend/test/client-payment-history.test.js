const test = require('node:test');
const assert = require('node:assert/strict');
const Client = require('../src/models/Client');
const Session = require('../src/models/Session');
const Consent = require('../src/models/Consent');
const Payment = require('../src/models/Payment');
const controller = require('../src/controllers/clientController');

function chain(value) {
  return {
    select() { return this; }, sort() { return this; }, limit() { return this; }, populate() { return this; },
    lean() { return Promise.resolve(value); },
  };
}

function response() {
  return {
    code: 200,
    body: null,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('client detail returns scoped payment history, safe invoice links, and preserves the notes response', async (t) => {
  const originals = { findClient: Client.findOne, findSessions: Session.find, findConsents: Consent.find, findPayments: Payment.find };
  t.after(() => {
    Client.findOne = originals.findClient; Session.find = originals.findSessions;
    Consent.find = originals.findConsents; Payment.find = originals.findPayments;
  });

  const therapistId = '650000000000000000000001';
  const clientId = '650000000000000000000002';
  const sessionId = '650000000000000000000003';
  const packageId = '650000000000000000000004';
  const paymentId1 = '650000000000000000000005';
  const paymentId2 = '650000000000000000000006';
  const client = { _id: clientId, email: 'client@example.test', toObject: () => ({ _id: clientId, email: 'client@example.test', full_name: 'Test Client' }) };
  let scopedQuery;
  let paymentRows = [
    { _id: paymentId1, status: 'captured', type: 'single_session', gross_amount_paise: 125000, currency: 'INR', description: '45 minute therapy session', paid_at: new Date('2026-11-01T10:00:00Z'), invoice_reference: 'INV-1', session_id: { _id: sessionId, start_at_utc: new Date('2026-11-01T09:00:00Z'), duration_minutes: 45, status: 'completed' }, razorpay_payment_id: 'private-gateway-value', client_invoice_token_hash: 'private-hash' },
    { _id: paymentId2, status: 'captured', type: 'package', gross_amount_paise: 900000, currency: 'INR', description: 'Package checkout', createdAt: new Date('2026-11-02T10:00:00Z'), invoice_reference: 'INV-2', package_id: { _id: packageId, name: '6 session package', sessions_count: 6 }, client_package_id: 'internal-entitlement-id' },
  ];
  Client.findOne = async (filter) => filter._id === clientId && filter.therapist_id === therapistId ? client : null;
  Session.find = () => chain([]);
  Consent.find = () => chain([]);
  Payment.find = (filter) => { scopedQuery = filter; return chain(paymentRows); };

  let res = response();
  await controller.detail({ params: { id: clientId }, therapistId }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(scopedQuery, { therapist_id: therapistId, client_id: clientId });
  assert.equal(res.body.paymentHistory.length, 2);
  assert.equal(res.body.paymentHistory[0].amountPaise, 125000);
  assert.equal(res.body.paymentHistory[0].description, '45 minute therapy session');
  assert.equal(res.body.paymentHistory[0].session.durationMinutes, 45);
  assert.equal(res.body.paymentHistory[0].invoiceId, paymentId1);
  assert.equal(res.body.paymentHistory[1].description, '6 session package');
  assert.equal(res.body.paymentHistory[1].package.sessionsCount, 6);
  assert.equal(res.body.paymentHistory[1].invoiceReference, 'INV-2');
  assert.equal(JSON.stringify(res.body.paymentHistory).includes('private-gateway-value'), false);
  assert.equal(JSON.stringify(res.body.paymentHistory).includes('private-hash'), false);
  assert.equal(JSON.stringify(res.body.paymentHistory).includes('internal-entitlement-id'), false);
  assert.deepEqual(res.body.clinicalNotes, []);

  paymentRows = [];
  res = response();
  await controller.detail({ params: { id: clientId }, therapistId }, res);
  assert.deepEqual(res.body.paymentHistory, []);

  let paymentsQueried = false;
  Client.findOne = async () => null;
  Payment.find = () => { paymentsQueried = true; return chain([]); };
  res = response();
  await controller.detail({ params: { id: clientId }, therapistId: '650000000000000000000099' }, res);
  assert.equal(res.code, 404);
  assert.equal(paymentsQueried, false);
});

test('non-captured payments do not receive therapist invoice links', () => {
  const { serializeClientPayments } = require('../src/utils/clientPaymentHistory');
  const [pending] = serializeClientPayments([{ _id: 'payment-id', type: 'single_session', status: 'pending', gross_amount_paise: 10000, currency: 'INR', description: 'Session' }]);
  assert.equal(pending.invoiceId, null);
  assert.equal(pending.invoiceReference, null);
});
