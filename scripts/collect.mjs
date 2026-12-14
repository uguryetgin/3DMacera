// Energy-Charts API'sinden (energy-charts.info, Fraunhofer ISE) günlük üretim ve talep verisini çeker.
// Veri CC BY 4.0 lisanslıdır; her yanıtın lisans alanı denetlenir, uymayan veri dosyaya yazılmaz.
//
// Kullanım:  npm run collect -- 2026-12-13 [2026-12-04 ...] [--refresh]
// Çıktı:     public/data/days/<tarih>.json ve public/data/index.json
// Bir "gün", Türkiye saatiyle 00:00-24:00 arasıdır.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { SOURCES, ZONES } from "../src/config.js";
import { convertPublicPower } from "./lib/energy-charts.mjs";

const API = "https://api.energy-charts.info/v2/public_power";
const TURKEY_OFFSET_MS = 3 * 3600000; // Türkiye yıl boyu UTC+3 kullanır
const STEP_MINUTES = 15;
const STEPS = (24 * 60) / STEP_MINUTES;
const SPACING_MS = 31000; // hız sınırı: uç nokta başına dakikada 2 istek
const API_CODE = {}; // Energy-Charts'ın farklı kod kullandığı ülkeler için: { ÜLKE: "kod" }
// Bu kaynaktan alınmayan ülkeler:
//  TR: kaynakta yok; ayrı toplayıcıdan gelecek.
//  GB: kaynağın "uk" verisi yalnızca birkaç yüz MW'lık bir bölümü kapsıyor ve talep içermiyor
//      (Aralık 2026'da denetlendi); ülke toplamı gibi göstermek yanıltıcı olur.
const NOT_COVERED = new Set(["TR", "GB"]);

const root = new URL("../", import.meta.url);
const sourceIds = SOURCES.map((s) => s.id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isoMinute = (ms) => new Date(ms).toISOString().slice(0, 16) + "Z";

let lastRequestAt = 0;
async function fetchCountry(code, startMs) {
  const url = `${API}?country=${code}&start=${isoMinute(startMs)}&end=${isoMinute(startMs + 24 * 3600000 - 60000)}`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const wait = lastRequestAt + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    try {
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after")) || 60;
        console.log(`    hız sınırı, ${retryAfter} sn bekleniyor`);
        await sleep((retryAfter + 1) * 1000);
        continue;
      }
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      // 404: kaynak o gün için bu ülkenin verisini (henüz) yayımlamamış.
      if (response.status === 404) return { error: "kaynakta bu gün için veri yok (HTTP 404)" };
      if (!response.ok) return { error: `HTTP ${response.status}` };
      return { body: await response.json() };
    } catch (error) {
      if (attempt === 5) return { error: error.message };
      await sleep(attempt * 5000);
    }
  }
  return { error: "hız sınırı aşılamadı" };
}

async function collectDay(date, refresh) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Tarih YYYY-AA-GG biçiminde olmalı: ${date}`);
  const startMs = Date.parse(`${date}T00:00:00Z`) - TURKEY_OFFSET_MS;
  const dayIsOver = startMs + 24 * 3600000 < Date.now();
  const cacheDir = new URL(`.cache/energy-charts/${date}/`, root);
  mkdirSync(cacheDir, { recursive: true });

  const zones = {};
  const covered = [];
  const problems = [];
  for (const zone of Object.values(ZONES).sort()) {
    if (NOT_COVERED.has(zone)) continue;
    const code = API_CODE[zone] || zone.toLowerCase();
    const cacheFile = new URL(`${code}.json`, cacheDir);
    let body;
    // Tamamlanmış günün ham yanıtı saklanır; yeniden çalıştırmada API'ye gidilmez.
    if (!refresh && existsSync(cacheFile)) {
      body = JSON.parse(readFileSync(cacheFile));
    } else {
      const result = await fetchCountry(code, startMs);
      if (result.error) {
        problems.push(`${zone}: alınamadı (${result.error})`);
        console.log(`  ${zone}  alınamadı: ${result.error}`);
        continue;
      }
      body = result.body;
      if (dayIsOver) writeFileSync(cacheFile, JSON.stringify(body));
    }
    const { zone: converted, notes } = convertPublicPower(body, sourceIds, startMs, STEPS, STEP_MINUTES);
    for (const note of notes) problems.push(`${zone}: ${note}`);
    if (converted) {
      zones[zone] = converted;
      covered.push(zone);
    }
    console.log(`  ${zone}  ${converted ? `${converted.resolutionMinutes} dk` : "kullanılamadı"}${notes.length ? "  — " + notes.join("; ") : ""}`);
  }

  const out = {
    meta: {
      sample: false,
      date,
      timezone: "Europe/Istanbul",
      start: new Date(startMs).toISOString(),
      stepMinutes: STEP_MINUTES,
      unit: { generation: "MW", demand: "MW" },
      collectedAt: new Date().toISOString(),
      attribution: [
        {
          name: "Energy-Charts (Fraunhofer ISE)",
          url: "https://www.energy-charts.info",
          license: "CC BY 4.0",
          licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
          zones: covered,
        },
      ],
    },
    sources: sourceIds,
    zones,
  };
  mkdirSync(new URL("public/data/days/", root), { recursive: true });
  writeFileSync(new URL(`public/data/days/${date}.json`, root), JSON.stringify(out));
  console.log(`${date}: ${covered.length} ülke yazıldı, ${problems.length} not`);
  return covered.length > 0;
}

function updateIndex(dates) {
  const file = new URL("public/data/index.json", root);
  const index = existsSync(file) ? JSON.parse(readFileSync(file)) : { days: [] };
  const days = [...new Set([...index.days, ...dates])].sort();
  writeFileSync(file, JSON.stringify({ latest: days[days.length - 1], days }, null, 2) + "\n");
}

const args = process.argv.slice(2);
const refresh = args.includes("--refresh");
const dates = args.filter((a) => !a.startsWith("--"));
if (dates.length === 0) {
  console.error("Kullanım: npm run collect -- YYYY-AA-GG [YYYY-AA-GG ...] [--refresh]");
  process.exit(1);
}
const written = [];
for (const date of dates) {
  console.log(`${date} toplanıyor...`);
  if (await collectDay(date, refresh)) written.push(date);
}
if (written.length > 0) updateIndex(written);
