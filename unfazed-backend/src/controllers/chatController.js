const ChatMessage = require('../models/ChatMessage');
const service = require('../services/chatService');
async function history(req, res) {
  const { therapistId, clientId } = req.params;
  const participants = await service.authorize({ role: req.chatRole, userId: req.chatUserId, therapistId, clientId });
  return res.json({ success: true, messages: await service.history(participants, req.query.before) });
}
async function send(req, res) {
  const { therapistId, clientId } = req.params;
  const participants = await service.authorize({ role: req.chatRole, userId: req.chatUserId, therapistId, clientId });
  const recent = await ChatMessage.countDocuments({ therapist_id: therapistId, client_id: clientId, sender_id: req.chatUserId, createdAt: { $gt: new Date(Date.now() - 60_000) } });
  if (recent >= 20) return res.status(429).json({ success: false, message: 'Please wait before sending more messages.' });
  const message = await service.createMessage(participants, req.body.content, { role: req.chatRole, userId: req.chatUserId });
  const io = req.app.get('io');
  io?.to(`conversation:${therapistId}:${clientId}`).emit('chat:message', message);
  return res.status(201).json({ success: true, message });
}
async function issueRenewal(req, res) {
  const { therapistId, clientId } = req.params;
  await service.authorize({ role: 'therapist', userId: req.therapistId, therapistId, clientId });
  const renewal = await service.issueRenewalCredential({ therapistId, clientId });
  return res.json({ success: true, renewalToken: renewal.token, expiresAt: renewal.expiresAt });
}
async function renew(req, res) {
  const renewed = await service.renewClientAccess(req.body?.renewalToken);
  return res.json({ success: true, ...renewed });
}
module.exports = { history, issueRenewal, renew, send };
