const { test } = require("node:test");
const assert = require("node:assert/strict");
const nav = require("../elecmarket/static/map-navigation.js");
const { countries } = require("../elecmarket/static/markets.json");

test("selected-country movement and zoom stay bounded for every supported country", () => {
  for (const country of countries) {
    const bounds = nav.bounds(country);
    const right = nav.constrain({ lon: 1000, lat: 1000, zoom: 1000 }, country);
    const left = nav.constrain(
      { lon: -1000, lat: -1000, zoom: -1000 },
      country,
    );
    assert.deepEqual(right, {
      lon: bounds.east,
      lat: bounds.north,
      zoom: bounds.maxZoom,
    });
    assert.deepEqual(left, {
      lon: bounds.west,
      lat: bounds.south,
      zoom: bounds.minZoom,
    });
    assert.ok(right.lon - left.lon <= 6);
    assert.ok(right.lat - left.lat <= 4);
    assert.deepEqual(
      nav.constrain(
        { lon: country.center[0], lat: country.center[1], zoom: country.zoom },
        country,
      ),
      { lon: country.center[0], lat: country.center[1], zoom: country.zoom },
    );
  }
});

test("returning to Europe restores the wider Europe movement limits", () => {
  assert.deepEqual(nav.constrain({ lon: 200, lat: -90, zoom: 30 }, null), {
    lon: 26,
    lat: 46,
    zoom: 2.8,
  });
});
