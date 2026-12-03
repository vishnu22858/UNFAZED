const entitlements = require('../services/entitlementService');

module.exports = (featureKey) => async (req, res, next) => {
  try {
    const result = await entitlements.canAccess(req.therapistId, featureKey);
    if (!result.allowed) return entitlements.entitlementResponse(res, result);
    req.entitlements ||= {};
    req.entitlements[featureKey] = result;
    return next();
  } catch (error) { return next(error); }
};
