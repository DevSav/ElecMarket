# Published European day-ahead prices

## Provider and scope

Endpoint: `https://api.energy-charts.info/price?bzn=BE&start=YYYY-MM-DD&end=YYYY-MM-DD`.

Primary documentation: [Energy-Charts OpenAPI](https://api.energy-charts.info/openapi.json), checked 2026-09-06. The BE response and endpoint documentation identify the Belgian series as **CC BY 4.0 from Bundesnetzagentur | SMARD.de**, delivered through Energy-Charts.info. Attribution and the license link are displayed in the UI and retained with plans. Raw wholesale values are preserved; retailer-adjusted values are explicitly identified as ElecMarket calculations.

No credential is required for this public endpoint. It is not a supplier-account integration or a guaranteed service-level agreement. Provider documentation specifies a /price rate limit of two requests per minute and asks clients to honor Retry-After and cache results. Scale and availability arrangements must be assessed before commercial rollout. Do not assume other countries have Belgium's license: the adapter allowlists 15 current CC BY 4.0 zones and fails closed if the response license changes. See [European markets](EUROPEAN_MARKETS.md).

The delivery date is interpreted in the bidding zone's local timezone by the provider. ElecMarket independently generates midnight-to-midnight UTC intervals using the catalogue timezone and requires exact alignment. Dates from 1 October 2025 onward are supported. Switzerland has native hourly data: each published hourly value is held constant over four display quarters, explicitly labelled. Other connected zones require native quarter-hour values. Missing hourly data leaves all four corresponding display intervals missing.

## Availability contract

`GET /api/prices?date=2026-09-11&zone=DK1` returns (zone defaults to BE):

- `status`: `available`, `partial`, `not_published`, `rate_limited` or `unavailable`.
- `date`, `bidding_zone`, `timezone`, display `interval_minutes`, `native_interval_minutes`, native expected/available counts, and `unit`.
- `expected_intervals` and `available_intervals` (92, 96 or 100 for a complete day).
- `intervals`: UTC `start` and `price_eur_mwh`; unavailable values are null, never zero.
- Source URL, attribution, response license, retrieval time and content-based snapshot ID.
- `from_cache`, retry timing and, for cached checks, expiry metadata.

The adapter rejects invalid units, duplicate/wrong-day/off-grid timestamps, nonnumeric/nonfinite prices and inconsistent arrays. Zero and negative prices are valid. The declared native-resolution requirement means missing intervals remain missing, including provider outages or delayed publication.

For dates beyond tomorrow, no upstream request is made and availability is `not_published`. A 404 is likewise not a successful zero-price response. 429 responses honor numeric or HTTP-date Retry-After. Other network/protocol failures are shown as unavailable. None silently falls back to sample data.

`retrieved_at` is when this application received the curve, not the auction publication time. `publication_time` is null because the endpoint does not supply it. Historic retrievals are not proof of what was available at an earlier decision cutoff.

## Cache and refresh

Successful curves are cached for 900 seconds; partial, empty and failed responses for 60 seconds, unless the provider requests a longer delay. A SQLite transaction reserves a minimum 31-second gap between uncached upstream calls across zones, dates and processes sharing the database. Cache keys include zone and date; snapshot hashes include zone and native resolution. Provider 429 cooldowns extend that gate. Separate databases/deployments behind one IP would need a shared distributed limiter.

Expired cached values are not silently served as current after an upstream error. Prices do not become predictions when they are missing. The UI refreshes according to cache/retry timing while open; this release does not add a background cloud scheduler. A manual check respects the cache and cannot bypass the provider limit.

## Retail formula

For wholesale value `W` in EUR/MWh:

```text
dynamic import EUR/kWh = (W / 1000) × import_multiplier + dynamic_adder_eur_kwh
dynamic export EUR/kWh = (W / 1000) × export_multiplier + export_adder_eur_kwh
fixed import EUR/kWh   = fixed_import_eur_kwh
fixed export EUR/kWh   = export_eur_kwh
```

Multipliers/adders are user-supplied final all-in adjustments. No VAT or supplier fee is silently added on top. The import multiplier can incorporate proportional adjustments such as taxes; the adder should include the applicable fixed per-kWh components. A supplier formula expressed in cents/kWh must first be converted into these units. Do not reuse a supplier's coefficient without converting its convention.

Import and export formulas are independent. Export revenue can become negative under a dynamic export contract. Fixed standing charges and a complete regional billing engine remain outside this conversion; the separate marginal peak model is unchanged. Defaults are illustrations, not verified tariff cards.

## Planning and replay

The UI and API default to published mode. The API rejects demo requests. Every product plan, including fixed contracts, requires the complete published day. Fixed retail rates stay constant after this availability check. Unavailable responses include `check_again_at` in Brussels time: normally 14:00 on the preceding day, or a later retry when publication is delayed. This is guidance, not a guaranteed provider deadline. [ENGIE publication guidance](https://www.engie.be/nl/dynamic-tarief/dagelijks-gebruik/).

With a dynamic side, a plan requires complete published prices. `price_snapshot_id` can bind a request to the preview: a revised available curve returns 409 and asks the user to refresh. Partial/unpublished curves return 409; provider failures return 503. No solver is called for an incomplete curve.

Imported load/solar profiles can be combined with published prices. Imported price columns are ignored by the product API; original price replay is an offline research operation. Without imports, household load and solar are still illustrative and labeled that way in the plan.

The saved plan includes both resolved retail intervals and the exact `market_prices` snapshot, including raw EUR/MWh values and provenance. The existing replay script uses those stored values and does not refetch a revised curve.

## Verified live result

On 2026-09-06, the adapter retrieved 96 published intervals for delivery 2026-09-07, with the expected BE/CC BY license. The browser created a saved plan from that curve. Every saved import price was checked against its corresponding wholesale value and configured multiplier/adder. This validates the integration, not actual household savings or load/PV forecast accuracy.

## Contract settlement interval

The physical optimizer retains 15-minute slots. Import and export can independently use a 15-minute wholesale basis or the mean of four quarters within each UTC hour, controlled by `tariff.import_interval_minutes` and `tariff.export_interval_minutes`. Aggregate first, then apply the corresponding multiplier and adder. Fixed rates are unaffected. Both the browser preview and stored solver inputs follow this rule. Sample price curves also respect the selected settlement intervals; imported all-in interval prices are already resolved and are not aggregated again.

Supplier, plan name and contract month are stored as user-provided metadata. See [supplier coverage](CONTRACTS_AND_COVERAGE.md) for which interval templates are verified and which rates still require the customer's contract.
