// Günlük veriyi iki kaynaktan toplar ve tek bir gün dosyasında birleştirir:
//  - energy-charts: Avrupa ülkeleri (energy-charts.info, Fraunhofer ISE; CC BY 4.0). Her yanıtın lisans
//    alanı denetlenir, uymayan veri dosyaya yazılmaz.
//  - epias: Türkiye (EPİAŞ Şeffaflık Platformu). EPIAS_USERNAME ve EPIAS_PASSWORD ortam değişkenlerini
//    ister; bunlar tanımlı değilse bu kaynak atlanır.
// Kaynak başına üretim, talep, rüzgâr/güneş tahmini ve planlanan sınır ötesi ticaret çekilir.
//
// Kullanım:  npm run collect -- 2026-12-13 [2026-12-04 ...] [--source=all|energy-charts|epias] [--refresh] [--no-extras]
//   --source     yalnızca bir kaynağı günceller; gün dosyasındaki diğer kaynağın verisi korunur
//   --refresh    önbelleği yok sayar, her şeyi yeniden ister
//   --no-extras  yalnızca üretim ve talebi çeker (tahmin ve ticaret atlanır; çok daha kısa sürer)
// Çıktı:     public/data/days/<tarih>.json ve public/data/index.json
// Bir "gün", Türkiye saatiyle 00:00-24:00 arasıdır.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { SOURCES, ZONES } from "../src/config.js";
import { convertPublicPower, convertForecast, convertTrade } from "./lib/energy-charts.mjs";
import * as epias from "./lib/epias.mjs";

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
// Hangi ülke hangi kaynaktan gelir: burada sayılmayan her ülke energy-charts'a aittir.
const OWNED = { epias: ["TR"] };
const ownerOf = (zone) => (OWNED.epias.includes(zone) ? "epias" : "energy-charts");
const ATTRIBUTION = {
  "energy-charts": {
    id: "energy-charts",
    name: "Energy-Charts (Fraunhofer ISE)",
    url: "https://www.energy-charts.info",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
  epias: { id: "epias", name: "EPİAŞ Şeffaflık Platformu", url: "https://seffaflik.epias.com.tr" },
};

const root = new URL("../", import.meta.url);
const sourceIds = SOURCES.map((s) => s.id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isoMinute = (ms) => new Date(ms).toISOString().slice(0, 16) + "Z";
const codeOf = (zone) => API_CODE[zone] || zone.toLowerCase();
// GitHub Actions'ta çalışırken özet ve notlar iş akışı sayfasında "annotation" olarak da görünür.
const annotate = (level, message) => {
  if (process.env.GITHUB_ACTIONS === "true") console.log(`::${level}::${String(message).replace(/\r?\n/g, " ")}`);
};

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

async function collectEnergyCharts(date, startMs, { refresh, extras }) {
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
      if (forecast) Object.assign(zones[zone], { forecast, forecastType: "day-ahead" });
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
      if (trade) zones[zone].trade = { ...trade, kind: "scheduled" };
      console.log(`  ${zone}  ticaret ${trade ? `${Object.keys(trade.partners).length} komşu` : "kullanılamadı"}`);
    }
  }
  if (extras) await Promise.all([forecasts(), trades()]);
  return { zones, problems };
}

// Türkiye: EPİAŞ Şeffaflık Platformu. Dört servis, toplam dört istek.
async function collectEpias(date, startMs, { extras }) {
  const username = process.env.EPIAS_USERNAME;
  const password = process.env.EPIAS_PASSWORD;
  if (!username || !password) return { skipped: "EPIAS_USERNAME ve EPIAS_PASSWORD ortam değişkenleri tanımlı değil" };
  const problems = [];
  let tgt;
  try {
    tgt = await epias.login(username, password);
  } catch (error) {
    return { zones: {}, problems: [`TR: ${error.message}`] };
  }
  // Servis yanıt verdiği halde kullanılabilir değer çıkmazsa nedeni görülebilsin diye kayıt sayısı ve
  // ilk kaydın alan adları (değerleri değil) not edilir.
  const describe = (name, items) => {
    const sample = items.find((item) => JSON.stringify(item).includes(date)) || items[0];
    return `TR ${name}: kullanılabilir değer yok (${items.length} kayıt${sample ? `; örnek kayıt: ${JSON.stringify(sample).slice(0, 220)}` : ""})`;
  };
  const get = async (name) => {
    try {
      return await epias.fetchDay(tgt, epias.SERVICES[name], date);
    } catch (error) {
      problems.push(`TR ${name}: alınamadı (${error.message})`);
      return null;
    }
  };
  const generationItems = await get("generation");
  if (!generationItems) return { zones: {}, problems };
  const { generation, resolutionMinutes, notes, international } = epias.convertGeneration(generationItems, sourceIds, startMs, STEPS, STEP_MINUTES);
  for (const note of notes) problems.push(`TR: ${note}`);
  if (!generation) return { zones: {}, problems };
  const zone = { generation, demand: new Array(STEPS).fill(null), resolutionMinutes };
  const consumption = await get("consumption");
  if (consumption) zone.demand = epias.convertConsumption(consumption, startMs, STEPS, STEP_MINUTES);
  if (extras) {
    const wind = await get("wind");
    const forecast = wind && epias.convertWind(wind, startMs, STEPS, STEP_MINUTES);
    if (forecast) Object.assign(zone, { forecast, forecastType: "ritm" });
    else if (wind) problems.push(describe("wind", wind));
    const nominal = await get("nominal");
    // Planlanan ticaret (nomine kapasite) yaklaşık iki ay gecikmeli yayımlanır; servis istenen gün yerine
    // yayımlanmış son ayı döndürür. Gün için değer yoksa üretim servisindeki "Uluslararası" kalemi, yani
    // gerçekleşen net alışveriş kullanılır (pozitif ithalat, negatif ihracat; Aralık 2026'da komşu ülke
    // verisiyle karşılaştırılarak doğrulandı).
    const trade = nominal && epias.convertNominal(nominal, startMs, STEPS, STEP_MINUTES);
    if (trade) zone.trade = { ...trade, kind: "scheduled" };
    else if (international) zone.trade = { net: international, partners: {}, kind: "actual" };
    else if (nominal) problems.push(describe("nominal", nominal));
  }
  const filled = (values) => values.filter((v) => v !== null).length;
  const tradeWord = !zone.trade ? "yok" : zone.trade.kind === "actual" ? "gerçekleşen" : "planlanan";
  const summary = `TR üretim ${resolutionMinutes} dk (${filled(generation[sourceIds[0]])}/${STEPS} adım), talep ${filled(zone.demand)}/${STEPS}, tahmin ${zone.forecast ? "var" : "yok"}, ticaret ${tradeWord}`;
  console.log(`  ${summary}`);
  annotate("notice", summary);
  return { zones: { TR: zone }, problems };
}

// Bir günü toplar. Yalnızca çalıştırılan kaynakların ülkeleri yenilenir; gün dosyasındaki diğerleri korunur.
async function collectDay(date, options) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Tarih YYYY-AA-GG biçiminde olmalı: ${date}`);
  const startMs = Date.parse(`${date}T00:00:00Z`) - TURKEY_OFFSET_MS;
  const file = new URL(`public/data/days/${date}.json`, root);
  const previous = existsSync(file) ? JSON.parse(readFileSync(file)) : null;
  const zones = { ...(previous?.zones || {}) };
  const attribution = new Map(
    (previous?.meta.attribution || []).map((entry) => [entry.id || "energy-charts", { ...entry, id: entry.id || "energy-charts" }]),
  );
  const problems = [];
  let updated = 0;
  for (const source of options.sources) {
    const result = source === "epias" ? await collectEpias(date, startMs, options) : await collectEnergyCharts(date, startMs, options);
    if (result.skipped) {
      console.log(`  ${source} atlandı: ${result.skipped}`);
      continue;
    }
    problems.push(...result.problems);
    const covered = Object.keys(result.zones);
    // Kaynak hiç veri döndürmediyse dosyadaki eski verisi silinmez.
    if (covered.length === 0) {
      problems.push(`${source}: hiç ülke verisi alınamadı; dosyadaki önceki veri korundu`);
      continue;
    }
    for (const zone of Object.keys(zones)) if (ownerOf(zone) === source) delete zones[zone];
    Object.assign(zones, result.zones);
    attribution.set(source, { ...ATTRIBUTION[source], zones: covered });
    updated++;
  }
  for (const problem of problems) {
    console.log(`  not: ${problem}`);
    annotate("warning", problem);
  }
  if (updated === 0) {
    annotate("error", `${date}: hiçbir kaynak güncellenemedi`);
    console.log(`${date}: hiçbir kaynak güncellenemedi, dosya değiştirilmedi`);
    return false;
  }

  const out = {
    meta: {
      sample: false,
      date,
      timezone: "Europe/Istanbul",
      start: new Date(startMs).toISOString(),
      stepMinutes: STEP_MINUTES,
      unit: { generation: "MW", demand: "MW", forecast: "MW", trade: "MW" },
      tradeSign: "pozitif = ithalat, negatif = ihracat",
      collectedAt: new Date().toISOString(),
      attribution: [...attribution.values()],
    },
    sources: sourceIds,
    zones: Object.fromEntries(Object.entries(zones).sort(([a], [b]) => a.localeCompare(b))),
  };
  mkdirSync(new URL("public/data/days/", root), { recursive: true });
  writeFileSync(file, JSON.stringify(out));
  console.log(`${date}: ${Object.keys(zones).length} ülke yazıldı`);
  return true;
}

function updateIndex(dates) {
  const file = new URL("public/data/index.json", root);
  const index = existsSync(file) ? JSON.parse(readFileSync(file)) : { days: [] };
  const days = [...new Set([...index.days, ...dates])].sort();
  writeFileSync(file, JSON.stringify({ latest: days[days.length - 1], days }, null, 2) + "\n");
}

const args = process.argv.slice(2);
const sourceArg = (args.find((a) => a.startsWith("--source=")) || "--source=all").slice(9);
if (!["all", "energy-charts", "epias"].includes(sourceArg)) {
  console.error(`Bilinmeyen kaynak: ${sourceArg}`);
  process.exit(1);
}
const options = {
  refresh: args.includes("--refresh"),
  extras: !args.includes("--no-extras"),
  sources: sourceArg === "all" ? ["energy-charts", "epias"] : [sourceArg],
};
const dates = args.filter((a) => !a.startsWith("--"));
if (dates.length === 0) {
  console.error("Kullanım: npm run collect -- YYYY-AA-GG [...] [--source=all|energy-charts|epias] [--refresh] [--no-extras]");
  process.exit(1);
}
const written = [];
for (const date of dates) {
  console.log(`${date} toplanıyor...`);
  if (await collectDay(date, options)) written.push(date);
}
if (written.length > 0) updateIndex(written);
// Yalnızca bir kaynak istendiyse ve hiçbir gün yazılamadıysa bu bir hatadır (ör. kimlik bilgisi eksik).
if (written.length === 0) process.exitCode = 1;
