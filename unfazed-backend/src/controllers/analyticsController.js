const mongoose = require('mongoose');
const Client = require('../models/Client');
const Payment = require('../models/Payment');
const Session = require('../models/Session');
const entitlements = require('../services/entitlementService');
const { getZonedParts, startOfLocalDateUtc } = require('../utils/timezone');

function monthKey(date) { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; }
function dateForMonth(year, month) { return `${year}-${String(month).padStart(2, '0')}-01`; }

async function dashboard(req, res) {
  let parsedMonths = req.query.months === undefined ? null : Number(req.query.months);
  if (parsedMonths !== null && (!Number.isInteger(parsedMonths) || parsedMonths < 1 || parsedMonths > 36)) return res.status(400).json({ success: false, message: 'Choose a trend range from 1 to 36 months.' });
  const analytics = await entitlements.canAccess(req.therapistId, 'analytics_access');
  if (!analytics.allowed) return entitlements.entitlementResponse(res, analytics);
  const configuredDepth = await entitlements.canAccess(req.therapistId, 'analytics_depth_months', parsedMonths === null ? undefined : parsedMonths);
  if (parsedMonths === null) {
    if (!Number.isInteger(configuredDepth.limit) || configuredDepth.limit < 1) return entitlements.entitlementResponse(res, configuredDepth);
    parsedMonths = Math.min(6, configuredDepth.limit);
  } else if (!configuredDepth.allowed) return entitlements.entitlementResponse(res, configuredDepth);
  if (parsedMonths > 6) {
    const detailed = await entitlements.canAccess(req.therapistId, 'detailed_analytics');
    if (!detailed.allowed) return entitlements.entitlementResponse(res, detailed);
  }
  const therapistObjectId = new mongoose.Types.ObjectId(req.therapistId);
  const now = getZonedParts(new Date(), 'Asia/Kolkata');
  const firstMonth = new Date(Date.UTC(now.year, now.month - parsedMonths, 1));
  const afterLastMonth = new Date(Date.UTC(now.year, now.month, 1));
  const from = startOfLocalDateUtc(dateForMonth(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + 1), 'Asia/Kolkata');
  const until = startOfLocalDateUtc(dateForMonth(afterLastMonth.getUTCFullYear(), afterLastMonth.getUTCMonth() + 1), 'Asia/Kolkata');
  const [revenueRows, clientRows, sessionRows] = await Promise.all([
    Payment.aggregate([
      { $match: { therapist_id: therapistObjectId, status: 'captured', paid_at: { $gte: from, $lt: until } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paid_at', timezone: 'Asia/Kolkata' } }, revenuePaise: { $sum: '$gross_amount_paise' }, paymentCount: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Client.aggregate([
      { $match: { therapist_id: therapistObjectId, status: 'active' } },
      { $count: 'activeClients' },
    ]),
    Session.aggregate([
      { $match: { therapist_id: therapistObjectId, status: { $in: ['completed', 'no_show'] } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);
  const revenueByMonth = new Map(revenueRows.map((row) => [row._id, row]));
  const revenueTrend = [];
  for (let i = 0; i < parsedMonths; i += 1) {
    const month = new Date(Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + i, 1));
    const key = monthKey(month); const row = revenueByMonth.get(key);
    revenueTrend.push({ month: key, revenuePaise: row?.revenuePaise || 0, paymentCount: row?.paymentCount || 0 });
  }
  const statuses = Object.fromEntries(sessionRows.map((row) => [row._id, row.count]));
  const completed = statuses.completed || 0; const noShows = statuses.no_show || 0;
  const eligibleSessions = completed + noShows;
  return res.json({ success: true, analytics: {
    currency: 'INR', rangeMonths: parsedMonths, revenueTrend,
    activeClients: clientRows[0]?.activeClients || 0,
    noShowRate: eligibleSessions ? noShows / eligibleSessions : 0,
    noShowCount: noShows, eligibleSessionCount: eligibleSessions,
  } });
}

module.exports = { dashboard };
