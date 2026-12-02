const mongoose = require('mongoose');

const timeWindowSchema = new mongoose.Schema({
  startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
}, { _id: false });

const weeklyDaySchema = new mongoose.Schema({
  dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
  windows: { type: [timeWindowSchema], default: [] },
}, { _id: false });

const overrideSchema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  type: { type: String, enum: ['available', 'blocked'], required: true },
  allDay: { type: Boolean, default: false },
  windows: { type: [timeWindowSchema], default: [] },
  note: { type: String, default: '', maxlength: 200, trim: true },
}, { timestamps: true });

const availabilitySchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, unique: true },
  timezone: { type: String, required: true, default: 'Asia/Kolkata' },
  weekly: { type: [weeklyDaySchema], default: [] },
  session_durations: { type: [Number], enum: [30, 45, 60, 90], default: [30, 45, 60, 90] },
  buffer_minutes: { type: Number, min: 0, max: 60, default: 0 },
  overrides: { type: [overrideSchema], default: [] },
  booking_revision: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('Availability', availabilitySchema);
