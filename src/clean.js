'use strict';
// Turns the raw usage rows into rows we can trust, and records every fix as an "issue"
// so the page and README can say exactly what was changed.

const NUMERIC = ['requests', 'errors', 'p95_ms', 'cost_usd'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toNumber(value) {
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) return Number(value);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sameValues(a, b) {
  return NUMERIC.every((k) => a[k] === b[k]);
}

function clean(raw) {
  const issues = [];
  const note = (type, message, row) => issues.push({ type, message, date: row && row.date, service: row && row.service });

  // Pass 1: normalise each row on its own.
  const prepared = [];
  for (const original of raw) {
    const row = { ...original };
    row.service = String(row.service || '').trim().toLowerCase();
    row.originalName = String(original.service || '').trim();
    row.renamed = row.originalName !== row.service;
    if (!DATE_RE.test(String(row.date))) {
      note('bad-date', `Dropped a row with an unreadable date (${JSON.stringify(original.date)}).`, row);
      continue;
    }
    if (!row.service) {
      note('no-service', `Dropped a row on ${row.date} with no service name.`, row);
      continue;
    }
    for (const k of NUMERIC) {
      const v = toNumber(row[k]);
      if (row[k] !== null && row[k] !== undefined && v === null) {
        note('bad-number', `${row.service} ${row.date}: ${k} was not a number, treated as missing.`, row);
      } else if (v === null) {
        note('missing-value', `${row.service} ${row.date}: ${k} is missing, left out of the averages (not counted as zero).`, row);
      } else if (v < 0) {
        note('negative-value', `${row.service} ${row.date}: ${k} was ${v}, which cannot be negative. Treated as missing instead of guessing the sign.`, row);
      }
      row[k] = v !== null && v >= 0 ? v : null;
    }
    prepared.push(row);
  }

  // Pass 2: one row per date + service + region. Rows whose name only differed by case go last,
  // so the properly named row wins when the two disagree.
  const ordered = [...prepared.filter((r) => !r.renamed), ...prepared.filter((r) => r.renamed)];
  const kept = new Map();
  for (const row of ordered) {
    const key = `${row.date}|${row.service}|${row.region}`;
    const existing = kept.get(key);
    if (!existing) {
      kept.set(key, row);
      if (row.renamed) note('renamed', `Service name "${row.service}" appeared with different capitalisation on ${row.date}; merged under "${row.service}".`, row);
    } else if (sameValues(existing, row)) {
      note('duplicate', `${row.service} ${row.date} (${row.region}) appeared twice with identical values; kept one.`, row);
    } else if (row.renamed) {
      note('conflict', `A "${row.originalName}" row on ${row.date} clashes with the real ${row.service} row that day and has very different numbers (${row.requests} requests vs ${existing.requests}). Left out of ${row.service} instead of mixing them.`, row);
    } else {
      note('conflict', `${row.service} ${row.date} (${row.region}) appeared twice with different values; kept the first.`, row);
    }
  }
  const rows = [...kept.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.service < b.service ? -1 : 1));
  rows.forEach((r) => {
    delete r.renamed;
    delete r.originalName;
  });

  // Days a service has no row at all (reported, never invented).
  const allDates = [...new Set(rows.map((r) => r.date))].sort();
  const services = [...new Set(rows.map((r) => r.service))].sort();
  for (const s of services) {
    const have = new Set(rows.filter((r) => r.service === s).map((r) => r.date));
    for (const d of allDates) if (!have.has(d)) note('missing-day', `${s} has no row for ${d}. Averages use the days that exist.`, { date: d, service: s });
  }
  return { rows, issues };
}

module.exports = { clean };
