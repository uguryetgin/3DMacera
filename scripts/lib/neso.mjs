// Büyük Britanya: National Energy System Operator (NESO) veri portalı (api.neso.energy, CKAN).
// Lisans: NESO Open Data Licence v1.0 (Open Government Licence v3.0 temelli;
// https://www.neso.energy/data-portal/neso-open-licence). Zorunlu kaynak ifadesi:
// "Supported by National Energy SO Open Data".
//
// Üretim: "Historic generation mix" veri seti; yarım saatlik, zaman damgası UTC (yaz günlerinde güneş
// tepesinin 12:00'ye denk gelmesiyle doğrulandı), neredeyse gerçek zamanlı güncellenir. IMPORTS üretim
// değildir, alınmaz; STORAGE pompaj depolamadır ve Energy-Charts'taki gibi hidroya sayılır.
// Talep: "Demand Data Update" veri seti; yarım saatlik uzlaştırma dönemleri (İngiltere yerel saati), günde
// bir kez güncellenir, yalnızca gerçekleşen ("A") satırlar alınır. Talep = ulusal talep (ND) + dağıtım
// şebekesine bağlı (gömülü) rüzgâr ve güneş üretimi; bu, üretim karışımındaki gömülü rüzgâr ve güneşle
// tutarlı bir toplam talep verir.

export const API = "https://api.neso.energy/api/3/action/datastore_search_sql";
export const GENERATION_RESOURCE = "f93d1835-75bc-43e5-84ad-12472b180a98";
export const DEMAND_RESOURCE = "177f6fa4-ae49-4182-81ea-0c6b35f26ca6";

const CLASS_MAP = {
  hydro: ["HYDRO", "STORAGE"],
  gas: ["GAS"],
  wind: ["WIND", "WIND_EMB"],
  solar: ["SOLAR"],
  coal: ["COAL"],
  nuclear: ["NUCLEAR"],
  other: ["BIOMASS", "OTHER"],
};
const HALF_HOUR_MS = 30 * 60000;

const iso = (ms) => new Date(ms).toISOString().slice(0, 19);
const sqlUrl = (sql) => `${API}?sql=${encodeURIComponent(sql)}`;

export function generationUrl(startMs) {
  return sqlUrl(
    `SELECT * FROM "${GENERATION_RESOURCE}" WHERE "DATETIME" >= '${iso(startMs)}' AND "DATETIME" < '${iso(startMs + 24 * 3600000)}' ORDER BY "DATETIME"`,
  );
}

// Türkiye günü (21:00 UTC'den 21:00 UTC'ye) iki İngiltere takvim gününe yayılır.
export function demandUrl(startMs) {
  const first = iso(startMs).slice(0, 10);
  const last = iso(startMs + 24 * 3600000 - 1).slice(0, 10);
  return sqlUrl(
    `SELECT * FROM "${DEMAND_RESOURCE}" WHERE "SETTLEMENT_DATE" >= '${first}' AND "SETTLEMENT_DATE" <= '${last}' AND "FORECAST_ACTUAL_INDICATOR" = 'A' ORDER BY "SETTLEMENT_DATE", "SETTLEMENT_PERIOD"`,
  );
}

// Yarım saatlik bir değeri gün dosyasının adımlarına yayar (15 dakikalık adımda iki adım).
function spread(target, ms, value, startMs, steps, stepMinutes) {
  const stepMs = stepMinutes * 60000;
  for (let t = ms; t < ms + HALF_HOUR_MS; t += stepMs) {
    const i = Math.floor((t - startMs) / stepMs);
    if (i >= 0 && i < steps) target[i] = value;
  }
}

const num = (value) => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

export function convertGeneration(records, sourceIds, startMs, steps, stepMinutes) {
  const notes = [];
  const generation = Object.fromEntries(sourceIds.map((id) => [id, new Array(steps).fill(null)]));
  let used = 0;
  for (const record of records) {
    const ms = Date.parse(`${String(record.DATETIME).slice(0, 19)}Z`);
    if (!Number.isFinite(ms)) continue;
    const values = {};
    let complete = true;
    for (const id of sourceIds) {
      let sum = 0;
      for (const column of CLASS_MAP[id] || []) {
        const value = num(record[column]);
        if (value == null) complete = false;
        else sum += Math.max(0, value);
      }
      values[id] = Math.round(sum);
    }
    if (!complete) continue;
    used++;
    for (const id of sourceIds) spread(generation[id], ms, values[id], startMs, steps, stepMinutes);
  }
  if (used === 0) return { generation: null, notes: [...notes, "üretim: kullanılabilir değer yok"] };
  return { generation, notes };
}

// İngiltere yerel saatinin (Europe/London) UTC'den farkı, verilen anda.
function londonOffsetMs(utcMs) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - utcMs;
}
// Uzlaştırma gününün başı (yerel gece yarısı) UTC olarak; saat değişimi 01:00'de olduğu için gece yarısı
// her zaman tek anlamlıdır. Dönemler bu andan itibaren yarım saatlik dilimlerdir (yaz saati günlerinde 46 ya da 50).
const londonMidnight = (date) => {
  const guess = Date.parse(`${date}T00:00:00Z`);
  return guess - londonOffsetMs(guess);
};

export function convertDemand(records, startMs, steps, stepMinutes) {
  const demand = new Array(steps).fill(null);
  for (const record of records) {
    if (record.FORECAST_ACTUAL_INDICATOR !== "A") continue;
    const date = String(record.SETTLEMENT_DATE).slice(0, 10);
    const period = num(record.SETTLEMENT_PERIOD);
    const national = num(record.ND);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || period == null || national == null || national <= 0) continue;
    const value = national + Math.max(0, num(record.EMBEDDED_WIND_GENERATION) ?? 0) + Math.max(0, num(record.EMBEDDED_SOLAR_GENERATION) ?? 0);
    spread(demand, londonMidnight(date) + (period - 1) * HALF_HOUR_MS, Math.round(value), startMs, steps, stepMinutes);
  }
  return demand;
}
