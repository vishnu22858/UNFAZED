const mongoose = require('mongoose');
const consentSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, index: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true, index: true },
  session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', required: true },
  statement: { type: String, required: true },
  consented: { type: Boolean, required: true, enum: [true] },
  consented_at: { type: Date, required: true, default: Date.now },
}, { timestamps: true });
module.exports = mongoose.model('Consent', consentSchema);
