# Service health dashboard

The page an operations lead opens first thing: which of the eight services got worse this week, and by how much.

## Run it

```bash
npm start
```

Then open http://localhost:3000. Needs Node 18 or newer. There are no dependencies, so there is nothing to install.

```bash
npm test      # 18 tests, built-in Node test runner
```

## What you see

- **Three numbers:** services needing a look, overall error rate (this period vs the one before), and cost.
- **Look at first:** one plain sentence per flagged service, for example "search: error rate 0.84% → 2.70%; p95 latency 336 ms → 1105 ms."
- **A table of all eight services** with requests per day, error rate, p95 latency, cost per day, each with its change, plus a 30-day error sparkline. Flagged services are sorted to the top.
- **A service filter.** Pick a service (or click its row) for daily charts and a daily table.
- **Compare last 3 / 7 / 14 days** against the same number of days before.
- **Data checks**, a list of everything fixed or flagged in the data.

This week the page points at one thing: `search`. Its error rate went from 0.84% to 2.70% and its p95 latency from 336 ms to 1105 ms, and the 30-day sparkline shows it climbing for about a week.

## How it works

- `src/clean.js` cleans the raw rows and records every change as an issue.
- `src/metrics.js` compares the latest N days with the N days before and decides what to flag.
- `server.js` is a small `node:http` server: `GET /api/summary?days=7`, `GET /api/services/:name`, and the page at `/`.
- `public/index.html` is one static page with plain JavaScript and inline SVG charts. No build step.

## The rough edges in the data, and what I did

The file has 241 rows. Six things needed attention:

| # | What I found | What I did |
|---|---|---|
| 1 | `payments-api` on 2026-10-12 appears twice, with identical values | Kept one row |
| 2 | A `Payments-API` row (capital letters) on 2026-10-19 sits in the same slot as the real `payments-api` row for that day, with 588,035 requests against the normal ~95,000 | Left it out of payments-api and reported it as a conflict. Merging it by lower-casing the name would make last week look 6× busier and invent a payments traffic drop (a test covers this). It looks like it may belong to `web-gateway`, which has no row that day and about that traffic, but I can't prove it, so I did not move it |
| 3 | `p95_ms` is `null` for media-resize on 10-05 and auth-api on 10-15 | Treated as missing and left out of latency averages. Never counted as zero |
| 4 | `search` on 10-09 has `cost_usd` of -130.28 | Cost cannot be negative. Treated as missing rather than guessing the sign. Shows as "—" in the daily table |
| 5 | `web-gateway` has no row for 10-19 | Reported only. Comparisons use averages per day, so a missing day does not look like a drop |
| 6 | The spike in `search` errors at the end of the month (9,911 errors on 10-30 against a usual ~2,600) | **Not cleaned.** It is consistent with the sustained rise, so it is the signal the page exists to show |

## Decisions

- **Error rate** is total errors divided by total requests, not an average of daily rates, so busy days count for more.
- **p95 latency** is weighted by requests. A true p95 across days can't be rebuilt from daily p95s, so this is a reasonable stand-in and is labelled as an average.
- **A service gets flagged** when any of these hold: error rate up by at least 0.2 points and at least 1.5×; p95 up at least 20% and 20 ms; cost per day up at least 25%; requests per day down at least 30%. Flags are ranked errors, then latency and traffic, then cost.
- **Small changes stay grey** (under 10%, or under 0.1 points) so only real moves draw the eye.
- **Same-length windows** (7 vs 7 days) cancel the weekly cycle in traffic. A 3-day window does not, so it can mislead around weekends.

## Tests

`test/clean.test.js` covers each data fix on small inputs and on the real file. `test/metrics.test.js` covers the formulas and what the real data should flag. `test/api.test.js` runs the server on a free port and checks the endpoints.

## What I'd change with more time

The thresholds are fixed rules. I would replace them with a baseline per service from its own history (how unusual is this week for this service?), so a naturally noisy service like `reports` does not get the same bar as a quiet one like `web-gateway`.

## How this was built

Built with Claude Code (Anthropic's coding agent), not Codex. Where the brief asked for Codex, that is a difference I want to be upfront about.
