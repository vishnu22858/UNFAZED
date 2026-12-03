const mongoose = require('mongoose');
const Availability = require('../models/Availability');
const Session = require('../models/Session');
const Therapist = require('../models/Therapist');
const service = require('../services/schedulingService');
const { getZonedParts, isValidTimezone } = require('../utils/timezone');
const notificationService = require('../services/notificationService');
const frontendConfig = require('../config/frontend');

async function getAvailability(req, res) {
  const availability = await service.getAvailability(req.therapistId);
  return res.json({ success: true, availability });
}
async function putAvailability(req, res) {
  const availability = await service.saveAvailability(req.therapistId, req.body);
  return res.json({ success: true, availability });
}
async function postOverride(req, res) {
  const override = await service.addOverride(req.therapistId, req.body);
  return res.status(201).json({ success: true, override });
}
async function removeOverride(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid override identifier.' });
  await service.deleteOverride(req.therapistId, req.params.id);
  return res.json({ success: true, message: 'Availability override removed.' });
}
async function getSlots(req, res) {
  const { date, duration } = req.query;
  const timezone = req.query.timezone || 'Asia/Kolkata';
  if (!isValidTimezone(timezone)) return res.status(400).json({ success: false, message: 'Provide a valid IANA timezone.' });
  if (duration !== undefined && (!/^\d+$/.test(duration) || ![30, 45, 60, 90].includes(Number(duration)))) return res.status(400).json({ success: false, message: 'Invalid session duration.' });
  const therapist = await Therapist.findOne({ slug: req.params.slug }).select('_id');
  if (!therapist) return res.status(404).json({ success: false, message: 'Therapist profile not found.' });
  const availability = await Availability.findOne({ therapist_id: therapist._id });
  if (!availability) return res.json({ success: true, timezone, slots: [], durations: [] });
  const slots = await service.findSlots(availability, therapist._id, date, duration ? Number(duration) : undefined);
  return res.json({ success: true, timezone, therapistTimezone: availability.timezone, durations: availability.session_durations, slots: slots.map((slot) => ({ ...slot, localTime: getZonedParts(new Date(slot.startAtUtc), timezone).time, localDate: getZonedParts(new Date(slot.startAtUtc), timezone).date })) });
}
async function postBooking(req, res) {
  let booked;
  try { booked = await service.book(req.body); }
  catch (error) {
    if (error.code === 'FEATURE_ENTITLEMENT_REQUIRED') return res.status(409).json({ success: false, code: 'PRACTICE_AT_CAPACITY', message: 'This therapist is not accepting additional online clients at this time.' });
    throw error;
  }
  notificationService.bookingConfirmed(booked).catch((error) => console.error('Booking notification failed:', error.message));
  return res.status(201).json({ success: true, message: 'Your appointment has been booked.', appointment: {
    id: String(booked._id), therapistId: booked.therapist_id, clientName: booked.client_name,
    startAtUtc: booked.start_at_utc, endAtUtc: booked.end_at_utc, durationMinutes: booked.duration_minutes,
    timezone: booked.timezone, therapistTimezone: booked.therapist_timezone, status: booked.status,
    intakeUrl: new URL(`/intake/${encodeURIComponent(booked.intakeToken)}`, frontendConfig.frontendUrl).toString(),
  } });
}
async function getSessions(req, res) {
  const filter = { therapist_id: req.therapistId };
  if (req.query.status) {
    if (!['booked', 'completed', 'cancelled', 'no_show'].includes(req.query.status)) return res.status(400).json({ success: false, message: 'Invalid session status.' });
    filter.status = req.query.status;
  }
  if (req.query.from || req.query.to) {
    const from = req.query.from ? new Date(req.query.from) : new Date(0);
    const to = req.query.to ? new Date(req.query.to) : new Date('9999-12-31T23:59:59Z');
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) return res.status(400).json({ success: false, message: 'Provide a valid from/to date range.' });
    filter.start_at_utc = { $gte: from, $lt: to };
  }
  const sessions = await Session.find(filter).select('-__v').sort({ start_at_utc: 1 }).limit(250).lean();
  return res.json({ success: true, sessions });
}
async function cancelSession(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid session identifier.' });
  const session = await Session.findOneAndUpdate(
    { _id: req.params.id, therapist_id: req.therapistId, status: 'booked', start_at_utc: { $gt: new Date() } },
    { $set: { status: 'cancelled' } }, { new: true, runValidators: true },
  );
  if (!session) return res.status(404).json({ success: false, message: 'Upcoming booked session not found.' });
  return res.json({ success: true, message: 'Session cancelled.', session });
}

async function markNoShow(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid session identifier.' });
  const session = await Session.findOneAndUpdate(
    { _id: req.params.id, therapist_id: req.therapistId, status: 'booked', end_at_utc: { $lte: new Date() } },
    { $set: { status: 'no_show' } }, { new: true, runValidators: true },
  );
  if (!session) return res.status(409).json({ success: false, message: 'Only a past booked appointment can be marked as a no-show.' });
  return res.json({ success: true, message: 'Appointment marked as a no-show.', session });
}

module.exports = { cancelSession, getAvailability, getSessions, getSlots, markNoShow, postBooking, postOverride, putAvailability, removeOverride };
