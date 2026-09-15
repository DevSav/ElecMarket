"""A continuous published-price view from the active interval to the known horizon."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
from zoneinfo import ZoneInfo
from .prices import get_prices, utc_now
from .markets import market_zone


def published_horizon(zone="BE"):
    area = market_zone(zone)
    now = utc_now()
    today = now.astimezone(ZoneInfo(area.get("delivery_timezone", area["timezone"]))).date()
    days = [get_prices(today, zone), get_prices(today + timedelta(days=1), zone)]
    active = int(now.timestamp()) // 900 * 900
    points, native, used = [], set(), []
    expected = active
    # A missing/partial day is never bridged or filled. Complete later days are
    # still exposed separately so customers can inspect them in the daily view.
    for day in days:
        if day["status"] != "available":
            break
        hours = {}
        for point in day["intervals"]:
            key = int(datetime.fromisoformat(point["start"]).timestamp()) // 3600
            hours.setdefault(key, []).append(point["price_eur_mwh"])
        used.append(day)
        native.update(day.get("native_resolutions_minutes", [day["native_interval_minutes"]]))
        for point in day["intervals"]:
            stamp = int(datetime.fromisoformat(point["start"]).timestamp())
            if stamp < active:
                continue
            if stamp != expected or point["price_eur_mwh"] is None:
                raise ValueError("Published horizon is not contiguous")
            values = hours[stamp // 3600]
            points.append({**point, "hourly_price_eur_mwh": sum(values)/4 if len(values) == 4 else None})
            expected += 900
    result = {**days[0], "days": days, "window_kind": "rolling", "as_of": now.isoformat(),
              "intervals": points, "expected_intervals": len(points), "available_intervals": len(points),
              "native_expected_intervals": None, "native_available_intervals": None,
              "source_snapshot_ids": [d.get("snapshot_id") for d in used],
              "snapshot_id": hashlib.sha256(json.dumps({"zone": zone, "points": points}, sort_keys=True).encode()).hexdigest() if points else None,
              "planning_date": days[1]["date"] if days[1]["status"] == "available" else days[0]["date"]}
    if points:
        result.update(status="available", delivery_start=points[0]["start"],
                      delivery_end=datetime.fromtimestamp(expected, timezone.utc).isoformat(),
                      native_resolutions_minutes=sorted(native),
                      message="Published prices from the current interval through " +
                              ("tomorrow's market day." if len(used) == 2 else "the end of today's market day. Tomorrow's complete prices are not available yet."))
    else:
        result.update(message="A continuous price schedule from now is unavailable. " + days[0]["message"])
    return result
