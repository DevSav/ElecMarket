# ElecMarket

**Your home's energy, in balance.** European wholesale price discovery, with a Belgian household planner for solar, home batteries and EV charging. One planning engine, published day-ahead prices and a guided setup around your electricity contract.

Current release: **local advisory pilot foundation**, not a live controller or a launch-ready commercial service.

## Run

Python 3.11 recommended. From this repository:

```powershell
cd C:\Users\20221005\source\repos\ElecMarket\product
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[test]" -c constraints.txt
.venv\Scripts\python -m uvicorn elecmarket.app:app --host 127.0.0.1 --port 8765 --reload --reload-dir elecmarket
```

Open **http://127.0.0.1:8765**. Configure your home and select **Create my energy plan**. No account, cloud credentials or Node build is needed for the local app. API documentation is at `/docs`.

European day-ahead prices use the ENTSO-E Transparency Platform API. Store your ENTSO-E token in the local ignored `.env` file:

```powershell
notepad .env
```

Set `ENTSOE_SECURITY_TOKEN=paste-your-token-here` in `.env`, save it, then start the server normally. A shell value like `$env:ENTSOE_SECURITY_TOKEN="..."` still works and overrides the file for that PowerShell session.

Price dates follow the CET/CEST market delivery day; charts show local times and dates. Native interval length is read from ENTSO-E, including hourly feeds. Restart the server after updating; the new parser automatically bypasses old cached curves. A configured area can still return no published data. See [price feed details](docs/PUBLISHED_PRICES.md).

To get that token later: register at <https://transparency.entsoe.eu/>, verify your email, then email `transparency@entsoe.eu` with subject `RESTful API access` and your registered email address in the body. After approval, generate the token under **My Account**.

On macOS/Linux use `.venv/bin/python`. Run tests with `python -m pytest -q` in the activated environment.

For local development, `--reload` keeps Python models in sync with the page files. After pulling dependency changes, rerun the install command using **the same `.venv` Python that starts the server**. Environment-variable changes still require restarting the server. The UI detects older incompatible backends before submitting a plan.

The country price view defaults to the current interval through the end of the latest complete published market day (today, plus tomorrow when available). Expand **Browse full days** for individual published days. The planner has a persistent **Map & prices** link that restores your country selection.

## Personal household plans

Open `/planner` for the four-step contract, equipment, connection and review flow. Upload a text PDF or TXT, review its extracted rates, select solar/battery/EV equipment and generate a plan from complete published prices. EV percentage targets and connection amps are converted and validated. Interactive energy/battery/price charts, CSV/JSON downloads and printable PDF reports are available.

Scanned and arbitrary-language documents have an optional consented AI reader. It requires separate `OPENAI_API_KEY` and `CONTRACT_AI_MODEL` settings; the ENTSO-E token is only for prices. See [contract upload and configuration](docs/CONTRACT_UPLOAD.md). The local reader works without those credentials. Household load and solar remain illustrative until real interval forecasts are imported.

## What works

- Light interface matching the planner, interactive price exploration without a contract form, and optional personalised setup.
- Dated Luminus September 2026 Flemish contract prefill with eight grid operators, provenance and backend expiry enforcement; see [tariff coverage](docs/TARIFF_PREFILLS.md).

- Europe-focused map with capped dragging, zoom/reset, raised green country highlights and accessible location selection. Selected countries remain in view with neighbours and bounded movement; Back to Europe unlocks country selection.
- Guided household/export setup: regional supplier directory, plan name/version, contract rates, equipment ownership and priorities.
- Independent hourly or quarter-hour buying/export settlement, including DST, and a lowest-price-hour recommendation.

- Responsive household setup, custom battery model/specifications, illustrative size presets, solar and EV configuration.
- Cost, grid-consumption and peak-demand priorities; hard reserve, terminal charge and EV constraints.
- Joint quarter-hour MILP through CVXPY/HiGHS: grid, battery, EV and solar curtailment.
- Power limits, minimum EV charging power, efficiencies, wear, cycle cap and mutual exclusion.
- Brussels local days including 92/100 intervals on DST changes. UTC storage, local display with offsets.
- All-in fixed/dynamic interval prices, separate export prices and optional marginal peak cost.
- Published European day-ahead prices from ENTSO-E, fetched automatically by the UI with coverage, source, timestamp and license. `ENTSOE_SECURITY_TOKEN` is loaded from local `.env`.
- Configurable import/export multipliers and adders; complete price snapshots saved with plans. Missing or failed live feeds never silently become sample prices.
- Illustrative load/solar profiles or imported JSON with strict alignment and issue-time metadata. Product plans always require published prices.
- Cost breakdown, feasible comparison, chart, exact table and CSV export.
- SQLite saved plans, UUID URLs, input hashes, engine version and reproducible inputs.
- Offline seasonal and Ridge load forecasters with walk-forward evaluation; no customer accuracy claims.

## Inputs

| Area     | Inputs                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home     | Belgian region, date, daily consumption, import/export limits                                                                                           |
| Priority | Lower cost, lower grid energy, lower peak demand                                                                                                        |
| Battery  | Enabled, model label, capacity, power, initial/reserve/maximum/target charge, efficiency, wear, cycle cap, grid-charge permission                       |
| Solar    | Enabled, installed kWp; imported interval forecast when available                                                                                       |
| EV       | Enabled, energy to add, charger min/max power, efficiency, arrival/departure hour within the day                                                        |
| Tariff   | Supplier, plan, contract month, fixed/dynamic, buying/export billing intervals, multipliers and adders, peak already reached, marginal peak coefficient |
| Data     | Source, issue time, full quarter-hour load/PV forecasts and all-in prices                                                                               |

Model names are labels, not hardware integrations. Illustrative profiles are not manufacturer-certified specifications. Use installer-confirmed AC power and operating limits. Imported values replace generated profiles. Their price columns are replaced with the published curve and your tariff settings. Offline research scripts can still use explicit demonstration prices.

## Published prices

The UI defaults to **Published Belgian day-ahead prices**. It checks the selected day and enables planning only when the full 92/96/100-interval curve is available. The panel shows wholesale and calculated retail prices. If prices are missing, planning is disabled and the page gives a Brussels-time check-again date. This rule also applies to fixed contracts; their retail rate remains constant.

`GET /api/prices?date=2026-09-07` returns coverage, availability, intervals and provenance. `POST /api/plans` accepts `price_mode: "published"` and optionally `price_snapshot_id` from the preview. The API defaults to published mode and rejects `price_mode: "demo"`. Offline examples remain available for research.

Load and solar remain illustrative unless imported. Public price access does not automatically supply a verified supplier contract or household forecast. See [the feed and tariff contract](docs/PUBLISHED_PRICES.md).

## Strategy and boundaries

Read [location and contract coverage](docs/CONTRACTS_AND_COVERAGE.md), [business model design](docs/BUSINESS_MODEL.md), [commercial strategy](docs/STRATEGY.md), [architecture](docs/ARCHITECTURE.md), [input format](docs/input-format.md), and [verification](docs/VERIFICATION.md).

The commercial objective is lower controllable household cost while meeting user needs. Realized bill savings, departure readiness and reliability matter more than forecast MAE alone.

Published-price mode uses a live wholesale feed; household load/solar and default tariff adjustments are still illustrative. No supplier account, meter, inverter or charger integrations exist yet. Region selection records jurisdiction but does not calculate official tariffs. Peak cost is a user-entered marginal approximation. No annualized savings claims are made.

The horizon is one complete local day with one EV window inside it. The engine is deterministic, assumes symmetric AC battery power and uses throughput wear. Shared DC inverters, V2G, thermal loads, multi-day stochastic control and hardware execution are future work. Imported metadata is checked but cannot authenticate historical forecast availability by itself.

The server is for **single-user loopback use**. Public hosting needs authentication, tenant ownership, protected storage, retention/deletion controls, distributed limits and monitoring. No public deployment or device commands are included.

## Layout

```text
elecmarket/
  models.py       Validated household and interval contracts
  data.py         Explicit demonstration profiles
  prices.py       Published Belgian prices, cache and tariff conversion
  storage.py      Shared local plan/provider persistence
  optimizer.py    Physical dispatch and reference
  forecasting.py  Offline seasonal/Ridge challengers
  service.py      Provenance and plan assembly
  app.py          API and persistence
  static/         Browser interface
tests/            Physical, data, API and forecasting checks
docs/             Commercial and technical decisions
```

Licensing of the product code remains the repository owner's decision. Geographic data has separate attribution and licensing, documented in [coverage](docs/CONTRACTS_AND_COVERAGE.md).

## Free-first experience

After selecting a country (and a bidding zone only where needed), explore an interactive price graph and find a contiguous charging window. Choose duration, availability and dynamic billing interval; no supplier formula or account is needed. Elapsed slots are excluded. The graph includes negative prices, a zero baseline, keyboard inspection and a full table. Recommendations assume steady power and are wholesale timing advice, not savings or battery arbitrage calculations.

Detailed optimisation remains an optional advisory preview. Contract upload and a possible paid household offering are planned; there is no paywall, upload processing or payment collection. See [contract upload](docs/CONTRACT_UPLOAD.md) and [product direction](docs/PRODUCT_DIRECTION.md).

## European wholesale coverage

29 European countries are listed, with 42 unique connected ENTSO-E bidding-zone codes. Belgium opens directly. Denmark, Norway, Sweden and Italy show their actual price areas. Switzerland supplies hourly prices, explicitly labelled. Germany and Luxembourg share DE-LU. See [coverage and data verification](docs/EUROPEAN_MARKETS.md). Regional Belgian tariff selection is only required for the optional detailed planner. Other countries do not inherit Belgian tariffs.
