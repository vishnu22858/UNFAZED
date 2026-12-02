function safeString(value) {
  try {
    return value == null ? '' : String(value);
  } catch {
    return '';
  }
}

function mongoUriSecrets(mongoUri) {
  if (typeof mongoUri !== 'string' || !mongoUri) return [];

  const secrets = [mongoUri];
  try {
    const parsed = new URL(mongoUri);
    secrets.push(parsed.host, parsed.hostname, parsed.username, parsed.password);
    for (const value of [parsed.username, parsed.password]) {
      if (value) {
        try { secrets.push(decodeURIComponent(value)); } catch {}
      }
    }
  } catch {
    // The whole URI is still redacted even when malformed.
  }

  return [...new Set(secrets.filter(Boolean))].sort((a, b) => b.length - a.length);
}

function redactMongoErrorMessage(value, mongoUri) {
  let message = safeString(value);
  for (const secret of mongoUriSecrets(mongoUri)) {
    message = message.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[REDACTED]');
  }

  return message
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'`<>]+/gi, '[REDACTED_CONNECTION_STRING]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_CREDENTIAL]')
    .replace(/\b(password|passwd|pwd|username|user|secret|token|credential|api[_ -]?key|access[_ -]?key|auth(?:entication)?|connection(?:string|uri))\b(\s*(?:=|:)\s*)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;]+)/gi, '$1$2[REDACTED]')
    .replace(/\b(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,}(?::\d+)?\b/gi, '[REDACTED_HOST]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[REDACTED_HOST]')
    .replace(/\[[\da-f:]+\](?::\d+)?/gi, '[REDACTED_HOST]');
}

function formatMongoErrorChain(rootError, mongoUri) {
  const rows = [];
  const seen = new Set();
  const pending = [{ value: rootError, path: 'root' }];

  while (pending.length) {
    const { value, path } = pending.shift();
    if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) continue;
    seen.add(value);

    const name = safeString(value.name || value.constructor?.name || 'Error');
    const code = safeString(value.code);
    const message = safeString(value.message);
    rows.push({
      path,
      name: redactMongoErrorMessage(name, mongoUri),
      code: redactMongoErrorMessage(code, mongoUri),
      message: redactMongoErrorMessage(message, mongoUri),
    });

    for (const key of ['cause', 'reason', 'originalError']) {
      if (value[key]) pending.push({ value: value[key], path: `${path}.${key}` });
    }
    if (Array.isArray(value.errors)) {
      value.errors.forEach((child, index) => pending.push({ value: child, path: `${path}.errors[${index}]` }));
    }

    const servers = value.servers;
    if (servers && typeof servers.values === 'function') {
      let index = 0;
      for (const server of servers.values()) {
        if (server?.error) pending.push({ value: server.error, path: `${path}.servers[${index}].error` });
        index += 1;
      }
    }
  }

  return rows;
}

module.exports = { formatMongoErrorChain, redactMongoErrorMessage };
