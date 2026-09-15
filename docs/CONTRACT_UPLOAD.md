# Contract-first household planning

Implemented 15 September 2026 for the Belgian household planner at `/planner`. The European wholesale explorer remains available for the configured countries.

## Customer flow

1. Upload the electricity tariff card, or enter rates manually. No supplier directory selection is required.
2. Review candidate values beside their supporting text. Correct or deselect candidates, then apply them. Unknown buying types must be selected explicitly before a rate is applied. Missing values are not inferred from a supplier name.
3. Select solar, home battery and/or EV. Equipment details are hidden when absent. EV energy can be supplied directly in kWh or computed from usable capacity and current/target charge percentages. The server independently computes the percentage target.
4. Set the usable grid limit directly in kW or use fuse amps with single-phase 230 V, three-phase 400 V or three-phase 230 V. Conversion uses nominal aggregate power at unity power factor. The server rejects a planning limit above that capacity. This is not a per-phase load-balancing or electrical-installation certification model; a charger must enforce its actual phase/current limits.
5. Review rates, equipment, profiles and power limits. Confirm before planning. Complete published prices remain mandatory.
6. Explore power flows, battery energy and buying/export rates by hovering, touching, using arrow keys or moving the interval slider. Toggle power series. Export the saved plan as CSV, JSON or a printable report with a graph, assumptions and full schedule. The report's Print button supports browser Save as PDF. Exports describe the saved plan, not later form edits.

## Local extraction

`POST /api/contracts/extract`, multipart field `file`, accepts text PDFs and TXT without cloud credentials. Install declared dependencies with `python -m pip install -e ".[test]" -c constraints.txt`; `pypdf` is required. Files are limited to 5 MB and PDFs to eight relevant pages. Password-protected/unreadable PDFs return actionable errors. Original files are not retained by the application.

The conservative text parser recognizes common English, Dutch, French, German, Italian, Spanish and Portuguese labels and decimal-comma/decimal-point kWh rates. This is template recognition, not a guarantee for every language or supplier layout. Monthly/quarterly variable pricing is not classified as dynamic day-ahead pricing. Network charges and taxes need confirmation; an energy-only rate is not automatically an all-in cost.

## Optional assisted multilingual and scanned-document extraction

`GET /api/contracts/capabilities` indicates whether assisted reading is configured. Set these values in the ignored `.env` file or server environment and restart:

```text
OPENAI_API_KEY=your-separate-document-provider-key
CONTRACT_AI_MODEL=your-enabled-vision-model-with-structured-outputs
```

The ENTSO-E token cannot authenticate document extraction. Use a Responses-compatible model with PDF/image inputs and strict structured output. No model name is silently selected for you. The UI remains usable with local text extraction when these settings are absent.

Assisted requests require both multipart `assisted=true` and `consent=true`. The unchecked consent control identifies OpenAI as the recipient. Only an explicitly selected file is sent; there is no background fallback upload. PDF text and page images, or PNG/JPEG photos, are sent through Responses with `store=false`. This prevents stored Responses application state; it does not promise zero provider retention. Provider processing/retention terms still apply. Local originals are not saved. The UI never receives the API key.

The model returns schema-validated candidates, quoted evidence and warnings. Document content is treated as untrusted data with no tools or link-following. Refusals, incomplete responses and invalid schemas fail without replacing tariff values. Model candidates are not verified facts. Unknown, ambiguous, unsupported time-band or missing all-in formulas require review/manual input. Evidence is displayed as text and reports escape user fields.

References: [OpenAI file inputs](https://developers.openai.com/api/docs/guides/file-inputs) and [structured output](https://developers.openai.com/api/docs/guides/structured-outputs). Live assisted extraction was not tested because no provider key/model was configured; the request, schema validation, refusal and consent paths are tested with synthetic responses.

## Accuracy boundary

The optimizer remains the constrained quarter-hour MILP, not a language model. Load and solar remain explicitly illustrative unless the customer imports complete interval forecasts. A contract alone cannot reveal current battery charge, future driving needs, weather or household usage. Current plans cover the full selected market day; for actionable next-day planning choose tomorrow once prices are published. Same-day/historical results include elapsed periods and are scenario analyses, not rolling device commands.

Supported retail pricing remains a constant all-in rate or a supported dynamic multiplier/adder formula, with independent export settings. No automatic regional tax engine, tiered tariff engine, live device control, business procurement or energy-trading bids are claimed. Equipment settings stay in local browser storage; saved plan inputs and results remain in the existing local SQLite store. Authenticated accounts and reviewed contract-version storage are future production work.
