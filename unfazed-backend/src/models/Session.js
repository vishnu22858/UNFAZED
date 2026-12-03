const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema({
  therapist_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Therapist', required: true, index: true },
  client_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', default: null, index: true },
  client_name: { type: String, required: true, trim: true, maxlength: 100 },
  client_email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  // UTC timestamps are canonical. The date/time strings retain the therapist's wall-clock schedule.
  session_date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  start_time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  end_time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  start_at_utc: { type: Date, required: true },
  end_at_utc: { type: Date, required: true },
  duration_minutes: { type: Number, enum: [30, 45, 60, 90], required: true },
  timezone: { type: String, required: true },
  therapist_timezone: { type: String, required: true },
  status: { type: String, enum: ['booked', 'completed', 'cancelled', 'no_show'], default: 'booked', required: true },
  package_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ClientPackage', default: null },
}, { timestamps: true });

sessionSchema.index(
  { therapist_id: 1, start_at_utc: 1 },
  { unique: true, partialFilterExpression: { status: 'booked' }, name: 'unique_booked_therapist_start' },
);
sessionSchema.index({ therapist_id: 1, status: 1, start_at_utc: 1, end_at_utc: 1 });

module.exports = mongoose.model('Session', sessionSchema);
