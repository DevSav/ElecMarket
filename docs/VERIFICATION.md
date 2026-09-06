# Verification record

Local checks on 2026-09-06:

- `python -m pytest -q`: 18 tests passed after final operating-limit and peak-goal checks.
- Physical coverage: balance, energy conservation, power/SoC bounds, mutual exclusion, EV delivery/window, PV-only charging, no-asset arithmetic, negative prices, export caps and infeasible deadlines.
- All goals compared with an equally feasible reference.
- Brussels 92/96/100 interval days solved.
- API: persistence, resolved inputs, CSV, malformed JSON, bad/oversized payloads, missing plans and cross-origin rejection.
- Forecasting: chronological predictions, seasonal and Ridge challengers, walk-forward evaluation.
- Real browser: loaded UI, submitted setup, received saved URL, displayed EUR 2.63 sample cost. This is demo-only, not a real household claim.
- Desktop and 390px mobile screenshots inspected; successful flow reported no browser application errors. One tool evaluation had a shell-quoting issue, resolved with selector-based inspection.
- Browser failure case: an infeasible 100 kWh EV request with a 01:00 deadline displayed the expected planning error.
- Browser no-asset case: disabled solar/battery/EV with 12 kWh/day at EUR 0.30/kWh displayed exactly EUR 3.60.
- Browser imported-data case: uploaded a full synthetic verification JSON using an absolute file path and received the Imported inputs badge. The relative upload path initially failed in the browser daemon; absolute-path upload succeeded.
- Package build: `python -m pip wheel . --no-deps --wheel-dir artifacts` produced `elecmarket-0.1.0-py3-none-any.whl` using the declared isolated setuptools backend. The system's legacy setuptools was unsuitable for a no-build-isolation attempt; normal isolated builds succeeded.

Direct versions are in `constraints.txt`. Local runtime: Python 3.9/Windows. CI targets Python 3.11. These checks do not certify official tariff compliance, hardware execution, production security or customer savings; see the commercial release gates.
