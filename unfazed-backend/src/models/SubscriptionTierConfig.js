const mongoose = require('mongoose');

const subscriptionTierConfigSchema = new mongoose.Schema({
  tier_key: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9_-]+$/ },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, default: '', maxlength: 240 },
  max_active_clients: { type: Number, default: null, min: 1 },
  features: { type: Map, of: Boolean, default: () => ({}) },
  analytics_depth_months: { type: Number, default: 6, min: 1, max: 120 },
  active: { type: Boolean, default: true },
  display_order: { type: Number, default: 0 },
}, { timestamps: true });

subscriptionTierConfigSchema.index({ active: 1, display_order: 1 });
module.exports = mongoose.model('SubscriptionTierConfig', subscriptionTierConfigSchema);
