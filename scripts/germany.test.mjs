import { test } from "node:test";
import assert from "node:assert/strict";
import { combine, dates, dayRequest, estimate, rows, settle } from "./lib/germany.mjs";

const page = (data) => `<form method="post" id="dateForm" action="/sayfa?tx%5Bcontroller%5D=T&amp;cHash=4a0d"><div>
  <input type="hidden" name="tx[__trustedProperties]" value="{&quot;sDate&quot;:1}imza" /></div>
  <input id="daterange" type="text" name="tx_tennetcw_transparency[daterange]" />
  <input id="sDate" type="hidden" name="tx_tennetcw_transparency[sDate]" value="" />
  <input id="eDate" type="hidden" name="tx_tennetcw_transparency[eDate]" value="" />
  <input id="current" type="hidden" name="tx_tennetcw_transparency[current]" value="windPowerFeedIn" />
  <input class="email" type="email" name="tx_tennetcw_transparency[email]" value="" /></form>
  <script>var data = ${JSON.stringify(data)};\nvar keys = [];</script>`;
const start = Date.parse("2026-12-27T21:00:00Z"), quarter = 900000;

test("TenneT: gün, sayfadaki formun kendi alanlarıyla istenir; e-posta alanı boş kalır", () => {
  const { url, body } = dayRequest(page([]), "2026-12-28");
  assert.equal(url, "https://netztransparenz.tennet.eu/sayfa?tx%5Bcontroller%5D=T&cHash=4a0d");
  assert.deepEqual(Object.fromEntries(body), {
    "tx[__trustedProperties]": '{"sDate":1}imza', "tx_tennetcw_transparency[daterange]": "2026-12-28 - 2026-12-28",
    "tx_tennetcw_transparency[sDate]": "2026-12-28", "tx_tennetcw_transparency[eDate]": "2026-12-28",
    "tx_tennetcw_transparency[current]": "windPowerFeedIn", "tx_tennetcw_transparency[email]": "",
  });
  assert.throws(() => dayRequest("<html>bakım</html>", "2026-12-28"), /beklenen form/);
});

test("TenneT: çeyrek saatlik gerçekleşen okunur, boş değer atlanır, saatlik özet kullanılmaz", () => {
  const at = (from, to, value) => ({ DATE: "2026-12-28", START_ZEIT: from, END_ZEIT: to, MW_P: "9.000", MW_E: value });
  const read = rows(page([at("2026-12-28T00:00:00+01:00", "2026-12-28T00:15:00+01:00", "21857.866"), at("2026-12-28T00:15:00+01:00", "2026-12-28T00:30:00+01:00", null),
    at("2026-12-28T00:30:00+01:00", "2026-12-28T00:45:00+01:00", ""), at("2026-12-28T00:45:00+01:00", "2026-12-28T01:00:00+01:00", "0.000")]), "wind");
  assert.deepEqual(read, [[Date.parse("2026-12-27T23:00:00Z"), 21857.866], [Date.parse("2026-12-27T23:45:00Z"), 0]]);
  assert.throws(() => rows(page([at("2026-12-28T00:00:00+01:00", "2026-12-28T01:00:00+01:00", "5")]), "wind"), /çeyrek saat/);
  assert.throws(() => rows("<html></html>", "wind"), /tablo/);
  assert.deepEqual(rows(page([]), "wind"), []);
});

test("Türkiye günü, Almanya takviminde iki güne yayılır", () => {
  assert.deepEqual(dates(start), ["2026-12-27", "2026-12-28"]);
});

test("Toplam yalnız dört işletmecinin de dolu olduğu adımda yazılır; SMARD'ın MWh değeri MW'a çevrilir", () => {
  const smard = [[[start, 100], [start + quarter, 100], [start + 2 * quarter, null]], [[start, 0], [start + quarter, 5], [start + 2 * quarter, 5]]];
  const tennet = [[start, 1000.4], [start + 2 * quarter, 7]];
  assert.deepEqual(combine(smard, tennet, start, 4, 15), [1400, null, null, null]);
  assert.deepEqual(combine([smard[0], []], tennet, start, 2, 15), [null, null]);
});

test("Tahmin yalnız ölçümü olmayan adımda yazılır; yayımlamayan işletmecinin yerine gün öncesi tahmini konur", () => {
  const smard = [[[start, 100], [start + quarter, 100], [start + 2 * quarter, 100]], [[start, 5]]];
  const tennet = [[start, 1000], [start + quarter, 1000], [start + 2 * quarter, 1000]];
  const plans = [[[start + quarter, 1]], [[start, 9], [start + quarter, 10], [start + 2 * quarter, null]], [[start + quarter, 1]]];
  assert.deepEqual(estimate([1420, null, null, null], smard, tennet, plans, ["A", "B", "C"], start, 15, start + 24 * 3600000),
    { solar: [null, 1440, null, null], forecastOf: ["B"] });
  assert.equal(estimate([1420, 1, 1, 1], smard, tennet, plans, ["A", "B", "C"], start, 15, start + 24 * 3600000), null);
  assert.equal(estimate([null, null, null, null], smard, tennet, plans, ["A", "B", "C"], start, 15, start), null, "gelecekteki adıma tahmin yazılmaz");
});

test("Ölçüm gelince tahmin o adımdan, hiç adımı kalmayınca dosyadan çıkar", () => {
  const zone = { generation: { solar: [1, null] }, estimate: { solar: [7, 8], forecastOf: ["B"] } };
  settle(zone);
  assert.deepEqual(zone.estimate, { solar: [null, 8], forecastOf: ["B"] });
  zone.generation.solar[1] = 2;
  settle(zone);
  assert.equal("estimate" in zone, false);
  settle({});
});
