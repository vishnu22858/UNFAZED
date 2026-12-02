const express = require('express');
const { body, validationResult } = require('express-validator');
const authController = require('../controllers/authController');
const authenticate = require('../middleware/authenticate');
const requireDatabase = require('../middleware/requireDatabase');
const requireJwtSecret = require('../middleware/requireJwtSecret');

const router = express.Router();
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }
  return next();
};

router.post('/register',
  body('name').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Full name must be between 2 and 100 characters.'),
  body('email').isEmail().withMessage('Enter a valid email address.').bail().trim().toLowerCase(),
  body('password').isString().isLength({ min: 8, max: 128 }).withMessage('Password must be between 8 and 128 characters.'),
  validate,
  requireDatabase,
  requireJwtSecret,
  authController.register,
);

router.post('/login',
  body('email').isEmail().withMessage('Enter a valid email address.').bail().trim().toLowerCase(),
  body('password').isString().notEmpty().withMessage('Enter your password.'),
  validate,
  requireDatabase,
  requireJwtSecret,
  authController.login,
);

router.get('/me', authenticate, requireDatabase, authController.me);

module.exports = router;
