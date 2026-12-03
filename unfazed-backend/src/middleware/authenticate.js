const jwt = require('jsonwebtoken');

function authenticate(req, res, next) {
  const authorization = req.get('authorization');
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }

  if (!process.env.JWT_SECRET) {
    return res.status(503).json({ success: false, message: 'Authentication is unavailable. Configure JWT_SECRET.' });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload.sub || payload.role === 'client' || payload.scope === 'conversation') throw new Error('A therapist token is required.');
    req.therapistId = payload.sub;
    return next();
  } catch (_error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
  }
}

module.exports = authenticate;
