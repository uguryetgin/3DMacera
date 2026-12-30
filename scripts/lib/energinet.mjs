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

// Yakıtlara ayrılmış saatlik üretim ve hidroelektriğin kesinleşen değeri. İkincisi yaklaşık on gün geriden gelir.
const hourly = (dataset, startMs, columns) => {
  const minute = (ms) => new Date(ms).toISOString().slice(0, 16);
  return `${API}/${dataset}?start=${minute(startMs)}&end=${minute(startMs + 24 * 3600000)}&timezone=UTC&columns=${columns.join(",")}&limit=0`;
};
const OTHER_FUELS = ["Biomass", "Biogas", "Waste", "FossilOil"];
const FUELS = ["FossilHardCoal", "FossilGas", ...OTHER_FUELS, "HydroPower"];
export const fuelUrl = (startMs) => hourly("GenerationProdTypeExchange", startMs, ["TimeUTC", "PriceArea", "Version", ...FUELS]);
export const settlementUrl = (startMs) => hourly("ProductionConsumptionSettlement", startMs, ["HourUTC", "PriceArea", "HydroPowerMWh"]);

// Günün 24 saati: [yayın aşaması, taş kömürü, doğal gaz, diğer, hidroelektrik, hidroelektriğin aşaması]. Saat, iki bölge aynı
// aşamada tam yayımlandıysa vardır. İlk yayının hidroelektriği hep sıfırdır, ölçüm sayılmaz.
export function fuelHours(records, settled, startMs) {
  const VERSIONS = ["Final", "Preliminary", "Initial"];
  const round = (value) => Math.round(value * 10) / 10;
  const find = (list, field, hour, accept) => {
    const both = AREAS.map((area) => list.find((r) => Date.parse(`${r[field]}Z`) === startMs + hour * 3600000 && r.PriceArea === area && accept(r)));
    return both.every(Boolean) ? (...keys) => round(both.reduce((total, r) => total + keys.reduce((sum, key) => sum + r[key], 0), 0)) : null;
  };
  const rows = Array.from({ length: 24 }, (_, hour) => {
    for (const version of VERSIONS) {
      const sum = find(records, "TimeUTC", hour, (r) => r.Version === version && FUELS.every((key) => Number.isFinite(r[key])));
      if (!sum) continue;
      const hydro = find(settled, "HourUTC", hour, (r) => Number.isFinite(r.HydroPowerMWh));
      return [version, sum("FossilHardCoal"), sum("FossilGas"), sum(...OTHER_FUELS),
        ...(version !== "Initial" ? [sum("HydroPower"), version] : hydro ? [hydro("HydroPowerMWh"), "Settlement"] : [null, null])];
    }
    return null;
  });
  return rows.some(Boolean) ? rows : null;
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
  // Süren günün son adımı bütün dilimlerini bekler. Sonrası yayımlanmışken eksik kalan tek dilim artık gelmez; adım kalanların ortalamasıdır.
  const full = stepMinutes / 5, lastFull = sums.findLastIndex((sum) => sum.count === full);
  sums.forEach((sum, i) => {
    if (sum.count !== full && !(i < lastFull && sum.count === full - 1)) return;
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
