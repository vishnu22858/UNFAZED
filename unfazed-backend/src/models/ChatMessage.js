const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  sender_role: { type: String, enum: ['therapist', 'client'], required: true },
  sender_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  content: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
}, { timestamps: true });
schema.index({ therapist_id: 1, client_id: 1, createdAt: 1 });
module.exports = mongoose.model('ChatMessage', schema);
