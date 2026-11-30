"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  Check,
  Flame,
  Gift,
  Heart,
  Leaf,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trophy,
  Utensils,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import type {
  BannerPromoRank,
  PromoDealItem,
  WeeklyPromosResponse,
} from "@/lib/promos-engine";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import type { FavoriteMerchant, FlyerItem } from "@/lib/types";

type AspectTab =
  | "all"
  | "surprises"
  | "proteines"
  | "fruits_legumes"
  | "essentiels"
  | "fidelite_eclair";

interface PromosViewProps {
  postalCode: string;
  defaultHalal: boolean;
  favoriteMerchants: FavoriteMerchant[];
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
}

const ASPECT_TABS: Array<{ id: AspectTab; label: string; emoji: string }> = [
  { id: "all", label: "Vue complète", emoji: "✨" },
  { id: "surprises", label: "Top surprises", emoji: "🔥" },
  { id: "proteines", label: "Viandes & protéines", emoji: "🥩" },
  { id: "fruits_legumes", label: "Fruits & légumes", emoji: "🥬" },
  { id: "essentiels", label: "Essentiels & garde-manger", emoji: "🧈" },
  { id: "fidelite_eclair", label: "Points & offres éclair", emoji: "🎁" },
];

function PromoDealCard({
  item,
  inList,
  onSelect,
  onAdd,
}: {
  item: PromoDealItem;
  inList: boolean;
  onSelect: () => void;
  onAdd: () => void;
}) {
  const topTrap = item.trapWarnings?.[0];

  return (
    <div
      onClick={onSelect}
      className="qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white"
    >
      {/* Image Stage */}
      <div className="qc-keep-light relative flex h-36 w-full items-center justify-center bg-[#FAF8F4] border-b border-[#EFEAE0] p-3">
        {item.cutoutImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.cutoutImageUrl}
            alt={item.name}
            loading="lazy"
            className="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
          />
        ) : (
          <span className="text-4xl">{getFoodEmoji(item.name, item.aisle)}</span>
        )}

        {/* Top-left Surprise Pill */}
        <span
          className={`absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-xs ${
            item.isHistoricalLow
              ? "bg-[#114B3C] text-white"
              : item.discountPercent && item.discountPercent >= 40
                ? "bg-[#D94E28] text-white"
                : "bg-[#B87A14] text-white"
          }`}
        >
          {item.surpriseTag}
        </span>

        {/* Top-right Official Banner Badge */}
        <div className="absolute top-2 right-2 flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white/95 px-1.5 py-1 shadow-xs max-w-[100px]">
          {item.merchantLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.merchantLogo}
              alt={item.merchant}
              className="h-4 max-w-[68px] object-contain"
            />
          ) : (
            <span className="text-[10px] font-extrabold text-[#181C1A] truncate">
              {item.merchant}
            </span>
          )}
        </div>

        {/* Bottom-left Score /10 */}
        <span className="absolute bottom-2 left-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-white">
          {item.quickScore10.toFixed(1).replace(".", ",")}/10
        </span>

        {item.seasonBadge && (
          <span className="absolute bottom-2 right-2 rounded-full bg-white/95 border border-[#E5DFD3] px-2 py-0.5 text-[9px] font-bold text-[#114B3C]">
            {item.seasonBadge}
          </span>
        )}
      </div>

      {/* Card Body */}
      <div className="p-3 flex flex-col gap-2 flex-1">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#7F8782] truncate">
            {item.merchant} · {item.aisle}
          </div>
          <h4 className="font-extrabold text-xs sm:text-sm text-[#181C1A] line-clamp-2 leading-snug mt-0.5">
            {item.name}
          </h4>
        </div>

        {/* Intelligent "Why it's a surprise" callout */}
        <div className="rounded-lg bg-[#F3FAF7] border border-[#B6DDD0] px-2.5 py-1.5 text-[11px] font-semibold text-[#114B3C] leading-snug">
          {item.surpriseReason}
        </div>

        {/* Optional Trap Notice */}
        {topTrap && (
          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8F5D0B] bg-[#FDF4E3] border border-[#ECD5A6] rounded-md px-2 py-0.5">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="truncate">{topTrap.badge}</span>
          </div>
        )}

        {/* Price + Quick Add */}
        <div className="mt-auto pt-1.5 flex items-end justify-between gap-2 border-t border-[#EFEAE0]">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-black text-[#D94E28] tabular-nums leading-none">
                {item.priceDisplay}
              </span>
              {item.originalPrice && item.price && item.originalPrice > item.price && (
                <span className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums">
                  {item.originalPrice.toFixed(2).replace(".", ",")} $
                </span>
              )}
            </div>
            {item.unitInfo?.displayBadge && (
              <div className="text-[10px] font-mono font-semibold text-[#535C57] mt-0.5 truncate">
                {item.unitInfo.displayBadge}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              inList
                ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
            }`}
            aria-label={inList ? "Déjà dans ta liste" : `Ajouter ${item.name} à la liste`}
          >
            {inList ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {inList ? "Ajouté" : "Liste"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PromoSection({
  title,
  subtitle,
  icon,
  items,
  isInList,
  onSelectItem,
  onAddToList,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  items: PromoDealItem[];
  isInList: (id: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F2EE] text-[#114B3C]">
            {icon}
          </div>
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-[#181C1A]">{title}</h3>
            <p className="text-xs text-[#535C57]">{subtitle}</p>
          </div>
        </div>
        <span className="rounded-full bg-[#EFEAE0] px-2.5 py-0.5 text-[11px] font-bold text-[#535C57]">
          {items.length} offre{items.length > 1 ? "s" : ""}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {items.map((item) => (
          <PromoDealCard
            key={`${item.merchant}-${item.id}`}
            item={item}
            inList={isInList(item.id)}
            onSelect={() => onSelectItem(item)}
            onAdd={() => onAddToList(item)}
          />
        ))}
      </div>
    </section>
  );
}

export function PromosView({
  postalCode,
  defaultHalal,
  favoriteMerchants,
  isInList,
  onSelectItem,
  onAddToList,
}: PromosViewProps) {
  const [aspect, setAspect] = useState<AspectTab>("all");
  const [halalOnly, setHalalOnly] = useState(defaultHalal);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [noTrapsOnly, setNoTrapsOnly] = useState(false);
  const [selectedBanner, setSelectedBanner] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [cacheTick, setCacheTick] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const favNamesParam = useMemo(
    () =>
      favoritesOnly && favoriteMerchants.length > 0
        ? favoriteMerchants.map((m) => m.merchantName).join(",")
        : "",
    [favoritesOnly, favoriteMerchants]
  );

  const cacheKey = `promos:${postalCode}:${halalOnly ? "1" : "0"}:${noTrapsOnly ? "1" : "0"}:${favNamesParam}`;
  void cacheTick;
  const data = getClientCache<WeeklyPromosResponse>(cacheKey) ?? null;
  const loading = !data && !errorMsg;

  useEffect(() => {
    const existing = getClientCache<WeeklyPromosResponse>(cacheKey);
    if (existing && refreshNonce === 0) return;

    let cancelled = false;
    const qs = new URLSearchParams({
      postalCode,
      ...(halalOnly ? { halal: "1" } : {}),
      ...(noTrapsOnly ? { noTraps: "1" } : {}),
      ...(favNamesParam ? { merchants: favNamesParam } : {}),
    });

    fetch(`/api/promos?${qs.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<WeeklyPromosResponse>;
      })
      .then((payload) => {
        if (cancelled) return;
        setClientCache(cacheKey, payload);
        setErrorMsg(null);
        setCacheTick((t) => t + 1);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg("Impossible de charger les grandes promotions pour le moment.");
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, postalCode, halalOnly, noTrapsOnly, favNamesParam, refreshNonce]);

  const filterByBanner = (list: PromoDealItem[]) =>
    selectedBanner
      ? list.filter((i) => i.merchant.toLowerCase() === selectedBanner.toLowerCase())
      : list;

  const surprises = useMemo(
    () => filterByBanner(data?.biggestSurprises ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.biggestSurprises, selectedBanner]
  );
  const proteins = useMemo(
    () => filterByBanner(data?.proteinShocks ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.proteinShocks, selectedBanner]
  );
  const produce = useMemo(
    () => filterByBanner(data?.produceSurprises ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.produceSurprises, selectedBanner]
  );
  const essentials = useMemo(
    () => filterByBanner(data?.pantryDairyHits ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.pantryDairyHits, selectedBanner]
  );
  const loyaltyFlash = useMemo(
    () => filterByBanner(data?.loyaltyAndFlash ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.loyaltyAndFlash, selectedBanner]
  );

  return (
    <div className="space-y-5">
      {/* Hero Weekly Surprises Digest */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FCECE7] border border-[#F2C3B5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#D94E28]">
              <Flame className="h-3.5 w-3.5" />
              Radar intelligent de la semaine · {postalCode}
            </div>
            <h1 className="text-lg sm:text-xl font-black text-[#181C1A] tracking-tight">
              Les grandes promotions &amp; surprises de la semaine
            </h1>
            <p className="text-xs sm:text-sm text-[#535C57]">
              {data?.headline ??
                "Analyse en direct des circulaires du Québec pour repérer les vrais chocs de prix, records historiques et offres rares…"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:border-[#114B3C] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualiser
          </button>
        </div>

        {/* 4 Live KPI Cards */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                Vraies surprises 8/10+
              </div>
              <div className="mt-0.5 font-mono text-xl font-black text-[#114B3C]">
                {data.stats.greatDealsCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                Records historiques
              </div>
              <div className="mt-0.5 font-mono text-xl font-black text-[#D94E28]">
                {data.stats.historicalLowsCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                Plus gros rabais
              </div>
              <div className="mt-0.5 font-mono text-xl font-black text-[#B87A14]">
                {data.stats.maxDiscountPercent ? `-${data.stats.maxDiscountPercent} %` : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                Bannières comparées
              </div>
              <div className="mt-0.5 font-mono text-xl font-black text-[#181C1A]">
                {data.stats.bannersCount}
              </div>
            </div>
          </div>
        )}

        {/* Smart Filters + Aspect Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[#EFEAE0]">
          <div className="flex flex-wrap items-center gap-1.5">
            {ASPECT_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAspect(t.id)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  aspect === t.id
                    ? "bg-[#114B3C] text-white shadow-xs"
                    : "bg-[#EFEAE0] text-[#535C57] hover:bg-[#E5DFD3]"
                }`}
              >
                <span>{t.emoji}</span>
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHalalOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer ${
                halalOnly
                  ? "border-[#114B3C] bg-[#114B3C] text-white"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
              }`}
            >
              🌙 Halal
            </button>

            <button
              type="button"
              disabled={favoriteMerchants.length === 0}
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                favoritesOnly
                  ? "border-[#D94E28] bg-[#D94E28] text-white"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#D94E28]"
              }`}
              title={
                favoriteMerchants.length === 0
                  ? "Épingle au moins une bannière en favori pour activer ce filtre"
                  : "Afficher seulement mes bannières favorites"
              }
            >
              <Heart className={`h-3 w-3 ${favoritesOnly ? "fill-current" : ""}`} />
              Mes bannières
            </button>

            <button
              type="button"
              onClick={() => setNoTrapsOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer ${
                noTrapsOnly
                  ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
              }`}
              title="Exclure les offres qui exigent un achat multiple ou une carte membre"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Sans pièges
            </button>
          </div>
        </div>
      </div>

      {/* Duel des bannières cette semaine (Official HD Logos) */}
      {data && data.bannerLeaderboard.length > 0 && (
        <div className="qc-card p-4 bg-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#B87A14]" />
              <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                Duel des bannières cette semaine
              </h2>
              <span className="text-[11px] text-[#535C57] hidden sm:inline">
                — clique sur une bannière pour filtrer ses meilleures surprises
              </span>
            </div>
            {selectedBanner && (
              <button
                type="button"
                onClick={() => setSelectedBanner(null)}
                className="inline-flex items-center gap-1 rounded-full bg-[#FCECE7] px-2.5 py-1 text-[11px] font-bold text-[#D94E28] cursor-pointer"
              >
                <X className="h-3 w-3" />
                Filtre : {selectedBanner}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {data.bannerLeaderboard.slice(0, 5).map((b: BannerPromoRank, idx) => {
              const active = selectedBanner?.toLowerCase() === b.merchant.toLowerCase();
              return (
                <button
                  key={b.merchant}
                  type="button"
                  onClick={() =>
                    setSelectedBanner((curr) =>
                      curr?.toLowerCase() === b.merchant.toLowerCase() ? null : b.merchant
                    )
                  }
                  className={`rounded-xl border p-3 text-left transition cursor-pointer flex flex-col gap-2 ${
                    active
                      ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/25"
                      : "border-[#E5DFD3] bg-[#FAF8F4] hover:border-[#D5CEC0]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-black ${
                        idx === 0
                          ? "bg-[#B87A14] text-white"
                          : idx === 1
                            ? "bg-[#114B3C] text-white"
                            : "bg-[#EFEAE0] text-[#535C57]"
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-[11px] font-extrabold text-[#114B3C]">
                      {b.greatDealCount} aubaine{b.greatDealCount > 1 ? "s" : ""}
                    </span>
                  </div>

                  <div className="qc-keep-light h-10 w-full rounded-lg border border-[#EFEAE0] bg-white px-2 py-1 flex items-center justify-center">
                    {b.merchantLogo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={b.merchantLogo}
                        alt={b.merchant}
                        className="max-h-7 max-w-[110px] object-contain"
                      />
                    ) : (
                      <span className="text-xs font-extrabold text-[#181C1A] truncate">
                        {b.merchant}
                      </span>
                    )}
                  </div>

                  <div className="text-[10px] text-[#535C57] truncate">
                    Vedette : <strong className="text-[#181C1A]">{b.topDealPriceDisplay}</strong>{" "}
                    {b.topDealName}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="qc-card h-64 animate-pulse bg-white p-3" />
          ))}
        </div>
      )}

      {/* Error State */}
      {errorMsg && !data && (
        <div className="qc-card p-8 text-center space-y-2 bg-white">
          <p className="font-bold text-[#181C1A]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Multi-Aspect Sections */}
      {data && (
        <div className="space-y-7">
          {(aspect === "all" || aspect === "surprises") && (
            <PromoSection
              title="🔥 Les plus grosses surprises de la semaine"
              subtitle="Records historiques vérifiés, chutes de prix rares (35 %+) et notes 8/10+ toutes bannières confondues."
              icon={<Sparkles className="h-4 w-4" />}
              items={surprises}
              isInList={isInList}
              onSelectItem={onSelectItem}
              onAddToList={onAddToList}
            />
          )}

          {(aspect === "all" || aspect === "proteines") && (
            <PromoSection
              title="🥩 Chocs Viandes, Volailles & Protéines"
              subtitle="Les meilleurs prix au kilo / à la livre sur les protéines pour faire le plein et congeler."
              icon={<Utensils className="h-4 w-4" />}
              items={proteins}
              isInList={isInList}
              onSelectItem={onSelectItem}
              onAddToList={onAddToList}
            />
          )}

          {(aspect === "all" || aspect === "fruits_legumes") && (
            <PromoSection
              title="🥬 Surprises Fruits & Légumes frais"
              subtitle="Couplé au calendrier saisonnier du Québec : pics de saison et aubaines rares hors-saison."
              icon={<Leaf className="h-4 w-4" />}
              items={produce}
              isInList={isInList}
              onSelectItem={onSelectItem}
              onAddToList={onAddToList}
            />
          )}

          {(aspect === "all" || aspect === "essentiels") && (
            <PromoSection
              title="🧈 Essentiels, Produits laitiers & Garde-manger"
              subtitle="Beurre, fromages, café, pâtes, huiles et produits du quotidien sous leur prix habituel."
              icon={<ShoppingBag className="h-4 w-4" />}
              items={essentials}
              isInList={isInList}
              onSelectItem={onSelectItem}
              onAddToList={onAddToList}
            />
          )}

          {(aspect === "all" || aspect === "fidelite_eclair") && (
            <PromoSection
              title="🎁 Surprises Points Fidélité & Offres éclair"
              subtitle="Gros retours PC Optimum / Scène+ / Moi qui abaissent le prix net + promos courtes 1–3 jours."
              icon={<Gift className="h-4 w-4" />}
              items={loyaltyFlash}
              isInList={isInList}
              onSelectItem={onSelectItem}
              onAddToList={onAddToList}
            />
          )}

          {/* Empty state when filters narrow to 0 */}
          {surprises.length === 0 &&
            proteins.length === 0 &&
            produce.length === 0 &&
            essentials.length === 0 &&
            loyaltyFlash.length === 0 && (
              <div className="qc-card p-8 text-center space-y-2 bg-white">
                <Award className="h-8 w-8 mx-auto text-[#7F8782]" />
                <p className="font-bold text-[#181C1A]">
                  Aucune promotion ne correspond à cette combinaison de filtres
                </p>
                <p className="text-xs text-[#535C57]">
                  Essaie de retirer le filtre bannière ou « Sans pièges » pour voir toutes les
                  surprises de la semaine.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBanner(null);
                    setHalalOnly(false);
                    setFavoritesOnly(false);
                    setNoTrapsOnly(false);
                    setAspect("all");
                  }}
                  className="mt-2 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Réinitialiser les filtres
                </button>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
