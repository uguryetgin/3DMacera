// ENTSO-E Şeffaflık Platformu (web-api.tp.entsoe.eu). Avrupa ülkelerinin üretimi (A75), talebi (A65), gün öncesi
// rüzgâr/güneş tahmini (A69) ve planlanan ticareti (A09). ENTSOE_TOKEN ortam değişkenini ister.
// Belgeler XML'dir. Gün öncesi fiyatlar (A44) burada alınmaz: açık sitede yayımlanmaları hak sahibinin iznine bağlıdır.

export const API = "https://web-api.tp.entsoe.eu/api";

// Alan kodları (EIC). Ülke kodu olmayanlar teklif bölgeleridir.
export const EIC = {
  AL: "10YAL-KESH-----5", AT: "10YAT-APG------L", BA: "10YBA-JPCC-----D", BE: "10YBE----------2", BG: "10YCA-BULGARIA-R",
  CH: "10YCH-SWISSGRIDZ", CY: "10YCY-1001A0003J", CZ: "10YCZ-CEPS-----N", DE: "10Y1001A1001A83F", DK: "10Y1001A1001A65H", DK1: "10YDK-1--------W",
  DK2: "10YDK-2--------M", EE: "10Y1001A1001A39I", ES: "10YES-REE------0", FI: "10YFI-1--------U", FR: "10YFR-RTE------C",
  GB: "10YGB----------A", GE: "10Y1001A1001B012", GR: "10YGR-HTSO-----Y", HR: "10YHR-HEP------M", HU: "10YHU-MAVIR----U", IE: "10YIE-1001A00010",
  IT: "10YIT-GRTN-----B", LT: "10YLT-1001A0008Q", LU: "10YLU-CEGEDEL-NQ", LV: "10YLV-1001A00074", MD: "10Y1001A1001A990",
  ME: "10YCS-CG-TSO---S", MK: "10YMK-MEPSO----8", MT: "10Y1001A1001A93C", NL: "10YNL----------L", NO: "10YNO-0--------C",
  NO1: "10YNO-1--------2", NO2: "10YNO-2--------T", NO3: "10YNO-3--------J", NO4: "10YNO-4--------9", NO5: "10Y1001A1001A48H",
  PL: "10YPL-AREA-----S", PT: "10YPT-REN------W", RO: "10YRO-TEL------P", RS: "10YCS-SERBIATSOV", SE: "10YSE-1--------K",
  SE3: "10Y1001A1001A46L", SE4: "10Y1001A1001A47J", SI: "10YSI-ELES-----O", SK: "10YSK-SEPS-----K", TR: "10YTR-TEIAS----W",
  UA: "10Y1001C--000182", XK: "10Y1001C--00100H",
};

// Üretimi ve talebi yayımlanmayan, yalnız sınır ticareti bilinen ülkeler (Aralık 2026)
export const TRADE_ONLY = ["MT", "UA"];

// Planlanan ticaretin yayımlandığı komşular
export const PARTNERS = {
  AL: ["GR", "ME", "XK"], BA: ["HR", "ME", "RS"], CY: [], GE: ["TR"], LU: ["DE"], MD: ["RO", "UA"], ME: ["AL", "BA", "IT", "RS", "XK"],
  MK: ["BG", "GR", "RS", "XK"], MT: ["IT"], RS: ["BA", "BG", "HR", "HU", "ME", "MK", "RO", "XK"], UA: ["HU", "MD", "PL", "RO", "SK"],
  XK: ["AL", "ME", "MK", "RS"],
  AT: ["CZ", "DE", "HU", "IT", "SI", "CH"], BE: ["FR", "DE", "NL", "GB"], BG: ["GR", "MK", "RO", "RS", "TR"],
  CH: ["AT", "FR", "DE", "IT"], CZ: ["AT", "DE", "PL", "SK"],
  DE: ["AT", "BE", "CZ", "DK", "FR", "LU", "NL", "NO", "PL", "SE", "CH"], EE: ["FI", "LV"], ES: ["FR", "PT"], FI: ["EE", "SE"],
  FR: ["BE", "DE", "IT", "ES", "CH", "GB"], GR: ["AL", "BG", "IT", "MK", "TR"], HR: ["BA", "HU", "RS", "SI"],
  HU: ["AT", "HR", "RO", "RS", "SK", "SI", "UA"], IE: ["GB"], IT: ["AT", "FR", "GR", "MT", "ME", "SI", "CH"],
  LT: ["LV", "PL", "SE"], LV: ["EE", "LT"], NL: ["BE", "DK", "DE", "NO", "GB"], NO: ["DK", "DE", "NL", "SE", "GB"],
  PL: ["CZ", "DE", "LT", "SK", "SE", "UA"], PT: ["ES"], RO: ["BG", "HU", "MD", "RS", "UA"],
  SE: ["DK", "FI", "DE", "LT", "NO", "PL"], SI: ["AT", "HR", "HU", "IT"], SK: ["CZ", "HU", "PL", "UA"],
};
// İki ülke arasındaki sınırın sorulacağı alan çiftleri. İsveç–Danimarka ülke düzeyinde yayımlanmaz.
export const borderPairs = (zone, partner) =>
  zone === "SE" && partner === "DK" ? [["SE3", "DK1"], ["SE4", "DK2"]] : [[zone, partner]];

// Üretim kodu -> haritadaki yedi sınıf. "coal" katı fosil yakıtları ve kömürden türetilen gazı, "other" kalanı toplar.
const CLASSES = {
  hydro: ["B10", "B11", "B12"], gas: ["B04"], wind: ["B18", "B19"], solar: ["B16"], nuclear: ["B14"],
  coal: ["B02", "B03", "B05", "B07", "B08"], other: ["B01", "B06", "B09", "B13", "B15", "B17", "B20", "B25"],
};
const CLASS_OF = new Map(Object.entries(CLASSES).flatMap(([id, codes]) => codes.map((code) => [code, id])));

// Pompaj ve batarya net bildirilir: üretirken üretim, çekerken tüketim serisinde görünür, çalışmazken ikisi de yazılmaz
// (sıfır hiç yayımlanmaz).
const STORAGE = new Set(["B10", "B25"]);
// Kaynağın gerçekte olan üretimi hep sıfır yayımladığı türler. Sıfırdan farklı değer gelene kadar alınmaz.
const FALSE_ZEROS = { IE: ["B16"] };

// ENTSO-E'de üretimi ya da talebi eksik kapsamla yayımlanan ülkeler (14–27 Aralık 2026 karşılaştırması)
export const PARTIAL = ["CH", "NL"];
// Eksikliği yanıltacak kadar büyük olan seriler hiç alınmaz: Hollanda'da güneşin yüzde 5'i, rüzgârın yüzde 64'ü,
// talebin yüzde 74'ü yayımlanıyor. Bosna-Hersek'te rüzgâr ve güneş kendi tahmininin yüzde 14 ve 13'ünde kalıyor, güneş
// öğlen saatlerinde de sıfır yazıyor, talep iletim işletmecisinin sitesindekinden gece 860 MW'a kadar düşük; hep sıfır
// yazan "diğer" de doğrulanamıyor (14–28 Aralık 2026). Bu seriler ülkenin kendi kaynağından gelene kadar boş kalır.
const WITHHELD = {
  BA: { generation: ["wind", "solar", "other"], demand: true, forecast: [] },
  NL: { generation: ["wind", "solar", "other"], demand: true, forecast: ["wind", "solar"] },
};
// Bu kaynaktan önceden yazılmış ülke verisinden alınmayan serileri siler; yoksa yeniden toplamada eski değer geri gelirdi.
export function withhold(zone, data) {
  const { generation = [], demand, forecast = [] } = WITHHELD[zone] ?? {};
  for (const id of generation) data.generation?.[id]?.fill(null);
  if (demand) data.demand?.fill(null);
  for (const id of forecast) delete data.forecast?.[id];
  if (data.forecast && !Object.keys(data.forecast).length) { delete data.forecast; delete data.forecastType; }
}

const DOCUMENTS = {
  A75: (area) => ({ processType: "A16", in_Domain: area }),
  A65: (area) => ({ processType: "A16", outBiddingZone_Domain: area }),
  A69: (area) => ({ processType: "A01", in_Domain: area }),
  A09: (to, from) => ({ "contract_MarketAgreement.type": "A05", in_Domain: to, out_Domain: from }),
};

export function url(type, areas, startMs, endMs, token) {
  const minute = (ms) => new Date(ms).toISOString().slice(0, 16).replace(/\D/g, "");
  return `${API}?${new URLSearchParams({ documentType: type, ...DOCUMENTS[type](...areas.map((area) => EIC[area])),
    periodStart: minute(startMs), periodEnd: minute(endMs), securityToken: token })}`;
}

const text = (body, name) => body.match(new RegExp(`<${name.replaceAll(".", "\\.")}(?:\\s[^>]*)?>([^<]*)</`))?.[1].trim() ?? null;
const blocks = (body, name) => [...body.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "g"))].map((match) => match[1]);
const MINUTES = { PT15M: 15, PT30M: 30, PT60M: 60 };

// Belgeyi serilere ayırır. Dönüş: { none: true } (kaynakta veri yok) ya da { series: [{ psr, to, from, minutes, values }] };
// values: [[başlangıç (ms), süre (dakika), değer]]. İstek reddedildiyse ya da belge beklenen biçimde değilse hata verir.
export function parse(body, type) {
  if (/<Acknowledgement_MarketDocument[\s>]/.test(body)) {
    const reason = text(blocks(body, "Reason")[0] ?? "", "text") ?? "neden belirtilmedi";
    if (/No matching data found/i.test(reason)) return { none: true };
    throw new Error(`istek reddedildi: ${reason.slice(0, 160)}`);
  }
  if (!/<\w+_MarketDocument[\s>]/.test(body)) throw new Error("beklenmeyen yanıt");
  if (text(body, "type") !== type) throw new Error(`belge türü ${type} değil`);
  const series = [];
  for (const block of blocks(body, "TimeSeries")) {
    const unit = text(block, "quantity_Measure_Unit.name");
    if (unit !== "MAW") throw new Error(`beklenmeyen birim: ${unit}`);
    const curve = text(block, "curveType");
    if (curve !== "A01" && curve !== "A03") throw new Error(`beklenmeyen eğri türü: ${curve}`);
    const values = [];
    let minutes = null;
    for (const period of blocks(block, "Period")) {
      const step = MINUTES[text(period, "resolution")];
      const from = Date.parse(text(period, "start")), end = Date.parse(text(period, "end"));
      if (!step || !(end > from)) throw new Error(`beklenmeyen dönem: ${text(period, "resolution")}`);
      minutes = Math.min(minutes ?? step, step);
      const points = blocks(period, "Point").map((point) => [Number(text(point, "position")), Number(text(point, "quantity"))])
        .filter(([i, value]) => Number.isInteger(i) && Number.isFinite(value)).sort(([a], [b]) => a - b);
      points.forEach(([i, value], k) => {
        // A03: yazılmayan nokta, öncekinin yinelenmesidir. A01: yazılmayan nokta boştur.
        const last = curve === "A03" ? (points[k + 1]?.[0] ?? (end - from) / (step * 60000) + 1) : i + 1;
        for (let j = i; j < last; j++) values.push([from + (j - 1) * step * 60000, step, value]);
      });
    }
    series.push({ psr: text(block, "psrType"), minutes, values,
      to: text(block, "in_Domain.mRID") ?? text(block, "inBiddingZone_Domain.mRID"),
      from: text(block, "out_Domain.mRID") ?? text(block, "outBiddingZone_Domain.mRID") });
  }
  return { series };
}

function toGrid(series, startMs, steps, stepMinutes) {
  const out = new Array(steps).fill(null);
  for (const { values } of series) for (const [ms, minutes, value] of values) {
    const first = Math.round((ms - startMs) / (stepMinutes * 60000));
    for (let step = Math.max(0, first); step < Math.min(steps, first + minutes / stepMinutes); step++) out[step] = value;
  }
  return out;
}

const check = (condition) => { if (!condition) throw new Error("belgedeki bölge istenenden farklı"); };
const rounded = (values) => values.map((value) => (value == null ? null : Math.round(value)));

// Sınıf toplamı, o gün değer bildirilen bütün alt türler adımda varsa yazılır. Yayımlanmayan tür boş kalır.
// consumption: aynı türlerin tüketim serileri. Yalnız tüketim bildirilen adımda türün üretimi sıfırdır.
function sumClasses(series, classes, startMs, steps, stepMinutes, consumption = []) {
  const grids = new Map();
  for (const psr of new Set([...series, ...consumption].map((s) => s.psr))) {
    const used = toGrid(consumption.filter((s) => s.psr === psr), startMs, steps, stepMinutes);
    const grid = toGrid(series.filter((s) => s.psr === psr), startMs, steps, stepMinutes).map((v, i) => v ?? (used[i] == null ? null : 0));
    if (grid.some((v) => v != null)) grids.set(psr, grid);
  }
  let negative = 0;
  const idle = new Set();
  const sums = Object.fromEntries(classes.map((id) => {
    const parts = [...grids].filter(([psr]) => (CLASS_OF.get(psr) ?? "other") === id);
    const steady = parts.filter(([psr]) => !STORAGE.has(psr));
    return [id, Array.from({ length: steps }, (_, i) => {
      const present = parts.filter(([, grid]) => grid[i] != null);
      if (!present.length || steady.some(([, grid]) => grid[i] == null)) return null;
      if (present.length < parts.length) {
        if (!steady.length) return null;
        idle.add(i);
      }
      negative += present.filter(([, grid]) => grid[i] < 0).length;
      return Math.round(present.reduce((total, [, grid]) => total + Math.max(0, grid[i]), 0));
    })];
  }));
  return { sums, negative, idle: idle.size, unknown: [...grids.keys()].filter((psr) => !CLASS_OF.has(psr)) };
}

export function convertGeneration(document, zone, sourceIds, startMs, steps, stepMinutes) {
  if (document.none) return { generation: null, resolutionMinutes: null, notes: [] };
  // "outBiddingZone" taşıyan seri tüketimdir (pompaj, durmuş santral), üretime katılmaz.
  const falseZeros = (FALSE_ZEROS[zone] ?? []).filter((psr) =>
    document.series.every((s) => s.psr !== psr || s.values.every(([, , value]) => value === 0)));
  const series = document.series.filter((s) => s.to != null && !falseZeros.includes(s.psr));
  const consumption = document.series.filter((s) => s.to == null && !falseZeros.includes(s.psr));
  check(series.every((s) => s.to === EIC[zone]) && consumption.every((s) => s.from === EIC[zone]));
  const { sums, negative, idle, unknown } = sumClasses(series, sourceIds, startMs, steps, stepMinutes, consumption);
  const notes = unknown.map((psr) => `tanınmayan üretim kodu "other" sayıldı: ${psr}`);
  for (const id of WITHHELD[zone]?.generation ?? []) if (sums[id]) sums[id] = new Array(steps).fill(null);
  if (negative) notes.push(`${negative} negatif üretim değeri sıfır sayıldı`);
  if (idle) notes.push(`${idle} adımda depolama iki yönde de bildirilmedi, çalışmıyor sayıldı`);
  const filled = Array.from({ length: steps }, (_, i) => Object.values(sums).some((row) => row[i] != null)).filter(Boolean).length;
  if (!filled || !series.length) return { generation: null, resolutionMinutes: null, notes };
  if (filled < steps) notes.push(`${steps - filled}/${steps} adımda veri yok`);
  return { generation: sums, resolutionMinutes: Math.min(...series.map((s) => s.minutes)), notes };
}

export function convertLoad(document, zone, startMs, steps, stepMinutes) {
  if (document.none || WITHHELD[zone]?.demand) return new Array(steps).fill(null);
  check(document.series.every((s) => s.from === EIC[zone]));
  // Bir ülkenin tüketimi sıfır olamaz; kaynak bilmediği saate bazen sıfır yazıyor (18.12.2026'da Karadağ).
  return rounded(toGrid(document.series, startMs, steps, stepMinutes)).map((value) => value || null);
}

export function convertForecast(document, zone, startMs, steps, stepMinutes) {
  if (document.none) return null;
  const series = document.series.filter((s) => s.to != null);
  check(series.every((s) => s.to === EIC[zone]));
  const { sums } = sumClasses(series, ["wind", "solar"], startMs, steps, stepMinutes);
  const forecast = Object.fromEntries(Object.entries(sums).filter(([id, row]) =>
    !WITHHELD[zone]?.forecast.includes(id) && row.some((v) => v != null)));
  return Object.keys(forecast).length ? forecast : null;
}

// flows: "ALAN<VEREN" -> belge. Pozitif = ithalat, negatif = ihracat. Toplam, bütün komşuları dolu olan adımda yazılır.
export function convertTrade(zone, partners, flows, startMs, steps, stepMinutes) {
  const read = (to, from) => {
    const document = flows.get(`${to}<${from}`);
    if (!document || document.none) return new Array(steps).fill(null);
    check(document.series.every((s) => s.to === EIC[to] && s.from === EIC[from]));
    return toGrid(document.series, startMs, steps, stepMinutes);
  };
  const sum = (rows) => Array.from({ length: steps }, (_, i) =>
    rows.length && rows.every((row) => row[i] != null) ? Math.round(rows.reduce((total, row) => total + row[i], 0)) : null);
  const out = {}, missing = [];
  for (const partner of partners) {
    const row = sum(borderPairs(zone, partner).flatMap(([a, b]) => [read(a, b), read(b, a).map((v) => (v == null ? null : -v))]));
    if (row.some((v) => v != null)) out[partner] = row;
    else missing.push(partner);
  }
  const notes = missing.length ? [`ticaret: ${missing.join(", ")} sınırında değer yok`] : [];
  if (!Object.keys(out).length) return { trade: null, notes };
  return { trade: { net: missing.length ? new Array(steps).fill(null) : sum(Object.values(out)), partners: out }, notes };
}
