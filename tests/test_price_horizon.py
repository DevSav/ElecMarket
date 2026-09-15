from datetime import date, datetime, timezone
import copy
import pytest
from fastapi.testclient import TestClient
from elecmarket import price_horizon as horizon
from elecmarket.prices import empty_day
from elecmarket.app import app


def full(day, zone="BE"):
    result = empty_day(day, "available", "Published", zone=zone)
    for i, point in enumerate(result["intervals"]):
        point["price_eur_mwh"] = i * 10
    result.update(available_intervals=len(result["intervals"]), native_resolutions_minutes=[15])
    return result


def setup(monkeypatch, now, tomorrow=True, today=True, zone="BE"):
    monkeypatch.setattr(horizon, "utc_now", lambda: now)
    d = date(2026,9,15)
    first, second = full(d, zone), full(date(2026,9,16), zone)
    if not today: first = empty_day(d, "unavailable", "Network unavailable", zone=zone)
    if not tomorrow: second = empty_day(date(2026,9,16), "not_published", "Pending", zone=zone)
    monkeypatch.setattr(horizon, "get_prices", lambda day, code: copy.deepcopy(first if day == d else second))


def test_rolling_view_keeps_active_interval_and_full_hour_settlement(monkeypatch):
    setup(monkeypatch, datetime(2026,9,15,10,37,tzinfo=timezone.utc))
    data = horizon.published_horizon()
    assert data["window_kind"] == "rolling" and data["status"] == "available"
    assert datetime.fromisoformat(data["intervals"][0]["start"]).hour == 10
    assert datetime.fromisoformat(data["intervals"][0]["start"]).minute == 30
    assert len(data["intervals"]) == 142
    assert data["intervals"][0]["hourly_price_eur_mwh"] == 495
    assert data["delivery_end"] == '2026-09-16T22:00:00+00:00'
    assert len(data["days"][0]["intervals"]) == 96


def test_tomorrow_unpublished_leaves_today_usable(monkeypatch):
    setup(monkeypatch, datetime(2026,9,15,10,37,tzinfo=timezone.utc), tomorrow=False)
    data = horizon.published_horizon()
    assert data["status"] == "available" and len(data["intervals"]) == 46
    assert data["delivery_end"] == '2026-09-15T22:00:00+00:00'
    assert data["days"][1]["status"] == "not_published"


def test_missing_today_does_not_bridge_into_tomorrow(monkeypatch):
    setup(monkeypatch, datetime(2026,9,15,10,37,tzinfo=timezone.utc), today=False)
    data = horizon.published_horizon()
    assert data["status"] == "unavailable" and data["intervals"] == []
    assert data["days"][1]["status"] == "available"


@pytest.mark.parametrize('zone', ['BE','PT','FI','NO5'])
def test_zone_and_absolute_horizon_are_preserved(monkeypatch,zone):
    setup(monkeypatch, datetime(2026,9,15,21,58,tzinfo=timezone.utc),zone=zone)
    data = horizon.published_horizon(zone)
    assert data['bidding_zone'] == zone
    assert len(data['intervals']) == 97
    assert datetime.fromisoformat(data['intervals'][0]['start']).timestamp() == datetime(2026,9,15,21,45,tzinfo=timezone.utc).timestamp()


def test_unknown_zone_rejected_and_ev_schema_exposes_new_fields():
    with TestClient(app) as client:
        assert client.get('/api/prices/horizon?zone=unknown').status_code == 422
        assert 'ev-details-v1' in client.get('/api/health').json()['capabilities']
        fields = client.get('/openapi.json').json()['components']['schemas']['EV']['properties']
        assert {'model','capacity_kwh','initial_pct','target_pct'} <= set(fields)
