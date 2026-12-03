const mongoose = require('mongoose');
const Therapist = require('../models/Therapist');
const Client = require('../models/Client');
const SubscriptionTierConfig = require('../models/SubscriptionTierConfig');

const DEFAULT_TIERS = [
  { tier_key: 'free', name: 'Free', description: 'Core practice tools', max_active_clients: 25, analytics_depth_months: 6, features: { analytics_access: true, detailed_analytics: false, shared_notes: false } },
  { tier_key: 'pro', name: 'Pro', description: 'More room for your practice', max_active_clients: 100, analytics_depth_months: 12, features: { analytics_access: true, detailed_analytics: true, shared_notes: true } },
  { tier_key: 'premium', name: 'Premium', description: 'All practice features', max_active_clients: null, analytics_depth_months: 36, features: { analytics_access: true, detailed_analytics: true, shared_notes: true } },
];

function blocked(featureKey, reason, extra = {}) {
  return { allowed: false, featureKey, reason, ...extra };
}

function serializeTier(tier) {
  if (!tier) return null;
  return {
    key: tier.tier_key, name: tier.name, description: tier.description,
    displayOrder: tier.display_order || 0,
    maxActiveClients: tier.max_active_clients,
    analyticsDepthMonths: tier.analytics_depth_months,
    features: tier.features instanceof Map ? Object.fromEntries(tier.features) : (tier.features || {}),
  };
}

async function listTiers() {
  const tiers = await SubscriptionTierConfig.find({ active: true }).sort({ display_order: 1, max_active_clients: 1 }).lean();
  return tiers.map(serializeTier);
}

async function seedDefaults() {
  for (const [display_order, tier] of DEFAULT_TIERS.entries()) {
    await SubscriptionTierConfig.updateOne({ tier_key: tier.tier_key }, { $setOnInsert: { ...tier, display_order } }, { upsert: true });
  }
}

async function canAccess(therapistId, featureKey, requestedValue, options = {}) {
  if (!mongoose.isValidObjectId(therapistId)) return blocked(featureKey, 'invalid_therapist');
  let therapistQuery = Therapist.findById(therapistId).select('subscription_tier_key');
  if (options.session) therapistQuery = therapistQuery.session(options.session);
  const therapist = await therapistQuery;
  if (!therapist) return blocked(featureKey, 'therapist_not_found');
  const tierKey = therapist.subscription_tier_key || 'free';
  let tierQuery = SubscriptionTierConfig.findOne({ tier_key: tierKey, active: true });
  if (options.session) tierQuery = tierQuery.session(options.session);
  const tierDoc = await tierQuery.lean();
  if (!tierDoc) return blocked(featureKey, 'tier_configuration_missing', { tierKey, currentTier: null, upgradeTiers: await listTiers() });
  const currentTier = serializeTier(tierDoc);
  if (featureKey === 'max_active_clients') {
    let countQuery = Client.countDocuments({ therapist_id: therapistId, status: 'active' });
    if (options.session) countQuery = countQuery.session(options.session);
    const current = await countQuery;
    const limit = tierDoc.max_active_clients;
    const allowed = limit == null || current < limit;
    return { allowed, featureKey, reason: allowed ? null : 'active_client_limit_reached', tierKey, currentTier, current, limit, upgradeTiers: allowed ? undefined : await listTiers() };
  }
  if (featureKey === 'analytics_depth_months') {
    const limit = tierDoc.analytics_depth_months;
    const allowed = requestedValue === undefined || (Number.isInteger(requestedValue) && requestedValue >= 1 && requestedValue <= limit);
    return { allowed, featureKey, reason: allowed ? null : 'analytics_depth_exceeded', tierKey, currentTier, requested: requestedValue, limit, upgradeTiers: allowed ? undefined : await listTiers() };
  }
  if (!Object.hasOwn(currentTier.features, featureKey)) {
    return blocked(featureKey, 'feature_not_configured', { tierKey, currentTier, upgradeTiers: await listTiers() });
  }
  const allowed = currentTier.features[featureKey] === true;
  return { allowed, featureKey, reason: allowed ? null : 'feature_not_included', tierKey, currentTier, upgradeTiers: allowed ? undefined : await listTiers() };
}

async function reserveActiveClientSlot(therapistId, session) {
  if (!session) throw new Error('Active-client capacity must be checked in a MongoDB transaction.');
  const lock = await Therapist.updateOne({ _id: therapistId }, { $inc: { active_client_cap_revision: 1 } }, { session });
  if (!lock.matchedCount) {
    const result = blocked('max_active_clients', 'therapist_not_found');
    throw entitlementError(result);
  }
  const result = await canAccess(therapistId, 'max_active_clients', undefined, { session });
  if (!result.allowed) throw entitlementError(result);
  return result;
}

function entitlementError(result) {
  const details = result.reason === 'active_client_limit_reached'
    ? `Your ${result.currentTier?.name || 'current'} tier allows ${result.limit} active clients. You currently have ${result.current}.`
    : result.reason === 'analytics_depth_exceeded'
      ? `Your ${result.currentTier?.name || 'current'} tier includes up to ${result.limit} months of analytics.`
      : result.reason === 'tier_configuration_missing'
        ? 'Your subscription tier is not configured. Please contact support.'
        : result.reason === 'therapist_not_found'
          ? 'The therapist account could not be found.'
          : `This feature is not included in your ${result.currentTier?.name || 'current'} tier.`;
  return Object.assign(new Error(details), { status: result.reason === 'therapist_not_found' ? 404 : 403, code: 'FEATURE_ENTITLEMENT_REQUIRED', entitlement: result, upgradeTiers: result.upgradeTiers || [] });
}

async function requireAccess(therapistId, featureKey) {
  const result = await canAccess(therapistId, featureKey);
  if (!result.allowed) throw entitlementError(result);
  return result;
}

function entitlementResponse(res, result) {
  const error = entitlementError(result);
  return res.status(error.status).json({ success: false, code: error.code, message: error.message, entitlement: result, upgradeTiers: result.upgradeTiers || [] });
}

module.exports = { DEFAULT_TIERS, canAccess, entitlementError, entitlementResponse, listTiers, requireAccess, reserveActiveClientSlot, seedDefaults, serializeTier };
