"""Shared catalogue of current, commercially reusable wholesale price areas."""
import json
from pathlib import Path

CATALOGUE = json.loads((Path(__file__).parent / "static/markets.json").read_text(encoding="utf-8"))
ZONES = {zone["code"]: zone for country in CATALOGUE["countries"] for zone in country["zones"] if zone["connected"]}


def market_zone(code):
    if code not in ZONES:
        raise ValueError("This bidding zone is not connected. Choose a supported price area.")
    return ZONES[code]
