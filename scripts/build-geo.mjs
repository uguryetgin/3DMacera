// Ülke sınırlarını Natural Earth (world-atlas paketi, 1:50m) verisinden üretir.
// Çıktı: public/geo/countries.json
//   zones: veri gösterilen ülkeler (yalnızca Avrupa penceresindeki parçaları)
//   land : penceredeki diğer kara parçaları, iç sınırları eritilmiş tek geometri
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { feature, merge } from "topojson-client";
import { ZONES } from "../src/config.js";

const topo = JSON.parse(
  readFileSync(new URL("../node_modules/world-atlas/countries-50m.json", import.meta.url)),
);
const geoms = topo.objects.countries.geometries;

// Bir ülkenin denizaşırı parçalarını (Kanarya Adaları, Svalbard, Guyana vb.) dışarıda bırakan pencere.
const ZONE_WINDOW = { lon: [-11.5, 46], lat: [34.5, 71.6] };
// Pencerenin içinde kalan ama anakaradan çok uzak adalar (Jan Mayen).
const ZONE_EXCLUDE = [{ lon: [-10, -7], lat: [70.5, 71.5] }];
// Arka plan karası için daha geniş pencere.
const LAND_WINDOW = { lon: [-35, 65], lat: [22, 78] };

const round = (v) => Math.round(v * 100) / 100;

function cleanRing(ring) {
  const out = [];
  for (const [x, y] of ring) {
    const p = [round(x), round(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out.length >= 4 ? out : null;
}

function bbox(polygon) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of polygon[0]) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

const polygonsOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

function centerInside(polygon, win) {
  const [x0, y0, x1, y1] = bbox(polygon);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return cx >= win.lon[0] && cx <= win.lon[1] && cy >= win.lat[0] && cy <= win.lat[1];
}

const inZoneWindow = (polygon) =>
  centerInside(polygon, ZONE_WINDOW) && !ZONE_EXCLUDE.some((box) => centerInside(polygon, box));

function overlaps(polygon, win) {
  const [x0, y0, x1, y1] = bbox(polygon);
  return x1 >= win.lon[0] && x0 <= win.lon[1] && y1 >= win.lat[0] && y0 <= win.lat[1];
}

function cleanPolygons(polygons) {
  return polygons
    .map((poly) => poly.map(cleanRing).filter(Boolean))
    .filter((poly) => poly.length > 0);
}

// Natural Earth, Kırım'ı fiilî duruma göre Rusya'da gösterir; haritada uluslararası tanınan sınırla Ukrayna'dadır.
const CRIMEA = { lon: [32.4, 36.7], lat: [44.3, 46.3] };
const inCrimea = (polygon) => centerInside(polygon, CRIMEA);
const russia = geoms.find((g) => g.properties.name === "Russia");

const zoneFeatures = [];
const landGeoms = [];
for (const g of geoms) {
  const code = ZONES[Number(g.id)] ?? ZONES[g.properties.name];
  if (!code) {
    landGeoms.push(g);
    continue;
  }
  const polys = polygonsOf(feature(topo, g).geometry).filter(inZoneWindow);
  if (code === "UA") polys.push(...polygonsOf(feature(topo, russia).geometry).filter(inCrimea));
  zoneFeatures.push({
    type: "Feature",
    properties: { id: code },
    geometry: { type: "MultiPolygon", coordinates: cleanPolygons(polys) },
  });
}

const missing = Object.values(ZONES).filter((c) => !zoneFeatures.some((f) => f.properties.id === c));
if (missing.length) throw new Error(`Sınırı bulunamayan ülkeler: ${missing.join(", ")}`);

const landAll = merge(topo, landGeoms);
const land = {
  type: "Feature",
  properties: {},
  geometry: {
    type: "MultiPolygon",
    coordinates: cleanPolygons(landAll.coordinates.filter((p) => overlaps(p, LAND_WINDOW))),
  },
};

zoneFeatures.sort((a, b) => a.properties.id.localeCompare(b.properties.id));
const out = { zones: { type: "FeatureCollection", features: zoneFeatures }, land };
mkdirSync(new URL("../public/geo/", import.meta.url), { recursive: true });
const json = JSON.stringify(out);
writeFileSync(new URL("../public/geo/countries.json", import.meta.url), json);
console.log(`countries.json: ${zoneFeatures.length} ülke, ${(json.length / 1024).toFixed(0)} KB`);
