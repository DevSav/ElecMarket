"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  let world = [],
    regions = [],
    directory,
    selectedRegion = "flanders";
  const map = window.createEuropeMap(chooseRegion);
  const go = (stage) => map.go(stage);
  const resize = () => map.resize();
  let activeCard = null,
    prefillValidity = "",
    quickVersion = 0;
  function clearPrefill() {
    if (activeCard) {
      $("buy-rate").value = "";
      $("buy-multiplier").value = "1";
      $("sell-rate").value = "0";
      $("sell-kind").value = "fixed";
      $("sell-multiplier").value = "1";
      $("sell-adder").value = "0";
    }
    activeCard = null;
    prefillValidity = "";
    $("verified-prefill").hidden = true;
    $("grid-operator").required = false;
  }
  function updatePrefill() {
    const previous = $("grid-operator").value;
    clearPrefill();
    const card = directory?.tariff_cards?.find(
      (c) =>
        c.supplier === $("supplier").value &&
        c.plan === $("contract-plan").value &&
        c.region === selectedRegion &&
        c.contract_month === $("contract-month").value,
    );
    if (!card) return;
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Brussels",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (today > card.valid_until) {
      $("contract-note").textContent =
        "This tariff card's network/tax snapshot has expired. Enter current contract charges manually.";
      return;
    }
    $("verified-prefill").hidden = false;
    $("grid-operator").replaceChildren(
      new Option("Choose from your bill", ""),
      ...card.grid_operators.map((g) => new Option(g.name, g.name)),
    );
    $("grid-operator").value = previous;
    $("grid-operator").required = true;
    const grid = card.grid_operators.find((g) => g.name === previous);
    if (!grid) {
      $("prefill-summary").textContent =
        "We can fill the buying and export formulas after you select your grid operator.";
      return;
    }
    activeCard = card;
    $("buy-kind").value = "dynamic";
    $("buy-interval").value = "60";
    $("sell-interval").value = "60";
    prefillValidity = card.valid_until;
    $("buy-multiplier").value = Number(card.import_multiplier.toFixed(8));
    $("buy-rate").value = (
      card.energy_adder_eur_kwh +
      card.green_eur_kwh +
      card.cogeneration_eur_kwh +
      card.excise_eur_kwh +
      grid.import_eur_kwh
    ).toFixed(8);
    $("sell-kind").value = "dynamic";
    $("sell-multiplier").value = card.export_multiplier;
    $("sell-adder").value = card.export_adder_eur_kwh;
    $("plan-source").href = card.source;
    $("plan-source").hidden = false;
    $("prefill-summary").textContent =
      `Filled from the September card: hourly buying/export formulas, applicable VAT, green-energy charges, excise and ${grid.name} normal import charge. Annual supplier fee EUR 75, fixed charges and capacity billing are excluded from the daily estimate. Review the details below.`;
    for (const id of [
      "buy-rate",
      "buy-multiplier",
      "sell-adder",
      "sell-multiplier",
    ])
      $(id).step = "any";
    $("rates-confirmed").checked = false;
    kindChanged();
  }
  $("contract-month").addEventListener("change", updatePrefill);
  $("grid-operator").addEventListener("change", updatePrefill);
  for (const id of [
    "buy-rate",
    "buy-multiplier",
    "sell-adder",
    "sell-multiplier",
    "sell-kind",
    "buy-kind",
    "buy-interval",
    "sell-interval",
  ])
    $(id).addEventListener("change", () => {
      if (activeCard) {
        activeCard = null;
        if (id === "buy-rate") prefillValidity = "";
        $("grid-operator").required = false;
        $("prefill-summary").textContent =
          "You edited the prefilled formula. These values will be saved as your own contract inputs.";
      }
    });
  $("personalize").addEventListener("click", () => {
    $("personal-setup").hidden = false;
    $("personal-setup").scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  });
  const todayDate = new Date();
  for (let offset = 0; offset < 2; offset++) {
    const d = new Date(todayDate);
    d.setDate(d.getDate() + offset);
    const value = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Brussels",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
    $("quick-day").add(new Option(offset ? "Tomorrow" : "Today", value));
  }
  $("quick-day").selectedIndex = 1;
  $("quick-day").addEventListener("change", loadQuickPrices);
  $("quick-refresh").addEventListener("click", loadQuickPrices);
  async function loadQuickPrices() {
    const version = ++quickVersion;
    $("quick-status").textContent = "Checking published prices...";
    $("quick-window").textContent = "";
    $("quick-bars").hidden = true;
    $("quick-readout").textContent = "";
    $("quick-refresh").disabled = true;
    try {
      const response = await fetch(
        `/api/prices?date=${encodeURIComponent($("quick-day").value)}`,
      );
      if (!response.ok)
        throw Error("Could not load the price feed. Please retry.");
      const data = await response.json();
      if (version !== quickVersion) return;
      $("quick-status").textContent = data.message;
      if (data.status !== "available") return;
      const hours = [];
      for (let i = 0; i < data.intervals.length; i += 4) {
        const points = data.intervals.slice(i, i + 4);
        if (points.length !== 4 || points.some((p) => p.price_eur_mwh === null))
          throw Error("The price day contains an incomplete hour.");
        hours.push({
          start: points[0].start,
          price: points.reduce((a, p) => a + p.price_eur_mwh, 0) / 4000,
        });
      }
      const best = hours.reduce((a, b) => (a.price <= b.price ? a : b));
      const time = (s) =>
        new Date(s).toLocaleTimeString("en-GB", {
          timeZone: "Europe/Brussels",
          hour: "2-digit",
          minute: "2-digit",
          timeZoneName: "shortOffset",
        });
      $("quick-window").textContent =
        `Lowest hourly average: ${time(best.start)} · ${best.price.toFixed(3)} EUR/kWh wholesale`;
      const lo = Math.min(...hours.map((h) => h.price)),
        hi = Math.max(...hours.map((h) => h.price));
      $("quick-bars").replaceChildren(
        ...hours.map((h) => {
          const b = document.createElement("button");
          b.type = "button";
          if (h.price === lo) b.className = "cheap";
          const label = `${time(h.start)}: ${h.price.toFixed(4)} EUR/kWh wholesale`;
          b.setAttribute("aria-label", label);
          b.title = label;
          const space = document.createElement("span");
          space.style.height = `${hi === lo ? 40 : 15 + (65 * (hi - h.price)) / (hi - lo)}%`;
          b.append(space);
          for (const event of ["pointerenter", "focus", "click"])
            b.addEventListener(event, () => {
              $("quick-readout").textContent = label;
            });
          return b;
        }),
      );
      $("quick-bars").hidden = false;
      $("quick-readout").textContent =
        "Hover or tap an hour to inspect its price. Bar heights show relative prices, not consumption.";
    } catch (e) {
      if (version === quickVersion) $("quick-status").textContent = e.message;
    } finally {
      if (version === quickVersion) $("quick-refresh").disabled = false;
    }
  }
  function chooseRegion(id) {
    if (!directory) {
      $("map-status").textContent =
        "Supplier information is still loading. Please try again shortly.";
      return;
    }
    selectedRegion = id;
    $("quick-market").hidden = false;
    $("personal-setup").hidden = true;
    loadQuickPrices();
    $("explore").hidden = true;
    $("setup").hidden = false;
    const data = directory.regions[id];
    $("selected-place").textContent =
      `EUROPE / BELGIUM / ${data.label.toUpperCase()}`;
    $("supplier").replaceChildren(
      new Option("Choose your supplier", ""),
      ...data.suppliers.map((n) => new Option(n, n)),
      new Option("Another supplier / my own contract", "Custom supplier"),
    );
    $("directory-source").href = data.source;
    $("comparison-source").href = data.comparison;
    $("directory-scope").textContent = data.scope;
    updatePlans();
    restoreSavedSetup();
    $("setup-title").focus();
    window.scrollTo(0, 0);
  }
  $("back-map").addEventListener("click", () => {
    $("setup").hidden = true;
    $("explore").hidden = false;
    go(2);
    resize();
  });
  function restoreSavedSetup() {
    try {
      const saved = JSON.parse(
        localStorage.getItem("elecmarket-home-v1") || "null",
      );
      if (!saved) return;
      for (const [target, key] of [
        ["has-solar", "solar-enabled"],
        ["has-battery", "battery-enabled"],
        ["has-ev", "ev-enabled"],
      ])
        if (typeof saved[key] === "boolean") $(target).checked = saved[key];
      if (saved.goal) $("priority").value = saved.goal;
      if (saved.region !== selectedRegion) return;
      if (
        ![...$("supplier").options].some(
          (o) => o.value === saved["contract-supplier"],
        )
      )
        return;
      $("supplier").value = saved["contract-supplier"];
      updatePlans();
      $("contract-plan").value = [...$("contract-plan").options].some(
        (o) => o.value === saved["contract-plan-name"],
      )
        ? saved["contract-plan-name"]
        : "custom";
      $("contract-plan").dispatchEvent(new Event("change"));
      const mapping = {
        "contract-name": "contract-plan-name",
        "contract-month": "contract-start",
        "buy-rate": "import-price",
        "buy-multiplier": "import-multiplier",
        "buy-interval": "import-interval",
        "sell-kind": "export-kind",
        "sell-rate": "export-price",
        "sell-multiplier": "export-multiplier",
        "sell-adder": "export-adder",
        "sell-interval": "export-interval",
      };
      for (const [target, key] of Object.entries(mapping))
        if (saved[key] !== undefined) $(target).value = saved[key];
      $("buy-kind").value = saved.tariff || "dynamic";
      if (
        saved["rate-source"]?.startsWith("luminus-dynamic-flanders-2026-09")
      ) {
        updatePrefill();
        $("grid-operator").value = saved["rate-source"].split(" / ")[1];
        updatePrefill();
      }
      prefillValidity = saved["rate-valid-until"] || prefillValidity;
      kindChanged();
      $("rates-confirmed").checked = false;
    } catch {
      /* A fresh setup still works if browser storage is unavailable. */
    }
  }
  document.querySelectorAll(".steps > span").forEach((span, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet";
    button.textContent = span.textContent;
    button.addEventListener("click", () => {
      const section = $("onboarding").querySelectorAll("fieldset")[index];
      if (section) {
        section.scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
        section.querySelector("input,select")?.focus({ preventScroll: true });
      }
    });
    span.replaceWith(button);
  });
  function updatePlans() {
    const templates = directory.templates.filter(
      (t) =>
        t.supplier === $("supplier").value &&
        (!t.regions || t.regions.includes(selectedRegion)),
    );
    $("contract-plan").replaceChildren(
      new Option("Choose your plan", ""),
      ...templates.map((t) => new Option(t.name, t.name)),
      new Option("Other plan — enter my contract", "custom"),
    );
    $("contract-name").value = "";
    $("contract-month").min = "2000-01";
    $("contract-month").max = "2099-12";
    $("plan-source").hidden = true;
    $("contract-note").textContent =
      "Exact rates depend on your contract version. Choosing a supplier does not fill in prices.";
    $("rates-confirmed").checked = false;
    clearPrefill();
  }
  $("supplier").addEventListener("change", updatePlans);
  $("contract-plan").addEventListener("change", () => {
    const t = directory.templates.find(
      (t) =>
        t.supplier === $("supplier").value &&
        t.name === $("contract-plan").value,
    );
    $("contract-name").value = t?.name || "";
    $("contract-month").min = t?.min_month || "2000-01";
    $("contract-month").max = t?.max_month || "2099-12";
    $("plan-source").hidden = !t;
    if (t) {
      $("plan-source").href = t.source;
      $("buy-kind").value = "dynamic";
      $("buy-interval").value = t.minutes;
      $("sell-interval").value = t.minutes;
      $("contract-note").textContent =
        `Billing-interval template checked 6 September 2026: ${t.minutes} minutes. Confirm your own tariff card, including the export interval.`;
    }
    kindChanged();
    $("rates-confirmed").checked = false;
    updatePrefill();
  });
  function kindChanged() {
    const kind = $("buy-kind").value;
    $("rate-label").textContent =
      kind === "dynamic"
        ? "All-in price adder (EUR/kWh)"
        : "Current all-in rate (EUR/kWh)";
    $("multiplier-label").hidden = kind !== "dynamic";
    $("buy-multiplier").disabled = kind !== "dynamic";
    $("buy-interval").disabled = kind !== "dynamic";
    $("continue").disabled = kind === "tou";
    $("kind-note").textContent =
      kind === "dynamic"
        ? "Use the published price for the billing interval in your contract."
        : kind === "variable"
          ? "Enter the applicable rate for this day. Monthly or quarterly variable contracts do not track each day-ahead interval. Future index values may not be final."
          : kind === "tou"
            ? "Time-band contracts need an explicit interval-price schedule. Use My planner → sample / imported prices and import your complete contract schedule. Guided time-band setup is not supported yet."
            : "A constant buying rate has no cheaper buying interval by itself. Solar, export and peak constraints can still affect the plan.";
  }
  $("buy-kind").addEventListener("change", kindChanged);
  document.querySelectorAll('[name="persona"]').forEach((el) =>
    el.addEventListener("change", () => {
      const v = document.querySelector('[name="persona"]:checked').value;
      $("business-info").hidden = v !== "business";
      $("household-setup").hidden = v === "business";
      $("household-setup")
        .querySelectorAll("input,select")
        .forEach((e) => (e.disabled = v === "business"));
      if (v !== "business") kindChanged();
      if (v === "export") {
        $("has-solar").checked = true;
        $("export-settings").open = true;
      }
    }),
  );
  $("onboarding").addEventListener("submit", (e) => {
    e.preventDefault();
    if ($("buy-kind").value === "tou") return;
    const fixed = $("buy-kind").value !== "dynamic";
    const saved = {
      region: selectedRegion,
      "price-mode": "published",
      tariff: fixed ? "fixed" : "dynamic",
      "import-price": $("buy-rate").value,
      "import-multiplier": $("buy-multiplier").value,
      "export-kind": $("sell-kind").value,
      "export-price": $("sell-rate").value,
      "export-multiplier": $("sell-multiplier").value,
      "export-adder": $("sell-adder").value,
      "import-interval": $("buy-interval").value,
      "export-interval": $("sell-interval").value,
      "contract-supplier": $("supplier").value,
      "contract-plan-name": $("contract-name").value,
      "contract-start": $("contract-month").value,
      "rate-valid-until": prefillValidity,
      "rate-source": activeCard
        ? `${activeCard.id} / ${$("grid-operator").value} / SHA256 ${activeCard.sha256}`
        : "User-supplied contract",
      "battery-enabled": $("has-battery").checked,
      "solar-enabled": $("has-solar").checked,
      "ev-enabled": $("has-ev").checked,
      goal: $("priority").value,
    };
    try {
      const existing = JSON.parse(
        localStorage.getItem("elecmarket-home-v1") || "{}",
      );
      localStorage.setItem(
        "elecmarket-home-v1",
        JSON.stringify({ ...existing, ...saved }),
      );
      location.href = "/planner";
    } catch {
      $("contract-note").textContent =
        "Your browser blocked saving the setup. Allow local storage to continue, or open My planner and enter the details there.";
    }
  });
  Promise.allSettled([
    fetch("/static/europe.json").then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    }),
    fetch("/static/regions.json").then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    }),
    fetch("/static/suppliers.json").then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    }),
  ]).then((results) => {
    if (results[0].status === "fulfilled") world = results[0].value.features;
    if (results[1].status === "fulfilled") regions = results[1].value.features;
    if (results[2].status === "fulfilled") directory = results[2].value;
    map.setData(world, regions);
    if (results.some((r) => r.status === "rejected"))
      $("map-status").textContent = directory
        ? "Map outlines could not load. Use the location list to continue."
        : "Supplier information could not load. Reload to retry, or open My planner to enter your own setup.";
  });
  // Keep old shared plan links working after introducing the landing page.
  const plan = new URLSearchParams(location.search).get("plan");
  if (plan && /^[0-9a-f-]{36}$/i.test(plan))
    location.replace(`/planner?plan=${encodeURIComponent(plan)}`);
})();
