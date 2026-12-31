import test from "node:test";
import assert from "node:assert/strict";
import { convert, pageCount, url } from "./lib/semo.mjs";

const start = Date.parse("2026-12-09T21:00:00Z");
const item = (ResourceName, StartTime, MeteredMW) => ({ ResourceName, ResourceType: "GEN", StartTime, Jurisdiction: "ROI", MeteredMW });

test("Adres yalnız istenen aralığı ve İrlanda'yı sorar", () => {
  const u = new URL(url(start, start + 3600000, 2));
  assert.equal(u.origin + u.pathname, "https://reports.sem-o.com/api/v1/dynamic/BM-086");
  assert.equal(u.searchParams.get("StartTime"), ">=2026-12-09T21:00:00<2026-12-09T22:00:00");
  assert.equal(u.searchParams.get("Jurisdiction"), "ROI");
  assert.equal(u.searchParams.get("page"), "2");
});

test("Sayfa sayısı ilk yanıttan hesaplanır ve sınırlıdır", () => {
  assert.equal(pageCount({ pagination: { totalItems: 12000 } }), 3);
  assert.equal(pageCount({ pagination: { totalItems: 0 } }), 0);
  assert.equal(pageCount({}), 0, "sayfa bilgisi yoksa başka sayfa istenmez");
  assert.equal(pageCount({ pagination: { totalItems: 1e9 } }), 20);
});

test("Yarım saatlik MWh değeri MW'a çevrilir, santraller ENTSO-E'deki türlerine toplanır, son kayıt geçerlidir", async () => {
  const { UNITS } = await import("./lib/semo.mjs");
  const items = Object.values(UNITS).flat().map((unit) => item(unit, "2026-12-09T21:00:00", 0));
  items.push(item("GU_400500", "2026-12-09T21:00:00", 90), item("GU_400500", "2026-12-09T21:00:00", 100), item("GU_400540", "2026-12-09T21:00:00", -1),
    item("GU_400762", "2026-12-09T21:00:00", 50), item("GU_400480", "2026-12-09T21:00:00", 80), item("GU_401860", "2026-12-09T21:00:00", 20.6));
  const out = convert(items, start, 4, 15);
  assert.deepEqual(out, { gas: [200, 200, null, null], coal: [41, 41, null, null], other: [100, 100, null, null], hydro: [0, 0, null, null] });
});

test("Listedeki bir santralin kaydı yoksa o türün toplamı yazılmaz", async () => {
  const { UNITS } = await import("./lib/semo.mjs");
  const items = Object.values(UNITS).flat().filter((unit) => unit !== "GU_400500").map((unit) => item(unit, "2026-12-09T21:30:00", 1));
  const out = convert(items, start, 4, 15);
  assert.deepEqual(out.gas, [null, null, null, null]);
  assert.deepEqual(out.coal, [null, null, 8, 8]);
});
