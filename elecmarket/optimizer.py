"""AC-coupled, quarter-hour household MILP. Units: kW, kWh, EUR."""
from __future__ import annotations

from zoneinfo import ZoneInfo
import cvxpy as cp
import numpy as np

from .models import Household, Interval

DT = 0.25


class PlanningError(ValueError):
    pass


def optimize(h: Household, rows: list[Interval], reference=False) -> dict:
    n = len(rows)
    b, ev, tariff = h.battery, h.ev, h.tariff
    load = np.array([x.load_kw for x in rows])
    pv = np.array([x.solar_kw for x in rows])
    buy = np.array([x.import_eur_kwh for x in rows])
    sell = np.array([x.export_eur_kwh for x in rows])
    imp, exp, charge, discharge, car, curtailed = [cp.Variable(n, nonneg=True) for _ in range(6)]
    energy = cp.Variable(n+1)
    battery_mode, grid_mode, car_on = [cp.Variable(n, boolean=True) for _ in range(3)]
    peak = cp.Variable(nonneg=True)
    billed_peak = cp.Variable(nonneg=True)
    available = np.array([ev.arrival_hour <= r.start.astimezone(ZoneInfo("Europe/Brussels")).hour < ev.departure_hour for r in rows], float)
    initial = b.capacity_kwh*b.initial_pct/100 if b.enabled else 0
    constraints = [imp + pv - curtailed + discharge == load + car + charge + exp,
                   imp <= h.grid_import_kw*grid_mode, exp <= h.grid_export_kw*(1-grid_mode),
                   curtailed <= pv, energy[0] == initial, peak >= imp,
                   billed_peak >= peak, billed_peak >= tariff.prior_month_peak_kw,
                   car <= ev.charger_kw*car_on, car >= ev.minimum_kw*car_on,
                   car_on <= available * int(ev.enabled),
                   cp.sum(car)*DT*ev.efficiency == (ev.required_kwh if ev.enabled else 0)]
    if b.enabled:
        constraints += [charge <= b.power_kw*battery_mode, discharge <= b.power_kw*(1-battery_mode),
                        energy >= b.capacity_kwh*b.reserve_pct/100,
                        energy <= b.capacity_kwh*b.maximum_pct/100,
                        energy[1:] == energy[:-1] + DT*(b.efficiency*charge-discharge/b.efficiency),
                        energy[-1] == b.capacity_kwh*b.target_pct/100,
                        cp.sum(charge)*DT <= b.max_charge_cycles*b.capacity_kwh]
        if not b.allow_grid_charge:
            # Conservative PV-only policy: battery charges only from surplus after household/EV demand.
            constraints += [charge <= cp.multiply(np.maximum(pv-load, 0), battery_mode),
                            charge + car <= np.maximum(pv-load, 0) + ev.charger_kw*(1-battery_mode)]
    else:
        constraints += [charge == 0, discharge == 0, energy == 0]
    throughput = DT*cp.sum(charge+discharge)
    energy_cost = DT*(buy@imp-sell@exp)
    degradation = b.degradation_eur_kwh*throughput
    peak_cost = tariff.incremental_peak_eur_kw*(billed_peak-tariff.prior_month_peak_kw)
    bill = energy_cost+degradation+peak_cost
    # A price-unaware but equally feasible reference; no invented historical savings.
    if reference:
        objective = DT*cp.sum(imp) + 0.01*throughput + 0.0001*(np.arange(n)@car)
    else:
        objective = bill

    def solve(expr):
        problem = cp.Problem(cp.Minimize(expr), constraints)
        try:
            problem.solve(solver=cp.HIGHS, highs_options={"time_limit": 12.0, "mip_rel_gap": 0.0001})
        except cp.error.SolverError as exc:
            raise PlanningError("The planning solver is unavailable. No schedule was created.") from exc
        if problem.status != "optimal":
            raise PlanningError("No proven feasible optimal plan within the solver limit. Check EV energy/deadline, grid limit, and battery reserve/target.")
        return float(problem.value)

    if not reference and h.goal in ("solar", "peak"):
        # Lexicographic goals: first achieve the selected physical goal, then minimize cost.
        primary = DT*cp.sum(imp) if h.goal == "solar" else peak
        optimum = solve(primary)
        constraints.append(primary <= optimum+1e-5)
    solve(objective + 1e-7*(cp.sum(imp+exp)+peak+cp.sum(curtailed)))
    arrays = [np.maximum(0, np.asarray(v.value)).round(7) for v in (imp, exp, charge, discharge, car, curtailed)]
    gi, ge, bc, bd, ec, cut = arrays
    soc = np.asarray(energy.value)
    # Independent post-solve feasibility gate before returning a schedule.
    balance = gi+pv-cut+bd-load-ec-bc-ge
    if np.max(np.abs(balance)) > 1e-4 or abs(ec.sum()*DT*ev.efficiency-(ev.required_kwh if ev.enabled else 0)) > 1e-4:
        raise PlanningError("The solver result failed physical validation")
    tol = 1e-4
    invalid = (gi.max() > h.grid_import_kw+tol or ge.max() > h.grid_export_kw+tol or
               np.minimum(gi,ge).max() > tol or np.minimum(bc,bd).max() > tol or
               (ec > ev.charger_kw+tol).any() or (ec[available == 0] > tol).any() or
               ((ec > tol) & (ec < ev.minimum_kw-tol)).any() or (cut > pv+tol).any())
    if b.enabled:
        invalid = invalid or (max(bc.max(),bd.max()) > b.power_kw+tol or
            soc.min() < b.capacity_kwh*b.reserve_pct/100-tol or
            soc.max() > b.capacity_kwh*b.maximum_pct/100+tol or
            abs(soc[0]-initial) > tol or abs(soc[-1]-b.capacity_kwh*b.target_pct/100) > tol or
            np.max(np.abs(np.diff(soc)-DT*(b.efficiency*bc-bd/b.efficiency))) > tol or
            bc.sum()*DT > b.max_charge_cycles*b.capacity_kwh+tol)
        if not b.allow_grid_charge:
            invalid = invalid or ((bc > tol) & (bc > np.maximum(0,pv-load-ec)+tol)).any()
    else:
        invalid = invalid or max(bc.max(),bd.max(),np.abs(soc).max()) > tol
    if invalid:
        raise PlanningError("The schedule failed independent operating-limit validation")
    actual_peak = max(float(gi.max()), tariff.prior_month_peak_kw)
    energy_eur = float(DT*(buy@gi-sell@ge))
    wear_eur = float(b.degradation_eur_kwh*DT*np.sum(bc+bd))
    peak_eur = tariff.incremental_peak_eur_kw*(actual_peak-tariff.prior_month_peak_kw)
    schedule = []
    for i, row in enumerate(rows):
        schedule.append({**row.model_dump(mode="json"), "local_time": row.start.astimezone(ZoneInfo("Europe/Brussels")).strftime("%H:%M %z"),
            "grid_import_kw": float(gi[i]), "grid_export_kw": float(ge[i]), "battery_charge_kw": float(bc[i]),
            "battery_discharge_kw": float(bd[i]), "ev_kw": float(ec[i]), "curtailed_kw": float(cut[i]),
            "battery_kwh": float(soc[i+1]), "energy_cost_eur": float(DT*(buy[i]*gi[i]-sell[i]*ge[i]))})
    return {"schedule": schedule, "metrics": {"energy_cost_eur": energy_eur, "degradation_eur": wear_eur,
        "incremental_peak_cost_eur": peak_eur, "total_cost_eur": energy_eur+wear_eur+peak_eur,
        "grid_import_kwh": float(gi.sum()*DT), "grid_export_kwh": float(ge.sum()*DT),
        "peak_import_kw": float(gi.max()), "ev_delivered_kwh": float(ec.sum()*DT*ev.efficiency),
        "solar_generated_kwh": float(pv.sum()*DT), "curtailed_kwh": float(cut.sum()*DT),
        "battery_end_kwh": float(soc[-1])}, "solver": "HiGHS", "status": "optimal"}
