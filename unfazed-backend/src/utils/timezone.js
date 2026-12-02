const formatterCache = new Map();

function isValidTimezone(timezone) {
  if (typeof timezone !== 'string' || !timezone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getFormatter(timezone) {
  if (!formatterCache.has(timezone)) {
    formatterCache.set(timezone, new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    }));
  }
  return formatterCache.get(timezone);
}

function getZonedParts(instant, timezone) {
  const parts = Object.fromEntries(getFormatter(timezone).formatToParts(instant).map(({ type, value }) => [type, value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

function localDateTimeToUtc(date, time, timezone) {
  if (!isValidDateString(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !isValidTimezone(timezone)) {
    throw new TypeError('Invalid local date, time, or IANA timezone.');
  }

  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let estimate = target;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const local = getZonedParts(new Date(estimate), timezone);
    const represented = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second, 0);
    const correction = target - represented;
    if (correction === 0) break;
    estimate += correction;
  }

  // Find both sides of a repeated DST hour and choose the earlier instant consistently.
  const candidates = [];
  for (let offsetMinutes = -180; offsetMinutes <= 180; offsetMinutes += 15) {
    const candidate = new Date(estimate + offsetMinutes * 60_000);
    const local = getZonedParts(candidate, timezone);
    if (local.date === date && local.time === time && local.second === 0) candidates.push(candidate);
  }

  if (candidates.length === 0) throw new RangeError('This local time does not exist because of a timezone clock change.');
  return new Date(Math.min(...candidates.map((candidate) => candidate.getTime())));
}

function startOfLocalDateUtc(date, timezone) {
  for (let minute = 0; minute < 240; minute += 15) {
    const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    try {
      return localDateTimeToUtc(date, time, timezone);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  throw new RangeError('No local time exists for this date in the selected timezone.');
}

function addCalendarDays(date, amount) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function minutesToTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function timeToMinutes(time) {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

module.exports = {
  addCalendarDays,
  getZonedParts,
  isValidDateString,
  isValidTimezone,
  localDateTimeToUtc,
  minutesToTime,
  startOfLocalDateUtc,
  timeToMinutes,
};
