const mongoose = require('mongoose');
const packageSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  sessions_count: { type: Number, enum: [3, 6, 12], required: true },
  price_per_session_paise: { type: Number, min: 0, required: true },
  total_price_paise: { type: Number, min: 0, required: true },
  currency: { type: String, default: 'INR', enum: ['INR'] },
  validity_days: { type: Number, min: 1, max: 3650, default: 365 },
  active: { type: Boolean, default: true },
}, { timestamps: true });
packageSchema.index({ therapist_id: 1, sessions_count: 1 }, { unique: true });
module.exports = mongoose.model('Package', packageSchema);
