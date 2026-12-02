const mongoose = require('mongoose');
const clientPackageSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, index: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true, index: true },
  package_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Package', required: true },
  payment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true, unique: true },
  total_sessions: { type: Number, required: true, min: 1 },
  used_sessions: { type: Number, default: 0, min: 0 },
  remaining_sessions: { type: Number, required: true, min: 0 },
  purchased_at: { type: Date, default: Date.now },
  expires_at: { type: Date, required: true, index: true },
  status: { type: String, enum: ['active', 'exhausted', 'expired'], default: 'active' },
}, { timestamps: true });
clientPackageSchema.index({ therapist_id: 1, client_id: 1, status: 1 });
module.exports = mongoose.model('ClientPackage', clientPackageSchema);
