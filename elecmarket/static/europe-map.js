"use strict";
window.createEuropeMap = function (selectZone) {
  const canvas = document.getElementById("globe"),
    ctx = canvas.getContext("2d");
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rad = Math.PI / 180;
  let catalogue = [],
    selectedCountry = null;
  const countryInfo = (name) => catalogue.find((c) => c.name === name);
  let countries = [],
    hits = [],
    stage = 1,
    hovered = null,
    pointer = null,
    width = 0,
    height = 0,
    dpr = 1,
    frame = 0;
  let camera = { lon: 12, lat: 53, zoom: 1.9 },
    target = { ...camera };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function project([lon, lat]) {
    const a = (lon - camera.lon) * rad,
      b = lat * rad,
      t = camera.lat * rad;
    const r = Math.min(width, height) * 0.43 * camera.zoom;
    return [
      width / 2 + Math.cos(b) * Math.sin(a) * r,
      height / 2 -
        (Math.sin(b) * Math.cos(t) - Math.cos(b) * Math.cos(a) * Math.sin(t)) *
          r,
      Math.sin(b) * Math.sin(t) + Math.cos(b) * Math.cos(a) * Math.cos(t),
    ];
  }
  function line(points, color) {
    ctx.beginPath();
    let pen = false;
    for (const p of points) {
      const [x, y, z] = project(p);
      if (z < 0) {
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
  function polygons(feature) {
    return feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  }
  function drawFeature(feature, active = false) {
    const name = feature.properties.name || feature.properties.shapeName;
    const info = countryInfo(name);
    const supported = info?.zones.some((z) => z.connected);
    const partial = supported && info.zones.some((z) => !z.connected);
    const selected = stage === 2 && name === selectedCountry?.name;
    for (const polygon of polygons(feature)) {
      const path = new Path2D();
      let visible = true,
        minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const ring of polygon) {
        ring.forEach((p, i) => {
          const [x, y, z] = project(p);
          visible &&= z >= 0;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
          if (i) path.lineTo(x, y);
          else path.moveTo(x, y);
        });
        path.closePath();
      }
      if (!visible) {
        for (const ring of polygon) line(ring, "#b1c0b5");
        continue;
      }
      if (maxX < 0 || minX > width || maxY < 0 || minY > height) continue;
      hits.push({ path, feature, name });
      ctx.save();
      if (active) {
        const x = (minX + maxX) / 2,
          y = (minY + maxY) / 2;
        ctx.translate(x, y - (reduced ? 0 : 5));
        ctx.scale(reduced ? 1 : 1.025, reduced ? 1 : 1.025);
        ctx.translate(-x, -y);
        ctx.shadowColor = "#5b65483d";
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 7;
      }
      ctx.fillStyle = selected
        ? active
          ? "#1f7a43"
          : "#2f8f50"
        : active
          ? "#6ecb88"
        : supported
          ? partial
            ? "#d3e6cf"
            : "#a8d9a0"
          : "#e5eae0";
      ctx.fill(path, "evenodd");
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = selected
        ? "#165b33"
        : active
          ? "#237844"
          : supported
            ? "#548663"
            : "#a9b9ab";
      ctx.lineWidth = selected || active ? 1.6 : 1;
      ctx.stroke(path);
      ctx.restore();
    }
  }
  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    hits = [];
    if (stage === 1) {
      for (let lon = -180; lon < 180; lon += 10) {
        const p = [];
        for (let lat = 25; lat <= 90; lat += 2) p.push([lon, lat]);
        line(p, "#dae1d5");
      }
      for (let lat = 30; lat <= 80; lat += 10) {
        const p = [];
        for (let lon = -180; lon <= 180; lon += 2) p.push([lon, lat]);
        line(p, "#dae1d5");
      }
    }
    const features = countries;
    for (const f of features) if (f !== hovered) drawFeature(f);
    if (hovered && features.includes(hovered)) drawFeature(hovered, true);
    if (stage === 2 && selectedCountry) {
      for (const zone of selectedCountry.zones.length > 1
        ? selectedCountry.zones
        : []) {
        const [x, y] = project(zone.center);
        const path = new Path2D();
        path.arc(x, y, 18, 0, Math.PI * 2);
        ctx.fillStyle = zone.connected ? "#358553" : "#e8ece5";
        ctx.fill(path);
        ctx.strokeStyle = "#77927c";
        ctx.stroke(path);
        ctx.font = "600 11px Segoe UI";
        ctx.textAlign = "center";
        ctx.fillStyle = zone.connected ? "white" : "#52675a";
        const short = zone.code.replace("IT-", "");
        ctx.fillText(short.length > 5 ? short.slice(0, 3) : short, x, y + 4);
        hits.push({ path, feature: zone, name: zone.code, zone });
      }
    }
    // Hover tests use unraised geometry, preventing flicker at the lifted edge.
    canvas.dataset.longitude = camera.lon.toFixed(3);
    canvas.dataset.latitude = camera.lat.toFixed(3);
    canvas.dataset.stage = String(stage);
    canvas.dataset.country = selectedCountry?.code || "";
    canvas.dataset.visibleCountries = [
      ...new Set(hits.filter((h) => !h.zone).map((h) => h.name)),
    ].join(",");
  }
  function animate() {
    frame = 0;
    let moving = false;
    for (const k of Object.keys(camera)) {
      const delta = target[k] - camera[k];
      if (Math.abs(delta) > 0.002) {
        camera[k] += delta * 0.16;
        moving = true;
      } else camera[k] = target[k];
    }
    draw();
    if (moving) frame = requestAnimationFrame(animate);
  }
  function requestDraw() {
    if (reduced) {
      camera = { ...target };
      draw();
    } else if (!frame) frame = requestAnimationFrame(animate);
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    width = r.width;
    height = r.height;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  function hitAt(e) {
    if (!ctx) return null;
    const r = canvas.getBoundingClientRect();
    return [...hits]
      .reverse()
      .find((h) =>
        ctx.isPointInPath(
          h.path,
          (e.clientX - r.left) * dpr,
          (e.clientY - r.top) * dpr,
          "evenodd",
        ),
      );
  }
  function hover(hit) {
    const f = hit?.feature || null;
    if (f === hovered) return;
    hovered = f;
    canvas.dataset.hover = hit?.name || "";
    $("country-name").textContent = hit
      ? hit.zone
        ? `${hit.zone.code} / ${hit.zone.label}`
        : hit.name
      : stage === 2
        ? "Choose your price area"
        : "Explore Europe";
    const info = hit && countryInfo(hit.name);
    $("country-state").textContent = hit?.zone
      ? hit.zone.connected
        ? "Price data connected - click to continue"
        : "This price area is not connected yet"
      : info
        ? info.zones.some((z) => !z.connected)
          ? "Partial coverage - choose a connected price area"
          : info.zones.length > 1
            ? "Multiple wholesale price areas - click to choose"
            : "One wholesale price area - click to see prices"
        : "No price feed connected yet";
    if (stage === 2 && !hit?.zone)
      $("country-state").textContent = info
        ? info.zones.some((z) => z.connected)
          ? "Click to switch to this country"
          : "No price feed connected yet"
        : "No price feed connected yet";
    draw();
  }
  function select(hit) {
    if (!hit) return;
    if (hit.zone) {
      if (hit.zone.connected) selectZone(selectedCountry, hit.zone);
      else
        $("map-status").textContent =
          `${hit.zone.code} is not connected yet. We never substitute a neighbouring area's prices.`;
      return;
    }
    const info = countryInfo(hit.name);
    if (!info) {
      $("map-status").textContent = `${hit.name} is not connected yet.`;
      return;
    }
    if (!info.zones.some((z) => z.connected)) {
      $("map-status").textContent = `${hit.name} is not connected yet.`;
      return;
    }
    selectedCountry = info;
    go(2);
    if (info.zones.length === 1) selectZone(info, info.zones[0]);
  }
  function go(next) {
    stage = next === 2 && selectedCountry ? 2 : 1;
    if (stage === 1) {
      selectedCountry = null;
      document.dispatchEvent(new Event("marketselectionreset"));
    }
    $("explore").classList.toggle("country-locked", stage === 2);
    hovered = null;
    pointer = null;
    target =
      stage === 1
        ? { lon: 12, lat: 53, zoom: 1.9 }
        : {
            lon: selectedCountry.center[0],
            lat: selectedCountry.center[1],
            zoom: selectedCountry.zoom,
          };
    $("map-status").textContent = "";
    $("country-name").textContent =
      stage === 1
        ? "Explore Europe"
        : selectedCountry.zones.length > 1
          ? "Choose your price area"
          : selectedCountry.name;
    $("country-state").textContent =
      stage === 1
        ? "Drag to explore / hover to discover"
        : "A little room to explore. Country selection stays locked.";
    $("map-scale").textContent =
      stage === 1 ? "EUROPE / 01" : `${selectedCountry.code} / PRICE AREAS`;
    $("location-title").replaceChildren();
    if (stage === 1)
      $("location-title").innerHTML =
        "Your energy.<br>Closer to <em>home.</em>";
    else
      $("location-title").textContent =
        `${selectedCountry.name}. Your energy, here.`;
    $("location-copy").textContent =
      stage === 1
        ? "Choose a connected country to see published wholesale prices. Only countries with multiple price areas need another selection."
        : selectedCountry.zones.length > 1
          ? "Choose the bidding zone shown on your contract. Markers locate price areas, not precise boundaries."
          : "One wholesale price area. Your published prices are below. Nearby countries stay visible for context.";
    $("back-europe").hidden = stage === 1;
    $("map-controls").hidden = false;
    $("reset-map").setAttribute(
      "aria-label",
      stage === 1 ? "Reset Europe view" : "Recenter selected country",
    );
    canvas.setAttribute(
      "aria-label",
      stage === 1
        ? "Europe map. Drag or use arrow keys to explore. Select a connected country, or use the location list."
        : `${selectedCountry.name} and neighbouring countries. Drag or use arrow keys for bounded movement. Select another visible connected country or use Back to Europe for the full map.`,
    );
    $("zone-choices").hidden =
      stage === 1 || selectedCountry.zones.length === 1;
    $("accessible-country").closest("details").hidden =
      stage === 2 && selectedCountry.zones.length === 1;
    $("zone-choices").replaceChildren();
    const selector = $("accessible-country");
    selector.replaceChildren(
      new Option(stage === 1 ? "Choose a country" : "Choose a price area", ""),
    );
    if (stage === 1) {
      for (const f of [...countries].sort((a, b) =>
        a.properties.name.localeCompare(b.properties.name),
      )) {
        const info = countryInfo(f.properties.name);
        const state = !info
          ? "coming later"
          : info.zones.some((z) => !z.connected)
            ? "partial coverage"
            : "connected";
        selector.add(
          new Option(`${f.properties.name} / ${state}`, f.properties.name),
        );
      }
    } else {
      for (const z of selectedCountry.zones) {
        const label = `${z.code} / ${z.label}${z.connected ? "" : " / not connected"}`;
        const option = new Option(label, z.code);
        option.disabled = !z.connected;
        selector.add(option);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.disabled = !z.connected;
        button.addEventListener("click", () => select({ zone: z }));
        $("zone-choices").append(button);
      }
    }
    requestDraw();
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    pointer = {
      x: e.clientX,
      y: e.clientY,
      lon: camera.lon,
      lat: camera.lat,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pointer) {
      const dx = e.clientX - pointer.x,
        dy = e.clientY - pointer.y;
      if (Math.hypot(dx, dy) > 5) pointer.moved = true;
      if (pointer.moved) {
        hover(null);
        const speed = stage === 1 ? 0.045 : 0.08 / selectedCountry.zoom;
        target = mapNavigation.constrain(
          {
            ...target,
            lon: pointer.lon - dx * speed,
            lat: pointer.lat + (e.pointerType === "touch" ? 0 : dy * speed),
          },
          stage === 2 ? selectedCountry : null,
        );
        requestDraw();
      }
    } else hover(hitAt(e));
  });
  canvas.addEventListener("pointerup", (e) => {
    const moved = pointer?.moved;
    pointer = null;
    canvas.classList.remove("dragging");
    if (canvas.hasPointerCapture(e.pointerId))
      canvas.releasePointerCapture(e.pointerId);
    if (!moved) select(hitAt(e));
  });
  canvas.addEventListener("pointercancel", () => {
    pointer = null;
    canvas.classList.remove("dragging");
  });
  canvas.addEventListener("pointerleave", () => {
    if (!pointer) hover(null);
  });
  canvas.addEventListener("keydown", (e) => {
    const moves = {
      ArrowLeft: [-3, 0],
      ArrowRight: [3, 0],
      ArrowUp: [0, 2],
      ArrowDown: [0, -2],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const speed = stage === 1 ? 1 : 1 / selectedCountry.zoom;
      target = mapNavigation.constrain(
        {
          ...target,
          lon: target.lon + moves[e.key][0] * speed,
          lat: target.lat + moves[e.key][1] * speed,
        },
        stage === 2 ? selectedCountry : null,
      );
      requestDraw();
    }
  });
  $("accessible-country").addEventListener("change", (e) => {
    if (stage === 2) {
      const zone = selectedCountry.zones.find((z) => z.code === e.target.value);
      if (zone) select({ zone });
    } else {
      const f = countries.find((f) => f.properties.name === e.target.value);
      if (f) select({ feature: f, name: f.properties.name });
    }
  });
  $("back-europe").addEventListener("click", () => go(1));
  $("reset-map").addEventListener("click", () => go(stage));
  for (const [id, delta] of [
    ["zoom-in", 0.3],
    ["zoom-out", -0.3],
  ])
    $(id).addEventListener("click", () => {
      target = mapNavigation.constrain(
        {
          ...target,
          zoom:
            target.zoom + delta * (stage === 1 ? 1 : selectedCountry.zoom / 3),
        },
        stage === 2 ? selectedCountry : null,
      );
      requestDraw();
    });
  new ResizeObserver(resize).observe(canvas);
  return {
    go,
    resize,
    restoreSelection(code, zoneCode) {
      const country = catalogue.find(c => c.code === code);
      if (!country) return;
      select({name: country.name});
      if (country.zones.length > 1) {
        const zone = country.zones.find(z => z.code === zoneCode && z.connected);
        if (zone) select({zone});
      }
    },
    setData(world, marketData) {
      catalogue = marketData.countries;
      countries = world.length
        ? world.filter((feature) => feature.properties.name !== "Russia")
        : catalogue.map((c) => ({
            properties: { name: c.name },
            geometry: { type: "MultiPolygon", coordinates: [] },
          }));
      go(1);
      resize();
    },
  };
};
