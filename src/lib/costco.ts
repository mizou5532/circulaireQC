import {
  classifyAisle,
  detectDietaryTags,
  detectShrinkflation,
  formatPriceDisplay,
  normalizeProductKey,
  parseNormalizedUnit,
} from "./pricing";
import { resolveStoreProductUrl } from "./search-taxonomy";
import type { FlyerItem, FlyerPage, FlyerSummary } from "./types";

export const COSTCO_MERCHANT_ID = 99002596;
export const COSTCO_FLYER_ID_BASE = 990000000;
export const COSTCO_ITEM_ID_BASE = 880000000;
export const COSTCO_LOGO_URL = "/icons/costco-logo.svg";

interface CocoPost {
  id: number;
  date: string;
  link: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
}

interface CostcoBundle {
  expiresAt: number;
  flyers: FlyerSummary[];
  itemsByFlyerId: Map<number, FlyerItem[]>;
  itemById: Map<number, FlyerItem>;
  allItems: FlyerItem[];
}

let costcoCache: CostcoBundle | null = null;
const COSTCO_TTL_MS = 30 * 60 * 1000;

export function isCostcoFlyerId(flyerId: number): boolean {
  return flyerId >= COSTCO_FLYER_ID_BASE;
}

export function isCostcoItemId(itemId: number): boolean {
  return itemId >= COSTCO_ITEM_ID_BASE && itemId < COSTCO_FLYER_ID_BASE;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2013|\u2014/g, "–")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanPostTitle(rawTitle: string): string {
  return decodeHtmlEntities(rawTitle)
    .replace(/^\*+[^*]+\*+\s*/i, "")
    .replace(/^SUPERPOST\s*:\s*/i, "")
    .replace(/\s*–\s*Quebec,\s*Canada$/i, " (Québec)")
    .trim();
}

function hashStringToPositiveInt(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 90000000;
}

function parseCostcoFigures(
  post: CocoPost,
  flyerId: number,
  validFrom: string,
  validTo: string
): FlyerItem[] {
  const html = post.content?.rendered ?? "";
  if (!html) return [];

  const figRegex = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  const items: FlyerItem[] = [];
  const seenIds = new Set<number>();

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = figRegex.exec(html)) !== null) {
    idx += 1;
    const block = match[1];
    const capMatch = block.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
    if (!capMatch) continue;

    const rawCaption = decodeHtmlEntities(capMatch[1].replace(/<[^>]+>/g, " "));
    if (!rawCaption) continue;

    // Extract main price (usually at the end like "$23.99" or "$5.99")
    const priceMatches = Array.from(rawCaption.matchAll(/\$(\d+(?:\.\d{2})?)/g));
    if (priceMatches.length === 0) continue;

    // Extract instant savings if mentioned: "($6.00 INSTANT SAVINGS EXPIRES ON 2026-12-20)"
    let savingsAmount: number | null = null;
    let itemValidTo = validTo;
    const savingsMatch = rawCaption.match(
      /\((?:\$(\d+(?:\.\d{2})?)\s*INSTANT SAVINGS)?[^)]*(?:EXPIRES ON\s*(\d{4}-\d{2}-\d{2}))?[^)]*\)/i
    );
    if (savingsMatch) {
      if (savingsMatch[1]) {
        const s = Number.parseFloat(savingsMatch[1]);
        if (Number.isFinite(s) && s > 0) savingsAmount = Math.round(s * 100) / 100;
      }
      if (savingsMatch[2]) {
        itemValidTo = `${savingsMatch[2]}T23:59:59-05:00`;
      }
    }

    // Final price is the last dollar amount (the one outside parentheses)
    const captionWithoutParens = rawCaption.replace(/\([^)]*\)/g, " ");
    const outsidePriceMatch = captionWithoutParens.match(/\$(\d+(?:\.\d{2})?)/);
    const priceVal = outsidePriceMatch
      ? Number.parseFloat(outsidePriceMatch[1])
      : Number.parseFloat(priceMatches[priceMatches.length - 1][1]);

    if (!Number.isFinite(priceVal) || priceVal <= 0) continue;
    const price = Math.round(priceVal * 100) / 100;

    // Extract SKU / item code at the beginning (e.g. "1753463 CETAPHIL ...")
    const skuMatch = captionWithoutParens.match(/^\s*(\d{4,8})\s+(.*)$/);
    const sku = skuMatch ? skuMatch[1] : null;
    const nameRaw = (skuMatch ? skuMatch[2] : captionWithoutParens)
      .replace(/\$\d+(?:\.\d{2})?/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (nameRaw.length < 3) continue;

    // Title-case ALL CAPS Quebec warehouse captions gently for readability
    const name =
      nameRaw === nameRaw.toUpperCase()
        ? nameRaw.charAt(0).toUpperCase() + nameRaw.slice(1).toLowerCase()
        : nameRaw;

    // Extract image URL (prefer largest src in figure)
    const imgMatches = Array.from(block.matchAll(/<img[^>]+src="([^"]+)"/gi));
    const imageUrl = imgMatches.length > 0 ? imgMatches[imgMatches.length - 1][1] : null;

    const originalPrice =
      savingsAmount !== null ? Math.round((price + savingsAmount) * 100) / 100 : null;
    const discountPercent =
      originalPrice && originalPrice > price
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : null;
    const saleStory =
      savingsAmount !== null
        ? `Rabais instantané Costco de ${savingsAmount.toFixed(2).replace(".", ",")} $ en entrepôt`
        : "Prix relevé en entrepôt Costco Québec";

    const idSeed = sku ? `${post.id}-${sku}` : `${post.id}-${idx}-${nameRaw.slice(0, 24)}`;
    const itemId = COSTCO_ITEM_ID_BASE + hashStringToPositiveInt(idSeed);
    if (seenIds.has(itemId)) continue;
    seenIds.add(itemId);

    const unitInfo = parseNormalizedUnit(price, name, null, null, saleStory);
    const aisle = classifyAisle(name, saleStory);
    const dietaryTags = detectDietaryTags(name, "Costco", null, saleStory);
    const shrinkflation = detectShrinkflation(name, unitInfo);

    items.push({
      id: itemId,
      flyerId,
      merchant: "Costco",
      merchantId: COSTCO_MERCHANT_ID,
      merchantLogo: COSTCO_LOGO_URL,
      name,
      brand: name.toLowerCase().includes("kirkland") ? "Kirkland Signature" : null,
      description: sku ? `Article Costco #${sku} · En entrepôt Québec` : "En entrepôt Costco Québec",
      saleStory,
      price,
      originalPrice,
      priceDisplay: formatPriceDisplay(price, null, null, saleStory),
      prePriceText: null,
      postPriceText: null,
      cutoutImageUrl: imageUrl,
      validFrom,
      validTo: itemValidTo,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      pageNumber: Math.floor(items.length / 20) + 1,
      aisle,
      normalizedKey: normalizeProductKey(name),
      unitInfo,
      discountPercent,
      dietaryTags,
      loyaltyInfo: null,
      shrinkflation,
    });
  }

  return items;
}

async function loadCostcoBundle(postalCode: string): Promise<CostcoBundle> {
  if (costcoCache && Date.now() < costcoCache.expiresAt) {
    return costcoCache;
  }

  try {
    const res = await fetch(
      "https://cocoquebec.ca/wp-json/wp/v2/posts?per_page=8&_fields=id,date,title,link,content",
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) CirculaireQC/1.0",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(6500),
        next: { revalidate: 1800 },
      }
    );

    if (!res.ok) {
      throw new Error(`CocoQuebec HTTP ${res.status}`);
    }

    const posts = (await res.json()) as CocoPost[];
    const flyers: FlyerSummary[] = [];
    const itemsByFlyerId = new Map<number, FlyerItem[]>();
    const itemById = new Map<number, FlyerItem>();
    const allItems: FlyerItem[] = [];

    for (const post of posts) {
      if (flyers.length >= 3) break;
      const flyerId = COSTCO_FLYER_ID_BASE + post.id;
      const postDate = new Date(post.date);
      const validFrom = Number.isNaN(postDate.getTime())
        ? new Date().toISOString()
        : postDate.toISOString();
      const validToDate = new Date(
        (Number.isNaN(postDate.getTime()) ? Date.now() : postDate.getTime()) + 7 * 86400 * 1000
      );
      const validTo = validToDate.toISOString();

      const items = parseCostcoFigures(post, flyerId, validFrom, validTo);
      if (items.length < 15) continue;

      const title = cleanPostTitle(post.title?.rendered ?? "Circulaire Costco Québec");
      const ageHours = (Date.now() - Date.parse(validFrom)) / 3600000;

      flyers.push({
        id: flyerId,
        merchant: "Costco",
        merchantId: COSTCO_MERCHANT_ID,
        merchantLogo: COSTCO_LOGO_URL,
        name: title,
        validFrom,
        validTo,
        availableFrom: validFrom,
        categories: ["Groceries", "Wholesale"],
        thumbnailUrl: items[0]?.cutoutImageUrl ?? null,
        path: null,
        width: 0,
        height: 0,
        resolutions: [],
        postalCode,
        status: ageHours <= 48 ? "new" : "active",
        isMajorQuebecGrocery: true,
      });

      itemsByFlyerId.set(flyerId, items);
      for (const it of items) {
        itemById.set(it.id, it);
        allItems.push(it);
      }
    }

    const bundle: CostcoBundle = {
      expiresAt: Date.now() + COSTCO_TTL_MS,
      flyers,
      itemsByFlyerId,
      itemById,
      allItems,
    };
    costcoCache = bundle;
    return bundle;
  } catch (err) {
    console.warn("[Costco QC feed]", err instanceof Error ? err.message : err);
    return (
      costcoCache ?? {
        expiresAt: Date.now() + 2 * 60 * 1000,
        flyers: [],
        itemsByFlyerId: new Map(),
        itemById: new Map(),
        allItems: [],
      }
    );
  }
}

export async function fetchCostcoQuebecFlyers(postalCode: string): Promise<FlyerSummary[]> {
  const bundle = await loadCostcoBundle(postalCode);
  return bundle.flyers;
}

export async function fetchCostcoFlyerDetail(
  flyerId: number,
  postalCode: string
): Promise<{ flyer: FlyerSummary; pages: FlyerPage[]; items: FlyerItem[] } | null> {
  const bundle = await loadCostcoBundle(postalCode);
  const flyer = bundle.flyers.find((f) => f.id === flyerId);
  const items = bundle.itemsByFlyerId.get(flyerId);
  if (!flyer || !items) return null;
  return { flyer, pages: [], items };
}

export async function searchCostcoQuebecItems(
  query: string,
  postalCode: string
): Promise<FlyerItem[]> {
  const clean = query
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!clean) return [];

  const tokens = clean
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !["de", "du", "des", "la", "le", "les", "en", "au"].includes(w));
  if (tokens.length === 0) return [];

  const bundle = await loadCostcoBundle(postalCode);
  const seen = new Set<string>();
  const matches: FlyerItem[] = [];

  for (const item of bundle.allItems) {
    const hay = `${item.name} ${item.brand ?? ""} ${item.aisle} ${item.description ?? ""}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    const matchedCount = tokens.filter(
      (t) => hay.includes(t) || hay.includes(t.replace(/s$/, ""))
    ).length;
    if (matchedCount < Math.ceil(tokens.length * 0.7)) continue;

    const dedupKey = `${item.normalizedKey}:${item.price}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    matches.push(item);
    if (matches.length >= 24) break;
  }

  return matches;
}

export async function fetchCostcoItemDetail(itemId: number, postalCode: string) {
  const bundle = await loadCostcoBundle(postalCode);
  const it = bundle.itemById.get(itemId);
  if (!it) return null;

  const resolvedLink = resolveStoreProductUrl("Costco", it.name);
  const dollarsOff =
    it.originalPrice && it.price && it.originalPrice > it.price
      ? Math.round((it.originalPrice - it.price) * 100) / 100
      : null;

  return {
    id: it.id,
    name: it.name,
    brand: it.brand,
    description: it.description,
    disclaimerText: "Prix relevé dans un entrepôt Costco du Québec — peut varier selon la succursale.",
    saleStory: it.saleStory,
    dollarsOff,
    percentOff: it.discountPercent,
    price: it.price,
    originalPrice: it.originalPrice,
    cutoutImageUrl: it.cutoutImageUrl,
    validFrom: it.validFrom,
    validTo: it.validTo,
    unitInfo: it.unitInfo,
    dietaryTags: it.dietaryTags ?? [],
    loyaltyInfo: null,
    shrinkflation: it.shrinkflation ?? null,
    storeUrl: resolvedLink?.url ?? "https://www.costco.ca/",
    storeUrlLabel: resolvedLink?.label ?? "Chercher sur Costco.ca",
    isDirectStoreLink: false,
    inStoreOnly: true,
  };
}
