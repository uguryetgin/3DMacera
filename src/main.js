import "./style.css";
import { SOURCES, TEXT } from "./config.js";
import { createStore } from "./state.js";
import { createMap } from "./map.js";
import { nightPolygon } from "./sun.js";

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
async function loadDay() {
  const wanted = new URLSearchParams(location.search).get("day");
  let index = null;
  if (wanted !== "sample") index = await loadJson("data/index.json").catch(() => null);
  const date = index && (index.days.includes(wanted) ? wanted : index.latest);
  return loadJson(date ? `data/days/${date}.json` : "data/sample-day.json");
}

async function init() {
  const [geo, day] = await Promise.all([loadJson("geo/countries.json"), loadDay()]);
  const zoneIds = geo.zones.features.map((f) => f.properties.id);
  // Dosya bir günü kapsar; adımlar başlangıç anından itibaren sayılır ve dönemin başını gösterir.
  const startMs = Date.parse(day.meta.start);
  const stepMs = day.meta.stepMinutes * 60000;
  const stepCount = Math.round((24 * 60) / day.meta.stepMinutes);
  const timeOf = (step) => startMs + step * stepMs;
  const noonStep = Math.min(stepCount - 1, Math.round((12 * 60) / day.meta.stepMinutes));
  const store = createStore({
    lang: initialLang(), step: noonStep, hover: null, selected: null, view: "map", playing: false,
  });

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
      clock: new Intl.DateTimeFormat(lang, {
        hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: day.meta.timezone,
      }),
      stamp: new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: day.meta.timezone }),
    };
  }

  const mixCache = new Map();
  function mixOf(id, step) {
    const key = `${id}:${step}`;
    if (!mixCache.has(key)) {
      // Değeri olmayan ülke ya da adım sıfır sayılmaz; "missing" olarak işaretlenir.
      const ids = (id ? [id] : zoneIds).filter((z) => day.zones[z]?.generation[SOURCES[0].id][step] != null);
      const values = SOURCES.map((s) => ids.reduce((sum, z) => sum + day.zones[z].generation[s.id][step], 0));
      mixCache.set(key, { values, total: values.reduce((a, b) => a + b, 0), count: ids.length, missing: ids.length === 0 });
    }
    return mixCache.get(key);
  }
  const nameOf = (id) => fmt.region.of(id) || id;
  const sourceName = (source) => source[fmt.lang];

  const tooltip = $("tooltip");
  const map = createMap($("map"), geo, SOURCES, {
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

  function renderChrome(state) {
    const { t } = fmt;
    document.documentElement.lang = state.lang;
    document.title = t.title;
    $("title").textContent = t.title;
    $("sample-badge").textContent = t.sample;
    $("sample-badge").hidden = !day.meta.sample;
    $("time-zone").textContent = t.timeZone;
    $("time").setAttribute("aria-label", t.timeLabel);
    $("view-map").textContent = t.map;
    $("view-table").textContent = t.table;
    $("view-map").setAttribute("aria-pressed", String(state.view === "map"));
    $("view-table").setAttribute("aria-pressed", String(state.view === "table"));
    $("lang").textContent = t.langButton;
    $("lang").setAttribute("aria-label", t.langLabel);
    $("map").setAttribute("aria-label", t.mapLabel);
    $("mix-title").textContent = t.mix;
    $("hint").textContent = t.hint;
    renderFooter();
    $("map-wrap").hidden = state.view !== "map";
    $("table-wrap").hidden = state.view !== "table";

    const legend = $("legend");
    legend.replaceChildren(make("span", "legend-title", t.legend));
    for (const source of SOURCES) {
      const item = make("span", "legend-item");
      item.append(swatch(source.color), make("span", "", sourceName(source)));
      legend.append(item);
    }
    const night = make("span", "legend-item");
    night.append(make("span", "swatch swatch-night"), make("span", "", t.night));
    const line = make("span", "legend-item");
    line.append(make("span", "line-key"), make("span", "", t.terminator));
    legend.append(night, line);
    if (zoneIds.some((id) => mixOf(id, state.step).missing)) {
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
    if (day.meta.sample) return void footer.append(`${t.boundaries}. ${t.sampleNote}`);
    for (const source of day.meta.attribution || []) {
      footer.append(`${t.dataFrom}: `, link(source.name, source.url), ", ", link(source.license, source.licenseUrl), `; ${t.changes}. `);
    }
    if (day.meta.collectedAt) footer.append(`${t.collected}: ${fmt.stamp.format(Date.parse(day.meta.collectedAt))}. `);
    footer.append(`${t.boundaries}.`);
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
    $("panel").setAttribute("aria-live", state.playing ? "off" : "polite");
  }

  function renderMap(state) {
    map.render({
      hover: state.hover,
      selected: state.selected,
      night: nightPolygon(timeOf(state.step)),
      mixOf: (id) => mixOf(id, state.step),
      labelOf: (id) => {
        const mix = mixOf(id, state.step);
        return mix.missing ? fmt.t.noData : fmt.gw.format(mix.total / 1000);
      },
      ariaOf: (id) => {
        const mix = mixOf(id, state.step);
        return `${nameOf(id)}: ${mix.missing ? fmt.t.noData : `${fmt.gw.format(mix.total / 1000)} GW`}`;
      },
    });
  }

  // Sağ panel: seçili ülke, yoksa üzerine gelinen ülke, yoksa tüm ülkelerin toplamı.
  function renderPanel(state) {
    const id = state.selected || state.hover;
    const mix = mixOf(id, state.step);
    $("mix-scope").textContent = id ? nameOf(id) : `${fmt.t.total} · ${fmt.t.allZones(mix.count)}`;
    $("mix-total").textContent = mix.missing ? "—" : fmt.gw.format(mix.total / 1000);

    const bar = $("mix-bar");
    const list = $("mix-list");
    bar.replaceChildren();
    list.replaceChildren();
    const summary = [];
    SOURCES.forEach((source, i) => {
      const value = mix.values[i];
      const share = mix.total > 0 ? value / mix.total : 0;
      const text = `${sourceName(source)}: ${fmt.mw.format(value)} MW (${fmt.pct.format(share)})`;
      summary.push(text);
      if (value > 0) {
        const block = make("span", "seg");
        block.append(make("span", "", fmt.pct.format(share)));
        block.style.setProperty("flex-grow", String(value));
        block.style.setProperty("background-color", source.color);
        block.style.setProperty("color", source.ink);
        block.title = text;
        bar.append(block);
      }
      const row = make("li", value > 0 ? "" : "is-zero");
      const shown = mix.missing ? "—" : `${fmt.mw.format(value)} MW`;
      row.append(swatch(source.color), make("span", "mix-name", sourceName(source)), make("span", "mix-value", shown));
      list.append(row);
    });
    bar.setAttribute("aria-label", mix.missing ? fmt.t.noData : summary.join("; "));
    // Pay yazısı yalnızca bloğa rahatça sığıyorsa kalır; sığmayan değer listede ve tabloda durur.
    for (const block of bar.children) {
      const text = block.firstElementChild;
      if (text && text.offsetWidth + 12 > block.clientWidth) text.remove();
    }
  }

  // Tablo görünümü: haritadaki her değere fare gerekmeden ulaşılır.
  function renderTable(state) {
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

  function renderAll(state) {
    if (!fmt || fmt.lang !== state.lang) fmt = formatters(state.lang);
    renderChrome(state);
    renderTime(state);
    renderMap(state);
    renderPanel(state);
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
