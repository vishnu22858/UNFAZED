const entitlements = require('../services/entitlementService');
async function tiers(_req, res) { return res.json({ success: true, tiers: await entitlements.listTiers() }); }
async function myEntitlements(req, res) {
  const results = await Promise.all(['max_active_clients', 'shared_notes', 'analytics_access', 'detailed_analytics', 'analytics_depth_months'].map((featureKey) => entitlements.canAccess(req.therapistId, featureKey)));
  return res.json({ success: true, entitlements: results });
}
module.exports = { myEntitlements, tiers };
