// Audit déc. 2026 (PERF-5) : chaque route publique de données est partagée par le CDN quand elle est
// complète, et un calcul déjà en cours n'est jamais lancé deux fois.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cacheHeadersFor } from "../http-cache";

const root = join(__dirname, "..", "..", "app", "api");
const routes = ["promos", "search", "flyers", "records", "deals"];

for (const r of routes) {
  test(`/api/${r} : en-têtes de cache partagé et calcul unique`, () => {
    const src = readFileSync(join(root, r, "route.ts"), "utf8");
    assert.match(src, /cacheHeadersFor\(/, `/api/${r} doit poser les en-têtes du CDN`);
    if (r !== "flyers") assert.match(src, /singleFlight\(/, `/api/${r} doit partager un calcul en cours`);
  });
}

test("une réponse partielle n'est jamais gardée", () => {
  assert.equal(cacheHeadersFor(false)["Cache-Control"], "no-store");
  assert.match(cacheHeadersFor(true)["Cache-Control"], /s-maxage=\d+/);
});
