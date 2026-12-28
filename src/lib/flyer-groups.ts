/**
 * Regroupement des circulaires par bannière : la logique commune à la grille classique (`FlyerGrid`)
 * et à l'accueil Vitrine (`VitrineHome`). Aucun affichage ici, tout est testable.
 */
import { bannerRelevanceRank, isGroceryBanner, isPharmacyBanner } from "./banner-kind";
import { classifyFlyerSchedule, type FlyerScheduleInfo } from "./offer-timing";
import { merchantCanonicalKey } from "./product-matcher";
import type { FlyerSummary, OfferTimingFilter } from "./types";

export type FlyerCategory = "epicerie" | "halal_special" | "favoris" | "pharmacie" | "tous";
export type FlyerGroupSort = "pertinence" | "az" | "nouveaux";

export interface ScheduledFlyer {
  flyer: FlyerSummary;
  schedule: FlyerScheduleInfo;
}

export interface MerchantGroup {
  key: string;
  merchantId: number;
  merchant: string;
  merchantLogo: string | null;
  scheduledFlyers: ScheduledFlyer[];
  primary: ScheduledFlyer;
  activeCount: number;
  upcomingCount: number;
  hasEndingSoon: boolean;
  hasNew: boolean;
  isMajorQuebecGrocery: boolean;
  isPharmacy: boolean;
  isHalalSpecialty: boolean;
}

export interface BannerProfile {
  merchant: string;
  texts: string[];
  isMajor: boolean;
  isPharmacy: boolean;
  isHalalSpecialty: boolean;
}

const HALAL_OR_SPECIALTY_BANNERS = [
  "adonis",
  "aurès",
  "aures",
  "al-kheir",
  "al-amine",
  "mayrand",
  "kim phat",
  "t&t",
  "marché c & t",
  "marche c & t",
  "sami fruits",
  "pasquier",
  "fu tai",
  "orient",
  "istanbul",
  "avril",
];

function isHalalOrSpecialty(merchant: string): boolean {
  const low = merchant.toLowerCase();
  return HALAL_OR_SPECIALTY_BANNERS.some((b) => low.includes(b));
}

/** Classe chaque circulaire une seule fois selon le calendrier du Québec. */
export function scheduleFlyers(
  flyers: FlyerSummary[],
  now: Date | string | number = new Date()
): ScheduledFlyer[] {
  return flyers.map((flyer) => ({ flyer, schedule: classifyFlyerSchedule(flyer, now) }));
}

/**
 * Audit déc. 2026 (§3.2) : profil de chaque bannière calculé sur TOUS ses circulaires non expirés,
 * pour que l'onglet (Épiceries, Halal…) et le filtre texte gardent les mêmes bannières quelle que
 * soit la pastille de validité choisie.
 */
export function buildBannerProfiles(scheduled: ScheduledFlyer[]): Map<string, BannerProfile> {
  const map = new Map<string, BannerProfile>();
  for (const sf of scheduled) {
    if (sf.schedule.isExpired) continue;
    const f = sf.flyer;
    const key = merchantCanonicalKey(f.merchant);
    const texts = [f.merchant.toLowerCase(), f.name.toLowerCase()];
    // Audit 11 déc. 2026 (I6) : par le nom (Flipp range Avril et Rachelle-Béry sous « Pharmacy »).
    // « Épiceries QC » exclut pharmacies, Canadian Tire, dépanneurs et restos.
    const isMajor = isGroceryBanner(f.merchant, f.isMajorQuebecGrocery);
    const isPharmacy = isPharmacyBanner(f.merchant);
    const isHalalSpecialty = isHalalOrSpecialty(f.merchant);
    const p = map.get(key);
    if (!p) {
      map.set(key, { merchant: f.merchant, texts, isMajor, isPharmacy, isHalalSpecialty });
    } else {
      p.texts.push(...texts);
      p.isMajor ||= isMajor;
      p.isPharmacy ||= isPharmacy;
      p.isHalalSpecialty ||= isHalalSpecialty;
    }
  }
  return map;
}

/** La bannière fait-elle partie de la vue (onglet + filtre texte) ? */
export function isBannerInView(
  profile: BannerProfile | undefined,
  options: { category: FlyerCategory; isFavorite: boolean; text: string }
): boolean {
  if (!profile) return false;
  if (options.category === "epicerie" && !profile.isMajor) return false;
  if (options.category === "halal_special" && !profile.isHalalSpecialty) return false;
  if (options.category === "favoris" && !options.isFavorite) return false;
  if (options.category === "pharmacie" && !profile.isPharmacy) return false;
  const q = options.text.trim().toLowerCase();
  return !q || profile.texts.some((t) => t.includes(q));
}

/** Garde les circulaires de la période choisie, puis les regroupe par bannière. */
export function groupByBanner(
  scheduled: ScheduledFlyer[],
  timing: OfferTimingFilter
): MerchantGroup[] {
  const map = new Map<string, MerchantGroup>();

  for (const sf of scheduled) {
    if (sf.schedule.isExpired) continue;
    if (timing === "active" && !sf.schedule.isActiveNow) continue;
    if (timing === "upcoming" && !sf.schedule.isUpcoming) continue;

    const f = sf.flyer;
    const key = `name:${merchantCanonicalKey(f.merchant)}`;
    const isPharmacy = isPharmacyBanner(f.merchant);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        merchantId: f.merchantId,
        merchant: f.merchant,
        merchantLogo: f.merchantLogo,
        scheduledFlyers: [sf],
        primary: sf,
        activeCount: sf.schedule.isActiveNow ? 1 : 0,
        upcomingCount: sf.schedule.isUpcoming ? 1 : 0,
        hasEndingSoon: sf.schedule.temporalStatus === "ending_soon",
        hasNew: f.status === "new",
        isMajorQuebecGrocery: f.isMajorQuebecGrocery,
        isPharmacy,
        isHalalSpecialty: isHalalOrSpecialty(f.merchant),
      });
    } else {
      existing.scheduledFlyers.push(sf);
      if (!existing.merchantLogo && f.merchantLogo) existing.merchantLogo = f.merchantLogo;
      if (sf.schedule.isActiveNow) existing.activeCount += 1;
      if (sf.schedule.isUpcoming) existing.upcomingCount += 1;
      if (sf.schedule.temporalStatus === "ending_soon") existing.hasEndingSoon = true;
      if (f.status === "new") existing.hasNew = true;
      if (f.isMajorQuebecGrocery) existing.isMajorQuebecGrocery = true;
      if (isPharmacy) existing.isPharmacy = true;
    }
  }

  // Dans chaque bannière : hebdomadaire en cours, éclair, semaine prochaine, cahiers thématiques.
  for (const g of map.values()) {
    g.scheduledFlyers.sort((a, b) => {
      if (a.schedule.sortRank !== b.schedule.sortRank) {
        return a.schedule.sortRank - b.schedule.sortRank;
      }
      return a.flyer.name.localeCompare(b.flyer.name, "fr-CA");
    });
    g.primary = g.scheduledFlyers[0];
  }

  return Array.from(map.values());
}

/** Trie une copie des groupes : favoris d'abord en « pertinence ». */
export function sortBannerGroups(
  groups: MerchantGroup[],
  sort: FlyerGroupSort,
  favoriteKeys: ReadonlySet<string>
): MerchantGroup[] {
  return [...groups].sort((a, b) => {
    if (sort === "az") return a.merchant.localeCompare(b.merchant, "fr-CA");
    if (sort === "nouveaux") {
      const an = a.upcomingCount > 0 || a.hasNew ? 0 : 1;
      const bn = b.upcomingCount > 0 || b.hasNew ? 0 : 1;
      if (an !== bn) return an - bn;
      const latest = (g: MerchantGroup) =>
        Math.max(...g.scheduledFlyers.map((sf) => Date.parse(sf.flyer.validFrom) || 0));
      return latest(b) - latest(a);
    }
    const aFav = favoriteKeys.has(merchantCanonicalKey(a.merchant)) ? 0 : 1;
    const bFav = favoriteKeys.has(merchantCanonicalKey(b.merchant)) ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;
    return (
      bannerRelevanceRank(a.merchant, a.isMajorQuebecGrocery) -
      bannerRelevanceRank(b.merchant, b.isMajorQuebecGrocery)
    );
  });
}

/** Les cahiers d'une bannière, rangés pour la fenêtre de choix. */
export function splitGroupForPicker(group: MerchantGroup): {
  activeMain: ScheduledFlyer[];
  upcoming: ScheduledFlyer[];
  specials: ScheduledFlyer[];
} {
  return {
    activeMain: group.scheduledFlyers.filter(
      (sf) =>
        sf.schedule.isActiveNow &&
        (sf.schedule.kind === "regular_weekly" || sf.schedule.kind === "flash_short")
    ),
    upcoming: group.scheduledFlyers.filter((sf) => sf.schedule.isUpcoming),
    specials: group.scheduledFlyers.filter(
      (sf) => sf.schedule.isActiveNow && sf.schedule.kind === "seasonal_catalog"
    ),
  };
}

/**
 * La période la plus fréquente parmi les circulaires hebdomadaires des épiceries (ex. du 24 au
 * 30 déc.) : le sous-titre de l'accueil. `null` tant qu'aucune épicerie n'a de circulaire.
 */
export function mainWeekRange(
  scheduled: ScheduledFlyer[],
  timing: "active" | "upcoming"
): { from: string; to: string } | null {
  const counts = new Map<string, { from: string; to: string; n: number }>();
  for (const { flyer, schedule } of scheduled) {
    const inWeek = timing === "active" ? schedule.isActiveNow : schedule.isUpcoming;
    const weekly = schedule.kind === "regular_weekly" || schedule.kind === "next_week_weekly";
    if (!inWeek || !weekly || flyer.datesEstimated) continue;
    if (!isGroceryBanner(flyer.merchant, flyer.isMajorQuebecGrocery)) continue;
    const key = `${flyer.validFrom.slice(0, 10)}|${flyer.validTo.slice(0, 10)}`;
    const c = counts.get(key);
    if (c) c.n += 1;
    else counts.set(key, { from: flyer.validFrom, to: flyer.validTo, n: 1 });
  }
  let best: { from: string; to: string; n: number } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best ? { from: best.from, to: best.to } : null;
}
