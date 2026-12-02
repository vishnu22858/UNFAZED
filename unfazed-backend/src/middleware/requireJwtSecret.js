function requireJwtSecret(req, res, next) {
  if (process.env.JWT_SECRET) return next();
  return res.status(503).json({
    success: false,
    message: 'Authentication is not configured. Set JWT_SECRET in the backend environment.',
    code: 'AUTH_NOT_CONFIGURED',
  });
}

module.exports = requireJwtSecret;
