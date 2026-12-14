// Uydurma ama gerçekçi görünen bir günün verisini üretir (gerçek ölçüm DEĞİLDİR).
// Çıktı: public/data/sample-day.json — sonraki adımlarda gerçek veri toplayıcı da
// aynı biçimde dosya yazacaktır.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { geoCentroid } from "d3-geo";
import { SOURCES } from "../src/config.js";
import { subsolarPoint, sunHeight } from "../src/sun.js";

const STEP_MINUTES = 15;
const STEPS = (24 * 60) / STEP_MINUTES;
// Dosya, Türkiye saatiyle bir günü kapsar: 4 Aralık 2026 00:00 (UTC+3) = 3 Aralık 21:00 UTC.
const START_MS = Date.UTC(2026, 11, 3, 21);

// Ülke başına tipik güçler (MW): hydro, gas, wind, solar (öğle tepe), coal, nuclear, other
const TYPICAL = {
  FR: [9000, 6000, 9000, 6000, 500, 46000, 2500],
  DE: [2500, 12000, 18000, 12000, 14000, 0, 6500],
  ES: [4500, 6000, 8000, 10000, 300, 6500, 2000],
  PT: [2200, 1200, 2200, 1200, 0, 0, 700],
  IT: [5500, 16000, 3500, 7000, 1200, 0, 4500],
  NL: [0, 6500, 4500, 3500, 1500, 480, 1500],
  BE: [150, 2800, 2200, 1500, 0, 3900, 700],
  PL: [300, 2500, 4500, 3000, 12500, 0, 1200],
  SE: [9500, 100, 5500, 300, 0, 6500, 1500],
  NO: [19500, 300, 2500, 0, 0, 0, 100],
  FI: [2200, 300, 3200, 100, 500, 4200, 1300],
  DK: [0, 300, 3500, 400, 300, 0, 900],
  AT: [4200, 1500, 1500, 900, 0, 0, 600],
  CH: [3800, 0, 50, 500, 0, 3000, 300],
  CZ: [300, 800, 200, 1200, 3800, 4000, 600],
  GB: [600, 12000, 11000, 3000, 0, 4500, 3200],
  IE: [200, 2200, 1900, 150, 0, 0, 300],
  GR: [500, 2500, 1500, 2500, 600, 0, 200],
  RO: [1800, 1400, 1300, 800, 1000, 1350, 150],
  BG: [500, 300, 400, 1200, 1500, 2000, 100],
  HU: [30, 1200, 150, 2000, 250, 1900, 300],
  SK: [500, 300, 0, 300, 80, 2400, 250],
  SI: [500, 150, 0, 300, 400, 690, 60],
  HR: [900, 500, 500, 150, 150, 0, 100],
  EE: [5, 50, 250, 150, 400, 0, 150],
  LV: [400, 300, 80, 50, 0, 0, 100],
  LT: [100, 200, 500, 150, 0, 0, 150],
  TR: [6500, 11000, 4500, 6000, 13000, 0, 3000],
};

// Tohumlu rastgele sayı üreteci: betik her çalıştığında aynı dosyayı üretir.
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Günlük talep biçimi (yerel saat): gece düşük, sabah ve akşam tepe.
function demandShape(hour) {
  const morning = Math.exp(-((hour - 9) ** 2) / 10);
  const evening = Math.exp(-((hour - 19) ** 2) / 8);
  return 0.78 + 0.2 * morning + 0.24 * evening;
}

// Yumuşak rastgele yürüyüş: rüzgâr gibi yavaş değişen büyüklükler için.
function smoothNoise(rand, low, high) {
  const out = [];
  let v = low + rand() * (high - low);
  let drift = 0;
  for (let i = 0; i < STEPS; i++) {
    drift = drift * 0.92 + (rand() - 0.5) * 0.02;
    v = Math.min(high, Math.max(low, v + drift));
    out.push(v);
  }
  return out;
}

const geo = JSON.parse(readFileSync(new URL("../public/geo/countries.json", import.meta.url)));
const zones = {};
for (const f of geo.zones.features) {
  const id = f.properties.id;
  const typical = TYPICAL[id];
  if (!typical) throw new Error(`Örnek değer tanımlı değil: ${id}`);
  const [lon, lat] = geoCentroid(f);
  const rand = mulberry32([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const windFactor = smoothNoise(rand, 0.55, 1.35);
  const cloud = smoothNoise(rand, 0.6, 1);

  const generation = Object.fromEntries(SOURCES.map((s) => [s.id, []]));
  const demand = [];
  const price = [];
  for (let i = 0; i < STEPS; i++) {
    const timeMs = START_MS + i * STEP_MINUTES * 60000;
    const utcHour = (timeMs / 3600000) % 24;
    const localHour = (utcHour + lon / 15 + 24) % 24;
    const load = demandShape(localHour);
    // Güneş üretimi gerçek güneş yüksekliğini izler; böylece haritadaki gece çizgisiyle tutarlıdır.
    const noonHeight = Math.cos(((lat - subsolarPoint(timeMs)[1]) * Math.PI) / 180);
    const sun = noonHeight > 0.03 ? Math.max(0, sunHeight(timeMs, lon, lat)) / noonHeight : 0;
    const [hydro, gas, wind, solar, coal, nuclear, other] = typical;
    const row = {
      hydro: hydro * (0.55 + 0.5 * load),
      gas: gas * (0.25 + 0.9 * load) * (1.25 - 0.3 * windFactor[i]),
      wind: wind * windFactor[i],
      solar: solar * sun ** 1.3 * cloud[i],
      coal: coal * (0.6 + 0.45 * load),
      nuclear: nuclear * (0.99 + 0.01 * Math.sin(i / 9)),
      other: other * (0.95 + 0.05 * load),
    };
    let total = 0;
    for (const s of SOURCES) {
      const v = Math.round(row[s.id]);
      generation[s.id].push(v);
      total += v;
    }
    const typicalTotal = typical.reduce((a, b) => a + b, 0) - typical[3] * 0.6;
    const need = Math.round(typicalTotal * load * 0.97);
    demand.push(need);
    const residual = (need - row.wind - row.solar) / Math.max(1, need);
    price.push(Math.round((25 + 110 * Math.max(0, residual) + (rand() - 0.5) * 4) * 10) / 10);
  }
  zones[id] = { generation, demand, price };
}

const out = {
  meta: {
    sample: true,
    date: "2026-12-04",
    timezone: "Europe/Istanbul",
    start: new Date(START_MS).toISOString(),
    stepMinutes: STEP_MINUTES,
    unit: { generation: "MW", demand: "MW", price: "EUR/MWh" },
  },
  sources: SOURCES.map((s) => s.id),
  zones,
};
mkdirSync(new URL("../public/data/", import.meta.url), { recursive: true });
const json = JSON.stringify(out);
writeFileSync(new URL("../public/data/sample-day.json", import.meta.url), json);
console.log(`sample-day.json: ${Object.keys(zones).length} ülke, ${(json.length / 1024).toFixed(0)} KB`);
