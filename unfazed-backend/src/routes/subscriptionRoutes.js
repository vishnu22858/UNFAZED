const express = require('express');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');
const controller = require('../controllers/subscriptionController');
const router = express.Router();
router.use(authenticate, requireDatabase);
router.get('/tiers', controller.tiers);
router.get('/entitlements', controller.myEntitlements);
module.exports = router;
