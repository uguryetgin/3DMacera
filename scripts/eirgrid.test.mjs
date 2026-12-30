import { test } from "node:test";
import assert from "node:assert/strict";
import { url, convert } from "./lib/eirgrid.mjs";

const row = (FieldName, EffectiveTime, Value, Region = "ROI") => ({ FieldName, EffectiveTime, Value, Region });

test("EirGrid: Türkiye günü iki İrlanda gününe yayılır, ikisi tek istekle alınır", () => {
  const q = new URL(url(Date.parse("2026-12-27T21:00:00Z"))).searchParams;
  assert.deepEqual([q.get("region"), q.get("dateFrom"), q.get("dateTo"), q.get("areas")], ["ROI", "2026-12-27", "2026-12-28", "solaractual,windactual,demandactual"]);
});

test("EirGrid: yalnız İrlanda'nın değeri alınır, boş değer boş kalır, güneşteki küçük eksi ölçüm sıfırdır", () => {
  const out = convert([row("SOLAR_ACTUAL", "27-Dec-2026 21:00:00", 12), row("SOLAR_ACTUAL", "27-Dec-2026 21:15:00", -1), row("SOLAR_ACTUAL", "27-Dec-2026 21:30:00", null),
    row("SOLAR_ACTUAL", "27-Dec-2026 21:45:00", 5, "NI"), row("SOLAR_ACTUAL", "27-Dec-2026 20:45:00", 9), row("WIND_ACTUAL", "27-Dec-2026 21:45:00", 2827.4), row("SYSTEM_DEMAND", "27-Dec-2026 21:00:00", 3765)],
  Date.parse("2026-12-27T21:00:00Z"), 4, 15);
  assert.deepEqual(out, { solar: [12, 0, null, null], wind: [null, null, null, 2827], demand: [3765, null, null, null] });
});

test("EirGrid: saatler İrlanda yerel saatidir; saatlerin geri alındığı gece yinelenen saat kullanılmaz", () => {
  const summer = convert([row("WIND_ACTUAL", "15-Jul-2027 01:00:00", 700)], Date.parse("2027-07-15T00:00:00Z"), 4, 15);
  assert.deepEqual(summer.wind, [700, null, null, null]);
  const autumn = convert([["00:45", 1], ["01:00", 2], ["01:00", 3], ["02:00", 4]].map(([time, value]) => row("WIND_ACTUAL", `31-Oct-2027 ${time}:00`, value)), Date.parse("2027-10-30T23:45:00Z"), 10, 15);
  assert.deepEqual(autumn.wind, [1, null, null, null, null, null, null, null, null, 4]);
});
