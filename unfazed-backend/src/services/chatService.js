const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const crypto = require('crypto');
const Client = require('../models/Client');
const Session = require('../models/Session');
const ChatMessage = require('../models/ChatMessage');
const fail = (status, message) => Object.assign(new Error(message), { status });
const TOKEN_UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 };
function clientTokenTtl() {
  const configured = process.env.CLIENT_CHAT_TOKEN_TTL || '7d';
  const match = /^(\d+)(s|m|h|d)$/.exec(configured);
  const seconds = match ? Number(match[1]) * TOKEN_UNIT_SECONDS[match[2]] : 0;
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 30 * 86400) throw fail(503, 'Client chat token expiry configuration is invalid.');
  return seconds;
}
function renewalTokenTtlMs() {
  const seconds = Number(process.env.CLIENT_CHAT_RENEWAL_TOKEN_TTL_SECONDS || 900);
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 3600) throw fail(503, 'Client chat renewal expiry configuration is invalid.');
  return seconds * 1000;
}
function signClientAccess({ therapistId, clientId }) {
  if (!process.env.JWT_SECRET) throw fail(503, 'Chat authentication is unavailable.');
  return jwt.sign({ role: 'client', therapistId: String(therapistId), sub: String(clientId), scope: 'conversation' }, process.env.JWT_SECRET, { expiresIn: clientTokenTtl() });
}
function verifyAccess(token) {
  if (!process.env.JWT_SECRET) throw fail(503, 'Chat authentication is unavailable.');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); } catch { throw fail(401, 'Invalid or expired chat access token.'); }
  if (!payload.sub || !payload.therapistId || !['client', 'therapist'].includes(payload.role) || (payload.role === 'client' && payload.scope !== 'conversation')) throw fail(401, 'Invalid chat access token.');
  return { role: payload.role, userId: payload.sub, therapistId: payload.role === 'therapist' ? payload.sub : payload.therapistId };
}
async function issueRenewalCredential({ therapistId, clientId }) {
  const client = await Client.findOne({ _id: clientId, therapist_id: therapistId }).select('+chat_renewal_token_hash +chat_renewal_token_expires_at');
  const hasConversation = await Session.exists({ therapist_id: therapistId, client_id: clientId });
  if (!client || !hasConversation) throw fail(404, 'Client conversation not found.');
  const token = crypto.randomBytes(32).toString('base64url');
  client.chat_renewal_token_hash = crypto.createHash('sha256').update(token).digest('hex');
  client.chat_renewal_token_expires_at = new Date(Date.now() + renewalTokenTtlMs());
  await client.save();
  return { token, expiresAt: client.chat_renewal_token_expires_at };
}
async function renewClientAccess(token) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 256) throw fail(401, 'A valid, unused renewal credential is required.');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const client = await Client.findOne({ chat_renewal_token_hash: hash, chat_renewal_token_expires_at: { $gt: new Date() } }).select('+chat_renewal_token_hash +chat_renewal_token_expires_at');
  if (!client || !client.therapist_id) throw fail(401, 'A valid, unused renewal credential is required.');
  const hasConversation = await Session.exists({ therapist_id: client.therapist_id, client_id: client._id });
  if (!hasConversation) throw fail(403, 'Conversation access denied.');
  const consumed = await Client.findOneAndUpdate(
    { _id: client._id, therapist_id: client.therapist_id, chat_renewal_token_hash: hash, chat_renewal_token_expires_at: { $gt: new Date() } },
    { $unset: { chat_renewal_token_hash: 1, chat_renewal_token_expires_at: 1 } },
    { new: true },
  ).select('_id therapist_id');
  if (!consumed) throw fail(401, 'A valid, unused renewal credential is required.');
  return {
    chatAccessToken: signClientAccess({ therapistId: consumed.therapist_id, clientId: consumed._id }),
    therapistId: String(consumed.therapist_id), clientId: String(consumed._id),
  };
}
async function authorize({ role, userId, therapistId, clientId }) {
  if (!mongoose.isValidObjectId(therapistId) || !mongoose.isValidObjectId(clientId)) throw fail(400, 'Invalid conversation identifier.');
  if (role === 'therapist' && String(userId) !== String(therapistId)) throw fail(403, 'Conversation access denied.');
  if (role === 'client' && String(userId) !== String(clientId)) throw fail(403, 'Conversation access denied.');
  const [client, session] = await Promise.all([
    Client.findOne({ _id: clientId, therapist_id: therapistId }).select('_id'),
    Session.exists({ therapist_id: therapistId, client_id: clientId }),
  ]);
  if (!client || !session) throw fail(403, 'Conversation access denied.');
  return { therapistId: client.therapist_id || therapistId, clientId: client._id };
}
async function history(participants, before) {
  const filter = { therapist_id: participants.therapistId, client_id: participants.clientId };
  if (before && Number.isFinite(Date.parse(before))) filter.createdAt = { $lt: new Date(before) };
  return ChatMessage.find(filter).sort({ createdAt: -1 }).limit(100).lean().then((rows) => rows.reverse());
}
async function createMessage(participants, content, sender) {
  if (typeof content !== 'string' || !content.trim() || content.trim().length > 2000) throw fail(400, 'Messages must contain 1 to 2000 characters.');
  return ChatMessage.create({ therapist_id: participants.therapistId, client_id: participants.clientId, sender_role: sender.role, sender_id: sender.userId, content: content.trim() });
}
module.exports = { authorize, createMessage, history, issueRenewalCredential, renewClientAccess, signClientAccess, verifyAccess };
