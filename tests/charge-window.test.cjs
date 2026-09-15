const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  findChargeWindow: find,
} = require("../elecmarket/static/charge-window.js");
function day(start = "2026-09-11T00:00:00+02:00", count = 96) {
  return {
    status: "available",
    intervals: Array.from({ length: count }, (_, i) => ({
      start: new Date(Date.parse(start) + i * 900000).toISOString(),
      price_eur_mwh: 100,
    })),
  };
}
test("selects a contiguous negative-price window and excludes elapsed slots", () => {
  const m = day();
  m.intervals.slice(8, 12).forEach((p) => (p.price_eur_mwh = -100));
  assert.equal(find(m, 60, 0, 24, 15, 0).index, 8);
  assert.equal(
    find(m, 60, 0, 24, 15, Date.parse(m.intervals[12].start)).index,
    12,
  );
  assert.equal(find(m, 60, 0, 2, 15, Date.parse(m.intervals[12].start)), null);
});
test("hourly billing changes the best quarter-hour choice", () => {
  const m = day();
  m.intervals[1].price_eur_mwh = -200;
  m.intervals.slice(4, 8).forEach((p) => (p.price_eur_mwh = 0));
  assert.equal(find(m, 15, 0, 24, 15, 0).index, 1);
  assert.equal(find(m, 15, 0, 24, 60, 0).index, 4);
});
test("incomplete, invalid and unpublished curves cannot produce advice", () => {
  const m = day();
  m.status = "partial";
  assert.equal(find(m, 60), null);
  m.status = "available";
  m.intervals[4].price_eur_mwh = null;
  assert.equal(find(m, 60), null);
  assert.equal(find(day(), 61), null);
  assert.equal(find(day(), 60, 20, 8), null);
});
test("spring and autumn DST use elapsed duration and local availability", () => {
  for (const [start, count] of [
    ["2026-03-29T00:00:00+01:00", 92],
    ["2026-10-25T00:00:00+02:00", 100],
  ]) {
    const m = day(start, count),
      best = find(m, 240, 0, 6, 15, 0);
    assert.equal(best.end - best.start, 4 * 3600000);
    assert.equal(find(m, 360, 0, 5, 15, 0) !== null, count === 100);
  }
});

test("rolling windows span midnight and never rebase hourly settlement", () => {
  const m = day("2026-09-15T23:30:00+02:00", 8);
  m.window_kind = "rolling";
  m.expected_intervals = 8;
  m.intervals.forEach((p,i) => { p.price_eur_mwh = i < 2 ? -100 : 20; p.hourly_price_eur_mwh = i < 2 ? 50 : 20; });
  assert.equal(find(m, 60, 0, 24, 15, 0).index, 0);
  assert.equal(find(m, 60, 0, 24, 60, 0).index, 2);
  const now = Date.parse(m.intervals[0].start) + 60000;
  assert.equal(find(m, 15, 0, 24, 15, now).index, 1);
  m.expected_intervals = 9;
  assert.equal(find(m, 60, 0, 24, 15, 0), null);
});
