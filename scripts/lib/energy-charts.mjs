import { generationSteps } from "./generation.mjs";

// Energy-Charts "public_power" yanıtını bu projenin günlük dosya biçimine çevirir.

// Energy-Charts'ın üretim kalemleri -> haritadaki yedi sınıf.
// "coal" katı fosil yakıtları ve kömürden türetilen gazı, "other" kalan her şeyi toplar.
export const SERIES_MAP = {
  hydro: ["hydro_run_of_river", "hydro_water_reservoir", "hydro_pumped_storage"],
  gas: ["fossil_gas"],
  wind: ["wind_onshore", "wind_offshore"],
  solar: ["solar"],
  coal: ["fossil_brown_coal_lignite", "fossil_hard_coal", "fossil_coal_derived_gas", "fossil_oil_shale", "fossil_peat"],
  nuclear: ["nuclear"],
  other: ["biomass", "geothermal", "fossil_oil", "waste", "others", "other_renewables", "marine", "battery"],
};

// Üretim olmayan kalemler: talep, sınır ticareti, paylar. "_consumption" ile bitenler de dışarıda kalır.
const NOT_GENERATION = new Set([
  "load",
  "residual_load",
  "cross_border_electricity_trading",
  "renewable_share_of_load",
  "renewable_share_of_generation",
]);

const REQUIRED_LICENSE = "CC BY 4.0";

// response: API yanıtı; startMs: günün başlangıcı (UTC, ms); steps × stepMinutes: hedef ızgara.
// Dönüş: { zone, notes } — zone null ise veri kullanılamaz, neden notes içinde yazar.
export function convertPublicPower(response, sourceIds, startMs, steps, stepMinutes) {
  const notes = [];
  if (!String(response.license || "").includes(REQUIRED_LICENSE)) {
    return { zone: null, notes: [`lisans ${REQUIRED_LICENSE} değil: "${response.license}"`] };
  }
  if (response.unit !== "MW") return { zone: null, notes: [`beklenmeyen birim: ${response.unit}`] };
  const interval = response.interval_minutes;
  if (!interval || interval % stepMinutes !== 0) {
    return { zone: null, notes: [`çözünürlük ${interval} dk, ${stepMinutes} dk ızgarasına oturmuyor`] };
  }

  // Her seriyi bir sınıfa ata; tanınmayan üretim serisi "other" sayılır ve not düşülür.
  const classOf = new Map();
  for (const [sourceId, ids] of Object.entries(SERIES_MAP)) for (const id of ids) classOf.set(id, sourceId);
  const generationSeries = [];
  for (const series of response.series || []) {
    if (NOT_GENERATION.has(series.id) || series.id.endsWith("_consumption") || series.unit === "%") continue;
    if (!classOf.has(series.id)) {
      notes.push(`tanınmayan seri "other" sayıldı: ${series.id}`);
      classOf.set(series.id, "other");
    }
    if (!generationSeries.includes(series.id)) generationSeries.push(series.id);
  }

  const active = new Set();
  for (const row of response.data || []) {
    const ms = Date.parse(row.timestamp);
    if (ms < startMs + steps * stepMinutes * 60000 && ms + interval * 60000 > startMs)
      for (const id of generationSeries) if (Number.isFinite(row.values[id])) active.add(id);
  }
  const groups = sourceIds.map(id => [id, [...active].filter(k => classOf.get(k) === id)]);
  const generation = Object.fromEntries(sourceIds.map((id) => [id, new Array(steps).fill(null)]));
  const demand = new Array(steps).fill(null);
  const stepMs = stepMinutes * 60000;
  let clamped = 0;
  for (const row of response.data || []) {
    const first = Math.round((Date.parse(row.timestamp) - startMs) / stepMs);
    const present = generationSeries.filter((id) => Number.isFinite(row.values[id]));
    const sums = Object.fromEntries(sourceIds.map((id) => [id, 0]));
    for (const id of present) {
      const value = row.values[id];
      if (value < 0) clamped++;
      sums[classOf.get(id)] += Math.max(0, value);
    }
    const load = typeof row.values.load === "number" ? Math.round(row.values.load) : null;
    // Saatlik veri, 15 dakikalık ızgarada o saatin dört adımına aynı değerle yazılır.
    for (let step = first; step < first + interval / stepMinutes; step++) {
      if (step < 0 || step >= steps) continue;
      for (const [id, parts] of groups) {
        if (parts.length && parts.every(k => Number.isFinite(row.values[k])))
          generation[id][step] = Math.round(sums[id]);
      }
      demand[step] = load;
    }
  }
  if (clamped > 0) notes.push(`${clamped} negatif üretim değeri sıfır sayıldı`);
  const filled = generationSteps(generation);
  if (filled === 0) return { zone: null, notes: [...notes, "hiç üretim değeri yok"] };
  if (filled < steps) notes.push(`${steps - filled}/${steps} adımda veri yok`);
  return { zone: { generation, demand, resolutionMinutes: interval }, notes };
}

// --- Tahmin ve sınır ötesi ticaret ---

// Bir yanıtın tek serisini hedef ızgaraya yazar; saatlik değer o saatin adımlarına aynen kopyalanır.
function toGrid(response, seriesId, startMs, steps, stepMinutes, scale = 1, digits = 0) {
  const factor = 10 ** digits;
  const out = new Array(steps).fill(null);
  const span = response.interval_minutes / stepMinutes;
  const stepMs = stepMinutes * 60000;
  for (const row of response.data || []) {
    const value = row.values[seriesId];
    if (typeof value !== "number") continue;
    const first = Math.round((Date.parse(row.timestamp) - startMs) / stepMs);
    for (let step = first; step < first + span; step++) {
      if (step >= 0 && step < steps) out[step] = Math.round(value * scale * factor) / factor;
    }
  }
  return out;
}

function usable(response, unit, stepMinutes) {
  if (!String(response.license || "").includes(REQUIRED_LICENSE)) return `lisans ${REQUIRED_LICENSE} değil: "${response.license}"`;
  if (response.unit !== unit) return `beklenmeyen birim: ${response.unit}`;
  if (!response.interval_minutes || response.interval_minutes % stepMinutes !== 0) {
    return `çözünürlük ${response.interval_minutes} dk`;
  }
  return null;
}

// responses: { wind_onshore, wind_offshore, solar } (eksik olan null). Rüzgâr = kara + deniz.
// Dönüş: { forecast: { wind?, solar? } | null, notes }
export function convertForecast(responses, startMs, steps, stepMinutes) {
  const notes = [];
  const grids = {};
  for (const [type, response] of Object.entries(responses)) {
    if (!response) continue;
    const problem = usable(response, "MW", stepMinutes);
    if (problem) {
      notes.push(`tahmin ${type}: ${problem}`);
      continue;
    }
    const grid = toGrid(response, type, startMs, steps, stepMinutes);
    if (grid.some((v) => v !== null)) grids[type] = grid;
  }
  const forecast = {};
  if (grids.wind_onshore || grids.wind_offshore) {
    forecast.wind = Array.from({ length: steps }, (_, i) => {
      const parts = [grids.wind_onshore?.[i], grids.wind_offshore?.[i]].filter((v) => v != null);
      return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
    });
  }
  if (grids.solar) forecast.solar = grids.solar;
  return { forecast: Object.keys(forecast).length ? forecast : null, notes };
}

// Energy-Charts komşu adları -> iki harfli ülke kodu. Listede olmayan komşu "name:<ad>" olarak yazılır.
export const PARTNER_CODE = {
  albania: "AL", austria: "AT", belarus: "BY", belgium: "BE", bosnia_herzegovina: "BA", bulgaria: "BG",
  croatia: "HR", cyprus: "CY", czech_republic: "CZ", denmark: "DK", estonia: "EE", finland: "FI",
  france: "FR", georgia: "GE", germany: "DE", greece: "GR", hungary: "HU", ireland: "IE", italy: "IT",
  kosovo: "XK", latvia: "LV", lithuania: "LT", luxembourg: "LU", malta: "MT", moldova: "MD",
  montenegro: "ME", morocco: "MA", netherlands: "NL", north_macedonia: "MK", norway: "NO", poland: "PL",
  portugal: "PT", romania: "RO", russia: "RU", serbia: "RS", slovakia: "SK", slovenia: "SI", spain: "ES",
  sweden: "SE", switzerland: "CH", turkey: "TR", ukraine: "UA", united_kingdom: "GB",
};

// Planlanan ticaret: kaynak GW verir, dosyaya MW yazılır. Pozitif = ithalat, negatif = ihracat.
// Dönüş: { trade: { net, partners: { KOD: [...] } } | null, notes }
export function convertTrade(response, startMs, steps, stepMinutes) {
  const problem = usable(response, "GW", stepMinutes);
  if (problem) return { trade: null, notes: [`ticaret: ${problem}`] };
  if (!String(response.attributes?.sign_convention || "").startsWith("positive = import")) {
    return { trade: null, notes: [`ticaret: işaret kuralı beklenenden farklı: ${response.attributes?.sign_convention}`] };
  }
  const notes = [];
  const partners = {};
  let net = null;
  for (const series of response.series || []) {
    const grid = toGrid(response, series.id, startMs, steps, stepMinutes, 1000);
    if (!grid.some((v) => v !== null)) continue;
    if (series.id === "sum") {
      net = grid;
      continue;
    }
    const code = PARTNER_CODE[series.id];
    if (!code) notes.push(`ticaret: tanınmayan komşu "${series.id}"`);
    partners[code || `name:${series.name}`] = grid;
  }
  if (!net) return { trade: null, notes: [...notes, "ticaret: toplam serisi yok"] };
  return { trade: { net, partners }, notes };
}

// --- Gün öncesi piyasa fiyatı ---

// Ülke -> teklif bölgeleri. Haritada ülke fiyatı, bölgelerinin ortalamasıdır.
export const BIDDING_ZONES = {
  AT: ["AT"], BE: ["BE"], BG: ["BG"], CH: ["CH"], CZ: ["CZ"], DE: ["DE-LU"], DK: ["DK1", "DK2"], EE: ["EE"],
  ES: ["ES"], FI: ["FI"], FR: ["FR"], GR: ["GR"], HR: ["HR"], HU: ["HU"], IE: ["IE(SEM)"],
  IT: ["IT-North", "IT-Centre-North", "IT-Centre-South", "IT-South", "IT-Calabria", "IT-Sardinia", "IT-Sicily"],
  LT: ["LT"], LV: ["LV"], NL: ["NL"], NO: ["NO1", "NO2", "NO3", "NO4", "NO5"], PL: ["PL"], PT: ["PT"],
  RO: ["RO"], SE: ["SE1", "SE2", "SE3", "SE4"], SI: ["SI"], SK: ["SK"],
};

// Fiyatı yayımlanabilir lisansla (CC BY 4.0, Bundesnetzagentur | SMARD.de) gelen bölgeler. 14 Aralık 2026'da
// yukarıdaki 40 bölgenin tamamı denetlendi; diğerleri "yalnızca özel ve iç kullanım" koşuluyla geliyordu.
// Yalnızca bu bölgeler istenir; her yanıtın lisansı yine de denetlenir.
export const PUBLISHABLE_PRICE_ZONES = new Set([
  "AT", "BE", "CH", "CZ", "DE-LU", "DK1", "DK2", "FR", "HU", "IT-North", "NL", "NO2", "PL", "SE4", "SI",
]);

// Fiyat yanıtı yalnızca CC BY 4.0 lisanslıysa kullanılır. Kaynak, birçok bölgenin fiyatını "yalnızca özel
// ve iç kullanım" koşuluyla verir; bunlar herkese açık bir sitede yayımlanamaz ve burada elenir.
// Dönüş: { values (EUR/MWh) | null, note, smard: lisans Bundesnetzagentur | SMARD.de kaynaklı mı }
export function convertPrice(response, startMs, steps, stepMinutes) {
  const problem = usable(response, "EUR / MWh", stepMinutes);
  if (problem) return { values: null, note: problem };
  const values = toGrid(response, "day_ahead_price", startMs, steps, stepMinutes, 1, 2);
  if (!values.some((v) => v !== null)) return { values: null, note: "fiyat değeri yok" };
  return { values, smard: /SMARD/i.test(response.license) };
}
