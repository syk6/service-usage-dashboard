'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('../src/clean');
const { summarize, aggregate } = require('../src/metrics');

const mk = (date, over = {}) => ({ date, service: 'svc', region: 'r', requests: 1000, errors: 10, p95_ms: 100, cost_usd: 10, ...over });

test('error rate is total errors over total requests, not an average of daily rates', () => {
  const a = aggregate([mk('2026-10-01', { requests: 1000, errors: 100 }), mk('2026-10-02', { requests: 9000, errors: 0 })]);
  assert.equal(a.errorRate, 1); // 100 / 10000 = 1%
});

test('latency is weighted by requests and skips missing values', () => {
  const a = aggregate([mk('2026-10-01', { requests: 1000, p95_ms: 100 }), mk('2026-10-02', { requests: 3000, p95_ms: 200 }), mk('2026-10-03', { p95_ms: null })]);
  assert.equal(a.p95, 175); // (100*1000 + 200*3000) / 4000
});

test('a service with a missing day is compared per day, so it does not look like a drop', () => {
  const rows = [];
  for (let d = 1; d <= 14; d += 1) if (d !== 10) rows.push(mk(`2026-10-${String(d).padStart(2, '0')}`));
  const s = summarize(rows, 7).services[0];
  assert.equal(s.change.requestsChangePct, 0);
  assert.equal(s.flags.length, 0);
});

test('a jump in error rate is flagged', () => {
  const rows = [];
  for (let d = 1; d <= 14; d += 1) rows.push(mk(`2026-10-${String(d).padStart(2, '0')}`, { errors: d > 7 ? 80 : 10 }));
  const s = summarize(rows, 7).services[0];
  assert.ok(s.flags.some((f) => f.kind === 'errors'));
});

test('real data: search is the only service flagged, for errors and latency', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
  const sum = summarize(clean(raw).rows, 7);
  assert.equal(sum.asOf, '2026-10-30');
  assert.equal(sum.totals.attention, 1);
  assert.equal(sum.services[0].name, 'search');
  assert.deepEqual(sum.services[0].flags.map((f) => f.kind).sort(), ['errors', 'latency']);
});

test('real data: the clashing "Payments-API" row must not invent a payments traffic drop', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
  // Without the cleaning step, merging that row by lower-casing would make last week look 6x busier.
  const naive = raw.map((r) => ({ ...r, service: r.service.toLowerCase() }));
  const naivePay = summarize(naive, 7).services.find((s) => s.name === 'payments-api');
  const cleanPay = summarize(clean(raw).rows, 7).services.find((s) => s.name === 'payments-api');
  assert.ok(naivePay.flags.some((f) => f.kind === 'traffic'), 'the naive merge creates a false drop');
  assert.equal(cleanPay.flags.length, 0);
});
