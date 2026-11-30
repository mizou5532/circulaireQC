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
import type { FlyerItem, GroceryAisle } from "@/lib/types";

interface TopDealsStripProps {
  postalCode: string;
  defaultHalal?: boolean;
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
  { id: "Tous", label: "Top aubaines" },
  { id: "Viandes & poissons", label: "Viandes" },
  { id: "Fruits & légumes", label: "Fruits & légumes" },
  { id: "Produits laitiers & œufs", label: "Laitiers & œufs" },
  { id: "Boulangerie", label: "Boulangerie" },
  { id: "Garde-manger", label: "Garde-manger" },
  { id: "Boissons", label: "Boissons" },
  { id: "Pharmacie & maison", label: "Maison & pharma" },
];

export function TopDealsStrip({
  postalCode,
  defaultHalal = false,
  isInList,
  onSelectItem,
  onAddToList,
  onStatsUpdated,
}: TopDealsStripProps) {
  const [aisle, setAisle] = useState<GroceryAisle | "Tous">("Tous");
  const [halalOnly, setHalalOnly] = useState<boolean>(defaultHalal);
  const [expanded, setExpanded] = useState(false);
  const requestKey = `${postalCode}:${aisle}:${halalOnly ? "1" : "0"}`;
  const [state, setState] = useState<{ key: string; deals: FlyerItem[] }>({
    key: "",
    deals: [],
  });

  const deals = state.key === requestKey ? state.deals : [];
  const loading = state.key !== requestKey;

  useEffect(() => {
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
          setState({ key: requestKey, deals: data.deals ?? [] });
          if (data.dbStats && onStatsUpdated) {
            onStatsUpdated(data.dbStats);
          }
        }
      )
      .catch(() => {
        if (!cancelled) setState({ key: requestKey, deals: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [postalCode, aisle, halalOnly, requestKey, onStatsUpdated]);

  const visibleDeals = expanded ? deals : deals.slice(0, 10);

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
              : "Articles réels collectés automatiquement chez Maxi, Super C, IGA, Metro, Provigo et Walmart."}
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {visibleDeals.map((it) => {
            const added = isInList(it.id);
            return (
              <div
                key={`${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className="group flex flex-col rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-2.5 hover:bg-white hover:border-[#CFC6B5] hover:shadow-md transition cursor-pointer"
              >
                <div className="relative flex h-24 items-center justify-center rounded-lg bg-white border border-[#EFEAE0] p-2 mb-2">
                  {it.cutoutImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={it.cutoutImageUrl}
                      alt={it.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain transition group-hover:scale-105"
                    />
                  ) : (
                    <Store className="h-6 w-6 text-[#CFC6B5]" />
                  )}
                  {it.discountPercent && it.discountPercent >= 10 && (
                    <span className="absolute top-1 left-1 rounded bg-[#D94E28] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                      -{it.discountPercent}%
                    </span>
                  )}
                </div>

                <div className="text-[11px] font-extrabold text-[#114B3C] truncate">
                  {it.merchant}
                </div>
                <h3 className="text-xs font-bold text-[#181C1A] line-clamp-2 leading-snug mt-0.5 mb-2">
                  {it.name}
                </h3>

                <div className="mt-auto flex items-end justify-between gap-1.5 pt-1">
                  <div className="min-w-0">
                    <div className="font-mono text-sm sm:text-base font-extrabold text-[#D94E28] tabular-nums leading-none">
                      {it.priceDisplay}
                    </div>
                    {it.unitInfo?.displayBadge && (
                      <div className="mt-0.5 inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold text-[#114B3C] truncate">
                        <Scale className="h-2.5 w-2.5 shrink-0" />
                        {it.unitInfo.displayBadge}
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
                  >
                    {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
