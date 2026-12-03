const Notification = require('../models/Notification');
const Client = require('../models/Client');
const Session = require('../models/Session');
const whatsapp = require('./whatsappProvider');
const REMINDER_LEAD_TIME_MS = 24 * 60 * 60_000;
const DEFAULT_REMINDER_RECOVERY_WINDOW_MS = 24 * 60 * 60_000;
const MAX_REMINDER_RECOVERY_WINDOW_MS = 7 * 24 * 60 * 60_000;

function getReminderRecoveryWindowMs(env = process.env) {
  const configured = Number(env.REMINDER_RECOVERY_WINDOW_MS);
  if (!Number.isSafeInteger(configured) || configured < 60_000 || configured > MAX_REMINDER_RECOVERY_WINDOW_MS) return DEFAULT_REMINDER_RECOVERY_WINDOW_MS;
  return configured;
}

const templates = {
  booking_confirmed: (s) => ['Appointment confirmed', `Your appointment is booked for ${new Date(s.start_at_utc).toISOString()}.`],
  payment_captured: () => ['Payment received', 'Your payment was successfully captured.'],
  session_completed: () => ['Session follow-up', 'Your therapist marked the session complete. You can send a follow-up message in chat.'],
  session_reminder: (s) => ['Session reminder', `Your appointment is coming up at ${new Date(s.start_at_utc).toISOString()}.`],
};
async function notify({ type, eventKey, therapistId, clientId, session, data = {} }) {
  const client = clientId ? await Client.findOne({ _id: clientId, therapist_id: therapistId }).select('phone') : null;
  if (!client) return null;
  const [title, message] = templates[type](session || {});
  let notification;
  try { notification = await Notification.create({ therapist_id: therapistId, client_id: clientId, event_key: eventKey, type, title, message, data }); }
  catch (error) { if (error.code === 11000) return Notification.findOne({ event_key: eventKey }); throw error; }
  try { const result = await whatsapp.send({ to: client.phone, message }); notification.provider_status = result.status; }
  catch (error) { notification.provider_status = 'failed'; notification.provider_error = String(error.message || 'Provider unavailable').slice(0, 300); }
  await notification.save(); return notification;
}
async function bookingConfirmed(session) { return notify({ type: 'booking_confirmed', eventKey: `booking:${session._id}`, therapistId: session.therapist_id, clientId: session.client_id, session, data: { sessionId: String(session._id) } }); }
async function paymentCaptured(payment) { return notify({ type: 'payment_captured', eventKey: `payment:${payment._id}`, therapistId: payment.therapist_id, clientId: payment.client_id, data: { paymentId: String(payment._id) } }); }
async function sessionCompleted(session) { return notify({ type: 'session_completed', eventKey: `completed:${session._id}`, therapistId: session.therapist_id, clientId: session.client_id, session, data: { sessionId: String(session._id) } }); }
async function scanReminders(now = new Date()) {
  // Recover reminders only while the appointment remains upcoming and its 24h due time
  // is no more than the configured recovery window old (24h by default, max 7 days).
  const recoveryWindow = getReminderRecoveryWindowMs();
  const latestStart = new Date(now.getTime() + REMINDER_LEAD_TIME_MS);
  const earliestStart = new Date(now.getTime() + REMINDER_LEAD_TIME_MS - recoveryWindow);
  const sessions = await Session.find({
    status: 'booked',
    start_at_utc: { $gt: now, $lte: latestStart, $gte: earliestStart },
  }).select('_id therapist_id client_id start_at_utc').lean();
  for (const session of sessions) await notify({ type: 'session_reminder', eventKey: `reminder24h:${session._id}`, therapistId: session.therapist_id, clientId: session.client_id, session, data: { sessionId: String(session._id) } });
  return sessions.length;
}
async function checkReminders(now = new Date()) { return scanReminders(now); }
async function recoverMissedReminders(now = new Date()) { return scanReminders(now); }
async function list({ role, userId }) { return Notification.find(role === 'therapist' ? { therapist_id: userId } : { client_id: userId }).sort({ createdAt: -1 }).limit(100).lean(); }
async function markRead({ role, userId, id }) {
  const filter = role === 'therapist' ? { _id: id, therapist_id: userId } : { _id: id, client_id: userId };
  const field = role === 'therapist' ? 'therapist_read_at' : 'client_read_at';
  return Notification.findOneAndUpdate(filter, { $set: { [field]: new Date() } }, { new: true });
}
module.exports = { bookingConfirmed, checkReminders, getReminderRecoveryWindowMs, list, markRead, notify, paymentCaptured, recoverMissedReminders, sessionCompleted };
