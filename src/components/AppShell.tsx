"use client";

import dynamic from "next/dynamic";
import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Cloud,
  CreditCard,
  Flame,
  MapPin,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  PiggyBank,
  Scale,
  ScanBarcode,
  Settings,
  ShoppingBasket,
  Sparkles,
  Star,
  X,
  Minimize2,
  LifeBuoy,
} from "lucide-react";
import {
  VitrineDock,
  VitrineSideNav,
  type VitrineNavProps,
} from "./vitrine/VitrineNav";
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  applyAppearanceToDocument,
  getContainerMaxWidthClass,
  migrateAppearance,
  normalizeAppearance,
  type UserAppearanceSettings,
} from "@/lib/appearance";
import {
  getClientCache,
  getStaleClientCache,
  hydrateClientCacheWithin,
  setClientCache,
} from "@/lib/client-cache";
import {
  DEFAULT_FLYER_DEVICE_NAV_PREFS,
  loadDeviceFlyerNavPrefs,
  saveDeviceFlyerNavPrefs,
  type FlyerDeviceNavPrefs,
} from "@/lib/flyer-gestures";
import { removeWithUndo, restoreRemoved } from "@/lib/undo-remove";
import { applyListReset, countAffected, resetToastMessage, restoreListItems, type ListResetMode } from "@/lib/list-reset";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import { describePriceCondition } from "@/lib/offer-pricing";
import { classifyAisle, formatCAD, formatUnitBadge } from "@/lib/pricing";
import { afterTrip, MANUAL_MERCHANT, tripBudgetEntry } from "@/lib/list-trip";
import { calmText, displayProductName } from "@/lib/vitrine-format";
import {
  analyzeProductAnatomy,
  cleanProductTitle,
  suggestFavoriteCategory,
} from "@/lib/product-anatomy";
import { familySyncIntervalMs, mergeHydratedProfiles } from "@/lib/profile-sync";
import { isLayerNavigation } from "@/lib/back-layers";
import { generateSecureSyncCode, isMaskedAiApiKey, preserveLocalAiKey } from "@/lib/ai-key";
import { computeListMetrics, listCounterTitle } from "@/lib/shopping-helpers";
import type {
  AiAccessConfig,
  ComparableOffer,
  CustomStoreFilter,
  FavoriteMerchant,
  FavoriteProduct,
  FlyerDetailResponse,
  FlyerItem,
  FlyerSummary,
  GroceryAisle,
  LoyaltyProgram,
  StapleItem,
  LoyaltyWalletCard,
  ShoppingListCollection,
  ShoppingListItem,
  UserProfileState,
  WeightDisplayUnit,
} from "@/lib/types";
import {
  buildNavUrlSearch,
  parseNavUrlParams,
  type NavTab,
  headerListButtonAction,
  tabHasListDrawer,
} from "@/lib/url-nav";
import { ErrorBoundary } from "./ErrorBoundary";
import { prefetchPromos, shouldPrefetchPromos } from "@/lib/promos-prefetch";
import type { DestinationId } from "@/lib/site-search";
import { dedupeFavoriteMerchants, describeFlyerRefresh } from "@/lib/dedupe";
import { findFavoriteProduct, isPriceMatchEligible, isUnpricedItem } from "@/lib/item-actions";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { resolveOfferTiming } from "@/lib/offer-timing";
import type { FavoritesViewProps } from "./FavoritesView";
import { VitrineDeals } from "./vitrine/VitrineDeals";
import { VitrineHome } from "./vitrine/VitrineHome";
import type { FlyerFocusRequest } from "./FlyerViewer";
import {
  describeFlyerForReturn,
  describeTabForReturn,
  isNavigableOffer,
  type NavReturnPoint,
  type OfferPeek,
  type QuickLookSnapshot,
} from "@/lib/offer-navigation";
import { PriceMatchSheet, type PriceMatchProofData } from "./PriceMatchSheet";
import type { UnpricedScannedProductInput } from "./scanner/useBarcodeScanner";
import type { PromosAspectTab } from "./promos/usePromosModel";
import { RecordsStrip } from "./RecordsStrip";
import type { SettingsSectionId } from "./SettingsModal";
import type { ItemCouponPatch } from "./ShoppingListView";
import { TopDealsStrip } from "./TopDealsStrip";

const STORAGE_KEY = "circulaireqc_profile_v1";

function createLocalSyncCode(): string {
  return generateSecureSyncCode();
}

function createDefaultList(initialItems: ShoppingListItem[] = []): ShoppingListCollection {
  return {
    id: "list-main",
    name: "Ma liste principale",
    color: "#114B3C",
    hidden: false,
    items: initialItems,
    createdAt: new Date().toISOString(),
  };
}

function defaultProfile(): UserProfileState {
  const mainList = createDefaultList();
  return {
    syncCode: createLocalSyncCode(),
    postalCode: "H2X1Y4",
    priceMatchStore: "Maxi",
    // V3.6 (QA 10) : aucune carte cochée par défaut — le « net après points » ne compte que les
    // cartes que l'utilisateur dit posséder.
    loyaltyCards: [],
    loyaltyWallet: [],
    customAisleOrder: undefined,
    aisleOrderByStore: {},
    halalPreference: false,
    weeklyBudgetTarget: 150,
    familySyncEnabled: true,
    analyticsViewStyle: "courbe",
    appearance: { ...DEFAULT_APPEARANCE },
    customStoreFilters: [],
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    shoppingLists: [mainList],
    activeListId: mainList.id,
    staples: [],
    budgetHistory: [],
    updatedAt: new Date().toISOString(),
  };
}

/** Empreinte du contenu synchronisé (hors horodatages) — V3.5 (P1-17). */
function profileContentFingerprint(p: Partial<UserProfileState>): string {
  return JSON.stringify([
    p.shoppingLists ?? p.shoppingList ?? [],
    p.favoriteMerchants ?? [],
    p.favoriteProducts ?? [],
    p.staples ?? [],
    p.budgetHistory ?? [],
    p.customStoreFilters ?? [],
    p.loyaltyWallet ?? [],
    p.postalCode ?? "",
    p.priceMatchStore ?? "",
    p.appearance?.weightUnit ?? "100g",
    p.appearance?.designStyle ?? DEFAULT_APPEARANCE.designStyle,
  ]);
}

function mergeProfileDefaults(raw: Partial<UserProfileState>): UserProfileState {
  const base = defaultProfile();
  const legacyItems = raw.shoppingList ?? [];
  let lists: ShoppingListCollection[] =
    raw.shoppingLists && raw.shoppingLists.length > 0
      ? raw.shoppingLists
      : [createDefaultList(legacyItems)];

  // Ensure at least one visible list exists
  if (lists.every((l) => l.hidden)) {
    lists = lists.map((l, i) => (i === 0 ? { ...l, hidden: false } : l));
  }

  const requestedActive = raw.activeListId;
  const active =
    lists.find((l) => l.id === requestedActive && !l.hidden) ??
    lists.find((l) => !l.hidden) ??
    lists[0];

  return {
    ...base,
    ...raw,
    loyaltyCards: raw.loyaltyCards ?? base.loyaltyCards,
    loyaltyWallet: raw.loyaltyWallet ?? [],
    customAisleOrder: raw.customAisleOrder,
    aisleOrderByStore: raw.aisleOrderByStore ?? {},
    halalPreference: Boolean(raw.halalPreference),
    weeklyBudgetTarget: Number(raw.weeklyBudgetTarget ?? base.weeklyBudgetTarget),
    familySyncEnabled: raw.familySyncEnabled ?? true,
    analyticsViewStyle: raw.analyticsViewStyle ?? "courbe",
    appearance: migrateAppearance(raw.appearance),
    aiAccess: raw.aiAccess,
    customStoreFilters: raw.customStoreFilters ?? [],
    // V3.5 (P1-7) : 1 seule entrée par bannière canonique (fini le double Costco)
    favoriteMerchants: dedupeFavoriteMerchants(raw.favoriteMerchants ?? []),
    favoriteProducts: raw.favoriteProducts ?? [],
    shoppingLists: lists,
    activeListId: active.id,
    shoppingList: active.items,
    staples: raw.staples ?? [],
    budgetHistory: raw.budgetHistory ?? [],
  };
}

/**
 * Audit déc. 2026 (PERF-7) : les grosses fenêtres (scanneur, réglages, fiche produit, portefeuille)
 * et le lecteur de circulaire sont chargés à part, seulement quand on en a besoin : la première page
 * télécharge et analyse beaucoup moins de code. Ils sont préchargés pendant un temps mort après
 * l'ouverture, pour que la première ouverture reste instantanée.
 */
const loadBarcodeScanner = () => import("./BarcodeScannerModal").then((m) => m.BarcodeScannerModal);
const loadSettingsModal = () => import("./SettingsModal").then((m) => m.SettingsModal);
const loadVitrineScanner = () => import("./vitrine/VitrineScanner").then((m) => m.VitrineScanner);
const loadVitrineSettings = () => import("./vitrine/VitrineSettings").then((m) => m.VitrineSettings);
const loadProductModal = () => import("./ProductModal").then((m) => m.ProductModal);
// Aperçu d'offre : chargé à la première offre ouverte (et d'avance, comme la fiche), selon le style.
const loadOfferQuickLook = () => import("./OfferQuickLook").then((m) => m.OfferQuickLook);
const loadVitrineQuickLook = () => import("./vitrine/VitrineQuickLook").then((m) => m.VitrineQuickLook);
const loadVitrineProduct = () => import("./vitrine/VitrineProduct").then((m) => m.VitrineProduct);
const loadLoyaltyWallet = () => import("./LoyaltyWalletModal").then((m) => m.LoyaltyWalletModal);
const loadVitrineWallet = () => import("./vitrine/VitrineWallet").then((m) => m.VitrineWallet);
const loadFlyerViewer = () => import("./FlyerViewer").then((m) => m.FlyerViewer);
const loadVitrineReader = () => import("./vitrine/VitrineReader").then((m) => m.VitrineReader);
const loadSplitFlyerView = () => import("./SplitFlyerView").then((m) => m.SplitFlyerView);
const loadVitrineSplit = () => import("./vitrine/VitrineSplit").then((m) => m.VitrineSplit);
const loadHelpModal = () => import("./HelpModal").then((m) => m.HelpModal);
const loadVitrineHelp = () => import("./vitrine/VitrineHelp").then((m) => m.VitrineHelp);
// Accueil et Aubaines des trois autres styles : téléchargés seulement par ceux qui les ont choisis.
const loadFlyerGrid = () => import("./FlyerGrid").then((m) => m.FlyerGrid);
const loadPromosView = () => import("./PromosView").then((m) => m.PromosView);
// Comparer : seulement la vue du style choisi, préparée d'avance pendant un temps mort.
const loadCompareView = () => import("./CompareView").then((m) => m.CompareView);
const loadVitrineCompare = () => import("./vitrine/VitrineCompare").then((m) => m.VitrineCompare);
const loadPlannerView = () => import("./PlannerView").then((m) => m.PlannerView);
const loadVitrinePlanner = () => import("./vitrine/VitrinePlanner").then((m) => m.VitrinePlanner);
const loadVitrineList = () => import("./vitrine/VitrineList").then((m) => m.VitrineList);
const loadVitrineListPanel = () => import("./vitrine/VitrineListPanel").then((m) => m.VitrineListPanel);
const loadVitrineProof = () => import("./vitrine/VitrineProof").then((m) => m.VitrineProof);
const loadShoppingListView = () => import("./ShoppingListView").then((m) => m.ShoppingListView);
const loadBudgetView = () => import("./BudgetView").then((m) => m.BudgetView);
const loadVitrineBudget = () => import("./vitrine/VitrineBudget").then((m) => m.VitrineBudget);
const loadFavoritesView = () => import("./FavoritesView").then((m) => m.FavoritesView);
const loadVitrineFavorites = () => import("./vitrine/VitrineFavorites").then((m) => m.VitrineFavorites);
const loadVitrineSearch = () => import("./vitrine/VitrineSearch").then((m) => m.VitrineSearch);
/** Article écrit à la main : un rappel sans prix ni circulaire. */
function buildManualEntry(name: string, aisle: GroceryAisle): ShoppingListItem {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    merchant: MANUAL_MERCHANT,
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
  };
}
const BarcodeScannerModal = dynamic(loadBarcodeScanner, { ssr: false });
const SettingsModal = dynamic(loadSettingsModal, { ssr: false, loading: () => <SettingsLoading /> });
const VitrineScanner = dynamic(loadVitrineScanner, { ssr: false, loading: () => <VitrineLayerLoading /> });
const VitrineSettings = dynamic(loadVitrineSettings, { ssr: false, loading: () => <VitrineLayerLoading /> });
const ProductModal = dynamic(loadProductModal, { ssr: false });
const OfferQuickLook = dynamic(loadOfferQuickLook, { ssr: false });
const VitrineQuickLook = dynamic(loadVitrineQuickLook, { ssr: false });
const VitrineProduct = dynamic(loadVitrineProduct, { ssr: false });
const LoyaltyWalletModal = dynamic(loadLoyaltyWallet, { ssr: false });
const VitrineWallet = dynamic(loadVitrineWallet, { ssr: false });
const FlyerViewer = dynamic(loadFlyerViewer, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineReader = dynamic(loadVitrineReader, { ssr: false, loading: () => <LazyViewLoading /> });
const SplitFlyerView = dynamic(loadSplitFlyerView, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineSplit = dynamic(loadVitrineSplit, { ssr: false, loading: () => <LazyViewLoading /> });
const HelpModal = dynamic(loadHelpModal, { ssr: false });
const VitrineHelp = dynamic(loadVitrineHelp, { ssr: false, loading: () => <VitrineLayerLoading /> });
const FlyerGrid = dynamic(loadFlyerGrid, { ssr: false, loading: () => <LazyViewLoading /> });
const PromosView = dynamic(loadPromosView, { ssr: false, loading: () => <LazyViewLoading /> });
const CompareView = dynamic(loadCompareView, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineCompare = dynamic(loadVitrineCompare, { ssr: false, loading: () => <LazyViewLoading /> });
const PlannerView = dynamic(loadPlannerView, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrinePlanner = dynamic(loadVitrinePlanner, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineSearch = dynamic(loadVitrineSearch, { ssr: false, loading: () => <LazyViewLoading /> });
const ShoppingListView = dynamic(loadShoppingListView, { ssr: false, loading: () => <LazyViewLoading /> });
const BudgetView = dynamic(loadBudgetView, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineBudget = dynamic(loadVitrineBudget, { ssr: false, loading: () => <LazyViewLoading /> });
const FavoritesView = dynamic(loadFavoritesView, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineFavorites = dynamic(loadVitrineFavorites, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineList = dynamic(loadVitrineList, { ssr: false, loading: () => <LazyViewLoading /> });
const VitrineListPanel = dynamic(loadVitrineListPanel, { ssr: false });
const VitrineProof = dynamic(loadVitrineProof, { ssr: false });
/** La fiche et l'aperçu du style choisi : ceux de l'autre ne sont jamais téléchargés d'avance. */
const isVitrinePage = () => document.documentElement.dataset.design === "vitrine";
const loadCurrentProductSheet = (): Promise<unknown> => (isVitrinePage() ? loadVitrineProduct() : loadProductModal());
const loadCurrentQuickLook = (): Promise<unknown> => (isVitrinePage() ? loadVitrineQuickLook() : loadOfferQuickLook());
const loadCurrentReader = (): Promise<unknown> => (isVitrinePage() ? loadVitrineReader() : loadFlyerViewer());
const loadCurrentSplit = (): Promise<unknown> => (isVitrinePage() ? loadVitrineSplit() : loadSplitFlyerView());
const loadCurrentCompare = (): Promise<unknown> => (isVitrinePage() ? loadVitrineCompare() : loadCompareView());
const loadCurrentPlanner = (): Promise<unknown> => (isVitrinePage() ? loadVitrinePlanner() : loadPlannerView());
/** Recherche n'existe que dans Vitrine : les autres styles cherchent dans Comparer. */
const loadCurrentSearch = (): Promise<unknown> => (isVitrinePage() ? loadVitrineSearch() : Promise.resolve());
/** Ma liste et la preuve Imbattable passent en premier : elles servent en magasin, parfois sans réseau. */
const loadCurrentList = (): Promise<unknown> => (isVitrinePage() ? loadVitrineList() : loadShoppingListView());
const loadCurrentProof = (): Promise<unknown> => (isVitrinePage() ? loadVitrineProof() : Promise.resolve());
const loadCurrentFavorites = (): Promise<unknown> => (isVitrinePage() ? loadVitrineFavorites() : loadFavoritesView());
const loadCurrentBudget = (): Promise<unknown> => (isVitrinePage() ? loadVitrineBudget() : loadBudgetView());
const loadCurrentWallet = (): Promise<unknown> => (isVitrinePage() ? loadVitrineWallet() : loadLoyaltyWallet());
const loadCurrentSettings = (): Promise<unknown> => (isVitrinePage() ? loadVitrineSettings() : loadSettingsModal());
const LAZY_PRELOADS: Array<() => Promise<unknown>> = [
  loadCurrentReader,
  loadCurrentList,
  loadCurrentProof,
  loadCurrentSearch,
  loadCurrentCompare,
  loadCurrentProductSheet,
  loadCurrentQuickLook,
  loadCurrentFavorites,
  loadCurrentPlanner,
  loadCurrentBudget,
  loadCurrentSettings,
  loadCurrentSplit,
  loadCurrentWallet,
  () => (isVitrinePage() ? loadVitrineScanner() : loadBarcodeScanner()),
];

// Audit 11 déc. 2026 (C4) : Réglages répond tout de suite (préchargé au survol/toucher, sinon un
// petit message s'affiche pendant le chargement au lieu d'un écran qui ne bouge pas).
let settingsPreload: Promise<unknown> | null = null;
function preloadSettingsModal() {
  if (!settingsPreload) settingsPreload = loadCurrentSettings().catch(() => (settingsPreload = null));
}
const settingsPreloadProps = {
  onPointerEnter: preloadSettingsModal,
  onPointerDown: preloadSettingsModal,
  onFocus: preloadSettingsModal,
};
const preloadSearch = () => void loadVitrineSearch().catch(() => undefined);
const searchPreloadProps = { onPointerEnter: preloadSearch, onPointerDown: preloadSearch, onFocus: preloadSearch };

function SettingsLoading() {
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/30 p-4">
      <div role="status" className="rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#114B3C] shadow-lg">
        Ouverture des réglages…
      </div>
    </div>
  );
}

/** Page vide de la bonne couleur pendant le téléchargement : la vraie prend sa place sans clignoter. */
function VitrineLayerLoading() {
  return (
    <div className="vt-layer" role="status">
      <span className="sr-only">Ouverture…</span>
    </div>
  );
}

function LazyViewLoading() {
  return (
    <div role="status" className="flex min-h-[40vh] items-center justify-center text-sm font-bold text-[#535C57]">
      Ouverture…
    </div>
  );
}

/** Vrai dès que `flag` a été vrai une fois : la fenêtre reste montée ensuite (même comportement qu'avant). */
function useLatched(flag: boolean): boolean {
  const [latched, setLatched] = useState(flag);
  if (flag && !latched) setLatched(true);
  return latched || flag;
}

export function AppShell() {
  const [profile, setProfile] = useState<UserProfileState>(defaultProfile);
  const [hydrated, setHydrated] = useState(false);

  const appearance = useMemo<UserAppearanceSettings>(
    () => normalizeAppearance(profile.appearance),
    [profile.appearance]
  );

  const [chosenTab, setActiveTab] = useState<NavTab>("circulaires");
  // La page Recherche appartient à Vitrine ; dans les autres styles, on cherche dans Comparer.
  const activeTab: NavTab = chosenTab === "recherche" && appearance.designStyle !== "vitrine" ? "comparer" : chosenTab;
  // Audit déc. 2026 (PERF-1) : un onglet déjà ouvert reste en mémoire (caché par <Activity>) :
  // filtres, tri, recherche et résultats sont intacts au retour, sans squelette.
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<NavTab>>(() => new Set<NavTab>(["circulaires"]));
  if (!visitedTabs.has(activeTab)) setVisitedTabs(new Set([...visitedTabs, activeTab]));
  // Défilement gardé par onglet (1re visite : en haut).
  const tabScrollRef = useRef<Partial<Record<NavTab, number>>>({});
  const scrollTabRef = useRef<NavTab>("circulaires");
  useEffect(() => {
    const onScroll = () => {
      tabScrollRef.current[scrollTabRef.current] = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    if (scrollTabRef.current === activeTab) return;
    scrollTabRef.current = activeTab;
    window.scrollTo(0, tabScrollRef.current[activeTab] ?? 0);
  }, [activeTab]);
  const [showDesktopDrawer, setShowDesktopDrawer] = useState(true);
  /** Vitrine : chaque appui sur « Recherche » remet le curseur dans la case. */
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [promosInitialAspect, setPromosInitialAspect] = useState<PromosAspectTab>("surprises");
  const [promosAspectNonce, setPromosAspectNonce] = useState(0);

  const [flyers, setFlyers] = useState<FlyerSummary[]>([]);
  const [flyersLoading, setFlyersLoading] = useState(true);
  const [dbStats, setDbStats] = useState<{
    totalSnapshots: number;
    distinctMerchants: number;
    distinctWeeks: number;
    lastObservedAt: string | null;
    backend?: "supabase" | "sqlite";
  }>({
    totalSnapshots: 0,
    distinctMerchants: 0,
    distinctWeeks: 0,
    lastObservedAt: null,
    backend: "sqlite",
  });

  const [selectedFlyer, setSelectedFlyer] = useState<FlyerSummary | null>(null);
  const [pendingFlyerId, setPendingFlyerId] = useState<number | null>(null);
  const [splitViewActive, setSplitViewActive] = useState(false);
  const [splitLeftFlyer, setSplitLeftFlyer] = useState<FlyerSummary | null>(null);
  const [selectedItem, setSelectedItem] = useState<FlyerItem | null>(null);
  const [priceMatchProof, setPriceMatchProof] = useState<PriceMatchProofData | null>(null);
  const [compareQuery, setCompareQuery] = useState<string>("");
  const [compareResetNonce, setCompareResetNonce] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>("theme");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  // Audit 16 déc. 2026 (4.D1) : porte d'aide constante (deux modes de barre + mobile).
  const [helpOpen, setHelpOpen] = useState(false);
  const productModalMounted = useLatched(selectedItem !== null);
  const settingsMounted = useLatched(settingsOpen);
  const scannerMounted = useLatched(scannerOpen);
  const walletMounted = useLatched(walletOpen);
  // PERF-7 : préchargement discret des fenêtres séparées, une à la fois, pendant les temps morts.
  useEffect(() => {
    let cancelled = false;
    const idle = (cb: () => void) =>
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(cb, { timeout: 4000 })
        : window.setTimeout(cb, 1500);
    const next = (i: number) => {
      if (cancelled || i >= LAZY_PRELOADS.length) return;
      idle(() => {
        if (cancelled) return;
        void LAZY_PRELOADS[i]()
          .catch(() => undefined)
          .finally(() => next(i + 1));
      });
    };
    const start = window.setTimeout(() => next(0), 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
    };
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  // Audit 11 déc. 2026 (M7) : bouton « Annuler » dans le message après une suppression.
  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  // V4 : préférences de navigation/zoom du circulaire propres à CET appareil (jamais synchronisées au Cloud)
  const [deviceNavPrefs, setDeviceNavPrefs] = useState<FlyerDeviceNavPrefs>(
    DEFAULT_FLYER_DEVICE_NAV_PREFS
  );
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileRef = useRef<UserProfileState>(profile);
  const profileUpdatedAtRef = useRef<string>(profile.updatedAt);
  const serverBaseUpdatedAtRef = useRef<string | null>(null);
  const lastFlushedUpdatedAtRef = useRef<string | null>(null);
  const cloudSyncReadyRef = useRef(false);
  const isPopStateNavRef = useRef(false);

  // V4.3 — Navigation universelle des offres : Aperçu d'offre, saut précis dans le circulaire, « ↩ Retour »
  const [quickLook, setQuickLook] = useState<QuickLookSnapshot | null>(null);
  const quickLookMounted = useLatched(quickLook !== null);
  const quickLookOriginRef = useRef<NavReturnPoint | null>(null);
  const [returnPoint, setReturnPoint] = useState<NavReturnPoint | null>(null);
  const returnPointRef = useRef<NavReturnPoint | null>(null);
  const [flyerFocus, setFlyerFocus] = useState<
    (FlyerFocusRequest & { flyerId: number; nonce: number }) | null
  >(null);
  const [favoritesFocusId, setFavoritesFocusId] = useState<string | null>(null);
  const flyerViewStateRef = useRef<{
    flyerId: number;
    pageIdx: number;
    inspectItemId: number | null;
  } | null>(null);
  const applyReturnPointRef = useRef<((rp: NavReturnPoint) => void) | null>(null);
  useEffect(() => {
    returnPointRef.current = returnPoint;
  }, [returnPoint]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setDeviceNavPrefs(loadDeviceFlyerNavPrefs());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleChangeDeviceNavPrefs = useCallback((next: FlyerDeviceNavPrefs) => {
    setDeviceNavPrefs(next);
    saveDeviceFlyerNavPrefs(next);
  }, []);

  const effectiveSelectedFlyer = useMemo(() => {
    if (selectedFlyer) return selectedFlyer;
    if (pendingFlyerId && !splitViewActive) {
      return flyers.find((f) => f.id === pendingFlyerId) ?? null;
    }
    return null;
  }, [selectedFlyer, pendingFlyerId, splitViewActive, flyers]);

  const effectiveSplitLeftFlyer = useMemo(() => {
    if (splitLeftFlyer) return splitLeftFlyer;
    if (pendingFlyerId && splitViewActive) {
      return flyers.find((f) => f.id === pendingFlyerId) ?? flyers[0] ?? null;
    }
    return selectedFlyer ?? flyers[0] ?? null;
  }, [splitLeftFlyer, pendingFlyerId, splitViewActive, selectedFlyer, flyers]);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreMenuOpen]);

  const openSettings = useCallback((section: SettingsSectionId = "theme") => {
    setMoreMenuOpen(false);
    setMobileMoreOpen(false);
    setSettingsSection(section);
    setSettingsOpen(true);
  }, []);

  const navigateToTab = useCallback((tab: NavTab) => {
    setMoreMenuOpen(false);
    setMobileMoreOpen(false);
    setReturnPoint(null);
    setFlyerFocus(null);
    setFavoritesFocusId(null);
    if (tab !== "circulaires") {
      setSelectedFlyer(null);
      setPendingFlyerId(null);
      setSplitViewActive(false);
    }
    setActiveTab(tab);
  }, []);

  const openSearch = useCallback(() => {
    navigateToTab("recherche");
    setSearchFocusNonce((n) => n + 1);
  }, [navigateToTab]);

  // V3.5 (P1-17) : empreinte du contenu local pour distinguer l'écho de NOTRE propre sauvegarde
  // (même contenu, `updatedAt` serveur plus récent) d'une vraie modification venue d'un autre appareil.
  const profileFingerprintRef = useRef<string>("");
  const profileSyncLinkedAtRef = useRef<string | null | undefined>(null);
  useEffect(() => {
    profileRef.current = profile;
    profileUpdatedAtRef.current = profile.updatedAt;
    profileFingerprintRef.current = profileContentFingerprint(profile);
    profileSyncLinkedAtRef.current = profile.syncLinkedAt;
  }, [profile]);

  // Apply live appearance settings (surface, accent palette, radius, density, font scale)
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => applyAppearanceToDocument(appearance, Boolean(mq?.matches));
    apply();

    try {
      localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // ignore quota errors
    }

    if (appearance.surface === "auto" && mq) {
      const listener = () => apply();
      mq.addEventListener?.("change", listener);
      return () => mq.removeEventListener?.("change", listener);
    }
  }, [appearance, hydrated]);

  // Synchronize current page/tab/flyer/search to URL so Refresh (F5) stays on the exact page!
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const flyerIdForUrl = splitViewActive
      ? (effectiveSplitLeftFlyer?.id ?? pendingFlyerId)
      : (effectiveSelectedFlyer?.id ?? pendingFlyerId);
    const nextSearch = buildNavUrlSearch({
      tab: activeTab,
      flyerId: flyerIdForUrl,
      itemId:
        flyerFocus && flyerFocus.spotlight && flyerFocus.flyerId === flyerIdForUrl
          ? flyerFocus.itemId
          : null,
      split: splitViewActive,
      query: compareQuery,
    });
    const currentSearch = window.location.search;
    if (nextSearch !== currentSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      if (isPopStateNavRef.current) {
        window.history.replaceState({}, "", nextUrl);
        isPopStateNavRef.current = false;
      } else {
        window.history.pushState({}, "", nextUrl);
      }
    } else {
      isPopStateNavRef.current = false;
    }
  }, [
    hydrated,
    activeTab,
    effectiveSelectedFlyer,
    effectiveSplitLeftFlyer,
    pendingFlyerId,
    splitViewActive,
    compareQuery,
    flyerFocus,
  ]);

  // Handle browser Back / Forward buttons seamlessly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      // Retour ferme seulement la fiche, l'aperçu ou la fenêtre du dessus : la page derrière ne bouge pas.
      if (isLayerNavigation()) return;
      const nav = parseNavUrlParams(window.location.search);
      isPopStateNavRef.current = true;
      // V4.3 : le bouton Précédent du navigateur revient EXACTEMENT au point de départ (page, fiche, favori)
      const rp = returnPointRef.current;
      if (
        rp &&
        ((rp.kind === "tab" && !nav.flyerId && nav.tab === rp.tab) ||
          (rp.kind === "flyer" && nav.flyerId === rp.flyerId))
      ) {
        applyReturnPointRef.current?.(rp);
        return;
      }
      setQuickLook(null);
      setFlyerFocus(
        nav.flyerId && nav.itemId
          ? {
              flyerId: nav.flyerId,
              itemId: nav.itemId,
              pageIdx: null,
              inspect: true,
              spotlight: true,
              nonce: Date.now(),
            }
          : null
      );
      setActiveTab(nav.tab);
      setSplitViewActive(nav.split);
      setSelectedFlyer(null);
      setSplitLeftFlyer(null);
      setPendingFlyerId(nav.flyerId);
      if (nav.query) {
        setCompareQuery(nav.query);
        setCompareResetNonce((n) => n + 1);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const undoToastToken = useRef(0);
  const showToast = useCallback((msg: string) => {
    undoToastToken.current += 1;
    setToast(msg);
    setToastAction(null);
    // Un message long reste le temps d'être lu (≈ 15 caractères par seconde, 7 s au plus).
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, Math.min(7000, Math.max(2600, msg.length * 65)));
  }, []);

  const showUndoToast = useCallback((msg: string, undo: () => void) => {
    setToast(msg);
    setToastAction({
      label: "Annuler",
      run: () => {
        undo();
        setToast(null);
        setToastAction(null);
      },
    });
    const token = ++undoToastToken.current;
    setTimeout(() => {
      if (undoToastToken.current !== token) return;
      setToast((curr) => (curr === msg ? null : curr));
      setToastAction(null);
    }, 7000);
  }, []);

  // ==================== V4.3 — NAVIGATION UNIVERSELLE DES OFFRES ====================
  const handleFlyerViewStateChange = useCallback(
    (state: { flyerId: number; pageIdx: number; inspectItemId: number | null }) => {
      flyerViewStateRef.current = state;
    },
    []
  );

  /** Photographie de l'endroit où l'on se trouve, pour y revenir exactement. */
  const captureReturnPoint = useCallback(
    (context?: { favoriteId?: string | null; detail?: string | null }): NavReturnPoint => {
      const reopenItem = selectedItem ?? null;
      const openFlyer =
        activeTab === "circulaires" && !splitViewActive ? effectiveSelectedFlyer : null;
      if (openFlyer) {
        const vs = flyerViewStateRef.current;
        const sameFlyer = Boolean(vs && vs.flyerId === openFlyer.id);
        const pageIdx = sameFlyer && vs ? vs.pageIdx : 0;
        return {
          kind: "flyer",
          flyerId: openFlyer.id,
          pageIdx,
          inspectItemId: sameFlyer && vs ? vs.inspectItemId : null,
          label: reopenItem
            ? `Fiche ${cleanProductTitle(reopenItem.name) || reopenItem.name}`
            : describeFlyerForReturn(openFlyer.merchant, pageIdx),
          flyer: openFlyer,
          reopenItem,
        };
      }
      const detail =
        context?.detail ??
        (reopenItem
          ? `fiche ${cleanProductTitle(reopenItem.name) || reopenItem.name}`
          : activeTab === "comparer"
            ? compareQuery
            : null);
      return {
        kind: "tab",
        tab: activeTab,
        label: describeTabForReturn(activeTab, detail),
        favoriteId: context?.favoriteId ?? null,
        reopenItem,
      };
    },
    [selectedItem, activeTab, splitViewActive, effectiveSelectedFlyer, compareQuery]
  );

  const openQuickLook = useCallback(
    (
      offers: OfferPeek[],
      index: number,
      opts?: {
        reference?: OfferPeek | null;
        title?: string | null;
        context?: { favoriteId?: string | null; detail?: string | null };
        origin?: NavReturnPoint;
      }
    ) => {
      if (!offers.length) return;
      quickLookOriginRef.current = opts?.origin ?? captureReturnPoint(opts?.context);
      setQuickLook({
        offers,
        index: Math.max(0, Math.min(offers.length - 1, index)),
        reference: opts?.reference ?? null,
        title: opts?.title ?? null,
      });
    },
    [captureReturnPoint]
  );

  /** Ouvre le circulaire de l'offre à la bonne page, centré et surligné sur l'article, avec « ↩ Retour ». */
  const openOfferInFlyer = useCallback(
    async (
      offer: OfferPeek,
      opts?: {
        context?: { favoriteId?: string | null; detail?: string | null };
        origin?: NavReturnPoint | null;
        withQuickLook?: QuickLookSnapshot | null;
      }
    ) => {
      if (!isNavigableOffer(offer)) {
        showToast("Cette offre n'est rattachée à aucun circulaire.");
        return;
      }
      const origin = opts?.origin ?? captureReturnPoint(opts?.context);
      const point: NavReturnPoint = { ...origin, quickLook: opts?.withQuickLook ?? null };

      const cacheKey = `flyer_detail:${offer.flyerId}:${profile.postalCode}`;
      let detail = getClientCache<FlyerDetailResponse>(cacheKey) ?? null;
      if (!detail) {
        showToast(`📍 Ouverture du circulaire ${offer.merchant}…`);
        try {
          const r = await fetch(
            `/api/flyers/${offer.flyerId}?postalCode=${encodeURIComponent(profile.postalCode)}`
          );
          if (r.ok) {
            detail = (await r.json()) as FlyerDetailResponse;
            // Audit 16 déc. 2026 (4.B2) : un détail incomplet n'est gardé que 60 s côté client,
            // comme le serveur — jamais 15 min comme un résultat complet.
            setClientCache(cacheKey, detail, detail.complete === false ? 60 * 1000 : undefined);
          }
        } catch {
          detail = null;
        }
        // La circulaire est là : « Ouverture… » n'a plus rien à dire.
        setToast((curr) => (curr?.startsWith("📍 Ouverture") ? null : curr));
      }
      const summary =
        flyers.find((f) => f.id === offer.flyerId) ??
        (effectiveSelectedFlyer?.id === offer.flyerId ? effectiveSelectedFlyer : null) ??
        detail?.flyer ??
        null;
      if (!summary) {
        showToast("Impossible d'ouvrir ce circulaire pour le moment. Réessaie dans un instant.");
        return;
      }
      const stillThere = detail ? detail.items.some((i) => i.id === offer.id) : true;

      setQuickLook(null);
      quickLookOriginRef.current = null;
      setSelectedItem(null);
      setReturnPoint(point);
      setFavoritesFocusId(null);
      setSplitViewActive(false);
      setSelectedFlyer(summary);
      setPendingFlyerId(summary.id);
      setFlyerFocus({
        flyerId: summary.id,
        itemId: stillThere ? offer.id : null,
        pageIdx: null,
        inspect: stillThere,
        spotlight: stillThere,
        nonce: Date.now(),
      });
      setActiveTab("circulaires");
      if (!stillThere) {
        showToast("Cet article n'apparaît plus dans ce circulaire : ouverture à la première page.");
      }
    },
    [captureReturnPoint, profile.postalCode, flyers, effectiveSelectedFlyer, showToast]
  );

  const applyReturnPoint = useCallback(
    (rp: NavReturnPoint) => {
      setReturnPoint(null);
      if (rp.quickLook) {
        quickLookOriginRef.current = { ...rp, quickLook: null };
        setQuickLook(rp.quickLook);
      } else {
        quickLookOriginRef.current = null;
        setQuickLook(null);
      }
      setSelectedItem(rp.reopenItem ?? null);
      if (rp.kind === "flyer") {
        const summary = rp.flyer ?? flyers.find((f) => f.id === rp.flyerId) ?? null;
        setSplitViewActive(false);
        setSelectedFlyer(summary);
        setPendingFlyerId(rp.flyerId);
        setFavoritesFocusId(null);
        setFlyerFocus({
          flyerId: rp.flyerId,
          itemId: rp.inspectItemId,
          pageIdx: rp.pageIdx,
          inspect: Boolean(rp.inspectItemId),
          spotlight: false,
          nonce: Date.now(),
        });
        setActiveTab("circulaires");
      } else {
        setSelectedFlyer(null);
        setPendingFlyerId(null);
        setSplitViewActive(false);
        setFlyerFocus(null);
        setFavoritesFocusId(rp.favoriteId ?? null);
        setActiveTab(rp.tab);
      }
    },
    [flyers]
  );
  useEffect(() => {
    applyReturnPointRef.current = applyReturnPoint;
  }, [applyReturnPoint]);

  // Derived multi-list state
  const shoppingLists = useMemo(
    () =>
      profile.shoppingLists && profile.shoppingLists.length > 0
        ? profile.shoppingLists
        : [createDefaultList(profile.shoppingList)],
    [profile.shoppingLists, profile.shoppingList]
  );

  const activeList = useMemo(
    () =>
      shoppingLists.find((l) => l.id === profile.activeListId && !l.hidden) ??
      shoppingLists.find((l) => !l.hidden) ??
      shoppingLists[0],
    [shoppingLists, profile.activeListId]
  );

  const sendProfilePut = useCallback(
    async (
      targetProfile: UserProfileState,
      opts?: { keepalive?: boolean; forceOverwrite?: boolean }
    ) => {
      try {
        // Audit 16 déc. (3.1) : le PUT /api/profile exige la clé IA actuelle comme preuve
        // (en-tête X-Profile-Proof) — le code de synchro seul ne suffit plus.
        const proofKey = targetProfile.aiAccess?.apiKey;
        const res = await fetch("/api/profile", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(proofKey && !isMaskedAiApiKey(proofKey)
              ? { "X-Profile-Proof": proofKey }
              : {}),
          },
          keepalive: Boolean(opts?.keepalive),
          body: JSON.stringify({
            ...targetProfile,
            clientUpdatedAt: serverBaseUpdatedAtRef.current ?? targetProfile.updatedAt,
            ...(opts?.forceOverwrite ? { forceOverwrite: true } : {}),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; profile?: UserProfileState };
        if (data?.profile?.updatedAt) {
          serverBaseUpdatedAtRef.current = data.profile.updatedAt;
          // If server reconciliation preserved newer cloud state / locked photos without newer local edits
          if (
            profileRef.current.updatedAt === targetProfile.updatedAt &&
            profileContentFingerprint(data.profile) !== profileContentFingerprint(targetProfile)
          ) {
            const reconciled = mergeProfileDefaults(
              preserveLocalAiKey(data.profile, profileRef.current)
            );
            profileRef.current = reconciled;
            lastFlushedUpdatedAtRef.current = reconciled.updatedAt;
            setProfile(reconciled);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(reconciled));
            } catch {
              // ignore quota errors
            }
          }
        }
      } catch {
        // ignore offline sync errors
      }
    },
    []
  );

  // Hydrate profile from localStorage or ?sync= QR link + restore exact URL page on refresh
  // V4.2 : cloudSyncReadyRef bloque tout PUT sortant tant que le GET /api/profile initial n'a pas réconcilié
  // l'état Cloud, empêchant l'ordinateur B d'écraser les photos personnalisées enregistrées sur l'ordinateur A.
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      let initial = defaultProfile();
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          initial = mergeProfileDefaults(JSON.parse(raw) as Partial<UserProfileState>);
        }
      } catch {
        // ignore corrupted storage
      }
      serverBaseUpdatedAtRef.current = initial.updatedAt;

      const initialUrlNav =
        typeof window !== "undefined"
          ? parseNavUrlParams(window.location.search)
          : parseNavUrlParams("");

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
              // V3.5 (P1-17) : liaison multi-appareils RÉELLE → statut honnête « Synchronisé ✓ »
              initial = {
                ...mergeProfileDefaults(data.profile),
                syncLinkedAt: data.profile.syncLinkedAt ?? new Date().toISOString(),
              };
              serverBaseUpdatedAtRef.current = data.profile.updatedAt;
              localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
              showToast(`Listes synchronisées (${urlSyncCode}) !`);
            }
          }
        } catch {
          // ignore offline
        }
        cloudSyncReadyRef.current = true;
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("sync");
          window.history.replaceState({}, "", cleanUrl.toString());
        } catch {
          // ignore history errors
        }
      }

      // Audit déc. 2026 (PERF-3) : relire les données gardées sur l'appareil AVANT le 1er affichage
      // des onglets (au plus 0,6 s) : circulaires, Aubaines et recherches s'affichent tout de suite.
      await hydrateClientCacheWithin(600);

      if (cancelled) return;
      const initialAppearance = normalizeAppearance(initial.appearance);
      profileRef.current = initial;
      lastFlushedUpdatedAtRef.current = initial.updatedAt;
      setProfile(initial);
      setHydrated(true);

      if (initialAppearance.sidebarPosition === "hidden") {
        setShowDesktopDrawer(false);
      }

      // Priority 1: Explicit URL navigation (?tab=, ?flyer=, ?split=1, ?q=) -> ALWAYS honor on refresh!
      if (initialUrlNav.hasExplicitNav) {
        isPopStateNavRef.current = true;
        setActiveTab(initialUrlNav.tab);
        if (initialUrlNav.split) setSplitViewActive(true);
        if (initialUrlNav.flyerId) setPendingFlyerId(initialUrlNav.flyerId);
        if (initialUrlNav.flyerId && initialUrlNav.itemId) {
          setFlyerFocus({
            flyerId: initialUrlNav.flyerId,
            itemId: initialUrlNav.itemId,
            pageIdx: null,
            inspect: true,
            spotlight: true,
            nonce: 1,
          });
        }
        if (initialUrlNav.query) {
          setCompareQuery(initialUrlNav.query);
          setCompareResetNonce((n) => n + 1);
        }
      } else if (
        typeof window !== "undefined" &&
        window.innerWidth < 768 &&
        (initial.shoppingList.length > 0 || Boolean(urlSyncCode))
      ) {
        setActiveTab("liste");
      } else if (initialAppearance.defaultStartTab !== "circulaires") {
        setActiveTab(initialAppearance.defaultStartTab);
      }

      if (initial.syncCode && !urlSyncCode) {
        try {
          const r = await fetch(`/api/profile?code=${encodeURIComponent(initial.syncCode)}`);
          if (cancelled) return;
          if (r.ok) {
            const data = (await r.json()) as { exists?: boolean; profile?: UserProfileState };
            if (data?.exists && data.profile && !cancelled) {
              serverBaseUpdatedAtRef.current = data.profile.updatedAt;
              const merged = mergeProfileDefaults(
                mergeHydratedProfiles(profileRef.current, mergeProfileDefaults(data.profile))
              );
              profileRef.current = merged;
              lastFlushedUpdatedAtRef.current = merged.updatedAt;
              cloudSyncReadyRef.current = true;
              setProfile(merged);
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
              } catch {
                // ignore quota errors
              }
              // If local had newer offline edits than remote, push reconciled state to cloud
              if (
                profileContentFingerprint(merged) !== profileContentFingerprint(data.profile) &&
                Date.parse(merged.updatedAt) > Date.parse(data.profile.updatedAt)
              ) {
                void sendProfilePut(merged);
              }
            } else {
              cloudSyncReadyRef.current = true;
            }
          } else if (r.status === 404) {
            // Brand-new profile not yet registered on server -> enable sync & seed row
            cloudSyncReadyRef.current = true;
            void sendProfilePut(profileRef.current);
          }
        } catch {
          // Offline on boot: cloudSyncReadyRef stays false until an explicit user mutation occurs
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [showToast, sendProfilePut]);

  // Persist locally & debounce cloud sync whenever profile changes
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore quota errors
    }

    if (!cloudSyncReadyRef.current) return;
    if (lastFlushedUpdatedAtRef.current === profile.updatedAt) return;

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      lastFlushedUpdatedAtRef.current = profile.updatedAt;
      void sendProfilePut(profile);
    }, 600);

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [profile, hydrated, sendProfilePut]);

  // Real-time Family Collaborative Sync polling (#9)
  // Audit déc. 2026 (PERF-9) : 6 s sur « Ma liste », 30 s ailleurs, et une vérification immédiate au
  // retour dans l'appli ; le serveur ne renvoie le profil complet que s'il a changé (`since`).
  useEffect(() => {
    if (!hydrated || !profile.familySyncEnabled || !profile.syncCode) return;

    let checking = false;
    const check = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (checking) return;
      checking = true;
      try {
        const since = serverBaseUpdatedAtRef.current ?? "";
        const res = await fetch(
          `/api/profile?code=${encodeURIComponent(profile.syncCode)}${
            since ? `&since=${encodeURIComponent(since)}` : ""
          }`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          exists?: boolean;
          unchanged?: boolean;
          profile?: UserProfileState;
        };
        if (data.unchanged) return;
        if (
          data.exists &&
          data.profile &&
          Date.parse(data.profile.updatedAt) > Date.parse(profileUpdatedAtRef.current) + 1500
        ) {
          // Une modification au CONTENU différent (autre appareil ou IA connectée) prouve la synchro ;
          // l'écho de notre propre sauvegarde (contenu identique) ne compte pas.
          const remoteDiffers =
            profileContentFingerprint(data.profile) !== profileFingerprintRef.current;
          const reconciled = mergeProfileDefaults(
            mergeHydratedProfiles(profileRef.current, mergeProfileDefaults(data.profile))
          );
          const merged = {
            ...reconciled,
            syncLinkedAt:
              data.profile.syncLinkedAt ??
              (remoteDiffers ? new Date().toISOString() : profileSyncLinkedAtRef.current ?? null),
          };
          serverBaseUpdatedAtRef.current = data.profile.updatedAt;
          profileRef.current = merged;
          lastFlushedUpdatedAtRef.current = merged.updatedAt;
          setProfile(merged);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        }
      } catch {
        // ignore offline polling errors
      } finally {
        checking = false;
      }
    };

    const interval = setInterval(() => void check(), familySyncIntervalMs(activeTab));
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [hydrated, profile.familySyncEnabled, profile.syncCode, activeTab]);

  // V3.6 (QA 1) : dernier état connu, pour expliquer ce qui a changé après « Actualiser »
  const flyersRef = useRef<FlyerSummary[]>([]);
  useEffect(() => {
    flyersRef.current = flyers;
  }, [flyers]);

  // Fetch live flyers with client cache
  const loadFlyers = useCallback(async (postalCode: string, refresh = false) => {
    const cacheKey = `flyers:${postalCode}`;
    if (!refresh) {
      const cached = getClientCache<{ flyers: FlyerSummary[]; dbStats?: typeof dbStats }>(cacheKey);
      if (cached) {
        setFlyers(cached.flyers);
        if (cached.dbStats) setDbStats(cached.dbStats);
        setFlyersLoading(false);
        return;
      }
    }
    setFlyersLoading(true);
    try {
      const res = await fetch(
        `/api/flyers?postalCode=${encodeURIComponent(postalCode)}${refresh ? "&refresh=1" : ""}`
      );
      const data = (await res.json()) as {
        flyers?: FlyerSummary[];
        dbStats?: typeof dbStats;
        complete?: boolean;
      };
      const list = data.flyers ?? [];
      if (refresh) {
        const msg = describeFlyerRefresh(flyersRef.current, list);
        if (msg) showToast(msg);
      }
      setFlyers(list);
      if (data.dbStats) setDbStats(data.dbStats);
      // Audit 16 déc. 2026 (4.B2) : une liste incomplète (Costco muet) n'est gardée que 60 s —
      // jamais 15 min ni persistée 24 h dans IndexedDB comme un résultat complet.
      setClientCache(cacheKey, { flyers: list, dbStats: data.dbStats }, data.complete === false ? 60 * 1000 : undefined);
    } catch {
      // keep existing flyers if offline
      if (refresh) showToast("Actualisation impossible (hors ligne ?) : circulaires précédents conservés.");
    } finally {
      setFlyersLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!hydrated) return;
    const cacheKey = `flyers:${profile.postalCode}`;
    const cached = getClientCache<{ flyers: FlyerSummary[]; dbStats?: typeof dbStats }>(cacheKey);
    let cancelled = false;

    if (cached) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setFlyers(cached.flyers);
        if (cached.dbStats) setDbStats(cached.dbStats);
        setFlyersLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    // PERF-3 : dernière liste connue (gardée sur l'appareil) affichée pendant la mise à jour.
    const stale = getStaleClientCache<{ flyers: FlyerSummary[]; dbStats?: typeof dbStats }>(cacheKey);
    if (stale) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setFlyers(stale.flyers);
        if (stale.dbStats) setDbStats(stale.dbStats);
        setFlyersLoading(false);
      });
    }

    fetch(`/api/flyers?postalCode=${encodeURIComponent(profile.postalCode)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { flyers?: FlyerSummary[]; dbStats?: typeof dbStats; complete?: boolean }) => {
        if (cancelled) return;
        const list = data.flyers ?? [];
        setFlyers(list);
        if (data.dbStats) setDbStats(data.dbStats);
        // Audit 16 déc. 2026 (4.B2) : une liste incomplète n'est gardée que 60 s (voir loadFlyers).
        setClientCache(cacheKey, { flyers: list, dbStats: data.dbStats }, data.complete === false ? 60 * 1000 : undefined);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFlyersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, profile.postalCode]);

  // Audit déc. 2026 (PERF-4) : une fois les circulaires affichés et le navigateur au repos, les
  // Aubaines sont préparées en arrière-plan (≈ 140 Ko compressés) : l'onglet s'ouvre tout de suite.
  // Jamais en « économie de données » ni sur un réseau lent.
  useEffect(() => {
    if (!hydrated || flyersLoading || activeTab === "promos") return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
      .connection;
    if (!shouldPrefetchPromos(connection)) return;
    const run = () => void prefetchPromos(profile.postalCode);
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 2500);
    return () => window.clearTimeout(t);
  }, [hydrated, flyersLoading, activeTab, profile.postalCode]);

  const updateProfile = useCallback(
    (updater: (prev: UserProfileState) => UserProfileState) => {
      cloudSyncReadyRef.current = true;
      setProfile((prev) => ({
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      }));
    },
    []
  );

  const commitProfileImmediately = useCallback(
    (
      updater: (prev: UserProfileState) => UserProfileState,
      opts?: { forceOverwrite?: boolean }
    ) => {
      cloudSyncReadyRef.current = true;
      const next: UserProfileState = {
        ...updater(profileRef.current),
        updatedAt: new Date().toISOString(),
      };
      profileRef.current = next;
      lastFlushedUpdatedAtRef.current = next.updatedAt;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      setProfile(next);
      void sendProfilePut(next, { keepalive: true, forceOverwrite: opts?.forceOverwrite });
    },
    [sendProfilePut]
  );

  // Helper to update items in the currently active list (and keep legacy shoppingList mirrored)
  const updateActiveListItems = useCallback(
    (itemsUpdater: (items: ShoppingListItem[], prev: UserProfileState) => ShoppingListItem[]) => {
      updateProfile((prev) => {
        const lists =
          prev.shoppingLists && prev.shoppingLists.length > 0
            ? prev.shoppingLists
            : [createDefaultList(prev.shoppingList)];
        const targetId =
          lists.find((l) => l.id === prev.activeListId && !l.hidden)?.id ??
          lists.find((l) => !l.hidden)?.id ??
          lists[0].id;

        const nextLists = lists.map((l) =>
          l.id === targetId ? { ...l, items: itemsUpdater(l.items, prev) } : l
        );
        const updatedActive = nextLists.find((l) => l.id === targetId) ?? nextLists[0];
        return {
          ...prev,
          shoppingLists: nextLists,
          activeListId: targetId,
          shoppingList: updatedActive.items,
        };
      });
    },
    [updateProfile]
  );

  // Multi-list management actions
  const handleSelectList = useCallback(
    (listId: string) => {
      updateProfile((prev) => {
        const lists = prev.shoppingLists ?? [createDefaultList(prev.shoppingList)];
        const found = lists.find((l) => l.id === listId);
        if (!found) return prev;
        return {
          ...prev,
          activeListId: found.id,
          shoppingList: found.items,
        };
      });
    },
    [updateProfile]
  );

  const handleCreateList = useCallback(
    (name: string, color: string) => {
      const newList: ShoppingListCollection = {
        id: `list-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        color,
        hidden: false,
        items: [],
        createdAt: new Date().toISOString(),
      };
      updateProfile((prev) => {
        const lists = prev.shoppingLists ?? [createDefaultList(prev.shoppingList)];
        return {
          ...prev,
          shoppingLists: [...lists, newList],
          activeListId: newList.id,
          shoppingList: [],
        };
      });
      showToast(`Liste « ${name} » créée !`);
    },
    [updateProfile, showToast]
  );

  const handleUpdateListMeta = useCallback(
    (
      listId: string,
      patch: Partial<Pick<ShoppingListCollection, "name" | "color" | "hidden">>
    ) => {
      updateProfile((prev) => {
        const lists = prev.shoppingLists ?? [createDefaultList(prev.shoppingList)];
        const nextLists = lists.map((l) => (l.id === listId ? { ...l, ...patch } : l));
        const activeStillVisible = nextLists.find(
          (l) => l.id === prev.activeListId && !l.hidden
        );
        const fallback = activeStillVisible ?? nextLists.find((l) => !l.hidden) ?? nextLists[0];
        return {
          ...prev,
          shoppingLists: nextLists,
          activeListId: fallback.id,
          shoppingList: fallback.items,
        };
      });
      if (patch.hidden === true) showToast("Liste masquée (retrouvable dans Masquées)");
      if (patch.hidden === false) showToast("Liste réaffichée !");
    },
    [updateProfile, showToast]
  );

  const handleDeleteList = useCallback(
    (listId: string) => {
      updateProfile((prev) => {
        const lists = prev.shoppingLists ?? [createDefaultList(prev.shoppingList)];
        const remaining = lists.filter((l) => l.id !== listId);
        const safeLists =
          remaining.length > 0 ? remaining : [createDefaultList([])];
        const nextVisible =
          safeLists.find((l) => l.id === prev.activeListId && !l.hidden) ??
          safeLists.find((l) => !l.hidden) ??
          safeLists[0];
        // Ensure nextVisible isn't hidden
        const normalized = safeLists.map((l) =>
          l.id === nextVisible.id ? { ...l, hidden: false } : l
        );
        return {
          ...prev,
          shoppingLists: normalized,
          activeListId: nextVisible.id,
          shoppingList: nextVisible.items,
        };
      });
      showToast("Liste supprimée");
    },
    [updateProfile, showToast]
  );

  const handleMoveItemToList = useCallback(
    (itemId: string, targetListId: string) => {
      // Lu avant la mise à jour : la fonction passée à updateProfile peut s'exécuter plus tard.
      const targetName = shoppingLists.find((l) => l.id === targetListId)?.name;
      updateProfile((prev) => {
        const lists = prev.shoppingLists ?? [createDefaultList(prev.shoppingList)];
        const source = lists.find((l) => l.id === activeList.id);
        const target = lists.find((l) => l.id === targetListId);
        if (!source || !target) return prev;
        const item = source.items.find((i) => i.id === itemId);
        if (!item) return prev;

        const nextLists = lists.map((l) => {
          if (l.id === source.id) {
            return { ...l, items: l.items.filter((i) => i.id !== itemId) };
          }
          if (l.id === target.id) {
            return { ...l, items: [item, ...l.items] };
          }
          return l;
        });
        const updatedActive = nextLists.find((l) => l.id === source.id) ?? nextLists[0];
        return {
          ...prev,
          shoppingLists: nextLists,
          shoppingList: updatedActive.items,
        };
      });
      if (targetName) showToast(`Déplacé vers « ${targetName} »`);
    },
    [activeList.id, shoppingLists, updateProfile, showToast]
  );

  // Shopping list item helpers
  const listFlyerItemIds = useMemo(
    () =>
      new Set(
        activeList.items
          .map((i) => i.flyerItemId)
          .filter((id): id is number => id !== null)
      ),
    [activeList.items]
  );

  const isInList = useCallback(
    (flyerItemId: number) => listFlyerItemIds.has(flyerItemId),
    [listFlyerItemIds]
  );

  const handleChangeWeightUnit = useCallback(
    (unit: WeightDisplayUnit) => {
      updateProfile((prev) => ({
        ...prev,
        appearance: normalizeAppearance({
          ...normalizeAppearance(prev.appearance),
          weightUnit: unit,
        }),
      }));
      showToast(
        unit === "lb"
          ? "Comparaison au poids : $/lb partout"
          : "Comparaison au poids : $/100 g partout"
      );
    },
    [updateProfile, showToast]
  );

  const buildShoppingEntry = useCallback(
    (
      item: FlyerItem,
      isPriceMatch: boolean,
      targetStore: string,
      weightUnit: WeightDisplayUnit
    ): ShoppingListItem => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: item.name,
      merchant: item.merchant,
      flyerId: item.flyerId,
      flyerItemId: item.id,
      price: item.price,
      priceDisplay: item.priceDisplay,
      originalPrice: item.originalPrice,
      unitBadge: formatUnitBadge(item.unitInfo, weightUnit),
      quantity: 1,
      aisle: item.aisle,
      checked: false,
      isPriceMatch,
      priceMatchTargetStore: isPriceMatch ? targetStore : null,
      cutoutImageUrl: item.cutoutImageUrl,
      validFrom: item.validFrom,
      validTo: item.validTo,
      // Audit déc. 2026 (§4.2, §4.4) : la condition du prix (membre, « 3 pour 5 $ ») suit l'article
      // jusqu'à la liste et à la preuve Imbattable.
      saleStory:
        [describePriceCondition(item), item.saleStory].filter(Boolean).join(" · ") || null,
      notes: null,
      createdAt: new Date().toISOString(),
    }),
    []
  );

  const handleAddToList = useCallback(
    (item: FlyerItem, rawOptions?: { isPriceMatch?: boolean }) => {
      // Audit déc. 2026 (§9.4) : une offre expirée ne s'ajoute qu'après une confirmation claire ;
      // elle reste hors du total et des économies de la liste.
      const expiry = resolveOfferTiming({
        validFrom: item.validFrom,
        validTo: item.validTo,
        saleStory: item.saleStory,
        description: item.description,
        name: item.name,
      });
      if (expiry.isExpired && typeof window !== "undefined") {
        const ok = window.confirm(
          `Cette offre de ${item.merchant} est expirée — ${expiry.detailLabel}.\n\nL'ajouter quand même comme rappel ? Son prix ne comptera pas dans le total ni dans les économies.`
        );
        if (!ok) return;
      }
      // V3.5 (P1-10) : jamais d'Imbattable sans prix fixe ni chez le magasin Imbattable lui-même
      const unpriced = isUnpricedItem(item);
      const options = {
        ...rawOptions,
        isPriceMatch: Boolean(rawOptions?.isPriceMatch) && isPriceMatchEligible(item, profile.priceMatchStore),
      };
      updateActiveListItems((items, prev) => {
        const existing = items.find((i) => i.flyerItemId === item.id);
        if (existing) {
          return items.map((i) =>
            i.id === existing.id
              ? {
                  ...i,
                  quantity: i.quantity + 1,
                  isPriceMatch: options?.isPriceMatch ?? i.isPriceMatch,
                }
              : i
          );
        }
        return [
          buildShoppingEntry(
            item,
            Boolean(options?.isPriceMatch),
            prev.priceMatchStore,
            normalizeAppearance(prev.appearance).weightUnit
          ),
          ...items,
        ];
      });
      showToast(
        unpriced
          ? `Rappel ajouté à « ${activeList.name} » — prix à vérifier en magasin`
          : options.isPriceMatch
            ? `Imbattable ajouté à « ${activeList.name} »`
            : `Ajouté à « ${activeList.name} »`
      );
    },
    [updateActiveListItems, activeList.name, showToast, profile.priceMatchStore, buildShoppingEntry]
  );

  const handleRemoveFromListByFlyerItemId = useCallback(
    (flyerItemId: number) => {
      updateActiveListItems((items) => items.filter((i) => i.flyerItemId !== flyerItemId));
      showToast(`Retiré de « ${activeList.name} »`);
    },
    [updateActiveListItems, activeList.name, showToast]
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
        // V3.5 (P1-7) : correspondance par bannière canonique (Costco Flipp vs 990000001, Shoppers/Pharmaprix)
        const key = merchantCanonicalKey(flyer.merchant);
        const sameBanner = (m: FavoriteMerchant) =>
          m.merchantId === flyer.merchantId || merchantCanonicalKey(m.merchantName) === key;
        const exists = prev.favoriteMerchants.some(sameBanner);
        return {
          ...prev,
          favoriteMerchants: exists
            ? prev.favoriteMerchants.filter((m) => !sameBanner(m))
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

  // V3.5 (P1-M3) : listes de magasins favoris partagées par Comparer ET Favoris
  const handleSaveCustomStoreFilter = useCallback(
    (filter: CustomStoreFilter) => {
      updateProfile((prev) => {
        const existing = prev.customStoreFilters ?? [];
        const idx = existing.findIndex((f) => f.id === filter.id);
        const next =
          idx >= 0 ? existing.map((f) => (f.id === filter.id ? filter : f)) : [...existing, filter];
        return { ...prev, customStoreFilters: next };
      });
      showToast(`Liste de magasins « ${filter.name} » enregistrée !`);
    },
    [updateProfile, showToast]
  );

  const handleDeleteCustomStoreFilter = useCallback(
    (id: string) => {
      updateProfile((prev) => ({
        ...prev,
        customStoreFilters: (prev.customStoreFilters ?? []).filter((f) => f.id !== id),
      }));
      showToast("Liste de magasins supprimée");
    },
    [updateProfile, showToast]
  );

  const isWatchedProduct = useCallback(
    (name: string) => Boolean(findFavoriteProduct(profile.favoriteProducts, name)),
    [profile.favoriteProducts]
  );

  const handleToggleWatchProduct = useCallback(
    (item: FlyerItem, targetPrice: number | null, options?: { keep?: boolean }) => {
      const lowName = item.name.trim().toLowerCase();
      const anatomy = analyzeProductAnatomy(item);
      const cleanLabel = anatomy.cleanName.trim() || item.name.trim();
      const cleanLow = cleanLabel.toLowerCase();
      const existing =
        findFavoriteProduct(profile.favoriteProducts, item.name) ??
        findFavoriteProduct(profile.favoriteProducts, cleanLabel);
      // « Enregistrer l'alerte » sur un produit déjà suivi change la cible ; avant, ça le retirait.
      if (existing && options?.keep) {
        commitProfileImmediately((prev) => ({
          ...prev,
          favoriteProducts: prev.favoriteProducts.map((p) => (p.id === existing.id ? { ...p, targetPrice } : p)),
        }));
        showToast(
          targetPrice
            ? `Alerte enregistrée : « ${existing.label} » à ${formatCAD(targetPrice)} ou moins`
            : `« ${existing.label} » reste dans tes favoris, sans prix cible`
        );
        return;
      }
      if (existing) {
        commitProfileImmediately((prev) => ({
          ...prev,
          favoriteProducts: prev.favoriteProducts.filter((p) => p.id !== existing.id),
        }));
        // Audit déc. 2026 (§9.3) : un favori = un produit, suivi dans tous les magasins ; toutes ses
        // offres basculent ensemble et comptent pour 1 favori. Le message le dit.
        showToast(`Retiré de Mes Favoris : « ${existing.label} » (toutes ses offres)`);
        return;
      }
      const plan = resolveFavoriteComparisonPlan({
        query: item.name,
        label: cleanLabel,
      });
      const query = plan.intentQuery || cleanLabel.split(/\s+/).slice(0, 3).join(" ");
      commitProfileImmediately((prev) => ({
        ...prev,
        favoriteProducts: [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            query,
            label: cleanLabel,
            targetPrice,
            preferredUnit: "item",
            category: suggestFavoriteCategory(cleanLabel, item.aisle),
            referenceImageUrl: null,
            pantryStatus: "low",
            createdAt: new Date().toISOString(),
          },
          ...prev.favoriteProducts.filter((p) => {
            const pLabel = p.label.toLowerCase();
            return pLabel !== lowName && pLabel !== cleanLow;
          }),
        ],
      }));
      showToast(
        targetPrice
          ? `⭐ « ${cleanLabel} » suivi dans tous les magasins (toutes ses offres = 1 favori) — cible ≤ ${formatCAD(targetPrice)}, le prix de cette offre, modifiable dans Favoris`
          : `⭐ « ${cleanLabel} » suivi dans tous les magasins (toutes ses offres = 1 favori)`
      );
    },
    [profile.favoriteProducts, commitProfileImmediately, showToast]
  );

  const handleUpdateFavoriteProduct = useCallback(
    (id: string, patch: Partial<FavoriteProduct>) => {
      commitProfileImmediately((prev) => ({
        ...prev,
        favoriteProducts: prev.favoriteProducts.map((p) =>
          p.id === id ? { ...p, ...patch } : p
        ),
      }));
    },
    [commitProfileImmediately]
  );

  const listMetrics = useMemo(() => {
    const m = computeListMetrics(activeList.items);
    return {
      total: m.netTotal,
      grossTotal: m.grossTotal,
      savings: m.totalSavings,
      couponSavings: m.couponSavings,
      unchecked: m.unchecked,
      itemCount: activeList.items.length,
      pmCount: m.priceMatchCount,
    };
  }, [activeList.items]);

  // V3.5 (P1-11) : vue Budget « Toutes mes listes visibles » en plus de la liste active
  const allListsMetrics = useMemo(() => {
    const visible = (profile.shoppingLists ?? []).filter((l) => !l.hidden);
    const m = computeListMetrics(visible.flatMap((l) => l.items));
    return {
      listCount: visible.length,
      total: m.netTotal,
      savings: m.totalSavings,
      couponSavings: m.couponSavings,
      flyerSavings: m.flyerSavings,
      pmCount: m.priceMatchCount,
      itemCount: visible.reduce((acc, l) => acc + l.items.length, 0),
    };
  }, [profile.shoppingLists]);

  const handleArchiveCurrentBasket = useCallback(() => {
    if (!activeList.items.length) return;
    updateProfile((prev) => ({
      ...prev,
      budgetHistory: [
        {
          id: `b-${Date.now()}`,
          date: new Date().toISOString(),
          label: activeList.name,
          totalSpent: Math.round(listMetrics.total * 100) / 100,
          totalSavings: Math.round(listMetrics.savings * 100) / 100,
          priceMatchCount: listMetrics.pmCount,
          itemCount: activeList.items.length,
        },
        ...prev.budgetHistory,
      ],
    }));
    showToast(`« ${activeList.name} » enregistrée dans Budget (${formatCAD(listMetrics.total)}) !`);
    setActiveTab("budget");
  }, [activeList, listMetrics, updateProfile, showToast]);

  // 17 déc. 2026 : vider / tout décocher / retirer les cochés, avec « Annuler » pendant 7 s.
  const handleResetList = useCallback(
    (mode: ListResetMode) => {
      const listId = activeList.id;
      const snapshot = activeList.items;
      const count = countAffected(snapshot, mode);
      if (count === 0) return;
      updateActiveListItems((items) => applyListReset(items, mode));
      showUndoToast(resetToastMessage(mode, count), () => {
        updateProfile((prev) => {
          const lists = restoreListItems(prev.shoppingLists ?? [], listId, snapshot);
          const active = lists.find((l) => l.id === prev.activeListId);
          return {
            ...prev,
            shoppingLists: lists,
            shoppingList: active ? active.items : prev.shoppingList,
          };
        });
      });
    },
    [activeList, updateActiveListItems, updateProfile, showUndoToast]
  );

  // V4 (Combo D) : quand FlyerViewer est ouvert, il embarque son propre dock droit (Ma Liste + Inspecteur),
  // donc on masque la barre latérale externe pour éviter toute double liste côte à côte.
  const isFlyerViewerOpen =
    activeTab === "circulaires" && Boolean(effectiveSelectedFlyer) && !splitViewActive;

  const showSidePanel =
    showDesktopDrawer &&
    !splitViewActive &&
    !isFlyerViewerOpen &&
    tabHasListDrawer(activeTab);

  const listHandlers = {
    lists: shoppingLists,
    activeListId: activeList.id,
    walletCardCount: (profile.loyaltyWallet ?? []).length,
    customAisleOrder: profile.customAisleOrder,
    aisleOrderByStore: profile.aisleOrderByStore,
    onOpenWallet: () => setWalletOpen(true),
    onOpenInFlyer: (offer: OfferPeek) => void openOfferInFlyer(offer),
    onUpdateAisleOrder: (order: GroceryAisle[], storeKey?: string | null) => {
      updateProfile((prev) =>
        storeKey
          ? {
              ...prev,
              aisleOrderByStore: {
                ...(prev.aisleOrderByStore ?? {}),
                [storeKey]: order,
              },
            }
          : {
              ...prev,
              customAisleOrder: order,
            }
      );
      showToast(
        storeKey ? `Parcours rayons enregistré pour ${storeKey} !` : "Ordre des rayons mis à jour !"
      );
    },
    onUpdateItemCoupons: (itemId: string, patch: ItemCouponPatch) =>
      updateActiveListItems((items) =>
        items.map((i) => (i.id === itemId ? { ...i, ...patch } : i))
      ),
    onSelectList: handleSelectList,
    onCreateList: handleCreateList,
    onUpdateListMeta: handleUpdateListMeta,
    onDeleteList: handleDeleteList,
    onMoveItemToList: handleMoveItemToList,
    onToggleChecked: (id: string) =>
      updateActiveListItems((items) =>
        items.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i))
      ),
    onChangeQty: (id: string, delta: number) =>
      updateActiveListItems((items) =>
        items
          .map((i) => (i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i))
          .filter((i) => i.quantity > 0)
      ),
    onTogglePriceMatch: (id: string) =>
      updateActiveListItems((items, prev) =>
        items.map((i) =>
          i.id === id
            ? {
                ...i,
                isPriceMatch: !i.isPriceMatch,
                priceMatchTargetStore: !i.isPriceMatch ? prev.priceMatchStore : null,
              }
            : i
        )
      ),
    onRemoveItem: (id: string) =>
      updateActiveListItems((items) => items.filter((i) => i.id !== id)),
    onClearChecked: () => handleResetList("checked"),
    onResetList: (mode: ListResetMode) => handleResetList(mode),
    onAddManualItem: (name: string, aisle: GroceryAisle) =>
      updateActiveListItems((items) => [buildManualEntry(name, aisle), ...items]),
  };

  /** Vitrine : retirer un article laisse le temps de se raviser. */
  const handleRemoveItemWithUndo = (id: string) => {
    const listId = activeList.id;
    const at = activeList.items.findIndex((i) => i.id === id);
    const removed = activeList.items[at];
    if (!removed) return;
    listHandlers.onRemoveItem(id);
    showUndoToast(`${displayProductName({ name: removed.name, brand: null })} : retiré de la liste`, () =>
      updateProfile((prev) => {
        const lists = (prev.shoppingLists ?? []).map((l) =>
          l.id === listId && !l.items.some((i) => i.id === id)
            ? { ...l, items: [...l.items.slice(0, at), removed, ...l.items.slice(at)] }
            : l
        );
        return { ...prev, shoppingLists: lists, shoppingList: lists.find((l) => l.id === prev.activeListId)?.items ?? prev.shoppingList };
      })
    );
  };

  /** Vitrine : fin de l'épicerie. Le montant va dans Budget, les articles pris sortent de la liste. */
  const handleFinishTrip = (paid: number | null, keepItems: boolean) => {
    if (activeList.items.length === 0) return;
    const { id: listId, items: before, name } = activeList;
    const entry = tripBudgetEntry(before, name, paid, new Date());
    updateProfile((prev) => {
      const lists = (prev.shoppingLists ?? []).map((l) =>
        l.id === listId ? { ...l, items: keepItems ? applyListReset(l.items, "uncheck") : afterTrip(l.items) } : l
      );
      return {
        ...prev,
        shoppingLists: lists,
        shoppingList: lists.find((l) => l.id === prev.activeListId)?.items ?? prev.shoppingList,
        budgetHistory: [entry, ...prev.budgetHistory],
      };
    });
    setActiveTab("budget");
    showUndoToast(`${formatCAD(entry.totalSpent)} ajoutés à ton budget`, () =>
      updateProfile((prev) => {
        const lists = restoreListItems(prev.shoppingLists ?? [], listId, before);
        return {
          ...prev,
          shoppingLists: lists,
          shoppingList: lists.find((l) => l.id === prev.activeListId)?.items ?? prev.shoppingList,
          budgetHistory: prev.budgetHistory.filter((e) => e.id !== entry.id),
        };
      })
    );
  };

  /** Une épicerie retirée de Budget peut revenir à sa place pendant quelques secondes. */
  const handleDeleteTripWithUndo = (id: string) => {
    const before = profile.budgetHistory;
    const entry = before.find((e) => e.id === id);
    if (!entry) return;
    updateProfile((prev) => ({ ...prev, budgetHistory: prev.budgetHistory.filter((e) => e.id !== id) }));
    showUndoToast(`${formatCAD(entry.totalSpent)} retirés de ton budget`, () =>
      updateProfile((prev) => {
        if (prev.budgetHistory.some((e) => e.id === id)) return prev;
        const history = [...prev.budgetHistory];
        history.splice(Math.min(before.indexOf(entry), history.length), 0, entry);
        return { ...prev, budgetHistory: history };
      })
    );
  };

  const addWalletCard = (card: LoyaltyWalletCard) =>
    updateProfile((prev) => ({ ...prev, loyaltyWallet: [card, ...(prev.loyaltyWallet ?? [])] }));

  /** Une carte retirée peut revenir à sa place pendant quelques secondes. */
  const handleDeleteCardWithUndo = (id: string) => {
    const before = profile.loyaltyWallet ?? [];
    const card = before.find((c) => c.id === id);
    if (!card) return;
    updateProfile((prev) => ({ ...prev, loyaltyWallet: (prev.loyaltyWallet ?? []).filter((c) => c.id !== id) }));
    showUndoToast(`Carte « ${card.label} » retirée`, () =>
      updateProfile((prev) => {
        const wallet = [...(prev.loyaltyWallet ?? [])];
        if (wallet.some((c) => c.id === id)) return prev;
        wallet.splice(Math.min(before.indexOf(card), wallet.length), 0, card);
        return { ...prev, loyaltyWallet: wallet };
      })
    );
  };

  /** Un produit scanné qui n'est dans aucune circulaire : il va quand même dans la liste. */
  const addScannedProduct = (scanned: UnpricedScannedProductInput) => {
    updateActiveListItems((items) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: scanned.name,
        // Une marque n'est pas un magasin : sans ça, « Kraft » devenait un arrêt du trajet.
        merchant: MANUAL_MERCHANT,
        flyerId: null,
        flyerItemId: null,
        price: null,
        originalPrice: null,
        unitBadge: null,
        quantity: 1,
        aisle: scanned.aisle,
        checked: false,
        isPriceMatch: false,
        priceMatchTargetStore: null,
        cutoutImageUrl: scanned.imageUrl,
        validFrom: null,
        validTo: null,
        saleStory: null,
        notes: `Code-barres : ${scanned.barcode}`,
        createdAt: new Date().toISOString(),
      },
      ...items,
    ]);
    showToast(`Ajouté sans prix à « ${activeList.name} »`);
  };

  /* ---------- Réglages : gestes communs aux deux fenêtres (Vitrine et les autres styles) ---------- */

  const updateAppearance = (patch: Partial<UserAppearanceSettings>) => {
    updateProfile((prev) => ({
      ...prev,
      appearance: normalizeAppearance({
        ...normalizeAppearance(prev.appearance),
        ...patch,
      }),
    }));
    if (patch.sidebarPosition === "hidden") {
      setShowDesktopDrawer(false);
    } else if (patch.sidebarPosition === "left" || patch.sidebarPosition === "right") {
      setShowDesktopDrawer(true);
    }
  };

  const changePostalCode = (code: string) => {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(clean)) {
      updateProfile((prev) => ({ ...prev, postalCode: clean }));
      setSelectedFlyer(null);
      setPendingFlyerId(null);
      setSplitViewActive(false);
      showToast(`Code postal mis à jour : ${clean}`);
    } else {
      showToast("Format invalide (exemple : H2X1Y4)");
    }
  };

  const linkSyncCode = async (code: string) => {
    try {
      const res = await fetch(`/api/profile?code=${encodeURIComponent(code)}`);
      if (!res.ok) {
        return { ok: false, message: "Code introuvable sur le serveur." };
      }
      const data = (await res.json()) as { exists: boolean; profile?: UserProfileState };
      if (data.exists && data.profile) {
        const merged = {
          ...mergeProfileDefaults(data.profile),
          syncLinkedAt: new Date().toISOString(),
        };
        serverBaseUpdatedAtRef.current = data.profile.updatedAt;
        profileRef.current = merged;
        lastFlushedUpdatedAtRef.current = merged.updatedAt;
        cloudSyncReadyRef.current = true;
        setProfile(merged);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        const lists = (merged.shoppingLists ?? []).length;
        return { ok: true, message: `Synchronisé ! ${lists} ${lists > 1 ? "listes chargées" : "liste chargée"}.` };
      }
      return { ok: false, message: "Profil introuvable." };
    } catch {
      return { ok: false, message: "Erreur de connexion au serveur." };
    }
  };

  const importProfile = (raw: Partial<UserProfileState>) => {
    if (!raw || typeof raw !== "object") {
      return { ok: false, message: "Format de sauvegarde invalide." };
    }
    const merged = mergeProfileDefaults({
      ...raw,
      syncCode: profile.syncCode,
      updatedAt: new Date().toISOString(),
    });
    commitProfileImmediately(() => merged, { forceOverwrite: true });
    showToast("Sauvegarde restaurée avec succès !");
    return {
      ok: true,
      message: `Restauré : ${(merged.shoppingLists ?? []).length} liste(s), ${(merged.loyaltyWallet ?? []).length} carte(s), thème appliqué.`,
    };
  };

  const updateAiAccess = async (nextAi: AiAccessConfig) => {
    // Audit 16 déc. (3.1) : rotation de clé = l'ANCIENNE clé sert de preuve au serveur.
    const previousAiKey = profileRef.current.aiAccess?.apiKey;
    const nextProfile: UserProfileState = {
      ...profileRef.current,
      aiAccess: nextAi,
      updatedAt: new Date().toISOString(),
    };
    cloudSyncReadyRef.current = true;
    profileRef.current = nextProfile;
    lastFlushedUpdatedAtRef.current = nextProfile.updatedAt;
    setProfile(nextProfile);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProfile));
    } catch {
      // ignore quota errors
    }
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(previousAiKey && !isMaskedAiApiKey(previousAiKey)
            ? { "X-Profile-Proof": previousAiKey }
            : {}),
        },
        body: JSON.stringify({
          ...nextProfile,
          clientUpdatedAt: serverBaseUpdatedAtRef.current ?? nextProfile.updatedAt,
          ...(previousAiKey && !isMaskedAiApiKey(previousAiKey)
            ? { previousAiKey }
            : {}),
        }),
      });
      if (!res.ok) {
        showToast("Clé IA enregistrée localement (erreur synchro serveur)");
        return { ok: false, message: "Erreur de synchronisation Cloud." };
      }
      const data = (await res.json()) as { profile?: UserProfileState };
      if (data?.profile?.updatedAt) {
        serverBaseUpdatedAtRef.current = data.profile.updatedAt;
      }
      showToast(
        nextAi.enabled
          ? nextAi.allowWrite
            ? "Connexion IA active (lecture + écriture) !"
            : "Connexion IA en lecture seule"
          : "Connexion IA désactivée"
      );
      return { ok: true };
    } catch {
      return { ok: false, message: "Impossible de joindre le serveur." };
    }
  };

  /** La preuve d'un article de la liste ; Vitrine peut ensuite passer aux autres preuves. */
  const openListProof = (item: ShoppingListItem) =>
    setPriceMatchProof({
      name: item.name,
      merchant: item.merchant,
      price: item.price,
      priceDisplay: item.priceDisplay ?? (item.price !== null ? formatCAD(item.price) : "Voir la circulaire"),
      cutoutImageUrl: item.cutoutImageUrl,
      validFrom: item.validFrom,
      validTo: item.validTo,
      saleStory: item.saleStory,
      unitBadge: item.unitBadge,
      listItemId: item.id,
    });

  /** Planificateur : tout le panier d'un coup. Les articles sans offre deviennent des rappels sans prix. */
  const handleAddPlanToList = (picks: Array<{ item: FlyerItem; isPriceMatch: boolean }>, reminders: string[] = []) => {
    const already = new Set(activeList.items.map((i) => i.flyerItemId));
    const names = new Set(activeList.items.map((i) => i.name.trim().toLowerCase()));
    const newPicks = picks.filter((p) => !already.has(p.item.id));
    const newReminders = reminders.filter((n) => !names.has(n.trim().toLowerCase()));
    if (newPicks.length + newReminders.length === 0) {
      showToast(`Tout est déjà dans « ${activeList.name} ».`);
      return;
    }
    updateActiveListItems((items, prev) => [
      ...newPicks.map((p) =>
        buildShoppingEntry(p.item, p.isPriceMatch, prev.priceMatchStore, normalizeAppearance(prev.appearance).weightUnit)
      ),
      ...newReminders.map((name) => buildManualEntry(name, classifyAisle(name))),
      ...items,
    ]);
    const added = newPicks.length + newReminders.length;
    showToast(added > 1 ? `${added} articles ajoutés à « ${activeList.name} ».` : `1 article ajouté à « ${activeList.name} ».`);
  };
  const plannerProps = {
    postalCode: profile.postalCode,
    priceMatchStore: profile.priceMatchStore,
    weightUnit: appearance.weightUnit,
    staples: profile.staples,
    loyaltyCards: profile.loyaltyCards,
    halalPreference: profile.halalPreference,
    onUpdateStaples: (next: StapleItem[]) => updateProfile((prev) => ({ ...prev, staples: next })),
    onToggleLoyaltyCard: (card: LoyaltyProgram) =>
      updateProfile((prev) => ({
        ...prev,
        loyaltyCards: prev.loyaltyCards.includes(card)
          ? prev.loyaltyCards.filter((c) => c !== card)
          : [...prev.loyaltyCards, card],
      })),
    onToggleHalalPreference: () => updateProfile((prev) => ({ ...prev, halalPreference: !prev.halalPreference })),
    onSelectItem: (it: FlyerItem) => setSelectedItem(it),
    onAddToList: handleAddToList,
  };

  const containerMaxWidth = getContainerMaxWidthClass(appearance.containerWidth);
  const densityGapClass =
    appearance.density === "compact"
      ? "gap-3.5"
      : appearance.density === "comfortable"
        ? "gap-6"
        : "gap-5";
  const densityStackClass =
    appearance.density === "compact"
      ? "space-y-3.5"
      : appearance.density === "comfortable"
        ? "space-y-6"
        : "space-y-5";

  const isLiquidGlass = appearance.designStyle === "liquid_glass";
  const isFreshMarket = appearance.designStyle === "fresh_market";
  const isVitrine = appearance.designStyle === "vitrine";
  const ProductSheet = isVitrine ? VitrineProduct : ProductModal;
  const QuickLook = isVitrine ? VitrineQuickLook : OfferQuickLook;
  const Reader = isVitrine ? VitrineReader : FlyerViewer;
  const Favorites: ComponentType<FavoritesViewProps> = isVitrine ? VitrineFavorites : FavoritesView;

  // Accueil : mêmes gestes pour la grille classique et pour l'accueil Vitrine.
  const openFlyerFromHome = (f: FlyerSummary) => {
    setSelectedFlyer(f);
    setPendingFlyerId(f.id);
  };
  /** Ouvre la circulaire d'un magasin depuis Aubaines ou Recherche ; la fermer y ramène. */
  const openFlyerFromTab = (f: FlyerSummary) => {
    const origin = captureReturnPoint();
    setSplitViewActive(false);
    openFlyerFromHome(f);
    setActiveTab("circulaires");
    setReturnPoint(origin);
  };
  const compareFromSearch = (query: string) => {
    setCompareQuery(query);
    setCompareResetNonce((n) => n + 1);
    navigateToTab("comparer");
  };
  const goFromSearch = (page: DestinationId) => {
    if (page === "cartes") setWalletOpen(true);
    else if (page === "scanner") setScannerOpen(true);
    else if (page === "reglages") openSettings("theme");
    else if (page === "secteur") openSettings("sync");
    else if (page === "aide") setHelpOpen(true);
    else navigateToTab(page);
  };
  const openPromosAisle = (aspect: PromosAspectTab) => {
    setPromosInitialAspect(aspect);
    setPromosAspectNonce((n) => n + 1);
    navigateToTab("promos");
  };
  const openSplitFromHome = () => {
    const first = flyers[0] ?? null;
    setSplitLeftFlyer(first);
    setPendingFlyerId(first?.id ?? null);
    setSplitViewActive(true);
  };
  /** Bouton rond des cartes Vitrine : un toucher ajoute, un deuxième retire. */
  const toggleInList = (it: FlyerItem, options?: { isPriceMatch?: boolean }) => {
    if (isInList(it.id)) handleRemoveFromListByFlyerItemId(it.id);
    else handleAddToList(it, options);
  };
  const toggleComparableInList = (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => {
    if (isInList(offer.id)) handleRemoveFromListByFlyerItemId(offer.id);
    else handleAddComparableToList(offer, options);
  };

  const goHome = () => {
    setMobileMoreOpen(false);
    setSelectedFlyer(null);
    setPendingFlyerId(null);
    setSplitViewActive(false);
    setActiveTab("circulaires");
  };

  /** Lecteur Vitrine (une ou deux circulaires) : tout l'écran, les menus du site n'existent plus derrière. */
  const readerFillsScreen = isVitrine && (isFlyerViewerOpen || (activeTab === "circulaires" && splitViewActive));

  // Vitrine : « / » ou Ctrl+K (Cmd+K sur Mac) ouvre la Recherche de partout, sauf dans un champ,
  // dans une fenêtre ouverte ou dans le lecteur (où « / » cherche déjà dans la circulaire).
  useEffect(() => {
    if (!isVitrine || readerFillsScreen) return;
    const onKey = (e: KeyboardEvent) => {
      const combo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey;
      if ((!combo && !slash) || e.defaultPrevented || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (slash && (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? ""))) return;
      if (document.querySelector("dialog[open], [role='dialog'], [aria-modal='true']")) return;
      e.preventDefault();
      openSearch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVitrine, readerFillsScreen, openSearch]);

  const vitrineNavProps: VitrineNavProps = {
    activeTab,
    onNavigate: navigateToTab,
    onHome: goHome,
    onSearch: openSearch,
    searchPreloadProps,
    onOpenWallet: () => setWalletOpen(true),
    onOpenScanner: () => setScannerOpen(true),
    onOpenSettings: () => openSettings("theme"),
    onOpenSector: () => openSettings("sync"),
    onOpenHelp: () => setHelpOpen(true),
    settingsPreloadProps,
    postalCode: profile.postalCode,
    synced: Boolean(profile.syncLinkedAt),
    listUnchecked: listMetrics.unchecked,
    listTitle: listCounterTitle(activeList.name, listMetrics.unchecked, listMetrics.itemCount),
    favoritesCount: profile.favoriteProducts.length,
    cardsCount: (profile.loyaltyWallet ?? []).length,
    sidePanel:
      !isFlyerViewerOpen && !splitViewActive && tabHasListDrawer(activeTab)
        ? { open: showDesktopDrawer, onToggle: () => setShowDesktopDrawer((v) => !v) }
        : null,
    moreOpen: mobileMoreOpen,
    onToggleMore: setMobileMoreOpen,
  };

  return (
    <div
      className={`min-h-screen flex flex-col ${
        isVitrine ? (readerFillsScreen ? "vt-page-reader" : "") : isLiquidGlass ? "pb-24 lg:pb-6" : "pb-20 md:pb-6"
      }`}
    >
      {/* Top Navigation Header (hidden on desktop for Verre Liquide which uses the frosted left sidebar;
          absent de Vitrine, qui a son propre menu à gauche et sa barre flottante) */}
      {!isVitrine && (
      <header
        className={`sticky top-0 z-30 ${
          isLiquidGlass
            ? "lg:hidden qc-liquid-glass border-x-0 border-t-0"
            : isFreshMarket
              ? "border-b border-[#E5DFD3] bg-white/95 backdrop-blur-sm shadow-[0_1px_10px_rgba(23,35,29,0.045)]"
              : "border-b border-[#E5DFD3] bg-white/95 backdrop-blur-sm"
        }`}
      >
        <div
          className={`mx-auto ${containerMaxWidth} px-3 sm:px-5 h-15 flex items-center justify-between gap-2.5`}
        >
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setSelectedFlyer(null);
              setPendingFlyerId(null);
              setSplitViewActive(false);
              setActiveTab("circulaires");
            }}
            className="flex items-center gap-2.5 cursor-pointer shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="CirculaireQC"
              className={`h-9 w-9 shadow-xs border border-[#114B3C]/15 ${
                isFreshMarket || isLiquidGlass ? "rounded-full" : "rounded-xl"
              }`}
            />
            {/* Sous 390 px, le mot « CirculaireQC » + les 4 boutons de droite (378 px) débordaient de
                l'écran et coupaient le bouton Réglages : on garde l'icône seule (son alt nomme l'appli). */}
            <div className="text-left hidden min-[390px]:block">
              <div className="font-extrabold text-base tracking-tight text-[#114B3C] leading-none whitespace-nowrap">
                Circulaire<span className="text-[#D94E28]">QC</span>
              </div>
              <div className="text-[10px] font-medium text-[#7F8782] hidden 2xl:block mt-0.5 whitespace-nowrap">
                Circulaires & Aubaines du Québec
              </div>
            </div>
          </button>

          {/* Desktop Primary Nav Tabs (Épuré = 5 tabs incl. Favoris + Plus ▾ dropdown | Complet = all 7 tabs) */}
          {(() => {
            const isEpure = appearance.uiMode === "epure";
            const primaryTabs: Array<{ id: NavTab; label: string; icon: typeof BookOpen }> = isEpure
              ? [
                  { id: "circulaires", label: "Circulaires", icon: BookOpen },
                  { id: "promos", label: "Aubaines", icon: Flame },
                  { id: "favoris", label: "Favoris", icon: Star },
                  { id: "comparer", label: "Comparer", icon: Scale },
                  { id: "liste", label: "Ma liste", icon: ShoppingBasket },
                ]
              : [
                  { id: "circulaires", label: "Circulaires", icon: BookOpen },
                  { id: "promos", label: "Aubaines", icon: Flame },
                  { id: "favoris", label: "Favoris", icon: Star },
                  { id: "comparer", label: "Comparer", icon: Scale },
                  { id: "planificateur", label: "Planificateur", icon: Sparkles },
                  { id: "liste", label: "Mes Listes", icon: ShoppingBasket },
                  { id: "budget", label: "Budget", icon: PiggyBank },
                ];

            const secondaryTabMeta: Partial<
              Record<NavTab, { label: string; icon: typeof BookOpen }>
            > = {
              planificateur: { label: "Planificateur", icon: Sparkles },
              budget: { label: "Budget", icon: PiggyBank },
            };
            const activeSecondary = isEpure ? secondaryTabMeta[activeTab] : undefined;
            const ActiveSecondaryIcon = activeSecondary?.icon ?? MoreHorizontal;

            return (
              <nav
                className={`hidden lg:flex items-center gap-1 p-1 border border-[#E5DFD3] shrink-0 ${
                  isFreshMarket ? "rounded-full bg-[#F4F1EA] px-1.5" : "rounded-xl bg-[#F4F1EA]"
                }`}
              >
                {primaryTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => navigateToTab(tab.id)}
                      aria-current={active ? "page" : undefined}
                      title={tab.label}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        isFreshMarket ? "rounded-full" : "rounded-lg"
                      } ${
                        active
                          ? "bg-[#114B3C] text-white shadow-xs"
                          : "text-[#535C57] hover:text-[#181C1A] hover:bg-white/80"
                      }`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          tab.id === "promos" && !active
                            ? "text-[#D94E28]"
                            : tab.id === "favoris" && !active
                              ? "text-[#B87A14]"
                              : ""
                        }`}
                      />
                      {/* Mode Complet : 7 onglets écrits + boutons de droite dépassaient de l'écran sous 1440 px
                          (Réglages coupé à 1280, tout le côté droit à 1024). Sous 1440 px, seul l'onglet actif
                          garde son nom écrit ; les autres gardent leur icône, et leur nom reste lu (sr-only) et en
                          infobulle. */}
                      <span className={!isEpure && !active ? "sr-only min-[1440px]:not-sr-only" : undefined}>
                        {tab.label}
                      </span>
                      {tab.id === "favoris" && profile.favoriteProducts.length > 0 && (
                        <span
                          className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                            active ? "bg-[#B87A14] text-white" : "bg-[#FDF4E3] text-[#8F5D0B]"
                          }`}
                          title={`${profile.favoriteProducts.length} produit(s) suivi(s) dans Mes Favoris`}
                        >
                          {profile.favoriteProducts.length}
                        </span>
                      )}
                      {tab.id === "liste" && listMetrics.unchecked > 0 && (
                        <span
                          className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                            active ? "bg-[#D94E28] text-white" : "bg-[#114B3C] text-white"
                          }`}
                          title={listCounterTitle(activeList.name, listMetrics.unchecked, listMetrics.itemCount)}
                          aria-label={listCounterTitle(activeList.name, listMetrics.unchecked, listMetrics.itemCount)}
                        >
                          {listMetrics.unchecked}
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Audit 16 déc. 2026 (4.D1) : bouton « Guide & aide » présent dans les DEUX modes
                    de barre (avant : aucune porte d'aide nulle part). */}
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  title="Guide & aide (FAQ et signalement)"
                  aria-label="Guide et aide"
                  className="inline-flex items-center justify-center rounded-lg px-2 py-1.5 text-[#535C57] hover:text-[#181C1A] hover:bg-white/80 transition cursor-pointer"
                >
                  <LifeBuoy className="h-3.5 w-3.5" />
                </button>

                {/* Audit déc. 2026 (§9.5) : le Mode Complet avait un bouton d'entrée (menu Plus) mais aucun
                    bouton visible de sortie (seulement Réglages > Disposition). */}
                {!isEpure && (
                  <button
                    type="button"
                    onClick={() => {
                      updateProfile((prev) => ({
                        ...prev,
                        appearance: normalizeAppearance({
                          ...normalizeAppearance(prev.appearance),
                          uiMode: "epure",
                        }),
                      }));
                      showToast("Barre allégée activée (Planificateur et Budget dans le menu Plus)");
                    }}
                    title="Revenir à la barre allégée (5 onglets + menu Plus)"
                    aria-label="Revenir à la barre allégée"
                    className="inline-flex items-center justify-center rounded-lg px-2 py-1.5 text-[#535C57] hover:text-[#181C1A] hover:bg-white/80 transition cursor-pointer"
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                  </button>
                )}

                {isEpure && (
                  <div className="relative" ref={moreMenuRef}>
                    <button
                      type="button"
                      onClick={() => setMoreMenuOpen((v) => !v)}
                      aria-expanded={moreMenuOpen}
                      aria-haspopup="menu"
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        isFreshMarket ? "rounded-full" : "rounded-lg"
                      } ${
                        activeSecondary || moreMenuOpen
                          ? "bg-[#114B3C] text-white shadow-xs"
                          : "text-[#535C57] hover:text-[#181C1A] hover:bg-white/80"
                      }`}
                    >
                      <ActiveSecondaryIcon className="h-3.5 w-3.5 shrink-0" />
                      <span>{activeSecondary ? activeSecondary.label : "Plus"}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          moreMenuOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {moreMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 mt-2 w-64 rounded-2xl border border-[#E5DFD3] bg-white p-2 shadow-xl z-50 space-y-1.5"
                      >
                        <div className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                          Planifier &amp; suivre
                        </div>
                        {(
                          [
                            {
                              id: "planificateur",
                              label: "Planificateur panier",
                              desc: "Simule le meilleur itinéraire d'épicerie",
                              icon: Sparkles,
                            },
                            {
                              id: "budget",
                              label: "Budget & économies",
                              desc: "Suivi des paniers et rabais cumulés",
                              icon: PiggyBank,
                            },
                          ] as Array<{
                            id: NavTab;
                            label: string;
                            desc: string;
                            icon: typeof Sparkles;
                          }>
                        ).map((item) => {
                          const Icon = item.icon;
                          const isCurrent = activeTab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              onClick={() => navigateToTab(item.id)}
                              className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                                isCurrent
                                  ? "bg-[#E6F2EE] text-[#114B3C]"
                                  : "hover:bg-[#FAF8F4] text-[#181C1A]"
                              }`}
                            >
                              <div
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                  isCurrent
                                    ? "bg-[#114B3C] text-white"
                                    : "bg-[#F4F1EA] text-[#114B3C]"
                                }`}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold truncate">{item.label}</div>
                                <div className="text-[10px] text-[#535C57] truncate">
                                  {item.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}

                        <div className="border-t border-[#EFEAE0] pt-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                          Outils en magasin
                        </div>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setWalletOpen(true);
                          }}
                          className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-[#FAF8F4] transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F1EA] text-[#114B3C]">
                              <CreditCard className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-[#181C1A]">
                                Cartes de fidélité
                              </div>
                              <div className="text-[10px] text-[#535C57]">
                                PC Optimum, Scène+, Moi…
                              </div>
                            </div>
                          </div>
                          {(profile.loyaltyWallet ?? []).length > 0 && (
                            <span className="rounded-full bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-mono font-bold text-white">
                              {(profile.loyaltyWallet ?? []).length}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setScannerOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#FAF8F4] transition cursor-pointer"
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F1EA] text-[#114B3C]">
                            <ScanBarcode className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[#181C1A]">
                              Scanner code-barres
                            </div>
                            <div className="text-[10px] text-[#535C57]">
                              Comparer un article en rayon
                            </div>
                          </div>
                        </button>

                        {/* Audit 16 déc. 2026 (4.D1) : section d'aide constante du menu Plus. */}
                        <div className="border-t border-[#EFEAE0] pt-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                          Guide &amp; aide
                        </div>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setHelpOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#FAF8F4] transition cursor-pointer"
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F1EA] text-[#114B3C]">
                            <LifeBuoy className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[#181C1A]">Guide &amp; aide / FAQ</div>
                            <div className="text-[10px] text-[#535C57]">
                              Comment ça marche, badge Halal, semaine prochaine…
                            </div>
                          </div>
                        </button>

                        <a
                          href="https://github.com/mizou5532/circulaireQC/issues"
                          target="_blank"
                          rel="noreferrer"
                          role="menuitem"
                          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#FAF8F4] transition cursor-pointer"
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F1EA] text-[#114B3C]">
                            <BookOpen className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[#181C1A]">Signaler un problème</div>
                            <div className="text-[10px] text-[#535C57]">
                              Un prix faux, un bogue, une idée…
                            </div>
                          </div>
                        </a>

                        <div className="border-t border-[#EFEAE0] pt-1.5 px-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              updateProfile((prev) => ({
                                ...prev,
                                appearance: normalizeAppearance({
                                  ...normalizeAppearance(prev.appearance),
                                  uiMode: "complet",
                                }),
                              }));
                              showToast("Mode Complet activé (tous les onglets visibles)");
                            }}
                            className="w-full rounded-lg px-2 py-1.5 text-center text-[11px] font-semibold text-[#535C57] hover:bg-[#F4F1EA] hover:text-[#114B3C] cursor-pointer"
                          >
                            Passer à la barre complète (7 onglets)
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </nav>
            );
          })()}

          {/* Right Controls (Ultra-clean in Épuré; exposes Cartes + Scanner directly in Complet or on mobile) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setWalletOpen(true)}
              className={`${
                appearance.uiMode === "epure" ? "inline-flex lg:hidden" : "inline-flex"
              } items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer`}
              title="Portefeuille de cartes de fidélité (code-barres plein écran à la caisse)"
            >
              <CreditCard className="h-4 w-4 text-[#114B3C] shrink-0" />
              <span className="hidden sm:inline lg:hidden 2xl:inline">Cartes</span>
              {(profile.loyaltyWallet ?? []).length > 0 && (
                <span className="rounded-full bg-[#114B3C] px-1.5 text-[10px] font-mono text-white">
                  {(profile.loyaltyWallet ?? []).length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className={`${
                appearance.uiMode === "epure" ? "inline-flex lg:hidden" : "inline-flex"
              } items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:border-[#114B3C] cursor-pointer`}
              title="Scanner un code-barres (mode En magasin)"
            >
              <ScanBarcode className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline lg:hidden 2xl:inline">Scanner</span>
            </button>

            <button
              type="button"
              {...settingsPreloadProps}
              onClick={() => openSettings("sync")}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] transition cursor-pointer"
              title="Code postal, synchro QR téléphone, famille temps réel et Supabase"
            >
              <MapPin className="h-3.5 w-3.5 text-[#114B3C] shrink-0" />
              <span className="font-mono">{profile.postalCode}</span>
              <span className="hidden sm:inline text-[#CFC6B5]">|</span>
              <Cloud className="h-3.5 w-3.5 text-[#114B3C] hidden sm:block shrink-0" />
              {profile.familySyncEnabled && (
                <span
                  className="h-2 w-2 rounded-full bg-[#1C9E63] hidden sm:inline-block shrink-0"
                  title="Synchro famille temps réel active"
                />
              )}
            </button>

            {!isFlyerViewerOpen && (
              <button
                type="button"
                onClick={() =>
                  headerListButtonAction(activeTab) === "toggle-drawer"
                    ? setShowDesktopDrawer((v) => !v)
                    : navigateToTab("liste")
                }
                aria-current={activeTab === "liste" ? "page" : undefined}
                className="hidden xl:inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                title={
                  headerListButtonAction(activeTab) === "toggle-drawer"
                    ? "Afficher/masquer le panneau Mes Listes"
                    : "Ouvrir Ma liste"
                }
              >
                {headerListButtonAction(activeTab) === "go-to-list" ? (
                  <PanelRightOpen className="h-4 w-4 shrink-0" />
                ) : showDesktopDrawer ? (
                  <PanelRightClose className="h-4 w-4 shrink-0" />
                ) : (
                  <PanelRightOpen className="h-4 w-4 shrink-0" />
                )}
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: activeList.color }}
                  />
                  <span className="hidden 2xl:inline max-w-[110px] truncate">
                    {activeList.name}
                  </span>
                  <span className="2xl:hidden">Liste</span>
                  <span
                    className="font-mono"
                    title={listCounterTitle(activeList.name, listMetrics.unchecked, listMetrics.itemCount)}
                  >
                    {listMetrics.unchecked}/{listMetrics.itemCount}
                  </span>
                </span>
              </button>
            )}

            {/* Compact Settings Icon Button */}
            <button
              type="button"
              {...settingsPreloadProps}
              onClick={() => openSettings("theme")}
              className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer shrink-0"
              aria-label="Ouvrir les réglages"
              title="Réglages : thème, couleurs, disposition et préférences"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>
      )}

      {/* Desktop Spatial Frame (for Verre Liquide: floating frosted left sidebar + fluid main workspace) */}
      <div
        className={
          isVitrine
            ? `vt-shell ${containerMaxWidth}`
            : isLiquidGlass
            ? `flex-1 flex flex-col lg:flex-row lg:items-start lg:mx-auto lg:w-full ${containerMaxWidth} lg:gap-4 lg:px-4 lg:pt-3.5`
            : "flex-1 flex flex-col"
        }
      >
        {isVitrine && !readerFillsScreen && <VitrineSideNav {...vitrineNavProps} />}
        {isLiquidGlass && (
          <aside
            aria-label="Navigation principale"
            data-testid="liquid-glass-sidebar"
            className="hidden lg:flex flex-col justify-between w-[224px] shrink-0 sticky top-3.5 h-[calc(100vh-1.75rem)] rounded-[22px] qc-liquid-glass p-3.5 overflow-y-auto"
          >
            <div className="space-y-4">
              {/* Brand & Postal Code */}
              <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFlyer(null);
                    setPendingFlyerId(null);
                    setSplitViewActive(false);
                    setActiveTab("circulaires");
                  }}
                  className="flex items-center gap-2.5 cursor-pointer min-w-0"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/icons/icon-192.png"
                    alt="CirculaireQC"
                    className="h-8 w-8 rounded-full shadow-xs border border-[#114B3C]/15 shrink-0"
                  />
                  <div className="text-left min-w-0">
                    <div className="font-extrabold text-sm tracking-tight text-[#114B3C] leading-none truncate">
                      Circulaire<span className="text-[#D94E28]">QC</span>
                    </div>
                    <div className="text-[10px] font-mono text-[#7F8782] mt-0.5">
                      {profile.postalCode}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  {...settingsPreloadProps}
              onClick={() => openSettings("sync")}
                  title="Code postal & synchro"
                  aria-label="Code postal et synchronisation"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF8F4] text-[#535C57] hover:text-[#114B3C] transition cursor-pointer shrink-0"
                >
                  <MapPin className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Vertical Pill Navigation */}
              <nav className="space-y-1" aria-label="Onglets principaux">
                {(
                  [
                    { id: "circulaires", label: "Circulaires", icon: BookOpen },
                    { id: "promos", label: "Aubaines", icon: Flame },
                    { id: "favoris", label: "Favoris", icon: Star },
                    { id: "comparer", label: "Comparer", icon: Scale },
                    { id: "liste", label: "Ma liste", icon: ShoppingBasket },
                    { id: "planificateur", label: "Planificateur", icon: Sparkles },
                    { id: "budget", label: "Budget", icon: PiggyBank },
                  ] as Array<{ id: NavTab; label: string; icon: typeof BookOpen }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => navigateToTab(tab.id)}
                      aria-current={active ? "page" : undefined}
                      className={`w-full flex items-center justify-between gap-2 rounded-full px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        active
                          ? "bg-[#114B3C] text-white shadow-xs"
                          : "text-[#535C57] hover:bg-[#FAF8F4] hover:text-[#181C1A]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0 truncate">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </span>
                      {tab.id === "favoris" && profile.favoriteProducts.length > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${
                            active ? "bg-white/20 text-white" : "bg-[#FDF4E3] text-[#8F5D0B]"
                          }`}
                        >
                          {profile.favoriteProducts.length}
                        </span>
                      )}
                      {tab.id === "liste" && listMetrics.unchecked > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${
                            active ? "bg-white/20 text-white" : "bg-[#114B3C] text-white"
                          }`}
                        >
                          {listMetrics.unchecked}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Quick Tools */}
              <div className="pt-2 border-t border-[#E5DFD3] space-y-1">
                <button
                  type="button"
                  onClick={() => setWalletOpen(true)}
                  className="w-full flex items-center justify-between gap-2 rounded-full px-3 py-2 text-xs font-semibold text-[#535C57] hover:bg-[#FAF8F4] hover:text-[#181C1A] transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <CreditCard className="h-4 w-4 text-[#114B3C]" />
                    <span>Cartes fidélité</span>
                  </span>
                  {(profile.loyaltyWallet ?? []).length > 0 && (
                    <span className="rounded-full bg-[#E6F2EE] text-[#114B3C] px-1.5 py-0.5 text-[10px] font-mono font-bold">
                      {(profile.loyaltyWallet ?? []).length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="w-full flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-semibold text-[#535C57] hover:bg-[#FAF8F4] hover:text-[#181C1A] transition cursor-pointer"
                >
                  <ScanBarcode className="h-4 w-4 text-[#114B3C]" />
                  <span>Scanner code-barres</span>
                </button>
                <button
                  type="button"
                  {...settingsPreloadProps}
              onClick={() => openSettings("theme")}
                  className="w-full flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-semibold text-[#535C57] hover:bg-[#FAF8F4] hover:text-[#181C1A] transition cursor-pointer"
                >
                  <Settings className="h-4 w-4 text-[#114B3C]" />
                  <span>Réglages &amp; design</span>
                </button>
              </div>
            </div>

            {/* Bottom Sync & Drawer Status Pill */}
            <div className="mt-4 space-y-2">
              {!isFlyerViewerOpen &&
                (activeTab === "circulaires" ||
                  activeTab === "promos" ||
                  activeTab === "comparer" ||
                  activeTab === "planificateur") && (
                  <button
                    type="button"
                    onClick={() => setShowDesktopDrawer((v) => !v)}
                    className="hidden min-[1440px]:flex w-full items-center justify-between gap-2 rounded-full border border-[#E5DFD3] bg-white px-3 py-1.5 text-[11px] font-bold text-[#114B3C] hover:bg-[#F3FAF7] transition cursor-pointer"
                    title="Afficher/masquer le panneau Mes Listes"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      {showDesktopDrawer ? (
                        <PanelRightClose className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <PanelRightOpen className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {showDesktopDrawer ? "Masquer la liste" : "Afficher la liste"}
                      </span>
                    </span>
                    <span className="font-mono shrink-0">
                      {listMetrics.unchecked}/{listMetrics.itemCount}
                    </span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => navigateToTab("liste")}
                className="w-full text-left rounded-2xl bg-[#FAF8F4] border border-[#E5DFD3] hover:border-[#114B3C] p-3 space-y-1 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-[#181C1A]">
                  <span className="inline-flex items-center gap-1.5">
                    <Cloud className="h-3.5 w-3.5 text-[#114B3C]" />
                    {profile.syncLinkedAt ? "Synchro à jour" : "Profil prêt"}
                  </span>
                  {profile.familySyncEnabled && (
                    <span className="h-2 w-2 rounded-full bg-[#1C9E63]" aria-hidden="true" />
                  )}
                </div>
                <div className="text-[10px] text-[#7F8782] truncate">
                  {activeList.name} · {listMetrics.unchecked}/{listMetrics.itemCount}
                </div>
              </button>
            </div>
          </aside>
        )}

        {/* Main Content + Desktop Persistent Shopping List Sidebar */}
        <main
          className={
            isVitrine
              ? "vt-main"
              : isLiquidGlass
              ? "flex-1 min-w-0 w-full px-3 sm:px-5 lg:px-0 pt-4 sm:pt-5 lg:pt-1"
              : `mx-auto w-full ${containerMaxWidth} flex-1 px-3 sm:px-5 pt-4 sm:pt-5`
          }
        >
        <div
          className={`flex items-start ${densityGapClass} ${
            appearance.sidebarPosition === "left" ? "xl:flex-row-reverse" : ""
          }`}
        >
          <div className="flex-1 min-w-0">
            {/* PERF-3 : rien n'est monté avant la relecture du profil et des données de l'appareil
                (sinon chaque onglet partait chercher sur le réseau avec le profil par défaut). */}
            {hydrated && (
            <ErrorBoundary label="cet onglet" resetKey={activeTab}>
            {activeTab === "circulaires" &&
              (splitViewActive && isVitrine ? (
                <VitrineSplit
                  flyers={flyers}
                  initialLeftFlyer={effectiveSplitLeftFlyer}
                  favoriteMerchants={profile.favoriteMerchants}
                  postalCode={profile.postalCode}
                  weightUnit={appearance.weightUnit}
                  showExpiredOnFlyer={appearance.showExpiredOnFlyer}
                  shoppingListCount={listMetrics.unchecked}
                  isInList={isInList}
                  onClose={() => {
                    setSplitViewActive(false);
                    setPendingFlyerId(null);
                  }}
                  onSelectItem={setSelectedItem}
                  onAddToList={handleAddToList}
                  onRemoveFromListByFlyerItemId={handleRemoveFromListByFlyerItemId}
                  onOpenShoppingList={() => {
                    setSplitViewActive(false);
                    setSelectedFlyer(null);
                    setPendingFlyerId(null);
                    setActiveTab("liste");
                  }}
                />
              ) : splitViewActive ? (
                <SplitFlyerView
                  flyers={flyers}
                  initialLeftFlyer={effectiveSplitLeftFlyer}
                  favoriteMerchants={profile.favoriteMerchants}
                  postalCode={profile.postalCode}
                  isInList={isInList}
                  onClose={() => {
                    setSplitViewActive(false);
                    setPendingFlyerId(null);
                  }}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onAddToList={(it) => handleAddToList(it)}
                  onRemoveFromListByFlyerItemId={handleRemoveFromListByFlyerItemId}
                />
              ) : effectiveSelectedFlyer ? (
                <Reader
                  key={`${effectiveSelectedFlyer.id}:${
                    flyerFocus && flyerFocus.flyerId === effectiveSelectedFlyer.id
                      ? flyerFocus.nonce
                      : 0
                  }`}
                  flyer={effectiveSelectedFlyer}
                  initialFocus={
                    flyerFocus && flyerFocus.flyerId === effectiveSelectedFlyer.id
                      ? flyerFocus
                      : null
                  }
                  returnLabel={returnPoint?.label ?? null}
                  onReturn={returnPoint ? () => applyReturnPoint(returnPoint) : undefined}
                  onDismissReturn={() => setReturnPoint(null)}
                  onViewStateChange={handleFlyerViewStateChange}
                  onPeekOffers={(offers, index, reference, origin) =>
                    openQuickLook(offers, index, {
                      reference,
                      title: reference
                        ? `Ailleurs cette semaine · ${cleanProductTitle(reference.name) || reference.name}`
                        : "Ailleurs cette semaine",
                      origin: {
                        kind: "flyer",
                        flyerId: effectiveSelectedFlyer.id,
                        pageIdx: origin.pageIdx,
                        inspectItemId: origin.inspectItemId,
                        label: describeFlyerForReturn(effectiveSelectedFlyer.merchant, origin.pageIdx),
                        flyer: effectiveSelectedFlyer,
                      },
                    })
                  }
                  postalCode={profile.postalCode}
                  priceMatchStore={profile.priceMatchStore}
                  weightUnit={appearance.weightUnit}
                  isFavoriteMerchant={profile.favoriteMerchants.some(
                    (m) =>
                      m.merchantId === effectiveSelectedFlyer.merchantId ||
                      merchantCanonicalKey(m.merchantName) ===
                        merchantCanonicalKey(effectiveSelectedFlyer.merchant)
                  )}
                  isInList={isInList}
                  isWatched={isWatchedProduct}
                  defaultViewMode={appearance.defaultFlyerView}
                  defaultQuickCircle={appearance.defaultQuickCircle}
                  defaultShowHotspots={appearance.defaultShowHotspots}
                  defaultFullscreenBackdrop={appearance.defaultFullscreenBackdrop}
                  autoOpenInspector={appearance.autoOpenInspector}
                  defaultRailCollapsed={appearance.defaultRailCollapsed}
                  defaultRightDockOpen={appearance.defaultRightDockOpen}
                  showExpiredOnFlyer={appearance.showExpiredOnFlyer}
                  shoppingListNode={
                    <ShoppingListView
                      compact
                      priceMatchStore={profile.priceMatchStore}
                      weightUnit={appearance.weightUnit}
                      {...listHandlers}
                      onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
                    />
                  }
                  shoppingListCount={listMetrics.unchecked}
                  deviceNavPrefs={deviceNavPrefs}
                  onChangeDeviceNavPrefs={handleChangeDeviceNavPrefs}
                  onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                  onClose={() => {
                    if (returnPoint) {
                      applyReturnPoint(returnPoint);
                      return;
                    }
                    setSelectedFlyer(null);
                    setPendingFlyerId(null);
                    setFlyerFocus(null);
                  }}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onAddToList={handleAddToList}
                  onAddComparableToList={handleAddComparableToList}
                  onToggleWatch={handleToggleWatchProduct}
                  onRemoveFromListByFlyerItemId={handleRemoveFromListByFlyerItemId}
                  onOpenSplitView={(f) => {
                    setSplitLeftFlyer(f);
                    setPendingFlyerId(f.id);
                    setSplitViewActive(true);
                  }}
                  onOpenShoppingList={() => {
                    setSelectedFlyer(null);
                    setPendingFlyerId(null);
                    setActiveTab("liste");
                  }}
                />
              ) : (
                isVitrine ? (
                <VitrineHome
                  flyers={flyers}
                  loading={flyersLoading}
                  postalCode={profile.postalCode}
                  favoriteMerchants={profile.favoriteMerchants}
                  halalPreference={Boolean(profile.halalPreference)}
                  weightUnit={appearance.weightUnit}
                  gridStyle={appearance.flyerGridStyle}
                  showTopDeals={appearance.showTopDealsStrip}
                  showRecords={appearance.showRecordsStrip}
                  isInList={isInList}
                  onOpenFlyer={openFlyerFromHome}
                  onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                  onRefresh={() => loadFlyers(profile.postalCode, true)}
                  onSelectAisle={openPromosAisle}
                  onOpenSplitView={openSplitFromHome}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onToggleList={toggleInList}
                  onStatsUpdated={setDbStats}
                />
                ) : (
                <div className={densityStackClass}>
                  <FlyerGrid
                    flyers={flyers}
                    loading={flyersLoading}
                    postalCode={profile.postalCode}
                    favoriteMerchants={profile.favoriteMerchants}
                    designStyle={appearance.designStyle}
                    gridStyle={appearance.flyerGridStyle}
                    density={appearance.density}
                    onOpenFlyer={openFlyerFromHome}
                    onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                    onRefresh={() => loadFlyers(profile.postalCode, true)}
                    onQuickSearch={(q) => {
                      setCompareQuery(q);
                      setCompareResetNonce((n) => n + 1);
                      setActiveTab("comparer");
                    }}
                    onSelectAisle={openPromosAisle}
                    onOpenSplitView={openSplitFromHome}
                  />
                  {appearance.uiMode === "epure" ? (
                    <div className="qc-card p-4 sm:p-5 bg-white flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCECE7] text-[#D94E28]">
                          <Flame className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                            Les meilleures aubaines &amp; records de la semaine
                          </h2>
                          <p className="text-xs text-[#535C57]">
                            {/* Audit 16 déc. 2026 (5.D7) : prix « au $/100 g » (avec le $ et
                                l'espace), pas « vérifié au/100g ». */}
                            Classement stable et prix vérifiés au{" "}
                            {appearance.weightUnit === "lb" ? "$/lb" : "$/100 g"} sur les grandes
                            épiceries du Québec ({profile.postalCode}).
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateToTab("promos")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] transition cursor-pointer shrink-0"
                      >
                        Explorer les Aubaines
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      {appearance.showRecordsStrip && (
                        <RecordsStrip
                          postalCode={profile.postalCode}
                          defaultHalal={profile.halalPreference}
                          weightUnit={appearance.weightUnit}
                          favoriteMerchants={profile.favoriteMerchants}
                          isInList={isInList}
                          onSelectItem={(it) => setSelectedItem(it)}
                          onAddToList={(it) => handleAddToList(it)}
                        />
                      )}
                      {appearance.showTopDealsStrip && (
                        <TopDealsStrip
                          postalCode={profile.postalCode}
                          defaultHalal={profile.halalPreference}
                          weightUnit={appearance.weightUnit}
                          isInList={isInList}
                          onSelectItem={(it) => setSelectedItem(it)}
                          onAddToList={(it) => handleAddToList(it)}
                          onStatsUpdated={setDbStats}
                        />
                      )}
                    </>
                  )}
                </div>
                )
              ))}

            <TabPanel tab="promos" activeTab={activeTab} visited={visitedTabs}>
              {isVitrine ? (
                <VitrineDeals
                  postalCode={profile.postalCode}
                  defaultHalal={profile.halalPreference}
                  defaultTimingFilter={appearance.defaultTimingFilter}
                  defaultSort={appearance.defaultPromosSort}
                  initialAspect={promosInitialAspect}
                  aspectResetKey={promosAspectNonce}
                  weightUnit={appearance.weightUnit}
                  onChangeWeightUnit={handleChangeWeightUnit}
                  favoriteMerchants={profile.favoriteMerchants}
                  favoriteProducts={profile.favoriteProducts}
                  flyers={flyers}
                  isInList={isInList}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onToggleList={toggleInList}
                  onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
                  onOpenFlyer={openFlyerFromTab}
                  onNavigateToFavorites={() => navigateToTab("favoris")}
                />
              ) : (
                <PromosView
                  postalCode={profile.postalCode}
                  defaultHalal={profile.halalPreference}
                  defaultTimingFilter={appearance.defaultTimingFilter}
                  defaultSort={appearance.defaultPromosSort}
                  initialAspect={promosInitialAspect}
                  aspectResetKey={promosAspectNonce}
                  weightUnit={appearance.weightUnit}
                  onChangeWeightUnit={handleChangeWeightUnit}
                  favoriteMerchants={profile.favoriteMerchants}
                  favoriteProducts={profile.favoriteProducts}
                  flyers={flyers}
                  isInList={isInList}
                  isWatched={isWatchedProduct}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
                  onAddToList={(it) => handleAddToList(it)}
                  onToggleWatch={handleToggleWatchProduct}
                  onOpenFlyer={openFlyerFromTab}
                  onNavigateToFavorites={() => navigateToTab("favoris")}
                />
              )}
            </TabPanel>

            <TabPanel tab="comparer" activeTab={activeTab} visited={visitedTabs}>
              {isVitrine ? (
                <VitrineCompare
                  key={`cmp-${compareResetNonce}`}
                  postalCode={profile.postalCode}
                  initialQuery={compareQuery}
                  onQueryChange={(q) => setCompareQuery(q)}
                  priceMatchStore={profile.priceMatchStore}
                  defaultTimingFilter={appearance.defaultTimingFilter}
                  defaultSort={appearance.defaultCompareSort}
                  weightUnit={appearance.weightUnit}
                  onChangeWeightUnit={handleChangeWeightUnit}
                  flyers={flyers}
                  favoriteMerchants={profile.favoriteMerchants}
                  customStoreFilters={profile.customStoreFilters ?? []}
                  onSaveCustomStoreFilter={handleSaveCustomStoreFilter}
                  onDeleteCustomStoreFilter={handleDeleteCustomStoreFilter}
                  isInList={isInList}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onAddToList={handleAddToList}
                  onToggleList={toggleInList}
                  onPeekOffers={(offers, index, title) => openQuickLook(offers, index, { title })}
                />
              ) : (
                <CompareView
                  key={`cmp-${compareResetNonce}`}
                  postalCode={profile.postalCode}
                  initialQuery={compareQuery}
                  onQueryChange={(q) => setCompareQuery(q)}
                  priceMatchStore={profile.priceMatchStore}
                  defaultTimingFilter={appearance.defaultTimingFilter}
                  defaultSort={appearance.defaultCompareSort}
                  weightUnit={appearance.weightUnit}
                  onChangeWeightUnit={handleChangeWeightUnit}
                  loyaltyCards={profile.loyaltyCards}
                  flyers={flyers}
                  favoriteMerchants={profile.favoriteMerchants}
                  customStoreFilters={profile.customStoreFilters ?? []}
                  onSaveCustomStoreFilter={handleSaveCustomStoreFilter}
                  onDeleteCustomStoreFilter={handleDeleteCustomStoreFilter}
                  isInList={isInList}
                  isWatched={isWatchedProduct}
                  onSelectItem={(it) => setSelectedItem(it)}
                  onAddToList={handleAddToList}
                  onToggleWatch={handleToggleWatchProduct}
                  onPeekOffers={(offers, index, title) => openQuickLook(offers, index, { title })}
                  onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
                />
              )}
            </TabPanel>

            <TabPanel tab="planificateur" activeTab={activeTab} visited={visitedTabs}>
              {isVitrine ? (
                <VitrinePlanner
                  {...plannerProps}
                  onAddPlanToList={handleAddPlanToList}
                  isInList={isInList}
                  onToggleList={toggleInList}
                  onOpenList={() => navigateToTab("liste")}
                />
              ) : (
                <PlannerView {...plannerProps} onAddAllBestToList={handleAddPlanToList} />
              )}
            </TabPanel>

            <TabPanel tab="liste" activeTab={activeTab} visited={visitedTabs}>
              {isVitrine ? (
                <VitrineList
                  priceMatchStore={profile.priceMatchStore}
                  weightUnit={appearance.weightUnit}
                  {...listHandlers}
                  onRemoveItem={handleRemoveItemWithUndo}
                  onOpenProof={openListProof}
                  onOpenScanner={() => setScannerOpen(true)}
                  onPeek={(offer) => openQuickLook([offer], 0)}
                  onBrowseDeals={() => navigateToTab("promos")}
                  onFinishTrip={handleFinishTrip}
                />
              ) : (
                <div className="max-w-3xl mx-auto">
                  <ShoppingListView
                    priceMatchStore={profile.priceMatchStore}
                    weightUnit={appearance.weightUnit}
                    {...listHandlers}
                    onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
                    onOpenScanner={() => setScannerOpen(true)}
                    onArchiveBasket={handleArchiveCurrentBasket}
                  />
                </div>
              )}
            </TabPanel>

            <TabPanel tab="favoris" activeTab={activeTab} visited={visitedTabs}>
              <Favorites
                postalCode={profile.postalCode}
                priceMatchStore={profile.priceMatchStore}
                defaultTimingFilter={appearance.defaultTimingFilter}
                defaultOfferSort={appearance.defaultFavOfferSort}
                weightUnit={appearance.weightUnit}
                onChangeWeightUnit={handleChangeWeightUnit}
                flyers={flyers}
                flyersLoading={flyersLoading}
                customStoreFilters={profile.customStoreFilters ?? []}
                onSaveCustomStoreFilter={handleSaveCustomStoreFilter}
                onDeleteCustomStoreFilter={handleDeleteCustomStoreFilter}
                favoriteMerchants={profile.favoriteMerchants}
                favoriteProducts={profile.favoriteProducts}
                isInList={isInList}
                onToggleList={toggleInList}
                onAddAllToList={(items) => handleAddPlanToList(items.map((item) => ({ item, isPriceMatch: false })))}
                focusFavoriteId={favoritesFocusId}
                onPeekOffers={(offers, index, ctx) =>
                  openQuickLook(offers, index, {
                    title: `⭐ ${ctx.label} · ${offers.length} offre${offers.length > 1 ? "s" : ""}`,
                    context: { favoriteId: ctx.favoriteId, detail: ctx.label },
                  })
                }
                onOpenInFlyer={(offer, ctx) =>
                  void openOfferInFlyer(offer, {
                    context: { favoriteId: ctx.favoriteId, detail: ctx.label },
                  })
                }
                onOpenFlyer={(f) => {
                  setSplitViewActive(false);
                  setSelectedFlyer(f);
                  setPendingFlyerId(f.id);
                  setActiveTab("circulaires");
                }}
                onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                onRemoveFavoriteMerchant={(merchantId) => {
                  const { removed } = removeWithUndo(
                    profile.favoriteMerchants,
                    (m) => m.merchantId === merchantId
                  );
                  updateProfile((prev) => ({
                    ...prev,
                    favoriteMerchants: prev.favoriteMerchants.filter(
                      (m) => m.merchantId !== merchantId
                    ),
                  }));
                  if (removed) {
                    showUndoToast(`${removed.item.merchantName} retiré des favoris.`, () =>
                      updateProfile((prev) => ({
                        ...prev,
                        favoriteMerchants: restoreRemoved(
                          prev.favoriteMerchants,
                          removed,
                          (a, b) => a.merchantId === b.merchantId
                        ),
                      }))
                    );
                  }
                }}
                onAddFavoriteProduct={(query, targetPrice, label, extra) =>
                  commitProfileImmediately((prev) => {
                    const nowIso = new Date().toISOString();
                    const customPhoto = extra?.referenceImageUrl ?? null;
                    return {
                      ...prev,
                      favoriteProducts: [
                        {
                          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          query,
                          label: label || query,
                          targetPrice,
                          preferredUnit: "item",
                          category: extra?.category ?? suggestFavoriteCategory(label || query),
                          referenceImageUrl: customPhoto,
                          referenceImageLocked: Boolean(customPhoto),
                          photoUpdatedAt: customPhoto ? nowIso : null,
                          pantryStatus: extra?.pantryStatus ?? "low",
                          createdAt: nowIso,
                        },
                        ...prev.favoriteProducts,
                      ],
                    };
                  })
                }
                onUpdateFavoriteProduct={handleUpdateFavoriteProduct}
                onRemoveFavoriteProduct={(id) => {
                  const { removed } = removeWithUndo(profile.favoriteProducts, (p) => p.id === id);
                  commitProfileImmediately((prev) => ({
                    ...prev,
                    favoriteProducts: prev.favoriteProducts.filter((p) => p.id !== id),
                  }));
                  if (removed) {
                    showUndoToast(`${removed.item.label} retiré des favoris.`, () =>
                      commitProfileImmediately((prev) => ({
                        ...prev,
                        favoriteProducts: restoreRemoved(
                          prev.favoriteProducts,
                          removed,
                          (a, b) => a.id === b.id
                        ),
                      }))
                    );
                  }
                }}
                onAddStarterStores={() => {
                  const targets = [
                    "maxi",
                    "super c",
                    "iga",
                    "metro",
                    "provigo",
                    "walmart",
                    "adonis",
                  ];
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
                  const starters: Array<{
                    query: string;
                    label: string;
                    target: number;
                    category: FavoriteProduct["category"];
                  }> = [
                    { query: "Red Bull", label: "Red Bull", target: 7.49, category: "Boissons" },
                    { query: "poulet halal", label: "Poulet halal", target: 6.99, category: "Protéines" },
                    { query: "beurre", label: "Beurre 454 g", target: 4.99, category: "Essentiels" },
                    { query: "fromage cheddar", label: "Fromage cheddar", target: 4.99, category: "Essentiels" },
                    { query: "oeufs", label: "Œufs (12 un.)", target: 3.49, category: "Protéines" },
                    { query: "cafe", label: "Café moulu / grains", target: 11.99, category: "Boissons" },
                    { query: "fraises", label: "Fraises fraîches", target: 2.99, category: "Fruits & légumes" },
                  ];
                  const now = new Date().toISOString();
                  commitProfileImmediately((prev) => ({
                    ...prev,
                    favoriteProducts: starters.map((s, idx) => ({
                      id: `starter-${Date.now()}-${idx}`,
                      query: s.query,
                      label: s.label,
                      targetPrice: s.target,
                      preferredUnit: "item",
                      category: s.category,
                      pantryStatus: "low",
                      createdAt: now,
                    })),
                  }));
                  showToast("7 essentiels QC (dont Red Bull) ajoutés à Mes Favoris !");
                }}
                onSelectItem={(it) => setSelectedItem(it)}
                onAddToList={handleAddToList}
              />
            </TabPanel>

            <TabPanel tab="recherche" activeTab={activeTab} visited={visitedTabs}>
              <VitrineSearch
                postalCode={profile.postalCode}
                flyers={flyers}
                favoriteMerchants={profile.favoriteMerchants}
                favoriteProducts={profile.favoriteProducts}
                weightUnit={appearance.weightUnit}
                focusNonce={searchFocusNonce}
                isInList={isInList}
                onSelectItem={(it) => setSelectedItem(it)}
                onToggleList={toggleInList}
                onToggleFavoriteMerchant={handleToggleFavoriteMerchant}
                onOpenFlyer={openFlyerFromTab}
                onCompare={compareFromSearch}
                onGo={goFromSearch}
              />
            </TabPanel>

            <TabPanel tab="budget" activeTab={activeTab} visited={visitedTabs}>
              {isVitrine ? (
                <VitrineBudget
                  weeklyBudgetTarget={profile.weeklyBudgetTarget}
                  budgetHistory={profile.budgetHistory}
                  lists={shoppingLists}
                  activeListId={activeList.id}
                  onChangeBudgetTarget={(target) => updateProfile((prev) => ({ ...prev, weeklyBudgetTarget: target }))}
                  onFinishTrip={handleFinishTrip}
                  onDeleteEntry={handleDeleteTripWithUndo}
                  onOpenList={() => navigateToTab("liste")}
                />
              ) : (
                <BudgetView
                  weeklyBudgetTarget={profile.weeklyBudgetTarget}
                  budgetHistory={profile.budgetHistory}
                  currentListEstimatedTotal={listMetrics.total}
                  currentListSavings={listMetrics.savings}
                  currentPriceMatchCount={listMetrics.pmCount}
                  currentItemCount={activeList.items.length}
                  activeListName={activeList.name}
                  activeListBreakdown={{
                    flyerSavings: Math.max(0, listMetrics.savings - listMetrics.couponSavings),
                    couponSavings: listMetrics.couponSavings,
                  }}
                  allListsSummary={allListsMetrics}
                  onChangeBudgetTarget={(target) => {
                    updateProfile((prev) => ({ ...prev, weeklyBudgetTarget: target }));
                    showToast(`Objectif budget : ${formatCAD(target)} / sem.`);
                  }}
                  onArchiveCurrentBasket={handleArchiveCurrentBasket}
                  onDeleteEntry={(id) =>
                    updateProfile((prev) => ({
                      ...prev,
                      budgetHistory: prev.budgetHistory.filter((e) => e.id !== id),
                    }))
                  }
                />
              )}
            </TabPanel>
            </ErrorBoundary>
            )}
          </div>

          {/* Desktop Persistent Live Multi-List Sidebar (on Verre Liquide, activates at >= 1440px so 1280px stays ultra-spacious alongside the frosted left nav) */}
          {showSidePanel && (
            <aside
              className={`hidden ${
                isVitrine
                  ? "min-[1440px]:block w-[320px] top-4"
                  : `${isLiquidGlass ? "min-[1440px]:block w-[320px] top-4" : "xl:block w-[340px] top-20"} max-h-[calc(100vh-6rem)] overflow-y-auto pr-0.5`
              } shrink-0 sticky`}
            >
              {isVitrine ? (
                <VitrineListPanel
                  lists={shoppingLists}
                  activeListId={activeList.id}
                  weightUnit={appearance.weightUnit}
                  onSelectList={handleSelectList}
                  onToggleChecked={listHandlers.onToggleChecked}
                  onChangeQty={listHandlers.onChangeQty}
                  onRemoveItem={handleRemoveItemWithUndo}
                  onOpenList={() => navigateToTab("liste")}
                />
              ) : (
                <ShoppingListView
                  compact
                  priceMatchStore={profile.priceMatchStore}
                  weightUnit={appearance.weightUnit}
                  {...listHandlers}
                  onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
                />
              )}
            </aside>
          )}
        </div>

        {/* Transparence & indépendance (anti-faux-positif Safe Browsing) */}
        <footer className="mt-8 border-t border-[#E5DFD3] pt-4 pb-2 text-[11px] text-[#7F8782] space-y-3">
          {/* Audit déc. 2026 (§9.5) : le pied de page n'avait aucun lien de navigation. */}
          <nav aria-label="Plan du site" className="flex flex-wrap gap-x-4 gap-y-1.5">
            {(
              [
                ["circulaires", "Circulaires"],
                ["promos", "Aubaines"],
                ["favoris", "Favoris"],
                ["comparer", "Comparer"],
                ["planificateur", "Planificateur"],
                ["liste", "Ma liste"],
                ["budget", "Budget"],
              ] as Array<[NavTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => navigateToTab(id)}
                aria-current={activeTab === id ? "page" : undefined}
                className={`font-bold hover:text-[#114B3C] hover:underline cursor-pointer ${
                  activeTab === id ? "text-[#114B3C]" : "text-[#535C57]"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <p className="leading-relaxed">
            <strong className="text-[#535C57]">CirculaireQC</strong> est un outil personnel et
            indépendant de consultation et de comparaison des circulaires d&apos;épicerie au Québec.
            Non affilié aux bannières mentionnées (Maxi, Super C, IGA, Metro, Provigo, Walmart,
            Adonis, Costco, etc.) : ce sont les marques déposées de leurs propriétaires respectifs.
          </p>
          <p className="shrink-0 text-[#535C57] font-medium">
            Aucun mot de passe, NIP ni renseignement bancaire demandé.
          </p>
          </div>
        </footer>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Verre Liquide = floating translucent pill dock; Marché Frais = soft basil pill indicator) */}
      {isVitrine ? (
        !readerFillsScreen && <VitrineDock {...vitrineNavProps} />
      ) : (
      <nav
        aria-label="Navigation mobile"
        data-testid="mobile-bottom-nav"
        className={
          isLiquidGlass
            ? "lg:hidden fixed bottom-[max(0.625rem,env(safe-area-inset-bottom))] inset-x-3 z-30 rounded-full qc-liquid-glass px-1.5 py-1 shadow-xl"
            : "lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E5DFD3] bg-white/95 backdrop-blur-sm pb-safe"
        }
      >
        {appearance.uiMode === "epure" ? (
          <div className={`grid grid-cols-6 px-0.5 ${isLiquidGlass ? "py-0.5" : "pt-1.5"}`}>
            {/* Audit 11 déc. 2026 (M9) : Aubaines n'est plus caché sous « Plus » sur téléphone. */}
            {(
              [
                { id: "liste", label: "Ma liste", icon: ShoppingBasket },
                { id: "circulaires", label: "Circulaires", icon: BookOpen },
                { id: "favoris", label: "Favoris", icon: Star },
                { id: "promos", label: "Aubaines", icon: Flame },
                { id: "comparer", label: "Comparer", icon: Scale },
              ] as Array<{ id: NavTab; label: string; icon: typeof BookOpen }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateToTab(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition cursor-pointer ${
                    isLiquidGlass ? "rounded-full" : ""
                  } ${
                    active
                      ? isLiquidGlass
                        ? "bg-[#E6F2EE] text-[#114B3C]"
                        : "text-[#114B3C]"
                      : "text-[#7F8782]"
                  }`}
                >
                  <div
                    className={`relative flex items-center justify-center ${
                      isFreshMarket && active ? "rounded-full bg-[#E6F2EE] px-3 py-0.5" : ""
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 ${active ? "stroke-[2.5]" : ""} ${
                        tab.id === "favoris" && !active ? "text-[#B87A14]" : ""
                      }`}
                    />
                    {tab.id === "liste" && listMetrics.unchecked > 0 && (
                      <span
                        className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D94E28] px-1 font-mono text-[10px] font-extrabold text-white"
                        aria-label={listCounterTitle(activeList.name, listMetrics.unchecked, listMetrics.itemCount)}
                      >
                        {listMetrics.unchecked}
                      </span>
                    )}
                    {tab.id === "favoris" && profile.favoriteProducts.length > 0 && (
                      <span
                        className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B87A14] px-1 font-mono text-[10px] font-extrabold text-white"
                      >
                        {profile.favoriteProducts.length}
                      </span>
                    )}
                  </div>
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition cursor-pointer ${
                isLiquidGlass ? "rounded-full" : ""
              } ${
                mobileMoreOpen ||
                activeTab === "planificateur" ||
                activeTab === "budget"
                  ? isLiquidGlass
                    ? "bg-[#E6F2EE] text-[#114B3C]"
                    : "text-[#114B3C]"
                  : "text-[#7F8782]"
              }`}
            >
              <MoreHorizontal className="h-5 w-5" />
              <span>Plus</span>
            </button>
          </div>
        ) : (
          <div className={`grid grid-cols-6 px-0.5 ${isLiquidGlass ? "py-0.5" : "pt-1.5"}`}>
            {(
              [
                { id: "liste", label: "Listes", icon: ShoppingBasket },
                { id: "circulaires", label: "Circul.", icon: BookOpen },
                { id: "favoris", label: "Favoris", icon: Star },
                { id: "promos", label: "Aubaines", icon: Flame },
                { id: "comparer", label: "Comparer", icon: Scale },
              ] as Array<{ id: NavTab; label: string; icon: typeof BookOpen }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateToTab(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition cursor-pointer ${
                    isLiquidGlass ? "rounded-full" : ""
                  } ${
                    active
                      ? isLiquidGlass
                        ? "bg-[#E6F2EE] text-[#114B3C]"
                        : "text-[#114B3C]"
                      : "text-[#7F8782]"
                  }`}
                >
                  <div
                    className={`relative flex items-center justify-center ${
                      isFreshMarket && active ? "rounded-full bg-[#E6F2EE] px-2.5 py-0.5" : ""
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 ${active ? "stroke-[2.5]" : ""} ${
                        tab.id === "promos" && !active
                          ? "text-[#D94E28]"
                          : tab.id === "favoris" && !active
                            ? "text-[#B87A14]"
                            : ""
                      }`}
                    />
                    {tab.id === "liste" && listMetrics.unchecked > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D94E28] px-1 font-mono text-[10px] font-extrabold text-white">
                        {listMetrics.unchecked}
                      </span>
                    )}
                    {tab.id === "favoris" && profile.favoriteProducts.length > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B87A14] px-1 font-mono text-[10px] font-extrabold text-white">
                        {profile.favoriteProducts.length}
                      </span>
                    )}
                  </div>
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-label="Plus d'outils : Planificateur, Budget, Cartes, Scanner"
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition cursor-pointer ${
                isLiquidGlass ? "rounded-full" : ""
              } ${
                mobileMoreOpen || activeTab === "planificateur" || activeTab === "budget"
                  ? isLiquidGlass
                    ? "bg-[#E6F2EE] text-[#114B3C]"
                    : "text-[#114B3C]"
                  : "text-[#7F8782]"
              }`}
            >
              <MoreHorizontal className="h-5 w-5" />
              <span>Plus</span>
            </button>
          </div>
        )}
      </nav>
      )}

      {/* Mobile Plus Menu Sheet */}
      {mobileMoreOpen && !isVitrine && (
        <div
          className="lg:hidden fixed inset-0 z-40 flex items-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-white border-t border-[#E5DFD3] p-4 pb-8 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#181C1A]">Plus d&apos;outils</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="rounded-lg p-1 text-[#535C57] hover:bg-[#EFEAE0]"
                aria-label="Fermer le menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => navigateToTab("promos")}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <Flame className="h-4 w-4 text-[#D94E28]" />
                <span className="text-xs font-bold text-[#181C1A]">Aubaines</span>
              </button>
              <button
                type="button"
                onClick={() => navigateToTab("planificateur")}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <Sparkles className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Planificateur</span>
              </button>
              <button
                type="button"
                onClick={() => navigateToTab("budget")}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <PiggyBank className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Budget</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setWalletOpen(true);
                }}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <CreditCard className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Cartes fidélité</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setScannerOpen(true);
                }}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <ScanBarcode className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Scanner</span>
              </button>
              <button
                type="button"
                {...settingsPreloadProps}
              onClick={() => openSettings("theme")}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <Settings className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Réglages</span>
              </button>
              {/* Audit 16 déc. 2026 (4.D1) : l'aide est aussi dans la feuille mobile. */}
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setHelpOpen(true);
                }}
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <LifeBuoy className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Guide &amp; aide</span>
              </button>
              <a
                href="https://github.com/mizou5532/circulaireQC/issues"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 text-left"
              >
                <BookOpen className="h-4 w-4 text-[#114B3C]" />
                <span className="text-xs font-bold text-[#181C1A]">Signaler un problème</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Product Analytics Modal */}
      {productModalMounted && (
      <ErrorBoundary label="Fiche produit" onClose={() => setSelectedItem(null)}>
      <ProductSheet
        key={selectedItem?.id ?? "none"}
        item={selectedItem}
        postalCode={profile.postalCode}
        priceMatchStore={profile.priceMatchStore}
        weightUnit={appearance.weightUnit}
        onChangeWeightUnit={handleChangeWeightUnit}
        analyticsViewStyle={profile.analyticsViewStyle ?? "courbe"}
        onChangeAnalyticsViewStyle={(style) => {
          updateProfile((prev) => ({ ...prev, analyticsViewStyle: style }));
          if (isVitrine) return;
          showToast(
            `Affichage stats : ${
              style === "essentiel" ? "Essentiel (/10)" : style === "expert" ? "Expert (Courbe escalier)" : "Courbe classique"
            }`
          );
        }}
        isInList={isInList}
        isWatched={isWatchedProduct}
        onClose={() => setSelectedItem(null)}
        onAddToList={isVitrine ? toggleInList : handleAddToList}
        onAddComparableToList={isVitrine ? toggleComparableInList : handleAddComparableToList}
        onToggleWatch={handleToggleWatchProduct}
        onOpenPriceMatch={(proof) => setPriceMatchProof(proof)}
        onPeekOffers={(offers, index, reference) =>
          openQuickLook(offers, index, {
            reference,
            title: reference
              ? `Comparaison · ${cleanProductTitle(reference.name) || reference.name}`
              : "Comparaison",
          })
        }
        onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
      />
      </ErrorBoundary>
      )}

      {/* V4.3 : Aperçu d'offre universel (photo, format, pourquoi cette suggestion, saut au circulaire) */}
      {quickLookMounted && (
      <ErrorBoundary label="Aperçu de l'offre" onClose={() => setQuickLook(null)}>
        <QuickLook
          state={quickLook}
          postalCode={profile.postalCode}
          weightUnit={appearance.weightUnit}
          isInList={isInList}
          isWatched={isWatchedProduct}
          currentFlyerId={
            activeTab === "circulaires" && !splitViewActive
              ? (effectiveSelectedFlyer?.id ?? null)
              : null
          }
          onClose={() => {
            setQuickLook(null);
            quickLookOriginRef.current = null;
          }}
          onChangeIndex={(index) => setQuickLook((q) => (q ? { ...q, index } : q))}
          onOpenInFlyer={(offer) =>
            void openOfferInFlyer(offer, {
              origin: quickLookOriginRef.current,
              withQuickLook: quickLook,
            })
          }
          onAddToList={(it) => handleAddToList(it)}
          onRemoveFromListByFlyerItemId={handleRemoveFromListByFlyerItemId}
          onToggleWatch={handleToggleWatchProduct}
          onOpenFullAnalysis={(it) => {
            setQuickLook(null);
            quickLookOriginRef.current = null;
            setSelectedItem(it);
          }}
        />
      </ErrorBoundary>
      )}

      {/* Fullscreen Cashier Proof (Imbattable) */}
      {!isVitrine ? (
        <PriceMatchSheet
          proof={priceMatchProof}
          targetStore={profile.priceMatchStore}
          weightUnit={appearance.weightUnit}
          onClose={() => setPriceMatchProof(null)}
        />
      ) : (
        priceMatchProof && (
          <VitrineProof
            key={priceMatchProof.listItemId ?? priceMatchProof.name}
            proof={priceMatchProof}
            items={activeList.items}
            targetStore={profile.priceMatchStore}
            weightUnit={appearance.weightUnit}
            onAccepted={(item) => {
              if (!item.checked) listHandlers.onToggleChecked(item.id);
            }}
            onRefused={(item) => {
              listHandlers.onTogglePriceMatch(item.id);
              showToast(`Refusé : on le remet au prix de ${item.merchant}`);
            }}
            onOpenInFlyer={(offer) => {
              setPriceMatchProof(null);
              void openOfferInFlyer(offer);
            }}
            onClose={() => setPriceMatchProof(null)}
          />
        )
      )}

      {/* Audit 16 déc. 2026 (4.D1) : Guide & aide (FAQ + signalement), atteignable partout. */}
      {helpOpen &&
        (isVitrine ? (
          <VitrineHelp onClose={() => setHelpOpen(false)} />
        ) : (
          <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
        ))}

      {/* Barcode Scanner Modal — protégé par un coupe-circuit local (V3.5 P0-1 + V4.4) */}
      {isVitrine
        ? scannerOpen && (
            <ErrorBoundary label="Scanner" onClose={() => setScannerOpen(false)}>
              <VitrineScanner
                postalCode={profile.postalCode}
                priceMatchStore={profile.priceMatchStore}
                weightUnit={appearance.weightUnit}
                shoppingListItems={activeList.items}
                isInList={isInList}
                isWatched={isWatchedProduct}
                onToggleList={toggleInList}
                onAddUnpricedProduct={addScannedProduct}
                onToggleListItemChecked={listHandlers.onToggleChecked}
                onToggleWatch={handleToggleWatchProduct}
                onSelectItem={(it) => setSelectedItem(it)}
                onOpenPriceMatch={setPriceMatchProof}
                onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
                onOpenInCompare={compareFromSearch}
                onClose={() => setScannerOpen(false)}
              />
            </ErrorBoundary>
          )
        : scannerMounted && (
      <ErrorBoundary label="Scanner code-barres" onClose={() => setScannerOpen(false)}>
      <BarcodeScannerModal
        open={scannerOpen}
        postalCode={profile.postalCode}
        priceMatchStore={profile.priceMatchStore}
        weightUnit={appearance.weightUnit}
        shoppingListItems={activeList.items}
        isWatched={isWatchedProduct}
        onClose={() => setScannerOpen(false)}
        onAddToList={handleAddToList}
        onAddUnpricedProduct={addScannedProduct}
        onToggleListItemChecked={listHandlers.onToggleChecked}
        onToggleWatch={handleToggleWatchProduct}
        onOpenPriceMatch={(proof) => {
          setScannerOpen(false);
          setPriceMatchProof(proof);
        }}
        onOpenInFlyer={(offer) => void openOfferInFlyer(offer)}
        onOpenInCompare={compareFromSearch}
      />
      </ErrorBoundary>
      )}

      {/* Loyalty Cards Wallet Modal (#9) */}
      {isVitrine
        ? walletOpen && (
            <VitrineWallet
              cards={profile.loyaltyWallet ?? []}
              syncLinked={Boolean(profile.syncLinkedAt)}
              onAddCard={addWalletCard}
              onDeleteCard={handleDeleteCardWithUndo}
              onClose={() => setWalletOpen(false)}
            />
          )
        : walletMounted && (
            <LoyaltyWalletModal
              open={walletOpen}
              syncLinked={Boolean(profile.syncLinkedAt)}
              cards={profile.loyaltyWallet ?? []}
              onClose={() => setWalletOpen(false)}
              onAddCard={(card: LoyaltyWalletCard) => {
                addWalletCard(card);
                showToast(`Carte « ${card.label} » ajoutée au portefeuille !`);
              }}
              onDeleteCard={(cardId: string) => {
                updateProfile((prev) => ({
                  ...prev,
                  loyaltyWallet: (prev.loyaltyWallet ?? []).filter((c) => c.id !== cardId),
                }));
                showToast("Carte retirée du portefeuille");
              }}
            />
          )}

      {/* Comprehensive Settings & Personalization Modal */}
      {isVitrine
        ? settingsOpen && (
            <VitrineSettings
              key={settingsSection}
              initialSection={settingsSection}
              profile={profile}
              appearance={appearance}
              deviceNavPrefs={deviceNavPrefs}
              dbStats={dbStats}
              onUpdateAppearance={updateAppearance}
              onUpdatePrefs={(patch) => updateProfile((prev) => ({ ...prev, ...patch }))}
              onChangeDeviceNavPrefs={handleChangeDeviceNavPrefs}
              onChangePostalCode={changePostalCode}
              onLinkSyncCode={linkSyncCode}
              onImportProfileJson={importProfile}
              onUpdateAiAccess={updateAiAccess}
              onUndoable={showUndoToast}
              onOpenHelp={() => setHelpOpen(true)}
              onClose={() => setSettingsOpen(false)}
            />
          )
        : settingsMounted && (
      <SettingsModal
        key={settingsOpen ? `open-${settingsSection}` : "closed"}
        open={settingsOpen}
        initialSection={settingsSection}
        profile={profile}
        appearance={appearance}
        deviceNavPrefs={deviceNavPrefs}
        onChangeDeviceNavPrefs={handleChangeDeviceNavPrefs}
        dbStats={dbStats}
        onClose={() => setSettingsOpen(false)}
        onUpdateAppearance={updateAppearance}
        onResetAppearance={() => {
          updateProfile((prev) => ({
            ...prev,
            appearance: { ...DEFAULT_APPEARANCE },
          }));
          setShowDesktopDrawer(true);
          showToast("Apparence réinitialisée par défaut !");
        }}
        onToggleFamilySync={() =>
          updateProfile((prev) => ({
            ...prev,
            familySyncEnabled: !prev.familySyncEnabled,
          }))
        }
        onToggleHalalPreference={() =>
          updateProfile((prev) => ({
            ...prev,
            halalPreference: !prev.halalPreference,
          }))
        }
        onToggleLoyaltyCard={(card: LoyaltyProgram) =>
          updateProfile((prev) => ({
            ...prev,
            loyaltyCards: prev.loyaltyCards.includes(card)
              ? prev.loyaltyCards.filter((c) => c !== card)
              : [...prev.loyaltyCards, card],
          }))
        }
        onChangeBudgetTarget={(target) => {
          updateProfile((prev) => ({ ...prev, weeklyBudgetTarget: target }));
        }}
        onChangePostalCode={changePostalCode}
        onChangePriceMatchStore={(store) => {
          updateProfile((prev) => ({ ...prev, priceMatchStore: store }));
          showToast(`Magasin Imbattable : ${store}`);
        }}
        onChangeAnalyticsViewStyle={(style) => {
          updateProfile((prev) => ({ ...prev, analyticsViewStyle: style }));
          showToast(
            `Style des statistiques : ${
              style === "essentiel"
                ? "Essentiel (/10)"
                : style === "expert"
                  ? "Expert (Courbe escalier)"
                  : "Courbe classique"
            }`
          );
        }}
        onLinkSyncCode={linkSyncCode}
        onRunBatchSync={async () => {
          try {
            const res = await fetch("/api/sync-flyers", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ postalCode: profile.postalCode, limit: 10 }),
            });
            // Audit 11 déc. (B1) : la collecte est protégée par un mot de passe que seule la mise à
            // jour automatique connaît ; l'appli ne le garde jamais.
            if (res.status === 401) {
              return {
                ok: false,
                message:
                  "La collecte se fait maintenant toute seule, plusieurs fois par semaine (protégée par mot de passe).",
              };
            }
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
        onImportProfileJson={importProfile}
        onUpdateAiAccess={updateAiAccess}
      />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div
          role="status"
          className={
            isVitrine
              ? "vt-toast"
              : "fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-full bg-[#181C1A] px-4 py-2 text-xs font-bold text-white shadow-xl"
          }
        >
          <span>{isVitrine ? calmText(toast) : toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={toastAction.run}
              className={isVitrine ? undefined : "rounded-full bg-white/15 px-2.5 py-1 font-extrabold underline-offset-2 hover:bg-white/25 cursor-pointer"}
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Audit déc. 2026 (PERF-1) : onglet gardé en mémoire après sa 1re visite, caché quand inactif. */
function TabPanel({
  tab,
  activeTab,
  visited,
  children,
}: {
  tab: NavTab;
  activeTab: NavTab;
  visited: ReadonlySet<NavTab>;
  children: ReactNode;
}) {
  const active = tab === activeTab;
  if (!active && !visited.has(tab)) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <ErrorBoundary label="cet onglet" resetKey={active ? `${tab}-on` : `${tab}-off`}>
        {children}
      </ErrorBoundary>
    </Activity>
  );
}
