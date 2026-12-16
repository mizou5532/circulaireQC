import { isNonFoodProductOrStore, isNonFoodProductText } from "./food-guard";
import { resolveOfferTiming } from "./offer-timing";
import { formatCAD, normalizeSearchText, parseNormalizedUnit } from "./pricing";
import { analyzeProductAnatomy } from "./product-anatomy";
import {
  buildComparisonSearchQueries,
  classifyProductIdentity,
  evaluateProductMatch,
  extractBrand,
} from "./product-matcher";
import type { FlyerItem, ShoppingListItem } from "./types";

export interface ScannedProductProfile {
  name: string;
  englishName?: string;
  brand: string;
  quantity: string;
  categories?: string[];
  imageUrl: string | null;
  isHalalLabeled: boolean;
  nutriscoreGrade?: string | null;
  allergens?: string[];
  ingredientsPreview?: string | null;
  source?: string;
  /** False when product comes from OpenProductsFacts/OpenBeautyFacts or is detected non-food */
  isFood?: boolean;
}

export type BarcodeOfferMatchLevel = "exact" | "variant" | "equivalent" | "mismatch";

export type BarcodeOfferTimingStatus = "active" | "upcoming" | "expired";

export interface AnnotatedBarcodeOffer {
  offer: FlyerItem;
  matchLevel: Exclude<BarcodeOfferMatchLevel, "mismatch">;
  matchScore: number;
  matchLabel: string;
  matchReasons: string[];
  caution: string | null;
  timingStatus: BarcodeOfferTimingStatus;
  timingLabel: string;
}

export type BarcodePromoVerdictStatus =
  | "on_sale_now"
  | "upcoming_sale"
  | "variant_only"
  | "equivalent_only"
  | "not_on_sale";

export interface BarcodePromoVerdict {
  status: BarcodePromoVerdictStatus;
  headline: string;
  subtext: string;
  expiredFilteredCount: number;
  exactActiveCount: number;
  exactUpcomingCount: number;
  variantCount: number;
  equivalentCount: number;
}

export interface BarcodeListCrossCheck {
  status: "exact_in_list" | "different_variant_in_list" | "similar_in_list" | "none";
  matchedItem: ShoppingListItem | null;
  message: string | null;
}

const QUERY_STOP_WORDS = new Set([
  "de",
  "du",
  "des",
  "d",
  "la",
  "le",
  "les",
  "l",
  "au",
  "aux",
  "a",
  "en",
  "et",
  "ou",
  "avec",
  "sans",
  "pour",
  "par",
  "sur",
  "dans",
  "the",
  "of",
  "and",
  "or",
  "with",
  "in",
  "for",
  "by",
  "original",
  "classique",
  "classic",
  "saveur",
  "flavor",
  "flavour",
  "style",
  "marque",
  "brand",
  "format",
  "g",
  "kg",
  "ml",
  "l",
  "oz",
  "lb",
  "un",
  "pk",
  "pack",
]);

/**
 * Distinct product subtype / cut / form groups.
 * When the scanned product explicitly belongs to one subtype (e.g. "filets")
 * and a same-brand flyer offer explicitly names ONLY different subtypes
 * (e.g. "languettes, pépites, burgers ou popcorn") without mentioning "filets",
 * we flag the offer as a `variant` with a clear warning instead of a false `exact` match!
 */
const SUBTYPE_CONFLICT_GROUPS: ReadonlyArray<
  ReadonlyArray<{ id: string; labelFr: string; pattern: RegExp }>
> = [
  // Poultry cuts / breaded chicken formats (directly fixes Flamingo Fillets vs Strips/Nuggets/Wings!)
  [
    { id: "filets", labelFr: "filets", pattern: /\b(filets?|fillets?|tenders?)\b/i },
    { id: "languettes", labelFr: "languettes / lanières", pattern: /\b(languettes?|lanieres?|strips?)\b/i },
    { id: "pepites", labelFr: "pépites / croquettes", pattern: /\b(pepites?|croquettes?|nuggets?)\b/i },
    { id: "ailes", labelFr: "ailes", pattern: /\b(ailes?|wings?)\b/i },
    { id: "burgers", labelFr: "burgers", pattern: /\b(burgers?|galettes?|patties)\b/i },
    { id: "popcorn", labelFr: "popcorn", pattern: /\b(popcorn|pop-?corn)\b/i },
    { id: "bouchees", labelFr: "bouchées", pattern: /\b(bouchees?|bites?)\b/i },
    { id: "pilons", labelFr: "pilons / cuisses", pattern: /\b(pilons?|cuisses?|drumsticks?|thighs?)\b/i },
    { id: "entier", labelFr: "entier", pattern: /\b(entier|entiere|whole)\b/i },
  ],
  // Animal protein check (prevent turkey vs chicken vs pork vs beef same-brand mixups)
  [
    { id: "poulet", labelFr: "poulet", pattern: /\b(poulet|chicken)\b/i },
    { id: "dindon", labelFr: "dindon / dinde", pattern: /\b(dindon|dinde|turkey)\b/i },
    { id: "porc", labelFr: "porc", pattern: /\b(porc|pork|jambon|ham|bacon)\b/i },
    { id: "boeuf", labelFr: "bœuf", pattern: /\b(boeuf|beef)\b/i },
    { id: "poisson", labelFr: "poisson / fruits de mer", pattern: /\b(saumon|salmon|morue|cod|tilapia|crevettes?|shrimp|thon|tuna|poisson|fish)\b/i },
  ],
  // Spread vs cookies/biscuits/bars (e.g. Nutella spread vs Nutella B-ready biscuits)
  [
    { id: "tartinade", labelFr: "tartinade", pattern: /\b(tartinade|spread|beurre d'arachide|peanut butter|nutella)\b/i },
    { id: "biscuits", labelFr: "biscuits / barres", pattern: /\b(biscuits?|b-?ready|cookies?|barres?|bars?|gaufrettes?|wafers?)\b/i },
  ],
  // Chocolate-hazelnut spread vs fruit jam/marmalade
  [
    { id: "noisette_choco", labelFr: "tartinade noisettes / chocolat", pattern: /\b(nutella|noisettes?|hazelnut|chocolat|cacao|cocoa)\b/i },
    { id: "confiture", labelFr: "confiture / marmelade", pattern: /\b(confiture|marmelade|gelee|jam|jelly)\b/i },
  ],
  // Milk fat percentages
  [
    { id: "fat_0", labelFr: "0 % écrémé", pattern: /\b(0\s*%|ecreme|ecremee|skim)\b/i },
    { id: "fat_1", labelFr: "1 %", pattern: /\b1\s*%/i },
    { id: "fat_2", labelFr: "2 %", pattern: /\b2\s*%/i },
    { id: "fat_325", labelFr: "3,25 % entier", pattern: /\b(3[.,]25\s*%|3[.,]8\s*%|homogeneise|whole milk)\b/i },
  ],
  // Regular vs Zero/Diet beverages
  [
    { id: "zero_diet", labelFr: "sans sucre / zéro / diète", pattern: /\b(zero|sans sucre|sugar free|diete|diet|light|leger)\b/i },
    { id: "original_reg", labelFr: "original / régulier", pattern: /\b(original|regulier|reguliere|classique|classic)\b/i },
  ],
];

function extractMeaningfulKeywords(text: string): string[] {
  const norm = normalizeSearchText(text);
  const rawTokens = norm.split(/[^a-z0-9]+/).filter(Boolean);
  const out: string[] = [];
  for (const tok of rawTokens) {
    if (tok.length < 2) continue;
    if (/^\d+$/.test(tok)) continue;
    if (QUERY_STOP_WORDS.has(tok)) continue;
    if (!out.includes(tok)) out.push(tok);
  }
  return out;
}

const BILINGUAL_GROCERY_SYNONYMS: ReadonlyArray<readonly string[]> = [
  ["beurre", "butter"],
  ["arachide", "arachides", "peanut", "peanuts"],
  ["poulet", "chicken"],
  ["poitrine", "poitrines", "breast", "breasts"],
  ["filet", "filets", "fillet", "fillets"],
  ["languette", "languettes", "laniere", "lanieres", "strip", "strips"],
  ["pepite", "pepites", "croquette", "croquettes", "nugget", "nuggets"],
  ["aile", "ailes", "wing", "wings"],
  ["pane", "panee", "panes", "breaded"],
  ["dinde", "dindon", "turkey"],
  ["boeuf", "beef"],
  ["porc", "pork"],
  ["saumon", "salmon"],
  ["lait", "milk"],
  ["fromage", "cheese"],
  ["oeuf", "oeufs", "egg", "eggs"],
  ["pain", "bread"],
  ["jus", "juice"],
  ["pomme", "pommes", "apple", "apples"],
  ["cafe", "coffee"],
  ["sucre", "sugar"],
  ["huile", "oil"],
  ["pates", "pasta"],
  ["noisette", "noisettes", "hazelnut", "hazelnuts"],
  ["tartinade", "spread"],
  ["chocolat", "chocolate", "cacao", "cocoa"],
  ["boisson", "boissons", "drink", "drinks", "beverage", "soda"],
  ["eau", "water"],
  ["yogourt", "yaourt", "yogurt"],
  ["creme", "cream"],
  ["croustilles", "chips"],
  ["biscuit", "biscuits", "cookie", "cookies", "cracker", "crackers"],
  ["confiture", "jam"],
  ["miel", "honey"],
  ["lessive", "detergent"],
  ["savon", "soap"],
  ["shampooing", "shampoo"],
  ["dentifrice", "toothpaste"],
];

function expandBilingualTokens(tokens: string[]): Set<string> {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    for (const group of BILINGUAL_GROCERY_SYNONYMS) {
      if (group.includes(tok)) {
        for (const syn of group) expanded.add(syn);
      }
    }
  }
  return expanded;
}

/**
 * Detects whether a product is likely food or non-food based on its name, brand, and source.
 */
export function inferScannedProductIsFood(product: ScannedProductProfile): boolean {
  if (typeof product.isFood === "boolean") return product.isFood;
  if (product.source && /beauty|products facts/i.test(product.source)) {
    return false;
  }
  const combined = `${product.name} ${product.englishName ?? ""} ${product.brand} ${(product.categories ?? []).join(" ")}`;
  if (isNonFoodProductText(combined)) return false;
  return true;
}

/**
 * Generates an ordered, deduplicated list of smart Flipp search queries from a scanned product.
 * Always balances precision (brand + product keywords) with coverage (brand + family & generic family).
 */
export function buildBarcodeFlyerQueries(product: ScannedProductProfile): string[] {
  const queries: string[] = [];
  const push = (q: string) => {
    const clean = q.replace(/\s+/g, " ").trim();
    if (clean.length < 2) return;
    const norm = normalizeSearchText(clean);
    if (!queries.some((existing) => normalizeSearchText(existing) === norm)) {
      queries.push(clean);
    }
  };

  const brand = product.brand.trim();
  const nameKeywords = extractMeaningfulKeywords(product.name);
  const brandNorm = normalizeSearchText(brand);

  // Keywords from product name excluding duplicates of brand
  const nonBrandKeywords = nameKeywords.filter(
    (k) => !brandNorm || (!brandNorm.includes(k) && !k.includes(brandNorm))
  );

  // 1) Precise query: brand + up to 3 meaningful French name keywords (no filler "de"/"du")
  if (brand && nonBrandKeywords.length > 0) {
    push(`${brand} ${nonBrandKeywords.slice(0, 3).join(" ")}`);
  } else if (nameKeywords.length > 0) {
    push(nameKeywords.slice(0, 3).join(" "));
  }

  // 2) Brand + broad food noun (catches ALL promos of this brand in the same category so we can
  //    distinguish exact match vs variant — e.g. "Flamingo poulet" catches both Fillets & Nuggets!)
  const identity = classifyProductIdentity({
    name: `${product.name} ${product.englishName ?? ""}`.trim(),
    brand,
    description: product.quantity,
    price: null,
  });

  if (brand) {
    const broadNoun = nonBrandKeywords[nonBrandKeywords.length - 1] ?? nonBrandKeywords[0];
    if (broadNoun && nonBrandKeywords.length > 1) {
      push(`${brand} ${broadNoun}`);
    }
    // If product name is essentially just the brand (e.g. "Nutella", "Coca-Cola")
    if (nonBrandKeywords.length === 0 || brand.length >= 4) {
      push(brand);
    }
  }

  // 3) English name fallback if French name is empty or very different
  if (product.englishName && !product.name) {
    const enKw = extractMeaningfulKeywords(product.englishName);
    if (brand && enKw.length > 0) {
      push(`${brand} ${enKw.slice(0, 2).join(" ")}`);
    } else if (enKw.length > 0) {
      push(enKw.slice(0, 3).join(" "));
    }
  }

  // 4) Family / generic comparison query (finds cross-brand equivalents if exact product isn't on sale)
  const isPackagedPoultryBrand = /\b(flamingo|st-?hubert|janes|pinty|schneiders|maple leaf|olymel|lilydale)\b/i.test(
    `${brand} ${product.name}`
  );
  if (isPackagedPoultryBrand && /\b(poulet|chicken)\b/i.test(`${product.name} ${product.englishName ?? ""}`)) {
    push("poulet pane");
  } else if (identity.family !== "other" && identity.family !== "non_food") {
    const compQueries = buildComparisonSearchQueries(
      `${product.brand} ${product.name}`.trim(),
      brand || null,
      product.quantity || null
    );
    for (const cq of compQueries.slice(0, 2)) {
      push(cq);
    }
  } else if (nonBrandKeywords.length >= 2) {
    // Only use generic name if it has >= 2 meaningful nouns (never naive "Filet De")
    push(nonBrandKeywords.slice(0, 2).join(" "));
  }

  return queries.slice(0, 4);
}

interface ParsedFormatMeasures {
  kind: "g" | "ml";
  minAmount: number;
  maxAmount: number;
  values: number[];
  summary: string;
}

/**
 * Extracts all weight (g/kg) or volume (ml/L) values from freeform packaging/flyer strings,
 * handling space-less quantities ("1kg", "725g") AND multi-format promos ("750 G/1 KG", "600/750 g", "530-680 g").
 */
function parseAllFormatMeasures(text: string): ParsedFormatMeasures | null {
  if (!text) return null;
  const normalized = text.replace(/,/g, ".");
  const gValues: number[] = [];
  const mlValues: number[] = [];

  // 1) Slash/dash pairs sharing one trailing unit: e.g. "600/750 g", "530-680 g", "1.52/2 L"
  const pairedRe = /(\d+(?:\.\d+)?)\s*(?:\/|-|à|a|to)\s*(\d+(?:\.\d+)?)\s*(kg|g|gr|ml|l)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = pairedRe.exec(normalized)) !== null) {
    const a = Number.parseFloat(m[1]);
    const b = Number.parseFloat(m[2]);
    const u = m[3].toLowerCase();
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) continue;
    if (u === "kg") {
      gValues.push(a * 1000, b * 1000);
    } else if (u === "g" || u === "gr") {
      gValues.push(a, b);
    } else if (u === "l") {
      mlValues.push(a * 1000, b * 1000);
    } else if (u === "ml") {
      mlValues.push(a, b);
    }
  }

  // 2) Multipacks: e.g. "12 x 355 ml", "6x222ml"
  const multipackRe = /(\d{1,2})\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(kg|g|gr|ml|l)\b/gi;
  while ((m = multipackRe.exec(normalized)) !== null) {
    const count = Number.parseInt(m[1], 10);
    const each = Number.parseFloat(m[2]);
    const u = m[3].toLowerCase();
    if (!Number.isFinite(count) || !Number.isFinite(each) || count <= 1 || each <= 0) continue;
    const total = count * each;
    if (u === "kg") gValues.push(total * 1000);
    else if (u === "g" || u === "gr") gValues.push(total);
    else if (u === "l") mlValues.push(total * 1000);
    else if (u === "ml") mlValues.push(total);
  }

  // 3) Individual values (including space-less "1kg", "725g", "750 G/1 KG")
  // Ignore per-unit prices like "$/kg" or "/100g"
  const singleRe = /(?<![/\d.])(\d+(?:\.\d+)?)\s*(kg|g|gr|ml|l)\b/gi;
  while ((m = singleRe.exec(normalized)) !== null) {
    const before = normalized.slice(Math.max(0, m.index - 4), m.index);
    if (/[$¢/]\s*$/.test(before)) continue;
    const val = Number.parseFloat(m[1]);
    const u = m[2].toLowerCase();
    if (!Number.isFinite(val) || val <= 0) continue;
    if (u === "kg" && val <= 25) gValues.push(val * 1000);
    else if ((u === "g" || u === "gr") && val >= 15) gValues.push(val);
    else if (u === "l" && val <= 25) mlValues.push(val * 1000);
    else if (u === "ml" && val >= 20) mlValues.push(val);
  }

  // Fallback to pricing.ts parser if regexes missed something exotic (e.g. lb bag)
  if (gValues.length === 0 && mlValues.length === 0) {
    const fallback = parseNormalizedUnit(1, text, null, null);
    if (fallback && fallback.quantity > 0) {
      if (fallback.rawUnit === "g") gValues.push(fallback.quantity);
      else if (fallback.rawUnit === "ml") mlValues.push(fallback.quantity);
    }
  }

  const formatAmt = (amt: number, kind: "g" | "ml"): string => {
    if (amt >= 1000 && amt % 100 === 0) {
      const big = amt / 1000;
      const unit = kind === "g" ? "kg" : "L";
      return `${Number.isInteger(big) ? big : big.toString().replace(".", ",")} ${unit}`;
    }
    return `${Math.round(amt)} ${kind}`;
  };

  if (gValues.length > 0 && gValues.length >= mlValues.length) {
    const unique = Array.from(new Set(gValues.map((v) => Math.round(v)))).sort((a, b) => a - b);
    const minAmount = unique[0];
    const maxAmount = unique[unique.length - 1];
    return {
      kind: "g",
      minAmount,
      maxAmount,
      values: unique,
      summary:
        minAmount === maxAmount
          ? formatAmt(minAmount, "g")
          : `${formatAmt(minAmount, "g")}–${formatAmt(maxAmount, "g")}`,
    };
  }
  if (mlValues.length > 0) {
    const unique = Array.from(new Set(mlValues.map((v) => Math.round(v)))).sort((a, b) => a - b);
    const minAmount = unique[0];
    const maxAmount = unique[unique.length - 1];
    return {
      kind: "ml",
      minAmount,
      maxAmount,
      values: unique,
      summary:
        minAmount === maxAmount
          ? formatAmt(minAmount, "ml")
          : `${formatAmt(minAmount, "ml")}–${formatAmt(maxAmount, "ml")}`,
    };
  }

  return null;
}

/**
 * Checks whether a scanned product and a flyer offer explicitly mention conflicting subtypes
 * within the same group (e.g. scanned "filet de poulet" vs flyer "languettes, pépites ou burgers").
 */
function detectSubtypeConflict(
  productText: string,
  offerText: string
): {
  hardAnimalConflict: boolean;
  subtypeConflict: boolean;
  scannedLabels: string[];
  offerLabels: string[];
} {
  let hardAnimalConflict = false;
  let subtypeConflict = false;
  const scannedLabels: string[] = [];
  const offerLabels: string[] = [];

  for (let groupIdx = 0; groupIdx < SUBTYPE_CONFLICT_GROUPS.length; groupIdx++) {
    const group = SUBTYPE_CONFLICT_GROUPS[groupIdx];
    const prodHits = group.filter((s) => s.pattern.test(productText));
    const offerHits = group.filter((s) => s.pattern.test(offerText));

    if (prodHits.length === 0 || offerHits.length === 0) continue;

    // Special case for "original vs zero/diet": if a flyer mentions "variétés sélectionnées" or "ou",
    // it usually covers both regular & zero!
    const isSugarVariantGroup = group.some((g) => g.id === "zero_diet");
    if (isSugarVariantGroup && /\b(varietes|selectionnees|assorti|ou|or)\b/i.test(offerText)) {
      continue;
    }

    const hasOverlap = prodHits.some((p) => offerHits.some((o) => o.id === p.id));
    // Special case: "Nutella B-ready biscuits" matches both "nutella" (tartinade) and "biscuits",
    // whereas the scanned spread matches ONLY "tartinade" (not "biscuits").
    const isBiscuitExtension =
      group.some((g) => g.id === "biscuits") &&
      prodHits.some((p) => p.id === "tartinade") &&
      !prodHits.some((p) => p.id === "biscuits") &&
      offerHits.some((o) => o.id === "biscuits");

    if (!hasOverlap || isBiscuitExtension) {
      const isHardMismatchGroup = group.some((g) => g.id === "dindon" || g.id === "confiture");
      if (isHardMismatchGroup && !hasOverlap) {
        // Different animal species (chicken vs turkey) OR hazelnut spread vs fruit jam -> hard mismatch!
        hardAnimalConflict = true;
      } else {
        subtypeConflict = true;
        for (const p of prodHits) {
          if (!scannedLabels.includes(p.labelFr)) scannedLabels.push(p.labelFr);
        }
        for (const o of offerHits) {
          if (isBiscuitExtension && o.id !== "biscuits") continue;
          if (!offerLabels.includes(o.labelFr)) offerLabels.push(o.labelFr);
        }
      }
    }
  }

  return { hardAnimalConflict, subtypeConflict, scannedLabels, offerLabels };
}

/**
 * Classifies a single flyer offer against a scanned product, producing match level,
 * human-readable reasons, cautions, and Quebec-timezone temporal status.
 */
export function classifyScannedOfferMatch(
  product: ScannedProductProfile,
  offer: FlyerItem,
  now: Date = new Date()
): AnnotatedBarcodeOffer | null {
  const isFood = inferScannedProductIsFood(product);

  // Guard 1: Exclude non-food junk when scanning a food item (e.g. VTECH Bébé Flamingo, Rossy toys)
  if (isFood && isNonFoodProductOrStore(offer)) {
    return null;
  }

  // Guard 2: Quebec timezone offer timing (exclude expired limited-day or past flyers)
  const timing = resolveOfferTiming(
    {
      validFrom: offer.validFrom,
      validTo: offer.validTo,
      saleStory: offer.saleStory,
      description: offer.description,
      name: offer.name,
    },
    now
  );

  const timingStatus: BarcodeOfferTimingStatus =
    timing.status === "expired"
      ? "expired"
      : timing.status === "upcoming"
        ? "upcoming"
        : "active";

  const timingLabel = timing.shortBadge || timing.detailLabel || "En cours";

  // Build normalized text representations
  const productCombinedText = normalizeSearchText(
    `${product.brand} ${product.name} ${product.englishName ?? ""} ${product.quantity}`
  );
  const offerCombinedText = normalizeSearchText(
    `${offer.brand ?? ""} ${offer.name} ${offer.description ?? ""} ${offer.saleStory ?? ""}`
  );

  // Guard 3: Subtype & animal species conflict check
  const conflict = detectSubtypeConflict(productCombinedText, offerCombinedText);
  if (conflict.hardAnimalConflict) {
    return null;
  }

  // Brand comparison (both explicit OpenFoodFacts brand AND extracted Quebec brand)
  const scannedBrandNorm = normalizeSearchText(product.brand);
  const extractedScannedBrand = extractBrand(product.name, product.brand);
  const extractedOfferBrand = extractBrand(offer.name, offer.brand);

  const sameBrandExplicit =
    Boolean(scannedBrandNorm && scannedBrandNorm.length >= 2) &&
    (offerCombinedText.includes(scannedBrandNorm) ||
      (extractedOfferBrand &&
        extractedScannedBrand &&
        extractedOfferBrand.key === extractedScannedBrand.key));

  const offerHasDifferentKnownBrand =
    Boolean(scannedBrandNorm && extractedOfferBrand) &&
    (!extractedScannedBrand || extractedOfferBrand!.key !== extractedScannedBrand.key) &&
    !offerCombinedText.includes(scannedBrandNorm);

  // Product identity & matcher evaluation
  const productInput = {
    name: `${product.brand} ${product.name} ${product.englishName ?? ""}`.trim(),
    brand: product.brand || null,
    description: product.quantity || null,
    price: null,
  };
  const offerInput = {
    name: offer.name,
    brand: offer.brand,
    description: offer.description,
    saleStory: offer.saleStory,
    postPriceText: offer.postPriceText,
    price: offer.price,
    unitInfo: offer.unitInfo,
    merchant: offer.merchant,
  };

  const scannedIdentity = classifyProductIdentity(productInput);
  const offerIdentity = classifyProductIdentity(offerInput);
  const matchEval = evaluateProductMatch(productInput, offerInput);

  const bothChicken =
    scannedIdentity.family.startsWith("chicken_") && offerIdentity.family.startsWith("chicken_");

  // Guard 4: If both have known, incompatible food families, reject!
  // Exception: same-brand chicken cuts (e.g. OFF lists Flamingo "Filet De Poulet" without "pané"
  // while Maxi flyer says "FILETS DE POULET PANÉ FLAMINGO") -> allowed through to subtype check!
  const sameFamily =
    scannedIdentity.family !== "other" &&
    offerIdentity.family !== "other" &&
    scannedIdentity.family === offerIdentity.family;

  const familiesAreIncompatible =
    scannedIdentity.family !== "other" &&
    offerIdentity.family !== "other" &&
    scannedIdentity.family !== offerIdentity.family &&
    !matchEval.compatible;

  if (familiesAreIncompatible) {
    if (!(sameBrandExplicit && (bothChicken || conflict.subtypeConflict))) {
      return null;
    }
  }

  // Guard 4b: Packaged UPC products should NOT match raw butcher-counter $/lb meat unless
  // the scanned product itself explicitly indicates fresh/raw meat sold by weight.
  const offerIsRawPerWeight =
    (offer.unitInfo?.perLb != null || /\b(frais|fraiche|avec dos|avec os)\b/i.test(offerCombinedText)) &&
    offerIdentity.family.endsWith("_raw");
  const scannedExplicitlyFreshRaw = /\b(frais|fraiche|fresh|cru|crue|raw)\b/i.test(productCombinedText);
  if (offerIsRawPerWeight && !scannedExplicitlyFreshRaw && Boolean(scannedBrandNorm)) {
    return null;
  }

  // Meaningful keyword overlap with Quebec FR <-> EN synonym bridge
  const prodNonBrandTokens = extractMeaningfulKeywords(
    `${product.name} ${product.englishName ?? ""}`
  ).filter((t) => !scannedBrandNorm || !scannedBrandNorm.includes(t));

  const offerExpanded = expandBilingualTokens(extractMeaningfulKeywords(offerCombinedText));
  const matchedTokens = prodNonBrandTokens.filter((t) => {
    const prodExpanded = expandBilingualTokens([t]);
    for (const pt of prodExpanded) {
      if (offerExpanded.has(pt)) return true;
      for (const ot of offerExpanded) {
        if (
          (pt.length >= 4 && ot.startsWith(pt.slice(0, Math.min(pt.length, 5)))) ||
          (ot.length >= 4 && pt.startsWith(ot.slice(0, Math.min(ot.length, 5))))
        ) {
          return true;
        }
      }
    }
    return false;
  });
  const tokenOverlapRatio =
    prodNonBrandTokens.length > 0 ? matchedTokens.length / prodNonBrandTokens.length : 0;

  // Guard 5: Must have EITHER same food family OR meaningful non-brand keyword overlap OR iconic brand-as-product (e.g. Nutella, Coca-Cola)
  const brandIsIconicSingleProduct =
    sameBrandExplicit &&
    (prodNonBrandTokens.length === 0 ||
      /^(nutella|coca cola|pepsi|red bull|monster|kraft dinner|cheez whiz|oreo|doritos|pringles|cheerios|philadelphia)$/i.test(
        scannedBrandNorm
      ));

  if (!sameFamily && matchedTokens.length === 0 && !brandIsIconicSingleProduct) {
    return null;
  }

  // If NOT same brand, require either same food family or strong keyword overlap (>= 50% and >= 2 tokens)
  if (!sameBrandExplicit) {
    if (!sameFamily && !(matchedTokens.length >= 2 && tokenOverlapRatio >= 0.5)) {
      return null;
    }
  }

  // Multi-format / weight comparison (handles "1kg", "750 G/1 KG", "600/750 g", "530-680 g")
  const scannedMeasure = parseAllFormatMeasures(`${product.quantity} ${product.name}`);
  const offerMeasure = parseAllFormatMeasures(`${offer.name} ${offer.description ?? ""}`);
  const offerAnatomy = analyzeProductAnatomy(offer);

  let formatDiffersSignificantly = false;
  let formatCaution: string | null = null;

  if (scannedMeasure && offerMeasure && scannedMeasure.kind === offerMeasure.kind) {
    const target = scannedMeasure.maxAmount;
    const withinRange =
      target >= offerMeasure.minAmount * 0.85 && target <= offerMeasure.maxAmount * 1.15;
    if (!withinRange) {
      const closest = offerMeasure.values.reduce((best, val) =>
        Math.abs(val - target) < Math.abs(best - target) ? val : best
      );
      const ratio = Math.max(target, closest) / Math.max(1, Math.min(target, closest));
      if (ratio >= 1.35) {
        formatDiffersSignificantly = true;
        formatCaution = `Format différent : promo ${offerMeasure.summary} vs ton article (${product.quantity || scannedMeasure.summary})`;
      }
    }
  } else if (offerMeasure && offerMeasure.kind === "g" && offerMeasure.minAmount >= 2500 && !scannedMeasure) {
    // Bulk warehouse format (e.g. 4 kg box) when scanned product format is unknown -> warn!
    formatDiffersSignificantly = true;
    formatCaution = `Format géant / entrepôt (${offerMeasure.summary}) — vérifie le poids sur ta boîte`;
  }

  // Determine matchLevel, reasons & caution
  const matchReasons: string[] = [];
  let caution: string | null = null;
  let matchLevel: Exclude<BarcodeOfferMatchLevel, "mismatch">;
  let matchScore = 50;

  if (sameBrandExplicit && !offerHasDifferentKnownBrand) {
    matchReasons.push(`Même marque (${product.brand})`);

    // Same-brand chicken cut match where OFF omitted "pané"/"breaded" (e.g. Flamingo Filets)
    const sameBrandCompatiblePoultry =
      bothChicken && !conflict.subtypeConflict && matchedTokens.length >= 1;

    if (conflict.subtypeConflict) {
      matchLevel = "variant";
      matchScore = 62;
      const offerVar = conflict.offerLabels.slice(0, 3).join(", ");
      const prodVar = conflict.scannedLabels.slice(0, 2).join(", ");
      caution = `Autre variété en promo (${offerVar}) — ton produit indique « ${prodVar} ». Vérifie l'étiquette en rayon !`;
    } else if (familiesAreIncompatible && !sameBrandCompatiblePoultry) {
      matchLevel = "variant";
      matchScore = 55;
      caution = "Autre coupe ou gamme de cette marque — vérifie que le nom exact correspond.";
    } else if (formatDiffersSignificantly) {
      matchLevel = "variant";
      matchScore = 72;
      caution = formatCaution;
    } else {
      matchLevel = "exact";
      matchScore = 90 + Math.min(10, Math.round(tokenOverlapRatio * 10));
      if (matchedTokens.length > 0) {
        matchReasons.push(`Produit correspondant (${matchedTokens.slice(0, 2).join(", ")})`);
      } else if (sameFamily) {
        matchReasons.push("Même famille de produit");
      }
      if (!scannedMeasure && (offerMeasure?.summary || offerAnatomy.formatSummary)) {
        caution = `Vérifie le format sur ta boîte (promo : ${offerMeasure?.summary || offerAnatomy.formatSummary})`;
      }
    }
  } else {
    // Different brand or generic unbranded produce/meat
    const productIsUnbranded = !scannedBrandNorm;
    if (productIsUnbranded && !conflict.subtypeConflict && !formatDiffersSignificantly) {
      matchLevel = "exact";
      matchScore = 82;
      matchReasons.push("Produit correspondant");
    } else {
      matchLevel = "equivalent";
      matchScore = Math.min(75, 45 + Math.round(tokenOverlapRatio * 25) + (sameFamily ? 10 : 0));
      if (sameFamily) matchReasons.push("Même type de produit (autre marque)");
      else matchReasons.push("Produit équivalent en circulaire");
      if (formatCaution) caution = formatCaution;
      else if (conflict.subtypeConflict && conflict.offerLabels.length > 0) {
        caution = `Variété différente (${conflict.offerLabels.slice(0, 2).join(", ")})`;
      }
    }
  }

  if (timingStatus === "upcoming") {
    const startNote = timing.detailLabel || "Semaine prochaine";
    caution = caution ? `${startNote} · ${caution}` : `Pas encore en vigueur : ${startNote}`;
  } else if (timing.isLimitedDays) {
    matchReasons.push(timing.limitedDaysLabel || timing.shortBadge || "Jours limités");
  }

  const matchLabel =
    matchLevel === "exact"
      ? "Correspond à ce produit"
      : matchLevel === "variant"
        ? "Même marque — autre variété ou format"
        : "Équivalent (autre marque)";

  return {
    offer,
    matchLevel,
    matchScore,
    matchLabel,
    matchReasons,
    caution,
    timingStatus,
    timingLabel,
  };
}

/**
 * Evaluates all candidate flyer offers for a scanned product, removes expired/mismatched items,
 * categorizes into exact / variant / equivalent, and computes an unmistakable in-store verdict.
 */
export function evaluateBarcodePromoVerdict(
  product: ScannedProductProfile,
  rawOffers: FlyerItem[],
  now: Date = new Date()
): {
  annotatedOffers: AnnotatedBarcodeOffer[];
  verdict: BarcodePromoVerdict;
} {
  let expiredFilteredCount = 0;
  const deduped = new Map<string, AnnotatedBarcodeOffer>();

  for (const raw of rawOffers) {
    const annotated = classifyScannedOfferMatch(product, raw, now);
    if (!annotated) continue;
    if (annotated.timingStatus === "expired") {
      expiredFilteredCount += 1;
      continue;
    }

    const key = `${raw.flyerId}:${raw.id}`;
    const existing = deduped.get(key);
    if (!existing || annotated.matchScore > existing.matchScore) {
      deduped.set(key, annotated);
    }
  }

  const rankLevel: Record<AnnotatedBarcodeOffer["matchLevel"], number> = {
    exact: 0,
    variant: 1,
    equivalent: 2,
  };

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    const la = rankLevel[a.matchLevel];
    const lb = rankLevel[b.matchLevel];
    if (la !== lb) return la - lb;

    // Active before upcoming within the same match tier
    if (a.timingStatus !== b.timingStatus) {
      return a.timingStatus === "active" ? -1 : 1;
    }

    // Prefer priced offers, then lower price
    const pa = a.offer.price ?? 9999;
    const pb = b.offer.price ?? 9999;
    if (pa !== pb) return pa - pb;

    return b.matchScore - a.matchScore;
  });

  const exactActive = sorted.filter((o) => o.matchLevel === "exact" && o.timingStatus === "active");
  const exactUpcoming = sorted.filter(
    (o) => o.matchLevel === "exact" && o.timingStatus === "upcoming"
  );
  const variants = sorted.filter((o) => o.matchLevel === "variant");
  const equivalents = sorted.filter((o) => o.matchLevel === "equivalent");

  let status: BarcodePromoVerdictStatus;
  let headline: string;
  let subtext: string;

  if (exactActive.length > 0) {
    const best = exactActive[0].offer;
    const priceStr = best.price !== null ? formatCAD(best.price) : best.priceDisplay;
    status = "on_sale_now";
    headline = "Oui ! Ce produit est en promotion maintenant";
    subtext =
      exactActive.length === 1
        ? `Meilleure offre : ${priceStr} chez ${best.merchant}.`
        : `${exactActive.length} promos actives dès ${priceStr} chez ${best.merchant}.`;
    if (variants.length > 0) {
      subtext += ` (${variants.length} autre${variants.length > 1 ? "s" : ""} variété${variants.length > 1 ? "s" : ""} de la même marque aussi en circulaire — vérifie bien la boîte.)`;
    }
  } else if (exactUpcoming.length > 0) {
    const first = exactUpcoming[0];
    const priceStr =
      first.offer.price !== null ? formatCAD(first.offer.price) : first.offer.priceDisplay;
    status = "upcoming_sale";
    headline = "Pas encore — en promotion la semaine prochaine";
    subtext = `Annoncé à ${priceStr} chez ${first.offer.merchant} (${first.timingLabel}).`;
  } else if (variants.length > 0) {
    const vBest = variants[0].offer;
    const priceStr = vBest.price !== null ? formatCAD(vBest.price) : vBest.priceDisplay;
    status = "variant_only";
    headline = "Attention : autre variété ou format en promo";
    subtext = `Ce produit précis ne semble pas correspondre, mais une autre variété ${product.brand || "de cette marque"} est à ${priceStr} chez ${vBest.merchant}. Vérifie bien l'étiquette !`;
  } else if (equivalents.length > 0) {
    const eqBest = equivalents[0].offer;
    const priceStr = eqBest.price !== null ? formatCAD(eqBest.price) : eqBest.priceDisplay;
    status = "equivalent_only";
    headline = "Ce produit précis n'est pas en promotion";
    subtext = `Aucune promo pour ${product.brand || "cet article"} cette semaine, mais ${equivalents.length} produit${equivalents.length > 1 ? "s" : ""} équivalent${equivalents.length > 1 ? "s" : ""} dès ${priceStr} chez ${eqBest.merchant}.`;
  } else {
    status = "not_on_sale";
    headline = "Pas en promotion dans les circulaires cette semaine";
    subtext =
      expiredFilteredCount > 0
        ? `Produit identifié (sans prix circulaire actif — ${expiredFilteredCount} promo${expiredFilteredCount > 1 ? "s" : ""} expirée${expiredFilteredCount > 1 ? "s" : ""} masquée${expiredFilteredCount > 1 ? "s" : ""}).`
        : "Produit identifié sans prix circulaire. Tu peux quand même l'ajouter à ta liste ou le suivre dans Mes Favoris.";
  }

  // Audit 16 déc. 2026 (4.C1) : la liste livrée est coupée à 15 cartes TOUTES catégories
  // confondues. Quand le total dépasse 15, le verdict le dit explicitement (« 15 affichées
  // sur 17 ») au lieu d'annoncer des promos que la liste ne peut pas montrer.
  const displayedOffers = sorted.slice(0, 15);
  if (sorted.length > displayedOffers.length && status !== "not_on_sale") {
    subtext += ` ${displayedOffers.length} promos affichées sur ${sorted.length} au total — les autres ne sont pas listées ici.`;
  }

  return {
    annotatedOffers: displayedOffers,
    verdict: {
      status,
      headline,
      subtext,
      expiredFilteredCount,
      exactActiveCount: exactActive.length,
      exactUpcomingCount: exactUpcoming.length,
      variantCount: variants.length,
      equivalentCount: equivalents.length,
    },
  };
}

/**
 * Cross-checks a scanned product against the user's active shopping list so they instantly
 * know in the grocery aisle whether this box is the exact item they put on their list!
 */
export function matchScannedProductToShoppingList(
  product: ScannedProductProfile | undefined,
  annotatedOffers: AnnotatedBarcodeOffer[],
  shoppingListItems: ShoppingListItem[]
): BarcodeListCrossCheck {
  if (!product || shoppingListItems.length === 0) {
    return { status: "none", matchedItem: null, message: null };
  }

  // 1) Direct flyerItemId match against an exact promo offer!
  const exactIds = new Set(
    annotatedOffers.filter((a) => a.matchLevel === "exact").map((a) => a.offer.id)
  );
  const directExact = shoppingListItems.find(
    (item) => item.flyerItemId !== null && exactIds.has(item.flyerItemId)
  );
  if (directExact) {
    const pricePart = directExact.price !== null ? ` (${formatCAD(directExact.price)})` : "";
    return {
      status: "exact_in_list",
      matchedItem: directExact,
      message: directExact.checked
        ? `Déjà coché sur ta liste : « ${directExact.name} »${pricePart}`
        : `C'est bien sur ta liste : « ${directExact.name} »${pricePart}`,
    };
  }

  // 2) Direct flyerItemId match against a VARIANT offer -> warn the shopper!
  const variantIds = new Set(
    annotatedOffers.filter((a) => a.matchLevel === "variant").map((a) => a.offer.id)
  );
  const directVariant = shoppingListItems.find(
    (item) => item.flyerItemId !== null && variantIds.has(item.flyerItemId)
  );
  if (directVariant) {
    const pricePart = directVariant.price !== null ? ` (${formatCAD(directVariant.price)})` : "";
    return {
      status: "different_variant_in_list",
      matchedItem: directVariant,
      message: `Attention ! Sur ta liste tu as « ${directVariant.name} »${pricePart}, qui semble être une autre variété ou un autre format que cette boîte.`,
    };
  }

  // 3) Text / family match against manually added or list items
  const scannedText = normalizeSearchText(
    `${product.brand} ${product.name} ${product.englishName ?? ""}`
  );
  const scannedBrand = normalizeSearchText(product.brand);
  const scannedIdentity = classifyProductIdentity({
    name: `${product.brand} ${product.name} ${product.englishName ?? ""}`.trim(),
    brand: product.brand,
    price: null,
  });

  for (const listItem of shoppingListItems) {
    const itemText = normalizeSearchText(listItem.name);
    const conflict = detectSubtypeConflict(scannedText, itemText);
    if (conflict.hardAnimalConflict) continue;

    const itemIdentity = classifyProductIdentity({ name: listItem.name, price: listItem.price });
    const sameBrand = Boolean(scannedBrand && scannedBrand.length >= 3 && itemText.includes(scannedBrand));
    const sameFamily =
      scannedIdentity.family !== "other" && scannedIdentity.family === itemIdentity.family;

    if (sameBrand && conflict.subtypeConflict) {
      const pricePart = listItem.price !== null ? ` (${formatCAD(listItem.price)})` : "";
      return {
        status: "different_variant_in_list",
        matchedItem: listItem,
        message: `Attention ! Sur ta liste tu as « ${listItem.name} »${pricePart} — vérifie que c'est la bonne variété.`,
      };
    }

    if (sameBrand && (sameFamily || itemText.includes(normalizeSearchText(product.name)))) {
      const pricePart = listItem.price !== null ? ` (${formatCAD(listItem.price)})` : "";
      return {
        status: "exact_in_list",
        matchedItem: listItem,
        message: listItem.checked
          ? `Déjà coché sur ta liste : « ${listItem.name} »${pricePart}`
          : `Correspond à ta liste : « ${listItem.name} »${pricePart}`,
      };
    }

    if (sameFamily) {
      const pricePart = listItem.price !== null ? ` (${formatCAD(listItem.price)})` : "";
      return {
        status: "similar_in_list",
        matchedItem: listItem,
        message: `Article similaire sur ta liste : « ${listItem.name} »${pricePart}`,
      };
    }
  }

  return { status: "none", matchedItem: null, message: null };
}
