// Almanya'nın rüzgârı ve güneşi, dört iletim işletmecisinin bölgelerinin toplamından. Yalnız ENTSO-E vermediğinde
// kullanılır: işletmecilerden biri değer göndermeyince ENTSO-E de SMARD da ülke toplamını yayımlamıyor (27.12.2026
// 18.45'ten sonra TenneT). Üç işletmeci SMARD'dan (CC BY 4.0), TenneT kendi saydamlık sayfasından alınır; sayfanın
// kullanım koşulu metnin kaydedilip çoğaltılmasına izin verir (https://netztransparenz.tennet.eu/disclaimer).
// 15–27 Aralık 2026'da TenneT'in sayfası SMARD'daki TenneT bölgesiyle, dört işletmecinin toplamı da ENTSO-E'nin
// ülke değeriyle en çok 2 MW farkla aynı çıktı.

const SITE = "https://netztransparenz.tennet.eu";
const PAGES = "/electricity-market/transparency-pages/transparency-germany/network-figures/actual-and-forecast-";
export const pageUrl = (id) => `${SITE}${PAGES}${id}-energy-feed-in`;

// TenneT dışındaki işletmeciler: [SMARD süzgeci, bölge]. Rüzgâr kara (4067) ve denizdir (1225); Amprion ile
// TransnetBW'nin denizde santrali yoktur.
export const OTHERS = {
  wind: [[4067, "50Hertz"], [4067, "Amprion"], [4067, "TransnetBW"], [1225, "50Hertz"]],
  solar: [[4068, "50Hertz"], [4068, "Amprion"], [4068, "TransnetBW"]],
};
// Sayfadaki tabloda gerçekleşenin sütunu (rüzgârda kara ile denizin toplamı)
const FIELD = { wind: "MW_E", solar: "SUM_HR" };
const QUARTER_MS = 900000;

const unescape = (value) => value.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attribute = (tag, name) => { const found = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return found ? unescape(found[1]) : null; };

// Türkiye gününe değen Almanya takvim günleri
export function dates(startMs) {
  const berlin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
  return [...new Set([startMs, startMs + 24 * 3600000 - 1].map((ms) => berlin.format(ms)))];
}

// Sayfa, günü kendi formuyla ister. Tek gün istenince çeyrek saatlik, birden çok gün istenince saatlik değer verir.
export function dayRequest(html, date) {
  const form = html.match(/<form[^>]*\sid="dateForm"[^>]*>[\s\S]*?<\/form>/)?.[0];
  const action = form && attribute(form.slice(0, form.indexOf(">")), "action");
  if (!action?.startsWith("/")) throw new Error("sayfada beklenen form yok");
  const body = new URLSearchParams();
  for (const [tag] of form.matchAll(/<input[^>]*>/g)) if (attribute(tag, "name")) body.set(attribute(tag, "name"), attribute(tag, "value") ?? "");
  body.set("tx_tennetcw_transparency[sDate]", date);
  body.set("tx_tennetcw_transparency[eDate]", date);
  if (body.has("tx_tennetcw_transparency[daterange]")) body.set("tx_tennetcw_transparency[daterange]", `${date} - ${date}`);
  return { url: SITE + action, body };
}

// Sayfadaki tablo: [[an (ms), MW]]
export function rows(html, id) {
  const table = html.match(/var data\s*=\s*(\[[\s\S]*?\]);/)?.[1];
  if (!table) throw new Error("sayfada tablo yok");
  return JSON.parse(table).flatMap((entry) => {
    const from = Date.parse(entry.START_ZEIT), value = entry[FIELD[id]];
    if (Date.parse(entry.END_ZEIT) - from !== QUARTER_MS) throw new Error("tablo çeyrek saatlik değil");
    return value == null || value === "" || !Number.isFinite(Number(value)) ? [] : [[from, Number(value)]];
  });
}

// smard: işletmeci başına [[an (ms), MWh ya da null]]; tennet: [[an (ms), MW]]. Dört işletmecinin biri bile boşsa
// adım boş kalır: eksik toplam yazılmaz.
export function combine(smard, tennet, startMs, steps, stepMinutes) {
  const parts = [...smard.map((series) => new Map(series.filter(([, value]) => Number.isFinite(value)).map(([ms, value]) => [ms, value * 4]))), new Map(tennet)];
  return Array.from({ length: steps }, (_, i) => {
    const ms = startMs + i * stepMinutes * 60000;
    return parts.every((part) => part.has(ms)) ? Math.round(parts.reduce((total, part) => total + part.get(ms), 0)) : null;
  });
}
