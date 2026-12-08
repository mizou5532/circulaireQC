import { isHalalBadgedDeal, isTrapFreeDeal } from "./deal-filters";
import {
  matchesOfferTimingFilter,
  resolveOfferTiming,
  type OfferTimingInfo,
} from "./offer-timing";
import type {
  BannerFrontPageSpotlight,
  BannerPromoRank,
  PromoDealItem,
  WeeklyPromosResponse,
} from "./promos-engine";
import type { FlyerItem, OfferTimingFilter } from "./types";

/**
 * Audit déc. 2026 (§3.2, §7.2, §7.3) — compteurs et filtres des Aubaines, partagés par le serveur et
 * l'écran. Règle : chaque compteur est calculé à partir du MÊME ensemble d'offres que les cartes qu'il
 * annonce. « En cours » + « Semaine prochaine » = « Tous », la somme des enseignes = le total, et le
 * Duel des bannières = le filtre par enseigne, bannière par bannière.
 *
 * Module sans dépendance serveur : il est importé par l'écran (PromosView) et par l'API.
 */

/**
 * Audit déc. 2026 (§6.1) : l'ordre « par note » des Aubaines, le même dans le moteur et à l'écran,
 * appliqué dès le premier affichage. Note décroissante, puis surprise, rabais, prix, et un départage
 * stable (même lot = même ordre).
 */
export function comparePromoDealsByScore(
  a: Pick<
    PromoDealItem,
    "quickScore10" | "surpriseScore" | "discountPercent" | "price" | "normalizedKey" | "merchant" | "id"
  >,
  b: Pick<
    PromoDealItem,
    "quickScore10" | "surpriseScore" | "discountPercent" | "price" | "normalizedKey" | "merchant" | "id"
  >
): number {
  if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
  if (b.surpriseScore !== a.surpriseScore) return b.surpriseScore - a.surpriseScore;
  const da = a.discountPercent ?? 0;
  const db = b.discountPercent ?? 0;
  if (db !== da) return db - da;
  const pa = a.price ?? 999;
  const pb = b.price ?? 999;
  if (pa !== pb) return pa - pb;
  const nk = a.normalizedKey.localeCompare(b.normalizedKey);
  if (nk !== 0) return nk;
  const m = a.merchant.localeCompare(b.merchant);
  if (m !== 0) return m;
  return a.id - b.id;
}

/** Grandes épiceries du Québec : à égalité, elles passent devant dans le Duel. */
export const CORE_QUEBEC_SUPERMARKETS = new Set([
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "tigre géant",
  "tigre geant",
]);

export interface PromoFilters {
  /** 🌙 Halal : seulement les produits qui portent le badge Halal. */
  halalOnly?: boolean;
  /** Sans pièges : sans prix membre, sans achat multiple, sans offre non comparable. */
  noTrapsOnly?: boolean;
}

export function matchesPromoFilters(
  item: Pick<
    FlyerItem,
    "price" | "dietaryTags" | "memberPricing" | "multiBuy" | "unitPriceCheck" | "trapWarnings"
  >,
  filters: PromoFilters
): boolean {
  if (filters.halalOnly && !isHalalBadgedDeal(item)) return false;
  if (filters.noTrapsOnly && !isTrapFreeDeal(item)) return false;
  return true;
}

type TimedItem = Pick<FlyerItem, "validFrom" | "validTo" | "saleStory" | "description" | "name">;

export function promoTiming(item: TimedItem, now?: Date | number): OfferTimingInfo {
  return resolveOfferTiming(
    {
      validFrom: item.validFrom,
      validTo: item.validTo,
      saleStory: item.saleStory,
      description: item.description,
      name: item.name,
    },
    now ?? new Date()
  );
}

export function matchesPromoTiming(
  item: TimedItem,
  filter: OfferTimingFilter,
  now?: Date | number
): boolean {
  return matchesOfferTimingFilter(promoTiming(item, now), filter, false);
}

export interface PromoTimingCounts {
  active: number;
  upcoming: number;
  /** Toujours égal à active + upcoming : une offre expirée n'est comptée nulle part. */
  all: number;
}

export function countPromosByTiming(items: TimedItem[], now?: Date | number): PromoTimingCounts {
  let active = 0;
  let upcoming = 0;
  for (const item of items) {
    const t = promoTiming(item, now);
    if (t.isExpired) continue;
    if (t.isUpcoming) upcoming += 1;
    else active += 1;
  }
  return { active, upcoming, all: active + upcoming };
}

export interface PromoBannerCount {
  merchant: string;
  merchantLogo: string | null;
  count: number;
}

/** Ordre des grandes enseignes dans les pastilles (quand elles ont au moins 5 aubaines). */
export const CORE_BANNER_ORDER = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "tigre géant",
];

function coreRank(merchant: string): number {
  const low = merchant.toLowerCase();
  const idx = CORE_BANNER_ORDER.findIndex((s) => low.includes(s));
  return idx === -1 ? 99 : idx;
}

/**
 * Compte les offres par enseigne. TOUTES les enseignes sont rendues (aucune coupure à 12) : la somme
 * des pastilles est donc toujours égale au total affiché.
 */
export function countPromosByBanner(
  items: Array<Pick<FlyerItem, "merchant" | "merchantLogo">>
): PromoBannerCount[] {
  const counts = new Map<string, PromoBannerCount>();
  for (const item of items) {
    const key = item.merchant.toLowerCase().trim();
    const curr = counts.get(key);
    if (curr) curr.count += 1;
    else counts.set(key, { merchant: item.merchant, merchantLogo: item.merchantLogo ?? null, count: 1 });
  }
  return Array.from(counts.values()).sort((a, b) => {
    const ra = coreRank(a.merchant);
    const rb = coreRank(b.merchant);
    const aBig = a.count >= 5;
    const bBig = b.count >= 5;
    // Grandes enseignes (≥ 5 aubaines) d'abord, dans l'ordre québécois habituel ; puis les autres par nombre.
    if (aBig !== bBig) return aBig ? -1 : 1;
    if (aBig && bBig && ra !== rb) return ra - rb;
    if (b.count !== a.count) return b.count - a.count;
    return a.merchant.localeCompare(b.merchant, "fr-CA");
  });
}

/**
 * Duel des bannières, calculé à partir du catalogue affiché (déjà filtré par période, Halal, Sans
 * pièges…) : le nombre d'aubaines d'une bannière = le nombre de cartes du filtre par enseigne.
 * `catalog` est déjà classé (meilleures offres d'abord). `totalsByMerchant` donne le nombre d'offres
 * alimentaires analysées par bannière (clé en minuscules).
 */
export function buildBannerDuel(
  catalog: PromoDealItem[],
  totalsByMerchant?: Map<string, number>
): BannerPromoRank[] {
  const groups = new Map<string, PromoDealItem[]>();
  for (const item of catalog) {
    const key = item.merchant.toLowerCase().trim();
    const arr = groups.get(key) ?? [];
    arr.push(item);
    groups.set(key, arr);
  }

  return Array.from(groups.entries())
    .map(([key, deals]) => {
      const top = deals[0];
      const avgScore10 =
        Math.round((deals.reduce((sum, d) => sum + d.quickScore10, 0) / deals.length) * 10) / 10;
      const discounts = deals
        .map((d) => d.discountPercent)
        .filter((d): d is number => d !== null && d !== undefined);
      return {
        merchant: top.merchant,
        merchantId: top.merchantId ?? 0,
        merchantLogo: top.merchantLogo ?? null,
        greatDealCount: deals.length,
        totalAnalyzed: Math.max(totalsByMerchant?.get(key) ?? 0, deals.length),
        avgScore10,
        bestDiscountPercent: discounts.length ? Math.max(...discounts) : null,
        topDealName: top.name,
        topDealPriceDisplay: top.priceDisplay,
      };
    })
    .sort((a, b) => {
      const aCore = CORE_QUEBEC_SUPERMARKETS.has(a.merchant.toLowerCase()) ? 1 : 0;
      const bCore = CORE_QUEBEC_SUPERMARKETS.has(b.merchant.toLowerCase()) ? 1 : 0;
      if (b.greatDealCount !== a.greatDealCount) return b.greatDealCount - a.greatDealCount;
      if (bCore !== aCore) return bCore - aCore;
      if (b.avgScore10 !== a.avgScore10) return b.avgScore10 - a.avgScore10;
      if (b.totalAnalyzed !== a.totalAnalyzed) return b.totalAnalyzed - a.totalAnalyzed;
      return a.merchant.localeCompare(b.merchant, "fr-CA");
    });
}

export function buildPromosHeadline(params: {
  greatDealsCount: number;
  totalAnalyzed: number;
  leaders: string[];
  postalCode: string;
}): string {
  const { greatDealsCount, totalAnalyzed, leaders, postalCode } = params;
  const top = leaders.slice(0, 2);
  if (greatDealsCount > 0 && top.length > 0) {
    return `${greatDealsCount} vraie${greatDealsCount > 1 ? "s" : ""} aubaine${
      greatDealsCount > 1 ? "s" : ""
    } vérifiée${greatDealsCount > 1 ? "s" : ""} sur ${totalAnalyzed} offres — ${top.join(" et ")} ${
      top.length > 1 ? "en comptent" : "en compte"
    } le plus cette semaine.`;
  }
  if (totalAnalyzed > 0) {
    return `${totalAnalyzed} offres analysées cette semaine autour de ${postalCode}.`;
  }
  return `Collecte des circulaires en cours pour le secteur ${postalCode}.`;
}

/** Nombre d'offres analysées par bannière (clé en minuscules), tiré du Duel calculé par le serveur. */
export function totalsFromLeaderboard(board: BannerPromoRank[]): Map<string, number> {
  return new Map(board.map((b) => [b.merchant.toLowerCase().trim(), b.totalAnalyzed]));
}

/**
 * Applique 🌙 Halal et « Sans pièges » au rapport complet : chaque liste devient un sous-ensemble
 * strict de la liste sans filtre, et les compteurs (en-tête, Duel, vedettes) sont recalculés à partir
 * des listes filtrées. Sans filtre actif, le rapport est rendu tel quel.
 */
export function filterPromosReport(
  report: WeeklyPromosResponse,
  filters: PromoFilters
): WeeklyPromosResponse {
  if (!filters.halalOnly && !filters.noTrapsOnly) return report;
  const keep = (items: PromoDealItem[] | undefined) =>
    (items ?? []).filter((i) => matchesPromoFilters(i, filters));

  const catalog = keep(report.allGreatDeals);
  const bannerLeaderboard = buildBannerDuel(catalog, totalsFromLeaderboard(report.bannerLeaderboard));

  const frontPageSpotlights: BannerFrontPageSpotlight[] | undefined = report.frontPageSpotlights
    ?.map((spot) => {
      const key = spot.merchant.toLowerCase().trim();
      const deals = catalog.filter((i) => i.merchant.toLowerCase().trim() === key);
      return {
        ...spot,
        items: keep(spot.items),
        greatDealsCount: deals.length,
        frontPageCount: deals.filter((i) => i.isFrontPage).length,
      };
    })
    .filter((spot) => spot.items.length > 0);

  const discounts = catalog
    .map((i) => i.discountPercent)
    .filter((d): d is number => d !== null && d !== undefined);

  const stats = {
    ...report.stats,
    greatDealsCount: catalog.length,
    historicalLowsCount: Math.min(
      report.stats.historicalLowsCount,
      catalog.filter((i) => i.isHistoricalLow).length
    ),
    maxDiscountPercent: discounts.length ? Math.max(...discounts) : null,
    frontPageDealsCount: catalog.filter((i) => i.isFrontPage).length,
  };

  return {
    ...report,
    halalOnly: Boolean(filters.halalOnly),
    noTrapsOnly: Boolean(filters.noTrapsOnly),
    headline: buildPromosHeadline({
      greatDealsCount: stats.greatDealsCount,
      totalAnalyzed: stats.totalAnalyzed,
      leaders: bannerLeaderboard.map((b) => b.merchant),
      postalCode: report.postalCode,
    }),
    stats,
    biggestSurprises: keep(report.biggestSurprises),
    frontPageSpotlights,
    proteinShocks: keep(report.proteinShocks),
    produceSurprises: keep(report.produceSurprises),
    pantryDairyHits: keep(report.pantryDairyHits),
    beveragesSnacksHits: report.beveragesSnacksHits ? keep(report.beveragesSnacksHits) : undefined,
    loyaltyAndFlash: keep(report.loyaltyAndFlash),
    bannerLeaderboard,
    allGreatDeals: report.allGreatDeals ? catalog : undefined,
  };
}
