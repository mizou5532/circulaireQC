// Audit déc. 2026 (§8.3) — Costco : une seule source de vérité pour les dates d'un circulaire.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCostcoTitlePeriod, reconcileCostcoItemDates } from "../costco";

const day = (iso: string) => iso.slice(0, 10);

test("période lue dans le titre du blogue", () => {
  const post = "2026-11-30T18:15:00Z";
  const a = parseCostcoTitlePeriod("Circulaire Costco du Black Friday 30 novembre – 6 décembre 2026", post);
  assert.ok(a);
  assert.equal(day(a!.validFrom), "2026-11-30");
  assert.equal(day(a!.validTo), "2026-12-06");
  assert.match(a!.validTo, /T23:59:59-05:00$/);
  const b = parseCostcoTitlePeriod("Soldes du week-end 04-06 décembre 2026 – Québec, Canada", "2026-12-04T11:35:00Z");
  assert.equal(day(b!.validFrom), "2026-12-04");
  assert.equal(day(b!.validTo), "2026-12-06");
  const c = parseCostcoTitlePeriod("Rabais du 26 novembre au 2 décembre", "2026-11-26T10:00:00Z");
  assert.equal(day(c!.validFrom), "2026-11-26");
  assert.equal(day(c!.validTo), "2026-12-02");
  const d = parseCostcoTitlePeriod("Circulaire du 29 décembre – 4 janvier 2027", "2026-12-29T10:00:00Z");
  assert.equal(day(d!.validFrom), "2026-12-29");
  assert.equal(day(d!.validTo), "2027-01-04");
});

test("titre sans période (ou période absurde) : rien, on garde la règle d'avant", () => {
  assert.equal(parseCostcoTitlePeriod("Section saisonnier, 2 décembre 2026", "2026-12-02T15:18:00Z"), null);
  assert.equal(parseCostcoTitlePeriod("Circulaire Costco Québec", "2026-12-02T15:18:00Z"), null);
  // Période d'une autre année que la publication : ignorée.
  assert.equal(parseCostcoTitlePeriod("Soldes 04-06 décembre 2024", "2026-12-04T11:35:00Z"), null);
});

test("chaque article reste dans la période du circulaire ; les articles déjà expirés sont retirés", () => {
  const flyer = { validFrom: "2026-11-30T00:00:00-05:00", validTo: "2026-12-06T23:59:59-05:00" };
  const items = [
    { id: 1, validFrom: "x", validTo: "2026-12-20T23:59:59-05:00" }, // plus long → fin du circulaire
    { id: 2, validFrom: "x", validTo: "2026-12-03T23:59:59-05:00" }, // plus court → gardé tel quel
    { id: 3, validFrom: "x", validTo: "2026-11-29T23:59:59-05:00" }, // expiré avant le début → retiré
    { id: 4, validFrom: "x", validTo: "2023-08-13T23:59:59-05:00" }, // vieille offre republiée → retirée
    { id: 5, validFrom: "x", validTo: "2026-11-30T23:59:59-05:00" }, // valide le 1er jour → gardé
  ];
  const out = reconcileCostcoItemDates(items, flyer.validFrom, flyer.validTo);
  assert.deepEqual(out.map((i) => i.id), [1, 2, 5]);
  for (const it of out) {
    assert.equal(it.validFrom, flyer.validFrom);
    assert.ok(Date.parse(it.validTo) <= Date.parse(flyer.validTo));
    assert.ok(Date.parse(it.validTo) >= Date.parse(it.validFrom));
  }
  assert.equal(out.find((i) => i.id === 1)!.validTo, flyer.validTo);
  assert.equal(out.find((i) => i.id === 2)!.validTo, "2026-12-03T23:59:59-05:00");
});
