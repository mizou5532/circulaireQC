"use client";

import { useCallback, useMemo, useState } from "react";
import { bannerRelevanceRank, isGroceryBanner, isPharmacyBanner } from "@/lib/banner-kind";
import {
  ArrowRight,
  Calendar,
  Columns2,
  Heart,
  Layers,
  RefreshCw,
  Search,
  Store,
  X,
} from "lucide-react";
import type { DensityId, DesignStyleId, FlyerGridStyleId } from "@/lib/appearance";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import {
  classifyFlyerSchedule,
  type FlyerScheduleInfo,
} from "@/lib/offer-timing";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import type { FavoriteMerchant, FlyerSummary, OfferTimingFilter } from "@/lib/types";
import type { PromosAspectTab } from "./PromosView";

interface FlyerGridProps {
  flyers: FlyerSummary[];
  loading: boolean;
  postalCode: string;
  favoriteMerchants: FavoriteMerchant[];
  designStyle?: DesignStyleId;
  gridStyle?: FlyerGridStyleId;
  density?: DensityId;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onRefresh: () => void;
  onQuickSearch: (query: string) => void;
  onSelectAisle?: (aspect: PromosAspectTab) => void;
  onOpenSplitView?: () => void;
}

type CategoryTab =
  | "epicerie"
  | "halal_special"
  | "favoris"
  | "pharmacie"
  | "tous";

interface ScheduledFlyer {
  flyer: FlyerSummary;
  schedule: FlyerScheduleInfo;
}

interface MerchantGroup {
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

function schedulePillStyle(schedule: FlyerScheduleInfo): string {
  if (schedule.isExpired) return "bg-[#FCECE7] text-[#B83B19] border-[#F2C3B5]";
  if (schedule.isUpcoming) return "bg-[#F3EEFF] text-[#6D28D9] border-[#D7C4FF]";
  if (schedule.temporalStatus === "ending_soon") {
    return "bg-[#FCECE7] text-[#C2410C] border-[#F2C3B5]";
  }
  if (schedule.kind === "flash_short") {
    return "bg-[#FDF4E3] text-[#9A5B04] border-[#ECD5A6]";
  }
  return "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";
}

function cardOverlayBadgeStyle(schedule: FlyerScheduleInfo): string {
  if (schedule.isUpcoming) return "bg-[#6D28D9] text-white";
  if (schedule.temporalStatus === "ending_soon") return "bg-[#D94E28] text-white";
  if (schedule.kind === "flash_short") return "bg-[#B87A14] text-white";
  return "bg-[#114B3C] text-white";
}

export function FlyerGrid({
  flyers,
  loading,
  postalCode,
  favoriteMerchants,
  designStyle = "editorial",
  gridStyle = "cards",
  density = "standard",
  onOpenFlyer,
  onToggleFavoriteMerchant,
  onRefresh,
  onQuickSearch,
  onSelectAisle,
  onOpenSplitView,
}: FlyerGridProps) {
  const [category, setCategory] = useState<CategoryTab>("epicerie");
  // V4 : filtre temporel clair partout (🟢 En cours | 🟣 Semaine prochaine | 📋 Tous)
  const [timingFilter, setTimingFilter] = useState<OfferTimingFilter>("all");
  const [groupSort, setGroupSort] = useState<"pertinence" | "az" | "nouveaux">("pertinence");
  // Un logo que le serveur d'images refuse (ex. United Seafood) laisse place aux initiales, jamais
  // à une image cassée.
  const [failedLogos, setFailedLogos] = useState<ReadonlySet<string>>(() => new Set());
  const markLogoFailed = (url: string | null) => {
    if (!url) return;
    setFailedLogos((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  };
  const [filterText, setFilterText] = useState("");
  const [quickProductQuery, setQuickProductQuery] = useState("");
  const [pickingGroup, setPickingGroup] = useState<MerchantGroup | null>(null);

  const favKeys = useMemo(
    () => new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName))),
    [favoriteMerchants]
  );

  // Classify every circular once with Québec calendar logic
  const allScheduled = useMemo<ScheduledFlyer[]>(() => {
    return flyers.map((flyer) => ({
      flyer,
      schedule: classifyFlyerSchedule(flyer),
    }));
  }, [flyers]);

  // Audit déc. 2026 (§3.2) : profil de chaque bannière calculé sur TOUS ses circulaires non expirés,
  // pour que l'onglet (Épiceries, Halal…) et le filtre texte gardent les mêmes bannières quelle que
  // soit la pastille de validité choisie.
  const bannerProfiles = useMemo(() => {
    const map = new Map<
      string,
      { merchant: string; texts: string[]; isMajor: boolean; isPharmacy: boolean; isHalalSpecialty: boolean }
    >();
    for (const sf of allScheduled) {
      if (sf.schedule.isExpired) continue;
      const f = sf.flyer;
      const key = merchantCanonicalKey(f.merchant);
      const low = f.merchant.toLowerCase();
      // Audit 11 déc. 2026 (I6) : par le nom (Flipp range Avril et Rachelle-Béry sous « Pharmacy »).
      const isPharmacy = isPharmacyBanner(f.merchant);
      const isHalalSpecialty = HALAL_OR_SPECIALTY_BANNERS.some((b) => low.includes(b));
      const p = map.get(key);
      if (!p) {
        map.set(key, {
          merchant: f.merchant,
          texts: [low, f.name.toLowerCase()],
          // Audit 11 déc. 2026 (I6) : l'onglet « Épiceries QC » exclut pharmacies, Canadian Tire, dépanneurs et restos.
          isMajor: isGroceryBanner(f.merchant, f.isMajorQuebecGrocery),
          isPharmacy,
          isHalalSpecialty,
        });
      } else {
        p.texts.push(low, f.name.toLowerCase());
        p.isMajor ||= isGroceryBanner(f.merchant, f.isMajorQuebecGrocery);
        p.isPharmacy ||= isPharmacy;
        p.isHalalSpecialty ||= isHalalSpecialty;
      }
    }
    return map;
  }, [allScheduled]);

  /** La bannière fait-elle partie de la vue (onglet + filtre texte) ? */
  const bannerInView = useCallback(
    (merchant: string) => {
      const key = merchantCanonicalKey(merchant);
      const p = bannerProfiles.get(key);
      if (!p) return false;
      if (category === "epicerie" && !p.isMajor) return false;
      if (category === "halal_special" && !p.isHalalSpecialty) return false;
      if (category === "favoris" && !favKeys.has(key)) return false;
      if (category === "pharmacie" && !p.isPharmacy) return false;
      const q = filterText.trim().toLowerCase();
      return !q || p.texts.some((t) => t.includes(q));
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
  // du site (circulaires non expirés), INDÉPENDANT de la pastille de validité active — avant,
  // il diminuait en silence dès qu'on choisissait « En cours » ou « Semaine prochaine ».
  const totalBannerCount = useMemo(() => {
    const keys = new Set<string>();
    for (const sf of allScheduled) {
      if (sf.schedule.isExpired) continue;
      keys.add(merchantCanonicalKey(sf.flyer.merchant));
    }
    return keys.size;
  }, [allScheduled]);

  // Libellé de portée des pastilles de validité (4.D2) : leurs chiffres comptent la catégorie active.
  const categoryScopeLabel =
    category === "epicerie"
      ? "Épiceries QC"
      : category === "halal_special"
        ? "Halal & Marchés"
        : category === "favoris"
          ? "Favoris"
          : category === "pharmacie"
            ? "Pharmacies"
            : "Toutes les bannières";

  // Filter flyers by the chosen temporal mode, then group cleanly by canonical banner
  const merchantGroups = useMemo(() => {
    const map = new Map<string, MerchantGroup>();

    for (const sf of allScheduled) {
      if (sf.schedule.isExpired) continue;
      if (timingFilter === "active" && !sf.schedule.isActiveNow) continue;
      if (timingFilter === "upcoming" && !sf.schedule.isUpcoming) continue;

      const f = sf.flyer;
      const key = `name:${merchantCanonicalKey(f.merchant)}`;
      const low = f.merchant.toLowerCase();
      // Audit 11 déc. 2026 (I6) : par le nom (Flipp range Avril et Rachelle-Béry sous « Pharmacy »).
      const isPharmacy = isPharmacyBanner(f.merchant);
      const isHalalSpecialty = HALAL_OR_SPECIALTY_BANNERS.some((b) => low.includes(b));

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
          isHalalSpecialty,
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

    // Sort inside each banner: regular active weekly first -> flash -> next week -> thematic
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
  }, [allScheduled, timingFilter]);

  const displayedGroups = useMemo(() => {
    return merchantGroups
      .filter((g) => bannerInView(g.merchant))
      .sort((a, b) => {
        if (groupSort === "az") return a.merchant.localeCompare(b.merchant, "fr-CA");
        if (groupSort === "nouveaux") {
          const an = a.upcomingCount > 0 || a.hasNew ? 0 : 1;
          const bn = b.upcomingCount > 0 || b.hasNew ? 0 : 1;
          if (an !== bn) return an - bn;
          const latest = (g: MerchantGroup) =>
            Math.max(...g.scheduledFlyers.map((sf) => Date.parse(sf.flyer.validFrom) || 0));
          return latest(b) - latest(a);
        }
        const aFav = favKeys.has(merchantCanonicalKey(a.merchant)) ? 0 : 1;
        const bFav = favKeys.has(merchantCanonicalKey(b.merchant)) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        return (
          bannerRelevanceRank(a.merchant, a.isMajorQuebecGrocery) -
          bannerRelevanceRank(b.merchant, b.isMajorQuebecGrocery)
        );
      });
  }, [merchantGroups, bannerInView, favKeys, groupSort]);

  const handleGroupClick = (group: MerchantGroup) => {
    if (group.scheduledFlyers.length === 1) {
      onOpenFlyer(group.scheduledFlyers[0].flyer);
    } else {
      setPickingGroup(group);
    }
  };

  // Grouping inside the Multi-Flyer Picker modal
  const pickerSections = useMemo(() => {
    if (!pickingGroup) return null;
    const activeMain = pickingGroup.scheduledFlyers.filter(
      (sf) => sf.schedule.isActiveNow && (sf.schedule.kind === "regular_weekly" || sf.schedule.kind === "flash_short")
    );
    const upcoming = pickingGroup.scheduledFlyers.filter((sf) => sf.schedule.isUpcoming);
    const specials = pickingGroup.scheduledFlyers.filter(
      (sf) => sf.schedule.isActiveNow && sf.schedule.kind === "seasonal_catalog"
    );
    return { activeMain, upcoming, specials };
  }, [pickingGroup]);

  const isFreshMarket = designStyle === "fresh_market";
  const isLiquidGlass = designStyle === "liquid_glass";

  const marketAisles: Array<{ id: PromosAspectTab; emoji: string; label: string }> = [
    { id: "surprises", emoji: "✨", label: "Tout" },
    { id: "page1", emoji: "⭐", label: "Page 1" },
    { id: "proteines", emoji: "🥩", label: "Viandes" },
    { id: "fruits_legumes", emoji: "🥬", label: "Fruits & légumes" },
    { id: "essentiels", emoji: "🧈", label: "Laitier & essentiels" },
    { id: "boissons_collations", emoji: "🥤", label: "Boissons" },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Quick Search + Temporal Filter Pills (adapts structurally to designStyle) */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        {isFreshMarket ? (
          <div className="space-y-4" data-testid="fresh-market-hero">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A]">
                  Circulaires de la semaine
                </h1>
                <p className="text-xs sm:text-sm text-[#535C57] mt-0.5">
                  Ton marché du Québec · Secteur{" "}
                  <span className="font-mono font-bold text-[#114B3C]">{postalCode}</span>
                </p>
              </div>
              {onOpenSplitView && (
                <button
                  type="button"
                  onClick={onOpenSplitView}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] px-3.5 py-1.5 text-xs font-bold text-[#114B3C] hover:border-[#114B3C] transition cursor-pointer"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  Côte à côte
                </button>
              )}
            </div>

            {/* Airbnb / Instacart style Pill Search Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (quickProductQuery.trim()) {
                  onQuickSearch(quickProductQuery.trim());
                }
              }}
              className="flex items-center gap-2 rounded-full border border-[#D5CEC0] bg-white p-1.5 pl-3.5 sm:pl-4 shadow-sm focus-within:border-[#114B3C] focus-within:ring-2 focus-within:ring-[#114B3C]/15 transition"
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <Search className="h-4 w-4 text-[#7F8782] shrink-0" />
                <input
                  type="text"
                  value={quickProductQuery}
                  onChange={(e) => setQuickProductQuery(e.target.value)}
                  placeholder="Chercher beurre, poulet halal, fraises…"
                  className="w-full bg-transparent py-1.5 text-sm text-[#181C1A] placeholder:text-[#7F8782] focus:outline-none min-w-0"
                />
              </div>
              <span className="hidden md:inline-flex items-center rounded-full bg-[#F4F1EA] px-3 py-1.5 font-mono text-xs font-bold text-[#535C57] shrink-0">
                {postalCode}
              </span>
              <button
                type="submit"
                className="rounded-full bg-[#114B3C] px-4 sm:px-5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#0C392D] transition shrink-0 cursor-pointer"
              >
                Comparer
              </button>
            </form>

            {/* Visual Aisle Ribbon -> opens Aubaines directly on that aisle */}
            {onSelectAisle && (
              <nav
                className="flex items-center gap-2 overflow-x-auto qc-no-scrollbar pb-0.5 -mx-1 px-1"
                aria-label="Accès rapide par rayon"
              >
                {marketAisles.map((aisle, idx) => (
                  <button
                    key={aisle.id}
                    type="button"
                    onClick={() => onSelectAisle(aisle.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                      idx === 0
                        ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                        : "bg-[#F4F1EA] text-[#181C1A] border border-transparent hover:border-[#114B3C]"
                    }`}
                  >
                    <span aria-hidden="true">{aisle.emoji}</span>
                    <span>{aisle.label}</span>
                  </button>
                ))}
              </nav>
            )}
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A]">
                Bannières &amp; Circulaires —{" "}
                <span className="text-[#114B3C] font-mono">{postalCode}</span>
              </h1>
              <p className="text-xs sm:text-sm text-[#535C57] mt-1">
                Repère d&apos;un coup d&apos;œil ce qui est <strong>en cours maintenant</strong> vs{" "}
                <strong>la semaine prochaine</strong>, puis ouvre le circulaire en studio plein écran.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (quickProductQuery.trim()) {
                  onQuickSearch(quickProductQuery.trim());
                }
              }}
              className="flex items-center gap-2 w-full lg:w-[400px]"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-[#7F8782]" />
                <input
                  type="text"
                  value={quickProductQuery}
                  onChange={(e) => setQuickProductQuery(e.target.value)}
                  placeholder="Comparer un produit (ex. Red Bull, poulet halal, beurre)…"
                  className={`w-full ${
                    isLiquidGlass ? "rounded-full pl-10 pr-4" : "rounded-xl pl-9 pr-3"
                  } border border-[#D5CEC0] bg-[#FAF8F4] py-2 text-sm text-[#181C1A] placeholder:text-[#7F8782] focus:border-[#114B3C] focus:bg-white focus:outline-none`}
                />
              </div>
              <button
                type="submit"
                className={`${
                  isLiquidGlass ? "rounded-full px-5" : "rounded-xl px-4"
                } bg-[#114B3C] py-2 text-sm font-bold text-white hover:bg-[#0C392D] transition shrink-0 cursor-pointer`}
              >
                Comparer
              </button>
            </form>
          </div>
        )}

        {/* V4 Temporal Bar: En cours | Semaine prochaine | Tous */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#EFEAE0] bg-[#FAF8F4] px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#7F8782] mr-1">
              Validité :
            </span>
            {/* Audit 16 déc. 2026 (4.D2) : la portée des chiffres est écrite à côté d'eux. */}
            <span className="text-[11px] font-semibold text-[#535C57] mr-1">
              dans {categoryScopeLabel}
            </span>
            {(
              [
                {
                  id: "active",
                  label: "🟢 En cours maintenant",
                  count: timingCounts.active,
                  activeClass: "bg-[#114B3C] text-white border-[#114B3C]",
                },
                {
                  id: "upcoming",
                  label: "🟣 Semaine prochaine",
                  count: timingCounts.upcoming,
                  activeClass: "bg-[#6D28D9] text-white border-[#6D28D9]",
                },
                {
                  id: "all",
                  label: "📋 Tous les circulaires",
                  count: timingCounts.all,
                  activeClass: "bg-[#181C1A] text-white border-[#181C1A]",
                },
              ] as Array<{
                id: OfferTimingFilter;
                label: string;
                count: number;
                activeClass: string;
              }>
            ).map((pill) => {
              const active = timingFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTimingFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    active
                      ? `${pill.activeClass} shadow-xs`
                      : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C] hover:text-[#181C1A]"
                  }`}
                >
                  <span>{pill.label}</span>
                  {!(loading && allScheduled.length === 0) && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                        active ? "bg-white/20 text-white" : "bg-[#F4F1EA] text-[#535C57]"
                      }`}
                    >
                      {pill.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-[#535C57] hidden sm:inline">
            {timingFilter === "active"
              ? "Seuls les circulaires valides aujourd'hui sont affichés."
              : timingFilter === "upcoming"
                ? "Prépare ta liste d'avance avec les circulaires à venir (selon les dates des circulaires)."
                : "Circulaire régulier mis de l'avant + avant-premières clairement identifiées."}
          </span>
        </div>

        {/* Category Tabs + Store Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "epicerie", label: "Épiceries QC" },
                { id: "halal_special", label: "Halal & Marchés" },
                { id: "favoris", label: `Favoris (${favoriteMerchants.length})` },
                { id: "pharmacie", label: "Pharmacies" },
                {
                  id: "tous",
                  // Audit 16 déc. 2026 (4.D2 + 5.D7) : total indépendant de la pastille de
                  // validité, et « 1 bannière » au singulier quand il n'y en a qu'une.
                  label:
                    loading && totalBannerCount === 0
                      ? "Toutes (…)"
                      : `Toutes (${totalBannerCount} bannière${totalBannerCount > 1 ? "s" : ""})`,
                },
              ] as Array<{ id: CategoryTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  category === tab.id
                    ? "bg-[#114B3C] text-white"
                    : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            {onOpenSplitView && flyers.length >= 2 && (
              <button
                type="button"
                onClick={onOpenSplitView}
                className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C]/30 bg-[#F3FAF7] px-3 py-1.5 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                title="Comparer 2 circulaires côte à côte sur grand écran"
              >
                <Columns2 className="h-3.5 w-3.5" />
                Comparer 2 circulaires
              </button>
            )}
            <select
              value={groupSort}
              onChange={(e) => setGroupSort(e.target.value as "pertinence" | "az" | "nouveaux")}
              aria-label="Trier les bannières"
              className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="pertinence">Tri : Pertinence</option>
              <option value="az">Tri : A–Z</option>
              <option value="nouveaux">Tri : Nouveaux d&apos;abord</option>
            </select>
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              aria-label="Filtrer les bannières par nom"
              placeholder="Filtrer bannière…"
              className="w-32 sm:w-40 min-w-0 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3 py-1.5 text-xs font-semibold text-[#535C57] hover:bg-[#F7F5F0] hover:text-[#181C1A] cursor-pointer"
              title="Vérifier les nouveaux circulaires"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualiser
            </button>
          </div>
        </div>
      </div>

      {/* HD Company Logo Cards Grid */}
      {loading && merchantGroups.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="qc-card p-4 space-y-3 animate-pulse bg-white">
              <div className="h-24 rounded-xl bg-[#EFEAE0]" />
              <div className="h-4 w-2/3 rounded bg-[#EFEAE0]" />
              <div className="h-3 w-1/2 rounded bg-[#EFEAE0]" />
            </div>
          ))}
        </div>
      ) : displayedGroups.length === 0 ? (
        <div className="qc-card p-10 text-center space-y-2.5 bg-white">
          <Store className="h-8 w-8 mx-auto text-[#7F8782]" />
          <p className="font-bold text-[#181C1A]">Aucune bannière dans cette vue</p>
          <p className="text-xs text-[#535C57]">
            {timingFilter === "upcoming"
              ? "Aucune avant-première n'est encore publiée pour cette catégorie — les circulaires de la semaine prochaine apparaissent habituellement du mardi au mercredi."
              : category === "favoris"
                ? "Clique sur le cœur d'une bannière (ex. Maxi, IGA, Super C, Metro, Adonis) pour l'épingler ici."
                : "Essaie un autre filtre ou clique sur « Tous les circulaires »."}
          </p>
          {(timingFilter !== "all" || category !== "tous") && (
            <button
              type="button"
              onClick={() => {
                setTimingFilter("all");
                setCategory("tous");
                setFilterText("");
              }}
              className="mt-1 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Afficher toutes les bannières
            </button>
          )}
        </div>
      ) : gridStyle === "list" ? (
        <div
          className={
            density === "compact"
              ? "space-y-1.5"
              : density === "comfortable"
                ? "space-y-3"
                : "space-y-2"
          }
        >
          {displayedGroups.map((group) => {
            const isFav = favKeys.has(merchantCanonicalKey(group.merchant));
            const count = group.scheduledFlyers.length;
            const sched = group.primary.schedule;
            return (
              <div
                key={group.key}
                onClick={() => handleGroupClick(group)}
                className={`qc-card qc-card-interactive group flex items-center gap-3 sm:gap-4 cursor-pointer bg-white ${
                  density === "compact" ? "px-3 py-2" : "px-3.5 sm:px-4 py-3"
                }`}
              >
                {/* Crisp Logo Stage */}
                <div className="qc-keep-light flex h-12 w-20 sm:h-14 sm:w-24 shrink-0 items-center justify-center rounded-xl border border-[#EFEAE0] bg-white p-2">
                  {group.merchantLogo && !failedLogos.has(group.merchantLogo) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={group.merchantLogo}
                      onError={() => markLogoFailed(group.merchantLogo)}
                      alt={`Logo ${group.merchant}`}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-sm font-black text-[#114B3C]">
                      {group.merchant.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A] truncate">
                      {group.merchant}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${schedulePillStyle(sched)}`}
                    >
                      {sched.timingBadge}
                    </span>
                    {group.upcomingCount > 0 && !sched.isUpcoming && (
                      <span className="inline-flex items-center rounded-full bg-[#F3EEFF] border border-[#D7C4FF] px-2 py-0.5 text-[10px] font-extrabold text-[#6D28D9]">
                        🟣 + Sem. prochaine
                      </span>
                    )}
                    {count > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                        <Layers className="h-2.5 w-2.5" />
                        {count} cahiers
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#535C57]">
                    <span className="truncate font-medium">
                      {sched.kindLabel}
                      {count > 1 ? ` (+${count - 1} autre${count > 2 ? "s" : ""})` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7F8782] shrink-0">
                      <Calendar className="h-3 w-3" />
                      {sched.dateRangeFr}
                      {/* Audit 16 déc. 2026 (reste Zone B, 5.B3) : dates estimées (Costco). */}
                      {group.primary.flyer.datesEstimated && (
                        <span className="rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[9px] font-extrabold text-[#8F5D0B]">
                          dates estimées
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteMerchant(group.primary.flyer);
                    }}
                    className={`rounded-full p-1.5 border transition cursor-pointer ${
                      isFav
                        ? "border-[#D94E28] bg-[#D94E28] text-white"
                        : "border-[#E5DFD3] bg-white text-[#7F8782] hover:border-[#D94E28] hover:text-[#D94E28]"
                    }`}
                    aria-label={`Favori ${group.merchant}`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isFav ? "fill-current" : ""}`} />
                  </button>
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-xl bg-[#E6F2EE] px-3 py-1.5 text-xs font-bold text-[#114B3C] group-hover:bg-[#114B3C] group-hover:text-white transition">
                    Ouvrir
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className={`grid ${
            gridStyle === "compact"
              ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
              : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          } ${
            density === "compact"
              ? "gap-2.5"
              : density === "comfortable"
                ? "gap-4 sm:gap-5"
                : "gap-3.5 sm:gap-4"
          }`}
        >
          {displayedGroups.map((group) => {
            const isFav = favKeys.has(merchantCanonicalKey(group.merchant));
            const count = group.scheduledFlyers.length;
            const isCompactCard = gridStyle === "compact";
            const sched = group.primary.schedule;
            return (
              <div
                key={group.key}
                onClick={() => handleGroupClick(group)}
                className="qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white"
              >
                {/* Clean HD Logo Showcase Stage (protected white bg for crisp logos in dark mode) */}
                <div
                  className={`qc-keep-light relative flex w-full items-center justify-center bg-gradient-to-b from-white to-[#FAF8F4] border-b border-[#EFEAE0] ${
                    isCompactCard ? "h-28 px-4 pt-8 pb-2" : "h-36 px-6 pt-9 pb-3"
                  }`}
                >
                  {group.merchantLogo && !failedLogos.has(group.merchantLogo) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={group.merchantLogo}
                      onError={() => markLogoFailed(group.merchantLogo)}
                      alt={`Logo ${group.merchant}`}
                      loading="lazy"
                      className={`h-full w-full ${
                        isCompactCard ? "max-h-14 max-w-[120px]" : "max-h-20 max-w-[150px]"
                      } object-contain transition duration-200 group-hover:scale-105`}
                    />
                  ) : (
                    <div
                      className={`flex items-center justify-center rounded-2xl bg-[#E6F2EE] font-black text-[#114B3C] ${
                        isCompactCard ? "h-12 w-12 text-base" : "h-16 w-16 text-xl"
                      }`}
                    >
                      {group.merchant.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  {/* Top-left Clear Temporal Countdown Badge */}
                  <div className="absolute top-2 left-2 flex flex-col items-start gap-1 max-w-[74%]">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-xs truncate max-w-full ${cardOverlayBadgeStyle(sched)}`}
                    >
                      {sched.timingBadge}
                    </span>
                    {group.upcomingCount > 0 && !sched.isUpcoming && (
                      <span className="inline-flex items-center rounded-full bg-[#6D28D9] px-2 py-0.5 text-[9px] font-extrabold text-white shadow-xs">
                        🟣 + Sem. prochaine
                      </span>
                    )}
                  </div>

                  {/* Favorite Heart */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteMerchant(group.primary.flyer);
                    }}
                    className={`absolute top-2 right-2 rounded-full p-1.5 border transition cursor-pointer ${
                      isFav
                        ? "border-[#D94E28] bg-[#D94E28] text-white"
                        : "border-[#E5DFD3] bg-white text-[#7F8782] hover:border-[#D94E28] hover:text-[#D94E28]"
                    }`}
                    aria-label={`Favori ${group.merchant}`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isFav ? "fill-current" : ""}`} />
                  </button>
                </div>

                {/* Company Info Footer */}
                <div
                  className={`flex flex-col gap-1.5 flex-1 ${
                    isCompactCard ? "p-2.5" : "p-3.5"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2
                      className={`font-extrabold text-[#181C1A] truncate ${
                        isCompactCard ? "text-xs sm:text-sm" : "text-sm sm:text-base"
                      }`}
                    >
                      {group.merchant}
                    </h2>
                    {count > 1 && (
                      <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                        <Layers className="h-2.5 w-2.5" />
                        {count}
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] font-semibold text-[#535C57] truncate">
                    {sched.kindLabel}
                  </div>

                  <div className="mt-auto pt-1.5 flex items-center justify-between gap-1 text-[11px] font-medium text-[#7F8782]">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Calendar className="h-3 w-3 shrink-0" />
                      {sched.dateRangeFr}
                      {/* Audit 16 déc. 2026 (reste Zone B, 5.B3) : dates estimées (Costco). */}
                      {group.primary.flyer.datesEstimated && (
                        <span className="rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[9px] font-extrabold text-[#8F5D0B]">
                          dates estimées
                        </span>
                      )}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#114B3C] opacity-0 group-hover:opacity-100 transition" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-Flyer Picker Modal — Grouped cleanly into En cours / Semaine prochaine / Cahiers spéciaux */}
      {pickingGroup && pickerSections && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPickingGroup(null)}
        >
          <div
            className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header with HD company logo */}
            <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-5 py-4 sticky top-0 z-10">
              <div className="flex items-center gap-3 min-w-0">
                {pickingGroup.merchantLogo && !failedLogos.has(pickingGroup.merchantLogo) && (
                  <div className="qc-keep-light h-11 w-16 rounded-xl border border-[#EFEAE0] bg-white p-1.5 flex items-center justify-center shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      loading="lazy"
                      decoding="async"
                      src={pickingGroup.merchantLogo}
                      onError={() => markLogoFailed(pickingGroup.merchantLogo)}
                      alt={pickingGroup.merchant}
                      className="h-full w-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-extrabold text-base sm:text-lg text-[#181C1A] truncate">
                    {pickingGroup.merchant}
                  </h2>
                  <p className="text-xs text-[#535C57]">
                    {pickingGroup.scheduledFlyers.length} circulaires classés par validité
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPickingGroup(null)}
                className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Grouped Circular Sections */}
            <div className="p-4 sm:p-5 space-y-5">
              {(
                [
                  {
                    id: "active",
                    heading: "🟢 En cours maintenant",
                    sub: "Offres valides en magasin aujourd'hui",
                    items: pickerSections.activeMain,
                  },
                  {
                    id: "upcoming",
                    heading: "🟣 Semaine prochaine (à venir)",
                    sub: "Prépare ta liste d'avance avant l'entrée en vigueur",
                    items: pickerSections.upcoming,
                  },
                  {
                    id: "specials",
                    heading: "📖 Cahiers spéciaux & catalogues",
                    sub: "Promotions thématiques de plus longue durée",
                    items: pickerSections.specials,
                  },
                ] as const
              )
                .filter((sec) => sec.items.length > 0)
                .map((sec) => (
                  <div key={sec.id} className="space-y-2.5">
                    <div>
                      <div className="text-xs font-black uppercase tracking-wide text-[#181C1A]">
                        {sec.heading}
                      </div>
                      <div className="text-[11px] text-[#7F8782]">{sec.sub}</div>
                    </div>

                    <div className="space-y-2.5">
                      {sec.items.map(({ flyer: f, schedule }) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setPickingGroup(null);
                            onOpenFlyer(f);
                          }}
                          className="w-full text-left qc-card qc-card-interactive p-4 bg-white flex items-center justify-between gap-4 cursor-pointer"
                        >
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${schedulePillStyle(schedule)}`}
                              >
                                {schedule.kindLabel}
                              </span>
                              <span className="inline-flex items-center rounded-full bg-[#FAF8F4] border border-[#E5DFD3] px-2 py-0.5 text-[10px] font-extrabold text-[#535C57]">
                                {schedule.timingBadge}
                              </span>
                              {/* Audit 16 déc. 2026 (5.D6) : différenciateur unique — deux
                                  circulaires même type/titre/dates restent distinguables. */}
                              <span className="inline-flex items-center rounded-full bg-[#FAF8F4] border border-[#E5DFD3] px-2 py-0.5 text-[10px] font-extrabold text-[#535C57]">
                                Circulaire nº {f.id}
                              </span>
                            </div>

                            <div className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                              {formatQuebecFlyerTitle(f.name)}
                            </div>

                            <p className="text-xs text-[#535C57]">{schedule.kindExplanation}</p>

                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#114B3C]">
                              <Calendar className="h-3.5 w-3.5" />
                              Valide : {schedule.dateRangeFr} ({schedule.durationDays} j)
                              {/* Audit 16 déc. 2026 (reste Zone B, 5.B3) : période non fournie
                                  par la source (Costco) — les dates sont estimées. */}
                              {f.datesEstimated && (
                                <span className="rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8F5D0B]">
                                  dates estimées
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white">
                            Ouvrir
                            <ArrowRight className="h-3.5 w-3.5" />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
