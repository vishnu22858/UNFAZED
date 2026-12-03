const express = require('express');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');
const requireEntitlement = require('../middleware/requireEntitlement');
const controller = require('../controllers/analyticsController');
const router = express.Router();
router.use(authenticate, requireDatabase, requireEntitlement('analytics_access'));
router.get('/', controller.dashboard);
module.exports = router;
