const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const chat = require('../src/services/chatService');
const Client = require('../src/models/Client');
const Session = require('../src/models/Session');
const ChatMessage = require('../src/models/ChatMessage');
const Notification = require('../src/models/Notification');
const whatsapp = require('../src/services/whatsappProvider');
const notificationService = require('../src/services/notificationService');
const chatController = require('../src/controllers/chatController');

const therapistId = new mongoose.Types.ObjectId();
const clientId = new mongoose.Types.ObjectId();
const otherClientId = new mongoose.Types.ObjectId();
const id = () => new mongoose.Types.ObjectId().toString();
const query = (value) => ({ select: async () => value });

test('therapists and clients cannot access conversations outside their own association', async (t) => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-chat-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  const oldClient = Client.findOne; const oldSession = Session.exists;
  t.after(() => { Client.findOne = oldClient; Session.exists = oldSession; });
  Client.findOne = (filter) => query(String(filter._id) === String(clientId) && String(filter.therapist_id) === String(therapistId) ? { _id: clientId } : null);
  Session.exists = async (filter) => String(filter.therapist_id) === String(therapistId) && String(filter.client_id) === String(clientId);
  const ownClient = chat.signClientAccess({ therapistId, clientId });
  assert.equal(chat.verifyAccess(ownClient).userId, String(clientId));
  await assert.rejects(chat.authorize({ role: 'client', userId: clientId, therapistId, clientId: otherClientId }), { status: 403 });
  await assert.rejects(chat.authorize({ role: 'therapist', userId: id(), therapistId, clientId }), { status: 403 });
  assert.ok(await chat.authorize({ role: 'therapist', userId: therapistId, therapistId, clientId }));
});

test('invalid and expired client chat tokens are rejected', () => {
  const secret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-chat-secret';
  try {
    assert.throws(() => chat.verifyAccess('not-a-token'), { status: 401 });
    const expired = jwt.sign({ role: 'client', scope: 'conversation', therapistId: String(therapistId), sub: String(clientId) }, process.env.JWT_SECRET, { expiresIn: -1 });
    assert.throws(() => chat.verifyAccess(expired), { status: 401 });
  } finally { if (secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = secret; }
});

test('client chat token expiry is configurable but always finite and bounded', () => {
  const oldSecret = process.env.JWT_SECRET; const oldTtl = process.env.CLIENT_CHAT_TOKEN_TTL;
  process.env.JWT_SECRET = 'test-chat-secret'; process.env.CLIENT_CHAT_TOKEN_TTL = '2h';
  try {
    const payload = jwt.decode(chat.signClientAccess({ therapistId, clientId }));
    assert.equal(payload.exp - payload.iat, 7200);
    process.env.CLIENT_CHAT_TOKEN_TTL = '31d';
    assert.throws(() => chat.signClientAccess({ therapistId, clientId }), { status: 503 });
  } finally {
    if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
    if (oldTtl === undefined) delete process.env.CLIENT_CHAT_TOKEN_TTL; else process.env.CLIENT_CHAT_TOKEN_TTL = oldTtl;
  }
});

test('a therapist-scoped one-time credential renews an expired client chat token', async (t) => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-chat-secret';
  const oldClientFind = Client.findOne; const oldClientUpdate = Client.findOneAndUpdate; const oldSessionExists = Session.exists;
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; Client.findOne = oldClientFind; Client.findOneAndUpdate = oldClientUpdate; Session.exists = oldSessionExists; });
  const clientDoc = { _id: clientId, therapist_id: therapistId, chat_renewal_token_hash: null, chat_renewal_token_expires_at: null, async save() {} };
  Client.findOne = (filter) => ({ select: async () => filter.chat_renewal_token_hash && filter.chat_renewal_token_hash !== clientDoc.chat_renewal_token_hash ? null : clientDoc });
  Session.exists = async (filter) => String(filter.therapist_id) === String(therapistId) && String(filter.client_id) === String(clientId);
  const issued = await chat.issueRenewalCredential({ therapistId, clientId });
  const expectedHash = require('crypto').createHash('sha256').update(issued.token).digest('hex');
  assert.equal(clientDoc.chat_renewal_token_hash, expectedHash); assert.ok(clientDoc.chat_renewal_token_expires_at > new Date());

  const expiredAccess = jwt.sign({ role: 'client', scope: 'conversation', therapistId: String(therapistId), sub: String(clientId) }, process.env.JWT_SECRET, { expiresIn: -1 });
  await assert.rejects(chat.renewClientAccess(expiredAccess), { status: 401 });
  let consumedFilter; Client.findOneAndUpdate = (filter) => { consumedFilter = filter; return { select: async () => ({ _id: clientId, therapist_id: therapistId }) }; };
  const renewed = await chat.renewClientAccess(issued.token);
  const identity = chat.verifyAccess(renewed.chatAccessToken);
  assert.equal(identity.role, 'client'); assert.equal(identity.userId, String(clientId)); assert.equal(identity.therapistId, String(therapistId));
  assert.equal(renewed.therapistId, String(therapistId)); assert.equal(renewed.clientId, String(clientId));
  assert.equal(consumedFilter.chat_renewal_token_hash, expectedHash);
  assert.equal(String(consumedFilter.therapist_id), String(therapistId));
  assert.ok(await chat.authorize({ ...identity, therapistId, clientId }));
});

test('expired, invalid, mismatched and already-used renewal credentials are rejected', async (t) => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-chat-secret';
  const oldFind = Client.findOne; const oldUpdate = Client.findOneAndUpdate; const oldExists = Session.exists;
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; Client.findOne = oldFind; Client.findOneAndUpdate = oldUpdate; Session.exists = oldExists; });
  Client.findOne = () => ({ select: async () => null });
  await assert.rejects(chat.renewClientAccess('bad'), { status: 401 });
  await assert.rejects(chat.renewClientAccess('x'.repeat(43)), { status: 401 });
  const token = chat.signClientAccess({ therapistId, clientId });
  await assert.rejects(chat.renewClientAccess(token), { status: 401 });
  const proof = 'r'.repeat(43); const hash = require('crypto').createHash('sha256').update(proof).digest('hex');
  Client.findOne = (filter) => ({ select: async () => filter.chat_renewal_token_hash === hash ? { _id: clientId, therapist_id: therapistId } : null });
  Session.exists = async () => false;
  await assert.rejects(chat.renewClientAccess(proof), { status: 403 });
  Session.exists = async () => true; Client.findOneAndUpdate = () => ({ select: async () => null });
  await assert.rejects(chat.renewClientAccess(proof), { status: 401 });
});

test('only the authenticated owning therapist can issue a renewal credential', async (t) => {
  const oldAuthorize = chat.authorize; const oldIssue = chat.issueRenewalCredential;
  t.after(() => { chat.authorize = oldAuthorize; chat.issueRenewalCredential = oldIssue; });
  chat.authorize = async ({ userId, therapistId: requestedTherapist }) => {
    if (String(userId) !== String(requestedTherapist)) throw Object.assign(new Error('Conversation access denied.'), { status: 403 });
    return {};
  };
  chat.issueRenewalCredential = async () => ({ token: 'one-time', expiresAt: new Date() });
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await assert.rejects(chatController.issueRenewal({ therapistId: id(), params: { therapistId: String(therapistId), clientId: String(clientId) } }, res), { status: 403 });
  await chatController.issueRenewal({ therapistId, params: { therapistId: String(therapistId), clientId: String(clientId) } }, res);
  assert.equal(res.body.renewalToken, 'one-time');
});

test('message validation rejects empty and excessively long content', async () => {
  const participants = { therapistId, clientId };
  await assert.rejects(chat.createMessage(participants, '  ', { role: 'client', userId: clientId }), { status: 400 });
  await assert.rejects(chat.createMessage(participants, 'x'.repeat(2001), { role: 'client', userId: clientId }), { status: 400 });
});

test('authorized history and message persistence stay scoped to one conversation', async (t) => {
  const oldClient = Client.findOne; const oldSession = Session.exists; const oldCreate = ChatMessage.create; const oldFind = ChatMessage.find;
  t.after(() => { Client.findOne = oldClient; Session.exists = oldSession; ChatMessage.create = oldCreate; ChatMessage.find = oldFind; });
  Client.findOne = () => query({ _id: clientId }); Session.exists = async () => true;
  let saved; let filter;
  ChatMessage.create = async (record) => (saved = { _id: id(), ...record, createdAt: new Date() });
  ChatMessage.find = (value) => { filter = value; return { sort() { return this; }, limit() { return this; }, lean: async () => [saved] }; };
  const authorized = await chat.authorize({ role: 'client', userId: clientId, therapistId, clientId });
  await chat.createMessage(authorized, ' hello ', { role: 'client', userId: clientId });
  const rows = await chat.history(authorized);
  assert.equal(saved.content, 'hello'); assert.equal(rows.length, 1);
  assert.equal(String(filter.therapist_id), String(therapistId)); assert.equal(String(filter.client_id), String(clientId));
});

test('booking, payment, and completion notifications use event-specific idempotency keys', async (t) => {
  const oldClient = Client.findOne; const oldCreate = Notification.create; const oldSend = whatsapp.send;
  t.after(() => { Client.findOne = oldClient; Notification.create = oldCreate; whatsapp.send = oldSend; });
  Client.findOne = () => query({ phone: '5550100' });
  const created = [];
  Notification.create = async (record) => { created.push(record); return { ...record, save: async () => {} }; };
  whatsapp.send = async () => ({ status: 'logged' });
  const session = { _id: id(), therapist_id: therapistId, client_id: clientId, start_at_utc: new Date() };
  const payment = { _id: id(), therapist_id: therapistId, client_id: clientId };
  await notificationService.bookingConfirmed(session); await notificationService.paymentCaptured(payment); await notificationService.sessionCompleted(session);
  assert.deepEqual(created.map((item) => item.type), ['booking_confirmed', 'payment_captured', 'session_completed']);
  assert.deepEqual(created.map((item) => item.event_key), [`booking:${session._id}`, `payment:${payment._id}`, `completed:${session._id}`]);
});

test('duplicate reminder scans create one notification and WhatsApp failure is recorded', async (t) => {
  const oldClient = Client.findOne; const oldCreate = Notification.create; const oldFind = Notification.findOne; const oldSession = Session.find; const oldSend = whatsapp.send;
  t.after(() => { Client.findOne = oldClient; Notification.create = oldCreate; Notification.findOne = oldFind; Session.find = oldSession; whatsapp.send = oldSend; });
  Client.findOne = () => query({ phone: '' });
  const sent = new Map();
  Notification.create = async (record) => { if (sent.has(record.event_key)) { const error = new Error('duplicate'); error.code = 11000; throw error; } const doc = { ...record, save: async () => sent.set(record.event_key, doc) }; sent.set(record.event_key, doc); return doc; };
  Notification.findOne = async ({ event_key }) => sent.get(event_key);
  const reminderSession = { _id: id(), therapist_id: therapistId, client_id: clientId, start_at_utc: new Date(Date.now() + 6 * 60 * 60_000) };
  Session.find = () => ({ select() { return this; }, lean: async () => [reminderSession] });
  whatsapp.send = async () => { throw new Error('offline'); };
  await notificationService.checkReminders(new Date()); await notificationService.checkReminders(new Date());
  assert.equal(sent.size, 1); assert.equal([...sent.values()][0].event_key, `reminder24h:${reminderSession._id}`);
  assert.equal([...sent.values()][0].provider_status, 'failed'); assert.match([...sent.values()][0].provider_error, /offline/);
});

test('recovery creates a reminder for an eligible missed upcoming appointment', async (t) => {
  const oldWindow = process.env.REMINDER_RECOVERY_WINDOW_MS; const oldFind = Session.find; const oldClient = Client.findOne;
  const oldCreate = Notification.create; const oldNotificationFind = Notification.findOne; const oldSend = whatsapp.send;
  t.after(() => { if (oldWindow === undefined) delete process.env.REMINDER_RECOVERY_WINDOW_MS; else process.env.REMINDER_RECOVERY_WINDOW_MS = oldWindow; Session.find = oldFind; Client.findOne = oldClient; Notification.create = oldCreate; Notification.findOne = oldNotificationFind; whatsapp.send = oldSend; });
  process.env.REMINDER_RECOVERY_WINDOW_MS = String(24 * 60 * 60_000);
  const now = new Date(); const missed = { _id: id(), therapist_id: therapistId, client_id: clientId, status: 'booked', start_at_utc: new Date(now.getTime() + 6 * 60 * 60_000) };
  Session.find = (filter) => ({ select() { assert.equal(filter.status, 'booked'); return this; }, lean: async () => [missed] });
  Client.findOne = () => query({ phone: '' }); let created;
  Notification.create = async (row) => { created = { ...row, save: async () => {} }; return created; };
  whatsapp.send = async () => ({ status: 'logged' });
  assert.equal(await notificationService.recoverMissedReminders(now), 1);
  assert.equal(created.event_key, `reminder24h:${missed._id}`); assert.equal(created.type, 'session_reminder');
});

test('cancelled appointments are excluded by the reminder recovery query', async (t) => {
  const oldFind = Session.find; const oldClient = Client.findOne; const oldCreate = Notification.create;
  t.after(() => { Session.find = oldFind; Client.findOne = oldClient; Notification.create = oldCreate; });
  const cancelled = { _id: id(), therapist_id: therapistId, client_id: clientId, status: 'cancelled', start_at_utc: new Date(Date.now() + 4 * 60 * 60_000) };
  let queryFilter; let creates = 0;
  Session.find = (filter) => { queryFilter = filter; return { select() { return this; }, lean: async () => (filter.status === cancelled.status ? [cancelled] : []) }; };
  Client.findOne = () => query({ phone: '' }); Notification.create = async () => { creates += 1; };
  await notificationService.recoverMissedReminders(new Date());
  assert.equal(queryFilter.status, 'booked'); assert.equal(creates, 0);
});

test('appointments outside the bounded recovery window are ignored', async (t) => {
  const oldWindow = process.env.REMINDER_RECOVERY_WINDOW_MS; const oldFind = Session.find; const oldClient = Client.findOne; const oldCreate = Notification.create;
  t.after(() => { if (oldWindow === undefined) delete process.env.REMINDER_RECOVERY_WINDOW_MS; else process.env.REMINDER_RECOVERY_WINDOW_MS = oldWindow; Session.find = oldFind; Client.findOne = oldClient; Notification.create = oldCreate; });
  process.env.REMINDER_RECOVERY_WINDOW_MS = '60000';
  const now = new Date(); const justOut = { _id: id(), therapist_id: therapistId, client_id: clientId, start_at_utc: new Date(now.getTime() + 20 * 60 * 60_000) };
  let filter; let creates = 0;
  Session.find = (criteria) => { filter = criteria; return { select() { return this; }, lean: async () => [justOut].filter((row) => row.start_at_utc > criteria.start_at_utc.$gt && row.start_at_utc <= criteria.start_at_utc.$lte && row.start_at_utc >= criteria.start_at_utc.$gte) }; };
  Client.findOne = () => query({ phone: '' }); Notification.create = async () => { creates += 1; };
  await notificationService.recoverMissedReminders(now);
  assert.equal(creates, 0); assert.ok(filter.start_at_utc.$gte > justOut.start_at_utc);
});

test('concurrent recovery scans create one reminder while normal interval scans still send due reminders', async (t) => {
  const oldWindow = process.env.REMINDER_RECOVERY_WINDOW_MS; const oldFind = Session.find; const oldClient = Client.findOne;
  const oldCreate = Notification.create; const oldNotificationFind = Notification.findOne; const oldSend = whatsapp.send;
  t.after(() => { if (oldWindow === undefined) delete process.env.REMINDER_RECOVERY_WINDOW_MS; else process.env.REMINDER_RECOVERY_WINDOW_MS = oldWindow; Session.find = oldFind; Client.findOne = oldClient; Notification.create = oldCreate; Notification.findOne = oldNotificationFind; whatsapp.send = oldSend; });
  process.env.REMINDER_RECOVERY_WINDOW_MS = String(24 * 60 * 60_000);
  const now = new Date(); const upcoming = { _id: id(), therapist_id: therapistId, client_id: clientId, status: 'booked', start_at_utc: new Date(now.getTime() + 23 * 60 * 60_000) };
  Session.find = () => ({ select() { return this; }, lean: async () => [upcoming] }); Client.findOne = () => query({ phone: '' });
  const stored = new Map(); let providerSends = 0;
  Notification.create = async (record) => {
    if (stored.has(record.event_key)) { const error = new Error('duplicate key'); error.code = 11000; throw error; }
    const document = { ...record, save: async () => {} }; stored.set(record.event_key, document); return document;
  };
  Notification.findOne = async ({ event_key }) => stored.get(event_key);
  whatsapp.send = async () => { providerSends += 1; return { status: 'logged' }; };
  await Promise.all([notificationService.recoverMissedReminders(now), notificationService.checkReminders(now)]);
  assert.equal(stored.size, 1); assert.equal(providerSends, 1); assert.equal([...stored.keys()][0], `reminder24h:${upcoming._id}`);
});

test('WhatsApp stub logs messages without requiring credentials', async () => {
  const old = console.info; let output = '';
  console.info = (message) => { output = message; };
  try { assert.deepEqual(await whatsapp.send({ to: '', message: 'Test notification' }), { status: 'logged' }); }
  finally { console.info = old; }
  assert.match(output, /WhatsApp stub/);
});
