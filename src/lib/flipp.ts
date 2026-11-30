import { collapsePriceVariants, dedupeFlyerItems } from "./dedupe";
import { fixRetailerTypos, formatQuebecFlyerTitle } from "./flyer-title";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import {
  fetchCostcoFlyerDetail,
  fetchCostcoItemDetail,
  fetchCostcoQuebecFlyers,
  isCostcoFlyerId,
  isCostcoItemId,
  searchCostcoQuebecItems,
} from "./costco";
import {
  classifyAisle,
  detectDietaryTags,
  detectFlyerTraps,
  detectLoyaltyReward,
  detectShrinkflation,
  formatPriceDisplay,
  inferStandardQuebecUnitInfo,
  normalizeHttpsUrl,
  normalizeProductKey,
  parseNormalizedUnit,
  parseNumericPrice,
} from "./pricing";
import { resolveHighResBannerLogo } from "./search-taxonomy";
import type { FlyerItem, FlyerPage, FlyerStatus, FlyerSummary, FlyerTrapWarning } from "./types";

const FLIPP_BASE = "https://backflipp.wishabi.com/flipp";

const MAJOR_QUEBEC_BANNERS = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "jean coutu",
  "pharmaprix",
  "avril",
  "rachelle bery",
  "rachelle béry",
  "tigre geant",
  "tigre géant",
  "canadian tire",
  "marché tradition",
  "marche tradition",
  "bonichoix",
  "brunet",
  "familiprix",
  "pasquier",
  "kim phat",
  "mayrand",
];

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function getCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs = CACHE_TTL_MS): void {
  memoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function sanitizePostalCode(input?: string | null): string {
  const clean = (input ?? "H2X1Y4").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(clean)) return clean;
  return "H2X1Y4";
}

async function fetchJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) CirculaireQC/1.0",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
    next: { revalidate: 900 },
  });
  if (!res.ok) {
    throw new Error(`Flipp API error ${res.status} on ${url}`);
  }
  return (await res.json()) as T;
}

function computeFlyerStatus(validFrom: string, validTo: string, availableFrom: string): FlyerStatus {
  const now = Date.now();
  const vf = Date.parse(validFrom);
  const vt = Date.parse(validTo);
  const af = Date.parse(availableFrom);

  // Published ahead of valid_from -> Quebec "Avant-première"!
  if (!Number.isNaN(vf) && vf > now) {
    return "preview";
  }
  // Became available within the last 36 hours
  if (!Number.isNaN(af) && now - af <= 36 * 3600 * 1000) {
    return "new";
  }
  // Ending within 36 hours
  if (!Number.isNaN(vt) && vt - now <= 36 * 3600 * 1000 && vt > now) {
    return "ending_soon";
  }
  return "active";
}

function getBannerRank(merchant: string): number {
  const low = merchant.toLowerCase();
  const idx = MAJOR_QUEBEC_BANNERS.findIndex((b) => low.includes(b));
  return idx === -1 ? 999 : idx;
}

interface RawFlippFlyer {
  id: number;
  merchant?: string;
  merchant_id?: number;
  merchant_logo?: string;
  name?: string;
  valid_from?: string;
  valid_to?: string;
  available_from?: string;
  categories?: string[];
  thumbnail_url?: string;
  path?: string;
  width?: number;
  height?: number;
  resolutions?: number[];
  postal_code?: string;
}

export async function fetchFlyersByPostalCode(
  postalCodeRaw?: string | null,
  forceRefresh = false
): Promise<{ postalCode: string; refreshedAt: string; flyers: FlyerSummary[] }> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  const cacheKey = `flyers:${postalCode}`;

  if (!forceRefresh) {
    const cached = getCached<{ postalCode: string; refreshedAt: string; flyers: FlyerSummary[] }>(
      cacheKey
    );
    if (cached) return cached;
  }

  const [raw, costcoFlyers] = await Promise.all([
    fetchJson<{ refreshed_at?: string; flyers?: RawFlippFlyer[] }>(
      `${FLIPP_BASE}/flyers?locale=fr-ca&postal_code=${encodeURIComponent(postalCode)}`
    ),
    fetchCostcoQuebecFlyers(postalCode).catch(() => [] as FlyerSummary[]),
  ]);

  const flippFlyers: FlyerSummary[] = (raw.flyers ?? [])
    .filter((f) => Boolean(f.id && f.merchant))
    .map((f) => {
      const merchant = (f.merchant ?? "").trim();
      const validFrom = f.valid_from ?? new Date().toISOString();
      const validTo = f.valid_to ?? new Date().toISOString();
      const availableFrom = f.available_from ?? validFrom;
      const categories = (f.categories ?? []).filter((c) => c !== "All Flyers");
      const rank = getBannerRank(merchant);

      return {
        id: f.id,
        merchant,
        merchantId: f.merchant_id ?? 0,
        merchantLogo: resolveHighResBannerLogo(merchant, normalizeHttpsUrl(f.merchant_logo)),
        // V3.5 (P1-14) : titres anglais Flipp traduits (« Weekly Flyer - Valid… » → « Circulaire de la semaine »)
        name: formatQuebecFlyerTitle(f.name ?? "Circulaire de la semaine"),
        validFrom,
        validTo,
        availableFrom,
        categories,
        thumbnailUrl: normalizeHttpsUrl(f.thumbnail_url),
        path: f.path ?? null,
        width: Number(f.width ?? 2048),
        height: Number(f.height ?? 2560),
        resolutions: Array.isArray(f.resolutions) ? f.resolutions : [],
        postalCode,
        status: computeFlyerStatus(validFrom, validTo, availableFrom),
        isMajorQuebecGrocery: rank < 999 || categories.includes("Groceries"),
      };
    });

  // Add Costco Quebec circulars whenever Flipp does not include Costco for this postal code
  const hasFlippCostco = flippFlyers.some((f) => f.merchant.toLowerCase().includes("costco"));
  const flyers: FlyerSummary[] = [
    ...flippFlyers,
    ...(hasFlippCostco ? [] : costcoFlyers),
  ].sort((a, b) => {
    // Preview flyers first, then major Quebec grocery banners, then alphabetical
    if (a.status === "preview" && b.status !== "preview") return -1;
    if (b.status === "preview" && a.status !== "preview") return 1;
    const ra = getBannerRank(a.merchant);
    const rb = getBannerRank(b.merchant);
    if (ra !== rb) return ra - rb;
    return a.merchant.localeCompare(b.merchant, "fr-CA");
  });

  const payload = {
    postalCode,
    refreshedAt: raw.refreshed_at ?? new Date().toISOString(),
    flyers,
  };
  setCached(cacheKey, payload);
  return payload;
}

interface RawFlyerDetail {
  pages?: Array<{
    id: number;
    page: number;
    name?: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
  }>;
  items?: Array<{
    id: number;
    flyer_id?: number;
    name?: string;
    brand?: string | null;
    description?: string | null;
    sale_story?: string | null;
    price?: string | number | null;
    original_price?: string | number | null;
    pre_price_text?: string | null;
    post_price_text?: string | null;
    cutout_image_url?: string | null;
    valid_from?: string | null;
    valid_to?: string | null;
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
    discount?: number | null;
  }>;
}

export async function fetchFlyerDetail(
  flyerId: number,
  postalCodeRaw?: string | null
): Promise<{ flyer: FlyerSummary; pages: FlyerPage[]; items: FlyerItem[] }> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  if (isCostcoFlyerId(flyerId)) {
    const costcoDetail = await fetchCostcoFlyerDetail(flyerId, postalCode);
    if (costcoDetail) return costcoDetail;
  }

  const cacheKey = `flyer_detail:${postalCode}:${flyerId}`;
  const cached = getCached<{ flyer: FlyerSummary; pages: FlyerPage[]; items: FlyerItem[] }>(
    cacheKey
  );
  if (cached) return cached;

  const [{ flyers }, rawDetail] = await Promise.all([
    fetchFlyersByPostalCode(postalCode),
    fetchJson<RawFlyerDetail>(
      `${FLIPP_BASE}/flyers/${flyerId}?locale=fr-ca&postal_code=${encodeURIComponent(postalCode)}`
    ),
  ]);

  const foundFlyer = flyers.find((f) => f.id === flyerId);
  const flyer: FlyerSummary = foundFlyer ?? {
    id: flyerId,
    merchant: "Circulaire",
    merchantId: 0,
    merchantLogo: null,
    name: "Circulaire de la semaine",
    validFrom: new Date().toISOString(),
    validTo: new Date().toISOString(),
    availableFrom: new Date().toISOString(),
    categories: ["Groceries"],
    thumbnailUrl: null,
    path: null,
    width: 2048,
    height: 2560,
    resolutions: [],
    postalCode,
    status: "active",
    isMajorQuebecGrocery: true,
  };

  const pages: FlyerPage[] = (rawDetail.pages ?? [])
    .map((p, idx) => ({
      id: p.id,
      page: p.page ?? idx + 1,
      name: p.name ?? `Page ${p.page ?? idx + 1}`,
      left: Number(p.left ?? 0),
      right: Number(p.right ?? flyer.width),
      top: Number(p.top ?? 0),
      bottom: Number(p.bottom ?? -flyer.height),
    }))
    .sort((a, b) => a.page - b.page);

  const items: FlyerItem[] = (rawDetail.items ?? [])
    .filter((it) => Boolean(it.id && it.name))
    .map((it) => {
      const name = fixRetailerTypos((it.name ?? "").trim());
      const price = parseNumericPrice(it.price, it.pre_price_text, it.sale_story);
      const originalPrice = parseNumericPrice(it.original_price);
      const unitInfo = parseNormalizedUnit(
        price,
        name,
        it.description,
        it.post_price_text,
        it.sale_story
      );
      const left = Number(it.left ?? 0);
      const right = Number(it.right ?? 0);
      const top = Number(it.top ?? 0);
      const bottom = Number(it.bottom ?? 0);
      const cx = (left + right) / 2;

      const matchedPage = pages.find((p) => cx >= p.left && cx <= p.right);
      const discountPercent =
        it.discount && it.discount > 0
          ? Math.round(it.discount)
          : price && originalPrice && originalPrice > price
            ? Math.round(((originalPrice - price) / originalPrice) * 100)
            : null;

      return {
        id: it.id,
        flyerId,
        merchant: flyer.merchant,
        merchantId: flyer.merchantId,
        merchantLogo: flyer.merchantLogo,
        name,
        brand: fixRetailerTypos(it.brand ?? null),
        description: fixRetailerTypos(it.description ?? null),
        saleStory: fixRetailerTypos(it.sale_story ?? null),
        price,
        originalPrice,
        priceDisplay: formatPriceDisplay(price, it.pre_price_text, it.post_price_text, it.sale_story),
        prePriceText: it.pre_price_text ?? null,
        postPriceText: it.post_price_text ?? null,
        cutoutImageUrl: normalizeHttpsUrl(it.cutout_image_url),
        validFrom: it.valid_from ?? flyer.validFrom,
        validTo: it.valid_to ?? flyer.validTo,
        left,
        right,
        top,
        bottom,
        pageNumber: matchedPage?.page ?? 1,
        aisle: classifyAisle(name, it.description),
        normalizedKey: normalizeProductKey(name),
        unitInfo,
        discountPercent,
        dietaryTags: detectDietaryTags(name, flyer.merchant, it.description, it.sale_story),
        loyaltyInfo: detectLoyaltyReward(
          price,
          flyer.merchant,
          name,
          it.description,
          it.sale_story,
          it.pre_price_text,
          it.post_price_text
        ),
        shrinkflation: detectShrinkflation(name, unitInfo),
        trapWarnings: detectFlyerTraps({
          name,
          price,
          prePriceText: it.pre_price_text,
          postPriceText: it.post_price_text,
          saleStory: it.sale_story,
          description: it.description,
          validFrom: it.valid_from ?? flyer.validFrom,
          validTo: it.valid_to ?? flyer.validTo,
        }),
      };
    });

  const payload = { flyer, pages, items };
  setCached(cacheKey, payload);
  return payload;
}

interface RawSearchItem {
  id: number;
  flyer_item_id?: number;
  flyer_id?: number;
  merchant_id?: number;
  merchant_name?: string;
  merchant_logo?: string;
  name?: string;
  current_price?: number | string | null;
  original_price?: number | string | null;
  pre_price_text?: string | null;
  post_price_text?: string | null;
  sale_story?: string | null;
  clean_image_url?: string | null;
  clipping_image_url?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export async function searchFlyerItems(
  query: string,
  postalCodeRaw?: string | null
): Promise<FlyerItem[]> {
  const q = query.trim();
  if (!q) return [];

  const postalCode = sanitizePostalCode(postalCodeRaw);
  const cacheKey = `search:${postalCode}:${q.toLowerCase()}`;
  const cached = getCached<FlyerItem[]>(cacheKey);
  if (cached) return cached;

  const [raw, costcoMatches] = await Promise.all([
    fetchJson<{ items?: RawSearchItem[] }>(
      `${FLIPP_BASE}/items/search?locale=fr-ca&postal_code=${encodeURIComponent(
        postalCode
      )}&q=${encodeURIComponent(q)}`
    ),
    searchCostcoQuebecItems(q, postalCode).catch(() => [] as FlyerItem[]),
  ]);

  const flippItems: FlyerItem[] = (raw.items ?? [])
    .filter((it) => Boolean(it.name && it.merchant_name))
    .map((it) => {
      const name = fixRetailerTypos((it.name ?? "").trim());
      const price = parseNumericPrice(it.current_price, it.pre_price_text, it.sale_story);
      const originalPrice = parseNumericPrice(it.original_price);
      const unitInfo = parseNormalizedUnit(
        price,
        name,
        it.post_price_text,
        it.sale_story
      );
      const discountPercent =
        price && originalPrice && originalPrice > price
          ? Math.round(((originalPrice - price) / originalPrice) * 100)
          : null;

      const merchant = (it.merchant_name ?? "").trim();
      return {
        id: it.flyer_item_id ?? it.id,
        flyerId: it.flyer_id ?? 0,
        merchant,
        merchantId: it.merchant_id,
        merchantLogo: resolveHighResBannerLogo(merchant, normalizeHttpsUrl(it.merchant_logo)),
        name,
        brand: null,
        description: null,
        saleStory: fixRetailerTypos(it.sale_story ?? null),
        price,
        originalPrice,
        priceDisplay: formatPriceDisplay(price, it.pre_price_text, it.post_price_text, it.sale_story),
        prePriceText: it.pre_price_text ?? null,
        postPriceText: it.post_price_text ?? null,
        cutoutImageUrl: normalizeHttpsUrl(it.clean_image_url ?? it.clipping_image_url),
        validFrom: it.valid_from ?? null,
        validTo: it.valid_to ?? null,
        left: Number(it.left ?? 0),
        right: Number(it.right ?? 0),
        top: Number(it.top ?? 0),
        bottom: Number(it.bottom ?? 0),
        aisle: classifyAisle(name, it.sale_story),
        normalizedKey: normalizeProductKey(name),
        unitInfo,
        discountPercent,
        dietaryTags: detectDietaryTags(name, it.merchant_name, null, it.sale_story),
        loyaltyInfo: detectLoyaltyReward(
          price,
          it.merchant_name ?? "",
          name,
          it.sale_story,
          it.pre_price_text,
          it.post_price_text
        ),
        shrinkflation: detectShrinkflation(name, unitInfo),
        trapWarnings: detectFlyerTraps({
          name,
          price,
          prePriceText: it.pre_price_text,
          postPriceText: it.post_price_text,
          saleStory: it.sale_story,
          validFrom: it.valid_from,
          validTo: it.valid_to,
        }),
      };
    });

  // V3.5 (P1-7) : bannières bilingues canonisées (Shoppers Drug Mart → Pharmaprix, Giant Tiger →
  // Tigre Géant, Wholesale Club → Club Entrepôt) + doublons stricts retirés.
  // V3.6 (QA 3) : variantes de prix d'un même article dans un même circulaire regroupées.
  const items: FlyerItem[] = collapsePriceVariants(
    dedupeFlyerItems(
      [...flippItems, ...costcoMatches].map((it) => {
        const canonical = canonicalizeQuebecMerchant(it.merchant);
        return canonical === it.merchant ? it : { ...it, merchant: canonical };
      })
    )
  );
  setCached(cacheKey, items, 10 * 60 * 1000);
  return items;
}

export interface EnrichedItemDetail {
  id: number;
  name: string;
  brand: string | null;
  description: string | null;
  disclaimerText: string | null;
  saleStory: string | null;
  dollarsOff: number | null;
  percentOff: number | null;
  price: number | null;
  originalPrice: number | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  unitInfo: ReturnType<typeof parseNormalizedUnit>;
  dietaryTags: ReturnType<typeof detectDietaryTags>;
  loyaltyInfo: ReturnType<typeof detectLoyaltyReward>;
  shrinkflation: ReturnType<typeof detectShrinkflation>;
  trapWarnings?: FlyerTrapWarning[];
  storeUrl: string | null;
  storeUrlLabel: string | null;
  isDirectStoreLink: boolean;
  inStoreOnly: boolean;
}

interface RawItemDetailWrapper {
  item?: {
    id?: number;
    merchant?: string | null;
    name?: string;
    brand?: string | null;
    description?: string | null;
    disclaimer_text?: string | null;
    sale_story?: string | null;
    dollars_off?: number | null;
    percent_off?: number | null;
    price?: string | number | null;
    current_price?: string | number | null;
    original_price?: string | number | null;
    pre_price_text?: string | null;
    post_price_text?: string | null;
    cutout_image_url?: string | null;
    valid_from?: string | null;
    valid_to?: string | null;
    ttm_url?: string | null;
    ttm_label?: string | null;
    in_store_only?: boolean | null;
  };
}

export async function fetchItemDetail(
  itemId: number,
  postalCodeRaw?: string | null,
  timeoutMs = 5000
): Promise<EnrichedItemDetail | null> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  if (isCostcoItemId(itemId)) {
    return fetchCostcoItemDetail(itemId, postalCode);
  }

  const cacheKey = `item_detail:v4:${postalCode}:${itemId}`;
  const cached = getCached<EnrichedItemDetail | null>(cacheKey);
  if (cached !== null) return cached;

  const raw = await fetchJson<RawItemDetailWrapper>(
    `${FLIPP_BASE}/items/${itemId}?locale=fr-ca&postal_code=${encodeURIComponent(postalCode)}`,
    timeoutMs
  );
  const it = raw.item;
  if (!it || !it.name) return null;

  const price = parseNumericPrice(
    it.current_price ?? it.price,
    it.pre_price_text,
    it.sale_story
  );
  const dollarsOff =
    typeof it.dollars_off === "number" && it.dollars_off > 0
      ? Math.round(it.dollars_off * 100) / 100
      : null;
  const parsedOriginal = parseNumericPrice(it.original_price);
  const originalPrice =
    parsedOriginal ??
    (price !== null && dollarsOff !== null ? Math.round((price + dollarsOff) * 100) / 100 : null);

  const unitInfo =
    parseNormalizedUnit(
      price,
      it.name,
      it.description,
      it.post_price_text,
      it.sale_story,
      it.disclaimer_text
    ) ??
    inferStandardQuebecUnitInfo(price, it.name, it.description, it.post_price_text, it.sale_story);

  const merchantName = it.merchant ?? "";
  const { resolveStoreProductUrl } = await import("./search-taxonomy");
  const resolvedLink = resolveStoreProductUrl(merchantName, it.name, it.ttm_url);

  const enriched: EnrichedItemDetail = {
    id: it.id ?? itemId,
    name: fixRetailerTypos(it.name.trim()),
    brand: fixRetailerTypos(it.brand ?? null),
    description: fixRetailerTypos(it.description ?? null),
    disclaimerText: it.disclaimer_text ?? null,
    saleStory: fixRetailerTypos(it.sale_story ?? null),
    dollarsOff,
    percentOff:
      typeof it.percent_off === "number" && it.percent_off > 0
        ? Math.round(it.percent_off)
        : null,
    price,
    originalPrice,
    cutoutImageUrl: normalizeHttpsUrl(it.cutout_image_url),
    validFrom: it.valid_from ?? null,
    validTo: it.valid_to ?? null,
    unitInfo,
    dietaryTags: detectDietaryTags(it.name, merchantName, it.description, it.sale_story),
    loyaltyInfo: detectLoyaltyReward(
      price,
      merchantName,
      it.name,
      it.description,
      it.sale_story,
      it.disclaimer_text,
      it.pre_price_text,
      it.post_price_text
    ),
    shrinkflation: detectShrinkflation(`${it.name} ${it.description ?? ""}`, unitInfo),
    trapWarnings: detectFlyerTraps({
      name: fixRetailerTypos(it.name.trim()),
      price,
      prePriceText: it.pre_price_text,
      postPriceText: it.post_price_text,
      saleStory: it.sale_story,
      description: it.description,
      disclaimerText: it.disclaimer_text,
      validFrom: it.valid_from,
      validTo: it.valid_to,
    }),
    storeUrl: resolvedLink?.url ?? null,
    storeUrlLabel: resolvedLink?.label ?? null,
    isDirectStoreLink: Boolean(resolvedLink?.isDirect),
    inStoreOnly: Boolean(it.in_store_only),
  };

  setCached(cacheKey, enriched, 30 * 60 * 1000);
  return enriched;
}

/**
 * Enriches up to `maxItems` Flipp search/promo items in parallel via `/flipp/items/{id}` (cached 30 min)
 * so exact package weights (`454 g`, `1,36 L`, `325 ml`, `700 g`), `$/100g` & `$/100ml`, brand, and
 * original prices are harvested even when Flipp's search endpoint omits `description`.
 */
export async function enrichFlyerItemsWithDetails(
  items: FlyerItem[],
  postalCodeRaw?: string | null,
  maxItems = 14
): Promise<FlyerItem[]> {
  if (!items.length) return items;
  const postalCode = sanitizePostalCode(postalCodeRaw);

  const candidateIds: number[] = [];
  const seen = new Set<number>();
  for (const it of items) {
    if (candidateIds.length >= maxItems) break;
    if (!it.id || it.id <= 0 || isCostcoItemId(it.id) || seen.has(it.id)) continue;
    if (it.isRebateOnly) continue;
    if (!it.unitInfo || !it.description || !it.brand) {
      seen.add(it.id);
      candidateIds.push(it.id);
    }
  }

  const detailById = new Map<number, EnrichedItemDetail>();
  if (candidateIds.length > 0) {
    const settled = await Promise.allSettled(
      candidateIds.map((id) => fetchItemDetail(id, postalCode, 3000))
    );
    for (let i = 0; i < settled.length; i++) {
      const res = settled[i];
      if (res.status === "fulfilled" && res.value) {
        detailById.set(candidateIds[i], res.value);
      }
    }
  }

  return items.map((it) => {
    const detail = detailById.get(it.id);
    if (!detail) {
      if (!it.unitInfo && !it.isRebateOnly && it.price !== null) {
        const inferred = inferStandardQuebecUnitInfo(
          it.price,
          it.name,
          it.description,
          it.postPriceText,
          it.saleStory
        );
        if (inferred) {
          return { ...it, unitInfo: inferred };
        }
      }
      return it;
    }

    const effectivePrice = it.price ?? detail.price;
    const mergedDescription = detail.description ?? it.description;
    const mergedBrand = detail.brand ?? it.brand;
    const mergedOriginal = detail.originalPrice ?? it.originalPrice;
    // V3.6.1 (retest) : l'endpoint détail Flipp omet `post_price_text` (« /lb ») → on recalcule
    // d'abord avec la description enrichie ET le « /lb » de la liste, avant le résultat du détail.
    const mergedUnit =
      (it.postPriceText
        ? parseNormalizedUnit(
            effectivePrice,
            it.name,
            mergedDescription,
            it.postPriceText,
            detail.saleStory ?? it.saleStory,
            detail.disclaimerText
          )
        : null) ??
      detail.unitInfo ??
      it.unitInfo ??
      parseNormalizedUnit(
        effectivePrice,
        it.name,
        mergedDescription,
        it.postPriceText,
        detail.saleStory ?? it.saleStory,
        detail.disclaimerText
      ) ??
      inferStandardQuebecUnitInfo(
        effectivePrice,
        it.name,
        mergedDescription,
        it.postPriceText,
        detail.saleStory ?? it.saleStory
      );

    const mergedDiscount =
      it.discountPercent ??
      detail.percentOff ??
      (effectivePrice && mergedOriginal && mergedOriginal > effectivePrice
        ? Math.round(((mergedOriginal - effectivePrice) / mergedOriginal) * 100)
        : null);

    return {
      ...it,
      brand: mergedBrand,
      description: mergedDescription,
      saleStory: it.saleStory ?? detail.saleStory,
      originalPrice: mergedOriginal,
      unitInfo: mergedUnit,
      discountPercent: mergedDiscount,
      dietaryTags: Array.from(
        new Set([...(it.dietaryTags ?? []), ...(detail.dietaryTags ?? [])])
      ),
      loyaltyInfo: it.loyaltyInfo ?? detail.loyaltyInfo,
      shrinkflation:
        detail.shrinkflation ??
        it.shrinkflation ??
        detectShrinkflation(`${it.name} ${mergedDescription ?? ""}`, mergedUnit),
      trapWarnings: detail.trapWarnings?.length ? detail.trapWarnings : it.trapWarnings,
    };
  });
}


