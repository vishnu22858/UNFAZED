const mongoose = require('mongoose');
const intakeLinkSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', required: true },
  token_hash: { type: String, required: true, unique: true, select: false },
  expires_at: { type: Date, required: true },
  submitted_at: { type: Date, default: null },
}, { timestamps: true });
intakeLinkSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('IntakeLink', intakeLinkSchema);
