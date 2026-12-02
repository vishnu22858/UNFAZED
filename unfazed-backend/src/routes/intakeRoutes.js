const express = require('express');
const requireDatabase = require('../middleware/requireDatabase');
const controller = require('../controllers/clientController');
const router = express.Router();
router.use(requireDatabase);
router.get('/:token', controller.validateIntake);
router.post('/:token', controller.submitIntake);
module.exports = router;
