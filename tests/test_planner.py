from datetime import date, datetime, timedelta, timezone
import numpy as np
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from elecmarket.app import app
from elecmarket.data import demonstration
from elecmarket.models import Household, PlanRequest, day_starts
from elecmarket.optimizer import optimize, PlanningError
from elecmarket.service import build_plan
from elecmarket.forecasting import LoadForecaster, walk_forward


def check_physics(h, result):
    prev = h.battery.capacity_kwh*h.battery.initial_pct/100 if h.battery.enabled else 0
    energy = 0
    for s in result["schedule"]:
        assert s["grid_import_kw"] <= h.grid_import_kw+1e-5
        assert s["grid_export_kw"] <= h.grid_export_kw+1e-5
        assert min(s["grid_import_kw"],s["grid_export_kw"]) < 1e-5
        assert min(s["battery_charge_kw"],s["battery_discharge_kw"]) < 1e-5
        assert s["grid_import_kw"]+s["solar_kw"]-s["curtailed_kw"]+s["battery_discharge_kw"] == pytest.approx(s["load_kw"]+s["ev_kw"]+s["battery_charge_kw"]+s["grid_export_kw"],abs=1e-5)
        if h.battery.enabled:
            assert prev+0.25*(s["battery_charge_kw"]*h.battery.efficiency-s["battery_discharge_kw"]/h.battery.efficiency) == pytest.approx(s["battery_kwh"],abs=1e-5)
            assert h.battery.capacity_kwh*h.battery.reserve_pct/100-1e-5 <= s["battery_kwh"] <= h.battery.capacity_kwh*h.battery.maximum_pct/100+1e-5
            assert max(s["battery_charge_kw"],s["battery_discharge_kw"]) <= h.battery.power_kw+1e-5
        else:
            assert max(s["battery_charge_kw"],s["battery_discharge_kw"],abs(s["battery_kwh"])) < 1e-5
        prev = s["battery_kwh"]
        if s["ev_kw"] > 1e-5:
            hour = int(s["local_time"][:2])
            assert h.ev.enabled and h.ev.arrival_hour <= hour < h.ev.departure_hour
            assert h.ev.minimum_kw-1e-5 <= s["ev_kw"] <= h.ev.charger_kw+1e-5
        energy += s["ev_kw"]*0.25*h.ev.efficiency
    assert energy == pytest.approx(h.ev.required_kwh if h.ev.enabled else 0, abs=1e-5)
    assert prev == pytest.approx(h.battery.capacity_kwh*h.battery.target_pct/100 if h.battery.enabled else 0,abs=1e-5)


@pytest.mark.parametrize("goal",["cost","solar","peak"])
def test_goals_and_feasible_reference(goal):
    h = Household(goal=goal)
    rows = demonstration(h)
    result = optimize(h,rows)
    reference = optimize(h,rows,reference=True)
    check_physics(h,result)
    check_physics(h,reference)
    key = {"cost":"total_cost_eur","solar":"grid_import_kwh","peak":"peak_import_kw"}[goal]
    assert result["metrics"][key] <= reference["metrics"][key]+1e-3


@pytest.mark.parametrize("day,count",[(date(2026,3,29),92),(date(2026,10,25),100),(date(2026,9,7),96)])
def test_dst(day,count):
    h=Household(date=day)
    rows=demonstration(h)
    assert len(rows)==count
    assert len(set(r.start for r in rows))==count
    check_physics(h,optimize(h,rows))


def test_negative_prices_and_no_export():
    h=Household(grid_export_kw=0)
    rows=demonstration(h)
    for row in rows: row.import_eur_kwh=-0.1
    check_physics(h,optimize(h,rows))


def test_no_assets_fixed_tariff_matches_arithmetic():
    h=Household(solar_kwp=0,battery={"enabled":False},ev={"enabled":False},tariff={"kind":"fixed"})
    result=optimize(h,demonstration(h))
    check_physics(h,result)
    assert result["metrics"]["total_cost_eur"] == pytest.approx(12*0.30,abs=1e-5)


def test_pv_only_and_reserve_target():
    h=Household(battery={"allow_grid_charge":False,"target_pct":80})
    result=optimize(h,demonstration(h))
    check_physics(h,result)
    for s in result["schedule"]:
        if s["battery_charge_kw"]>1e-5:
            assert s["battery_charge_kw"] <= max(0,s["solar_kw"]-s["load_kw"]-s["ev_kw"])+1e-5


def test_infeasible_ev_is_not_silently_relaxed():
    h=Household(ev={"required_kwh":100,"departure_hour":1})
    with pytest.raises(PlanningError):optimize(h,demonstration(h))


def test_peak_goal_still_reduces_draw_below_previous_month_peak():
    h=Household(goal="peak",tariff={"prior_month_peak_kw":20})
    result=optimize(h,demonstration(h))
    assert result["metrics"]["peak_import_kw"] < 4
    assert result["metrics"]["incremental_peak_cost_eur"] == 0
    check_physics(h,result)


@pytest.mark.parametrize("payload",[{"battery":{"initial_pct":10,"reserve_pct":20}}, {"daily_load_kwh":float("nan")}, {"ev":{"arrival_hour":18,"departure_hour":7}}, {"country":"DE"}])
def test_bad_inputs_rejected(payload):
    with pytest.raises(ValidationError):Household(**payload)


def test_import_provenance_and_alignment():
    h=Household()
    rows=demonstration(h)
    good=dict(household=h,intervals=rows,source_name="test",issued_at=rows[0].start-timedelta(hours=1))
    assert PlanRequest(**good).source_name=="test"
    for change in ({"source_name":""},{"intervals":rows[:-1]},{"issued_at":rows[0].start+timedelta(hours=1)}):
        with pytest.raises(ValidationError):PlanRequest(**{**good,**change})


def test_api_persistence_export_and_errors(tmp_path,monkeypatch):
    monkeypatch.setenv("ELECMARKET_DB",str(tmp_path/"plans.db"))
    from elecmarket import service, prices
    from elecmarket.models import day_starts
    def published(day):
        starts = day_starts(day)
        return prices.normalize(day, {"unix_seconds": [int(t.timestamp()) for t in starts], "price": [100] * len(starts), "unit": "EUR/MWh", "license_info": "CC BY 4.0"}, datetime.now(timezone.utc))
    monkeypatch.setattr(service, "get_prices", published)
    with TestClient(app) as client:
        assert client.get("/").status_code==200
        assert client.get("/api/health").json()["status"]=="ok"
        response=client.post("/api/plans",json={})
        assert response.status_code==201,response.text
        plan=response.json()
        assert plan["source"]["kind"]=="published"
        assert client.get(f"/api/plans/{plan['id']}").json()==plan
        assert "grid_import_kw" in client.get(f"/api/plans/{plan['id']}/csv").text
        inputs=client.get(f"/api/plans/{plan['id']}/inputs").json()
        assert len(inputs["intervals"])==len(plan["schedule"])
        assert client.post("/api/plans",json={"household":{"ev":{"required_kwh":100,"departure_hour":1}}}).status_code==422
        assert client.post("/api/plans",content="{").status_code==422
        assert client.post("/api/plans",content="x"*200001).status_code==413
        assert client.post("/api/plans",json={},headers={"Origin":"https://example.org"}).status_code==403
        assert client.get("/api/plans/00000000-0000-0000-0000-000000000000").status_code==404


def test_forecasters_are_causal_and_evaluated_out_of_sample():
    stamps=[datetime(2026,1,1,tzinfo=timezone.utc)+timedelta(minutes=15*i) for i in range(23*96)]
    y=1+0.5*np.sin(np.arange(len(stamps))*2*np.pi/96)
    model=LoadForecaster("ridge").fit(stamps[:21*96],y[:21*96])
    predictions=model.predict(stamps[21*96:22*96])
    assert np.isfinite(predictions).all() and (predictions>=0).all()
    with pytest.raises(ValueError):model.predict(stamps[:96])
    with pytest.raises(ValueError):model.predict(stamps[-96:])
    scores=walk_forward(stamps,y)
    assert scores["seasonal"]["mae_kw"]<1e-10
    assert scores["ridge"]["evaluated_intervals"]==192
