/**
 * V4.3 — Navigation universelle des offres (« Aperçu d'offre » + « Voir dans le circulaire » + « ← Retour »).
 *
 * Moteur 100 % pur (aucun React, aucun DOM) partagé par l'Inspecteur du circulaire, la Fiche produit,
 * Mes Favoris, Comparer, Aubaines et Ma liste :
 *  - `OfferPeek` : forme unique d'une offre, qu'elle vienne d'un `FlyerItem`, d'une `ComparableOffer`
 *    (comparaison multi-magasins) ou d'un article de `Ma liste`.
 *  - `describeOfferFormat` : quantité / format lisible (« 12 × 355 ml », « 454 g », « Au poids (/lb) »).
 *  - `compareOfferToReference` : verdict honnête vs le produit de départ (au 100 g/ml quand c'est
 *    possible, sinon au prix total seulement si le format est le même).
 *  - `explainOfferMatch` : « Pourquoi cette suggestion ? » (même type, même marque, même format…)
 *    pour savoir en un coup d'œil si c'est vraiment le bon produit.
 *  - `resolveFlyerPageIndex` : page exacte d'un article dans son circulaire (saut précis).
 *  - `NavReturnPoint` : point de retour (circulaire + page + article, ou onglet + contexte) pour revenir
 *    exactement là où l'on était.
 */
import { analyzeProductAnatomy, type ProductAnatomy } from "./product-anatomy";
import { classifyAisle, convertWeightBadgeText, formatCAD, formatUnitBadge } from "./pricing";
import type {
  ComparableOffer,
  DietaryTag,
  FlyerItem,
  FlyerPage,
  FlyerSummary,
  FlyerTrapWarning,
  GroceryAisle,
  NormalizedUnitInfo,
  ShoppingListItem,
  WeightDisplayUnit,
} from "./types";
import type { NavTab } from "./url-nav";

export interface OfferPeek {
  /** Clé stable `${flyerId}-${id}` */
  key: string;
  id: number;
  flyerId: number;
  merchant: string;
  merchantLogo: string | null;
  name: string;
  brand: string | null;
  description: string | null;
  saleStory: string | null;
  price: number | null;
  originalPrice: number | null;
  priceDisplay: string;
  prePriceText: string | null;
  postPriceText: string | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  unitInfo: NormalizedUnitInfo | null;
  aisle: GroceryAisle;
  pageNumber: number | null;
  discountPercent: number | null;
  isRebateOnly: boolean;
  instantRebateAmount: number | null;
  dietaryTags: DietaryTag[];
  trapWarnings: FlyerTrapWarning[];
  storeUrl: string | null;
  formatLabel: string | null;
  isSameBrand: boolean | null;
  formatDiffers: boolean | null;
  /** Article d'origine (coordonnées exactes dans le circulaire) quand on le connaît. */
  source: FlyerItem | null;
  /**
   * Audit déc. 2026 (§6.1) : la note /10 de l'offre telle que sa propre carte l'affiche, quand le
   * serveur l'a calculée sur l'offre complète (offres « ailleurs » de la fiche). Sinon null.
   */
  score10?: number | null;
}

function computeDiscountPercent(price: number | null, originalPrice: number | null): number | null {
  if (price === null || originalPrice === null || originalPrice <= 0 || originalPrice <= price) {
    return null;
  }
  return Math.round(((originalPrice - price) / originalPrice) * 100);
}

export function offerPeekKey(flyerId: number, id: number): string {
  return `${flyerId}-${id}`;
}

export function offerPeekFromFlyerItem(item: FlyerItem): OfferPeek {
  return {
    key: offerPeekKey(item.flyerId, item.id),
    id: item.id,
    flyerId: item.flyerId,
    merchant: item.merchant,
    merchantLogo: item.merchantLogo ?? null,
    name: item.name,
    brand: item.brand ?? null,
    description: item.description ?? null,
    saleStory: item.saleStory ?? null,
    price: item.price,
    originalPrice: item.originalPrice,
    priceDisplay: item.priceDisplay,
    prePriceText: item.prePriceText ?? null,
    postPriceText: item.postPriceText ?? null,
    cutoutImageUrl: item.cutoutImageUrl ?? null,
    validFrom: item.validFrom ?? null,
    validTo: item.validTo ?? null,
    unitInfo: item.unitInfo ?? null,
    aisle: item.aisle,
    pageNumber: item.pageNumber ?? null,
    discountPercent:
      item.discountPercent ?? computeDiscountPercent(item.price, item.originalPrice),
    isRebateOnly: Boolean(item.isRebateOnly),
    instantRebateAmount: item.instantRebateAmount ?? null,
    dietaryTags: item.dietaryTags ?? [],
    trapWarnings: item.trapWarnings ?? [],
    storeUrl: null,
    formatLabel: null,
    isSameBrand: null,
    formatDiffers: null,
    source: item,
  };
}

export function offerPeekFromComparable(offer: ComparableOffer): OfferPeek {
  return {
    key: offerPeekKey(offer.flyerId, offer.id),
    id: offer.id,
    flyerId: offer.flyerId,
    merchant: offer.merchant,
    merchantLogo: offer.merchantLogo ?? null,
    name: offer.name,
    brand: offer.brand ?? null,
    description: null,
    saleStory: offer.saleStory ?? null,
    price: offer.price,
    originalPrice: offer.originalPrice,
    priceDisplay: offer.priceDisplay,
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: offer.cutoutImageUrl ?? null,
    validFrom: offer.validFrom ?? null,
    validTo: offer.validTo ?? null,
    unitInfo: offer.unitInfo ?? null,
    aisle: classifyAisle(offer.name, offer.saleStory),
    pageNumber: null,
    discountPercent: computeDiscountPercent(offer.price, offer.originalPrice),
    isRebateOnly: Boolean(offer.isRebateOnly),
    instantRebateAmount: offer.instantRebateAmount ?? null,
    dietaryTags: offer.dietaryTags ?? [],
    trapWarnings: [],
    storeUrl: offer.storeUrl ?? null,
    formatLabel: offer.formatLabel ?? null,
    isSameBrand: typeof offer.isSameBrand === "boolean" ? offer.isSameBrand : null,
    formatDiffers: typeof offer.formatDiffers === "boolean" ? offer.formatDiffers : null,
    source: null,
    score10: typeof offer.score10 === "number" && Number.isFinite(offer.score10) ? offer.score10 : null,
  };
}

/** Article de « Ma liste » → offre navigable (null si l'article n'a jamais été vu dans un circulaire). */
export function offerPeekFromListItem(entry: ShoppingListItem): OfferPeek | null {
  if (!entry.flyerId || !entry.flyerItemId) return null;
  return {
    key: offerPeekKey(entry.flyerId, entry.flyerItemId),
    id: entry.flyerItemId,
    flyerId: entry.flyerId,
    merchant: entry.merchant,
    merchantLogo: null,
    name: entry.name,
    brand: null,
    description: null,
    saleStory: entry.saleStory ?? null,
    price: entry.price,
    originalPrice: entry.originalPrice,
    priceDisplay: entry.price !== null ? formatCAD(entry.price) : "Voir en magasin",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: entry.cutoutImageUrl ?? null,
    validFrom: entry.validFrom ?? null,
    validTo: entry.validTo ?? null,
    unitInfo: null,
    aisle: entry.aisle,
    pageNumber: null,
    discountPercent: computeDiscountPercent(entry.price, entry.originalPrice),
    isRebateOnly: false,
    instantRebateAmount: null,
    dietaryTags: [],
    trapWarnings: [],
    storeUrl: null,
    formatLabel: entry.unitBadge ?? null,
    isSameBrand: null,
    formatDiffers: null,
    source: null,
  };
}

/** Une offre est navigable vers son circulaire quand on connaît son circulaire ET son article. */
export function isNavigableOffer(peek: Pick<OfferPeek, "id" | "flyerId">): boolean {
  return Number.isFinite(peek.flyerId) && peek.flyerId > 0 && Number.isFinite(peek.id) && peek.id > 0;
}

/** Offre → `FlyerItem` (pour + Liste, ★ Suivre et la fiche complète). */
export function offerPeekToFlyerItem(peek: OfferPeek): FlyerItem {
  if (peek.source) return peek.source;
  return {
    id: peek.id,
    flyerId: peek.flyerId,
    merchant: peek.merchant,
    merchantLogo: peek.merchantLogo,
    name: peek.name,
    brand: peek.brand,
    description: peek.description,
    saleStory: peek.saleStory,
    price: peek.price,
    originalPrice: peek.originalPrice,
    priceDisplay: peek.priceDisplay,
    prePriceText: peek.prePriceText,
    postPriceText: peek.postPriceText,
    cutoutImageUrl: peek.cutoutImageUrl,
    validFrom: peek.validFrom,
    validTo: peek.validTo,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    pageNumber: peek.pageNumber ?? undefined,
    aisle: peek.aisle,
    normalizedKey: peek.name.toLowerCase(),
    unitInfo: peek.unitInfo,
    discountPercent: peek.discountPercent,
    isRebateOnly: peek.isRebateOnly,
    instantRebateAmount: peek.instantRebateAmount,
    dietaryTags: peek.dietaryTags,
    trapWarnings: peek.trapWarnings,
  };
}

/** Retire les doublons (même circulaire + même article) en gardant l'ordre. */
export function dedupeOfferPeeks(list: OfferPeek[]): OfferPeek[] {
  const seen = new Set<string>();
  const out: OfferPeek[] = [];
  for (const p of list) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

function anatomyOf(peek: OfferPeek): ProductAnatomy {
  return analyzeProductAnatomy({
    name: peek.name,
    brand: peek.brand,
    description: peek.description,
    saleStory: peek.saleStory,
    postPriceText: peek.postPriceText,
    price: peek.price,
    unitInfo: peek.unitInfo,
    aisle: peek.aisle,
    merchant: peek.merchant,
  });
}

export interface OfferFormatDescription {
  /** Phrase principale : « 12 × 355 ml », « 454 g », « Au poids (/lb) » ou « Format non précisé » */
  headline: string;
  /** Vrai quand le circulaire ne précise aucun format exploitable. */
  isUnknown: boolean;
  packCount: number;
  perContainerSize: string | null;
  totalSizeLabel: string | null;
  perContainerBadge: string | null;
  unitPriceBadge: string | null;
  brand: string | null;
  cleanName: string;
  familyLabel: string | null;
  variants: string[];
}

export function describeOfferFormat(
  peek: OfferPeek,
  weightUnit: WeightDisplayUnit = "100g"
): OfferFormatDescription {
  const a = anatomyOf(peek);
  const unit = peek.unitInfo ?? null;
  let headline: string | null = null;
  if (unit?.rawUnit === "lb" && unit.quantity === 1) {
    headline = "Vendu au poids (prix à la livre)";
  } else if (a.packCount >= 2 && a.perContainerSize) {
    headline = `${a.packCount} × ${a.perContainerSize}`;
  } else {
    headline =
      a.formatSummary ??
      a.totalSizeLabel ??
      convertWeightBadgeText(peek.formatLabel, weightUnit) ??
      null;
  }
  const isUnknown = !headline;
  return {
    headline: headline ?? "Format non précisé dans le circulaire",
    isUnknown,
    packCount: a.packCount,
    perContainerSize: a.perContainerSize,
    totalSizeLabel: a.totalSizeLabel,
    perContainerBadge: a.perContainerBadge,
    unitPriceBadge:
      formatUnitBadge(unit, weightUnit) ?? convertWeightBadgeText(a.unitPriceBadge, weightUnit),
    brand: a.brand ?? peek.brand,
    cleanName: a.cleanName || peek.name,
    familyLabel: a.familyLabel,
    variants: a.variants,
  };
}

type UnitDimension = "g" | "ml";

/** Prix au 100 g (les /lb sont convertis) ou au 100 ml. */
export function unitMetricOf(
  unit: NormalizedUnitInfo | null | undefined
): { dim: UnitDimension; value: number } | null {
  if (!unit) return null;
  if (typeof unit.per100g === "number" && unit.per100g > 0) return { dim: "g", value: unit.per100g };
  if (typeof unit.perLb === "number" && unit.perLb > 0) {
    return { dim: "g", value: Math.round((unit.perLb / 4.5359237) * 10000) / 10000 };
  }
  if (typeof unit.per100ml === "number" && unit.per100ml > 0) {
    return { dim: "ml", value: unit.per100ml };
  }
  return null;
}

export interface OfferReferenceComparison {
  verdict: "cheaper" | "pricier" | "same" | "unknown";
  basis: "unit" | "price" | "none";
  /** Dimension unitaire comparée ("g" poids ou "ml" volume) quand `basis === "unit"`. */
  dim?: UnitDimension | null;
  /** Écart relatif (négatif = moins cher que la référence), en % arrondi */
  deltaPct: number | null;
  /** Écart en dollars sur le prix total (seulement si `basis === "price"`) */
  deltaDollars: number | null;
  label: string;
}

/**
 * Compare honnêtement une offre au produit de départ :
 *  1. Au 100 g / à la livre / au 100 ml quand les deux prix unitaires existent dans la même dimension.
 *  2. Au prix total uniquement quand le format est équivalent (sinon le « moins cher » serait faux :
 *     325 ml à 2,00 $ n'est pas moins cher que 1,36 L à 3,97 $).
 */
export function compareOfferToReference(
  offer: OfferPeek,
  reference: OfferPeek | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): OfferReferenceComparison {
  const none: OfferReferenceComparison = {
    verdict: "unknown",
    basis: "none",
    dim: null,
    deltaPct: null,
    deltaDollars: null,
    label: "",
  };
  if (!reference) return none;
  if (offer.key === reference.key) {
    return { ...none, verdict: "same", label: "C'est l'offre de départ" };
  }

  const om = unitMetricOf(offer.unitInfo);
  const rm = unitMetricOf(reference.unitInfo);
  if (om && rm && om.dim === rm.dim) {
    const pct = Math.round(((om.value - rm.value) / rm.value) * 100);
    const dimLabel = om.dim === "g" ? (weightUnit === "lb" ? "à la livre" : "au 100 g") : "au 100 ml";
    if (Math.abs(pct) <= 2) {
      return {
        verdict: "same",
        basis: "unit",
        dim: om.dim,
        deltaPct: pct,
        deltaDollars: null,
        label: `Même prix ${dimLabel}`,
      };
    }
    return {
      verdict: pct < 0 ? "cheaper" : "pricier",
      basis: "unit",
      dim: om.dim,
      deltaPct: pct,
      deltaDollars: null,
      label: `${Math.abs(pct)} % ${pct < 0 ? "moins cher" : "plus cher"} ${dimLabel}`,
    };
  }

  // Audit 11 déc. 2026 (I5) : un prix au 100 g et un prix au 100 ml ne se comparent pas, et le prix
  // collé non plus (0,49 $/100 g marqué « Plus cher » face à 0,64 $/100 ml).
  if (om && rm && om.dim !== rm.dim) {
    return { ...none, label: "Vendu au poids d'un côté, au volume de l'autre : pas comparable" };
  }

  if (offer.price === null || reference.price === null || offer.isRebateOnly || reference.isRebateOnly) {
    return { ...none, label: "Comparaison impossible (prix non affiché ou rabais au paquet)" };
  }

  const fo = describeOfferFormat(offer, weightUnit);
  const fr = describeOfferFormat(reference, weightUnit);
  const sameFormat =
    offer.formatDiffers === false ||
    (!fo.isUnknown && !fr.isUnknown && normalizeFormat(fo.headline) === normalizeFormat(fr.headline));
  if (!sameFormat) {
    return {
      ...none,
      label:
        weightUnit === "lb"
          ? "Format différent : compare le prix à la livre / au 100 ml"
          : "Format différent : compare le prix au 100 g / 100 ml",
    };
  }

  const diff = Math.round((offer.price - reference.price) * 100) / 100;
  const pct = reference.price > 0 ? Math.round((diff / reference.price) * 100) : null;
  if (Math.abs(diff) < 0.01) {
    return { verdict: "same", basis: "price", deltaPct: 0, deltaDollars: 0, label: "Même prix, même format" };
  }
  return {
    verdict: diff < 0 ? "cheaper" : "pricier",
    basis: "price",
    deltaPct: pct,
    deltaDollars: diff,
    label: `${formatCAD(Math.abs(diff))} ${diff < 0 ? "de moins" : "de plus"} (même format)`,
  };
}

function normalizeFormat(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, "")
    .replace(",", ".");
}

export interface OfferMatchReason {
  tone: "good" | "warn" | "info";
  label: string;
}

export interface OfferMatchExplanation {
  level: "high" | "medium" | "low";
  levelLabel: string;
  reasons: OfferMatchReason[];
}

/**
 * « Pourquoi cette suggestion ? » — explique en clair si l'offre concurrente est vraiment le même produit
 * (type, marque, format, variantes) pour éviter les mauvaises surprises en magasin.
 */
export function explainOfferMatch(
  reference: OfferPeek | null | undefined,
  offer: OfferPeek
): OfferMatchExplanation | null {
  if (!reference || reference.key === offer.key) return null;
  const ra = anatomyOf(reference);
  const oa = anatomyOf(offer);
  const fr = describeOfferFormat(reference);
  const fo = describeOfferFormat(offer);
  const reasons: OfferMatchReason[] = [];
  let score = 0;

  if (ra.family !== "other" && oa.family !== "other") {
    if (ra.family === oa.family) {
      score += 2;
      reasons.push({
        tone: "good",
        label: `Même type de produit${oa.familyLabel ? ` : ${oa.familyLabel}` : ""}`,
      });
    } else {
      reasons.push({
        tone: "warn",
        label: `Produit apparenté${
          oa.familyLabel && ra.familyLabel ? ` (${oa.familyLabel} vs ${ra.familyLabel})` : ""
        }`,
      });
    }
  } else if (ra.aisle === oa.aisle) {
    score += 1;
    reasons.push({ tone: "info", label: `Même rayon : ${oa.aisle}` });
  }

  const rb = (ra.brand ?? reference.brand ?? "").trim();
  const ob = (oa.brand ?? offer.brand ?? "").trim();
  if (offer.isSameBrand === true || (rb && ob && rb.toLowerCase() === ob.toLowerCase())) {
    score += 2;
    reasons.push({ tone: "good", label: `Même marque${ob || rb ? ` : ${ob || rb}` : ""}` });
  } else if (ob && rb) {
    reasons.push({ tone: "info", label: `Autre marque : ${ob} (vs ${rb})` });
  } else if (!ob) {
    reasons.push({ tone: "info", label: "Marque non précisée dans le circulaire" });
  }

  if (!fo.isUnknown && !fr.isUnknown) {
    if (normalizeFormat(fo.headline) === normalizeFormat(fr.headline)) {
      score += 2;
      reasons.push({ tone: "good", label: `Même format : ${fo.headline}` });
    } else {
      reasons.push({ tone: "warn", label: `Format différent : ${fo.headline} (vs ${fr.headline})` });
    }
  } else if (offer.formatDiffers === true) {
    reasons.push({ tone: "warn", label: "Format différent du produit de départ" });
  } else if (fo.isUnknown) {
    reasons.push({ tone: "info", label: "Format non précisé : vérifie la photo et le circulaire" });
  }

  const refVariants = new Set(ra.variants.map((v) => v.toLowerCase()));
  const extra = oa.variants.filter((v) => !refVariants.has(v.toLowerCase()));
  const missing = ra.variants.filter(
    (v) => !oa.variants.some((x) => x.toLowerCase() === v.toLowerCase())
  );
  if (extra.length) reasons.push({ tone: "warn", label: `Variante : ${extra.join(", ")}` });
  if (missing.length) reasons.push({ tone: "warn", label: `Sans la variante ${missing.join(", ")}` });
  if (!extra.length && !missing.length && ra.variants.length) {
    score += 1;
    reasons.push({ tone: "good", label: `Même variante : ${ra.variants.join(", ")}` });
  }

  const warnCount = reasons.filter((r) => r.tone === "warn").length;
  const level: OfferMatchExplanation["level"] =
    score >= 5 && warnCount === 0 ? "high" : score >= 2 && warnCount <= 1 ? "medium" : "low";
  const levelLabel =
    level === "high"
      ? "Correspondance exacte ou quasi exacte"
      : level === "medium"
        ? "Produit équivalent — détails à vérifier"
        : "Produit semblable — vérifie la photo";
  return { level, levelLabel, reasons };
}

/** Page (index 0-based) où se trouve l'article dans son circulaire — même règle que le lecteur. */
export function resolveFlyerPageIndex(
  pages: Pick<FlyerPage, "left" | "right">[],
  item: { left: number; right: number; pageNumber?: number | null }
): number {
  if (!pages.length) return 0;
  const cx = (item.left + item.right) / 2;
  if (item.right > item.left) {
    const idx = pages.findIndex((p) => cx >= p.left && cx <= p.right);
    if (idx >= 0) return idx;
  }
  const byNumber = (item.pageNumber ?? 1) - 1;
  return Math.max(0, Math.min(pages.length - 1, byNumber));
}

/** Instantané de l'Aperçu d'offre (pour le rouvrir au retour). */
export interface QuickLookSnapshot {
  offers: OfferPeek[];
  index: number;
  reference: OfferPeek | null;
  title: string | null;
}

/** Point de retour : on revient EXACTEMENT là où l'on était avant de sauter dans un circulaire. */
export type NavReturnPoint =
  | {
      kind: "flyer";
      flyerId: number;
      pageIdx: number;
      inspectItemId: number | null;
      label: string;
      /** Résumé du circulaire (il peut ne pas faire partie de la liste du code postal courant) */
      flyer?: FlyerSummary | null;
      /** Fiche produit à rouvrir au retour */
      reopenItem?: FlyerItem | null;
      quickLook?: QuickLookSnapshot | null;
    }
  | {
      kind: "tab";
      tab: NavTab;
      label: string;
      favoriteId?: string | null;
      reopenItem?: FlyerItem | null;
      quickLook?: QuickLookSnapshot | null;
    };

const TAB_RETURN_LABELS: Record<NavTab, string> = {
  circulaires: "Circulaires",
  promos: "Aubaines",
  comparer: "Comparer",
  planificateur: "Planificateur",
  liste: "Ma liste",
  favoris: "Mes Favoris",
  budget: "Budget",
  recherche: "Recherche",
};

export function describeTabForReturn(tab: NavTab, detail?: string | null): string {
  const base = TAB_RETURN_LABELS[tab] ?? "l'écran précédent";
  const d = (detail ?? "").trim();
  return d ? `${base} · ${d.length > 34 ? `${d.slice(0, 33)}…` : d}` : base;
}

export function describeFlyerForReturn(merchant: string, pageIdx: number): string {
  return `Circulaire ${merchant} · p. ${pageIdx + 1}`;
}

/** Plage de validité lisible en français (fuseau Québec) : « jeu. 4 déc. → mer. 10 déc. » */
export function formatValidityRange(validFrom: string | null, validTo: string | null): string | null {
  const fmt = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    try {
      return new Intl.DateTimeFormat("fr-CA", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "America/Toronto",
      }).format(d);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  };
  const a = fmt(validFrom);
  const b = fmt(validTo);
  if (a && b) return `${a} → ${b}`;
  if (b) return `Jusqu'au ${b}`;
  if (a) return `Dès le ${a}`;
  return null;
}

/** Index suivant/précédent dans le carrousel d'offres (boucle). */
export function stepCarouselIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((current + delta) % length) + length) % length;
}
