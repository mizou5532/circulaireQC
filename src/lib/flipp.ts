import { collapsePriceVariants, dedupeFlyerItems, dedupeFlyerSummaries, mergeSplitHotspots, sortFlyerItemsStable } from "./dedupe";
import { pageForItemCenter } from "./flyer-pages";
import { cleanFlyerBrand, fixRetailerTypos, formatQuebecFlyerTitle, labelNamelessFlyerItem } from "./flyer-title";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import {
  fetchCostcoFlyerDetailWithStatus,
  fetchCostcoItemDetailWithStatus,
  fetchCostcoQuebecFlyersWithStatus,
  isCostcoFlyerId,
  isCostcoItemId,
  searchCostcoQuebecItemsWithStatus,
} from "./costco";
import {
  classifyAisle,
  detectDietaryTags,
  detectFlyerTraps,
  detectLoyaltyReward,
  detectShrinkflation,
  formatPriceDisplay,
  inferStandardQuebecUnitInfo,
  unitPriceCheckOf,
  normalizeHttpsUrl,
  normalizeProductKey,
  parseNormalizedUnit,
} from "./pricing";
import { resolveHighResBannerLogo } from "./search-taxonomy";
import { mapWithConcurrency, singleFlight } from "./async-tools";
import {
  parsePositiveAmount,
  resolveOfferPricing,
  type OfferPricing,
  type OfferPricingInput,
} from "./offer-pricing";
import type {
  FlyerItem,
  FlyerMemberPricing,
  FlyerMultiBuy,
  FlyerPage,
  FlyerStatus,
  FlyerSummary,
  FlyerTrapWarning,
} from "./types";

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

/**
 * Audit déc. 2026 (§3.1 / PERF-5) : une même URL Flipp déjà en cours de chargement n'est pas
 * redemandée (deux visiteurs à cache froid partagent la même réponse).
 */
function fetchJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  return singleFlight(`flipp:${url}`, () => fetchJsonOnce<T>(url, timeoutMs));
}

async function fetchJsonOnce<T>(url: string, timeoutMs: number): Promise<T> {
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

/**
 * Audit déc. 2026 (§4) : texte du prix. On garde l'affichage historique (« 4,77 $/lb », « 3,99 $/ch. »)
 * sauf quand le calcul honnête apporte une information que l'ancien texte cachait : prix membre +
 * prix sans carte, offre groupée ramenée à l'unité, unité de poids trouvée ailleurs que dans
 * `post_price_text`, ou absence de prix fiable (« Voir circulaire », jamais « -4,00 $ »).
 */
function displayUnit(display: string): OfferPricing["priceUnit"] {
  if (/\/\s*lbs?\b/i.test(display)) return "lb";
  if (/\/\s*kg\b/i.test(display)) return "kg";
  if (/\/\s*100\s*g\b/i.test(display)) return "100g";
  return null;
}

export function chooseOfferPriceDisplay(pricing: OfferPricing, legacyDisplay: string): string {
  if (pricing.price === null) return pricing.priceDisplay;
  if (pricing.member || pricing.multiBuy) return pricing.priceDisplay;
  // Audit déc. 2026 (§4.5) : l'unité affichée est celle du prix (« 4,19 $ le 100 g — 19,01 $/lb »
  // donne 4,19 $/100 g, pas 4,19 $/lb). Sans unité sûre, l'ancien affichage ne peut pas en inventer une.
  const legacyUnit = displayUnit(legacyDisplay);
  if (pricing.priceUnit && legacyUnit !== pricing.priceUnit) return pricing.priceDisplay;
  if (!pricing.priceUnit && legacyUnit && legacyUnit !== "100g") return pricing.priceDisplay;
  return legacyDisplay;
}

export interface ResolvedItemPricing {
  price: number | null;
  originalPrice: number | null;
  discountPercent: number | null;
  priceDisplay: string;
  memberPricing: FlyerMemberPricing | null;
  multiBuy: FlyerMultiBuy | null;
  priceUnit: FlyerItem["priceUnit"];
  /** Montant présent mais rejeté (offre groupée aberrante) : « Voir circulaire », jamais l'ancien prix. */
  priceRejected: boolean;
}

export function resolveItemPricing(input: OfferPricingInput): ResolvedItemPricing {
  const pricing = resolveOfferPricing(input);
  const legacy = formatPriceDisplay(
    pricing.price,
    input.prePriceText,
    input.postPriceText,
    input.saleStory
  );
  return {
    price: pricing.price,
    originalPrice: pricing.originalPrice,
    discountPercent: pricing.discountPercent,
    priceDisplay: chooseOfferPriceDisplay(pricing, legacy),
    memberPricing: pricing.member,
    multiBuy: pricing.multiBuy,
    priceUnit: pricing.priceUnit,
    priceRejected: pricing.priceRejected,
  };
}

/**
 * Audit déc. 2026 (§8.1, §8.2) : Flipp marque `display_type: 5` les zones cliquables d'un circulaire.
 * Sans prix, ce sont des liens (« cliquez ici », « livraison », « Banner - Delivery »…), pas des produits.
 */
export function isFlyerLinkHotspot(it: {
  display_type?: number | null;
  price?: string | number | null;
  name?: string | null;
}): boolean {
  if (parsePositiveAmount(it.price) !== null) return false;
  // Les visuels publicitaires de Walmart s'appellent « Banner - … » même quand Flipp ne les marque pas.
  return it.display_type === 5 || /^\s*banner\s+-\s/i.test(it.name ?? "");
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

/** Rang d'importance d'une bannière québécoise (0 = la plus importante, 999 = hors liste). */
export function getBannerRank(merchant: string): number {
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

export interface FlyersByPostalCodePayload {
  postalCode: string;
  refreshedAt: string;
  flyers: FlyerSummary[];
  /** Audit déc. 2026 (§3.1) : faux quand une source (ex. Costco) n'a pas répondu. */
  complete: boolean;
}

export async function fetchFlyersByPostalCode(
  postalCodeRaw?: string | null,
  forceRefresh = false
): Promise<FlyersByPostalCodePayload> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  const cacheKey = `flyers:${postalCode}`;

  if (!forceRefresh) {
    const cached = getCached<FlyersByPostalCodePayload>(cacheKey);
    if (cached) return cached;
  }

  let costcoFailed = false;
  const [raw, costcoResult] = await Promise.all([
    fetchJson<{ refreshed_at?: string; flyers?: RawFlippFlyer[] }>(
      `${FLIPP_BASE}/flyers?locale=fr-ca&postal_code=${encodeURIComponent(postalCode)}`
    ),
    fetchCostcoQuebecFlyersWithStatus(postalCode).catch(() => {
      costcoFailed = true;
      return { flyers: [] as FlyerSummary[], stale: false };
    }),
  ]);
  // Audit 16 déc. 2026 (4.B4) : un paquet Costco périmé resservi pendant une panne compte comme
  // une source en échec — la liste n'est pas déclarée complète.
  if (costcoResult.stale) costcoFailed = true;
  const costcoFlyers = costcoResult.flyers;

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
  const sortedFlyers: FlyerSummary[] = [
    ...flippFlyers,
    ...(hasFlippCostco ? [] : costcoFlyers),
  ].sort((a, b) => {
    // Preview flyers first, then major Quebec grocery banners, then alphabetical
    if (a.status === "preview" && b.status !== "preview") return -1;
    if (b.status === "preview" && a.status !== "preview") return 1;
    const ra = getBannerRank(a.merchant);
    const rb = getBannerRank(b.merchant);
    if (ra !== rb) return ra - rb;
    const byMerchant = a.merchant.localeCompare(b.merchant, "fr-CA");
    if (byMerchant !== 0) return byMerchant;
    // Audit 16 déc. 2026 (4.B1) : ordre TOTAL — Flipp renvoie le même lot dans un ordre différent
    // à chaque appel ; sans départage final, deux circulaires d'une même bannière au même rang
    // restaient dans l'ordre brut reçu (et les quotas des Aubaines choisissaient au hasard).
    const byFrom = a.validFrom.localeCompare(b.validFrom);
    if (byFrom !== 0) return byFrom;
    return a.id - b.id;
  });
  // Audit 16 déc. 2026 (5.B2) : fiches jumelles FR/EN dédupliquées ICI, une seule fois — après le
  // tri total, pour que la fiche gardée soit toujours la même (plus petite validFrom, plus petit id).
  const flyers = dedupeFlyerSummaries(sortedFlyers);

  const payload: FlyersByPostalCodePayload = {
    postalCode,
    refreshedAt: raw.refreshed_at ?? new Date().toISOString(),
    flyers,
    complete: !costcoFailed,
  };
  // Une liste incomplète n'est gardée qu'une minute : le prochain chargement réessaie Costco.
  setCached(cacheKey, payload, costcoFailed ? 60 * 1000 : CACHE_TTL_MS);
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
    display_type?: number | null;
  }>;
}

export interface FlyerDetailResult {
  flyer: FlyerSummary;
  pages: FlyerPage[];
  items: FlyerItem[];
  /**
   * Ronde 2 (4.B4, reste) : vrai quand le détail Costco servi vient d'une copie périmée
   * (panne du flux) — les appelants doivent déclarer le résultat incomplet. Toujours faux
   * pour un détail Flipp. Les appelants historiques ignorent ce champ sans risque.
   */
  stale: boolean;
}

/**
 * Ronde 2 (4.B4, reste) : variante de `fetchFlyerDetail` qui PROPAGUE le drapeau `stale`
 * du paquet Costco — avant, le chemin détail le jetait et un détail périmé pouvait être
 * déclaré complet par `fetchFlyerDetailWithDetails`.
 */
export async function fetchFlyerDetailWithStatus(
  flyerId: number,
  postalCodeRaw?: string | null
): Promise<FlyerDetailResult> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  if (isCostcoFlyerId(flyerId)) {
    const costcoDetail = await fetchCostcoFlyerDetailWithStatus(flyerId, postalCode);
    if (costcoDetail) return costcoDetail;
  }

  const cacheKey = `flyer_detail:${postalCode}:${flyerId}`;
  const cached = getCached<FlyerDetailResult>(cacheKey);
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
    .filter((it) => Boolean(it.id && it.name) && !isFlyerLinkHotspot(it))
    .map((it) => {
      const name = fixRetailerTypos((it.name ?? "").trim());
      const pricing = resolveItemPricing({
        name,
        merchant: flyer.merchant,
        rawPrice: it.price,
        prePriceText: it.pre_price_text,
        postPriceText: it.post_price_text,
        saleStory: it.sale_story,
        description: it.description,
        rawOriginalPrice: it.original_price,
        percentOff: typeof it.discount === "number" ? it.discount : null,
      });
      const price = pricing.price;
      const originalPrice = pricing.originalPrice;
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

      // Audit déc. 2026 (§3.2, §8.4) : chaque article appartient à UNE page ; hors de toute page,
      // la plus proche (avant : page 1 par défaut).
      const matchedPage = pageForItemCenter(pages, cx);
      const discountPercent = pricing.discountPercent;

      return {
        id: it.id,
        flyerId,
        merchant: flyer.merchant,
        merchantId: flyer.merchantId,
        merchantLogo: flyer.merchantLogo,
        name: labelNamelessFlyerItem(name, cleanFlyerBrand(it.brand)),
        brand: cleanFlyerBrand(it.brand),
        description: fixRetailerTypos(it.description ?? null),
        saleStory: fixRetailerTypos(it.sale_story ?? null),
        price,
        originalPrice,
        priceDisplay: pricing.priceDisplay,
        memberPricing: pricing.memberPricing,
        multiBuy: pricing.multiBuy,
        priceUnit: pricing.priceUnit,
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
        unitPriceCheck: unitPriceCheckOf(unitInfo),
        discountPercent,
        dietaryTags: detectDietaryTags(name, flyer.merchant, it.description, it.sale_story, cleanFlyerBrand(it.brand)),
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

  // Audit 11 déc. 2026 (M3) : une offre découpée en deux zones = une seule carte.
  const payload: FlyerDetailResult = { flyer, pages, items: mergeSplitHotspots(items), stale: false };
  setCached(cacheKey, payload);
  return payload;
}

export async function fetchFlyerDetail(
  flyerId: number,
  postalCodeRaw?: string | null
): Promise<{ flyer: FlyerSummary; pages: FlyerPage[]; items: FlyerItem[] }> {
  const { flyer, pages, items } = await fetchFlyerDetailWithStatus(flyerId, postalCodeRaw);
  return { flyer, pages, items };
}

export interface DetailedFlyerPayload {
  flyer: FlyerSummary;
  pages: FlyerPage[];
  items: FlyerItem[];
  /** Audit déc. 2026 (§3.1) : faux si le détail de certaines offres n'a pas pu être lu. */
  complete: boolean;
  incompleteCount: number;
  /** Ronde 2 (4.B4, reste) : vrai quand la base vient d'une copie Costco périmée ⇒ complete=false. */
  stale: boolean;
}

/**
 * Audit déc. 2026 (§4.2-4.4) : le circulaire Flipp ne donne que le montant de chaque offre. Les
 * conditions (« prix membre », « 3 POUR », prix régulier au kilo) ne sont que dans le détail de
 * chaque article : on les lit TOUS (24 à la fois), une seule fois par instance et par 15 min.
 */
export function fetchFlyerDetailWithDetails(
  flyerId: number,
  postalCodeRaw?: string | null
): Promise<DetailedFlyerPayload> {
  const postalCode = sanitizePostalCode(postalCodeRaw);
  const cacheKey = `flyer_detail_full:v1:${postalCode}:${flyerId}`;
  const cached = getCached<DetailedFlyerPayload>(cacheKey);
  if (cached) return Promise.resolve(cached);

  return singleFlight(cacheKey, async () => {
    const base = await fetchFlyerDetailWithStatus(flyerId, postalCode);
    const enrichment = await enrichItemsWithDetails(base.items, postalCode);
    const payload: DetailedFlyerPayload = {
      flyer: base.flyer,
      pages: base.pages,
      items: enrichment.items,
      // Ronde 2 (4.B4, reste) : un détail Costco servi depuis une copie périmée n'est JAMAIS
      // complet, même si l'enrichissement réussit (il réussit justement sur la même copie).
      complete: enrichment.failedCount === 0 && !base.stale,
      incompleteCount: enrichment.failedCount,
      stale: base.stale,
    };
    setCached(cacheKey, payload, payload.complete ? CACHE_TTL_MS : 60 * 1000);
    return payload;
  });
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

interface RawSearchResponse {
  items?: RawSearchItem[];
  facets?: {
    filters?: Array<{
      key?: string;
      data?: { values?: Array<{ id?: string | number; count?: number }> };
    }>;
  };
}

/** Flipp ne renvoie jamais plus de 150 articles pour une recherche. */
export const FLIPP_SEARCH_CAP = 150;

/** Audit déc. 2026 (§3.1) : Flipp a-t-il coupé la liste ? (ex. « poulet » : 150 renvoyés sur 186). */
export interface SearchTruncation {
  /** Articles renvoyés par Flipp. */
  shown: number;
  /** Articles de circulaires trouvés par Flipp (égal à `shown` quand le total est inconnu). */
  total: number;
  /**
   * Audit 16 déc. 2026 (5.B9) : vrai quand Flipp a renvoyé le plafond de 150 articles sans
   * facette de comptage exploitable — la coupure n'est pas prouvée, mais elle est POSSIBLE et
   * l'écran doit le signaler au lieu de laisser croire à un résultat complet et non tronqué.
   */
  possible?: boolean;
}

export function flippSearchTruncation(raw: RawSearchResponse): SearchTruncation | null {
  const shown = raw.items?.length ?? 0;
  if (shown < FLIPP_SEARCH_CAP) return null;
  const total = raw.facets?.filters
    ?.find((f) => f.key === "type")
    ?.data?.values?.find((v) => v.id === "flyer_items")?.count;
  if (typeof total === "number" && total > shown) return { shown, total };
  if (typeof total === "number" && total === shown) return null;
  // Plafond atteint et aucun décompte fiable : « possiblement tronqué », jamais silencieux.
  return { shown, total: shown, possible: true };
}

export interface SearchFlyerItemsResult {
  items: FlyerItem[];
  /** Audit déc. 2026 (§3.1) : faux quand Costco n'a pas répondu (résultat partiel, à signaler). */
  complete: boolean;
  /**
   * Audit déc. 2026 (§3.1) : Flipp plafonne à 150 articles et départage au hasard les ex æquo à la
   * limite ; quand il a coupé, l'écran le dit (« 150 offres les plus pertinentes sur 186 »).
   */
  truncated: SearchTruncation | null;
}

export async function searchFlyerItems(
  query: string,
  postalCodeRaw?: string | null
): Promise<FlyerItem[]> {
  return (await searchFlyerItemsWithStatus(query, postalCodeRaw)).items;
}

export async function searchFlyerItemsWithStatus(
  query: string,
  postalCodeRaw?: string | null
): Promise<SearchFlyerItemsResult> {
  const q = query.trim();
  if (!q) return { items: [], complete: true, truncated: null };

  const postalCode = sanitizePostalCode(postalCodeRaw);
  const cacheKey = `search:v3:${postalCode}:${q.toLowerCase()}`;
  const cached = getCached<SearchFlyerItemsResult>(cacheKey);
  if (cached) return cached;

  let costcoFailed = false;
  const [raw, costcoResult] = await Promise.all([
    fetchJson<RawSearchResponse>(
      `${FLIPP_BASE}/items/search?locale=fr-ca&postal_code=${encodeURIComponent(
        postalCode
      )}&q=${encodeURIComponent(q)}`
    ),
    searchCostcoQuebecItemsWithStatus(q, postalCode).catch(() => {
      costcoFailed = true;
      return { items: [] as FlyerItem[], stale: false };
    }),
  ]);
  // Audit 16 déc. 2026 (4.B4) : des offres Costco périmées resservies pendant une panne ne sont
  // pas un résultat complet.
  if (costcoResult.stale) costcoFailed = true;
  const costcoMatches = costcoResult.items;

  const flippItems: FlyerItem[] = (raw.items ?? [])
    .filter((it) => Boolean(it.name && it.merchant_name))
    .map((it) => {
      const name = fixRetailerTypos((it.name ?? "").trim());
      const pricing = resolveItemPricing({
        name,
        merchant: it.merchant_name,
        rawPrice: it.current_price,
        prePriceText: it.pre_price_text,
        postPriceText: it.post_price_text,
        saleStory: it.sale_story,
        rawOriginalPrice: it.original_price,
      });
      const price = pricing.price;
      const originalPrice = pricing.originalPrice;
      const unitInfo = parseNormalizedUnit(
        price,
        name,
        it.post_price_text,
        it.sale_story
      );
      const discountPercent = pricing.discountPercent;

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
        priceDisplay: pricing.priceDisplay,
        memberPricing: pricing.memberPricing,
        multiBuy: pricing.multiBuy,
        priceUnit: pricing.priceUnit,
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
        unitPriceCheck: unitPriceCheckOf(unitInfo),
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
  // Audit déc. 2026 (§3.1) : Flipp renvoie le même lot dans un ordre différent à chaque appel ;
  // un ordre stable garantit les mêmes cartes à chaque chargement.
  const items: FlyerItem[] = collapsePriceVariants(
    mergeSplitHotspots(dedupeFlyerItems(
      sortFlyerItemsStable(
        [...flippItems, ...costcoMatches].map((it) => {
          const canonical = canonicalizeQuebecMerchant(it.merchant);
          return canonical === it.merchant ? it : { ...it, merchant: canonical };
        })
      )
    ))
  );
  const result: SearchFlyerItemsResult = {
    items,
    complete: !costcoFailed,
    truncated: flippSearchTruncation(raw),
  };
  setCached(cacheKey, result, costcoFailed ? 30 * 1000 : 10 * 60 * 1000);
  return result;
}

export interface EnrichedItemDetail {
  id: number;
  name: string;
  brand: string | null;
  description: string | null;
  disclaimerText: string | null;
  saleStory: string | null;
  /** Audit déc. 2026 : textes bruts du prix (« prix membre », « 3 POUR », « /lb 2,40$/lb »). */
  prePriceText: string | null;
  postPriceText: string | null;
  dollarsOff: number | null;
  percentOff: number | null;
  price: number | null;
  originalPrice: number | null;
  /** Audit déc. 2026 (§4) : même calcul honnête que les cartes (badge = carte = fiche). */
  priceDisplay: string;
  discountPercent: number | null;
  memberPricing: FlyerMemberPricing | null;
  multiBuy: FlyerMultiBuy | null;
  priceUnit: FlyerItem["priceUnit"];
  /** Audit déc. 2026 (§4.5) : le détail a rejeté le montant (« 2 pour 5088 $ ») : on n'en garde aucun. */
  priceRejected?: boolean;
  /** Ronde 2 (4.B4, reste) : vrai quand le détail Costco vient d'une copie périmée (panne). */
  stale?: boolean;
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
    /** Endpoint détail : équivalent de `post_price_text` (« /lb », « /lb 2,40$/lb », « CHAQUE »). */
    price_text?: string | null;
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
    // Ronde 2 (4.B4, reste) : le drapeau périmé du paquet Costco est propagé sur le détail
    // (champ optionnel — les appelants qui l'ignorent restent rétrocompatibles).
    const result = await fetchCostcoItemDetailWithStatus(itemId, postalCode);
    if (!result) return null;
    return { ...result.detail, stale: result.stale };
  }

  const cacheKey = `item_detail:v5:${postalCode}:${itemId}`;
  const cached = getCached<EnrichedItemDetail | null>(cacheKey);
  if (cached !== null) return cached;

  const raw = await fetchJson<RawItemDetailWrapper>(
    `${FLIPP_BASE}/items/${itemId}?locale=fr-ca&postal_code=${encodeURIComponent(postalCode)}`,
    timeoutMs
  );
  const it = raw.item;
  if (!it || !it.name) return null;

  const name = fixRetailerTypos(it.name.trim());
  const postPriceText = it.post_price_text ?? it.price_text ?? null;
  const dollarsOff =
    typeof it.dollars_off === "number" && it.dollars_off > 0
      ? Math.round(it.dollars_off * 100) / 100
      : null;
  const percentOff =
    typeof it.percent_off === "number" && it.percent_off > 0 ? Math.round(it.percent_off) : null;

  const pricing = resolveItemPricing({
    name,
    merchant: it.merchant,
    rawPrice: it.current_price ?? it.price,
    prePriceText: it.pre_price_text,
    postPriceText,
    saleStory: it.sale_story,
    description: it.description,
    disclaimerText: it.disclaimer_text,
    rawOriginalPrice: it.original_price,
    dollarsOff,
    percentOff,
  });
  const price = pricing.price;

  const unitInfo =
    parseNormalizedUnit(
      price,
      it.name,
      it.description,
      postPriceText,
      it.sale_story,
      it.disclaimer_text
    ) ??
    inferStandardQuebecUnitInfo(price, it.name, it.description, postPriceText, it.sale_story);

  const merchantName = it.merchant ?? "";
  const { resolveStoreProductUrl } = await import("./search-taxonomy");
  const resolvedLink = resolveStoreProductUrl(merchantName, it.name, it.ttm_url);

  const enriched: EnrichedItemDetail = {
    id: it.id ?? itemId,
    name,
    brand: cleanFlyerBrand(it.brand),
    description: fixRetailerTypos(it.description ?? null),
    disclaimerText: it.disclaimer_text ?? null,
    saleStory: fixRetailerTypos(it.sale_story ?? null),
    prePriceText: it.pre_price_text ?? null,
    postPriceText,
    dollarsOff,
    percentOff,
    price,
    originalPrice: pricing.originalPrice,
    priceDisplay: pricing.priceDisplay,
    discountPercent: pricing.discountPercent,
    memberPricing: pricing.memberPricing,
    multiBuy: pricing.multiBuy,
    priceRejected: pricing.priceRejected,
    priceUnit: pricing.priceUnit,
    cutoutImageUrl: normalizeHttpsUrl(it.cutout_image_url),
    validFrom: it.valid_from ?? null,
    validTo: it.valid_to ?? null,
    unitInfo,
    dietaryTags: detectDietaryTags(it.name, merchantName, it.description, it.sale_story, cleanFlyerBrand(it.brand)),
    loyaltyInfo: detectLoyaltyReward(
      price,
      merchantName,
      it.name,
      it.description,
      it.sale_story,
      it.disclaimer_text,
      it.pre_price_text,
      postPriceText
    ),
    shrinkflation: detectShrinkflation(`${it.name} ${it.description ?? ""}`, unitInfo),
    trapWarnings: detectFlyerTraps({
      name,
      price,
      prePriceText: it.pre_price_text,
      postPriceText,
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
 * Fusionne une offre (circulaire ou recherche) avec son détail Flipp. Le détail contient les vraies
 * conditions du prix (membre, « 3 pour 5 $ », prix régulier au kilo vs à la livre) : quand il donne
 * un prix, c'est SON calcul qui fait foi, pour que la carte, le badge et la fiche disent la même chose.
 */
export function mergeItemWithDetail(it: FlyerItem, detail: EnrichedItemDetail): FlyerItem {
  // Un prix rejeté par le détail (« 2 pour 5088 $ » contre « 3,99/CH ») reste rejeté : jamais le
  // montant brut du circulaire à sa place.
  const useDetailPricing = detail.price !== null || detail.priceRejected === true;
  const price = useDetailPricing ? detail.price : it.price;
  const mergedDescription = detail.description ?? it.description;
  const mergedBrand = detail.brand ?? it.brand;
  const prePriceText = it.prePriceText ?? detail.prePriceText;
  const postPriceText = it.postPriceText ?? detail.postPriceText;
  const saleStory = it.saleStory ?? detail.saleStory;

  // L'endpoint détail met le « /lb » dans `price_text` : on recalcule l'unité avec TOUS les textes.
  const mergedUnit =
    parseNormalizedUnit(
      price,
      it.name,
      mergedDescription,
      postPriceText,
      saleStory,
      detail.disclaimerText
    ) ??
    detail.unitInfo ??
    it.unitInfo ??
    inferStandardQuebecUnitInfo(price, it.name, mergedDescription, postPriceText, saleStory);

  return {
    ...it,
    // Audit 11 déc. 2026 (M3) : titre sans nom de produit (marque + format seulement) signalé.
    name: labelNamelessFlyerItem(it.name, mergedBrand),
    brand: mergedBrand,
    description: mergedDescription,
    saleStory,
    prePriceText,
    postPriceText,
    disclaimerText: detail.disclaimerText ?? it.disclaimerText ?? null,
    price,
    originalPrice: useDetailPricing ? detail.originalPrice : it.originalPrice,
    discountPercent: useDetailPricing ? detail.discountPercent : it.discountPercent,
    priceDisplay: useDetailPricing ? detail.priceDisplay : it.priceDisplay,
    memberPricing: useDetailPricing ? detail.memberPricing : (it.memberPricing ?? null),
    multiBuy: useDetailPricing ? detail.multiBuy : (it.multiBuy ?? null),
    priceUnit: useDetailPricing ? detail.priceUnit : (it.priceUnit ?? null),
    unitInfo: mergedUnit,
    unitPriceCheck: unitPriceCheckOf(mergedUnit),
    dietaryTags: Array.from(new Set([...(it.dietaryTags ?? []), ...(detail.dietaryTags ?? [])])),
    loyaltyInfo: it.loyaltyInfo ?? detail.loyaltyInfo,
    shrinkflation:
      detail.shrinkflation ??
      it.shrinkflation ??
      detectShrinkflation(`${it.name} ${mergedDescription ?? ""}`, mergedUnit),
    trapWarnings: detail.trapWarnings?.length ? detail.trapWarnings : it.trapWarnings,
    detailChecked: true,
  };
}

export interface EnrichmentResult {
  items: FlyerItem[];
  /** Offres dont le détail Flipp n'a pas pu être lu (même après une 2e tentative). */
  failedCount: number;
  /** Offres qui auraient dû être enrichies mais dépassent `maxItems`. */
  skippedCount: number;
}

function isEnrichableItem(it: FlyerItem): boolean {
  return Boolean(it.id && it.id > 0 && !isCostcoItemId(it.id) && !it.isRebateOnly && !it.detailChecked);
}

/**
 * Audit déc. 2026 (§3.1, §4) : lit le détail Flipp de CHAQUE offre (au plus `maxItems`), 24 appels à
 * la fois, avec une 2e tentative pour les échecs. Le nombre d'échecs est retourné pour que l'appelant
 * dise honnêtement « résultats incomplets » au lieu de présenter un résultat partiel comme final.
 */
export async function enrichItemsWithDetails(
  items: FlyerItem[],
  postalCodeRaw?: string | null,
  options: { maxItems?: number; concurrency?: number; timeoutMs?: number } = {}
): Promise<EnrichmentResult> {
  if (!items.length) return { items, failedCount: 0, skippedCount: 0 };
  const postalCode = sanitizePostalCode(postalCodeRaw);
  const maxItems = options.maxItems ?? Number.POSITIVE_INFINITY;
  const concurrency = options.concurrency ?? 24;
  const timeoutMs = options.timeoutMs ?? 4000;

  const candidateIds: number[] = [];
  const seen = new Set<number>();
  let skippedCount = 0;
  for (const it of items) {
    if (!isEnrichableItem(it) || seen.has(it.id)) continue;
    seen.add(it.id);
    if (candidateIds.length >= maxItems) {
      skippedCount += 1;
      continue;
    }
    candidateIds.push(it.id);
  }

  const detailById = new Map<number, EnrichedItemDetail>();
  const failedIds: number[] = [];
  const loadDetail = async (id: number, timeout: number) => {
    try {
      const detail = await fetchItemDetail(id, postalCode, timeout);
      // Audit 16 déc. 2026 (4.B3) : « pas d'exception » n'est pas « détail obtenu » — quand Flipp
      // répond « rien » (article introuvable / sans nom), fetchItemDetail renvoie null et l'offre
      // n'est PAS enrichie : c'est un échec, compté comme tel (2e tentative incluse).
      if (!detail) return false;
      detailById.set(id, detail);
      return true;
    } catch {
      return false;
    }
  };

  const firstPass = await mapWithConcurrency(candidateIds, concurrency, (id) => loadDetail(id, timeoutMs));
  firstPass.forEach((ok, i) => {
    if (!ok) failedIds.push(candidateIds[i]);
  });
  let failedCount = 0;
  if (failedIds.length > 0) {
    const secondPass = await mapWithConcurrency(failedIds, Math.min(8, concurrency), (id) =>
      loadDetail(id, timeoutMs * 2)
    );
    failedCount = secondPass.filter((ok) => !ok).length;
  }

  const enriched = items.map((it) => {
    const detail = detailById.get(it.id);
    if (detail) return mergeItemWithDetail(it, detail);
    if (!it.unitInfo && !it.isRebateOnly && it.price !== null) {
      const inferred = inferStandardQuebecUnitInfo(
        it.price,
        it.name,
        it.description,
        it.postPriceText,
        it.saleStory
      );
      if (inferred) return { ...it, unitInfo: inferred, unitPriceCheck: unitPriceCheckOf(inferred) };
    }
    return it;
  });

  return { items: enriched, failedCount, skippedCount };
}

/**
 * Compatibilité : enrichit au plus `maxItems` offres et retourne la liste (sans le bilan d'échecs).
 */
export async function enrichFlyerItemsWithDetails(
  items: FlyerItem[],
  postalCodeRaw?: string | null,
  maxItems = 14
): Promise<FlyerItem[]> {
  const result = await enrichItemsWithDetails(items, postalCodeRaw, { maxItems, timeoutMs: 3000 });
  return result.items;
}
