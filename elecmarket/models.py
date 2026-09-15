from __future__ import annotations

from datetime import date as Date, datetime, timedelta, timezone
from typing import Literal, Optional
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Battery(Model):
    model: str = Field(default="Custom battery", max_length=100)
    enabled: bool = True
    capacity_kwh: float = Field(default=10, gt=0, le=200)
    power_kw: float = Field(default=5, gt=0, le=100)
    efficiency: float = Field(default=0.95, gt=0, le=1, description="One-way AC efficiency")
    initial_pct: float = Field(default=50, ge=0, le=100)
    reserve_pct: float = Field(default=20, ge=0, le=100)
    maximum_pct: float = Field(default=95, gt=0, le=100)
    target_pct: float = Field(default=50, ge=0, le=100)
    degradation_eur_kwh: float = Field(default=0.03, ge=0, le=2)
    max_charge_cycles: float = Field(default=1.5, gt=0, le=10)
    allow_grid_charge: bool = True

    @model_validator(mode="after")
    def envelope(self):
        if self.enabled and not (self.reserve_pct <= self.initial_pct <= self.maximum_pct and
                                 self.reserve_pct <= self.target_pct <= self.maximum_pct):
            raise ValueError("Battery initial and target charge must be inside the reserve/maximum window")
        return self


class EV(Model):
    model: str = Field(default="My electric car", max_length=100)
    capacity_kwh: Optional[float] = Field(default=None, gt=0, le=250)
    initial_pct: Optional[float] = Field(default=None, ge=0, le=100)
    target_pct: Optional[float] = Field(default=None, ge=0, le=100)
    enabled: bool = True
    required_kwh: float = Field(default=12, ge=0, le=200, description="Energy added to EV battery")
    charger_kw: float = Field(default=7.4, gt=0, le=43)
    minimum_kw: float = Field(default=1.4, ge=0, le=43)
    efficiency: float = Field(default=0.9, gt=0, le=1)
    arrival_hour: int = Field(default=0, ge=0, le=23)
    departure_hour: int = Field(default=7, ge=1, le=24)

    @model_validator(mode="after")
    def window(self):
        if self.enabled and any(v is not None for v in (self.capacity_kwh, self.initial_pct, self.target_pct)):
            if any(v is None for v in (self.capacity_kwh, self.initial_pct, self.target_pct)):
                raise ValueError("Supply EV capacity, current charge and target together")
            if self.target_pct < self.initial_pct:
                raise ValueError("EV target must be at least its current charge")
            self.required_kwh = self.capacity_kwh * (self.target_pct-self.initial_pct)/100
        if self.arrival_hour >= self.departure_hour:
            raise ValueError("Use an EV availability window within the selected day; arrival must precede departure")
        if self.minimum_kw > self.charger_kw:
            raise ValueError("EV minimum charging power exceeds charger maximum")
        return self


class Tariff(Model):
    rate_source: str = Field(default="User-supplied contract", max_length=500)
    rate_valid_until: Optional[Date] = None
    supplier: str = Field(default="Custom supplier", max_length=120)
    plan_name: str = Field(default="Custom contract", max_length=120)
    contract_month: Optional[str] = Field(default=None, pattern=r"^20\d{2}-(0[1-9]|1[0-2])$")
    import_interval_minutes: Literal[15, 60] = 15
    export_interval_minutes: Literal[15, 60] = 15
    kind: Literal["dynamic", "fixed"] = "dynamic"
    fixed_import_eur_kwh: float = Field(default=0.30, ge=-2, le=5)
    dynamic_adder_eur_kwh: float = Field(default=0.15, ge=-1, le=5)
    import_multiplier: float = Field(default=1, ge=0, le=5,
        description="All-in multiplier on wholesale EUR/kWh, including applicable proportional adjustments")
    export_eur_kwh: float = Field(default=0.05, ge=-2, le=5)
    export_kind: Literal["fixed", "dynamic"] = "fixed"
    export_multiplier: float = Field(default=1, ge=0, le=5)
    export_adder_eur_kwh: float = Field(default=0, ge=-2, le=5)
    prior_month_peak_kw: float = Field(default=2.5, ge=0, le=100)
    incremental_peak_eur_kw: float = Field(default=0, ge=0, le=100,
        description="User-supplied marginal monthly peak coefficient; not an official tariff")


class Connection(Model):
    wiring: Literal["single230", "three400", "three230"] = "single230"
    amps: float = Field(default=40, gt=0, le=250)

    def capacity_kw(self):
        # Nominal aggregate active-power ceiling; this is not a per-phase controller.
        factor = {"single230": 230, "three400": 3**0.5*400, "three230": 3**0.5*230}[self.wiring]
        return self.amps*factor/1000


class Household(Model):
    country: Literal["BE"] = "BE"
    region: Literal["flanders", "wallonia", "brussels"] = "flanders"
    date: Date = Field(default_factory=Date.today, ge=Date(2000,1,1), le=Date(2099,12,31))
    goal: Literal["cost", "solar", "peak"] = "cost"
    daily_load_kwh: float = Field(default=12, gt=0, le=300)
    solar_kwp: float = Field(default=5, ge=0, le=100)
    connection: Optional[Connection] = None
    grid_import_kw: float = Field(default=9.2, gt=0, le=100)
    grid_export_kw: float = Field(default=5, ge=0, le=100)
    battery: Battery = Field(default_factory=Battery)
    ev: EV = Field(default_factory=EV)
    tariff: Tariff = Field(default_factory=Tariff)


    @model_validator(mode="after")
    def connection_limit(self):
        if self.connection and self.grid_import_kw > self.connection.capacity_kw() + 1e-6:
            raise ValueError("Planning power exceeds the declared connection capacity")
        return self


class Interval(Model):
    start: datetime
    load_kw: float = Field(ge=0, le=300)
    solar_kw: float = Field(ge=0, le=300)
    import_eur_kwh: float = Field(ge=-2, le=5)
    export_eur_kwh: float = Field(ge=-2, le=5)


class PlanRequest(Model):
    household: Household = Field(default_factory=Household)
    price_mode: Literal["demo", "published"] = "published"
    price_snapshot_id: Optional[str] = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    intervals: Optional[list[Interval]] = None
    source_name: str = Field(default="", max_length=200)
    issued_at: Optional[datetime] = None

    @model_validator(mode="after")
    def validate_data(self):
        if self.intervals is None:
            return self
        if not self.source_name.strip() or self.issued_at is None or self.issued_at.utcoffset() is None:
            raise ValueError("Imported data requires a source_name and timezone-aware issued_at")
        expected = day_starts(self.household.date)
        starts = [i.start for i in self.intervals]
        if len(starts) != len(expected) or any(t.utcoffset() is None for t in starts):
            raise ValueError("Provide a complete local day of timezone-aware quarter-hour intervals (92, 96 or 100)")
        if any(a.astimezone(timezone.utc) != b for a, b in zip(starts, expected)):
            raise ValueError("Intervals must exactly cover the selected Brussels local day in chronological order")
        if self.issued_at > starts[0]:
            raise ValueError("Forecast issued_at must be no later than the planning horizon start")
        if not self.household.solar_kwp and any(i.solar_kw > 0 for i in self.intervals):
            raise ValueError("Solar data is nonzero but the household has no solar installation")
        return self


def day_starts(day: Date, timezone_name="Europe/Brussels") -> list[datetime]:
    zone = ZoneInfo(timezone_name)
    first = datetime.combine(day, datetime.min.time(), zone).astimezone(timezone.utc)
    end = datetime.combine(day + timedelta(days=1), datetime.min.time(), zone).astimezone(timezone.utc)
    return [first + timedelta(minutes=15 * i) for i in range(int((end-first).total_seconds()/900))]
