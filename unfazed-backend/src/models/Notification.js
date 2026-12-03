const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  event_key: { type: String, required: true, unique: true },
  type: { type: String, enum: ['booking_confirmed', 'payment_captured', 'session_completed', 'session_reminder'], required: true },
  title: { type: String, required: true }, message: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
  therapist_read_at: Date, client_read_at: Date,
  provider_status: { type: String, enum: ['queued', 'logged', 'unavailable', 'failed'], default: 'queued' },
  provider_error: { type: String, default: '' },
}, { timestamps: true });
schema.index({ therapist_id: 1, createdAt: -1 });
schema.index({ client_id: 1, createdAt: -1 });
module.exports = mongoose.model('Notification', schema);
