/* Pure, deterministic timing advice. Prices are wholesale, never a bill estimate. */
"use strict";
function findChargeWindow(
  market,
  minutes,
  fromHour = 0,
  untilHour = 24,
  billing = 15,
  now = Date.now(),
) {
  if (market.status !== "available") return null;
  if (
    !Number.isInteger(minutes) ||
    minutes < 15 ||
    minutes > 720 ||
    minutes % 15 ||
    !Number.isInteger(fromHour) ||
    !Number.isInteger(untilHour) ||
    fromHour < 0 ||
    untilHour > 24 ||
    fromHour >= untilHour ||
    ![15, 60].includes(billing)
  )
    return null;
  const points = market.intervals;
  if (
    ![92, 96, 100].includes(points.length) ||
    points.some(
      (p, i) =>
        !Number.isFinite(p.price_eur_mwh) ||
        !Number.isFinite(Date.parse(p.start)) ||
        (i && Date.parse(p.start) - Date.parse(points[i - 1].start) !== 900000),
    )
  )
    return null;
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: market.timezone || "Europe/Brussels",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const rates = points.map((p, i) =>
    billing === 15
      ? p.price_eur_mwh
      : points
          .slice(i - (i % 4), i - (i % 4) + 4)
          .reduce((s, r) => s + r.price_eur_mwh, 0) / 4,
  );
  const length = minutes / 15;
  let best = null;
  for (let i = 0; i + length <= points.length; i++) {
    const start = Date.parse(points[i].start);
    if (start < now) continue;
    const slots = points.slice(i, i + length);
    if (
      slots.some((p) => {
        const h = Number(hour.format(new Date(p.start)));
        return h < fromHour || h >= untilHour;
      })
    )
      continue;
    const average =
      rates.slice(i, i + length).reduce((s, p) => s + p, 0) / length;
    if (!best || average < best.average)
      best = { start, end: start + minutes * 60000, average, index: i, length };
  }
  return best;
}
if (typeof module !== "undefined") module.exports = { findChargeWindow };
