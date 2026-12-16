import { isSoldByWeight } from "./compare-sort";
import { isHalalBadgedDeal } from "./deal-filters";
import { containsPorkOrAlcohol, formatCAD, formatPackSizeLabel, normalizeSearchText } from "./pricing";
import { detectQueryIntentLoose, matchesQueryIntent, passesFoodGuard } from "./query-relevance";
import { isStrictlyRelevantToQuery as matchesQueryTokens } from "./search-taxonomy";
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

/**
 * Audit déc. 2026 (§7.5) — Mode Halal. Deux cas :
 * - « certified » : viandes et charcuteries ; seulement les offres qui portent le badge 🌙 Halal
 *   (aucun repli sur une viande ordinaire : s'il n'y en a pas, on le dit) ;
 * - « natural » : lait, œufs, fruits, épicerie… ; halal par nature tant qu'il n'y a ni porc, ni alcool,
 *   ni gélatine.
 */
export type PlannerHalalScope = "certified" | "natural";

const CERTIFIED_HALAL_RE =
  /\b(viandes?|poulets?|boeuf|agneau|veau|dinde|haches?|steaks?|saucisses?|merguez|escalopes?|biftecks?|charcuteries?|pepperoni|salami|kefta|kafta|shawarma|cuisses?|poitrines?|pilons?|ailes?|cotelettes?|rotis?|brochettes?|burgers?|hamburgers?|smoked meat|mouton|halal)\b/;
const GELATIN_RE = /\b(gelatine|gelatin)\b/;

export function plannerHalalScope(stapleQuery: string): PlannerHalalScope {
  return CERTIFIED_HALAL_RE.test(normalizeSearchText(stapleQuery)) ? "certified" : "natural";
}

/**
 * Audit 16 déc. 2026 (5.D5) — Planificateur : un plan calculé pour une liste d'incontournables
 * ne survit pas à une liste VIDE. Quand le dernier incontournable est retiré, le plan retombe
 * à `null` (simulation, détail et bouton d'envoi groupé disparaissent avec lui).
 */
export function planForRemainingStaples<T>(plan: T | null, remainingStaples: number): T | null {
  return remainingStaples > 0 ? plan : null;
}

/** L'offre convient-elle en Mode Halal pour cet incontournable ? */
export function isPlannerHalalOffer(stapleQuery: string, item: FlyerItem): boolean {
  if (plannerHalalScope(stapleQuery) === "certified") return isHalalBadgedDeal(item);
  const text = `${item.name} ${item.description ?? ""}`;
  return !containsPorkOrAlcohol(text) && !GELATIN_RE.test(normalizeSearchText(text));
}

/** Mention halal affichée sur la suggestion (`null` hors Mode Halal). */
export function plannerHalalNote(stapleQuery: string, halal: boolean, found: boolean): string | null {
  if (!halal) return null;
  if (plannerHalalScope(stapleQuery) === "natural") return "🌙 Halal par nature : sans porc, alcool ni gélatine.";
  return found
    ? "🌙 Halal certifié : seulement les offres qui portent le badge Halal."
    : "🌙 Aucune offre halal certifiée cette semaine : rien n'est proposé à la place.";
}

export function effectivePlannerPrice(item: FlyerItem, activeLoyalty: Set<LoyaltyProgram>): number | null {
  if (item.price === null) return null;
  if (item.loyaltyInfo && item.loyaltyInfo.netPrice !== null && activeLoyalty.has(item.loyaltyInfo.program)) {
    return item.loyaltyInfo.netPrice;
  }
  return item.price;
}

/** Mots utiles d'un incontournable : sans « halal », parenthèses, formats ni quantités. */
function plannerTokenQuery(stapleQuery: string): string {
  return stapleQuery
    .replace(/\(.*?\)/g, " ")
    .replace(/\bhalal\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:%|kg|g|ml|l|lb|lbs|un\.?|oz)?(?=\s|$|\/)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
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
    // Audit déc. 2026 : sans famille connue (« saucisses », « riz basmati »), le mot cherché doit être
    // dans l'offre — Flipp renvoie aussi des « sauce St-Hubert » pour « saucisses ».
    if (!detectQueryIntentLoose(stapleQuery) && !matchesQueryTokens(it, plannerTokenQuery(stapleQuery))) return false;
    if (options.halal && !isPlannerHalalOffer(stapleQuery, it)) return false;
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
