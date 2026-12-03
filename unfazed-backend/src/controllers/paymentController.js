const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('../config/razorpay');
const Therapist = require('../models/Therapist');
const Client = require('../models/Client');
const Session = require('../models/Session');
const Payment = require('../models/Payment');
const Package = require('../models/Package');
const ClientPackage = require('../models/ClientPackage');
const service = require('../services/paymentService');
const notificationService = require('../services/notificationService');
const entitlements = require('../services/entitlementService');
const safe = (payment) => ({ id: String(payment._id || payment.id), type: payment.type, status: payment.status, amountPaise: payment.gross_amount_paise, platformFeePaise: payment.platform_fee_paise, netAmountPaise: payment.net_amount_paise, currency: payment.currency, orderId: payment.razorpay_order_id, paymentId: payment.razorpay_payment_id, description: payment.description, invoiceReference: payment.invoice_reference, sessionId: payment.session_id, createdAt: payment.createdAt, paidAt: payment.paid_at });

async function config(_req, res) { return res.json({ success: true, ...Razorpay.availability() }); }
async function publicPlans(req, res) {
  const therapist = await Therapist.findOne({ slug: req.params.slug }).select('_id session_price_paise currency');
  if (!therapist) return res.status(404).json({ success: false, message: 'Therapist profile not found.' });
  const packages = await Package.find({ therapist_id: therapist._id, active: true }).sort({ sessions_count: 1 }).lean();
  return res.json({ success: true, sessionPricePaise: therapist.session_price_paise, currency: therapist.currency, packages: packages.map((p) => ({ id: p._id, name: p.name, sessionsCount: p.sessions_count, pricePerSessionPaise: p.price_per_session_paise, totalPricePaise: p.total_price_paise, currency: p.currency, validityDays: p.validity_days })) });
}
async function savePricing(req, res) {
  const { sessionPricePaise, platformFeeBps, practiceName, practiceAddress, gstin, gstRateBps } = req.body;
  if (!Number.isSafeInteger(sessionPricePaise) || sessionPricePaise < 0 || sessionPricePaise > 100000000 || !Number.isInteger(platformFeeBps) || platformFeeBps < 0 || platformFeeBps > 3000) return res.status(400).json({ success: false, message: 'Enter a whole paise session price and a platform fee from 0 to 30%.' });
  if (gstRateBps != null && (!Number.isInteger(gstRateBps) || gstRateBps < 0 || gstRateBps > 2800)) return res.status(400).json({ success: false, message: 'GST rate must be a whole basis point amount from 0 to 28%.' });
  const therapist = await Therapist.findByIdAndUpdate(req.therapistId, { $set: { session_price_paise: sessionPricePaise, platform_fee_bps: platformFeeBps, practice_name: String(practiceName || '').slice(0, 120), practice_address: String(practiceAddress || '').slice(0, 500), gstin: String(gstin || '').slice(0, 15), gst_rate_bps: gstRateBps ?? null } }, { new: true });
  return res.json({ success: true, pricing: { sessionPricePaise: therapist.session_price_paise, platformFeeBps: therapist.platform_fee_bps, practiceName: therapist.practice_name, practiceAddress: therapist.practice_address, gstin: therapist.gstin, gstRateBps: therapist.gst_rate_bps } });
}
async function getPricing(req, res) {
  const t = await Therapist.findById(req.therapistId).select('session_price_paise platform_fee_bps practice_name practice_address gstin gst_rate_bps');
  return res.json({ success: true, pricing: { sessionPricePaise: t.session_price_paise, platformFeeBps: t.platform_fee_bps, practiceName: t.practice_name, practiceAddress: t.practice_address, gstin: t.gstin, gstRateBps: t.gst_rate_bps } });
}
async function createSessionOrder(req, res) {
  if (!mongoose.isValidObjectId(req.body.sessionId)) return res.status(400).json({ success: false, message: 'Invalid session identifier.' });
  const session = await Session.findOne({ _id: req.body.sessionId, status: 'booked' });
  if (!session || session.client_email !== String(req.body.clientEmail || '').trim().toLowerCase()) return res.status(404).json({ success: false, message: 'The booked session could not be verified.' });
  if (await Payment.exists({ session_id: session._id, $or: [{ status: { $in: ['pending', 'authorized', 'captured'] } }, { status: 'created', createdAt: { $gt: new Date(Date.now() - 15 * 60 * 1000) } }] })) return res.status(409).json({ success: false, message: 'A payment already exists for this session.' });
  const therapist = await Therapist.findById(session.therapist_id);
  if (!therapist || !therapist.session_price_paise) return res.status(409).json({ success: false, message: 'This therapist has not configured an online session price.' });
  const client = await Client.findOne({ _id: session.client_id, therapist_id: therapist._id, email: session.client_email });
  if (!client) return res.status(409).json({ success: false, message: 'The session client association could not be verified.' });
  const result = await service.createOrder({ therapist, client, sessionId: session._id, type: 'single_session', amount: therapist.session_price_paise, description: `${session.duration_minutes} minute therapy session` });
  return res.status(201).json({ success: true, payment: { ...safe(result.payment), keyId: Razorpay.availability().keyId, clientInvoiceToken: result.clientInvoiceToken } });
}
async function createPackageOrder(req, res) {
  const plan = await Package.findOne({ _id: req.body.packageId, active: true });
  if (!plan) return res.status(404).json({ success: false, message: 'Active package not found.' });
  const therapist = await Therapist.findById(plan.therapist_id);
  let client;
  try { client = await service.ensureClient(plan.therapist_id, req.body.clientName, req.body.clientEmail, req.body.phone); }
  catch (error) {
    if (error.code === 'FEATURE_ENTITLEMENT_REQUIRED') return entitlements.entitlementResponse(res, error.entitlement);
    throw error;
  }
  const result = await service.createOrder({ therapist, client, packageId: plan._id, type: 'package', amount: plan.total_price_paise, description: plan.name });
  return res.status(201).json({ success: true, payment: { ...safe(result.payment), keyId: Razorpay.availability().keyId, clientInvoiceToken: result.clientInvoiceToken } });
}
async function verify(req, res) {
  const payment = await service.confirmOrder(req.body.razorpay_order_id, req.body.razorpay_payment_id, req.body.razorpay_signature);
  if (payment.status === 'captured') notificationService.paymentCaptured(payment).catch((error) => console.error('Payment notification failed:', error.message));
  return res.json({ success: true, payment: safe(payment) });
}
async function publicStatus(req, res) {
  const payment = await Payment.findOne({ razorpay_order_id: req.params.orderId }).populate('therapist_id', 'slug').populate('client_id', 'email');
  if (!payment || payment.client_id?.email !== String(req.query.email || '').trim().toLowerCase()) return res.status(404).json({ success: false, message: 'Payment not found.' });
  const updated = await service.syncStatus(payment);
  if (updated.status === 'captured') notificationService.paymentCaptured(updated).catch((error) => console.error('Payment notification failed:', error.message));
  return res.json({ success: true, payment: safe(updated) });
}
async function history(req, res) {
  const rows = await Payment.find({ therapist_id: req.therapistId }).populate('client_id', 'full_name email').sort({ createdAt: -1 }).limit(300).lean();
  return res.json({ success: true, payments: rows.map((p) => ({ ...safe(p), client: p.client_id, createdAt: p.createdAt })) });
}
async function configurePackages(req, res) {
  const items = req.body.packages;
  if (!Array.isArray(items) || items.length > 3 || items.some((item) => ![3, 6, 12].includes(item.sessionsCount) || !Number.isSafeInteger(item.totalPricePaise) || item.totalPricePaise < 100 || !Number.isInteger(item.validityDays) || item.validityDays < 1 || item.validityDays > 3650 || (item.name != null && (typeof item.name !== 'string' || item.name.trim().length < 2 || item.name.length > 100)))) return res.status(400).json({ success: false, message: 'Configure up to three packages with 3, 6 or 12 sessions, valid prices and validity.' });
  if (new Set(items.map((item) => item.sessionsCount)).size !== items.length) return res.status(400).json({ success: false, message: 'Each package size may be configured only once.' });
  const ids = items.map((item) => item.sessionsCount);
  await Package.updateMany({ therapist_id: req.therapistId, sessions_count: { $nin: ids } }, { $set: { active: false } });
  const packages = await Promise.all(items.map((item) => Package.findOneAndUpdate({ therapist_id: req.therapistId, sessions_count: item.sessionsCount }, { $set: { name: (item.name || `${item.sessionsCount} session package`).trim(), sessions_count: item.sessionsCount, total_price_paise: item.totalPricePaise, price_per_session_paise: Math.round(item.totalPricePaise / item.sessionsCount), validity_days: item.validityDays, currency: 'INR', active: item.active !== false } }, { new: true, upsert: true, runValidators: true })));
  return res.json({ success: true, packages });
}
async function listPackages(req, res) {
  const packages = await Package.find({ therapist_id: req.therapistId }).sort({ sessions_count: 1 }).lean();
  return res.json({ success: true, packages });
}
async function balances(req, res) {
  await ClientPackage.updateMany({ therapist_id: req.therapistId, status: 'active', expires_at: { $lte: new Date() } }, { $set: { status: 'expired' } });
  const packages = await ClientPackage.find({ therapist_id: req.therapistId }).populate('client_id', 'full_name email').populate('package_id', 'name').sort({ createdAt: -1 }).lean();
  return res.json({ success: true, packages });
}
async function assignPackage(req, res) {
  if (!mongoose.isValidObjectId(req.params.sessionId) || !mongoose.isValidObjectId(req.body.clientPackageId)) return res.status(400).json({ success: false, message: 'Invalid session or package balance.' });
  const session = await Session.findOne({ _id: req.params.sessionId, therapist_id: req.therapistId, status: 'booked' });
  if (!session || !session.client_id) return res.status(404).json({ success: false, message: 'Booked session not found.' });
  const balance = await ClientPackage.findOne({ _id: req.body.clientPackageId, therapist_id: req.therapistId, client_id: session.client_id, status: 'active', expires_at: { $gt: new Date() }, remaining_sessions: { $gt: 0 } });
  if (!balance) return res.status(409).json({ success: false, message: 'An active, unexpired package with remaining sessions for this client was not found.' });
  session.package_id = balance._id; await session.save();
  return res.json({ success: true, session });
}
async function completeSession(req, res) {
  if (!mongoose.isValidObjectId(req.params.sessionId)) return res.status(400).json({ success: false, message: 'Invalid session identifier.' });
  const session = await service.consumeSession(req.therapistId, req.params.sessionId);
  if (session.status === 'completed') notificationService.sessionCompleted(session).catch((error) => console.error('Session follow-up notification failed:', error.message));
  return res.json({ success: true, session });
}
async function invoice(req, res) {
  const payment = await Payment.findOne({ _id: req.params.id, therapist_id: req.therapistId, status: 'captured' }).populate('therapist_id').populate('client_id');
  if (!payment) return res.status(404).json({ success: false, message: 'Captured payment not found.' });
  return sendInvoice(res, payment);
}
async function clientInvoice(req, res) {
  const payment = await Payment.findOne({ razorpay_order_id: req.params.orderId, status: 'captured' }).select('+client_invoice_token_hash').populate('therapist_id').populate('client_id');
  const token = req.get('x-invoice-access-token') || '';
  const hash = crypto.createHash('sha256').update(token).digest();
  let stored; try { stored = Buffer.from(payment?.client_invoice_token_hash || '', 'hex'); } catch { stored = Buffer.alloc(0); }
  if (!payment || stored.length !== hash.length || !crypto.timingSafeEqual(stored, hash)) return res.status(404).json({ success: false, message: 'Captured payment not found.' });
  return sendInvoice(res, payment);
}
async function sendInvoice(res, p) {
  let PDFDocument;
  try { PDFDocument = require('pdfkit'); } catch { return res.status(503).json({ success: false, message: 'Invoice generation requires PDFKit. Install backend dependencies.' }); }
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${p.invoice_reference || 'invoice'}.pdf"`);
  const doc = new PDFDocument({ size: 'A4', margin: 54 }); doc.pipe(res);
  const therapist = p.therapist_id; const client = p.client_id; const money = (value) => `INR ${(value / 100).toFixed(2)}`;
  doc.fillColor('#344b3e').fontSize(20).text(therapist.practice_name || therapist.name, { width: 487 });
  doc.fontSize(10).fillColor('#737b74').text('TAX INVOICE', { align: 'right' });
  doc.moveDown(0.3); doc.x = 54;
  doc.moveDown(0.4).fontSize(10).fillColor('#526055').text(therapist.practice_address || 'Practice address not supplied');
  doc.text(`Invoice number: ${p.invoice_reference}`).text(`Invoice date: ${new Date(p.paid_at || p.createdAt).toLocaleDateString('en-IN')}`).text(`Status: Captured`);
  doc.moveDown().fontSize(12).fillColor('#344b3e').text('Bill to'); doc.fontSize(10).fillColor('#526055').text(client.full_name).text(client.email);
  doc.moveDown().fillColor('#344b3e').fontSize(12).text('Description'); doc.fontSize(10).fillColor('#526055').text(p.description || (p.type === 'package' ? 'Session package' : 'Therapy session'));
  doc.moveDown().moveTo(54, doc.y).lineTo(541, doc.y).strokeColor('#dce3da').stroke(); doc.moveDown(0.7);
  doc.text(`Gross amount: ${money(p.gross_amount_paise)}`).text(`Platform fee: ${money(p.platform_fee_paise)}`).text(`Net amount: ${money(p.net_amount_paise)}`);
  doc.moveDown().text(`GSTIN: ${therapist.gstin || 'Not supplied'}`).text(`GST rate: ${therapist.gst_rate_bps == null ? 'Not supplied' : `${(therapist.gst_rate_bps / 100).toFixed(2)}%`}`).text('GST amount: Not calculated (tax details not supplied)');
  doc.moveDown().text(`Razorpay transaction reference: ${p.gateway_transaction_id || p.razorpay_payment_id}`).text('Payment status: Captured');
  doc.end();
}
async function webhook(req, res) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ success: false, message: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
  if (!Buffer.isBuffer(req.body)) return res.status(400).json({ success: false, message: 'Webhook request body must be raw JSON bytes.' });
  const signature = req.get('x-razorpay-signature') || '';
  const expected = crypto.createHmac('sha256', secret).update(req.body).digest();
  let actual; try { actual = Buffer.from(signature, 'hex'); } catch { actual = Buffer.alloc(0); }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return res.status(400).json({ success: false, message: 'Invalid webhook signature.' });
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ success: false, message: 'Webhook body is not valid JSON.' }); }
  const entity = event.payload?.payment?.entity;
  if (!entity || !['payment.captured', 'payment.failed', 'payment.authorized'].includes(event.event)) return res.json({ success: true, ignored: true });
  const payment = await Payment.findOne({ razorpay_order_id: entity.order_id });
  if (!payment) return res.status(202).json({ success: true, ignored: true });
  if (entity.amount !== payment.gross_amount_paise || entity.currency !== payment.currency) return res.status(400).json({ success: false, message: 'Webhook payment does not match its local order.' });
  const eventId = req.get('x-razorpay-event-id') || crypto.createHash('sha256').update(`${event.event}:${entity.id}:${entity.status}`).digest('hex');
  const claim = await Payment.updateOne({ _id: payment._id, processed_webhook_events: { $ne: eventId } }, { $addToSet: { processed_webhook_events: eventId } });
  if (!claim.modifiedCount) return res.json({ success: true, duplicate: true });
  try {
    if (event.event === 'payment.captured') {
      const captured = await service.applyCaptured(payment, entity, 'webhook');
      notificationService.paymentCaptured(captured).catch((error) => console.error('Payment notification failed:', error.message));
    }
    else if (event.event === 'payment.authorized' && payment.status !== 'captured') { payment.status = 'authorized'; payment.razorpay_payment_id = entity.id; payment.status_history.push({ status: 'authorized', at: new Date(), source: 'webhook' }); await payment.save(); }
    else if (event.event === 'payment.failed' && payment.status !== 'captured') { payment.status = 'failed'; payment.razorpay_payment_id = entity.id; payment.failed_at = new Date(); payment.status_history.push({ status: 'failed', at: new Date(), source: 'webhook', note: entity.error_description || '' }); await payment.save(); }
  } catch (error) {
    await Payment.updateOne({ _id: payment._id }, { $pull: { processed_webhook_events: eventId } });
    throw error;
  }
  return res.json({ success: true });
}
module.exports = { assignPackage, balances, clientInvoice, completeSession, config, configurePackages, createPackageOrder, createSessionOrder, getPricing, history, invoice, listPackages, publicPlans, publicStatus, savePricing, verify, webhook };
