import { test } from "node:test";
import assert from "node:assert/strict";
import * as entsoe from "./lib/entsoe.mjs";
import * as smard from "./lib/smard.mjs";

const fields = ["hydro", "gas", "wind", "solar", "coal", "nuclear", "other"];
const start = Date.parse("2026-12-27T21:00:00Z");
const time = (minutes) => new Date(start + minutes * 60000).toISOString().slice(0, 16) + "Z";

// ENTSO-E belgesi. series: { psr, area, out, resolution, from, to (dakika), points: [[sıra, değer]], curve }
export function xml(type, series) {
  const rows = series.map(({ psr, area = entsoe.EIC.DE, out, consumption, resolution = 15, from = 0, to, points, curve = "A03" }) => `
    <TimeSeries><mRID>1</mRID>
      ${type === "A09" ? `<in_Domain.mRID codingScheme="A01">${area}</in_Domain.mRID><out_Domain.mRID codingScheme="A01">${out}</out_Domain.mRID>`
        : type === "A65" ? `<outBiddingZone_Domain.mRID codingScheme="A01">${area}</outBiddingZone_Domain.mRID>`
        : consumption ? `<outBiddingZone_Domain.mRID codingScheme="A01">${area}</outBiddingZone_Domain.mRID>`
        : `<inBiddingZone_Domain.mRID codingScheme="A01">${area}</inBiddingZone_Domain.mRID>`}
      <quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name><curveType>${curve}</curveType>
      ${psr ? `<MktPSRType><psrType>${psr}</psrType></MktPSRType>` : ""}
      <Period><timeInterval><start>${time(from)}</start><end>${time(to)}</end></timeInterval><resolution>PT${resolution}M</resolution>
      ${points.map(([i, v]) => `<Point><position>${i}</position><quantity>${v}</quantity></Point>`).join("")}</Period>
    </TimeSeries>`);
  return `<?xml version="1.0" encoding="utf-8"?><GL_MarketDocument xmlns="urn:test"><type>${type}</type>${rows.join("")}</GL_MarketDocument>`;
}
export const nothing = `<?xml version="1.0"?><Acknowledgement_MarketDocument xmlns="urn:a"><Reason><code>999</code><text>No matching data found for Data item X</text></Reason></Acknowledgement_MarketDocument>`;

test("Üretim: yazılmayan nokta öncekinin yinelenmesidir, saatlik değer dört adıma yazılır, pompaj tüketimi sayılmaz", () => {
  const doc = entsoe.parse(xml("A75", [
    { psr: "B04", to: 60, points: [[1, 100], [3, 120]] },
    { psr: "B10", resolution: 60, to: 60, points: [[1, 40]] },
    { psr: "B10", consumption: true, resolution: 60, to: 60, points: [[1, 900]] },
    { psr: "B12", resolution: 60, to: 60, points: [[1, 5]] },
    { psr: "B16", to: 60, points: [[1, -2], [2, 0]] },
  ]), "A75");
  const { generation, resolutionMinutes, notes } = entsoe.convertGeneration(doc, "DE", fields, start, 4, 15);
  assert.deepEqual(generation.gas, [100, 100, 120, 120]);
  assert.deepEqual(generation.hydro, [45, 45, 45, 45]);
  assert.deepEqual(generation.solar, [0, 0, 0, 0]);
  assert.deepEqual(generation.nuclear, [null, null, null, null]); // yayımlanmayan tür sıfır değildir
  assert.equal(resolutionMinutes, 15);
  assert.match(notes.join(), /negatif/);
});

test("Üretim: gün içinde bildirilen alt türlerden biri eksikse kısmi toplam yazılmaz", () => {
  const doc = entsoe.parse(xml("A75", [
    { psr: "B18", to: 30, points: [[1, 10]] },
    { psr: "B19", to: 60, points: [[1, 7]] },
  ]), "A75");
  assert.deepEqual(entsoe.convertGeneration(doc, "DE", fields, start, 4, 15).generation.wind, [17, 17, null, null]);
});

test("Üretim: tür o adımda yalnız tüketim bildiriyorsa üretimi sıfırdır", () => {
  const doc = entsoe.parse(xml("A75", [
    { psr: "B12", to: 60, points: [[1, 5]] },
    { psr: "B10", to: 15, points: [[1, 40]] },
    { psr: "B10", consumption: true, from: 15, to: 60, points: [[1, 900]] },
    { psr: "B05", to: 30, points: [[1, 70]] },
    { psr: "B05", consumption: true, from: 30, to: 60, points: [[1, 8]] },
  ]), "A75");
  const { generation } = entsoe.convertGeneration(doc, "DE", fields, start, 4, 15);
  assert.deepEqual(generation.hydro, [45, 5, 5, 5]);
  assert.deepEqual(generation.coal, [70, 70, 0, 0]);
});

test("Üretim: depolama iki yönde de bildirilmediyse sınıfın kalan türleri yazılır; tek başına depolama ve başka eksik tür boş kalır", () => {
  const doc = entsoe.parse(xml("A75", [
    { psr: "B12", to: 45, points: [[1, 5]] },
    { psr: "B10", to: 15, points: [[1, 40]] },
    { psr: "B25", to: 15, points: [[1, 30]] },
  ]), "A75");
  const { generation, notes } = entsoe.convertGeneration(doc, "DE", fields, start, 4, 15);
  assert.deepEqual(generation.hydro, [45, 5, 5, null]);
  assert.deepEqual(generation.other, [30, null, null, null]);
  assert.match(notes.join(), /2 adımda depolama/);
});

test("Üretim: İrlanda'nın hep sıfır yayımlanan güneşi alınmaz, sıfırdan farklı değer gelirse alınır", () => {
  const read = (area, value) => entsoe.convertGeneration(entsoe.parse(xml("A75", [
    { psr: "B04", area: entsoe.EIC[area], to: 60, points: [[1, 100]] }, { psr: "B16", area: entsoe.EIC[area], to: 60, points: [[1, 0], [3, value]] },
    { psr: "B16", area: entsoe.EIC[area], consumption: true, to: 60, points: [[1, 0]] },
  ]), "A75"), area, fields, start, 4, 15).generation.solar;
  assert.deepEqual(read("IE", 0), [null, null, null, null]);
  assert.deepEqual(read("IE", 12), [0, 0, 12, 12]);
  assert.deepEqual(read("DE", 0), [0, 0, 0, 0]);
});

test("Hollanda'nın eksik kapsamlı serileri alınmaz, kalan türleri alınır", () => {
  const area = entsoe.EIC.NL, points = [[1, 100]];
  const doc = (type, codes) => entsoe.parse(xml(type, codes.map((psr) => ({ psr, area, to: 60, points }))), type);
  const { generation } = entsoe.convertGeneration(doc("A75", ["B04", "B14", "B16", "B18", "B19", "B20"]), "NL", fields, start, 4, 15);
  const none = [null, null, null, null], full = [100, 100, 100, 100];
  assert.deepEqual(generation, { hydro: none, gas: full, wind: none, solar: none, coal: none, nuclear: full, other: none });
  assert.deepEqual(entsoe.convertLoad(doc("A65", [""]), "NL", start, 4, 15), none);
  assert.equal(entsoe.convertForecast(doc("A69", ["B16", "B19"]), "NL", start, 4, 15), null);
});

test("Bosna-Hersek'in eksik kapsamlı serileri alınmaz, hidro, kömür ve tahmini alınır", () => {
  const area = entsoe.EIC.BA, points = [[1, 100]];
  const doc = (type, codes) => entsoe.parse(xml(type, codes.map((psr) => ({ psr, area, to: 60, points }))), type);
  const { generation } = entsoe.convertGeneration(doc("A75", ["B02", "B12", "B15", "B16", "B19"]), "BA", fields, start, 4, 15);
  const none = [null, null, null, null], full = [100, 100, 100, 100];
  assert.deepEqual(generation, { hydro: full, gas: none, wind: none, solar: none, coal: full, nuclear: none, other: none });
  assert.deepEqual(entsoe.convertLoad(doc("A65", [""]), "BA", start, 4, 15), none);
  assert.deepEqual(entsoe.convertForecast(doc("A69", ["B16", "B19"]), "BA", start, 4, 15), { wind: full, solar: full });
});

test("Üretim: yazılı noktalı eğride (A01) atlanan nokta boş kalır, istenen aralığın dışı alınmaz", () => {
  const doc = entsoe.parse(xml("A75", [{ psr: "B14", curve: "A01", from: -30, to: 60, points: [[1, 1], [2, 2], [3, 3], [5, 5], [6, 6]] }]), "A75");
  assert.deepEqual(entsoe.convertGeneration(doc, "DE", fields, start, 4, 15).generation.nuclear, [3, null, 5, 6]);
});

test("Yeni bir üretim kodu gelirse Diğer sayılır ve not düşülür", () => {
  const doc = entsoe.parse(xml("A75", [{ psr: "B99", to: 60, points: [[1, 3]] }]), "A75");
  const { generation, notes } = entsoe.convertGeneration(doc, "DE", fields, start, 4, 15);
  assert.deepEqual(generation.other, [3, 3, 3, 3]);
  assert.match(notes.join(), /B99/);
});

test("Veri yok yanıtı ile isteğin reddi ayrılır; bölgesi ya da türü yanlış belge kullanılmaz", () => {
  assert.deepEqual(entsoe.parse(nothing, "A75"), { none: true });
  assert.throws(() => entsoe.parse(nothing.replace("No matching data found for Data item X", "Security token is invalid"), "A75"), /Security token is invalid/);
  assert.throws(() => entsoe.parse(xml("A65", [{ to: 15, points: [[1, 1]] }]), "A75"), /belge türü/);
  assert.throws(() => entsoe.parse("<html>bakım</html>", "A75"), /beklenmeyen yanıt/);
  const other = entsoe.parse(xml("A75", [{ psr: "B04", area: entsoe.EIC.FR, to: 15, points: [[1, 1]] }]), "A75");
  assert.throws(() => entsoe.convertGeneration(other, "DE", fields, start, 4, 15), /bölge/);
});

test("Talep ve rüzgâr/güneş tahmini", () => {
  const load = entsoe.parse(xml("A65", [{ resolution: 30, to: 60, points: [[1, 500], [2, 510]] }]), "A65");
  assert.deepEqual(entsoe.convertLoad(load, "DE", start, 4, 15), [500, 500, 510, 510]);
  const forecast = entsoe.parse(xml("A69", [
    { psr: "B16", to: 60, points: [[1, 0]] }, { psr: "B18", to: 60, points: [[1, 4]] }, { psr: "B19", to: 60, points: [[1, 6]] },
  ]), "A69");
  assert.deepEqual(entsoe.convertForecast(forecast, "DE", start, 4, 15), { wind: [10, 10, 10, 10], solar: [0, 0, 0, 0] });
  assert.equal(entsoe.convertForecast({ none: true }, "DE", start, 4, 15), null);
});

test("Talep: ülkenin tüketimi sıfır olamaz, sıfır yazılan adım boş kalır", () => {
  const load = entsoe.parse(xml("A65", [{ to: 60, points: [[1, 500], [2, 0], [3, 510], [4, 520]] }]), "A65");
  assert.deepEqual(entsoe.convertLoad(load, "DE", start, 4, 15), [500, null, 510, 520]);
});

test("Ticaret: ithalat artı, ihracat eksi; bir sınırı eksik adımda toplam yazılmaz", () => {
  const flow = (to, from, points, end = 60) => entsoe.parse(xml("A09", [{ area: entsoe.EIC[to], out: entsoe.EIC[from], to: end, points }]), "A09");
  const flows = new Map([
    ["DE<AT", flow("DE", "AT", [[1, 100]])], ["AT<DE", flow("AT", "DE", [[1, 30]])],
    ["DE<FR", flow("DE", "FR", [[1, 0]], 30)], ["FR<DE", flow("FR", "DE", [[1, 50]], 30)],
  ]);
  const { trade } = entsoe.convertTrade("DE", ["AT", "FR"], flows, start, 4, 15);
  assert.deepEqual(trade.partners, { AT: [70, 70, 70, 70], FR: [-50, -50, null, null] });
  assert.deepEqual(trade.net, [20, 20, null, null]);
});

test("Danimarka ile İsveç arasındaki iki hat toplanır", () => {
  assert.deepEqual(entsoe.borderPairs("SE", "DK"), [["SE3", "DK1"], ["SE4", "DK2"]]);
  assert.deepEqual(entsoe.borderPairs("DE", "AT"), [["DE", "AT"]]);
});

test("İstek adresi UTC dönemini taşır", () => {
  const url = new URL(entsoe.url("A75", ["DE"], start, start + 86400000, "gizli"));
  assert.equal(url.origin + url.pathname, "https://web-api.tp.entsoe.eu/api");
  assert.deepEqual(Object.fromEntries(url.searchParams), { documentType: "A75", processType: "A16", in_Domain: entsoe.EIC.DE,
    periodStart: "202612272100", periodEnd: "202612282100", securityToken: "gizli" });
});

test("SMARD: istenen aralığa değen haftalar okunur, değer iki haneye yuvarlanır, boşluk doldurulmaz", () => {
  const week = 7 * 86400000, first = Date.parse("2026-12-20T23:00:00Z");
  assert.deepEqual(smard.weeksFor([first - week, first, first + week], start, start + 86400000), [first, first + week]);
  const values = smard.convertPrice([[start - 900000, 9], [start, 1.234], [start + 900000, null], [start + 1800000, 0]], start, 4, 15);
  assert.deepEqual(values, [1.23, null, 0, null]);
  assert.equal(smard.convertPrice([], start, 4, 15), null);
});
