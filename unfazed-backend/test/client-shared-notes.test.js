const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const SessionNote = require('../src/models/SessionNote');
const Notification = require('../src/models/Notification');
const Client = require('../src/models/Client');
const Session = require('../src/models/Session');
const chat = require('../src/services/chatService');
const sharedNotesController = require('../src/controllers/clientNoteController');
const authenticateChat = require('../src/middleware/authenticateChat');
const authenticateTherapist = require('../src/middleware/authenticate');
const chatRoutes = require('../src/routes/chatRoutes');

const therapistId = new mongoose.Types.ObjectId();
const otherTherapistId = new mongoose.Types.ObjectId();
const clientId = new mongoose.Types.ObjectId();
const otherClientId = new mongoose.Types.ObjectId();
const query = (value) => ({ select: async () => value });
function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('client receives only their own shared notes and browser-supplied IDs are ignored', async (t) => {
  const oldClient = Client.findOne; const oldSession = Session.exists; const oldFind = SessionNote.find;
  t.after(() => { Client.findOne = oldClient; Session.exists = oldSession; SessionNote.find = oldFind; });
  Client.findOne = (filter) => query(String(filter._id) === String(clientId) && String(filter.therapist_id) === String(therapistId) ? { _id: clientId, therapist_id: therapistId } : null);
  Session.exists = async (filter) => String(filter.client_id) === String(clientId) && String(filter.therapist_id) === String(therapistId);
  const sharedRow = { _id: new mongoose.Types.ObjectId(), content: 'Grounding exercise', createdAt: new Date(), updatedAt: new Date() };
  let filter; let projection;
  SessionNote.find = (criteria) => {
    filter = criteria;
    return { select(value) { projection = value; return this; }, sort() { return this; }, lean: async () => [sharedRow] };
  };
  const res = response();
  await sharedNotesController.sharedNotes({
    chatRole: 'client', chatUserId: clientId, clientId, clientTherapistId: therapistId,
    query: { client_id: otherClientId, therapist_id: otherTherapistId },
  }, res);
  assert.equal(String(filter.client_id), String(clientId)); assert.equal(String(filter.therapist_id), String(therapistId));
  assert.equal(filter.note_type, 'shared'); assert.equal(projection, '_id content createdAt updatedAt');
  assert.deepEqual(res.body.notes, [{ id: String(sharedRow._id), content: 'Grounding exercise', createdAt: sharedRow.createdAt, updatedAt: sharedRow.updatedAt }]);
  assert.equal(JSON.stringify(res.body).includes(String(otherClientId)), false);
  assert.equal(JSON.stringify(res.body).includes(String(otherTherapistId)), false);
});

test('private-note content and metadata are excluded by the database query', async (t) => {
  const oldClient = Client.findOne; const oldSession = Session.exists; const oldFind = SessionNote.find;
  t.after(() => { Client.findOne = oldClient; Session.exists = oldSession; SessionNote.find = oldFind; });
  Client.findOne = () => query({ _id: clientId, therapist_id: therapistId }); Session.exists = async () => true;
  let criteria;
  SessionNote.find = (filter) => { criteria = filter; return { select() { return this; }, sort() { return this; }, lean: async () => [{ _id: new mongoose.Types.ObjectId(), content: 'A shared note only', createdAt: new Date(), updatedAt: new Date() }] }; };
  const res = response();
  await sharedNotesController.sharedNotes({ chatRole: 'client', chatUserId: clientId, clientId, clientTherapistId: therapistId }, res);
  assert.equal(criteria.note_type, 'shared');
  assert.deepEqual(Object.keys(res.body.notes[0]).sort(), ['content', 'createdAt', 'id', 'updatedAt']);
  assert.equal(JSON.stringify(res.body).includes('private'), false);
  assert.equal(JSON.stringify(res.body).includes('therapist_internal_metadata'), false);
});

test('client cannot access another client or another therapist shared notes', async (t) => {
  const oldClient = Client.findOne; const oldSession = Session.exists; const oldFind = SessionNote.find;
  t.after(() => { Client.findOne = oldClient; Session.exists = oldSession; SessionNote.find = oldFind; });
  let noteQueries = 0;
  Client.findOne = (filter) => query(String(filter._id) === String(clientId) && String(filter.therapist_id) === String(therapistId) ? { _id: clientId, therapist_id: therapistId } : null);
  Session.exists = (filter) => Promise.resolve(String(filter.client_id) === String(clientId) && String(filter.therapist_id) === String(therapistId));
  SessionNote.find = () => { noteQueries += 1; return { select() { return this; }, sort() { return this; }, lean: async () => [] }; };
  for (const identity of [
    { chatUserId: otherClientId, clientId: otherClientId, clientTherapistId: therapistId },
    { chatUserId: clientId, clientId, clientTherapistId: otherTherapistId },
  ]) {
    const res = response();
    await assert.rejects(sharedNotesController.sharedNotes({ chatRole: 'client', ...identity }, res), { status: 403 });
  }
  assert.equal(noteQueries, 0);
});

test('invalid and expired client tokens are rejected before shared-note access', () => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'shared-notes-secret';
  try {
    for (const token of ['invalid', jwt.sign({ role: 'client', scope: 'conversation', therapistId: String(therapistId), sub: String(clientId) }, process.env.JWT_SECRET, { expiresIn: -1 })]) {
      let continued = false;
      const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
      authenticateChat({ get: () => `Bearer ${token}` }, res, () => { continued = true; });
      assert.equal(continued, false); assert.equal(res.statusCode, 401);
    }
  } finally { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; }
});

test('client conversation tokens cannot authenticate therapist note mutation routes', () => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'shared-notes-secret';
  try {
    const token = jwt.sign({ role: 'client', scope: 'conversation', therapistId: String(therapistId), sub: String(clientId) }, process.env.JWT_SECRET, { expiresIn: '5m' });
    let continued = false;
    const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    authenticateTherapist({ get: () => `Bearer ${token}` }, res, () => { continued = true; });
    assert.equal(continued, false); assert.equal(res.statusCode, 401);
  } finally { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; }
});

test('client chat routes expose shared notes read-only; therapist note routes remain authenticated', () => {
  const routes = chatRoutes.stack.filter((layer) => layer.route).map((layer) => ({ path: layer.route.path, methods: Object.keys(layer.route.methods) }));
  const shared = routes.filter((route) => route.path === '/shared-notes');
  assert.deepEqual(shared, [{ path: '/shared-notes', methods: ['get'] }]);
  assert.equal(routes.some((route) => /notes/i.test(route.path) && route.methods.some((method) => ['post', 'put', 'patch', 'delete'].includes(method))), false);
  const therapistNoteRouter = require('../src/routes/sessionNoteRoutes');
  const noteRoutes = therapistNoteRouter.stack.filter((layer) => layer.route);
  assert.ok(noteRoutes.some((layer) => layer.route.methods.post));
  assert.ok(noteRoutes.some((layer) => layer.route.methods.put));
  assert.ok(noteRoutes.some((layer) => layer.route.methods.delete));
  assert.equal(therapistNoteRouter.stack[0].handle.name, 'authenticate');
  assert.equal(therapistNoteRouter.stack[1].handle.name, 'requireDatabase');
  assert.ok(Notification.schema.indexes().some(([fields, options]) => fields.event_key === 1 && options.unique));
});
