// Haritayı SVG olarak çizer: arka plan karası, ülkelerin renk bantları, GW etiketleri
// ve fare/klavye etkileşimi. Dış sunucuya (harita karosu, yazı tipi) ihtiyaç duymaz.
import { geoAzimuthalEqualArea, geoPath } from "d3-geo";
import { shapeProfile, bandCuts } from "./bands.js";
import { MAP_ROTATE, BASEMAP } from "./config.js";

const NS = "http://www.w3.org/2000/svg";
const GAP = 2; // bantlar ve ülkeler arasında zemin renginde boşluk (px)
// Bundan küçük ülkelere etiket konmaz (px²). Küçük haritada (telefon) eşik harita alanıyla orantılı küçülür;
// birbirine binen etiketlerden büyük ülkeninki kalır (render içinde).
const LABEL_MIN_AREA = 2200;
const LABEL_MIN_SHARE = 0.005;

function node(name, attrs, parent) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs || {})) element.setAttribute(key, value);
  if (parent) parent.appendChild(element);
  return element;
}

export function createMap(svg, geo, handlers) {
  let zones = []; // ülke başına: { id, d, bounds, profile, bandGroup, hit, label }
  let hoverRing = null;
  let selectRing = null;
  let lastView = null;
  let pathFor = null;
  let nightLayers = [];
  let labelHeight = 22; // dar haritada (telefon) etiket kutusu alçaktır

  // Boyut değişince her şeyi yeniden kurar.
  function layout() {
    const width = svg.clientWidth;
    const height = svg.clientHeight;
    svg.replaceChildren();
    zones = [];
    if (width < 50 || height < 50) return;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    labelHeight = width < 600 ? 16 : 22;

    // Avrupa merkezli eşit alanlı izdüşüm: kuzey ülkeleri olduğundan büyük görünmez.
    const projection = geoAzimuthalEqualArea()
      .rotate(MAP_ROTATE)
      .fitExtent([[16, 16], [width - 16, height - 16]], geo.zones);
    const path = geoPath(projection);
    pathFor = path;

    // Uydu zemini: izdüşüme göre önceden hazırlanmış tek görsel; yalnızca ölçeklenip ötelenir.
    if (geo.basemapUrl) {
      const k = projection.scale();
      const [tx, ty] = projection.translate();
      const [bx0, by0, bx1, by1] = BASEMAP.frame;
      const image = node(
        "image",
        { class: "basemap", href: geo.basemapUrl, x: bx0 * k + tx, y: by0 * k + ty, width: (bx1 - bx0) * k, height: (by1 - by0) * k, preserveAspectRatio: "none" },
        svg,
      );
      // Görsel yüklenemezse düz kara çizimine dönülür.
      image.addEventListener("error", () => svg.classList.add("no-basemap"));
    } else svg.classList.add("no-basemap");
    node("path", { class: "land", d: path(geo.land) }, svg);
    const defs = node("defs", {}, svg);
    const bandLayer = node("g", {}, svg);
    const outlineLayer = node("g", {}, svg);
    // Gece gölgesi bantların üstüne, etiketlerin altına gelir.
    nightLayers = ["night", "terminator-halo", "terminator"].map((name) => node("path", { class: name }, svg));
    const labelLayer = node("g", { class: "labels", "aria-hidden": "true" }, svg);
    hoverRing = node("path", { class: "ring ring-hover" }, svg);
    selectRing = node("path", { class: "ring ring-select" }, svg);
    const hitLayer = node("g", {}, svg);

    for (const feature of geo.zones.features) {
      const id = feature.properties.id;
      const d = path(feature);
      if (!d) continue;
      const bounds = path.bounds(feature);
      const clip = node("clipPath", { id: `clip-${id}` }, defs);
      node("path", { d }, clip);
      const base = node("path", { class: "zone-base", d }, bandLayer);
      const bandGroup = node("g", { "clip-path": `url(#clip-${id})` }, bandLayer);
      node("path", { class: "zone-gap", d }, outlineLayer);

      const hit = node("path", { class: "zone-hit", d, tabindex: "0", role: "button" }, hitLayer);
      hit.addEventListener("pointermove", (e) => handlers.onHover(id, e.clientX, e.clientY));
      hit.addEventListener("pointerleave", () => handlers.onHover(null));
      hit.addEventListener("focus", () => handlers.onHover(id));
      hit.addEventListener("blur", () => handlers.onHover(null));
      hit.addEventListener("click", () => handlers.onSelect(id));
      hit.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handlers.onSelect(id);
        }
      });

      const profile = shapeProfile(d, bounds);
      let label = null;
      const area = path.area(feature);
      if (area >= Math.min(LABEL_MIN_AREA, width * height * LABEL_MIN_SHARE)) {
        const group = node("g", { class: "label" }, labelLayer);
        label = {
          group,
          box: node("rect", { rx: 4 }, group),
          text: node("text", { "text-anchor": "middle", "dominant-baseline": "central" }, group),
          anchor: profile ? profile.anchor : path.centroid(feature),
        };
      }
      zones.push({ id, d, bounds, profile, base, bandGroup, hit, label, area });
    }
    if (lastView) render(lastView);
  }

  // view: { bandsOf(id) -> [{ color, share }] ya da veri yoksa null, flagOf(id) -> bayrak görselinin adresi
  //         (bayrak kipinde; verilirse bantların yerine çizilir), labelOf(id), ariaOf(id), hover, selected,
  //         night: gece yarıküresi (GeoJSON) }
  function render(view) {
    lastView = view;
    for (const zone of zones) {
      const [[x0, y0], [x1, y1]] = zone.bounds;
      // Bayrak kipi: ülkenin içi, sınırlarına kırpılmış bayrağıyla doldurulur (taşan kısım kesilir).
      const flag = view.flagOf?.(zone.id);
      // Bayrakla boyanan ülkenin o anda verisi yoksa bayrak soluk çizilir; etiket "Veri yok" der.
      zone.bandGroup.classList.toggle("is-dim", Boolean(flag) && !view.bandsOf(zone.id));
      if (flag) {
        zone.base.classList.remove("is-missing");
        zone.label?.group.classList.toggle("is-missing", !view.bandsOf(zone.id));
        zone.bandGroup.replaceChildren();
        // Bayraklar 4:3'tür. Uzun ya da yayvan ülkede bayrağın daha çoğu görünsün diye oran en çok %25
        // esnetilir; görsel, ülkenin çerçevesini tamamen kaplayacak kadar büyütülüp ortalanır (taşan kesilir).
        // Ölçü burada hesaplanır, çünkü tarayıcılar SVG görselde "slice" yerine sığdırmayı uygulayabiliyor.
        const boxW = x1 - x0;
        const boxH = y1 - y0;
        const ratio = Math.min((4 / 3) * 1.25, Math.max(4 / 3 / 1.25, boxW / boxH));
        const width = Math.max(boxW, boxH * ratio);
        const height = width / ratio;
        node("image", { href: flag, x: x0 - (width - boxW) / 2, y: y0 - (height - boxH) / 2, width, height, preserveAspectRatio: "none" }, zone.bandGroup);
      }
      const bands = flag ? null : view.bandsOf(zone.id);
      // Verisi olmayan ülke bantsız ve soluk çizilir; sıfır değer gibi gösterilmez.
      if (!flag) {
        zone.base.classList.toggle("is-missing", !bands);
        zone.label?.group.classList.toggle("is-missing", !bands);
      }
      const shares = (bands || []).map((band) => band.share);
      const cuts = bandCuts(zone.profile, shares, y1 - y0);
      const visible = shares.map((s, i) => (s > 0 ? i : -1)).filter((i) => i >= 0);

      if (!flag) zone.bandGroup.replaceChildren();
      for (const i of visible) {
        let top = y0 + cuts[i];
        let bottom = y0 + cuts[i + 1];
        if (bottom - top > GAP + 1) {
          if (i !== visible[0]) top += GAP / 2;
          if (i !== visible[visible.length - 1]) bottom -= GAP / 2;
        }
        node(
          "rect",
          { x: x0, y: top, width: x1 - x0, height: Math.max(0, bottom - top), fill: bands[i].color },
          zone.bandGroup,
        );
      }

      zone.hit.setAttribute("aria-label", view.ariaOf(zone.id));
      zone.hit.setAttribute("aria-pressed", String(view.selected === zone.id));
      if (zone.label) {
        const { box, text, anchor } = zone.label;
        text.textContent = view.labelOf(zone.id);
        text.setAttribute("x", anchor[0]);
        text.setAttribute("y", anchor[1]);
        const w = text.getComputedTextLength() + (labelHeight < 22 ? 8 : 12);
        const half = labelHeight / 2;
        box.setAttribute("x", anchor[0] - w / 2);
        box.setAttribute("y", anchor[1] - half);
        box.setAttribute("width", w);
        box.setAttribute("height", labelHeight);
        zone.label.rect = { x0: anchor[0] - w / 2, y0: anchor[1] - half, x1: anchor[0] + w / 2, y1: anchor[1] + half };
      }
    }
    // Birbirine binen etiketlerden büyük ülkeninki kalır (dar ekranda küçük ülkelerin etiketi gizlenir).
    const placed = [];
    for (const zone of [...zones].sort((a, b) => b.area - a.area)) {
      const rect = zone.label?.rect;
      if (!rect) continue;
      const clash = placed.some((p) => rect.x0 < p.x1 + 2 && rect.x1 > p.x0 - 2 && rect.y0 < p.y1 + 2 && rect.y1 > p.y0 - 2);
      zone.label.group.style.setProperty("display", clash ? "none" : "");
      if (!clash) placed.push(rect);
    }
    const night = (view.night && pathFor && pathFor(view.night)) || "";
    for (const layer of nightLayers) layer.setAttribute("d", night);
    const byId = (id) => zones.find((z) => z.id === id);
    hoverRing?.setAttribute("d", byId(view.hover)?.d ?? "");
    selectRing?.setAttribute("d", byId(view.selected)?.d ?? "");
  }

  // Klavye odağında ipucunun konacağı ekran noktası.
  function anchorOf(id) {
    const zone = zones.find((z) => z.id === id);
    if (!zone) return null;
    const rect = svg.getBoundingClientRect();
    const [[x0, y0], [x1, y1]] = zone.bounds;
    const [x, y] = zone.label ? zone.label.anchor : [(x0 + x1) / 2, (y0 + y1) / 2];
    return [rect.left + x, rect.top + y];
  }

  return { layout, render, anchorOf };
}
