'use strict';
// A tiny API plus the page. No dependencies: `npm start` and open http://localhost:3000

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('./src/clean');
const { summarize, dailySeries } = require('./src/metrics');

const PORT = Number(process.env.PORT) || 3000;
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'service-usage.json'), 'utf8'));
const { rows, issues } = clean(raw); // cleaned once at start-up

function parseDays(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 14 ? n : 7;
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return send(res, 405, { error: 'GET only' });

  if (url.pathname === '/api/summary') {
    const summary = summarize(rows, parseDays(url.searchParams.get('days')));
    // The page re-fetches per service, so the summary can drop the daily series to stay small.
    summary.services = summary.services.map(({ series, ...rest }) => ({ ...rest, spark: series.map((d) => d.errorRate) }));
    return send(res, 200, { ...summary, dataQuality: { rowsRead: raw.length, rowsUsed: rows.length, issues } });
  }

  const match = url.pathname.match(/^\/api\/services\/([^/]+)$/);
  if (match) {
    const name = decodeURIComponent(match[1]).toLowerCase();
    const mine = rows.filter((r) => r.service === name);
    if (!mine.length) return send(res, 404, { error: `Unknown service "${name}"` });
    return send(res, 200, { name, region: mine[0].region, daily: dailySeries(mine) });
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'), 'text/html; charset=utf-8');
  }
  return send(res, 404, { error: 'Not found' });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Dashboard running at http://localhost:${PORT}`));
}

module.exports = { server };
