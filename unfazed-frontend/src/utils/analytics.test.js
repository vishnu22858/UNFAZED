import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsRequest, initialAnalyticsRange } from './analytics.js';

test('initial analytics load uses the same request construction as duration changes', async () => {
  const requests = [];
  const api = { get: async (...args) => { requests.push(args); return { data: { analytics: {} } }; } };

  const initialRange = initialAnalyticsRange(6);
  await analyticsRequest(api, initialRange);
  await analyticsRequest(api, 1);
  await analyticsRequest(api, 6);

  assert.deepEqual(requests, [
    ['/analytics', { params: { months: 6 } }],
    ['/analytics', { params: { months: 1 } }],
    ['/analytics', { params: { months: 6 } }],
  ]);
});

test('initial analytics range respects configured tier depth', () => {
  assert.equal(initialAnalyticsRange(3), 3);
  assert.equal(initialAnalyticsRange(12), 6);
  assert.equal(initialAnalyticsRange(undefined), 6);
});
