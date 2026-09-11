# Architecture

FastAPI serves the API and framework-free UI from one origin. SQLite stores results and resolved inputs by UUID. There is one Python engine, not separate research and deployed copies. Semantic form controls and a numeric table accompany the canvas chart.

```mermaid
flowchart LR
  A[Household setup] --> C[Validated request]
  B[Demo or imported intervals] --> C
  C --> D[Joint physical MILP]
  C --> E[Price-unaware reference]
  D --> F[Feasibility checks and costs]
  E --> F
  F --> G[Saved result and input hash]
  G --> H[UI / URL / CSV]
```

## Model and units

Balance: `grid import + solar − curtailment + battery discharge = home load + EV + battery charge + grid export`.

Battery: `E[t+1] = E[t] + dt × (eta × charge − discharge/eta)`. Units are AC kW, battery kWh and EUR/kWh. EV energy is at the vehicle battery, so wall consumption includes losses.

Cost: import cost minus export payment plus throughput wear plus incremental peak cost. Constant standing charges are omitted. The peak coefficient prices only new demand above the supplied existing peak, once across this horizon; it is not a full rolling Belgian bill.

Binary gates exclude simultaneous charge/discharge and import/export, including under negative prices. EV gates enforce minimum power. Curtailment assumes a controllable installation and preserves feasibility under export caps; verify that capability before hardware control. PV-only battery charging is conservatively restricted to surplus after house/EV demand.

Both candidate and reference end at the requested battery target. Charge cycles mean AC charging throughput/nameplate capacity, not a calibrated warranty metric. Symmetric charge/discharge power and a shared one-way efficiency are current simplifications.

Grid-energy/peak goals are lexicographic: minimize the selected metric, then minimize cost within 1e-5 of it. Lower grid energy is not certified solar provenance; tracking stored-energy origin is future work.

The reference ignores interval prices, minimizes import energy and applies small wear/early-EV tie breakers. It obeys identical physical requirements but does not represent measured current household behavior.

## Time and provenance

Generate Brussels midnight-to-midnight boundaries in UTC to get 92/96/100 intervals. Imports must match every start and include offsets. Local labels include offsets for repeated hours.

Imported prices are all-in. In published mode, a complete fetched price curve replaces them using the entered tariff formula; only offline replay/research can preserve original imported prices. Source/issue metadata for imported profiles is mandatory and issue time must precede the horizon. This does not prove historical availability.

The Belgian price adapter calls only the fixed Energy-Charts endpoint with a BE bidding zone and validated delivery date. It validates units, quarter-hour boundaries, duplicates, finite values and the expected reuse license. SQLite caches successful curves for 15 minutes and errors/partial curves for 60 seconds, honoring longer Retry-After values. An atomic provider gate limits uncached requests across processes sharing the database. There is no stale-as-current fallback after expiry. See PUBLISHED_PRICES.md for the complete contract.

Each published plan saves the exact normalized EUR/MWh snapshot and derived retail prices. The optional preview hash prevents silently optimizing a different revised curve. Retrieval time is recorded separately; the provider supplies no original publication timestamp, so these snapshots are not evidence of pre-auction forecast availability.

Offline forecasters use complete quarter-hour UTC histories and 24-hour UTC lags, with Brussels calendar features. Their evaluation operates in 96-interval blocks, not a production local-day scheduler. No future values enter each training block.

## Failure and hosting boundary

Reject nonfinite values, invalid envelopes, unsupported countries and incomplete timestamps. Infeasible EV targets return 422; do not silently reduce energy needs. Accept only optimal solver status, using a 12-second limit per solve and relative gap setting of 1e-4. Non-cost goals plus reference require up to three solves.

The server caps planners at two per process, rejects oversized/cross-origin POSTs and sets browser security headers. These are local safeguards, not production authentication or distributed rate limits. Bind to loopback. Plan UUIDs are not access control.

Before public hosting add authenticated tenant-owned persistence, worker queues, operational logging, retention, deletion, encryption and tested backups. Before control add a separate independent command gate, fresh telemetry, inverter/phase/ramp limits, acknowledgment, command expiry/idempotency, watchdog fallback and user override.
