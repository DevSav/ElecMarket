"use strict";
const mapNavigation = {
  bounds(country) {
    if (!country)
      return {
        west: -2,
        east: 26,
        south: 46,
        north: 61,
        minZoom: 1.5,
        maxZoom: 2.8,
      };
    const play = Math.max(0.8, Math.min(3, 12 / country.zoom));
    return {
      west: country.center[0] - play,
      east: country.center[0] + play,
      south: country.center[1] - play * 0.65,
      north: country.center[1] + play * 0.65,
      minZoom: country.zoom * 0.85,
      maxZoom: country.zoom * 1.15,
    };
  },
  constrain(camera, country) {
    const b = this.bounds(country),
      clamp = (v, low, high) => Math.max(low, Math.min(high, v));
    return {
      lon: clamp(camera.lon, b.west, b.east),
      lat: clamp(camera.lat, b.south, b.north),
      zoom: clamp(camera.zoom, b.minZoom, b.maxZoom),
    };
  },
};
if (typeof module !== "undefined") module.exports = mapNavigation;
