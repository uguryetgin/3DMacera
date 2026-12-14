// Gün özeti çizelgesi: her şerit bir büyüklüğün gün içi çizgisini ve "olay" kutularını (tepe, dip,
// ithalat/ihracat dönemi) gösterir. Yatay eksen günün tamamıdır; dikey çizgi seçili anı işaretler.
// Çizelgeye tıklamak ya da sürüklemek seçili anı değiştirir; bir kutuya tıklamak o olayın en uç anına götürür.

const NS = "http://www.w3.org/2000/svg";

function el(tag, className, text, parent) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  if (parent) parent.appendChild(element);
  return element;
}

// Değerleri 0-100 yüksekliğinde, adım sayısı genişliğinde bir çizgi yoluna çevirir (boşluklarda kesilir).
function sparkPath(values, low, high) {
  const span = high - low || 1;
  let d = "";
  let pen = false;
  values.forEach((value, i) => {
    if (value == null) return void (pen = false);
    d += `${pen ? "L" : "M"}${i + 0.5},${(94 - ((value - low) / span) * 88).toFixed(1)}`;
    pen = true;
  });
  return d;
}

export function createTimeline(container, { onScrub }) {
  const root = el("div", "timeline", undefined, container);
  const axisRow = el("div", "tl-row tl-axis", undefined, root);
  el("div", "tl-label", undefined, axisRow);
  const axisTrack = el("div", "tl-track", undefined, axisRow);
  const body = el("div", "tl-body", undefined, root);
  // Şeritlerin üstünde duran çizgiler: seçili an ve fareyle üzerine gelinen an.
  const overlay = el("div", "tl-overlay", undefined, root);
  const hoverLine = el("div", "tl-line tl-hover", undefined, overlay);
  const hoverChip = el("span", "tl-chip", "", hoverLine);
  const cursorLine = el("div", "tl-line tl-cursor", undefined, overlay);
  hoverLine.hidden = true;

  let model = null;
  let builtKey = null;
  let lanes = []; // { lane, valueCell }

  const stepAt = (clientX) => {
    const rect = axisTrack.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(model.stepCount - 1, Math.floor(ratio * model.stepCount)));
  };
  const insideTrack = (clientX) => {
    const rect = axisTrack.getBoundingClientRect();
    return clientX >= rect.left && clientX <= rect.right;
  };
  const place = (line, step) => line.style.setProperty("left", `${((step + 0.5) / model.stepCount) * 100}%`);

  root.addEventListener("pointermove", (event) => {
    if (!model || !insideTrack(event.clientX)) return void (hoverLine.hidden = true);
    const step = stepAt(event.clientX);
    hoverLine.hidden = false;
    place(hoverLine, step);
    // Fare bir şeridin boşluğundaysa saatin yanında boşluğun nedeni (eksik veri) yazılır.
    const row = event.target.closest?.(".tl-row[data-lane]");
    const note = row ? lanes[Number(row.dataset.lane)]?.lane.noteAt?.(step) : null;
    hoverChip.textContent = note ? `${model.timeLabel(step)} · ${note}` : model.timeLabel(step);
    if (event.buttons === 1) onScrub(step);
  });
  root.addEventListener("pointerleave", () => (hoverLine.hidden = true));
  root.addEventListener("pointerdown", (event) => {
    if (model && insideTrack(event.clientX) && !event.target.closest(".tl-event")) onScrub(stepAt(event.clientX));
  });

  function build() {
    axisTrack.replaceChildren();
    for (const hour of [0, 4, 8, 12, 16, 20, 24]) {
      const tick = el("span", hour === 0 ? "first" : hour === 24 ? "last" : "", `${String(hour).padStart(2, "0")}:00`, axisTrack);
      tick.style.setProperty("left", `${(hour / 24) * 100}%`);
    }
    body.replaceChildren();
    lanes = model.lanes.map((lane, index) => {
      const row = el("div", "tl-row", undefined, body);
      row.dataset.lane = String(index);
      const label = el("div", "tl-label", undefined, row);
      el("span", "tl-name", lane.label, label);
      const valueCell = el("span", "tl-value", "", label);
      const track = el("div", "tl-track", undefined, row);
      const present = (lane.values || []).filter((v) => v != null);
      if (present.length === 0) {
        el("span", "tl-empty", lane.empty || "", track);
        return { lane, valueCell };
      }
      // Çizgi: konteynerle birlikte yatayda esner, çizgi kalınlığı sabit kalır.
      const low = lane.zeroBased ? Math.min(0, ...present) : Math.min(...present);
      const high = Math.max(...present, lane.zeroBased ? 0 : -Infinity);
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", "tl-spark");
      svg.setAttribute("viewBox", `0 0 ${model.stepCount} 100`);
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      if (lane.zeroBased && low < 0) {
        const zero = document.createElementNS(NS, "line");
        const y = 94 - ((0 - low) / (high - low || 1)) * 88;
        for (const [key, value] of Object.entries({ class: "tl-zero", x1: 0, x2: model.stepCount, y1: y, y2: y })) zero.setAttribute(key, value);
        svg.appendChild(zero);
      }
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", sparkPath(lane.values, low, high));
      path.setAttribute("stroke", lane.color);
      svg.appendChild(path);
      track.appendChild(svg);

      const events = el("div", "tl-events", undefined, track);
      for (const event of lane.events) {
        const button = el("button", `tl-event is-${event.kind}`, undefined, events);
        button.type = "button";
        button.style.setProperty("left", `${(event.from / model.stepCount) * 100}%`);
        button.style.setProperty("width", `${((event.to + 1 - event.from) / model.stepCount) * 100}%`);
        const text = el("span", "tl-event-text", event.text, button);
        text.dataset.shorts = JSON.stringify(event.shorts || []);
        button.title = event.detail;
        button.setAttribute("aria-label", event.detail);
        button.addEventListener("click", () => onScrub(event.peak));
      }
      return { lane, valueCell };
    });
    // Kutuya sığmayan yazı kırpılmaz: sırayla kısa biçimlerine iner (ör. ok + değer, sonra yalnızca ok),
    // hiçbiri sığmazsa kaldırılır. Ayrıntı her durumda kutunun üzerine gelince okunur.
    const fits = (text) => text.scrollWidth <= text.parentElement.clientWidth - 8;
    for (const text of body.querySelectorAll(".tl-event-text")) {
      if (fits(text)) continue;
      const shorter = JSON.parse(text.dataset.shorts || "[]");
      const found = shorter.find((candidate) => {
        text.textContent = candidate;
        return fits(text);
      });
      if (!found) text.remove();
    }
  }

  function update(next) {
    model = next;
    if (model.key !== builtKey) {
      builtKey = model.key;
      build();
    }
    place(cursorLine, model.cursor);
    for (const { lane, valueCell } of lanes) valueCell.textContent = lane.valueText(model.cursor);
  }

  // Genişlik değişince yazıların sığıp sığmadığı yeniden ölçülür.
  new ResizeObserver(() => {
    if (!model) return;
    build();
    update(model);
  }).observe(root);
  return { update };
}
