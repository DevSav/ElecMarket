"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $("globe"),
    ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let world = [],
    regions = [],
    directory,
    stage = 0,
    selectedRegion = "flanders";
  let camera = { lon: 10, lat: 30, zoom: 1 },
    target = { ...camera },
    frame = 0,
    hitAreas = [],
    width = 0,
    height = 0;
  const regionIds = { VLG: "flanders", WAL: "wallonia", BRU: "brussels" };
  const radians = Math.PI / 180;
  function project([lon, lat]) {
    const a = (lon - camera.lon) * radians,
      b = lat * radians,
      tilt = camera.lat * radians;
    const x = Math.cos(b) * Math.sin(a),
      y =
        Math.sin(b) * Math.cos(tilt) -
        Math.cos(b) * Math.cos(a) * Math.sin(tilt);
    const z =
      Math.sin(b) * Math.sin(tilt) + Math.cos(b) * Math.cos(a) * Math.cos(tilt);
    // Orthographic projection of actual 3D sphere coordinates. Back hemisphere stays visible as a faint wireframe.
    const radius = Math.min(width, height) * 0.43 * camera.zoom;
    return [width / 2 + x * radius, height / 2 - y * radius, z];
  }
  function line(points, color, back = false) {
    ctx.beginPath();
    let pen = false;
    for (const point of points) {
      const [x, y, z] = project(point);
      if (z >= 0 !== !back) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  function geometry(feature, color, fill, action) {
    const polygons =
      feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;
    for (const polygon of polygons) {
      const path = new Path2D();
      let visible = true;
      for (const ring of polygon) {
        ring.forEach((p, i) => {
          const [x, y, z] = project(p);
          visible &&= z > 0;
          if (i) path.lineTo(x, y);
          else path.moveTo(x, y);
        });
        path.closePath();
      }
      if (fill && visible) {
        ctx.fillStyle = fill;
        ctx.fill(path, "evenodd");
      }
      for (const ring of polygon) {
        line(ring, color);
        if (stage === 0) line(ring, "#58776530", true);
      }
      if (visible && action) hitAreas.push({ path, action });
    }
  }
  function marker(label, point, action, small = false) {
    const [x, y, z] = project(point);
    if (z < 0 || x < 0 || x > width || y < 0 || y > height) return;
    ctx.font = `${small ? 11 : 13}px Segoe UI`;
    const w = ctx.measureText(label).width + 28;
    const path = new Path2D();
    path.roundRect(x - w / 2, y - 15, w, 30, 5);
    ctx.fillStyle = "#102e25";
    ctx.fill(path);
    ctx.strokeStyle = "#b3ef84";
    ctx.lineWidth = 1;
    ctx.stroke(path);
    ctx.fillStyle = "#d6f4ba";
    ctx.textAlign = "center";
    ctx.fillText(label, x, y + 4);
    hitAreas.push({ path, action });
  }
  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    hitAreas = [];
    if (stage < 2) {
      for (let lon = -180; lon < 180; lon += 15) {
        const p = [];
        for (let lat = -90; lat <= 90; lat += 3) p.push([lon, lat]);
        line(p, "#547b6140");
        line(p, "#36543f22", true);
      }
      for (let lat = -75; lat <= 75; lat += 15) {
        const p = [];
        for (let lon = -180; lon <= 180; lon += 3) p.push([lon, lat]);
        line(p, "#547b6140");
        line(p, "#36543f22", true);
      }
    }
    for (const f of world) {
      const be = f.properties.name === "Belgium";
      if (stage === 2 && be) continue;
      geometry(
        f,
        be ? "#b3ef84" : "#648b7399",
        be ? "#97e97b66" : null,
        stage === 0 && f.properties.continent === "Europe"
          ? () => go(1)
          : stage === 1 && be
            ? () => go(2)
            : null,
      );
    }
    if (stage === 2) {
      for (const f of regions) {
        geometry(f, "#bbef94", "#4f91534d", () =>
          chooseRegion(regionIds[f.properties.shapeISO]),
        );
      }
      marker("Flanders", [4.35, 51.08], () => chooseRegion("flanders"), true);
      marker("Wallonia", [5.05, 50.15], () => chooseRegion("wallonia"), true);
      marker("Brussels", [4.36, 50.84], () => chooseRegion("brussels"), true);
    } else if (stage === 1) marker("Belgium ↗", [4.5, 50.8], () => go(2));
    else marker("Europe ↗", [17, 50], () => go(1));
  }
  function animate() {
    frame = 0;
    let moving = false;
    for (const k of Object.keys(camera)) {
      const delta = target[k] - camera[k];
      if (Math.abs(delta) > 0.002) {
        camera[k] += delta * 0.11;
        moving = true;
      } else camera[k] = target[k];
    }
    draw();
    if (moving) frame = requestAnimationFrame(animate);
  }
  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  function button(text, action, primary = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    if (primary) b.className = "primary";
    b.addEventListener("click", action);
    return b;
  }
  function go(next) {
    stage = next;
    $("map-status").textContent = "";
    target =
      next === 0
        ? { lon: 10, lat: 30, zoom: 1 }
        : next === 1
          ? { lon: 12, lat: 51, zoom: 2.7 }
          : { lon: 4.65, lat: 50.55, zoom: 28 };
    $("location-title").textContent =
      next === 0
        ? "Good energy. Starts with you."
        : next === 1
          ? "Europe. Let’s start here."
          : "Belgium. Closer to home.";
    $("location-copy").textContent =
      next === 0
        ? "Choose a continent to explore our coverage."
        : next === 1
          ? "Belgian day-ahead prices are connected. Select Belgium to build your own energy plan."
          : "Choose your region for the relevant suppliers and contract information. Belgium shares one wholesale bidding zone.";
    $("map-options").replaceChildren(
      ...(next === 0
        ? [button("Explore Europe ↗", () => go(1), true)]
        : next === 1
          ? [button("Belgium · connected ↗", () => go(2), true)]
          : ["flanders", "wallonia", "brussels"].map((id) =>
              button(directory?.regions[id].label || id, () =>
                chooseRegion(id),
              ),
            )),
    );
    $("breadcrumbs").replaceChildren(
      ...(next > 0 ? [button("World", () => go(0))] : []),
      ...(next > 1 ? [button("/ Europe", () => go(1))] : []),
    );
    $("map-scale").textContent =
      next === 0
        ? "WORLD / EUROPE"
        : next === 1
          ? "EUROPE / BELGIUM"
          : "BELGIUM / THREE REGIONS";
    if (reduced) {
      camera = { ...target };
      draw();
    } else if (!frame) frame = requestAnimationFrame(animate);
    $("location-title").focus({ preventScroll: true });
  }
  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    const hit = [...hitAreas]
      .reverse()
      .find((h) =>
        ctx.isPointInPath(
          h.path,
          (e.clientX - r.left) * (canvas.width / width),
          (e.clientY - r.top) * (canvas.height / height),
          "evenodd",
        ),
      );
    if (hit) hit.action();
    else
      $("map-status").textContent =
        "Only Belgium is connected so far. Use the location buttons to continue.";
  });
  $("europe-button").addEventListener("click", () => go(1));
  new ResizeObserver(resize).observe(canvas);
  function chooseRegion(id) {
    if (!directory) {
      $("map-status").textContent =
        "Supplier information is still loading. Please try again shortly.";
      return;
    }
    selectedRegion = id;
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
    $("setup-title").focus();
    window.scrollTo(0, 0);
  }
  $("back-map").addEventListener("click", () => {
    $("setup").hidden = true;
    $("explore").hidden = false;
    go(2);
    resize();
  });
  function updatePlans() {
    const templates = directory.templates.filter(
      (t) => t.supplier === $("supplier").value,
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
    fetch("/static/world.json").then((r) => {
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
    if (results.some((r) => r.status === "rejected"))
      $("map-status").textContent =
        "Some location data could not load. Reload to retry; the location buttons remain available.";
    resize();
  });
  // Keep old shared plan links working after introducing the landing page.
  const plan = new URLSearchParams(location.search).get("plan");
  if (plan && /^[0-9a-f-]{36}$/i.test(plan))
    location.replace(`/planner?plan=${encodeURIComponent(plan)}`);
})();
