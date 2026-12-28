import { effectivePlannerPrice, plannerLineCost } from "./planner-engine";
import type { FlyerItem, LoyaltyProgram, PlannerStapleResult, TripSimulationOption } from "./types";

/**
 * Planificateur : les trois façons de faire l'épicerie (un arrêt, deux arrêts, Imbattable) et ce
 * qu'il faut prendre à chaque endroit. Mêmes calculs sur le serveur et à l'écran : quand un article
 * est retiré du panier, les totaux se refont sans rappeler les circulaires.
 */

/** Un article absent de la circulaire d'un magasin y est estimé à 18 % de plus que le meilleur prix. */
const OFF_FLYER_MARKUP = 1.18;
/** Magasins comparés : ceux qui couvrent le plus d'articles. */
const MAX_STORES = 6;

const cents = (n: number) => Math.round(n * 100) / 100;
const sameStore = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** L'offre qui coûte le moins pour la quantité voulue, tous magasins confondus. */
export function cheapestLineOffer(r: PlannerStapleResult, loyalty: Set<LoyaltyProgram>): FlyerItem | null {
  const pool = r.alternativeOffers.length ? r.alternativeOffers : r.bestActive ? [r.bestActive] : [];
  let best: FlyerItem | null = null;
  let bestCost = Infinity;
  for (const o of pool) {
    const cost = plannerLineCost(o, r.staple.quantity, loyalty);
    if (cost < bestCost) {
      bestCost = cost;
      best = o;
    }
  }
  return best;
}

/** Ce qu'un article coûte dans un magasin. `offer` est `null` quand le prix est une estimation. */
export function costAtStore(
  r: PlannerStapleResult,
  store: string,
  loyalty: Set<LoyaltyProgram>
): { offer: FlyerItem | null; cost: number } {
  const exact = r.alternativeOffers.find((o) => sameStore(o.merchant, store));
  if (exact) return { offer: exact, cost: plannerLineCost(exact, r.staple.quantity, loyalty) };
  const cheapest = cheapestLineOffer(r, loyalty) ?? r.alternativeOffers[0];
  return { offer: null, cost: cents(plannerLineCost(cheapest, r.staple.quantity, loyalty) * OFF_FLYER_MARKUP) };
}

export interface TripSimulations {
  /** De la moins chère à la plus chère. */
  simulations: TripSimulationOption[];
  optimalTotal: number;
  /** Points de fidélité vraiment déduits du total « Imbattable ». */
  loyaltySavings: number;
}

export function simulateTrips(
  results: PlannerStapleResult[],
  loyalty: Set<LoyaltyProgram>,
  priceMatchStore: string
): TripSimulations {
  const priced = results.filter((r) => r.alternativeOffers.length > 0);
  const totalItems = priced.length;

  const frequency = new Map<string, number>();
  for (const r of priced) {
    for (const merchant of new Set(r.alternativeOffers.map((o) => o.merchant))) {
      frequency.set(merchant, (frequency.get(merchant) ?? 0) + 1);
    }
  }
  const stores = Array.from(frequency.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_STORES)
    .map(([m]) => m);

  const singles = stores.map((store) => ({
    store,
    total: cents(priced.reduce((sum, r) => sum + costAtStore(r, store, loyalty).cost, 0)),
    covered: priced.filter((r) => r.alternativeOffers.some((o) => o.merchant === store)).length,
  }));
  const worstSingle = singles.length ? Math.max(...singles.map((s) => s.total)) : 0;
  const bestSingle = [...singles].sort((a, b) => a.total - b.total)[0] ?? null;

  let bestTwo: { stores: [string, string]; total: number; covered: number } | null = null;
  for (let i = 0; i < stores.length; i++) {
    for (let j = i + 1; j < stores.length; j++) {
      const [s1, s2] = [stores[i], stores[j]];
      const total = cents(
        priced.reduce((sum, r) => sum + Math.min(costAtStore(r, s1, loyalty).cost, costAtStore(r, s2, loyalty).cost), 0)
      );
      if (!bestTwo || total < bestTwo.total) {
        const covered = priced.filter((r) => r.alternativeOffers.some((o) => o.merchant === s1 || o.merchant === s2)).length;
        bestTwo = { stores: [s1, s2], total, covered };
      }
    }
  }

  // Audit 11 déc. (I1) : on prend l'offre la moins chère pour la quantité voulue (même calcul que les
  // autres options), pas celle au meilleur prix unitaire, sinon « 1 arrêt » coûtait plus.
  let optimal = 0;
  let loyaltySavings = 0;
  let priceMatchCount = 0;
  for (const r of priced) {
    const best = cheapestLineOffer(r, loyalty);
    if (!best) continue;
    const cost = plannerLineCost(best, r.staple.quantity, loyalty);
    optimal += cost;
    loyaltySavings += plannerLineCost(best, r.staple.quantity, new Set()) - cost;
    if (!sameStore(best.merchant, priceMatchStore)) priceMatchCount += 1;
  }
  const optimalTotal = cents(optimal);
  const saved = (total: number) => Math.max(0, cents(worstSingle - total));

  const simulations: TripSimulationOption[] = [];
  if (totalItems > 0) {
    simulations.push({
      mode: "price_match_one_stop",
      title: `1 seul arrêt chez ${priceMatchStore} + Imbattables`,
      stores: [priceMatchStore],
      estimatedTotal: optimalTotal,
      coveredItems: totalItems,
      totalItems,
      priceMatchCount,
      savingsVsWorst: saved(optimalTotal),
    });
    if (bestTwo) {
      simulations.push({
        mode: "two_stores",
        title: `Tournée 2 arrêts (${bestTwo.stores[0]} + ${bestTwo.stores[1]})`,
        stores: bestTwo.stores,
        estimatedTotal: bestTwo.total,
        coveredItems: bestTwo.covered,
        totalItems,
        priceMatchCount: 0,
        savingsVsWorst: saved(bestTwo.total),
      });
    }
    if (bestSingle) {
      simulations.push({
        mode: "single_store",
        title: `Tout acheter chez ${bestSingle.store} (sans Imbattable)`,
        stores: [bestSingle.store],
        estimatedTotal: bestSingle.total,
        coveredItems: bestSingle.covered,
        totalItems,
        priceMatchCount: 0,
        savingsVsWorst: saved(bestSingle.total),
      });
    }
  }
  // Audit 11 déc. (I1) : « Meilleur choix » = vraiment le total le plus bas.
  simulations.sort((a, b) => a.estimatedTotal - b.estimatedTotal);
  return { simulations, optimalTotal, loyaltySavings: Math.max(0, cents(loyaltySavings)) };
}

export interface TripLine {
  result: PlannerStapleResult;
  /** Magasin où passer à la caisse. */
  store: string;
  /** L'offre à prendre, ou `null` si l'article n'est pas dans la circulaire de ce magasin. */
  offer: FlyerItem | null;
  cost: number;
  /** Vrai si le prix vient d'un autre magasin et doit être égalé à la caisse. */
  isPriceMatch: boolean;
}

/** Le détail d'une façon de faire : où prendre chaque article. La somme des lignes est son total. */
export function tripLines(
  results: PlannerStapleResult[],
  trip: Pick<TripSimulationOption, "mode" | "stores">,
  loyalty: Set<LoyaltyProgram>
): TripLine[] {
  const lines: TripLine[] = [];
  for (const result of results) {
    if (result.alternativeOffers.length === 0) continue;
    if (trip.mode === "price_match_one_stop") {
      const offer = cheapestLineOffer(result, loyalty);
      if (!offer) continue;
      lines.push({
        result,
        store: trip.stores[0],
        offer,
        cost: plannerLineCost(offer, result.staple.quantity, loyalty),
        isPriceMatch: !sameStore(offer.merchant, trip.stores[0]),
      });
      continue;
    }
    const options = trip.stores
      .map((store) => ({ store, ...costAtStore(result, store, loyalty) }))
      // À prix égal, on préfère le magasin qui a vraiment l'article en circulaire.
      .sort((a, b) => a.cost - b.cost || Number(!a.offer) - Number(!b.offer));
    lines.push({ result, ...options[0], isPriceMatch: false });
  }
  return lines;
}

/** Points de fidélité déjà déduits du prix d'une offre (0 si la carte n'est pas cochée). */
export function loyaltyDiscount(offer: FlyerItem, loyalty: Set<LoyaltyProgram>): number {
  const net = effectivePlannerPrice(offer, loyalty);
  return offer.price !== null && net !== null ? Math.max(0, cents(offer.price - net)) : 0;
}
