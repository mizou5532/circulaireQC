"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  Flame,
  Heart,
  Loader2,
  Plus,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD } from "@/lib/pricing";
import type { FavoriteMerchant, FavoriteProduct, FlyerItem, FlyerSummary } from "@/lib/types";

interface FavoritesViewProps {
  postalCode: string;
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onRemoveFavoriteMerchant: (merchantId: number) => void;
  onAddFavoriteProduct: (query: string, targetPrice: number | null) => void;
  onRemoveFavoriteProduct: (id: string) => void;
  onAddStarterStores: () => void;
  onAddStarterProducts: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
}

export function FavoritesView({
  postalCode,
  flyers,
  favoriteMerchants,
  favoriteProducts,
  onOpenFlyer,
  onRemoveFavoriteMerchant,
  onAddFavoriteProduct,
  onRemoveFavoriteProduct,
  onAddStarterStores,
  onAddStarterProducts,
  onSelectItem,
  onAddToList,
}: FavoritesViewProps) {
  const [newQuery, setNewQuery] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const favSignature = `favs:${postalCode}:${favoriteProducts.map((f) => f.id).join(",")}`;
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
        const searchKey = `search:${fav.query.trim().toLowerCase()}:${postalCode}`;
        const existing = getClientCache<FlyerItem[]>(searchKey);
        if (existing) {
          const sorted = existing
            .filter((i) => i.price !== null)
            .sort((a, b) => (a.price ?? 999) - (b.price ?? 999))
            .slice(0, 3);
          return [fav.id, sorted] as const;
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
          const sorted = all
            .filter((i) => i.price !== null)
            .sort((a, b) => (a.price ?? 999) - (b.price ?? 999))
            .slice(0, 3);
          return [fav.id, sorted] as const;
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

  return (
    <div className="space-y-6">
      {/* Favorite Stores */}
      <section className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#181C1A] flex items-center gap-2">
              <Heart className="h-5 w-5 text-[#D94E28] fill-current" />
              Mes bannières favorites
            </h2>
            <p className="text-xs text-[#535C57] mt-0.5">
              Tes circulaires favoris remontent automatiquement en tête dès leur publication (y
              compris en avant-première).
            </p>
          </div>
        </div>

        {favoriteMerchants.length === 0 ? (
          <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-6 text-center space-y-3">
            <p className="text-xs text-[#535C57]">
              Aucun magasin favori pour l&apos;instant. Épingle tes bannières en 1 clic ou clique
              sur le cœur d&apos;un circulaire.
            </p>
            <button
              type="button"
              onClick={onAddStarterStores}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Épingler les grandes épiceries QC (Maxi, Super C, IGA, Metro, Provigo, Walmart)
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {favoriteMerchants.map((fav) => {
              const matchingFlyers = flyers.filter((f) => f.merchantId === fav.merchantId);
              const primaryFlyer = matchingFlyers[0];
              return (
                <div
                  key={fav.merchantId}
                  className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-lg bg-white border border-[#EFEAE0] p-1 flex items-center justify-center shrink-0">
                      {fav.merchantLogo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={fav.merchantLogo}
                          alt={fav.merchantName}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <Store className="h-5 w-5 text-[#114B3C]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-extrabold text-sm text-[#181C1A] truncate">
                        {fav.merchantName}
                      </div>
                      <div className="text-[11px] text-[#535C57]">
                        {primaryFlyer ? (
                          primaryFlyer.status === "preview" ? (
                            <span className="text-[#B87A14] font-bold inline-flex items-center gap-1">
                              <Sparkles className="h-3 w-3" />
                              Avant-première disponible !
                            </span>
                          ) : (
                            `${matchingFlyers.length} circulaire${
                              matchingFlyers.length > 1 ? "s" : ""
                            } actif${matchingFlyers.length > 1 ? "s" : ""}`
                          )
                        ) : (
                          "En attente du prochain circulaire"
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {primaryFlyer && (
                      <button
                        onClick={() => onOpenFlyer(primaryFlyer)}
                        className="rounded-lg bg-[#114B3C] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                      >
                        Ouvrir
                      </button>
                    )}
                    <button
                      onClick={() => onRemoveFavoriteMerchant(fav.merchantId)}
                      className="rounded-lg p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                      aria-label={`Retirer ${fav.merchantName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Watched Products & Price Alerts */}
      <section className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-[#181C1A] flex items-center gap-2">
              <Bell className="h-5 w-5 text-[#114B3C]" />
              Produits favoris & Alertes de prix cible
            </h2>
            <p className="text-xs text-[#535C57] mt-0.5">
              Définis tes produits récurrents et ton prix idéal : CirculaireQC scanne tous les
              circulaires québécois de la semaine.
            </p>
          </div>
          {checking && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#114B3C] font-semibold">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Vérification des prix…
            </span>
          )}
        </div>

        {/* Add new watched product */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newQuery.trim()) return;
            const parsed = Number.parseFloat(newTarget.replace(",", "."));
            onAddFavoriteProduct(
              newQuery.trim(),
              Number.isFinite(parsed) && parsed > 0 ? parsed : null
            );
            setNewQuery("");
            setNewTarget("");
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={newQuery}
            onChange={(e) => setNewQuery(e.target.value)}
            placeholder="Produit à surveiller (ex. Beurre, Café Kicking Horse, Saumon)…"
            className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
          />
          <div className="relative sm:w-40">
            <input
              type="text"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder="Prix cible (ex. 4.99)"
              className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2 pr-7 font-mono text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
            <span className="absolute right-3 top-2 text-sm text-[#7F8782]">$</span>
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#114B3C] px-4 py-2 text-sm font-bold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Surveiller
          </button>
        </form>

        {favoriteProducts.length === 0 ? (
          <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-6 text-center space-y-3">
            <p className="text-xs text-[#535C57]">
              Ajoute un produit ci-dessus ou démarre avec notre panier d&apos;essentiels québécois
              pour voir immédiatement quels prix cibles sont atteints cette semaine.
            </p>
            <button
              type="button"
              onClick={onAddStarterProducts}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D94E28] px-4 py-2 text-xs font-bold text-white hover:bg-[#BD3E1B] cursor-pointer"
            >
              <Flame className="h-3.5 w-3.5" />
              Suivre les essentiels QC (Beurre, Poulet, Fromage, Œufs, Café, Fraises)
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {favoriteProducts.map((fav) => {
              const matches = matchesByFavId[fav.id] ?? [];
              const best = matches[0];
              const triggered =
                best &&
                best.price !== null &&
                fav.targetPrice !== null &&
                best.price <= fav.targetPrice;

              return (
                <div
                  key={fav.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    triggered
                      ? "border-[#114B3C] bg-[#F3FAF7]"
                      : "border-[#E5DFD3] bg-[#FAF8F4]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-base text-[#181C1A]">
                        {fav.label}
                      </span>
                      {fav.targetPrice !== null && (
                        <span className="rounded-full bg-white border border-[#E5DFD3] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#535C57]">
                          Cible ≤ {formatCAD(fav.targetPrice)}
                        </span>
                      )}
                      {triggered && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#D94E28] px-2.5 py-0.5 text-xs font-extrabold text-white">
                          <Flame className="h-3.5 w-3.5" />
                          Prix cible atteint !
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => onRemoveFavoriteProduct(fav.id)}
                      className="rounded-lg p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                      aria-label={`Supprimer le suivi ${fav.label}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {matches.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {matches.map((m) => (
                        <div
                          key={m.id}
                          onClick={() => onSelectItem(m)}
                          className="rounded-xl bg-white border border-[#E5DFD3] p-2.5 flex items-center justify-between gap-2.5 cursor-pointer hover:border-[#114B3C]"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-extrabold text-[#114B3C]">
                              {m.merchant}
                            </div>
                            <div className="text-xs font-semibold text-[#181C1A] truncate">
                              {m.name}
                            </div>
                            <div className="font-mono text-sm font-extrabold text-[#D94E28] mt-0.5">
                              {m.priceDisplay}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToList(m);
                            }}
                            className="rounded-lg bg-[#E6F2EE] p-2 text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer shrink-0"
                            title="Ajouter à ma liste"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#7F8782]">
                      Aucune promotion trouvée cette semaine pour « {fav.query} ».
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
