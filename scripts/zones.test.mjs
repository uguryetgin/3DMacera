import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ZONES } from "../src/config.js";
import { EIC, PARTNERS, TRADE_ONLY } from "./lib/entsoe.mjs";

const zones = Object.values(ZONES);
const added = ["AL", "BA", "CY", "GE", "LU", "MD", "ME", "MK", "MT", "RS", "UA", "XK"];

test("Balkan ülkeleri, Moldova, Kıbrıs, Lüksemburg, Gürcistan, Ukrayna ve Malta haritadadır", () => {
  assert.deepEqual(added.filter((zone) => !zones.includes(zone)), []);
  assert.equal(new Set(zones).size, zones.length);
});

test("ENTSO-E'den gelen her ülkenin alan kodu ve komşu listesi vardır; aynı sınır iki ülkede de sayılır", () => {
  const own = zones.filter((zone) => !["TR", "GB", "DK"].includes(zone));
  for (const zone of own) {
    assert.ok(EIC[zone], zone);
    assert.ok(Array.isArray(PARTNERS[zone]), zone);
    for (const partner of PARTNERS[zone]) {
      assert.ok(EIC[partner], `${zone}-${partner}`);
      if (own.includes(partner)) assert.ok(PARTNERS[partner].includes(zone), `${partner}-${zone}`);
    }
  }
  for (const zone of TRADE_ONLY) assert.ok(PARTNERS[zone].length > 0, zone);
});

test("Kırım Ukrayna'nın sınırları içindedir", () => {
  const geo = JSON.parse(readFileSync(new URL("../public/geo/countries.json", import.meta.url)));
  const points = geo.zones.features.find((f) => f.properties.id === "UA").geometry.coordinates.flat(2);
  assert.ok(points.some(([lon, lat]) => lon > 33 && lon < 35 && lat < 44.7));
});

test("Her ülkenin sınırı ve bayrağı vardır", () => {
  const geo = JSON.parse(readFileSync(new URL("../public/geo/countries.json", import.meta.url)));
  assert.deepEqual(geo.zones.features.map((f) => f.properties.id).sort(), [...zones].sort());
  for (const f of geo.zones.features) assert.ok(f.geometry.coordinates.length > 0, f.properties.id);
  assert.deepEqual(zones.filter((zone) => !existsSync(new URL(`../public/flags/${zone.toLowerCase()}.svg`, import.meta.url))), []);
});
