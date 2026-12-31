// Aylık üretim karışımını yeniler: public/data/monthly.json. Kaynak değişmediyse dosyaya dokunmaz.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { refresh } from "./lib/ember.mjs";

const file = new URL("../public/data/monthly.json", import.meta.url);
const next = await refresh(existsSync(file) ? JSON.parse(readFileSync(file)) : null, fetch, Date.now());
if (next) writeFileSync(file, JSON.stringify(next));
console.log(next ? `Aylık üretim yenilendi: ${Object.keys(next.countries).length} ülke; verisi olmayan: ${Object.keys(next.missing).join(", ") || "yok"}` : "Aylık üretim güncel");
