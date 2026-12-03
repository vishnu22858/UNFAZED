const mongoose = require('mongoose');

const therapistSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  password_hash: { type: String, required: true, select: false },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  bio: { type: String, default: '', maxlength: 2000, trim: true },
  specializations: { type: [String], default: [] },
  languages: { type: [String], default: [] },
  profileImage: { type: String, default: '' },
  session_price_paise: { type: Number, default: 0, min: 0, max: 100000000 },
  currency: { type: String, default: 'INR', enum: ['INR'] },
  platform_fee_bps: { type: Number, default: 0, min: 0, max: 3000 },
  practice_name: { type: String, default: '', trim: true, maxlength: 120 },
  practice_address: { type: String, default: '', trim: true, maxlength: 500 },
  gstin: { type: String, default: '', trim: true, maxlength: 15 },
  gst_rate_bps: { type: Number, default: null, min: 0, max: 2800 },
  subscription_tier_key: { type: String, default: 'free', lowercase: true, trim: true, index: true },
  active_client_cap_revision: { type: Number, default: 0, select: false },
}, { timestamps: true });

therapistSchema.set('toJSON', {
  transform(_document, result) {
    delete result.password_hash;
    delete result.__v;
    return result;
  },
});

module.exports = mongoose.model('Therapist', therapistSchema);
