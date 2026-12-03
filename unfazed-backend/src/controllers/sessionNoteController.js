const mongoose = require('mongoose');
const SessionNote = require('../models/SessionNote');
const Client = require('../models/Client');
const Session = require('../models/Session');
const entitlements = require('../services/entitlementService');

const MAX_CONTENT_LENGTH = 10000;
const fail = (status, message) => Object.assign(new Error(message), { status });

function parseId(value, label) {
  if (!mongoose.isValidObjectId(value)) throw fail(400, `Invalid ${label} identifier.`);
  return value;
}

function noteInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Provide note details.');
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  const note_type = body.note_type;
  if (!content) throw fail(400, 'Note content cannot be empty.');
  if (content.length > MAX_CONTENT_LENGTH) throw fail(400, `Note content must be ${MAX_CONTENT_LENGTH} characters or fewer.`);
  if (!['private', 'shared'].includes(note_type)) throw fail(400, 'Note type must be private or shared.');
  if (!body.client_id) throw fail(400, 'Choose a client for this note.');
  return { content, note_type, client_id: parseId(body.client_id, 'client'), session_id: body.session_id ? parseId(body.session_id, 'session') : null };
}

async function validateAssociations(input, therapistId) {
  const client = await Client.findOne({ _id: input.client_id, therapist_id: therapistId }).select('_id');
  if (!client) throw fail(400, 'The selected client was not found in your practice.');
  if (input.session_id) {
    const session = await Session.findOne({ _id: input.session_id, therapist_id: therapistId, client_id: input.client_id }).select('_id');
    if (!session) throw fail(400, 'The selected appointment does not belong to this client and your practice.');
  }
}

async function list(req, res) {
  const filter = { therapist_id: req.therapistId };
  if (req.query.clientId) filter.client_id = parseId(req.query.clientId, 'client');
  const notes = await SessionNote.find(filter).sort({ updatedAt: -1 }).limit(500).populate('client_id', 'full_name email').populate('session_id', 'start_at_utc duration_minutes status').lean();
  return res.json({ success: true, notes });
}

async function create(req, res) {
  const input = noteInput(req.body);
  if (input.note_type === 'shared') {
    const result = await entitlements.canAccess(req.therapistId, 'shared_notes');
    if (!result.allowed) return entitlements.entitlementResponse(res, result);
  }
  await validateAssociations(input, req.therapistId);
  const note = await SessionNote.create({ ...input, therapist_id: req.therapistId });
  const populated = await SessionNote.findOne({ _id: note._id, therapist_id: req.therapistId }).populate('client_id', 'full_name email').populate('session_id', 'start_at_utc duration_minutes status');
  return res.status(201).json({ success: true, note: populated });
}

async function detail(req, res) {
  parseId(req.params.id, 'note');
  const note = await SessionNote.findOne({ _id: req.params.id, therapist_id: req.therapistId }).populate('client_id', 'full_name email').populate('session_id', 'start_at_utc duration_minutes status');
  if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
  return res.json({ success: true, note });
}

async function update(req, res) {
  parseId(req.params.id, 'note');
  const input = noteInput(req.body);
  if (input.note_type === 'shared') {
    const result = await entitlements.canAccess(req.therapistId, 'shared_notes');
    if (!result.allowed) return entitlements.entitlementResponse(res, result);
  }
  await validateAssociations(input, req.therapistId);
  const note = await SessionNote.findOneAndUpdate({ _id: req.params.id, therapist_id: req.therapistId }, { $set: input }, { new: true, runValidators: true }).populate('client_id', 'full_name email').populate('session_id', 'start_at_utc duration_minutes status');
  if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
  return res.json({ success: true, note });
}

async function remove(req, res) {
  parseId(req.params.id, 'note');
  const note = await SessionNote.findOneAndDelete({ _id: req.params.id, therapist_id: req.therapistId });
  if (!note) return res.status(404).json({ success: false, message: 'Note not found.' });
  return res.json({ success: true, message: 'Note deleted.' });
}

module.exports = { create, detail, list, remove, update, validateAssociations, noteInput };
