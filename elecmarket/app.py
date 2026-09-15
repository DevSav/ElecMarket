"""Single-user local pilot service. Authentication is required before public hosting."""
from contextlib import asynccontextmanager
from datetime import date as Date
from pathlib import Path
import csv
import io
import json
from threading import BoundedSemaphore
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request, Query, UploadFile, File, Form
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool
from .contract_ai import configured, extract_assisted
from fastapi.staticfiles import StaticFiles

from .models import PlanRequest
from .reports import report_html
from .price_horizon import published_horizon
from .optimizer import PlanningError
from .service import build_plan
from .storage import connection
from .prices import get_prices, PriceError
from .markets import CATALOGUE, ZONES
from .contract_extract import (
    ContractExtractionError,
    extract_pdf_text,
    extract_plain_text,
    parse_contract_text,
)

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
        limit = 5_500_000 if request.url.path == "/api/contracts/extract" else 200_000
        if len(body) > limit:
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
    return {"status": "ok", "version": "0.4.0", "mode": "local-advisory",
            "capabilities": ["ev-details-v1", "price-horizon-v1"]}


@app.get("/api/prices/horizon")
def price_horizon(zone: str = Query(default="BE", max_length=30)):
    if zone not in ZONES:
        raise HTTPException(422, "Choose a supported price area.")
    return published_horizon(zone)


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


@app.get("/api/contracts/capabilities")
def contract_capabilities():
    return {"local": True, "assisted": configured(), "provider": "OpenAI", "local_formats": ["pdf", "txt"]}


@app.post("/api/contracts/extract")
async def extract_contract(file: UploadFile = File(...), assisted: bool = Form(False), consent: bool = Form(False)):
    content_type = (file.content_type or "").split(";")[0].lower()
    filename = file.filename or "contract"
    suffix = Path(filename).suffix.lower()
    allowed = {
        "application/pdf",
        "text/plain",
    }
    if assisted and not consent:
        raise HTTPException(422, "Consent is required before sending a contract to the assisted reader.")
    if assisted:
        allowed.update({"image/png", "image/jpeg"})
    if content_type not in allowed and suffix not in ({".pdf", ".txt", ".png", ".jpg", ".jpeg"} if assisted else {".pdf", ".txt"}):
        raise HTTPException(415, "Upload a selectable-text PDF for now. Scanned PDFs and images need OCR, which is next.")
    content = await file.read()
    if len(content) > 5_000_000:
        raise HTTPException(413, "Upload only the tariff card or relevant contract pages, up to 5 MB.")
    try:
        mime = "application/pdf" if suffix == ".pdf" else "image/png" if suffix == ".png" else "image/jpeg" if suffix in (".jpg", ".jpeg") else content_type
        if assisted:
            draft = await run_in_threadpool(extract_assisted, content, mime)
            return {"filename": filename, **draft}
        if content_type == "application/pdf" or suffix == ".pdf":
            text = await run_in_threadpool(extract_pdf_text, content)
        else:
            text = extract_plain_text(content)
        draft = await run_in_threadpool(parse_contract_text, text)
    except ContractExtractionError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {
        "filename": filename,
        "text_chars": len(text),
        **draft,
    }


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


@app.get("/api/plans/{plan_id}/report")
def export_report(plan_id: UUID):
    return Response(report_html(read_plan(plan_id)["result"]), media_type="text/html")


@app.get("/api/plans/{plan_id}/json")
def export_json(plan_id: UUID):
    return Response(json.dumps(read_plan(plan_id)["result"], ensure_ascii=False), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="elecmarket-{plan_id}.json"'})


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
