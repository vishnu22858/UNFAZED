function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err.code === 'FEATURE_ENTITLEMENT_REQUIRED') {
    return res.status(err.status || 403).json({ success: false, code: err.code, message: err.message, entitlement: err.entitlement, upgradeTiers: err.upgradeTiers || [] });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0];
    const message = field === 'email'
      ? 'An account with this email already exists.'
      : field === 'slug'
        ? 'That profile link is already in use. Please try again.'
        : 'A record with these details already exists.';
    return res.status(409).json({ success: false, message, field });
  }

  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((item) => item.message).join(' ');
    return res.status(400).json({ success: false, message });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'Invalid identifier.' });
  }

  const status = err.statusCode || err.status || 500;
  if (status >= 500) console.error(err);

  res.status(status).json({
    success: false,
    message: status >= 500 ? 'Internal server error' : (err.message || 'Request failed.'),
  });
}

module.exports = errorHandler;
