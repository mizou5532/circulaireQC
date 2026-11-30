import { isSoldByWeight } from "./compare-sort";
import { formatCAD, formatPackSizeLabel } from "./pricing";
import { matchesQueryIntent, passesFoodGuard } from "./query-relevance";
import type { FlyerItem, LoyaltyProgram } from "./types";

/**
 * V3.5 (P0-5) — Moteur pur (testable) du Planificateur « Panier de la semaine ».
 *
 * 1. Filtre chaque incontournable par la garde alimentaire + l'intention de famille
 *    (fini le lait de coco pour « Lait », le pain de suif pour « Pain », les gobelets pour « Café »,
 *    le burger pour « Bœuf haché », le beurre à l'ail 125 g pour « Beurre 454 g »).
 * 2. Classe au vrai prix unitaire pour le vendu au poids (`$/lb`) : un poulet à 2,29 $/100 g
 *    (10,39 $/lb) ne bat JAMAIS une poitrine à 4,49 $/lb.
 * 3. Rend l'unité explicite sur chaque ligne (« prix au /lb · estimé 1 lb », « 454 g », « 12 un. »).
 */

const PORK_ALCOHOL_RE = /\b(porc|pork|bacon|jambon|ham|biere|bière|vin|lard|pepperoni|salami)\b/i;

export function effectivePlannerPrice(item: FlyerItem, activeLoyalty: Set<LoyaltyProgram>): number | null {
  if (item.price === null) return null;
  if (item.loyaltyInfo && item.loyaltyInfo.netPrice !== null && activeLoyalty.has(item.loyaltyInfo.program)) {
    return item.loyaltyInfo.netPrice;
  }
  return item.price;
}

export function filterPlannerOffers(
  stapleQuery: string,
  offers: FlyerItem[],
  options: { halal: boolean }
): FlyerItem[] {
  return offers.filter((it) => {
    if (it.price === null || it.price <= 0 || it.isRebateOnly) return false;
    if (!passesFoodGuard(it, stapleQuery)) return false;
    if (!matchesQueryIntent(it, stapleQuery, { loose: true })) return false;
    if (options.halal && PORK_ALCOHOL_RE.test(`${it.name} ${it.description ?? ""}`)) return false;
    return true;
  });
}

export type PlannerRankDimension = "weight" | "volume" | "price";

/**
 * Choisit la base de comparaison d'un incontournable : `$/lb` si au moins 2 offres (et ≥ 40 %)
 * exposent un prix au poids, `$/100 ml` idem pour le volume, sinon le prix net à l'emballage.
 */
export function choosePlannerDimension(offers: FlyerItem[]): PlannerRankDimension {
  if (offers.length === 0) return "price";
  const withLb = offers.filter((o) => (o.unitInfo?.perLb ?? 0) > 0).length;
  const withMl = offers.filter((o) => (o.unitInfo?.per100ml ?? 0) > 0).length;
  const enough = (n: number) => n >= 2 && n / offers.length >= 0.4;
  if (enough(withLb) && withLb >= withMl) return "weight";
  if (enough(withMl)) return "volume";
  return "price";
}

/** Compatibilité : la base retenue est-elle le poids ? */
export function isWeightBasedStaple(offers: FlyerItem[]): boolean {
  return choosePlannerDimension(offers) === "weight";
}

/** Valeur de classement nette (fidélité incluse) dans la dimension retenue ; `null` = inconnue. */
export function plannerRankValue(
  offer: FlyerItem,
  activeLoyalty: Set<LoyaltyProgram>,
  dimension: PlannerRankDimension | boolean
): number | null {
  const dim: PlannerRankDimension =
    dimension === true ? "weight" : dimension === false ? "price" : dimension;
  const eff = effectivePlannerPrice(offer, activeLoyalty);
  if (eff === null) return null;
  if (dim === "price") return eff;
  const base = dim === "weight" ? offer.unitInfo?.perLb ?? null : offer.unitInfo?.per100ml ?? null;
  if (base === null || base <= 0 || offer.price === null || offer.price <= 0) return null;
  return Math.round(base * (eff / offer.price) * 100) / 100;
}

export function sortPlannerOffers(offers: FlyerItem[], activeLoyalty: Set<LoyaltyProgram>): FlyerItem[] {
  const dimension = choosePlannerDimension(offers);
  return [...offers].sort((a, b) => {
    const va = plannerRankValue(a, activeLoyalty, dimension);
    const vb = plannerRankValue(b, activeLoyalty, dimension);
    if (va !== null && vb !== null && va !== vb) return va - vb;
    if (va !== null && vb === null) return -1;
    if (va === null && vb !== null) return 1;
    // Sans valeur comparable dans la dimension : départage au prix net
    const pa = effectivePlannerPrice(a, activeLoyalty) ?? Number.POSITIVE_INFINITY;
    const pb = effectivePlannerPrice(b, activeLoyalty) ?? Number.POSITIVE_INFINITY;
    if (pa !== pb) return pa - pb;
    return a.id - b.id;
  });
}

/**
 * Coût d'une ligne du panier : un article vendu au poids est compté à `quantité × $/lb`
 * (quantité = livres estimées), un emballage à `quantité × prix net`.
 */
export function plannerLineCost(
  offer: FlyerItem,
  quantity: number,
  activeLoyalty: Set<LoyaltyProgram>
): number {
  const eff = effectivePlannerPrice(offer, activeLoyalty) ?? 0;
  const qty = Math.max(1, quantity);
  if (isSoldByWeight(offer.unitInfo) && offer.unitInfo?.perLb && offer.price) {
    return Math.round(offer.unitInfo.perLb * (eff / offer.price) * qty * 100) / 100;
  }
  return Math.round(eff * qty * 100) / 100;
}

/** Libellé explicite de l'unité / du format utilisé pour le calcul. */
export function describePlannerUnit(offer: FlyerItem, quantity: number): string {
  const qty = Math.max(1, quantity);
  if (isSoldByWeight(offer.unitInfo) && offer.unitInfo?.perLb) {
    return `prix au poids : ${formatCAD(offer.unitInfo.perLb)}/lb · estimé ${qty} lb`;
  }
  const pack = formatPackSizeLabel(offer.unitInfo ?? null);
  if (pack) return qty > 1 ? `${qty} × ${pack}` : `format ${pack}`;
  return qty > 1 ? `${qty} × format du circulaire` : "format du circulaire (à vérifier)";
}
