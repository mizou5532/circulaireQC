import {
  classifyAisle,
  detectDietaryTags,
  detectShrinkflation,
  formatPriceDisplay,
  normalizeProductKey,
  parseNormalizedUnit,
  unitPriceCheckOf,
} from "./pricing";
import { singleFlight } from "./async-tools";
import { formatInstantRebateLabel } from "./offer-pricing";
import { resolveStoreProductUrl } from "./search-taxonomy";
import type { FlyerItem, FlyerPage, FlyerSummary } from "./types";

export const COSTCO_MERCHANT_ID = 99002596;
export const COSTCO_FLYER_ID_BASE = 990000000;
export const COSTCO_ITEM_ID_BASE = 880000000;
export const COSTCO_LOGO_URL = "/icons/logos/costco.svg";

export interface ParsedCostcoCaption {
  sku: string | null;
  name: string;
  price: number | null;
  originalPrice: number | null;
  discountPercent: number | null;
  priceDisplay: string;
  saleStory: string;
  validTo: string;
  isRebateOnly: boolean;
  instantRebateAmount: number | null;
}

interface CocoPost {
  id: number;
  date: string;
  link: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
}

interface CostcoBundle {
  expiresAt: number;
  /** Audit 16 déc. 2026 (4.B4) : instant du chargement — l'âge réel du paquet, pas son expiration. */
  loadedAt: number;
  flyers: FlyerSummary[];
  itemsByFlyerId: Map<number, FlyerItem[]>;
  itemById: Map<number, FlyerItem>;
  allItems: FlyerItem[];
}

/**
 * Audit 16 déc. 2026 (5.B5) : un paquet PAR CODE POSTAL — avant, un seul paquet global faisait
 * porter aux circulaires Costco le code postal du premier appelant pendant 30 minutes.
 */
const costcoBundles = new Map<string, CostcoBundle>();
const COSTCO_TTL_MS = 30 * 60 * 1000;
/**
 * Audit 16 déc. 2026 (4.B4) : en cas de panne du flux, une copie peut être resservie au plus
 * jusqu'à cet âge (2× la durée de vie normale du cache) — et seulement en étant signalée périmée.
 */
export const COSTCO_MAX_STALE_MS = 2 * COSTCO_TTL_MS;

interface CostcoLoadResult {
  bundle: CostcoBundle;
  /** Vrai quand le paquet servi est une copie périmée (panne du flux) : résultat à déclarer incomplet. */
  stale: boolean;
}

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

/** « Rabais de 4,00 $ à la caisse » — mention du rabais Costco, séparée de la case du prix. */
export const formatCostcoRebateLabel = formatInstantRebateLabel;

function parseDollarValue(raw: string | undefined): number | null {
  if (!raw) return null;
  const val = Number.parseFloat(raw.replace(",", "."));
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val * 100) / 100;
}

/**
 * Pure parser for CocoQuebec / Costco warehouse captions.
 * Carefully distinguishes:
 *  - Fixed price + instant savings: "1753463 CETAPHIL ($6.00 INSTANT SAVINGS ...) $23.99" -> price=23.99, orig=29.99
 *  - Rebate-only variable-weight packages: "55503 POITRINE DE POULET ($5.00 INSTANT SAVINGS ...)"
 *    -> price=null, isRebateOnly=true, priceDisplay="Voir circulaire" (NEVER falsely sets price=5.00!)
 *
 * Audit déc. 2026 (§4.1) : le montant d'un rabais n'est JAMAIS affiché dans la case du prix
 * (« -4,00 $ » était lu comme un prix négatif). Le prix de vente n'étant pas publié dans la
 * légende, on affiche « Voir circulaire » et le rabais reste dit en toutes lettres à côté
 * (`saleStory`, `formatCostcoRebateLabel`).
 */
export function parseCostcoCaption(
  rawCaption: string,
  defaultValidTo: string
): ParsedCostcoCaption | null {
  const caption = rawCaption.replace(/\s+/g, " ").trim();
  if (!caption) return null;

  let savingsAmount: number | null = null;
  let itemValidTo = defaultValidTo;

  // 1. Inspect parenthesized blocks for instant savings and expiry dates
  const parenBlocks = Array.from(caption.matchAll(/\(([^)]*)\)/g));
  for (const pm of parenBlocks) {
    const inner = pm[1];
    const expMatch = inner.match(/EXPIRES?\s+ON\s+(\d{4}-\d{2}-\d{2})/i);
    if (expMatch?.[1]) {
      // Audit 16 déc. 2026 (5.B7) : fin de journée à Montréal, avec LE décalage de ce jour-là
      // (-04:00 en heure d'été) — avant, « -05:00 » était codé en dur.
      const [ey, em, ed] = expMatch[1].split("-").map(Number);
      if (ey && em && ed) itemValidTo = localIso(ey, em, ed, "23:59:59");
    }

    const savMatch =
      inner.match(
        /(?:-?\s*\$(\d+(?:[.,]\d{1,2})?)|-?\s*(\d+(?:[.,]\d{1,2})?)\s*\$)\s*(?:INSTANT\s+SAVINGS|SAVINGS|OFF|RABAIS|DE\s+RABAIS|ESCOMPTE)/i
      ) ??
      inner.match(
        /(?:INSTANT\s+SAVINGS|SAVINGS|RABAIS\s+INSTANTAN[EÉ]|RABAIS|OFF)\s*(?:DE\s*)?\$?(\d+(?:[.,]\d{1,2})?)/i
      );
    if (savMatch) {
      const parsed = parseDollarValue(savMatch[1] ?? savMatch[2]);
      if (parsed !== null) savingsAmount = parsed;
    }
  }

  // 2. Remove parenthesized notes before searching for the actual selling price
  const captionWithoutParens = caption.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();

  // 3. Also detect and strip any outside-parentheses rebate expressions (e.g. "-$5.00", "$5.00 OFF", "$5.00 INSTANT SAVINGS")
  let captionWithoutRebateTokens = captionWithoutParens;
  const outsideRebatePatterns: RegExp[] = [
    /(?:-?\s*\$(\d+(?:[.,]\d{1,2})?)|-?\s*(\d+(?:[.,]\d{1,2})?)\s*\$)\s*(?:INSTANT\s+SAVINGS|SAVINGS|OFF(?:\s+AT\s+REGISTER)?|RABAIS(?:\s+INSTANTAN[EÉ])?|DE\s+RABAIS)/gi,
    /(?:INSTANT\s+SAVINGS|RABAIS\s+INSTANTAN[EÉ]|RABAIS\s+DE)\s*\$?(\d+(?:[.,]\d{1,2})?)\s*\$?/gi,
    /(?:^|\s)-\s*\$(\d+(?:[.,]\d{1,2})?)\b/gi,
    /(?:^|\s)-\s*(\d+(?:[.,]\d{1,2})?)\s*\$/gi,
  ];
  for (const pat of outsideRebatePatterns) {
    captionWithoutRebateTokens = captionWithoutRebateTokens.replace(pat, (_, g1, g2) => {
      const parsed = parseDollarValue(g1 ?? g2);
      if (parsed !== null && savingsAmount === null) {
        savingsAmount = parsed;
      }
      return " ";
    });
  }

  // 4. Find real selling price outside parentheses & outside rebate phrases
  const sellingMatches = Array.from(
    captionWithoutRebateTokens.matchAll(/\$(\d+(?:[.,]\d{2})?)|(\d+[.,]\d{2})\s*\$/g)
  );
  const lastSelling = sellingMatches.length > 0 ? sellingMatches[sellingMatches.length - 1] : null;
  const sellingPrice = lastSelling ? parseDollarValue(lastSelling[1] ?? lastSelling[2]) : null;

  // Must have either a real selling price or a real instant rebate amount
  if (sellingPrice === null && savingsAmount === null) return null;

  // Extract SKU / item code at the beginning (e.g. "1753463 CETAPHIL ...")
  const skuMatch = captionWithoutRebateTokens.match(/^\s*(\d{4,8})\s+(.*)$/);
  const sku = skuMatch ? skuMatch[1] : null;
  const nameRaw = (skuMatch ? skuMatch[2] : captionWithoutRebateTokens)
    .replace(/\$\d+(?:[.,]\d{2})?/g, " ")
    .replace(/\d+[.,]\d{2}\s*\$/g, " ")
    .replace(/\b(?:INSTANT\s+SAVINGS|EXPIRES?\s+ON\s+\d{4}-\d{2}-\d{2}|AT\s+REGISTER)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (nameRaw.length < 3) return null;

  // Gently title-case ALL CAPS warehouse captions for readability
  const name =
    nameRaw === nameRaw.toUpperCase()
      ? nameRaw.charAt(0).toUpperCase() + nameRaw.slice(1).toLowerCase()
      : nameRaw;

  // Case A: Variable-weight / rebate-only Costco warehouse offer (NO fixed total price!)
  if (sellingPrice === null && savingsAmount !== null) {
    const formattedRebate = savingsAmount.toFixed(2).replace(".", ",");
    return {
      sku,
      name,
      price: null,
      originalPrice: null,
      discountPercent: null,
      priceDisplay: "Voir circulaire",
      saleStory: `Rabais instantané de ${formattedRebate}\u00A0$ par paquet à la caisse (prix au poids en entrepôt)`,
      validTo: itemValidTo,
      isRebateOnly: true,
      instantRebateAmount: savingsAmount,
    };
  }

  // Case B: Regular fixed-price Costco item (with optional instant savings)
  const price = sellingPrice!;
  const originalPrice =
    savingsAmount !== null ? Math.round((price + savingsAmount) * 100) / 100 : null;
  const discountPercent =
    originalPrice && originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : null;
  const saleStory =
    savingsAmount !== null
      ? `Rabais instantané Costco de ${savingsAmount.toFixed(2).replace(".", ",")}\u00A0$ en entrepôt`
      : "Prix relevé en entrepôt Costco Québec";

  return {
    sku,
    name,
    price,
    originalPrice,
    discountPercent,
    priceDisplay: formatPriceDisplay(price, null, null, saleStory),
    saleStory,
    validTo: itemValidTo,
    isRebateOnly: false,
    instantRebateAmount: savingsAmount,
  };
}

/* ---------------------- Audit déc. 2026 (§8.3) : dates ---------------------- */

const FR_MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8,
  septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};
const MONTH_RE = "(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)";

function monthNumber(word: string): number {
  return FR_MONTHS[word.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")] ?? 0;
}

/** Décalage horaire de Montréal (« -05:00 » ou « -04:00 ») pour ce jour-là. */
function montrealOffset(y: number, m: number, d: number): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/Toronto", timeZoneName: "shortOffset" })
      .formatToParts(new Date(Date.UTC(y, m - 1, d, 12)))
      .find((p) => p.type === "timeZoneName")?.value;
    const h = Number(part?.match(/GMT([+-]\d+)/)?.[1] ?? -5);
    return `${h < 0 ? "-" : "+"}${String(Math.abs(h)).padStart(2, "0")}:00`;
  } catch {
    return "-05:00";
  }
}

function localIso(y: number, m: number, d: number, time: string): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T${time}${montrealOffset(y, m, d)}`;
}

/**
 * Période annoncée dans le titre d'un article du blogue (« 30 novembre – 6 décembre 2026 »,
 * « 04-06 décembre 2026 », « du 26 novembre au 2 décembre »). `null` si le titre n'en donne pas,
 * ou si elle ne colle pas à la date de publication (autre année, plus de 45 jours, déjà finie).
 */
export function parseCostcoTitlePeriod(
  title: string,
  postDateIso: string
): { validFrom: string; validTo: string } | null {
  const t = title.replace(/\s+/g, " ");
  const post = new Date(postDateIso);
  if (Number.isNaN(post.getTime())) return null;
  const SEP = "\\s*(?:–|—|-|au|à)\\s*";
  const two = new RegExp(`(\\d{1,2})(?:er)?\\s+${MONTH_RE}${SEP}(\\d{1,2})(?:er)?\\s+${MONTH_RE}(?:\\s+(\\d{4}))?`, "i").exec(t);
  const one = two ? null : new RegExp(`(\\d{1,2})(?:er)?${SEP}(\\d{1,2})(?:er)?\\s+${MONTH_RE}(?:\\s+(\\d{4}))?`, "i").exec(t);
  let d1: number, m1: number, d2: number, m2: number, yEnd: number;
  if (two) {
    [d1, m1, d2, m2] = [Number(two[1]), monthNumber(two[2]), Number(two[3]), monthNumber(two[4])];
    yEnd = two[5] ? Number(two[5]) : post.getUTCFullYear() + (m2 < post.getUTCMonth() + 1 - 6 ? 1 : 0);
  } else if (one) {
    [d1, d2, m2] = [Number(one[1]), Number(one[2]), monthNumber(one[3])];
    m1 = m2;
    yEnd = one[4] ? Number(one[4]) : post.getUTCFullYear();
  } else {
    return null;
  }
  if (!m1 || !m2 || d1 < 1 || d1 > 31 || d2 < 1 || d2 > 31) return null;
  const yStart = m1 > m2 ? yEnd - 1 : yEnd;
  const validFrom = localIso(yStart, m1, d1, "00:00:00");
  const validTo = localIso(yEnd, m2, d2, "23:59:59");
  const from = Date.parse(validFrom);
  const to = Date.parse(validTo);
  const span = to - from;
  if (!(span > 0) || span > 45 * 86_400_000) return null;
  // La période doit entourer la publication (à quelques jours près) : sinon c'est un autre sujet.
  if (to < post.getTime() - 86_400_000 || from > post.getTime() + 7 * 86_400_000) return null;
  return { validFrom, validTo };
}

/**
 * Une seule source de vérité : chaque article reste dans la période de son circulaire.
 * - fin propre plus tôt → gardée ; plus tard (ou inconnue) → fin du circulaire ;
 * - déjà expiré avant le début du circulaire (vieille offre republiée) → retiré.
 */
export function reconcileCostcoItemDates<T extends { validFrom: string | null; validTo: string | null }>(
  items: T[],
  flyerValidFrom: string,
  flyerValidTo: string
): T[] {
  const from = Date.parse(flyerValidFrom);
  const to = Date.parse(flyerValidTo);
  const out: T[] = [];
  for (const it of items) {
    const own = it.validTo ? Date.parse(it.validTo) : NaN;
    if (Number.isFinite(own) && own < from) continue;
    const validTo = Number.isFinite(own) && own < to ? (it.validTo as string) : flyerValidTo;
    out.push({ ...it, validFrom: flyerValidFrom, validTo });
  }
  return out;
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

    const parsed = parseCostcoCaption(rawCaption, validTo);
    if (!parsed) continue;

    // Extract image URL (prefer largest src in figure)
    const imgMatches = Array.from(block.matchAll(/<img[^>]+src="([^"]+)"/gi));
    const imageUrl = imgMatches.length > 0 ? imgMatches[imgMatches.length - 1][1] : null;

    const idSeed = parsed.sku
      ? `${post.id}-${parsed.sku}`
      : `${post.id}-${idx}-${parsed.name.slice(0, 24)}`;
    const itemId = COSTCO_ITEM_ID_BASE + hashStringToPositiveInt(idSeed);
    if (seenIds.has(itemId)) continue;
    seenIds.add(itemId);

    const unitInfo =
      parsed.price !== null
        ? parseNormalizedUnit(parsed.price, parsed.name, null, null, parsed.saleStory)
        : null;
    const aisle = classifyAisle(parsed.name, parsed.saleStory);
    const dietaryTags = detectDietaryTags(parsed.name, "Costco", null, parsed.saleStory);
    const shrinkflation = detectShrinkflation(parsed.name, unitInfo);

    items.push({
      id: itemId,
      flyerId,
      merchant: "Costco",
      merchantId: COSTCO_MERCHANT_ID,
      merchantLogo: COSTCO_LOGO_URL,
      name: parsed.name,
      brand: parsed.name.toLowerCase().includes("kirkland") ? "Kirkland Signature" : null,
      description: parsed.sku
        ? `Article Costco #${parsed.sku} · En entrepôt Québec`
        : "En entrepôt Costco Québec",
      saleStory: parsed.saleStory,
      price: parsed.price,
      originalPrice: parsed.originalPrice,
      priceDisplay: parsed.priceDisplay,
      prePriceText: null,
      postPriceText: null,
      cutoutImageUrl: imageUrl,
      validFrom,
      validTo: parsed.validTo,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      pageNumber: Math.floor(items.length / 20) + 1,
      aisle,
      normalizedKey: normalizeProductKey(parsed.name),
      unitInfo,
      unitPriceCheck: unitPriceCheckOf(unitInfo),
      discountPercent: parsed.discountPercent,
      isRebateOnly: parsed.isRebateOnly,
      instantRebateAmount: parsed.instantRebateAmount,
      dietaryTags,
      loyaltyInfo: null,
      shrinkflation,
    });
  }

  return items;
}

function loadCostcoBundle(postalCode: string): Promise<CostcoLoadResult> {
  const cached = costcoBundles.get(postalCode);
  if (cached && Date.now() < cached.expiresAt) {
    return Promise.resolve({ bundle: cached, stale: false });
  }
  // Une seule lecture du flux CocoQuebec à la fois PAR CODE POSTAL (plusieurs routes le
  // demandent en même temps).
  return singleFlight(`costco:bundle:${postalCode}`, () => loadCostcoBundleOnce(postalCode));
}

async function loadCostcoBundleOnce(postalCode: string): Promise<CostcoLoadResult> {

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
      const title = cleanPostTitle(post.title?.rendered ?? "Circulaire Costco Québec");
      // Audit déc. 2026 (§8.3) : la période du titre (« 30 novembre – 6 décembre 2026 ») est la
      // seule source de vérité.
      // Audit 16 déc. 2026 (5.B3), corrigé en ronde 2 (N1) : à défaut de période, la fin ESTIMÉE
      // est publication + 7 jours (durée typique d'un circulaire hebdomadaire) et le circulaire
      // est marqué `datesEstimated` — l'estimation est explicite, jamais présentée comme une
      // vraie date. (Le premier correctif posait fin = publication : le circulaire était classé
      // expiré dès le lendemain par offer-timing et exclu des Aubaines.)
      const titled = Number.isNaN(postDate.getTime())
        ? null
        : parseCostcoTitlePeriod(title, postDate.toISOString());
      const knownInstant = Number.isNaN(postDate.getTime())
        ? new Date().toISOString()
        : postDate.toISOString();
      const validFrom = titled?.validFrom ?? knownInstant;
      const validTo =
        titled?.validTo ??
        new Date(Date.parse(knownInstant) + 7 * 86_400_000).toISOString();
      const datesEstimated = !titled;

      const items = reconcileCostcoItemDates(
        parseCostcoFigures(post, flyerId, validFrom, validTo),
        validFrom,
        validTo
      );
      if (items.length < 15) continue;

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
        datesEstimated,
      });

      itemsByFlyerId.set(flyerId, items);
      for (const it of items) {
        itemById.set(it.id, it);
        allItems.push(it);
      }
    }

    const bundle: CostcoBundle = {
      expiresAt: Date.now() + COSTCO_TTL_MS,
      loadedAt: Date.now(),
      flyers,
      itemsByFlyerId,
      itemById,
      allItems,
    };
    costcoBundles.set(postalCode, bundle);
    return { bundle, stale: false };
  } catch (err) {
    console.warn("[Costco QC feed]", err instanceof Error ? err.message : err);
    // Audit 16 déc. 2026 (4.B4) : le repli « mieux que rien » est BORNÉ et SIGNALÉ — une copie de
    // moins de COSTCO_MAX_STALE_MS est resservie avec `stale: true` (les appelants déclarent le
    // résultat incomplet) ; au-delà, ou sans copie, l'échec REMONTE à l'appelant au lieu de se
    // faire passer pour « aucun article Costco » ou pour un résultat complet.
    const cached = costcoBundles.get(postalCode);
    if (cached && Date.now() - cached.loadedAt <= COSTCO_MAX_STALE_MS) {
      return { bundle: cached, stale: true };
    }
    throw err instanceof Error ? err : new Error("CocoQuebec indisponible");
  }
}

export interface CostcoFlyersResult {
  flyers: FlyerSummary[];
  /** Audit 16 déc. 2026 (4.B4) : vrai quand les circulaires viennent d'une copie périmée (panne). */
  stale: boolean;
}

export async function fetchCostcoQuebecFlyersWithStatus(postalCode: string): Promise<CostcoFlyersResult> {
  const { bundle, stale } = await loadCostcoBundle(postalCode);
  return { flyers: bundle.flyers, stale };
}

export async function fetchCostcoQuebecFlyers(postalCode: string): Promise<FlyerSummary[]> {
  return (await fetchCostcoQuebecFlyersWithStatus(postalCode)).flyers;
}

export interface CostcoFlyerDetail {
  flyer: FlyerSummary;
  pages: FlyerPage[];
  items: FlyerItem[];
}

export interface CostcoFlyerDetailResult extends CostcoFlyerDetail {
  /** Ronde 2 (4.B4, reste) : vrai quand le détail vient d'une copie périmée (panne du flux). */
  stale: boolean;
}

/**
 * Ronde 2 (4.B4, reste) : même patron *WithStatus que la liste et la recherche — avant, le
 * détail jetait le drapeau `stale` du paquet et pouvait être déclaré « complet » alors qu'il
 * était servi depuis une copie périmée.
 */
export async function fetchCostcoFlyerDetailWithStatus(
  flyerId: number,
  postalCode: string
): Promise<CostcoFlyerDetailResult | null> {
  const { bundle, stale } = await loadCostcoBundle(postalCode);
  const flyer = bundle.flyers.find((f) => f.id === flyerId);
  const items = bundle.itemsByFlyerId.get(flyerId);
  if (!flyer || !items) return null;
  return { flyer, pages: [], items, stale };
}

export async function fetchCostcoFlyerDetail(
  flyerId: number,
  postalCode: string
): Promise<CostcoFlyerDetail | null> {
  const result = await fetchCostcoFlyerDetailWithStatus(flyerId, postalCode);
  if (!result) return null;
  const { flyer, pages, items } = result;
  return { flyer, pages, items };
}

export interface CostcoItemsResult {
  items: FlyerItem[];
  /** Audit 16 déc. 2026 (4.B4) : vrai quand les offres viennent d'une copie périmée (panne). */
  stale: boolean;
}

export async function searchCostcoQuebecItemsWithStatus(
  query: string,
  postalCode: string
): Promise<CostcoItemsResult> {
  const clean = query
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!clean) return { items: [], stale: false };

  const tokens = clean
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !["de", "du", "des", "la", "le", "les", "en", "au"].includes(w));
  if (tokens.length === 0) return { items: [], stale: false };

  const { bundle, stale } = await loadCostcoBundle(postalCode);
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

  return { items: matches, stale };
}

export async function searchCostcoQuebecItems(
  query: string,
  postalCode: string
): Promise<FlyerItem[]> {
  return (await searchCostcoQuebecItemsWithStatus(query, postalCode)).items;
}

export interface CostcoItemDetailResult<Detail> {
  detail: Detail;
  /** Ronde 2 (4.B4, reste) : vrai quand le détail vient d'une copie périmée (panne du flux). */
  stale: boolean;
}

export async function fetchCostcoItemDetailWithStatus(
  itemId: number,
  postalCode: string
): Promise<CostcoItemDetailResult<NonNullable<Awaited<ReturnType<typeof buildCostcoItemDetail>>>> | null> {
  const { bundle, stale } = await loadCostcoBundle(postalCode);
  const it = bundle.itemById.get(itemId);
  if (!it) return null;
  const detail = buildCostcoItemDetail(it);
  if (!detail) return null;
  return { detail, stale };
}

export async function fetchCostcoItemDetail(itemId: number, postalCode: string) {
  const result = await fetchCostcoItemDetailWithStatus(itemId, postalCode);
  return result?.detail ?? null;
}

function buildCostcoItemDetail(it: FlyerItem) {

  const resolvedLink = resolveStoreProductUrl("Costco", it.name);
  const dollarsOff =
    it.instantRebateAmount ??
    (it.originalPrice && it.price && it.originalPrice > it.price
      ? Math.round((it.originalPrice - it.price) * 100) / 100
      : null);

  return {
    id: it.id,
    name: it.name,
    brand: it.brand,
    description: it.description,
    disclaimerText: it.isRebateOnly
      ? "Rabais instantané par paquet à la caisse — le prix final dépend du poids exact du paquet en entrepôt Costco."
      : "Prix relevé dans un entrepôt Costco du Québec — peut varier selon la succursale.",
    saleStory: it.saleStory,
    prePriceText: null,
    postPriceText: null,
    dollarsOff,
    percentOff: it.discountPercent,
    price: it.price,
    originalPrice: it.originalPrice,
    priceDisplay: it.priceDisplay,
    discountPercent: it.discountPercent,
    memberPricing: null,
    multiBuy: null,
    priceUnit: null,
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
