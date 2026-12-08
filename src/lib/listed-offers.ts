import { formatCAD } from "./pricing";
import { merchantCanonicalKey } from "./product-matcher";
import type { ComparableOffer, NormalizedUnitInfo } from "./types";

/**
 * Audit déc. 2026 (§6.3) — badges, « Bas », médiane et « moins cher chez » d'après LA LISTE AFFICHÉE.
 *
 * Avant, l'inspecteur montrait un « Bas » et une médiane qui mêlaient l'historique et Statistique
 * Canada aux offres de la semaine (céleri : Bas 1,93 $ avec 0 offre listée ; pain : médiane avec
 * 0 offre ailleurs), « meilleur prix observé » alors qu'une offre moins chère était listée, et
 * « moins cher chez … » citait des offres absentes de la liste. Ces fonctions servent au serveur
 * (résumé de la fiche) et aux écrans (inspecteur), sur les mêmes offres que celles affichées.
 */

/** L'offre regardée (la référence). */
export interface ListedReference {
  merchant: string;
  price: number | null;
  unitInfo: NormalizedUnitInfo | null | undefined;
}

type ListedOffer = Pick<
  ComparableOffer,
  "id" | "flyerId" | "merchant" | "price" | "priceDisplay" | "unitInfo" | "formatDiffers" | "isRebateOnly"
>;

export interface CheaperListedOffer<T extends ListedOffer = ListedOffer> {
  offer: T;
  /** « unit » : comparé au 100 g / 100 ml / unité (formats différents) ; « price » : même format. */
  basis: "unit" | "price";
}

function unitMetric(u: NormalizedUnitInfo | null | undefined): { dim: "g" | "ml" | "u"; value: number } | null {
  if (!u) return null;
  if (u.per100g != null && u.per100g > 0) return { dim: "g", value: u.per100g };
  if (u.per100ml != null && u.per100ml > 0) return { dim: "ml", value: u.per100ml };
  if (u.perUnit != null && u.perUnit > 0) return { dim: "u", value: u.perUnit };
  return null;
}

function isPriced(o: { price: number | null; isRebateOnly?: boolean }): o is { price: number; isRebateOnly?: boolean } {
  return !o.isRebateOnly && o.price !== null && Number.isFinite(o.price) && o.price > 0;
}

/** Les offres listées d'une AUTRE bannière que l'offre regardée, avec un prix. */
function othersOf<T extends ListedOffer>(ref: ListedReference, listed: T[]): T[] {
  const refKey = merchantCanonicalKey(ref.merchant);
  return listed.filter((o) => isPriced(o) && merchantCanonicalKey(o.merchant) !== refKey);
}

/**
 * « Bas », « Haut » et médiane de la semaine : l'offre regardée + les offres listées du même format
 * (on ne compare pas un 4 L et un 1 L au prix total). Pas de médiane sans au moins une autre offre.
 */
export function listedOfferStats(
  ref: ListedReference,
  listed: ListedOffer[]
): { otherCount: number; minPrice: number | null; medianPrice: number | null; maxPrice: number | null } {
  const sameFormat = listed.filter((o) => isPriced(o) && !o.formatDiffers).map((o) => o.price as number);
  const pool = [...sameFormat, ...(isPriced(ref) ? [ref.price as number] : [])].sort((a, b) => a - b);
  if (!pool.length) return { otherCount: 0, minPrice: null, medianPrice: null, maxPrice: null };
  return {
    otherCount: sameFormat.length,
    minPrice: pool[0],
    medianPrice: sameFormat.length > 0 ? pool[Math.floor(pool.length / 2)] : null,
    maxPrice: pool[pool.length - 1],
  };
}

/**
 * L'offre listée ailleurs qui est vraiment moins chère : au prix unitaire quand des formats diffèrent
 * (au moins 6 % de moins), sinon au prix, même format (au moins 0,05 $ de moins). Même règle qu'avant
 * dans la fiche, mais SEULEMENT parmi les offres affichées.
 */
export function cheaperListedOffer<T extends ListedOffer>(ref: ListedReference, listed: T[]): CheaperListedOffer<T> | null {
  if (!isPriced(ref)) return null;
  const price = ref.price as number;
  const others = othersOf(ref, listed);
  if (!others.length) return null;
  const hasAnyFormatDiff = listed.some((o) => o.formatDiffers);
  const target = unitMetric(ref.unitInfo);

  if (hasAnyFormatDiff && target) {
    const ranked = others
      .map((o) => ({ o, m: unitMetric(o.unitInfo) }))
      .filter((x): x is { o: T; m: { dim: "g" | "ml" | "u"; value: number } } => x.m !== null && x.m.dim === target.dim)
      .sort((a, b) => a.m.value - b.m.value);
    if (ranked.length && ranked[0].m.value < target.value * 0.94) return { offer: ranked[0].o, basis: "unit" };
    return null;
  }

  const best = others
    .filter((o) => !o.formatDiffers && (o.price as number) < price - 0.05)
    .sort((a, b) => (a.price as number) - (b.price as number))[0];
  return best ? { offer: best, basis: "price" } : null;
}

/**
 * « Meilleur prix » permis seulement si au moins une autre offre est listée ET qu'aucune ne coûte
 * moins : au prix unitaire quand les deux le connaissent (même dimension), sinon au prix affiché.
 */
export function isCheapestAmongListed(ref: ListedReference, listed: ListedOffer[]): boolean {
  if (!isPriced(ref)) return false;
  const price = ref.price as number;
  const others = othersOf(ref, listed);
  if (!others.length) return false;
  const target = unitMetric(ref.unitInfo);
  return others.every((o) => {
    const m = unitMetric(o.unitInfo);
    if (target && m && m.dim === target.dim) return m.value >= target.value * 0.98;
    return (o.price as number) >= price - 0.04;
  });
}

/** Phrase « moins cher chez … » qui cite une offre de la liste (jamais une offre cachée). */
export function cheaperElsewhereSentence(ref: ListedReference, cheaper: CheaperListedOffer): string {
  const { offer, basis } = cheaper;
  const bestUnit = offer.unitInfo?.displayBadge;
  const refUnit = ref.unitInfo?.displayBadge;
  if (basis === "unit" && bestUnit && refUnit) {
    return `Meilleur prix au format ailleurs cette semaine : ${offer.priceDisplay} (${bestUnit}) chez ${offer.merchant} contre ${refUnit} ici.`;
  }
  const savings = ref.price !== null && offer.price !== null ? Math.round((ref.price - offer.price) * 100) / 100 : null;
  return `${formatCAD(savings)} moins cher chez ${offer.merchant} (${formatCAD(offer.price)}) — idéal pour un Imbattable !`;
}

/** La mention du résumé cite-t-elle une offre présente dans la liste affichée ? (`null` = aucune mention) */
export function summaryMatchesListedOffers(
  cited: { id: number; flyerId: number } | null | undefined,
  shown: Array<Pick<ComparableOffer, "id" | "flyerId">>
): boolean {
  if (!cited) return true;
  return shown.some((o) => o.id === cited.id && o.flyerId === cited.flyerId);
}

/**
 * Résumé à afficher sous une liste d'offres : celui du serveur s'il cite une offre bien affichée
 * (ou aucune) ; sinon la phrase est refaite d'après la liste affichée (offre expirée depuis le
 * calcul, filtre « Même marque seulement »…), pour ne jamais citer une offre absente.
 */
export function summaryForShownOffers(
  summary: string,
  cited: { id: number; flyerId: number } | null | undefined,
  ref: ListedReference,
  shown: ListedOffer[]
): string {
  if (summaryMatchesListedOffers(cited, shown)) return summary;
  const cheaper = cheaperListedOffer(ref, shown);
  return cheaper ? cheaperElsewhereSentence(ref, cheaper) : "Offre dans la norme des circulaires actuels au Québec.";
}

/**
 * Audit déc. 2026 (§9.1) — Radar Prix des favoris : « Bas », « Méd. » et « Haut » calculés sur
 * EXACTEMENT les offres listées dans la fiche (toutes tailles confondues, comme la liste), et non
 * plus sur l'historique d'un seul produit. Les offres sans prix (rabais seul) ne comptent pas.
 */
export function listedPriceRange(
  listed: { price: number | null; isRebateOnly?: boolean }[]
): { count: number; minPrice: number | null; medianPrice: number | null; maxPrice: number | null } {
  const prices = listed
    .filter(isPriced)
    .map((o) => o.price as number)
    .sort((a, b) => a - b);
  const n = prices.length;
  if (!n) return { count: 0, minPrice: null, medianPrice: null, maxPrice: null };
  const mid = Math.floor(n / 2);
  const median = n % 2 ? prices[mid] : Math.round(((prices[mid - 1] + prices[mid]) / 2) * 100) / 100;
  return { count: n, minPrice: prices[0], medianPrice: median, maxPrice: prices[n - 1] };
}

/** Position (4 à 96 %) d'un prix dans la fourchette des offres listées ; `null` sans fourchette. */
export function gaugePercentInRange(price: number | null, min: number | null, max: number | null): number | null {
  if (price === null || min === null || max === null || !(max > min)) return null;
  const pct = ((price - min) / (max - min)) * 100;
  return Math.max(4, Math.min(96, Math.round(pct)));
}
