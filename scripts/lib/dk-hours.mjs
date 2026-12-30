// Energinet (www.energidataservice.dk). Alanlar ve sürüm sırası GENERATION.md içinde.
import hours from "./dk-hours.json" with { type: "json" };

const fuels = ["coal", "gas", "other", "hydro"];
const group = h => [4*h, 4*h+1, 4*h+2, 4*h+3];

// Saatin i. çeyreğinde yakıtın değeri; saved, ayrılmadan önceki termik ölçümdür. İlk yayının yakıt toplamı kesinleşmiş kayıttan
// %3–31 yüksektir (9–20 Aralık 2026), ölçülen termik toplam ise %1–9 düşük; Diğer bu yüzden ölçümden kalandır. Ön yayın kayıtla tutar.
function valueOf(row, j, saved) {
  if (fuels[j] !== "other" || row[0] !== "Initial") return row[j+1];
  return saved == null ? null : Math.max(0, Math.round(saved - row[1] - row[2]));
}

// Dosyada saat yoksa 25 Aralık'ta alınan 4–23 Aralık kesiti geçerlidir.
export const storedHours = meta => meta?.dkHours ?? hours[meta?.date];

// Tamamlama turu yalnız eksik saati ve hidroelektriği ekler. Yeniden toplama (renew) saati yenisiyle değiştirir.
export function mergeHours(old, fresh, renew = false) {
  let gained = 0;
  if (!fresh) return {rows:old, gained};
  const rows = fresh.map((row,h) => {
    const before = old?.[h];
    if (!before || !row) {
      if (row) gained++;
      return row ?? before ?? null;
    }
    const [base, extra] = renew ? [row, before] : [before, row];
    if (base[4] != null || extra[4] == null) return base;
    if (!renew) gained++;
    return [...base.slice(0,4), extra[4], extra[5]];
  });
  return {rows, gained};
}

export function splitDanishGeneration({meta,zones}) {
  const rows = storedHours(meta);
  const gen = zones.DK?.generation;
  if (!rows || meta.sample || !meta.attribution?.some(a => a.id === "energinet")
      || !fuels.every(k => gen?.[k]?.length === 96)) return;
  rows.forEach((entry,h) => {
    if (!entry || meta.dkSaat?.[h]) return;
    const steps = group(h);
    if (steps.every(i => gen.other[i] == null) || steps.some(i => gen.coal[i] != null || gen.gas[i] != null)) return;
    const row = entry.slice();
    if (steps.some(i => gen.hydro[i] != null)) row[4] = row[5] = null;
    (meta.dkOnce ??= {})[h] = steps.map(i => gen.other[i]);
    (meta.dkSaat ??= {})[h] = row;
    fuels.forEach((fuel,j) => {
      if (row[j+1] != null) steps.forEach((i,n) => { gen[fuel][i] = valueOf(row, j, meta.dkOnce[h][n]); });
    });
  });
}

// Yeniden toplama öncesi sadece kaynağını ve değerini doğruladığımız saatleri geri al.
export function restoreDanishGeneration(day) {
  const gen = day?.zones?.DK?.generation;
  for (const [h,row] of Object.entries(day?.meta?.dkSaat ?? {})) {
    const saved = day.meta.dkOnce?.[h];
    const steps = group(Number(h));
    if (!saved || saved.length !== 4 || !saved.every(v => v == null || Number.isFinite(v))
        || fuels.some((k,j) => row[j+1] != null && steps.some((i,n) => gen?.[k]?.[i] !== valueOf(row, j, saved[n])))) {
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
