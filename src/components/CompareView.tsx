"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Check,
  GitBranch,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD } from "@/lib/pricing";
import {
  buildRefinementSteps,
  classifyItemAttributes,
  filterItemsByRefinements,
  getAisleEmoji,
  getFoodEmoji,
  isStrictlyRelevantToQuery,
  type RefinementSelections,
  type RefinementStep,
} from "@/lib/search-taxonomy";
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

const QUICK_CHIPS: Array<{ query: string; emoji: string }> = [
  { query: "Poitrine de poulet", emoji: "🍗" },
  { query: "Poulet halal", emoji: "🌙" },
  { query: "Bœuf halal", emoji: "🥩" },
  { query: "Beurre", emoji: "🧈" },
  { query: "Fromage cheddar", emoji: "🧀" },
  { query: "Café", emoji: "☕" },
  { query: "Fraises", emoji: "🍓" },
  { query: "Œufs", emoji: "🥚" },
  { query: "Saumon", emoji: "🐟" },
  { query: "Lait", emoji: "🥛" },
  { query: "Pain", emoji: "🥖" },
  { query: "Papier hygiénique", emoji: "🧻" },
];

const DIETARY_FILTERS: Array<{ id: DietaryTag | "all"; label: string; emoji: string }> = [
  { id: "all", label: "Tous", emoji: "✨" },
  { id: "halal", label: "Halal", emoji: "🌙" },
  { id: "quebec", label: "Aliments du QC", emoji: "🍁" },
  { id: "bio", label: "Bio", emoji: "🌿" },
  { id: "sans_gluten", label: "Sans gluten", emoji: "🌾" },
];

const REFINEMENT_LABELS: Record<string, string> = {
  raw_fresh: "🥩 Viande fraîche",
  deli_sliced: "🥪 Charcuterie / tranché",
  breaded_frozen: "❄️ Pané / surgelé",
  marinated_cooked: "🥘 Mariné / cuit",
  canned_pantry: "🥫 Conserve / bouillon",
  boneless: "✨ Désossée (sans os)",
  bone_in: "🦴 Avec os / dos",
  skinless: "✨ Sans peau",
  skin_on: "🍗 Avec peau",
  per_weight: "⚖️ Au poids ($/lb)",
  fixed_pack: "📦 Emballage fixe",
  salted: "🧂 Salé",
  unsalted: "🧈 Non salé",
  block: "🧀 En bloc",
  shredded: "🧀 Râpé",
  slices: "🥪 En tranches",
  lactose_free: "🥛 Sans lactose",
  extra_lean: "🥩 Extra-maigre",
  lean: "🥩 Maigre",
  medium: "🥩 Mi-maigre",
  beans: "🫘 En grains",
  ground: "☕ Moulu",
  pods: "🧋 Capsules",
  instant: "⚡ Instantané",
  fresh: "🌱 Frais",
  frozen: "❄️ Surgelé",
  canned: "🥫 En conserve",
};

function tagToneClass(tone: "emerald" | "amber" | "slate" | "blue"): string {
  switch (tone) {
    case "emerald":
      return "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";
    case "amber":
      return "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";
    case "blue":
      return "bg-[#EBF4FF] text-[#1D4ED8] border-[#BFDBFE]";
    default:
      return "bg-[#F3F1EC] text-[#535C57] border-[#E5DFD3]";
  }
}

export function CompareView({
  postalCode,
  initialQuery = "",
  priceMatchStore,
  loyaltyCards = [],
  isInList,
  onSelectItem,
  onAddToList,
}: CompareViewProps) {
  const [input, setInput] = useState(initialQuery || "Poitrine de poulet");
  const [activeQuery, setActiveQuery] = useState(initialQuery || "Poitrine de poulet");
  const searchKey = `search:v2:${activeQuery.trim().toLowerCase()}:${postalCode}`;
  const [cacheTick, setCacheTick] = useState(0);
  const [sortBy, setSortBy] = useState<"price" | "unit" | "discount">("price");
  const [storeFilter, setStoreFilter] = useState<string>("Tous");
  const [dietaryFilter, setDietaryFilter] = useState<DietaryTag | "all">("all");
  const [strictRelevance, setStrictRelevance] = useState(true);
  const [refinements, setRefinements] = useState<RefinementSelections>({});
  const [layoutMode, setLayoutMode] = useState<"cards" | "rows">("cards");

  const cachedItems = useMemo(() => {
    void cacheTick;
    return getClientCache<FlyerItem[]>(searchKey);
  }, [searchKey, cacheTick]);

  const rawItems = useMemo(() => cachedItems ?? [], [cachedItems]);
  const loading = Boolean(activeQuery.trim() && cachedItems === undefined);

  useEffect(() => {
    if (!activeQuery.trim()) return;
    if (getClientCache<FlyerItem[]>(searchKey) !== undefined) return;
    let cancelled = false;

    fetch(
      `/api/search?q=${encodeURIComponent(activeQuery.trim())}&postalCode=${encodeURIComponent(
        postalCode
      )}`
    )
      .then((r) => r.json())
      .then((data: { items?: FlyerItem[] }) => {
        if (!cancelled) {
          setClientCache(searchKey, data.items ?? []);
          setCacheTick((t) => t + 1);
          setStoreFilter("Tous");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setClientCache(searchKey, [], 60 * 1000);
          setCacheTick((t) => t + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeQuery, postalCode, searchKey]);

  const handleRunQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setInput(trimmed);
    setActiveQuery(trimmed);
    setRefinements({});
    setStoreFilter("Tous");
  };

  // Step 1: Strict relevance + dietary + store pre-filtering
  const baseFilteredItems = useMemo(() => {
    return rawItems.filter((i) => {
      if (strictRelevance && !isStrictlyRelevantToQuery(i, activeQuery)) return false;
      if (storeFilter !== "Tous" && i.merchant !== storeFilter) return false;
      if (dietaryFilter !== "all" && !(i.dietaryTags ?? []).includes(dietaryFilter)) return false;
      return true;
    });
  }, [rawItems, strictRelevance, activeQuery, storeFilter, dietaryFilter]);

  const excludedByRelevance = useMemo(() => {
    if (!strictRelevance) return 0;
    return rawItems.filter((i) => !isStrictlyRelevantToQuery(i, activeQuery)).length;
  }, [rawItems, strictRelevance, activeQuery]);

  // Step 2: Apply interactive Refinement Tree answers
  const refinedItems = useMemo(
    () => filterItemsByRefinements(baseFilteredItems, refinements),
    [baseFilteredItems, refinements]
  );

  // Step 3: Dynamically compute the NEXT contextual refinement questions based on current items!
  const refinementSteps: RefinementStep[] = useMemo(
    () => buildRefinementSteps(refinedItems, refinements),
    [refinedItems, refinements]
  );

  const activeRefinementEntries = useMemo(
    () =>
      Object.entries(refinements).filter(([, v]) => Boolean(v)) as Array<
        [RefinementStep["key"], string]
      >,
    [refinements]
  );

  const stores = useMemo(() => {
    const s = new Set(rawItems.map((i) => i.merchant));
    return Array.from(s).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [rawItems]);

  const sortedItems = useMemo(() => {
    return [...refinedItems].sort((a, b) => {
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
  }, [refinedItems, sortBy]);

  const cheapestPrice = useMemo(() => {
    const valid = sortedItems.map((i) => i.price).filter((p): p is number => p !== null);
    return valid.length ? Math.min(...valid) : null;
  }, [sortedItems]);

  const activeQueryEmoji = getFoodEmoji(activeQuery);

  return (
    <div className="space-y-5">
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A] flex items-center gap-2">
            <span>⚖️</span>
            Comparateur intelligent & Prix au 100 g / lb
          </h1>
          <p className="text-xs sm:text-sm text-[#535C57] mt-1">
            Compare toutes les bannières du Québec autour de{" "}
            <span className="font-mono font-bold text-[#114B3C]">{postalCode}</span> et affine
            instantanément par coupe, format ou préparation.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunQuery(input);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#7F8782]" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Rechercher un produit (ex. Poitrine de poulet, Beurre, Saumon…)"
              className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2.5 pl-10 pr-4 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#114B3C] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0C392D] transition cursor-pointer"
          >
            🔍 Rechercher
          </button>
        </form>

        {/* Quick staple chips with food emojis */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Essentiels :</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.query}
              type="button"
              onClick={() => handleRunQuery(chip.query)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                activeQuery.toLowerCase() === chip.query.toLowerCase()
                  ? "bg-[#114B3C] text-white shadow-xs"
                  : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
              }`}
            >
              <span>{chip.emoji}</span>
              <span>{chip.query}</span>
            </button>
          ))}
        </div>

        {/* Dietary filter bar + Strict Relevance Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Régime :</span>
            {DIETARY_FILTERS.map((df) => (
              <button
                key={df.id}
                type="button"
                onClick={() => setDietaryFilter(df.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                  dietaryFilter === df.id
                    ? "bg-[#114B3C] text-white"
                    : "bg-[#FAF8F4] border border-[#E5DFD3] text-[#535C57] hover:border-[#114B3C]"
                }`}
              >
                <span>{df.emoji}</span>
                <span>{df.label}</span>
              </button>
            ))}
          </div>

          {rawItems.length > 0 && (
            <button
              type="button"
              onClick={() => setStrictRelevance((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                strictRelevance
                  ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                  : "bg-[#FAF8F4] text-[#535C57] border border-[#E5DFD3]"
              }`}
              title="Filtre automatiquement les articles hors-sujet (ex. nourriture pour animaux, bouillons)"
            >
              <Sparkles className="h-3 w-3" />
              Précision stricte {strictRelevance ? "ON" : "OFF"}
              {excludedByRelevance > 0 && strictRelevance && (
                <span className="rounded-full bg-[#114B3C] px-1.5 text-[10px] text-white">
                  -{excludedByRelevance}
                </span>
              )}
            </button>
          )}
        </div>

        {/* INTERACTIVE REFINEMENT TREE ("Arbre d'affinage intelligent") */}
        {!loading && (refinementSteps.length > 0 || activeRefinementEntries.length > 0) && (
          <div className="rounded-2xl border border-[#D4E6DF] bg-gradient-to-br from-[#F4FAF7] to-[#FAF8F4] p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#114B3C]">
                <GitBranch className="h-4 w-4" />
                <span>Affiner « {activeQueryEmoji} {activeQuery} » étape par étape</span>
              </div>
              {activeRefinementEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRefinements({})}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#D4E6DF] px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Réinitialiser l&apos;arbre
                </button>
              )}
            </div>

            {/* Active breadcrumb trail of answered branches */}
            {activeRefinementEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-white border border-[#D4E6DF] px-2.5 py-1 text-[11px] font-bold text-[#535C57]">
                  {activeQueryEmoji} {activeQuery}
                </span>
                {activeRefinementEntries.map(([key, val]) => (
                  <span key={key} className="inline-flex items-center gap-1">
                    <span className="text-[#7F8782] text-xs">→</span>
                    <button
                      type="button"
                      onClick={() =>
                        setRefinements((prev) => {
                          const next = { ...prev };
                          delete next[key];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#D94E28] transition cursor-pointer"
                      title="Cliquer pour retirer ce filtre"
                    >
                      <span>{REFINEMENT_LABELS[val] ?? val}</span>
                      <X className="h-3 w-3 opacity-80" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Next contextual questions (shows up to 2 most informative branch rows at once) */}
            {refinementSteps.slice(0, 2).map((step) => (
              <div key={step.key} className="space-y-1.5">
                <div className="text-[11px] font-bold text-[#535C57]">{step.question}</div>
                <div className="flex flex-wrap gap-1.5">
                  {step.options.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setRefinements((prev) => ({ ...prev, [step.key]: opt.value }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4E6DF] bg-white px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#114B3C] hover:text-white transition shadow-2xs cursor-pointer group"
                    >
                      <span>{opt.emoji}</span>
                      <span>{opt.label}</span>
                      <span className="rounded-full bg-[#EFEAE0] px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-[#535C57] group-hover:bg-white/20 group-hover:text-white">
                        {opt.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Sort, Store Filter & Visual Layout Toggle */}
        {rawItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFEAE0]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#535C57]">
                {sortedItems.length} offre{sortedItems.length > 1 ? "s" : ""} affichée
                {sortedItems.length > 1 ? "s" : ""}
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
                <option value="Tous">🏪 Toutes les bannières ({stores.length})</option>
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

              <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-0.5">
                <button
                  type="button"
                  onClick={() => setLayoutMode("cards")}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    layoutMode === "cards"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                  title="Vue grandes images"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("rows")}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    layoutMode === "rows"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                  title="Vue liste compacte"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Results Display */}
      {loading ? (
        <div className="qc-card p-12 flex flex-col items-center justify-center gap-3 text-[#535C57] bg-white">
          <Loader2 className="h-6 w-6 animate-spin text-[#114B3C]" />
          <p className="text-sm font-medium">
            Comparaison de « {activeQueryEmoji} {activeQuery} » dans les circulaires du Québec…
          </p>
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="qc-card p-12 text-center space-y-3 bg-white">
          <p className="text-sm text-[#535C57]">
            Aucun article trouvé pour « <strong>{activeQuery}</strong> » avec ces filtres cette
            semaine.
          </p>
          {(activeRefinementEntries.length > 0 || dietaryFilter !== "all" || storeFilter !== "Tous") && (
            <button
              type="button"
              onClick={() => {
                setRefinements({});
                setDietaryFilter("all");
                setStoreFilter("Tous");
              }}
              className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
            >
              Réinitialiser les filtres
            </button>
          )}
        </div>
      ) : layoutMode === "cards" ? (
        /* LARGE-IMAGE VISUAL CARD GRID — ZERO OVERLAP LAYOUT! */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedItems.map((it, idx) => {
            const added = isInList(it.id);
            const isBest = idx === 0 && it.price !== null;
            const canPriceMatch = it.merchant.toLowerCase() !== priceMatchStore.toLowerCase();
            const hasActiveLoyalty =
              it.loyaltyInfo && loyaltyCards.includes(it.loyaltyInfo.program);
            const cls = classifyItemAttributes(it);

            return (
              <article
                key={`${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className={`qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white ${
                  isBest ? "ring-2 ring-[#114B3C]" : ""
                }`}
              >
                {/* HERO LARGE PRODUCT IMAGE STAGE */}
                <div className="relative flex h-52 sm:h-56 w-full items-center justify-center bg-white border-b border-[#EFEAE0] p-4">
                  {it.cutoutImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={it.cutoutImageUrl}
                      alt={it.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-[#7F8782]">
                      <span className="text-4xl">{getFoodEmoji(it.name, it.aisle)}</span>
                      <span className="text-xs">Image indisponible</span>
                    </div>
                  )}

                  {/* Top-left: Store badge + #1 winner */}
                  <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 max-w-[72%]">
                    {isBest && (
                      <span className="rounded-full bg-[#114B3C] px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
                        🏆 #1 Meilleur
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-[#E5DFD3] px-2.5 py-0.5 text-xs font-extrabold text-[#181C1A] shadow-xs backdrop-blur-xs">
                      {it.merchantLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={it.merchantLogo}
                          alt=""
                          className="h-4 w-4 rounded-xs object-contain"
                        />
                      )}
                      <span className="truncate">{it.merchant}</span>
                    </span>
                  </div>

                  {/* Top-right: Discount & Dietary badges */}
                  <div className="absolute top-2.5 right-2.5 flex flex-col items-end gap-1">
                    {it.discountPercent && it.discountPercent >= 10 && (
                      <span className="rounded-lg bg-[#D94E28] px-2 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        -{it.discountPercent}%
                      </span>
                    )}
                    {(it.dietaryTags ?? []).includes("halal") && (
                      <span className="rounded-lg bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        🌙 Halal
                      </span>
                    )}
                    {(it.dietaryTags ?? []).includes("quebec") && (
                      <span className="rounded-lg bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                        🍁 Québec
                      </span>
                    )}
                    {it.shrinkflation?.detected && (
                      <span className="rounded-lg bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 text-[10px] font-bold text-[#8F5D0B]">
                        ⚠️ Format -{it.shrinkflation.shrinkPercent}%
                      </span>
                    )}
                  </div>
                </div>

                {/* CLEAN STACKED DETAILS: Full-width title first, then clean price + unit row (NEVER overlaps!) */}
                <div className="p-4 flex flex-col flex-1 gap-3">
                  {/* Category + Classification pill */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7F8782]">
                      <span>{getAisleEmoji(it.aisle)}</span>
                      <span>{it.aisle}</span>
                    </span>
                    {cls.shortTag && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${tagToneClass(
                          cls.shortTag.tone
                        )}`}
                      >
                        <span>{cls.shortTag.emoji}</span>
                        <span>{cls.shortTag.label}</span>
                      </span>
                    )}
                  </div>

                  {/* Full-width readable Product Title */}
                  <h3 className="font-extrabold text-sm sm:text-[15px] text-[#181C1A] line-clamp-2 leading-snug">
                    {it.name}
                  </h3>

                  {/* Bottom Info Row: Unit Price Left + Big Price Right (flex-wrap safe!) */}
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {it.unitInfo?.displayBadge && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                          <Scale className="h-3 w-3 shrink-0" />
                          <span>{it.unitInfo.displayBadge}</span>
                          {it.unitInfo.secondaryBadge && (
                            <span className="opacity-75">· {it.unitInfo.secondaryBadge}</span>
                          )}
                        </span>
                      )}
                      {hasActiveLoyalty && it.loyaltyInfo && (
                        <span className="rounded-md bg-[#F3FAF7] border border-[#B6DDD0] px-2 py-0.5 font-mono text-[10px] font-bold text-[#114B3C]">
                          Net : {formatCAD(it.loyaltyInfo.netPrice)}
                        </span>
                      )}
                    </div>

                    <div className="text-right ml-auto shrink-0">
                      <div className="font-mono text-xl sm:text-2xl font-black text-[#D94E28] tabular-nums leading-none whitespace-nowrap">
                        {it.priceDisplay}
                      </div>
                      {it.originalPrice && it.price && it.originalPrice > it.price && (
                        <div className="mt-1 font-mono text-xs text-[#7F8782] line-through tabular-nums">
                          {formatCAD(it.originalPrice)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clean Action Footer */}
                  <div className="flex items-center gap-1.5 pt-2.5 border-t border-[#EFEAE0]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToList(it);
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition cursor-pointer ${
                        added
                          ? "bg-[#E6F2EE] text-[#114B3C]"
                          : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                      }`}
                    >
                      {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {added ? "Dans ma liste" : "Ajouter"}
                    </button>

                    {canPriceMatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it, { isPriceMatch: true });
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#114B3C]/25 bg-[#F3FAF7] px-3 py-2 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                        title={`Ajouter comme Imbattable chez ${priceMatchStore}`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Imbattable
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectItem(it);
                      }}
                      className="inline-flex items-center justify-center rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-2 text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A] cursor-pointer"
                      title="Voir historique & statistiques"
                    >
                      <BarChart3 className="h-4 w-4 text-[#114B3C]" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* COMPACT LIST VIEW */
        <div className="space-y-2.5">
          {sortedItems.map((it, idx) => {
            const added = isInList(it.id);
            const isBest = idx === 0 && it.price !== null;
            const canPriceMatch = it.merchant.toLowerCase() !== priceMatchStore.toLowerCase();
            const cls = classifyItemAttributes(it);

            return (
              <div
                key={`${it.flyerId}-${it.id}`}
                onClick={() => onSelectItem(it)}
                className={`qc-card qc-card-interactive p-3.5 flex flex-col sm:flex-row sm:items-center gap-4 cursor-pointer bg-white ${
                  isBest ? "ring-1 ring-[#114B3C]/40" : ""
                }`}
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <div className="relative h-24 w-24 shrink-0 rounded-xl bg-white border border-[#EFEAE0] p-2 flex items-center justify-center">
                    {it.cutoutImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.cutoutImageUrl}
                        alt={it.name}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <Store className="h-6 w-6 text-[#7F8782]" />
                    )}
                    {isBest && (
                      <span className="absolute -top-2 -left-2 rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        🏆 #1
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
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
                      <span className="text-[11px] text-[#7F8782]">
                        {getAisleEmoji(it.aisle)} {it.aisle}
                      </span>
                      {cls.shortTag && (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${tagToneClass(
                            cls.shortTag.tone
                          )}`}
                        >
                          {cls.shortTag.emoji} {cls.shortTag.label}
                        </span>
                      )}
                      {(it.dietaryTags ?? []).includes("halal") && (
                        <span className="rounded bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          🌙 Halal
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-sm sm:text-base text-[#181C1A] leading-snug">
                      {it.name}
                    </h3>

                    {it.unitInfo?.displayBadge && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                        <Scale className="h-3 w-3" />
                        {it.unitInfo.displayBadge}
                        {it.unitInfo.secondaryBadge ? ` · ${it.unitInfo.secondaryBadge}` : ""}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                  <div className="font-mono text-2xl font-black text-[#D94E28] tabular-nums whitespace-nowrap">
                    {it.priceDisplay}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canPriceMatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it, { isPriceMatch: true });
                        }}
                        className="rounded-lg border border-[#114B3C]/25 bg-[#E6F2EE] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] cursor-pointer"
                      >
                        Imbattable
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToList(it);
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                        added ? "bg-[#E6F2EE] text-[#114B3C]" : "bg-[#114B3C] text-white"
                      }`}
                    >
                      {added ? "Ajouté ✓" : "+ Liste"}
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
