"""Published European day-ahead prices. Never fill missing market intervals.

Energy-Charts /price: CC BY 4.0 allowlisted data from Bundesnetzagentur | SMARD.de.
Provider docs: https://api.energy-charts.info/ . Cache is shared across processes.
"""
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import hashlib
import json
import math
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from .models import Interval, Tariff, day_starts
from .storage import connection
from .markets import market_zone

PROVIDER = "energy-charts"
SOURCE = "Energy-Charts.info / Bundesnetzagentur | SMARD.de"
ATTRIBUTION = "Belgian day-ahead prices: Bundesnetzagentur | SMARD.de, via Energy-Charts.info. CC BY 4.0. Retail prices are calculated by ElecMarket using your tariff settings."
CACHE_SECONDS = 900


class PriceError(ValueError):
    def __init__(self, message, status_code=503):
        super().__init__(message)
        self.status_code = status_code


def utc_now():
    return datetime.now(timezone.utc)


def source_url(day, zone="BE"):
    return "https://api.energy-charts.info/price?" + urlencode({"bzn":zone, "start":day.isoformat(), "end":day.isoformat()})


def empty_day(day, status, message, retry=60, zone="BE"):
    area = market_zone(zone)
    starts = day_starts(day, area["timezone"])
    check_again = None
    if status != "available":
        now = utc_now().astimezone(ZoneInfo(area["timezone"]))
        publication = datetime.combine(day-timedelta(days=1), datetime.min.time(), ZoneInfo(area["timezone"])).replace(hour=14)
        check_again = publication if status in ("not_published", "partial") and publication > now else now+timedelta(seconds=retry if status == "rate_limited" else max(retry,900))
        message += f" Check again on {check_again:%d %b at %H:%M} {area['timezone']} time. Check after the usual afternoon publication; publication can be delayed."
    return {"date":day.isoformat(), "bidding_zone":zone, "timezone":area["timezone"],
        "check_again_at":check_again.isoformat() if check_again else None,
        "status":status, "message":message, "provider":PROVIDER, "source_name":SOURCE,
        "native_interval_minutes":area["resolution_minutes"],
        "native_expected_intervals":len(starts) // (area["resolution_minutes"] // 15), "native_available_intervals":0,
        "source_url":source_url(day,zone), "attribution":f"{zone} day-ahead prices: Bundesnetzagentur | SMARD.de, via Energy-Charts.info. CC BY 4.0.",
        "license_info":None, "license_url":"https://creativecommons.org/licenses/by/4.0/",
        "retrieved_at":None, "publication_time":None, "snapshot_id":None,
        "unit":"EUR/MWh", "interval_minutes":15, "expected_intervals":len(starts),
        "available_intervals":0, "from_cache":False, "retry_after_seconds":retry,
        "intervals":[{"start":t.isoformat(), "price_eur_mwh":None} for t in starts]}


def normalize(day, raw, retrieved, zone="BE"):
    """Validate units, license, grid, duplicates and nonfinite values fail-closed."""
    if not isinstance(raw, dict) or raw.get("unit") not in ("EUR / MWh", "EUR/MWh"):
        raise PriceError("The price provider returned unsupported units.")
    license_info = raw.get("license_info", "")
    if not isinstance(license_info, str) or not license_info.startswith("CC BY 4.0"):
        raise PriceError("The price feed's expected reuse license could not be verified.")
    if raw.get("deprecated") is True:
        raise PriceError("The price endpoint has been deprecated; update the provider adapter.")
    stamps, values = raw.get("unix_seconds"), raw.get("price")
    if not isinstance(stamps,list) or not isinstance(values,list) or len(stamps)!=len(values):
        raise PriceError("The price provider returned inconsistent interval arrays.")
    area = market_zone(zone)
    stride = area["resolution_minutes"] // 15
    expected = {int(t.timestamp()):t for t in day_starts(day, area["timezone"])[::stride]}
    points = {}
    for stamp, value in zip(stamps,values):
        if isinstance(stamp,bool) or not isinstance(stamp,(int,float)) or not math.isfinite(stamp) or stamp != int(stamp):
            raise PriceError("The price provider returned an invalid timestamp.")
        stamp = int(stamp)
        if stamp not in expected or stamp in points:
            raise PriceError("The price provider returned duplicate, misaligned or wrong-day intervals.")
        if value is not None and (isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value)):
            raise PriceError("The price provider returned a nonfinite or nonnumeric price.")
        points[stamp] = value
    count = sum(v is not None for v in points.values())
    status = "available" if count==len(expected) else "partial" if count else "not_published"
    message = (("All hourly prices are published. Each published hourly price is held constant across its four quarter-hours; these are not separate quarter-hour auction prices." if stride == 4 else "All quarter-hour prices are published.") if status=="available" else
               "Only part of this day is available. Planning waits for the complete price schedule." if count else
               "No published prices for this day yet. Try again after the day-ahead publication.")
    result = empty_day(day,status,message, CACHE_SECONDS if status=="available" else 60, zone)
    result.update({"available_intervals":count * stride, "native_available_intervals":count, "retrieved_at":retrieved.isoformat(), "license_info":license_info[:1000]})
    result["intervals"] = [{"start":(t+timedelta(minutes=15*j)).isoformat(), "price_eur_mwh":points.get(stamp)} for stamp,t in expected.items() for j in range(stride)]
    # Hash the curve, jurisdiction and license; retrieval time is separate from publication time.
    canonical = json.dumps({"date":result["date"], "provider":PROVIDER, "license":license_info,
                            "bidding_zone":zone, "native_interval_minutes":area["resolution_minutes"],
                            "unit":result["unit"], "intervals":result["intervals"]},sort_keys=True)
    result["snapshot_id"] = hashlib.sha256(canonical.encode()).hexdigest()
    return result


def download(day, zone="BE"):
    request = Request(source_url(day,zone),headers={"User-Agent":"ElecMarket/0.4.0 (Belgian household planner)", "Accept":"application/json"})
    with urlopen(request,timeout=8) as response:
        body = response.read(512_001)
        if len(body)>512_000:
            raise PriceError("The price provider returned an oversized response.")
        try:
            return json.loads(body)
        except (ValueError,UnicodeError) as exc:
            raise PriceError("The price provider returned an unreadable response.") from exc


def retry_seconds(header, now):
    try:
        seconds = int(header)
    except (TypeError,ValueError):
        try:
            seconds = math.ceil((parsedate_to_datetime(header)-now).total_seconds())
        except (TypeError,ValueError,OverflowError):
            seconds = 60
    return max(31, seconds)


def get_prices(day: date, zone="BE") -> dict:
    area = market_zone(zone)
    cache_key = f"{zone}:{day.isoformat()}"
    def empty(status, message, retry=60):
        return empty_day(day,status,message,retry,zone)
    now = utc_now()
    # No request is made for horizons beyond tomorrow or unsupported historic resolution.
    if day > now.astimezone(ZoneInfo(area["timezone"])).date()+timedelta(days=1):
        return empty("not_published","Day-ahead prices are not published this far ahead. Select today or tomorrow.",900)
    if day < date(2025,10,1):
        return empty("unavailable","This adapter supports delivery dates from 1 October 2025 onward.",900)
    with connection() as db:
        db.execute("BEGIN IMMEDIATE")
        cached = db.execute("SELECT payload, expires FROM price_cache WHERE day=?",(cache_key,)).fetchone()
        if cached and cached[1]>now.timestamp():
            payload = json.loads(cached[0])
            payload.update(from_cache=True, retry_after_seconds=max(1,math.ceil(cached[1]-now.timestamp())))
            return payload
        gate = db.execute("SELECT next_request FROM provider_gate WHERE provider=?",(PROVIDER,)).fetchone()
        if gate and gate[0]>now.timestamp():
            # Never promote an expired snapshot to current after an upstream failure.
            return empty("rate_limited","The shared price feed is cooling down. Please retry shortly.",math.ceil(gate[0]-now.timestamp()))
        db.execute("INSERT OR REPLACE INTO provider_gate VALUES (?,?)",(PROVIDER,now.timestamp()+31))
    try:
        payload = normalize(day,download(day,zone),utc_now(),zone)
    except HTTPError as exc:
        if exc.code==404:
            payload = empty("not_published","The provider has no published prices for this day yet. Retry after publication.")
        elif exc.code==429:
            seconds = retry_seconds(exc.headers.get("Retry-After"),utc_now())
            payload = empty("rate_limited","The price provider is rate limiting requests. Retry after the indicated delay.",seconds)
            with connection() as db:
                db.execute("UPDATE provider_gate SET next_request=MAX(next_request,?) WHERE provider=?",(utc_now().timestamp()+seconds,PROVIDER))
        else:
            payload = empty("unavailable","The published-price provider is temporarily unavailable. No sample prices were substituted.")
    except (URLError,TimeoutError,OSError):
        payload = empty("unavailable","Could not reach the published-price provider. Retry shortly; no sample prices were substituted.")
    except PriceError as exc:
        payload = empty("unavailable",str(exc))
    fetched = utc_now()
    payload["checked_at"] = fetched.isoformat()
    expiry = fetched.timestamp()+payload["retry_after_seconds"]
    payload["cache_expires_at"] = datetime.fromtimestamp(expiry,timezone.utc).isoformat()
    with connection() as db:
        db.execute("INSERT OR REPLACE INTO price_cache VALUES (?,?,?)",(cache_key,json.dumps(payload),expiry))
    return payload


def retail_prices(tariff: Tariff, wholesale_eur_mwh):
    base = wholesale_eur_mwh/1000
    buy = tariff.fixed_import_eur_kwh if tariff.kind=="fixed" else base*tariff.import_multiplier+tariff.dynamic_adder_eur_kwh
    sell = tariff.export_eur_kwh if tariff.export_kind=="fixed" else base*tariff.export_multiplier+tariff.export_adder_eur_kwh
    return buy, sell


def apply_published(rows: list[Interval], tariff: Tariff, market: dict) -> list[Interval]:
    if market["status"]!="available":
        raise PriceError(market["message"],409 if market["status"] in ("partial","not_published") else 503)
    if len(rows)!=len(market["intervals"]):
        raise PriceError("Published prices do not cover the planning horizon.",409)
    # UTC hour keys keep the two repeated autumn hours separate.
    hourly = {}
    for point in market["intervals"]:
        key = datetime.fromisoformat(point["start"]).astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
        hourly.setdefault(key, []).append(point["price_eur_mwh"])
    if tariff.import_interval_minutes == 60 or tariff.export_interval_minutes == 60:
        if any(len(values) != 4 or any(v is None for v in values) for values in hourly.values()):
            raise PriceError("Complete hours are required for hourly contract settlement.", 409)
    result = []
    for row,price in zip(rows,market["intervals"]):
        if row.start != datetime.fromisoformat(price["start"]) or price["price_eur_mwh"] is None:
            raise PriceError("Published prices do not match the planning interval grid.",409)
        hour = row.start.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
        average = sum(hourly[hour])/4
        buy = retail_prices(tariff, average if tariff.import_interval_minutes == 60 else price["price_eur_mwh"])[0]
        sell = retail_prices(tariff, average if tariff.export_interval_minutes == 60 else price["price_eur_mwh"])[1]
        try:
            result.append(Interval(**{**row.model_dump(),"import_eur_kwh":buy,"export_eur_kwh":sell}))
        except ValueError as exc:
            raise PriceError("The tariff-adjusted prices exceed the supported range. Check your multiplier and adders.",422) from exc
    return result
