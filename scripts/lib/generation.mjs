import { splitDanishGeneration, restoreDanishGeneration } from "./dk-hours.mjs";
import { CREDIT } from "./eirgrid.mjs";
// Karışımda bulunmayan bir kalem ölçülen sıfır değildir.
// Kurulu güç kararı yalnız incelenen döneme uygulanır.
const noCapacity = {
  nuclear: "AL AT BA CY DE DK EE GE GR HR IE IT LT LU LV MD ME MK NO PL PT RS TR XK".split(" "),
  // "coal" kömür kökenli sanayi gazını da kapsar. Belçika (Eylül 2026'da 187 GWh), Norveç (26 MW) ve İsveç (69 MW) bu yüzden
  // listede değildir (Eurostat). Listeye ülke eklerken kurulu güçle birlikte Eurostat'ın aylık üretimine de bak.
  coal: ["AL", "CH", "CY", "LT", "LU", "LV", "PT"],
  gas: ["AL", "BA", "ME"],
  wind: ["AL"],
  hydro: ["CY"],
};
const REVIEWED = ["2026-11-24", "2027-12-31"];
// Akkuyu devreye alınıyor: Türkiye'nin nükleer sıfırı yalnız bu güne kadar yazılır.
const REVIEWED_UNTIL = { "TR.nuclear": "2026-12-23" };
// Tarih ve indis listesi yalnız hatalı eski dönüştürücünün çıktısı içindir.
import corrections from "./generation-review.json" with { type: "json" };

export function generationSteps(gen) {
  const steps = new Set();
  for (const row of Object.values(gen || {})) {
    row?.forEach((v, i) => { if (Number.isFinite(v)) steps.add(i); });
  }
  return steps.size;
}

export function fillGeneration(target, fresh) {
  let count = 0;
  for (const [id, series] of Object.entries(fresh || {})) {
    if (!Array.isArray(target[id]) || !Array.isArray(series)) continue;
    for (let i = 0; i < target[id].length; i++) {
      if (target[id][i] == null && Number.isFinite(series[i])) {
        target[id][i] = series[i];
        count++;
      }
    }
  }
  return count;
}

// Sadece eski dönüştürücünün bilinen, kaynaksız sıfırları. Yayımdan
// devralınan 23 Aralık ara dosyası da aynı kuraldan bir kez geçer.
export function reconcile(day, legacy = false) {
  const { meta, zones } = day;
  splitDanishGeneration(day);
  if (meta.sample || meta.generationPolicy >= 3) return day;
  const previous = meta.generationPolicy === 2;
  // Bilinen kesinti aralıkları. Yeni bir ölçüm eski örüntüyü bozduğunda korunur.
  const cut = { "2026-12-08":[37], "2026-12-18":[65,66,67,68,69,70] };
  const nl = zones.NL?.generation;
  for (const i of cut[meta.date] ?? []) {
    const fuels = ["hydro", "gas", "coal", "wind", "solar", "nuclear", "other"];
    if (fuels.every(k => nl?.[k]?.[i] === 0)) for (const k of fuels) nl[k][i] = null;
  }
  if (meta.date === "2026-12-16") {
    const row = zones.ES?.generation?.nuclear;
    if (row?.[61] === 6108 && row[62] === 0 && row[63] === 6108) row[62] = null;
    const hr = zones.HR;
    if (hr?.generation?.gas?.[50] === 0 && hr.demand?.[50] === 1266) {
      hr.generation.gas[50] = null;
      hr.demand[50] = null;
    }
  }
  const it = zones.IT?.demand;
  if (meta.date === "2026-12-14" && it?.[93] === 10597 && it[94] === 6281) it[93] = it[94] = null;
  const si = zones.SI?.demand;
  if (meta.date === "2026-12-17" && [60,61,62,63].every(i => si?.[i] === 0)) si.fill(null,60,64);
  const at = zones.AT?.generation;
  if (meta.date === "2026-12-20" && at?.gas?.[94] === 0 && at.hydro?.[94] === 0)
    at.hydro[94] = at.gas[94] = null;
  const review = legacy && !previous && corrections[meta.date];
  if (review) {
    for (const [pair, steps] of Object.entries(review.fields)) {
      const [c, fuel] = pair.split(".");
      const row = zones[c]?.generation?.[fuel];
      if (!row) continue;
      for (const range of steps) {
        for (let i = range[0]; i <= range[1]; i++) if (row[i] === 0) row[i] = null;
      }
    }
    const solar = zones.IE?.generation?.solar;
    if (solar) {
      for (let i = 0; i < solar.length; i++) {
        if (solar[i] == null && Number.isFinite(review.solar[i])) solar[i] = review.solar[i];
      }
      meta.attribution ??= [];
      if (!meta.attribution.some(x => x.id === "eirgrid")) meta.attribution.push({ ...CREDIT, zones: ["IE"] });
    }
  }
  meta.generationPolicy = 3;
  const marked = { ...meta.capacityZeros };
  if (meta.date >= REVIEWED[0] && meta.date <= REVIEWED[1]) {
    for (const [fuel, countries] of Object.entries(noCapacity)) for (const c of countries) {
      if (meta.date > REVIEWED_UNTIL[c + "." + fuel]) continue;
      if (previous && !(c === "PT" && fuel === "coal" || c === "TR" && fuel === "nuclear")) continue;
      const gen = zones[c]?.generation;
      const row = gen?.[fuel];
      if (!row || row.some(v => v != null && v !== 0)) continue;
      const steps = [];
      for (let i = 0; i < row.length; i++) {
        if (row[i] != null && (!legacy || (previous && c !== "TR"))) continue;
        if (row[i] == null && !Object.values(gen).some(s => Number.isFinite(s?.[i]))) continue;
        row[i] = 0;
        steps.push(i);
      }
      if (steps.length) marked[c + "." + fuel] = steps;
    }
  }
  if (Object.keys(marked).length) meta.capacityZeros = marked;
  return day;
}

// İşaretli değerler gerçek verinin gelmesini engellemesin.
export function unmark(day) {
  restoreDanishGeneration(day);
  for (const [pair, indices] of Object.entries(day?.meta?.capacityZeros || {})) {
    const [c, fuel] = pair.split(".");
    const row = day.zones[c]?.generation?.[fuel];
    if (row) for (const i of indices) if (row[i] === 0) row[i] = null;
  }
  if (day) {
    delete day.meta.capacityZeros;
    delete day.meta.generationPolicy;
  }
  return day;
}
