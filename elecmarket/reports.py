"""Printable reports of an immutable saved plan; all user text is escaped."""
from html import escape


def schedule_svg(plan):
    rows = plan["schedule"]
    colors = {"grid_import_kw": "#103e36", "solar_kw": "#b6993c", "ev_kw": "#527ba8", "battery_charge_kw": "#36947b"}
    maximum = max(1, *(row[key] for row in rows for key in colors))
    paths = []
    for key, color in colors.items():
        coords = " ".join(f"{30 + i*840/(len(rows)-1):.1f},{170-row[key]*140/maximum:.1f}" for i,row in enumerate(rows))
        paths.append(f'<polyline points="{coords}" fill="none" stroke="{color}" stroke-width="2"/>')
    return '<svg viewBox="0 0 900 195" role="img" aria-label="Power schedule in kilowatts: grid import, solar, EV and battery charging">' + ''.join(paths) + f'<text x="5" y="18">{maximum:.1f} kW</text><text x="30" y="190">00:00</text><text x="825" y="190">End of day</text></svg>'


def report_html(plan):
    h, m = plan["household"], plan["metrics"]
    def e(value):
        return escape(str(value), quote=True)
    def money(value):
        return f"{value:.2f} EUR"
    columns = [("local_time", "Time (Brussels, UTC offset)"), ("grid_import_kw", "Grid in kW"),
               ("grid_export_kw", "Grid out kW"), ("solar_kw", "Solar kW"),
               ("ev_kw", "EV kW"), ("battery_charge_kw", "Battery in kW"),
               ("battery_discharge_kw", "Battery out kW"), ("battery_kwh", "Stored kWh")]
    rows = "".join("<tr>" + "".join(f"<td>{e(row[key] if isinstance(row[key], str) else f'{row[key]:.2f}')}</td>" for key, _ in columns) + "</tr>" for row in plan["schedule"])
    notes = "".join(f"<li>{e(note)}</li>" for note in plan["notes"])
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ElecMarket plan {e(h['date'])}</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/static/report.css"><script src="/static/report.js" defer></script></head>
<body><header><strong>elecmarket.</strong><button id="print-report">Print / save as PDF</button></header>
<main><p>YOUR PERSONAL ENERGY PLAN</p><h1>{e(h['date'])}</h1><p>{e(h['tariff']['supplier'])} · {e(h['tariff']['plan_name'])} · {e(h['region'])}</p>
<section class="metrics"><div><small>Modeled daily cost</small><h2>{money(m['total_cost_eur'])}</h2></div><div><small>Difference from feasible reference</small><h2>{money(plan['cost_difference_eur'])}</h2></div><div><small>Peak grid import</small><h2>{m['peak_import_kw']:.2f} kW</h2></div></section>
<h2>Your setup</h2><p>Priority: {e(h['goal'])}. Home demand: {h['daily_load_kwh']} kWh/day. Grid import limit: {h['grid_import_kw']} kW. Solar: {h['solar_kwp']} kWp.</p>
<p>Battery: {e(h['battery']['model']) if h['battery']['enabled'] else 'None'}. EV: {e(h['ev'].get('model', 'Electric car')) if h['ev']['enabled'] else 'None'}. EV energy target: {h['ev']['required_kwh'] if h['ev']['enabled'] else 0:.2f} kWh.</p>
<h2>Assumptions and sources</h2><ul>{notes}</ul><p>Saved {e(plan['created_at'])}. This report describes the saved plan, not subsequent form edits.</p>
<h2>Your day at a glance</h2>{schedule_svg(plan)}<p>Dark green: grid import · Gold: solar · Blue: EV · Light green: battery charging. Times in Europe/Brussels.</p>
<h2>Your quarter-hour schedule</h2><table><thead><tr>{''.join(f'<th>{e(title)}</th>' for _,title in columns)}</tr></thead><tbody>{rows}</tbody></table>
<footer>Plan {e(plan['id'])}<br>Engine {e(plan['engine_version'])}<br>Input fingerprint {e(plan['input_sha256'])}</footer></main></body></html>'''
