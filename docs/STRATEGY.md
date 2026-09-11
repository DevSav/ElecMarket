# Commercial strategy

## Product and customer

Start with Belgian households with a digital meter and at least one flexible asset: EV, battery or solar. Deliver understandable advice, then reliable automation. Customers want a charged car and a lower bill, not a wholesale trading terminal.

Initial segment hypothesis: solar households with an EV or battery. Distribution hypothesis: installers can reduce acquisition/onboarding costs while households remain the primary user. Validate willingness to pay in interviews and a paid pilot before setting subscription prices. Household subscriptions and installer portfolio licensing are candidates, not implemented offers.

The promise is lower controllable energy cost subject to user requirements. Avoid guaranteed savings or extrapolating one month into a year. Explain plans, preserve manual overrides and report measured outcomes after execution.

## Belgium first, Europe through adapters

Keep a common physical engine. Add country adapters for timezone, bidding zone, supplier price formulas, import/export taxes, network charges, meter permissions and hardware capabilities. Europe is not one retail tariff.

Flanders, Wallonia and Brussels need separate verification. The Flemish regulator describes monthly quarter-hour peaks and a minimum contribution corresponding to 2.5 kW. The prototype accepts an existing peak and marginal coefficient; full rolling billing requires the actual DSO/contract formula and fixture tests. See [Vlaamse Nutsregulator](https://www.vlaamsenutsregulator.be/elektriciteit-en-aardgas/nettarieven/capaciteitstarief).

Retail dynamic prices differ from wholesale prices. Build a contract-versioned all-in tariff ledger and reconcile imports/exports to bills. Start with [CREG's dynamic-contract information](https://www.creg.be/nl/contract-met-dynamische-elektriciteitsprijs). Official regional calculations are not implemented here.

Select the next country based on partners and measured savings potential. The free wholesale explorer covers 15 countries, with partial coverage where noted. Detailed household optimisation still accepts BE only; foreign views never inherit Belgian tariffs.

## Forecasting and optimization strategy

Implemented in v0.2: the Belgian published-price path now retrieves Energy-Charts/SMARD data and converts the full curve with user-supplied contract formulas. Load/PV forecasts, account-specific tariffs and historical forecast-vintage archives remain next steps; no price forecasting is needed for the published horizon.

1. **Known prices first:** use published supplier/day-ahead interval prices. Forecast only the unknown horizon.
2. **Household load:** seasonal baseline, regularized Ridge, then gradient boosting if it wins out of sample. The first two exist as offline candidates. Add weather, holidays and occupancy only with causal provenance and consent.
3. **Solar:** physical PV model using array location, orientation, tilt, inverter limits and forecast weather; learn residual corrections after collecting site history. PVGIS supports physical/climatological modeling, not tomorrow's weather. See [JRC PVGIS API](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en?prefLang=hu).
4. **Unknown prices:** baseline/Ridge, then gradient boosting with lagged regional prices and forecast load/renewables. Judge monetary regret as well as MAE. [ENTSO-E's API guide](https://transparency.entsoe.eu/content/static_content/download?path=%2FStatic+content%2Fweb+api%2FIG-for-TP-data-extraction-process.pdf) is a future alternative provider reference. The current published Belgian feed is Energy-Charts/SMARD; unknown horizons are explicitly unavailable rather than replaced by a price forecast.
5. **Uncertainty:** coherent load/PV/price scenarios from out-of-sample residual blocks or calibrated quantiles. Measure coverage and sharpness across seasons/households. Model disagreement is not a confidence interval.
6. **Control:** physics-constrained optimization with receding horizon. Update telemetry and forecasts every 15 minutes, plan 24–48 hours, execute only the next interval. A future stochastic version must share the first action across scenarios and can use CVaR to limit tail costs. The deterministic engine is the current baseline.

Do not start with reinforcement learning or an LLM controlling hardware. New complexity must improve a frozen evaluation suite. An LLM could later explain structured plan facts without inventing savings or bypassing constraints.

## Evidence protocol

Store immutable raw observations with event, publication, retrieval and revision timestamps, units, timezone and license. Build historical features from information available at the decision cutoff. Archive weather forecast vintages; realized weather is not a historical forecast.

Separate chronological train, validation and untouched test periods. Hold out households for cold-start evaluation. Cover seasons, negative prices, export restrictions, clock changes, outages and difficult EV deadlines. Tune on validation only.

Replay measured current behavior, a transparent rule-based policy and the candidate. Add a constrained oracle as an upper bound. Match initial/terminal battery energy and EV needs. Include tariffs, wear and peaks. The UI's price-unaware feasible reference is an illustration, not verified customer savings.

Report realized controllable bill cost, EV shortfalls, reserve/connection violations, solve failures, data freshness, overrides, command acknowledgments and forecast errors. Estimate uncertainty by household/day block resampling. Separate savings from subscription, hardware and installation costs.

Proposed release gates (not achieved claims): zero unsafe commands or hard-constraint violations; all safety-critical tests passing; exercised retries/idempotency; measured net improvement versus customer baseline; no readiness regression on feasible requests. Derive latency/availability SLOs from field measurements.

## Roadmap

| Stage                  | Deliverables                                                                                       | Gate                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 0: current foundation  | Local UI, joint planner, imports, persistence, causal ML candidates, tests                         | Reproducible physical/API/browser checks                     |
| 1: shadow pilot        | Meter CSV/P1, supplier prices, site PV forecasts, 48-hour horizon, bill reconciliation             | Archived forecasts and multi-household evaluation            |
| 2: private hosted beta | Accounts, tenant isolation, secrets, retention/deletion, audit logs, worker jobs, metrics, billing | Access-control and restore tests, reliability/privacy review |
| 3: supervised control  | One inverter/charger family, read telemetry first, opt-in commands, watchdog and local fallback    | Hardware-in-the-loop tests and safe overrides                |
| 4: commercial Belgium  | Regional tariffs, verified device catalog, NL/FR localization, support, installer workflow         | Field-proven savings and service reliability                 |
| 5: Europe              | Country/contract adapters, partner-led expansion                                                   | Local validation, data rights and supported hardware         |

Data collection and device control need clear user consent. The [European Commission's consumer guidance](https://energy.ec.europa.eu/topics/markets-and-consumers/energy-consumers-and-prosumers/protecting-and-empowering-energy-consumers_en?prefLang=pt) describes the importance of meter access for these services.

**Next increment:** one real household meter export plus supplier contract, archived published prices, and shadow-mode planning without hardware commands. Establish the opportunity and data quality before expanding the device catalog or ML complexity.

References checked 2026-09-06; reverify regulatory and contract details for each adapter.

## Consumer and business journeys

The product now opens with country/region selection and guided supplier/plan/asset setup. Keep retail household export inside the existing physical planner. Direct wholesale bidding is a separate scenario-based product with market access, commitment and imbalance accounting. See [contract coverage](CONTRACTS_AND_COVERAGE.md) and [the proposed business model](BUSINESS_MODEL.md); bidding is not implemented.
