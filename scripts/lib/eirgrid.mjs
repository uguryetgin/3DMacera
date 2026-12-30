// İrlanda: EirGrid Smart Grid Dashboard, 15 dakikalık gerçekleşen güneş, rüzgâr ve tüketim (MW).
// ENTSO-E İrlanda'nın güneşini hep sıfır, bazı saatlerin rüzgârını ve tüketimini hiç yayımlamıyor (30.12.2026).
export const CREDIT = {
  id: "eirgrid", name: "EirGrid ROI", url: "https://www.smartgriddashboard.com/roi/solar/",
  license: "Open Data Licence", licenseUrl: "https://www.smartgriddashboard.com/roi/open-data-license/",
  statement: "Supported by EirGrid Group Data", // lisansın istediği ifade, aynen
};
const FIELDS = { SOLAR_ACTUAL: "solar", WIND_ACTUAL: "wind", SYSTEM_DEMAND: "demand" };
const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
const DAY_MS = 24 * 3600000;

const dublin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Dublin", dateStyle: "short", timeStyle: "medium" });
const localOf = (ms) => Date.parse(dublin.format(ms).replace(" ", "T") + "Z");

export function url(startMs) {
  const day = (ms) => dublin.format(ms).slice(0, 10);
  return `https://www.smartgriddashboard.com/api/chart/?region=ROI&chartType=default&dateRange=day&dateFrom=${day(startMs)}&dateTo=${day(startMs + DAY_MS - 1)}&areas=solaractual,windactual,demandactual`;
}

// "28-Dec-2026 00:15:00" yerel saatinin UTC anı. Saatlerin geri alındığı gece iki ana denk gelen saat için null.
function instant(text) {
  const [, d, month, y, time] = /^(\d\d)-(\w{3})-(\d{4}) (\d\d:\d\d:\d\d)$/.exec(text) ?? [];
  if (!d) return null;
  const local = Date.parse(`${y}-${String(MONTHS.indexOf(month) / 3 + 1).padStart(2, "0")}-${d}T${time}Z`);
  const matches = [local, local - 3600000].filter((ms) => localOf(ms) === local);
  return matches.length === 1 ? matches[0] : null;
}

export function convert(rows, startMs, steps, stepMinutes) {
  const out = Object.fromEntries(Object.values(FIELDS).map((id) => [id, new Array(steps).fill(null)]));
  for (const { FieldName, Region, EffectiveTime, Value } of rows) {
    const id = FIELDS[FieldName];
    if (!id || Region !== "ROI" || !Number.isFinite(Value)) continue;
    const ms = instant(EffectiveTime), i = (ms - startMs) / (stepMinutes * 60000);
    if (ms == null || !Number.isInteger(i) || i < 0 || i >= steps) continue;
    // Gün doğumu ve batımında görülen küçük eksi güneş ölçümleri sıfır sayılır.
    out[id][i] = Math.round(id === "solar" ? Math.max(0, Value) : Value);
  }
  return out;
}
