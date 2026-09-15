"use strict";
(() => {
  const route = new URLSearchParams(location.search);
  const returnCountry = route.get("country") || "BE", returnZone = route.get("zone") || "BE";
  for (const link of document.querySelectorAll(".map-return")) link.href = `/?country=${encodeURIComponent(returnCountry)}&zone=${encodeURIComponent(returnZone)}`;
  const node = (tag, text, attrs = {}) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const panels = ["Your contract", "Your equipment", "Your connection", "Review & plan"].map((title, i) => {
    const panel = node("section", null, {class: "setup-panel", "aria-label": title});
    panel.append(node("p", `0${i + 1} / MADE AROUND YOU`, {class: "eyebrow"}), node("h3", title));
    return panel;
  });
  const groups = [...form.children].filter(el => el.tagName === "FIELDSET");
  const identity = form.querySelector(".contract-identity");
  panels[0].append(identity, groups[5]);
  panels[1].append(groups[3], groups[4], groups[2]);
  panels[2].append(groups[0], groups[1]);
  const navigation = node("nav", null, {class: "setup-steps", "aria-label": "Personal plan setup"});
  const back = node("button", "Back", {type: "button", class: "text-button"});
  const next = node("button", "Continue", {type: "button", class: "primary"});
  const progress = node("p", "", {class: "hint", "aria-live": "polite"});
  const footer = node("div", null, {class: "setup-navigation"}); footer.append(back, next);
  const submit = $("plan-button");
  form.querySelector(".quick-plan").remove();
  panels[3].append(node("p", "Check your contract, equipment and assumptions. You can revisit any step without losing your changes."));
  const review = node("dl", null, {class: "setup-summary"}); panels[3].append(review);
  const confirm = node("input", null, {id: "setup-confirmed", type: "checkbox", required: ""});
  const confirmLabel = node("label", null, {class: "review-confirm"});
  confirmLabel.append(confirm, document.createTextNode(" I reviewed the rates, power limits and profile assumptions for this plan."));
  panels[3].append(confirmLabel, submit);
  let step = 0;
  const tabs = panels.map((panel, i) => {
    const tab = node("button", `${i + 1}. ${panel.getAttribute("aria-label")}`, {type: "button"});
    tab.addEventListener("click", () => showStep(i)); navigation.append(tab); return tab;
  });
  form.prepend(navigation, progress, ...panels, footer);
  function showStep(index) {
    step = index;
    panels.forEach((panel, i) => { panel.hidden = i !== step; tabs[i].setAttribute("aria-current", i === step ? "step" : "false"); });
    back.hidden = step === 0; next.hidden = step === 3;
    progress.textContent = `Step ${step + 1} of 4. Your equipment determines which details you need.`;
    summary();
  }
  back.addEventListener("click", () => showStep(step - 1));
  next.addEventListener("click", () => {
    const invalid = [...panels[step].querySelectorAll("input,select")].find(el => !el.disabled && !el.checkValidity());
    if (invalid) { invalid.reportValidity(); return; }
    showStep(Math.min(3, step + 1));
  });
  form.addEventListener("invalid", event => {
    const index = panels.findIndex(panel => panel.contains(event.target));
    if (index >= 0) showStep(index);
  }, true);

  // Documents stay in this tab; only reviewed tariff fields enter the saved home setup.
  const upload = node("section", null, {class: "contract-drop"});
  upload.append(node("h3", "Start with your contract."), node("p", "Upload your tariff card. We find the details; you check the highlighted evidence."));
  const file = node("input", null, {type: "file", accept: ".pdf,.txt,.png,.jpg,.jpeg", id: "personal-contract-file"});
  const fileLabel = node("label", "Electricity contract (up to 5 MB)", {for: file.id});
  const assisted = node("input", null, {type: "checkbox", id: "assisted-reader"});
  const assistLabel = node("label", null, {class: "review-confirm"});
  assistLabel.append(assisted, document.createTextNode(" Use OpenAI to read this document, including scanned pages. I consent to sending this upload for extraction."));
  const capability = node("p", "Local reading: text PDF or TXT. Assisted reading checks availability below.", {class: "hint"});
  const uploadStatus = node("p", "Your uploaded document is not saved by ElecMarket.", {role: "status", "aria-live": "polite"});
  const read = node("button", "Read my contract", {type: "button", class: "primary"});
  const candidates = node("div", null, {class: "contract-candidates"});
  const apply = node("button", "Apply selected details", {type: "button", class: "primary"}); apply.hidden = true;
  upload.append(fileLabel, file, assistLabel, capability, read, uploadStatus, candidates, apply);
  panels[0].prepend(upload);
  assisted.disabled = true;
  fetch("/api/contracts/capabilities").then(r => r.json()).then(data => {
    assisted.disabled = !data.assisted;
    capability.textContent = data.assisted
      ? "Local reading needs selectable text. Assisted reading supports PDF scans, photos and multilingual documents; every extracted value needs review."
      : "Local PDF/TXT reading is ready. Scans and assisted multilingual reading need a provider key and model configured on the server.";
  }).catch(() => { capability.textContent = "Could not check assisted reading. Local PDF/TXT reading is still available."; });
  const mapping = {
    supplier: ["contract-supplier", "Supplier"], plan_name: ["contract-plan-name", "Plan"], contract_month: ["contract-start", "Contract month"],
    buy_kind: ["tariff", "Buying type"], buy_interval: ["import-interval", "Buying interval (minutes)"],
    buy_rate: ["import-price", "Buying rate / dynamic adder (EUR/kWh)"], buy_multiplier: ["import-multiplier", "Buying multiplier"],
    sell_kind: ["export-kind", "Export type"], sell_rate: ["export-price", "Fixed export rate (EUR/kWh)"],
    sell_multiplier: ["export-multiplier", "Export multiplier"], sell_adder: ["export-adder", "Export adder (EUR/kWh)"], sell_interval: ["export-interval", "Export interval (minutes)"],
  };
  for (const id of ["import-price", "export-price", "import-multiplier", "export-multiplier", "export-adder"]) $(id).step = "any";
  let candidateInputs = [], reading = 0;
  file.addEventListener("change", () => { reading++; candidates.replaceChildren(); apply.hidden = true; read.disabled = false; });
  read.addEventListener("click", async () => {
    const selected = file.files[0]; if (!selected) { uploadStatus.textContent = "Choose a document first."; return; }
    if (selected.size > 5000000) { uploadStatus.textContent = "Choose a document no larger than 5 MB."; return; }
    const version = ++reading; read.disabled = true; apply.hidden = true; candidates.replaceChildren();
    uploadStatus.textContent = "Reading your contract. This can take a minute for scanned pages…";
    try {
      const body = new FormData(); body.append("file", selected); body.append("assisted", assisted.checked); body.append("consent", assisted.checked);
      const response = await fetch("/api/contracts/extract", {method: "POST", body});
      const data = await response.json();
      if (version !== reading) return;
      if (!response.ok) throw Error(typeof data.detail === "string" ? data.detail : "The document could not be read.");
      candidateInputs = [];
      if (data.fields.buy_rate && !data.fields.buy_kind) {
        data.fields.buy_kind = {value: "", evidence: "Buying type could not be established. Confirm whether this is a fixed daily rate or a dynamic day-ahead formula before applying the rate."};
      }
      for (const [key, field] of Object.entries(data.fields)) {
        if (!mapping[key]) continue;
        const [target, title] = mapping[key], source = $(target);
        const row = node("div", null, {class: "candidate"});
        const use = node("input", null, {type: "checkbox", "aria-label": `Use ${title}`}); use.checked = true;
        const label = node("label", title);
        const input = source.cloneNode(true); input.id = `draft-${key}`; input.removeAttribute("required"); input.disabled = false;
        input.value = field.value; label.htmlFor = input.id;
        row.append(use, label, input, node("p", field.evidence, {class: "hint"})); candidates.append(row);
        candidateInputs.push({input, use, target});
      }
      uploadStatus.textContent = [data.summary, ...(data.warnings || [])].join(" ");
      apply.hidden = !candidateInputs.length;
    } catch (e) { if (version === reading) uploadStatus.textContent = e.message; }
    finally { if (version === reading) read.disabled = false; }
  });
  apply.addEventListener("click", () => {
    for (const {input, use} of candidateInputs) if (use.checked && (!input.value || !input.checkValidity())) {
      uploadStatus.textContent = "Correct or deselect the incomplete candidate before applying."; input.focus(); return;
    }
    for (const {input, use, target} of candidateInputs) if (use.checked) $(target).value = input.value;
    $("rate-valid-until").value = "";
    $("rate-source").value = "User-reviewed contract extraction";
    form.dispatchEvent(new Event("change", {bubbles: true}));
    uploadStatus.textContent = "Selected details applied below. Confirm final taxes, network charges and the tariff type before planning.";
  });

  function field(parent, title, id, type, value, attrs = {}) {
    const label = node("label", title), input = node(type === "select" ? "select" : "input", null, {id, ...attrs});
    if (type !== "select") input.type = type;
    input.value = value; label.append(input); parent.append(label); fields.push(input); return input;
  }
  const connection = node("div", null, {class: "helper-card"});
  connection.append(node("h3", "Know your connection in amps?"), node("p", "Use the connection type and main fuse rating from your meter or installer. You can also enter the planning limit directly in kW.", {class: "hint"}));
  const wiring = field(connection, "Connection", "connection-wiring", "select", "manual");
  for (const [v,t] of [["manual", "I know my kW limit"], ["single230", "Single phase · 230 V"], ["three400", "Three phase · 400 V"], ["three230", "Three phase · 230 V"]]) wiring.add(new Option(t,v));
  const amps = field(connection, "Main fuse (A per phase)", "connection-amps", "number", 40, {min: 1, max: 250, step: 1});
  const capacity = node("p", "", {role: "status", class: "hint"}); connection.append(capacity);
  groups[0].prepend(connection);
  function updateConnection(replace) {
    amps.disabled = wiring.value === "manual";
    const factor = {single230: 230, three400: Math.sqrt(3)*400, three230: Math.sqrt(3)*230}[wiring.value];
    const limit = Math.floor(factor*Number(amps.value))/1000;
    if (factor && replace && Number.isFinite(limit)) $("grid").value = limit;
    $("grid").step = "any";
    if (factor) $("grid").max = Math.min(100, limit); else $("grid").max = 100;
    capacity.textContent = factor ? `Nominal total: ${limit.toFixed(2)} kW. You may choose a lower planning limit. This planner limits total power; it does not certify per-phase loading or control a charger.` : "Enter your confirmed usable power limit below.";
  }
  const evHelper = node("div", null, {class: "helper-card"});
  const evMode = field(evHelper, "How would you like to specify charging?", "ev-input-mode", "select", "energy");
  evMode.add(new Option("Energy to add (kWh)", "energy")); evMode.add(new Option("Current and target battery percentage", "percentage"));
  field(evHelper, "Car / variant", "ev-model-name", "text", "My electric car", {maxlength: 100});
  const percentages = node("div", null, {class: "two"});
  field(percentages, "Usable battery capacity (kWh)", "ev-capacity", "number", 60, {min: 1, max: 250, step: 0.1});
  field(percentages, "Current charge (%)", "ev-current", "number", 40, {min: 0, max: 100});
  field(percentages, "Ready with (%)", "ev-target", "number", 80, {min: 0, max: 100});
  evHelper.append(percentages, node("p", "Use your vehicle's usable capacity and your charger's configured limit. Arrival and departure refer to the selected day.", {class: "hint"}));
  $("ev-fields").prepend(evHelper);
  function updateEv() {
    const percentage = evMode.value === "percentage";
    percentages.hidden = !percentage;
    for (const el of percentages.querySelectorAll("input")) el.disabled = !percentage || !checked("ev-enabled");
    $("ev-energy").readOnly = percentage;
    if (percentage) $("ev-energy").value = Math.max(0, number("ev-capacity")*(number("ev-target")-number("ev-current"))/100).toFixed(2);
    $("ev-target").setCustomValidity(percentage && number("ev-target") < number("ev-current") ? "Target must be at least current charge." : "");
  }
  const baseHousehold = household;
  household = function () {
    const h = baseHousehold();
    if (wiring.value !== "manual") h.connection = {wiring: wiring.value, amps: number("connection-amps")};
    h.ev.model = $("ev-model-name").value;
    if (checked("ev-enabled") && evMode.value === "percentage") Object.assign(h.ev, {capacity_kwh: number("ev-capacity"), initial_pct: number("ev-current"), target_pct: number("ev-target")});
    return h;
  };
  function summary() {
    const lines = [
      ["Contract", `${$("contract-supplier").value} · ${$("contract-plan-name").value}`],
      ["Buying", $("tariff").value === "dynamic" ? `Wholesale × ${$("import-multiplier").value} + ${$("import-price").value} EUR/kWh` : `${$("import-price").value} EUR/kWh fixed`],
      ["Solar", checked("solar-enabled") ? `${$("solar").value} kWp · export limit ${$("export-limit").value} kW` : "No solar"],
      ["Battery", checked("battery-enabled") ? `${$("capacity").value} kWh · ${$("power").value} kW · reserve ${$("reserve").value}%` : "No home battery"],
      ["EV", checked("ev-enabled") ? `${$("ev-energy").value} kWh added · charger ${$("ev-power").value} kW` : "No EV charging"],
      ["Connection limit", `${$("grid").value} kW shared by home, EV and battery`],
      ["Profiles", imported ? `Imported: ${imported.source_name}` : "Illustrative household and solar profiles. Costs are scenario estimates, not a forecast of your bill."],
      ["Planning horizon", "The complete selected day. Choose tomorrow for next-day advice; today's or historical schedules include elapsed periods. Charge states refer to the start of that day."],
      ["Price availability", marketDay?.status === "available" ? "Complete published prices available" : "Waiting for a complete published day; planning remains disabled"],
    ];
    review.replaceChildren(...lines.flatMap(([label,value]) => [node("dt", label), node("dd", value)]));
  }
  form.addEventListener("change", event => {
    if (event.target !== confirm) confirm.checked = false;
    updateConnection(["connection-wiring", "connection-amps"].includes(event.target.id)); updateEv(); summary();
    // Persist the derived values after the helpers run, rather than stale pre-conversion values.
    try {
      const saved = Object.fromEntries(fields.map(el => [el.id, el.type === "checkbox" ? el.checked : el.value]));
      saved.goal = form.querySelector("input[name=goal]:checked").value;
      localStorage.setItem("elecmarket-home-v1", JSON.stringify(saved));
    } catch {}
  });
  // Restore only the new equipment fields; existing app.js restores the rest.
  try {
    const saved = JSON.parse(localStorage.getItem("elecmarket-home-v1") || "{}");
    for (const id of ["connection-wiring", "connection-amps", "ev-input-mode", "ev-model-name", "ev-capacity", "ev-current", "ev-target"])
      if (saved[id] !== undefined) $(id).value = saved[id];
  } catch {}
  sync(); updateConnection(false); updateEv(); showStep(0);
})();
