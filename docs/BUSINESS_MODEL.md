# Business and market participation design

This is the proposed next model, **not an implemented trading or bid-submission capability**. The current executable optimizer serves households, including surplus export under their retail contract.

## Three different jobs

1. **A household buying electricity:** use published day-ahead prices once available, apply the actual retail formula, and schedule flexible consumption. No forecast is needed for prices already published.
2. **A household or business exporting through a supplier:** use the export contract's payment formula and eligibility rules. Export does not automatically require placing wholesale exchange bids. [ENGIE's injection explanation](https://www.engie.be/nl/injectie-zonnepanelen/) describes payment per exported kWh; [its business offering](https://business.engie.be/nl/elektriciteit-gas/aanbod/) also includes injection contracts.
3. **A participant making wholesale commitments:** submit price/quantity orders before auction results. A buyer's limit is the maximum acceptable buying price; a seller's limit is the minimum acceptable selling price. The day-ahead auction follows pay-as-clear, so an accepted bid is not simply settled at its submitted limit. See [EPEX SPOT market basics](https://www.epexspot.com/en/basicspowermarket). Access, settlement, balance responsibility and product rules require a qualified partner and current market documentation; [CREG describes the relevant Elia/BRP contracts](https://www.creg.be/nl/professionals/toegang-tot-het-net/elektriciteit-transmissie/aansluiting-op-en-toegang-tot-het).

Being a business does not by itself imply the third case. Product onboarding must ask whether the customer has a retail contract, aggregation agreement or direct market access.

## Recommended modelling approach

Start with a price-taking, two-stage stochastic optimization model. A forecasting model alone cannot produce safe bids: it does not enforce physical delivery or value the cost of failing to deliver.

**Information cutoff:** use only price history and load, generation and weather forecasts available before bid submission. Tomorrow's eventual published prices are labels for evaluation, never inputs to the same auction's bids. Archive the original forecast vintages and revisions.

**First stage:** choose a monotone price/quantity curve per delivery interval, subject to the actual market product's price/volume increments, limits and account credit constraints. Every scenario must share the same submitted curve. Start with simple orders; model block and linked orders only after implementing their real acceptance rules.

**Second stage:** for each joint scenario of clearing price, site load and PV, calculate accepted volume and a physically feasible dispatch. Balance storage state, EV/process deadlines, inverter/grid limits, curtailment and alternative purchases/sales. Model imbalance and transaction costs explicitly. Partial acceptance and tie behaviour need market-accurate treatment; a naive price comparison is not an exchange emulator.

**Objective:** minimise expected procurement, imbalance, wear and fees, plus a configurable CVaR penalty on expensive outcomes. For a selling portfolio the equivalent is expected net margin with a downside-risk budget. Never allow profitable-looking but undeliverable offers. If a customer's volumes materially affect prices, the price-taking assumption needs a separate market-impact model.

**Forecast challengers:** seasonal baselines, regularised regression, then gradient-boosted quantile models for prices and load. Use a weather-driven physical PV model with calibrated residual corrections. Generate correlated scenarios across intervals and variables; independent noise understates long scarcity periods. Keep ML only if it improves decision outcomes and calibration on an untouched chronological test set.

**After clearing:** replace uncertain accepted volumes and prices with actual commitments, then replan dispatch as telemetry arrives. Future intraday adjustments are a separate market and integration, not a retroactive edit to the day-ahead bid. Receding-horizon updates must preserve executed actions and committed obligations.

## Required business inputs

- Market access and aggregation/BRP agreement, bidding zone and permitted products.
- Portfolio sites, meter/DSO details, measured load and generation history, weather forecasts.
- Current storage state, energy/power limits, degradation, process/EV deadlines and grid constraints.
- Retail/wholesale settlement terms, imbalance exposure, transaction charges and existing commitments.
- Credit/collateral limits, exposure limits, risk budget and an authorised operator.

## Evidence before enabling orders

Replay at least a full seasonal cycle with decision-time data; include negative prices, missing forecasts, scarcity spikes, DST and forecast revisions. Compare with no-flexibility, deterministic optimization and simple conservative bidding baselines. Measure net realised margin/cost, tail loss, calibration, delivery violations, imbalance exposure and solver reliability. Report fees and degradation, not gross arbitrage spreads.

Then run paper trading with the intended market partner, reconcile accepted volumes and settlement, and test stale-data blocking, kill switches, idempotent submission, position limits and operator review. Only after that should an authenticated, audited order connector be considered. The household app currently sends neither orders nor device commands.
