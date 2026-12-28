// Günlük veriyi dört kaynaktan toplar ve tek bir gün dosyasında birleştirir:
//  - energy-charts: Avrupa ülkeleri (energy-charts.info, Fraunhofer ISE; CC BY 4.0). Her yanıtın lisans
//    alanı denetlenir, uymayan veri dosyaya yazılmaz. Danimarka'nın fiyatı da buradan (SMARD, CC BY 4.0).
//  - epias: Türkiye (EPİAŞ Şeffaflık Platformu). EPIAS_USERNAME ve EPIAS_PASSWORD ortam değişkenlerini
//    ister; bunlar tanımlı değilse bu kaynak atlanır.
//  - energinet: Danimarka üretimi, talebi ve sınır akışı (Energi Data Service; CC BY 4.0).
//  - neso: Büyük Britanya üretimi ve talebi (NESO veri portalı; NESO Open Data Licence).
// Kaynak başına üretim, talep, rüzgâr/güneş tahmini ve sınır ötesi ticaret çekilir (kaynakta varsa).
//
// Kullanım:  npm run collect -- <günler> [seçenekler]
//   2026-12-13 ...   belirli günler (YYYY-AA-GG)
//   --today          bugün (henüz bitmemiş gün; saat ilerledikçe dolar)
//   --live           süren günler: bugün ve, henüz kesinleşmediyse, dün
//   --index          yalnızca public/data/index.json dosyasını klasördeki günlerden yeniden kurar
//   --finalize=N     son N günden, bitmiş olup dosyası kesinleşmemiş olanlar (--max=M ile en çok M gün)
//   --pending=N      hiçbir şey toplamaz; son N günden kesinleştirilecek ya da tamamlanacak gün sayısını yazar
//                    (yayın iş akışı, gerekirse kesinleştirme iş akışını başlatmak için kullanır)
//   --source=...     all ya da virgülle ayrılmış kaynaklar (energy-charts, epias, energinet, neso): yalnızca
//                    bunlar güncellenir, diğerlerinin verisi korunur
//   --extras=...     on | off | auto: tahmin ve ticaret. "auto" bunları günde bir kez çeker, sonraki
//                    çalıştırmalarda dosyadaki değerleri korur (--no-extras, off ile aynıdır)
//   --refresh        önbelleği yok sayar, her şeyi yeniden ister
//   --patch          belirtilen kesinleşmiş günleri yalnızca --source kaynaklarıyla tamamlar, gün kesin kalır
//                    (ör. --source=energinet,neso --patch 2026-12-12)
//   --topup          belirtilen kesinleşmiş günlerin eksik talep ve üretimini kaynaklardan tamamlar; kaynak
//                    yalnız boş hücreler değişir, gün kesin kalır
//                    (ör. --topup 2026-12-14; --source= ile yalnızca belirli kaynaklar)
//   --renew          belirtilen kesinleşmiş günlerin üretim, talep ve ticaretini kaynakların güncel değerleriyle
//                    değiştirir, gün kesin kalır; aralık da yazılabilir (ör. --renew 2026-12-04:2026-12-27).
//                    --finalize bunu her gün için 3. ve 14. günde kendiliğinden yapar
// Çıktı:     public/data/days/<tarih>.json ve public/data/index.json
// Bir "gün", Türkiye saatiyle 00:00-24:00 arasıdır.
import { reconcile, unmark, generationSteps, fillGeneration } from "./lib/generation.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { SOURCES, ZONES } from "../src/config.js";
import {
  convertPublicPower, convertForecast, convertTrade, convertPrice, BIDDING_ZONES, PUBLISHABLE_PRICE_ZONES,
} from "./lib/energy-charts.mjs";
import * as epias from "./lib/epias.mjs";
import * as energinet from "./lib/energinet.mjs";
import * as neso from "./lib/neso.mjs";

const API = "https://api.energy-charts.info/v2";
const TURKEY_OFFSET_MS = 3 * 3600000; // Türkiye yıl boyu UTC+3 kullanır
const STEP_MINUTES = 15;
const STEPS = (24 * 60) / STEP_MINUTES;
const SPACING_MS = 31000; // hız sınırı: uç nokta başına dakikada 2 istek
// Gün dosyasının içerik sürümü. Yeni bir veri türü eklendiğinde artırılır; eski sürümle kesinleşmiş son
// günler --finalize ile yeniden toplanır. 2: gün öncesi fiyatlar. 3: Danimarka ve Büyük Britanya.
const DATA_VERSION = 3;
// Bir önceki sürümden yalnızca yeni kaynaklar eksikse gün baştan toplanmaz, bu kaynaklarla tamamlanır.
const UPGRADE_SOURCES = { 2: ["energinet", "neso"] };
// Kesinleşmiş günde geç yayımlanan veri sonradan tamamlanır: Büyük Britanya'nın talebi ertesi sabah gelir, bazı
// ülkelerin talebi ya da üretimi gün kesinleştiğinde henüz eksik olabilir (Aralık 2026'da Bulgaristan). Gün
// bittikten sonra yalnızca bu saat aralıklarında denenir; kaynakta hiç gelmeyen boşluk (ör. İrlanda) için her
// saat boşuna çalışılmaz. Her aralık en az iki saatlik yayını kapsar; nasıl tamamlandığı topUpDay'de.
// İlk aralık NESO'nun sabah yenilemesinden sonradır; ardından --finalize ufku (7 gün) boyunca günde bir kez.
// Bütün günler Türkiye saatiyle gece yarısı bittiği için aralıklar her gün aynı UTC saatlerine (11-14, 23-02)
// düşer; bu yüzden fazladan aralık, fazladan çalışma başlatmaz.
const TOP_UP_WINDOWS_H = [[14, 17], ...Array.from({ length: 6 }, (_, k) => [26 + 24 * k, 29 + 24 * k])];
const SETTLE_MS = 3 * 3600000; // gün bittikten sonra kaynakların veriyi tamamlaması için beklenen süre
const DAY_MS = 24 * 3600000;
// Kaynaklar ilk yayımladıkları değeri (yanlış sıfırlar dahil) günler sonra düzeltebiliyor. Kesinleşmiş gün,
// bitiminden bu kadar gün sonra birer kez yeniden toplanır. Alınamazsa RENEW_TRY_DAYS boyunca yeniden denenir.
const RENEW_AFTER_DAYS = [3, 14];
const RENEW_TRY_DAYS = 7;
const RENEW_SPAN_DAYS = 31; // tek istekte en çok bu kadar günlük aralık istenir
const turkeyDate = (ms) => new Date(ms + TURKEY_OFFSET_MS).toISOString().slice(0, 10);
const startOf = (date) => Date.parse(`${date}T00:00:00Z`) - TURKEY_OFFSET_MS;
const API_CODE = {}; // Energy-Charts'ın farklı kod kullandığı ülkeler için: { ÜLKE: "kod" }
// Üretimi bu kaynaktan alınmayan ülkeler:
//  TR: kaynakta yok; EPİAŞ'tan gelir.
//  GB: kaynağın "uk" verisi yalnızca birkaç yüz MW'lık bir bölümü kapsıyor ve talep içermiyor
//      (Aralık 2026'da denetlendi); NESO'dan gelir.
//  DK: kaynak bu günler için üretim verisi vermiyor; Energinet'ten gelir (fiyatı yine bu kaynaktan).
const NOT_COVERED = new Set(["TR", "GB", "DK"]);
// Hangi ülke hangi kaynaktan gelir: burada sayılmayan her ülke energy-charts'a aittir.
const OWNED = { epias: ["TR"], energinet: ["DK"], neso: ["GB"] };
const ALL_SOURCES = ["energy-charts", "epias", "energinet", "neso"];
const ownerOf = (zone) => Object.keys(OWNED).find((source) => OWNED[source].includes(zone)) || "energy-charts";
const ATTRIBUTION = {
  "energy-charts": {
    id: "energy-charts",
    name: "Energy-Charts (Fraunhofer ISE)",
    url: "https://www.energy-charts.info",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
  epias: { id: "epias", name: "EPİAŞ Şeffaflık Platformu", url: "https://seffaflik.epias.com.tr" },
  energinet: {
    id: "energinet",
    name: "Energinet (www.energidataservice.dk)",
    url: "https://www.energidataservice.dk",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
  neso: {
    id: "neso",
    name: "NESO",
    url: "https://www.neso.energy/data-portal",
    license: "NESO Open Data Licence",
    licenseUrl: "https://www.neso.energy/data-portal/neso-open-licence",
    // Lisansın istediği kaynak ifadesi, aynen
    statement: "Supported by National Energy SO Open Data",
  },
  // Energy-Charts'ın yayımlanabilir fiyat verisinin kaynağı
  smard: {
    id: "smard",
    name: "Bundesnetzagentur | SMARD.de",
    url: "https://www.smard.de",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
};

const root = new URL("../", import.meta.url);
const dayFile = (date) => new URL(`public/data/days/${date}.json`, root);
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
// Servisin tamamı arızalıyken aynı hatayı her ülke için dakikalarca tekrarlama.
// Bir sonraki saatlik çalışmada sayaç sıfırdan başlar. Diğer kaynaklar bağımsızdır.
let failures = 0, unavailable = false;
async function request(endpoint, query) {
  const url = `${API}/${endpoint}?${query}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (unavailable) return { error: "servis beklemede" };
    const wait = (lastRequestAt[endpoint] || 0) + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    if (unavailable) return { error: "servis beklemede" };
    lastRequestAt[endpoint] = Date.now();
    try {
      const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(25000) });
      if (response.status === 429) {
        const delay = response.headers.get("retry-after");
        const seconds = delay && /^\d+$/.test(delay) ? Number(delay)
          : delay && Number.isFinite(Date.parse(delay)) ? Math.ceil((Date.parse(delay) - Date.now()) / 1000) : 60;
        if (attempt === 3 || seconds > 120) {
          unavailable = true;
          return { error: "HTTP 429, sonraki çalışma beklenecek" };
        }
        lastRequestAt[endpoint] += Math.max(0, (seconds + 1) * 1000 - SPACING_MS);
        continue;
      }
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (response.status === 404) { failures = 0; return { missing: true }; }
      if (!response.ok) return { error: `HTTP ${response.status}` };
      const body = await response.json();
      failures = 0;
      return { body };
    } catch (error) {
      if (++failures >= 3) {
        unavailable = true;
        return { error: `${error.message}, art arda üç hata, sonraki çalışmada yeniden denenecek` };
      }
      if (attempt === 3) return { error: error.message };
    }
  }
}

// priceRetry: tahmin ve ticaret istenmediğinde yalnızca fiyatı yeniden denenecek ülkeler (Set) ya da null.
// onlyZones: yalnızca bu ülkelerin üretim ve talebi istenir (Set) ya da null (hepsi).
// span: yeniden toplamada { startMs, endMs, responses }. Günler tek tek değil bu aralıkla bir kez istenir; yanıt
// bellekte kalır, her gün kendi bölümünü okur. Üretim, talep ve ticaret alınır; tahmin yeniden istenmez.
async function collectEnergyCharts(date, startMs, { refresh, extras, priceRetry = null, onlyZones = null, span = null }) {
  const dayIsOver = startMs + 24 * 3600000 < Date.now();
  const range = `start=${isoMinute(span?.startMs ?? startMs)}&end=${isoMinute((span?.endMs ?? startMs + DAY_MS) - 60000)}`;
  const cacheDir = new URL(`.cache/energy-charts/${date}/`, root);
  mkdirSync(cacheDir, { recursive: true });
  const problems = [];

  let incomplete = false;
  // Tamamlanmış günün ham yanıtı (ya da "veri yok" bilgisi) saklanır; yeniden çalıştırmada API'ye gidilmez.
  async function load(name, endpoint, query) {
    const file = new URL(`${name}.json`, cacheDir);
    if (!span && !refresh && existsSync(file)) return JSON.parse(readFileSync(file));
    const result = span?.responses.get(name) ?? await request(endpoint, `${query}&${range}`);
    span?.responses.set(name, result);
    if (result.error) {
      incomplete = true;
      if (result.error === "servis beklemede") return null;
      problems.push(`${name}: alınamadı (${result.error})`);
      return null;
    }
    const value = result.missing ? { none: true } : result.body;
    if (dayIsOver && !span) writeFileSync(file, JSON.stringify(value));
    return value;
  }

  // Aralıklı istekte üretim ve ticaret ayrı uç noktalardır; yanıtlar aynı anda, birer sırayla alınır.
  if (span && span.responses.size === 0) {
    const codes = Object.values(ZONES).sort().filter((zone) => !NOT_COVERED.has(zone)).map(codeOf);
    const lane = async (suffix, endpoint) => {
      for (const code of codes) await load(code + suffix, endpoint, `country=${code}`);
    };
    await Promise.all([lane("", "public_power"), lane(".cbet", "cbet")]);
    problems.length = 0; // aynı notlar aşağıda, günün kendi okumasında yeniden yazılır
  }

  // 1) Üretim ve talep
  const zones = {};
  const has = {}; // ülkenin hangi üretim serileri var (tahmin isteklerini belirler)
  for (const zone of Object.values(ZONES).sort()) {
    if (NOT_COVERED.has(zone) || (onlyZones && !onlyZones.has(zone))) continue;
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
  // Gün öncesi fiyatlar: bölge başına bir istek. Yalnızca yayımlanabilir (CC BY 4.0) bölgeler istenir ve
  // gün dosyasına yazılır; kısıtlı lisanslı bölgeler hiç istenmez.
  const priced = [];
  const foreignPrices = {}; // üretimi başka kaynaktan gelen ülkelerin fiyatı (ör. Danimarka)
  async function prices(onlyZones = null) {
    // Üretimi başka kaynaktan gelen ülkenin de fiyatı burada olabilir (ör. Danimarka); o yüzden Türkiye
    // dışındaki tüm ülkelere bakılır (Türkiye'nin fiyatı EPİAŞ'tan gelir).
    for (const zone of Object.values(ZONES).sort()) {
      if (zone === "TR" || (onlyZones && !onlyZones.has(zone))) continue;
      const all = BIDDING_ZONES[zone] || [];
      const parts = {};
      for (const bzn of all.filter((id) => PUBLISHABLE_PRICE_ZONES.has(id))) {
        const body = await load(`price-${bzn.replace(/[()]/g, "_")}`, "price", `bzn=${encodeURIComponent(bzn)}`);
        if (!body || body.none) continue;
        const { values, note, smard } = convertPrice(body, startMs, STEPS, STEP_MINUTES);
        if (values) {
          parts[bzn] = values;
          if (smard) priced.push(zone);
        } else if (!/lisans/.test(note)) problems.push(`${zone} fiyat ${bzn}: ${note}`);
      }
      const used = Object.keys(parts);
      if (used.length === 0) continue;
      // Ülke fiyatı, kullanılabilen bölgelerinin ortalamasıdır; bölgeler ayrıca saklanır.
      const eur = Array.from({ length: STEPS }, (_, i) => {
        const here = used.map((bzn) => parts[bzn][i]).filter((v) => v != null);
        return here.length ? Math.round((here.reduce((a, b) => a + b, 0) / here.length) * 100) / 100 : null;
      });
      const price = { eur, complete: used.length === all.length, ...(all.length > 1 ? { zones: parts } : {}) };
      if (ownerOf(zone) !== "energy-charts") {
        foreignPrices[zone] = price;
        continue;
      }
      const nulls = () => new Array(STEPS).fill(null);
      zones[zone] ??= { generation: Object.fromEntries(sourceIds.map((id) => [id, nulls()])), demand: nulls(), resolutionMinutes: null };
      zones[zone].price = price;
    }
    console.log(`  fiyat${onlyZones ? ` (yeniden deneme: ${[...onlyZones].join(", ")})` : ""}: ${Object.values(zones).filter((z) => z.price).length + Object.keys(foreignPrices).length} ülke`);
  }
  if (extras) await Promise.all([forecasts(), trades(), prices()]);
  else {
    if (span) await trades();
    if (priceRetry?.size) await prices(priceRetry);
  }
  return { zones, problems, incomplete, foreignPrices, alsoCredit: priced.length ? { smard: [...new Set(priced)] } : {} };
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
    const priceItems = await get("price");
    const price = priceItems && epias.convertPrice(priceItems, startMs, STEPS, STEP_MINUTES);
    if (price) zone.price = price;
    else if (priceItems) problems.push(describe("price", priceItems));
    const trade = nominal && epias.convertNominal(nominal, startMs, STEPS, STEP_MINUTES);
    if (trade) zone.trade = { ...trade, kind: "scheduled" };
    else if (international) zone.trade = { net: international, partners: {}, kind: "actual" };
    else if (nominal) problems.push(describe("nominal", nominal));
  }
  const filled = (values) => values.filter((v) => v !== null).length;
  const tradeWord = !zone.trade ? "yok" : zone.trade.kind === "actual" ? "gerçekleşen" : "planlanan";
  const summary = `TR üretim ${resolutionMinutes} dk (${filled(generation[sourceIds[0]])}/${STEPS} adım), talep ${filled(zone.demand)}/${STEPS}, tahmin ${zone.forecast ? "var" : "yok"}, ticaret ${tradeWord}, fiyat ${zone.price ? "var" : "yok"}`;
  console.log(`  ${summary}`);
  annotate("notice", summary);
  return { zones: { TR: zone }, problems };
}

// Energinet ve NESO için basit JSON isteği: geçici hatada ve hız sınırında birkaç kez yeniden dener.
async function fetchJson(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      // Yanıt vermeyen sunucu çalışmayı bekletmesin diye istek 60 saniyede kesilir.
      const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(60000) });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after")) || 30;
        await sleep((retryAfter + 1) * 1000);
        continue;
      }
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) return { error: `HTTP ${response.status}` };
      return { body: await response.json() };
    } catch (error) {
      if (attempt === 4) return { error: error.message };
      await sleep(attempt * 5000);
    }
  }
  return { error: "hız sınırı aşılamadı" };
}

const filledSteps = (values) => (values || []).filter((v) => v != null).length;

// Danimarka: Energinet, Energi Data Service. Tek istek.
async function collectEnerginet(date, startMs) {
  const result = await fetchJson(energinet.url(startMs));
  if (result.error) return { zones: {}, problems: [`DK: alınamadı (${result.error})`] };
  const { zone, notes } = energinet.convert(result.body.records || [], sourceIds, startMs, STEPS, STEP_MINUTES);
  const problems = notes.map((note) => `DK: ${note}`);
  if (!zone) return { zones: {}, problems };
  const summary = `DK üretim ${generationSteps(zone.generation)}/${STEPS} adım, talep ${filledSteps(zone.demand)}/${STEPS}, ticaret gerçekleşen`;
  console.log(`  ${summary}`);
  annotate("notice", summary);
  return { zones: { DK: zone }, problems };
}

// Büyük Britanya: NESO. Üretim ve talep için iki istek. Talep veri seti günde bir kez (sabah) yenilenir ve o
// sabaha kadarki gerçekleşen değerleri içerir; bu yüzden gün kesinleştiğinde talep genellikle yarım kalır ve
// sonradan tamamlanır (bkz. TOP_UP_WINDOWS_H).
async function collectNeso(date, startMs) {
  const problems = [];
  const generationResult = await fetchJson(neso.generationUrl(startMs));
  if (generationResult.error) return { zones: {}, problems: [`GB üretim: alınamadı (${generationResult.error})`] };
  const { generation, notes } = neso.convertGeneration(generationResult.body.result?.records || [], sourceIds, startMs, STEPS, STEP_MINUTES);
  problems.push(...notes.map((note) => `GB: ${note}`));
  if (!generation) return { zones: {}, problems };
  const zone = { generation, demand: new Array(STEPS).fill(null), resolutionMinutes: 30 };
  const demandResult = await fetchJson(neso.demandUrl(startMs));
  if (demandResult.error) problems.push(`GB talep: alınamadı (${demandResult.error})`);
  else zone.demand = neso.convertDemand(demandResult.body.result?.records || [], startMs, STEPS, STEP_MINUTES);
  const summary = `GB üretim 30 dk (${filledSteps(generation[sourceIds[0]])}/${STEPS} adım), talep ${filledSteps(zone.demand)}/${STEPS}`;
  console.log(`  ${summary}`);
  annotate("notice", summary);
  return { zones: { GB: zone }, problems };
}

// Süren günde yayımlanabilir fiyatı eksik kalan ülkeler. Tahmin ve ticaret yeniden istenmediği çalışmalarda
// yalnızca bunların fiyatı yeniden denenir (kaynak bazı bölgelerin fiyatını gün içinde geç yayımlayabiliyor).
function priceGaps(previous) {
  const out = new Set();
  const full = (values) => Array.isArray(values) && values.length === STEPS && values.every((v) => v != null);
  for (const zone of Object.values(ZONES)) {
    if (zone === "TR") continue;
    const all = BIDDING_ZONES[zone] || [];
    const open = all.filter((bzn) => PUBLISHABLE_PRICE_ZONES.has(bzn));
    const price = previous?.zones?.[zone]?.price;
    if (open.length && !(price && (all.length > 1 ? open.every((bzn) => full(price.zones?.[bzn])) : full(price.eur)))) out.add(zone);
  }
  return out;
}

const COLLECTORS = {
  "energy-charts": collectEnergyCharts,
  epias: collectEpias,
  energinet: collectEnerginet,
  neso: collectNeso,
};

// Kesinleşmiş gün dosyasında talebi ya da üretimi tam olmayan (ya da hiç bulunmayan) ülkeler, kaynağına göre:
// { kaynak: [ülke, ...] }. sources verilirse yalnızca o kaynakların ülkeleri.
function gapsOf(dayData, sources = ALL_SOURCES) {
  const out = {};
  for (const zone of Object.values(ZONES).sort()) {
    if (!sources.includes(ownerOf(zone))) continue;
    const data = dayData.zones?.[zone];
    const complete = data && filledSteps(data.demand) === STEPS && generationSteps(data.generation) === STEPS && Object.values(data.generation).every(s => !s.some(Number.isFinite) || filledSteps(s) === STEPS);
    if (!complete) (out[ownerOf(zone)] ??= []).push(zone);
  }
  return out;
}

// Hedef dizide boş (null) olan adımları taze diziden doldurur; dolu adıma dokunmaz. Dönüş: doldurulan adım sayısı.
function fillMissing(target, fresh) {
  if (!Array.isArray(target) || !Array.isArray(fresh)) return 0;
  let count = 0;
  for (let i = 0; i < Math.min(target.length, fresh.length); i++) {
    if (target[i] == null && fresh[i] != null) {
      target[i] = fresh[i];
      count++;
    }
  }
  return count;
}

// Kesin günlerde yalnız eksik değerleri tamamla. Ölçülen sıfır da dolu bir değerdir.
async function topUpDay(date, gaps) {
  const file = dayFile(date);
  const day = unmark(JSON.parse(readFileSync(file)));
  const startMs = startOf(date);
  const nulls = () => new Array(STEPS).fill(null);
  const report = [];
  let filled = 0;
  for (const [source, zones] of Object.entries(gaps)) {
    const result = await COLLECTORS[source](date, startMs, { refresh: true, extras: false, onlyZones: new Set(zones) });
    if (result.skipped) {
      console.log(`  ${source} atlandı: ${result.skipped}`);
      continue;
    }
    for (const problem of result.problems || []) console.log(`  not: ${problem}`);
    for (const zone of zones) {
      const fresh = result.zones?.[zone];
      if (!fresh) continue;
      const target = (day.zones[zone] ??= { generation: {}, demand: nulls(), resolutionMinutes: null });
      target.demand ??= nulls();
      target.generation ??= {};
      for (const id of sourceIds) target.generation[id] ??= nulls();
      // Önce yalnızca boş adımlar sayılır (değiştirmeden): ilerleme yoksa bu ülkeye dokunulmaz.
      const gained = (target.demand.filter((v, i) => v == null && fresh.demand?.[i] != null).length)
        + Array.from({ length: STEPS }, (_, i) => sourceIds.some((id) => target.generation[id][i] == null && fresh.generation?.[id]?.[i] != null)).filter(Boolean).length;
      if (gained === 0) continue;
      const demand = fillMissing(target.demand, fresh.demand);
      const generation = fillGeneration(target.generation, fresh.generation);
      if (target.resolutionMinutes == null && fresh.resolutionMinutes != null) target.resolutionMinutes = fresh.resolutionMinutes;
      // Kaynak atfı: veri eklenen ülke, kaynağının atıf kaydında yer alır (ör. NESO'nun istediği kaynak ifadesi).
      day.meta.attribution ??= [];
      const credit = day.meta.attribution.find((entry) => (entry.id || "energy-charts") === source);
      if (!credit) day.meta.attribution.push({ ...ATTRIBUTION[source], zones: [zone] });
      else if (Array.isArray(credit.zones) && !credit.zones.includes(zone)) credit.zones.push(zone);
      report.push(`${zone} talep +${demand}, üretim +${generation} (yalnızca boşluklar)`);
      filled += gained;
    }
  }
  if (filled === 0) {
    console.log(`${date}: kaynaklarda henüz yeni veri yok, dosya değiştirilmedi`);
    return false;
  }
  day.meta.toppedUpAt = new Date().toISOString();
  day.zones = Object.fromEntries(Object.entries(day.zones).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(file, JSON.stringify(reconcile(day)));
  const summary = `${date} tamamlandı (adım): ${report.join("; ")}`;
  console.log(summary);
  annotate("notice", summary);
  return true;
}

// Bir günü toplar. Yalnızca çalıştırılan kaynakların ülkeleri yenilenir; gün dosyasındaki diğerleri korunur.
async function collectDay(date, options) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Tarih YYYY-AA-GG biçiminde olmalı: ${date}`);
  const startMs = startOf(date);
  const isOver = startMs + DAY_MS <= Date.now();
  const settled = startMs + DAY_MS + SETTLE_MS <= Date.now();
  const file = dayFile(date);
  const previous = existsSync(file) ? unmark(JSON.parse(readFileSync(file))) : null;
  // "auto": tahmin ve ticaret bu kaynak için dosyada zaten varsa yeniden istenmez. EPİAŞ'ta bunlar yalnızca
  // iki ek istek olduğu için her seferinde alınır.
  const owned = (source) => Object.entries(previous?.zones || {}).filter(([zone]) => ownerOf(zone) === source).map(([, data]) => data);
  const hadExtras = (source) => owned(source).some((data) => data.trade) && owned(source).some((data) => data.price);
  const wantsExtras = (source) => options.extras === "on" || (options.span && source === "epias") || (options.extras === "auto" && (source === "epias" || !hadExtras(source)));
  const withExtras = new Set();
  const zones = { ...(previous?.zones || {}) };
  const attribution = new Map(
    (previous?.meta.attribution || []).map((entry) => [entry.id || "energy-charts", { ...entry, id: entry.id || "energy-charts" }]),
  );
  const problems = [];
  const foreignPrices = {};
  let updated = 0;
  let europeReady = false;
  for (const source of options.sources) {
    const sourceOptions = { ...options, extras: wantsExtras(source) };
    // Tahmin ve ticaret yeniden istenmiyorsa, fiyatı eksik kalan ülkelerin fiyatı yine de denenir.
    if (source === "energy-charts" && !sourceOptions.extras) sourceOptions.priceRetry = priceGaps(previous);
    const result = await COLLECTORS[source](date, startMs, sourceOptions);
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
    // Kısmi yanıtta eksilen ülke veya adım silinmez. Yeni ölçülen sıfır da bir değerdir.
    for (const zone of covered) {
      const fresh = result.zones[zone], before = zones[zone];
      if (before) {
        fillMissing(fresh.demand, before.demand);
        if (fresh.generation) fillGeneration(fresh.generation, before.generation);
        for (const key of ["price", "trade", "forecast", "forecastType"]) {
          if (before[key] && !fresh[key]) fresh[key] = before[key];
        }
        for (const key of ["eur", "try"]) fillMissing(fresh.price?.[key], before.price?.[key]);
        fillMissing(fresh.trade?.net, before.trade?.net);
        if (fresh.forecastType === before.forecastType) {
          for (const [key, values] of Object.entries(before.forecast || {})) fillMissing(fresh.forecast?.[key], values);
        }
        // Yeniden toplamada kaynağın artık vermediği komşu ya da adım da silinmez.
        if (options.span && fresh.trade?.kind === before.trade?.kind) {
          for (const [partner, values] of Object.entries(before.trade?.partners || {})) {
            if (fresh.trade.partners[partner]) fillMissing(fresh.trade.partners[partner], values);
            else fresh.trade.partners[partner] = values;
          }
        }
      }
      zones[zone] = fresh;
    }
    if (source === "energy-charts") {
      const n = covered.filter((zone) => generationSteps(result.zones[zone].generation) > 0).length;
      europeReady = !result.incomplete && n >= Math.ceil((Object.keys(ZONES).length - NOT_COVERED.size) / 2);
    }
    Object.assign(foreignPrices, result.foreignPrices || {});
    if (sourceOptions.extras) withExtras.add(source);
    const credited = [...new Set([...(attribution.get(source)?.zones || []), ...covered])].sort();
    attribution.set(source, { ...ATTRIBUTION[source], zones: credited });
    // Yalnızca fiyatı yeniden denenen çalışmada liste o ülkelerden ibarettir; önceki atıf listesiyle birleştirilir.
    for (const [extra, list] of Object.entries(result.alsoCredit || {})) {
      const zones = [...new Set([...(attribution.get(extra)?.zones || []), ...list])].sort();
      attribution.set(extra, { ...ATTRIBUTION[extra], zones });
    }
    updated++;
  }
  // Başka kaynaktan alınan fiyatlar ilgili ülkeye eklenir; ülkenin üretim verisi yoksa yalnız fiyatla durur.
  for (const [zone, price] of Object.entries(foreignPrices)) {
    const nulls = () => new Array(STEPS).fill(null);
    zones[zone] ??= { generation: Object.fromEntries(sourceIds.map((id) => [id, nulls()])), demand: nulls(), resolutionMinutes: null };
    fillMissing(price.eur, zones[zone].price?.eur);
    zones[zone].price = price;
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
  // Süren günün dosyası, ülkelerin en az yarısının üretim verisi gelene kadar yazılmaz. Gece yarısından
  // sonraki ilk saatlerde yalnızca hızlı yayımlayan birkaç kaynak veri verir; dosya o hâliyle yayımlansa
  // site yeni günü neredeyse boş bir haritayla açardı. Bu sürede site bir önceki günü gösterir.
  const withGeneration = Object.values(zones).filter((zone) => generationSteps(zone.generation) > 0).length;
  const needed = isOver && !options.live && !options.finalize ? 1 : Math.ceil(Object.keys(ZONES).length / 2);
  if (withGeneration < needed) {
    // Önceki çalışmadan kalan (yayından devralınan) yetersiz dosya da kaldırılır, yoksa yayımlanırdı.
    if (!isOver && existsSync(file) && !previous?.meta.final) unlinkSync(file);
    console.log(`${date}: henüz yeterli veri yok (${withGeneration}/${Object.keys(ZONES).length} ülke), dosya yazılmadı`);
    return false;
  }
  // Kesinleşmiş gün: gün bitmiş, kaynakların veriyi tamamlaması için yeterli süre geçmiş ve Avrupa verisi
  // tahmin/ticaretle birlikte bu çalıştırmada alınmış (ya da dosya zaten kesinleşmiş). Türkiye verisi o
  // anda alınamadıysa gün yine kesinleşir; aksi halde her saat baştan toplanırdı.
  // Kesinleşmiş gün yalnızca yeni ya da geç gelen kaynaklarla tamamlanıyorsa (options.patch) kesin kalır.
  const alreadyFinal = previous?.meta.final === true && ((previous.meta.version || 1) >= DATA_VERSION || options.patch === true);
  const final = settled && ((!options.live && europeReady && withExtras.has("energy-charts")) || alreadyFinal);
  if (options.finalize && !final) {
    console.log(`${date}: Avrupa yanıtı eksik, önceki dosya korundu`);
    return false;
  }
  // Yeniden toplama ancak Avrupa yanıtının tamamı alındıysa yazılır; yoksa gün toplanmış sayılır, bir daha denenmezdi.
  if (options.span && options.sources.includes("energy-charts") && !europeReady) {
    annotate("warning", `${date}: Avrupa yanıtı eksik, yeniden toplanmadı`);
    console.log(`${date}: Avrupa yanıtı eksik, önceki dosya korundu`);
    return false;
  }
  if (options.live && !europeReady) annotate("warning", `${date}: Avrupa kaynağı eksik, geçici veri korundu`);

  const out = {
    meta: {
      sample: false,
      date,
      timezone: "Europe/Istanbul",
      start: new Date(startMs).toISOString(),
      stepMinutes: STEP_MINUTES,
      unit: { generation: "MW", demand: "MW", forecast: "MW", trade: "MW", price: "EUR/MWh" },
      tradeSign: "pozitif = ithalat, negatif = ihracat",
      collectedAt: new Date().toISOString(),
      partial: !isOver,
      final,
      version: DATA_VERSION,
      attribution: [...attribution.values()],
    },
    sources: sourceIds,
    zones: Object.fromEntries(Object.entries(zones).sort(([a], [b]) => a.localeCompare(b))),
  };
  mkdirSync(new URL("public/data/days/", root), { recursive: true });
  writeFileSync(file, JSON.stringify(reconcile(out)));
  console.log(`${date}: ${Object.keys(zones).length} ülke yazıldı${final ? " (kesinleşti)" : isOver ? "" : " (gün sürüyor)"}`);
  return true;
}

// Dizin, klasördeki gün dosyalarından yeniden kurulur. updatedAt, açık duran sayfanın yeni veriyi fark
// etmesi içindir. collected, kesinleşmiş her günün son toplanma anıdır; gün dosyalarını saklayan bir okuyucu
// yeniden toplanan günü bununla fark eder.
function updateIndex() {
  mkdirSync(new URL("public/data/days/", root), { recursive: true });
  const days = readdirSync(new URL("public/data/days/", root))
    .map((name) => name.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1])
    .filter(Boolean)
    .sort();
  const collected = {};
  for (const date of days) {
    const { meta } = JSON.parse(readFileSync(dayFile(date)));
    if (meta.final && meta.collectedAt) collected[date] = meta.collectedAt;
  }
  const index = { latest: days[days.length - 1], days, updatedAt: new Date().toISOString(), collected };
  writeFileSync(new URL("public/data/index.json", root), JSON.stringify(index, null, 2) + "\n");
}

// Son "count" günden, bitmiş ve kaynaklarca tamamlanmış olup dosyası kesinleşmemiş olanlar (en yenisi önce).
function pendingDays(count) {
  const today = turkeyDate(Date.now());
  const out = [];
  for (let back = 1; back <= count; back++) {
    const date = turkeyDate(startOf(today) - back * DAY_MS + DAY_MS / 2);
    if (startOf(date) + DAY_MS + SETTLE_MS > Date.now()) continue;
    const file = dayFile(date);
    if (existsSync(file)) {
      const { meta } = JSON.parse(readFileSync(file));
      if (meta.final && ((meta.version || 1) >= DATA_VERSION || upgradeOf(meta))) continue;
    }
    out.push(date);
  }
  return out;
}

// Önceki sürümde kesinleşmiş gün, baştan toplanmadan yalnızca yeni kaynaklarla tamamlanabiliyorsa o kaynaklar.
const upgradeOf = (meta) => ((meta.version || 1) === DATA_VERSION - 1 ? UPGRADE_SOURCES[meta.version || 1] : null);

// Kesinleşmiş olup tamamlanacak günler (hızlıdır): önceki sürümden yükseltme ({ date, sources }) ya da, gün
// bittikten sonraki belirli saat aralıklarında, geç gelen veriyle tamamlama ({ date, topUp: { kaynak: [ülke] } }).
function patchDays(count) {
  const today = turkeyDate(Date.now());
  const out = [];
  for (let back = 1; back <= count; back++) {
    const date = turkeyDate(startOf(today) - back * DAY_MS + DAY_MS / 2);
    const file = dayFile(date);
    if (!existsSync(file)) continue;
    const { meta, zones } = JSON.parse(readFileSync(file));
    if (!meta.final) continue;
    if ((meta.version || 1) < DATA_VERSION) {
      if (upgradeOf(meta)) out.push({ date, sources: upgradeOf(meta) });
      continue;
    }
    // Geç gelen veri: gün bittikten sonraki belirli saat aralıklarında, eksik adımı olan ülkeler tamamlanır.
    const hours = (Date.now() - (startOf(date) + DAY_MS)) / 3600000;
    if (!TOP_UP_WINDOWS_H.some(([from, to]) => hours >= from && hours < to)) continue;
    const gaps = gapsOf({ zones }, requestedSources);
    if (Object.keys(gaps).length > 0) out.push({ date, topUp: gaps });
  }
  return out;
}

// Kesinleşmiş olup yeniden toplanma sırası gelen günler (en yenisi önce). Eksik adımların tamamlanması
// (toppedUpAt) toplama sayılmaz: orada dolu değerler değişmez.
function renewDays() {
  const today = turkeyDate(Date.now());
  const out = [];
  for (let back = 1; back <= Math.max(...RENEW_AFTER_DAYS) + RENEW_TRY_DAYS; back++) {
    const date = turkeyDate(startOf(today) - back * DAY_MS + DAY_MS / 2);
    if (!existsSync(dayFile(date))) continue;
    const { meta } = JSON.parse(readFileSync(dayFile(date)));
    if (!meta.final || (meta.version || 1) < DATA_VERSION) continue;
    const due = RENEW_AFTER_DAYS.some((days) => {
      const from = startOf(date) + (1 + days) * DAY_MS;
      return Date.now() >= from && Date.now() < from + RENEW_TRY_DAYS * DAY_MS && !(Date.parse(meta.collectedAt) >= from);
    });
    if (due) out.push(date);
  }
  return out;
}

// Günleri kaynakların güncel değerleriyle yeniden toplar. Dönüş: yazılan günler.
async function renew(dates, options) {
  const written = [];
  let span = null;
  for (const date of [...dates].sort()) {
    const startMs = startOf(date);
    if (!span || startMs + DAY_MS > span.startMs + RENEW_SPAN_DAYS * DAY_MS) {
      const last = [...dates].sort().filter((d) => startOf(d) + DAY_MS <= startMs + RENEW_SPAN_DAYS * DAY_MS).at(-1);
      span = { startMs, endMs: startOf(last) + DAY_MS, responses: new Map() };
    }
    console.log(`${date} yeniden toplanıyor...`);
    if (await collectDay(date, { ...options, extras: "off", span })) written.push(date);
  }
  return written;
}

// "2026-12-04:2026-12-27" -> aradaki bütün günler
function expandRange(text) {
  const [first, last = first] = text.split(":");
  if (![first, last].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) || first > last) throw new Error(`Gün ya da aralık anlaşılamadı: ${text}`);
  const out = [];
  for (let ms = startOf(first) + DAY_MS / 2; turkeyDate(ms) <= last; ms += DAY_MS) out.push(turkeyDate(ms));
  return out;
}

const args = process.argv.slice(2);
const sourceArg = (args.find((a) => a.startsWith("--source=")) || "--source=all").slice(9);
const requestedSources = sourceArg === "all" ? ALL_SOURCES : sourceArg.split(",").map((source) => source.trim());
const unknownSources = requestedSources.filter((source) => !ALL_SOURCES.includes(source));
if (unknownSources.length > 0) {
  console.error(`Bilinmeyen kaynak: ${unknownSources.join(", ")} (seçenekler: all, ${ALL_SOURCES.join(", ")})`);
  process.exit(1);
}
const value = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const live = args.includes("--live");
const today = args.includes("--today") || live;
const finalize = Number(value("finalize") || 0);
const explicit = args.filter((a) => !a.startsWith("--"));
// Yalnızca süren günler isteniyorsa varsayılan "auto", aksi halde "on".
const extrasArg = args.includes("--no-extras") ? "off" : value("extras") || (today && explicit.length === 0 && !finalize ? "auto" : "on");
if (!["on", "off", "auto"].includes(extrasArg)) {
  console.error(`Bilinmeyen --extras değeri: ${extrasArg}`);
  process.exit(1);
}
const options = {
  live, finalize: finalize > 0,
  refresh: args.includes("--refresh"),
  extras: extrasArg,
  sources: requestedSources,
};
const pending = finalize > 0 ? pendingDays(finalize).slice(0, Number(value("max") || finalize)) : [];
// Tamamlama, sayı sınırına bakılmadan önce yapılır: yalnızca eksik ülkeler istenir (Energy-Charts'ta ülke başına
// 31 sn), birkaç dakikayı geçmez.
const patches = finalize > 0 && !pending.length ? patchDays(finalize) : [];
// Yeni gün ve eksik tamamlama önce gelir; yeniden toplama başka iş yokken yapılır (yaklaşık 15 dakika).
const renewals = finalize > 0 && !pending.length && !patches.length ? renewDays() : [];
const todayDate = turkeyDate(Date.now());
const yesterdayDate = turkeyDate(startOf(todayDate) - DAY_MS / 2);
const yesterdayOpen = !(existsSync(dayFile(yesterdayDate)) && JSON.parse(readFileSync(dayFile(yesterdayDate))).meta.final);
const dates = [...explicit, ...pending, ...(live && yesterdayOpen ? [yesterdayDate] : []), ...(today ? [todayDate] : [])];
const pendingArg = Number(value("pending") || 0);
if (pendingArg > 0) {
  const waiting = [...new Set([...pendingDays(pendingArg), ...patchDays(pendingArg).map((patch) => patch.date), ...renewDays()])];
  console.error(`Kesinleştirilecek ya da tamamlanacak günler: ${waiting.length ? waiting.join(", ") : "yok"}`);
  console.log(waiting.length);
} else if (args.includes("--topup")) {
  // Belirtilen kesinleşmiş günler, pencereyi beklemeden tamamlanır (yalnızca eksik adımlar).
  if (explicit.length === 0) {
    console.error("Kullanım: npm run collect -- --topup <YYYY-AA-GG ...>");
    process.exitCode = 1;
  }
  for (const date of explicit) {
    const existing = existsSync(dayFile(date)) ? JSON.parse(readFileSync(dayFile(date))) : null;
    if (!existing?.meta.final || (existing.meta.version || 1) < DATA_VERSION) {
      console.error(`${date}: güncel sürümle kesinleşmiş gün dosyası yok; önce toplanmalı (ya da --finalize ile yükseltilmeli)`);
      process.exitCode = 1;
      continue;
    }
    const gaps = gapsOf(existing, requestedSources);
    if (Object.keys(gaps).length === 0) {
      console.log(`${date}: eksik adım yok`);
      continue;
    }
    console.log(`${date} tamamlanıyor (${Object.entries(gaps).map(([source, list]) => `${source}: ${list.join(", ")}`).join("; ")})...`);
    await topUpDay(date, gaps);
  }
} else if (args.includes("--renew")) {
  // Belirtilen kesinleşmiş günler, sırası beklenmeden yeniden toplanır.
  const wanted = [...new Set(explicit.flatMap(expandRange))];
  const ready = wanted.filter((date) => existsSync(dayFile(date)) && JSON.parse(readFileSync(dayFile(date))).meta.final);
  for (const date of wanted) if (!ready.includes(date)) console.error(`${date}: kesinleşmiş gün dosyası yok, atlandı`);
  const written = await renew(ready, options);
  updateIndex();
  if (written.length === 0 || written.length < wanted.length) process.exitCode = 1;
} else if (args.includes("--index")) {
  updateIndex();
} else if (renewals.length > 0) {
  // Alınamazsa günler olduğu gibi kalır ve sonraki çalışmada yeniden denenir.
  await renew(renewals, options);
  updateIndex();
} else if (dates.length === 0 && patches.length === 0) {
  if (finalize > 0) {
    console.log("Kesinleştirilecek gün yok.");
  } else {
    console.error("Kullanım: npm run collect -- <YYYY-AA-GG ...> | --today | --live | --finalize=N [--max=M] | --topup <YYYY-AA-GG ...> | --renew <YYYY-AA-GG[:YYYY-AA-GG] ...> | --index [--source=all|kaynak,kaynak] [--extras=on|off|auto] [--refresh]");
    process.exitCode = 1;
  }
} else {
  const written = [];
  for (const { date, sources, topUp } of patches) {
    if (topUp) {
      console.log(`${date} geç gelen veriyle tamamlanıyor (${Object.entries(topUp).map(([source, list]) => `${source}: ${list.join(", ")}`).join("; ")})...`);
      if (await topUpDay(date, topUp)) written.push(date);
      continue;
    }
    console.log(`${date} tamamlanıyor (${sources.join(", ")})...`);
    if (await collectDay(date, { ...options, sources, patch: true })) written.push(date);
  }
  const patchExplicit = args.includes("--patch");
  for (const date of dates) {
    console.log(`${date} toplanıyor...`);
    if (await collectDay(date, { ...options, patch: patchExplicit && explicit.includes(date) })) written.push(date);
    else if (pending.includes(date)) {
      annotate("error", `${date} kesinleştirilemedi. Sonraki zamanlanmış çalışmada tekrar denenecek.`);
      process.exitCode = 1;
    }
  }
  updateIndex();
  // Açıkça istenen günlerin hiçbiri yazılamadıysa bu bir hatadır (ör. kimlik bilgisi eksik).
  if (written.length === 0 && explicit.length > 0) process.exitCode = 1;
}
