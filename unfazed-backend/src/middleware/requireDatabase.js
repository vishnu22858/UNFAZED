const mongoose = require('mongoose');

function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState === 1) return next();

  return res.status(503).json({
    success: false,
    message: 'Database unavailable. Configure MONGO_URI and ensure MongoDB Atlas is reachable, then retry.',
    code: 'DATABASE_UNAVAILABLE',
  });
}

module.exports = requireDatabase;
