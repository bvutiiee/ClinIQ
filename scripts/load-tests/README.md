# ClinIQ Load Testing

This toolkit validates streaming robustness under normal and extreme load without changing runtime architecture.

## Prerequisites

- Running API server (default `http://localhost:8080`)
- k6 installed (`brew install k6` on macOS)
- `DATABASE_URL` available for SQL integrity checks

## Scenarios

Set `SCENARIO` in `{normal|high|burst|failure}`.

- `normal`: 5-10 concurrent consultations, steady chunk flow
- `high`: 50-100 concurrent consultations, overlapping chunk streams
- `burst`: sudden chunk spikes simulating jitter recovery
- `failure`: delayed/out-of-order/duplicate/dropped chunks

## Expected behavior thresholds

- No process crash
- HTTP latency `p95 < 2500ms`, `p99 < 4500ms`
- Backpressure rate `< 25%` under stress tests
- Dead-letter rate `< 2%`
- Missing chunk rate should spike only in failure scenario and remain bounded
- System should return `Retry-After`/`retryAfterMs` when overloaded

## Run load test + health collection

```bash
# Terminal 1: collect system health snapshots
node scripts/load-tests/collect-system-health.mjs

# Terminal 2: run k6
SCENARIO=normal BASE_URL=http://localhost:8080 \
k6 run scripts/load-tests/k6-cliniq-streaming.js \
  --summary-export scripts/load-tests/results/k6-summary.json

# Terminal 3: analyze report
node scripts/load-tests/analyze-load-results.mjs
```

Repeat with `SCENARIO=high`, `SCENARIO=burst`, and `SCENARIO=failure`.

## Validate state machine integrity

```bash
psql "$DATABASE_URL" -f scripts/load-tests/validate-state-machine.sql
```

Checks:

- invalid transition edges
- duplicate `MERGED` transitions per chunk
- orphan/stuck chunk states
- dead-letter ratio
