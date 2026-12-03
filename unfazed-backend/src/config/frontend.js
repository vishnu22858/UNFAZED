function isProduction(env) {
  return env.NODE_ENV === 'production' || env.RENDER === 'true' || Boolean(env.RENDER_SERVICE_ID);
}

function isLoopbackHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized.endsWith('.localhost') || normalized === '::1' || /^127\./.test(normalized);
}

function parseOrigin(value, variableName, { production = false, localOnly = false } = {}) {
  let parsed;
  try { parsed = new URL(value); }
  catch { throw new Error(`${variableName} must be a valid frontend origin (scheme and host only).`); }

  if (!['http:', 'https:'].includes(parsed.protocol)
    || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(`${variableName} must be a valid frontend origin (scheme and host only).`);
  }
  if (production && (parsed.protocol !== 'https:' || isLoopbackHostname(parsed.hostname))) {
    throw new Error('FRONTEND_URL must use a public HTTPS origin in production.');
  }
  if (localOnly && !isLoopbackHostname(parsed.hostname)) {
    throw new Error('FRONTEND_ALLOWED_ORIGINS may contain only local loopback origins outside production.');
  }
  return parsed.origin;
}

function createFrontendConfig(env = process.env) {
  const production = isProduction(env);
  if (production && !env.FRONTEND_URL?.trim()) {
    throw new Error('FRONTEND_URL is required in production. Set it to the public HTTPS origin of the frontend before starting the API.');
  }
  if (production && env.FRONTEND_ALLOWED_ORIGINS?.trim()) {
    throw new Error('FRONTEND_ALLOWED_ORIGINS is for local development only; remove it from production configuration.');
  }

  const frontendUrl = parseOrigin(env.FRONTEND_URL?.trim() || 'http://localhost:5173', 'FRONTEND_URL', { production });
  const allowedOrigins = new Set([frontendUrl]);
  if (!production && env.FRONTEND_ALLOWED_ORIGINS?.trim()) {
    for (const value of env.FRONTEND_ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)) {
      allowedOrigins.add(parseOrigin(value, 'FRONTEND_ALLOWED_ORIGINS', { localOnly: true }));
    }
  }

  return Object.freeze({ frontendUrl, allowedOrigins: Object.freeze([...allowedOrigins]), production });
}

const frontendConfig = createFrontendConfig();

module.exports = { ...frontendConfig, createFrontendConfig };
