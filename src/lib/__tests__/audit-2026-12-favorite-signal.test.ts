// Audit déc. 2026 (§9.3) — « En aubaine » ne veut plus dire « cible dépassée » : un prix au-dessus
// de la cible n'est jamais « Fais le plein ! ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { favoriteSignal } from "../favorite-signal";

const base = { perContainerPrice: null, merchant: "Metro" };

test("framboises 1,99 $ au-dessus de la cible 1,88 $ : pas « Fais le plein ! », pas compté « buy »", () => {
  const s = favoriteSignal({ ...base, targetPrice: 1.88, bestPrice: 1.99, score10: 9.1 });
  assert.notEqual(s.signal, "buy");
  assert.equal(s.hitTarget, false);
  assert.match(s.badge, /Bon rabais/);
  assert.match(s.reason, /au-dessus de ta cible \(1,88\s\$\)/);
});

test("cible atteinte : « Objectif atteint ! » et hitTarget", () => {
  const s = favoriteSignal({ ...base, targetPrice: 2, bestPrice: 1.99, score10: 5 });
  assert.equal(s.signal, "buy");
  assert.equal(s.hitTarget, true);
  assert.match(s.badge, /Objectif atteint/);
});

test("sans cible, une excellente aubaine reste « Fais le plein ! »", () => {
  const s = favoriteSignal({ ...base, targetPrice: null, bestPrice: 1.99, score10: 9.1 });
  assert.equal(s.signal, "buy");
  assert.match(s.badge, /Fais le plein/);
});

test("prix courant correct mais loin de la cible : le message ne dit plus « légèrement »", () => {
  const s = favoriteSignal({ ...base, targetPrice: 3, bestPrice: 5, score10: 7.2 });
  assert.equal(s.signal, "ok");
  assert.doesNotMatch(s.reason, /Légèrement/);
  assert.match(s.reason, /au-dessus de ta cible \(3,00\s\$\)/);
});

test("15 % au-dessus de la cible au plus : « Légèrement au-dessus »", () => {
  const s = favoriteSignal({ ...base, targetPrice: 4, bestPrice: 4.5, score10: 5 });
  assert.equal(s.signal, "ok");
  assert.match(s.reason, /Légèrement au-dessus de ta cible/);
});

test("format par contenant sous la cible (cible ≤ 4 $) = atteinte", () => {
  const s = favoriteSignal({ ...base, perContainerPrice: 1.5, targetPrice: 1.75, bestPrice: 6.99, score10: 6 });
  assert.equal(s.hitTarget, true);
});

test("rabais modeste sans cible : « Attends »", () => {
  const s = favoriteSignal({ ...base, targetPrice: null, bestPrice: 4, score10: 4 });
  assert.equal(s.signal, "wait");
});
