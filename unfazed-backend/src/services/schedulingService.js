const mongoose = require('mongoose');
const Availability = require('../models/Availability');
const Session = require('../models/Session');
const Therapist = require('../models/Therapist');
const Client = require('../models/Client');
const IntakeLink = require('../models/IntakeLink');
const ClientEntitlements = require('./entitlementService');
const crypto = require('crypto');
const {
  addCalendarDays, getZonedParts, isValidDateString, localDateTimeToUtc,
  minutesToTime, startOfLocalDateUtc, timeToMinutes,
} = require('../utils/timezone');

function httpError(status, message) { const error = new Error(message); error.status = status; return error; }
function validWindows(windows) {
  if (!Array.isArray(windows) || windows.some((window) => !window || typeof window !== 'object'
    || typeof window.startTime !== 'string' || typeof window.endTime !== 'string')) return false;
  const sorted = [...windows].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  return sorted.every((window, index) => {
    if (!window || !/^([01]\d|2[0-3]):[0-5]\d$/.test(window.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(window.endTime)) return false;
    const start = timeToMinutes(window.startTime); const end = timeToMinutes(window.endTime);
    return end > start && (!index || start >= timeToMinutes(sorted[index - 1].endTime));
  });
}
function validateAvailability(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw httpError(400, 'Availability must be an object.');
  const timezone = input.timezone || 'Asia/Kolkata';
  if (typeof timezone !== 'string' || !Intl.DateTimeFormat().resolvedOptions().timeZone || !isTimezone(timezone)) throw httpError(400, 'Provide a valid IANA timezone.');
  if (!Array.isArray(input.weekly) || input.weekly.length > 7) throw httpError(400, 'Weekly availability must contain up to seven weekdays.');
  const seen = new Set();
  const weekly = input.weekly.map((day) => {
    if (!day || typeof day !== 'object' || !Number.isInteger(day.dayOfWeek) || day.dayOfWeek < 0 || day.dayOfWeek > 6 || seen.has(day.dayOfWeek)) throw httpError(400, 'Each weekday must appear once, from 0 (Sunday) to 6 (Saturday).');
    seen.add(day.dayOfWeek);
    if (!validWindows(day.windows)) throw httpError(400, 'Availability windows must have valid, non-overlapping start and end times.');
    return { dayOfWeek: day.dayOfWeek, windows: day.windows.map((w) => ({ startTime: w.startTime, endTime: w.endTime })) };
  });
  const durations = input.session_durations;
  if (!Array.isArray(durations) || !durations.length || durations.some((v) => ![30, 45, 60, 90].includes(v)) || new Set(durations).size !== durations.length) throw httpError(400, 'Choose one or more session durations: 30, 45, 60 or 90 minutes.');
  const buffer = input.buffer_minutes;
  if (!Number.isInteger(buffer) || buffer < 0 || buffer > 60) throw httpError(400, 'Buffer time must be a whole number from 0 to 60 minutes.');
  return { timezone, weekly, session_durations: durations, buffer_minutes: buffer };
}
function isTimezone(value) { try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; } }

function getDayWindows(config, date) {
  const overrides = config.overrides.filter((o) => o.date === date);
  const available = overrides.filter((o) => o.type === 'available');
  const blocked = overrides.filter((o) => o.type === 'blocked');
  let base = available.length
    ? available.flatMap((o) => o.allDay ? [{ startTime: '00:00', endTime: '23:59' }] : o.windows)
    : (config.weekly.find((d) => d.dayOfWeek === new Date(`${date}T00:00:00Z`).getUTCDay())?.windows || []);
  const blocks = blocked.flatMap((o) => o.allDay ? [{ startTime: '00:00', endTime: '24:00' }] : o.windows);
  return base.flatMap((window) => {
    let ranges = [[timeToMinutes(window.startTime), timeToMinutes(window.endTime)]];
    for (const block of blocks) {
      const bs = block.startTime === '00:00' && block.endTime === '24:00' ? 0 : timeToMinutes(block.startTime);
      const be = block.endTime === '24:00' ? 1440 : timeToMinutes(block.endTime);
      ranges = ranges.flatMap(([s, e]) => be <= s || bs >= e ? [[s, e]] : [[s, Math.max(s, bs)], [Math.min(e, be), e]].filter(([a, b]) => b > a));
    }
    return ranges.map(([start, end]) => ({ start, end }));
  });
}

async function findSlots(config, therapistId, date, duration, now = new Date()) {
  if (!isValidDateString(date)) throw httpError(400, 'Provide a valid date in YYYY-MM-DD format.');
  if (duration && !config.session_durations.includes(duration)) throw httpError(400, 'That session duration is not available.');
  const durations = duration ? [duration] : config.session_durations;
  const dayStart = startOfLocalDateUtc(date, config.timezone);
  const dayEnd = startOfLocalDateUtc(addCalendarDays(date, 1), config.timezone);
  const sessions = await Session.find({ therapist_id: therapistId, status: 'booked', start_at_utc: { $lt: dayEnd }, end_at_utc: { $gt: dayStart } }).select('start_at_utc end_at_utc duration_minutes').lean();
  const occupied = sessions.map((s) => [s.start_at_utc.getTime(), s.end_at_utc.getTime()]);
  const slots = [];
  for (const window of getDayWindows(config, date)) {
    for (let start = window.start; start < window.end; start += 15) {
      for (const minutes of durations) {
        const end = start + minutes;
        if (end > window.end) continue;
        let startUtc; let endUtc;
        try { startUtc = localDateTimeToUtc(date, minutesToTime(start), config.timezone); endUtc = localDateTimeToUtc(date, minutesToTime(end), config.timezone); }
        catch (error) { if (error instanceof RangeError) continue; throw error; }
        if (startUtc <= now) continue;
        const startMs = startUtc.getTime(); const endMs = endUtc.getTime();
        const conflict = occupied.some(([a, b]) => startMs < b + config.buffer_minutes * 60_000 && endMs + config.buffer_minutes * 60_000 > a);
        if (!conflict) slots.push({ startAtUtc: startUtc.toISOString(), endAtUtc: endUtc.toISOString(), startTime: minutesToTime(start), endTime: minutesToTime(end), durationMinutes: minutes });
      }
    }
  }
  return slots.sort((a, b) => a.startAtUtc.localeCompare(b.startAtUtc) || a.durationMinutes - b.durationMinutes);
}

async function getAvailability(therapistId) { return Availability.findOne({ therapist_id: therapistId }).lean(); }
async function saveAvailability(therapistId, input) {
  const values = validateAvailability(input);
  return Availability.findOneAndUpdate({ therapist_id: therapistId }, { $set: values, $setOnInsert: { therapist_id: therapistId } }, { upsert: true, new: true, runValidators: true });
}
function validateOverride(input) {
  if (!input || !isValidDateString(input.date) || !['available', 'blocked'].includes(input.type)) throw httpError(400, 'Provide a valid date and override type (available or blocked).');
  const allDay = Boolean(input.allDay);
  if (input.allDay !== undefined && typeof input.allDay !== 'boolean') throw httpError(400, 'allDay must be true or false.');
  if (!allDay && (!validWindows(input.windows) || !input.windows.length)) throw httpError(400, 'Provide at least one valid time window, or mark the override as all day.');
  if (input.type === 'available' && input.allDay) throw httpError(400, 'Available overrides require one or more time windows.');
  const windows = allDay ? [] : input.windows.map((w) => ({ startTime: w.startTime, endTime: w.endTime }));
  return { date: input.date, type: input.type, allDay, windows, note: typeof input.note === 'string' ? input.note.slice(0, 200) : '' };
}
async function addOverride(therapistId, input) {
  const override = validateOverride(input);
  const config = await Availability.findOne({ therapist_id: therapistId });
  if (!config) throw httpError(409, 'Save your weekly availability before adding an override.');
  config.overrides.push(override); await config.save();
  return config.overrides[config.overrides.length - 1];
}
async function deleteOverride(therapistId, overrideId) {
  const result = await Availability.updateOne({ therapist_id: therapistId }, { $pull: { overrides: { _id: overrideId } } });
  if (!result.modifiedCount) throw httpError(404, 'Availability override not found.');
}
async function book(input) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Booking details are required.');
  const { slug, startAtUtc, durationMinutes, clientName, clientEmail, timezone } = input;
  if (typeof slug !== 'string' || !slug || ![30, 45, 60, 90].includes(durationMinutes) || typeof startAtUtc !== 'string' || !Number.isFinite(Date.parse(startAtUtc)) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(startAtUtc)) throw httpError(400, 'Invalid booking date, time or duration.');
  if (typeof clientName !== 'string' || clientName.trim().length < 2 || clientName.trim().length > 100) throw httpError(400, 'Name must be between 2 and 100 characters.');
  if (typeof clientEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail) || clientEmail.length > 254) throw httpError(400, 'Provide a valid email address.');
  if (!isTimezone(timezone)) throw httpError(400, 'Provide a valid IANA timezone.');
  const therapist = await Therapist.findOne({ slug }).select('_id');
  if (!therapist) throw httpError(404, 'Therapist profile not found.');
  const requestedStart = new Date(startAtUtc);
  if (requestedStart <= new Date()) throw httpError(400, 'Appointments must be scheduled in the future.');

  let created; let client; let intakeToken;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const config = await Availability.findOneAndUpdate({ therapist_id: therapist._id }, { $inc: { booking_revision: 1 } }, { new: true, session });
      if (!config) throw httpError(409, 'This therapist is not accepting online bookings yet.');
      const local = getZonedParts(requestedStart, config.timezone);
      const candidates = await findSlots(config, therapist._id, local.date, durationMinutes, new Date());
      const match = candidates.find((slot) => slot.startAtUtc === requestedStart.toISOString());
      if (!match) throw httpError(409, 'This appointment slot is no longer available. Please choose another time.');
      const booked = await Session.find({ therapist_id: therapist._id, status: 'booked', start_at_utc: { $lt: new Date(match.endAtUtc), $gte: new Date(new Date(match.startAtUtc).getTime() - 24 * 60 * 60_000) } }).select('start_at_utc end_at_utc').session(session).lean();
      const conflict = booked.some((item) => {
        const a = item.start_at_utc.getTime(); const b = item.end_at_utc.getTime(); const start = requestedStart.getTime(); const end = Date.parse(match.endAtUtc); const buffer = config.buffer_minutes * 60_000;
        return start < b + buffer && end + buffer > a;
      });
      if (conflict) throw httpError(409, 'This appointment slot was just booked. Please choose another time.');
      const end = new Date(match.endAtUtc); const endLocal = getZonedParts(end, config.timezone);
      const normalizedEmail = clientEmail.trim().toLowerCase();
      client = await Client.findOne({ therapist_id: therapist._id, email: normalizedEmail }).session(session);
      if (!client) {
        await ClientEntitlements.reserveActiveClientSlot(therapist._id, session);
        [client] = await Client.create([{ therapist_id: therapist._id, full_name: clientName.trim(), email: normalizedEmail, status: 'active' }], { session });
      } else if (client.status === 'inactive') {
        await ClientEntitlements.reserveActiveClientSlot(therapist._id, session);
        client.status = 'active'; await client.save({ session });
      }
      [created] = await Session.create([{
        therapist_id: therapist._id, client_id: client._id, client_name: clientName.trim(), client_email: normalizedEmail,
        session_date: local.date, start_time: match.startTime, end_time: endLocal.date === local.date ? endLocal.time : '00:00',
        start_at_utc: requestedStart, end_at_utc: end, duration_minutes: durationMinutes,
        timezone, therapist_timezone: config.timezone,
      }], { session });
      intakeToken = crypto.randomBytes(32).toString('base64url');
      await IntakeLink.create([{
        therapist_id: therapist._id, client_id: client._id, session_id: created._id,
        token_hash: crypto.createHash('sha256').update(intakeToken).digest('hex'),
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      }], { session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 11000) throw httpError(409, 'This appointment slot was just booked. Please choose another time.');
    throw error;
  } finally { await session.endSession(); }
  return { ...created.toObject(), client_id: client._id, intakeToken };
}

module.exports = { addOverride, book, deleteOverride, findSlots, getAvailability, saveAvailability, httpError };
