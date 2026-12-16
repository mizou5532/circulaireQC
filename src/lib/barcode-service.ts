import {
  buildBarcodeFlyerQueries,
  evaluateBarcodePromoVerdict,
  type ScannedProductProfile,
} from "./barcode-matcher";
import type { BarcodeLookupResult } from "./barcode-lookup";
import { normalizeBarcodeForLookup } from "./barcode-utils";
import { enrichFlyerItemsWithDetails, sanitizePostalCode, searchFlyerItems } from "./flipp";
import { normalizeHttpsUrl } from "./pricing";
import type { FlyerItem } from "./types";

interface OpenFactsProduct {
  product_name_fr?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name_fr?: string;
  generic_name?: string;
  brands?: string;
  quantity?: string;
  product_quantity?: number | string | null;
  product_quantity_unit?: string | null;
  image_front_small_url?: string;
  image_front_url?: string;
  image_url?: string;
  labels_tags?: string[];
  categories?: string;
  categories_tags?: string[];
  nutriscore_grade?: string;
  allergens_tags?: string[];
  ingredients_text_fr?: string;
  ingredients_text?: string;
}

interface OpenFactsResponse {
  status?: number;
  product?: OpenFactsProduct;
}

interface UpcItemDbResponse {
  code?: string;
  items?: Array<{
    title?: string;
    brand?: string;
    size?: string;
    weight?: string;
    category?: string;
    images?: string[];
  }>;
}

interface ProductCacheEntry {
  expiresAt: number;
  product: ScannedProductProfile | null;
  networkFailed: boolean;
}

const PRODUCT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const productCache = new Map<string, ProductCacheEntry>();

/** Audit 16 déc. (5.A6) : cache borné à éviction LRU simple (avant : croissance sans plafond). */
export const PRODUCT_CACHE_MAX = 500;

export function setProductCacheEntry(key: string, entry: ProductCacheEntry): void {
  productCache.delete(key);
  productCache.set(key, entry);
  while (productCache.size > PRODUCT_CACHE_MAX) {
    const oldest = productCache.keys().next().value;
    if (oldest === undefined) break;
    productCache.delete(oldest);
  }
}

/** Pour les tests. */
export function productCacheSize(): number {
  return productCache.size;
}

const OFF_FIELDS = [
  "product_name_fr",
  "product_name",
  "product_name_en",
  "generic_name_fr",
  "generic_name",
  "brands",
  "quantity",
  "product_quantity",
  "product_quantity_unit",
  "image_front_small_url",
  "image_front_url",
  "image_url",
  "labels_tags",
  "categories",
  "categories_tags",
  "nutriscore_grade",
  "allergens_tags",
  "ingredients_text_fr",
  "ingredients_text",
].join(",");

function cleanTagLabel(raw: string): string {
  return raw
    .replace(/^[a-z]{2}:/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

function formatOpenFactsProduct(
  p: OpenFactsProduct,
  source: string,
  isFood: boolean,
  fallbackCode: string
): ScannedProductProfile | null {
  const frName = (p.product_name_fr || p.generic_name_fr || "").trim();
  const baseName = (p.product_name || p.product_name_en || p.generic_name || "").trim();
  const name = frName || baseName;
  const brandParts = (p.brands || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const nameLower = name.toLowerCase();
  const brand =
    brandParts.find((b) => nameLower.includes(b.toLowerCase())) ??
    brandParts[brandParts.length - 1] ??
    brandParts[0] ??
    "";

  if (!name && !brand) return null;

  let quantity = (p.quantity || "").trim();
  if (!quantity && p.product_quantity) {
    const unit = (p.product_quantity_unit || "").trim();
    quantity = `${p.product_quantity}${unit ? ` ${unit}` : ""}`.trim();
  }

  const rawImage = p.image_front_url || p.image_front_small_url || p.image_url || null;
  const imageUrl = normalizeHttpsUrl(rawImage);

  const isHalalLabeled = (p.labels_tags ?? []).some((t) => t.toLowerCase().includes("halal"));

  const ns = (p.nutriscore_grade || "").toLowerCase().trim();
  const nutriscoreGrade = /^[a-e]$/.test(ns) ? ns.toUpperCase() : null;

  const categories = (p.categories_tags ?? [])
    .filter((t) => t.startsWith("fr:") || t.startsWith("en:"))
    .slice(-3)
    .map(cleanTagLabel)
    .filter((c) => c.length >= 2);

  if (categories.length === 0 && p.categories) {
    for (const part of p.categories.split(",").slice(0, 3)) {
      const cleaned = part.trim();
      if (cleaned.length >= 2) categories.push(cleaned);
    }
  }

  const allergens = (p.allergens_tags ?? [])
    .slice(0, 5)
    .map(cleanTagLabel)
    .filter(Boolean);

  const rawIngredients = (p.ingredients_text_fr || p.ingredients_text || "").replace(/\s+/g, " ").trim();
  const ingredientsPreview = rawIngredients
    ? rawIngredients.length > 160
      ? `${rawIngredients.slice(0, 157)}…`
      : rawIngredients
    : null;

  const englishName =
    p.product_name_en && p.product_name_en.trim().toLowerCase() !== name.toLowerCase()
      ? p.product_name_en.trim()
      : baseName && baseName.toLowerCase() !== name.toLowerCase()
        ? baseName
        : undefined;

  return {
    name: name || `${brand} (${fallbackCode})`,
    englishName,
    brand,
    quantity,
    categories: categories.length > 0 ? categories : undefined,
    imageUrl,
    isHalalLabeled,
    nutriscoreGrade,
    allergens: allergens.length > 0 ? allergens : undefined,
    ingredientsPreview,
    source,
    isFood,
  };
}

async function queryOpenFactsHost(
  host: string,
  code: string,
  sourceLabel: string,
  isFood: boolean,
  timeoutMs: number
): Promise<{ product: ScannedProductProfile | null; networkError: boolean }> {
  try {
    const res = await fetch(
      `https://${host}/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`,
      {
        headers: { "User-Agent": "CirculaireQC/4.4 (https://circulaire-qc.vercel.app)" },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (res.status === 404) {
      return { product: null, networkError: false };
    }
    if (!res.ok) {
      return { product: null, networkError: true };
    }
    const data = (await res.json()) as OpenFactsResponse;
    if (data.status !== 1 || !data.product) {
      return { product: null, networkError: false };
    }
    return {
      product: formatOpenFactsProduct(data.product, sourceLabel, isFood, code),
      networkError: false,
    };
  } catch {
    return { product: null, networkError: true };
  }
}

async function queryUpcItemDb(
  code: string,
  timeoutMs: number
): Promise<ScannedProductProfile | null> {
  try {
    const res = await fetch(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "CirculaireQC/4.4",
        },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as UpcItemDbResponse;
    const first = data.items?.[0];
    if (!first || (!first.title && !first.brand)) return null;

    const title = (first.title || "").trim();
    const brand = (first.brand || "").trim();
    const quantity = (first.size || first.weight || "").trim();
    const imageUrl = normalizeHttpsUrl(first.images?.[0] ?? null);
    const categories = first.category
      ? first.category
          .split(">")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(-2)
      : undefined;

    return {
      name: title || brand,
      brand,
      quantity,
      categories,
      imageUrl,
      isHalalLabeled: /\bhalal\b/i.test(`${title} ${first.category ?? ""}`),
      source: "UPCitemdb",
      isFood: !first.category || /food|beverage|grocery|drink|snack|dairy|meat/i.test(first.category),
    };
  } catch {
    return null;
  }
}

/**
 * Resolves a barcode across multiple open product databases with a 24h in-memory cache:
 *   1. Open Food Facts Canada (ca.openfoodfacts.org) — prioritized for Quebec FR/EN labels
 *   2. Open Food Facts World (world.openfoodfacts.org) — fallback + alternate 12/13-digit form
 *   3. Open Products Facts + Open Beauty Facts (household & pharmacy items!)
 *   4. UPCitemdb free trial API (North American fallback for unlisted grocery/retail UPCs)
 */
async function resolveBarcodeProduct(
  lookupCandidates: string[],
  canonicalKey: string
): Promise<{ product: ScannedProductProfile | null; networkFailed: boolean }> {
  const cached = productCache.get(canonicalKey);
  if (cached && Date.now() < cached.expiresAt) {
    // LRU : replacer en fin = plus récemment utilisé.
    productCache.delete(canonicalKey);
    productCache.set(canonicalKey, cached);
    return { product: cached.product, networkFailed: cached.networkFailed };
  }

  const primaryCode = lookupCandidates[0];
  const secondaryCode = lookupCandidates[1];
  let anyNetworkError = false;

  // 1) Open Food Facts Canada (primary)
  const caHit = await queryOpenFactsHost(
    "ca.openfoodfacts.org",
    primaryCode,
    "Open Food Facts Canada",
    true,
    5500
  );
  if (caHit.product) {
    setProductCacheEntry(canonicalKey, {
      product: caHit.product,
      networkFailed: false,
      expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS,
    });
    return { product: caHit.product, networkFailed: false };
  }
  if (caHit.networkError) anyNetworkError = true;

  // 2) Open Food Facts World (try secondary candidate if distinct, else primary on world)
  const worldCode = secondaryCode ?? primaryCode;
  const worldHit = await queryOpenFactsHost(
    "world.openfoodfacts.org",
    worldCode,
    "Open Food Facts",
    true,
    5000
  );
  if (worldHit.product) {
    setProductCacheEntry(canonicalKey, {
      product: worldHit.product,
      networkFailed: false,
      expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS,
    });
    return { product: worldHit.product, networkFailed: false };
  }
  if (worldHit.networkError) anyNetworkError = true;

  // 3) Parallel cascade: Open Products Facts + Open Beauty Facts + UPCitemdb (for non-food & missing CA UPCs)
  const upcDbCode = lookupCandidates.find((c) => c.length === 12) ?? primaryCode;
  const [productsHit, beautyHit, upcDbProduct] = await Promise.all([
    queryOpenFactsHost(
      "world.openproductsfacts.org",
      primaryCode,
      "Open Products Facts",
      false,
      4000
    ),
    queryOpenFactsHost(
      "world.openbeautyfacts.org",
      primaryCode,
      "Open Beauty Facts",
      false,
      4000
    ),
    queryUpcItemDb(upcDbCode, 3500),
  ]);

  const resolved = productsHit.product ?? beautyHit.product ?? upcDbProduct ?? null;
  const networkFailed =
    !resolved && anyNetworkError && productsHit.networkError && beautyHit.networkError;

  // Cache positive results for 24h, negative results (non-network) for 10 min
  if (resolved || !networkFailed) {
    setProductCacheEntry(canonicalKey, {
      product: resolved,
      networkFailed,
      expiresAt: Date.now() + (resolved ? PRODUCT_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
    });
  }

  return { product: resolved, networkFailed };
}

async function searchAndEnrichFlyerCandidates(
  queries: string[],
  postalCode: string
): Promise<FlyerItem[]> {
  if (queries.length === 0) return [];

  const batches = await Promise.all(
    queries.map((q) => searchFlyerItems(q, postalCode).catch(() => [] as FlyerItem[]))
  );

  const byKey = new Map<string, FlyerItem>();
  for (const batch of batches) {
    for (const item of batch) {
      const key = `${item.flyerId}:${item.id}`;
      if (!byKey.has(key)) byKey.set(key, item);
    }
  }

  const combined = Array.from(byKey.values());
  if (combined.length === 0) return [];

  // Enrich top 12 candidates with full Flipp descriptions & accurate $/100g unit prices
  const needsEnrichment = combined.slice(0, 12);
  const rest = combined.slice(12, 40);
  const enrichedTop = await enrichFlyerItemsWithDetails(needsEnrichment, postalCode, 12).catch(
    () => needsEnrichment
  );

  return [...enrichedTop, ...rest];
}

export interface LookupBarcodeOptions {
  code: string;
  postalCode?: string | null;
  /** Optional fallback search hint (e.g. sample button label) */
  hint?: string | null;
  /** Optional user-supplied name for a private-label/unlisted barcode */
  customName?: string | null;
}

/**
 * Full end-to-end barcode lookup & Quebec flyer promo verification.
 * Always returns a structurally valid BarcodeLookupResult (never throws).
 */
export async function lookupBarcodeAndPromos(
  options: LookupBarcodeOptions
): Promise<{ result: BarcodeLookupResult; httpStatus: number }> {
  const norm = normalizeBarcodeForLookup(options.code);
  const cleanCode = norm.rawDigits;
  const postalCode = sanitizePostalCode(options.postalCode);

  if (cleanCode.length < 6 || cleanCode.length > 14) {
    return {
      httpStatus: 400,
      result: {
        found: false,
        code: cleanCode,
        formattedCode: norm.formattedDisplay,
        symbology: norm.symbology,
        checkDigitValid: false,
        error: "Code-barres invalide (entre 6 et 14 chiffres requis).",
        annotatedOffers: [],
        offers: [],
      },
    };
  }

  const cleanHint = (options.hint ?? "")
    .replace(/[^\p{L}\p{N}\s'’\-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  const cleanCustomName = (options.customName ?? "")
    .replace(/[^\p{L}\p{N}\s'’\-.,%/]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);

  let product: ScannedProductProfile | null = null;
  let networkFailed = false;

  if (cleanCustomName) {
    product = {
      name: cleanCustomName,
      brand: "",
      quantity: "",
      imageUrl: null,
      isHalalLabeled: /\bhalal\b/i.test(cleanCustomName),
      source: "Nom associé par toi",
    };
  } else {
    const resolved = await resolveBarcodeProduct(
      norm.lookupCandidates,
      norm.ean13 ?? norm.canonicalCode
    );
    product = resolved.product;
    networkFailed = resolved.networkFailed;
  }

  // Case A: Product identified (from OpenFoodFacts / OpenProductsFacts / OpenBeautyFacts / UPCitemdb / customName)
  if (product) {
    const queries = buildBarcodeFlyerQueries(product);
    const rawOffers = await searchAndEnrichFlyerCandidates(queries, postalCode);
    const { annotatedOffers, verdict } = evaluateBarcodePromoVerdict(product, rawOffers);

    return {
      httpStatus: 200,
      result: {
        found: true,
        code: norm.canonicalCode,
        formattedCode: norm.formattedDisplay,
        symbology: norm.symbology,
        checkDigitValid: norm.checkDigitValid,
        searchQueryUsed: queries[0],
        queriesTried: queries,
        product,
        promoVerdict: verdict,
        annotatedOffers,
        offers: annotatedOffers.map((a) => a.offer),
      },
    };
  }

  // Case B: Barcode unknown or external DB unreachable -> try hint fallback if provided
  const baseError = networkFailed
    ? "La base de codes-barres (Open Food Facts) est momentanément lente ou indisponible."
    : !norm.checkDigitValid
      ? "Ce code-barres semble contenir une erreur de chiffre de contrôle et n'a pas été trouvé."
      : "Code-barres lu, mais produit absent des bases ouvertes (fréquent pour les marques maison QC). Associe un nom ci-dessous pour vérifier les circulaires.";

  if (cleanHint) {
    const hintProduct: ScannedProductProfile = {
      name: cleanHint,
      brand: "",
      quantity: "",
      imageUrl: null,
      isHalalLabeled: /\bhalal\b/i.test(cleanHint),
      source: "Recherche par nom",
    };
    const rawOffers = await searchAndEnrichFlyerCandidates([cleanHint], postalCode);
    const { annotatedOffers, verdict } = evaluateBarcodePromoVerdict(hintProduct, rawOffers);
    const offers = annotatedOffers.map((a) => a.offer);
    return {
      httpStatus: offers.length > 0 ? 200 : networkFailed ? 502 : 404,
      result: {
        found: false,
        code: norm.canonicalCode,
        formattedCode: norm.formattedDisplay,
        symbology: norm.symbology,
        checkDigitValid: norm.checkDigitValid,
        error:
          offers.length > 0
            ? `${baseError} Résultats trouvés par nom (« ${cleanHint} »).`
            : baseError,
        searchQueryUsed: cleanHint,
        queriesTried: [cleanHint],
        promoVerdict: offers.length > 0 ? verdict : undefined,
        annotatedOffers,
        offers,
      },
    };
  }

  return {
    httpStatus: networkFailed ? 502 : 404,
    result: {
      found: false,
      code: norm.canonicalCode,
      formattedCode: norm.formattedDisplay,
      symbology: norm.symbology,
      checkDigitValid: norm.checkDigitValid,
      error: baseError,
      annotatedOffers: [],
      offers: [],
    },
  };
}
