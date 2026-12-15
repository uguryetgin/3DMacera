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
  const layouts = []; // kutu yerleşimi, şeritler sayfaya eklendikten sonra ölçülerek yapılır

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
    const trackWidth = axisTrack.clientWidth;
    const x = ((step + 0.5) / model.stepCount) * trackWidth;
    const chipWidth = hoverChip.offsetWidth;
    hoverChip.style.setProperty("transform", `translateX(${Math.max(-x, Math.min(-chipWidth / 2, trackWidth - x - chipWidth))}px)`);
    if (event.buttons === 1) onScrub(step);
  });
  root.addEventListener("pointerleave", () => (hoverLine.hidden = true));
  root.addEventListener("pointerdown", (event) => {
    if (model && insideTrack(event.clientX) && !event.target.closest(".tl-event")) onScrub(stepAt(event.clientX));
  });

  function build() {
    axisTrack.replaceChildren();
    // Dar şeritte saat etiketleri seyrekleşir ki birbirine girmesin.
    const hours = axisTrack.clientWidth < 520 ? [0, 6, 12, 18, 24] : [0, 4, 8, 12, 16, 20, 24];
    for (const hour of hours) {
      const tick = el("span", hour === 0 ? "first" : hour === 24 ? "last" : "", `${String(hour).padStart(2, "0")}:00`, axisTrack);
      tick.style.setProperty("left", `${(hour / 24) * 100}%`);
    }
    body.replaceChildren();
    lanes = model.lanes.map((lane, index) => {
      // Şerit grubu başlığı (ör. "Türkiye"): grubun ilk şeridinden önce ince bir başlık satırı.
      if (lane.group) el("div", "tl-group", lane.group, body);
      const row = el("div", "tl-row", undefined, body);
      row.dataset.lane = String(index);
      const label = el("div", "tl-label", undefined, row);
      el("span", "tl-name", lane.label, label);
      const valueCell = el("span", "tl-value", "", label);
      const altCell = lane.alt ? el("span", "tl-value-alt", "", label) : null;
      const track = el("div", "tl-track", undefined, row);
      const present = (lane.values || []).filter((v) => v != null);
      if (present.length === 0) {
        el("span", "tl-empty", lane.empty || "", track);
        return { lane, valueCell, altCell };
      }
      // İkinci seri (ör. Türkiye hariç) aynı ölçekte çizilir; ölçek ikisini birlikte kapsar.
      const scaled = [...present, ...(lane.alt || []).filter((v) => v != null)];
      // Çizgi: konteynerle birlikte yatayda esner, çizgi kalınlığı sabit kalır.
      const low = lane.zeroBased ? Math.min(0, ...scaled) : Math.min(...scaled);
      const high = Math.max(...scaled, lane.zeroBased ? 0 : -Infinity);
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
      // Süren günde verisi henüz yayımlanmamış kısım taranır (çizginin arkasında kalır).
      if (lane.pending) {
        const hatch = el("div", "tl-pending", undefined, track);
        hatch.style.setProperty("left", `${(lane.pending.from / model.stepCount) * 100}%`);
        hatch.style.setProperty("width", `${((lane.pending.to + 1 - lane.pending.from) / model.stepCount) * 100}%`);
      }
      if (lane.alt) {
        const altPath = document.createElementNS(NS, "path");
        altPath.setAttribute("class", "tl-spark-alt");
        altPath.setAttribute("d", sparkPath(lane.alt, low, high));
        altPath.setAttribute("stroke", lane.color);
        svg.appendChild(altPath);
      }
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", sparkPath(lane.values, low, high));
      path.setAttribute("stroke", lane.color);
      svg.appendChild(path);
      track.appendChild(svg);

      const events = el("div", "tl-events", undefined, track);
      const boxes = lane.events.map((event) => {
        const button = el("button", `tl-event is-${event.kind}`, undefined, events);
        button.type = "button";
        button.style.setProperty("left", `${(event.from / model.stepCount) * 100}%`);
        button.style.setProperty("width", `${((event.to + 1 - event.from) / model.stepCount) * 100}%`);
        const text = el("span", "tl-event-text", event.text, button);
        button.title = event.detail;
        button.setAttribute("aria-label", event.detail);
        button.addEventListener("click", () => onScrub(event.peak));
        return { event, button, text, options: [event.text, ...(event.shorts || [])], level: 0 };
      });
      layouts.push({ container: events, boxes, fit: lane.fitEvents });
      return { lane, valueCell, altCell };
    });
    for (const { container, boxes, fit } of layouts.splice(0)) (fit ? fitBoxes : shortenTexts)(container, boxes);
  }

  // Dönem kutuları (ithalat/ihracat): kutu dönemin kendisidir. Sığmayan yazı sırayla kısa biçimlerine
  // iner, hiçbiri sığmazsa kaldırılır; ayrıntı her durumda kutunun üzerine gelince okunur.
  function shortenTexts(container, boxes) {
    const fits = (text) => text.scrollWidth <= text.parentElement.clientWidth - 8;
    for (const { text, options } of boxes) {
      if (!options.some((option) => ((text.textContent = option), fits(text)))) text.remove();
    }
  }

  // Tepe/dip kutuları: kutu en az yazısı kadar geniştir. Dönem yazıya dar gelirse kutu olayın en uç anına
  // ortalanır. İki kutu çakışırsa önce genişletilmiş kutular, en uç anı kapsamaya devam ederek birbirinden
  // uzaklaştırılır; yer yetmezse genişletilmiş olanın yazısı kısalır; o da kalmadıysa sağdaki kaydırılır.
  function fitBoxes(container, boxes) {
    const width = container.clientWidth;
    const stepWidth = width / model.stepCount;
    const GAP = 2;
    const INSIDE = 10; // en uç an, kaydırılan kutunun kenarına en az bu kadar uzak kalır
    const peakX = (box) => (box.event.peak + 0.5) * stepWidth;
    const widenedBox = (box) => box.width > box.naturalWidth + 0.5;
    // Kutunun sola ve sağa kayabileceği en uzak sol kenar konumları
    const minLeft = (box) => (widenedBox(box) ? Math.max(0, peakX(box) + INSIDE - box.width) : box.left);
    const maxLeft = (box) => (widenedBox(box) ? Math.min(width - box.width, peakX(box) - INSIDE) : box.left);
    const place = (box) => {
      box.text.textContent = box.options[box.level];
      const need = box.text.scrollWidth + 12; // iç boşluk ve kenarlık
      box.naturalWidth = (box.event.to + 1 - box.event.from) * stepWidth;
      if (box.naturalWidth >= need) {
        box.left = box.event.from * stepWidth;
        box.width = box.naturalWidth;
      } else {
        box.width = Math.min(need, width);
        box.left = Math.max(0, Math.min(width - box.width, (box.event.peak + 0.5) * stepWidth - box.width / 2));
      }
    };
    boxes.forEach(place);
    for (let round = 0; round < 12; round++) {
      const sorted = [...boxes].sort((a, b) => a.left - b.left);
      const at = sorted.findIndex((box, i) => i > 0 && box.left < sorted[i - 1].left + sorted[i - 1].width + GAP);
      if (at < 0) break;
      const pair = [sorted[at - 1], sorted[at]];
      const overlap = pair[0].left + pair[0].width + GAP - pair[1].left;
      const roomLeft = pair[0].left - minLeft(pair[0]);
      const roomRight = maxLeft(pair[1]) - pair[1].left;
      if (roomLeft + roomRight >= overlap) {
        // Çakışma iki yana paylaştırılır; birinin yeri yetmezse kalanı öteki üstlenir.
        const toLeft = Math.min(roomLeft, Math.max(overlap / 2, overlap - roomRight));
        pair[0].left -= toLeft;
        pair[1].left += overlap - toLeft;
        continue;
      }
      const widened = pair.filter((box) => widenedBox(box) && box.level < box.options.length - 1);
      if (widened.length) {
        const box = widened.sort((a, b) => b.width - a.width)[0];
        box.level++;
        place(box);
      } else {
        pair[1].left = Math.min(width - pair[1].width, pair[0].left + pair[0].width + GAP);
        break;
      }
    }
    for (const box of boxes) {
      box.button.style.setProperty("left", `${box.left}px`);
      box.button.style.setProperty("width", `${box.width}px`);
    }
  }

  function update(next) {
    model = next;
    if (model.key !== builtKey) {
      builtKey = model.key;
      build();
    }
    place(cursorLine, model.cursor);
    for (const { lane, valueCell, altCell } of lanes) {
      valueCell.textContent = lane.valueText(model.cursor);
      if (altCell) altCell.textContent = lane.altText(model.cursor);
    }
  }

  // Genişlik değişince yazıların sığıp sığmadığı yeniden ölçülür.
  new ResizeObserver(() => {
    if (!model) return;
    build();
    update(model);
  }).observe(root);
  return { update };
}
