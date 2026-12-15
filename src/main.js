import "./style.css";
import { SOURCES, TEXT, BASEMAP } from "./config.js";
import { createStore } from "./state.js";
import { createMap } from "./map.js";
import { createChart, niceStep } from "./chart.js";
import { nightPolygon } from "./sun.js";
import { createTimeline } from "./timeline.js";
import { dayExtremes, directions } from "./events.js";
import { fetchLocked, decrypt, savedPassword, savePassword, forgetPassword } from "./locked.js";

const $ = (id) => document.getElementById(id);
const base = import.meta.env.BASE_URL;

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function swatch(color) {
  const element = make("span", "swatch");
  element.style.setProperty("background-color", color);
  return element;
}

function initialLang() {
  try {
    const saved = localStorage.getItem("lang");
    if (saved === "tr" || saved === "en") return saved;
  } catch {
    // depolama kapalıysa tarayıcı diline bakılır
  }
  return (navigator.language || "").toLowerCase().startsWith("tr") ? "tr" : "en";
}

async function loadJson(path) {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

// Açılacak gün: adres çubuğunda ?day=YYYY-AA-GG varsa o gün (?day=sample örnek veri),
// yoksa dizindeki en yeni gün. Hiç gerçek gün dosyası yoksa örnek veri açılır.
// Dizin her seferinde taze istenir; gün dosyası dizinin güncellenme anıyla adreslenir, böylece
// tarayıcı ya da sunucu ara belleğindeki eski kopya kullanılmaz.
const loadIndex = () => loadJson(`data/index.json?t=${Date.now()}`).catch(() => null);
async function loadDay() {
  const wanted = new URLSearchParams(location.search).get("day");
  const index = wanted === "sample" ? null : await loadIndex();
  const date = index && (index.days.includes(wanted) ? wanted : index.latest);
  const day = await loadJson(date ? `data/days/${date}.json?v=${encodeURIComponent(index.updatedAt || "")}` : "data/sample-day.json");
  // following: adreste gün belirtilmemiş, en yeni gün izleniyor (yeni veri gelince sayfa kendini yeniler).
  return { day, index, date: date || null, following: Boolean(date) && !index.days.includes(wanted) };
}

// Kendiliğinden yenileme öncesinde saklanan görünüm (seçili ülke, saat, harita/tablo) bir kez geri alınır.
function takeSavedView(date) {
  try {
    const saved = JSON.parse(sessionStorage.getItem("restore") || "null");
    sessionStorage.removeItem("restore");
    return saved && saved.date === date ? saved : null;
  } catch {
    return null;
  }
}

async function init() {
  const [geo, loaded] = await Promise.all([loadJson("geo/countries.json"), loadDay()]);
  const { day, index } = loaded;
  const zoneIds = geo.zones.features.map((f) => f.properties.id);
  // Kısıtlı lisanslı fiyatlar: günün şifreli dosyası varsa ve bu sekmede parola girilmişse çözülür.
  // durum: none (bu gün için dosya yok) | locked (parola girilmedi) | open (çözüldü) | wrong (parola tutmadı)
  const lockedBox = loaded.date && !day.meta.sample ? await fetchLocked(base, loaded.date) : null;
  let lockedStatus = lockedBox ? "locked" : "none";
  let restricted = null; // ülke -> { zones: { bölge: değerler } }
  if (lockedBox && savedPassword()) {
    try {
      restricted = await decrypt(lockedBox, savedPassword());
      lockedStatus = "open";
    } catch {
      forgetPassword();
      lockedStatus = "wrong";
    }
  }
  // Dosya bir günü kapsar; adımlar başlangıç anından itibaren sayılır ve dönemin başını gösterir.
  const startMs = Date.parse(day.meta.start);
  const stepMs = day.meta.stepMinutes * 60000;
  const stepCount = Math.round((24 * 60) / day.meta.stepMinutes);
  const timeOf = (step) => startMs + step * stepMs;
  const noonStep = Math.min(stepCount - 1, Math.round((12 * 60) / day.meta.stepMinutes));
  // Süren günde açılış anı, ülkelerin en az beşte dördünün verisi olan son adımdır (kaynaklar farklı
  // gecikmelerle yayımlar; daha yeni saatlerde harita yarı boş görünürdü); bitmiş günde öğle.
  const hasData = (zone, step) => day.zones[zone]?.generation[SOURCES[0].id][step] != null;
  let liveStep = null;
  if (day.meta.partial) {
    const enough = Math.max(1, Math.ceil(Object.keys(day.zones).length * 0.8));
    for (let i = stepCount - 1; i >= 0 && liveStep === null; i--) {
      if (zoneIds.filter((zone) => hasData(zone, i)).length >= enough) liveStep = i;
    }
  }
  const initialStep = liveStep ?? noonStep;
  const saved = takeSavedView(loaded.date);
  const store = createStore({
    lang: initialLang(),
    step: Number.isInteger(saved?.step) && saved.step >= 0 && saved.step < stepCount ? saved.step : initialStep,
    hover: null,
    selected: zoneIds.includes(saved?.selected) ? saved.selected : null,
    view: saved?.view === "table" ? "table" : "map",
    // Harita kipi: üretim karışımı, gün öncesi fiyat ya da ülke bayrakları (bayrakta panel ve tablo üretimi gösterir)
    // Harita kipi: üretim (ülkeler bayrağıyla boyanır, etikette toplam üretim) ya da gün öncesi fiyat
    mode: saved?.mode === "price" ? "price" : "generation",
    playing: false,
  });

  // --- Gün öncesi fiyat (€/MWh) ---
  // Kısıtlı fiyat açıksa ülkenin fiyatı, açık ve kısıtlı bütün bölgelerinin ortalamasıdır.
  const isRestricted = (id) => Boolean(restricted?.[id]);
  const priceOf = (id, step) => {
    if (!isRestricted(id)) return day.zones[id]?.price?.eur?.[step] ?? null;
    const open = day.zones[id]?.price;
    const series = [...Object.values(open?.zones || (open ? { all: open.eur } : {})), ...Object.values(restricted[id].zones)];
    const here = series.map((values) => values[step]).filter((v) => v != null);
    return here.length ? Math.round((here.reduce((a, b) => a + b, 0) / here.length) * 100) / 100 : null;
  };
  const hasPrice = (id) => Boolean(day.zones[id]?.price) || isRestricted(id);
  // Fiyat yalnızca ülkenin bazı bölgelerinin ortalaması mı (kısıtlı fiyat açıkken bütün bölgeler vardır)
  const partialPrice = (id) => !isRestricted(id) && day.zones[id]?.price?.complete === false;

  // Toplam kapsamları: null tüm ülkeler (Türkiye dahil), EX_TR Türkiye hariç, diğer değerler tek ülke.
  // Türkiye verisi olan günlerde toplam ve ortalamalar iki kapsamla yan yana gösterilir.
  const EX_TR = "-TR";
  const hasTR = Boolean(day.zones.TR?.generation);
  const listOf = (id) => (id === EX_TR ? zoneIds.filter((z) => z !== "TR") : id ? [id] : zoneIds);
  // Ortalama fiyat, ülkelerin o günkü ortalama talebine göre ağırlıklıdır. Ağırlık günlük olduğu için
  // talebi henüz yayımlanmamış saatlerde de (gün öncesi fiyat bütün gün bellidir) ortalama hesaplanır.
  // Talep verisi olmayan ülke (ör. Danimarka) ortalamaya girmez.
  const demandWeight = Object.fromEntries(
    zoneIds.map((z) => {
      const values = (day.zones[z]?.demand || []).filter((v) => v != null);
      return [z, values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0];
    }),
  );
  function weightedPrice(list, step) {
    let sum = 0;
    let weight = 0;
    for (const z of list) {
      const price = priceOf(z, step);
      if (price == null || !demandWeight[z]) continue;
      sum += price * demandWeight[z];
      weight += demandWeight[z];
    }
    return weight > 0 ? Math.round((sum / weight) * 100) / 100 : null;
  }
  const weightedCount = (list) => list.filter((z) => hasPrice(z) && demandWeight[z]).length;
  // Renk sınıfları günün tüm fiyatlarına göre bir kez belirlenir; oynatma sırasında ölçek değişmez.
  // Altı sınıf, ucuzdan pahalıya yeşil → sarı → turuncu → kırmızı → bordo. Açıklık da sınıfla değişir (koyu
  // yeşil, açık sarı, koyu bordo); renk ayırt etmekte zorlanan göz için sınıflar ayrıca etikette yazılıdır.
  const PRICE_RAMP = ["#1a9850", "#91cf60", "#fee08b", "#fc8d59", "#d73027", "#7f0010"];
  const allPrices = zoneIds.flatMap((id) => Array.from({ length: stepCount }, (_, i) => priceOf(id, i)).filter((v) => v != null));
  const priceMin = allPrices.length ? Math.min(...allPrices) : 0;
  // Sınıf genişliği: günün fiyat aralığını altı sınıfa sığdıran en küçük "yuvarlak" değer.
  const priceSpan = allPrices.length ? Math.max(1, Math.max(...allPrices) - priceMin) : 1;
  const priceStep = [5, 10, 20, 25, 50, 75, 100, 150, 200, 250, 500].find((step) => step * PRICE_RAMP.length >= priceSpan + (priceMin % step)) || niceStep(priceSpan, PRICE_RAMP.length);
  const priceBase = Math.floor(priceMin / priceStep) * priceStep;
  const priceClass = (value) => Math.max(0, Math.min(PRICE_RAMP.length - 1, Math.floor((value - priceBase) / priceStep)));

  // Biçimlendiriciler dile bağlıdır (Türkçede ondalık virgül, yüzde işareti başta).
  let fmt = null;
  function formatters(lang) {
    return {
      lang,
      t: TEXT[lang],
      mw: new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }),
      gw: new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      pct: new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }),
      region: new Intl.DisplayNames([lang], { type: "region" }),
      date: new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: day.meta.timezone }),
      price: new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      clock: new Intl.DateTimeFormat(lang, {
        hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: day.meta.timezone,
      }),
      axis: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }),
      stamp: new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: day.meta.timezone }),
    };
  }

  const mixCache = new Map();
  function mixOf(id, step) {
    const key = `${id}:${step}`;
    if (!mixCache.has(key)) {
      // Değeri olmayan ülke ya da adım sıfır sayılmaz; "missing" olarak işaretlenir.
      const ids = listOf(id).filter((z) => day.zones[z]?.generation?.[SOURCES[0].id][step] != null);
      const values = SOURCES.map((s) => ids.reduce((sum, z) => sum + day.zones[z].generation[s.id][step], 0));
      mixCache.set(key, { values, total: values.reduce((a, b) => a + b, 0), count: ids.length, missing: ids.length === 0 });
    }
    return mixCache.get(key);
  }
  const nameOf = (id) => fmt.region.of(id) || id;
  const sourceName = (source) => source[fmt.lang];

  const tooltip = $("tooltip");
  const map = createMap($("map"), { ...geo, basemapUrl: base + BASEMAP.url }, {
    onHover(id, x, y) {
      store.set({ hover: id });
      if (!id) return void (tooltip.hidden = true);
      const point = x === undefined ? map.anchorOf(id) : [x, y];
      if (point) placeTooltip(point[0], point[1]);
    },
    onSelect(id) {
      store.set({ selected: store.get().selected === id ? null : id });
    },
  });

  function placeTooltip(clientX, clientY) {
    const wrap = $("map-wrap").getBoundingClientRect();
    tooltip.hidden = false;
    const { width, height } = tooltip.getBoundingClientRect();
    let left = clientX - wrap.left + 14;
    let top = clientY - wrap.top + 14;
    if (left + width > wrap.width - 4) left = clientX - wrap.left - width - 14;
    if (top + height > wrap.height - 4) top = clientY - wrap.top - height - 14;
    tooltip.style.setProperty("left", `${Math.max(4, left)}px`);
    tooltip.style.setProperty("top", `${Math.max(4, top)}px`);
  }

  // İpucu: önce değer (vurgulu), sonra kaynak adı. Tüm kaynaklar tek kutuda.
  function renderTooltip(state) {
    if (!state.hover) return;
    if (state.mode === "price") return void renderPriceTooltip(state);
    const mix = mixOf(state.hover, state.step);
    if (mix.missing) {
      tooltip.replaceChildren(make("p", "tip-title", nameOf(state.hover)), make("p", "tip-total", fmt.t.noData));
      return;
    }
    tooltip.replaceChildren(
      make("p", "tip-title", nameOf(state.hover)),
      make("p", "tip-total", `${fmt.gw.format(mix.total / 1000)} GW`),
    );
    SOURCES.forEach((source, i) => {
      if (mix.values[i] <= 0) return;
      const row = make("p", "tip-row");
      const key = make("span", "key");
      key.style.setProperty("background-color", source.color);
      row.append(
        key,
        make("span", "tip-value", `${fmt.mw.format(mix.values[i])} MW`),
        make("span", "tip-name", `${sourceName(source)} · ${fmt.pct.format(mix.values[i] / mix.total)}`),
      );
      tooltip.append(row);
    });
  }

  // Fiyat kipinde ipucu: ülke fiyatı, Türkiye için TL karşılığı, çok bölgeli ülkelerde bölge fiyatları.
  function renderPriceTooltip(state) {
    const { t } = fmt;
    const price = day.zones[state.hover]?.price || {};
    const value = priceOf(state.hover, state.step);
    tooltip.replaceChildren(make("p", "tip-title", nameOf(state.hover)));
    if (value == null) return void tooltip.append(make("p", "tip-total", t.noData));
    const line = (amount, unit, label) => {
      const row = make("p", "tip-row");
      row.append(make("span", "tip-value", `${fmt.price.format(amount)} ${unit}`), make("span", "tip-name", label));
      tooltip.append(row);
    };
    line(value, "€/MWh", t.priceWord);
    if (price.try?.[state.step] != null) line(price.try[state.step], "TL/MWh", t.priceWord);
    for (const [zone, values] of Object.entries(price.zones || {})) {
      if (values[state.step] != null) line(values[state.step], "€/MWh", zone);
    }
    for (const [zone, values] of Object.entries(restricted?.[state.hover]?.zones || {})) {
      if (values[state.step] != null) line(values[state.step], "€/MWh", `${zone} 🔒`);
    }
    if (isRestricted(state.hover)) tooltip.append(make("p", "tip-note", t.lockedMark));
    else if (partialPrice(state.hover)) tooltip.append(make("p", "tip-note", t.pricePartial));
  }

  function renderChrome(state) {
    const { t } = fmt;
    document.documentElement.lang = state.lang;
    document.title = t.title;
    $("title").textContent = t.title;
    // Rozet: örnek veri uyarısı; süren gün ya da bitmiş ama henüz kesinleşmemiş gün için son veri alım saati.
    const notFinal = !day.meta.sample && !day.meta.partial && day.meta.final === false;
    $("sample-badge").hidden = !(day.meta.sample || day.meta.partial || notFinal);
    $("sample-badge").textContent = day.meta.sample
      ? t.sample
      : `${notFinal ? t.notFinal : t.live} ${fmt.clock.format(Date.parse(day.meta.collectedAt))}`;
    $("time-zone").textContent = t.timeZone;
    $("time").setAttribute("aria-label", t.timeLabel);
    $("mode-generation").textContent = t.modeGeneration;
    $("mode-price").textContent = t.modePrice;
    $("mode-generation").setAttribute("aria-pressed", String(state.mode === "generation"));
    $("mode-price").setAttribute("aria-pressed", String(state.mode === "price"));
    $("view-map").textContent = t.map;
    $("view-table").textContent = t.table;
    $("view-map").setAttribute("aria-pressed", String(state.view === "map"));
    $("view-table").setAttribute("aria-pressed", String(state.view === "table"));
    $("lang").textContent = t.langButton;
    $("lang").setAttribute("aria-label", t.langLabel);
    $("map").setAttribute("aria-label", t.mapLabel);
    $("mix-title").textContent = t.mix;
    $("mix-summary").textContent = t.mixDetails;
    $("hint").textContent = t.hint;
    renderFooter();
    $("map-wrap").hidden = state.view !== "map";
    $("table-wrap").hidden = state.view !== "table";
    // Kısıtlı fiyat denetimi yalnızca fiyat kipinde ve günün şifreli dosyası varken görünür.
    $("lock-box").hidden = state.mode !== "price" || lockedStatus === "none";
    $("lock-open").textContent = lockedStatus === "open" ? t.lockedClose : t.lockedButton;
    $("lock-input").setAttribute("placeholder", t.lockedPassword);
    $("lock-input").setAttribute("aria-label", t.lockedPassword);
    $("lock-submit").textContent = t.lockedSubmit;
    if (!$("lock-status").dataset.busy) {
      $("lock-status").textContent = lockedStatus === "open" ? t.lockedOn : lockedStatus === "wrong" ? t.lockedWrong : "";
    }

    const legend = $("legend");
    if (state.mode === "price") {
      // Ölçek açıklaması: her renk sınıfının fiyat aralığı
      legend.replaceChildren(make("span", "legend-title", t.priceLegend));
      PRICE_RAMP.forEach((color, i) => {
        const from = priceBase + i * priceStep;
        const item = make("span", "legend-item");
        const last = i === PRICE_RAMP.length - 1;
        item.append(swatch(color), make("span", "", last ? `≥ ${fmt.mw.format(from)}` : `${fmt.mw.format(from)} – ${fmt.mw.format(from + priceStep)}`));
        legend.append(item);
      });
    } else {
      // Haritada bayraklar var; kaynak renkleri panel çubuklarını ve grafikleri açıklar.
      legend.replaceChildren(make("span", "legend-item", t.flagNote), make("span", "legend-title", t.legend));
      for (const source of SOURCES) {
        const item = make("span", "legend-item");
        item.append(swatch(source.color), make("span", "", sourceName(source)));
        legend.append(item);
      }
    }
    const night = make("span", "legend-item");
    night.append(make("span", "swatch swatch-night"), make("span", "", t.night));
    const line = make("span", "legend-item");
    line.append(make("span", "line-key"), make("span", "", t.terminator));
    legend.append(night, line);
    if (state.mode === "price" && zoneIds.some(partialPrice)) {
      legend.append(make("span", "legend-item", `* ${t.priceStar}`));
    }
    const lacks = (id) => (state.mode === "price" ? priceOf(id, state.step) == null : mixOf(id, state.step).missing);
    if (zoneIds.some(lacks)) {
      const missing = make("span", "legend-item");
      missing.append(make("span", "swatch swatch-missing"), make("span", "", t.noData));
      legend.append(missing);
    }
  }

  // Alt bilgi: veri kaynağı ve lisansı (CC BY atıf koşulu), alınma zamanı, sınır verisi.
  function renderFooter() {
    const { t } = fmt;
    const footer = $("footer");
    footer.replaceChildren();
    const link = (text, href) => {
      const a = make("a", "", text);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      return a;
    };
    if (day.meta.sample) return void footer.append(`${t.boundaries}. ${t.flagsCredit}. ${t.sampleNote}`);
    const sources = day.meta.attribution || [];
    if (sources.length > 0) footer.append(`${t.dataFrom}: `);
    sources.forEach((source, i) => {
      if (i > 0) footer.append(" · ");
      footer.append(link(source.name, source.url));
      if (source.license) footer.append(", ", link(source.license, source.licenseUrl));
      // Lisansın istediği kaynak ifadesi (ör. NESO) aynen yazılır.
      if (source.statement) footer.append(` (${source.statement})`);
    });
    if (sources.length > 0) footer.append(`; ${t.changes}. `);
    if (day.meta.collectedAt) footer.append(`${t.collected}: ${fmt.stamp.format(Date.parse(day.meta.collectedAt))}. `);
    footer.append(`${t.boundaries}. ${t.flagsCredit}.`);
    if (lockedStatus === "open") footer.append(` ${t.lockedFooter}.`);
  }

  function renderTime(state) {
    const clock = fmt.clock.format(timeOf(state.step));
    $("when").textContent = fmt.date.format(timeOf(state.step));
    $("time-clock").textContent = clock;
    $("time").value = String(state.step);
    $("time").setAttribute("aria-valuetext", `${clock} ${fmt.t.timeZone}`);
    $("play").textContent = state.playing ? fmt.t.pause : fmt.t.play;
    $("play").setAttribute("aria-pressed", String(state.playing));
    // Oynatma sırasında ekran okuyucu saniyede dört kez konuşmasın.
    $("mix").setAttribute("aria-live", state.playing ? "off" : "polite");
  }

  function renderMap(state) {
    const priceMode = state.mode === "price";
    // Üretimde ülkeler bayrağıyla boyanır (verisi olmayan soluk); fiyatta tek renkli sınıf. Kaynak payları
    // haritada değil, panelde ve tabloda gösterilir.
    const bandsOf = (id) => {
      if (priceMode) {
        const value = priceOf(id, state.step);
        return value == null ? null : [{ color: PRICE_RAMP[priceClass(value)], share: 1 }];
      }
      const mix = mixOf(id, state.step);
      return mix.missing ? null : SOURCES.map((s, i) => ({ color: s.color, share: mix.total > 0 ? mix.values[i] / mix.total : 0 }));
    };
    const shown = (id) => {
      if (priceMode) {
        const value = priceOf(id, state.step);
        // Yıldız: fiyat ülkenin yalnızca bazı teklif bölgelerine ait (diğerleri yayımlanamıyor).
        if (value == null) return null;
        const star = partialPrice(id) ? "*" : "";
        const lock = isRestricted(id) ? " 🔒" : "";
        const note = star ? ` (${fmt.t.pricePartial})` : lock ? ` (${fmt.t.lockedMark})` : "";
        return { label: `${fmt.mw.format(value)} €${star}${lock}`, full: `${fmt.price.format(value)} €/MWh${note}` };
      }
      const mix = mixOf(id, state.step);
      const text = `${fmt.gw.format(mix.total / 1000)} GW`;
      return mix.missing ? null : { label: text, full: text };
    };
    map.render({
      hover: state.hover,
      selected: state.selected,
      night: nightPolygon(timeOf(state.step)),
      bandsOf,
      flagOf: priceMode ? null : (id) => `${base}flags/${id.toLowerCase()}.svg`,
      labelOf: (id) => shown(id)?.label ?? fmt.t.noData,
      ariaOf: (id) => `${nameOf(id)}: ${shown(id)?.full ?? fmt.t.noData}`,
    });
  }

  // Sağ panel: seçili ülke, yoksa üzerine gelinen ülke, yoksa tüm ülkelerin toplamı.
  // Kaynak payları çubuğu; pay yazısı yalnızca bloğa rahatça sığıyorsa kalır.
  function fillBar(bar, mix) {
    bar.replaceChildren();
    const summary = [];
    SOURCES.forEach((source, i) => {
      const value = mix.values[i];
      const share = mix.total > 0 ? value / mix.total : 0;
      const text = `${sourceName(source)}: ${fmt.mw.format(value)} MW (${fmt.pct.format(share)})`;
      summary.push(text);
      if (value <= 0) return;
      const block = make("span", "seg");
      block.append(make("span", "", fmt.pct.format(share)));
      block.style.setProperty("flex-grow", String(value));
      block.style.setProperty("background-color", source.color);
      block.style.setProperty("color", source.ink);
      block.title = text;
      bar.append(block);
    });
    bar.setAttribute("aria-label", mix.missing ? fmt.t.noData : summary.join("; "));
    for (const block of bar.children) {
      const text = block.firstElementChild;
      if (text && text.offsetWidth + 12 > block.clientWidth) text.remove();
    }
  }

  function renderPanel(state) {
    const { t } = fmt;
    const id = state.selected || state.hover;
    const mix = mixOf(id, state.step);
    // Ülke seçili değilken toplam, Türkiye dahil ve hariç olarak iki kez verilir.
    const both = !id && hasTR;
    const mixEx = both ? mixOf(EX_TR, state.step) : null;
    $("mix-scope").textContent = id ? nameOf(id) : `${t.total} · ${t.allZones(mix.count)}${both ? ` · ${t.withTR}` : ""}`;
    $("mix-total").textContent = mix.missing ? "—" : fmt.gw.format(mix.total / 1000);
    fillBar($("mix-bar"), mix);
    $("mix-ex").hidden = !both;
    if (both) {
      $("mix-ex-label").textContent = `${t.withoutTR} · ${t.allZones(mixEx.count)}`;
      $("mix-ex-total").textContent = mixEx.missing ? "—" : fmt.gw.format(mixEx.total / 1000);
      fillBar($("mix-bar-ex"), mixEx);
    }

    const list = $("mix-list");
    list.replaceChildren();
    SOURCES.forEach((source, i) => {
      const value = mix.values[i];
      const row = make("li", value > 0 ? "" : "is-zero");
      const shown = mix.missing ? "—" : `${fmt.mw.format(value)} MW`;
      row.append(swatch(source.color), make("span", "mix-name", sourceName(source)), make("span", "mix-value", shown));
      if (both) {
        const cell = make("span", "mix-value mix-ex-value", mixEx.missing ? "—" : `${fmt.mw.format(mixEx.values[i])} MW`);
        cell.title = t.withoutTR;
        row.append(cell);
      }
      list.append(row);
    });
  }

  // Tablo görünümü: haritadaki her değere fare gerekmeden ulaşılır.
  // Fiyat kipinde tablo: ülke fiyatı, varsa TL karşılığı ve bölge fiyatları.
  function renderPriceTable(state) {
    const { t } = fmt;
    const head = make("tr");
    head.append(make("th", "", t.country), make("th", "num", "€/MWh"), make("th", "num", "TL/MWh"), make("th", "", t.priceZones));
    const thead = make("thead");
    thead.append(head);
    const tbody = make("tbody");
    // Ortalama satırları: Türkiye dahil ve hariç, talebe göre ağırlıklı
    const scopes = hasTR ? [[null, t.withTR], [EX_TR, t.withoutTR]] : [[null, null]];
    for (const [scope, word] of scopes) {
      const value = weightedPrice(listOf(scope), state.step);
      const tr = make("tr", "is-total");
      tr.append(
        make("th", "", word ? t.avgRow(word) : t.avgPrice),
        make("td", "num", value == null ? "—" : fmt.price.format(value)),
        make("td", "num", ""),
        make("td", "", `${t.avgPriceNote} · ${t.allZones(weightedCount(listOf(scope)))}`),
      );
      tbody.append(tr);
    }
    const rows = zoneIds
      .map((id) => ({ id, value: priceOf(id, state.step) }))
      .sort((a, b) => (a.value == null) - (b.value == null) || b.value - a.value);
    for (const { id, value } of rows) {
      const price = day.zones[id]?.price;
      const tr = make("tr", value == null ? "is-missing" : "");
      const lira = price?.try?.[state.step];
      const zones = [...Object.entries(price?.zones || {}), ...Object.entries(restricted?.[id]?.zones || {}).map(([zone, values]) => [`${zone} 🔒`, values])]
        .filter(([, values]) => values[state.step] != null)
        .map(([zone, values]) => `${zone} ${fmt.price.format(values[state.step])}`)
        .join(" · ");
      tr.append(
        make("th", "", nameOf(id)),
        make("td", "num", value == null ? "—" : fmt.price.format(value)),
        make("td", "num", lira == null ? "" : fmt.price.format(lira)),
        make("td", "", zones),
      );
      tbody.append(tr);
    }
    $("table").replaceChildren(thead, tbody);
  }

  function renderTable(state) {
    if (state.mode === "price") return void renderPriceTable(state);
    const table = $("table");
    const head = make("tr");
    head.append(make("th", "", fmt.t.country), make("th", "num", `${fmt.t.total} (MW)`));
    for (const source of SOURCES) {
      const th = make("th", "num");
      th.append(swatch(source.color), make("span", "", sourceName(source)));
      head.append(th);
    }
    const thead = make("thead");
    thead.append(head);
    const tbody = make("tbody");
    const totals = hasTR ? [[null, fmt.t.withTR], [EX_TR, fmt.t.withoutTR]] : [[null, null]];
    for (const [scope, word] of totals) {
      const mix = mixOf(scope, state.step);
      const tr = make("tr", "is-total");
      const cell = (value) => make("td", "num", mix.missing ? "—" : fmt.mw.format(value));
      tr.append(make("th", "", word ? fmt.t.totalRow(word) : fmt.t.total), cell(mix.total));
      for (const value of mix.values) tr.append(cell(value));
      tbody.append(tr);
    }
    const rows = zoneIds
      .map((id) => ({ id, mix: mixOf(id, state.step) }))
      .sort((a, b) => a.mix.missing - b.mix.missing || b.mix.total - a.mix.total);
    for (const { id, mix } of rows) {
      const tr = make("tr", mix.missing ? "is-missing" : "");
      const cell = (value) => make("td", "num", mix.missing ? "—" : fmt.mw.format(value));
      tr.append(make("th", "", nameOf(id)), cell(mix.total));
      for (const value of mix.values) tr.append(cell(value));
      tbody.append(tr);
    }
    table.replaceChildren(thead, tbody);
  }

  // --- Sağ panel grafikleri ---
  const onScrub = (step) => store.set({ step, playing: false });
  const charts = {
    generation: createChart($("charts"), { onScrub }),
    demand: createChart($("charts"), { onScrub }),
    price: createChart($("charts"), { onScrub }),
    forecast: createChart($("charts"), { onScrub }),
    trade: createChart($("charts"), { onScrub }),
  };
  const partnersBox = make("div", "partners");
  $("charts").append(partnersBox);
  const stepList = Array.from({ length: stepCount }, (_, i) => i);

  // Ülkelerin toplamı. Toplama, gün boyunca (süren günde son veri anına kadar) neredeyse kesintisiz veri
  // veren ülkeler girer; veriyi geç yayımlayan ya da uzun boşluğu olan ülke toplamın dışında kalır.
  // Bu ülkelerden biri bir adımda değer vermiyorsa o adım boş bırakılır. Böylece eksik veri, toplamı
  // yapay olarak düşmüş göstermez ve grafik başlığındaki ülke sayısı gerçekten toplananı söyler.
  const rangeEnd = liveStep ?? stepCount - 1;
  function sumOver(list, pick) {
    const covered = (zone) => {
      let filled = 0;
      for (let i = 0; i <= rangeEnd; i++) if (pick(zone, i) != null) filled++;
      return filled > 0 && (list.length === 1 || filled >= 0.95 * (rangeEnd + 1));
    };
    const members = list.filter(covered);
    // missing[i]: o adımda değer vermeyen toplam üyeleri (boşluğun nedeni olarak gösterilir).
    const missing = stepList.map((i) => (i <= rangeEnd ? members.filter((zone) => pick(zone, i) == null) : []));
    const values = stepList.map((i) =>
      members.length > 0 && members.every((zone) => pick(zone, i) != null) ? members.reduce((sum, zone) => sum + pick(zone, i), 0) : null,
    );
    return { values, count: members.length, missing };
  }

  // Boşluk notu: birkaç toplamın aynı adımdaki eksik ülkeleri birleştirilir; üç ülkeye kadar adlar yazılır.
  const gapNote = (sums) => (step) => {
    const zones = [...new Set(sums.flatMap((sum) => sum.missing[step] || []))];
    if (zones.length === 0) return null;
    return zones.length <= 3 ? fmt.t.missingData(zones.map(nameOf).join(", ")) : fmt.t.missingData(null, zones.length);
  };

  const seriesCache = new Map();
  function daySeries(id) {
    if (seriesCache.has(id)) return seriesCache.get(id);
    const list = listOf(id);
    const generation = SOURCES.map((s) => sumOver(list, (z, i) => day.zones[z]?.generation[s.id][i]));
    // Talep grafiği yalnızca talep verisi olan ülkeleri sayar; üretim de aynı ülkeler üzerinden toplanır.
    const withDemand = list.filter((z) => day.zones[z]?.demand?.some((v) => v != null));
    const totalOf = (z, i) => {
      const values = SOURCES.map((s) => day.zones[z].generation[s.id][i]);
      return values.some((v) => v == null) ? null : values.reduce((a, b) => a + b, 0);
    };
    const withForecast = (type) => list.filter((z) => day.zones[z]?.forecast?.[type]);
    const forecastPair = (type) => {
      const members = withForecast(type);
      // Kaynak tahminle birlikte aynı santrallerin gerçekleşen üretimini de veriyorsa o kullanılır.
      const actual = sumOver(members, (z, i) => (day.zones[z].forecast[`${type}Actual`] || day.zones[z].generation[type])[i]);
      const forecast = sumOver(members, (z, i) => day.zones[z].forecast[type][i]);
      return {
        count: members.length,
        actual: actual.values,
        kinds: new Set(members.map((z) => day.zones[z].forecastType || "day-ahead")),
        forecast: forecast.values,
        sums: [actual, forecast],
      };
    };
    // Talep ve üretim aynı ülkeler üzerinden toplanır: ikisi için de kesintisiz veri verenler.
    const both = sumOver(withDemand, (z, i) => (day.zones[z].demand[i] == null || totalOf(z, i) == null ? null : 1));
    const sumMembers = (pick) => sumOver(withDemand, (z, i) => (day.zones[z].demand[i] == null || totalOf(z, i) == null ? null : pick(z, i))).values;
    const wind = forecastPair("wind");
    const solar = forecastPair("solar");
    const result = {
      generation,
      demandCount: both.count,
      demand: sumMembers((z, i) => day.zones[z].demand[i]),
      demandGeneration: sumMembers(totalOf),
      wind,
      solar,
      trade: id && id !== EX_TR ? day.zones[id]?.trade || null : null,
      // Grafiklerde boşluğun üzerine gelince gösterilen not
      notes: {
        generation: gapNote(generation),
        demand: gapNote([both]),
        forecast: gapNote([...wind.sums, ...solar.sums]),
        wind: gapNote([generation[SOURCES.findIndex((s) => s.id === "wind")]]),
        solar: gapNote([generation[SOURCES.findIndex((s) => s.id === "solar")]]),
      },
    };
    seriesCache.set(id, result);
    return result;
  }

  function renderCharts(state) {
    const { t } = fmt;
    const id = state.selected || state.hover;
    const data = daySeries(id);
    const scope = id ? nameOf(id) : null;
    const common = {
      stepCount,
      stepMinutes: day.meta.stepMinutes,
      cursor: state.step,
      timeLabel: (i) => fmt.clock.format(timeOf(i)),
      format: (v) => `${fmt.mw.format(v)} MW`,
      axisNumber: fmt.axis,
      tableWord: t.table,
      chartWord: t.chartWord,
      timeHeader: t.timeLabel,
    };
    const titled = (text, count) => (scope || !count ? text : `${text} · ${t.allZones(count)}`);
    const hasAny = (values) => values.some((v) => v != null);
    const source = (sourceId) => SOURCES.find((s) => s.id === sourceId);
    // Ülke seçili değilken her toplam Türkiye dahil (düz) ve hariç (kesikli) olarak yan yana verilir.
    const both = !id && hasTR;
    const ex = both ? daySeries(EX_TR) : null;
    const tag = (label, word) => (both ? `${label} · ${word}` : label);
    const totalOf = (generation) =>
      stepList.map((i) => (generation.every((g) => g.values[i] != null) ? generation.reduce((sum, g) => sum + g.values[i], 0) : null));

    charts.generation.update({
      ...common,
      key: `generation:${id}:${state.lang}`,
      title: titled(t.chartGen, Math.max(0, ...data.generation.map((g) => g.count))),
      stacked: true,
      noteAt: data.notes.generation,
      series: SOURCES.map((s, i) => ({ id: s.id, label: sourceName(s), color: s.color, values: data.generation[i].values })),
      overlay: both ? [{ id: "totalEx", label: `${t.total} · ${t.withoutTR}`, color: "#efefef", dash: true, values: totalOf(ex.generation) }] : [],
      legend: both ? [{ label: `${t.total} · ${t.withoutTR}`, color: "#efefef", dash: true }] : null,
      tipExtra: both ? (at) => [{ label: `${t.total} · ${t.withTR}`, value: totalOf(data.generation)[at] }] : null,
      empty: hasAny(data.generation[0].values) ? null : t.noData,
    });

    const demandSeries = [
      { id: "generation", label: tag(t.generation, t.withTR), color: "#9c9c9c", area: true, values: data.demandGeneration },
      { id: "demand", label: tag(t.demand, t.withTR), color: "#efefef", values: data.demand },
      ...(both
        ? [
            { id: "generationEx", label: `${t.generation} · ${t.withoutTR}`, color: "#9c9c9c", dash: true, values: ex.demandGeneration },
            { id: "demandEx", label: `${t.demand} · ${t.withoutTR}`, color: "#efefef", dash: true, values: ex.demand },
          ]
        : []),
    ];
    charts.demand.update({
      ...common,
      key: `demand:${id}:${state.lang}`,
      title: titled(t.chartDemand, data.demandCount),
      noteAt: data.notes.demand,
      series: demandSeries,
      legend: demandSeries,
      empty: hasAny(data.demand) ? null : t.noData,
    });

    // Fiyat: seçili ülkenin fiyatı; ülke seçili değilken talebe göre ağırlıklı ortalama (Türkiye dahil ve hariç).
    const priceValues = id ? stepList.map((i) => priceOf(id, i)) : stepList.map((i) => weightedPrice(zoneIds, i));
    const priceSeries = [{ id: "price", label: id ? t.priceWord : tag(t.avgPrice, t.withTR), color: "#efefef", values: priceValues }];
    if (both) {
      const values = stepList.map((i) => weightedPrice(listOf(EX_TR), i));
      priceSeries.push({ id: "priceEx", label: `${t.avgPrice} · ${t.withoutTR}`, color: "#efefef", dash: true, values });
    }
    charts.price.update({
      ...common,
      key: `price:${id}:${state.lang}`,
      title: id ? t.chartPrice : `${t.avgPrice} · ${t.allZones(weightedCount(zoneIds))}`,
      unit: "€/MWh",
      format: (v) => `${fmt.price.format(v)} €/MWh`,
      series: priceSeries,
      legend: both ? priceSeries : null,
      // Ortalamanın nasıl hesaplandığı ipucunda yazılır.
      noteAt: id ? null : () => t.avgPriceNote,
      empty: hasAny(priceValues) ? null : t.noPrice,
    });

    const wind = source("wind");
    const solar = source("solar");
    // Tahminin türü kaynağa göre değişir: Avrupa'da gün öncesi, Türkiye'de RİTM tahmini.
    const kinds = new Set([...data.wind.kinds, ...data.solar.kinds]);
    const forecastWord = kinds.size !== 1 ? t.forecastAny : kinds.has("ritm") ? t.forecastRitm : t.forecast;
    const forecastSeries = [];
    if (data.wind.count > 0) {
      forecastSeries.push(
        { id: "wind", label: `${sourceName(wind)} · ${t.actual}`, color: wind.color, values: data.wind.actual },
        { id: "windForecast", label: `${sourceName(wind)} · ${forecastWord}`, color: wind.color, dash: true, values: data.wind.forecast },
      );
    }
    if (data.solar.count > 0) {
      forecastSeries.push(
        { id: "solar", label: `${sourceName(solar)} · ${t.actual}`, color: solar.color, values: data.solar.actual },
        { id: "solarForecast", label: `${sourceName(solar)} · ${forecastWord}`, color: solar.color, dash: true, values: data.solar.forecast },
      );
    }
    charts.forecast.update({
      ...common,
      key: `forecast:${id}:${state.lang}:${forecastWord}`,
      title: titled(t.chartForecast, Math.max(data.wind.count, data.solar.count)),
      noteAt: data.notes.forecast,
      series: forecastSeries,
      // Türkiye hariç değerler çizgi olarak değil, ipucunda ayrı satırlarda verilir (grafik kalabalıklaşmasın).
      tipExtra: both
        ? (at) => [
            ...(ex.wind.count > 0
              ? [
                  { label: `${sourceName(wind)} · ${t.actual} · ${t.withoutTR}`, value: ex.wind.actual[at] },
                  { label: `${sourceName(wind)} · ${forecastWord} · ${t.withoutTR}`, value: ex.wind.forecast[at] },
                ]
              : []),
            ...(ex.solar.count > 0
              ? [
                  { label: `${sourceName(solar)} · ${t.actual} · ${t.withoutTR}`, value: ex.solar.actual[at] },
                  { label: `${sourceName(solar)} · ${forecastWord} · ${t.withoutTR}`, value: ex.solar.forecast[at] },
                ]
              : []),
          ]
        : null,
      legend: [
        ...(data.wind.count > 0 ? [{ label: sourceName(wind), color: wind.color }] : []),
        ...(data.solar.count > 0 ? [{ label: sourceName(solar), color: solar.color }] : []),
        { label: t.actual, color: "#efefef" },
        { label: forecastWord, color: "#efefef", dash: true },
      ],
      empty: forecastSeries.length ? null : t.noForecast,
    });

    const trade = data.trade;
    charts.trade.update({
      ...common,
      key: `trade:${id}:${state.lang}:${trade?.kind}`,
      // Kaynağa göre planlanan ticaret ya da gerçekleşen alışveriş gösterilir.
      title: `${trade?.kind === "actual" ? t.chartTradeActual : t.chartTrade} (${t.tradeAxis})`,
      series: trade ? [{ id: "net", label: t.netTrade, color: "#efefef", area: true, values: trade.net }] : [],
      empty: trade ? null : id ? t.noTrade : t.pickCountry,
    });
    renderPartners(trade, state.step);
  }

  // Seçili anda komşu başına ticaret: sağa doğru çubuk ithalat, sola doğru ihracat.
  function renderPartners(trade, step) {
    const { t } = fmt;
    partnersBox.replaceChildren();
    if (!trade) return;
    const rows = Object.entries(trade.partners)
      .map(([code, values]) => ({ code, value: values[step] }))
      .filter((row) => row.value != null)
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    if (rows.length === 0) return void partnersBox.append(make("p", "partners-title", t.noPartners));
    const largest = Math.max(1, ...rows.map((row) => Math.abs(row.value)));
    partnersBox.append(make("p", "partners-title", `${t.partnersAt} · ${fmt.clock.format(timeOf(step))}`));
    const list = make("ul", "partners-list");
    for (const { code, value } of rows) {
      const item = make("li");
      const name = code.startsWith("name:") ? code.slice(5) : nameOf(code);
      const track = make("span", "pbar");
      const fill = make("span", value >= 0 ? "pbar-fill is-import" : "pbar-fill is-export");
      fill.style.setProperty("width", `${(Math.abs(value) / largest) * 50}%`);
      track.append(fill);
      const word = value > 0 ? t.importWord : value < 0 ? t.exportWord : "";
      item.append(
        make("span", "partner-name", name),
        track,
        make("span", "partner-value", `${fmt.mw.format(Math.abs(value))} MW ${word}`.trim()),
      );
      list.append(item);
    }
    partnersBox.append(list);
  }

  // --- Türkiye kıyası ---
  // Ülke seçili değilken (ya da Türkiye seçiliyken) Türkiye, Türkiye hariç Avrupa ile; başka bir ülke
  // seçiliyken o ülkeyle karşılaştırılır. Fareyle bir ülkenin üzerine gelmek kıyası değiştirmez.
  const compareChart = hasTR ? createChart($("compare-chart"), { onScrub }) : null;
  const RENEWABLE = ["hydro", "wind", "solar"];
  const FOSSIL = ["gas", "coal"];
  const shareOf = (mix, ids) =>
    mix.missing || mix.total <= 0 ? null : SOURCES.reduce((sum, source, i) => sum + (ids.includes(source.id) ? mix.values[i] : 0), 0) / mix.total;

  function renderCompare(state) {
    $("compare").hidden = !hasTR;
    if (!hasTR) return;
    const { t } = fmt;
    const step = state.step;
    const other = state.selected && state.selected !== "TR" ? state.selected : null;
    const otherName = other ? nameOf(other) : t.europe;
    const otherScope = other ?? EX_TR;
    const trMix = mixOf("TR", step);
    const otherMix = mixOf(otherScope, step);
    const otherPriceAt = (i) => (other ? priceOf(other, i) : weightedPrice(listOf(EX_TR), i));
    const trPrice = priceOf("TR", step);
    const otherPrice = otherPriceAt(step);
    const lira = day.zones.TR.price?.try?.[step] ?? null;
    const demandAt = (scope) => (scope === EX_TR ? daySeries(EX_TR).demand[step] : day.zones[scope]?.demand?.[step] ?? null);
    const eur = (v) => (v == null ? "—" : fmt.price.format(v));
    const pct = (v) => (v == null ? "—" : fmt.pct.format(v));
    const gw = (v) => (v == null ? "—" : fmt.gw.format(v / 1000));

    $("compare-title").textContent = t.compareTitle(otherName);
    $("compare-scope").textContent = other ? "" : t.europeScope(otherMix.count);

    const head = make("tr");
    head.append(make("th", "", ""), make("th", "", nameOf("TR")), make("th", "", otherName));
    const thead = make("thead");
    thead.append(head);
    const tbody = make("tbody");
    const rows = [
      [`${t.priceWord} (€/MWh)`, eur(trPrice), eur(otherPrice), lira == null ? null : `${fmt.mw.format(lira)} TL/MWh`],
      [t.renewShare, pct(shareOf(trMix, RENEWABLE)), pct(shareOf(otherMix, RENEWABLE))],
      [t.fossilShare, pct(shareOf(trMix, FOSSIL)), pct(shareOf(otherMix, FOSSIL))],
      [`${t.demand} (GW)`, gw(demandAt("TR")), gw(demandAt(otherScope))],
    ];
    for (const [label, mine, theirs, sub] of rows) {
      const tr = make("tr");
      const cell = make("td", "", mine);
      if (sub) cell.append(make("span", "sub", sub));
      tr.append(make("th", "", label), cell, make("td", "", theirs));
      tbody.append(tr);
    }
    $("compare-table").replaceChildren(thead, tbody);

    // Fiyat farkı: karşı fiyat pozitifse yüzde olarak, değilse (sıfır ya da eksi fiyat) €/MWh olarak.
    let diff = "";
    if (trPrice != null && otherPrice != null) {
      const gap = trPrice - otherPrice;
      if (Math.abs(gap) < 0.05) diff = t.priceSame;
      else {
        const amount = `${fmt.price.format(Math.abs(gap))} €/MWh`;
        diff = otherPrice > 0 ? `${t.priceDiff(fmt.pct.format(Math.abs(gap) / otherPrice), gap < 0)} (${amount})` : t.priceDiff(amount, gap < 0);
      }
    }
    $("compare-diff").textContent = diff;
    $("compare-diff").hidden = !diff;

    const bars = $("compare-bars");
    bars.replaceChildren();
    for (const [label, mix] of [[nameOf("TR"), trMix], [otherName, otherMix]]) {
      const bar = make("div", "segbar segbar-thin");
      bar.setAttribute("role", "img");
      bars.append(make("span", "", label), bar);
      fillBar(bar, mix);
    }

    const trSeries = stepList.map((i) => priceOf("TR", i));
    const otherSeries = stepList.map(otherPriceAt);
    const series = [
      { id: "tr", label: nameOf("TR"), color: "#efefef", values: trSeries },
      { id: "other", label: otherName, color: "#9c9c9c", dash: true, values: otherSeries },
    ];
    compareChart.update({
      key: `compare:${other}:${state.lang}`,
      stepCount,
      stepMinutes: day.meta.stepMinutes,
      cursor: step,
      timeLabel: (i) => fmt.clock.format(timeOf(i)),
      axisNumber: fmt.axis,
      tableWord: t.table,
      chartWord: t.chartWord,
      timeHeader: t.timeLabel,
      title: t.chartCompare(otherName),
      unit: "€/MWh",
      format: (v) => `${fmt.price.format(v)} €/MWh`,
      series,
      legend: series,
      noteAt: other ? null : () => t.avgPriceNote,
      empty: trSeries.some((v) => v != null) || otherSeries.some((v) => v != null) ? null : t.noPrice,
    });
    $("compare-note").textContent = t.trSolarNote;
  }

  // Gün seçici: dizindeki günler (en yenisi üstte) ve önceki/sonraki düğmeleri. Gün değişince sayfa o
  // günün adresiyle yeniden açılır; en yeni gün için adres parametresiz kalır.
  function goToDay(date) {
    const url = new URL(location.href);
    if (date === index.latest) url.searchParams.delete("day");
    else url.searchParams.set("day", date);
    location.href = url.toString();
  }
  function renderDayPicker() {
    if (!index || !loaded.date) return;
    $("daypick").hidden = false;
    $("when").hidden = true;
    const select = $("day-select");
    select.replaceChildren();
    for (const date of [...index.days].reverse()) {
      const option = make("option", "", fmt.date.format(Date.parse(`${date}T09:00:00Z`)));
      option.value = date;
      option.selected = date === loaded.date;
      select.append(option);
    }
    const at = index.days.indexOf(loaded.date);
    select.setAttribute("aria-label", fmt.t.dayLabel);
    $("day-prev").disabled = at <= 0;
    $("day-next").disabled = at >= index.days.length - 1;
    $("day-prev").setAttribute("aria-label", fmt.t.prevDay);
    $("day-next").setAttribute("aria-label", fmt.t.nextDay);
  }
  if (index && loaded.date) {
    const step = (delta) => goToDay(index.days[index.days.indexOf(loaded.date) + delta]);
    $("day-select").addEventListener("change", () => goToDay($("day-select").value));
    $("day-prev").addEventListener("click", () => step(-1));
    $("day-next").addEventListener("click", () => step(1));
  }
  // En yeni gün izlenirken beş dakikada bir dizine bakılır; yeni veri geldiyse görünüm saklanıp sayfa yenilenir.
  if (loaded.following) {
    setInterval(async () => {
      const fresh = await loadIndex();
      const state = store.get();
      if (!fresh || fresh.updatedAt === index.updatedAt || state.playing) return;
      try {
        // Kullanıcı saati kendisi değiştirmediyse yenilenen sayfa yeni "son veri" anında açılır.
        const view = { date: loaded.date, step: state.step === initialStep ? null : state.step, selected: state.selected, view: state.view, mode: state.mode };
        sessionStorage.setItem("restore", JSON.stringify(view));
      } catch {
        // depolama kapalıysa görünüm sıfırlanır, veri yine yenilenir
      }
      location.reload();
    }, 5 * 60000);
  }

  // --- Gün özeti çizelgesi ---
  // Şeritler seçili ülkeyi, ülke seçili değilse tüm ülkeleri gösterir (fareyle üzerine gelmek değiştirmez).
  const timeline = createTimeline($("timeline"), { onScrub });
  const INK = "#efefef";
  const timelineCache = new Map();
  function timelineLanes(id) {
    const cacheKey = `${id}:${fmt.lang}`;
    if (timelineCache.has(cacheKey)) return timelineCache.get(cacheKey);
    const { t } = fmt;
    const data = daySeries(id);
    // Günün sonuna kadar süren olayın bitişi ertesi günün 00:00'ı değil, 24:00 olarak yazılır.
    const span = (event) => `${fmt.clock.format(timeOf(event.from))}–${event.to + 1 >= stepCount ? "24:00" : fmt.clock.format(timeOf(event.to + 1))}`;
    const gw = (v) => `${fmt.gw.format(v / 1000)} GW`;
    const eur = (v) => `${fmt.price.format(v)} €/MWh`;
    const arrow = { high: "▲", low: "▼" };
    // Kutuya sığmayan yazının kısa biçimleri, uzundan kısaya: ok + değer ve birim, ok + sayı, yalnızca ok.
    const shortsOf = (mark, formatted) => [...new Set([`${mark} ${formatted}`, `${mark} ${formatted.split(" ")[0]}`, mark])];
    // Bir serinin günlük tepe/dip olayları; names: { high, low } kutu yazıları.
    const marked = (values, names, format, options) =>
      dayExtremes(values, options).map((event) => ({
        ...event,
        text: `${arrow[event.kind]} ${names[event.kind]} · ${format(event.value)}`,
        shorts: shortsOf(arrow[event.kind], format(event.value)),
        detail: `${names[event.kind]}: ${format(event.value)} · ${span(event)}`,
      }));
    // Süren günde, şeridin son verisinden şimdiye kadarki kısım "veri bekleniyor" olarak taranır.
    const nowStep = day.meta.partial ? Math.min(stepCount - 1, Math.floor((Date.now() - startMs) / stepMs)) : null;
    // Ülke seçili değilken şeritler Türkiye hariç değeri de verir: soluk ikinci çizgi ve değerin altında satır.
    const both = !id && hasTR;
    const ex = both ? daySeries(EX_TR) : null;
    const lane = (laneId, label, color, values, events, format, { noteAt, alt, altFormat = format, ...extra } = {}) => {
      const last = values.findLastIndex((v) => v != null);
      const pending = nowStep != null && last >= 0 && last < nowStep ? { from: last + 1, to: nowStep } : null;
      return {
        id: laneId, label, color, values, events, empty: t.noData, pending,
        // Fareyle gelinen boşluğun nedeni: eksik ülke verisi ya da henüz yayımlanmamış veri.
        noteAt: (step) => noteAt?.(step) ?? (pending && step >= pending.from && step <= pending.to ? t.pendingData : null),
        valueText: (step) => (values[step] == null ? "—" : format(values[step])),
        alt: alt || null,
        altText: alt ? (step) => `${t.withoutTR}: ${alt[step] == null ? "—" : altFormat(alt[step])}` : null,
        ...extra,
      };
    };

    // Fiyat: seçili ülke ya da ortanca
    const priced = zoneIds.filter(hasPrice);
    // Ülke seçili değilken talebe göre ağırlıklı ortalama fiyat
    const priceValues = id ? stepList.map((i) => priceOf(id, i)) : stepList.map((i) => weightedPrice(zoneIds, i));
    const priceAlt = both ? stepList.map((i) => weightedPrice(listOf(EX_TR), i)) : null;
    // Fiyat farkı: her adımda en pahalı ile en ucuz ülke
    const ends = stepList.map((i) => {
      const here = priced.map((z) => ({ zone: z, value: priceOf(z, i) })).filter((p) => p.value != null).sort((a, b) => a.value - b.value);
      return here.length >= 2 ? { low: here[0], high: here[here.length - 1] } : null;
    });
    const spread = ends.map((e) => (e ? Math.round((e.high.value - e.low.value) * 100) / 100 : null));
    const spreadAlt = both
      ? stepList.map((i) => {
          const here = priced.filter((z) => z !== "TR").map((z) => priceOf(z, i)).filter((v) => v != null);
          return here.length >= 2 ? Math.round((Math.max(...here) - Math.min(...here)) * 100) / 100 : null;
        })
      : null;
    const gapEvents = dayExtremes(spread, { low: false }).map((event) => {
      const at = ends[event.peak];
      return {
        ...event,
        text: `▲ ${t.evGap} · ${eur(event.value)}`,
        shorts: shortsOf("▲", eur(event.value)),
        detail: `${t.laneSpread}: ${eur(event.value)} · ${span(event)} · ${t.cheapest} ${nameOf(at.low.zone)} ${fmt.price.format(at.low.value)}, ${t.priciest} ${nameOf(at.high.zone)} ${fmt.price.format(at.high.value)}`,
      };
    });
    const sourceAt = (sourceId) => SOURCES.findIndex((s) => s.id === sourceId);
    const wind = data.generation[sourceAt("wind")].values;
    const solar = data.generation[sourceAt("solar")].values;
    const solarMax = Math.max(0, ...solar.filter((v) => v != null));
    // Sınır akışı: seçili ülke, seçili yoksa Türkiye
    const tradeZone = id || "TR";
    const net = day.zones[tradeZone]?.trade?.net || [];
    const tradeEvents = directions(net).map((event) => {
      const word = event.kind === "import" ? t.importWord : t.exportWord;
      const amount = `${fmt.mw.format(Math.abs(event.value))} MW`;
      return { ...event, text: `${word} · ${t.average} ${amount}`, shorts: [`${word} · ${amount}`, amount], detail: `${nameOf(tradeZone)} ${word}: ${t.average} ${amount} · ${span(event)}` };
    });

    const lanes = [
      lane("price", id ? t.priceWord : t.avgPrice, INK, priceValues, marked(priceValues, { high: t.evPeak, low: t.evLow }, eur), eur, { empty: t.noPrice, fitEvents: true, alt: priceAlt, altFormat: (v) => fmt.price.format(v) }),
      lane("spread", t.laneSpread, INK, spread, gapEvents, eur, { zeroBased: true, empty: t.noPrice, fitEvents: true, alt: spreadAlt, altFormat: (v) => fmt.price.format(v) }),
      lane("wind", sourceName(SOURCES[sourceAt("wind")]), SOURCES[sourceAt("wind")].color, wind, marked(wind, { high: t.evPeak, low: t.evDip }, gw), gw, { noteAt: data.notes.wind, fitEvents: true, alt: ex?.generation[sourceAt("wind")].values }),
      lane("solar", sourceName(SOURCES[sourceAt("solar")]), SOURCES[sourceAt("solar")].color, solar, solarMax > 0 ? marked(solar, { high: t.evPeak }, gw, { low: false }) : [], gw, { zeroBased: true, noteAt: data.notes.solar, fitEvents: true, alt: ex?.generation[sourceAt("solar")].values }),
      lane("demand", t.demand, INK, data.demand, marked(data.demand, { high: t.evHigh, low: t.evLow }, gw), gw, { noteAt: data.notes.demand, fitEvents: true, alt: ex?.demand }),
      lane("trade", `${t.laneTrade} · ${nameOf(tradeZone)}`, INK, net, tradeEvents, (v) => `${fmt.mw.format(Math.abs(v))} MW ${v > 0 ? t.importWord : v < 0 ? t.exportWord : ""}`.trim(), { zeroBased: true }),
    ];

    // Türkiye şeritleri: fiyat, talep, üretim, rüzgâr ve güneş için günün tepe ve dip anları. Türkiye seçiliyken
    // yukarıdaki şeritler zaten Türkiye'yi gösterdiği için eklenmez.
    const tr = day.zones.TR;
    if (tr?.generation && id !== "TR") {
      const trName = nameOf("TR");
      const trPrice = stepList.map((i) => priceOf("TR", i));
      const lira = tr.price?.try || [];
      // Fiyat olaylarının ayrıntısında TL karşılığı da yazılır.
      const priceEvents = marked(trPrice, { high: t.evPeak, low: t.evLow }, eur).map((event) => ({
        ...event,
        detail: lira[event.peak] == null ? event.detail : `${event.detail} · ${fmt.mw.format(lira[event.peak])} TL/MWh`,
      }));
      const trTotal = stepList.map((i) => {
        const values = SOURCES.map((s) => tr.generation[s.id][i]);
        return values.some((v) => v == null) ? null : values.reduce((a, b) => a + b, 0);
      });
      const trWind = tr.generation.wind;
      const trSolar = tr.generation.solar;
      const trSolarMax = Math.max(0, ...trSolar.filter((v) => v != null));
      // Şeritler "Türkiye" başlığı altında durduğu için adlarda ülke tekrar yazılmaz.
      const named = (word) => word;
      lanes.push(
        lane("tr-price", named(t.priceWord), INK, trPrice, priceEvents, eur, { empty: t.noPrice, fitEvents: true, group: trName }),
        lane("tr-demand", named(t.demand), INK, tr.demand || [], marked(tr.demand || [], { high: t.evHigh, low: t.evLow }, gw), gw, { fitEvents: true }),
        lane("tr-generation", named(t.generation), INK, trTotal, marked(trTotal, { high: t.evHigh, low: t.evLow }, gw), gw, { fitEvents: true }),
        lane("tr-wind", named(sourceName(SOURCES[sourceAt("wind")])), SOURCES[sourceAt("wind")].color, trWind, marked(trWind, { high: t.evPeak, low: t.evDip }, gw), gw, { fitEvents: true }),
        lane("tr-solar", named(sourceName(SOURCES[sourceAt("solar")])), SOURCES[sourceAt("solar")].color, trSolar, trSolarMax > 0 ? marked(trSolar, { high: t.evPeak }, gw, { low: false }) : [], gw, { zeroBased: true, fitEvents: true }),
      );
    }
    timelineCache.set(cacheKey, lanes);
    return lanes;
  }

  function renderTimeline(state) {
    $("timeline-title").textContent = `${fmt.t.timelineTitle} · ${state.selected ? nameOf(state.selected) : fmt.t.allZones(zoneIds.filter((z) => day.zones[z]).length)}`;
    timeline.update({
      key: `${state.selected}:${state.lang}`,
      stepCount,
      cursor: state.step,
      timeLabel: (step) => fmt.clock.format(timeOf(step)),
      lanes: timelineLanes(state.selected),
    });
  }

  function renderAll(state) {
    if (!fmt || fmt.lang !== state.lang) {
      fmt = formatters(state.lang);
      renderDayPicker();
    }
    renderChrome(state);
    renderTime(state);
    renderMap(state);
    renderPanel(state);
    renderCompare(state);
    renderCharts(state);
    renderTimeline(state);
    if (state.view === "table") renderTable(state);
    renderTooltip(state);
  }

  $("lang").addEventListener("click", () => {
    const lang = store.get().lang === "tr" ? "en" : "tr";
    try {
      localStorage.setItem("lang", lang);
    } catch {
      // depolama kapalıysa seçim yalnızca bu oturumda geçerli olur
    }
    store.set({ lang });
  });
  $("mode-generation").addEventListener("click", () => store.set({ mode: "generation" }));
  $("mode-price").addEventListener("click", () => store.set({ mode: "price" }));
  // Kısıtlı fiyatlar: parola doğruysa oturuma kaydedilir ve sayfa aynı görünümle yeniden açılır (bütün
  // ortalamalar, renk ölçeği ve grafikler kısıtlı fiyatlarla baştan kurulsun diye).
  const reopen = () => {
    const state = store.get();
    try {
      sessionStorage.setItem("restore", JSON.stringify({ date: loaded.date, step: state.step, selected: state.selected, view: state.view, mode: state.mode }));
    } catch {
      // depolama kapalıysa görünüm sıfırlanır
    }
    location.reload();
  };
  $("lock-open").addEventListener("click", () => {
    if (lockedStatus === "open") {
      forgetPassword();
      return void reopen();
    }
    $("lock-form").hidden = !$("lock-form").hidden;
    if (!$("lock-form").hidden) $("lock-input").focus();
  });
  $("lock-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = $("lock-input").value;
    if (!password || !lockedBox) return;
    const status = $("lock-status");
    status.dataset.busy = "1";
    status.textContent = fmt.t.lockedChecking;
    try {
      await decrypt(lockedBox, password);
      savePassword(password);
      reopen();
    } catch {
      status.textContent = fmt.t.lockedWrong;
      delete status.dataset.busy;
      $("lock-input").select();
    }
  });
  $("view-map").addEventListener("click", () => store.set({ view: "map" }));
  $("view-table").addEventListener("click", () => store.set({ view: "table", hover: null }));

  // Zaman kaydırıcı ve oynatma: her 250 ms'de bir adım (15 dakika) ilerler, gün sonunda durur.
  const slider = $("time");
  slider.max = String(stepCount - 1);
  // Saat işaretleri kaydırıcı topuzunun gerçek konumuna göre yerleşir (topuz 16 px varsayılır).
  for (const hour of [0, 6, 12, 18, 24]) {
    const fraction = (hour * 60) / day.meta.stepMinutes / (stepCount - 1);
    const tick = make("span", hour === 0 ? "first" : hour === 24 ? "last" : "", `${String(hour).padStart(2, "0")}:00`);
    tick.style.setProperty("left", `calc(8px + (100% - 16px) * ${fraction.toFixed(4)})`);
    $("ticks").append(tick);
  }
  slider.addEventListener("input", () => store.set({ step: Number(slider.value), playing: false }));
  $("play").addEventListener("click", () => {
    const { playing, step } = store.get();
    store.set(playing ? { playing: false } : { playing: true, step: step >= stepCount - 1 ? 0 : step });
  });
  let timer = null;
  function tick() {
    const { step } = store.get();
    store.set(step >= stepCount - 1 ? { playing: false } : { step: step + 1 });
  }

  store.subscribe((state) => {
    if (state.playing && !timer) timer = setInterval(tick, 250);
    if (!state.playing && timer) {
      clearInterval(timer);
      timer = null;
    }
    renderAll(state);
    if (state.view === "map" && $("map").childElementCount === 0) map.layout();
  });
  new ResizeObserver(() => map.layout()).observe($("map"));
  renderAll(store.get());
  map.layout();
}

init().catch((error) => {
  const box = $("error");
  box.hidden = false;
  box.textContent = `Sayfa yüklenemedi / Page failed to load: ${error.message}`;
});
