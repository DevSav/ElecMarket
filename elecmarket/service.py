from datetime import datetime, timezone
import hashlib
import json
import uuid

from .data import demonstration
from .models import PlanRequest
from .optimizer import optimize


def build_plan(request: PlanRequest) -> dict:
    rows = request.intervals if request.intervals is not None else demonstration(request.household)
    result = optimize(request.household, rows)
    reference = optimize(request.household, rows, reference=True)
    inputs = request.model_dump(mode="json")
    inputs["intervals"] = [r.model_dump(mode="json") for r in rows]
    result.update({"id": str(uuid.uuid4()), "created_at": datetime.now(timezone.utc).isoformat(),
        "engine_version": "0.1.0", "input_sha256": hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest(),
        "household": request.household.model_dump(mode="json"),
        "source": {"kind": "imported" if request.intervals is not None else "demo",
                   "name": request.source_name if request.intervals is not None else "Illustrative Belgian household profiles",
                   "issued_at": request.issued_at.isoformat() if request.issued_at else None},
        "reference": {"label": "Price-unaware feasible plan", "metrics": reference["metrics"]},
        "cost_difference_eur": reference["metrics"]["total_cost_eur"]-result["metrics"]["total_cost_eur"],
        "notes": ["Advisory schedule; no device commands are sent.",
                  "Cost difference is a modeled comparison for this day, not verified savings.",
                  "Fixed standing charges are excluded. Peak cost is the user-supplied incremental charge, not a full Belgian bill.",
                  "Import and export prices are all-in interval prices; confirm your supplier contract.",
                  "The battery ends at the requested target; EV energy is delivered within the selected availability window."]})
    if request.intervals is None:
        result["notes"].insert(0, "Demo data: not live prices, weather, or metered consumption.")
    return {"result": result, "inputs": inputs}
