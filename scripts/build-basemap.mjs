// Uydu zeminini üretir: NASA Blue Marble görüntüsünü haritanın izdüşümüne (Avrupa merkezli eşit alanlı)
// yeniden örnekler ve public/geo/basemap.jpg olarak yazar. ffmpeg gerektirir.
//
// Kaynak: NASA GIBS, "BlueMarble_ShadedRelief_Bathymetry" katmanı (ücret ve erişim kısıtı yok).
// Kuzey yarıküre iki parça halinde indirilir (her biri 4500x2250, 0,04 derece/piksel):
//   BASE="https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0"
//   BASE="$BASE&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&CRS=EPSG:4326&WIDTH=4500&HEIGHT=2250&FORMAT=image/jpeg"
//   curl -o west.jpg "$BASE&BBOX=0,-180,90,0"
//   curl -o east.jpg "$BASE&BBOX=0,0,90,180"
//
// Kullanım: node scripts/build-basemap.mjs west.jpg east.jpg
import { spawnSync } from "node:child_process";
import { geoAzimuthalEqualArea } from "d3-geo";
import { MAP_ROTATE, BASEMAP } from "../src/config.js";

const [westFile, eastFile] = process.argv.slice(2);
if (!westFile || !eastFile) {
  console.error("Kullanım: node scripts/build-basemap.mjs west.jpg east.jpg");
  process.exit(1);
}

const SRC_W = 4500, SRC_H = 2250, DEG_PER_PX = 0.04; // her parça: 180 x 90 derece
const PIXELS_PER_UNIT = 1500; // çıktı çözünürlüğü: izdüşümün birim uzunluğu başına piksel
const [x0, y0, x1, y1] = BASEMAP.frame;
const outW = Math.round((x1 - x0) * PIXELS_PER_UNIT);
const outH = Math.round((y1 - y0) * PIXELS_PER_UNIT);

function decode(file) {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 1 << 27 });
  if (result.status !== 0 || result.stdout.length !== SRC_W * SRC_H * 3) throw new Error(`${file} çözülemedi ya da boyutu ${SRC_W}x${SRC_H} değil`);
  return result.stdout;
}
const halves = [decode(westFile), decode(eastFile)];

// Kaynakta (boylam -180..180, enlem 90..0) bir pikselin rengi; sınır dışında null.
function pixel(col, row, channel) {
  const c = ((col % (2 * SRC_W)) + 2 * SRC_W) % (2 * SRC_W); // boylamda sarmalanır
  const r = Math.max(0, Math.min(SRC_H - 1, row));
  return halves[c < SRC_W ? 0 : 1][(r * SRC_W + (c % SRC_W)) * 3 + channel];
}

const projection = geoAzimuthalEqualArea().rotate(MAP_ROTATE).scale(1).translate([0, 0]);
const out = Buffer.alloc(outW * outH * 3);
for (let j = 0; j < outH; j++) {
  for (let i = 0; i < outW; i++) {
    const point = projection.invert([x0 + (i + 0.5) / PIXELS_PER_UNIT, y0 + (j + 0.5) / PIXELS_PER_UNIT]);
    const at = (j * outW + i) * 3;
    if (!point || !Number.isFinite(point[0]) || point[1] < 0) continue; // kaynak dışı: siyah
    // İki doğrultuda doğrusal ara değerleme
    const u = (point[0] + 180) / DEG_PER_PX - 0.5;
    const v = (90 - point[1]) / DEG_PER_PX - 0.5;
    const u0 = Math.floor(u), v0 = Math.floor(v);
    const fu = u - u0, fv = v - v0;
    for (let ch = 0; ch < 3; ch++) {
      const top = pixel(u0, v0, ch) * (1 - fu) + pixel(u0 + 1, v0, ch) * fu;
      const bottom = pixel(u0, v0 + 1, ch) * (1 - fu) + pixel(u0 + 1, v0 + 1, ch) * fu;
      out[at + ch] = Math.round(top * (1 - fv) + bottom * fv);
    }
  }
}

const target = new URL(`../public/${BASEMAP.url}`, import.meta.url).pathname;
const encode = spawnSync(
  "ffmpeg",
  ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${outW}x${outH}`, "-i", "pipe:0", "-q:v", "6", target],
  { input: out, maxBuffer: 1 << 27 },
);
if (encode.status !== 0) throw new Error(`görsel yazılamadı: ${encode.stderr}`);
console.log(`${BASEMAP.url}: ${outW}x${outH}`);
