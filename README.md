# ElecMarket

**Your home's energy, in balance.** A Belgium-first household energy planner for solar, home batteries and EV charging. A clean successor to the hackathon concept, with one planning engine and no inherited datasets or presentation-only results.

Current release: **local advisory pilot foundation**, not a live controller or a launch-ready commercial service.

## Run

Python 3.11 recommended. From this repository:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[test]" -c constraints.txt
.venv\Scripts\python -m uvicorn elecmarket.app:app --host 127.0.0.1 --port 8765
```

Open **http://127.0.0.1:8765**. Configure your home and select **Create my energy plan**. No account, cloud credentials or Node build is needed. API documentation is at `/docs`.

On macOS/Linux use `.venv/bin/python`. Run tests with `python -m pytest -q` in the activated environment.

## What works

- Responsive household setup, custom battery model/specifications, illustrative size presets, solar and EV configuration.
- Cost, grid-consumption and peak-demand priorities; hard reserve, terminal charge and EV constraints.
- Joint quarter-hour MILP through CVXPY/HiGHS: grid, battery, EV and solar curtailment.
- Power limits, minimum EV charging power, efficiencies, wear, cycle cap and mutual exclusion.
- Brussels local days including 92/100 intervals on DST changes. UTC storage, local display with offsets.
- All-in fixed/dynamic interval prices, separate export prices and optional marginal peak cost.
- Explicit sample data or imported JSON with strict alignment and issue-time metadata.
- Cost breakdown, feasible comparison, chart, exact table and CSV export.
- SQLite saved plans, UUID URLs, input hashes, engine version and reproducible inputs.
- Offline seasonal and Ridge load forecasters with walk-forward evaluation; no customer accuracy claims.

## Inputs

| Area     | Inputs                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Home     | Belgian region, date, daily consumption, import/export limits                                                                     |
| Priority | Lower cost, lower grid energy, lower peak demand                                                                                  |
| Battery  | Enabled, model label, capacity, power, initial/reserve/maximum/target charge, efficiency, wear, cycle cap, grid-charge permission |
| Solar    | Enabled, installed kWp; imported interval forecast when available                                                                 |
| EV       | Enabled, energy to add, charger min/max power, efficiency, arrival/departure hour within the day                                  |
| Tariff   | Fixed/dynamic, all-in adder/rate, export rate, peak already reached, marginal peak coefficient                                    |
| Data     | Source, issue time, full quarter-hour load/PV forecasts and all-in prices                                                         |

Model names are labels, not hardware integrations. Illustrative profiles are not manufacturer-certified specifications. Use installer-confirmed AC power and operating limits. Imported values replace generated load, solar and prices; physical constraints still come from the form.

## Strategy and boundaries

Read [commercial strategy](docs/STRATEGY.md), [architecture](docs/ARCHITECTURE.md), [input format](docs/input-format.md), and [verification](docs/VERIFICATION.md).

The commercial objective is lower controllable household cost while meeting user needs. Realized bill savings, departure readiness and reliability matter more than forecast MAE alone.

Defaults are visibly synthetic. No live supplier, meter, inverter or charger integrations exist yet. Region selection records jurisdiction but does not calculate official tariffs. Peak cost is a user-entered marginal approximation. No annualized savings claims are made.

The horizon is one complete local day with one EV window inside it. The engine is deterministic, assumes symmetric AC battery power and uses throughput wear. Shared DC inverters, V2G, thermal loads, multi-day stochastic control and hardware execution are future work. Imported metadata is checked but cannot authenticate historical forecast availability by itself.

The server is for **single-user loopback use**. Public hosting needs authentication, tenant ownership, protected storage, retention/deletion controls, distributed limits and monitoring. No public deployment or device commands are included.

## Layout

```text
elecmarket/
  models.py       Validated household and interval contracts
  data.py         Explicit demonstration profiles
  optimizer.py    Physical dispatch and reference
  forecasting.py  Offline seasonal/Ridge challengers
  service.py      Provenance and plan assembly
  app.py          API and persistence
  static/         Browser interface
tests/            Physical, data, API and forecasting checks
docs/             Commercial and technical decisions
```

No hackathon code was copied. Licensing of the new product remains the repository owner's decision; no license is inferred from the predecessor.
