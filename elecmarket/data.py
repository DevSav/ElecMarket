"""Explicit demonstration data. Never masquerades as a live Belgian forecast."""
import math
from zoneinfo import ZoneInfo

from .models import Household, Interval, day_starts


def demonstration(h: Household) -> list[Interval]:
    starts = day_starts(h.date)
    hours = [t.astimezone(ZoneInfo("Europe/Brussels")).hour +
             t.astimezone(ZoneInfo("Europe/Brussels")).minute / 60 for t in starts]
    loads = [0.35 + 0.65 * math.exp(-((x-7.5)/1.5)**2) +
             1.25 * math.exp(-((x-19)/2)**2) for x in hours]
    scale = h.daily_load_kwh / (sum(loads)*0.25)
    output = []
    for t, hour, load in zip(starts, hours, loads):
        wholesale = 0.07 + 0.09*math.exp(-((hour-19)/2)**2) - 0.11*math.exp(-((hour-13)/2.5)**2)
        price = h.tariff.fixed_import_eur_kwh if h.tariff.kind == "fixed" else wholesale + h.tariff.dynamic_adder_eur_kwh
        solar = h.solar_kwp * 0.72 * max(0, math.sin(math.pi*(hour-7)/12)) if 7 <= hour <= 19 else 0
        output.append(Interval(start=t, load_kw=load*scale, solar_kw=solar,
                               import_eur_kwh=price, export_eur_kwh=h.tariff.export_eur_kwh))
    return output
