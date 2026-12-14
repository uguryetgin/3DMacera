// Bir ülkenin şeklini pikseller halinde ölçer ve üretim paylarını yatay bantlara çevirir.
// Bantların yüksekliği değil ALANI paya orantılıdır: ülke üstte dar, altta genişse
// kesim çizgileri buna göre kayar.

// Şeklin her piksel satırındaki dolu alanını ve etiket için iyi bir iç noktayı döndürür.
export function shapeProfile(pathD, [[x0, y0], [x1, y1]]) {
  const width = Math.max(1, Math.ceil(x1 - x0));
  const height = Math.max(1, Math.ceil(y1 - y0));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.translate(-x0, -y0);
  ctx.fill(new Path2D(pathD));
  const pixels = ctx.getImageData(0, 0, width, height).data;

  const rows = new Float64Array(height);
  let total = 0;
  let best = { run: 0, x: width / 2, y: height / 2 };
  for (let y = 0; y < height; y++) {
    let sum = 0, run = 0, runStart = 0, rowBest = 0, rowBestStart = 0;
    for (let x = 0; x < width; x++) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      sum += alpha;
      if (alpha > 127) {
        if (run === 0) runStart = x;
        run++;
        if (run > rowBest) {
          rowBest = run;
          rowBestStart = runStart;
        }
      } else run = 0;
    }
    rows[y] = sum / 255;
    total += rows[y];
    if (rowBest > best.run) best = { run: rowBest, x: rowBestStart + rowBest / 2, y: y + 0.5 };
  }
  return { rows, total, height, anchor: [x0 + best.x, y0 + best.y] };
}

// Payları (toplamı 1) kesim konumlarına çevirir: uzunluğu shares.length + 1 olan,
// 0 ile height arasında artan y değerleri.
export function bandCuts(profile, shares, height) {
  const cuts = [0];
  let cumulative = 0;
  if (!profile || profile.total <= 0) {
    for (const share of shares) cuts.push((cumulative += share) * height);
    return cuts;
  }
  const { rows, total } = profile;
  let y = 0;
  let filled = 0;
  for (let k = 0; k < shares.length - 1; k++) {
    cumulative += shares[k];
    const target = cumulative * total;
    while (y < rows.length && filled + rows[y] < target) filled += rows[y++];
    const within = y < rows.length && rows[y] > 0 ? (target - filled) / rows[y] : 0;
    cuts.push(Math.min(height, y + within));
  }
  cuts.push(height);
  return cuts;
}
