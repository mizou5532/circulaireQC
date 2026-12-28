import { normalizeSearchText } from "./pricing";
import type { OfferTimingInfo } from "./offer-timing";
import type { ProductAnatomy, ProductFormatBucket } from "./product-anatomy";
import { buildComparisonSearchQueries, classifyProductIdentity } from "./product-matcher";
import type {
  FavoriteOfferSort,
  FavoriteProduct,
  FavoriteProductFilters,
  FlyerItem,
} from "./types";

export interface WatchOfferCandidate {
  item: FlyerItem;
  anatomy: ProductAnatomy;
  timing: OfferTimingInfo;
  score10: number;
}

export interface SmartExclusionPreset {
  id: string;
  label: string;
  /** Special flag for dairy-vs-plant-based milk toggle */
  isPlantBasedToggle?: boolean;
  /** Exclusion terms added to excludeTerms when toggled ON */
  terms: string[];
}

export interface AvailableOfferFacets {
  brands: Array<{ value: string; count: number }>;
  variants: Array<{ id: string; label: string; count: number }>;
  formats: Array<{ bucket: ProductFormatBucket; label: string; count: number }>;
  merchants: Array<{ value: string; count: number }>;
  /** Preferred short container unit label detected across offers (e.g. "can.", "bout.", "u.") */
  containerUnitShort: string;
}

/**
 * Plant-based beverage/dairy-alternative keywords & brands excluded by default
 * when watching general dairy "lait" (unless the user explicitly searches for plant milk).
 */
const PLANT_BASED_RE =
  /\b(avoine|oat|oats|amande|amandes|almond|soya|soja|soy|coco|noix de coco|coconut|vegetal|vegetale|vegetaux|boisson vegetale|plant based|plant-based|silk|earth'?s own|earths own|natura|notmilk|riz|rice milk|cajou|cashew|chanvre|hemp|pois|ripple)\b/i;

const EXPLICIT_PLANT_QUERY_RE =
  /\b(avoine|oat|amande|almond|soya|soja|soy|coco|coconut|vegetal|vegetale|silk|earth'?s own|natura|notmilk|cajou)\b/i;

/**
 * True when the user's watched product query represents general cow's dairy milk ("lait")
 * without explicitly asking for plant-based milk (oat/almond/soy/Silk).
 */
export function isDairyMilkQuery(queryOrLabel: string): boolean {
  const norm = normalizeSearchText(queryOrLabel);
  if (!/\blait\b|\bmilk\b/.test(norm)) return false;
  if (EXPLICIT_PLANT_QUERY_RE.test(norm)) return false;
  // Exclude non-beverage uses of "lait" like "lait de coco", "laitue", "chocolat au lait"
  if (/\b(chocolat au lait|laitue|lait corporel|lait demaquillant|lait nettoyant)\b/.test(norm)) {
    return false;
  }
  return true;
}

/**
 * Effective plant-based exclusion state:
 * - Explicit boolean from `fav.filters?.excludePlantBased` wins.
 * - Otherwise defaults to `true` automatically for general dairy milk ("Lait") queries!
 */
export function isPlantBasedExcludedForFavorite(fav: Pick<FavoriteProduct, "query" | "label" | "filters">): boolean {
  if (typeof fav.filters?.excludePlantBased === "boolean") {
    return fav.filters.excludePlantBased;
  }
  return isDairyMilkQuery(`${fav.label} ${fav.query}`);
}

/**
 * Contextual 1-click exclusion chips suggested based on the product family.
 */
export function getSmartExclusionPresets(queryOrLabel: string): SmartExclusionPreset[] {
  const norm = normalizeSearchText(queryOrLabel);
  const presets: SmartExclusionPreset[] = [];

  if (/\blait\b|\bmilk\b/.test(norm) && !EXPLICIT_PLANT_QUERY_RE.test(norm)) {
    presets.push(
      {
        id: "plant_based",
        label: "Lait végétal (avoine, amande, soya)",
        isPlantBasedToggle: true,
        terms: [],
      },
      { id: "chocolat", label: "Au chocolat", terms: ["chocolat"] },
      { id: "evapore", label: "Évaporé / condensé", terms: ["evapore", "condense", "carnation"] },
      { id: "babeurre", label: "Babeurre / kéfir", terms: ["babeurre", "kefir"] },
      { id: "creme", label: "Crème", terms: ["creme"] }
    );
  } else if (/\bbeurre\b/.test(norm) && !/\barachide|amande|noisette\b/.test(norm)) {
    presets.push(
      { id: "plant_based", label: "Beurre végétal", isPlantBasedToggle: true, terms: [] },
      { id: "margarine", label: "Margarine", terms: ["margarine"] },
      { id: "arachide", label: "Beurre d'arachide / noix", terms: ["arachide", "amande", "noisette"] }
    );
  } else if (/\bpoulet|dinde|boeuf|viande\b/.test(norm)) {
    presets.push(
      { id: "pane", label: "Pané / croquettes", terms: ["pane", "panee", "croquette", "pepite", "nugget"] },
      { id: "charcuterie", label: "Charcuterie / tranché", terms: ["charcuterie", "tranche", "deli"] },
      { id: "surgele", label: "Surgelé", terms: ["surgele", "congele"] }
    );
  } else if (/\bred\s*bull|monster|boisson|cola|pepsi|coca\b/.test(norm)) {
    presets.push(
      { id: "sans_sucre", label: "Sans sucre / Zéro", terms: ["sans sucre", "sugar free", "zero"] },
      { id: "saveurs", label: "Saveurs / éditions", terms: ["edition", "tropical", "melon", "peche", "baies", "abricot", "fraise"] }
    );
  } else if (/\bfromage|cheddar|mozzarella\b/.test(norm)) {
    presets.push(
      { id: "rape", label: "Fromage râpé", terms: ["rape", "rapee"] },
      { id: "tranches", label: "Tranches fondues", terms: ["tranches", "singles", "fondu"] },
      { id: "plant_based", label: "Fromage végétal", isPlantBasedToggle: true, terms: [] }
    );
  } else if (/\bcafe\b/.test(norm)) {
    presets.push(
      { id: "capsules", label: "Capsules / K-Cup", terms: ["capsule", "capsules", "k-cup", "kcup", "dosette", "nespresso"] },
      { id: "instantane", label: "Instantané", terms: ["instantane", "instant"] },
      { id: "decaf", label: "Décaféiné", terms: ["decafeine", "decaf"] }
    );
  } else if (/\byogourt|yaourt\b/.test(norm)) {
    presets.push(
      { id: "plant_based", label: "Yogourt végétal", isPlantBasedToggle: true, terms: [] },
      { id: "boire", label: "À boire", terms: ["a boire", "boire"] }
    );
  }

  return presets;
}

interface VariantMatcher {
  id: string;
  label: string;
  regex: RegExp;
}

const KNOWN_VARIANT_MATCHERS: VariantMatcher[] = [
  { id: "fat_0", label: "0 % / Écrémé", regex: /\b(0\s*%|ecreme|ecremee|sans gras|skim)\b/i },
  { id: "fat_1", label: "1 %", regex: /\b1\s*%/i },
  { id: "fat_2", label: "2 %", regex: /\b2\s*%/i },
  { id: "fat_325", label: "3,25 % / Entier", regex: /\b(3[.,]25\s*%|3[.,]8\s*%|entier|homogeneise)\b/i },
  { id: "sans_lactose", label: "Sans lactose", regex: /\b(sans lactose|lactose free)\b/i },
  { id: "bio", label: "Biologique", regex: /\b(bio|biologique|organic)\b/i },
  { id: "sans_sucre", label: "Sans sucre / Zéro", regex: /\b(sans sucre|sugar free|zero sucre|zero)\b/i },
  { id: "original", label: "Original / Régulier", regex: /\b(original|originale|regulier|reguliere|classique)\b/i },
  { id: "sale", label: "Salé", regex: /\b(sale|salee)\b(?!\s*non)/i },
  { id: "non_sale", label: "Non salé / Doux", regex: /\b(non sale|sans sel|doux)\b/i },
  { id: "halal", label: "Halal", regex: /\bhalal\b/i },
  { id: "desosse", label: "Désossé / Sans os", regex: /\b(desosse|desossee|sans os|boneless)\b/i },
  { id: "frais", label: "Frais", regex: /\b(frais|fraiche)\b/i },
  { id: "surgele", label: "Surgelé", regex: /\b(surgele|surgelee|congele)\b/i },
  { id: "moulu", label: "Moulu", regex: /\bmoulu\b/i },
  { id: "grains", label: "En grains", regex: /\b(en grains|grains entiers|whole bean)\b/i },
  { id: "capsules", label: "Capsules / K-Cup", regex: /\b(capsules?|k-?cups?|dosettes?)\b/i },
  { id: "grec", label: "Grec", regex: /\b(grec|grecque|greek)\b/i },
  { id: "proteine", label: "Protéiné", regex: /\b(proteine|proteines|protein|ultra-?filtre)\b/i },
];

function offerSearchableText(offer: WatchOfferCandidate): string {
  return normalizeSearchText(
    `${offer.item.name} ${offer.item.brand ?? ""} ${offer.anatomy.brand ?? ""} ${offer.item.description ?? ""} ${offer.item.saleStory ?? ""} ${offer.item.postPriceText ?? ""}`
  );
}

/**
 * Extracts all variant IDs matching a single offer.
 */
export function detectOfferVariantIds(offer: WatchOfferCandidate): string[] {
  const text = offerSearchableText(offer);
  const hits: string[] = [];
  for (const vm of KNOWN_VARIANT_MATCHERS) {
    if (vm.id === "sale" && /\bnon sale|sans sel\b/.test(text)) continue;
    if (vm.regex.test(text)) {
      hits.push(vm.id);
    }
  }
  return hits;
}

export function getVariantLabel(variantId: string): string {
  return KNOWN_VARIANT_MATCHERS.find((v) => v.id === variantId)?.label ?? variantId;
}

/**
 * Dynamically discovers real brands, variants (2 %, Sans lactose, Bio, etc.), formats,
 * and banners present across the product's live circular offers.
 */
export function extractAvailableOfferFacets(offers: WatchOfferCandidate[]): AvailableOfferFacets {
  const brandCounts = new Map<string, { label: string; count: number }>();
  const variantCounts = new Map<string, { label: string; count: number }>();
  const formatCounts = new Map<ProductFormatBucket, { label: string; count: number }>();
  const merchantCounts = new Map<string, number>();
  const containerCounts = new Map<string, number>();

  for (const offer of offers) {
    const rawBrand = (offer.anatomy.brand || offer.item.brand || "").trim();
    if (rawBrand && rawBrand.length >= 2) {
      const key = normalizeSearchText(rawBrand);
      const curr = brandCounts.get(key);
      if (curr) curr.count += 1;
      else brandCounts.set(key, { label: rawBrand, count: 1 });
    }

    for (const vid of detectOfferVariantIds(offer)) {
      const curr = variantCounts.get(vid);
      if (curr) curr.count += 1;
      else variantCounts.set(vid, { label: getVariantLabel(vid), count: 1 });
    }

    const fb = offer.anatomy.formatBucket;
    const fCurr = formatCounts.get(fb);
    if (fCurr) fCurr.count += 1;
    else formatCounts.set(fb, { label: offer.anatomy.formatBucketLabel, count: 1 });

    const m = offer.item.merchant.trim();
    if (m) merchantCounts.set(m, (merchantCounts.get(m) ?? 0) + 1);

    if (offer.anatomy.containerType) {
      const ct = offer.anatomy.containerType.toLowerCase();
      const shortLabel = ct.startsWith("can")
        ? "can."
        : ct.startsWith("bout")
          ? "bout."
          : ct.startsWith("roul")
            ? "roul."
            : ct.startsWith("caps") || ct.startsWith("doset")
              ? "caps."
              : ct.startsWith("sac")
                ? "sac"
                : "u.";
      containerCounts.set(shortLabel, (containerCounts.get(shortLabel) ?? 0) + 1);
    }
  }

  const topContainer =
    Array.from(containerCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "u.";

  return {
    brands: Array.from(brandCounts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr-CA"))
      .map((x) => ({ value: x.label, count: x.count })),
    variants: Array.from(variantCounts.entries())
      .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label, "fr-CA"))
      .map(([id, v]) => ({ id, label: v.label, count: v.count })),
    formats: Array.from(formatCounts.entries()).map(([bucket, v]) => ({
      bucket,
      label: v.label,
      count: v.count,
    })),
    merchants: Array.from(merchantCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr-CA"))
      .map(([value, count]) => ({ value, count })),
    containerUnitShort: topContainer,
  };
}

/**
 * Applies General vs. Precise per-product personalization filters to a favorite's offers:
 * - Always applies safety exclusions (e.g., `excludePlantBased` for dairy milk + custom `excludeTerms`).
 * - In `"precise"` mode, also filters by selected brands, variants, formats, and merchants.
 */
export function applyFavoriteProductFilters<T extends WatchOfferCandidate>(
  offers: T[],
  fav: Pick<FavoriteProduct, "query" | "label" | "filters">
): T[] {
  const filters: FavoriteProductFilters = fav.filters ?? {};
  const excludePlant = isPlantBasedExcludedForFavorite(fav);
  const excludeTerms = (filters.excludeTerms ?? [])
    .map((t) => normalizeSearchText(t))
    .filter((t) => t.length >= 2);
  const isPrecise = filters.scope === "precise";

  const brandSet = new Set(
    (filters.brands ?? []).map((b) => normalizeSearchText(b)).filter(Boolean)
  );
  const variantList = (filters.includeVariants ?? []).filter(Boolean);
  const formatSet = new Set(filters.allowedFormats ?? []);
  const merchantSet = new Set(
    (filters.allowedMerchants ?? []).map((m) => m.toLowerCase().trim()).filter(Boolean)
  );

  return offers.filter((offer) => {
    const text = offerSearchableText(offer);

    if (excludePlant && PLANT_BASED_RE.test(text)) {
      return false;
    }

    if (excludeTerms.length > 0) {
      for (const term of excludeTerms) {
        if (text.includes(term)) return false;
      }
    }

    if (isPrecise) {
      if (brandSet.size > 0) {
        const offerBrand = normalizeSearchText(offer.anatomy.brand || offer.item.brand || "");
        const matchedBrand =
          (offerBrand && brandSet.has(offerBrand)) ||
          Array.from(brandSet).some((b) => text.includes(b));
        if (!matchedBrand) return false;
      }

      if (variantList.length > 0) {
        const offerVariants = new Set(detectOfferVariantIds(offer));
        // OR across selected fat% variants (e.g., 2% OR 3.25%), AND across distinct dimensions
        const fatSelected = variantList.filter((v) => v.startsWith("fat_"));
        const otherSelected = variantList.filter((v) => !v.startsWith("fat_"));
        if (fatSelected.length > 0 && !fatSelected.some((v) => offerVariants.has(v))) {
          return false;
        }
        for (const v of otherSelected) {
          if (!offerVariants.has(v)) return false;
        }
      }

      if (formatSet.size > 0 && !formatSet.has(offer.anatomy.formatBucket)) {
        return false;
      }

      if (
        merchantSet.size > 0 &&
        !merchantSet.has(offer.item.merchant.toLowerCase().trim())
      ) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Comparable normalized unit metric ($/100ml or $/100g, converting $/lb -> $/100g when needed).
 */
export function getUnitMetricValue(offer: WatchOfferCandidate): number | null {
  const ui = offer.item.unitInfo;
  if (ui?.per100ml !== null && ui?.per100ml !== undefined) return ui.per100ml;
  if (ui?.per100g !== null && ui?.per100g !== undefined) return ui.per100g;
  if (ui?.perLb !== null && ui?.perLb !== undefined) {
    return Math.round((ui.perLb / 4.53592) * 1000) / 1000;
  }
  if (ui?.perUnit !== null && ui?.perUnit !== undefined) return ui.perUnit;
  return null;
}

type UnitDimension = "ml" | "g" | "unit";

/** Échelle du prix unitaire d'une offre : au volume, au poids ou à l'unité (même ordre que `getUnitMetricValue`). */
function unitDimension(offer: WatchOfferCandidate): UnitDimension | null {
  const ui = offer.item.unitInfo;
  if (ui?.per100ml != null) return "ml";
  if (ui?.per100g != null || ui?.perLb != null) return "g";
  return ui?.perUnit != null ? "unit" : null;
}

/**
 * Rang de chaque échelle, la plus répandue d'abord. Des dollars au 100 ml et au 100 g ne se comparent
 * pas : sans ce rang, un café glacé en bouteille passait devant tous les cafés moulus.
 */
function unitDimensionRanks(offers: WatchOfferCandidate[]): Record<UnitDimension, number> {
  const count: Record<UnitDimension, number> = { g: 0, ml: 0, unit: 0 };
  for (const o of offers) {
    const dim = unitDimension(o);
    if (dim) count[dim] += 1;
  }
  const order = (["g", "ml", "unit"] as UnitDimension[]).sort((a, b) => count[b] - count[a]);
  return { g: order.indexOf("g"), ml: order.indexOf("ml"), unit: order.indexOf("unit") };
}

/**
 * Comparable per-container metric ($/canette, $/bouteille, $/unité).
 * Falls back to single-item price if packCount === 1 (e.g., 1 canette at 2.49 $ vs 4-pack at 7.49 $ = 1.87 $/can.).
 */
export function getPerContainerMetricValue(offer: WatchOfferCandidate): number | null {
  if (offer.anatomy.perContainerPrice !== null) {
    return offer.anatomy.perContainerPrice;
  }
  if (offer.item.unitInfo?.perUnit !== null && offer.item.unitInfo?.perUnit !== undefined) {
    return offer.item.unitInfo.perUnit;
  }
  if (offer.anatomy.packCount === 1 && offer.item.price !== null) {
    return offer.item.price;
  }
  return offer.item.price;
}

/**
 * Sorts a watched product's multi-store offers according to the user's chosen criterion
 * while always keeping active offers ahead of upcoming preview offers.
 */
export function sortFavoriteOffers<T extends WatchOfferCandidate>(
  offers: T[],
  sortBy: FavoriteOfferSort
): T[] {
  const dimensionRank = sortBy === "unit" ? unitDimensionRanks(offers) : null;
  return [...offers].sort((a, b) => {
    // Active offers always precede upcoming preview offers
    if (a.timing.isActiveNow !== b.timing.isActiveNow) {
      return a.timing.isActiveNow ? -1 : 1;
    }

    if (sortBy === "per_container") {
      const ca = getPerContainerMetricValue(a);
      const cb = getPerContainerMetricValue(b);
      if (ca !== null && cb !== null && Math.abs(ca - cb) > 0.005) return ca - cb;
      if (ca !== null && cb === null) return -1;
      if (ca === null && cb !== null) return 1;
    } else if (sortBy === "unit") {
      const da = unitDimension(a);
      const db = unitDimension(b);
      if (dimensionRank && da && db && da !== db) return dimensionRank[da] - dimensionRank[db];
      const ua = getUnitMetricValue(a);
      const ub = getUnitMetricValue(b);
      if (ua !== null && ub !== null && Math.abs(ua - ub) > 0.005) return ua - ub;
      if (ua !== null && ub === null) return -1;
      if (ua === null && ub !== null) return 1;
      const ca = getPerContainerMetricValue(a);
      const cb = getPerContainerMetricValue(b);
      if (ca !== null && cb !== null && Math.abs(ca - cb) > 0.005) return ca - cb;
    } else if (sortBy === "price") {
      const pa = a.item.price ?? 9999;
      const pb = b.item.price ?? 9999;
      if (Math.abs(pa - pb) > 0.005) return pa - pb;
    } else if (sortBy === "score") {
      if (Math.abs(b.score10 - a.score10) > 0.05) return b.score10 - a.score10;
    } else if (sortBy === "discount") {
      const da = a.item.discountPercent ?? -1;
      const db = b.item.discountPercent ?? -1;
      if (db !== da) return db - da;
      if (Math.abs(b.score10 - a.score10) > 0.05) return b.score10 - a.score10;
    }

    // Deterministic tie-breaker: price asc, then score desc, then id
    const pa = a.item.price ?? 9999;
    const pb = b.item.price ?? 9999;
    if (Math.abs(pa - pb) > 0.005) return pa - pb;
    if (b.score10 !== a.score10) return b.score10 - a.score10;
    return a.item.id - b.item.id;
  });
}

/**
 * Human-readable summary of active personalization rules on a favorite product.
 */
export function summarizeFavoriteFilters(
  fav: Pick<FavoriteProduct, "query" | "label" | "filters">
): string[] {
  const pills: string[] = [];
  const f = fav.filters ?? {};
  const isPrecise = f.scope === "precise";

  if (isPrecise) {
    if (f.brands && f.brands.length > 0) {
      pills.push(`🏷️ ${f.brands.join(", ")}`);
    }
    if (f.includeVariants && f.includeVariants.length > 0) {
      pills.push(`✨ ${f.includeVariants.map(getVariantLabel).join(" · ")}`);
    }
    if (f.allowedMerchants && f.allowedMerchants.length > 0) {
      pills.push(`🏪 ${f.allowedMerchants.join(", ")}`);
    }
  }
  if (isPlantBasedExcludedForFavorite(fav)) {
    pills.push("🚫 Végétal exclu");
  }
  if (f.excludeTerms && f.excludeTerms.length > 0) {
    pills.push(`🚫 ${f.excludeTerms.slice(0, 3).join(", ")}`);
  }
  return pills;
}

export interface FavoriteComparisonPlan {
  /** Queries sent to Flipp /api/search?broad=1 to gather all comparable offers across banners */
  searchQueries: string[];
  /** Query used by selectAlertMatches to filter family relevance in General vs Brand-only mode */
  intentQuery: string;
  /** Detected canonical family label (e.g. "Beurre laitier", "Lait frais") */
  familyLabel: string | null;
  /** True when the user typed ONLY a brand name (e.g. "Red Bull", "Monster") without a generic food noun */
  isPureBrandOnly: boolean;
  /** Suggested broad category query if the user wants to widen a pure-brand favorite to all brands */
  broadFamilyQuery: string | null;
}

/**
 * Resolves the optimal multi-store search & matching plan for any watched FavoriteProduct:
 * - Fixes the "1 single offer" / "0 offer" bug when a user adds a specific flyer item like
 *   "BEURRE LACTANTIA, 454 G" or "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L":
 *   in General mode (`🌐 Général`), automatically searches & matches the whole compatible family
 *   ("beurre", "lait", "pepites poulet") across ALL circulars!
 * - Preserves pure brand queries typed intentionally by the user (e.g. "Red Bull", "monster")
 *   unless they explicitly widen `fav.query` to the category.
 */
export function resolveFavoriteComparisonPlan(
  fav: Pick<FavoriteProduct, "query" | "label" | "filters">
): FavoriteComparisonPlan {
  const rawLabel = (fav.label || fav.query || "").trim();
  const rawQuery = (fav.query || fav.label || "").trim();
  const combinedSource = rawLabel.length >= rawQuery.length ? rawLabel : rawQuery;

  const identity = classifyProductIdentity({
    name: combinedSource,
    price: null,
  });

  const smartQueries = buildComparisonSearchQueries(combinedSource);

  // Determine whether the user's input is ONLY a brand name (e.g. "Red Bull", "Monster", "Pepsi", "Nutella")
  const normInput = normalizeSearchText(`${rawQuery} ${rawLabel}`);
  let nonBrandWords: string[] = [];
  if (identity.brand) {
    const brandTokens = new Set(
      normalizeSearchText(`${identity.brand.label} ${identity.brand.key}`)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 2)
    );
    nonBrandWords = normInput
      .replace(/\b\d+(?:[.,/-]\d+)*\s*(?:ml|l|g|kg|lb|lbs|oz|un|pk|pack|%)\b/g, " ")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !brandTokens.has(w));
  }

  const isPureBrandOnly = Boolean(identity.brand && nonBrandWords.length === 0);

  // Canonical intent query aligned with QUERY_INTENTS in query-relevance.ts
  const FAMILY_INTENT_QUERY: Partial<Record<typeof identity.family, string>> = {
    dairy_butter: "beurre",
    peanut_butter: "beurre d'arachide",
    margarine: "margarine",
    milk_dairy: "lait",
    bread_sliced: "pain",
    coffee_ground_beans: "cafe",
    coffee_pods: "cafe",
    coffee_instant: "cafe",
    chicken_breaded_frozen: "pepites poulet",
    chicken_breast_raw: "poitrines de poulet",
    chicken_wings: "ailes de poulet",
    chicken_dark_raw: "poulet",
    chicken_whole_raw: "poulet",
    eggs: "oeufs",
    block_cheese: "fromage",
    shredded_cheese: "fromage",
    cream_cheese: "fromage",
    sliced_cheese: "fromage",
    ground_beef: "boeuf hache",
    bacon: "bacon",
    salmon_fresh: "saumon",
    salmon_smoked: "saumon",
    yogurt: "yogourt",
    orange_juice: "jus d'orange",
    olive_oil: "huile d'olive",
    dry_pasta: "pates",
    strawberries_fresh: "fraises",
    toilet_paper: "papier hygienique",
    energy_drink: "boissons energisantes",
    sparkling_water: "eau petillante",
    soft_drink: "boissons gazeuses",
  };

  // Familles fines ajoutées en déc. 2026 (farine, poisson en conserve, friandises glacées…) : leur mot de
  // famille ne distingue pas la sorte (farine de blé ≠ farine de maïs, thon ≠ sardines) ; le favori garde
  // sa propre recherche, comme quand ces produits étaient classés « other ».
  const FINE_FAMILIES = new Set<typeof identity.family>([
    "flour",
    "canned_fish",
    "canned_legumes",
    "ice_cream_novelty",
    "processed_cheese",
    "ground_meat_mix",
    "plant_based_protein",
  ]);
  const broadFamilyQuery =
    identity.family !== "other" && identity.family !== "non_food" && !FINE_FAMILIES.has(identity.family)
      ? (FAMILY_INTENT_QUERY[identity.family] ?? smartQueries[0] ?? null)
      : null;

  const searchQueries = Array.from(
    new Set(
      [
        ...(broadFamilyQuery ? [broadFamilyQuery] : []),
        ...smartQueries,
        ...(rawQuery.split(/\s+/).length <= 3 ? [rawQuery] : []),
      ]
        .map((q) => q.trim())
        .filter((q) => q.length >= 2)
    )
  ).slice(0, 4);

  // If the user explicitly edited `fav.query` to something short & distinct from the noisy flyer title,
  // check if it's a pure brand (keep brand) vs general staple (use broad family intent so all brands match!)
  let intentQuery = rawQuery;
  if (!isPureBrandOnly && broadFamilyQuery) {
    intentQuery = broadFamilyQuery;
  }

  return {
    searchQueries: searchQueries.length > 0 ? searchQueries : [rawQuery],
    intentQuery,
    familyLabel: identity.familyLabel,
    isPureBrandOnly,
    broadFamilyQuery,
  };
}
