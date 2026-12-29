import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, writeFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("Servis kesintisi kısa sürede durur, geçici gün değişmez ve iş başarısız olur", () => {
  const root = mkdtempSync(join(tmpdir(), "harita-"));
  try {
    for (const f of ["package.json", "src", "scripts"])
      cpSync(new URL("../" + f, import.meta.url), join(root, f), { recursive: true });
    mkdirSync(join(root, "public/data/days"), { recursive: true });
    const file = join(root, "public/data/days/2026-01-02.json");
    const old = JSON.stringify({ meta: { date: "2026-01-02", final: false }, zones: {} });
    writeFileSync(file, old);
    writeFileSync(join(root, "mock.mjs"), `
      Date.now = () => Date.parse("2026-01-03T12:00:00Z");
      globalThis.setTimeout = fn => queueMicrotask(fn);
      globalThis.fetch = async () => { console.log("503-test"); return new Response("", { status: 503 }); };
    `);
    const r = spawnSync(process.execPath, ["--import", "./mock.mjs", "scripts/collect.mjs", "--finalize=1",
      "--source=entsoe"], { cwd: root, encoding: "utf8", timeout: 10000, env: { ...process.env, ENTSOE_TOKEN: "gizli-anahtar" } });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stdout.match(/503-test/g)?.length <= 12, r.stdout);
    assert.doesNotMatch(r.stdout + r.stderr, /gizli-anahtar/);
    assert.equal(readFileSync(file, "utf8"), old);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
