"use strict";
const $ = (id) => document.getElementById(id);
let imported = null,
  currentPlan = null;
let setupRevision = 0;
let apiCompatible = false;
let marketDay = null,
  priceCheckVersion = 0,
  priceTimer = null,
  planning = false;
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
$("price-mode").value = "published";
const requestedDay = new URLSearchParams(location.search).get("date");
if (/^20\d{2}-\d{2}-\d{2}$/.test(requestedDay || "")) $("date").value = requestedDay;
function sync() {
  const validity = $("rate-valid-until").value;
  $("rate-provenance").textContent = validity
    ? $("date").value > validity
      ? `The prefilled charges expired on ${validity}. Update your rates before creating this plan.`
      : `Dated tariff-card prefill. Network and tax charges are valid through ${validity}; fixed and capacity charges are excluded.`
    : "Using your own contract inputs.";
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
      rate_source: $("rate-source").value,
      rate_valid_until: $("rate-valid-until").value || null,
      supplier: $("contract-supplier").value,
      plan_name: $("contract-plan-name").value,
      contract_month: $("contract-start").value || null,
      import_interval_minutes: number("import-interval"),
      export_interval_minutes: number("export-interval"),
      kind: $("tariff").value,
      dynamic_adder_eur_kwh: number("import-price"),
      fixed_import_eur_kwh: number("import-price"),
      export_eur_kwh: number("export-price"),
      import_multiplier: number("import-multiplier"),
      export_kind: $("export-kind").value,
      export_multiplier: number("export-multiplier"),
      export_adder_eur_kwh: number("export-adder"),
      prior_month_peak_kw: number("prior-peak"),
      incremental_peak_eur_kw: number("peak-rate"),
    },
  };
}
form.addEventListener("change", (event) => {
  setupRevision++;
  if (
    [
      "tariff",
      "import-price",
      "import-multiplier",
      "export-kind",
      "export-price",
      "export-multiplier",
      "export-adder",
      "import-interval",
      "export-interval",
      "contract-supplier",
      "contract-plan-name",
      "contract-start",
      "region",
    ].includes(event.target.id)
  ) {
    $("rate-source").value = "User-supplied or manually edited contract";
    if (event.target.id === "import-price") $("rate-valid-until").value = "";
  }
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
  updateSourceBanner();
  if (["date", "price-mode", "tariff", "export-kind"].includes(event.target.id))
    refreshPrices();
  else {
    renderPrices();
    updatePlanButtons();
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
    setupRevision++;
    $("clear-import").hidden = false;
    updateSourceBanner();
    renderPrices();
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
  const submittedRevision = setupRevision;
  $("error").hidden = true;
  planning = true;
  updatePlanButtons();
  $("status").textContent =
    "Balancing your energy needs and checking a feasible reference plan…";
  try {
    if (!apiCompatible) throw Error("The backend needs restarting to load this planner version. Your saved home settings are kept; restart the server and reload this page.");
    const body = { household: household(), price_mode: $("price-mode").value };
    if (
      needsPublished() &&
      marketDay?.status === "available" &&
      marketDay.date === $("date").value
    )
      body.price_snapshot_id = marketDay.snapshot_id;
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
    if (submittedRevision !== setupRevision) {
      $("plan-results").classList.add("is-stale");
      $("status").textContent =
        "Plan saved for the submitted settings. Your setup changed while it ran; create a new plan to apply the changes.";
    }
  } catch (e) {
    showError(e.message);
    $("status").textContent = "No new plan was created.";
  } finally {
    planning = false;
    updatePlanButtons();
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
    plan.source.kind === "published"
      ? `Published prices · ${plan.source.profiles} profiles`
      : plan.source.kind === "contract"
        ? `Fixed contract · ${plan.source.profiles} profiles`
        : plan.source.kind === "demo"
          ? "Sample data"
          : "Imported inputs";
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
  setupRevision++;
  $("clear-import").hidden = true;
  updateSourceBanner();
  renderPrices();
  if (currentPlan) {
    $("plan-results").classList.add("is-stale");
    $("status").textContent =
      "Illustrative load and solar selected. Create a new plan to apply them.";
  }
});

function needsPublished() { return true; }

function updateSourceBanner() {
  const profiles = imported
    ? `Imported load and solar from ${imported.source_name}.`
    : "Household load and solar profiles are illustrative.";
  $("source-banner").querySelector("div").textContent =
    $("price-mode").value === "published"
      ? `${profiles} Published wholesale prices use your tariff adjustments; fixed rates use your contract settings.`
      : imported
        ? `Imported prices, load and solar from ${imported.source_name}. The selected date must match.`
        : "Sample mode: prices, load and solar are illustrative, not live data.";
  $("clear-import").textContent = "Use sample profiles";
}

function updatePlanButtons() {
  const blocked =
    needsPublished() &&
    (!marketDay ||
      marketDay.date !== $("date").value ||
      marketDay.status !== "available");
  for (const button of form.querySelectorAll("button[type=submit]")) {
    button.disabled = planning || blocked || !apiCompatible;
    button.title = blocked
      ? "A complete published price schedule is required. Check the price panel for when to return."
      : "";
  }
}

fetch("/api/health").then(r => {
  if (!r.ok) throw Error();
  return r.json();
}).then(data => {
  apiCompatible = data.capabilities?.includes("ev-details-v1") === true;
  if (!apiCompatible) showError("This page is newer than the running backend. Restart the ElecMarket server, then reload. This resolves the EV 'extra inputs' error; your saved settings are kept.");
  updatePlanButtons();
}).catch(() => {
  apiCompatible = false;
  showError("Could not check the planner backend. Check that the server is running, then reload.");
  updatePlanButtons();
});

function adjustedPrices(wholesale, start) {
  const hour = start ? Math.floor(Date.parse(start) / 3600000) : null;
  const points = (marketDay?.intervals || []).filter(
    (p) => Math.floor(Date.parse(p.start) / 3600000) === hour,
  );
  const average =
    points.length === 4 && points.every((p) => p.price_eur_mwh !== null)
      ? points.reduce((sum, p) => sum + p.price_eur_mwh, 0) / 4
      : null;
  const base = (number("import-interval") === 60 ? average : wholesale) / 1000;
  const exportBase =
    (number("export-interval") === 60 ? average : wholesale) / 1000;
  return [
    $("tariff").value === "fixed"
      ? number("import-price")
      : number("import-interval") === 60 && average === null
        ? null
        : base * number("import-multiplier") + number("import-price"),
    $("export-kind").value === "fixed"
      ? number("export-price")
      : number("export-interval") === 60 && average === null
        ? null
        : exportBase * number("export-multiplier") + number("export-adder"),
  ];
}

function renderPrices() {
  $("best-hour").hidden = true;
  const enabled = needsPublished();
  $("refresh-prices").hidden = !enabled;
  $("price-attribution").hidden = !enabled;
  $("price-summary").hidden = true;
  $("price-details").hidden = true;
  $("price-coverage").textContent = "";
  $("price-retrieved").textContent = "";
  if (!marketDay || marketDay.date !== $("date").value) {
    $("price-badge").textContent = "Checking";
    $("price-message").textContent =
      "Checking published prices for the selected day…";
    return;
  }
  const labels = {
    available: "Published",
    partial: "Incomplete",
    not_published: "Not published yet",
    rate_limited: "Retry shortly",
    unavailable: "Feed unavailable",
  };
  $("price-badge").textContent = labels[marketDay.status] || "Unavailable";
  $("price-badge").dataset.state = marketDay.status;
  $("price-coverage").textContent =
    `${marketDay.available_intervals || 0} / ${marketDay.expected_intervals || "—"} intervals · ${marketDay.date}`;
  $("price-message").textContent = marketDay.message;
  const time = marketDay.retrieved_at || marketDay.checked_at;
  $("price-retrieved").textContent = time
    ? `${marketDay.retrieved_at ? "Retrieved" : "Checked"} ${new Date(time).toLocaleString("en-GB", { timeZone: "Europe/Brussels" })} Brussels time${marketDay.from_cache ? " · cached" : ""}. Retrieval time is not the original publication time.`
    : "Tomorrow's prices normally become available in the afternoon. Missing intervals are never estimated here.";
  $("price-source-link").href =
    marketDay.source_url || "https://api.energy-charts.info/";
  const available = (marketDay.intervals || []).filter(
    (x) => x.price_eur_mwh !== null,
  );
  if (available.length) {
    const rates = available
      .map((x) => adjustedPrices(x.price_eur_mwh, x.start)[0])
      .filter((x) => x !== null);
    if (rates.length) {
      $("price-low").textContent = `${Math.min(...rates).toFixed(3)} EUR/kWh`;
      $("price-high").textContent = `${Math.max(...rates).toFixed(3)} EUR/kWh`;
      $("price-summary").hidden = false;
    }
    if (
      marketDay.status === "available" &&
      rates.length === marketDay.intervals.length
    ) {
      $("best-hour").hidden = false;
      if (Math.max(...rates) - Math.min(...rates) < 1e-9) {
        $("best-hour-time").textContent = "The same buying rate all day";
        $("best-hour-copy").textContent =
          "Timing alone does not reduce your buying price. Your solar, export rate and peak demand may still matter.";
      } else {
        let best = 0,
          lowest = Infinity;
        for (let i = 0; i <= rates.length - 4; i++) {
          const cost = rates.slice(i, i + 4).reduce((a, b) => a + b, 0) / 4;
          if (cost < lowest) {
            lowest = cost;
            best = i;
          }
        }
        const start = new Date(marketDay.intervals[best].start);
        const end = new Date(start.getTime() + 3600000);
        const time = (d) =>
          d.toLocaleTimeString("en-GB", {
            timeZone: "Europe/Brussels",
            hour: "2-digit",
            minute: "2-digit",
            timeZoneName: "shortOffset",
          });
        $("best-hour-time").textContent = `${time(start)} – ${time(end)}`;
        $("best-hour-copy").textContent =
          `${lowest.toFixed(3)} EUR/kWh average for ${marketDay.date}, using your contract inputs. One cheapest continuous hour for a steady load; your full plan also considers solar, charging deadlines and power limits.`;
      }
    }
  }
  $("price-details").hidden = !(marketDay.intervals || []).length;
  $("price-table-body").replaceChildren(
    ...(marketDay.intervals || []).map((point) => {
      const row = document.createElement("tr");
      const time = new Date(point.start).toLocaleTimeString("en-GB", {
        timeZone: "Europe/Brussels",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "shortOffset",
      });
      const rates =
        point.price_eur_mwh === null
          ? ["Unavailable", "—", "—"]
          : [
              point.price_eur_mwh.toFixed(2),
              ...adjustedPrices(point.price_eur_mwh, point.start).map((x) =>
                x === null ? "Incomplete hour" : x.toFixed(4),
              ),
            ];
      for (const value of [time, ...rates]) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }),
  );
}

async function refreshPrices() {
  clearTimeout(priceTimer);
  const version = ++priceCheckVersion,
    date = $("date").value;
  marketDay = null;
  renderPrices();
  updatePlanButtons();
  if (!needsPublished() || !date) return;
  $("refresh-prices").disabled = true;
  try {
    const response = await fetch(
      `/api/prices?date=${encodeURIComponent(date)}`,
    );
    if (!response.ok)
      throw Error("Could not retrieve published prices. Please retry.");
    const data = await response.json();
    if (version !== priceCheckVersion) return;
    marketDay = data;
    const previous = currentPlan?.source.market;
    if (
      previous &&
      currentPlan.household.date === date &&
      data.status === "available" &&
      previous.snapshot_id !== data.snapshot_id
    ) {
      $("plan-results").classList.add("is-stale");
      $("status").textContent =
        "The published price curve changed. Create a new plan to use the latest prices.";
    }
  } catch (error) {
    if (version !== priceCheckVersion) return;
    marketDay = {
      date,
      status: "unavailable",
      message: error.message,
      intervals: [],
      retry_after_seconds: 60,
    };
  } finally {
    if (version === priceCheckVersion) {
      $("refresh-prices").disabled = false;
      renderPrices();
      updatePlanButtons();
      if (needsPublished())
        priceTimer = setTimeout(
          () => {
            if (!document.hidden && !planning) refreshPrices();
            else priceTimer = setTimeout(refreshPrices, 60000);
          },
          Math.max(60, marketDay?.retry_after_seconds || 60) * 1000,
        );
    }
  }
}
$("refresh-prices").addEventListener("click", refreshPrices);
updateSourceBanner();
refreshPrices();
