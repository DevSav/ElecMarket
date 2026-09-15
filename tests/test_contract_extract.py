from fastapi.testclient import TestClient

from elecmarket.app import app
from elecmarket.contract_extract import parse_contract_text


SAMPLE = """
Supplier: Luminus
Product: Dynamic Online
Contract start: 2026-09
Dynamic day-ahead tariff, hourly settlement.
Import energy adder 12.34 ct/kWh.
Spot market x 1.07.
Export injection 4.5 ct/kWh.
"""


def test_parse_contract_text_extracts_reviewable_fields():
    draft = parse_contract_text(SAMPLE)
    fields = draft["fields"]

    assert fields["supplier"]["value"] == "Luminus"
    assert fields["plan_name"]["value"] == "Dynamic Online"
    assert fields["contract_month"]["value"] == "2026-09"
    assert fields["buy_kind"]["value"] == "dynamic"
    assert fields["buy_interval"]["value"] == "60"
    assert fields["buy_rate"]["value"] == "0.1234"
    assert fields["buy_multiplier"]["value"] == "1.07"
    assert fields["sell_rate"]["value"] == "0.045"
    assert "evidence" in fields["buy_rate"]


def test_contract_extract_endpoint_accepts_text_fixture():
    with TestClient(app) as client:
        response = client.post(
            "/api/contracts/extract",
            files={"file": ("contract.txt", SAMPLE, "text/plain")},
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["filename"] == "contract.txt"
    assert payload["fields"]["supplier"]["value"] == "Luminus"
    assert payload["fields"]["buy_rate"]["value"] == "0.1234"


def test_contract_extract_endpoint_rejects_images_until_ocr_exists():
    with TestClient(app) as client:
        response = client.post(
            "/api/contracts/extract",
            files={"file": ("scan.png", b"not really an image", "image/png")},
        )

    assert response.status_code == 415
    assert "OCR" in response.json()["detail"]
