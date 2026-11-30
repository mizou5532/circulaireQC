"use client";

import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { StoreListsManager } from "./StoreListsManager";
import { parseAlertInput, selectAlertMatches } from "@/lib/alert-matching";
import { dedupeFavoriteMerchants } from "@/lib/dedupe";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  Calendar,
  Flame,
  Heart,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD, normalizeSearchText } from "@/lib/pricing";
import {
  getBannerTheme,
  getFoodEmoji,
  resolveHighResBannerLogo,
} from "@/lib/search-taxonomy";
import type { CustomStoreFilter, FavoriteMerchant, FavoriteProduct, FlyerItem, FlyerSummary } from "@/lib/types";

interface FavoritesViewProps {
  postalCode: string;
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onRemoveFavoriteMerchant: (merchantId: number) => void;
  onToggleFavoriteMerchant?: (flyer: FlyerSummary) => void;
  onAddFavoriteProduct: (query: string, targetPrice: number | null, label?: string) => void;
  onRemoveFavoriteProduct: (id: string) => void;
  onAddStarterStores: () => void;
  onAddStarterProducts: () => void;
  onSelectItem: (item: FlyerItem) => void;
  /** V3.5 (A8) : pendant le chargement, jamais « En attente du prochain circulaire ». */
  flyersLoading?: boolean;
  /** V3.5 (P1-M3) : listes de magasins favoris gérables depuis Favoris. */
  customStoreFilters?: CustomStoreFilter[];
  onSaveCustomStoreFilter?: (filter: CustomStoreFilter) => void;
  onDeleteCustomStoreFilter?: (id: string) => void;
  onAddToList: (item: FlyerItem) => void;
}

function shortFrDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
}

const HALAL_QUICK_ALERTS: Array<{ query: string; target: number; emoji: string }> = [
  { query: "Poulet halal", target: 6.49, emoji: "🍗" },
  { query: "Bœuf halal", target: 6.99, emoji: "🥩" },
  { query: "Beurre", target: 4.99, emoji: "🧈" },
  { query: "Fromage cheddar", target: 4.99, emoji: "🧀" },
  { query: "Œufs", target: 3.49, emoji: "🥚" },
  { query: "Fraises", target: 2.99, emoji: "🍓" },
];

/** V3.5 (P1-12) : vignette avec repli emoji si le CDN Flipp échoue (fini les carrés blancs). */
function SafeThumb({ src, alt, fallback }: { src: string | null | undefined; alt: string; fallback: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="h-12 w-12 rounded-lg bg-[#FAF8F4] flex items-center justify-center text-lg shrink-0 border border-[#EFEAE0]"
        aria-hidden
      >
        {fallback}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-12 w-12 rounded-lg object-contain bg-[#FAF8F4] p-1 border border-[#EFEAE0] shrink-0"
    />
  );
}

export function FavoritesView({
  postalCode,
  flyers,
  favoriteMerchants,
  favoriteProducts,
  onOpenFlyer,
  onRemoveFavoriteMerchant,
  onToggleFavoriteMerchant,
  onAddFavoriteProduct,
  onRemoveFavoriteProduct,
  onAddStarterStores,
  onAddStarterProducts,
  onSelectItem,
  onAddToList,
  flyersLoading = false,
  customStoreFilters = [],
  onSaveCustomStoreFilter,
  onDeleteCustomStoreFilter,
}: FavoritesViewProps) {
  const [newQuery, setNewQuery] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [pickerBanner, setPickerBanner] = useState<{
    merchantName: string;
    merchantLogo: string | null;
    flyers: FlyerSummary[];
  } | null>(null);
  const favSignature = `favs:v35:${postalCode}:${favoriteProducts.map((f) => f.id).join(",")}`;
  const [cacheTick, setCacheTick] = useState(0);

  void cacheTick;
  const cachedMatches = favoriteProducts.length
    ? getClientCache<Record<string, FlyerItem[]>>(favSignature)
    : {};
  const matchesByFavId = cachedMatches ?? {};
  const checking = favoriteProducts.length > 0 && cachedMatches === undefined;

  useEffect(() => {
    if (!favoriteProducts.length) return;
    if (getClientCache<Record<string, FlyerItem[]>>(favSignature) !== undefined) return;
    let cancelled = false;

    Promise.all(
      favoriteProducts.map(async (fav) => {
        const searchKey = `search:v2:${fav.query.trim().toLowerCase()}:${postalCode}`;
        const existing = getClientCache<FlyerItem[]>(searchKey);
        if (existing) {
          // V3.5 (P1-12) : correspondances filtrées par garde alimentaire + intention de famille
          return [fav.id, selectAlertMatches(existing, fav.query)] as const;
        }
        try {
          const r = await fetch(
            `/api/search?q=${encodeURIComponent(fav.query)}&postalCode=${encodeURIComponent(
              postalCode
            )}`
          );
          const data = (await r.json()) as { items?: FlyerItem[] };
          const all = data.items ?? [];
          setClientCache(searchKey, all);
          return [fav.id, selectAlertMatches(all, fav.query)] as const;
        } catch {
          return [fav.id, []] as const;
        }
      })
    ).then((entries) => {
      if (!cancelled) {
        setClientCache(favSignature, Object.fromEntries(entries));
        setCacheTick((t) => t + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [favoriteProducts, postalCode, favSignature]);

  // Suggest other popular Quebec banners the user hasn't favorited yet
  const suggestedBanners = useMemo(() => {
    const favKeys = new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName)));
    const seen = new Set<string>();
    const list: FlyerSummary[] = [];
    for (const f of flyers) {
      if (!f.isMajorQuebecGrocery) continue;
      const key = merchantCanonicalKey(f.merchant);
      if (favKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      list.push(f);
      if (list.length >= 6) break;
    }
    return list;
  }, [flyers, favoriteMerchants]);

  const handleBannerCardClick = (
    merchantName: string,
    merchantLogo: string | null,
    matchingFlyers: FlyerSummary[]
  ) => {
    if (matchingFlyers.length === 0) return;
    if (matchingFlyers.length === 1) {
      onOpenFlyer(matchingFlyers[0]);
    } else {
      setPickerBanner({ merchantName, merchantLogo, flyers: matchingFlyers });
    }
  };

  return (
    <div className="space-y-6">
      {/* HERO FAVORITE BANNERS — Large, colorful, vibrant & fully clickable! */}
      <section className="qc-card overflow-hidden bg-white">
        <div className="border-b border-[#EFEAE0] bg-gradient-to-r from-[#FFF6F2] via-white to-[#F3FAF7] px-5 py-4 sm:px-6 sm:py-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-[#181C1A] flex items-center gap-2">
              <Heart className="h-5 w-5 text-[#D94E28] fill-current" />
              Mes bannières favorites
              {favoriteMerchants.length > 0 && (
                <span className="rounded-full bg-[#FCECE7] px-2.5 py-0.5 text-xs font-extrabold text-[#D94E28]">
                  {favoriteMerchants.length}
                </span>
              )}
            </h2>
            <p className="text-xs sm:text-sm text-[#535C57] mt-0.5">
              Clique directement sur une bannière pour ouvrir son circulaire — tes favoris remontent
              toujours en premier dès la sortie du mercredi ! ✨
            </p>
          </div>
          {favoriteMerchants.length < 4 && (
            <button
              type="button"
              onClick={onAddStarterStores}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0C392D] transition cursor-pointer shadow-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              + Grandes épiceries QC
            </button>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {favoriteMerchants.length === 0 ? (
            <div className="rounded-2xl bg-gradient-to-br from-[#FAF8F4] to-[#F3FAF7] border-2 border-dashed border-[#D4E6DF] p-8 text-center space-y-4">
              <div className="text-4xl">🏪✨</div>
              <div>
                <h3 className="font-extrabold text-base text-[#181C1A]">
                  Tes épiceries préférées au bout des doigts
                </h3>
                <p className="text-xs sm:text-sm text-[#535C57] mt-1 max-w-md mx-auto">
                  Épingle tes bannières habituelles en 1 clic pour voir immédiatement leurs nouveaux
                  circulaires et avant-premières.
                </p>
              </div>
              <button
                type="button"
                onClick={onAddStarterStores}
                className="inline-flex items-center gap-2 rounded-xl bg-[#114B3C] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#0C392D] transition cursor-pointer shadow-sm"
              >
                <Sparkles className="h-4 w-4" />
                Épingler les grandes épiceries QC (Maxi, Super C, IGA, Metro, Provigo, Walmart)
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {dedupeFavoriteMerchants(favoriteMerchants).map((fav) => {
                // V3.5 (P1-7) : résolution par bannière canonique (Costco Flipp vs 990000001)
                const favKey = merchantCanonicalKey(fav.merchantName);
                const matchingFlyers = flyers.filter(
                  (f) => f.merchantId === fav.merchantId || merchantCanonicalKey(f.merchant) === favKey
                );
                const primaryFlyer = matchingFlyers[0];
                const hasPreview = matchingFlyers.some((f) => f.status === "preview");
                const theme = getBannerTheme(fav.merchantName);

                return (
                  <div
                    key={fav.merchantId}
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      handleBannerCardClick(fav.merchantName, fav.merchantLogo, matchingFlyers)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleBannerCardClick(fav.merchantName, fav.merchantLogo, matchingFlyers);
                      }
                    }}
                    className={`group relative overflow-hidden rounded-2xl border border-[#E5DFD3] bg-white shadow-xs transition-all duration-200 ${
                      primaryFlyer
                        ? "cursor-pointer hover:-translate-y-1 hover:shadow-lg hover:border-[#114B3C]/40"
                        : "opacity-75"
                    }`}
                  >
                    {/* Vibrant Brand-Tinted Header Stage */}
                    <div
                      className="relative h-32 px-5 flex items-center justify-center overflow-hidden"
                      style={{
                        background: `linear-gradient(135deg, ${theme.bgFrom} 0%, ${theme.bgTo} 100%)`,
                      }}
                    >
                      {/* Subtle decorative radial glow */}
                      <div
                        className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full opacity-20 blur-xl"
                        style={{ backgroundColor: theme.accent }}
                      />

                      {/* Remove button (top-right) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFavoriteMerchant(fav.merchantId);
                        }}
                        className="absolute top-2.5 right-2.5 rounded-full bg-black/25 p-1.5 text-white/80 hover:bg-[#D94E28] hover:text-white transition cursor-pointer backdrop-blur-xs"
                        aria-label={`Retirer ${fav.merchantName}`}
                        title="Retirer des favoris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>

                      {/* Status badge (top-left) */}
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        {hasPreview ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD100] px-2.5 py-0.5 text-[10px] font-extrabold text-[#181C1A] shadow-xs">
                            <Sparkles className="h-3 w-3" />
                            Avant-première !
                          </span>
                        ) : matchingFlyers.length > 1 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-extrabold text-[#181C1A] shadow-xs">
                            <Layers className="h-3 w-3 text-[#114B3C]" />
                            {matchingFlyers.length} circulaires
                          </span>
                        ) : primaryFlyer ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/20 backdrop-blur-xs px-2.5 py-0.5 text-[10px] font-bold text-white">
                            {theme.emoji} Actif cette semaine
                          </span>
                        ) : null}
                      </div>

                      {/* Crisp HD Logo on clean floating badge */}
                      <div className="h-20 w-40 rounded-2xl bg-white/98 shadow-md p-2.5 flex items-center justify-center transition duration-200 group-hover:scale-105">
                        {(() => {
                          const hdLogo = resolveHighResBannerLogo(fav.merchantName, fav.merchantLogo);
                          return hdLogo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={hdLogo}
                              alt={fav.merchantName}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <Store className="h-8 w-8 text-[#114B3C]" />
                          );
                        })()}
                      </div>
                    </div>

                    {/* Interactive Card Footer */}
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-extrabold text-base text-[#181C1A] truncate flex items-center gap-1.5">
                          <span>{fav.merchantName}</span>
                        </div>
                        <div className="text-xs text-[#535C57] mt-0.5 flex items-center gap-1.5">
                          {primaryFlyer ? (
                            <>
                              <Calendar className="h-3 w-3 text-[#7F8782] shrink-0" />
                              <span className="truncate">
                                {shortFrDate(primaryFlyer.validFrom)} –{" "}
                                {shortFrDate(primaryFlyer.validTo)}
                              </span>
                            </>
                          ) : flyersLoading ? (
                            <span className="inline-flex items-center gap-1 text-[#7F8782]">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-[#CFC6B5]" />
                              Chargement des circulaires…
                            </span>
                          ) : (
                            <span>En attente du prochain circulaire</span>
                          )}
                        </div>
                      </div>

                      {primaryFlyer && (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-[#F3FAF7] border border-[#D4E6DF] px-3 py-1.5 text-xs font-extrabold text-[#114B3C] group-hover:bg-[#114B3C] group-hover:text-white transition shrink-0">
                          {matchingFlyers.length > 1 ? "Choisir" : "Feuilleter"}
                          <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick-add suggested banners strip so the section feels alive & customizable */}
          {onToggleFavoriteMerchant && suggestedBanners.length > 0 && (
            <div className="pt-3 border-t border-[#EFEAE0] space-y-2.5">
              <div className="text-xs font-bold text-[#535C57] flex items-center gap-1.5">
                <span>✨</span> Ajouter rapidement d&apos;autres bannières autour de {postalCode} :
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestedBanners.map((f) => (
                  <button
                    key={f.merchantId}
                    type="button"
                    onClick={() => onToggleFavoriteMerchant(f)}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#F3FAF7] hover:text-[#114B3C] transition cursor-pointer"
                  >
                    {f.merchantLogo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={f.merchantLogo}
                        alt=""
                        className="h-5 w-5 rounded object-contain bg-white p-0.5"
                      />
                    ) : (
                      <span>{getBannerTheme(f.merchant).emoji}</span>
                    )}
                    <span>{f.merchant}</span>
                    <Plus className="h-3.5 w-3.5 text-[#114B3C]" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* WATCHED PRODUCTS & PRICE ALERTS — Playful emojis & live visual deal cards */}
      <section className="qc-card overflow-hidden bg-white">
        <div className="border-b border-[#EFEAE0] bg-gradient-to-r from-[#F3FAF7] via-white to-[#FDF4E3]/50 px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold text-[#181C1A] flex items-center gap-2">
              <Bell className="h-5 w-5 text-[#114B3C]" />
              🎯 Produits favoris & Alertes de prix cible
            </h2>
            <p className="text-xs sm:text-sm text-[#535C57] mt-0.5">
              Définis tes aliments essentiels et ton prix idéal : CirculaireQC repère automatiquement
              les aubaines de la semaine.
            </p>
          </div>
          {checking && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F2EE] px-3 py-1 text-xs text-[#114B3C] font-bold">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Scan des circulaires…
            </span>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {/* Add new watched product */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newQuery.trim()) return;
              // V3.5 (P1-12) : libellé personnel ≠ requête Flipp (« Beurre test QA ≤ 4,99 $ » → « beurre »)
              const parsed = parseAlertInput(newQuery, newTarget);
              onAddFavoriteProduct(parsed.query, parsed.targetPrice, parsed.label);
              setNewQuery("");
              setNewTarget("");
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={newQuery}
              onChange={(e) => setNewQuery(e.target.value)}
              placeholder="Produit à surveiller (ex. 🍗 Poulet halal, 🧈 Beurre, ☕ Café…)"
              className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2.5 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
            <div className="relative sm:w-44">
              <input
                type="text"
                value={newTarget}
                onChange={(e) => setNewTarget(e.target.value)}
                placeholder="Prix cible (ex. 4.99)"
                className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2.5 pr-7 font-mono text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
              <span className="absolute right-3 top-2.5 text-sm text-[#7F8782]">$</span>
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#114B3C] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0C392D] transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Surveiller
            </button>
          </form>

          {favoriteProducts.length === 0 ? (
            <div className="rounded-2xl bg-[#FAF8F4] border border-[#EFEAE0] p-6 text-center space-y-4">
              <div className="text-3xl">🔔 🍗 🧈 🧀 🍓 ☕</div>
              <p className="text-xs sm:text-sm text-[#535C57] max-w-lg mx-auto">
                Ajoute un produit ci-dessus, clique un essentiel rapide, ou démarre avec notre panier
                de surveillance québécois :
              </p>

              {/* Quick 1-click emoji alerts */}
              <div className="flex flex-wrap justify-center gap-2">
                {HALAL_QUICK_ALERTS.map((q) => (
                  <button
                    key={q.query}
                    type="button"
                    onClick={() => onAddFavoriteProduct(q.query, q.target)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#F3FAF7] hover:text-[#114B3C] transition cursor-pointer"
                  >
                    <span>{q.emoji}</span>
                    <span>{q.query}</span>
                    <span className="font-mono text-[10px] text-[#114B3C]">
                      ≤ {formatCAD(q.target)}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onAddStarterProducts}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D94E28] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#BE411E] transition cursor-pointer shadow-xs"
              >
                <Flame className="h-4 w-4" />
                Tout suivre d&apos;un coup (Beurre, Poulet, Fromage, Œufs, Café, Fraises)
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {favoriteProducts.map((fav) => {
                const offers = matchesByFavId[fav.id] ?? [];
                const best = offers[0];
                const hitTarget =
                  best &&
                  best.price !== null &&
                  fav.targetPrice !== null &&
                  best.price <= fav.targetPrice;

                return (
                  <div
                    key={fav.id}
                    className={`rounded-2xl border p-4 space-y-3 transition ${
                      hitTarget
                        ? "border-[#114B3C] bg-[#F3FAF7] shadow-xs"
                        : "border-[#E5DFD3] bg-[#FAF8F4]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-xl">{getFoodEmoji(fav.label)}</span>
                        <span className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                          {fav.label}
                        </span>
                        {normalizeSearchText(fav.label) !== normalizeSearchText(fav.query) && (
                          <span className="text-[11px] text-[#7F8782]">
                            Recherche : « {fav.query} »
                          </span>
                        )}
                        {fav.targetPrice && (
                          <span className="rounded-full bg-white border border-[#E5DFD3] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#535C57]">
                            🎯 Cible ≤ {formatCAD(fav.targetPrice)}
                          </span>
                        )}
                        {hitTarget && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#114B3C] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                            <Flame className="h-3 w-3" />
                            Objectif atteint !
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveFavoriteProduct(fav.id)}
                        className="rounded-lg p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                        aria-label={`Supprimer ${fav.label}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {offers.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {offers.map((offer) => (
                          <div
                            key={`${offer.flyerId}-${offer.id}`}
                            onClick={() => onSelectItem(offer)}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E5DFD3] bg-white p-2.5 hover:border-[#114B3C] hover:shadow-xs transition cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <SafeThumb
                                src={offer.cutoutImageUrl}
                                alt={offer.name}
                                fallback={getFoodEmoji(offer.name)}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-[#114B3C] truncate">
                                  {offer.merchant}
                                </div>
                                <div className="text-xs text-[#181C1A] font-semibold line-clamp-1">
                                  {offer.name}
                                </div>
                                <div className="font-mono text-sm font-black text-[#D94E28]">
                                  {offer.priceDisplay}
                                </div>
                              </div>
                            </div>

                            <button
                              aria-label="Ajouter à ma liste"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddToList(offer);
                              }}
                              className="rounded-lg bg-[#114B3C] p-1.5 text-white hover:bg-[#0C392D] shrink-0 cursor-pointer"
                              title="Ajouter à ma liste"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#7F8782]">
                        {checking
                          ? "Scan des circulaires québécois en cours…"
                          : "Aucun spécial correspondant trouvé cette semaine."}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Multi-Flyer Picker Modal when clicking a Favorite Banner that has 2+ active circulars */}
      {pickerBanner && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPickerBanner(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-[#E5DFD3] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#EFEAE0] px-5 py-4">
              <div className="flex items-center gap-3">
                {pickerBanner.merchantLogo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={pickerBanner.merchantLogo}
                    alt={pickerBanner.merchantName}
                    className="h-10 w-16 object-contain"
                  />
                )}
                <div>
                  <h3 className="font-extrabold text-base text-[#181C1A]">
                    {pickerBanner.merchantName}
                  </h3>
                  <p className="text-xs text-[#535C57]">
                    {pickerBanner.flyers.length} circulaires disponibles — choisis celui à ouvrir :
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPickerBanner(null)}
                aria-label="Fermer le choix de circulaire"
                className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {pickerBanner.flyers.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setPickerBanner(null);
                    onOpenFlyer(f);
                  }}
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3.5 text-left hover:border-[#114B3C] hover:bg-[#F3FAF7] transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-extrabold text-sm text-[#181C1A] truncate">{formatQuebecFlyerTitle(f.name)}</div>
                    <div className="text-xs text-[#535C57] mt-0.5 flex items-center gap-1.5">
                      <Calendar className="h-3 w-3 text-[#7F8782]" />
                      {shortFrDate(f.validFrom)} – {shortFrDate(f.validTo)}
                      {f.status === "preview" && (
                        <span className="rounded-full bg-[#FDF4E3] px-2 py-0.5 text-[10px] font-bold text-[#8F5D0B]">
                          ✨ Avant-première
                        </span>
                      )}
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#114B3C] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {onSaveCustomStoreFilter && onDeleteCustomStoreFilter && (
        <StoreListsManager
          lists={customStoreFilters}
          flyers={flyers}
          favoriteMerchants={favoriteMerchants}
          onSave={onSaveCustomStoreFilter}
          onDelete={onDeleteCustomStoreFilter}
        />
      )}
    </div>
  );
}
