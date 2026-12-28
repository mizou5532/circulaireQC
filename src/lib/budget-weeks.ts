/** Budget semaine par semaine : du lundi au dimanche, pour que l'épicerie du samedi et celle du dimanche comptent ensemble. */
import { toQuebecCalendarDate } from "./offer-timing";
import type { BudgetEntry } from "./types";

export interface BudgetWeek {
  /** Lundi de la semaine, « 2026-12-28 ». */
  start: string;
  total: number;
  savings: number;
  trips: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Numéro du lundi (jours depuis 1970) de la semaine d'une date, à l'heure du Québec. */
function mondayOf(date: Date | string): number | null {
  const day = toQuebecCalendarDate(date)?.dayNum;
  return day === undefined ? null : day - ((((day + 3) % 7) + 7) % 7);
}

const isoDay = (dayNum: number) => new Date(dayNum * 86_400_000).toISOString().slice(0, 10);

/**
 * Les dernières semaines, de la plus ancienne à celle en cours, sans trou : une semaine sans épicerie
 * vaut 0. La série commence à la première épicerie enregistrée, au plus `max` semaines en arrière.
 */
export function budgetWeeks(history: readonly BudgetEntry[], now: Date = new Date(), max = 8): BudgetWeek[] {
  const current = mondayOf(now)!;
  const byWeek = new Map<number, BudgetWeek>();
  let oldest = current;
  for (const e of history) {
    const monday = mondayOf(e.date);
    // Une date illisible ou dans le futur ne fausse pas la semaine en cours.
    if (monday === null || monday > current) continue;
    oldest = Math.min(oldest, monday);
    const w = byWeek.get(monday) ?? { start: isoDay(monday), total: 0, savings: 0, trips: 0 };
    byWeek.set(monday, {
      ...w,
      total: round2(w.total + e.totalSpent),
      savings: round2(w.savings + e.totalSavings),
      trips: w.trips + 1,
    });
  }
  const first = Math.max(oldest, current - 7 * (max - 1));
  const weeks: BudgetWeek[] = [];
  for (let monday = first; monday <= current; monday += 7) {
    weeks.push(byWeek.get(monday) ?? { start: isoDay(monday), total: 0, savings: 0, trips: 0 });
  }
  return weeks;
}

export interface BudgetTotals {
  trips: number;
  spent: number;
  saved: number;
  matched: number;
  /** Moyenne par épicerie ; `null` sans épicerie. */
  average: number | null;
}

export function budgetTotals(history: readonly BudgetEntry[]): BudgetTotals {
  const spent = round2(history.reduce((s, e) => s + e.totalSpent, 0));
  return {
    trips: history.length,
    spent,
    saved: round2(history.reduce((s, e) => s + e.totalSavings, 0)),
    matched: history.reduce((s, e) => s + e.priceMatchCount, 0),
    average: history.length > 0 ? round2(spent / history.length) : null,
  };
}

/** Haut de l'axe : un chiffre rond au-dessus de la plus grosse semaine et de l'objectif. */
export function niceCeiling(value: number): number {
  const steps = [20, 40, 50, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000];
  return steps.find((s) => s >= value) ?? Math.ceil(value / 500) * 500;
}
