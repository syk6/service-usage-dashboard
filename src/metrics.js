'use strict';
// Turns clean rows into the numbers the page shows: this window vs the one before it.

const DAY = 86400000;
const toTime = (d) => Date.parse(`${d}T00:00:00Z`);
const toDate = (t) => new Date(t).toISOString().slice(0, 10);

function addDays(date, n) {
  return toDate(toTime(date) + n * DAY);
}

// Totals for a group of rows. Rates and averages only use the values that exist.
function aggregate(rows) {
  const days = new Set(rows.map((r) => r.date)).size;
  let requests = 0;
  let errors = 0;
  let latencyWeight = 0;
  let latencySum = 0;
  let cost = 0;
  let costDays = new Set();
  for (const r of rows) {
    requests += r.requests || 0;
    errors += r.errors || 0;
    if (r.p95_ms !== null && r.requests) {
      latencySum += r.p95_ms * r.requests; // busier days count for more
      latencyWeight += r.requests;
    }
    if (r.cost_usd !== null) {
      cost += r.cost_usd;
      costDays.add(r.date);
    }
  }
  return {
    days,
    requests,
    errors,
    requestsPerDay: days ? requests / days : 0,
    errorRate: requests ? (errors / requests) * 100 : 0, // percent
    p95: latencyWeight ? latencySum / latencyWeight : null,
    cost,
    costPerDay: costDays.size ? cost / costDays.size : 0,
  };
}

const pct = (now, before) => (before ? ((now - before) / before) * 100 : null);

function compare(cur, prev) {
  return {
    requestsChangePct: pct(cur.requestsPerDay, prev.requestsPerDay),
    errorRateChangePts: cur.errorRate - prev.errorRate,
    errorRateRatio: prev.errorRate ? cur.errorRate / prev.errorRate : null,
    p95ChangePct: cur.p95 !== null && prev.p95 !== null ? pct(cur.p95, prev.p95) : null,
    p95ChangeMs: cur.p95 !== null && prev.p95 !== null ? cur.p95 - prev.p95 : null,
    costChangePct: pct(cur.costPerDay, prev.costPerDay),
  };
}

// What deserves a look. Thresholds are deliberately simple and written down in the README.
function flagsFor(cur, prev, change) {
  const flags = [];
  if (change.errorRateChangePts >= 0.2 && change.errorRateRatio !== null && change.errorRateRatio >= 1.5) {
    flags.push({ kind: 'errors', severity: 3, text: `error rate ${prev.errorRate.toFixed(2)}% → ${cur.errorRate.toFixed(2)}%` });
  }
  if (change.p95ChangePct !== null && change.p95ChangePct >= 20 && change.p95ChangeMs >= 20) {
    flags.push({ kind: 'latency', severity: 2, text: `p95 latency ${Math.round(prev.p95)} ms → ${Math.round(cur.p95)} ms` });
  }
  if (change.costChangePct !== null && change.costChangePct >= 25) {
    flags.push({ kind: 'cost', severity: 1, text: `cost per day up ${change.costChangePct.toFixed(0)}%` });
  }
  if (change.requestsChangePct !== null && change.requestsChangePct <= -30) {
    flags.push({ kind: 'traffic', severity: 2, text: `traffic down ${Math.abs(change.requestsChangePct).toFixed(0)}% per day (could be an outage upstream or lost customers)` });
  }
  return flags;
}

function dailySeries(rows) {
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  return [...byDate.keys()].sort().map((date) => {
    const a = aggregate(byDate.get(date));
    return { date, requests: a.requests, errors: a.errors, errorRate: a.errorRate, p95: a.p95, cost: a.cost };
  });
}

function summarize(rows, days = 7) {
  if (!rows.length) return { asOf: null, windowDays: days, services: [], totals: null, insights: [] };
  const asOf = rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0].date);
  const curStart = addDays(asOf, -(days - 1));
  const prevStart = addDays(asOf, -(2 * days - 1));
  const inCur = (r) => r.date >= curStart && r.date <= asOf;
  const inPrev = (r) => r.date >= prevStart && r.date < curStart;

  const names = [...new Set(rows.map((r) => r.service))].sort();
  const services = names.map((name) => {
    const mine = rows.filter((r) => r.service === name);
    const cur = aggregate(mine.filter(inCur));
    const prev = aggregate(mine.filter(inPrev));
    const change = compare(cur, prev);
    const flags = flagsFor(cur, prev, change);
    return {
      name,
      region: mine[0].region,
      current: cur,
      previous: prev,
      change,
      flags,
      score: flags.reduce((s, f) => s + f.severity, 0),
      series: dailySeries(mine),
    };
  });
  services.sort((a, b) => b.score - a.score || b.current.errorRate - a.current.errorRate);

  const curAll = aggregate(rows.filter(inCur));
  const prevAll = aggregate(rows.filter(inPrev));
  const insights = services
    .filter((s) => s.flags.length)
    .map((s) => `${s.name}: ${s.flags.map((f) => f.text).join('; ')}.`);

  return {
    asOf,
    windowDays: days,
    window: { from: curStart, to: asOf },
    previousWindow: { from: prevStart, to: addDays(curStart, -1) },
    totals: {
      attention: services.filter((s) => s.score > 0).length,
      serviceCount: services.length,
      current: curAll,
      previous: prevAll,
      change: compare(curAll, prevAll),
    },
    services,
    insights,
  };
}

module.exports = { summarize, aggregate, dailySeries, addDays };
