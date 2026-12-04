'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { server } = require('../server');

let base;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('GET /api/summary returns services, totals and the data checks', async () => {
  const body = await (await fetch(`${base}/api/summary?days=7`)).json();
  assert.equal(body.services.length, 8);
  assert.ok(body.dataQuality.issues.length >= 6);
  assert.equal(body.services[0].name, 'search');
});

test('days outside 1-14 fall back to 7', async () => {
  const body = await (await fetch(`${base}/api/summary?days=999`)).json();
  assert.equal(body.windowDays, 7);
});

test('GET /api/services/:name is case-insensitive and 404s for unknown names', async () => {
  const ok = await fetch(`${base}/api/services/Payments-API`);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).daily.length, 30);
  assert.equal((await fetch(`${base}/api/services/nope`)).status, 404);
});

test('the page is served at /', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Service health/);
});
