require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const app = require('./app');
const frontendConfig = require('./src/config/frontend');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const connectDatabase = require('./src/config/db');
const chat = require('./src/services/chatService');
const notifications = require('./src/services/notificationService');
const Therapist = require('./src/models/Therapist');
const entitlementService = require('./src/services/entitlementService');
const { formatMongoErrorChain } = require('./src/utils/mongoErrorDiagnostics');

const port = Number(process.env.PORT) || 5000;

function summarizeConnectionError(error) {
  const codes = new Set();
  const pending = [error];
  const seen = new Set();

  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    if (current.code) codes.add(String(current.code));
    pending.push(current.cause, current.reason);
    if (current.servers?.values) {
      for (const server of current.servers.values()) pending.push(server.error);
    }
  }

  const category = codes.has('ECONNREFUSED') ? 'ECONNREFUSED'
    : codes.has('ETIMEDOUT') ? 'ETIMEDOUT'
      : codes.has('ENOTFOUND') ? 'ENOTFOUND'
        : codes.has('18') || /authentication failed|bad auth/i.test(error.message || '') ? 'AUTHENTICATION_FAILED'
          : [...codes].some((code) => code.startsWith('ERR_SSL_')) || /tls|certificate|ssl/i.test(error.message || '') ? 'TLS_ERROR'
            : error.name || 'CONNECTION_FAILED';
  const message = category === 'ECONNREFUSED'
    ? ((error.message || '').includes('querySrv') || (error.message || '').includes('_mongodb._tcp')
      ? 'DNS SRV lookup was refused before MongoDB authentication.'
      : 'MongoDB connection was refused before authentication.')
    : category === 'ETIMEDOUT'
      ? 'MongoDB connection timed out before a server became available.'
      : category === 'ENOTFOUND'
        ? 'The configured MongoDB hostname could not be resolved.'
        : category === 'AUTHENTICATION_FAILED'
          ? 'MongoDB rejected authentication; the configured username, password, or auth database may be incorrect.'
          : category === 'TLS_ERROR'
            ? 'The TLS handshake with MongoDB failed.'
            : 'MongoDB connection failed; raw diagnostics were suppressed.';

  return { category, message };
}

async function start() {
  try {
    await connectDatabase();
  } catch (error) {
    try {
      const diagnostics = formatMongoErrorChain(error, process.env.MONGO_URI);
      console.error(`MongoDB connection error chain: ${JSON.stringify(diagnostics)}`);
    } catch {
      console.error('MongoDB connection diagnostics could not be safely formatted.');
    }
    const summary = summarizeConnectionError(error);
    console.error(`MongoDB connection failed [${summary.category}]: ${summary.message} API was not started.`);
    process.exitCode = 1;
    return;
  }

  try {
    await entitlementService.seedDefaults();
  } catch (error) {
    console.error(`Subscription tier initialization failed; API was not started: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: frontendConfig.allowedOrigins } });
  app.set('io', io);
  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
      const role = payload.role === 'client' && payload.scope === 'conversation' ? 'client' : 'therapist';
      if (!payload.sub || (role === 'therapist' && !await Therapist.exists({ _id: payload.sub }))) throw new Error('Invalid participant');
      socket.data.participant = { role, userId: payload.sub, therapistId: role === 'therapist' ? payload.sub : payload.therapistId };
      next();
    } catch { next(new Error('Invalid or expired chat access token.')); }
  });
  io.on('connection', (socket) => {
    const recent = [];
    socket.on('conversation:join', async ({ therapistId, clientId } = {}, reply = () => {}) => {
      try { await chat.authorize({ ...socket.data.participant, therapistId, clientId }); socket.join(`conversation:${therapistId}:${clientId}`); reply({ success: true }); }
      catch (error) { reply({ success: false, message: error.message }); }
    });
    socket.on('chat:send', async ({ therapistId, clientId, content } = {}, reply = () => {}) => {
      try {
        const participant = socket.data.participant; const participants = await chat.authorize({ ...participant, therapistId, clientId });
        const now = Date.now(); while (recent.length && recent[0] < now - 60_000) recent.shift();
        if (recent.length >= 20) throw new Error('Please wait before sending more messages.');
        const message = await chat.createMessage(participants, content, participant); recent.push(now);
        io.to(`conversation:${therapistId}:${clientId}`).emit('chat:message', message); reply({ success: true, message });
      } catch (error) { reply({ success: false, message: error.message }); }
    });
  });
  server.listen(port, () => console.log(`UNFAZED API listening on port ${port}.`));
  const reminderInterval = Math.max(60_000, Number(process.env.REMINDER_CHECK_INTERVAL_MS) || 15 * 60_000);
  const reminderTimer = setInterval(() => notifications.checkReminders().catch((error) => console.error('Reminder check failed:', error.message)), reminderInterval);
  reminderTimer.unref();
  notifications.recoverMissedReminders().catch((error) => console.error('Reminder recovery failed; the API remains available:', error.message));
}

start();
