// Küçük bir zaman serisi grafiği (SVG): çizgiler ya da yığılmış alanlar, seçili an imleci,
// üzerine gelince tüm serilerin değerini gösteren kutu ve grafiğin tablo karşılığı.
// Dış kütüphane kullanmaz.

const NS = "http://www.w3.org/2000/svg";
const HEIGHT = 136;
const MARGIN = { top: 6, right: 8, bottom: 18, left: 42 };

function svgNode(name, attrs, parent) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs || {})) element.setAttribute(key, value);
  if (parent) parent.appendChild(element);
  return element;
}

function htmlNode(tag, className, text, parent) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  if (parent) parent.appendChild(element);
  return element;
}

// Eksen için "temiz" adım: 1, 2, 2.5 ya da 5'in onluk katları.
export function niceStep(span, count) {
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((step) => step >= raw);
}

// values içindeki null'ları atlayarak ardışık dolu parçaların [başlangıç, bitiş] aralıklarını verir.
function runs(isFilled, length) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= length; i++) {
    const filled = i < length && isFilled(i);
    if (filled && start < 0) start = i;
    if (!filled && start >= 0) {
      out.push([start, i - 1]);
      start = -1;
    }
  }
  return out;
}

export function createChart(container, { onScrub }) {
  const figure = htmlNode("figure", "chart", undefined, container);
  const caption = htmlNode("figcaption", "", undefined, figure);
  const title = htmlNode("span", "chart-title", "", caption);
  const unit = htmlNode("span", "chart-unit", "", caption);
  const toggle = htmlNode("button", "chart-toggle", "", caption);
  toggle.type = "button";
  const legend = htmlNode("div", "chart-legend", undefined, figure);
  const body = htmlNode("div", "chart-body", undefined, figure);
  const svg = svgNode("svg", { role: "img" }, body);
  const tip = htmlNode("div", "chart-tip", undefined, body);
  tip.hidden = true;
  const tableWrap = htmlNode("div", "chart-table", undefined, figure);
  tableWrap.hidden = true;
  const empty = htmlNode("p", "chart-empty", "", figure);

  let model = null;
  let builtKey = null;
  let scale = null; // { x(step), y(value), stepAt(clientX) }
  let cursorLine = null;
  let hoverLine = null;
  let showTable = false;

  toggle.addEventListener("click", () => {
    showTable = !showTable;
    builtKey = null;
    if (model) update(model);
  });

  function build() {
    const width = Math.max(120, body.clientWidth);
    const plotW = width - MARGIN.left - MARGIN.right;
    const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${width} ${HEIGHT}`);
    svg.setAttribute("width", width);
    svg.setAttribute("height", HEIGHT);
    svg.setAttribute("aria-label", model.title);

    // Yığılmış grafikte seriler sondan başa üst üste konur: ilk seri en üstte kalır (haritadaki sıra).
    const n = model.stepCount;
    const layers = [];
    if (model.stacked) {
      // Boş bir seri, diğer yayımlanmış üretim alanlarını gizlememeli.
      const base = new Array(n).fill(0);
      for (const series of [...model.series].reverse()) {
        const low = base.slice();
        const complete = (i) => Number.isFinite(series.values[i]);
        for (let i = 0; i < n; i++) if (complete(i)) base[i] += series.values[i];
        layers.push({ series, low, high: base.slice(), filled: complete });
      }
    } else {
      for (const series of model.series) {
        layers.push({ series, low: null, high: series.values, filled: (i) => series.values[i] != null });
      }
    }
    // Üst çizgiler: yığılmış alanın üzerine ayrı çizgi olarak çizilen seriler (ör. Türkiye hariç toplam).
    for (const series of model.overlay || []) {
      layers.push({ series, low: null, high: series.values, filled: (i) => series.values[i] != null, overlay: true });
    }
    let min = 0;
    let max = 0;
    for (const layer of layers) {
      for (let i = 0; i < n; i++) {
        if (!layer.filled(i)) continue;
        min = Math.min(min, layer.high[i]);
        max = Math.max(max, layer.high[i]);
      }
    }
    if (max === min) max = min + 1;
    const step = niceStep(max - min, 3);
    const top = Math.ceil(max / step) * step;
    const bottom = Math.floor(min / step) * step;
    // Güç grafiklerinde büyük değerler GW olarak yazılır; başka birim verilmişse (ör. fiyat) aynen kullanılır.
    const useGW = !model.unit && Math.max(Math.abs(top), Math.abs(bottom)) >= 10000;
    unit.textContent = model.unit || (useGW ? "GW" : "MW");

    // Yatay eksen günün tamamını kapsar: n adım, her değer kendi döneminin başında durur.
    const x = (i) => MARGIN.left + (i / n) * plotW;
    const y = (v) => MARGIN.top + plotH - ((v - bottom) / (top - bottom)) * plotH;
    scale = {
      x,
      stepAt(clientX) {
        const rect = svg.getBoundingClientRect();
        const ratio = (clientX - rect.left - MARGIN.left) / plotW;
        return Math.max(0, Math.min(n - 1, Math.round(ratio * n)));
      },
    };

    // Yatay ızgara ve eksen değerleri
    for (let v = bottom; v <= top + step / 2; v += step) {
      svgNode("line", { class: v === 0 ? "chart-zero" : "chart-grid", x1: MARGIN.left, x2: width - MARGIN.right, y1: y(v), y2: y(v) }, svg);
      const label = svgNode("text", { class: "chart-tick", x: MARGIN.left - 5, y: y(v), "text-anchor": "end", "dominant-baseline": "central" }, svg);
      label.textContent = model.axisNumber.format(useGW ? v / 1000 : v);
    }
    // Saat işaretleri
    for (const hour of [0, 6, 12, 18, 24]) {
      const at = (hour * 60) / model.stepMinutes;
      const label = svgNode("text", { class: "chart-tick", x: x(at), y: HEIGHT - 4, "text-anchor": hour === 0 ? "start" : hour === 24 ? "end" : "middle" }, svg);
      label.textContent = String(hour).padStart(2, "0");
    }

    for (const layer of layers) {
      const { series } = layer;
      for (const [from, to] of runs(layer.filled, n)) {
        const upper = [];
        for (let i = from; i <= to; i++) upper.push(`${x(i).toFixed(1)},${y(layer.high[i]).toFixed(1)}`);
        const banded = model.stacked && !layer.overlay;
        if (banded || series.area) {
          const lower = [];
          for (let i = to; i >= from; i--) lower.push(`${x(i).toFixed(1)},${y(layer.low ? layer.low[i] : 0).toFixed(1)}`);
          svgNode("path", { class: banded ? "chart-band" : "chart-wash", d: `M${upper.join("L")}L${lower.join("L")}Z`, fill: series.color }, svg);
        }
        const line = svgNode("path", { class: banded ? "chart-edge" : "chart-line", d: `M${upper.join("L")}`, stroke: series.color }, svg);
        if (series.dash) line.setAttribute("stroke-dasharray", "5 4");
      }
    }

    hoverLine = svgNode("line", { class: "chart-hover", y1: MARGIN.top, y2: MARGIN.top + plotH }, svg);
    hoverLine.setAttribute("visibility", "hidden");
    cursorLine = svgNode("line", { class: "chart-cursor", y1: MARGIN.top, y2: MARGIN.top + plotH }, svg);

    // Fare: üzerine gelince değer kutusu, basınca ya da sürükleyince seçili an değişir.
    const hit = svgNode("rect", { class: "chart-hit", x: MARGIN.left, y: 0, width: plotW, height: HEIGHT - MARGIN.bottom }, svg);
    hit.addEventListener("pointermove", (event) => {
      const at = scale.stepAt(event.clientX);
      showTip(at, width);
      if (event.buttons === 1) onScrub(at);
    });
    hit.addEventListener("pointerdown", (event) => {
      hit.setPointerCapture(event.pointerId);
      onScrub(scale.stepAt(event.clientX));
    });
    hit.addEventListener("pointerleave", () => {
      tip.hidden = true;
      hoverLine.setAttribute("visibility", "hidden");
    });
  }

  // Değer kutusu: saat, sonra her seri için önce değer, sonra ad.
  const allSeries = () => [...model.series, ...(model.overlay || [])];

  function showTip(at, width) {
    hoverLine.setAttribute("x1", scale.x(at));
    hoverLine.setAttribute("x2", scale.x(at));
    hoverLine.setAttribute("visibility", "visible");
    tip.replaceChildren(htmlNode("p", "tip-title", model.timeLabel(at)));
    for (const series of allSeries()) {
      const row = htmlNode("p", "tip-row", undefined, tip);
      const key = htmlNode("span", series.dash ? "key key-dash" : "key", undefined, row);
      key.style.setProperty("color", series.color);
      htmlNode("span", "tip-value", series.values[at] == null ? "—" : model.format(series.values[at]), row);
      htmlNode("span", "tip-name", series.label, row);
    }
    // Çizgisi olmayan ek değerler (ör. Türkiye hariç toplamlar) ayrı satırlarda
    for (const extra of model.tipExtra?.(at) || []) {
      const row = htmlNode("p", "tip-row tip-extra", undefined, tip);
      htmlNode("span", "key key-none", undefined, row);
      htmlNode("span", "tip-value", extra.value == null ? "—" : model.format(extra.value), row);
      htmlNode("span", "tip-name", extra.label, row);
    }
    // Boşluğun nedeni (ör. bir ülkenin verisi eksik) değerlerin altında yazılır.
    const note = model.noteAt?.(at);
    if (note) htmlNode("p", "tip-note", note, tip);
    tip.hidden = false;
    const onLeft = scale.x(at) > width / 2;
    tip.style.setProperty("left", onLeft ? "auto" : `${scale.x(at) + 10}px`);
    tip.style.setProperty("right", onLeft ? `${width - scale.x(at) + 10}px` : "auto");
  }

  function buildTable() {
    const table = htmlNode("table");
    const head = htmlNode("tr", "", undefined, htmlNode("thead", "", undefined, table));
    htmlNode("th", "", model.timeHeader, head);
    for (const series of allSeries()) htmlNode("th", "num", series.label, head);
    const rows = htmlNode("tbody", "", undefined, table);
    for (let i = 0; i < model.stepCount; i++) {
      const row = htmlNode("tr", "", undefined, rows);
      htmlNode("th", "", model.timeLabel(i), row);
      for (const series of allSeries()) htmlNode("td", "num", series.values[i] == null ? "—" : model.format(series.values[i]), row);
    }
    tableWrap.replaceChildren(table);
  }

  function update(next) {
    model = next;
    title.textContent = model.title;
    toggle.textContent = showTable ? model.chartWord : model.tableWord;
    const isEmpty = Boolean(model.empty);
    empty.textContent = model.empty || "";
    empty.hidden = !isEmpty;
    toggle.hidden = isEmpty;
    unit.hidden = isEmpty || showTable;
    legend.hidden = isEmpty || !model.legend;
    body.hidden = isEmpty || showTable;
    tableWrap.hidden = isEmpty || !showTable;
    if (isEmpty) return void (builtKey = null);

    const key = `${model.key}|${showTable}|${body.clientWidth}`;
    if (key !== builtKey) {
      builtKey = key;
      legend.replaceChildren();
      for (const item of model.legend || []) {
        const entry = htmlNode("span", "legend-item", undefined, legend);
        const mark = htmlNode("span", item.dash ? "key key-dash" : "key", undefined, entry);
        mark.style.setProperty("color", item.color);
        htmlNode("span", "", item.label, entry);
      }
      if (showTable) buildTable();
      else build();
    }
    if (!showTable && cursorLine) {
      cursorLine.setAttribute("x1", scale.x(model.cursor));
      cursorLine.setAttribute("x2", scale.x(model.cursor));
    }
  }

  new ResizeObserver(() => model && update(model)).observe(body);
  return { update };
}
