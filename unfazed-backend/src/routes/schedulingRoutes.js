const express = require('express');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');
const controller = require('../controllers/schedulingController');

const router = express.Router();

router.get('/availability', authenticate, requireDatabase, controller.getAvailability);
router.put('/availability', authenticate, requireDatabase, controller.putAvailability);
router.post('/availability/overrides', authenticate, requireDatabase, controller.postOverride);
router.delete('/availability/overrides/:id', authenticate, requireDatabase, controller.removeOverride);
router.get('/slots/:slug', requireDatabase, controller.getSlots);
router.post('/book', requireDatabase, controller.postBooking);
router.get('/sessions', authenticate, requireDatabase, controller.getSessions);
router.patch('/sessions/:id/cancel', authenticate, requireDatabase, controller.cancelSession);
router.patch('/sessions/:id/no-show', authenticate, requireDatabase, controller.markNoShow);

module.exports = router;
