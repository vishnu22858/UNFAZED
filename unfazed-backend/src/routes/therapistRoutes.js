const express = require('express');
const { body, validationResult } = require('express-validator');
const therapistController = require('../controllers/therapistController');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');

const router = express.Router();
const profileFields = ['specializations', 'languages'];
const validateProfile = [
  body('name').optional().isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters.'),
  body('bio').optional().isString().isLength({ max: 2000 }).withMessage('Biography must be 2,000 characters or fewer.'),
  ...profileFields.map((field) => body(field).optional().isArray({ max: 20 }).withMessage(`${field} must be a list of up to 20 items.`)),
  ...profileFields.map((field) => body(field).optional().custom((items) => items.every((item) => typeof item === 'string' && item.length <= 80)).withMessage('List items must be text of 80 characters or fewer.')),
];

function finishValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }
  return next();
}

router.get('/me', authenticate, requireDatabase, therapistController.getMyProfile);
router.put('/me', authenticate, validateProfile, finishValidation, requireDatabase, therapistController.updateMyProfile);
router.get('/:slug', requireDatabase, therapistController.getPublicProfile);

module.exports = router;
