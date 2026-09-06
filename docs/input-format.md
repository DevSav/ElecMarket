# Importing interval data

The UI accepts JSON:

```json
{
  "source_name": "Archived supplier and household forecast, revision 1",
  "issued_at": "2026-09-06T16:00:00+02:00",
  "intervals": [
    {
      "start": "2026-09-07T00:00:00+02:00",
      "load_kw": 0.4,
      "solar_kw": 0,
      "import_eur_kwh": 0.24,
      "export_eur_kwh": 0.05
    }
  ]
}
```

Only one interval is shown above; actual files need **the full selected local day** (92/96/100 quarter hours). All timestamps need offsets, and issue time must precede the horizon. Inputs must be finite; load/PV nonnegative. File limit: 200 KB.

Prices are final EUR/kWh retail prices, not wholesale EUR/MWh. Load/PV are average kW per interval. Convert quarter-hour kWh readings to kW by multiplying by four. Exclude separately modeled battery/EV loads from base consumption to avoid double-counting.

Imported intervals override sample load/solar profiles. Physical controls still come from the form. Enter nonzero solar capacity for nonzero PV and select the matching date. Select **Use sample profiles** to leave imported-profile mode; this does not turn off published prices.

In **Published Belgian day-ahead prices** mode, imported price columns are replaced with published wholesale prices converted using your contract settings. In **Sample / imported interval prices** mode, imported prices are used as supplied. The original full-interval schema remains required in both modes. `issued_at` refers to the imported household forecasts; the published curve has separate retrieval provenance and does not invent a publication timestamp.

API: add `household` to the JSON and POST `/api/plans`. Set `price_mode` to `published` to replace imported prices with the feed; the API default is `demo`, which preserves imported prices. See `/docs` for the full schema. Inspect `/api/plans/{id}/inputs` and export `/api/plans/{id}/csv`. Published plans include `market_prices` in their input snapshot with original EUR/MWh values, license and retrieval metadata.

Saved bundles are audit artifacts. Exporting demo intervals does not turn them into observations. Historical actual load/PV must not masquerade as archived forecasts in performance evaluation.

To reproduce a stored plan, save its inputs JSON and run `python scripts/replay_plan.py inputs.json` after installing the package. The script solves the resolved inputs without pretending the demo has a real forecast issue time.
