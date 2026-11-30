"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Check,
  Loader2,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  Store,
} from "lucide-react";
import { formatCAD } from "@/lib/pricing";
import type { DietaryTag, FlyerItem, LoyaltyProgram } from "@/lib/types";

interface CompareViewProps {
  postalCode: string;
  initialQuery?: string;
  priceMatchStore: string;
  loyaltyCards?: LoyaltyProgram[];
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
}

const QUICK_CHIPS = [
  "Poulet halal",
  "Bœuf halal",
  "Halal",
  "Beurre",
  "Poitrine de poulet",
  "Fromage cheddar",
  "Café",
  "Fraises",
  "Œufs",
  "Lait",
  "Pain",
  "Papier hygiénique",
];

const DIETARY_FILTERS: Array<{ id: DietaryTag | "all"; label: string }> = [
  { id: "all", label: "Tous" },
  { id: "halal", label: "Halal" },
  { id: "quebec", label: "Aliments du QC" },
  { id: "bio", label: "Bio" },
  { id: "sans_gluten", label: "Sans gluten" },
];

export function CompareView({
  postalCode,
  initialQuery = "",
  priceMatchStore,
  loyaltyCards = [],
  isInList,
  onSelectItem,
  onAddToList,
}: CompareViewProps) {
  const [input, setInput] = useState(initialQuery || "Beurre");
  const [activeQuery, setActiveQuery] = useState(initialQuery || "Beurre");
  const searchKey = `${activeQuery.trim()}:${postalCode}`;
  const [searchState, setSearchState] = useState<{ key: string; items: FlyerItem[] }>({
    key: "",
    items: [],
  });
  const [sortBy, setSortBy] = useState<"price" | "unit" | "discount">("price");
  const [storeFilter, setStoreFilter] = useState<string>("Tous");
  const [dietaryFilter, setDietaryFilter] = useState<DietaryTag | "all">("all");

  const items = useMemo(
    () => (searchState.key === searchKey ? searchState.items : []),
    [searchState, searchKey]
  );
  const loading = Boolean(activeQuery.trim() && searchState.key !== searchKey);

  useEffect(() => {
    if (!activeQuery.trim()) return;
    let cancelled = false;

    fetch(
      `/api/search?q=${encodeURIComponent(activeQuery.trim())}&postalCode=${encodeURIComponent(
        postalCode
      )}`
    )
      .then((r) => r.json())
      .then((data: { items?: FlyerItem[] }) => {
        if (!cancelled) {
          setSearchState({ key: searchKey, items: data.items ?? [] });
          setStoreFilter("Tous");
        }
      })
      .catch(() => {
        if (!cancelled) setSearchState({ key: searchKey, items: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [activeQuery, postalCode, searchKey]);

  const stores = useMemo(() => {
    const s = new Set(items.map((i) => i.merchant));
    return Array.from(s).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [items]);

  const sortedItems = useMemo(() => {
    const filtered = items.filter((i) => {
      if (storeFilter !== "Tous" && i.merchant !== storeFilter) return false;
      if (dietaryFilter !== "all" && !(i.dietaryTags ?? []).includes(dietaryFilter)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "unit") {
        const ua = a.unitInfo?.per100g ?? a.unitInfo?.per100ml ?? a.unitInfo?.perUnit ?? 99999;
        const ub = b.unitInfo?.per100g ?? b.unitInfo?.per100ml ?? b.unitInfo?.perUnit ?? 99999;
        if (ua !== ub) return ua - ub;
      }
      if (sortBy === "discount") {
        const da = a.discountPercent ?? 0;
        const db = b.discountPercent ?? 0;
        if (da !== db) return db - da;
      }
      if (a.price === null && b.price === null) return 0;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      return a.price - b.price;
    });
  }, [items, storeFilter, dietaryFilter, sortBy]);

  const cheapestPrice = useMemo(() => {
    const valid = sortedItems.map((i) => i.price).filter((p): p is number => p !== null);
    return valid.length ? Math.min(...valid) : null;
  }, [sortedItems]);

  return (
    <div className="space-y-5">
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A]">
            Comparateur multi-magasins & Prix au 100 g / lb
          </h1>
          <p className="text-xs sm:text-sm text-[#535C57] mt-1">
            Compare instantanément toutes les bannières du Québec autour de{" "}
            <span className="font-mono font-bold text-[#114B3C]">{postalCode}</span>. Clique sur
            n&apos;importe quel article pour voir son graphique historique.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) setActiveQuery(input.trim());
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#7F8782]" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Rechercher un produit dans tous les circulaires…"
              className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2.5 pl-10 pr-4 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#114B3C] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0C392D] transition cursor-pointer"
          >
            Rechercher
          </button>
        </form>

        {/* Quick staple chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Essentiels :</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => {
                setInput(chip);
                setActiveQuery(chip);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                activeQuery.toLowerCase() === chip.toLowerCase()
                  ? "bg-[#114B3C] text-white"
                  : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
              }`}
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Dietary filter bar (Halal, Aliments du QC, Bio, Sans gluten) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Filtre :</span>
          {DIETARY_FILTERS.map((df) => (
            <button
              key={df.id}
              type="button"
              onClick={() => setDietaryFilter(df.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                dietaryFilter === df.id
                  ? "bg-[#114B3C] text-white"
                  : "bg-[#FAF8F4] border border-[#E5DFD3] text-[#535C57] hover:border-[#114B3C]"
              }`}
            >
              {df.label}
            </button>
          ))}
        </div>

        {/* Sort & Store Filters */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFEAE0]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#535C57]">
                {sortedItems.length} offres trouvées
              </span>
              {cheapestPrice !== null && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2.5 py-0.5 text-xs font-bold text-[#114B3C]">
                  <Award className="h-3.5 w-3.5" />
                  Meilleur prix : {formatCAD(cheapestPrice)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold"
              >
                <option value="Tous">Toutes les bannières ({stores.length})</option>
                {stores.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "price" | "unit" | "discount")}
                className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold"
              >
                <option value="price">Trier : Prix croissant</option>
                <option value="unit">Trier : Prix au 100g / lb</option>
                <option value="discount">Trier : Plus gros rabais %</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Results List */}
      {loading ? (
        <div className="qc-card p-12 flex flex-col items-center justify-center gap-3 text-[#535C57]">
          <Loader2 className="h-6 w-6 animate-spin text-[#114B3C]" />
          <p className="text-sm font-medium">
            Comparaison de « {activeQuery} » dans les circulaires du Québec…
          </p>
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="qc-card p-12 text-center text-sm text-[#535C57]">
          Aucun article trouvé pour « <strong>{activeQuery}</strong> » avec ce filtre cette semaine.
        </div>
      ) : (
        <div className="space-y-2.5">
          {sortedItems.map((it, idx) => {
            const added = isInList(it.id);
            const isBest = idx === 0 && it.price !== null;
            const canPriceMatch =
              it.merchant.toLowerCase() !== priceMatchStore.toLowerCase();
            const hasActiveLoyalty =
              it.loyaltyInfo && loyaltyCards.includes(it.loyaltyInfo.program);

            return (
              <div
                key={`${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className={`qc-card qc-card-interactive p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3.5 cursor-pointer ${
                  isBest ? "ring-1 ring-[#114B3C]/35 bg-[#FBFDFC]" : ""
                }`}
              >
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                  <div className="relative h-16 w-16 shrink-0 rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-1.5 flex items-center justify-center">
                    {it.cutoutImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.cutoutImageUrl}
                        alt={it.name}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <Store className="h-5 w-5 text-[#7F8782]" />
                    )}
                    {isBest && (
                      <span className="absolute -top-2 -left-2 rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        #1
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#114B3C]">
                        {it.merchantLogo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={it.merchantLogo}
                            alt=""
                            className="h-4 w-4 rounded-xs object-contain"
                          />
                        )}
                        {it.merchant}
                      </span>
                      <span className="text-[11px] text-[#7F8782]">{it.aisle}</span>
                      {(it.dietaryTags ?? []).includes("halal") && (
                        <span className="rounded bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          Halal
                        </span>
                      )}
                      {(it.dietaryTags ?? []).includes("quebec") && (
                        <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                          Québec
                        </span>
                      )}
                      {it.shrinkflation?.detected && (
                        <span className="rounded bg-[#FDF4E3] px-1.5 py-0.5 text-[10px] font-bold text-[#8F5D0B]">
                          Format -{it.shrinkflation.shrinkPercent}%
                        </span>
                      )}
                      {it.discountPercent && it.discountPercent >= 10 && (
                        <span className="rounded bg-[#FCECE7] px-1.5 py-0.5 text-[10px] font-bold text-[#D94E28]">
                          -{it.discountPercent}%
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-sm sm:text-base text-[#181C1A] leading-snug">
                      {it.name}
                    </h3>

                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {it.unitInfo?.displayBadge && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                          <Scale className="h-3 w-3" />
                          {it.unitInfo.displayBadge}
                          {it.unitInfo.secondaryBadge ? ` · ${it.unitInfo.secondaryBadge}` : ""}
                        </span>
                      )}
                      {hasActiveLoyalty && it.loyaltyInfo && (
                        <span className="rounded-md bg-[#F3FAF7] border border-[#B6DDD0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                          Net {it.loyaltyInfo.programLabel} : {formatCAD(it.loyaltyInfo.netPrice)}
                        </span>
                      )}
                      {it.saleStory && (
                        <span className="text-xs text-[#535C57]">{it.saleStory}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Price + Actions */}
                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EFEAE0] shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="font-mono text-xl font-extrabold text-[#D94E28] tabular-nums">
                      {it.priceDisplay}
                    </div>
                    {it.originalPrice && it.price && it.originalPrice > it.price && (
                      <div className="font-mono text-xs text-[#7F8782] line-through tabular-nums">
                        {formatCAD(it.originalPrice)}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectItem(it);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#535C57] hover:bg-[#F7F5F0] hover:text-[#181C1A] cursor-pointer"
                      title="Voir l'historique de prix et l'indice Vraie Aubaine"
                    >
                      <BarChart3 className="h-3.5 w-3.5 text-[#114B3C]" />
                      Stats
                    </button>

                    {canPriceMatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it, { isPriceMatch: true });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#114B3C]/25 bg-[#E6F2EE] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                        title={`Ajouter à la liste comme Imbattable chez ${priceMatchStore}`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">Imbattable</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToList(it);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        added
                          ? "bg-[#E6F2EE] text-[#114B3C]"
                          : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                      }`}
                    >
                      {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {added ? "Ajouté" : "Liste"}
                    </button>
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
