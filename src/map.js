// Haritayı SVG olarak çizer: arka plan karası, ülkelerin renk bantları, GW etiketleri
// ve fare/klavye etkileşimi. Dış sunucuya (harita karosu, yazı tipi) ihtiyaç duymaz.
import { geoAzimuthalEqualArea, geoPath } from "d3-geo";
import { shapeProfile, bandCuts } from "./bands.js";

const NS = "http://www.w3.org/2000/svg";
const GAP = 2; // bantlar ve ülkeler arasında zemin renginde boşluk (px)
const LABEL_MIN_AREA = 2200; // bundan küçük ülkelere etiket konmaz (px²)

function node(name, attrs, parent) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs || {})) element.setAttribute(key, value);
  if (parent) parent.appendChild(element);
  return element;
}

export function createMap(svg, geo, sources, handlers) {
  let zones = []; // ülke başına: { id, d, bounds, profile, bandGroup, hit, label }
  let hoverRing = null;
  let selectRing = null;
  let lastView = null;
  let pathFor = null;
  let nightLayers = [];

  // Boyut değişince her şeyi yeniden kurar.
  function layout() {
    const width = svg.clientWidth;
    const height = svg.clientHeight;
    svg.replaceChildren();
    zones = [];
    if (width < 50 || height < 50) return;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Avrupa merkezli eşit alanlı izdüşüm: kuzey ülkeleri olduğundan büyük görünmez.
    const projection = geoAzimuthalEqualArea()
      .rotate([-15, -52])
      .fitExtent([[16, 16], [width - 16, height - 16]], geo.zones);
    const path = geoPath(projection);
    pathFor = path;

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
      if (path.area(feature) >= LABEL_MIN_AREA) {
        const group = node("g", { class: "label" }, labelLayer);
        label = {
          group,
          box: node("rect", { rx: 4 }, group),
          text: node("text", { "text-anchor": "middle", "dominant-baseline": "central" }, group),
          anchor: profile ? profile.anchor : path.centroid(feature),
        };
      }
      zones.push({ id, d, bounds, profile, base, bandGroup, hit, label });
    }
    if (lastView) render(lastView);
  }

  // view: { mixOf(id) -> { values: [MW...], total }, labelOf(id), ariaOf(id), hover, selected,
  //         night: gece yarıküresi (GeoJSON) }
  function render(view) {
    lastView = view;
    for (const zone of zones) {
      const [[x0, y0], [x1, y1]] = zone.bounds;
      const mix = view.mixOf(zone.id);
      // Verisi olmayan ülke bantsız ve soluk çizilir; sıfır üretim gibi gösterilmez.
      zone.base.classList.toggle("is-missing", Boolean(mix.missing));
      zone.label?.group.classList.toggle("is-missing", Boolean(mix.missing));
      const shares = mix.values.map((v) => (mix.total > 0 ? v / mix.total : 0));
      const cuts = bandCuts(zone.profile, shares, y1 - y0);
      const visible = shares.map((s, i) => (s > 0 ? i : -1)).filter((i) => i >= 0);

      zone.bandGroup.replaceChildren();
      for (const i of visible) {
        let top = y0 + cuts[i];
        let bottom = y0 + cuts[i + 1];
        if (bottom - top > GAP + 1) {
          if (i !== visible[0]) top += GAP / 2;
          if (i !== visible[visible.length - 1]) bottom -= GAP / 2;
        }
        node(
          "rect",
          { x: x0, y: top, width: x1 - x0, height: Math.max(0, bottom - top), fill: sources[i].color },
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
        const w = text.getComputedTextLength() + 12;
        box.setAttribute("x", anchor[0] - w / 2);
        box.setAttribute("y", anchor[1] - 11);
        box.setAttribute("width", w);
        box.setAttribute("height", 22);
      }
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
