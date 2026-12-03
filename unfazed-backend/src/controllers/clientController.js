const mongoose = require('mongoose');
const crypto = require('crypto');
const Client = require('../models/Client');
const Session = require('../models/Session');
const Consent = require('../models/Consent');
const IntakeLink = require('../models/IntakeLink');
const Payment = require('../models/Payment');
const { signClientAccess } = require('../services/chatService');
const { serializeClientPayments } = require('../utils/clientPaymentHistory');
const entitlements = require('../services/entitlementService');

const CONSENT_STATEMENT = 'I consent to the therapist collecting and using the information I provide here to support my care and to contact me about my appointment.';
const fail = (status, message) => Object.assign(new Error(message), { status });
function cleanText(value, max) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
function ownClient(id, therapistId) {
  if (!mongoose.isValidObjectId(id)) throw fail(400, 'Invalid client identifier.');
  return Client.findOne({ _id: id, therapist_id: therapistId });
}

async function list(req, res) {
  const filter = { therapist_id: req.therapistId };
  if (req.query.status && ['active', 'inactive'].includes(req.query.status)) filter.status = req.query.status;
  if (req.query.status && !['active', 'inactive'].includes(req.query.status)) return res.status(400).json({ success: false, message: 'Invalid client status.' });
  if (req.query.search) {
    const search = cleanText(req.query.search, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ full_name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }];
  }
  const clients = await Client.find(filter).select('-__v').sort({ full_name: 1 }).limit(500).lean();
  const ids = clients.map((c) => c._id);
  const sessions = ids.length ? await Session.aggregate([
    { $match: { therapist_id: new mongoose.Types.ObjectId(req.therapistId), $or: [{ client_id: { $in: ids } }, { client_email: { $in: clients.map((c) => c.email) } }] } },
    { $group: { _id: { $ifNull: ['$client_id', '$client_email'] }, lastSession: { $max: '$start_at_utc' } } },
  ]) : [];
  const lastByKey = new Map(sessions.map((s) => [String(s._id), s.lastSession]));
  const rows = clients.map((c) => ({ ...c, last_session: lastByKey.get(String(c._id)) || lastByKey.get(c.email) || null }));
  if (req.query.sort === 'lastSession') rows.sort((a, b) => (b.last_session || 0) - (a.last_session || 0));
  return res.json({ success: true, clients: rows });
}
async function detail(req, res) {
  const client = await ownClient(req.params.id, req.therapistId);
  if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });
  const [sessions, consents, payments] = await Promise.all([
    Session.find({ therapist_id: req.therapistId, $or: [{ client_id: client._id }, { client_email: client.email }] }).select('session_date start_time end_time start_at_utc end_at_utc duration_minutes status').sort({ start_at_utc: -1 }).limit(100).lean(),
    Consent.find({ therapist_id: req.therapistId, client_id: client._id }).select('statement consented consented_at session_id').sort({ consented_at: -1 }).lean(),
    Payment.find({ therapist_id: req.therapistId, client_id: client._id }).sort({ paid_at: -1, createdAt: -1 }).limit(200).populate({ path: 'session_id', select: 'start_at_utc duration_minutes status', match: { therapist_id: req.therapistId, client_id: client._id } }).populate({ path: 'package_id', select: 'name sessions_count', match: { therapist_id: req.therapistId } }).lean(),
  ]);
  return res.json({ success: true, client: client.toObject(), sessions, consents, paymentHistory: serializeClientPayments(payments), clinicalNotes: [] });
}
async function update(req, res) {
  const allowed = ['full_name', 'email', 'phone', 'date_of_birth', 'gender', 'address', 'tags', 'status'];
  const updates = {};
  for (const key of allowed) if (req.body[key] !== undefined) updates[key] = req.body[key];
  if (updates.email) updates.email = String(updates.email).trim().toLowerCase();
  if (updates.full_name) updates.full_name = cleanText(updates.full_name, 100);
  if (updates.tags && (!Array.isArray(updates.tags) || updates.tags.length > 20)) return res.status(400).json({ success: false, message: 'Tags must be a list of up to 20 items.' });
  const session = await mongoose.startSession();
  let client;
  try {
    await session.withTransaction(async () => {
      const current = await Client.findOne({ _id: req.params.id, therapist_id: req.therapistId }).session(session);
      if (!current) return;
      if (updates.status === 'active' && current.status === 'inactive') await entitlements.reserveActiveClientSlot(req.therapistId, session);
      Object.assign(current, updates);
      await current.save({ session });
      client = current;
    });
  } catch (error) {
    if (error.code === 'FEATURE_ENTITLEMENT_REQUIRED') return entitlements.entitlementResponse(res, error.entitlement);
    throw error;
  } finally { await session.endSession(); }
  if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });
  return res.json({ success: true, client: client.toObject() });
}
async function create(req, res) {
  const fullName = cleanText(req.body.full_name, 100);
  const email = cleanText(req.body.email, 254).toLowerCase();
  if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: 'Enter a client name and valid email address.' });
  const session = await mongoose.startSession();
  let client;
  try {
    await session.withTransaction(async () => {
      const existing = await Client.findOne({ therapist_id: req.therapistId, email }).session(session);
      if (existing) throw Object.assign(new Error('A client with this email already exists.'), { status: 409 });
      await entitlements.reserveActiveClientSlot(req.therapistId, session);
      [client] = await Client.create([{ therapist_id: req.therapistId, full_name: fullName, email, phone: cleanText(req.body.phone, 30), status: 'active' }], { session });
    });
  } catch (error) {
    if (error.code === 'FEATURE_ENTITLEMENT_REQUIRED') return entitlements.entitlementResponse(res, error.entitlement);
    throw error;
  } finally { await session.endSession(); }
  return res.status(201).json({ success: true, client });
}
async function sessions(req, res) {
  const client = await ownClient(req.params.id, req.therapistId);
  if (!client) return res.status(404).json({ success: false, message: 'Client not found.' });
  const rows = await Session.find({ therapist_id: req.therapistId, $or: [{ client_id: client._id }, { client_email: client.email }] }).select('-__v').sort({ start_at_utc: -1 }).limit(100).lean();
  return res.json({ success: true, sessions: rows });
}
async function consentHistory(req, res) {
  if (!await ownClient(req.params.id, req.therapistId)) return res.status(404).json({ success: false, message: 'Client not found.' });
  const consents = await Consent.find({ therapist_id: req.therapistId, client_id: req.params.id }).select('statement consented consented_at session_id').sort({ consented_at: -1 }).lean();
  return res.json({ success: true, consents });
}
async function validateIntake(req, res) {
  const hash = crypto.createHash('sha256').update(req.params.token).digest('hex');
  const link = await IntakeLink.findOne({ token_hash: hash, expires_at: { $gt: new Date() }, submitted_at: null }).populate('therapist_id', 'name').select('+token_hash');
  if (!link) return res.status(404).json({ success: false, message: 'This intake link is invalid, expired, or already used.' });
  if (!link.therapist_id) return res.status(404).json({ success: false, message: 'This intake link is invalid, expired, or already used.' });
  const client = await Client.findOne({ _id: link.client_id, therapist_id: link.therapist_id._id }).select('full_name');
  if (!client) return res.status(404).json({ success: false, message: 'This intake link is invalid, expired, or already used.' });
  return res.json({ success: true, therapistName: link.therapist_id.name, clientName: client.full_name });
}
async function submitIntake(req, res) {
  if (req.body.consent !== true) return res.status(400).json({ success: false, message: 'Please provide consent before submitting.' });
  const hash = crypto.createHash('sha256').update(req.params.token).digest('hex');
  const session = await mongoose.startSession();
  let alreadySubmitted = false;
  try {
    await session.withTransaction(async () => {
      const link = await IntakeLink.findOne({ token_hash: hash }).select('+token_hash').session(session);
      if (link?.submitted_at) { alreadySubmitted = true; return; }
      if (!link || link.expires_at <= new Date()) throw fail(404, 'This intake link is invalid, expired, or already used.');
      const body = req.body;
      const fullName = cleanText(body.fullName, 100);
      const email = cleanText(body.email, 254).toLowerCase();
      if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Enter a valid full name and email address.');
      const dob = body.dateOfBirth ? new Date(body.dateOfBirth) : null;
      if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth) || !Number.isFinite(dob.getTime()) || dob.toISOString().slice(0, 10) !== body.dateOfBirth || dob > new Date())) throw fail(400, 'Enter a valid date of birth.');
      const presentingConcern = cleanText(body.presentingConcern, 3000);
      const helpRequested = cleanText(body.helpRequested, 3000);
      const goals = cleanText(body.goals, 3000);
      if (!presentingConcern || !helpRequested || !goals) throw fail(400, 'Complete the presenting concern, help requested, and goals fields.');
      const client = await Client.findOne({ _id: link.client_id, therapist_id: link.therapist_id }).session(session);
      if (!client || email !== client.email) throw fail(400, 'Use the email address associated with your appointment.');
      client.full_name = fullName; client.phone = cleanText(body.phone, 30); client.date_of_birth = dob;
      client.gender = cleanText(body.gender, 60); client.address = cleanText(body.address, 500);
      client.intake = {
        presentingConcern, helpRequested, goals, previousTherapy: cleanText(body.previousTherapy, 2000),
        personalMedicalHistory: cleanText(body.personalMedicalHistory, 4000), additionalInformation: cleanText(body.additionalInformation, 3000), completedAt: new Date(),
      };
      await client.save({ session });
      await Consent.create([{ therapist_id: link.therapist_id, client_id: link.client_id, session_id: link.session_id, statement: CONSENT_STATEMENT, consented: true, consented_at: new Date() }], { session });
      link.submitted_at = new Date(); await link.save({ session });
    });
  } finally { await session.endSession(); }
  const submittedLink = alreadySubmitted ? null : await IntakeLink.findOne({ token_hash: hash }).select('therapist_id client_id');
  const chatAccessToken = submittedLink ? signClientAccess({ therapistId: submittedLink.therapist_id, clientId: submittedLink.client_id }) : null;
  if (alreadySubmitted) return res.json({ success: true, message: 'Your intake and consent have already been received.' });
  return res.json({ success: true, message: 'Your intake and consent have been received.', chatAccessToken, therapistId: submittedLink?.therapist_id, clientId: submittedLink?.client_id });
}
module.exports = { consentHistory, create, detail, list, sessions, submitIntake, update, validateIntake };
