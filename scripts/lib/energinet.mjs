// Danimarka: Energinet, Energi Data Service (api.energidataservice.dk).
// Lisans: CC BY 4.0 (https://www.energidataservice.dk/terms-and-conditions; fiyat veri setleri bu lisansın
// dışındadır ve burada kullanılmaz). Kaynak gösterimi: "Energinet (www.energidataservice.dk)".
//
// Veri seti: ElectricityProdex5MinRealtime. Beş dakikalık, gerçek zamanlı ölçümlerden ölçeklenmiş üretim ve
// sınır akışları; DK1 ve DK2 fiyat bölgeleri ayrı satırlardadır. Termik santraller yakıt türüne ayrılmaz
// (100 MW altı ve üstü olarak verilir), bu yüzden "Diğer" sınıfına girer. Akışlarda pozitif değer
// Danimarka'ya ithalat, negatif değer ihracattır (veri setinin sütun açıklamaları).

export const API = "https://api.energidataservice.dk/dataset";
export const DATASET = "ElectricityProdex5MinRealtime";

// Sınır akışı sütunları ve karşı ülke. ExchangeGreatBelt, DK1 ile DK2 arasındaki iç akış olduğu için alınmaz;
// Bornholm adası İsveç'e (SE4) bağlıdır.
const PARTNERS = {
  ExchangeGermany: "DE",
  ExchangeNetherlands: "NL",
  ExchangeGreatBritain: "GB",
  ExchangeNorway: "NO",
  ExchangeSweden: "SE",
  BornholmSE4: "SE",
};
const AREAS = ["DK1", "DK2"];

// İstek adresi: Türkiye gününün başından sonuna (UTC), beş dakikalık bütün kayıtlar.
export function url(startMs) {
  const minute = (ms) => new Date(ms).toISOString().slice(0, 16);
  const end = startMs + 24 * 3600000;
  return `${API}/${DATASET}?start=${minute(startMs)}&end=${minute(end)}&timezone=UTC&sort=Minutes5UTC%20ASC&limit=0`;
}

const num = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

// Kayıtları gün dosyasının adımlarına çevirir. Bir beş dakikalık dilim ancak iki bölgenin ikisi de varsa
// sayılır; adımın değeri, içindeki tam dilimlerin ortalamasıdır.
export function convert(records, sourceIds, startMs, steps, stepMinutes) {
  const notes = [];
  const stepMs = stepMinutes * 60000;
  const slices = new Map(); // dilim zamanı -> { areas, wind, solar, other, partners }
  for (const record of records) {
    const ms = Date.parse(`${record.Minutes5UTC}Z`);
    if (!Number.isFinite(ms) || !AREAS.includes(record.PriceArea)) continue;
    let slice = slices.get(ms);
    if (!slice) slices.set(ms, (slice = { areas: new Set(), wind: 0, solar: 0, other: 0, partners: {} }));
    if (slice.areas.has(record.PriceArea)) continue;
    if (![record.OffshoreWindPower, record.OnshoreWindPower, record.SolarPower,
          record.ProductionGe100MW, record.ProductionLt100MW].every(Number.isFinite)) continue;
    slice.areas.add(record.PriceArea);
    // Gece güneşte görülen küçük eksi ölçümler sıfır sayılır.
    slice.wind += Math.max(0, num(record.OffshoreWindPower)) + Math.max(0, num(record.OnshoreWindPower));
    slice.solar += Math.max(0, num(record.SolarPower));
    slice.other += Math.max(0, num(record.ProductionGe100MW)) + Math.max(0, num(record.ProductionLt100MW));
    for (const [column, partner] of Object.entries(PARTNERS)) slice.partners[partner] = (slice.partners[partner] || 0) + num(record[column]);
  }

  const sums = Array.from({ length: steps }, () => ({ count: 0, wind: 0, solar: 0, other: 0, partners: {} }));
  let partial = 0;
  for (const [ms, slice] of slices) {
    const i = Math.floor((ms - startMs) / stepMs);
    if (i < 0 || i >= steps) continue;
    if (slice.areas.size < AREAS.length) {
      partial++;
      continue;
    }
    const sum = sums[i];
    sum.count++;
    sum.wind += slice.wind;
    sum.solar += slice.solar;
    sum.other += slice.other;
    for (const [partner, value] of Object.entries(slice.partners)) sum.partners[partner] = (sum.partners[partner] || 0) + value;
  }
  if (partial > 0) notes.push(`${partial} beş dakikalık dilimde iki bölgeden biri eksikti, sayılmadı`);

  const mean = (sum, key) => (sum.count ? Math.round(sum[key] / sum.count) : null);
  const generation = Object.fromEntries(sourceIds.map((id) => [id, new Array(steps).fill(null)]));
  const demand = new Array(steps).fill(null);
  const net = new Array(steps).fill(null);
  const partners = Object.fromEntries([...new Set(Object.values(PARTNERS))].map((code) => [code, new Array(steps).fill(null)]));
  sums.forEach((sum, i) => {
    if (sum.count !== stepMinutes / 5) return;
    const values = { wind: mean(sum, "wind"), solar: mean(sum, "solar"), other: mean(sum, "other") };
    // Hidro, gaz, kömür ve nükleer bu veri setinde ayrı verilmez: termik üretim "Diğer"dedir, nükleer yoktur.
    for (const id of sourceIds) generation[id][i] = values[id] ?? null;
    let exchange = 0;
    for (const [partner, value] of Object.entries(sum.partners)) {
      partners[partner][i] = Math.round(value / sum.count);
      exchange += value / sum.count;
    }
    net[i] = Math.round(exchange);
    // Talep = üretim + net ithalat
    demand[i] = Math.round(values.wind + values.solar + values.other + exchange);
  });

  const filled = demand.filter((v) => v != null).length;
  if (filled === 0) return { zone: null, notes: [...notes, "kullanılabilir değer yok"] };
  return {
    zone: { generation, demand, resolutionMinutes: stepMinutes, trade: { net, partners, kind: "actual" } },
    notes,
  };
}
