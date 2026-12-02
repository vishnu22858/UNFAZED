const mongoose = require('mongoose');
const dns = require('node:dns');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

function isLoopbackResolver(address) {
  const normalized = String(address).split('%')[0].toLowerCase();
  return normalized === '::1' || normalized.startsWith('127.');
}

function readWindowsDnsServers() {
  const script = '$addresses = Get-DnsClientServerAddress -AddressFamily IPv4 | ' +
    'ForEach-Object { $_.ServerAddresses } | Where-Object { $_ }; ' +
    '$addresses | ConvertTo-Json -Compress';
  const output = execFileSync('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script,
  ], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

  if (!output) return [];
  const parsed = JSON.parse(output);
  const addresses = Array.isArray(parsed) ? parsed : [parsed];
  return [...new Set(addresses.filter((address) => net.isIP(address) === 4))];
}

function configureWindowsDnsResolvers() {
  if (process.platform !== 'win32' || !/^mongodb\+srv:\/\//i.test(process.env.MONGO_URI || '')) return;

  const currentResolvers = dns.getServers();
  if (currentResolvers.length && !currentResolvers.every(isLoopbackResolver)) return;

  try {
    const windowsResolvers = readWindowsDnsServers();
    if (windowsResolvers.length === 0) {
      console.warn('Node DNS is using loopback, but no Windows IPv4 DNS resolvers were available.');
      return;
    }

    dns.setServers(windowsResolvers);
    console.log(`Using ${windowsResolvers.length} Windows-configured DNS resolver(s) for MongoDB SRV records.`);
  } catch {
    console.warn('Could not load Windows DNS resolver settings; MongoDB SRV lookup will use Node defaults.');
  }
}

async function connectDatabase() {
  const { MONGO_URI } = process.env;

  if (!MONGO_URI) {
    throw new Error('MONGO_URI is not configured.');
  }

  configureWindowsDnsResolvers();
  await mongoose.connect(MONGO_URI, { dbName: 'unfazed', serverSelectionTimeoutMS: 10000 });
  console.log(`MongoDB connected to database "${mongoose.connection.name}".`);
  return true;
}

module.exports = connectDatabase;
