"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Cloud,
  Heart,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Scale,
  ShoppingBasket,
} from "lucide-react";
import { classifyAisle, formatCAD } from "@/lib/pricing";
import type {
  ComparableOffer,
  FlyerItem,
  FlyerSummary,
  GroceryAisle,
  ShoppingListItem,
  UserProfileState,
} from "@/lib/types";
import { CompareView } from "./CompareView";
import { FavoritesView } from "./FavoritesView";
import { FlyerGrid } from "./FlyerGrid";
import { FlyerViewer } from "./FlyerViewer";
import { PriceMatchSheet, type PriceMatchProofData } from "./PriceMatchSheet";
import { ProductModal } from "./ProductModal";
import { ShoppingListView } from "./ShoppingListView";
import { SyncModal } from "./SyncModal";
import { TopDealsStrip } from "./TopDealsStrip";

type NavTab = "circulaires" | "comparer" | "liste" | "favoris";

const STORAGE_KEY = "circulaireqc_profile_v1";

function createLocalSyncCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = (n: number) =>
    Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `QC-${part(4)}-${part(4)}`;
}

function defaultProfile(): UserProfileState {
  return {
    syncCode: createLocalSyncCode(),
    postalCode: "H2X1Y4",
    priceMatchStore: "Maxi",
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    updatedAt: new Date().toISOString(),
  };
}

export function AppShell() {
  const [profile, setProfile] = useState<UserProfileState>(defaultProfile);
  const [hydrated, setHydrated] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>("circulaires");
  const [showDesktopDrawer, setShowDesktopDrawer] = useState(true);

  const [flyers, setFlyers] = useState<FlyerSummary[]>([]);
  const [flyersLoading, setFlyersLoading] = useState(true);
  const [dbStats, setDbStats] = useState({
    totalSnapshots: 0,
    distinctMerchants: 0,
    distinctWeeks: 0,
    lastObservedAt: null as string | null,
  });

  const [selectedFlyer, setSelectedFlyer] = useState<FlyerSummary | null>(null);
  const [selectedItem, setSelectedItem] = useState<FlyerItem | null>(null);
  const [priceMatchProof, setPriceMatchProof] = useState<PriceMatchProofData | null>(null);
  const [compareQuery, setCompareQuery] = useState<string>("");
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  // Hydrate profile from localStorage or ?sync= QR link + pull latest cloud state
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      let initial = defaultProfile();
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<UserProfileState>;
          initial = {
            ...initial,
            ...parsed,
            favoriteMerchants: parsed.favoriteMerchants ?? [],
            favoriteProducts: parsed.favoriteProducts ?? [],
            shoppingList: parsed.shoppingList ?? [],
          };
        }
      } catch {
        // ignore corrupted storage
      }

      // Check if opened via QR code / phone sync URL: /?sync=QC-XXXX-XXXX
      const urlSyncCode =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("sync")?.trim().toUpperCase()
          : null;

      if (urlSyncCode) {
        try {
          const r = await fetch(`/api/profile?code=${encodeURIComponent(urlSyncCode)}`);
          if (r.ok) {
            const data = (await r.json()) as { exists?: boolean; profile?: UserProfileState };
            if (data?.exists && data.profile) {
              initial = data.profile;
              localStorage.setItem(STORAGE_KEY, JSON.stringify(data.profile));
              showToast(`Liste synchronisée (${urlSyncCode}) !`);
            }
          }
        } catch {
          // ignore offline
        }
        // Clean query param from URL bar
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("sync");
          window.history.replaceState({}, "", cleanUrl.toString());
        } catch {
          // ignore history errors
        }
      }

      if (cancelled) return;
      setProfile(initial);
      setHydrated(true);

      // Mobile in-store ergonomics: jump straight to shopping list on phone when items exist or synced via QR
      if (
        typeof window !== "undefined" &&
        window.innerWidth < 768 &&
        (initial.shoppingList.length > 0 || Boolean(urlSyncCode))
      ) {
        setActiveTab("liste");
      }

      // Background cloud refresh if profile exists on server
      if (initial.syncCode && !urlSyncCode) {
        try {
          const r = await fetch(`/api/profile?code=${encodeURIComponent(initial.syncCode)}`);
          if (!r.ok || cancelled) return;
          const data = (await r.json()) as { exists?: boolean; profile?: UserProfileState };
          if (data?.exists && data.profile && !cancelled) {
            if (Date.parse(data.profile.updatedAt) > Date.parse(initial.updatedAt)) {
              setProfile(data.profile);
              localStorage.setItem(STORAGE_KEY, JSON.stringify(data.profile));
            }
          }
        } catch {
          // ignore offline
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Persist locally & debounce cloud sync to SQLite whenever profile changes
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore storage quota errors
    }

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      }).catch(() => {});
    }, 600);

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [profile, hydrated]);

  // Fetch live flyers for current postal code
  const loadFlyers = useCallback(async (postalCode: string, refresh = false) => {
    setFlyersLoading(true);
    try {
      const res = await fetch(
        `/api/flyers?postalCode=${encodeURIComponent(postalCode)}${refresh ? "&refresh=1" : ""}`
      );
      const data = (await res.json()) as {
        flyers?: FlyerSummary[];
        dbStats?: typeof dbStats;
      };
      setFlyers(data.flyers ?? []);
      if (data.dbStats) setDbStats(data.dbStats);
    } catch {
      // keep existing flyers if offline
    } finally {
      setFlyersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    fetch(`/api/flyers?postalCode=${encodeURIComponent(profile.postalCode)}`)
      .then((res) => res.json())
      .then((data: { flyers?: FlyerSummary[]; dbStats?: typeof dbStats }) => {
        if (cancelled) return;
        setFlyers(data.flyers ?? []);
        if (data.dbStats) setDbStats(data.dbStats);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFlyersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, profile.postalCode]);

  const updateProfile = useCallback(
    (updater: (prev: UserProfileState) => UserProfileState) => {
      setProfile((prev) => ({
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      }));
    },
    []
  );

  // Shopping list helpers
  const listFlyerItemIds = useMemo(
    () =>
      new Set(
        profile.shoppingList
          .map((i) => i.flyerItemId)
          .filter((id): id is number => id !== null)
      ),
    [profile.shoppingList]
  );

  const isInList = useCallback(
    (flyerItemId: number) => listFlyerItemIds.has(flyerItemId),
    [listFlyerItemIds]
  );

  const handleAddToList = useCallback(
    (item: FlyerItem, options?: { isPriceMatch?: boolean }) => {
      updateProfile((prev) => {
        const existing = prev.shoppingList.find((i) => i.flyerItemId === item.id);
        if (existing) {
          return {
            ...prev,
            shoppingList: prev.shoppingList.map((i) =>
              i.id === existing.id
                ? {
                    ...i,
                    quantity: i.quantity + 1,
                    isPriceMatch: options?.isPriceMatch ?? i.isPriceMatch,
                  }
                : i
            ),
          };
        }
        const entry: ShoppingListItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: item.name,
          merchant: item.merchant,
          flyerId: item.flyerId,
          flyerItemId: item.id,
          price: item.price,
          originalPrice: item.originalPrice,
          unitBadge: item.unitInfo?.displayBadge ?? null,
          quantity: 1,
          aisle: item.aisle,
          checked: false,
          isPriceMatch: Boolean(options?.isPriceMatch),
          priceMatchTargetStore: options?.isPriceMatch ? prev.priceMatchStore : null,
          cutoutImageUrl: item.cutoutImageUrl,
          validFrom: item.validFrom,
          validTo: item.validTo,
          saleStory: item.saleStory,
          notes: null,
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          shoppingList: [entry, ...prev.shoppingList],
        };
      });
      showToast(
        options?.isPriceMatch
          ? `Ajouté en mode Imbattable (${item.merchant})`
          : `${item.name.slice(0, 32)} ajouté à ta liste`
      );
    },
    [updateProfile, showToast]
  );

  const handleAddComparableToList = useCallback(
    (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => {
      const asFlyerItem: FlyerItem = {
        id: offer.id,
        flyerId: offer.flyerId,
        merchant: offer.merchant,
        merchantLogo: offer.merchantLogo,
        name: offer.name,
        brand: null,
        description: null,
        saleStory: offer.saleStory,
        price: offer.price,
        originalPrice: offer.originalPrice,
        priceDisplay: offer.priceDisplay,
        prePriceText: null,
        postPriceText: null,
        cutoutImageUrl: offer.cutoutImageUrl,
        validFrom: offer.validFrom,
        validTo: offer.validTo,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        aisle: classifyAisle(offer.name, offer.saleStory),
        normalizedKey: offer.name.toLowerCase(),
        unitInfo: offer.unitInfo,
        discountPercent: null,
      };
      handleAddToList(asFlyerItem, options);
    },
    [handleAddToList]
  );

  const handleToggleFavoriteMerchant = useCallback(
    (flyer: FlyerSummary) => {
      updateProfile((prev) => {
        const exists = prev.favoriteMerchants.some((m) => m.merchantId === flyer.merchantId);
        return {
          ...prev,
          favoriteMerchants: exists
            ? prev.favoriteMerchants.filter((m) => m.merchantId !== flyer.merchantId)
            : [
                ...prev.favoriteMerchants,
                {
                  merchantId: flyer.merchantId,
                  merchantName: flyer.merchant,
                  merchantLogo: flyer.merchantLogo,
                },
              ],
        };
      });
    },
    [updateProfile]
  );

  const handleToggleWatchProduct = useCallback(
    (item: FlyerItem, targetPrice: number | null) => {
      const query = item.name.split(/\s+/).slice(0, 3).join(" ");
      updateProfile((prev) => ({
        ...prev,
        favoriteProducts: [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            query,
            label: item.name,
            targetPrice,
            preferredUnit: "item",
            createdAt: new Date().toISOString(),
          },
          ...prev.favoriteProducts.filter(
            (p) => p.label.toLowerCase() !== item.name.toLowerCase()
          ),
        ],
      }));
      showToast(
        targetPrice
          ? `Alerte créée : ${query} ≤ ${formatCAD(targetPrice)}`
          : `Produit ajouté aux favoris`
      );
    },
    [updateProfile, showToast]
  );

  const uncheckedCount = useMemo(
    () => profile.shoppingList.filter((i) => !i.checked).length,
    [profile.shoppingList]
  );

  const listTotal = useMemo(
    () => profile.shoppingList.reduce((acc, i) => acc + (i.price ?? 0) * i.quantity, 0),
    [profile.shoppingList]
  );

  const showSidePanel =
    showDesktopDrawer && activeTab !== "liste" && activeTab !== "favoris";

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-6">
      {/* Desktop & Mobile Top Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5DFD3] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-5 h-15 flex items-center justify-between gap-3">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setSelectedFlyer(null);
              setActiveTab("circulaires");
            }}
            className="flex items-center gap-2.5 cursor-pointer shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="CirculaireQC"
              className="h-9 w-9 rounded-xl shadow-xs border border-[#114B3C]/15"
            />
            <div className="text-left">
              <div className="font-extrabold text-base tracking-tight text-[#114B3C] leading-none">
                Circulaire<span className="text-[#D94E28]">QC</span>
              </div>
              <div className="text-[10px] font-medium text-[#7F8782] hidden sm:block mt-0.5">
                Circulaires & Aubaines du Québec
              </div>
            </div>
          </button>

          {/* Desktop Primary Nav Tabs */}
          <nav className="hidden md:flex items-center gap-1 rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
            {(
              [
                { id: "circulaires", label: "Circulaires", icon: BookOpen },
                { id: "comparer", label: "Comparer", icon: Scale },
                { id: "liste", label: "Liste & Imbattable", icon: ShoppingBasket },
                { id: "favoris", label: "Favoris & Alertes", icon: Heart },
              ] as Array<{ id: NavTab; label: string; icon: typeof BookOpen }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (tab.id !== "circulaires") setSelectedFlyer(null);
                    setActiveTab(tab.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-[#114B3C] text-white shadow-xs"
                      : "text-[#535C57] hover:text-[#181C1A] hover:bg-white/70"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.id === "liste" && uncheckedCount > 0 && (
                    <span
                      className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                        active ? "bg-[#D94E28] text-white" : "bg-[#114B3C] text-white"
                      }`}
                    >
                      {uncheckedCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Postal Code + Sync + Desktop List Panel Toggle */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSyncModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 sm:px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] transition cursor-pointer"
              title="Code postal, synchro téléphone et historique SQLite"
            >
              <MapPin className="h-3.5 w-3.5 text-[#114B3C]" />
              <span className="font-mono">{profile.postalCode}</span>
              <span className="hidden sm:inline text-[#CFC6B5]">|</span>
              <Cloud className="h-3.5 w-3.5 text-[#114B3C] hidden sm:block" />
              <span className="hidden lg:inline text-[#535C57] font-semibold">Synchro</span>
            </button>

            {activeTab !== "liste" && activeTab !== "favoris" && (
              <button
                onClick={() => setShowDesktopDrawer((v) => !v)}
                className="hidden xl:inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                title="Afficher/masquer le panneau Ma Liste"
              >
                {showDesktopDrawer ? (
                  <PanelRightClose className="h-4 w-4" />
                ) : (
                  <PanelRightOpen className="h-4 w-4" />
                )}
                <span>
                  Liste ({uncheckedCount})
                  {listTotal > 0 ? ` · ${formatCAD(listTotal)}` : ""}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content + Desktop Persistent Shopping List Sidebar */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 sm:px-5 pt-4 sm:pt-5">
        <div className="flex items-start gap-5">
          <div className="flex-1 min-w-0">
            {activeTab === "circulaires" &&
              (selectedFlyer ? (
                <FlyerViewer
                  key={selectedFlyer.id}
                  flyer={selectedFlyer}
                  postalCode={profile.postalCode}
                  isFavoriteMerchant={profile.favoriteMerchants.some(
                    (m) => m.merchantId === selectedFlyer.merchantId
                  )}
                  isInList={isInList}
                  onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                  onClose={() => setSelectedFlyer(null)}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onAddToList={(it) => handleAddToList(it)}
                />
              ) : (
                <div className="space-y-5">
                  <FlyerGrid
                    flyers={flyers}
                    loading={flyersLoading}
                    postalCode={profile.postalCode}
                    favoriteMerchants={profile.favoriteMerchants}
                    onOpenFlyer={(f) => setSelectedFlyer(f)}
                    onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                    onRefresh={() => loadFlyers(profile.postalCode, true)}
                    onQuickSearch={(q) => {
                      setCompareQuery(q);
                      setActiveTab("comparer");
                    }}
                  />
                  <TopDealsStrip
                    postalCode={profile.postalCode}
                    isInList={isInList}
                    onSelectItem={(it) => setSelectedItem(it)}
                    onAddToList={(it) => handleAddToList(it)}
                    onStatsUpdated={setDbStats}
                  />
                </div>
              ))}

            {activeTab === "comparer" && (
              <CompareView
                key={compareQuery || "default"}
                postalCode={profile.postalCode}
                initialQuery={compareQuery}
                priceMatchStore={profile.priceMatchStore}
                isInList={isInList}
                onSelectItem={(it) => setSelectedItem(it)}
                onAddToList={handleAddToList}
              />
            )}

            {activeTab === "liste" && (
              <div className="max-w-3xl mx-auto">
                <ShoppingListView
                  items={profile.shoppingList}
                  priceMatchStore={profile.priceMatchStore}
                  onToggleChecked={(id) =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: prev.shoppingList.map((i) =>
                        i.id === id ? { ...i, checked: !i.checked } : i
                      ),
                    }))
                  }
                  onChangeQty={(id, delta) =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: prev.shoppingList
                        .map((i) =>
                          i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i
                        )
                        .filter((i) => i.quantity > 0),
                    }))
                  }
                  onTogglePriceMatch={(id) =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: prev.shoppingList.map((i) =>
                        i.id === id
                          ? {
                              ...i,
                              isPriceMatch: !i.isPriceMatch,
                              priceMatchTargetStore: !i.isPriceMatch ? prev.priceMatchStore : null,
                            }
                          : i
                      ),
                    }))
                  }
                  onRemoveItem={(id) =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: prev.shoppingList.filter((i) => i.id !== id),
                    }))
                  }
                  onClearChecked={() =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: prev.shoppingList.filter((i) => !i.checked),
                    }))
                  }
                  onAddManualItem={(name: string, aisle: GroceryAisle) =>
                    updateProfile((prev) => ({
                      ...prev,
                      shoppingList: [
                        {
                          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          name,
                          merchant: "Ajout manuel",
                          flyerId: null,
                          flyerItemId: null,
                          price: null,
                          originalPrice: null,
                          unitBadge: null,
                          quantity: 1,
                          aisle,
                          checked: false,
                          isPriceMatch: false,
                          priceMatchTargetStore: null,
                          cutoutImageUrl: null,
                          validFrom: null,
                          validTo: null,
                          saleStory: null,
                          notes: null,
                          createdAt: new Date().toISOString(),
                        },
                        ...prev.shoppingList,
                      ],
                    }))
                  }
                  onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
                />
              </div>
            )}

            {activeTab === "favoris" && (
              <FavoritesView
                postalCode={profile.postalCode}
                flyers={flyers}
                favoriteMerchants={profile.favoriteMerchants}
                favoriteProducts={profile.favoriteProducts}
                onOpenFlyer={(f) => {
                  setSelectedFlyer(f);
                  setActiveTab("circulaires");
                }}
                onRemoveFavoriteMerchant={(merchantId) =>
                  updateProfile((prev) => ({
                    ...prev,
                    favoriteMerchants: prev.favoriteMerchants.filter(
                      (m) => m.merchantId !== merchantId
                    ),
                  }))
                }
                onAddFavoriteProduct={(query, targetPrice) =>
                  updateProfile((prev) => ({
                    ...prev,
                    favoriteProducts: [
                      {
                        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        query,
                        label: query,
                        targetPrice,
                        preferredUnit: "item",
                        createdAt: new Date().toISOString(),
                      },
                      ...prev.favoriteProducts,
                    ],
                  }))
                }
                onRemoveFavoriteProduct={(id) =>
                  updateProfile((prev) => ({
                    ...prev,
                    favoriteProducts: prev.favoriteProducts.filter((p) => p.id !== id),
                  }))
                }
                onAddStarterStores={() => {
                  const targets = ["maxi", "super c", "iga", "metro", "provigo", "walmart"];
                  const seen = new Set<number>();
                  const found = flyers
                    .filter((f) => {
                      const low = f.merchant.toLowerCase();
                      if (!targets.some((t) => low.includes(t))) return false;
                      if (seen.has(f.merchantId)) return false;
                      seen.add(f.merchantId);
                      return true;
                    })
                    .map((f) => ({
                      merchantId: f.merchantId,
                      merchantName: f.merchant,
                      merchantLogo: f.merchantLogo,
                    }));
                  if (found.length) {
                    updateProfile((prev) => ({
                      ...prev,
                      favoriteMerchants: found,
                    }));
                    showToast(`${found.length} grandes bannières QC épinglées !`);
                  }
                }}
                onAddStarterProducts={() => {
                  const starters: Array<{ query: string; label: string; target: number }> = [
                    { query: "beurre", label: "Beurre 454 g", target: 4.99 },
                    { query: "poitrine de poulet", label: "Poitrine de poulet", target: 4.99 },
                    { query: "fromage cheddar", label: "Fromage cheddar", target: 4.99 },
                    { query: "oeufs", label: "Œufs (12 un.)", target: 3.49 },
                    { query: "cafe", label: "Café moulu / grains", target: 11.99 },
                    { query: "fraises", label: "Fraises fraîches", target: 2.99 },
                  ];
                  const now = new Date().toISOString();
                  updateProfile((prev) => ({
                    ...prev,
                    favoriteProducts: starters.map((s, idx) => ({
                      id: `starter-${Date.now()}-${idx}`,
                      query: s.query,
                      label: s.label,
                      targetPrice: s.target,
                      preferredUnit: "item",
                      createdAt: now,
                    })),
                  }));
                  showToast("6 essentiels QC ajoutés aux alertes !");
                }}
                onSelectItem={(it) => setSelectedItem(it)}
                onAddToList={(it) => handleAddToList(it)}
              />
            )}
          </div>

          {/* Desktop Persistent Live Shopping List Sidebar */}
          {showSidePanel && (
            <aside className="hidden xl:block w-[340px] shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-0.5">
              <ShoppingListView
                compact
                items={profile.shoppingList}
                priceMatchStore={profile.priceMatchStore}
                onToggleChecked={(id) =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: prev.shoppingList.map((i) =>
                      i.id === id ? { ...i, checked: !i.checked } : i
                    ),
                  }))
                }
                onChangeQty={(id, delta) =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: prev.shoppingList
                      .map((i) =>
                        i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i
                      )
                      .filter((i) => i.quantity > 0),
                  }))
                }
                onTogglePriceMatch={(id) =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: prev.shoppingList.map((i) =>
                      i.id === id
                        ? {
                            ...i,
                            isPriceMatch: !i.isPriceMatch,
                            priceMatchTargetStore: !i.isPriceMatch ? prev.priceMatchStore : null,
                          }
                        : i
                    ),
                  }))
                }
                onRemoveItem={(id) =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: prev.shoppingList.filter((i) => i.id !== id),
                  }))
                }
                onClearChecked={() =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: prev.shoppingList.filter((i) => !i.checked),
                  }))
                }
                onAddManualItem={(name: string, aisle: GroceryAisle) =>
                  updateProfile((prev) => ({
                    ...prev,
                    shoppingList: [
                      {
                        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        name,
                        merchant: "Ajout manuel",
                        flyerId: null,
                        flyerItemId: null,
                        price: null,
                        originalPrice: null,
                        unitBadge: null,
                        quantity: 1,
                        aisle,
                        checked: false,
                        isPriceMatch: false,
                        priceMatchTargetStore: null,
                        cutoutImageUrl: null,
                        validFrom: null,
                        validTo: null,
                        saleStory: null,
                        notes: null,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev.shoppingList,
                    ],
                  }))
                }
                onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
              />
            </aside>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar (In-store ergonomics: "En magasin" prioritized!) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E5DFD3] bg-white/95 backdrop-blur-sm pb-safe">
        <div className="grid grid-cols-4 px-1 pt-1.5">
          {(
            [
              { id: "liste", label: "En magasin", icon: ShoppingBasket },
              { id: "circulaires", label: "Circulaires", icon: BookOpen },
              { id: "comparer", label: "Comparer", icon: Scale },
              { id: "favoris", label: "Favoris", icon: Heart },
            ] as Array<{ id: NavTab; label: string; icon: typeof BookOpen }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.id !== "circulaires") setSelectedFlyer(null);
                  setActiveTab(tab.id);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  active ? "text-[#114B3C]" : "text-[#7F8782]"
                }`}
              >
                <div className="relative">
                  <Icon className={`h-5 w-5 ${active ? "stroke-[2.5]" : ""}`} />
                  {tab.id === "liste" && uncheckedCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D94E28] px-1 font-mono text-[10px] font-extrabold text-white">
                      {uncheckedCount}
                    </span>
                  )}
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Product Analytics Modal */}
      <ProductModal
        key={selectedItem?.id ?? "none"}
        item={selectedItem}
        postalCode={profile.postalCode}
        priceMatchStore={profile.priceMatchStore}
        isInList={isInList}
        isWatched={(name) =>
          profile.favoriteProducts.some((p) => p.label.toLowerCase() === name.toLowerCase())
        }
        onClose={() => setSelectedItem(null)}
        onAddToList={handleAddToList}
        onAddComparableToList={handleAddComparableToList}
        onToggleWatch={handleToggleWatchProduct}
        onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
      />

      {/* Fullscreen Cashier Proof (Imbattable) */}
      <PriceMatchSheet
        proof={priceMatchProof}
        targetStore={profile.priceMatchStore}
        onClose={() => setPriceMatchProof(null)}
      />

      {/* Sync & Settings Modal */}
      <SyncModal
        open={syncModalOpen}
        syncCode={profile.syncCode}
        postalCode={profile.postalCode}
        priceMatchStore={profile.priceMatchStore}
        dbStats={dbStats}
        onClose={() => setSyncModalOpen(false)}
        onChangePostalCode={(code) => {
          const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(clean)) {
            updateProfile((prev) => ({ ...prev, postalCode: clean }));
            setSelectedFlyer(null);
            showToast(`Code postal mis à jour : ${clean}`);
          } else {
            showToast("Format invalide (exemple : H2X1Y4)");
          }
        }}
        onChangePriceMatchStore={(store) => {
          updateProfile((prev) => ({ ...prev, priceMatchStore: store }));
          showToast(`Magasin Imbattable : ${store}`);
        }}
        onLinkSyncCode={async (code) => {
          try {
            const res = await fetch(`/api/profile?code=${encodeURIComponent(code)}`);
            if (!res.ok) {
              return { ok: false, message: "Code introuvable sur le serveur." };
            }
            const data = (await res.json()) as { exists: boolean; profile?: UserProfileState };
            if (data.exists && data.profile) {
              setProfile(data.profile);
              localStorage.setItem(STORAGE_KEY, JSON.stringify(data.profile));
              return {
                ok: true,
                message: `Synchronisé ! ${data.profile.shoppingList.length} articles chargés.`,
              };
            }
            return { ok: false, message: "Profil introuvable." };
          } catch {
            return { ok: false, message: "Erreur de connexion au serveur." };
          }
        }}
        onRunBatchSync={async () => {
          try {
            const res = await fetch("/api/sync-flyers", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ postalCode: profile.postalCode, limit: 10 }),
            });
            const data = (await res.json()) as {
              ok?: boolean;
              flyersSynced?: number;
              itemsRecorded?: number;
              dbStats?: typeof dbStats;
            };
            if (data.dbStats) setDbStats(data.dbStats);
            return {
              ok: Boolean(data.ok),
              message: `${data.flyersSynced ?? 0} circulaires scannés (${
                data.itemsRecorded ?? 0
              } nouveaux relevés enregistrés).`,
            };
          } catch {
            return { ok: false, message: "Erreur lors de la collecte des circulaires." };
          }
        }}
      />

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#181C1A] px-4 py-2 text-xs font-bold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
