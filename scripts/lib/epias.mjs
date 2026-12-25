// EPİAŞ Şeffaflık Platformu (seffaflik.epias.com.tr) servislerinden Türkiye verisini çeker ve
// bu projenin günlük dosya biçimine çevirir. Servis tanımları platformun teknik dokümanından alınmıştır.
// Kimlik bilgileri yalnızca ortam değişkenlerinden okunur; hiçbir yere yazdırılmaz ya da kaydedilmez.

const LOGIN_URL = "https://giris.epias.com.tr/cas/v1/tickets";
const API = "https://seffaflik.epias.com.tr/electricity-service/v1";
const TURKEY_OFFSET_MS = 3 * 3600000;

export const SERVICES = {
  generation: "/generation/data/realtime-generation", // kaynak bazında saatlik üretim
  consumption: "/consumption/data/realtime-consumption", // saatlik tüketim (2 saat geriden gelir)
  wind: "/renewables/data/res-generation-and-forecast", // izlenebilen RES'lerin üretimi ve tahmini
  nominal: "/transmission/data/nominal-capacity", // sınır ötesi ikili anlaşmalar: alış ve satış miktarı
  price: "/markets/dam/data/mcp", // gün öncesi piyasası takas fiyatı (PTF): TL, EUR ve USD
};

// Üretim alanları -> haritadaki yedi sınıf. "nuclear" alanı dokümanda henüz yok; eklenirse tanınır.
const FIELD_MAP = {
  hydro: ["dammedHydro", "river"],
  gas: ["naturalGas", "lng"],
  wind: ["wind"],
  solar: ["sun"],
  coal: ["lignite", "importCoal", "blackCoal", "asphaltiteCoal"],
  nuclear: ["nuclear"],
  other: ["fueloil", "geothermal", "biomass", "naphta", "wasteheat"],
};
const NOT_GENERATION = new Set(["total", "importExport", "date", "hour"]);

// Giriş: geçici bilet (TGT) döner; bilet iki saat geçerlidir.
export async function login(username, password) {
  const response = await fetch(LOGIN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/plain" },
    body: new URLSearchParams({ username, password }),
  });
  const text = (await response.text()).trim();
  if (response.status !== 201 || !text.startsWith("TGT-")) {
    throw new Error(`EPİAŞ girişi başarısız (HTTP ${response.status})`);
  }
  return text;
}

// Bir servisten bir günün kayıtlarını ister. Dönüş: kayıt dizisi.
export async function fetchDay(tgt, service, date) {
  const call = async (endDate) => {
    const response = await fetch(API + service, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", TGT: tgt },
      body: JSON.stringify({ startDate: `${date}T00:00:00+03:00`, endDate }),
    });
    return response;
  };
  // Bitiş anı olarak önce günün sonu denenir; servis yalnızca gün başını kabul ediyorsa ona düşülür.
  let response = await call(`${date}T23:59:59+03:00`);
  if (response.status === 400) response = await call(`${date}T00:00:00+03:00`);
  if (!response.ok) {
    // Hata ayıklama için yanıtın başı eklenir; bilet değeri geçiyorsa gizlenir.
    const text = (await response.text().catch(() => "")).split(tgt).join("***").replace(/\s+/g, " ").slice(0, 200);
    throw new Error(`HTTP ${response.status}${text ? ` — ${text}` : ""}`);
  }
  const json = await response.json();
  const items = json.items ?? json.body?.items;
  if (!Array.isArray(items)) throw new Error(`yanıtta kayıt listesi (items) yok; alanlar: ${Object.keys(json).join(", ")}`);
  return items;
}

// Kaydın zamanı (UTC ms). Saat ayrı bir "HH:MM" alanında geliyorsa tarihle birleştirilir.
function timeOf(item, clockField) {
  const clock = typeof item[clockField] === "string" ? item[clockField] : "";
  if (/^\d{4}-\d{2}-\d{2}T/.test(clock)) return Date.parse(clock);
  const base = Date.parse(item.date);
  const match = clock.match(/^(\d{1,2}):(\d{2})/);
  if (!match || Number.isNaN(base)) return base;
  const dayStart = Math.floor((base + TURKEY_OFFSET_MS) / 86400000) * 86400000 - TURKEY_OFFSET_MS;
  return dayStart + Number(match[1]) * 3600000 + Number(match[2]) * 60000;
}

// Kayıtları 15 dakikalık ızgaraya yerleştirir. Kayıt aralığı ızgaradan genişse (ör. saatlik) değer o
// aralığın tüm adımlarına yazılır; darsa (ör. 10 dakikalık) adıma düşen kayıtların ortalaması alınır.
function toGrid(items, clockField, pick, startMs, steps, stepMinutes, digits = 0) {
  const factor = 10 ** digits;
  const stepMs = stepMinutes * 60000;
  const points = items
    .map((item) => ({ time: timeOf(item, clockField), value: pick(item) }))
    .filter((p) => Number.isFinite(p.time) && typeof p.value === "number" && Number.isFinite(p.value))
    .sort((a, b) => a.time - b.time);
  const gaps = points.slice(1).map((p, i) => p.time - points[i].time).filter((gap) => gap > 0);
  const interval = gaps.length ? Math.min(...gaps) : 3600000;
  const span = Math.max(1, Math.round(interval / stepMs));
  const sums = new Array(steps).fill(0);
  const counts = new Array(steps).fill(0);
  for (const point of points) {
    const first = Math.floor((point.time - startMs) / stepMs);
    for (let step = first; step < first + span; step++) {
      if (step < 0 || step >= steps) continue;
      sums[step] += point.value;
      counts[step]++;
    }
  }
  return {
    values: sums.map((sum, i) => (counts[i] ? Math.round((sum / counts[i]) * factor) / factor : null)),
    resolutionMinutes: Math.round(interval / 60000),
  };
}

const anyValue = (values) => values.some((v) => v !== null);

// Kaynak bazında üretim. Dönüş: { generation, resolutionMinutes, notes } ya da veri yoksa generation null.
export function convertGeneration(items, sourceIds, startMs, steps, stepMinutes) {
  const notes = [];
  const classOf = new Map();
  for (const [sourceId, fields] of Object.entries(FIELD_MAP)) for (const field of fields) classOf.set(field, sourceId);
  // Dokümanda olmayan sayısal alan üretim sayılıp "other"a eklenir ve not düşülür.
  for (const item of items) {
    for (const [field, value] of Object.entries(item)) {
      if (typeof value !== "number" || NOT_GENERATION.has(field) || classOf.has(field)) continue;
      notes.push(`tanınmayan üretim alanı "other" sayıldı: ${field}`);
      classOf.set(field, "other");
    }
  }
  const sumFor = (sourceId) => (item) => {
    let sum = 0, count = 0;
    for (const [field, target] of classOf) {
      if (target !== sourceId || !Number.isFinite(item[field])) continue;
      sum += Math.max(0, item[field]);
      count++;
    }
    return count ? sum : null;
  };
  const generation = {};
  let resolutionMinutes = 60;
  for (const sourceId of sourceIds) {
    const grid = toGrid(items, "hour", sumFor(sourceId), startMs, steps, stepMinutes);
    generation[sourceId] = grid.values;
    resolutionMinutes = grid.resolutionMinutes;
  }
  if (!sourceIds.some(id => anyValue(generation[id]))) return { generation: null, resolutionMinutes, notes: [...notes, "üretim kaydı yok"] };
  // Denetim: sınıfların toplamı, servisin verdiği toplamla (uluslararası kalem hariç) uyuşmalı.
  let off = 0;
  for (const item of items) {
    if (typeof item.total !== "number") continue;
    const ours = sourceIds.reduce((sum, id) => sum + sumFor(id)(item), 0);
    const theirs = item.total - (item.importExport ?? 0);
    if (Math.abs(ours - theirs) > Math.max(50, 0.02 * Math.abs(theirs)) && Math.abs(ours - item.total) > Math.max(50, 0.02 * Math.abs(item.total))) off++;
  }
  if (off > 0) notes.push(`${off} kayıtta sınıf toplamı servisin toplamıyla uyuşmuyor`);
  const filled = generation[sourceIds[0]].filter((v) => v !== null).length;
  if (filled < steps) notes.push(`${steps - filled}/${steps} adımda üretim verisi yok`);
  // "Uluslararası" kalemi: gerçekleşen net sınır ötesi alışveriş (kaynağın işaretiyle, MW).
  const international = toGrid(items, "hour", (item) => item.importExport, startMs, steps, stepMinutes).values;
  return { generation, resolutionMinutes, notes, international: anyValue(international) ? international : null };
}

export function convertConsumption(items, startMs, steps, stepMinutes) {
  return toGrid(items, "time", (item) => item.consumption, startMs, steps, stepMinutes).values;
}

// Rüzgâr: izlenebilen santrallerin tahmini ve aynı santrallerin gerçekleşen üretimi.
export function convertWind(items, startMs, steps, stepMinutes) {
  const wind = toGrid(items, "date", (item) => item.forecast, startMs, steps, stepMinutes).values;
  const windActual = toGrid(items, "date", (item) => item.generation, startMs, steps, stepMinutes).values;
  return anyValue(wind) ? { wind, windActual } : null;
}

// Nomine kapasite: dokümana göre satış miktarı ithalatı, alış miktarı ihracatı gösterir.
// Net = ithalat − ihracat (pozitif ithalat). Komşu bazında döküm bu serviste yoktur.
export function convertNominal(items, startMs, steps, stepMinutes) {
  const pick = (item) =>
    typeof item.offerQuantity === "number" || typeof item.bidQuantity === "number"
      ? (item.offerQuantity ?? 0) - (item.bidQuantity ?? 0)
      : undefined;
  const net = toGrid(items, "time", pick, startMs, steps, stepMinutes).values;
  return anyValue(net) ? { net, partners: {} } : null;
}

// Piyasa takas fiyatı (PTF): EUR/MWh (kaynağın TCMB kuruyla verdiği değer) ve TL/MWh.
export function convertPrice(items, startMs, steps, stepMinutes) {
  const eur = toGrid(items, "hour", (item) => item.priceEur, startMs, steps, stepMinutes, 2).values;
  const lira = toGrid(items, "hour", (item) => item.price, startMs, steps, stepMinutes, 2).values;
  return anyValue(eur) ? { eur, try: lira, complete: true } : null;
}
