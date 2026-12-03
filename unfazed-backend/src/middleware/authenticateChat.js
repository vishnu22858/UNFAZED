const chat = require('../services/chatService');
module.exports = function authenticateChat(req, res, next) {
  try {
    const auth = req.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : req.get('x-chat-access-token');
    const payload = chat.verifyAccess(token || '');
    req.chatRole = payload.role; req.chatUserId = payload.userId;
    if (payload.role === 'client') { req.clientId = payload.userId; req.clientTherapistId = payload.therapistId; }
    return next();
  } catch (error) { return res.status(error.status || 401).json({ success: false, message: error.message }); }
};
