# Published European day-ahead prices

## Provider and scope

Endpoint: `https://web-api.tp.entsoe.eu/api`, document type A44, day-ahead auction/contract A01, with the selected bidding zone's EIC in both domains. Configure `ENTSOE_SECURITY_TOKEN` in the ignored local `.env` file or environment. Tokens remain server-side and are excluded from response source links.

The selected date is a **market delivery date in CET/CEST** (`delivery_timezone: Europe/Brussels`). Live responses checked on 14 September 2026 use this publication day, including Portugal, Ireland and eastern European areas. `timezone` remains the area's local display timezone. For example, a summer Portuguese market day runs from 23:00 on the previous local date to 23:00 on the selected local date. The interface displays these actual boundaries and dates. This distinction prevents a local-midnight query from losing an hour or mixing two market days.

The parser preserves each Period's actual UTC start/end and point positions. It crops adjacent publication days, deduplicates identical series and rejects conflicting primary prices. Primary sequence 1 is explicitly requested for AT and DE-LU; secondary sequences are excluded when returned elsewhere. A03 change points extend to the next position or Period end; A01 fixed points do not fill gaps. Native 15-, 30- and 60-minute resolutions come from XML, rather than assumptions about the country. Longer prices are held constant on a 15-minute display grid. Switzerland and Ireland returned hourly data in the live check. DST days have 92 or 100 display intervals.

Official references: [query/response conventions](https://transparencyplatform.zendesk.com/hc/en-us/articles/15727773247124-Query-Response) and [available query parameters](https://transparencyplatform.zendesk.com/hc/en-us/articles/15856744319380-Available-Parameters). ENTSO-E may return complete publication days and several time series; response ordering is not a price-selection rule. Commercial reuse remains subject to the provider's applicable open-data terms.

## Availability contract

`GET /api/prices?date=2026-09-11&zone=DK1` returns (zone defaults to BE):

- `status`: `available`, `partial`, `not_published`, `rate_limited` or `unavailable`.
- `date`, `bidding_zone`, local `timezone`, `delivery_timezone`, UTC `delivery_start`/`delivery_end`, `native_resolutions_minutes`, display `interval_minutes`, `native_interval_minutes`, native expected/available counts, and `unit`.
- `expected_intervals` and `available_intervals` (92, 96 or 100 for a complete day).
- `intervals`: UTC `start` and `price_eur_mwh`; unavailable values are null, never zero.
- Source URL, attribution, response license, retrieval time and content-based snapshot ID.
- `from_cache`, retry timing and, for cached checks, expiry metadata.

The adapter rejects invalid units, conflicting primary series, duplicate positions, off-grid timestamps, nonnumeric/nonfinite prices and inconsistent arrays. Adjacent publication days are cropped using their real timestamps. Zero and negative prices are valid. Missing native intervals remain missing, including provider outages or delayed publication.

For dates beyond tomorrow, no upstream request is made and availability is `not_published`. A 404 is likewise not a successful zero-price response. 429 responses honor numeric or HTTP-date Retry-After. Other network/protocol failures are shown as unavailable. None silently falls back to sample data.

`retrieved_at` is when this application received the curve, not the auction publication time. `publication_time` is null because the endpoint does not supply it. Historic retrievals are not proof of what was available at an earlier decision cutoff.

## Cache and refresh

Successful curves are cached for 900 seconds; partial, empty and failed responses for 60 seconds, unless the provider requests a longer delay. Cache keys include parser version, zone and date, so earlier incorrectly parsed curves are ignored; snapshot hashes include zone, provider and native resolution. Provider 429 cooldowns are respected per provider. Separate databases/deployments behind one IP would need a shared distributed limiter.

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


## Continuous price horizon

`GET /api/prices/horizon?zone=BE` combines complete current and next CET/CEST market days, cropping the display to the quarter-hour interval currently in progress. Response `days` retains full daily curves for optional day browsing. Unpublished/partial tomorrow does not hide a complete today; an unavailable current day is not bridged with guessed prices. No incomplete day is used for charging advice.

The rolling response has `window_kind=rolling`, `as_of`, `delivery_start/end`, a horizon-specific snapshot hash and originating day snapshot IDs. Native counts are null because a cropped horizon is not a full native settlement day. Native resolutions are retained. Each interval also carries the hourly wholesale average computed from its complete original UTC hour, so cropping at e.g. 12:30 never shifts hourly billing groups. Charging advice starts at the next available future interval, not at an elapsed start. Dates and UTC offsets distinguish midnight and daylight-saving transitions. The default browser view refreshes while visible and on returning to the tab.

This endpoint is for price discovery and contiguous charging windows. The detailed household optimizer still uses a complete selected market day, explicitly shown in its review; it is not a rolling multi-day device controller.
