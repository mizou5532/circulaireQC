"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Gem,
  Heart,
  Loader2,
  Plus,
  Scale,
  Store,
  Trophy,
} from "lucide-react";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD, formatUnitBadge } from "@/lib/pricing";
import type {
  FavoriteMerchant,
  FlyerItem,
  WeeklyRecordItem,
  WeeklyRecordsResponse,
  WeightDisplayUnit,
} from "@/lib/types";

interface RecordsStripProps {
  postalCode: string;
  defaultHalal?: boolean;
  weightUnit?: WeightDisplayUnit;
  favoriteMerchants: FavoriteMerchant[];
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
}

export function RecordsStrip({
  postalCode,
  defaultHalal = false,
  weightUnit = "100g",
  favoriteMerchants,
  isInList,
  onSelectItem,
  onAddToList,
}: RecordsStripProps) {
  const [activeKind, setActiveKind] = useState<"rare" | "historical">("rare");
  const [halalOnly, setHalalOnly] = useState(defaultHalal);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [cacheTick, setCacheTick] = useState(0);

  const favMerchantParam = useMemo(
    () =>
      favoritesOnly && favoriteMerchants.length > 0
        ? favoriteMerchants
            .map((m) => m.merchantName)
            .sort()
            .join(",")
        : "",
    [favoritesOnly, favoriteMerchants]
  );

  const requestKey = `records:v1:${postalCode}:${halalOnly ? "1" : "0"}:${favMerchantParam}`;
  void cacheTick;
  // PERF-3 : dernière réponse connue affichée pendant la mise à jour.
  const cached =
    getClientCache<WeeklyRecordsResponse>(requestKey) ?? getStaleClientCache<WeeklyRecordsResponse>(requestKey);
  const loading = cached === undefined;

  useEffect(() => {
    if (getClientCache<WeeklyRecordsResponse>(requestKey) !== undefined) return;
    let cancelled = false;

    const params = new URLSearchParams({ postalCode });
    if (halalOnly) params.set("halal", "1");
    if (favMerchantParam) params.set("merchants", favMerchantParam);

    fetch(`/api/records?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WeeklyRecordsResponse | null) => {
        if (!cancelled && data) {
          setClientCache(requestKey, data, 10 * 60 * 1000);
          setCacheTick((t) => t + 1);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setClientCache(
            requestKey,
            {
              postalCode,
              halalOnly,
              historicalLows: [],
              rareDiscounts: [],
              totalAnalyzed: 0,
              backend: "sqlite",
            },
            60 * 1000
          );
          setCacheTick((t) => t + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [postalCode, halalOnly, favMerchantParam, requestKey]);

  const historicalLows = cached?.historicalLows ?? [];
  const rareDiscounts = cached?.rareDiscounts ?? [];

  // Show historical lows automatically if user picked that tab (or fallback display message if building)
  const items: WeeklyRecordItem[] =
    activeKind === "historical" ? historicalLows : rareDiscounts;
  const visibleItems = expanded ? items : items.slice(0, 8);

  return (
    <section className="qc-card p-4 sm:p-5 bg-white space-y-4 border-[#DECFA8]/80">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#181C1A] flex items-center gap-2">
            <Trophy className="h-5 w-5 text-[#B87A14]" />
            Raretés &amp; Records de la semaine
            {cached && (
              <span className="rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 text-[10px] font-extrabold text-[#8F5D0B]">
                {cached.backend === "supabase" ? "Cloud Supabase" : "Base locale"} ·{" "}
                {cached.totalAnalyzed} analysés
              </span>
            )}
          </h2>
          <p className="text-xs text-[#535C57] mt-0.5">
            Plus bas prix historiques vérifiés et rabais chocs (≥ 35 % ou prix planchers QC) — zéro
            aberration.
          </p>
        </div>

        {/* Filter pills: Halal + Mes favoris */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHalalOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
              halalOnly
                ? "border-[#114B3C] bg-[#114B3C] text-white"
                : "border-[#114B3C]/30 bg-[#F3FAF7] text-[#114B3C] hover:bg-[#E6F2EE]"
            }`}
          >
            🌙 Halal
          </button>

          <button
            type="button"
            disabled={favoriteMerchants.length === 0}
            onClick={() => setFavoritesOnly((v) => !v)}
            title={
              favoriteMerchants.length === 0
                ? "Épingle d'abord des bannières favorites pour activer ce filtre"
                : `Filtrer sur tes ${favoriteMerchants.length} bannières favorites`
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              favoritesOnly
                ? "border-[#D94E28] bg-[#D94E28] text-white"
                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#D94E28] hover:text-[#D94E28]"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? "fill-current" : "text-[#D94E28]"}`} />
            Mes favoris
          </button>

          {items.length > 8 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
            >
              {expanded ? (
                <>
                  Réduire <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Tout ({items.length}) <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Category Switcher: Rabais rares vs Plus bas historiques */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveKind("rare")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
            activeKind === "rare"
              ? "bg-[#114B3C] text-white shadow-xs"
              : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0]"
          }`}
        >
          <Gem className="h-3.5 w-3.5" />
          💎 Rabais rares &amp; chocs ({rareDiscounts.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveKind("historical")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
            activeKind === "historical"
              ? "bg-[#B87A14] text-white shadow-xs"
              : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0]"
          }`}
        >
          <Trophy className="h-3.5 w-3.5" />
          🏆 Plus bas historiques ({historicalLows.length})
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs font-medium text-[#535C57]">
          <Loader2 className="h-4 w-4 animate-spin text-[#B87A14]" />
          Analyse des records historiques et rabais rares de la semaine…
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-6 text-center text-xs text-[#535C57] space-y-1">
          {activeKind === "historical" ? (
            <>
              <div className="font-bold text-[#181C1A]">
                L&apos;historique multi-semaines se remplit chaque jeudi !
              </div>
              <p>
                Les vrais records historiques apparaissent dès que 2+ semaines de relevés concordants
                sont archivées pour un produit (aucun faux record fabriqué). Consulte l&apos;onglet{" "}
                <button
                  type="button"
                  onClick={() => setActiveKind("rare")}
                  className="font-extrabold text-[#114B3C] underline cursor-pointer"
                >
                  💎 Rabais rares &amp; chocs ({rareDiscounts.length})
                </button>
                .
              </p>
            </>
          ) : (
            <p>
              Aucun rabais choc détecté avec ces filtres cette semaine. Essaie de désactiver le
              filtre ou de changer d&apos;onglet.
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {visibleItems.map((it) => {
            const added = isInList(it.id);
            return (
              <div
                key={`rec-${it.recordKind}-${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className="group flex flex-col rounded-xl border border-[#E5DFD3] bg-white overflow-hidden hover:border-[#B87A14] hover:shadow-md transition cursor-pointer"
              >
                <div className="relative flex h-36 sm:h-40 items-center justify-center bg-gradient-to-b from-white to-[#FAF8F4] border-b border-[#EFEAE0] p-3">
                  {it.cutoutImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={it.cutoutImageUrl}
                      alt={it.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <Store className="h-7 w-7 text-[#CFC6B5]" />
                  )}

                  <span
                    className={`absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs ${
                      it.recordKind === "historical_low" ? "bg-[#B87A14]" : "bg-[#114B3C]"
                    }`}
                  >
                    {it.recordLabel}
                  </span>

                  <span className="absolute top-2 right-2 rounded-md bg-white/95 border border-[#E5DFD3] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#114B3C]">
                    {it.quickScore10.toFixed(1).replace(".", ",")}/10
                  </span>
                </div>

                <div className="p-3 flex flex-col flex-1 gap-2">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-extrabold text-[#114B3C] truncate">
                      {it.merchantLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          loading="lazy"
                          decoding="async"
                          src={it.merchantLogo}
                          alt=""
                          className="h-3.5 w-3.5 object-contain shrink-0"
                        />
                      )}
                      {it.merchant}
                    </span>
                    {it.historicalMedian && it.price && it.historicalMedian > it.price && (
                      <span className="text-[10px] font-mono text-[#7F8782] shrink-0">
                        méd. {formatCAD(it.historicalMedian)}
                      </span>
                    )}
                  </div>

                  <h3 className="text-xs sm:text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                    {it.name}
                  </h3>

                  {it.trapWarnings && it.trapWarnings.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {it.trapWarnings.slice(0, 2).map((tr) => (
                        <span
                          key={tr.type}
                          title={tr.detail}
                          className="rounded bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[9px] font-bold text-[#8F5D0B]"
                        >
                          {tr.badge}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto pt-1 flex flex-wrap items-end justify-between gap-2">
                    <div className="min-w-0">
                      {(() => {
                        const badge = formatUnitBadge(it.unitInfo, weightUnit);
                        return badge ? (
                          <div className="inline-flex items-center gap-0.5 rounded-md bg-[#E6F2EE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#114B3C]">
                            <Scale className="h-2.5 w-2.5 shrink-0" />
                            <span>{badge}</span>
                          </div>
                        ) : null;
                      })()}
                    </div>

                    <div className="flex items-center gap-1.5 ml-auto min-w-0">
                      <div className="min-w-0 text-right">
                        {/* Un prix long (« 4,44 $ (membre) / 4,99 $ ») passe à la ligne au lieu de déborder de la carte. */}
                        <div
                          className={`font-mono font-black text-[#D94E28] tabular-nums ${
                            it.priceDisplay.length > 12 ? "text-sm leading-tight" : "text-base sm:text-lg leading-none whitespace-nowrap"
                          }`}
                        >
                          {it.priceDisplay}
                        </div>
                        {it.originalPrice && it.price && it.originalPrice > it.price && (
                          <div className="font-mono text-[10px] text-[#7F8782] line-through">
                            {formatCAD(it.originalPrice)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it);
                        }}
                        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer ${
                          added
                            ? "bg-[#E6F2EE] text-[#114B3C]"
                            : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                        }`}
                        title={added ? "Déjà dans ma liste" : "Ajouter à ma liste"}
                        aria-label={added ? `${it.name} : déjà dans ma liste` : `Ajouter ${it.name} à ma liste`}
                      >
                        {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
