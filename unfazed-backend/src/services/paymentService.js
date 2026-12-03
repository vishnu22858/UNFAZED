const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('../config/razorpay');
const Payment = require('../models/Payment');
const Therapist = require('../models/Therapist');
const Client = require('../models/Client');
const Session = require('../models/Session');
const Package = require('../models/Package');
const ClientPackage = require('../models/ClientPackage');
const ClientEntitlements = require('./entitlementService');

const fail = (status, message) => Object.assign(new Error(message), { status });
async function gateway(path, method = 'GET', body) {
  const keys = Razorpay.credentials();
  if (!keys.configured) throw fail(503, Razorpay.availability().message);
  const auth = Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64');
  const response = await fetch(`https://api.razorpay.com/v1${path}`, { method, headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json();
  if (!response.ok) throw fail(502, result.error?.description || 'Razorpay test service could not process the request.');
  return result;
}
function feeFor(gross, basisPoints) { return Math.floor((gross * basisPoints + 5000) / 10000); }
async function createOrder({ therapist, client, sessionId = null, packageId = null, type, amount, description }) {
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 100000000) throw fail(400, 'Payment amount must be a whole paise amount between ₹1 and ₹1,000,000.');
  const receipt = `uf_${crypto.randomUUID().replaceAll('-', '').slice(0, 32)}`;
  const order = await gateway('/orders', 'POST', { amount, currency: 'INR', receipt, notes: { therapist_id: String(therapist._id), client_id: String(client._id), ...(sessionId ? { session_id: String(sessionId) } : {}), ...(packageId ? { package_id: String(packageId) } : {}) } });
  const platformFee = feeFor(amount, therapist.platform_fee_bps || 0);
  const clientInvoiceToken = crypto.randomBytes(32).toString('base64url');
  try {
    const payment = await Payment.create({ therapist_id: therapist._id, client_id: client._id, session_id: sessionId, package_id: packageId, razorpay_order_id: order.id, gross_amount_paise: amount, platform_fee_paise: platformFee, net_amount_paise: amount - platformFee, currency: 'INR', status: 'created', type, description, client_invoice_token_hash: crypto.createHash('sha256').update(clientInvoiceToken).digest('hex'), status_history: [{ status: 'created', at: new Date(), source: 'order' }] });
    return { payment, clientInvoiceToken };
  } catch (error) {
    // An order without a local record cannot be verified and will expire unused at Razorpay.
    throw error;
  }
}
function verifyCheckout(orderId, paymentId, signature) {
  const { keySecret } = Razorpay.credentials();
  if (!keySecret) throw fail(503, Razorpay.availability().message);
  const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest();
  let actual;
  try { actual = Buffer.from(signature, 'hex'); } catch { return false; }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
async function transitionStatus(paymentId, status, gatewayPaymentId, source, note) {
  const priorStatuses = {
    pending: ['created'],
    authorized: ['created', 'pending'],
    failed: ['created', 'pending', 'authorized'],
  }[status];
  if (!priorStatuses) throw new TypeError(`Unsupported non-captured payment status: ${status}`);

  const at = new Date();
  const fields = { status };
  if (gatewayPaymentId) fields.razorpay_payment_id = gatewayPaymentId;
  if (status === 'failed') fields.failed_at = at;
  await Payment.updateOne(
    { _id: paymentId, status: { $in: priorStatuses } },
    {
      $set: fields,
      $push: { status_history: { status, at, source, ...(note ? { note } : {}) } },
    },
  );
  return Payment.findById(paymentId);
}
async function applyCaptured(payment, gatewayPayment, source) {
  if (payment.status === 'captured') {
    if (payment.razorpay_payment_id !== gatewayPayment.id) throw fail(409, 'This order is already linked to another payment.');
    return payment;
  }
  if (payment.status === 'refunded') throw fail(409, 'A refunded payment cannot be captured again.');
  if (gatewayPayment.order_id !== payment.razorpay_order_id || gatewayPayment.currency !== payment.currency || gatewayPayment.amount !== payment.gross_amount_paise || !['captured', 'authorized'].includes(gatewayPayment.status)) throw fail(400, 'The Razorpay payment does not match this order.');
  if (gatewayPayment.status === 'authorized') {
    return transitionStatus(payment._id, 'authorized', gatewayPayment.id, source);
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await Payment.findOne({ _id: payment._id }).session(session);
      if (current.status === 'captured') {
        if (current.razorpay_payment_id !== gatewayPayment.id) throw fail(409, 'This order is already linked to another captured payment.');
        return;
      }
      current.status = 'captured'; current.razorpay_payment_id = gatewayPayment.id; current.gateway_transaction_id = gatewayPayment.acquirer_data?.rrn || gatewayPayment.id; current.paid_at = new Date();
      current.invoice_reference ||= `UF-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      current.status_history.push({ status: 'captured', at: new Date(), source }); await current.save({ session });
      if (current.type === 'package' && !current.client_package_id) {
        const plan = await Package.findOne({ _id: current.package_id, therapist_id: current.therapist_id }).session(session);
        if (!plan) throw fail(409, 'The package associated with this payment no longer exists.');
        const entitlement = await ClientPackage.create([{ therapist_id: current.therapist_id, client_id: current.client_id, package_id: plan._id, payment_id: current._id, total_sessions: plan.sessions_count, used_sessions: 0, remaining_sessions: plan.sessions_count, expires_at: new Date(Date.now() + plan.validity_days * 86400000) }], { session });
        current.client_package_id = entitlement[0]._id; await current.save({ session });
      }
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (/Transaction numbers are only allowed|replica set|does not support transactions/i.test(error.message || '')) throw fail(503, 'MongoDB transactions are unavailable. Payment was confirmed by Razorpay; reconciliation is required before entitlement is issued.');
    if (error.code === 11000) return Payment.findById(payment._id);
    throw error;
  } finally { await session.endSession(); }
  return Payment.findById(payment._id);
}
async function confirmOrder(orderId, paymentId, signature) {
  if (!verifyCheckout(orderId, paymentId, signature)) throw fail(400, 'Invalid Razorpay checkout signature.');
  const payment = await Payment.findOne({ razorpay_order_id: orderId });
  if (!payment) throw fail(404, 'Payment order not found.');
  const details = await gateway(`/payments/${encodeURIComponent(paymentId)}`);
  return applyCaptured(payment, details, 'checkout');
}
async function syncStatus(payment) {
  const order = await gateway(`/orders/${encodeURIComponent(payment.razorpay_order_id)}/payments`);
  const found = order.items?.find((item) => ['captured', 'authorized'].includes(item.status)) || order.items?.find((item) => item.status === 'failed') || order.items?.find((item) => ['created', 'pending'].includes(item.status));
  if (!found) return payment;
  if (found.status === 'captured' || found.status === 'authorized') return applyCaptured(payment, found, 'status_lookup');
  if (found.status === 'failed') return transitionStatus(payment._id, 'failed', found.id, 'status_lookup');
  if (found.status === 'created' || found.status === 'pending') return transitionStatus(payment._id, 'pending', null, 'status_lookup');
  return payment;
}
async function ensureClient(therapistId, name, email, phone = '') {
  const normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw fail(400, 'Provide a valid client email.');
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) throw fail(400, 'Name must be between 2 and 100 characters.');
  const session = await mongoose.startSession();
  let client;
  try {
    await session.withTransaction(async () => {
      client = await Client.findOne({ therapist_id: therapistId, email: normalized }).session(session);
      if (client?.status === 'active') return;
      await ClientEntitlements.reserveActiveClientSlot(therapistId, session);
      if (client) { client.status = 'active'; client.full_name = name.trim(); client.phone = phone; await client.save({ session }); }
      else [client] = await Client.create([{ therapist_id: therapistId, full_name: name.trim(), email: normalized, phone, status: 'active' }], { session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally { await session.endSession(); }
  return client;
}
async function consumeSession(therapistId, sessionId) {
  const session = await Session.findOne({ _id: sessionId, therapist_id: therapistId });
  if (!session) throw fail(404, 'Session not found.');
  if (session.status === 'completed') return session;
  if (session.status !== 'booked') throw fail(409, 'Only a booked session can be completed.');
  if (session.end_at_utc > new Date()) throw fail(409, 'A session can be marked completed only after its scheduled end time.');
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const current = await Session.findOne({ _id: sessionId, therapist_id: therapistId, status: 'booked' }).session(dbSession);
      if (!current) return;
      if (current.package_id) {
        const entitlement = await ClientPackage.findOneAndUpdate({ _id: current.package_id, therapist_id: therapistId, client_id: current.client_id, status: 'active', expires_at: { $gt: new Date() }, remaining_sessions: { $gt: 0 } }, { $inc: { used_sessions: 1, remaining_sessions: -1 } }, { new: true, session: dbSession });
        if (!entitlement) throw fail(409, 'The associated package is expired or has no sessions remaining.');
        if (!entitlement.remaining_sessions) { entitlement.status = 'exhausted'; await entitlement.save({ session: dbSession }); }
      }
      current.status = 'completed'; await current.save({ session: dbSession });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally { await dbSession.endSession(); }
  return Session.findById(sessionId);
}
module.exports = { applyCaptured, confirmOrder, consumeSession, createOrder, ensureClient, feeFor, gateway, syncStatus, transitionStatus, verifyCheckout, fail };
