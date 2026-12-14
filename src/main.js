import "./style.css";
import { SOURCES, TEXT } from "./config.js";
import { createStore } from "./state.js";
import { createMap } from "./map.js";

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

async function init() {
  const [geo, day] = await Promise.all([loadJson("geo/countries.json"), loadJson("data/sample-day.json")]);
  const zoneIds = geo.zones.features.map((f) => f.properties.id).filter((id) => day.zones[id]);
  const noonStep = Math.round((12 * 60) / day.meta.stepMinutes);
  const store = createStore({ lang: initialLang(), step: noonStep, hover: null, selected: null, view: "map" });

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
      when: new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }),
    };
  }

  const mixCache = new Map();
  function mixOf(id, step) {
    const key = `${id}:${step}`;
    if (!mixCache.has(key)) {
      const ids = id ? [id] : zoneIds;
      const values = SOURCES.map((s) => ids.reduce((sum, z) => sum + (day.zones[z].generation[s.id][step] || 0), 0));
      mixCache.set(key, { values, total: values.reduce((a, b) => a + b, 0) });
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
    const moment = new Date(`${day.meta.date}T00:00:00Z`).getTime() + state.step * day.meta.stepMinutes * 60000;
    $("when").textContent = `${fmt.when.format(moment)} UTC`;
    $("view-map").textContent = t.map;
    $("view-table").textContent = t.table;
    $("view-map").setAttribute("aria-pressed", String(state.view === "map"));
    $("view-table").setAttribute("aria-pressed", String(state.view === "table"));
    $("lang").textContent = t.langButton;
    $("lang").setAttribute("aria-label", t.langLabel);
    $("map").setAttribute("aria-label", t.mapLabel);
    $("mix-title").textContent = t.mix;
    $("hint").textContent = t.hint;
    $("footer").textContent = t.footer;
    $("map-wrap").hidden = state.view !== "map";
    $("table-wrap").hidden = state.view !== "table";

    const legend = $("legend");
    legend.replaceChildren(make("span", "legend-title", t.legend));
    for (const source of SOURCES) {
      const item = make("span", "legend-item");
      item.append(swatch(source.color), make("span", "", sourceName(source)));
      legend.append(item);
    }
  }

  function renderMap(state) {
    map.render({
      hover: state.hover,
      selected: state.selected,
      mixOf: (id) => mixOf(id, state.step),
      labelOf: (id) => fmt.gw.format(mixOf(id, state.step).total / 1000),
      ariaOf: (id) => `${nameOf(id)}: ${fmt.gw.format(mixOf(id, state.step).total / 1000)} GW`,
    });
  }

  // Sağ panel: seçili ülke, yoksa üzerine gelinen ülke, yoksa tüm ülkelerin toplamı.
  function renderPanel(state) {
    const id = state.selected || state.hover;
    const mix = mixOf(id, state.step);
    $("mix-scope").textContent = id ? nameOf(id) : `${fmt.t.total} · ${fmt.t.allZones(zoneIds.length)}`;
    $("mix-total").textContent = fmt.gw.format(mix.total / 1000);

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
      row.append(swatch(source.color), make("span", "mix-name", sourceName(source)), make("span", "mix-value", `${fmt.mw.format(value)} MW`));
      list.append(row);
    });
    bar.setAttribute("aria-label", summary.join("; "));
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
      .sort((a, b) => b.mix.total - a.mix.total);
    for (const { id, mix } of rows) {
      const tr = make("tr");
      tr.append(make("th", "", nameOf(id)), make("td", "num", fmt.mw.format(mix.total)));
      for (const value of mix.values) tr.append(make("td", "num", fmt.mw.format(value)));
      tbody.append(tr);
    }
    table.replaceChildren(thead, tbody);
  }

  function renderAll(state) {
    if (!fmt || fmt.lang !== state.lang) fmt = formatters(state.lang);
    renderChrome(state);
    renderMap(state);
    renderPanel(state);
    renderTable(state);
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

  store.subscribe((state) => {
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
