"""Single-user local pilot service. Authentication is required before public hosting."""
from contextlib import asynccontextmanager
from datetime import date as Date
from pathlib import Path
import csv
import io
import json
from threading import BoundedSemaphore
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request, Query
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .models import PlanRequest
from .optimizer import PlanningError
from .service import build_plan
from .storage import connection
from .prices import get_prices, PriceError
from .markets import CATALOGUE, ZONES

STATIC = Path(__file__).parent / "static"
SOLVER_SLOTS = BoundedSemaphore(2)


@asynccontextmanager
async def lifespan(app):
    with connection():
        pass
    yield


app = FastAPI(title="ElecMarket", version="0.4.0", lifespan=lifespan)


@app.middleware("http")
async def headers(request: Request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        if origin and origin != str(request.base_url).rstrip("/"):
            return Response("Cross-origin requests are not allowed", status_code=403)
        # Bound actual body size, including chunked requests without Content-Length.
        body = await request.body()
        if len(body) > 200_000:
            return Response("Request too large", status_code=413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "0.4.0", "mode": "local-advisory"}


@app.get("/api/prices")
def published_prices(delivery_date: Date = Query(alias="date"), zone: str = Query(default="BE", max_length=30)):
    if not Date(2000,1,1) <= delivery_date <= Date(2099,12,31):
        raise HTTPException(422,"Select a delivery date between 2000 and 2099.")
    if zone not in ZONES:
        raise HTTPException(422, "This bidding zone is not connected. Choose a supported price area.")
    return get_prices(delivery_date, zone)


@app.get("/api/markets")
def markets():
    return CATALOGUE


@app.post("/api/plans", status_code=201)
def create_plan(request: PlanRequest):
    if request.price_mode != "published":
        raise HTTPException(422, "Plans require a complete published price day. Sample prices cannot be used to calculate a plan.")
    if not SOLVER_SLOTS.acquire(blocking=False):
        raise HTTPException(429, "Planner is busy. Try again shortly.")
    try:
        payload = build_plan(request)
    except PriceError as exc:
        raise HTTPException(exc.status_code,str(exc)) from exc
    except PlanningError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        SOLVER_SLOTS.release()
    with connection() as db:
        db.execute("INSERT INTO plans VALUES (?, ?)", (payload["result"]["id"], json.dumps(payload)))
    return payload["result"]


def read_plan(plan_id: UUID):
    with connection() as db:
        record = db.execute("SELECT payload FROM plans WHERE id = ?", (str(plan_id),)).fetchone()
    if record is None:
        raise HTTPException(404, "Plan not found")
    return json.loads(record[0])


@app.get("/api/plans/{plan_id}")
def get_plan(plan_id: UUID):
    return read_plan(plan_id)["result"]


@app.get("/api/plans/{plan_id}/inputs")
def inputs(plan_id: UUID):
    return read_plan(plan_id)["inputs"]


@app.get("/api/plans/{plan_id}/csv")
def export_csv(plan_id: UUID):
    plan = read_plan(plan_id)["result"]
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=list(plan["schedule"][0]))
    writer.writeheader()
    writer.writerows(plan["schedule"])
    return Response(output.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="elecmarket-{plan_id}.csv"'})


@app.get("/")
def home():
    return FileResponse(STATIC / "welcome.html")


@app.get("/planner")
def planner():
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
