import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, writeFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ZONES, SOURCES } from "../src/config.js";
import { EIC, PARTNERS, TRADE_ONLY } from "./lib/entsoe.mjs";
import { FILTERS } from "./lib/smard.mjs";
import { UNITS } from "./lib/semo.mjs";

const europe = Object.values(ZONES).filter((c) => !["TR", "GB", "DK"].includes(c));
const row = (v) => Array(96).fill(v);
const germanPartners = Object.fromEntries(PARTNERS.DE.map((partner) => [partner, row(20)]));
const endOf = (date) => Date.parse(`${date}T21:00:00Z`);

// Kesinleşmiş gün: bütün ülkelerde gaz 100, güneş 0, talep 500; tahmin ve fiyat dolu.
function finalDay(date, collectedAt, change = () => {}) {
  const zone = () => ({
    generation: Object.fromEntries(SOURCES.map(({ id }) => [id, row(id === "gas" ? 100 : id === "solar" ? 0 : null)])),
    demand: row(500), resolutionMinutes: 15,
    trade: { net: row(7), partners: { AT: row(7) }, kind: "scheduled" },
    price: { eur: row(42), complete: true }, forecast: { wind: row(9) }, forecastType: "day-ahead",
  });
  const day = {
    meta: { sample: false, date, timezone: "Europe/Istanbul", start: new Date(endOf(date) - 86400000).toISOString(),
      stepMinutes: 15, collectedAt, partial: false, final: true, version: 3, generationPolicy: 3,
      attribution: [{ id: "former", zones: europe }] },
    sources: SOURCES.map(({ id }) => id),
    zones: Object.fromEntries([...europe, "TR"].sort().map((c) => [c, zone()])),
  };
  change(day);
  return day;
}

// Kopya depoda toplayıcıyı çalıştırır. Kaynak, istenen aralığın her adımı için gaz 150, güneş 30 (Fransa'da yok), Almanya'da rüzgâr 25,
// talep 510 ve Almanya'nın her komşusundan 20 MW ithalatını verir.
function run(days, now, args, { broken = "", epias = null, forecast = false, germany = null, denmark = null, ireland = null, semo = null, silent = "" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "harita-"));
  try {
    for (const f of ["package.json", "src", "scripts"])
      cpSync(new URL("../" + f, import.meta.url), join(root, f), { recursive: true });
    const dir = join(root, "public/data/days");
    mkdirSync(dir, { recursive: true });
    for (const day of days) writeFileSync(join(dir, `${day.meta.date}.json`), JSON.stringify(day));
    writeFileSync(join(root, "mock.mjs"), `
      const start = ${JSON.stringify(now)}; Date.now = () => Date.parse(start);
      globalThis.setTimeout = fn => queueMicrotask(fn);
      globalThis.fetch = async (address, options) => {
        const url = new URL(address), q = url.searchParams, endpoint = q.get("documentType") ?? url.pathname.split("/").at(-1);
        if (endpoint === "tickets") return new Response("TGT-deneme", { status: 201 });
        const epias = ${JSON.stringify(epias)};
        if (epias?.[endpoint]) return Response.json({ items: epias[endpoint] });
        const from = q.get("in_Domain") ?? q.get("outBiddingZone_Domain"), to = q.get("out_Domain");
        const germany = ${JSON.stringify(germany)};
        if (germany && url.host === "netztransparenz.tennet.eu") {
          const field = url.pathname.includes("solar") ? "SUM_HR" : "MW_E", date = options?.body?.get("tx_tennetcw_transparency[sDate]");
          console.log("istek tennet " + field + " " + (date ?? "sayfa"));
          if (germany.tennet == null) return new Response("", { status: 403 });
          const first = Date.parse(date + "T00:00:00+01:00"), iso = (ms) => new Date(ms).toISOString();
          const data = date ? Array.from({ length: 96 }, (_, i) => ({ START_ZEIT: iso(first + i * 900000), END_ZEIT: iso(first + (i + 1) * 900000), [field]: String(germany.tennet) })) : [];
          return new Response('<form id="dateForm" action="' + url.pathname + '?gonder=1"><input name="tx_tennetcw_transparency[sDate]" value="" /></form><script>var data = ' + JSON.stringify(data) + ';</script>');
        }
        const ireland = ${JSON.stringify(ireland)};
        if (url.host === "www.smartgriddashboard.com") {
          console.log("istek eirgrid " + q.get("dateFrom") + " " + q.get("dateTo"));
          if (!ireland) return new Response("", { status: 403 });
          const first = Date.parse(q.get("dateFrom") + "T00:00:00Z"), month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
          return Response.json({ Rows: Object.entries(ireland).flatMap(([FieldName, Value]) => Array.from({ length: 192 }, (_, i) => {
            const [y, m, d, time] = new Date(first + i * 900000).toISOString().slice(0, 19).split(/[-T]/);
            return { FieldName, Region: "ROI", Value, EffectiveTime: d + "-" + month[m - 1] + "-" + y + " " + time };
          })) });
        }
        if (url.host === "reports.sem-o.com") {
          console.log("istek semo " + q.get("StartTime") + " " + q.get("page"));
          const semo = ${JSON.stringify(semo)}, [from, to] = q.get("StartTime").slice(2).split("<").map((t) => Date.parse(t + "Z"));
          if (semo == null) return new Response("", { status: 403 });
          const { UNITS } = await import("./scripts/lib/semo.mjs"), units = Object.values(UNITS).flat(), items = [];
          for (let ms = from; ms < to; ms += 1800000) for (const ResourceName of units) items.push({ ResourceName, StartTime: new Date(ms).toISOString().slice(0, 19), MeteredMW: semo });
          return Response.json({ pagination: { totalItems: items.length }, items });
        }
        const denmark = ${JSON.stringify(denmark)};
        if (denmark && url.host === "api.energidataservice.dk") {
          console.log("istek " + endpoint);
          if (denmark[endpoint] == null) return new Response("", { status: 404 });
          const from = Date.parse(q.get("start") + "Z"), five = endpoint === "ElectricityProdex5MinRealtime", time = five ? "Minutes5UTC" : endpoint === "GenerationProdTypeExchange" ? "TimeUTC" : "HourUTC";
          return Response.json({ records: Array.from({ length: five ? 288 : 24 }, (_, i) => ["DK1", "DK2"].map((PriceArea) => ({ PriceArea, [time]: new Date(from + i * (five ? 300000 : 3600000)).toISOString().slice(0, 19), ...denmark[endpoint] }))).flat() });
        }
        const area_ = url.pathname.match(/chart_data\\/(4067|4068|1225|125)\\/(\\w+)\\/(index)?/);
        if (germany && area_) {
          const week = Date.parse("2026-02-15T23:00:00Z");
          return Response.json(area_[3] ? { timestamps: [week] } : { series: Array.from({ length: 672 }, (_, i) => [week + i * 900000, area_[1] === "4068" && area_[2] === germany.late ? null : area_[1] === "125" ? 7 : area_[1] === "1225" ? 5 : 10]) });
        }
        console.log("istek " + endpoint + " " + from + " " + q.get("periodStart") + " " + q.get("periodEnd") + (url.host === "www.smard.de" ? url.pathname : ""));
        if (endpoint === ${JSON.stringify(broken)}) return new Response("", { status: 503 });
        if (url.host === "www.smard.de") return new Response("", { status: 404 });
        const time = (v) => v.replace(/(....)(..)(..)(..)(..)/, "$1-$2-$3T$4:$5Z");
        const series = (domains, psr, value) => "<TimeSeries>" + domains + "<quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name><curveType>A03</curveType>"
          + (psr ? "<MktPSRType><psrType>" + psr + "</psrType></MktPSRType>" : "") + "<Period><timeInterval><start>" + time(q.get("periodStart")) + "</start><end>"
          + time(q.get("periodEnd")) + "</end></timeInterval><resolution>PT15M</resolution><Point><position>1</position><quantity>" + value + "</quantity></Point></Period></TimeSeries>";
        const area = (tag, code) => "<" + tag + ".mRID>" + code + "</" + tag + ".mRID>";
        const silent = ${JSON.stringify(silent ? EIC[silent] : "")};
        const rows = silent && [q.get("in_Domain"), q.get("outBiddingZone_Domain")].includes(silent) && endpoint !== "A09" ? [] : endpoint === "A75" ? [series(area("inBiddingZone_Domain", from), "B04", 150),
            ...(from === ${JSON.stringify(EIC.FR)} || (${JSON.stringify(germany)} && from === ${JSON.stringify(EIC.DE)}) ? [] : [series(area("inBiddingZone_Domain", from), from === ${JSON.stringify(EIC.IE)} ? "B19" : "B16", 30)]),
            ...(!${JSON.stringify(germany)} && from === ${JSON.stringify(EIC.DE)} ? [series(area("inBiddingZone_Domain", from), "B19", 25)] : [])]
          : endpoint === "A69" && ${forecast} ? [["B19", 12], ["B16", 8]].map(([psr, value]) => series(area("inBiddingZone_Domain", from), psr, value))
          : endpoint === "A65" ? [series(area("outBiddingZone_Domain", from), "", 510)]
          : [series(area("in_Domain", from) + area("out_Domain", to), "", from === ${JSON.stringify(EIC.DE)} ? 20 : 0)];
        return new Response("<GL_MarketDocument><type>" + endpoint + "</type>" + rows.join("") + "</GL_MarketDocument>");
      };`);
    const r = spawnSync(process.execPath, ["--import", "./mock.mjs", "scripts/collect.mjs", ...args],
      { cwd: root, encoding: "utf8", timeout: 20000, env: { ...process.env, ENTSOE_TOKEN: "gizli-anahtar", EPIAS_USERNAME: epias ? "deneme" : "", EPIAS_PASSWORD: epias ? "deneme" : "", GITHUB_ACTIONS: "" } });
    const read = (date) => JSON.parse(readFileSync(join(dir, `${date}.json`), "utf8"));
    let index = null;
    try { index = JSON.parse(readFileSync(join(root, "public/data/index.json"), "utf8")); } catch {}
    return { ...r, index, days: Object.fromEntries(days.map(({ meta }) => [meta.date, read(meta.date)])),
      requests: r.stdout.split("\n").filter((line) => line.startsWith("istek ")) };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("Kesinleşmiş gün 3. ve 14. günde birer kez sıraya girer", () => {
  const now = "2026-02-19T23:30:00Z"; // 16 Şubat'ın bitiminden 3 gün, 5 Şubat'ınkinden 14 gün 2,5 saat sonra
  const days = [
    finalDay("2026-02-18", "2026-02-19T01:00:00Z"), // daha 3 gün olmadı
    finalDay("2026-02-16", "2026-02-17T01:00:00Z"), // sırada
    finalDay("2026-02-15", "2026-02-18T22:00:00Z"), // 3. günde toplanmış
    finalDay("2026-02-05", "2026-02-08T22:00:00Z"), // 14. gün sırada
    finalDay("2026-02-04", "2026-02-18T22:00:00Z"), // 14. günde toplanmış
    finalDay("2026-01-20", "2026-01-21T01:00:00Z"), // süresi geçmiş
  ];
  // Son 1 günün bekleyeni yok; sayı yalnız yeniden toplanacak günlerdir.
  const r = run(days, now, ["--pending=1"]);
  assert.match(r.stderr, /2026-02-16, 2026-02-05\n/);
  assert.equal(r.stdout.trim(), "2");
});

test("Olağan kesinleştirme, bekleyen gün yoksa sırası gelen günleri tek aralıkla yeniden toplar", () => {
  const days = [
    finalDay("2026-02-18", "2026-02-19T01:00:00Z"), finalDay("2026-02-16", "2026-02-17T01:00:00Z"),
    finalDay("2026-02-05", "2026-02-08T22:00:00Z"),
  ];
  const r = run(days, "2026-02-19T23:30:00Z", ["--finalize=1", "--max=1", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const type of ["A75", "A65"]) assert.equal(r.requests.filter((x) => x.includes(` ${type} `)).length, europe.length - TRADE_ONLY.length);
  const trades = r.requests.filter((x) => x.includes(" A09 "));
  assert.equal(trades.length, 162); // 81 sınır, iki yön; iki ülkede geçen sınır bir kez istenir
  assert.ok(r.requests.filter((x) => / A(75|65|09) /.test(x)).every((x) => x.endsWith("202602042100 202602162100")));
  assert.doesNotMatch(r.stdout + r.stderr, /gizli-anahtar/);
  assert.equal(r.days["2026-02-16"].zones.DE.generation.solar[50], 30);
  assert.equal(r.days["2026-02-05"].zones.DE.generation.solar[50], 30);
  assert.deepEqual(r.days["2026-02-18"], days[0]);
});

test("Yeniden toplama yanlış sıfırı değiştirir; kaynakta olmayan değer, tahmin ve fiyat korunur", () => {
  const days = ["2026-02-10", "2026-02-11", "2026-02-12"].map((date) => finalDay(date, `${date}T23:30:00Z`));
  const r = run(days, "2026-02-20T12:00:00Z", ["--renew", "2026-02-10:2026-02-11", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const date of ["2026-02-10", "2026-02-11"]) {
    const { meta, zones } = r.days[date];
    assert.equal(meta.final, true);
    assert.ok(meta.collectedAt > `${date}T23:30:00Z`);
    assert.equal(r.index.collected[date], meta.collectedAt);
    assert.deepEqual(zones.DE.generation.solar, row(30));
    assert.deepEqual(zones.DE.generation.gas, row(150));
    assert.deepEqual(zones.DE.demand, row(510));
    assert.deepEqual(zones.DE.trade, { net: row(20 * PARTNERS.DE.length), partners: germanPartners, kind: "scheduled" });
    assert.deepEqual(zones.FR.generation.solar, row(0)); // kaynak bu türü vermedi
    assert.deepEqual(zones.DE.price.eur, row(42));
    assert.deepEqual(zones.DE.forecast, { wind: row(9) });
    assert.deepEqual(zones.TR, finalDay(date, "").zones.TR);
  }
  assert.deepEqual(r.days["2026-02-12"], days[2]);
  assert.equal(r.index.collected["2026-02-12"], "2026-02-12T23:30:00Z");
});

test("Önceki kaynaktan gelen Hollanda ve İsviçre, eksik kapsamlı ENTSO-E değeriyle değiştirilmez", () => {
  const old = finalDay("2026-02-10", "2026-02-10T23:30:00Z");
  const own = finalDay("2026-02-11", "2026-02-11T23:30:00Z", (day) => { day.meta.attribution[0].id = "entsoe"; });
  const r = run([old, own], "2026-02-20T12:00:00Z", ["--renew", "2026-02-10:2026-02-11", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const zone of ["NL", "CH"]) assert.deepEqual(r.days["2026-02-10"].zones[zone], old.zones[zone]);
  assert.deepEqual(r.days["2026-02-11"].zones.CH.demand, row(510));
  assert.deepEqual(r.days["2026-02-10"].zones.DE.demand, row(510));
  const zones = r.days["2026-02-10"].meta.attribution.find((entry) => entry.id === "entsoe").zones;
  assert.deepEqual([zones.includes("DE"), zones.includes("NL"), zones.includes("CH")], [true, false, false]);
});

test("Önceki kaynaktan gelen günde tahmin de yenilenir; hiçbir değeri kalmayan ülke o kaynağın atfından çıkar", () => {
  const former = finalDay("2026-02-05", "2026-02-06T01:00:00Z"), current = finalDay("2026-02-06", "2026-02-07T01:00:00Z", ({ meta }) => {
    meta.attribution[0].id = "entsoe";
  });
  former.zones.PL.generation.coal = row(40); // ENTSO-E'nin vermediği tür: eski değer durur, atıf da kalır
  const r = run([former, current], "2026-02-19T23:30:00Z", ["--renew", "2026-02-05:2026-02-06", "--source=entsoe"], { forecast: true });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const { zones, meta } = r.days["2026-02-05"];
  assert.deepEqual([zones.DE.forecast.wind, zones.DE.forecast.solar], [row(12), row(8)]);
  assert.deepEqual(zones.NL.forecast, { wind: row(9) });
  const kept = meta.attribution.find(({ id }) => id === "former").zones;
  assert.deepEqual(["DE", "PL", "NL", "CH"].map((zone) => kept.includes(zone)), [false, true, true, true]);
  assert.deepEqual(r.days["2026-02-06"].zones.DE.forecast, { wind: row(9) }); // güncel kaynağın tahmini değişmez, yeniden istenmez
});

test("Aynı kaynaktan daha önce yazılmış eksik kapsamlı değer gün yeniden toplanınca silinir, önceki kaynağınki kalır", () => {
  const fill = (day) => { for (const id of ["BA", "NL"]) { day.zones[id].generation.wind = row(3); day.zones[id].demand = row(250); } };
  const old = finalDay("2026-02-17", "2026-02-17T23:30:00Z", fill);
  const own = finalDay("2026-02-18", "2026-02-18T23:30:00Z", (day) => { fill(day); day.meta.attribution[0].id = "entsoe"; });
  const r = run([old, own], "2026-02-19T12:00:00Z", ["2026-02-17", "2026-02-18", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const id of ["BA", "NL"]) {
    const [kept, cleared] = [r.days["2026-02-17"].zones[id], r.days["2026-02-18"].zones[id]];
    assert.deepEqual([kept.generation.wind, kept.demand], [row(3), row(250)], id);
    assert.deepEqual([cleared.generation.wind, cleared.generation.solar, cleared.demand], [row(null), row(null), row(null)], id);
    assert.deepEqual(cleared.generation.gas, row(150), id);
  }
  assert.deepEqual(r.days["2026-02-18"].zones.BA.forecast, { wind: row(9) });
  assert.equal(r.days["2026-02-18"].zones.NL.forecast, undefined);
});

test("Yenileme turu Bosna-Hersek'in eksik kapsamlı değerlerini geri getirmez, kalanını siler", () => {
  // Ülke, önceki kaynaktan toplanmış güne sonradan ENTSO-E ile eklendi (15 ve 26 Aralık 2026 dosyaları gibi).
  const mixed = (date, collectedAt, wind, demand) => finalDay(date, collectedAt, (day) => {
    day.meta.attribution[0].zones = europe.filter((zone) => zone !== "BA");
    day.meta.attribution.push({ id: "entsoe", zones: ["BA"] });
    Object.assign(day.zones.BA.generation, { wind: row(wind), solar: row(wind), other: row(wind) });
    day.zones.BA.demand = row(demand);
  });
  const days = [mixed("2026-02-16", "2026-02-17T01:00:00Z", 3, 250), mixed("2026-02-05", "2026-02-08T22:00:00Z", null, null)]; // 3. ve 14. gün
  const r = run(days, "2026-02-19T23:30:00Z", ["--finalize=1", "--max=1", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const date of ["2026-02-16", "2026-02-05"]) {
    const { BA, DE } = r.days[date].zones;
    assert.deepEqual([BA.generation.wind, BA.generation.solar, BA.generation.other, BA.demand], Array(4).fill(row(null)), date);
    assert.deepEqual([BA.generation.gas, DE.generation.solar, DE.demand], [row(150), row(30), row(510)], date);
  }
});

test("Tamamlama turu Bosna-Hersek'in boş bırakılan değerlerini doldurmaz", () => {
  const day = finalDay("2026-02-18", "2026-02-19T01:00:00Z", ({ zones, meta }) => {
    meta.attribution[0].id = "entsoe";
    Object.assign(zones.BA.generation, { wind: row(null), solar: row(null), other: row(null) });
    zones.BA.demand = row(null);
  });
  const r = run([day], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.requests.some((x) => x.includes(EIC.BA)), "ülke sorulmadı");
  assert.deepEqual(r.days["2026-02-18"].zones.BA, day.zones.BA);
});

test("Önceki günlerde üretimi olan bir tür bütün gün boşsa ülke geç gelen veriyle tamamlanır", () => {
  const before = finalDay("2026-02-16", "2026-02-19T22:00:00Z", (day) => { day.zones.DE.generation.solar = row(10); });
  const between = finalDay("2026-02-17", "2026-02-18T01:00:00Z", (day) => { day.zones.DE.generation.solar = row(null); });
  const last = finalDay("2026-02-18", "2026-02-19T01:00:00Z", (day) => { day.zones.DE.generation.solar = row(null); });
  const r = run([before, between, last], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(r.days["2026-02-18"].zones.DE.generation.solar, row(30));
  assert.deepEqual(r.days["2026-02-18"].zones.DE.generation.gas, row(100)); // dolu değer değişmez
  assert.deepEqual(r.days["2026-02-18"].zones.FR, last.zones.FR);
  assert.ok(r.requests.length > 0 && r.requests.every((x) => x.includes(EIC.DE)), r.requests.join());
});

test("Haritaya sonradan eklenen ülke yeniden toplanan güne gelir; yalnız ticareti olan ülkenin üretimi istenmez", () => {
  const day = finalDay("2026-02-10", "2026-02-10T23:30:00Z", ({ zones }) => { for (const id of ["ME", "UA", "MT"]) delete zones[id]; });
  const r = run([day], "2026-02-20T12:00:00Z", ["--renew", "2026-02-10", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const { ME, UA, MT } = r.days["2026-02-10"].zones;
  assert.deepEqual(ME.generation.gas, row(150));
  assert.deepEqual(ME.demand, row(510));
  assert.deepEqual(Object.keys(ME.trade.partners).sort(), ["AL", "BA", "IT", "RS", "XK"]);
  for (const zone of [UA, MT]) {
    assert.ok(Object.values(zone.generation).every((values) => values.every((v) => v === null)));
    assert.deepEqual(zone.demand, row(null));
    assert.deepEqual(zone.trade.net, row(0));
  }
  assert.deepEqual(r.requests.filter((x) => /A75|A65|A69/.test(x) && TRADE_ONLY.some((zone) => x.includes(EIC[zone]))), []);
});

test("Yalnız ticareti olan ülke boşluk sayılmaz, tamamlama turu başlatmaz", () => {
  const day = finalDay("2026-02-18", "2026-02-19T01:00:00Z", ({ zones }) => {
    for (const id of TRADE_ONLY) Object.assign(zones[id], { generation: Object.fromEntries(SOURCES.map((s) => [s.id, row(null)])), demand: row(null) });
  });
  const r = run([day], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(r.requests, []);
});

test("Lüksemburg'un fiyatı Almanya ile ortak bölgeden gelir, bölge bir kez istenir", () => {
  const r = run([finalDay("2026-02-17", "2026-02-19T22:00:00Z")], "2026-02-19T12:00:00Z", ["2026-02-18", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(r.requests.filter((x) => x.includes("index_quarterhour")).length, Object.keys(FILTERS).length);
  assert.match(r.stdout, /fiyat DE-LU/);
});

test("Kaynak kesintisinde ve ticaret alınamadığında gün değişmez, elle istenen iş başarısız olur", () => {
  for (const broken of ["A75", "A09"]) {
    const days = [finalDay("2026-02-10", "2026-02-10T23:30:00Z")];
    const r = run(days, "2026-02-20T12:00:00Z", ["--renew", "2026-02-10", "--source=entsoe"], { broken });
    assert.equal(r.status, 1);
    assert.deepEqual(r.days["2026-02-10"], days[0]);
  }
});

test("Kaynağın artık vermediği komşunun ticareti silinmez", () => {
  const days = [finalDay("2026-02-10", "2026-02-10T23:30:00Z", (d) => { d.zones.DE.trade.partners.UA = row(3); })];
  const r = run(days, "2026-02-20T12:00:00Z", ["--renew", "2026-02-10", "--source=entsoe"]);
  assert.deepEqual(r.days["2026-02-10"].zones.DE.trade.partners, { ...germanPartners, UA: row(3) });
});

test("Türkiye'nin rüzgâr tahmininde kaynağın artık vermediği adım silinmez", () => {
  const days = [finalDay("2026-02-10", "2026-02-10T23:30:00Z", (d) => {
    Object.assign(d.zones.TR, { forecast: { wind: row(9), windActual: row(8) }, forecastType: "ritm" });
  })];
  const hours = Array.from({ length: 24 }, (_, h) => `2026-02-10T${String(h).padStart(2, "0")}:00:00+03:00`);
  const r = run(days, "2026-02-20T12:00:00Z", ["--renew", "2026-02-10", "--source=epias"], { epias: {
    "realtime-generation": hours.map((date, h) => ({ date, hour: `${h}:00`, naturalGas: 200 })),
    "realtime-consumption": hours.map((date, h) => ({ date, time: `${h}:00`, consumption: 700 })),
    "res-generation-and-forecast": hours.slice(0, 23).map((date) => ({ date, forecast: 20, generation: 21 })),
  } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const { generation, demand, forecast } = r.days["2026-02-10"].zones.TR;
  assert.deepEqual([generation.gas[95], demand[95]], [200, 700]);
  assert.deepEqual(forecast, { wind: [...Array(92).fill(20), 9, 9, 9, 9], windActual: [...Array(92).fill(21), 8, 8, 8, 8] });
});

test("Dizinde yalnız kesinleşmiş günün toplanma zamanı bulunur", () => {
  const days = [finalDay("2026-02-10", "2026-02-10T23:30:00Z"),
    finalDay("2026-02-11", "2026-02-11T10:00:00Z", (d) => { d.meta.final = false; d.meta.partial = true; })];
  const { index } = run(days, "2026-02-11T12:00:00Z", ["--index"]);
  assert.deepEqual(index.days, ["2026-02-10", "2026-02-11"]);
  assert.deepEqual(index.collected, { "2026-02-10": "2026-02-10T23:30:00Z" });
});

// ENTSO-E'de Almanya'nın rüzgârı ve güneşi yokken: üç işletmeci SMARD'dan (kara 3 x 40, deniz 20 MW; güneş 3 x 40), TenneT kendi sitesinden 1000 MW.
const emptyGermany = (date, collectedAt) => finalDay(date, collectedAt, ({ zones, meta }) => {
  meta.attribution[0].id = "entsoe";
  Object.assign(zones.DE.generation, { wind: row(null), solar: row(null) });
});

test("ENTSO-E'nin vermediği Alman rüzgârı ve güneşi dört işletmecinin toplamıyla tamamlanır, kaynağı yazılır", () => {
  const before = finalDay("2026-02-17", "2026-02-19T22:00:00Z", ({ zones, meta }) => { meta.attribution[0].id = "entsoe"; Object.assign(zones.DE.generation, { wind: row(5), solar: row(5) }); });
  const r = run([before, emptyGermany("2026-02-18", "2026-02-19T01:00:00Z")], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"], { germany: { tennet: 1000 } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const { zones, meta } = r.days["2026-02-18"];
  assert.deepEqual(zones.DE.generation.wind, row(1140));
  assert.deepEqual(zones.DE.generation.solar, row(1120));
  assert.deepEqual(meta.attribution.find(({ id }) => id === "tennet").zones, ["DE"]);
  assert.deepEqual(meta.attribution.find(({ id }) => id === "smard").zones, ["DE"]);
  assert.deepEqual(r.requests.filter((x) => x.includes("tennet MW_E")), ["istek tennet MW_E sayfa", "istek tennet MW_E 2026-02-17", "istek tennet MW_E 2026-02-18"]);
});

test("Amprion güneşi yayımlamadıysa ölçüm boş kalır, tahmin ayrı alana yazılır; ölçüm gelince tahmin silinir", () => {
  const before = () => finalDay("2026-02-17", "2026-02-19T22:00:00Z", ({ zones, meta }) => { meta.attribution[0].id = "entsoe"; Object.assign(zones.DE.generation, { wind: row(5), solar: row(5) }); });
  const args = ["--finalize=2", "--max=1", "--source=entsoe"];
  const first = run([before(), emptyGermany("2026-02-18", "2026-02-19T01:00:00Z")], "2026-02-19T12:30:00Z", args, { germany: { tennet: 1000, late: "Amprion" } });
  const day = first.days["2026-02-18"];
  assert.deepEqual(day.zones.DE.generation.wind, row(1140), first.stderr + first.stdout);
  assert.deepEqual(day.zones.DE.generation.solar, row(null));
  assert.deepEqual(day.zones.DE.estimate, { solar: row(1108), forecastOf: ["Amprion"] });
  assert.deepEqual(day.meta.attribution.find(({ id }) => id === "smard").zones, ["DE"]);
  // Tahmin değişmediyse gün yeniden yazılmaz
  const again = run([before(), day], "2026-02-19T13:30:00Z", args, { germany: { tennet: 1001, late: "Amprion" } });
  assert.equal(again.days["2026-02-18"].meta.collectedAt, day.meta.collectedAt);
  const last = run([before(), day], "2026-02-19T23:30:00Z", args, { germany: { tennet: 1000 } });
  assert.deepEqual(last.days["2026-02-18"].zones.DE.generation.solar, row(1120));
  assert.equal("estimate" in last.days["2026-02-18"].zones.DE, false);
});

test("Kesinleşmemiş güne güneş tahmini yazılmaz", () => {
  const before = finalDay("2026-02-17", "2026-02-19T22:00:00Z", ({ zones, meta }) => { meta.attribution[0].id = "entsoe"; Object.assign(zones.DE.generation, { wind: row(5), solar: row(5) }); });
  const r = run([before, emptyGermany("2026-02-18", "2026-02-18T20:00:00Z")].map((day, i) => { if (i) day.meta.final = false; return day; }), "2026-02-18T21:30:00Z",
    ["2026-02-18", "--source=entsoe"], { germany: { tennet: 1000, late: "Amprion" } });
  const { zones, meta } = r.days["2026-02-18"];
  assert.equal(meta.final, false, r.stderr + r.stdout);
  assert.notEqual(meta.collectedAt, "2026-02-18T20:00:00Z", "gün yeniden yazılmalı");
  assert.equal("estimate" in zones.DE, false);
});

test("TenneT'in sitesi yanıt vermezse Almanya boş kalır, kısmi toplam yazılmaz, gün değişmez", () => {
  const before = finalDay("2026-02-17", "2026-02-19T22:00:00Z", ({ zones }) => { Object.assign(zones.DE.generation, { wind: row(5), solar: row(5) }); });
  const day = emptyGermany("2026-02-18", "2026-02-19T01:00:00Z");
  const r = run([before, day], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"], { germany: { tennet: null } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(r.days["2026-02-18"], day);
  assert.match(r.stdout, /DE rüzgâr: TenneT alınamadı \(HTTP 403\)/);
});

test("ENTSO-E Almanya'yı tam verdiyse ulusal kaynaklar sorulmaz", () => {
  const r = run([finalDay("2026-02-10", "2026-02-10T23:30:00Z")], "2026-02-20T12:00:00Z", ["--renew", "2026-02-10", "--source=entsoe"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(r.requests.filter((x) => /tennet|50Hertz|Amprion|TransnetBW/.test(x)), []);
});

test("Sonradan doldurulan günün saati dosyada ve dizinde birlikte ilerler; yeniden toplama sırası bozulmaz", () => {
  const before = finalDay("2026-02-17", "2026-02-19T22:00:00Z", ({ zones }) => { zones.DE.generation.solar = row(10); });
  const day = finalDay("2026-02-18", "2026-02-19T01:00:00Z", ({ zones }) => { zones.DE.generation.solar = row(null); });
  const r = run([before, day], "2026-02-19T23:30:00Z", ["--finalize=2", "--max=1", "--source=entsoe"]);
  const { meta } = r.days["2026-02-18"];
  assert.ok(meta.toppedUpAt >= "2026-02-19T23:30:00Z", "gün doldurulmadı");
  assert.equal(meta.collectedAt, meta.toppedUpAt); // günü saklayan okuyucu yalnız bu alana bakar
  assert.equal(r.index.collected["2026-02-18"], meta.toppedUpAt);
  assert.equal(meta.fullyCollectedAt, "2026-02-19T01:00:00Z");
  // 3. günden sonra doldurulmuş ama yeniden toplanmamış gün hâlâ sıradadır
  const late = finalDay("2026-02-16", "2026-02-19T23:00:00Z", ({ meta }) => Object.assign(meta, { toppedUpAt: meta.collectedAt, fullyCollectedAt: "2026-02-17T01:00:00Z" }));
  assert.match(run([late], "2026-02-19T23:30:00Z", ["--pending=1"]).stderr, /2026-02-16/);
});

const danishDay = (date, collectedAt) => finalDay(date, collectedAt, (day) => {
  day.zones.DK = structuredClone(day.zones.TR);
  Object.assign(day.zones.DK.generation, { gas: row(null), wind: row(40), other: row(100) });
  day.meta.attribution.push({ id: "energinet", zones: ["DK"] });
});
const danish = { ElectricityProdex5MinRealtime: { OffshoreWindPower: 5, OnshoreWindPower: 15, SolarPower: 0, ProductionGe100MW: 20, ProductionLt100MW: 30 },
  GenerationProdTypeExchange: { Version: "Initial", FossilHardCoal: 10, FossilGas: 15, Biomass: 20, Biogas: 1, Waste: 2, FossilOil: 0, HydroPower: 0 },
  ProductionConsumptionSettlement: { HydroPowerMWh: 1 } };
const mix = ({ days: { ["2026-02-10"]: day } }) => Object.fromEntries(["coal", "gas", "other", "hydro", "wind"].map((id) => [id, [...new Set(day.zones.DK.generation[id])]]));

test("Danimarka'nın kömürü ve gazı Energinet'in saatlik yakıt verisinden tamamlanır, hidroelektriği kesinleşince eklenir", () => {
  const days = [danishDay("2026-02-10", "2026-02-11T01:00:00Z")];
  const early = run(days, "2026-02-12T12:00:00Z", ["--topup", "--source=energinet", "2026-02-10"], { denmark: danish });
  assert.deepEqual(mix(early), { coal: [20], gas: [30], other: [50], hydro: [null], wind: [40] });
  assert.equal(early.requests.some((line) => line.includes("Settlement")), false);
  assert.ok(early.days["2026-02-10"].meta.collectedAt > "2026-02-12");
  const late = run([early.days["2026-02-10"]], "2026-02-25T12:00:00Z", ["--topup", "--source=energinet", "2026-02-10"], { denmark: danish });
  assert.deepEqual(mix(late), { coal: [20], gas: [30], other: [50], hydro: [2], wind: [40] });
});

test("Yeniden toplanan günde yakıt saatleri yenilenir; yakıt verisi alınamazsa eldeki ayrım korunur", () => {
  const days = [danishDay("2026-02-10", "2026-02-11T01:00:00Z")], args = ["--renew", "--source=energinet", "2026-02-10"];
  const first = run(days, "2026-02-14T12:00:00Z", args, { denmark: danish });
  assert.deepEqual(mix(first), { coal: [20], gas: [30], other: [50], hydro: [null], wind: [40] });
  const changed = { ...danish, GenerationProdTypeExchange: { ...danish.GenerationProdTypeExchange, Version: "Preliminary", FossilHardCoal: 12, HydroPower: 3 } };
  assert.deepEqual(mix(run([first.days["2026-02-10"]], "2026-02-25T12:00:00Z", args, { denmark: changed })), { coal: [24], gas: [30], other: [46], hydro: [6], wind: [40] });
  const { GenerationProdTypeExchange, ...broken } = danish;
  const kept = run([first.days["2026-02-10"]], "2026-02-25T12:00:00Z", args, { denmark: broken });
  assert.deepEqual(mix(kept), mix(first));
  assert.match(kept.stdout, /not: DK yakıt: alınamadı/);
});

const irishDay = () => finalDay("2026-02-10", "2026-02-11T01:00:00Z", (day) => {
  Object.assign(day.zones.IE.generation, { solar: row(null), wind: row(30).fill(null, 92) });
  day.zones.IE.demand = row(510).fill(null, 92);
  day.meta.attribution = [{ id: "entsoe", zones: europe }];
});
const irish = ({ days: { ["2026-02-10"]: day } }) => [day.zones.IE.generation.solar, day.zones.IE.generation.wind, day.zones.IE.demand].map((r) => [...new Set(r)]);

test("İrlanda'nın güneşi EirGrid'den gelir; ENTSO-E'nin verdiği rüzgâr ve tüketim değişmez, kaynak ifadesi yazılır", () => {
  const r = run([irishDay()], "2026-02-14T12:00:00Z", ["--renew", "2026-02-10"], { ireland: { SOLAR_ACTUAL: 44, WIND_ACTUAL: 31, SYSTEM_DEMAND: 512 } });
  assert.deepEqual(irish(r), [[44], [30], [510]]);
  const credit = r.days["2026-02-10"].meta.attribution.find(({ id }) => id === "eirgrid");
  assert.deepEqual([credit.zones, credit.statement], [["IE"], "Supported by EirGrid Group Data"]);
  assert.deepEqual(r.requests.filter((line) => line.includes("eirgrid")), ["istek eirgrid 2026-02-09 2026-02-10"]);
});

test("ENTSO-E'nin boş bıraktığı İrlanda rüzgârı ve tüketimi EirGrid'den dolar; EirGrid yanıt vermezse gün yine toplanır", () => {
  const ireland = { SOLAR_ACTUAL: 44, WIND_ACTUAL: 31, SYSTEM_DEMAND: 512 };
  const r = run([irishDay()], "2026-02-14T12:00:00Z", ["--topup", "2026-02-10"], { ireland, silent: "IE" });
  assert.deepEqual(irish(r), [[44], [30, 31], [510, 512]]);
  const blocked = run([irishDay()], "2026-02-14T12:00:00Z", ["--renew", "2026-02-10"]);
  assert.deepEqual(irish(blocked), [[null], [30], [510]]);
  assert.match(blocked.stdout, /not: IE: EirGrid alınamadı \(HTTP 403\)/);
});

const irishFuels = () => finalDay("2026-02-10", "2026-02-11T01:00:00Z", (day) => {
  for (const id of ["gas", "coal", "other", "hydro"]) day.zones.IE.generation[id] = row(700).fill(null, 40, 44);
  day.meta.attribution = [{ id: "entsoe", zones: europe }];
});
const fuels = (day) => ["gas", "coal", "other", "hydro"].map((id) => [...new Set(day.zones.IE.generation[id])]);

const ireland = { SOLAR_ACTUAL: 44, WIND_ACTUAL: 31, SYSTEM_DEMAND: 512 };
const fromSemo = ["gas", "coal", "other", "hydro"].map((id) => [UNITS[id].length * 20]); // her santral 10 MWh, yani 20 MW
const semoRequests = (r) => r.requests.filter((line) => line.includes("semo"));

test("Bitiminden 36 saat sonra İrlanda'nın gaz, kömür, diğer ve hidroelektriği bütün gün SEMO'dan gelir; öteki değerler değişmez", () => {
  const r = run([irishFuels()], "2026-02-14T12:00:00Z", ["--topup", "2026-02-10"], { ireland, semo: 10, silent: "IE" });
  const day = r.days["2026-02-10"];
  assert.deepEqual(fuels(day), fromSemo, r.stderr + r.stdout);
  assert.deepEqual(day.meta.fuelSource, { IE: "semo" });
  assert.deepEqual([new Set(day.zones.IE.demand), new Set(day.zones.FR.generation.gas)], [new Set([500]), new Set([100])]);
  const credit = day.meta.attribution.find(({ id }) => id === "semo");
  assert.deepEqual([credit.zones, credit.statement], [["IE"], "Supported by EirGrid Group Data"]);
  assert.deepEqual(semoRequests(r), ["istek semo >=2026-02-09T21:00:00<2026-02-10T21:00:00 1"]);
  assert.notEqual(day.meta.collectedAt, "2026-02-11T01:00:00Z", "günü saklayan okuyucu değişikliği görmeli");
});

test("36 saat dolmadan SEMO sorulmaz; SEMO yanıt vermezse ENTSO-E'nin değeri kalır", () => {
  const early = run([irishFuels()], "2026-02-12T08:59:00Z", ["--topup", "2026-02-10"], { ireland, semo: 10, silent: "IE" });
  assert.deepEqual([semoRequests(early), fuels(early.days["2026-02-10"])[0], early.days["2026-02-10"].meta.fuelSource], [[], [700, null], undefined]);
  const blocked = run([irishFuels()], "2026-02-14T12:00:00Z", ["--topup", "2026-02-10"], { ireland, silent: "IE" });
  assert.match(blocked.stdout, /not: IE: SEMO alınamadı \(HTTP 403\)/);
  assert.deepEqual([fuels(blocked.days["2026-02-10"])[0], blocked.days["2026-02-10"].meta.fuelSource], [[700, null], undefined]);
});

const irishFull = (change = () => {}) => finalDay("2026-02-10", "2026-02-11T01:00:00Z", (day) => {
  for (const id of ["gas", "coal", "other", "hydro"]) day.zones.IE.generation[id] = row(700);
  day.meta.attribution = [{ id: "entsoe", zones: europe }];
  change(day);
});

test("ENTSO-E'de boşluğu olmayan gün de SEMO'ya geçmek için sıraya girer, geçince çıkar", () => {
  const waiting = (day, now) => /: .*2026-02-10/.test(run([day], now, ["--pending=7", "--source=entsoe"], { ireland }).stderr);
  assert.equal(waiting(irishFull(), "2026-02-12T00:00:00Z"), false, "27. saat: SEMO henüz yok");
  assert.equal(waiting(irishFull(), "2026-02-13T00:00:00Z"), true, "51. saat");
  assert.equal(waiting(irishFull((day) => { day.meta.fuelSource = { IE: "semo" }; }), "2026-02-13T00:00:00Z"), false);
});

test("Yeniden toplanan gün SEMO'dan yenilenir; SEMO o sırada yanıt vermezse eski SEMO değerleri ENTSO-E'ye dönmez", () => {
  const before = () => irishFull((day) => {
    day.meta.fuelSource = { IE: "semo" };
    day.meta.attribution.push({ id: "semo", zones: ["IE"] });
  });
  const fresh = run([before()], "2026-02-14T12:00:00Z", ["--renew", "2026-02-10"], { ireland, semo: 10 }).days["2026-02-10"];
  assert.deepEqual([fuels(fresh), fresh.meta.fuelSource], [fromSemo, { IE: "semo" }]);
  const kept = run([before()], "2026-02-14T12:00:00Z", ["--renew", "2026-02-10"], { ireland }).days["2026-02-10"];
  assert.deepEqual([fuels(kept), kept.meta.fuelSource], [[[700], [700], [700], [700]], { IE: "semo" }]);
  assert.deepEqual([new Set(kept.zones.IE.generation.wind), new Set(kept.zones.IE.demand)], [new Set([30]), new Set([510])], "öteki değerler yenilenir");
});
