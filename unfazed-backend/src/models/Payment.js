const mongoose = require('mongoose');
const paymentSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, index: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true, index: true },
  session_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', default: null, index: true },
  package_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Package', default: null },
  client_package_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ClientPackage', default: null },
  razorpay_order_id: { type: String, required: true, unique: true, index: true },
  razorpay_payment_id: { type: String, sparse: true, unique: true },
  gateway_transaction_id: { type: String, default: null },
  gross_amount_paise: { type: Number, required: true, min: 1 },
  platform_fee_paise: { type: Number, required: true, min: 0 },
  net_amount_paise: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR', enum: ['INR'] },
  status: { type: String, enum: ['created', 'pending', 'authorized', 'captured', 'failed', 'refunded'], default: 'created', index: true },
  type: { type: String, enum: ['single_session', 'package'], required: true },
  invoice_reference: { type: String, unique: true, sparse: true },
  client_invoice_token_hash: { type: String, select: false },
  description: { type: String, default: '' },
  status_history: [{ status: String, at: Date, source: String, note: String }],
  processed_webhook_events: { type: [String], default: [] },
  paid_at: Date,
  failed_at: Date,
  refunded_at: Date,
}, { timestamps: true });
paymentSchema.index({ therapist_id: 1, createdAt: -1 });
paymentSchema.index({ therapist_id: 1, client_id: 1, status: 1 });
module.exports = mongoose.model('Payment', paymentSchema);
