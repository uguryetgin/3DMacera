// İrlanda: SEMO BM-086, santral başına yarım saatlik ölçülen üretim. Anahtarsızdır; bir günün verisi yaklaşık bir buçuk gün sonra
// tamamlanır. O zamana kadar gaz, kömür, diğer ve hidroelektrik ENTSO-E'den gelir, sonra bütün gün SEMO'nunkiyle değişir.
export const CREDIT = {
  id: "semo", name: "SEMO BM-086", url: "https://www.sem-o.com/market-data/dynamic-reports/#BM-086",
  license: "Open Data Licence", licenseUrl: "https://www.smartgriddashboard.com/roi/open-data-license/",
  statement: "Supported by EirGrid Group Data", // lisansın istediği ifade, aynen
};

const PAGE_SIZE = 5000, MAX_PAGES = 20;

// Her türde önce ENTSO-E'nin de saydığı santraller, onun sınıfıyla: Great Island (GU_400762) gaz santralidir ama ENTSO-E'de "diğer"dedir;
// "kömür" biyokütle yakan Edenderry ile petrol yakan Moneypoint'tir. Sınıf korunur ki günler kaynağı değişince türler arasında kaymasın.
// Aralık 2026'nın 12 gününde bu santrallerde ENTSO-E'den ortalama mutlak fark: gaz 27, kömür 1, diğer 10, hidroelektrik 8 MW.
// İkinci satırdan sonrakileri ENTSO-E saymaz: gazda Huntstown 1, Poolbeg, Tynagh ve küçük gaz türbinleri, diğerde iki çöp yakma santrali
// ile yedek petrol türbinleri. Ortalama 556 MW'tır; elektrik dengesindeki açık bunlarla 742'den 186 MW'a iner. Bataryalar üretim sayılmaz.
// Yakıtlar SEMO'nun kayıtlı ünite listesindendir (31.12.2026). Yeni santral açılınca liste elle güncellenir.
export const UNITS = {
  gas: ["GU_400120", "GU_400121", "GU_400181", "GU_400182", "GU_400183", "GU_400500", "GU_400540", "GU_400850", "GU_400930",
    "GU_400480", "GU_400324", "GU_400325", "GU_400530",
    "GU_403450", "GU_403460", "GU_403610", "GU_403620", "GU_403680", "GU_404250", "GU_404670", "GU_404680", "GU_404690", "GU_404700", "GU_404710",
    "GU_405680", "GU_405690", "GU_405700", "GU_405710", "GU_405720", "GU_405730", "GU_405740", "GU_405750", "GU_405850", "GU_405860",
    "GU_407560", "GU_407570", "GU_407580", "GU_407590", "GU_407600"],
  coal: ["GU_401860", "GU_400270", "GU_400271", "GU_400272"],
  other: ["GU_400762", "GU_400770", "GU_400771", "GU_400780", "GU_400781", "GU_401010", "GU_401011",
    "GU_401230", "GU_402030", "GU_403000", "GU_406490", "GU_406510"],
  hydro: ["GU_400200", "GU_400201", "GU_400202", "GU_400203", "GU_400210", "GU_400211", "GU_400220", "GU_400221", "GU_400250", "GU_400251",
    "GU_400252", "GU_400260", "GU_400280", "GU_400281", "GU_400290", "GU_400360", "GU_400361", "GU_400362", "GU_400363", "GU_401190", "GU_401220"],
};

// Hiç kaydı olmayan santraller: kaydı silinmiş ya da numarası değişmiş olabilir.
export function absent(items) {
  const seen = new Set(items.map(({ ResourceName }) => ResourceName));
  return Object.values(UNITS).flat().filter((unit) => !seen.has(unit));
}

export function url(fromMs, toMs, page) {
  const iso = (ms) => new Date(ms).toISOString().slice(0, 19);
  const query = new URLSearchParams({ StartTime: `>=${iso(fromMs)}<${iso(toMs)}`, Jurisdiction: "ROI", page_size: PAGE_SIZE, sort_by: "StartTime", order_by: "ASC", page });
  return `https://reports.sem-o.com/api/v1/dynamic/BM-086?${query}`;
}

// Kayıt sayısı yalnız ilk sayfada bildirilir; sonraki sayfalara bakılarak durulmaz.
export const pageCount = (body) => Math.min(MAX_PAGES, Math.ceil((body?.pagination?.totalItems ?? 0) / PAGE_SIZE));

// MeteredMW adına karşın yarım saatlik enerjidir (MWh). Yeniden hesaplanan kayıtlar tekrarlanır, sonuncusu geçerlidir.
export function convert(items, startMs, steps, stepMinutes) {
  const metered = new Map();
  for (const { ResourceName, StartTime, MeteredMW } of items) {
    if (Number.isFinite(MeteredMW)) metered.set(`${ResourceName} ${Date.parse(StartTime + "Z")}`, MeteredMW * 2);
  }
  const half = 30 * 60000;
  return Object.fromEntries(Object.entries(UNITS).map(([id, units]) => [id, Array.from({ length: steps }, (_, i) => {
    const ms = startMs + i * stepMinutes * 60000, values = units.map((unit) => metered.get(`${unit} ${Math.floor(ms / half) * half}`));
    return values.some((v) => v === undefined) ? null : Math.round(values.reduce((sum, v) => sum + Math.max(0, v), 0));
  })]));
}
