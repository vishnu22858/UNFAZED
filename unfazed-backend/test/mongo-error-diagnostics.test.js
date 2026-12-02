const assert = require('node:assert/strict');
const test = require('node:test');
const { formatMongoErrorChain } = require('../src/utils/mongoErrorDiagnostics');

test('formats nested MongoDB TLS errors and redacts connection credentials and hosts', () => {
  const uri = 'mongodb+srv://dbUser:p%40ssword@cluster0.example.net/unfazed';
  const root = new Error('Server selection failed for cluster0.example.net using ' + uri);
  root.name = 'MongoServerSelectionError';
  root.code = 'ERR_SSL_HANDSHAKE_FAILURE';
  root.cause = Object.assign(new Error('TLS failed for node-0.example.net:27017 password=p%40ssword'), {
    name: 'MongoNetworkError',
    code: 'ERR_TLS_CERT_ALTNAME_INVALID',
  });
  root.reason = {
    name: 'TopologyDescription',
    servers: new Map([['node-0.example.net:27017', { error: new Error('username=dbUser token=private-token') }]]),
  };

  const diagnostics = formatMongoErrorChain(root, uri);
  const output = JSON.stringify(diagnostics);

  assert.equal(diagnostics.length, 4);
  assert.equal(diagnostics[0].name, 'MongoServerSelectionError');
  assert.equal(diagnostics[0].code, 'ERR_SSL_HANDSHAKE_FAILURE');
  assert.ok(diagnostics.some((entry) => entry.name === 'MongoNetworkError' && entry.code === 'ERR_TLS_CERT_ALTNAME_INVALID'));
  assert.ok(diagnostics.some((entry) => entry.path === 'root.reason.servers[0].error'));
  for (const sensitive of ['dbUser', 'p@ssword', 'p%40ssword', 'cluster0.example.net', 'node-0.example.net', uri, 'private-token']) {
    assert.equal(output.includes(sensitive), false, `diagnostics leaked a credential or hostname`);
  }
  assert.match(output, /TLS failed/);
  assert.match(output, /ERR_TLS_CERT_ALTNAME_INVALID/);
});
