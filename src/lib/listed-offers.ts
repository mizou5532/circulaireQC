import { adaptWeightTextInSentence, formatCAD, formatUnitBadge, weightMetricValue } from "./pricing";
import { merchantCanonicalKey } from "./product-matcher";
import type { ComparableOffer, NormalizedUnitInfo, WeightDisplayUnit } from "./types";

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
  if (!u || u.needsCheck) return null;
  const gVal = weightMetricValue(u, "100g");
  if (gVal !== null) return { dim: "g", value: gVal };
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
export function cheaperElsewhereSentence(
  ref: ListedReference,
  cheaper: CheaperListedOffer,
  weightUnit: WeightDisplayUnit = "100g"
): string {
  const { offer, basis } = cheaper;
  const bestUnit = formatUnitBadge(offer.unitInfo, weightUnit);
  const refUnit = formatUnitBadge(ref.unitInfo, weightUnit);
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
  shown: ListedOffer[],
  weightUnit: WeightDisplayUnit = "100g"
): string {
  if (summaryMatchesListedOffers(cited, shown)) {
    // Si le verdict cite une offre listée moins chère au prix unitaire, on la reformate avec
    // les valeurs exactes de unitInfo pour éviter un mélange $/100g et $/lb dans la même phrase.
    if (cited) {
      const matched = shown.find((o) => o.id === cited.id && o.flyerId === cited.flyerId);
      if (matched) {
        const unitCheaper = cheaperListedOffer(ref, [matched]);
        if (unitCheaper && unitCheaper.basis === "unit") {
          return cheaperElsewhereSentence(ref, unitCheaper, weightUnit);
        }
      }
    }
    return adaptWeightTextInSentence(summary, weightUnit);
  }
  const cheaper = cheaperListedOffer(ref, shown);
  return cheaper ? cheaperElsewhereSentence(ref, cheaper, weightUnit) : "Offre dans la norme des circulaires actuels au Québec.";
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

export interface ListedComparableOfferInput {
  price: number | null;
  isRebateOnly?: boolean;
  unitInfo?: NormalizedUnitInfo | null;
}

export interface ListedComparableRange {
  /** Offres utilisées dans le calcul (sur la même échelle). */
  count: number;
  /** Total des offres listées avec un prix (avant éventuel retrait d'offres sans format). */
  totalPriced: number;
  /** « unit » quand les formats diffèrent ou sont vendus au poids ; « price » quand le format est identique. */
  mode: "unit" | "price";
  dimension: "g" | "ml" | "u" | null;
  /** Suffixe d'unité : "/100g", "/lb", "/100ml", "/u." ou "". */
  unitSuffix: string;
  /** Libellé clair pour la légende : "au 100 g", "à la livre", "au 100 ml", "à l'unité" ou null. */
  basisLabel: string | null;
  minValue: number | null;
  medianValue: number | null;
  maxValue: number | null;
  /** Valeur de l'offre mise en avant, sur LA MÊME échelle que min/median/max. */
  currentValue: number | null;
  /** Position 4..96 % de currentValue entre minValue et maxValue (null sans écart). */
  gaugePct: number | null;
}

function isSoldByWeightUnit(u: NormalizedUnitInfo | null | undefined): boolean {
  if (!u || u.needsCheck) return false;
  if (u.pricedPer === "lb" || u.pricedPer === "kg" || u.pricedPer === "100g") return true;
  if (u.rawUnit === "lb" && u.quantity === 1) return true;
  return false;
}

function normalizedUnitSizeForComparison(u: NormalizedUnitInfo | null | undefined): { dim: "g" | "ml" | "u"; size: number } | null {
  if (!u || u.needsCheck || !Number.isFinite(u.quantity) || u.quantity <= 0) return null;
  if (u.rawUnit === "lb") return { dim: "g", size: u.quantity * 453.59237 };
  if (u.rawUnit === "g") return { dim: "g", size: u.quantity };
  if (u.rawUnit === "ml") return { dim: "ml", size: u.quantity };
  if (u.rawUnit === "u." || u.rawUnit === "unité") return { dim: "u", size: u.quantity };
  return null;
}

function metricInUnit(
  u: NormalizedUnitInfo | null | undefined,
  weightUnit: WeightDisplayUnit
): { dim: "g" | "ml" | "u"; value: number } | null {
  if (!u || u.needsCheck) return null;
  const gVal = weightMetricValue(u, weightUnit);
  if (gVal !== null) return { dim: "g", value: gVal };
  if (u.per100ml != null && Number.isFinite(u.per100ml) && u.per100ml > 0) {
    return { dim: "ml", value: u.per100ml };
  }
  if (u.perUnit != null && Number.isFinite(u.perUnit) && u.perUnit > 0) {
    return { dim: "u", value: u.perUnit };
  }
  return null;
}

function summarizeSortedValues(values: number[]): { min: number; median: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
  return { min: sorted[0], median, max: sorted[n - 1] };
}

/**
 * Fourchette comparable pour la jauge « Position du prix » :
 * - Ne mélange JAMAIS des prix au `/lb` et des sacs (ex. 1,88 $/lb vs sac de 1,36 kg à 2,88 $),
 *   ni des formats différents (ex. 400 g vs 454 g, 125 g vs 454 g, 250 ml vs caisse 12×250 ml).
 * - Bascule automatiquement au prix unitaire comparable (`$/100g` ou `$/lb` selon le choix de
 *   l'utilisateur, `$/100ml`, `$/u.`) dès que les formats diffèrent de > 3 % ou sont vendus au poids.
 * - Garantit que `currentValue` est TOUJOURS sur la même échelle que `minValue / medianValue / maxValue`.
 */
export function listedComparableRange(
  listed: ListedComparableOfferInput[],
  options?: {
    weightUnit?: WeightDisplayUnit;
    currentOffer?: ListedComparableOfferInput | null;
  }
): ListedComparableRange {
  const weightUnit: WeightDisplayUnit = options?.weightUnit ?? "100g";
  const priced = listed.filter(
    (o): o is ListedComparableOfferInput & { price: number } => isPriced(o)
  );
  const totalPriced = priced.length;

  if (totalPriced === 0) {
    return {
      count: 0,
      totalPriced: 0,
      mode: "price",
      dimension: null,
      unitSuffix: "",
      basisLabel: null,
      minValue: null,
      medianValue: null,
      maxValue: null,
      currentValue: null,
      gaugePct: null,
    };
  }

  const currentOffer = options?.currentOffer ?? priced[0];
  const currentHasPrice = Boolean(currentOffer && isPriced(currentOffer));

  // Regrouper les offres par dimension unitaire ("g", "ml", "u")
  const byDim: Record<"g" | "ml" | "u", Array<{ offer: ListedComparableOfferInput; value: number }>> = {
    g: [],
    ml: [],
    u: [],
  };
  for (const o of priced) {
    const m = metricInUnit(o.unitInfo, weightUnit);
    if (m) byDim[m.dim].push({ offer: o, value: m.value });
  }

  // Dimension dominante (poids > volume > unité en cas d'égalité)
  const dims: Array<"g" | "ml" | "u"> = ["g", "ml", "u"];
  let domDim: "g" | "ml" | "u" | null = null;
  let domCount = 0;
  for (const d of dims) {
    if (byDim[d].length > domCount) {
      domCount = byDim[d].length;
      domDim = d;
    }
  }

  const currentMetric = currentHasPrice ? metricInUnit(currentOffer?.unitInfo, weightUnit) : null;

  // Faut-il passer en échelle unitaire ?
  // OUI si (a) des offres sont vendues au poids (/lb, /kg, /100g) — même s'il n'y en a qu'une seule !
  // OU (b) les formats diffèrent de > 3 % (ex. réduflation 400 g vs 454 g, 375 g vs 400 g, 1,54 L vs 1,75 L)
  // dans la dimension dominante — ET que l'offre courante possède bien une valeur dans cette dimension.
  let useUnitScale = false;
  if (domDim && currentMetric && currentMetric.dim === domDim) {
    const entries = byDim[domDim];
    const anySoldByWeight = domDim === "g" && entries.some((e) => isSoldByWeightUnit(e.offer.unitInfo));
    if (domCount >= 2) {
      const sizes = entries
        .map((e) => normalizedUnitSizeForComparison(e.offer.unitInfo))
        .filter((s): s is { dim: "g" | "ml" | "u"; size: number } => s !== null && s.dim === domDim)
        .map((s) => s.size);
      const hasDifferentSizes =
        sizes.length >= 2 && Math.max(...sizes) > Math.min(...sizes) * 1.03;
      if (anySoldByWeight || hasDifferentSizes) {
        useUnitScale = true;
      }
    } else if (domCount === 1 && anySoldByWeight) {
      useUnitScale = true;
    }
  }

  if (useUnitScale && domDim && currentMetric) {
    const values = byDim[domDim].map((e) => e.value);
    const stats = summarizeSortedValues(values);
    const unitSuffix =
      domDim === "g" ? (weightUnit === "lb" ? "/lb" : "/100g") : domDim === "ml" ? "/100ml" : "/u.";
    const basisLabel =
      domDim === "g"
        ? weightUnit === "lb"
          ? "à la livre"
          : "au 100 g"
        : domDim === "ml"
          ? "au 100 ml"
          : "à l'unité";
    return {
      count: values.length,
      totalPriced,
      mode: "unit",
      dimension: domDim,
      unitSuffix,
      basisLabel,
      minValue: stats.min,
      medianValue: stats.median,
      maxValue: stats.max,
      currentValue: currentMetric.value,
      gaugePct: gaugePercentInRange(currentMetric.value, stats.min, stats.max),
    };
  }

  // Repli au prix affiché : si l'offre courante n'est pas vendue au poids (/lb, /kg), ne jamais
  // mélanger des prix au /lb dans les bornes Bas / Méd. / Haut d'offres au paquet / sans format.
  const currentIsPerWeight = isSoldByWeightUnit(currentOffer?.unitInfo);
  const comparableByPrice = currentIsPerWeight
    ? priced
    : priced.filter((o) => !isSoldByWeightUnit(o.unitInfo));
  const pool = comparableByPrice.length > 0 ? comparableByPrice : priced;
  const rawPrices = pool.map((o) => o.price as number);
  const stats = summarizeSortedValues(rawPrices);
  const currentPrice = currentHasPrice ? (currentOffer!.price as number) : null;
  return {
    count: rawPrices.length,
    totalPriced,
    mode: "price",
    dimension: null,
    unitSuffix: "",
    basisLabel: null,
    minValue: stats.min,
    medianValue: stats.median,
    maxValue: stats.max,
    currentValue: currentPrice,
    gaugePct: gaugePercentInRange(currentPrice, stats.min, stats.max),
  };
}
