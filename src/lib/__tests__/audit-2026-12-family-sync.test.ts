// Audit déc. 2026 (PERF-9) : synchro famille moins bavarde, sans perdre la liste partagée en magasin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { familySyncIntervalMs, profileChangedSince } from "../profile-sync";

test("6 s sur « Ma liste », 30 s ailleurs", () => {
  assert.equal(familySyncIntervalMs("liste"), 6000);
  assert.equal(familySyncIntervalMs("promos"), 30000);
  assert.equal(familySyncIntervalMs("circulaires"), 30000);
});

test("le profil complet n'est renvoyé que s'il a changé", () => {
  assert.equal(profileChangedSince("2026-12-08T10:00:00.000Z", "2026-12-08T10:00:00.000Z"), false);
  assert.equal(profileChangedSince("2026-12-08T09:00:00.000Z", "2026-12-08T10:00:00.000Z"), false);
  assert.equal(profileChangedSince("2026-12-08T10:00:01.000Z", "2026-12-08T10:00:00.000Z"), true);
  assert.equal(profileChangedSince("2026-12-08T10:00:00.000Z", null), true);
  assert.equal(profileChangedSince("2026-12-08T10:00:00.000Z", "pas une date"), true);
});

test("l'appli n'interroge plus le profil toutes les 6 s partout", () => {
  const src = readFileSync(join(__dirname, "..", "..", "components", "AppShell.tsx"), "utf8");
  assert.doesNotMatch(src, /\}, 6000\);/);
  assert.match(src, /familySyncIntervalMs\(/);
  assert.match(src, /since=/);
});
