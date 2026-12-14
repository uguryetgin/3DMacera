// Gün içi serilerden "olay" aralıkları çıkarır: günün en yüksek ve en düşük dilimleri, ithalat ve ihracat
// dönemleri. Kurallar bilerek basittir ki çizelgede görülen her kutu açıklanabilsin.

// Boş olmayan değerlerin q'uncu dilim değeri (0-1), doğrusal ara değerlemeyle.
export function quantile(values, q) {
  const sorted = values.filter((v) => v != null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

// Koşulu sağlayan ardışık adımların aralıkları: [{ from, to }]. Aralarında en çok maxGap adım olan
// aralıklar birleştirilir (eşiğin çevresinde gidip gelen değer tek olay sayılsın diye); sonuçta minLength
// adımdan kısa kalanlar atılır.
export function ranges(values, test, minLength = 2, maxGap = 2) {
  const out = [];
  let from = -1;
  for (let i = 0; i <= values.length; i++) {
    const ok = i < values.length && values[i] != null && test(values[i]);
    if (ok && from < 0) from = i;
    if (!ok && from >= 0) {
      const last = out[out.length - 1];
      if (last && from - last.to - 1 <= maxGap) last.to = i - 1;
      else out.push({ from, to: i - 1 });
      from = -1;
    }
  }
  return out.filter((range) => range.to - range.from + 1 >= minLength);
}

// Bir aralığın en uç değeri ve o değerin adımı.
function extreme(values, { from, to }, pickHigher) {
  let at = from;
  for (let i = from; i <= to; i++) if (pickHigher ? values[i] > values[at] : values[i] < values[at]) at = i;
  return { peak: at, value: values[at] };
}

// Yüksek ve düşük aralıklar. Eşikler verilmezse günün üst ve alt yüzde 20'lik dilimi kullanılır;
// low: null verilirse yalnızca yüksek aralıklar aranır. Dönüş: [{ from, to, kind, peak, value }]
export function extremes(values, { high = quantile(values, 0.8), low = quantile(values, 0.2) } = {}) {
  const out = [];
  if (high == null || (low != null && high <= low)) return out; // boş ya da düz seri: olay yok
  for (const range of ranges(values, (v) => v >= high)) out.push({ ...range, kind: "high", ...extreme(values, range, true) });
  if (low != null) {
    for (const range of ranges(values, (v) => v <= low)) out.push({ ...range, kind: "low", ...extreme(values, range, false) });
  }
  return out.sort((a, b) => a.from - b.from);
}

// Net alışverişin yön dönemleri: pozitif ithalat, negatif ihracat. value dönemin ortalamasıdır.
export function directions(values) {
  const out = [];
  for (const [kind, test] of [["import", (v) => v > 0], ["export", (v) => v < 0]]) {
    // Yön dönemleri birleştirilmez: arada kısa da olsa ters yön varsa ayrı dönem sayılır.
    for (const range of ranges(values, test, 2, 0)) {
      let sum = 0;
      for (let i = range.from; i <= range.to; i++) sum += values[i];
      const value = sum / (range.to - range.from + 1);
      out.push({ ...range, kind, value, ...{ peak: extreme(values, range, kind === "import").peak } });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}
