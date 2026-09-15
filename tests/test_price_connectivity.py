from datetime import date, datetime, timezone
from urllib.error import URLError, HTTPError
import ssl

import pytest
from elecmarket import prices


def test_transient_timeout_retries_once(monkeypatch):
    monkeypatch.setenv('ENTSOE_SECURITY_TOKEN', 'fixture-token')
    monkeypatch.setattr(prices.time, 'sleep', lambda _: None)
    calls = []
    class Response:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, limit): return b'fixture'
    def fetch(request, timeout):
        calls.append(timeout)
        if len(calls) == 1: raise URLError(TimeoutError())
        return Response()
    monkeypatch.setattr(prices, 'urlopen', fetch)
    monkeypatch.setattr(prices, 'parse_entsoe_price_xml', lambda *args: {'ok': True})
    assert prices.download(date(2026,9,16)) == {'ok': True}
    assert calls == [12, 12]


@pytest.mark.parametrize('error', [HTTPError('private-url',401,'unauthorized',{},None), HTTPError('private-url',429,'limited',{},None), URLError(ssl.SSLCertVerificationError())], ids=["authentication", "rate-limit", "certificate"])
def test_auth_limits_and_certificate_errors_are_not_retried(monkeypatch, error):
    monkeypatch.setenv('ENTSOE_SECURITY_TOKEN', 'fixture-token')
    calls = []
    def fetch(*args, **kwargs):
        calls.append(1)
        raise error
    monkeypatch.setattr(prices, 'urlopen', fetch)
    with pytest.raises(type(error)): prices.download(date(2026,9,16))
    assert len(calls) == 1


def test_connection_error_retry_message_is_not_publication_advice(monkeypatch):
    now = datetime(2026,9,15,14,0,tzinfo=timezone.utc)
    monkeypatch.setattr(prices,'utc_now',lambda:now)
    result = prices.empty_day(date(2026,9,16), 'unavailable', 'Connection failed.', retry=60)
    assert result['check_again_at'] == '2026-09-15T16:01:00+02:00'
    assert 'publication' not in result['message'].lower()
