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

Imported intervals override sample profiles. Physical controls still come from the form. Enter nonzero solar capacity for nonzero PV and select the matching date. Select **Use sample data** to leave imported mode.

API: add `household` to the JSON and POST `/api/plans`. See `/docs` for the full schema. Inspect `/api/plans/{id}/inputs` and export `/api/plans/{id}/csv`.

Saved bundles are audit artifacts. Exporting demo intervals does not turn them into observations. Historical actual load/PV must not masquerade as archived forecasts in performance evaluation.

To reproduce a stored plan, save its inputs JSON and run `python scripts/replay_plan.py inputs.json` after installing the package. The script solves the resolved inputs without pretending the demo has a real forecast issue time.
