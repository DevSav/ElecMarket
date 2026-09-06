"""Single-user local pilot service. Authentication is required before public hosting."""
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
import csv
import io
import json
import os
import sqlite3
from threading import BoundedSemaphore
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .models import PlanRequest
from .optimizer import PlanningError
from .service import build_plan

STATIC = Path(__file__).parent / "static"
SOLVER_SLOTS = BoundedSemaphore(2)


@contextmanager
def connection():
    path = Path(os.environ.get("ELECMARKET_DB", "var/plans.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=10)
    try:
        db.execute("CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
        yield db
        db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app):
    with connection():
        pass
    yield


app = FastAPI(title="ElecMarket", version="0.1.0", lifespan=lifespan)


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
    return {"status": "ok", "version": "0.1.0", "mode": "local-advisory"}


@app.post("/api/plans", status_code=201)
def create_plan(request: PlanRequest):
    if not SOLVER_SLOTS.acquire(blocking=False):
        raise HTTPException(429, "Planner is busy. Try again shortly.")
    try:
        payload = build_plan(request)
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
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
