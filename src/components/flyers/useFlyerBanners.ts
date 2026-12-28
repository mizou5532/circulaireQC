"use client";

/**
 * État et calculs de l'onglet Circulaires (période, catégorie, tri, filtre texte, fenêtre de choix),
 * communs à la grille classique et à l'accueil Vitrine.
 */
import { useCallback, useMemo, useState } from "react";
import {
  buildBannerProfiles,
  groupByBanner,
  isBannerInView,
  scheduleFlyers,
  sortBannerGroups,
  splitGroupForPicker,
  type FlyerCategory,
  type FlyerGroupSort,
  type MerchantGroup,
} from "@/lib/flyer-groups";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import type { FavoriteMerchant, FlyerSummary, OfferTimingFilter } from "@/lib/types";

export function useFlyerBanners({
  flyers,
  favoriteMerchants,
  initialCategory,
  initialTiming,
  onOpenFlyer,
}: {
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  initialCategory: FlyerCategory;
  initialTiming: OfferTimingFilter;
  onOpenFlyer: (flyer: FlyerSummary) => void;
}) {
  const [category, setCategory] = useState<FlyerCategory>(initialCategory);
  const [timingFilter, setTimingFilter] = useState<OfferTimingFilter>(initialTiming);
  const [groupSort, setGroupSort] = useState<FlyerGroupSort>("pertinence");
  const [filterText, setFilterText] = useState("");
  const [pickingGroup, setPickingGroup] = useState<MerchantGroup | null>(null);

  const favKeys = useMemo(
    () => new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName))),
    [favoriteMerchants]
  );
  const isFavorite = useCallback(
    (merchant: string) => favKeys.has(merchantCanonicalKey(merchant)),
    [favKeys]
  );

  const allScheduled = useMemo(() => scheduleFlyers(flyers), [flyers]);
  const bannerProfiles = useMemo(() => buildBannerProfiles(allScheduled), [allScheduled]);

  /** La bannière fait-elle partie de la vue (onglet + filtre texte) ? */
  const bannerInView = useCallback(
    (merchant: string) => {
      const key = merchantCanonicalKey(merchant);
      return isBannerInView(bannerProfiles.get(key), {
        category,
        isFavorite: favKeys.has(key),
        text: filterText,
      });
    },
    [bannerProfiles, category, favKeys, filterText]
  );

  // Audit déc. 2026 (§3.2) : les pastilles comptent les CIRCULAIRES de la vue affichée (chacun est
  // soit en cours, soit à venir), donc « En cours » + « Semaine prochaine » = « Tous », et chaque
  // nombre = la somme des cahiers des cartes affichées sous cette pastille.
  const timingCounts = useMemo(() => {
    let active = 0;
    let upcoming = 0;
    for (const sf of allScheduled) {
      if (sf.schedule.isExpired || !bannerInView(sf.flyer.merchant)) continue;
      if (sf.schedule.isUpcoming) upcoming += 1;
      else if (sf.schedule.isActiveNow) active += 1;
    }
    return { active, upcoming, all: active + upcoming };
  }, [allScheduled, bannerInView]);

  // Audit 16 déc. 2026 (4.D2) : le compteur de l'onglet « Toutes » est le total des bannières
  // du site (circulaires non expirés), INDÉPENDANT de la pastille de validité active.
  const totalBannerCount = bannerProfiles.size;

  const merchantGroups = useMemo(
    () => groupByBanner(allScheduled, timingFilter),
    [allScheduled, timingFilter]
  );
  const displayedGroups = useMemo(
    () => sortBannerGroups(merchantGroups.filter((g) => bannerInView(g.merchant)), groupSort, favKeys),
    [merchantGroups, bannerInView, favKeys, groupSort]
  );

  const openGroup = useCallback(
    (group: MerchantGroup) => {
      if (group.scheduledFlyers.length === 1) onOpenFlyer(group.scheduledFlyers[0].flyer);
      else setPickingGroup(group);
    },
    [onOpenFlyer]
  );

  const pickerSections = useMemo(
    () => (pickingGroup ? splitGroupForPicker(pickingGroup) : null),
    [pickingGroup]
  );

  return {
    category,
    setCategory,
    timingFilter,
    setTimingFilter,
    groupSort,
    setGroupSort,
    filterText,
    setFilterText,
    favKeys,
    isFavorite,
    allScheduled,
    bannerProfiles,
    timingCounts,
    totalBannerCount,
    merchantGroups,
    displayedGroups,
    openGroup,
    pickingGroup,
    setPickingGroup,
    pickerSections,
  };
}
