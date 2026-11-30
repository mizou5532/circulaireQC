"use client";

import { useMemo, useState } from "react";
import {
  Calendar,
  Clock,
  Heart,
  RefreshCw,
  Search,
  Sparkles,
  Store,
} from "lucide-react";
import type { FavoriteMerchant, FlyerSummary } from "@/lib/types";

interface FlyerGridProps {
  flyers: FlyerSummary[];
  loading: boolean;
  postalCode: string;
  favoriteMerchants: FavoriteMerchant[];
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onRefresh: () => void;
  onQuickSearch: (query: string) => void;
}

type CategoryTab = "epicerie" | "favoris" | "avant_premiere" | "pharmacie" | "tous";

function formatRangeFr(from: string, to: string): string {
  const f = new Date(from);
  const t = new Date(to);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return "";
  const fmt = (d: Date) => d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
  return `${fmt(f)} – ${fmt(t)}`;
}

export function FlyerGrid({
  flyers,
  loading,
  postalCode,
  favoriteMerchants,
  onOpenFlyer,
  onToggleFavoriteMerchant,
  onRefresh,
  onQuickSearch,
}: FlyerGridProps) {
  const [category, setCategory] = useState<CategoryTab>("epicerie");
  const [filterText, setFilterText] = useState("");
  const [quickProductQuery, setQuickProductQuery] = useState("");

  const favIds = useMemo(
    () => new Set(favoriteMerchants.map((m) => m.merchantId)),
    [favoriteMerchants]
  );

  const previewCount = useMemo(
    () => flyers.filter((f) => f.status === "preview" || f.status === "new").length,
    [flyers]
  );

  const displayedFlyers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return flyers
      .filter((f) => {
        if (category === "epicerie" && !f.isMajorQuebecGrocery) return false;
        if (category === "favoris" && !favIds.has(f.merchantId)) return false;
        if (category === "avant_premiere" && f.status !== "preview" && f.status !== "new") {
          return false;
        }
        if (
          category === "pharmacie" &&
          !f.categories.some((c) => c.toLowerCase().includes("pharm")) &&
          !["jean coutu", "pharmaprix", "brunet", "familiprix"].some((b) =>
            f.merchant.toLowerCase().includes(b)
          )
        ) {
          return false;
        }
        if (q) {
          return (
            f.merchant.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const aFav = favIds.has(a.merchantId) ? 0 : 1;
        const bFav = favIds.has(b.merchantId) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        return 0;
      });
  }, [flyers, category, filterText, favIds]);

  return (
    <div className="space-y-5">
      {/* Compact editorial search & quick-compare header */}
      <div className="qc-card p-4 sm:p-5 bg-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A]">
              Circulaires du Québec — <span className="text-[#114B3C] font-mono">{postalCode}</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#535C57] mt-1">
              Clique sur un circulaire pour l&apos;ouvrir en <strong>plein écran</strong> ou cherche
              un produit pour comparer tous les magasins et son historique de prix.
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
                placeholder="Comparer un produit (ex. beurre, poulet, café)…"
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
                {
                  id: "avant_premiere",
                  label: `Nouveaux & Avant-première (${previewCount})`,
                },
                { id: "favoris", label: `Mes favoris (${favoriteMerchants.length})` },
                { id: "pharmacie", label: "Pharmacies" },
                { id: "tous", label: `Tous (${flyers.length})` },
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

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrer bannière…"
              className="w-40 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs focus:border-[#114B3C] focus:bg-white focus:outline-none"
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

      {/* Flyer Cards Grid */}
      {loading && flyers.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="qc-card p-3 space-y-3 animate-pulse">
              <div className="aspect-[3/4] rounded-xl bg-[#EFEAE0]" />
              <div className="h-4 w-2/3 rounded bg-[#EFEAE0]" />
              <div className="h-3 w-1/2 rounded bg-[#EFEAE0]" />
            </div>
          ))}
        </div>
      ) : displayedFlyers.length === 0 ? (
        <div className="qc-card p-10 text-center space-y-2">
          <Store className="h-8 w-8 mx-auto text-[#7F8782]" />
          <p className="font-bold text-[#181C1A]">Aucun circulaire dans cette vue</p>
          <p className="text-xs text-[#535C57]">
            {category === "favoris"
              ? "Clique sur le cœur d'une bannière (ex. Maxi, IGA, Super C, Metro) pour l'épingler ici."
              : "Essaie un autre filtre ou clique sur « Tous »."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
          {displayedFlyers.map((flyer) => {
            const isFav = favIds.has(flyer.merchantId);
            return (
              <div
                key={flyer.id}
                onClick={() => onOpenFlyer(flyer)}
                className="qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer"
              >
                {/* Cover Thumbnail */}
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#EFEAE0]">
                  {flyer.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={flyer.thumbnailUrl}
                      alt={`Circulaire ${flyer.merchant}`}
                      loading="lazy"
                      className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-[#7F8782]">
                      {flyer.merchant}
                    </div>
                  )}

                  {/* Status Badge */}
                  <div className="absolute top-2 left-2 flex flex-col gap-1">
                    {flyer.status === "preview" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#B87A14] px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                        <Sparkles className="h-3 w-3" />
                        Avant-première
                      </span>
                    )}
                    {flyer.status === "new" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#114B3C] px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                        Nouveau
                      </span>
                    )}
                    {flyer.status === "ending_soon" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#D94E28] px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                        <Clock className="h-3 w-3" />
                        Finit bientôt
                      </span>
                    )}
                  </div>

                  {/* Favorite Heart */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteMerchant(flyer);
                    }}
                    className={`absolute top-2 right-2 rounded-full p-1.5 shadow-sm backdrop-blur-xs transition cursor-pointer ${
                      isFav
                        ? "bg-[#D94E28] text-white"
                        : "bg-white/90 text-[#535C57] hover:bg-white hover:text-[#D94E28]"
                    }`}
                    aria-label={`Favori ${flyer.merchant}`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isFav ? "fill-current" : ""}`} />
                  </button>

                  {/* Store logo badge bottom-left */}
                  {flyer.merchantLogo && (
                    <div className="absolute bottom-2 left-2 h-9 w-9 rounded-lg bg-white p-1 shadow-md border border-[#E5DFD3] flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={flyer.merchantLogo}
                        alt={flyer.merchant}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>

                {/* Card Footer */}
                <div className="p-3 flex flex-col gap-1 flex-1">
                  <div className="font-extrabold text-sm text-[#181C1A] truncate">
                    {flyer.merchant}
                  </div>
                  <div className="text-[11px] text-[#535C57] truncate">{flyer.name}</div>
                  <div className="mt-auto pt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#7F8782]">
                    <Calendar className="h-3 w-3 shrink-0" />
                    <span className="truncate">{formatRangeFr(flyer.validFrom, flyer.validTo)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
