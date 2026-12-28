/**
 * Favoris suivis : les offres d'un produit suivi, la meilleure, et ce qu'on en dit. Calcul commun à la
 * page classique (`FavoritesView`) et à la page Vitrine ; aucun affichage ici.
 */
import { selectAlertMatches } from "./alert-matching";
import {
  applyFavoriteProductFilters,
  extractAvailableOfferFacets,
  resolveFavoriteComparisonPlan,
  sortFavoriteOffers,
  summarizeFavoriteFilters,
  type AvailableOfferFacets,
  type FavoriteComparisonPlan,
} from "./favorite-filters";
import { favoriteSignal, type RadarSignal } from "./favorite-signal";
import { listedComparableRange } from "./listed-offers";
import { offerScore10 } from "./offer-score";
import { resolveOfferTiming, type OfferTimingInfo } from "./offer-timing";
import { analyzeProductAnatomy, suggestFavoriteCategory, type ProductAnatomy } from "./product-anatomy";
import type {
  FavoriteOfferSort,
  FavoriteProduct,
  FavoriteProductCategory,
  FlyerItem,
  OfferTimingFilter,
  WeightDisplayUnit,
} from "./types";

export interface EnrichedWatchOffer {
  item: FlyerItem;
  anatomy: ProductAnatomy;
  timing: OfferTimingInfo;
  score10: number;
}

export interface EvaluatedWatchRow {
  fav: FavoriteProduct;
  plan: FavoriteComparisonPlan;
  category: FavoriteProductCategory;
  /** All timing-matched offers before per-product personalization filters (used to discover brands/variants!) */
  allOffers: EnrichedWatchOffer[];
  /** Filtered & sorted offers according to fav.filters and fav.offerSort */
  offers: EnrichedWatchOffer[];
  /** Upcoming next-week offers ready as an automatic bridge when En cours has 0–2 offers */
  upcomingPreviewOffers: EnrichedWatchOffer[];
  facets: AvailableOfferFacets;
  effectiveSort: FavoriteOfferSort;
  filterPills: string[];
  best: EnrichedWatchOffer | null;
  signal: RadarSignal;
  signalBadge: string;
  signalReason: string;
  gaugePct: number;
  hitTarget: boolean;
  urgencyRank: number;
  /** La recherche de ce produit n'a pas encore répondu. */
  pending: boolean;
  /** Offres trouvées, mais masquées par les critères du produit. */
  hiddenCount: number;
}

export function evaluateWatchProduct(
  fav: FavoriteProduct,
  rawOffers: FlyerItem[],
  timingFilter: OfferTimingFilter,
  defaultSort: FavoriteOfferSort,
  now: Date,
  /** Audit déc. 2026 (§9.3) : la recherche de ce favori n'a pas encore répondu. */
  pending = false,
  weightUnit: WeightDisplayUnit = "100g"
): EvaluatedWatchRow {
  const category: FavoriteProductCategory =
    fav.category ?? suggestFavoriteCategory(fav.label || fav.query);
  const plan = resolveFavoriteComparisonPlan(fav);

  const matched = selectAlertMatches(rawOffers, plan.intentQuery, 40, {
    timingFilter,
    now,
    includeExpired: false,
  });

  const allOffers: EnrichedWatchOffer[] = matched.map((item) => ({
    item,
    anatomy: analyzeProductAnatomy(item),
    timing: resolveOfferTiming(item, now),
    score10: offerScore10(item),
  }));

  const effectiveSort: FavoriteOfferSort = fav.offerSort ?? defaultSort;

  // Smart bridge: when viewing "En cours", also inspect "Semaine prochaine" so Wednesday evening / preview deals are never hidden!
  let upcomingPreviewOffers: EnrichedWatchOffer[] = [];
  if (timingFilter === "active") {
    const upRaw = selectAlertMatches(rawOffers, plan.intentQuery, 24, {
      timingFilter: "upcoming",
      now,
      includeExpired: false,
    });
    const activeIds = new Set(allOffers.map((o) => o.item.id));
    const upEnriched: EnrichedWatchOffer[] = upRaw
      .filter((it) => !activeIds.has(it.id))
      .map((item) => ({
        item,
        anatomy: analyzeProductAnatomy(item),
        timing: resolveOfferTiming(item, now),
        score10: offerScore10(item),
      }));
    upcomingPreviewOffers = sortFavoriteOffers(
      applyFavoriteProductFilters(upEnriched, fav),
      effectiveSort
    );
  }

  // Facets include both active and upcoming offers when active is empty so brand/variant chips are always populated
  const facets = extractAvailableOfferFacets(
    allOffers.length > 0 ? allOffers : upcomingPreviewOffers
  );
  const filtered = applyFavoriteProductFilters(allOffers, fav);
  const enriched = sortFavoriteOffers(filtered, effectiveSort);
  const filterPills = summarizeFavoriteFilters(fav);

  const best = enriched[0] ?? null;

  if (!best || best.item.price === null) {
    const filteredOutCount = allOffers.length - enriched.length;
    const bestUp = upcomingPreviewOffers[0] ?? null;
    return {
      fav,
      plan,
      category,
      allOffers,
      offers: enriched,
      upcomingPreviewOffers,
      facets,
      effectiveSort,
      filterPills,
      best: null,
      signal: "none",
      signalBadge: pending
        ? "⏳ Recherche…"
        : filteredOutCount > 0
          ? "🎛️ Filtré (0 exact)"
          : bestUp
            ? `🟣 Sem. proc. (${upcomingPreviewOffers.length})`
            : timingFilter === "upcoming"
              ? "⚪ Pas en avant-première"
              : "⚪ Hors circulaire",
      signalReason: pending
        ? "Recherche dans les circulaires du Québec en cours…"
        : filteredOutCount > 0
          ? `${filteredOutCount} offre${filteredOutCount > 1 ? "s" : ""} masquée${filteredOutCount > 1 ? "s" : ""} par tes filtres personnalisés — élargis en mode Général si besoin.`
          : bestUp
            ? `Pas en spécial aujourd'hui, mais ${upcomingPreviewOffers.length} offre${upcomingPreviewOffers.length > 1 ? "s" : ""} dès la semaine prochaine (${bestUp.item.priceDisplay} chez ${bestUp.item.merchant}) !`
            : timingFilter === "upcoming"
              ? "Pas encore annoncé dans les circulaires de la semaine prochaine."
              : "Aucun spécial actif repéré dans les circulaires cette semaine.",
      gaugePct: 60,
      hitTarget: false,
      urgencyRank: bestUp ? 2 : fav.pantryStatus === "low" ? 3 : 4,
      pending,
      hiddenCount: filteredOutCount,
    };
  }

  const bestPrice = best.item.price;
  // Audit déc. 2026 (§9.3) : au-dessus de ta cible, jamais « Fais le plein ! » ni « En aubaine ».
  const {
    signal,
    badge: signalBadge,
    reason: signalReason,
    hitTarget,
  } = favoriteSignal({
    targetPrice: fav.targetPrice,
    bestPrice,
    perContainerPrice: best.anatomy.perContainerPrice,
    score10: best.score10,
    merchant: best.item.merchant,
  });
  // Même jauge que la fiche (§9.1) : position comparable (au $/100g, $/lb ou $/100ml si formats mélangés).
  const comparableRange = listedComparableRange(
    enriched.map((o) => o.item),
    { weightUnit, currentOffer: best.item }
  );
  const gaugePct =
    comparableRange.gaugePct ??
    (signal === "buy" ? 14 : signal === "ok" ? 46 : 78);

  const urgencyRank =
    signal === "buy" ? 0 : fav.pantryStatus === "low" ? 1 : signal === "ok" ? 2 : 3;

  return {
    fav,
    plan,
    category,
    allOffers,
    offers: enriched,
    upcomingPreviewOffers,
    facets,
    effectiveSort,
    filterPills,
    best,
    signal,
    signalBadge,
    signalReason,
    gaugePct,
    hitTarget,
    urgencyRank,
    pending,
    hiddenCount: allOffers.length - enriched.length,
  };
}

export interface WatchStatus {
  /** Quelques mots pour la carte : « Cible atteinte ». */
  text: string;
  /** `good` : c'est le moment d'acheter ; `near` : prix correct ; `far` : attends ; `none` : rien à comparer. */
  tone: "good" | "near" | "far" | "none";
}

/** Où en est un produit suivi, en quelques mots simples. */
export function watchStatus(row: EvaluatedWatchRow, timing: OfferTimingFilter, failed = false): WatchStatus {
  if (row.best && row.signal !== "none") {
    if (row.hitTarget) return { text: "Cible atteinte", tone: "good" };
    if (row.signal === "buy") return { text: "Excellent prix", tone: "good" };
    const target = row.fav.targetPrice;
    if (row.signal === "wait") return { text: target === null ? "Attends un vrai rabais" : "Au-dessus de ta cible", tone: "far" };
    if (row.best.score10 >= 8.2) return { text: "Bon rabais", tone: "near" };
    if (target !== null && (row.best.item.price ?? Infinity) <= target * 1.15) return { text: "Près de ta cible", tone: "near" };
    return { text: "Prix correct", tone: "near" };
  }
  if (row.pending) return { text: "Recherche en cours", tone: "none" };
  if (failed) return { text: "Pas de réponse", tone: "none" };
  if (row.hiddenCount > 0) return { text: "Masqué par tes critères", tone: "none" };
  if (row.upcomingPreviewOffers.length > 0) return { text: "Dès la semaine prochaine", tone: "near" };
  return { text: timing === "upcoming" ? "Pas encore annoncé" : "Pas en circulaire", tone: "none" };
}

/** Prix cible suivant avec les boutons − et + : un montant rond, à un pas adapté au prix. */
export function stepTarget(value: number, dir: 1 | -1): number {
  const step = value < 3 ? 0.1 : value < 10 ? 0.25 : value < 30 ? 0.5 : 1;
  const slot = value / step;
  const next = dir === 1 ? Math.floor(slot + 1e-6) + 1 : Math.ceil(slot - 1e-6) - 1;
  return next < 1 ? value : Math.round(next * step * 100) / 100;
}
