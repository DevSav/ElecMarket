"use strict";
const $ = (id) => document.getElementById(id);
let imported = null,
  currentPlan = null;
const money = (x) =>
  new Intl.NumberFormat("en-BE", { style: "currency", currency: "EUR" }).format(
    x,
  );
const number = (id) => Number($(id).value);
const checked = (id) => $(id).checked;
const form = $("planner-form");
const fields = [...form.querySelectorAll("input[id],select[id]")];
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
$("date").value = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Brussels",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(tomorrow);
for (let i = 0; i < 24; i++)
  $("arrival").add(new Option(`${String(i).padStart(2, "0")}:00`, i));
for (let i = 1; i <= 24; i++)
  $("departure").add(
    new Option(
      i === 24 ? "24:00 · end of day" : `${String(i).padStart(2, "0")}:00`,
      i,
    ),
  );
$("departure").value = "7";
try {
  const saved = JSON.parse(
    localStorage.getItem("elecmarket-home-v1") || "null",
  );
  if (saved) {
    for (const el of fields) {
      if (saved[el.id] !== undefined && el.id !== "date") {
        if (el.type === "checkbox") el.checked = saved[el.id];
        else el.value = saved[el.id];
      }
    }
    const goal = form.querySelector(
      `input[name=goal][value="${["cost", "solar", "peak"].includes(saved.goal) ? saved.goal : "cost"}"]`,
    );
    goal.checked = true;
  }
} catch {}
function sync() {
  for (const key of ["battery", "solar", "ev"]) {
    const enabled = checked(`${key}-enabled`);
    $(`${key}-fields`).hidden = !enabled;
    for (const el of $(`${key}-fields`).querySelectorAll("input,select"))
      el.disabled = !enabled;
  }
  $("day-label").textContent = new Date(
    $("date").value + "T12:00:00",
  ).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  $("import-label").textContent =
    $("tariff").value === "fixed" ? "All-in import rate" : "All-in adder";
}
function household() {
  return {
    region: $("region").value,
    date: $("date").value,
    goal: form.querySelector("input[name=goal]:checked").value,
    daily_load_kwh: number("load"),
    solar_kwp: checked("solar-enabled") ? number("solar") : 0,
    grid_import_kw: number("grid"),
    grid_export_kw: number("export-limit"),
    battery: {
      model: $("model-name").value,
      enabled: checked("battery-enabled"),
      capacity_kwh: number("capacity"),
      power_kw: number("power"),
      initial_pct: number("initial"),
      reserve_pct: number("reserve"),
      target_pct: number("target"),
      maximum_pct: number("maximum"),
      efficiency: number("efficiency"),
      degradation_eur_kwh: number("wear"),
      max_charge_cycles: number("cycles"),
      allow_grid_charge: checked("grid-charge"),
    },
    ev: {
      enabled: checked("ev-enabled"),
      required_kwh: number("ev-energy"),
      charger_kw: number("ev-power"),
      minimum_kw: number("ev-min"),
      efficiency: number("ev-efficiency"),
      arrival_hour: number("arrival"),
      departure_hour: number("departure"),
    },
    tariff: {
      kind: $("tariff").value,
      dynamic_adder_eur_kwh: number("import-price"),
      fixed_import_eur_kwh: number("import-price"),
      export_eur_kwh: number("export-price"),
      prior_month_peak_kw: number("prior-peak"),
      incremental_peak_eur_kw: number("peak-rate"),
    },
  };
}
form.addEventListener("change", (event) => {
  if (event.target.id === "battery-model") {
    const presets = { compact: [5, 2.5], standard: [10, 5], large: [15, 5] };
    const p = presets[event.target.value];
    if (p) {
      $("capacity").value = p[0];
      $("power").value = p[1];
      $("model-name").value = `Illustrative ${event.target.value} battery`;
    }
  }
  if (event.target.id === "tariff")
    $("import-price").value = event.target.value === "fixed" ? "0.30" : "0.15";
  sync();
  const saved = Object.fromEntries(
    fields.map((el) => [el.id, el.type === "checkbox" ? el.checked : el.value]),
  );
  saved.goal = form.querySelector("input[name=goal]:checked").value;
  try {
    localStorage.setItem("elecmarket-home-v1", JSON.stringify(saved));
  } catch {}
  if (currentPlan) {
    $("status").textContent =
      "Your setup changed. Create a new plan to update the results.";
    $("plan-results").classList.add("is-stale");
  }
});
function showError(message) {
  $("error").hidden = false;
  $("error").textContent = message;
}
$("import-trigger").addEventListener("click", () => $("data-file").click());
$("data-file").addEventListener("change", async () => {
  const file = $("data-file").files[0];
  if (!file) return;
  try {
    if (file.size > 200000)
      throw Error("Choose an interval JSON file smaller than 200 KB.");
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.intervals) || !data.source_name || !data.issued_at)
      throw Error(
        "Expected intervals, source_name and issued_at. See docs/input-format.md.",
      );
    imported = data;
    $("clear-import").hidden = false;
    $("source-banner").querySelector("div").textContent =
      `Imported ${file.name}. These all-in interval prices, load and solar values override the sample profiles. The selected date must match.`;
    $("error").hidden = true;
    if (currentPlan) {
      $("status").textContent = "New data loaded. Create a plan to apply it.";
      $("plan-results").classList.add("is-stale");
    }
  } catch (e) {
    showError(e.message);
  } finally {
    $("data-file").value = "";
  }
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  $("error").hidden = true;
  for (const button of form.querySelectorAll("button[type=submit]"))
    button.disabled = true;
  $("status").textContent =
    "Balancing your energy needs and checking a feasible reference plan…";
  try {
    const body = { household: household() };
    if (imported)
      Object.assign(body, {
        intervals: imported.intervals,
        source_name: imported.source_name,
        issued_at: imported.issued_at,
      });
    const response = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) {
      const detail = result.detail;
      throw Error(
        Array.isArray(detail)
          ? detail
              .map((x) => `${x.loc.slice(1).join(" → ")}: ${x.msg}`)
              .join("; ")
          : detail || "Planning failed. Please try again.",
      );
    }
    render(result);
    $("plan-results").scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `?plan=${result.id}`);
    $("status").textContent = "Plan ready. Review your schedule below.";
  } catch (e) {
    showError(e.message);
    $("status").textContent = "No new plan was created.";
  } finally {
    for (const button of form.querySelectorAll("button[type=submit]"))
      button.disabled = false;
  }
});
function insight(icon, title, description) {
  const root = document.createElement("div");
  root.className = "insight";
  const mark = document.createElement("span");
  mark.className = "insight-icon";
  mark.textContent = icon;
  const content = document.createElement("div"),
    strong = document.createElement("strong"),
    p = document.createElement("p");
  strong.textContent = title;
  p.textContent = description;
  content.append(strong, p);
  root.append(mark, content);
  return root;
}
function render(plan) {
  currentPlan = plan;
  $("plan-results").hidden = false;
  $("plan-results").classList.remove("is-stale");
  const m = plan.metrics,
    h = plan.household;
  $("cost").textContent = money(m.total_cost_eur);
  $("saving").textContent = money(plan.cost_difference_eur);
  $("peak").textContent = `${m.peak_import_kw.toFixed(1)} kW`;
  $("data-badge").textContent =
    plan.source.kind === "demo" ? "Sample data" : "Imported inputs";
  $("hero-copy").textContent =
    `${plan.schedule.length} quarter-hour decisions, designed around your ${h.goal === "cost" ? "cost" : h.goal === "solar" ? "grid consumption" : "peak demand"} priority. No devices are controlled.`;
  $("chart-title").textContent = `Energy schedule · ${h.date}`;
  $("slot-count").textContent = `${plan.schedule.length} intervals`;
  $("csv-link").href = `/api/plans/${plan.id}/csv`;
  $("inputs-link").href = `/api/plans/${plan.id}/inputs`;
  const insights = [];
  if (h.ev.enabled) {
    const slots = plan.schedule.filter((x) => x.ev_kw > 0.01);
    insights.push(
      insight(
        "ϟ",
        `${m.ev_delivered_kwh.toFixed(1)} kWh ready for your car`,
        slots.length
          ? `Charging finishes at the end of the ${slots.at(-1).local_time} interval, before your ${h.ev.departure_hour}:00 deadline.`
          : "No additional charging requested.",
      ),
    );
  }
  if (h.battery.enabled)
    insights.push(
      insight(
        "▤",
        `${m.battery_end_kwh.toFixed(1)} kWh in your battery at day's end`,
        `Your ${h.battery.reserve_pct}% reserve stays protected. Estimated battery wear: ${money(m.degradation_eur)}.`,
      ),
    );
  insights.push(
    insight(
      "☀",
      `${m.grid_import_kwh.toFixed(1)} kWh drawn from the grid`,
      `${m.solar_generated_kwh.toFixed(1)} kWh solar generation · ${m.grid_export_kwh.toFixed(1)} kWh exported · ${m.curtailed_kwh.toFixed(1)} kWh curtailed.`,
    ),
  );
  $("insight-items").replaceChildren(...insights);
  const tr = plan.schedule.map((s) => {
    const row = document.createElement("tr");
    for (const val of [
      s.local_time,
      s.import_eur_kwh.toFixed(3),
      s.grid_import_kw.toFixed(2),
      s.grid_export_kw.toFixed(2),
      s.battery_charge_kw.toFixed(2),
      s.battery_discharge_kw.toFixed(2),
      s.ev_kw.toFixed(2),
      s.battery_kwh.toFixed(2),
    ]) {
      const cell = document.createElement("td");
      cell.textContent = val;
      row.append(cell);
    }
    return row;
  });
  $("schedule-body").replaceChildren(...tr);
  $("notes").replaceChildren(
    ...plan.notes.map((n) => {
      const li = document.createElement("li");
      li.textContent = n;
      return li;
    }),
  );
  $("plan-id").textContent =
    `Plan ${plan.id} · Engine ${plan.engine_version} · Source: ${plan.source.name} · Input hash: ${plan.input_sha256}`;
  drawChart();
}
function drawChart() {
  if (!currentPlan) return;
  const canvas = $("schedule-chart"),
    rect = canvas.getBoundingClientRect(),
    ratio = window.devicePixelRatio || 1,
    w = rect.width,
    h = 260;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const rows = currentPlan.schedule,
    pad = { l: 30, r: 10, t: 16, b: 30 },
    width = w - pad.l - pad.r,
    height = h - pad.t - pad.b,
    max =
      Math.max(
        2,
        ...rows.flatMap((s) => [
          s.solar_kw,
          s.load_kw,
          s.battery_charge_kw,
          s.ev_kw,
        ]),
      ) * 1.1;
  ctx.font = "10px system-ui";
  ctx.fillStyle = "#9aa38f";
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + height * (1 - i / 4);
    ctx.strokeStyle = "#edf0e7";
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
    ctx.fillText(((max * i) / 4).toFixed(1), 0, y + 3);
  }
  for (const [key, color] of [
    ["solar_kw", "#d8b758"],
    ["load_kw", "#adb8a2"],
    ["battery_charge_kw", "#558578"],
    ["ev_kw", "#779ac4"],
  ]) {
    ctx.beginPath();
    rows.forEach((s, i) => {
      const x = pad.l + (width * i) / (rows.length - 1),
        y = pad.t + height * (1 - s[key] / max);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.fillStyle = "#9aa38f";
  for (let i = 0; i < 5; i++) {
    const n = Math.round((i * (rows.length - 1)) / 4);
    ctx.fillText(
      rows[n].local_time.slice(0, 5),
      pad.l + (width * n) / (rows.length - 1) - 12,
      h - 9,
    );
  }
}
new ResizeObserver(drawChart).observe($("schedule-chart"));
sync();
const savedPlan = new URLSearchParams(location.search).get("plan");
if (savedPlan) {
  fetch(`/api/plans/${encodeURIComponent(savedPlan)}`)
    .then(async (r) => {
      if (!r.ok) throw Error("Saved plan was not found on this server.");
      return r.json();
    })
    .then((p) => {
      render(p);
      $("status").textContent =
        `Viewing saved plan for ${p.household.date}. The setup form is for your next plan.`;
    })
    .catch((e) => showError(e.message));
}

$("clear-import").addEventListener("click", () => {
  imported = null;
  $("clear-import").hidden = true;
  $("source-banner").querySelector("div").textContent =
    "Sample mode: prices, solar and household profiles are illustrative, not live data.";
  if (currentPlan) {
    $("plan-results").classList.add("is-stale");
    $("status").textContent =
      "Sample data selected. Create a new plan to apply it.";
  }
});
