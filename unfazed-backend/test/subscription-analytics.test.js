const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Therapist = require('../src/models/Therapist');
const Client = require('../src/models/Client');
const Payment = require('../src/models/Payment');
const Session = require('../src/models/Session');
const SubscriptionTierConfig = require('../src/models/SubscriptionTierConfig');
const entitlementService = require('../src/services/entitlementService');
const analyticsController = require('../src/controllers/analyticsController');
const clientController = require('../src/controllers/clientController');
const sessionNoteController = require('../src/controllers/sessionNoteController');

const therapistId = new mongoose.Types.ObjectId();
const otherTherapistId = new mongoose.Types.ObjectId();
const response = () => ({ statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const selected = (value) => ({ select: async () => value });
function tierDoc(key, features = {}, cap = 2, depth = 6) { return { tier_key: key, name: key, description: '', max_active_clients: cap, analytics_depth_months: depth, features, active: true }; }

test('tier configuration schema validates configurable limits and flags', () => {
  const tier = new SubscriptionTierConfig({ tier_key: 'clinic_plan', name: 'Clinic Plan', max_active_clients: 15, analytics_depth_months: 9, features: { analytics_access: true } });
  assert.equal(tier.validateSync(), undefined);
  assert.ok(tier.schema.indexes().some(([fields]) => fields.active && fields.display_order));
});

test('tier seed is idempotent and preserves existing administrator configuration', async (t) => {
  const oldUpdate = SubscriptionTierConfig.updateOne;
  t.after(() => { SubscriptionTierConfig.updateOne = oldUpdate; });
  const inserted = [];
  SubscriptionTierConfig.updateOne = async (filter, update, options) => { inserted.push({ filter, update, options }); };
  await entitlementService.seedDefaults(); await entitlementService.seedDefaults();
  assert.equal(inserted.length, 6); assert.ok(inserted.every((row) => row.update.$setOnInsert && row.options.upsert));
  assert.deepEqual(inserted.slice(0, 3).map((row) => row.filter.tier_key), ['free', 'pro', 'premium']);
});

test('tier retrieval exposes current configurable records', async (t) => {
  const oldFind = SubscriptionTierConfig.find; t.after(() => { SubscriptionTierConfig.find = oldFind; });
  const rows = [tierDoc('pro', { shared_notes: true })];
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => rows });
  const tiers = await entitlementService.listTiers();
  assert.equal(tiers[0].key, 'pro'); assert.equal(tiers[0].features.shared_notes, true);
});

test('canAccess allows configured features and blocks features not in the tier', async (t) => {
  const oldTherapist = Therapist.findById; const oldConfig = SubscriptionTierConfig.findOne; const oldList = SubscriptionTierConfig.find; const oldCount = Client.countDocuments;
  t.after(() => { Therapist.findById = oldTherapist; SubscriptionTierConfig.findOne = oldConfig; SubscriptionTierConfig.find = oldList; Client.countDocuments = oldCount; });
  let tier = tierDoc('pro', { shared_notes: true, detailed_analytics: true }, 8, 12);
  Therapist.findById = () => selected({ subscription_tier_key: 'pro' }); SubscriptionTierConfig.findOne = () => ({ lean: async () => tier });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [tier] });
  Client.countDocuments = async () => 4;
  assert.equal((await entitlementService.canAccess(therapistId, 'shared_notes')).allowed, true);
  assert.equal((await entitlementService.canAccess(therapistId, 'detailed_analytics')).allowed, true);
  assert.equal((await entitlementService.canAccess(therapistId, 'analytics_depth_months', 12)).allowed, true);
  assert.equal((await entitlementService.canAccess(therapistId, 'analytics_depth_months', 13)).reason, 'analytics_depth_exceeded');
  tier = tierDoc('free', { shared_notes: false, detailed_analytics: false }, 8, 6);
  assert.equal((await entitlementService.canAccess(therapistId, 'shared_notes')).reason, 'feature_not_included');
  assert.equal((await entitlementService.canAccess(therapistId, 'detailed_analytics')).allowed, false);
});

test('analytics depth uses the configured maximum for 3- and 12-month tiers', async (t) => {
  const oldTherapist = Therapist.findById; const oldConfig = SubscriptionTierConfig.findOne; const oldList = SubscriptionTierConfig.find;
  t.after(() => { Therapist.findById = oldTherapist; SubscriptionTierConfig.findOne = oldConfig; SubscriptionTierConfig.find = oldList; });
  let tier = tierDoc('three_month', { analytics_access: true }, 5, 3);
  Therapist.findById = () => selected({ subscription_tier_key: tier.tier_key });
  SubscriptionTierConfig.findOne = () => ({ lean: async () => tier });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [tierDoc('pro', { analytics_access: true }, 10, 12)] });
  assert.equal((await entitlementService.canAccess(therapistId, 'analytics_depth_months', 2)).allowed, true);
  assert.equal((await entitlementService.canAccess(therapistId, 'analytics_depth_months', 3)).allowed, true);
  const fourMonths = await entitlementService.canAccess(therapistId, 'analytics_depth_months', 4);
  assert.equal(fourMonths.allowed, false); assert.equal(fourMonths.limit, 3);
  tier = tierDoc('twelve_month', { analytics_access: true, detailed_analytics: true }, 20, 12);
  Therapist.findById = () => selected({ subscription_tier_key: tier.tier_key });
  assert.equal((await entitlementService.canAccess(therapistId, 'analytics_depth_months', 12)).allowed, true);
});

test('invalid or missing analytics depth configuration fails closed with structured access result', async (t) => {
  const oldTherapist = Therapist.findById; const oldConfig = SubscriptionTierConfig.findOne; const oldList = SubscriptionTierConfig.find;
  t.after(() => { Therapist.findById = oldTherapist; SubscriptionTierConfig.findOne = oldConfig; SubscriptionTierConfig.find = oldList; });
  Therapist.findById = () => selected({ subscription_tier_key: 'broken' });
  SubscriptionTierConfig.findOne = () => ({ lean: async () => tierDoc('broken', { analytics_access: true }, 5, null) });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [] });
  const invalid = await entitlementService.canAccess(therapistId, 'analytics_depth_months', 2);
  assert.equal(invalid.allowed, false); assert.equal(invalid.reason, 'analytics_depth_exceeded');
  SubscriptionTierConfig.findOne = () => ({ lean: async () => null });
  const missing = await entitlementService.canAccess(therapistId, 'analytics_depth_months', 2);
  assert.equal(missing.allowed, false); assert.equal(missing.reason, 'tier_configuration_missing');
});

test('active-client slot transactions serialize simultaneous cap checks', async (t) => {
  const oldStart = mongoose.startSession; const oldUpdate = Therapist.updateOne; const oldFindById = Therapist.findById;
  const oldTier = SubscriptionTierConfig.findOne; const oldTierList = SubscriptionTierConfig.find; const oldCount = Client.countDocuments;
  t.after(() => { mongoose.startSession = oldStart; Therapist.updateOne = oldUpdate; Therapist.findById = oldFindById; SubscriptionTierConfig.findOne = oldTier; SubscriptionTierConfig.find = oldTierList; Client.countDocuments = oldCount; });
  let active = 0; let queue = Promise.resolve(); let revision = 0;
  mongoose.startSession = async () => ({
    release: null,
    async withTransaction(work) { try { await work(); } finally { this.release?.(); } },
    async endSession() {},
  });
  Therapist.updateOne = async (_filter, update, options) => {
    const previous = queue; let unlock;
    queue = new Promise((resolve) => { unlock = resolve; });
    await previous;
    options.session.release = unlock;
    revision += update.$inc.active_client_cap_revision;
    return { matchedCount: 1 };
  };
  Therapist.findById = () => ({ select() { return this; }, session() { return this; }, then(resolve) { resolve({ subscription_tier_key: 'one' }); } });
  SubscriptionTierConfig.findOne = () => ({ session() { return this; }, lean: async () => tierDoc('one', {}, 1, 3) });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [tierDoc('pro', {}, 10, 12)] });
  Client.countDocuments = () => ({ session() { return this; }, then(resolve) { resolve(active); } });
  const attempt = async () => {
    const session = await mongoose.startSession();
    try { await session.withTransaction(async () => { await entitlementService.reserveActiveClientSlot(therapistId, session); active += 1; }); return 'created'; }
    catch (error) { return error.code; }
    finally { await session.endSession(); }
  };
  const results = await Promise.all([attempt(), attempt()]);
  assert.equal(results.filter((value) => value === 'created').length, 1);
  assert.equal(results.filter((value) => value === 'FEATURE_ENTITLEMENT_REQUIRED').length, 1);
  assert.equal(active, 1); assert.equal(revision, 2);
});

test('active-client cap blocks new activations without changing existing records', async (t) => {
  const oldTherapist = Therapist.findById; const oldConfig = SubscriptionTierConfig.findOne; const oldList = SubscriptionTierConfig.find; const oldCount = Client.countDocuments;
  t.after(() => { Therapist.findById = oldTherapist; SubscriptionTierConfig.findOne = oldConfig; SubscriptionTierConfig.find = oldList; Client.countDocuments = oldCount; });
  Therapist.findById = () => selected({ subscription_tier_key: 'free' });
  SubscriptionTierConfig.findOne = () => ({ lean: async () => tierDoc('free', {}, 2) });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [tierDoc('pro', {}, 10)] });
  let countFilter; Client.countDocuments = async (filter) => { countFilter = filter; return 2; };
  const result = await entitlementService.canAccess(therapistId, 'max_active_clients');
  assert.equal(result.allowed, false); assert.equal(result.limit, 2); assert.equal(result.current, 2);
  assert.equal(String(countFilter.therapist_id), String(therapistId)); assert.equal(countFilter.status, 'active');
});

test('missing therapist or tier configuration fails closed', async (t) => {
  const oldTherapist = Therapist.findById; const oldConfig = SubscriptionTierConfig.findOne; const oldList = SubscriptionTierConfig.find;
  t.after(() => { Therapist.findById = oldTherapist; SubscriptionTierConfig.findOne = oldConfig; SubscriptionTierConfig.find = oldList; });
  Therapist.findById = () => selected(null);
  assert.equal((await entitlementService.canAccess(therapistId, 'shared_notes')).reason, 'therapist_not_found');
  Therapist.findById = () => selected({ subscription_tier_key: 'deleted-tier' });
  SubscriptionTierConfig.findOne = () => ({ lean: async () => null });
  SubscriptionTierConfig.find = () => ({ sort() { return this; }, lean: async () => [] });
  const missing = await entitlementService.canAccess(therapistId, 'shared_notes');
  assert.equal(missing.allowed, false); assert.equal(missing.reason, 'tier_configuration_missing');
});

test('client creation receives a structured upgrade response when its cap is reached', async (t) => {
  const oldClient = Client.findOne; const oldStart = mongoose.startSession; const oldReserve = entitlementService.reserveActiveClientSlot;
  t.after(() => { Client.findOne = oldClient; mongoose.startSession = oldStart; entitlementService.reserveActiveClientSlot = oldReserve; });
  Client.findOne = () => ({ session: async () => null });
  mongoose.startSession = async () => ({ withTransaction: async (work) => work(), endSession: async () => {} });
  const blocked = { allowed: false, featureKey: 'max_active_clients', reason: 'active_client_limit_reached', tierKey: 'free', currentTier: { name: 'Free' }, limit: 1, current: 1, upgradeTiers: [{ key: 'pro', name: 'Pro', maxActiveClients: 10 }] };
  entitlementService.reserveActiveClientSlot = async () => { throw entitlementService.entitlementError(blocked); };
  const res = response();
  await clientController.create({ therapistId, body: { full_name: 'Test Client', email: 'test@example.com' } }, res);
  assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'FEATURE_ENTITLEMENT_REQUIRED'); assert.equal(res.body.entitlement.featureKey, 'max_active_clients'); assert.equal(res.body.upgradeTiers[0].key, 'pro');
});

test('shared clinical note write is blocked with upgrade details on tiers without that feature', async (t) => {
  const oldAccess = entitlementService.canAccess; t.after(() => { entitlementService.canAccess = oldAccess; });
  entitlementService.canAccess = async () => ({ allowed: false, featureKey: 'shared_notes', reason: 'feature_not_included', tierKey: 'free', currentTier: { name: 'Free', displayOrder: 0 }, upgradeTiers: [{ key: 'pro', name: 'Pro', displayOrder: 1 }] });
  const res = response();
  await sessionNoteController.create({ therapistId, body: { client_id: new mongoose.Types.ObjectId().toString(), content: 'Shared note', note_type: 'shared' } }, res);
  assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'FEATURE_ENTITLEMENT_REQUIRED'); assert.equal(res.body.entitlement.featureKey, 'shared_notes'); assert.equal(res.body.upgradeTiers[0].name, 'Pro');
});

test('analytics aggregates are therapist-scoped and exclude non-captured payments and cancelled sessions', async (t) => {
  const oldPayment = Payment.aggregate; const oldClient = Client.aggregate; const oldSession = Session.aggregate; const oldAccess = entitlementService.canAccess;
  t.after(() => { Payment.aggregate = oldPayment; Client.aggregate = oldClient; Session.aggregate = oldSession; entitlementService.canAccess = oldAccess; });
  const captured = []; const clients = []; const sessions = [];
  Payment.aggregate = async (pipeline) => { captured.push(pipeline); return []; };
  Client.aggregate = async (pipeline) => { clients.push(pipeline); return []; };
  Session.aggregate = async (pipeline) => { sessions.push(pipeline); return []; };
  entitlementService.canAccess = async (_id, key) => ({ allowed: true, featureKey: key });
  const res = response();
  await analyticsController.dashboard({ therapistId, query: { months: '6' }, body: { therapistId: otherTherapistId } }, res);
  const expectedId = new mongoose.Types.ObjectId(String(therapistId));
  assert.equal(String(captured[0][0].$match.therapist_id), String(expectedId));
  assert.equal(captured[0][0].$match.status, 'captured');
  assert.equal(String(clients[0][0].$match.therapist_id), String(expectedId)); assert.equal(clients[0][0].$match.status, 'active');
  assert.equal(String(sessions[0][0].$match.therapist_id), String(expectedId));
  assert.deepEqual(sessions[0][0].$match.status.$in, ['completed', 'no_show']);
  assert.equal(res.body.analytics.activeClients, 0); assert.equal(res.body.analytics.noShowRate, 0); assert.equal(res.body.analytics.revenueTrend.length, 6);
  assert.ok(res.body.analytics.revenueTrend.every((row) => row.revenuePaise === 0));
});

test('analytics route enforces each requested month count against configured depth', async (t) => {
  const oldPayment = Payment.aggregate; const oldClient = Client.aggregate; const oldSession = Session.aggregate; const oldAccess = entitlementService.canAccess;
  t.after(() => { Payment.aggregate = oldPayment; Client.aggregate = oldClient; Session.aggregate = oldSession; entitlementService.canAccess = oldAccess; });
  Payment.aggregate = Client.aggregate = Session.aggregate = async () => [];
  let limit = 3;
  entitlementService.canAccess = async (_id, featureKey, requested) => {
    if (featureKey === 'analytics_access' || featureKey === 'detailed_analytics') return { allowed: true, featureKey };
    return { allowed: requested === undefined || requested <= limit, featureKey, reason: requested > limit ? 'analytics_depth_exceeded' : null, limit, requested, currentTier: { name: 'Configured' }, upgradeTiers: [{ key: 'pro', name: 'Pro', analyticsDepthMonths: 12 }] };
  };
  for (const months of [2, 3]) { const res = response(); await analyticsController.dashboard({ therapistId, query: { months: String(months) } }, res); assert.equal(res.statusCode, 200); assert.equal(res.body.analytics.rangeMonths, months); }
  const denied = response(); await analyticsController.dashboard({ therapistId, query: { months: '4' } }, denied);
  assert.equal(denied.statusCode, 403); assert.equal(denied.body.code, 'FEATURE_ENTITLEMENT_REQUIRED'); assert.equal(denied.body.entitlement.limit, 3);
  limit = 12;
  const twelve = response(); await analyticsController.dashboard({ therapistId, query: { months: '12' } }, twelve);
  assert.equal(twelve.statusCode, 200); assert.equal(twelve.body.analytics.rangeMonths, 12);
});

test('analytics range fails closed for missing or invalid tier configuration', async (t) => {
  const oldAccess = entitlementService.canAccess; t.after(() => { entitlementService.canAccess = oldAccess; });
  for (const reason of ['tier_configuration_missing', 'analytics_depth_exceeded']) {
    entitlementService.canAccess = async (_id, key) => key === 'analytics_access'
      ? { allowed: true, featureKey: key }
      : { allowed: false, featureKey: key, reason, limit: null, upgradeTiers: [] };
    const res = response(); await analyticsController.dashboard({ therapistId, query: { months: '2' } }, res);
    assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'FEATURE_ENTITLEMENT_REQUIRED'); assert.equal(res.body.entitlement.reason, reason);
  }
});

test('analytics default range is capped to a tier depth below six months', async (t) => {
  const oldPayment = Payment.aggregate; const oldClient = Client.aggregate; const oldSession = Session.aggregate; const oldAccess = entitlementService.canAccess;
  t.after(() => { Payment.aggregate = oldPayment; Client.aggregate = oldClient; Session.aggregate = oldSession; entitlementService.canAccess = oldAccess; });
  Payment.aggregate = Client.aggregate = Session.aggregate = async () => [];
  entitlementService.canAccess = async (_id, featureKey, requested) => featureKey === 'analytics_depth_months'
    ? { allowed: true, featureKey, requested, limit: 3 }
    : { allowed: true, featureKey };
  const res = response(); await analyticsController.dashboard({ therapistId, query: {} }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.analytics.rangeMonths, 3);
});

test('detailed analytics denial returns the upgrade-prompt API shape', async (t) => {
  const oldAccess = entitlementService.canAccess; t.after(() => { entitlementService.canAccess = oldAccess; });
  entitlementService.canAccess = async (_id, featureKey) => featureKey === 'detailed_analytics'
    ? { allowed: false, featureKey, reason: 'feature_not_included', tierKey: 'free', currentTier: { name: 'Free' }, upgradeTiers: [{ key: 'pro', name: 'Pro' }] }
    : { allowed: true, featureKey };
  const res = response();
  await analyticsController.dashboard({ therapistId, query: { months: '12' } }, res);
  assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'FEATURE_ENTITLEMENT_REQUIRED'); assert.equal(res.body.entitlement.featureKey, 'detailed_analytics'); assert.equal(res.body.upgradeTiers[0].key, 'pro');
});
