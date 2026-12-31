// Ember, aylık elektrik verisi: ülkelerin son yayımlanan ayının üretim karışımı. Günlük ve saatlik verinin yerine geçmez.
// Dünya dosyası kullanılır: "Europe only" dosyasından daha sık yenileniyor, Gürcistan ile Moldova'yı da içeriyor (31.12.2026).
// Ember tek ülkenin aylarında tahmini (projected) ay yayımlamaz; yöntemi: ember_electricity_data_methodology.pdf.
import { ZONES } from "../../src/config.js";

export const URL_CSV = "https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_monthly_global.csv";
const SOURCE = {
  name: "Ember", title: "Monthly Electricity Data", url: "https://ember-energy.org/data/monthly-electricity-data/",
  licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  changes: "Yalnız her ülkenin son tam ayı alındı, TWh GWh'ye çevrildi; biyoenerji, öteki fosil ve öteki yenilenebilir \"other\" içinde toplandı",
};
const ISO3 = {
  FRA: "FR", DEU: "DE", ESP: "ES", PRT: "PT", ITA: "IT", NLD: "NL", BEL: "BE", POL: "PL", SWE: "SE", NOR: "NO", FIN: "FI", DNK: "DK",
  AUT: "AT", CHE: "CH", CZE: "CZ", GBR: "GB", IRL: "IE", GRC: "GR", ROU: "RO", BGR: "BG", HUN: "HU", SVK: "SK", SVN: "SI", HRV: "HR",
  EST: "EE", LVA: "LV", LTU: "LT", TUR: "TR", BIH: "BA", SRB: "RS", MNE: "ME", MKD: "MK", ALB: "AL", XKX: "XK", MDA: "MD", UKR: "UA",
  LUX: "LU", CYP: "CY", MLT: "MT", GEO: "GE",
};
const FUELS = { hydro: ["Hydro"], gas: ["Gas"], wind: ["Wind"], solar: ["Solar"], coal: ["Coal"], nuclear: ["Nuclear"], other: ["Bioenergy", "Other fossil", "Other renewables"] };
const COLUMNS = { iso: "ISO 3 code", date: "Date", source: "Electricity source", twh: "Generation (TWh)" };
const MIN_COUNTRIES = 30, MAX_AGE_MONTHS = 12;

const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? "").replaceAll('""', '"'));
const monthIndex = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

export function convert(csv, nowMs) {
  const [head, ...lines] = csv.replace(/^\uFEFF/, "").split(/\r?\n/), names = cells(head);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, names.indexOf(name)]));
  if (Object.values(at).includes(-1)) throw new Error("Ember dosyasında beklenen sütun yok");
  const byZone = {};
  for (const line of lines) {
    const row = cells(line), zone = ISO3[row[at.iso]], twh = row[at.twh];
    if (!zone || !twh || !Number.isFinite(Number(twh))) continue;
    ((byZone[zone] ??= {})[row[at.date].slice(0, 7)] ??= {})[row[at.source]] = Number(twh) * 1000;
  }
  const countries = {}, missing = {}, current = monthIndex(new Date(nowMs).toISOString());
  for (const zone of Object.values(ZONES).sort()) {
    const months = Object.keys(byZone[zone] ?? {}).filter((m) => monthIndex(m) < current).sort().reverse();
    let latest = null;
    for (const month of months) {
      const values = byZone[zone][month], total = values["Total generation"];
      if (total == null) continue;
      const gwh = Object.fromEntries(Object.entries(FUELS).map(([id, sources]) => {
        const known = sources.filter((s) => values[s] != null);
        return [id, known.length ? Math.round(known.reduce((sum, s) => sum + values[s], 0)) : null];
      }));
      // Eksik yayımlanan ay: türler Ember'in kendi toplamını tutmaz
      if (Math.abs(Object.values(gwh).reduce((a, b) => a + b, 0) - total) > Math.max(5, total * 0.01)) continue;
      latest = { month, gwh, total: Math.round(total) };
      break;
    }
    if (!latest) missing[zone] = "Ember bu ülkeyi yayımlamıyor";
    else if (current - monthIndex(latest.month) > MAX_AGE_MONTHS) missing[zone] = `Ember'deki son ay ${latest.month}`;
    else countries[zone] = latest;
  }
  return { countries, missing };
}

// Kaynak son alınandan beri değişmediyse null. Hatada hiçbir şey yazılmaz, eldeki dosya kalır.
export async function refresh(previous, fetchFile, nowMs) {
  const since = previous?.source?.modifiedAt;
  const response = await fetchFile(URL_CSV, { headers: since ? { "If-Modified-Since": since } : {}, signal: AbortSignal.timeout(120000) });
  if (response.status === 304) return null;
  if (!response.ok) throw new Error(`Ember alınamadı (HTTP ${response.status})`);
  const data = convert(await response.text(), nowMs), count = Object.keys(data.countries).length;
  if (count < MIN_COUNTRIES) throw new Error(`Ember dosyasında yalnız ${count} ülke var`);
  return { version: 1, collectedAt: new Date(nowMs).toISOString(), source: { ...SOURCE, modifiedAt: response.headers.get("last-modified") }, ...data };
}
