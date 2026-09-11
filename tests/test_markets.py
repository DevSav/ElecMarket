from datetime import date, datetime, timedelta, timezone
import json

from fastapi.testclient import TestClient
import pytest

from elecmarket.app import app
from elecmarket import prices
from elecmarket.markets import CATALOGUE, ZONES
from elecmarket.models import day_starts

DAY = date(2026, 9, 11)
NOW = datetime(2026, 9, 11, 9, tzinfo=timezone.utc)


def raw(zone, day=DAY):
    stride = ZONES[zone]['resolution_minutes'] // 15
    starts = day_starts(day, ZONES[zone]['timezone'])[::stride]
    return {'unix_seconds': [int(t.timestamp()) for t in starts], 'price': [-20.0 + i for i in range(len(starts))], 'unit': 'EUR/MWh', 'license_info': 'CC BY 4.0 from Bundesnetzagentur | SMARD.de'}


@pytest.mark.parametrize('zone', sorted(ZONES))
@pytest.mark.parametrize('day,count', [(DAY, 96), (date(2026, 3, 29), 92), (date(2026, 10, 25), 100)])
def test_zone_grid_and_native_resolution(zone, day, count):
    result = prices.normalize(day, raw(zone, day), NOW, zone)
    assert result['status'] == 'available'
    assert result['available_intervals'] == len(result['intervals']) == count
    assert result['bidding_zone'] == zone
    assert result['timezone'] == ZONES[zone]['timezone']
    assert result['native_interval_minutes'] == ZONES[zone]['resolution_minutes']
    if zone == 'CH':
        assert result['intervals'][0]['price_eur_mwh'] == result['intervals'][3]['price_eur_mwh']
        assert result['intervals'][4]['price_eur_mwh'] != result['intervals'][3]['price_eur_mwh']
        assert 'hourly' in result['message']


def test_missing_hour_is_not_interpolated():
    data = raw('CH'); data['price'][5] = None
    result = prices.normalize(DAY, data, NOW, 'CH')
    assert result['status'] == 'partial'
    assert result['available_intervals'] == 92
    assert all(p['price_eur_mwh'] is None for p in result['intervals'][20:24])


def test_cache_and_snapshot_are_isolated_by_zone(tmp_path, monkeypatch):
    monkeypatch.setenv('ELECMARKET_DB', str(tmp_path / 'prices.db'))
    monkeypatch.setattr(prices, 'utc_now', lambda: NOW)
    calls = []
    def download(day, zone):
        calls.append(zone)
        return raw(zone, day)
    monkeypatch.setattr(prices, 'download', download)
    be = prices.get_prices(DAY, 'BE')
    assert prices.get_prices(DAY, 'FR')['status'] == 'rate_limited'
    monkeypatch.setattr(prices, 'utc_now', lambda: NOW + timedelta(seconds=32))
    fr = prices.get_prices(DAY, 'FR')
    assert be['snapshot_id'] != fr['snapshot_id']
    assert prices.get_prices(DAY, 'BE')['bidding_zone'] == 'BE'
    assert prices.get_prices(DAY, 'FR')['bidding_zone'] == 'FR'
    assert calls == ['BE', 'FR']


def test_catalogue_and_api_fail_closed(monkeypatch):
    def forbidden(*args, **kwargs): raise AssertionError('Unsupported areas must never fetch')
    monkeypatch.setattr(prices, 'download', forbidden)
    with TestClient(app) as client:
        catalogue = client.get('/api/markets').json()
        assert len(catalogue['countries']) == 15
        belgium = next(c for c in catalogue['countries'] if c['code'] == 'BE')
        assert [z['code'] for z in belgium['zones']] == ['BE']
        denmark = next(c for c in catalogue['countries'] if c['code'] == 'DK')
        assert [z['code'] for z in denmark['zones']] == ['DK1', 'DK2']
        for zone in ['NO1', 'SE1', 'IT-South', 'DE-AT-LU', 'unknown']:
            assert client.get('/api/prices', params={'date': str(DAY), 'zone': zone}).status_code == 422
    with pytest.raises(prices.PriceError, match='license'):
        prices.normalize(DAY, {**raw('FR'), 'license_info': 'Private use only'}, NOW, 'FR')
