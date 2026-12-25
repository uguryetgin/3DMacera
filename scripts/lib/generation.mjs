// Karışımda bulunmayan bir kalem ölçülen sıfır değildir.
// Kurulu güç kararı yalnız incelenen döneme uygulanır.
const noCapacity = {
  nuclear: "AT DE DK EE GR HR IE IT LT LV NO PL PT".split(" "),
  coal: ["CH", "LT", "LV"],
};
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
  if (meta.sample || meta.generationPolicy >= 2) return day;
  const review = legacy && corrections[meta.date];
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
      if (!meta.attribution.some(x => x.id === "eirgrid")) meta.attribution.push({
        id: "eirgrid", name: "EirGrid ROI", url: "https://www.smartgriddashboard.com/roi/solar/",
        license: "Open Data Licence", licenseUrl: "https://www.smartgriddashboard.com/open-data-license/",
        zones: ["IE"], statement: "Supported by EirGrid Group Data",
      });
    }
  }
  meta.generationPolicy = 2;
  const marked = {};
  if (meta.date >= "2026-11-24" && meta.date <= "2026-12-23") {
    for (const [fuel, countries] of Object.entries(noCapacity)) for (const c of countries) {
      const gen = zones[c]?.generation;
      const row = gen?.[fuel];
      if (!row || row.some(v => v != null && v !== 0)) continue;
      const steps = [];
      for (let i = 0; i < row.length; i++) {
        if (!legacy && row[i] != null) continue;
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
