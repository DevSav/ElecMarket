"use strict";
window.createEuropeMap = function (selectRegion) {
  const canvas = document.getElementById("globe"),
    ctx = canvas.getContext("2d");
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rad = Math.PI / 180,
    regionIds = { VLG: "flanders", WAL: "wallonia", BRU: "brussels" };
  let countries = [],
    regions = [],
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
    const supported = stage === 2 || name === "Belgium";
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
      ctx.fillStyle = active ? "#ffe44b" : supported ? "#a8d9a0" : "#e5eae0";
      ctx.fill(path, "evenodd");
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = active ? "#b9a020" : supported ? "#548663" : "#a9b9ab";
      ctx.lineWidth = active ? 1.6 : 1;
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
    const features = stage === 1 ? countries : regions;
    for (const f of features) if (f !== hovered) drawFeature(f);
    if (hovered && features.includes(hovered)) drawFeature(hovered, true);
    // Hover tests use unraised geometry, preventing flicker at the lifted edge.
    canvas.dataset.longitude = camera.lon.toFixed(3);
    canvas.dataset.latitude = camera.lat.toFixed(3);
    canvas.dataset.stage = String(stage);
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
      ? stage === 2
        ? { VLG: "Flanders", WAL: "Wallonia", BRU: "Brussels" }[
            f.properties.shapeISO
          ]
        : hit.name
      : stage === 2
        ? "Choose your region"
        : "Explore Europe";
    $("country-state").textContent = hit
      ? stage === 2 || hit.name === "Belgium"
        ? "Price data connected · click to continue"
        : "Coming later · no price data connected"
      : "Drag to explore · hover to discover";
    draw();
  }
  function select(hit) {
    if (!hit) return;
    if (stage === 2) selectRegion(regionIds[hit.feature.properties.shapeISO]);
    else if (hit.name === "Belgium") go(2);
    else
      $("map-status").textContent =
        `${hit.name} is not connected yet. Green countries have price data.`;
  }
  function go(next) {
    stage = next;
    hovered = null;
    pointer = null;
    target =
      stage === 1
        ? { lon: 12, lat: 53, zoom: 1.9 }
        : { lon: 4.65, lat: 50.55, zoom: 28 };
    $("map-status").textContent = "";
    $("country-name").textContent =
      stage === 1 ? "Explore Europe" : "Choose your region";
    $("country-state").textContent =
      stage === 1
        ? "Drag to explore · hover to discover"
        : "One wholesale zone · regional contract details";
    $("map-scale").textContent = stage === 1 ? "EUROPE / 01" : "BELGIUM / 02";
    $("location-title").innerHTML =
      stage === 1
        ? "Your energy.<br>Closer to <em>home.</em>"
        : "Belgium.<br>Make it <em>yours.</em>";
    $("location-copy").textContent =
      stage === 1
        ? "A better energy day starts where you live. Explore the map and choose a connected country."
        : "Choose your region on the map. We will find the relevant suppliers and remember your location.";
    $("back-europe").hidden = stage === 1;
    $("map-controls").hidden = stage === 2;
    const s = $("accessible-country");
    s.replaceChildren(
      new Option(stage === 1 ? "Choose a country" : "Choose a region", ""),
    );
    const features = stage === 1 ? countries : regions;
    for (const f of [...features].sort((a, b) =>
      (a.properties.name || a.properties.shapeName).localeCompare(
        b.properties.name || b.properties.shapeName,
      ),
    )) {
      const name =
        f.properties.name ||
        { VLG: "Flanders", WAL: "Wallonia", BRU: "Brussels" }[
          f.properties.shapeISO
        ];
      s.add(
        new Option(
          name +
            (stage === 1
              ? name === "Belgium"
                ? " · connected"
                : " · coming later"
              : ""),
          f.properties.name || f.properties.shapeISO,
        ),
      );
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
      if (pointer.moved && stage === 1) {
        hover(null);
        target.lon = clamp(pointer.lon - dx * 0.045, -2, 26);
        target.lat = clamp(
          pointer.lat + (e.pointerType === "touch" ? 0 : dy * 0.035),
          46,
          61,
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
    if (stage !== 1) return;
    const moves = {
      ArrowLeft: [-3, 0],
      ArrowRight: [3, 0],
      ArrowUp: [0, 2],
      ArrowDown: [0, -2],
    };
    if (moves[e.key]) {
      e.preventDefault();
      target.lon = clamp(target.lon + moves[e.key][0], -2, 26);
      target.lat = clamp(target.lat + moves[e.key][1], 46, 61);
      requestDraw();
    }
  });
  $("accessible-country").addEventListener("change", (e) => {
    const f = (stage === 1 ? countries : regions).find(
      (f) => (f.properties.name || f.properties.shapeISO) === e.target.value,
    );
    if (f) select({ feature: f, name: f.properties.name });
  });
  $("back-europe").addEventListener("click", () => go(1));
  $("reset-map").addEventListener("click", () => go(1));
  for (const [id, delta] of [
    ["zoom-in", 0.3],
    ["zoom-out", -0.3],
  ])
    $(id).addEventListener("click", () => {
      target.zoom = clamp(target.zoom + delta, 1.5, 2.8);
      requestDraw();
    });
  new ResizeObserver(resize).observe(canvas);
  return {
    go,
    resize,
    setData(world, regionData) {
      countries = world.filter(
        (f) =>
          f.properties.continent === "Europe" ||
          ["Turkey", "Cyprus"].includes(f.properties.name),
      );
      if (!countries.length)
        countries = [
          {
            properties: { name: "Belgium", continent: "Europe" },
            geometry: { type: "MultiPolygon", coordinates: [] },
          },
        ];
      regions = regionData.length
        ? regionData
        : Object.keys(regionIds).map((shapeISO) => ({
            properties: { shapeISO, shapeName: regionIds[shapeISO] },
            geometry: { type: "MultiPolygon", coordinates: [] },
          }));
      go(1);
      resize();
    },
  };
};
