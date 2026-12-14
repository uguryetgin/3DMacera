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
    generationSeries.push(series.id);
  }

  const generation = Object.fromEntries(sourceIds.map((id) => [id, new Array(steps).fill(null)]));
  const demand = new Array(steps).fill(null);
  const stepMs = stepMinutes * 60000;
  let clamped = 0;
  for (const row of response.data || []) {
    const first = Math.round((Date.parse(row.timestamp) - startMs) / stepMs);
    const present = generationSeries.filter((id) => typeof row.values[id] === "number");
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
      if (present.length > 0) for (const id of sourceIds) generation[id][step] = Math.round(sums[id]);
      demand[step] = load;
    }
  }
  if (clamped > 0) notes.push(`${clamped} negatif üretim değeri sıfır sayıldı`);
  const filled = generation[sourceIds[0]].filter((v) => v !== null).length;
  if (filled === 0) return { zone: null, notes: [...notes, "hiç üretim değeri yok"] };
  if (filled < steps) notes.push(`${steps - filled}/${steps} adımda veri yok`);
  return { zone: { generation, demand, resolutionMinutes: interval }, notes };
}
