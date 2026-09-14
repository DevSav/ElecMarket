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
    starts = day_starts(day, ZONES[zone]['delivery_timezone'])[::stride]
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


def test_entsoe_xml_is_normalized_to_market_grid(monkeypatch):
    monkeypatch.delenv('ENTSOE_SECURITY_TOKEN', raising=False)
    with pytest.raises(prices.PriceError, match='ENTSOE_SECURITY_TOKEN'):
        prices.download(DAY, 'BG')
    xml = b'''<Publication_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-3:publicationdocument:7:3">
      <type>A44</type><TimeSeries><auction.type>A01</auction.type><contract_MarketAgreement.type>A01</contract_MarketAgreement.type><in_Domain.mRID>10YCA-BULGARIA-R</in_Domain.mRID><out_Domain.mRID>10YCA-BULGARIA-R</out_Domain.mRID><currency_Unit.name>EUR</currency_Unit.name><price_Measure_Unit.name>MWH</price_Measure_Unit.name><curveType>A03</curveType><Period>
        <timeInterval><start>2026-09-10T22:00Z</start><end>2026-09-10T23:00Z</end></timeInterval>
        <resolution>PT15M</resolution>
        <Point><position>1</position><price.amount>10.5</price.amount></Point>
        <Point><position>2</position><price.amount>11.5</price.amount></Point>
        <Point><position>3</position><price.amount>12.5</price.amount></Point>
        <Point><position>4</position><price.amount>13.5</price.amount></Point>
      </Period></TimeSeries>
    </Publication_MarketDocument>'''
    parsed = prices.parse_entsoe_price_xml(xml, DAY, 'BG')
    assert parsed['unit'] == 'EUR/MWh'
    assert parsed['price'] == [10.5, 11.5, 12.5, 13.5]
    partial = prices.normalize(DAY, parsed, NOW, 'BG')
    assert partial['status'] == 'partial'
    assert partial['intervals'][0]['price_eur_mwh'] == 10.5


def test_entsoe_sparse_positions_carry_forward_repeated_price():
    xml = b'''<Publication_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-3:publicationdocument:7:3">
      <type>A44</type><TimeSeries><auction.type>A01</auction.type><contract_MarketAgreement.type>A01</contract_MarketAgreement.type><in_Domain.mRID>10YPT-REN------W</in_Domain.mRID><out_Domain.mRID>10YPT-REN------W</out_Domain.mRID><currency_Unit.name>EUR</currency_Unit.name><price_Measure_Unit.name>MWH</price_Measure_Unit.name><curveType>A03</curveType><Period>
        <timeInterval><start>2026-09-13T22:00Z</start><end>2026-09-14T22:00Z</end></timeInterval>
        <resolution>PT15M</resolution>
        <Point><position>1</position><price.amount>218.18</price.amount></Point>
        <Point><position>2</position><price.amount>216.18</price.amount></Point>
        <Point><position>3</position><price.amount>215.5</price.amount></Point>
        <Point><position>5</position><price.amount>212.5</price.amount></Point>
      </Period></TimeSeries>
    </Publication_MarketDocument>'''
    parsed = prices.parse_entsoe_price_xml(xml, date(2026, 9, 14), 'PT')
    assert parsed['price'][:5] == [218.18, 216.18, 215.5, 215.5, 212.5]
    assert parsed['unix_seconds'][0] == int(day_starts(date(2026, 9, 14), 'Europe/Brussels')[0].timestamp())


def test_all_supported_zones_use_entsoe():
    assert all(prices.provider_for(zone) == prices.ENTSOE for zone in ZONES)
    assert all('eic' in zone for country in CATALOGUE['countries'] for zone in country['zones'] if zone['connected'])


def test_cache_and_snapshot_are_isolated_by_zone(tmp_path, monkeypatch):
    monkeypatch.setenv('ELECMARKET_DB', str(tmp_path / 'prices.db'))
    monkeypatch.setattr(prices, 'utc_now', lambda: NOW)
    calls = []
    def download(day, zone):
        calls.append(zone)
        return raw(zone, day)
    monkeypatch.setattr(prices, 'download', download)
    be = prices.get_prices(DAY, 'BE')
    fr = prices.get_prices(DAY, 'FR')
    assert be['snapshot_id'] != fr['snapshot_id']
    assert prices.get_prices(DAY, 'BE')['bidding_zone'] == 'BE'
    assert prices.get_prices(DAY, 'FR')['bidding_zone'] == 'FR'
    assert calls == ['BE', 'FR']


def test_catalogue_and_api_fail_closed(monkeypatch, tmp_path):
    monkeypatch.setenv("ELECMARKET_DB", str(tmp_path / "api.db"))
    def forbidden(*args, **kwargs): raise AssertionError('Unsupported areas must never fetch')
    with TestClient(app) as client:
        catalogue = client.get('/api/markets').json()
        assert len(catalogue['countries']) == 29
        belgium = next(c for c in catalogue['countries'] if c['code'] == 'BE')
        assert [z['code'] for z in belgium['zones']] == ['BE']
        denmark = next(c for c in catalogue['countries'] if c['code'] == 'DK')
        assert [z['code'] for z in denmark['zones']] == ['DK1', 'DK2']
        for zone in ['DE-AT-LU', 'unknown']:
            assert client.get('/api/prices', params={'date': str(DAY), 'zone': zone}).status_code == 422
        monkeypatch.delenv('ENTSOE_SECURITY_TOKEN', raising=False)
        response = client.get('/api/prices', params={'date': str(DAY), 'zone': 'BG'})
        assert response.status_code == 200
        assert response.json()['status'] == 'unavailable'
        assert 'ENTSOE_SECURITY_TOKEN' in response.json()['message']
    with pytest.raises(prices.PriceError, match='license'):
        prices.normalize(DAY, {**raw('FR'), 'license_info': 'Private use only'}, NOW, 'FR')
