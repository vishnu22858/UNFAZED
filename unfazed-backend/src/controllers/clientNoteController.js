const SessionNote = require('../models/SessionNote');
const chat = require('../services/chatService');

async function sharedNotes(req, res) {
  if (req.chatRole !== 'client' || String(req.chatUserId) !== String(req.clientId) || !req.clientTherapistId) {
    return res.status(403).json({ success: false, message: 'Client conversation access is required.' });
  }
  const participants = await chat.authorize({
    role: 'client', userId: req.chatUserId, therapistId: req.clientTherapistId, clientId: req.chatUserId,
  });
  // The visibility predicate is applied in MongoDB; private notes never enter the result set.
  const rows = await SessionNote.find({
    therapist_id: participants.therapistId,
    client_id: participants.clientId,
    note_type: 'shared',
  }).select('_id content createdAt updatedAt').sort({ updatedAt: -1 }).lean();
  return res.json({
    success: true,
    notes: rows.map((note) => ({ id: String(note._id), content: note.content, createdAt: note.createdAt, updatedAt: note.updatedAt })),
  });
}

module.exports = { sharedNotes };
