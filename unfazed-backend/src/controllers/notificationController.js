const service = require('../services/notificationService');
const chatService = require('../services/chatService');
async function list(req, res) {
  const auth = req.chatRole ? { role: req.chatRole, userId: req.chatUserId } : { role: 'therapist', userId: req.therapistId };
  const rows = await service.list(auth);
  return res.json({ success: true, notifications: rows.map((item) => ({ ...item, isRead: Boolean(auth.role === 'therapist' ? item.therapist_read_at : item.client_read_at) })) });
}
async function read(req, res) {
  const auth = req.chatRole ? { role: req.chatRole, userId: req.chatUserId } : { role: 'therapist', userId: req.therapistId };
  const result = await service.markRead({ ...auth, id: req.params.id });
  if (!result) return res.status(404).json({ success: false, message: 'Notification not found.' });
  return res.json({ success: true });
}
module.exports = { list, read };
