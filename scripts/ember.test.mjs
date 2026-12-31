import test from "node:test";
import assert from "node:assert/strict";
import { convert, refresh, URL_CSV } from "./lib/ember.mjs";

const HEAD = "Area,ISO 3 code,Date,Area type,Electricity source,Is aggregated source,Generation (TWh),Share of generation (%)";
const line = (iso, month, source, twh) => `"Ülke, ${iso}",${iso},${month}-01,Country or economy,${source},False,${twh},1`;
const csv = (...lines) => [HEAD, ...lines].join("\r\n") + "\r\n";
const now = Date.parse("2026-12-31T12:00:00Z");
const NL = [["Coal", 1.728], ["Hard coal", 1.728], ["Gas", 5.618], ["Nuclear", 0.347], ["Wind", 2.598], ["Onshore wind", 1.1], ["Solar", 0.888], ["Bioenergy", 0.914], ["Other fossil", 0.224], ["Other renewables", 0.14], ["Demand", 10.763], ["Total generation", 12.457]];
const month = (iso, m, rows = NL) => rows.map(([source, twh]) => line(iso, m, source, twh));

test("Ülkenin son ayı yedi türe toplanır; Ember'in satır vermediği tür boş kalır, sıfır yazılmaz", () => {
  const { countries } = convert(csv(...month("NLD", "2026-10", [["Total generation", 1], ["Gas", 1]]), ...month("NLD", "2026-11")), now);
  assert.deepEqual(countries.NL, { month: "2026-11", gwh: { hydro: null, gas: 5618, wind: 2598, solar: 888, coal: 1728, nuclear: 347, other: 1278 }, total: 12457 });
});

test("Bitmemiş ay ve toplamı olmayan ay alınmaz, bir önceki tam ay verilir", () => {
  const { countries } = convert(csv(...month("DEU", "2026-10"), ...month("DEU", "2026-12"), line("DEU", "2026-11", "Gas", 3), line("DEU", "2026-11", "Total generation", "")), now);
  assert.equal(countries.DE.month, "2026-10");
});

test("Türlerin toplamı Ember'in toplamını tutmayan ay alınmaz", () => {
  const broken = NL.filter(([source]) => source !== "Gas");
  const { countries } = convert(csv(...month("FRA", "2026-10"), ...month("FRA", "2026-11", broken)), now);
  assert.equal(countries.FR.month, "2026-10");
});

test("Verisi olmayan ya da bir yıldan eski kalan ülke gösterilmez, nedeni yazılır", () => {
  const { countries, missing } = convert(csv(...month("UKR", "2022-09"), ...month("NLD", "2026-11"), ...month("USA", "2026-11")), now);
  assert.deepEqual(Object.keys(countries), ["NL"]);
  assert.equal(missing.UA, "Ember'deki son ay 2022-09");
  assert.equal(missing.AL, "Ember bu ülkeyi yayımlamıyor");
  assert.equal("NL" in missing, false);
});

const everyone = ["FRA", "DEU", "ESP", "PRT", "ITA", "NLD", "BEL", "POL", "SWE", "NOR", "FIN", "DNK", "AUT", "CHE", "CZE", "GBR", "IRL", "GRC", "ROU", "BGR", "HUN", "SVK", "SVN", "HRV", "EST", "LVA", "LTU", "TUR", "BIH", "SRB", "MNE"];
const answer = (body, status = 200) => async (url, options) => {
  assert.equal(url, URL_CSV);
  answer.headers = options.headers;
  return new Response(status === 304 ? null : body, { status, headers: { "last-modified": "Mon, 21 Dec 2026 21:54:41 GMT" } });
};

test("Dosya yalnız kaynak yenilenince yazılır; kaynak, lisans ve değişiklik notu içinde durur", async () => {
  const doc = await refresh(null, answer(csv(...everyone.flatMap((iso) => month(iso, "2026-11")))), now);
  assert.equal(doc.version, 1);
  assert.equal(doc.collectedAt, "2026-12-31T12:00:00.000Z");
  assert.equal(doc.source.licence, "CC BY 4.0");
  assert.equal(doc.source.modifiedAt, "Mon, 21 Dec 2026 21:54:41 GMT");
  assert.equal(Object.keys(doc.countries).length, 31);
  assert.equal(await refresh(doc, answer("", 304), now), null);
  assert.equal(answer.headers["If-Modified-Since"], doc.source.modifiedAt);
});

test("Kaynak yanıt vermezse ya da az ülke gelirse eski dosya kalsın diye hata verir", async () => {
  await assert.rejects(refresh(null, answer("", 503), now), /HTTP 503/);
  await assert.rejects(refresh(null, answer(csv(...month("NLD", "2026-11"))), now), /yalnız 1 ülke/);
  await assert.rejects(refresh(null, answer("<html>"), now), /beklenen sütun/);
});
