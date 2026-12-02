const express = require('express');
const mongoose = require('mongoose');

const router = express.Router();

router.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected || !process.env.MONGO_URI ? 200 : 503).json({
    success: connected || !process.env.MONGO_URI,
    status: 'ok',
    service: 'unfazed-api',
    database: connected ? 'connected' : process.env.MONGO_URI ? 'unavailable' : 'not_configured',
  });
});

module.exports = router;
