import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budgetTotals, budgetWeeks, niceCeiling } from "../budget-weeks";
import type { BudgetEntry } from "../types";

const entry = (date: string, totalSpent: number, extra: Partial<BudgetEntry> = {}): BudgetEntry => ({
  id: date,
  date,
  label: "Épicerie",
  totalSpent,
  totalSavings: 10,
  priceMatchCount: 1,
  itemCount: 5,
  ...extra,
});
/** Lundi 28 décembre 2026, 10 h à Montréal. */
const NOW = new Date("2026-12-28T15:00:00Z");

describe("Budget par semaine", () => {
  it("va du lundi au dimanche, à l'heure du Québec", () => {
    const weeks = budgetWeeks(
      [
        entry("2026-12-28T05:30:00Z", 10), // lundi 00:30 à Montréal
        entry("2026-12-28T03:30:00Z", 20), // encore dimanche 22:30 à Montréal
        entry("2026-12-21T17:00:00Z", 30), // lundi d'avant
      ],
      NOW
    );
    assert.deepEqual(weeks.map((w) => [w.start, w.total, w.trips]), [
      ["2026-12-21", 50, 2],
      ["2026-12-28", 10, 1],
    ]);
  });

  it("montre les semaines sans épicerie à zéro, sans remonter avant la première", () => {
    const weeks = budgetWeeks([entry("2026-12-05T17:00:00Z", 96.75)], NOW);
    assert.deepEqual(weeks.map((w) => w.total), [96.75, 0, 0, 0, 0]);
  });

  it("se limite aux dernières semaines", () => {
    const weeks = budgetWeeks([entry("2025-01-05T17:00:00Z", 1), entry("2026-12-28T15:00:00Z", 2)], NOW, 8);
    assert.equal(weeks.length, 8);
    assert.equal(weeks[7].total, 2);
    assert.equal(weeks[0].start, "2026-11-09");
  });

  it("ignore une date illisible ou future, et marche sans historique", () => {
    assert.deepEqual(budgetWeeks([entry("n'importe quoi", 5), entry("2027-02-01T12:00:00Z", 5)], NOW).map((w) => w.total), [0]);
    assert.equal(budgetWeeks([], NOW).length, 1);
  });

  it("additionne sans perdre de cents", () => {
    const weeks = budgetWeeks([entry("2026-12-28T15:00:00Z", 0.1), entry("2026-12-28T15:01:00Z", 0.2)], NOW);
    assert.equal(weeks[0].total, 0.3);
    assert.deepEqual(budgetTotals([entry("a", 0.1), entry("b", 0.2)]), { trips: 2, spent: 0.3, saved: 20, matched: 2, average: 0.15 });
    assert.equal(budgetTotals([]).average, null);
  });

  it("arrondit le haut de l'axe", () => {
    assert.deepEqual([12, 142.1, 150, 151, 1200].map(niceCeiling), [20, 150, 150, 200, 1500]);
  });
});
