export function initialAnalyticsRange(allowedMonths) {
  if (!Number.isInteger(allowedMonths) || allowedMonths < 1) return 6;
  return Math.min(6, allowedMonths);
}

export function analyticsRequest(api, months) {
  return api.get('/analytics', { params: { months } });
}
