const mongoose = require('mongoose');

const sessionNoteSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', default: null },
  content: { type: String, required: true, trim: true, minlength: 1, maxlength: 10000 },
  note_type: { type: String, enum: ['private', 'shared'], required: true, default: 'private' },
}, { timestamps: true });

sessionNoteSchema.index({ therapist_id: 1, updatedAt: -1 });
sessionNoteSchema.index({ therapist_id: 1, client_id: 1, updatedAt: -1 });
sessionNoteSchema.index({ therapist_id: 1, session_id: 1 });

module.exports = mongoose.model('SessionNote', sessionNoteSchema);
