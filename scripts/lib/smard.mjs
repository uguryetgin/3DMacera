// Gün öncesi fiyatlar: Bundesnetzagentur | SMARD.de (www.smard.de). Lisans: CC BY 4.0 (https://www.smard.de/en/datennutzung).
// Anahtar istemez. Her teklif bölgesi haftalık dosyalardır; dizin, haftaların başlangıç anlarını verir.

const API = "https://www.smard.de/app/chart_data";
// Teklif bölgesi -> SMARD süzgeç numarası. 4–27 Aralık 2026'nın 34.368 değeriyle tek tek doğrulandı.
export const FILTERS = {
  AT: 4170, BE: 4996, CH: 259, CZ: 261, "DE-LU": 4169, DK1: 252, DK2: 253, FR: 254, HU: 262, "IT-North": 255,
  NL: 256, NO2: 4997, PL: 257, SE4: 258, SI: 260,
};

// Ülkenin teklif bölgeleri. Fiyatı burada bulunmayan bölge "complete" alanını etkiler (bkz. collect.mjs).
export const BIDDING_ZONES = {
  AT: ["AT"], BE: ["BE"], BG: ["BG"], CH: ["CH"], CZ: ["CZ"], DE: ["DE-LU"], DK: ["DK1", "DK2"], EE: ["EE"],
  ES: ["ES"], FI: ["FI"], FR: ["FR"], GR: ["GR"], HR: ["HR"], HU: ["HU"], IE: ["IE(SEM)"],
  IT: ["IT-North", "IT-Centre-North", "IT-Centre-South", "IT-South", "IT-Calabria", "IT-Sardinia", "IT-Sicily"],
  LT: ["LT"], LU: ["DE-LU"], LV: ["LV"], NL: ["NL"], NO: ["NO1", "NO2", "NO3", "NO4", "NO5"], PL: ["PL"], PT: ["PT"],
  RO: ["RO"], SE: ["SE1", "SE2", "SE3", "SE4"], SI: ["SI"], SK: ["SK"],
};

// Bir süzgecin bir bölgedeki haftalık dosyaları (bölge: ülke ya da iletim işletmecisi)
export const areaIndexUrl = (filter, area) => `${API}/${filter}/${area}/index_quarterhour.json`;
export const areaWeekUrl = (filter, area, week) => `${API}/${filter}/${area}/${filter}_${area}_quarterhour_${week}.json`;
export const indexUrl = (bzn) => areaIndexUrl(FILTERS[bzn], "DE");
export const weekUrl = (bzn, week) => areaWeekUrl(FILTERS[bzn], "DE", week);
export const weeksFor = (weeks, startMs, endMs) => weeks.filter((week, i) => week < endMs && (weeks[i + 1] ?? Infinity) > startMs);

// series: [[an (ms), EUR/MWh ya da null]]. Dönüş: ızgara ya da hiç değer yoksa null.
export function convertPrice(series, startMs, steps, stepMinutes) {
  const out = new Array(steps).fill(null);
  for (const [ms, value] of series) {
    const step = (ms - startMs) / (stepMinutes * 60000);
    if (Number.isInteger(step) && step >= 0 && step < steps && Number.isFinite(value)) out[step] = Math.round(value * 100) / 100;
  }
  return out.some((v) => v != null) ? out : null;
}
