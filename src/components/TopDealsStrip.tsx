"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Loader2,
  Plus,
  Scale,
  Store,
} from "lucide-react";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { formatUnitBadge } from "@/lib/pricing";
import type { FlyerItem, GroceryAisle, WeightDisplayUnit } from "@/lib/types";

interface TopDealsStripProps {
  postalCode: string;
  defaultHalal?: boolean;
  weightUnit?: WeightDisplayUnit;
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onStatsUpdated?: (stats: {
    totalSnapshots: number;
    distinctMerchants: number;
    distinctWeeks: number;
    lastObservedAt: string | null;
    backend?: "supabase" | "sqlite";
  }) => void;
}

const AISLE_TABS: Array<{ id: GroceryAisle | "Tous"; label: string }> = [
  { id: "Tous", label: "🔥 Top aubaines" },
  { id: "Viandes & poissons", label: "🥩 Viandes" },
  { id: "Fruits & légumes", label: "🥦 Fruits & légumes" },
  { id: "Produits laitiers & œufs", label: "🧈 Laitiers & œufs" },
  { id: "Boulangerie", label: "🥖 Boulangerie" },
  { id: "Garde-manger", label: "🥫 Garde-manger" },
  { id: "Boissons", label: "☕ Boissons" },
  { id: "Pharmacie & maison", label: "🧻 Maison & pharma" },
];

export function TopDealsStrip({
  postalCode,
  defaultHalal = false,
  weightUnit = "100g",
  isInList,
  onSelectItem,
  onAddToList,
  onStatsUpdated,
}: TopDealsStripProps) {
  const [aisle, setAisle] = useState<GroceryAisle | "Tous">("Tous");
  const [halalOnly, setHalalOnly] = useState<boolean>(defaultHalal);
  const [expanded, setExpanded] = useState(false);
  const [cacheTick, setCacheTick] = useState(0);
  const requestKey = `deals:${postalCode}:${aisle}:${halalOnly ? "1" : "0"}`;

  void cacheTick;
  // PERF-3 : dernière réponse connue affichée pendant la mise à jour.
  const cachedDeals =
    getClientCache<FlyerItem[]>(requestKey) ?? getStaleClientCache<FlyerItem[]>(requestKey);
  const deals = cachedDeals ?? [];
  const loading = cachedDeals === undefined;

  useEffect(() => {
    if (getClientCache<FlyerItem[]>(requestKey) !== undefined) return;
    let cancelled = false;
    fetch(
      `/api/deals?postalCode=${encodeURIComponent(postalCode)}&aisle=${encodeURIComponent(
        aisle
      )}${halalOnly ? "&halal=1" : ""}&limit=24`
    )
      .then((r) => r.json())
      .then(
        (data: {
          deals?: FlyerItem[];
          dbStats?: {
            totalSnapshots: number;
            distinctMerchants: number;
            distinctWeeks: number;
            lastObservedAt: string | null;
            backend?: "supabase" | "sqlite";
          };
        }) => {
          if (cancelled) return;
          setClientCache(requestKey, data.deals ?? []);
          setCacheTick((t) => t + 1);
          if (data.dbStats && onStatsUpdated) {
            onStatsUpdated(data.dbStats);
          }
        }
      )
      .catch(() => {
        if (!cancelled) {
          setClientCache(requestKey, [], 60 * 1000);
          setCacheTick((t) => t + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [postalCode, aisle, halalOnly, requestKey, onStatsUpdated]);

  const visibleDeals = expanded ? deals : deals.slice(0, 10);
  // V3.6 (QA 4) : l'en-tête nomme les bannières RÉELLEMENT présentes (plus de liste figée
  // « Maxi, Super C, IGA… » alors qu'Adonis ou Vie En Vert sont affichés).
  const dealMerchants = Array.from(new Set(deals.map((d) => d.merchant))).sort((a, b) =>
    a.localeCompare(b, "fr-CA")
  );
  const merchantsSummary =
    dealMerchants.length === 0
      ? "les épiceries de ton secteur"
      : dealMerchants.length <= 6
        ? dealMerchants.join(", ")
        : `${dealMerchants.slice(0, 6).join(", ")} et ${dealMerchants.length - 6} autre${dealMerchants.length - 6 > 1 ? "s" : ""}`;

  return (
    <section className="qc-card p-4 sm:p-5 bg-white space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#181C1A] flex items-center gap-2">
            <Flame className="h-5 w-5 text-[#D94E28]" />
            {halalOnly ? "Aubaines Halal de la semaine au Québec" : "Vedettes de la semaine dans tes épiceries"}
          </h2>
          <p className="text-xs text-[#535C57] mt-0.5">
            {halalOnly
              ? "Sélection certifiée Halal (Zabiha, Mina, Adonis, Aurès, Al-Safa et circulaires QC)."
              : `Aliments en circulaire cette semaine chez ${merchantsSummary}, classés par note d'aubaine /10 (rabais réel et prix unitaire, pas seulement le prix le plus bas).`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHalalOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
              halalOnly
                ? "border-[#114B3C] bg-[#114B3C] text-white"
                : "border-[#114B3C]/30 bg-[#F3FAF7] text-[#114B3C] hover:bg-[#E6F2EE]"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-[#A7E5CE]" />
            Halal uniquement
          </button>

          {deals.length > 10 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
            >
              {expanded ? (
                <>
                  Réduire <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Voir tout ({deals.length}) <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Aisle filter chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {AISLE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setAisle(tab.id)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
              aisle === tab.id
                ? "bg-[#114B3C] text-white"
                : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs font-medium text-[#535C57]">
          <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
          Collecte des aubaines québécoises de la semaine…
        </div>
      ) : visibleDeals.length === 0 ? (
        <div className="rounded-xl bg-[#FAF8F4] p-6 text-center text-xs text-[#7F8782]">
          Aucune aubaine trouvée dans ce rayon pour l&apos;instant.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {visibleDeals.map((it) => {
            const added = isInList(it.id);
            return (
              <div
                key={`${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className="group flex flex-col rounded-xl border border-[#E5DFD3] bg-white overflow-hidden hover:border-[#CFC6B5] hover:shadow-md transition cursor-pointer"
              >
                <div className="relative flex h-36 sm:h-40 items-center justify-center bg-white border-b border-[#EFEAE0] p-3">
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
                  <span className="absolute top-2 left-2 rounded-full bg-white/95 border border-[#E5DFD3] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                    {it.merchant}
                  </span>
                  {it.discountPercent && it.discountPercent >= 10 && (
                    <span className="absolute top-2 right-2 rounded-md bg-[#D94E28] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                      -{it.discountPercent}%
                    </span>
                  )}
                </div>

                <div className="p-3 flex flex-col flex-1 gap-2">
                  <h3 className="text-xs sm:text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                    {it.name}
                  </h3>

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
                      {/* Un prix long (« 4,44 $ (membre) / 4,99 $ », « 1,67 $/unité (3 pour 5 $) ») passe à la ligne au lieu de déborder de la carte. */}
                      <div
                        className={`min-w-0 text-right font-mono font-black text-[#D94E28] tabular-nums ${
                          it.priceDisplay.length > 12 ? "text-sm leading-tight" : "text-base sm:text-lg leading-none whitespace-nowrap"
                        }`}
                      >
                        {it.priceDisplay}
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
