require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const app = require('./app');
const connectDatabase = require('./src/config/db');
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

  app.listen(port, () => console.log(`UNFAZED API listening on port ${port}.`));
}

start();
