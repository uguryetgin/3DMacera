// Energy-Charts API'sinden (energy-charts.info, Fraunhofer ISE) günlük veriyi çeker:
// kaynak başına üretim, talep, rüzgâr/güneş için gün öncesi tahmin ve planlanan sınır ötesi ticaret.
// Veri CC BY 4.0 lisanslıdır; her yanıtın lisans alanı denetlenir, uymayan veri dosyaya yazılmaz.
//
// Kullanım:  npm run collect -- 2026-12-13 [2026-12-04 ...] [--refresh] [--no-extras]
//   --refresh    önbelleği yok sayar, her şeyi yeniden ister
//   --no-extras  yalnızca üretim ve talebi çeker (tahmin ve ticaret atlanır; çok daha kısa sürer)
// Çıktı:     public/data/days/<tarih>.json ve public/data/index.json
// Bir "gün", Türkiye saatiyle 00:00-24:00 arasıdır.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { SOURCES, ZONES } from "../src/config.js";
import { convertPublicPower, convertForecast, convertTrade } from "./lib/energy-charts.mjs";

const API = "https://api.energy-charts.info/v2";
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
const codeOf = (zone) => API_CODE[zone] || zone.toLowerCase();

// Hız sınırı uç nokta başına ayrıdır; her uç nokta için son istek zamanı tutulur.
// Dönüş: { body } | { missing: true } (kaynakta veri yok) | { error }
const lastRequestAt = {};
async function request(endpoint, query) {
  const url = `${API}/${endpoint}?${query}`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const wait = (lastRequestAt[endpoint] || 0) + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt[endpoint] = Date.now();
    try {
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after")) || 60;
        console.log(`    ${endpoint}: hız sınırı, ${retryAfter} sn bekleniyor`);
        await sleep((retryAfter + 1) * 1000);
        continue;
      }
      // 404: kaynak o gün için bu veriyi (henüz) yayımlamamış.
      if (response.status === 404) return { missing: true };
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) return { error: `HTTP ${response.status}` };
      return { body: await response.json() };
    } catch (error) {
      if (attempt === 5) return { error: error.message };
      await sleep(attempt * 5000);
    }
  }
  return { error: "hız sınırı aşılamadı" };
}

async function collectDay(date, { refresh, extras }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Tarih YYYY-AA-GG biçiminde olmalı: ${date}`);
  const startMs = Date.parse(`${date}T00:00:00Z`) - TURKEY_OFFSET_MS;
  const dayIsOver = startMs + 24 * 3600000 < Date.now();
  const range = `start=${isoMinute(startMs)}&end=${isoMinute(startMs + 24 * 3600000 - 60000)}`;
  const cacheDir = new URL(`.cache/energy-charts/${date}/`, root);
  mkdirSync(cacheDir, { recursive: true });
  const problems = [];

  // Tamamlanmış günün ham yanıtı (ya da "veri yok" bilgisi) saklanır; yeniden çalıştırmada API'ye gidilmez.
  async function load(name, endpoint, query) {
    const file = new URL(`${name}.json`, cacheDir);
    if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file));
    const result = await request(endpoint, `${query}&${range}`);
    if (result.error) {
      problems.push(`${name}: alınamadı (${result.error})`);
      return null;
    }
    const value = result.missing ? { none: true } : result.body;
    if (dayIsOver) writeFileSync(file, JSON.stringify(value));
    return value;
  }

  // 1) Üretim ve talep
  const zones = {};
  const has = {}; // ülkenin hangi üretim serileri var (tahmin isteklerini belirler)
  for (const zone of Object.values(ZONES).sort()) {
    if (NOT_COVERED.has(zone)) continue;
    const body = await load(codeOf(zone), "public_power", `country=${codeOf(zone)}`);
    if (!body || body.none) {
      if (body?.none) problems.push(`${zone}: kaynakta bu gün için üretim verisi yok`);
      console.log(`  ${zone}  üretim yok`);
      continue;
    }
    const { zone: converted, notes } = convertPublicPower(body, sourceIds, startMs, STEPS, STEP_MINUTES);
    for (const note of notes) problems.push(`${zone}: ${note}`);
    if (converted) {
      zones[zone] = converted;
      has[zone] = new Set(body.series.map((s) => s.id));
    }
    console.log(`  ${zone}  üretim ${converted ? `${converted.resolutionMinutes} dk` : "kullanılamadı"}${notes.length ? "  — " + notes.join("; ") : ""}`);
  }

  // 2) Tahmin ve ticaret: ayrı uç noktalar olduğu için aynı anda yürür.
  async function forecasts() {
    for (const zone of Object.keys(zones)) {
      const responses = {};
      for (const type of ["wind_onshore", "wind_offshore", "solar"]) {
        if (!has[zone].has(type)) continue;
        const code = codeOf(zone);
        const body = await load(`${code}.fc-${type}`, "public_power_forecast", `country=${code}&production_type=${type}&forecast_type=day-ahead`);
        responses[type] = body && !body.none ? body : null;
      }
      const { forecast, notes } = convertForecast(responses, startMs, STEPS, STEP_MINUTES);
      for (const note of notes) problems.push(`${zone}: ${note}`);
      if (forecast) zones[zone].forecast = forecast;
      console.log(`  ${zone}  tahmin ${forecast ? Object.keys(forecast).join("+") : "yok"}`);
    }
  }
  async function trades() {
    for (const zone of Object.keys(zones)) {
      const body = await load(`${codeOf(zone)}.cbet`, "cbet", `country=${codeOf(zone)}`);
      if (!body || body.none) {
        console.log(`  ${zone}  ticaret yok`);
        continue;
      }
      const { trade, notes } = convertTrade(body, startMs, STEPS, STEP_MINUTES);
      for (const note of notes) problems.push(`${zone}: ${note}`);
      if (trade) zones[zone].trade = trade;
      console.log(`  ${zone}  ticaret ${trade ? `${Object.keys(trade.partners).length} komşu` : "kullanılamadı"}`);
    }
  }
  if (extras) await Promise.all([forecasts(), trades()]);

  const covered = Object.keys(zones);
  const out = {
    meta: {
      sample: false,
      date,
      timezone: "Europe/Istanbul",
      start: new Date(startMs).toISOString(),
      stepMinutes: STEP_MINUTES,
      unit: { generation: "MW", demand: "MW", forecast: "MW", trade: "MW" },
      tradeSign: "pozitif = ithalat, negatif = ihracat",
      forecastType: "gün öncesi (day-ahead)",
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
  console.log(`${date}: ${covered.length} ülke yazıldı`);
  for (const problem of problems) console.log(`  not: ${problem}`);
  return covered.length > 0;
}

function updateIndex(dates) {
  const file = new URL("public/data/index.json", root);
  const index = existsSync(file) ? JSON.parse(readFileSync(file)) : { days: [] };
  const days = [...new Set([...index.days, ...dates])].sort();
  writeFileSync(file, JSON.stringify({ latest: days[days.length - 1], days }, null, 2) + "\n");
}

const args = process.argv.slice(2);
const options = { refresh: args.includes("--refresh"), extras: !args.includes("--no-extras") };
const dates = args.filter((a) => !a.startsWith("--"));
if (dates.length === 0) {
  console.error("Kullanım: npm run collect -- YYYY-AA-GG [YYYY-AA-GG ...] [--refresh] [--no-extras]");
  process.exit(1);
}
const written = [];
for (const date of dates) {
  console.log(`${date} toplanıyor...`);
  if (await collectDay(date, options)) written.push(date);
}
if (written.length > 0) updateIndex(written);
