from datetime import date, datetime, timedelta, timezone
import copy
import json
from urllib.error import HTTPError, URLError

from fastapi.testclient import TestClient
import pytest

from elecmarket import prices, service
from elecmarket.app import app
from elecmarket.data import demonstration
from elecmarket.models import Household, PlanRequest, Tariff, day_starts
from elecmarket.prices import PriceError, normalize, retail_prices
from elecmarket.storage import connection

DAY = date(2026,9,7)
NOW = datetime(2026,9,6,14,tzinfo=timezone.utc)


def response_for(day=DAY):
    starts = day_starts(day)
    return {"unix_seconds":[int(t.timestamp()) for t in starts],
            "price":[-50.,0.,100.,200.]*(len(starts)//4), "unit":"EUR / MWh",
            "license_info":"CC BY 4.0 (creativecommons.org/licenses/by/4.0) from Bundesnetzagentur | SMARD.de", "deprecated":False}


@pytest.mark.parametrize("day", [DAY, date(2026,3,29), date(2026,10,25)])
def test_hourly_contract_settlement_preserves_dst_hours(day):
    raw = response_for(day)
    raw["price"] = [float(i-30) for i in range(len(raw["price"]))]
    market = normalize(day, raw, NOW)
    household = Household(date=day, tariff=Tariff(import_interval_minutes=60,
        export_interval_minutes=15, export_kind="dynamic", import_multiplier=1.06))
    rows = prices.apply_published(demonstration(household), household.tariff, market)
    for i, row in enumerate(rows):
        average = sum(raw["price"][(i//4)*4:(i//4)*4+4])/4
        assert row.import_eur_kwh == pytest.approx(average/1000*1.06+.15)
        assert row.export_eur_kwh == pytest.approx(raw["price"][i]/1000)
    assert len(rows) == len(day_starts(day))
    assert rows[0].import_eur_kwh == rows[3].import_eur_kwh
    assert rows[3].import_eur_kwh != rows[4].import_eur_kwh


def test_export_hourly_and_fixed_import_are_independent():
    market = normalize(DAY, response_for(), NOW)
    h = Household(date=DAY, tariff=Tariff(kind="fixed", export_kind="dynamic",
        export_interval_minutes=60, export_multiplier=.9, export_adder_eur_kwh=-.02))
    rows = prices.apply_published(demonstration(h),h.tariff,market)
    assert all(r.import_eur_kwh == .3 for r in rows)
    assert all(r.export_eur_kwh == pytest.approx(.0625*.9-.02) for r in rows)


def test_location_and_supplier_assets_are_packaged():
    with TestClient(app) as client:
        assert 'id="globe"' in client.get('/').text
        assert 'id="planner-form"' in client.get('/planner').text
        directory = client.get('/static/suppliers.json').json()
        assert set(directory['regions']) == {'flanders','wallonia','brussels'}
        assert len(directory['regions']['flanders']['suppliers']) == 38
        assert len(directory['regions']['wallonia']['suppliers']) == 14
        assert len(directory['regions']['brussels']['suppliers']) == 7
        assert client.get('/static/regions.json').status_code == 404
        countries=client.get('/static/europe.json').json()['features']
        names={f['properties']['name'] for f in countries}
        assert {'Belgium','France','Turkey'} <= names
        assert 'Brazil' not in names
        assert client.get('/static/europe-map.js').status_code == 200


def test_expired_prefill_rejected_before_fetch_or_optimisation(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Expired tariff must fail before fetching prices or solving")
    monkeypatch.setattr(service, 'get_prices', forbidden)
    monkeypatch.setattr(service, 'optimize', forbidden)
    request = PlanRequest(price_mode='published', household=Household(date=date(2026,10,1),
        tariff=Tariff(rate_valid_until=date(2026,9,30))))
    with pytest.raises(PriceError, match='expired'):
        service.build_plan(request)


def test_luminus_september_card_unit_conversion_and_region():
    from pathlib import Path
    catalogue=json.loads((Path(__file__).parents[1]/'elecmarket/static/suppliers.json').read_text(encoding='utf-8'))
    card=catalogue['tariff_cards'][0]
    grid=next(g for g in card['grid_operators'] if g['name']=='Fluvius Antwerpen')
    adder=sum(card[k] for k in ('energy_adder_eur_kwh','green_eur_kwh','cogeneration_eur_kwh','excise_eur_kwh'))+grid['import_eur_kwh']
    tariff=Tariff(import_multiplier=card['import_multiplier'],dynamic_adder_eur_kwh=adder,
        export_kind='dynamic',export_multiplier=card['export_multiplier'],export_adder_eur_kwh=card['export_adder_eur_kwh'])
    # Tariff-card fixture: at EUR 100/MWh, including 6% import VAT and normal Antwerp network rate.
    buy,sell=retail_prices(tariff,100)
    assert buy==pytest.approx(.24664046)
    assert sell==pytest.approx(.089163)
    assert card['contract_month']=='2026-09'
    assert card['valid_until']=='2026-09-30'
    assert len(card['sha256'])==64
    assert next(t for t in catalogue['templates'] if t['supplier']=='Luminus')['regions']==['flanders']


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("ELECMARKET_DB",str(tmp_path/"price-tests.sqlite3"))
    monkeypatch.setattr(prices,"utc_now",lambda:NOW)
    def forbid_network(*args,**kwargs):
        raise AssertionError("Tests must not call the live provider")
    monkeypatch.setattr(prices,"download",forbid_network)


@pytest.mark.parametrize("day,count",[(DAY,96),(date(2026,3,29),92),(date(2026,10,25),100)])
def test_complete_price_days_and_dst(day,count):
    market=normalize(day,response_for(day),NOW)
    assert market["status"]=="available"
    assert market["available_intervals"]==count
    assert market["intervals"][0]["price_eur_mwh"]==-50
    assert market["intervals"][1]["price_eur_mwh"]==0
    assert market["publication_time"] is None
    assert market["retrieved_at"]==NOW.isoformat()


@pytest.mark.parametrize("problem",["units","license","duplicate","nan","boolean","misaligned","arrays","deprecated"])
def test_untrusted_provider_data_is_rejected(problem):
    raw=response_for()
    if problem=="units":raw["unit"]="EUR/kWh"
    if problem=="license":raw["license_info"]="Private and internal use only"
    if problem=="duplicate":raw["unix_seconds"][1]=raw["unix_seconds"][0]
    if problem=="nan":raw["price"][1]=float("nan")
    if problem=="boolean":raw["price"][1]=True
    if problem=="misaligned":raw["unix_seconds"][1]+=1
    if problem=="arrays":raw["price"].pop()
    if problem=="deprecated":raw["deprecated"]=True
    with pytest.raises(PriceError):normalize(DAY,raw,NOW)


def test_outside_day_points_are_ignored_and_missing_slots_remain_partial():
    raw=response_for()
    raw["unix_seconds"][1]-=86400
    market=normalize(DAY,raw,NOW)
    assert market["status"]=="partial"
    assert market["available_intervals"]==95
    assert market["intervals"][1]["price_eur_mwh"] is None


def test_partial_data_is_not_filled():
    raw=response_for()
    raw["price"][1]=None
    raw["price"].pop()
    raw["unix_seconds"].pop()
    market=normalize(DAY,raw,NOW)
    assert market["status"]=="partial" and market["available_intervals"]==94
    assert market["intervals"][1]["price_eur_mwh"] is None
    assert market["intervals"][-1]["price_eur_mwh"] is None
    with pytest.raises(PriceError):prices.apply_published(demonstration(Household(date=DAY)),Tariff(),market)


def test_retail_conversion_negative_prices_and_separate_export():
    t=Tariff(import_multiplier=1.06,dynamic_adder_eur_kwh=0.10,export_kind="dynamic",export_multiplier=0.9,export_adder_eur_kwh=-0.02)
    assert retail_prices(t,100)==pytest.approx((0.206,0.07))
    assert retail_prices(t,-200)==pytest.approx((-0.112,-0.2))
    assert retail_prices(Tariff(kind="fixed",fixed_import_eur_kwh=0.3),-200)==pytest.approx((0.3,0.05))


def test_persistent_cache_does_not_block_new_selection(isolated,monkeypatch):
    calls=[]
    monkeypatch.setattr(prices,"download",lambda day, zone="BE":(calls.append(day),response_for(day))[1])
    first=prices.get_prices(DAY)
    second=prices.get_prices(DAY)
    assert first["status"]=="available" and not first["from_cache"]
    assert second["from_cache"] and first["snapshot_id"]==second["snapshot_id"]
    assert len(calls)==1
    other=prices.get_prices(DAY-timedelta(days=1))
    assert other["status"]=="available" and len(calls)==2
    with connection() as db:
        assert db.execute("SELECT COUNT(*) FROM price_cache").fetchone()[0]==2


def test_expired_cache_not_used_as_fresh_on_failure(isolated,monkeypatch):
    monkeypatch.setattr(prices,"download",lambda day, zone="BE":response_for(day))
    assert prices.get_prices(DAY)["status"]=="available"
    monkeypatch.setattr(prices,"utc_now",lambda:NOW+timedelta(seconds=901))
    def fail(day, zone="BE"):raise URLError("offline")
    monkeypatch.setattr(prices,"download",fail)
    after=prices.get_prices(DAY)
    assert after["status"]=="unavailable" and after["available_intervals"]==0
    assert after["snapshot_id"] is None


def test_retry_after_is_respected_across_days(isolated,monkeypatch):
    def limited(day, zone="BE"):raise HTTPError("https://api.energy-charts.info/price",429,"limited",{"Retry-After":"120"},None)
    monkeypatch.setattr(prices,"download",limited)
    assert prices.get_prices(DAY)["retry_after_seconds"]==120
    monkeypatch.setattr(prices,"utc_now",lambda:NOW+timedelta(seconds=40))
    assert prices.get_prices(DAY-timedelta(days=1))["retry_after_seconds"]==80
    assert prices.retry_seconds("Sun, 06 Sep 2026 14:02:00 GMT",NOW)==120


def test_unpublished_future_never_calls_network(isolated):
    market=prices.get_prices(DAY+timedelta(days=1))
    assert market["status"]=="not_published" and market["snapshot_id"] is None


def test_provider_404_is_not_an_empty_success(isolated,monkeypatch):
    def missing(day, zone="BE"):raise HTTPError("https://api.energy-charts.info/price",404,"missing",{},None)
    monkeypatch.setattr(prices,"download",missing)
    assert prices.get_prices(DAY)["status"]=="not_published"


def test_api_published_curve_drives_plan_and_is_saved(isolated,monkeypatch):
    monkeypatch.setattr(prices,"download",lambda day, zone="BE":response_for(day))
    with TestClient(app) as client:
        market=client.get(f"/api/prices?date={DAY}").json()
        request={"household":{"date":str(DAY),"solar_kwp":0,"battery":{"enabled":False},"ev":{"enabled":False},
                              "tariff":{"dynamic_adder_eur_kwh":0.1,"import_multiplier":1.06}},
                 "price_mode":"published","price_snapshot_id":market["snapshot_id"]}
        response=client.post("/api/plans",json=request)
        assert response.status_code==201,response.text
        plan=response.json()
        assert plan["source"]["kind"]=="published" and plan["source"]["profiles"]=="illustrative"
        assert plan["schedule"][0]["import_eur_kwh"]==pytest.approx(0.047)
        expected=sum(r["load_kw"]*r["import_eur_kwh"]*.25 for r in plan["schedule"])
        assert plan["metrics"]["energy_cost_eur"]==pytest.approx(expected,abs=1e-6)
        snapshot=client.get(f"/api/plans/{plan['id']}/inputs").json()
        assert snapshot["market_prices"]["snapshot_id"]==market["snapshot_id"]
        assert snapshot["market_prices"]["intervals"][0]["price_eur_mwh"]==-50
        assert "CC BY 4.0" in plan["notes"][0]
        assert client.get("/api/prices?date=9999-12-31").status_code==422


def test_changed_snapshot_requires_review(isolated,monkeypatch):
    monkeypatch.setattr(prices,"download",lambda day, zone="BE":response_for(day))
    with TestClient(app) as client:
        response=client.post("/api/plans",json={"household":{"date":str(DAY)},"price_mode":"published","price_snapshot_id":"0"*64})
        assert response.status_code==409
        assert "changed" in response.json()["detail"]


def test_missing_prices_never_reach_solver(isolated,monkeypatch):
    def forbid_solver(*args,**kwargs):raise AssertionError("No solve without complete prices")
    monkeypatch.setattr(service,"optimize",forbid_solver)
    with TestClient(app) as client:
        response=client.post("/api/plans",json={"household":{"date":"2026-09-09"},"price_mode":"published"})
        assert response.status_code==409
        with connection() as db:assert db.execute("SELECT COUNT(*) FROM plans").fetchone()[0]==0


def test_fixed_contract_also_requires_published_day(isolated, monkeypatch):
    def forbid_solver(*args, **kwargs): raise AssertionError("Unpublished prices must block every plan")
    monkeypatch.setattr(service, "optimize", forbid_solver)
    request=PlanRequest(household=Household(date=date(2026,10,1),tariff={"kind":"fixed"}),price_mode="published")
    with pytest.raises(PriceError): service.build_plan(request)


def test_api_rejects_demo_bypass(isolated):
    with TestClient(app) as client:
        response = client.post("/api/plans", json={"price_mode": "demo"})
        assert response.status_code == 422
        assert "published" in response.json()["detail"]


def test_retry_guidance_before_and_after_publication(isolated, monkeypatch):
    monkeypatch.setattr(prices, "utc_now", lambda: datetime(2026, 9, 6, 10, tzinfo=timezone.utc))
    result = prices.empty_day(DAY, "not_published", "Waiting.")
    assert result["check_again_at"] == "2026-09-06T14:00:00+02:00"
    monkeypatch.setattr(prices, "utc_now", lambda: NOW)
    result = prices.empty_day(DAY, "not_published", "Waiting.")
    assert result["check_again_at"] == "2026-09-06T16:15:00+02:00"
    assert "can be delayed" in result["message"]


def test_imported_profiles_can_use_published_prices(isolated,monkeypatch):
    monkeypatch.setattr(prices,"download",lambda day, zone="BE":response_for(day))
    h=Household(date=DAY)
    rows=demonstration(h)
    original=copy.deepcopy(rows)
    request=PlanRequest(household=h,intervals=rows,source_name="Forecast archive",issued_at=NOW,price_mode="published")
    plan=service.build_plan(request)["result"]
    assert plan["source"]["profiles"]=="imported"
    assert [r["load_kw"] for r in plan["schedule"]]==[r.load_kw for r in original]
    assert plan["schedule"][0]["import_eur_kwh"]==pytest.approx(0.1)
    assert rows==original
