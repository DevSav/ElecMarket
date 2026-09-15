"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  let world = [],
    markets,
    selectedCountry,
    selectedZone,
    directory,
    selectedRegion = "flanders";
  const map = window.createEuropeMap(chooseZone);
  const go = (stage) => map.go(stage);
  const resize = () => map.resize();
  let activeCard = null,
    prefillValidity = "",
    quickVersion = 0,
    quickRetryTimer,
    extractedContract = null;
  const extractedFieldLabels = {
    supplier: "Supplier",
    plan_name: "Plan name",
    contract_month: "Contract month",
    buy_kind: "Buying price type",
    buy_interval: "Buying interval",
    buy_rate: "Import rate / adder",
    buy_multiplier: "Import multiplier",
    sell_kind: "Export price type",
    sell_rate: "Export rate",
  };
  const extractedTargets = {
    supplier: "supplier",
    plan_name: "contract-name",
    contract_month: "contract-month",
    buy_kind: "buy-kind",
    buy_interval: "buy-interval",
    buy_rate: "buy-rate",
    buy_multiplier: "buy-multiplier",
    sell_kind: "sell-kind",
    sell_rate: "sell-rate",
  };
  function startManualSetup() {
    selectedRegion = selectedRegion || "flanders";
    $("supplier").value ||= "Custom supplier";
    $("contract-plan").replaceChildren(
      new Option("Manual rates from my bill", "custom"),
    );
    $("contract-plan").value = "custom";
    $("contract-note").textContent =
      "Enter the rates from your own tariff card. Supplier templates are optional shortcuts, not required.";
    $("retail-location").hidden = true;
    $("personal-setup").hidden = false;
    restoreSavedSetup();
    $("personal-setup").scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }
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
  let priceHorizon = null;
  function plannerLink() {
    const day = $("quick-day").value === "now" ? priceHorizon?.planning_date : $("quick-day").value;
    return `/planner?date=${encodeURIComponent(day || "")}&country=${encodeURIComponent(selectedCountry.code)}&zone=${encodeURIComponent(selectedZone.code)}`;
  }
  $("personalize").addEventListener("click", () => { location.href = plannerLink(); });
  function deliveryDays() {
    priceHorizon = null;
    $("quick-day").replaceChildren(new Option("From now - all published prices", "now"));
  }
  $("quick-day").addEventListener("change", loadQuickPrices);
  $("quick-refresh").addEventListener("click", loadQuickPrices);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && selectedZone && !$("setup").hidden) loadQuickPrices();
  });
  async function loadQuickPrices() {
    clearTimeout(quickRetryTimer);
    const version = ++quickVersion;
    $("quick-status").textContent = "Checking the latest published horizon...";
    $("quick-window").textContent = "";
    $("market-period").textContent = "";
    $("market-resolution").textContent = "Checking published interval length.";
    window.freeView.clear();
    $("quick-readout").textContent = "";
    $("quick-refresh").disabled = true;
    $("personalize").disabled = true;
    $("personal-setup").hidden = true;
    $("retail-location").hidden = true;
    try {
      const response = await fetch(`/api/prices/horizon?zone=${encodeURIComponent(selectedZone.code)}`);
      if (!response.ok) throw Error(response.status === 404 ? "The backend needs restarting to load the new price view." : "Could not load the price feed. Please retry.");
      const horizon = await response.json();
      if (version !== quickVersion) return;
      priceHorizon = horizon;
      const previous = $("quick-day").value;
      $("quick-day").replaceChildren(new Option("From now - all published prices", "now"),
        ...horizon.days.filter(d => d.status === "available").map((d,i) => new Option(`Full market day: ${d.date}`, d.date)));
      if ([...$("quick-day").options].some(o => o.value === previous)) $("quick-day").value = previous;
      const data = horizon.days.find(d => d.date === $("quick-day").value) || horizon;
      $("quick-status").textContent = data.message;
      if (data.delivery_start && data.delivery_end) {
        const local = stamp => new Date(stamp).toLocaleString("en-GB", {
          timeZone: data.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset",
        });
        $("market-period").textContent = data.window_kind === "rolling"
          ? `Now to ${local(data.delivery_end)}. The first point is the interval currently in progress; charging advice starts at a future interval. Available-hour settings apply each local day.`
          : `Full market day ${data.date}: ${local(data.delivery_start)} to ${local(data.delivery_end)}. Past prices are included for reference; charging advice excludes elapsed starts.`;
      }
      $("market-resolution").textContent = data.available_intervals > 0 && data.native_resolutions_minutes
        ? `Published intervals: ${data.native_resolutions_minutes.join(" / ")} minutes. Display grid: 15 minutes.`
        : "No published interval length could be confirmed.";
      if (data.status === "available") {
        $("personalize").disabled = selectedCountry.code !== "BE";
        window.freeView.show(data);
      }
      quickRetryTimer = setTimeout(() => {
        if (version === quickVersion && !$("setup").hidden && !document.hidden) loadQuickPrices();
      }, Math.max(60000, data.status === "rate_limited" ? data.retry_after_seconds * 1000 : 60000));
    } catch (e) {
      if (version === quickVersion) $("quick-status").textContent = e.message;
    } finally {
      if (version === quickVersion) $("quick-refresh").disabled = false;
    }
  }
  function chooseZone(country, zone) {
    selectedCountry = country;
    selectedZone = zone;
    history.replaceState(null, "", `/?country=${encodeURIComponent(country.code)}&zone=${encodeURIComponent(zone.code)}`);
    $("selected-place").textContent =
      `EUROPE / ${country.name.toUpperCase()} / ${zone.code}`;
    $("personalize").hidden = country.code !== "BE";
    $("retail-location").hidden = true;
    $("personal-setup").hidden = true;
    $("retail-region").value = "";
    $("personal-availability").textContent =
      country.code === "BE"
        ? "Detailed Belgian household planning is available as a preview."
        : "Free wholesale timing is available here. Personalised retail tariffs for this country are not connected yet.";
    $("market-timezone").textContent = zone.timezone;
    $("market-note").textContent = country.note || "";
    $("market-note").hidden = !country.note;
    deliveryDays();
    loadQuickPrices();
    $("explore").hidden = false;
    $("setup").hidden = false;
  }
  $("retail-region").addEventListener("change", (e) => {
    if (e.target.value && directory) {
      chooseRegion(e.target.value);
      $("personal-setup").hidden = false;
    } else $("personal-setup").hidden = true;
  });
  function chooseRegion(id) {
    selectedRegion = id;
    const data = directory.regions[id];
    $("supplier-template").replaceChildren(
      new Option("Choose a verified shortcut", ""),
      ...data.suppliers.map((n) => new Option(n, n)),
    );
    $("directory-source").href = data.source;
    $("comparison-source").href = data.comparison;
    $("directory-scope").textContent = data.scope;
    updateTemplatePlans();
  }
  $("back-map").addEventListener("click", () => {
    $("setup").hidden = true;
    $("explore").hidden = false;
    go(1);
    resize();
    $("location-title").focus();
    window.scrollTo(0, 0);
  });
  document.addEventListener("marketselectionreset", () => {
    ++quickVersion;
    clearTimeout(quickRetryTimer);
    selectedCountry = null;
    selectedZone = null;
    history.replaceState(null, "", "/");
    window.freeView.clear();
    $("setup").hidden = true;
    $("personal-setup").hidden = true;
    $("retail-location").hidden = true;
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
      if (saved.region && saved.region !== selectedRegion) return;
      $("supplier").value = saved["contract-supplier"] || "Custom supplier";
      setManualPlan();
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
  function setManualPlan() {
    $("contract-plan").replaceChildren(
      new Option("Manual rates from my bill", "custom"),
    );
    $("contract-plan").value = "custom";
    $("contract-name").value = "";
    $("contract-month").min = "2000-01";
    $("contract-month").max = "2099-12";
    $("plan-source").hidden = true;
    $("contract-note").textContent =
      "Enter the rates from your own tariff card. Supplier templates are optional shortcuts, not required.";
    $("rates-confirmed").checked = false;
    clearPrefill();
  }
  function updateTemplatePlans() {
    const templates = directory.templates.filter(
      (t) =>
        t.supplier === $("supplier-template").value &&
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
  $("supplier").addEventListener("input", () => {
    if ($("contract-plan").value !== "custom") setManualPlan();
  });
  $("prefill-region").addEventListener("change", (e) => {
    if (e.target.value && directory) chooseRegion(e.target.value);
  });
  $("supplier-template").addEventListener("change", () => {
    if ($("supplier-template").value)
      $("supplier").value = $("supplier-template").value;
    updateTemplatePlans();
  });
  $("contract-file").addEventListener("change", () => {
    const file = $("contract-file").files?.[0];
    extractedContract = null;
    $("contract-review").hidden = true;
    $("contract-review-fields").replaceChildren();
    $("contract-file-note").textContent = file
      ? `${file.name} selected. Use Extract values to create a draft for review.`
      : "Selectable-text PDFs can be reviewed here. Scanned PDFs and images need OCR, which is not connected yet.";
  });
  $("extract-contract").addEventListener("click", async () => {
    const file = $("contract-file").files?.[0];
    if (!file) {
      $("contract-file-note").textContent = "Choose a contract PDF first.";
      return;
    }
    $("extract-contract").disabled = true;
    $("contract-file-note").textContent = "Extracting readable text...";
    $("contract-review").hidden = true;
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/contracts/extract", {
        method: "POST",
        body,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.detail || "This contract could not be extracted.");
      extractedContract = data;
      renderContractReview(data);
    } catch (error) {
      $("contract-file-note").textContent = error.message;
    } finally {
      $("extract-contract").disabled = false;
    }
  });
  $("apply-contract").addEventListener("click", () => {
    document
      .querySelectorAll("[data-contract-field]")
      .forEach((input) => {
        const target = extractedTargets[input.dataset.contractField];
        if (target && input.value) $(target).value = input.value;
      });
    if ($("buy-kind").value !== "dynamic") {
      $("buy-multiplier").value = "1";
    }
    kindChanged();
    $("contract-note").textContent =
      "Extracted values were copied into the form. Review them against the document before continuing.";
    $("rates-confirmed").checked = false;
    $("contract-review-note").textContent =
      "Values applied. The final checkbox is still required because extraction can be wrong.";
  });
  function renderContractReview(data) {
    const fields = data.fields || {};
    const rows = Object.entries(extractedFieldLabels).flatMap(([key, label]) => {
      const field = fields[key];
      if (!field) return [];
      const row = document.createElement("label");
      row.className = "contract-review-row";
      const labelEl = document.createElement("span");
      labelEl.textContent = label;
      const input = document.createElement("input");
      input.dataset.contractField = key;
      input.value = field.value || "";
      row.append(labelEl, input);
      const evidence = document.createElement("p");
      evidence.className = "contract-evidence";
      evidence.textContent = field.evidence
        ? `${field.confidence} confidence · ${field.evidence}`
        : `${field.confidence} confidence`;
      return [row, evidence];
    });
    $("contract-review-fields").replaceChildren(...rows);
    $("contract-review-note").textContent =
      rows.length > 0
        ? `${data.summary} Edit anything that looks wrong, then apply it to the form.`
        : `${data.summary} Enter the rates manually below.`;
    $("contract-file-note").textContent =
      `${data.filename}: extracted ${data.text_chars} characters.`;
    $("contract-review").hidden = false;
  }
  $("contract-plan").addEventListener("change", () => {
    const t = directory?.templates?.find(
      (t) =>
        t.supplier === $("supplier-template").value &&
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
            ? "Time-band contracts require a separate tariff schedule. Guided time-band planning is not supported yet; use the free chart only as a wholesale market reference."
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
      location.href = plannerLink();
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
    fetch("/api/markets").then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    }),
    fetch("/static/suppliers.json").then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    }),
  ]).then((results) => {
    if (results[0].status === "fulfilled") world = results[0].value.features;
    if (results[1].status === "fulfilled") markets = results[1].value;
    if (results[2].status === "fulfilled") directory = results[2].value;
    if (markets) {
      const locationParams = new URLSearchParams(location.search);
      map.setData(world, markets);
      if (locationParams.has("country")) map.restoreSelection(locationParams.get("country"), locationParams.get("zone"));
      const count = markets.countries.filter((c) => c.zones.some((z) => z.connected)).length;
      $("coverage-count").textContent = `${count} countries configured. Published availability is checked when selected.`;
    }
    if (!markets)
      $("map-status").textContent =
        "Price-area catalogue could not load. Reload to retry.";
    else if (!world.length)
      $("map-status").textContent =
        "Map outlines could not load. Use the location list.";
    else if (!directory)
      $("map-status").textContent =
        "Household tariff details could not load. Free wholesale prices are still available.";
  });
  // Keep old shared plan links working after introducing the landing page.
  const plan = new URLSearchParams(location.search).get("plan");
  if (plan && /^[0-9a-f-]{36}$/i.test(plan))
    location.replace(`/planner?plan=${encodeURIComponent(plan)}`);
})();
