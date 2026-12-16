// Audit déc. 2026 (PERF-2) — règles du service worker (public/sw.js), évaluées dans un bac à sable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const source = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
const sandbox: Record<string, unknown> = { self: { addEventListener() {}, location: { origin: "https://circulaire-qc.vercel.app" } }, URL };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const classify = sandbox.classifyRequest as (u: URL, d: string, o: string) => string;
const reusable = sandbox.isReusableApiBody as (t: string) => boolean;
const O = "https://circulaire-qc.vercel.app";
const k = (path: string, dest = "") => classify(new URL(path, O), dest, O);

test("images des circulaires Flipp : gardées (cache d'abord)", () => {
  assert.equal(classify(new URL("https://f.wishabi.net/page_items/1.jpg"), "image", O), "flipp-image");
  assert.equal(classify(new URL("https://flipp-image-retrieval.flipp.com/api/x"), "image", O), "flipp-image");
  assert.equal(classify(new URL("https://images.wishabi.net/merchants/2019.jpg"), "image", O), "flipp-image");
  // Autre origine ou pas une image : le service worker ne s'en mêle pas.
  assert.equal(classify(new URL("https://backflipp.wishabi.com/flipp/items"), "", O), "bypass");
  assert.equal(classify(new URL("https://exemple.com/a.jpg"), "image", O), "bypass");
});

test("API de lecture : servies tout de suite si récentes, jamais avec refresh=1", () => {
  for (const p of ["/api/flyers?postalCode=H2X1Y4", "/api/promos?postalCode=H2X1Y4", "/api/search?q=lait", "/api/records", "/api/deals"]) {
    assert.equal(k(p), "api-swr", p);
  }
  assert.equal(k("/api/promos?postalCode=H2X1Y4&refresh=1"), "network-first");
  // Audit 16 déc. (5.A5) : les routes sensibles ne sont plus interceptées du tout.
  assert.equal(k("/api/profile?code=X"), "bypass");
  assert.equal(k("/api/item/12"), "network-first");
  assert.equal(k("/"), "network-first");
  assert.equal(k("/_next/static/chunks/a.js"), "immutable");
});

test("un résultat incomplet n'est jamais resservi", () => {
  assert.equal(reusable('{"items":[],"complete":false}'), false);
  assert.equal(reusable('{"items":[1],"complete": true}'), true);
  assert.equal(reusable('{"flyers":[]}'), true);
});
