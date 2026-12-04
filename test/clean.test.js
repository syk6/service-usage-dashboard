'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('../src/clean');

const row = (over = {}) => ({ date: '2026-10-01', service: 'auth-api', region: 'ap-south-1', requests: 1000, errors: 10, p95_ms: 100, cost_usd: 5, ...over });

test('an exact duplicate row is kept once and reported', () => {
  const { rows, issues } = clean([row(), row()]);
  assert.equal(rows.length, 1);
  assert.equal(issues.filter((i) => i.type === 'duplicate').length, 1);
});

test('a row that differs only by name capitalisation is merged when it does not clash', () => {
  const { rows, issues } = clean([row({ service: 'Auth-API' })]);
  assert.equal(rows[0].service, 'auth-api');
  assert.ok(issues.some((i) => i.type === 'renamed'));
});

test('a differently-capitalised row that clashes with the real row is left out, not mixed in', () => {
  const real = row({ service: 'payments-api', requests: 90000 });
  const odd = row({ service: 'Payments-API', requests: 600000 });
  const { rows, issues } = clean([odd, real]); // odd arrives first on purpose
  assert.equal(rows.length, 1);
  assert.equal(rows[0].requests, 90000);
  assert.ok(issues.some((i) => i.type === 'conflict'));
});

test('a missing p95 stays missing; it is never turned into zero', () => {
  const { rows, issues } = clean([row({ p95_ms: null })]);
  assert.equal(rows[0].p95_ms, null);
  assert.ok(issues.some((i) => i.type === 'missing-value'));
});

test('a negative cost is treated as missing, not flipped', () => {
  const { rows, issues } = clean([row({ cost_usd: -130.28 })]);
  assert.equal(rows[0].cost_usd, null);
  assert.ok(issues.some((i) => i.type === 'negative-value'));
});

test('numbers stored as strings are converted', () => {
  const { rows } = clean([row({ requests: '2500' })]);
  assert.equal(rows[0].requests, 2500);
});

test('a day with no row is reported, not invented', () => {
  const { rows, issues } = clean([row({ date: '2026-10-01' }), row({ date: '2026-10-02' }), row({ date: '2026-10-01', service: 'search' })]);
  assert.equal(rows.length, 3);
  assert.ok(issues.some((i) => i.type === 'missing-day' && i.service === 'search' && i.date === '2026-10-02'));
});

test('the real file: 241 rows in, one duplicate and one clashing row out, eight services', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
  const { rows, issues } = clean(raw);
  assert.equal(raw.length, 241);
  assert.equal(rows.length, 239);
  assert.equal(new Set(rows.map((r) => r.service)).size, 8);
  const types = issues.map((i) => i.type);
  assert.ok(types.includes('duplicate') && types.includes('conflict') && types.includes('negative-value') && types.includes('missing-day'));
  assert.equal(rows.filter((r) => r.p95_ms === null).length, 2);
});
