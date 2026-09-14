"""Small explicit XML fixtures: position and UTC semantics, not generated price forecasts."""
from datetime import date, datetime, timezone
from urllib.parse import parse_qs, urlparse
import pytest

from elecmarket import prices
from elecmarket.markets import ZONES

DAY = date(2026, 9, 14)
NOW = datetime(2026, 9, 14, 12, tzinfo=timezone.utc)


def period(start, end, points, resolution="PT15M"):
    return f'<Period><timeInterval><start>{start}</start><end>{end}</end></timeInterval><resolution>{resolution}</resolution>' + ''.join(f'<Point><position>{p}</position><price.amount>{v}</price.amount></Point>' for p,v in points) + '</Period>'


def series(zone, periods, curve="A03", sequence=None, currency="EUR", auction="A01"):
    eic = ZONES[zone]['eic']
    return f'<TimeSeries><auction.type>{auction}</auction.type><contract_MarketAgreement.type>A01</contract_MarketAgreement.type><in_Domain.mRID>{eic}</in_Domain.mRID><out_Domain.mRID>{eic}</out_Domain.mRID><currency_Unit.name>{currency}</currency_Unit.name><price_Measure_Unit.name>MWH</price_Measure_Unit.name><curveType>{curve}</curveType>' + (f'<classificationSequence_AttributeInstanceComponent.position>{sequence}</classificationSequence_AttributeInstanceComponent.position>' if sequence else '') + ''.join(periods) + '</TimeSeries>'


def document(*series):
    return ('<Publication_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-3:publicationdocument:7:3"><type>A44</type>' + ''.join(series) + '</Publication_MarketDocument>').encode()


def resolve(xml, zone='BE', day=DAY):
    return prices.normalize(day, prices.parse_entsoe_price_xml(xml, day, zone), NOW, zone)


@pytest.mark.parametrize('zone', ['BG', 'GR', 'FI', 'PT', 'IE', 'NO5', 'IT-Calabria'])
def test_real_utc_times_survive_multiple_days_and_duplicate_series(zone):
    previous = period('2026-09-12T22:00Z','2026-09-13T22:00Z', [(1,999)])
    wanted = period('2026-09-13T22:00Z','2026-09-14T22:00Z', [(1,-5),(5,20),(96,50)])
    following = period('2026-09-14T22:00Z','2026-09-15T22:00Z', [(1,888)])
    # Deliberately unordered, overlapping responses must not move prices or select day 1.
    result = resolve(document(series(zone,[following,wanted,previous]),series(zone,[wanted])),zone)
    assert result['status'] == 'available'
    assert result['delivery_start'] == '2026-09-13T22:00:00+00:00'
    assert result['delivery_end'] == '2026-09-14T22:00:00+00:00'
    assert result['timezone'] == ZONES[zone]['timezone']
    assert result['intervals'][0]['price_eur_mwh'] == -5
    assert result['intervals'][4]['price_eur_mwh'] == 20
    assert result['intervals'][-1]['price_eur_mwh'] == 50


def test_missing_initial_or_disjoint_periods_remain_at_their_real_time():
    p1 = period('2026-09-13T22:00Z','2026-09-13T23:00Z', [(3,10)])
    p2 = period('2026-09-14T01:00Z','2026-09-14T02:00Z', [(1,40)])
    r = resolve(document(series('BE',[p2,p1])))
    assert r['status'] == 'partial'
    assert r['available_intervals'] == 6
    assert [p['price_eur_mwh'] for p in r['intervals'][:5]] == [None,None,10,10,None]
    assert r['intervals'][12]['price_eur_mwh'] == 40


def test_only_a03_carries_forward_sparse_change_points():
    p = period('2026-09-13T22:00Z','2026-09-13T23:00Z', [(1,10),(3,20)])
    a01 = resolve(document(series('BE',[p],curve='A01')))
    a03 = resolve(document(series('BE',[p],curve='A03')))
    assert [r['price_eur_mwh'] for r in a01['intervals'][:4]] == [10,None,20,None]
    assert [r['price_eur_mwh'] for r in a03['intervals'][:4]] == [10,10,20,20]


@pytest.mark.parametrize('resolution,minutes,position', [('PT60M',60,2), ('PT30M',30,3)])
def test_resolution_comes_from_xml_not_catalogue(resolution,minutes,position):
    p = period('2026-09-13T22:00Z','2026-09-14T22:00Z', [(1,10),(position,30)],resolution)
    r = resolve(document(series('IE',[p])), 'IE')
    assert r['status'] == 'available'
    assert r['native_interval_minutes'] == minutes
    assert [v['price_eur_mwh'] for v in r['intervals'][:8]] == [10]*4 + [30]*4


@pytest.mark.parametrize('day,start,end,count', [
    (date(2026,3,29),'2026-03-28T23:00Z','2026-03-29T22:00Z',92),
    (date(2026,10,25),'2026-10-24T22:00Z','2026-10-25T23:00Z',100)])
def test_dst_day_lengths_from_utc_periods(day,start,end,count):
    r = resolve(document(series('CH',[period(start,end,[(1,-20)],'PT60M')])), 'CH', day)
    assert r['status'] == 'available' and len(r['intervals']) == count
    assert r['native_expected_intervals'] == count//4


def test_primary_auction_selection_ignores_response_order_and_secondary_rounding():
    p = period('2026-09-13T22:00Z','2026-09-14T22:00Z',[(1,25)])
    secondary = period('2026-09-13T22:00Z','2026-09-14T22:00Z',[(1,33)])
    r = resolve(document(series('AT',[secondary],sequence=2),series('AT',[p],sequence=1)), 'AT')
    assert r['intervals'][0]['price_eur_mwh'] == 25
    r = resolve(document(series('DK2',[secondary],sequence=2),series('DK2',[p])), 'DK2')
    assert r['intervals'][0]['price_eur_mwh'] == 25


def test_conflicting_primary_series_are_not_silently_chosen():
    p = period('2026-09-13T22:00Z','2026-09-14T22:00Z',[(1,25)])
    q = period('2026-09-13T22:00Z','2026-09-14T22:00Z',[(1,26)])
    with pytest.raises(prices.PriceError,match='conflicting'):
        resolve(document(series('BE',[p]),series('BE',[q])))


@pytest.mark.parametrize('points', [[(0,10)],[(97,10)],[(1,10),(1,20)],[(1,'NaN')]])
def test_invalid_positions_and_values(points):
    with pytest.raises(prices.PriceError):
        resolve(document(series('BE',[period('2026-09-13T22:00Z','2026-09-14T22:00Z',points)])))


def test_currency_and_domain_are_validated():
    p = period('2026-09-13T22:00Z','2026-09-14T22:00Z',[(1,20)])
    with pytest.raises(prices.PriceError,match='currency'):
        resolve(document(series('BE',[p],currency='GBP')))
    with pytest.raises(prices.PriceError,match='bidding zone'):
        resolve(document(series('FR',[p])))


def test_acknowledgement_errors_are_not_empty_success_or_secret_echo():
    template = '<Acknowledgement_MarketDocument><Reason><code>999</code><text>{}</text></Reason></Acknowledgement_MarketDocument>'
    r = resolve(template.format('No matching data found').encode())
    assert r['status'] == 'not_published'
    with pytest.raises(prices.PriceError) as error:
        resolve(template.format('Invalid token secret-fixture-token').encode())
    assert 'secret-fixture-token' not in str(error.value)


def test_request_uses_market_day_and_primary_auction_without_token(monkeypatch):
    monkeypatch.setenv('ENTSOE_SECURITY_TOKEN','secret-fixture-token')
    for z in ['PT','BG','IE','BE']:
        url = prices.source_url(DAY,z)
        query = parse_qs(urlparse(url).query)
        assert query['periodStart'] == ['202609132200']
        assert query['periodEnd'] == ['202609142200']
        assert query['in_Domain'] == [ZONES[z]['eic']]
        assert 'secret-fixture-token' not in url
    assert parse_qs(urlparse(prices.source_url(DAY,'AT')).query)['classificationSequence_AttributeInstanceComponent.position'] == ['1']
