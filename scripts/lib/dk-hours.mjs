// Energinet (www.energidataservice.dk). Alanlar ve sürüm sırası GENERATION.md içinde.
import hours from "./dk-hours.json" with { type: "json" };

const fuels = ["coal", "gas", "other", "hydro"];
const group = h => [4*h, 4*h+1, 4*h+2, 4*h+3];

export function splitDanishGeneration({meta,zones}) {
  const rows = hours[meta.date];
  const gen = zones.DK?.generation;
  if (!rows || meta.sample || !meta.attribution?.some(a => a.id === "energinet")
      || !fuels.every(k => gen?.[k]?.length === 96)) return;
  rows.forEach((entry,h) => {
    if (meta.dkSaat?.[h]) return;
    const steps = group(h);
    if (steps.some(i => !Number.isFinite(gen.other[i]) || gen.coal[i] != null || gen.gas[i] != null)) return;
    const row = entry.slice();
    if (steps.some(i => gen.hydro[i] != null)) row[4] = row[5] = null;
    (meta.dkOnce ??= {})[h] = steps.map(i => gen.other[i]);
    (meta.dkSaat ??= {})[h] = row;
    fuels.forEach((fuel,j) => {
      if (row[j+1] != null) gen[fuel].fill(row[j+1], 4*h, 4*h+4);
    });
  });
}

// Yeniden toplama öncesi sadece kaynağını ve değerini doğruladığımız saatleri geri al.
export function restoreDanishGeneration(day) {
  const gen = day?.zones?.DK?.generation;
  for (const [h,row] of Object.entries(day?.meta?.dkSaat ?? {})) {
    const saved = day.meta.dkOnce?.[h];
    const steps = group(Number(h));
    if (!saved || saved.length !== 4 || !saved.every(Number.isFinite)
        || fuels.some((k,j) => row[j+1] != null && steps.some(i => gen?.[k]?.[i] !== row[j+1]))) {
      throw new Error("Danimarka saatlik kaydı değişmiş, yeniden toplama durdu.");
    }
    for (const [j,k] of fuels.entries()) {
      if (row[j+1] != null) steps.forEach((i,n) => { gen[k][i] = k === "other" ? saved[n] : null; });
    }
  }
  if (day) {
    delete day.meta.dkSaat;
    delete day.meta.dkOnce;
  }
}
