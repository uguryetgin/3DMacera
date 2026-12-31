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

const everyUnit = (UNITS, time, value) => Object.values(UNITS).flat().map((unit) => item(unit, time, value));

test("Yarım saatlik MWh değeri MW'a çevrilir, santraller türlerine toplanır, son kayıt geçerlidir, listede olmayan sayılmaz", async () => {
  const { UNITS } = await import("./lib/semo.mjs");
  const items = everyUnit(UNITS, "2026-12-09T21:00:00", 0), at = (unit, value) => items.push(item(unit, "2026-12-09T21:00:00", value));
  at("GU_400500", 90); at("GU_400500", 100); at("GU_400540", -1); at("GU_400762", 50); at("GU_401860", 20.6);
  at("GU_400480", 80); // Huntstown 1: ENTSO-E saymaz, SEMO'da gazdır
  at("GU_402030", 30); // Dublin çöp yakma santrali: diğer
  at("GU_404920", 40); // batarya üretim sayılmaz
  assert.deepEqual(convert(items, start, 4, 15), { gas: [360, 360, null, null], coal: [41, 41, null, null], other: [160, 160, null, null], hydro: [0, 0, null, null] });
});

test("Bir santral iki türde sayılmaz", async () => {
  const { UNITS } = await import("./lib/semo.mjs"), all = Object.values(UNITS).flat();
  assert.equal(new Set(all).size, all.length);
});

test("Listedeki bir santralin kaydı yoksa o türün toplamı yazılmaz ve santralin adı bildirilir", async () => {
  const { UNITS, absent } = await import("./lib/semo.mjs");
  const items = everyUnit(UNITS, "2026-12-09T21:30:00", 1).filter(({ ResourceName }) => ResourceName !== "GU_400500");
  const out = convert(items, start, 4, 15);
  assert.deepEqual(out.gas, [null, null, null, null]);
  assert.deepEqual(out.coal, [null, null, 8, 8]);
  assert.deepEqual(absent(items), ["GU_400500"]);
});
