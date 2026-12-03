require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
const connectDatabase = require('../src/config/db');
const entitlements = require('../src/services/entitlementService');
const mongoose = require('mongoose');

(async () => {
  try {
    await connectDatabase();
    await entitlements.seedDefaults();
    console.log('Subscription tiers are seeded; existing tier settings were preserved.');
  } catch (error) {
    console.error(`Subscription tier seed failed: ${error.message}`);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
})();
