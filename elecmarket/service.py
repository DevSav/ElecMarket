from datetime import datetime, timezone
import hashlib
import json
import uuid

from .data import demonstration
from .models import PlanRequest
from .optimizer import optimize
from .prices import get_prices, apply_published, PriceError


def build_plan(request: PlanRequest) -> dict:
    validity = request.household.tariff.rate_valid_until
    if validity is not None and request.household.date > validity:
        raise PriceError("The prefilled tariff charges have expired for this delivery date. Update your contract rates before planning.", 422)
    rows = request.intervals if request.intervals is not None else demonstration(request.household)
    market = None
    source = {"kind":"imported" if request.intervals is not None else "demo",
              "name":request.source_name if request.intervals is not None else "Illustrative Belgian household profiles",
              "issued_at":request.issued_at.isoformat() if request.issued_at else None}
    tariff = request.household.tariff
    if request.price_mode=="published":
        if tariff.kind=="fixed" and tariff.export_kind=="fixed":
            # Fixed contracts need no wholesale feed at all, including beyond tomorrow.
            rows = [row.model_copy(update={"import_eur_kwh":tariff.fixed_import_eur_kwh,
                                           "export_eur_kwh":tariff.export_eur_kwh}) for row in rows]
            source.update(kind="contract",name="User-supplied fixed import/export contract rates")
        else:
            market = get_prices(request.household.date)
            if request.price_snapshot_id and market.get("snapshot_id") != request.price_snapshot_id and market["status"]=="available":
                raise PriceError("Published prices changed since your preview. Refresh the price panel and create a new plan.",409)
            rows = apply_published(rows,tariff,market)
            source.update(kind="published",name=market["source_name"],market=market)
        source["profiles"] = "imported" if request.intervals is not None else "illustrative"
        source["profile_source_name"] = request.source_name if request.intervals is not None else "Illustrative household load and solar"
    result = optimize(request.household, rows)
    reference = optimize(request.household, rows, reference=True)
    inputs = request.model_dump(mode="json")
    inputs["intervals"] = [r.model_dump(mode="json") for r in rows]
    if market:
        inputs["market_prices"] = market
    result.update({"id": str(uuid.uuid4()), "created_at": datetime.now(timezone.utc).isoformat(),
        "engine_version": "0.3.0", "input_sha256": hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest(),
        "household": request.household.model_dump(mode="json"),
        "source": source,
        "reference": {"label": "Price-unaware feasible plan", "metrics": reference["metrics"]},
        "cost_difference_eur": reference["metrics"]["total_cost_eur"]-result["metrics"]["total_cost_eur"],
        "notes": ["Advisory schedule; no device commands are sent.",
                  "Cost difference is a modeled comparison for this day, not verified savings.",
                  "Fixed standing charges are excluded. Peak cost is the user-supplied incremental charge, not a full Belgian bill.",
                  "Import and export prices are all-in interval prices; confirm your supplier contract.",
                  "The battery ends at the requested target; EV energy is delivered within the selected availability window."]})
    if request.price_mode=="published":
        if request.intervals is None:
            result["notes"].insert(0,"Household load and solar are illustrative profiles, not metered data or live forecasts.")
        if market:
            result["notes"].insert(0,market["attribution"])
            result["notes"].append(f"Price snapshot retrieved {market['retrieved_at']}; the provider does not supply the original publication time.")
            result["notes"].append("The complete fetched day-ahead curve is used. Missing prices are never interpolated or replaced with sample data.")
        result["notes"].append("Retail prices use your contract settings; defaults are examples, not a verified supplier quote. Import: wholesale EUR/MWh / 1000 × multiplier + all-in adder; export has a separate formula.")
    elif request.intervals is None:
        result["notes"].insert(0, "Demo data: not live prices, weather, or metered consumption.")
    return {"result": result, "inputs": inputs}
