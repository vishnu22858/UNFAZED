const mongoose = require('mongoose');

const intakeSchema = new mongoose.Schema({
  presentingConcern: { type: String, default: '', maxlength: 3000, trim: true },
  helpRequested: { type: String, default: '', maxlength: 3000, trim: true },
  goals: { type: String, default: '', maxlength: 3000, trim: true },
  previousTherapy: { type: String, default: '', maxlength: 2000, trim: true },
  personalMedicalHistory: { type: String, default: '', maxlength: 4000, trim: true },
  additionalInformation: { type: String, default: '', maxlength: 3000, trim: true },
  completedAt: Date,
}, { _id: false });

const clientSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true },
  full_name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  phone: { type: String, default: '', trim: true, maxlength: 30 },
  date_of_birth: { type: Date, default: null },
  gender: { type: String, default: '', trim: true, maxlength: 60 },
  address: { type: String, default: '', trim: true, maxlength: 500 },
  tags: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
  status: { type: String, enum: ['active', 'inactive'], default: 'active', required: true },
  intake: { type: intakeSchema, default: () => ({}) },
  chat_renewal_token_hash: { type: String, default: null, select: false },
  chat_renewal_token_expires_at: { type: Date, default: null, select: false },
}, { timestamps: true });

clientSchema.index({ therapist_id: 1, email: 1 }, { unique: true, name: 'unique_client_email_per_therapist' });
clientSchema.index({ therapist_id: 1, full_name: 1 });
module.exports = mongoose.model('Client', clientSchema);
