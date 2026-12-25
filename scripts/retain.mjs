// Kesinleşmeyen bir gün, gece yarısında "dün" kapsamından çıktığında da yayında kalmalı.
// Yalnız aynı projenin zaten yayımladığı veriler. Depodaki günler daima öncelikli.
import { reconcile } from "./lib/generation.mjs";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { ZONES } from "../src/config.js";
const base = "https://uguryetgin.github.io/3DMacera/data/";
const dir = new URL("../public/data/days/", import.meta.url);
const allowed = new Set(Object.values(ZONES));
async function read(file) {
  const r = await fetch(base + file, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!r.ok) throw new Error(`${file} HTTP ${r.status}`);
  const text = await r.text();
  if (text.length > 4_000_000) throw new Error("Beklenmeyen veri büyüklüğü");
  return JSON.parse(text);
}
const { days } = await read("index.json");
if (!Array.isArray(days) || !days.length) throw new Error("Yayındaki gün listesi alınamadı");
mkdirSync(dir, { recursive: true });
const today = Date.now() + 3 * 3600000;
for (let back = 0; back <= 7; back++) {
  const date = new Date(today - back * 86400000).toISOString().slice(0, 10);
  const file = new URL(date + ".json", dir);
  if (existsSync(file) || !days.includes(date)) continue;
  const day = await read(`days/${date}.json`);
  const { meta, zones } = day;
  if (meta.date !== date || meta.sample || meta.timezone !== "Europe/Istanbul" ||
      Date.parse(meta.start) !== Date.parse(date + "T00:00:00+03:00") || meta.stepMinutes !== 15 ||
      !Object.keys(zones).length || Object.entries(zones).some(([c, z]) =>
        !allowed.has(c) || (["BG","GR","RO"].includes(c) && z.price) ||
        !Array.isArray(z.demand) || z.demand.length !== 96)) throw new Error(`${date} devralınamadı`);
  if (back && !meta.final) meta.partial = false; // gün bitti, kesinleşme bekleniyor
  writeFileSync(file, JSON.stringify(reconcile(day, true)), { flag: "wx" });
  console.log(`${date} devralındı, ${Object.keys(zones).length} ülke`);
}
