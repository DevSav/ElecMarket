"""Published European day-ahead prices from ENTSO-E. Never fill missing intervals."""
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import hashlib
import json
import math
import os
import socket
import ssl
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from .models import Interval, Tariff, day_starts
from .storage import connection
from .markets import market_zone

ENTSOE = "entsoe"
SOURCE = "ENTSO-E Transparency Platform"
CACHE_SECONDS = 900
CACHE_VERSION = "entsoe-v2-utc-auction"


def load_local_env():
    env_path = Path(__file__).parents[1] / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


load_local_env()


class PriceError(ValueError):
    def __init__(self, message, status_code=503):
        super().__init__(message)
        self.status_code = status_code


def utc_now():
    return datetime.now(timezone.utc)


def provider_for(zone):
    market_zone(zone)
    return ENTSOE


def source_url(day, zone="BE"):
    area = market_zone(zone)
    starts = day_starts(day, area.get("delivery_timezone", area["timezone"]))
    params = {
        "documentType": "A44",
        "contract_MarketAgreement.type": "A01",
        "auction.type": "A01",
        "in_Domain": area["eic"],
        "out_Domain": area["eic"],
        "periodStart": starts[0].astimezone(timezone.utc).strftime("%Y%m%d%H%M"),
        "periodEnd": (starts[-1] + timedelta(minutes=15)).astimezone(timezone.utc).strftime("%Y%m%d%H%M"),
    }
    if area.get("auction_sequence"):
        params["classificationSequence_AttributeInstanceComponent.position"] = area["auction_sequence"]
    return "https://web-api.tp.entsoe.eu/api?" + urlencode(params)


def empty_day(day, status, message, retry=60, zone="BE"):
    area = market_zone(zone)
    starts = day_starts(day, area.get("delivery_timezone", area["timezone"]))
    check_again = None
    if status != "available":
        now = utc_now().astimezone(ZoneInfo(area.get("delivery_timezone", area["timezone"])))
        publication = datetime.combine(day-timedelta(days=1), datetime.min.time(), ZoneInfo(area.get("delivery_timezone", area["timezone"]))).replace(hour=14)
        waiting_for_publication = status in ("not_published", "partial")
        check_again = publication if waiting_for_publication and publication > now else now+timedelta(seconds=max(retry,900) if waiting_for_publication else retry)
        message += f" Check again on {check_again:%d %b at %H:%M} {area.get('delivery_timezone', area['timezone'])} time."
        if waiting_for_publication:
            message += " Check after the usual afternoon publication; publication can be delayed."
    return {"date":day.isoformat(), "bidding_zone":zone, "timezone":area["timezone"],
        "check_again_at":check_again.isoformat() if check_again else None,
        "delivery_timezone":area.get("delivery_timezone", area["timezone"]),
        "delivery_start":starts[0].isoformat(), "delivery_end":(starts[-1]+timedelta(minutes=15)).isoformat(),
        "auction_sequence":area.get("auction_sequence"),
        "status":status, "message":message, "provider":ENTSOE, "source_name":SOURCE,
        "native_interval_minutes":area["resolution_minutes"],
        "native_expected_intervals":len(starts) // (area["resolution_minutes"] // 15), "native_available_intervals":0,
        "source_url":source_url(day,zone), "attribution":attribution(zone),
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
    interval = raw.get("interval_minutes", area["resolution_minutes"])
    if interval not in (15, 30, 60):
        raise PriceError("The price provider returned an unsupported interval.")
    stride = interval // 15
    expected = {int(t.timestamp()):t for t in day_starts(day, area.get("delivery_timezone", area["timezone"]))[::stride]}
    points = {}
    for stamp, value in zip(stamps,values):
        if isinstance(stamp,bool) or not isinstance(stamp,(int,float)) or not math.isfinite(stamp) or stamp != int(stamp):
            raise PriceError("The price provider returned an invalid timestamp.")
        stamp = int(stamp)
        if stamp % 900:
            raise PriceError("The price provider returned misaligned intervals.")
        if stamp not in expected:
            continue
        if stamp in points:
            raise PriceError("The price provider returned duplicate intervals.")
        if value is not None and (isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value)):
            raise PriceError("The price provider returned a nonfinite or nonnumeric price.")
        points[stamp] = value
    count = sum(v is not None for v in points.values())
    status = "available" if count==len(expected) else "partial" if count else "not_published"
    native = raw.get("native_resolutions_minutes", [interval])
    if not native or any(r not in (15,30,60) for r in native):
        raise PriceError("The price provider returned unsupported native resolution metadata.")
    native = sorted(set(native))
    label = {15:"quarter-hour",30:"half-hour",60:"hourly"}[native[0]] if len(native) == 1 else "mixed-resolution"
    message = (f"All {label} prices are published." if status=="available" else
               "Only part of this market delivery day is available. Planning waits for the complete price schedule." if count else
               "ENTSO-E has no matching day-ahead prices for this area and market date yet.")
    if native != [15]:
        message += " Published prices are held constant for their original interval on the 15-minute display grid."
    result = empty_day(day,status,message, CACHE_SECONDS if status=="available" else 60, zone)
    single = native[0] if len(native) == 1 else None
    result.update({"available_intervals":count * stride,
                   "native_interval_minutes":single, "native_resolutions_minutes":native,
                   "native_expected_intervals":len(result["intervals"]) * 15 // single if single else None,
                   "native_available_intervals":count * stride * 15 // single if single else None,
                   "retrieved_at":retrieved.isoformat(), "license_info":license_info[:1000]})
    result["intervals"] = [{"start":(t+timedelta(minutes=15*j)).isoformat(), "price_eur_mwh":points.get(stamp)} for stamp,t in expected.items() for j in range(stride)]
    # Hash the curve, jurisdiction and license; retrieval time is separate from publication time.
    canonical = json.dumps({"date":result["date"], "provider":provider_for(zone), "license":license_info,
                            "bidding_zone":zone, "native_resolutions_minutes":native,
                            "auction_sequence":area.get("auction_sequence"), "delivery_timezone":result["delivery_timezone"],
                            "unit":result["unit"], "intervals":result["intervals"]},sort_keys=True)
    result["snapshot_id"] = hashlib.sha256(canonical.encode()).hexdigest()
    return result


def attribution(zone):
    market_zone(zone)
    return f"{zone} day-ahead prices: ENTSO-E Transparency Platform. Open data under ENTSO-E terms; CC BY 4.0 reuse list."


def parse_entsoe_price_xml(body, day, zone):
    """Place every native interval at its actual UTC time, then crop to the market day.

    A03 points are change points valid until the next position or Period end.
    A01 points represent only their own fixed interval. Repeated series may be
    deduplicated only when they agree; neither ordering nor truncation picks prices.
    """
    root = ET.fromstring(body)
    for element in root.iter():
        element.tag = element.tag.rsplit("}", 1)[-1]
    empty = {"unix_seconds": [], "price": [], "unit": "EUR/MWh",
             "license_info": "CC BY 4.0 via ENTSO-E Transparency Platform open data list"}
    if root.tag == "Acknowledgement_MarketDocument":
        reasons = root.findall("Reason")
        if reasons and all(r.findtext("code") == "999" and "no matching data" in (r.findtext("text") or "").lower() for r in reasons):
            return empty
        # Never reflect raw provider messages: they can echo the credential-bearing URL.
        raise PriceError("ENTSO-E rejected the request. Check the API configuration and permissions.")
    if root.tag != "Publication_MarketDocument" or root.findtext("type") != "A44":
        raise PriceError("ENTSO-E returned an unexpected document type.")
    area = market_zone(zone)
    expected = {int(t.timestamp()) for t in day_starts(day, area.get("delivery_timezone", area["timezone"]))}
    resolved = {}
    matching = False
    def required(node, name):
        value = node.findtext(name)
        if value is None or not value.strip():
            raise PriceError("ENTSO-E returned incomplete price metadata.")
        return value.strip()
    def instant(text):
        value = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if value.tzinfo is None or value.timestamp() % 900:
            raise PriceError("ENTSO-E returned an invalid UTC interval boundary.")
        return value.astimezone(timezone.utc)
    for series in root.findall("TimeSeries"):
        if required(series, "in_Domain.mRID") != area["eic"] or required(series, "out_Domain.mRID") != area["eic"]:
            continue
        if required(series, "contract_MarketAgreement.type") != "A01" or required(series, "auction.type") != "A01":
            continue
        sequence = series.findtext("classificationSequence_AttributeInstanceComponent.position")
        if sequence not in (None, "1"):
            continue
        if area.get("auction_sequence") and sequence != str(area["auction_sequence"]):
            continue
        if required(series, "currency_Unit.name") != "EUR" or required(series, "price_Measure_Unit.name") != "MWH":
            raise PriceError("ENTSO-E returned prices in unsupported currency or energy units; EUR/MWh is required.")
        curve = required(series, "curveType")
        if curve not in ("A01", "A03"):
            raise PriceError("ENTSO-E returned an unsupported price curve type.")
        matching = True
        for period in series.findall("Period"):
            start = instant(required(period, "timeInterval/start"))
            end = instant(required(period, "timeInterval/end"))
            resolution = {"PT15M":15, "PT30M":30, "PT60M":60}.get(required(period, "resolution"))
            if resolution is None:
                raise PriceError("ENTSO-E returned an unsupported price resolution.")
            duration = (end-start).total_seconds()
            if duration <= 0 or duration > 7*86400 or duration % (resolution*60):
                raise PriceError("ENTSO-E returned an invalid price period.")
            period_count = int(duration // (resolution*60))
            values = {}
            for point in period.findall("Point"):
                position = int(required(point, "position")) - 1
                value = float(required(point, "price.amount"))
                if not 0 <= position < period_count or position in values or not math.isfinite(value):
                    raise PriceError("ENTSO-E returned invalid or duplicate price positions.")
                values[position] = value
            positions = sorted(values)
            for i, position in enumerate(positions):
                stop = (positions[i+1] if i+1 < len(positions) else period_count) if curve == "A03" else position+1
                for native_index in range(position, stop):
                    stamp = int(start.timestamp()) + native_index * resolution * 60
                    for quarter in range(resolution // 15):
                        key = stamp + quarter*900
                        if key not in expected:
                            continue
                        value = values[position]
                        if key in resolved and not math.isclose(resolved[key][0], value, rel_tol=0, abs_tol=1e-9):
                            raise PriceError("ENTSO-E returned conflicting prices for the selected auction and interval. No arbitrary series was chosen.")
                        previous_resolution = resolved[key][1] if key in resolved else resolution
                        resolved[key] = (value, min(previous_resolution, resolution))
    if not matching and root.findall("TimeSeries"):
        raise PriceError("ENTSO-E returned no series matching the selected bidding zone and day-ahead auction.")
    stamps = sorted(resolved)
    return {**empty, "unix_seconds":stamps, "price":[resolved[t][0] for t in stamps],
            "interval_minutes":15,
            "native_resolutions_minutes":sorted({r for _,r in resolved.values()}) or [area["resolution_minutes"]]}


def download(day, zone="BE"):
    token = os.environ.get("ENTSOE_SECURITY_TOKEN", "").strip()
    if not token:
        raise PriceError("ENTSO-E price zones require ENTSOE_SECURITY_TOKEN to be configured.")
    request = Request(source_url(day,zone) + "&" + urlencode({"securityToken": token}), headers={"User-Agent":"ElecMarket/0.4.0 (European wholesale explorer)", "Accept":"application/xml"})
    # One bounded retry for transient transport failures. HTTP errors (including
    # authentication and rate limiting) retain their dedicated handling below.
    for attempt in range(2):
        try:
            with urlopen(request,timeout=12) as response:
                body = response.read(1_000_001)
            break
        except HTTPError:
            raise
        except (URLError, TimeoutError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            if attempt or isinstance(reason, ssl.SSLCertVerificationError):
                raise
            time.sleep(0.4)
    if len(body)>1_000_000:
        raise PriceError("The ENTSO-E price provider returned an oversized response.")
    try:
        return parse_entsoe_price_xml(body, day, zone)
    except PriceError:
        raise
    except (ValueError, ET.ParseError) as exc:
        raise PriceError("The ENTSO-E price provider returned an unreadable response.") from exc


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
    provider = provider_for(zone)
    cache_key = f"{CACHE_VERSION}:{provider}:{zone}:{day.isoformat()}"
    def empty(status, message, retry=60):
        return empty_day(day,status,message,retry,zone)
    now = utc_now()
    # No request is made for horizons beyond tomorrow or unsupported historic resolution.
    if day > now.astimezone(ZoneInfo(area.get("delivery_timezone", area["timezone"]))).date()+timedelta(days=1):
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
        gate = db.execute("SELECT next_request FROM provider_gate WHERE provider=?",(provider,)).fetchone()
        if gate and gate[0]>now.timestamp():
            # The gate is only written after an upstream 429, not before normal requests.
            return empty("rate_limited","The shared price feed is cooling down. Please retry shortly.",math.ceil(gate[0]-now.timestamp()))
    try:
        payload = normalize(day,download(day,zone),utc_now(),zone)
    except HTTPError as exc:
        if exc.code in (401,403):
            payload = empty("unavailable","ENTSO-E authentication failed. Check the configured token and API access permissions.")
        elif exc.code==400:
            payload = empty("unavailable","ENTSO-E rejected the price query. Check the bidding-zone configuration.")
        elif exc.code==404:
            payload = empty("not_published","The provider has no published prices for this day yet. Retry after publication.")
        elif exc.code==429:
            seconds = retry_seconds(exc.headers.get("Retry-After"),utc_now())
            payload = empty("rate_limited","The price provider is rate limiting requests. Retry after the indicated delay.",seconds)
            with connection() as db:
                db.execute(
                    "INSERT INTO provider_gate VALUES (?,?) ON CONFLICT(provider) DO UPDATE SET next_request=MAX(next_request,excluded.next_request)",
                    (provider, utc_now().timestamp()+seconds),
                )
        else:
            payload = empty("unavailable","The published-price provider is temporarily unavailable. No sample prices were substituted.")
    except (URLError,TimeoutError,OSError) as exc:
        reason = getattr(exc, "reason", exc)
        if isinstance(reason, ssl.SSLCertVerificationError):
            message = "The server could not verify ENTSO-E's HTTPS certificate. Check its certificate trust configuration; the API token is not the cause."
        elif isinstance(reason, socket.gaierror):
            message = "The server could not resolve ENTSO-E's address. Check its DNS or network connection; this is not a missing-price response."
        elif isinstance(reason, TimeoutError):
            message = "ENTSO-E did not respond before the connection timed out after a retry. Retry shortly."
        else:
            message = "The connection to ENTSO-E failed after a retry. Check the server's internet or proxy connection and retry shortly."
        payload = empty("unavailable", message + " No sample prices were substituted.")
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
