import io
import json
from datetime import date

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pypdf import PdfWriter
from pypdf.generic import NameObject, DictionaryObject, DecodedStreamObject

from elecmarket.app import app
from elecmarket import contract_ai
from elecmarket.contract_extract import parse_contract_text, extract_pdf_text, ContractExtractionError
from elecmarket.models import Household, Connection, EV, PlanRequest
from elecmarket.service import build_plan
from elecmarket.storage import connection


def contract_pdf(text="Supplier: Example Energy"):
    writer = PdfWriter()
    page = writer.add_blank_page(width=595, height=842)
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
    page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): writer._add_object(font)})})
    stream = DecodedStreamObject()
    stream.set_data(f'BT /F1 14 Tf 50 750 Td ({text}) Tj ET'.encode())
    page[NameObject('/Contents')] = writer._add_object(stream)
    output = io.BytesIO(); writer.write(output)
    return output.getvalue()


def test_real_text_pdf_upload():
    with TestClient(app) as client:
        result = client.post('/api/contracts/extract', files={'file': ('contract.pdf', contract_pdf(), 'application/pdf')})
    assert result.status_code == 200
    assert result.json()['fields']['supplier']['value'] == 'Example Energy'


@pytest.mark.parametrize('text,expected', [
    ('Fournisseur: Exemple\nTarif: Fixe\nConsommation: 28,45 ct/kWh\nInjection: 4,2 ct/kWh', '0.2845'),
    ('Lieferant: Beispiel\nProdukt: Festpreis\nVerbrauch: 0,2845 EUR/kWh\nEinspeisung: 0,04 EUR/kWh', '0.2845'),
    ('Leverancier: Voorbeeld\nProduct: Vast\nAfname: 28.45 ct/kWh\nInjectie: 4 ct/kWh', '0.2845'),
    ('Fornitore: Esempio\nTariffa: Fisso\nConsumo: 0,2845 EUR/kWh', '0.2845'),
])
def test_local_languages_and_separate_rate_rows(text, expected):
    fields = parse_contract_text(text)['fields']
    assert fields['buy_rate']['value'] == expected
    assert fields['buy_kind']['value'] == 'fixed'


def test_monthly_variable_is_not_dynamic():
    draft = parse_contract_text('Product: Variabel\nAfname 25 ct/kWh. Monthly index.')
    assert 'buy_kind' not in draft['fields']
    assert any('does not necessarily' in w for w in draft['warnings'])


def test_assisted_requires_consent_and_configuration(monkeypatch):
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    with TestClient(app) as client:
        assert client.get('/api/contracts/capabilities').json()['assisted'] is False
        response = client.post('/api/contracts/extract', data={'assisted': 'true'}, files={'file': ('c.pdf', contract_pdf(), 'application/pdf')})
        assert response.status_code == 422 and 'Consent' in response.json()['detail']
        response = client.post('/api/contracts/extract', data={'assisted': 'true', 'consent': 'true'}, files={'file': ('c.pdf', contract_pdf(), 'application/pdf')})
        assert response.status_code == 422 and 'OPENAI_API_KEY' in response.json()['detail']


def test_assisted_schema_refusal_and_no_storage(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fixture-key')
    monkeypatch.setenv('CONTRACT_AI_MODEL', 'configured-fixture-model')
    draft = {'fields': [{'key': 'buy_rate', 'value': '0.28', 'evidence': 'Page 1: 28 ct/kWh all-in', 'confidence': 'medium'}], 'warnings': [], 'language': 'French'}
    answer = {'status': 'completed', 'output': [{'type': 'message', 'content': [{'type': 'output_text', 'text': json.dumps(draft)}]}]}
    class Reply:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, limit): return json.dumps(answer).encode()
    def call(request, timeout):
        body = json.loads(request.data)
        assert body['store'] is False
        assert body['text']['format']['strict'] is True
        assert 'fixture-key' not in str(body)
        return Reply()
    monkeypatch.setattr(contract_ai, 'urlopen', call)
    assert contract_ai.extract_assisted(contract_pdf(), 'application/pdf')['fields']['buy_rate']['value'] == '0.28'
    answer['status'] = 'incomplete'
    with pytest.raises(ContractExtractionError): contract_ai.extract_assisted(b'fixture', 'text/plain')


@pytest.mark.parametrize('wiring,amps,expected', [('single230', 40, 9.2), ('three400', 16, 11.085125), ('three230', 25, 9.959292)])
def test_connection_capacity_and_server_limit(wiring, amps, expected):
    c = Connection(wiring=wiring, amps=amps)
    assert c.capacity_kw() == pytest.approx(expected, abs=1e-6)
    with pytest.raises(ValidationError): Household(connection=c, grid_import_kw=c.capacity_kw()+0.1)


def test_ev_percentage_is_computed_server_side():
    ev = EV(capacity_kwh=60, initial_pct=30, target_pct=80, required_kwh=1)
    assert ev.required_kwh == 30
    with pytest.raises(ValidationError): EV(capacity_kwh=60, initial_pct=80, target_pct=30)
    with pytest.raises(ValidationError): EV(capacity_kwh=60)


def test_report_exports_saved_plan_with_escaped_contract(monkeypatch, tmp_path):
    monkeypatch.setenv('ELECMARKET_DB', str(tmp_path/'plans.sqlite3'))
    # Offline solver fixture; it is not exposed as a live published plan by the API.
    payload = build_plan(PlanRequest(price_mode='demo', household=Household(date=date(2026,9,15))))
    plan = payload['result']; plan['household']['tariff']['supplier'] = '<script>alert(1)</script>'
    with TestClient(app) as client:
        with connection() as db: db.execute('INSERT INTO plans VALUES (?, ?)', (plan['id'], json.dumps(payload)))
        html = client.get(f"/api/plans/{plan['id']}/report")
        assert html.status_code == 200
        assert '<script>alert' not in html.text and '&lt;script&gt;' in html.text
        assert 'illustrative' in html.text.lower() or 'Demo data' in html.text
        download = client.get(f"/api/plans/{plan['id']}/json")
        assert 'attachment' in download.headers['content-disposition']
        assert len(download.json()['schedule']) == 96
