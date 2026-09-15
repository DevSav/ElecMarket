"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const time = (stamp) =>
    new Date(stamp).toLocaleTimeString("en-GB", {
      timeZone: market?.timezone || "Europe/Brussels",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "shortOffset",
    });
  const dateTime = (stamp) =>
    new Date(stamp).toLocaleDateString("en-GB", {
      timeZone: market?.timezone || "Europe/Brussels",
      day: "numeric", month: "short",
    }) + " " + time(stamp);
  let market = null;
  for (let h = 0; h < 24; h++)
    $("charge-from").add(new Option(`${String(h).padStart(2, "0")}:00`, h));
  for (let h = 1; h <= 24; h++)
    $("charge-until").add(
      new Option(
        h === 24 ? "End of day" : `${String(h).padStart(2, "0")}:00`,
        h,
      ),
    );
  $("charge-until").value = "24";
  for (const id of [
    "charge-duration",
    "charge-from",
    "charge-until",
    "charge-billing",
  ])
    $(id).addEventListener("change", render);
  function svgNode(tag, attrs = {}, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([key, value]) =>
      node.setAttribute(key, value),
    );
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function render() {
    if (!market) return;
    const minutes = Number($("charge-duration").value);
    const best = findChargeWindow(
      market,
      minutes,
      Number($("charge-from").value),
      Number($("charge-until").value),
      Number($("charge-billing").value),
    );
    $("quick-window").textContent = best
      ? `${dateTime(best.start)} – ${dateTime(best.end)}`
      : "No window fits yet.";
    $("window-detail").textContent = best
      ? `${minutes / 60} hours · ${(best.average / 1000).toFixed(4)} EUR/kWh average wholesale. Green shading marks your window.`
      : "Try a shorter duration, a wider availability range, or tomorrow once its prices are published.";
    const values = market.intervals.map((p) => p.price_eur_mwh / 1000);
    const low = Math.min(0, ...values),
      high = Math.max(0, ...values);
    const spread = high - low || 0.01;
    const y = (price) => 230 - ((price - low) / spread) * 180;
    const x = (i) => 68 + (i / values.length) * 840;
    const chart = svgNode("svg", {
      viewBox: "0 0 940 280",
      role: "group",
      "aria-label":
        "Price schedule on a 15-minute display grid. Use Tab to enter, then arrow keys to explore. Green marks the suggested charging window.",
    });
    for (const v of [...new Set([low, (low + high) / 2, high, 0])]) {
      chart.append(
        svgNode("line", {
          x1: 68,
          x2: 908,
          y1: y(v),
          y2: y(v),
          class: v === 0 ? "zero-line" : "grid-line",
        }),
      );
      chart.append(
        svgNode(
          "text",
          { x: 57, y: y(v) + 4, "text-anchor": "end", class: "axis-label" },
          v.toFixed(3),
        ),
      );
    }
    if (best)
      chart.append(
        svgNode("rect", {
          x: x(best.index),
          y: 35,
          width: (best.length / values.length) * 840,
          height: 205,
          rx: 5,
          class: "window-shade",
        }),
      );
    const path = values
      .map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)} L${x(i + 1)},${y(v)}`)
      .join(" ");
    chart.append(
      svgNode("path", {
        d: `${path} L908,${y(0)} L68,${y(0)} Z`,
        class: "price-area",
      }),
    );
    chart.append(svgNode("path", { d: path, class: "price-line" }));
    for (let i = 0; i < values.length; i += (market.window_kind === "rolling" ? 24 : 16))
      chart.append(
        svgNode(
          "text",
          { x: x(i), y: 263, class: "axis-label" },
          market.window_kind === "rolling" ? dateTime(market.intervals[i].start).replace(/ GMT.*$/, "") : time(market.intervals[i].start).split(" ")[0],
        ),
      );
    const cursor = svgNode("line", {
      x1: 68,
      x2: 68,
      y1: 35,
      y2: 240,
      class: "chart-cursor",
      visibility: "hidden",
    });
    chart.append(cursor);
    const targets = [];
    values.forEach((v, i) => {
      const label = `${dateTime(market.intervals[i].start)} · ${v.toFixed(4)} EUR/kWh wholesale`;
      const hit = svgNode("rect", {
        x: x(i),
        y: 30,
        width: 840 / values.length,
        height: 215,
        fill: "transparent",
        tabindex: i ? -1 : 0,
        role: "button",
        "aria-label": label,
        class: "chart-point",
      });
      const inspect = () => {
        $("quick-readout").textContent = label;
        cursor.setAttribute("x1", x(i));
        cursor.setAttribute("x2", x(i));
        cursor.setAttribute("visibility", "visible");
      };
      ["pointerenter", "focus", "click"].forEach((event) =>
        hit.addEventListener(event, inspect),
      );
      hit.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? values.length - 1
              : Math.max(
                  0,
                  Math.min(
                    values.length - 1,
                    i + (e.key === "ArrowRight" ? 1 : -1),
                  ),
                );
        hit.setAttribute("tabindex", -1);
        targets[next].setAttribute("tabindex", 0);
        targets[next].focus();
      });
      targets.push(hit);
      chart.append(hit);
    });
    $("quick-bars").replaceChildren(chart);
    $("price-stats").replaceChildren(
      ...[
        [market.window_kind === "rolling" ? "Horizon low" : "Day low", Math.min(...values)],
        [market.window_kind === "rolling" ? "Horizon average" : "Day average", values.reduce((a, b) => a + b, 0) / values.length],
        [market.window_kind === "rolling" ? "Horizon high" : "Day high", Math.max(...values)],
      ].map(([label, value]) => {
        const item = document.createElement("div"),
          name = document.createElement("span"),
          price = document.createElement("b");
        name.textContent = label;
        price.textContent = value.toFixed(4);
        item.append(name, price);
        return item;
      }),
    );
    $("price-rows").replaceChildren(
      ...market.intervals.map((p, i) => {
        const row = document.createElement("tr");
        [dateTime(p.start), values[i].toFixed(4)].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        });
        return row;
      }),
    );
  }
  // Re-evaluate elapsed slots when a tab stays open; never recommend a past start.
  setInterval(() => {
    if (market && !document.hidden && !$("setup").hidden) render();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && market) render();
  });
  window.freeView = {
    clear() {
      market = null;
      $("free-content").hidden = true;
    },
    show(data) {
      market = data;
      $("free-content").hidden = false;
      $("quick-readout").textContent =
        "Hover, tap or focus a point to inspect. On a narrow screen, swipe the chart sideways.";
      render();
    },
  };
})();
