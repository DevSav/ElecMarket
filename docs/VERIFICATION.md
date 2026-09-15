# Verification record

Local checks on 2026-09-06:

- `python -m pytest -q`: 47 tests passed, including published-price integrity, cache/rate-limit failures, snapshot consistency and hourly/quarter-hour settlement.
- Physical coverage: balance, energy conservation, power/SoC bounds, mutual exclusion, EV delivery/window, PV-only charging, no-asset arithmetic, negative prices, export caps and infeasible deadlines.
- All goals compared with an equally feasible reference.
- Brussels 92/96/100 interval days solved.
- API: persistence, resolved inputs, CSV, malformed JSON, bad/oversized payloads, missing plans and cross-origin rejection.
- Forecasting: chronological predictions, seasonal and Ridge challengers, walk-forward evaluation.
- Real browser: loaded UI, submitted setup, received saved URL, displayed EUR 2.63 sample cost. This is demo-only, not a real household claim.
- Desktop and 390px mobile screenshots inspected; successful flow reported no browser application errors. One tool evaluation had a shell-quoting issue, resolved with selector-based inspection.
- Browser failure case: an infeasible 100 kWh EV request with a 01:00 deadline displayed the expected planning error.
- Browser no-asset case: disabled solar/battery/EV with 12 kWh/day at EUR 0.30/kWh displayed exactly EUR 3.60.
- Browser imported-data case: uploaded a full synthetic verification JSON using an absolute file path and received the Imported inputs badge. The relative upload path initially failed in the browser daemon; absolute-path upload succeeded.
- Package build: `python -m pip wheel . --no-deps --wheel-dir artifacts` produced `elecmarket-0.1.0-py3-none-any.whl` using the declared isolated setuptools backend. The system's legacy setuptools was unsuitable for a no-build-isolation attempt; normal isolated builds succeeded.

Direct versions are in `constraints.txt`. Local runtime: Python 3.9/Windows. CI targets Python 3.11. These checks do not certify official tariff compliance, hardware execution, production security or customer savings; see the commercial release gates.

## Published prices and guided setup, 6 September 2026

- Live Belgian feed retrieved a complete 96-interval day for 2026-09-07 with its CC BY 4.0 attribution. Real market prices were used with illustrative household profiles, not live household telemetry.
- Browser created a published-price plan and confirmed every resolved interval against the raw price snapshot and tariff formula.
- Future unpublished date blocked the Create plan button; no synthetic fallback was inserted.
- Native map click on Europe navigated to the country view. Belgium and region selection led to the correct directory and guided form.
- Selected Luminus Dynamic Online and an EV-only home; the planner restored supplier, hourly settlement, EV enabled, solar/battery disabled. Plan `87df35e9-ef71-46e8-afdc-15ca31cd2532` was created locally using published prices. First four adjusted buying rates were equal despite differing wholesale quarters.
- Mobile 390×844: location flow and business/household branch switching worked without horizontal overflow. Business mode hides the household form and states that bidding is unavailable.
- Final package build produced `elecmarket-0.2.0-py3-none-any.whl`; all welcome page, map and supplier assets were verified inside the wheel.
- Lowest-price-hour card showed 13:00–14:00 Brussels time for the tested 2026-09-07 curve and the entered hourly contract settings. This is a scenario check, not a quoted Luminus tariff.
- Browser application error log was empty in the successful tested flows. Desktop/mobile screenshots are local ignored verification artifacts.
- Tests cover all 92/96/100 quarter-hour days and independent import/export hourly aggregation; the repeated autumn local hour is not merged.
- Supplier directory assets contain 38 Flemish electricity licence entries, 14 Walloon residential entries and 7 Brussels residential entries; these are not counts of integrated price feeds.

The obsolete sibling AthensBabyyy clone was removed after verifying its exact workspace path and clean state. Product source contains no inherited hackathon data or demo-only model pipelines.

## Europe interaction and tariff prefill, 7 September 2026

- 49 tests passed, including a tariff-card monetary conversion fixture and expired-prefill rejection before network/solver work.
- Real pointer hover highlighted Belgium yellow; a map click opened the Belgian regions and selecting Flanders opened the no-input price explorer.
- Real pointer drags reached both longitude caps (-2 and 26 degrees), stayed in Europe and did not trigger a country selection.
- Mobile 390 x 844: no horizontal overflow, location-list fallback worked, and the home configuration remained hidden until requested.
- Today's live price explorer displayed 24 hourly averages and the minimum at 13:00 Brussels time. Tomorrow remained explicitly unpublished when not available.
- Selecting Luminus Dynamic Online / September 2026 / Fluvius Antwerpen filled import/export formulas and transferred the source hash and 2026-09-30 validity to the planner. The confirmation checkbox remained required.
- Browser application error log was empty during the checked flows.

- Full-precision prefilled contract successfully created live-price plan `6dcb31aa-f05c-4db5-a480-91dd22a4d202` locally, with no browser validation or API errors.
- Version 0.3.0 wheel built successfully; European map assets were present and the old worldwide asset was absent.


## Free-first release verification (11 September 2026)

- 51 Python tests passed, including published-default API persistence, demo rejection, missing-price blocking for fixed contracts and check-again guidance.
- Four JavaScript timing tests passed: contiguous negative-price windows, elapsed-slot exclusion, hourly aggregation, invalid/incomplete data and both DST transitions. JavaScript syntax checks passed.
- Browser checked at desktop and 390 px mobile: no page overflow or browser errors. Actual Belgian feed returned 96 published intervals; duration and hourly-billing controls updated the recommendation and chart. The full table contained 96 rows.
- Real published-price API plan returned HTTP 201 with 96 schedule intervals and published source provenance.
- Missing/future date showed a Brussels-time check-again message and disabled both submit buttons; no demonstration fallback. Provider-unavailable state was also observed before enabling local server network access.
- Screenshots are local ignored artifacts: free-live.png, free-mobile.png and free-unpublished.png. Mobile graph was subsequently made horizontally scrollable to keep labels and touch targets readable.
- Contract upload, payments, business planning and trading execution remain planned, not implemented.


## European bidding zones and locked country view (11 September 2026)

- 99 Python tests pass: all 15 connected zones on normal, spring-DST and autumn-DST days, hourly CH expansion/missing-hour handling, zone-isolated caching and snapshot identity, commercial-license rejection and unsupported-zone API rejection.
- Four charging-window tests and two navigation-bound tests pass. Country pan/zoom limits are checked for all 15 country entries.
- Sequential live provider checks, spaced by 31 seconds, confirmed 15 current CC BY 4.0 feeds. CH returned 24 hourly values; all other feeds returned 96 quarter-hour values for 11 September 2026. Every recorded response passes the current normalizer.
- Desktop browser: Belgium opens prices directly with neighbours visible, administrative-region controls hidden until personalisation. Wallonia then populates its own supplier directory. Denmark presents DK1/DK2 and opens the chosen zone without Belgian tariff controls.
- Mobile browser (390 px): Sweden shows SE1/SE2/SE3 unavailable and SE4 selectable, with no page overflow. Clicking the Norwegian outline while locked to Sweden preserves SE and displays the Back to Europe instruction. Recenter does not unlock the country.
- No application browser errors detected. Zone markers indicate approximate locations, not official boundary polygons. Local screenshots are ignored artifacts: europe-expanded.png, belgium-neighbours.png, denmark-price-areas.png, sweden-mobile.png.

- Version 0.4.0 wheel built with isolated build dependencies; the market catalogue and navigation module are packaged, and the removed administrative map is absent.


## ENTSO-E timestamp and auction repair ? 14 September 2026

- Preserved the user's direct-token integration and expanded country catalogue.
- 205 Python tests and 6 Node tests pass. Added synthetic regression coverage for UTC alignment across local time zones, adjacent publication days, A01 gaps/A03 sparse change points, duplicate/conflicting series, primary auctions, hourly/half-hour resolution, DST, acknowledgements and token-free source URLs.
- Live checks through `get_prices` for all 42 configured distinct bidding zones: 40 complete curves (96 display quarters), CY and MT returned no matching A44 data for the checked delivery date. CH and IE returned native hourly prices. All Nordic and Italian zones returned complete curves.
- Browser checks: Portugal local dates span 13 September 23:00 to 14 September 23:00; Finland spans 14 September 01:00 to 15 September 01:00. Ireland correctly labels hourly prices; Norway NO5 and Italy Calabria load after zone selection; Cyprus hides price advice when unavailable. No browser errors observed.
- Versioned cache keys bypass pre-fix curves without deleting saved plans. The local token and diagnostic response files remain ignored and are not committed.


## Guided personal plans - 15 September 2026

- Local extraction validated with a real generated text PDF, French/Dutch/German/Italian text rates, decimal commas and separate import/export rows. Variable monthly rates are not labeled dynamic day-ahead rates.
- Server validation covers single/three-phase nominal connection capacities and EV energy derived from percentage targets. Existing MILP feasibility checks remain in force.
- Browser flow: French contract upload -> evidence review -> apply 0.2845 EUR/kWh fixed import and 0.0420 export -> solar/battery/EV -> 60 kWh EV from 60% to 80% -> three-phase 400 V, 16 A -> review -> 96-interval plan using published 15 September prices. This is a full-day scenario; elapsed intervals are not actionable recommendations.
- Verified power/battery/price chart switching, keyboard quarter-hour inspection, saved-plan reload, edit navigation, CSV/JSON routes and a browser-generated PDF report. Mobile equipment setup fits a 390 px viewport. Browser console was clean on the planner; added the missing report favicon after observing its 404.
- No live OpenAI request was made: provider key/model were not configured. Synthetic tests cover opt-in consent, structured response parsing, refusal/incomplete handling and store=false. Do not describe arbitrary-language/scanned-document extraction as live-verified.
- Uploaded originals are not persisted; extracted draft text stays in the current tab. Existing local plan storage and browser home settings remain in use.


## Continuous prices and backend compatibility - 15 September 2026

- Traced the EV extra-input error to an old server on port 8765: its live OpenAPI schema lacked `EV.model`, unlike the updated server. Updated the actual `.venv` dependencies (including missing python-multipart), restarted port 8765 with reload, and verified a full EV plan through the browser.
- Added backend capabilities and a browser preflight that disables incompatible plan submission with restart guidance. A mocked old health response was checked in the browser.
- Default country view now covers the active interval through the latest complete published market day. Verified current-to-tomorrow data, full-day browsing, planner navigation and a return to the same selected country/default view. Simulated unpublished tomorrow in the browser: today stayed visible and tomorrow was omitted from the daily selector.
- 234 Python tests passed in the app's actual virtual environment; 7 Node tests passed. New cases cover incomplete-day gating, timezone-preserving horizons, cropped-hour settlement and cross-midnight charging advice. Documents and plans continue to state the detailed optimizer's separate full-day scope.
