require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const frontendConfig = require('./src/config/frontend');
const healthRoutes = require('./src/routes/healthRoutes');
const authRoutes = require('./src/routes/authRoutes');
const therapistRoutes = require('./src/routes/therapistRoutes');
const schedulingRoutes = require('./src/routes/schedulingRoutes');
const clientRoutes = require('./src/routes/clientRoutes');
const intakeRoutes = require('./src/routes/intakeRoutes');
const paymentController = require('./src/controllers/paymentController');
const paymentRoutes = require('./src/routes/paymentRoutes');
const sessionNoteRoutes = require('./src/routes/sessionNoteRoutes');
const chatRoutes = require('./src/routes/chatRoutes');
const analyticsRoutes = require('./src/routes/analyticsRoutes');
const subscriptionRoutes = require('./src/routes/subscriptionRoutes');
const errorHandler = require('./src/middleware/errorHandler');

const app = express();

app.use(cors({ origin: frontendConfig.allowedOrigins }));
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), paymentController.webhook);
app.use(express.json());
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/therapists', therapistRoutes);
app.use('/api/scheduling', schedulingRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/notes', sessionNoteRoutes);
app.use('/api/public/intake', intakeRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/subscription', subscriptionRoutes);
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});
app.use(errorHandler);

module.exports = app;
