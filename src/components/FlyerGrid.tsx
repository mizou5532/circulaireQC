"use client";

import { merchantCanonicalKey } from "@/lib/product-matcher";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Calendar,
  Clock,
  Columns2,
  Heart,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import type { DensityId, FlyerGridStyleId } from "@/lib/appearance";
import type { FavoriteMerchant, FlyerSummary } from "@/lib/types";

interface FlyerGridProps {
  flyers: FlyerSummary[];
  loading: boolean;
  postalCode: string;
  favoriteMerchants: FavoriteMerchant[];
  gridStyle?: FlyerGridStyleId;
  density?: DensityId;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onRefresh: () => void;
  onQuickSearch: (query: string) => void;
  onOpenSplitView?: () => void;
}

type CategoryTab =
  | "epicerie"
  | "halal_special"
  | "avant_premiere"
  | "preview_only"
  | "favoris"
  | "pharmacie"
  | "tous";

interface MerchantGroup {
  key: string;
  merchantId: number;
  merchant: string;
  merchantLogo: string | null;
  flyers: FlyerSummary[];
  primaryFlyer: FlyerSummary;
  hasPreview: boolean;
  hasNew: boolean;
  hasEndingSoon: boolean;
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

function formatRangeFr(from: string, to: string): string {
  const f = new Date(from);
  const t = new Date(to);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return "";
  const fmt = (d: Date) => d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
  return `${fmt(f)} – ${fmt(t)}`;
}

function getFlyerDurationDays(flyer: FlyerSummary): number {
  const f = Date.parse(flyer.validFrom);
  const t = Date.parse(flyer.validTo);
  if (Number.isNaN(f) || Number.isNaN(t) || t < f) return 7;
  return Math.max(1, Math.round((t - f) / 86400000));
}

function describeFlyerKind(flyer: FlyerSummary, indexInGroup: number): {
  badge: string;
  explanation: string;
  tone: "primary" | "preview" | "seasonal" | "short";
} {
  const days = getFlyerDurationDays(flyer);
  const lowName = flyer.name.toLowerCase();

  if (flyer.status === "preview") {
    return {
      badge: "Avant-première (à venir)",
      explanation: `Valide ${days} jours — disponible en avance avant l'entrée en vigueur.`,
      tone: "preview",
    };
  }
  if (days <= 4) {
    return {
      badge: `Spécial court (${days} j)`,
      explanation: "Offre éclair ou rabais fin de semaine à durée limitée.",
      tone: "short",
    };
  }
  if (
    days >= 12 ||
    /dessert|fête|fete|recevoir|noël|noel|holiday|insider|saison|catalogue|beauté/.test(lowName)
  ) {
    return {
      badge: `Catalogue thématique (${days} j)`,
      explanation: "Cahier spécial / saisonnier valable plus longtemps que le circulaire hebdo.",
      tone: "seasonal",
    };
  }
  return {
    badge: indexInGroup === 0 ? "Circulaire hebdomadaire principal" : `Circulaire hebdo (${days} j)`,
    explanation: `Offres régulières de la semaine (${days} jours).`,
    tone: "primary",
  };
}

export function FlyerGrid({
  flyers,
  loading,
  postalCode,
  favoriteMerchants,
  gridStyle = "cards",
  density = "standard",
  onOpenFlyer,
  onToggleFavoriteMerchant,
  onRefresh,
  onQuickSearch,
  onOpenSplitView,
}: FlyerGridProps) {
  const [category, setCategory] = useState<CategoryTab>("epicerie");
  // V3.5 (P1-14) : tri explicite des bannières
  const [groupSort, setGroupSort] = useState<"pertinence" | "az" | "nouveaux">("pertinence");
  const [filterText, setFilterText] = useState("");
  const [quickProductQuery, setQuickProductQuery] = useState("");
  const [pickingGroup, setPickingGroup] = useState<MerchantGroup | null>(null);

  // V3.5 (P1-7) : favoris et regroupement par bannière CANONIQUE (Costco Flipp vs 990000001)
  const favKeys = useMemo(
    () => new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName))),
    [favoriteMerchants]
  );

  // Group all flyers cleanly by company / banner
  const merchantGroups = useMemo(() => {
    const map = new Map<string, MerchantGroup>();

    for (const f of flyers) {
      const key = `name:${merchantCanonicalKey(f.merchant)}`;
      const low = f.merchant.toLowerCase();
      const isPharmacy =
        f.categories.some((c) => c.toLowerCase().includes("pharm")) ||
        ["jean coutu", "pharmaprix", "brunet", "familiprix"].some((b) => low.includes(b));
      const isHalalSpecialty = HALAL_OR_SPECIALTY_BANNERS.some((b) => low.includes(b));

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          merchantId: f.merchantId,
          merchant: f.merchant,
          merchantLogo: f.merchantLogo,
          flyers: [f],
          primaryFlyer: f,
          hasPreview: f.status === "preview",
          hasNew: f.status === "new",
          hasEndingSoon: f.status === "ending_soon",
          isMajorQuebecGrocery: f.isMajorQuebecGrocery,
          isPharmacy,
          isHalalSpecialty,
        });
      } else {
        existing.flyers.push(f);
        if (!existing.merchantLogo && f.merchantLogo) existing.merchantLogo = f.merchantLogo;
        if (f.status === "preview") existing.hasPreview = true;
        if (f.status === "new") existing.hasNew = true;
        if (f.status === "ending_soon") existing.hasEndingSoon = true;
        if (f.isMajorQuebecGrocery) existing.isMajorQuebecGrocery = true;
        if (isPharmacy) existing.isPharmacy = true;
      }
    }

    // Inside each group, sort weekly main circular first, then preview, then seasonal
    for (const g of map.values()) {
      g.flyers.sort((a, b) => {
        const da = getFlyerDurationDays(a);
        const db = getFlyerDurationDays(b);
        const aWeekly = da >= 5 && da <= 9 ? 0 : 1;
        const bWeekly = db >= 5 && db <= 9 ? 0 : 1;
        if (aWeekly !== bWeekly) return aWeekly - bWeekly;
        return a.name.localeCompare(b.name, "fr-CA");
      });
      g.primaryFlyer = g.flyers[0];
    }

    return Array.from(map.values());
  }, [flyers]);

  const previewGroupCount = useMemo(
    () => merchantGroups.filter((g) => g.hasPreview || g.hasNew).length,
    [merchantGroups]
  );
  // V3.6 (QA 11) : filtre dédié « En avant-première » (circulaires de la semaine prochaine seulement)
  const previewOnlyCount = useMemo(
    () => merchantGroups.filter((g) => g.hasPreview).length,
    [merchantGroups]
  );

  const displayedGroups = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return merchantGroups
      .filter((g) => {
        if (category === "epicerie" && !g.isMajorQuebecGrocery) return false;
        if (category === "halal_special" && !g.isHalalSpecialty) return false;
        if (category === "favoris" && !favKeys.has(merchantCanonicalKey(g.merchant))) return false;
        if (category === "avant_premiere" && !g.hasPreview && !g.hasNew) return false;
        if (category === "preview_only" && !g.hasPreview) return false;
        if (category === "pharmacie" && !g.isPharmacy) return false;
        if (q) {
          return (
            g.merchant.toLowerCase().includes(q) ||
            g.flyers.some((f) => f.name.toLowerCase().includes(q))
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (groupSort === "az") return a.merchant.localeCompare(b.merchant, "fr-CA");
        if (groupSort === "nouveaux") {
          const an = a.hasPreview || a.hasNew ? 0 : 1;
          const bn = b.hasPreview || b.hasNew ? 0 : 1;
          if (an !== bn) return an - bn;
          const latest = (g: MerchantGroup) =>
            Math.max(...g.flyers.map((f) => Date.parse(f.validFrom) || 0));
          return latest(b) - latest(a);
        }
        const aFav = favKeys.has(merchantCanonicalKey(a.merchant)) ? 0 : 1;
        const bFav = favKeys.has(merchantCanonicalKey(b.merchant)) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        return 0;
      });
  }, [merchantGroups, category, filterText, favKeys, groupSort]);

  const handleGroupClick = (group: MerchantGroup) => {
    if (group.flyers.length === 1) {
      onOpenFlyer(group.flyers[0]);
    } else {
      setPickingGroup(group);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact editorial search & quick-compare header */}
      <div className="qc-card p-4 sm:p-5 bg-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A]">
              Bannières & Circulaires —{" "}
              <span className="text-[#114B3C] font-mono">{postalCode}</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#535C57] mt-1">
              Choisis une compagnie pour consulter son circulaire en <strong>plein écran</strong>{" "}
              (ou sélectionne lequel ouvrir si la bannière en propose plusieurs).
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
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#7F8782]" />
              <input
                type="text"
                value={quickProductQuery}
                onChange={(e) => setQuickProductQuery(e.target.value)}
                placeholder="Comparer un produit (ex. poulet halal, beurre, café)…"
                className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2 pl-9 pr-3 text-sm text-[#181C1A] placeholder:text-[#7F8782] focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#114B3C] px-4 py-2 text-sm font-bold text-white hover:bg-[#0C392D] transition shrink-0 cursor-pointer"
            >
              Comparer
            </button>
          </form>
        </div>

        {/* Category Tabs + Store Filter */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EFEAE0]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "epicerie", label: "Épiceries QC" },
                { id: "halal_special", label: "Halal & Marchés" },
                // V3.5 (A13 / P1-11) : jamais de « (0) » trompeur pendant le chargement ;
                // « Toutes » précise bannières vs circulaires.
                {
                  id: "avant_premiere",
                  label: loading && merchantGroups.length === 0 ? "Nouveaux (…)" : `Nouveaux (${previewGroupCount})`,
                },
                {
                  id: "preview_only",
                  label:
                    loading && merchantGroups.length === 0
                      ? "En avant-première (…)"
                      : `En avant-première (${previewOnlyCount})`,
                },
                { id: "favoris", label: `Favoris (${favoriteMerchants.length})` },
                { id: "pharmacie", label: "Pharmacies" },
                {
                  id: "tous",
                  label:
                    loading && merchantGroups.length === 0
                      ? "Toutes (…)"
                      : `Toutes (${merchantGroups.length} bannières · ${flyers.length} circulaires)`,
                },
              ] as Array<{ id: CategoryTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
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
        <div className="qc-card p-10 text-center space-y-2 bg-white">
          <Store className="h-8 w-8 mx-auto text-[#7F8782]" />
          <p className="font-bold text-[#181C1A]">Aucune bannière dans cette vue</p>
          <p className="text-xs text-[#535C57]">
            {category === "favoris"
              ? "Clique sur le cœur d'une bannière (ex. Maxi, IGA, Super C, Metro, Adonis) pour l'épingler ici."
              : "Essaie un autre filtre ou clique sur « Toutes »."}
          </p>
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
            const count = group.flyers.length;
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
                  {group.merchantLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={group.merchantLogo}
                      alt={`Logo ${group.merchant}`}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain"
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
                    {group.hasPreview && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#B87A14] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        <Sparkles className="h-2.5 w-2.5" />
                        Avant-première
                      </span>
                    )}
                    {!group.hasPreview && group.hasNew && (
                      <span className="inline-flex items-center rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        Nouveau
                      </span>
                    )}
                    {!group.hasPreview && !group.hasNew && group.hasEndingSoon && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#D94E28] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        <Clock className="h-2.5 w-2.5" />
                        Finit bientôt
                      </span>
                    )}
                    {count > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                        <Layers className="h-2.5 w-2.5" />
                        {count} circulaires
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#535C57]">
                    <span className="truncate">
                      {count > 1
                        ? `${count} cahiers disponibles — choisir`
                        : group.primaryFlyer.name}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7F8782] shrink-0">
                      <Calendar className="h-3 w-3" />
                      {formatRangeFr(group.primaryFlyer.validFrom, group.primaryFlyer.validTo)}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteMerchant(group.primaryFlyer);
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
            const count = group.flyers.length;
            const isCompactCard = gridStyle === "compact";
            return (
              <div
                key={group.key}
                onClick={() => handleGroupClick(group)}
                className="qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white"
              >
                {/* Clean HD Logo Showcase Stage (protected white bg for crisp logos in dark mode) */}
                <div
                  className={`qc-keep-light relative flex w-full items-center justify-center bg-gradient-to-b from-white to-[#FAF8F4] border-b border-[#EFEAE0] ${
                    isCompactCard ? "h-24 px-4 py-3" : "h-32 px-6 py-5"
                  }`}
                >
                  {group.merchantLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={group.merchantLogo}
                      alt={`Logo ${group.merchant}`}
                      loading="lazy"
                      className={`${
                        isCompactCard ? "max-h-14 max-w-[110px]" : "max-h-20 max-w-[140px]"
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

                  {/* Top-left Status Badge */}
                  <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                    {group.hasPreview && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#B87A14] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        <Sparkles className="h-2.5 w-2.5" />
                        Avant-première
                      </span>
                    )}
                    {!group.hasPreview && group.hasNew && (
                      <span className="inline-flex items-center rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        Nouveau
                      </span>
                    )}
                    {!group.hasPreview && !group.hasNew && group.hasEndingSoon && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#D94E28] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        <Clock className="h-2.5 w-2.5" />
                        Finit bientôt
                      </span>
                    )}
                  </div>

                  {/* Favorite Heart */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteMerchant(group.primaryFlyer);
                    }}
                    className={`absolute top-2.5 right-2.5 rounded-full p-1.5 border transition cursor-pointer ${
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

                  <div className="text-[11px] text-[#535C57] truncate">
                    {count > 1
                      ? `${count} circulaires disponibles — choisir`
                      : group.primaryFlyer.name}
                  </div>

                  <div className="mt-auto pt-1.5 flex items-center justify-between gap-1 text-[11px] font-medium text-[#7F8782]">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Calendar className="h-3 w-3 shrink-0" />
                      {formatRangeFr(group.primaryFlyer.validFrom, group.primaryFlyer.validTo)}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#114B3C] opacity-0 group-hover:opacity-100 transition" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-Flyer Picker Modal (when a company has 2+ flyers) */}
      {pickingGroup && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPickingGroup(null)}
        >
          <div
            className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header with HD company logo */}
            <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                {pickingGroup.merchantLogo && (
                  <div className="h-11 w-16 rounded-xl border border-[#EFEAE0] bg-white p-1.5 flex items-center justify-center shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={pickingGroup.merchantLogo}
                      alt={pickingGroup.merchant}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-extrabold text-base sm:text-lg text-[#181C1A] truncate">
                    {pickingGroup.merchant}
                  </h2>
                  <p className="text-xs text-[#535C57]">
                    {pickingGroup.flyers.length} circulaires disponibles — choisis lequel consulter
                  </p>
                </div>
              </div>

              <button
                onClick={() => setPickingGroup(null)}
                className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* List of circulars with clear explanation of differences */}
            <div className="p-4 sm:p-5 space-y-3">
              {pickingGroup.flyers.map((f, idx) => {
                const info = describeFlyerKind(f, idx);
                const badgeStyle =
                  info.tone === "preview"
                    ? "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]"
                    : info.tone === "short"
                      ? "bg-[#FCECE7] text-[#D94E28] border-[#F2C3B5]"
                      : info.tone === "seasonal"
                        ? "bg-[#EFEAE0] text-[#535C57] border-[#D5CEC0]"
                        : "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";

                return (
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
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badgeStyle}`}
                      >
                        {info.badge}
                      </span>

                      <div className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                        {formatQuebecFlyerTitle(f.name)}
                      </div>

                      <p className="text-xs text-[#535C57]">{info.explanation}</p>

                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#114B3C]">
                        <Calendar className="h-3.5 w-3.5" />
                        Valide : {formatRangeFr(f.validFrom, f.validTo)}
                      </div>
                    </div>

                    <div className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white">
                      Ouvrir
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
