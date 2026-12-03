const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const SessionNote = require('../src/models/SessionNote');
const Client = require('../src/models/Client');
const Session = require('../src/models/Session');
const controller = require('../src/controllers/sessionNoteController');
const entitlements = require('../src/services/entitlementService');

const therapistId = new mongoose.Types.ObjectId();
const clientId = new mongoose.Types.ObjectId();
const sessionId = new mongoose.Types.ObjectId();
const noteId = new mongoose.Types.ObjectId();
const id = () => new mongoose.Types.ObjectId().toString();
function res() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }
function selectResult(value) { return { select: async () => value }; }
function populatedResult(value) { return { populate() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } }; }

test('SessionNote schema validates required associations, content, type and indexes', () => {
  const valid = new SessionNote({ therapist_id: therapistId, client_id: clientId, content: 'Session note', note_type: 'private' });
  assert.equal(valid.validateSync(), undefined);
  const invalid = new SessionNote({ content: ' ', note_type: 'other' });
  const error = invalid.validateSync();
  assert.ok(error.errors.therapist_id);
  assert.ok(error.errors.client_id);
  assert.ok(error.errors.content);
  assert.ok(error.errors.note_type);
  assert.ok(SessionNote.schema.indexes().some(([fields]) => fields.therapist_id && fields.client_id));
});

test('create validates ownership and persists only JWT therapist identity', async (t) => {
  const oldClientFind = Client.findOne; const oldCreate = SessionNote.create; const oldFind = SessionNote.findOne;
  t.after(() => { Client.findOne = oldClientFind; SessionNote.create = oldCreate; SessionNote.findOne = oldFind; });
  let saved; let clientFilter;
  Client.findOne = (filter) => { clientFilter = filter; return selectResult({ _id: clientId }); };
  SessionNote.create = async (payload) => { saved = { _id: noteId, ...payload }; return saved; };
  SessionNote.findOne = (filter) => { assert.equal(String(filter.therapist_id), String(therapistId)); return populatedResult(saved); };
  const response = res();
  await controller.create({ therapistId, body: { therapist_id: id(), client_id: String(clientId), content: '  Private note  ', note_type: 'private' } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(String(clientFilter.therapist_id), String(therapistId));
  assert.equal(String(saved.therapist_id), String(therapistId));
  assert.equal(saved.content, 'Private note');
  assert.equal(saved.session_id, null);
});

test('create and edit reject empty content and unsupported note types', async () => {
  assert.throws(() => controller.noteInput({ client_id: String(clientId), content: '  ', note_type: 'private' }), { status: 400 });
  assert.throws(() => controller.noteInput({ client_id: String(clientId), content: 'text', note_type: 'public' }), { status: 400 });
});

test('client association must belong to current therapist', async (t) => {
  const old = Client.findOne; t.after(() => { Client.findOne = old; });
  let filter;
  Client.findOne = (q) => { filter = q; return selectResult(null); };
  await assert.rejects(controller.validateAssociations({ client_id: String(clientId), session_id: null }, therapistId), { status: 400 });
  assert.equal(String(filter.therapist_id), String(therapistId));
});

test('appointment association must match therapist and selected client', async (t) => {
  const oldClient = Client.findOne; const oldSession = Session.findOne;
  t.after(() => { Client.findOne = oldClient; Session.findOne = oldSession; });
  let sessionFilter;
  Client.findOne = () => selectResult({ _id: clientId });
  Session.findOne = (q) => { sessionFilter = q; return selectResult(null); };
  await assert.rejects(controller.validateAssociations({ client_id: String(clientId), session_id: String(sessionId) }, therapistId), { status: 400 });
  assert.equal(String(sessionFilter.therapist_id), String(therapistId));
  assert.equal(String(sessionFilter.client_id), String(clientId));
});

test('list is therapist-scoped and permits owning therapist to see both visibility types', async (t) => {
  const old = SessionNote.find; t.after(() => { SessionNote.find = old; });
  let filter; const notes = [{ note_type: 'private' }, { note_type: 'shared' }];
  SessionNote.find = (q) => { filter = q; return { sort() { return this; }, limit() { return this; }, populate() { return this; }, lean: async () => notes }; };
  const response = res();
  await controller.list({ therapistId, query: {} }, response);
  assert.equal(String(filter.therapist_id), String(therapistId));
  assert.deepEqual(response.body.notes.map((note) => note.note_type), ['private', 'shared']);
});

test('view, update and delete use therapist-scoped note selectors', async (t) => {
  const oldFindOne = SessionNote.findOne; const oldUpdate = SessionNote.findOneAndUpdate; const oldDelete = SessionNote.findOneAndDelete;
  const oldClientFind = Client.findOne; const oldAccess = entitlements.canAccess;
  t.after(() => { SessionNote.findOne = oldFindOne; SessionNote.findOneAndUpdate = oldUpdate; SessionNote.findOneAndDelete = oldDelete; Client.findOne = oldClientFind; entitlements.canAccess = oldAccess; });
  let detailFilter; let updateFilter; let deleteFilter;
  SessionNote.findOne = (q) => { detailFilter = q; return populatedResult(null); };
  SessionNote.findOneAndUpdate = (q) => { updateFilter = q; return populatedResult(null); };
  SessionNote.findOneAndDelete = async (q) => { deleteFilter = q; return null; };
  Client.findOne = () => selectResult({ _id: clientId });
  entitlements.canAccess = async () => ({ allowed: true });
  const response = res();
  await controller.detail({ params: { id: String(noteId) }, therapistId }, response);
  assert.equal(response.statusCode, 404);
  await controller.update({ params: { id: String(noteId) }, therapistId, body: { client_id: String(clientId), content: 'edited', note_type: 'shared' } }, response);
  assert.equal(response.statusCode, 404);
  await controller.remove({ params: { id: String(noteId) }, therapistId }, response);
  for (const filter of [detailFilter, updateFilter, deleteFilter]) assert.equal(String(filter.therapist_id), String(therapistId));
});

test('edit saves changed content and delete removes the owning therapist note', async (t) => {
  const oldUpdate = SessionNote.findOneAndUpdate; const oldDelete = SessionNote.findOneAndDelete; const oldClientFind = Client.findOne; const oldAccess = entitlements.canAccess;
  t.after(() => { SessionNote.findOneAndUpdate = oldUpdate; SessionNote.findOneAndDelete = oldDelete; Client.findOne = oldClientFind; entitlements.canAccess = oldAccess; });
  let updateFilter; let updateValues; let deleteFilter;
  Client.findOne = () => selectResult({ _id: clientId });
  entitlements.canAccess = async () => ({ allowed: true });
  SessionNote.findOneAndUpdate = (filter, update, options) => {
    updateFilter = filter; updateValues = update.$set; assert.equal(options.runValidators, true);
    return populatedResult({ _id: noteId, ...update.$set });
  };
  SessionNote.findOneAndDelete = async (filter) => { deleteFilter = filter; return { _id: noteId }; };
  const response = res();
  await controller.update({ params: { id: String(noteId) }, therapistId, body: { client_id: String(clientId), content: 'Edited clinical note', note_type: 'shared' } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(updateValues.content, 'Edited clinical note');
  assert.equal(response.body.note.note_type, 'shared');
  await controller.remove({ params: { id: String(noteId) }, therapistId }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(String(updateFilter.therapist_id), String(therapistId));
  assert.equal(String(deleteFilter.therapist_id), String(therapistId));
});

test('notes API mounts only behind therapist authentication; no client-facing notes route exists', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const notesRouter = require('../src/routes/sessionNoteRoutes');
  const layers = notesRouter.stack.filter((layer) => layer.route);
  assert.equal(layers.length, 5);
  assert.ok(notesRouter.stack.some((layer) => layer.name === 'authenticate'));
  const paths = layers.map((layer) => layer.route.path);
  assert.deepEqual(paths, ['/', '/', '/:id', '/:id', '/:id']);
  assert.ok(layers.every((layer) => ['get', 'post', 'put', 'delete'].some((method) => layer.route.methods[method])));
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.match(appSource, /app\.use\('\/api\/notes',\s*sessionNoteRoutes\)/);
  assert.doesNotMatch(appSource, /\/public\/notes/);
});
