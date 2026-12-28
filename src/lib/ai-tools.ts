import { matchesQueryIntent, passesFoodGuard } from "./query-relevance";
import { filterPlannerOffers, isPlannerHalalOffer, plannerHalalScope } from "./planner-engine";
import { resolveOfferTiming } from "./offer-timing";
import { buildProductAnalytics } from "./analytics";
import { migrateAppearance, normalizeAppearance, type UserAppearanceSettings } from "./appearance";
import { lookupBarcodeAndPromos } from "./barcode-service";
import {
  enrichFlyerItemsWithDetails,
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
  searchFlyerItems,
} from "./flipp";
import {
  classifyAisle,
  containsPorkOrAlcohol,
  formatCAD,
  normalizeSearchText,
} from "./pricing";
import { offerScore10 } from "./offer-score";
import { buildWeeklyPromosReport } from "./promos-engine";
import { getMonthlyQcHighlights, getProductSeasonality } from "./seasonality-qc";
import { resolveHighResBannerLogo } from "./search-taxonomy";
import {
  ALL_GROCERY_AISLES,
  computeItemNetPricing,
  computeListMetrics,
  normalizeAisleOrder,
} from "./shopping-helpers";
import { getStorageBackend, getWeeklyRecordCandidatesStore, upsertUserProfileStore } from "./storage";
import { getStorageAdvice } from "./storage-guide";
import type {
  AnalyticsViewStyle,
  BudgetEntry,
  CustomStoreFilter,
  FavoriteMerchant,
  FavoriteProduct,
  FlyerItem,
  GroceryAisle,
  LoyaltyProgram,
  LoyaltyWalletCard,
  LoyaltyWalletProgramId,
  ShoppingListCollection,
  ShoppingListItem,
  StapleItem,
  TimeRangeKey,
  UserProfileState,
} from "./types";

export interface AiToolDefinition {
  name: string;
  category: "profil" | "circulaires" | "listes" | "favoris" | "budget_fidelite";
  requiresWrite: boolean;
  destructive?: boolean;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface AiToolExecutionContext {
  agentName?: string;
  persistProfile?: (profile: UserProfileState) => Promise<UserProfileState>;
}

export interface AiToolExecutionResult {
  ok: boolean;
  data?: unknown;
  error?: string;
  mutatedProfile?: UserProfileState;
}

const VALID_AISLES = new Set<string>(ALL_GROCERY_AISLES);
const VALID_LOYALTY_PROGRAMS = new Set<LoyaltyProgram>(["pc_optimum", "scene_plus", "moi"]);
const VALID_WALLET_PROGRAMS = new Set<LoyaltyWalletProgramId>([
  "pc_optimum",
  "scene_plus",
  "moi",
  "costco",
  "jean_coutu",
  "adonis",
  "air_miles",
  "custom",
]);
const WALLET_DEFAULT_COLORS: Record<LoyaltyWalletProgramId, string> = {
  pc_optimum: "#D94E28",
  scene_plus: "#1E293B",
  moi: "#B91C1C",
  costco: "#005DAA",
  jean_coutu: "#0069AA",
  adonis: "#0F6E43",
  air_miles: "#0284C7",
  custom: "#114B3C",
};
const VALID_LIST_COLORS = ["#114B3C", "#D94E28", "#B87A14", "#1D4ED8", "#7C3AED", "#0F766E"];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function asString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function asOptionalNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim()) {
    const n = Number.parseFloat(val.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asBoolean(val: unknown, fallback = false): boolean {
  if (typeof val === "boolean") return val;
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return fallback;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
}

/**
 * Ensures multi-list invariants identical to AppShell.tsx so AI edits never desync the UI.
 */
export function ensureNormalizedProfile(profile: UserProfileState): UserProfileState {
  const legacyItems = Array.isArray(profile.shoppingList) ? profile.shoppingList : [];
  let lists: ShoppingListCollection[] =
    Array.isArray(profile.shoppingLists) && profile.shoppingLists.length > 0
      ? profile.shoppingLists.map((l) => ({
          ...l,
          items: Array.isArray(l.items) ? l.items : [],
        }))
      : [
          {
            id: "list-main",
            name: "Ma liste principale",
            color: "#114B3C",
            hidden: false,
            items: legacyItems,
            createdAt: profile.updatedAt || new Date().toISOString(),
          },
        ];

  if (lists.every((l) => l.hidden)) {
    lists = lists.map((l, idx) => (idx === 0 ? { ...l, hidden: false } : l));
  }

  const active =
    lists.find((l) => l.id === profile.activeListId && !l.hidden) ??
    lists.find((l) => !l.hidden) ??
    lists[0];

  return {
    ...profile,
    postalCode: sanitizePostalCode(profile.postalCode),
    priceMatchStore: profile.priceMatchStore || "Maxi",
    loyaltyCards: Array.isArray(profile.loyaltyCards) ? profile.loyaltyCards : [],
    loyaltyWallet: Array.isArray(profile.loyaltyWallet) ? profile.loyaltyWallet : [],
    aisleOrderByStore: profile.aisleOrderByStore ?? {},
    halalPreference: Boolean(profile.halalPreference),
    weeklyBudgetTarget: Number(profile.weeklyBudgetTarget ?? 150),
    familySyncEnabled: profile.familySyncEnabled ?? true,
    analyticsViewStyle: profile.analyticsViewStyle ?? "courbe",
    appearance: migrateAppearance(profile.appearance),
    customStoreFilters: Array.isArray(profile.customStoreFilters) ? profile.customStoreFilters : [],
    favoriteMerchants: Array.isArray(profile.favoriteMerchants) ? profile.favoriteMerchants : [],
    favoriteProducts: Array.isArray(profile.favoriteProducts) ? profile.favoriteProducts : [],
    shoppingLists: lists,
    activeListId: active.id,
    shoppingList: active.items,
    staples: Array.isArray(profile.staples) ? profile.staples : [],
    budgetHistory: Array.isArray(profile.budgetHistory) ? profile.budgetHistory : [],
  };
}

/**
 * Redacts the secret API key before returning profile info to an AI agent.
 */
export function sanitizeProfileForAiOutput(profile: UserProfileState) {
  const norm = ensureNormalizedProfile(profile);
  const lists = norm.shoppingLists ?? [];
  const activeList = lists.find((l) => l.id === norm.activeListId) ?? lists[0];
  const activeMetrics = computeListMetrics(activeList?.items ?? []);

  return {
    syncCode: norm.syncCode,
    postalCode: norm.postalCode,
    priceMatchStore: norm.priceMatchStore,
    halalPreference: norm.halalPreference,
    weeklyBudgetTarget: norm.weeklyBudgetTarget,
    familySyncEnabled: norm.familySyncEnabled,
    analyticsViewStyle: norm.analyticsViewStyle,
    loyaltyCards: norm.loyaltyCards,
    loyaltyWalletCount: (norm.loyaltyWallet ?? []).length,
    appearance: norm.appearance,
    aiAccess: norm.aiAccess
      ? {
          enabled: norm.aiAccess.enabled,
          allowWrite: norm.aiAccess.allowWrite,
          createdAt: norm.aiAccess.createdAt,
          lastUsedAt: norm.aiAccess.lastUsedAt ?? null,
          lastAgentName: norm.aiAccess.lastAgentName ?? null,
        }
      : null,
    activeListId: norm.activeListId,
    activeListSummary: activeList
      ? {
          id: activeList.id,
          name: activeList.name,
          itemCount: activeList.items.length,
          uncheckedCount: activeMetrics.unchecked,
          netTotal: activeMetrics.netTotal,
          grossTotal: activeMetrics.grossTotal,
          totalSavings: activeMetrics.totalSavings,
          priceMatchCount: activeMetrics.priceMatchCount,
        }
      : null,
    shoppingLists: lists.map((l) => {
      const m = computeListMetrics(l.items);
      return {
        id: l.id,
        name: l.name,
        color: l.color,
        hidden: l.hidden,
        isActive: l.id === norm.activeListId,
        itemCount: l.items.length,
        uncheckedCount: m.unchecked,
        netTotal: m.netTotal,
        totalSavings: m.totalSavings,
      };
    }),
    favoriteMerchants: norm.favoriteMerchants,
    favoriteProducts: norm.favoriteProducts,
    customStoreFilters: norm.customStoreFilters,
    staples: norm.staples,
    budgetHistoryCount: norm.budgetHistory.length,
    customAisleOrder: norm.customAisleOrder ?? null,
    aisleOrderByStore: norm.aisleOrderByStore ?? {},
    updatedAt: norm.updatedAt,
  };
}

/**
 * Audit 16 déc. (4.A5) : version masquée d'une carte de fidélité pour les sorties IA en
 * lecture — libellé, programme et 4 derniers caractères du numéro au maximum.
 */
export function maskLoyaltyCardForAiOutput(card: LoyaltyWalletCard): LoyaltyWalletCard {
  const num = (card.cardNumber ?? "").replace(/\s+/g, "");
  const tail = num.slice(-4);
  return { ...card, cardNumber: tail ? `••••${tail}` : "••••" };
}

function findTargetList(
  lists: ShoppingListCollection[],
  activeListId: string | undefined,
  listId?: string,
  listName?: string
): ShoppingListCollection | null {
  if (listId) {
    const byId = lists.find((l) => l.id === listId);
    if (byId) return byId;
  }
  if (listName) {
    const normName = normalizeSearchText(listName);
    const byName =
      lists.find((l) => normalizeSearchText(l.name) === normName) ??
      lists.find((l) => normalizeSearchText(l.name).includes(normName));
    if (byName) return byName;
  }
  return lists.find((l) => l.id === activeListId) ?? lists[0] ?? null;
}

function summarizeFlyerItem(it: FlyerItem) {
  return {
    id: it.id,
    flyerId: it.flyerId,
    merchant: it.merchant,
    name: it.name,
    brand: it.brand,
    price: it.price,
    originalPrice: it.originalPrice,
    priceDisplay: it.priceDisplay,
    discountPercent: it.discountPercent,
    isRebateOnly: Boolean(it.isRebateOnly),
    instantRebateAmount: it.instantRebateAmount ?? null,
    aisle: it.aisle,
    unitBadge: it.unitInfo?.displayBadge ?? null,
    per100g: it.unitInfo?.per100g ?? null,
    perLb: it.unitInfo?.perLb ?? null,
    per100ml: it.unitInfo?.per100ml ?? null,
    dealScore10: offerScore10(it),
    dietaryTags: it.dietaryTags ?? [],
    saleStory: it.saleStory,
    loyaltyInfo: it.loyaltyInfo ?? null,
    trapWarnings: it.trapWarnings ?? [],
    validFrom: it.validFrom,
    validTo: it.validTo,
    cutoutImageUrl: it.cutoutImageUrl,
  };
}

function flyerItemToShoppingEntry(
  item: FlyerItem,
  options: {
    quantity: number;
    isPriceMatch: boolean;
    targetStore: string;
    notes?: string | null;
    couponDiscount?: number | null;
    cashbackDiscount?: number | null;
    loyaltyBonusDollars?: number | null;
    couponNote?: string | null;
  }
): ShoppingListItem {
  return {
    id: makeId("item"),
    name: item.name,
    merchant: item.merchant,
    flyerId: item.flyerId,
    flyerItemId: item.id,
    price: item.price,
    originalPrice: item.originalPrice,
    unitBadge: item.unitInfo?.displayBadge ?? null,
    quantity: Math.max(1, Math.round(options.quantity)),
    aisle: item.aisle,
    checked: false,
    isPriceMatch: options.isPriceMatch,
    priceMatchTargetStore: options.isPriceMatch ? options.targetStore : null,
    cutoutImageUrl: item.cutoutImageUrl,
    validFrom: item.validFrom,
    validTo: item.validTo,
    saleStory: item.saleStory,
    notes: options.notes ?? null,
    couponDiscount: options.couponDiscount ?? null,
    cashbackDiscount: options.cashbackDiscount ?? null,
    loyaltyBonusDollars: options.loyaltyBonusDollars ?? null,
    couponNote: options.couponNote ?? null,
    createdAt: new Date().toISOString(),
  };
}

async function findBestFlyerOfferForQuery(params: {
  query: string;
  postalCode: string;
  halalOnly: boolean;
  merchants?: string[];
  excludeRebateOnly?: boolean;
}): Promise<FlyerItem | null> {
  // Audit déc. 2026 (§7.5) : viande en mode halal = badge 🌙 Halal seulement, « X » et « X halal »
  // cherchés ensemble, jamais de repli sur une viande ordinaire.
  const certified = params.halalOnly && plannerHalalScope(params.query) === "certified";
  const queries = certified
    ? Array.from(
        new Set([
          params.query,
          /halal/i.test(params.query) ? params.query.replace(/\s*halal\s*/gi, " ").trim() : `${params.query} halal`,
        ])
      ).filter(Boolean)
    : [params.query];
  const batches = await Promise.all(
    queries.map((q) => searchFlyerItems(q, params.postalCode).catch(() => [] as FlyerItem[]))
  );
  const seenKeys = new Set<string>();
  const raw = batches.flat().filter((o) => {
    const key = `${o.flyerId}:${o.id}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const allowedMerchants =
    params.merchants && params.merchants.length > 0
      ? new Set(params.merchants.map((m) => normalizeSearchText(m)))
      : null;

  const filtered = raw.filter((it) => {
    if (it.price === null || it.price <= 0) return false;
    if (params.excludeRebateOnly !== false && it.isRebateOnly) return false;
    // V3.5 (P0-3) : jamais de cosmétique / quincaillerie / faux appariement de famille
    if (!passesFoodGuard(it, params.query) || !matchesQueryIntent(it, params.query)) return false;
    if (params.halalOnly && !isPlannerHalalOffer(params.query, it)) return false;
    if (allowedMerchants) {
      const mNorm = normalizeSearchText(it.merchant);
      const matched = Array.from(allowedMerchants).some(
        (allowed) => mNorm.includes(allowed) || allowed.includes(mNorm)
      );
      if (!matched) return false;
    }
    return true;
  });

  if (filtered.length === 0) return null;

  const enriched = await enrichFlyerItemsWithDetails(filtered.slice(0, 10), params.postalCode, 8);
  enriched.sort((a, b) => {
    const ua = a.unitInfo?.per100g ?? a.unitInfo?.per100ml ?? null;
    const ub = b.unitInfo?.per100g ?? b.unitInfo?.per100ml ?? null;
    if (ua !== null && ub !== null && Math.abs(ua - ub) > 0.05) {
      return ua - ub;
    }
    return (a.price ?? 999) - (b.price ?? 999);
  });

  return enriched[0] ?? null;
}

/**
 * Single source of truth for all 24 CirculaireQC AI tools.
 * Consumed by:
 * - Remote MCP Server (`/api/mcp`)
 * - REST AI Gateway (`/api/ai/execute` & `/api/ai/tools/[name]`)
 * - OpenAPI 3.1.0 Generator (`/api/ai/openapi.json`)
 * - AI Discovery Document (`/llms.txt`)
 */
export const AI_TOOLS: readonly AiToolDefinition[] = [
  // --- PROFIL & PREFERENCES ---
  {
    name: "get_profile",
    category: "profil",
    requiresWrite: false,
    title: "Lire le profil complet CirculaireQC",
    description:
      "Retourne l'état complet du profil synchronisé de l'utilisateur : code postal Québec, magasin Imbattable, préférence Halal, budget hebdo, résumé de toutes les listes d'épicerie, magasins favoris, produits surveillés, listes personnalisées de magasins, essentiels, cartes fidélité et apparence.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "update_preferences",
    category: "profil",
    requiresWrite: true,
    title: "Modifier les préférences et réglages du profil",
    description:
      "Met à jour les réglages de l'utilisateur : code postal Québec (ex. H2X1Y4), magasin Imbattable (ex. Maxi, Walmart), préférence Halal, objectif budget hebdo, programmes fidélité actifs, style d'analyse ou thème/apparence.",
    inputSchema: {
      type: "object",
      properties: {
        postalCode: { type: "string", description: "Code postal canadien/québécois (ex. H2X1Y4)" },
        priceMatchStore: { type: "string", description: "Magasin utilisé pour l'Imbattable (ex. Maxi, Walmart)" },
        halalPreference: { type: "boolean", description: "Prioriser les offres Halal et exclure porc/alcool" },
        weeklyBudgetTarget: { type: "number", description: "Objectif de budget hebdomadaire en dollars CAD" },
        loyaltyCards: {
          type: "array",
          items: { type: "string", enum: ["pc_optimum", "scene_plus", "moi"] },
          description: "Programmes de points actifs",
        },
        analyticsViewStyle: {
          type: "string",
          enum: ["essentiel", "courbe", "expert"],
          description: "Style d'affichage des statistiques produit",
        },
        appearance: {
          type: "object",
          description: "Patch partiel d'apparence (uiMode: epure|complet, surface, accent, density, flyerGridStyle, etc.)",
        },
      },
      additionalProperties: false,
    },
  },

  // --- CIRCULAIRES, RECHERCHE & INTELLIGENCE PRIX ---
  {
    name: "list_flyers",
    category: "circulaires",
    requiresWrite: false,
    title: "Lister les circulaires actifs au Québec",
    description:
      "Liste tous les circulaires d'épicerie et pharmacies actifs ou en aperçu pour le code postal de l'utilisateur (Maxi, Super C, IGA, Metro, Provigo, Walmart, Adonis, Costco, Jean Coutu, etc.).",
    inputSchema: {
      type: "object",
      properties: {
        postalCode: { type: "string", description: "Code postal optionnel (défaut : celui du profil)" },
        majorOnly: { type: "boolean", description: "Si true, ne retourne que les grandes bannières alimentaires QC" },
        merchant: { type: "string", description: "Filtrer par nom de bannière (ex. Maxi, Super C, Costco)" },
        category: { type: "string", description: "Filtrer par catégorie Flipp (ex. Groceries, Pharmacy)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_flyer_items",
    category: "circulaires",
    requiresWrite: false,
    title: "Explorer les produits d'un circulaire précis",
    description:
      "Récupère les articles d'un circulaire par son flyerId, avec prix, prix au 100g/lb, note d'aubaine /10, alertes pièges de circulaire et filtres optionnels.",
    inputSchema: {
      type: "object",
      properties: {
        flyerId: { type: "number", description: "Identifiant numérique du circulaire (obtenu via list_flyers)" },
        query: { type: "string", description: "Filtre texte optionnel dans ce circulaire" },
        aisle: { type: "string", description: "Filtre par rayon (ex. Viandes & poissons, Fruits & légumes)" },
        halalOnly: { type: "boolean", description: "Ne montrer que les produits compatibles/étiquetés Halal" },
        minScore10: { type: "number", description: "Note minimale sur 10 (ex. 8 pour les meilleures aubaines)" },
        limit: { type: "number", description: "Nombre maximum d'articles retournés (défaut 40, max 200)" },
      },
      required: ["flyerId"],
      additionalProperties: false,
    },
  },
  {
    name: "search_deals",
    category: "circulaires",
    requiresWrite: false,
    title: "Rechercher et comparer un produit dans tous les circulaires QC",
    description:
      "Recherche un aliment ou une marque dans TOUTES les bannières du Québec + Costco, enrichit automatiquement les prix au 100g/100ml en parallèle et trie par prix, prix unitaire ou note d'aubaine.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Nom du produit à rechercher (ex. beurre, poitrine de poulet, fraises)" },
        postalCode: { type: "string", description: "Code postal optionnel" },
        merchants: {
          type: "array",
          items: { type: "string" },
          description: "Limiter à certaines bannières (ex. ['Maxi', 'Super C', 'IGA'])",
        },
        halalOnly: { type: "boolean", description: "Filtrer pour le Halal (exclut porc/alcool)" },
        maxPrice: { type: "number", description: "Prix maximum en CAD" },
        excludeRebateOnly: {
          type: "boolean",
          description: "Exclure les cartes rabais-seulement sans prix final (ex. Costco '5$ de rabais')",
        },
        sortBy: {
          type: "string",
          enum: ["price", "unit", "score"],
          description: "Critère de tri : price (défaut), unit ($/100g), ou score (note /10)",
        },
        limit: { type: "number", description: "Nombre maximum de résultats (défaut 20, max 60)" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_weekly_promos",
    category: "circulaires",
    requiresWrite: false,
    title: "Obtenir les grandes aubaines et palmarès de la semaine",
    description:
      "Retourne le rapport déterministe des meilleures aubaines de la semaine au Québec : surprises #1, viandes/protéines, fruits & légumes, garde-manger/laitier, points/flash et duel des bannières.",
    inputSchema: {
      type: "object",
      properties: {
        postalCode: { type: "string", description: "Code postal optionnel" },
        halalOnly: { type: "boolean", description: "Mode Halal uniquement" },
        noTrapsOnly: { type: "boolean", description: "Exclure les offres avec pièges (achat multiple, carte obligatoire)" },
        merchants: {
          type: "array",
          items: { type: "string" },
          description: "Restreindre à une liste de bannières précises",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "analyze_product",
    category: "circulaires",
    requiresWrite: false,
    title: "Analyser en profondeur un produit (historique, StatCan QC, concurrents, saison)",
    description:
      "Produit une analyse experte complète : note /10 et /100, verdict, historique réel du magasin vs marché QC, repère officiel Statistique Canada Québec (18-10-0245-01), offres concurrentes (toutes marques ou même marque), alerte réduflation, conseils de congélation et saisonnalité au Québec.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nom exact du produit (ex. Beurre salé Lactantia 454 g)" },
        merchant: { type: "string", description: "Bannière actuelle (ex. Maxi)" },
        price: { type: "number", description: "Prix actuel observé en CAD" },
        originalPrice: { type: "number", description: "Prix régulier barré optionnel" },
        brand: { type: "string", description: "Marque optionnelle" },
        sameBrandOnly: { type: "boolean", description: "Si true, filtre les comparables à la même marque seulement" },
        range: { type: "string", enum: ["30d", "90d", "180d", "365d"], description: "Fenêtre d'historique (défaut 90d)" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "plan_grocery_trip",
    category: "circulaires",
    requiresWrite: false,
    title: "Simuler et optimiser la tournée d'épicerie (1 arrêt, 2 arrêts, Imbattable)",
    description:
      "Compare automatiquement le coût total d'une liste d'aliments selon 3 stratégies (1 seul arrêt + Imbattables, tournée 2 arrêts, ou 1 magasin sans Imbattable) et conseille d'acheter maintenant ou d'attendre jeudi prochain.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              query: { type: "string" },
              quantity: { type: "number" },
              halalOnly: { type: "boolean" },
            },
            required: ["query"],
          },
          description: "Liste d'aliments à optimiser (si omis, utilise les essentiels enregistrés du profil)",
        },
        priceMatchStore: { type: "string", description: "Magasin Imbattable cible (défaut : profil)" },
        halalPreference: { type: "boolean", description: "Prioriser le Halal (défaut : profil)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lookup_barcode",
    category: "circulaires",
    requiresWrite: false,
    title: "Identifier un code-barres (UPC/EAN) et trouver ses spéciaux QC",
    description:
      "Interroge Open Food Facts pour un code-barres (8 à 14 chiffres) et recherche immédiatement les meilleurs prix en circulaire au Québec pour cet article.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Code-barres numérique (8 à 14 chiffres)" },
        postalCode: { type: "string", description: "Code postal optionnel" },
      },
      required: ["code"],
      additionalProperties: false,
    },
  },

  // --- LISTES D'EPICERIE (MULTI-LISTES CRUD + AUTO-AUBAINES) ---
  {
    name: "list_shopping_lists",
    category: "listes",
    requiresWrite: false,
    title: "Lire toutes les listes d'épicerie et leurs articles",
    description:
      "Retourne toutes les listes d'épicerie, la liste active, tous les articles avec prix nets après coupons/remises/points, économies calculées et ordre des rayons.",
    inputSchema: {
      type: "object",
      properties: {
        listId: { type: "string", description: "Optionnel : ne détailler qu'une liste précise" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_shopping_list",
    category: "listes",
    requiresWrite: true,
    title: "Créer une nouvelle liste d'épicerie",
    description:
      "Crée une nouvelle liste d'épicerie nommée (ex. 'Épicerie de la semaine', 'Souper BBQ', 'Costco') et l'active optionnellement.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nom de la nouvelle liste" },
        color: { type: "string", description: "Couleur hex optionnelle (ex. #114B3C, #D94E28, #B87A14)" },
        setActive: { type: "boolean", description: "Activer immédiatement cette liste (défaut true)" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_shopping_list",
    category: "listes",
    requiresWrite: true,
    destructive: true,
    title: "Gérer une liste existante (renommer, activer, vider, supprimer)",
    description:
      "Effectue une action sur une liste d'épicerie existante (par listId ou listName) : rename, set_active, toggle_hidden, clear_items, clear_checked ou delete.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["rename", "set_active", "toggle_hidden", "clear_items", "clear_checked", "delete"],
        },
        listId: { type: "string", description: "ID de la liste ciblée" },
        listName: { type: "string", description: "Nom de la liste ciblée (si listId omis)" },
        newName: { type: "string", description: "Nouveau nom (requis pour action='rename')" },
        color: { type: "string", description: "Nouvelle couleur hex optionnelle" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "add_to_shopping_list",
    category: "listes",
    requiresWrite: true,
    title: "Ajouter un article à une liste (manuel, ID circulaire ou meilleur spécial auto)",
    description:
      "Ajoute un article à la liste active (ou à listId/listName). Si autoFindBestDeal=true, recherche automatiquement la meilleure offre réelle en circulaire QC pour le produit demandé (avec image, prix unitaire, dates de validité et Imbattable auto !).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nom ou recherche de l'article (ex. Beurre salé, Fraises)" },
        autoFindBestDeal: {
          type: "boolean",
          description: "Si true, trouve automatiquement la meilleure offre en circulaire cette semaine",
        },
        flyerId: { type: "number", description: "Optionnel : ID du circulaire si ajout d'un article exact" },
        flyerItemId: { type: "number", description: "Optionnel : ID exact d'un article de circulaire" },
        confirmExpired: {
          type: "boolean",
          description:
            "À mettre à true SEULEMENT si l'utilisateur a confirmé vouloir ajouter une offre expirée (elle ne comptera pas dans le total).",
        },
        listId: { type: "string", description: "ID de la liste cible (défaut : liste active)" },
        listName: { type: "string", description: "Nom de la liste cible (défaut : liste active)" },
        merchants: {
          type: "array",
          items: { type: "string" },
          description: "Bannières autorisées lors de autoFindBestDeal=true",
        },
        halalOnly: { type: "boolean", description: "Forcer le filtre Halal lors de autoFindBestDeal=true" },
        merchant: { type: "string", description: "Magasin (mode manuel)" },
        price: { type: "number", description: "Prix unitaire CAD (mode manuel)" },
        originalPrice: { type: "number", description: "Prix régulier barré optionnel" },
        quantity: { type: "number", description: "Quantité (défaut 1)" },
        aisle: { type: "string", description: "Rayon d'épicerie (classifié automatiquement si omis)" },
        isPriceMatch: { type: "boolean", description: "Marquer comme Imbattable à la caisse" },
        autoPriceMatch: {
          type: "boolean",
          description: "Si true avec autoFindBestDeal, coche Imbattable automatiquement quand la bannière diffère du magasin Imbattable",
        },
        notes: { type: "string", description: "Note personnelle (ex. sans sel, bien mûres)" },
        couponDiscount: { type: "number", description: "Coupon papier/numérique en $ par unité" },
        cashbackDiscount: { type: "number", description: "Remise app (Checkout 51/Caddle/Eclipsa) en $" },
        loyaltyBonusDollars: { type: "number", description: "Bonus points fidélité en $" },
        couponNote: { type: "string", description: "Note coupon/remise" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "bulk_add_to_shopping_list",
    category: "listes",
    requiresWrite: true,
    title: "Construire ou remplir toute une liste d'épicerie optimisée en 1 appel",
    description:
      "Idéal pour créer une épicerie complète ou ajouter les ingrédients d'une recette : passe un tableau d'articles, active autoFindBestDeal=true pour trouver les vrais meilleurs prix des circulaires QC en parallèle, crée optionnellement une nouvelle liste dédiée, et retourne le coût total estimé.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Nom / requête produit" },
              quantity: { type: "number" },
              halalOnly: { type: "boolean" },
              notes: { type: "string" },
              aisle: { type: "string" },
            },
            required: ["name"],
          },
          description: "Tableau d'articles à ajouter (max 30 par appel)",
        },
        createListName: {
          type: "string",
          description: "Optionnel : créer et activer une nouvelle liste portant ce nom avant d'ajouter les articles",
        },
        listId: { type: "string", description: "ID d'une liste existante cible" },
        listName: { type: "string", description: "Nom d'une liste existante cible" },
        autoFindBestDeal: {
          type: "boolean",
          description: "Chercher automatiquement la meilleure aubaine circulaire QC pour chaque article (défaut true)",
        },
        autoPriceMatch: {
          type: "boolean",
          description: "Activer automatiquement Imbattable pour les offres d'autres bannières (défaut true)",
        },
        merchants: {
          type: "array",
          items: { type: "string" },
          description: "Restreindre les circulaires consultés à ces bannières",
        },
        halalOnly: { type: "boolean", description: "Appliquer le filtre Halal à tous les articles" },
      },
      required: ["items"],
      additionalProperties: false,
    },
  },
  {
    name: "update_shopping_item",
    category: "listes",
    requiresWrite: true,
    title: "Modifier un article de la liste (quantité, coché, Imbattable, coupons, déplacer)",
    description:
      "Met à jour un article dans une liste par itemId ou nameMatch : quantité, coché/décoché, prix, notes, Imbattable, cumul coupons/remises/points, ou déplacement vers une autre liste.",
    inputSchema: {
      type: "object",
      properties: {
        itemId: { type: "string", description: "ID exact de l'article" },
        nameMatch: { type: "string", description: "Recherche partielle sur le nom si itemId omis" },
        listId: { type: "string", description: "Liste source (défaut : liste active)" },
        quantity: { type: "number" },
        checked: { type: "boolean" },
        name: { type: "string" },
        merchant: { type: "string" },
        price: { type: "number" },
        aisle: { type: "string" },
        isPriceMatch: { type: "boolean" },
        notes: { type: "string" },
        couponDiscount: { type: "number" },
        cashbackDiscount: { type: "number" },
        loyaltyBonusDollars: { type: "number" },
        couponNote: { type: "string" },
        moveToListId: { type: "string", description: "Déplacer l'article vers une autre liste" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "remove_shopping_item",
    category: "listes",
    requiresWrite: true,
    destructive: true,
    title: "Retirer un article d'une liste d'épicerie",
    description: "Supprime un article d'une liste par itemId ou correspondance sur le nom (nameMatch).",
    inputSchema: {
      type: "object",
      properties: {
        itemId: { type: "string" },
        nameMatch: { type: "string" },
        listId: { type: "string", description: "Liste cible (défaut : liste active)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "set_custom_aisle_order",
    category: "listes",
    requiresWrite: true,
    title: "Personnaliser l'ordre des rayons en magasin",
    description:
      "Définit l'ordre des rayons pour parcourir l'épicerie efficacement (globalement ou spécifiquement pour un magasin comme Maxi, Costco ou IGA).",
    inputSchema: {
      type: "object",
      properties: {
        aisleOrder: {
          type: "array",
          items: { type: "string" },
          description: "Liste ordonnée des rayons (les rayons manquants sont complétés automatiquement)",
        },
        storeName: {
          type: "string",
          description: "Optionnel : nom du magasin pour un parcours dédié (ex. Maxi, Costco). Si omis, ordre global.",
        },
      },
      required: ["aisleOrder"],
      additionalProperties: false,
    },
  },

  // --- FAVORIS, ALERTES & LISTES DE MAGASINS FAVORIS ---
  {
    name: "get_favorites",
    category: "favoris",
    requiresWrite: false,
    title: "Lire les favoris (magasins, produits surveillés, listes de favoris)",
    description:
      "Retourne tous les magasins favoris, tous les produits favoris / alertes prix cibles, et toutes les listes personnalisées de magasins (groupes de filtres favoris).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "manage_favorite_merchant",
    category: "favoris",
    requiresWrite: true,
    title: "Ajouter ou retirer une bannière des magasins favoris",
    description:
      "Épingle ou retire une bannière québécoise (Maxi, Super C, IGA, Metro, Provigo, Walmart, Adonis, Costco, Jean Coutu, etc.) des magasins favoris avec résolution automatique de son logo officiel HD.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "remove"] },
        merchantName: { type: "string", description: "Nom de la bannière (ex. Maxi, Super C, Adonis)" },
        merchantId: { type: "number", description: "Optionnel : merchantId Flipp si connu" },
      },
      required: ["action", "merchantName"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_favorite_product",
    category: "favoris",
    requiresWrite: true,
    title: "Créer, modifier ou supprimer un produit favori / alerte de prix",
    description:
      "Gère les produits favoris surveillés avec prix cible optionnel (ex. Beurre salé ≤ 4,99 $, Poitrine de poulet ≤ 4,49 $/lb).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "update", "remove"] },
        id: { type: "string", description: "ID du favori (pour update/remove)" },
        query: { type: "string", description: "Requête de recherche du produit (ex. beurre salé)" },
        label: { type: "string", description: "Libellé affiché (défaut = query)" },
        targetPrice: { type: "number", description: "Prix cible d'alerte en CAD (null si aucun)" },
        preferredUnit: { type: "string", enum: ["item", "100g", "lb"], description: "Unité du prix cible (défaut item)" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_custom_store_filter",
    category: "favoris",
    requiresWrite: true,
    title: "Créer, modifier ou supprimer une liste personnalisée de magasins favoris",
    description:
      "Crée ou modifie des listes/groupes personnalisés de magasins favoris (ex. 'Mes 3 épiceries du coin' : ['Maxi', 'Super C', 'Adonis'], ou 'Tournée week-end').",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string", description: "ID de la liste (pour update/delete)" },
        name: { type: "string", description: "Nom de la liste de magasins favoris" },
        emoji: { type: "string", description: "Emoji associé (ex. 🛒, 🌙, ⭐, 💰)" },
        merchants: {
          type: "array",
          items: { type: "string" },
          description: "Liste des noms de bannières incluses",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },

  // --- ESSENTIELS, BUDGET & PORTEFEUILLE FIDELITE ---
  {
    name: "manage_staple",
    category: "budget_fidelite",
    requiresWrite: true,
    title: "Gérer les essentiels hebdomadaires du Planificateur",
    description:
      "Liste, ajoute, modifie ou supprime des produits essentiels récurrents utilisés par le Planificateur d'épicerie (ex. lait, œufs, pain, poulet, bananes).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "update", "remove"] },
        id: { type: "string" },
        query: { type: "string", description: "Mot-clé de recherche (ex. poitrine de poulet)" },
        label: { type: "string", description: "Nom affiché (défaut = query)" },
        quantity: { type: "number", description: "Quantité hebdo (défaut 1)" },
        halalOnly: { type: "boolean" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_budget",
    category: "budget_fidelite",
    requiresWrite: true,
    title: "Consulter, archiver un panier ou gérer l'historique Budget",
    description:
      "Consulte le bilan budget & économies, archive la liste d'épicerie active dans l'historique, ajoute une dépense manuelle ou supprime une entrée.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["get", "archive_current_basket", "add_entry", "delete_entry"],
        },
        entryId: { type: "string", description: "ID de l'entrée à supprimer (pour delete_entry)" },
        label: { type: "string", description: "Libellé de la dépense (pour add_entry ou archive)" },
        totalSpent: { type: "number", description: "Montant dépensé en CAD (pour add_entry)" },
        totalSavings: { type: "number", description: "Économies réalisées en CAD (pour add_entry)" },
        priceMatchCount: { type: "number" },
        itemCount: { type: "number" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_loyalty_card",
    category: "budget_fidelite",
    requiresWrite: true,
    title: "Gérer les cartes de fidélité du portefeuille caisse",
    description:
      "Liste, ajoute ou retire des cartes de fidélité (PC Optimum, Scène+, Moi, Costco, Jean Coutu, Adonis, Air Miles ou personnalisée) affichables en code-barres plein écran à la caisse.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "remove"] },
        cardId: { type: "string", description: "ID de la carte à supprimer" },
        programId: {
          type: "string",
          enum: ["pc_optimum", "scene_plus", "moi", "costco", "jean_coutu", "adonis", "air_miles", "custom"],
        },
        label: { type: "string", description: "Nom de la carte (ex. PC Optimum Famille)" },
        cardNumber: { type: "string", description: "Numéro de carte / code-barres" },
        barcodeFormat: { type: "string", enum: ["CODE128", "EAN13", "QR"] },
        color: { type: "string" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
];

export const AI_TOOLS_BY_NAME = new Map<string, AiToolDefinition>(
  AI_TOOLS.map((t) => [t.name, t])
);

export function getAiToolDefinition(name: string): AiToolDefinition | null {
  return AI_TOOLS_BY_NAME.get(name) ?? null;
}

/**
 * Resolves whether a specific tool invocation actually requires write permission.
 * (Read-only sub-actions like manage_budget action="get" or manage_staple action="list"
 *  remain read-only even in read-only AI mode!)
 */
export function toolCallRequiresWrite(
  toolName: string,
  args: Record<string, unknown>
): boolean {
  const def = AI_TOOLS_BY_NAME.get(toolName);
  if (!def) return false;
  if (!def.requiresWrite) return false;
  const action = asString(args.action).toLowerCase();
  if (toolName === "manage_budget" && action === "get") return false;
  if (toolName === "manage_staple" && action === "list") return false;
  if (toolName === "manage_loyalty_card" && action === "list") return false;
  return true;
}

async function saveMutatedProfile(
  next: UserProfileState,
  ctx: AiToolExecutionContext
): Promise<UserProfileState> {
  const nowIso = new Date().toISOString();
  const normalized = ensureNormalizedProfile({
    ...next,
    aiAccess: next.aiAccess
      ? {
          ...next.aiAccess,
          lastUsedAt: nowIso,
          lastAgentName: ctx.agentName ?? next.aiAccess.lastAgentName ?? "Agent IA",
        }
      : undefined,
    updatedAt: nowIso,
  });

  if (ctx.persistProfile) {
    return ctx.persistProfile(normalized);
  }
  return upsertUserProfileStore(normalized);
}

/**
 * Executes any of the 24 CirculaireQC AI tools on behalf of an authenticated user profile.
 */
export async function executeAiTool(
  toolName: string,
  rawArgs: Record<string, unknown> | null | undefined,
  rawProfile: UserProfileState,
  ctx: AiToolExecutionContext = {}
): Promise<AiToolExecutionResult> {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  const profile = ensureNormalizedProfile(rawProfile);

  try {
    switch (toolName) {
      // ================================================================
      // 1. PROFIL & PREFERENCES
      // ================================================================
      case "get_profile": {
        return {
          ok: true,
          data: {
            profile: sanitizeProfileForAiOutput(profile),
            seasonalHighlightsThisMonth: getMonthlyQcHighlights(),
          },
        };
      }

      case "update_preferences": {
        let next = { ...profile };
        const changed: string[] = [];

        if (args.postalCode !== undefined) {
          const clean = asString(args.postalCode).toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(clean)) {
            return {
              ok: false,
              error: `Code postal invalide (« ${args.postalCode} »). Format canadien attendu : ex. H2X1Y4.`,
            };
          }
          next.postalCode = clean;
          changed.push("postalCode");
        }

        if (args.priceMatchStore !== undefined) {
          const store = asString(args.priceMatchStore);
          if (store) {
            next.priceMatchStore = store;
            changed.push("priceMatchStore");
          }
        }

        if (args.halalPreference !== undefined) {
          next.halalPreference = asBoolean(args.halalPreference);
          changed.push("halalPreference");
        }

        if (args.weeklyBudgetTarget !== undefined) {
          const budget = asOptionalNumber(args.weeklyBudgetTarget);
          if (budget === null || budget < 20 || budget > 2000) {
            return { ok: false, error: "weeklyBudgetTarget doit être compris entre 20 et 2000 CAD." };
          }
          next.weeklyBudgetTarget = Math.round(budget);
          changed.push("weeklyBudgetTarget");
        }

        if (Array.isArray(args.loyaltyCards)) {
          next.loyaltyCards = args.loyaltyCards.filter((c): c is LoyaltyProgram =>
            VALID_LOYALTY_PROGRAMS.has(c as LoyaltyProgram)
          );
          changed.push("loyaltyCards");
        }

        if (args.analyticsViewStyle !== undefined) {
          const s = asString(args.analyticsViewStyle) as AnalyticsViewStyle;
          if (s === "essentiel" || s === "courbe" || s === "expert") {
            next.analyticsViewStyle = s;
            changed.push("analyticsViewStyle");
          }
        }

        if (args.appearance && typeof args.appearance === "object") {
          next.appearance = normalizeAppearance({
            ...normalizeAppearance(next.appearance),
            ...(args.appearance as Partial<UserAppearanceSettings>),
          });
          changed.push("appearance");
        }

        if (changed.length === 0) {
          return {
            ok: false,
            error: "Aucun champ valide à modifier n'a été fourni.",
          };
        }

        next = await saveMutatedProfile(next, ctx);
        return {
          ok: true,
          mutatedProfile: next,
          data: {
            message: `Préférences mises à jour (${changed.join(", ")}).`,
            changed,
            profile: sanitizeProfileForAiOutput(next),
          },
        };
      }

      // ================================================================
      // 2. CIRCULAIRES, RECHERCHE & INTELLIGENCE PRIX
      // ================================================================
      case "list_flyers": {
        const postalCode = sanitizePostalCode(asString(args.postalCode) || profile.postalCode);
        const majorOnly = asBoolean(args.majorOnly, false);
        const merchantFilter = normalizeSearchText(asString(args.merchant));
        const categoryFilter = normalizeSearchText(asString(args.category));

        const { flyers } = await fetchFlyersByPostalCode(postalCode);
        const filtered = flyers.filter((f) => {
          if (majorOnly && !f.isMajorQuebecGrocery) return false;
          if (merchantFilter && !normalizeSearchText(f.merchant).includes(merchantFilter)) {
            return false;
          }
          if (
            categoryFilter &&
            !f.categories.some((c) => normalizeSearchText(c).includes(categoryFilter))
          ) {
            return false;
          }
          return true;
        });

        return {
          ok: true,
          data: {
            postalCode,
            count: filtered.length,
            flyers: filtered.map((f) => ({
              id: f.id,
              merchant: f.merchant,
              merchantId: f.merchantId,
              name: f.name,
              status: f.status,
              validFrom: f.validFrom,
              validTo: f.validTo,
              categories: f.categories,
              isMajorQuebecGrocery: f.isMajorQuebecGrocery,
            })),
          },
        };
      }

      case "get_flyer_items": {
        const flyerId = asOptionalNumber(args.flyerId);
        if (!flyerId || flyerId <= 0) {
          return { ok: false, error: "flyerId numérique valide requis (obtiens-le via list_flyers)." };
        }
        const query = normalizeSearchText(asString(args.query));
        const aisle = asString(args.aisle);
        const halalOnly = asBoolean(args.halalOnly, false);
        const minScore10 = asOptionalNumber(args.minScore10);
        const limit = Math.min(200, Math.max(1, Math.round(asOptionalNumber(args.limit) ?? 40)));

        const detail = await fetchFlyerDetail(flyerId, profile.postalCode);
        let items = detail.items;

        if (query) {
          const tokens = query.split(" ").filter(Boolean);
          items = items.filter((it) => {
            const hay = normalizeSearchText(
              `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""} ${it.aisle}`
            );
            return tokens.every((t) => hay.includes(t));
          });
        }
        if (aisle && aisle !== "Tous") {
          const aisleNorm = normalizeSearchText(aisle);
          items = items.filter((it) => normalizeSearchText(it.aisle).includes(aisleNorm));
        }
        if (halalOnly) {
          items = items.filter(
            (it) =>
              (it.dietaryTags ?? []).includes("halal") ||
              !containsPorkOrAlcohol(`${it.name} ${it.description ?? ""}`)
          );
        }
        if (minScore10 !== null) {
          items = items.filter((it) => offerScore10(it) >= minScore10);
        }

        return {
          ok: true,
          data: {
            flyer: {
              id: detail.flyer.id,
              merchant: detail.flyer.merchant,
              name: detail.flyer.name,
              validFrom: detail.flyer.validFrom,
              validTo: detail.flyer.validTo,
              totalItemsInFlyer: detail.items.length,
            },
            matchedCount: items.length,
            returnedCount: Math.min(items.length, limit),
            items: items.slice(0, limit).map(summarizeFlyerItem),
          },
        };
      }

      case "search_deals": {
        const query = asString(args.query);
        if (!query) {
          return { ok: false, error: "Paramètre 'query' requis (ex. 'beurre', 'poitrine de poulet')." };
        }
        const postalCode = sanitizePostalCode(asString(args.postalCode) || profile.postalCode);
        const merchants = asStringArray(args.merchants);
        const halalOnly = asBoolean(args.halalOnly, profile.halalPreference);
        const maxPrice = asOptionalNumber(args.maxPrice);
        const excludeRebateOnly = asBoolean(args.excludeRebateOnly, false);
        const sortBy = asString(args.sortBy) || "price";
        const limit = Math.min(60, Math.max(1, Math.round(asOptionalNumber(args.limit) ?? 20)));

        const rawItems = await searchFlyerItems(query, postalCode);
        const enriched = await enrichFlyerItemsWithDetails(rawItems, postalCode, 16);

        const allowedMerchants =
          merchants.length > 0 ? new Set(merchants.map((m) => normalizeSearchText(m))) : null;

        let filtered = enriched.filter((it) => {
          if (excludeRebateOnly && it.isRebateOnly) return false;
          if (!passesFoodGuard(it, query)) return false;
          if (halalOnly && containsPorkOrAlcohol(`${it.name} ${it.description ?? ""}`)) {
            return false;
          }
          if (maxPrice !== null && (it.price === null || it.price > maxPrice)) {
            return false;
          }
          if (allowedMerchants) {
            const mNorm = normalizeSearchText(it.merchant);
            const ok = Array.from(allowedMerchants).some(
              (a) => mNorm.includes(a) || a.includes(mNorm)
            );
            if (!ok) return false;
          }
          return true;
        });

        filtered = [...filtered].sort((a, b) => {
          if (sortBy === "unit") {
            const ua = a.unitInfo?.per100g ?? a.unitInfo?.per100ml ?? a.unitInfo?.perUnit ?? 9999;
            const ub = b.unitInfo?.per100g ?? b.unitInfo?.per100ml ?? b.unitInfo?.perUnit ?? 9999;
            return ua - ub;
          }
          if (sortBy === "score") {
            return offerScore10(b) - offerScore10(a);
          }
          if (a.isRebateOnly && !b.isRebateOnly) return 1;
          if (!a.isRebateOnly && b.isRebateOnly) return -1;
          return (a.price ?? 9999) - (b.price ?? 9999);
        });

        return {
          ok: true,
          data: {
            query,
            postalCode,
            halalOnly,
            totalFound: filtered.length,
            items: filtered.slice(0, limit).map(summarizeFlyerItem),
          },
        };
      }

      case "get_weekly_promos": {
        const postalCode = sanitizePostalCode(asString(args.postalCode) || profile.postalCode);
        const halalOnly = asBoolean(args.halalOnly, profile.halalPreference);
        const noTrapsOnly = asBoolean(args.noTrapsOnly, false);
        const merchants = asStringArray(args.merchants);

        const { activeRows, historyByKey } = await getWeeklyRecordCandidatesStore({
          postalCode,
          merchants: merchants.length > 0 ? merchants : undefined,
          limit: 900,
        });

        const report = buildWeeklyPromosReport({
          postalCode,
          halalOnly,
          noTrapsOnly,
          backend: getStorageBackend(),
          activeRows,
          historyByKey,
        });

        return {
          ok: true,
          data: {
            postalCode: report.postalCode,
            headline: report.headline,
            weekLabel: report.weekLabel ?? null,
            stats: report.stats,
            bannerLeaderboard: report.bannerLeaderboard,
            biggestSurprises: report.biggestSurprises.slice(0, 12).map((p) => ({
              ...summarizeFlyerItem(p),
              surpriseTag: p.surpriseTag,
              surpriseReason: p.surpriseReason,
              surpriseScore: p.surpriseScore,
              isHistoricalLow: p.isHistoricalLow,
              seasonBadge: p.seasonBadge,
            })),
            proteinShocks: report.proteinShocks.slice(0, 8).map(summarizeFlyerItem),
            produceSurprises: report.produceSurprises.slice(0, 8).map(summarizeFlyerItem),
            pantryDairyHits: report.pantryDairyHits.slice(0, 8).map(summarizeFlyerItem),
            loyaltyAndFlash: report.loyaltyAndFlash.slice(0, 8).map(summarizeFlyerItem),
          },
        };
      }

      case "analyze_product": {
        const name = asString(args.name);
        if (!name) return { ok: false, error: "Paramètre 'name' requis." };
        const merchant = asString(args.merchant) || "Épicerie QC";
        const price = asOptionalNumber(args.price);
        const originalPrice = asOptionalNumber(args.originalPrice);
        const brand = asString(args.brand) || null;
        const sameBrandOnly = asBoolean(args.sameBrandOnly, false);
        const rawRange = asString(args.range) as TimeRangeKey;
        const range: TimeRangeKey =
          rawRange === "30d" || rawRange === "90d" || rawRange === "180d" || rawRange === "365d"
            ? rawRange
            : "90d";

        const analytics = await buildProductAnalytics({
          name,
          brand,
          price,
          originalPrice,
          merchant,
          postalCode: profile.postalCode,
          range,
        });

        const comparables = sameBrandOnly
          ? analytics.comparables.filter((c) => c.isSameBrand)
          : analytics.comparables;

        const aisle = classifyAisle(name);
        return {
          ok: true,
          data: {
            ...analytics,
            comparables: comparables.slice(0, 15),
            storageAdvice: getStorageAdvice(name, aisle),
            seasonalityQc: getProductSeasonality(name),
          },
        };
      }

      case "plan_grocery_trip": {
        const rawItems = Array.isArray(args.items) ? args.items : null;
        const staples: StapleItem[] = rawItems
          ? rawItems
              .map((entry, idx): StapleItem | null => {
                if (typeof entry === "string") {
                  const trimmed = entry.trim();
                  if (!trimmed) return null;
                  return {
                    id: `ad-hoc-${idx}`,
                    query: trimmed,
                    label: trimmed,
                    quantity: 1,
                    halalOnly: false,
                  };
                }
                const obj = entry as Record<string, unknown>;
                const q = asString(obj.query || obj.name);
                if (!q) return null;
                return {
                  id: `ad-hoc-${idx}`,
                  query: q,
                  label: q,
                  quantity: Math.max(1, Math.round(asOptionalNumber(obj.quantity) ?? 1)),
                  halalOnly: asBoolean(obj.halalOnly, false),
                };
              })
              .filter((s): s is StapleItem => s !== null)
              .slice(0, 20)
          : profile.staples.slice(0, 20);

        if (staples.length === 0) {
          return {
            ok: true,
            data: {
              postalCode: profile.postalCode,
              message:
                "Aucun produit fourni ni essentiel enregistré dans le profil. Passe un tableau `items` ou ajoute des essentiels via `manage_staple`.",
              results: [],
              simulations: [],
            },
          };
        }

        const priceMatchStore = asString(args.priceMatchStore) || profile.priceMatchStore;
        const halalPref =
          args.halalPreference !== undefined
            ? asBoolean(args.halalPreference)
            : profile.halalPreference;
        const activeLoyalty = new Set<LoyaltyProgram>(profile.loyaltyCards);
        const now = Date.now();

        const effectivePrice = (it: FlyerItem): number | null => {
          if (it.price === null) return null;
          if (
            it.loyaltyInfo &&
            it.loyaltyInfo.netPrice !== null &&
            activeLoyalty.has(it.loyaltyInfo.program)
          ) {
            return it.loyaltyInfo.netPrice;
          }
          return it.price;
        };

        const results = await Promise.all(
          staples.map(async (staple) => {
            // Audit déc. 2026 (§7.5) : même règle que le Planificateur — viande badgée 🌙 Halal seulement
            // (« X » et « X halal », sans repli non halal) ; lait, œufs… sans porc, alcool ni gélatine.
            const halal = Boolean(staple.halalOnly) || halalPref;
            const certified = halal && plannerHalalScope(staple.query) === "certified";
            const queries = certified
              ? Array.from(
                  new Set([
                    staple.query,
                    /halal/i.test(staple.query)
                      ? staple.query.replace(/\s*halal\s*/gi, " ").trim()
                      : `${staple.query} halal`,
                  ])
                ).filter(Boolean)
              : [staple.query];
            const batches = await Promise.all(
              queries.map((q) => searchFlyerItems(q, profile.postalCode).catch(() => [] as FlyerItem[]))
            );
            const seen = new Set<string>();
            const raw = batches.flat().filter((o) => {
              const key = `${o.flyerId}:${o.id}`;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });
            const filtered = filterPlannerOffers(staple.query, raw, { halal });

            const activeOffers: FlyerItem[] = [];
            const previewOffers: FlyerItem[] = [];
            for (const o of filtered) {
              const vf = o.validFrom ? Date.parse(o.validFrom) : NaN;
              if (!Number.isNaN(vf) && vf > now) previewOffers.push(o);
              else activeOffers.push(o);
            }
            const sortBest = (arr: FlyerItem[]) =>
              [...arr].sort((a, b) => (effectivePrice(a) ?? 999) - (effectivePrice(b) ?? 999));

            const sortedActive = sortBest(activeOffers);
            const sortedPreview = sortBest(previewOffers);
            const bestActive = sortedActive[0] ?? null;
            const bestPreview = sortedPreview[0] ?? null;

            let timingAdvice: "buy_now" | "wait_next_week" | "neutral" = "neutral";
            let timingMessage = bestActive
              ? `Meilleur prix chez ${bestActive.merchant} (${formatCAD(effectivePrice(bestActive))}).`
              : "Aucun rabais en circulaire cette semaine.";

            if (bestActive && bestPreview) {
              const diff =
                Math.round(((effectivePrice(bestActive) ?? 999) - (effectivePrice(bestPreview) ?? 999)) * 100) /
                100;
              if (diff >= 0.35) {
                timingAdvice = "wait_next_week";
                timingMessage = `Attends jeudi : baisse de ${formatCAD(diff)} prévue chez ${bestPreview.merchant}.`;
              } else if (diff <= -0.35) {
                timingAdvice = "buy_now";
                timingMessage = `Achète avant mercredi soir chez ${bestActive.merchant} (${formatCAD(Math.abs(diff))} de moins que jeudi prochain).`;
              }
            }

            return {
              staple,
              bestActive: bestActive ? summarizeFlyerItem(bestActive) : null,
              bestPreview: bestPreview ? summarizeFlyerItem(bestPreview) : null,
              timingAdvice,
              timingMessage,
              _rawActive: sortedActive.slice(0, 6),
            };
          })
        );

        const priced = results.filter((r) => r._rawActive.length > 0);
        const merchantFreq = new Map<string, number>();
        for (const r of priced) {
          for (const m of new Set(r._rawActive.map((o) => o.merchant))) {
            merchantFreq.set(m, (merchantFreq.get(m) ?? 0) + 1);
          }
        }
        const topMerchants = Array.from(merchantFreq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([m]) => m);

        const priceAt = (r: (typeof priced)[number], store: string) => {
          const exact = r._rawActive.find((o) => o.merchant.toLowerCase() === store.toLowerCase());
          if (exact) return (effectivePrice(exact) ?? 0) * r.staple.quantity;
          const cheapest = effectivePrice(r._rawActive[0]) ?? 0;
          return Math.round(cheapest * 1.18 * r.staple.quantity * 100) / 100;
        };

        const singles = topMerchants.map((store) => ({
          store,
          total: Math.round(priced.reduce((s, r) => s + priceAt(r, store), 0) * 100) / 100,
          covered: priced.filter((r) => r._rawActive.some((o) => o.merchant === store)).length,
        }));
        const bestSingle = [...singles].sort((a, b) => a.total - b.total)[0] ?? null;
        const worstSingle = singles.length ? Math.max(...singles.map((s) => s.total)) : 0;

        let bestTwo: { stores: [string, string]; total: number; covered: number } | null = null;
        for (let i = 0; i < topMerchants.length; i++) {
          for (let j = i + 1; j < topMerchants.length; j++) {
            const s1 = topMerchants[i];
            const s2 = topMerchants[j];
            const total =
              Math.round(
                priced.reduce((s, r) => s + Math.min(priceAt(r, s1), priceAt(r, s2)), 0) * 100
              ) / 100;
            const covered = priced.filter((r) =>
              r._rawActive.some((o) => o.merchant === s1 || o.merchant === s2)
            ).length;
            if (!bestTwo || total < bestTwo.total) {
              bestTwo = { stores: [s1, s2], total, covered };
            }
          }
        }

        let optimalTotal = 0;
        let priceMatchCount = 0;
        for (const r of priced) {
          const best = r._rawActive[0];
          optimalTotal += (effectivePrice(best) ?? 0) * r.staple.quantity;
          if (best.merchant.toLowerCase() !== priceMatchStore.toLowerCase()) {
            priceMatchCount += 1;
          }
        }
        optimalTotal = Math.round(optimalTotal * 100) / 100;

        return {
          ok: true,
          data: {
            postalCode: profile.postalCode,
            priceMatchStore,
            estimatedOptimalTotal: optimalTotal,
            simulations: [
              {
                mode: "price_match_one_stop",
                title: `1 seul arrêt chez ${priceMatchStore} + Imbattables`,
                stores: [priceMatchStore],
                estimatedTotal: optimalTotal,
                coveredItems: priced.length,
                totalItems: priced.length,
                priceMatchCount,
                savingsVsWorst: Math.max(0, Math.round((worstSingle - optimalTotal) * 100) / 100),
              },
              ...(bestTwo
                ? [
                    {
                      mode: "two_stores",
                      title: `Tournée 2 arrêts (${bestTwo.stores[0]} + ${bestTwo.stores[1]})`,
                      stores: bestTwo.stores,
                      estimatedTotal: bestTwo.total,
                      coveredItems: bestTwo.covered,
                      totalItems: priced.length,
                      priceMatchCount: 0,
                      savingsVsWorst: Math.max(
                        0,
                        Math.round((worstSingle - bestTwo.total) * 100) / 100
                      ),
                    },
                  ]
                : []),
              ...(bestSingle
                ? [
                    {
                      mode: "single_store",
                      title: `Tout acheter chez ${bestSingle.store} (sans Imbattable)`,
                      stores: [bestSingle.store],
                      estimatedTotal: bestSingle.total,
                      coveredItems: bestSingle.covered,
                      totalItems: priced.length,
                      priceMatchCount: 0,
                      savingsVsWorst: Math.max(
                        0,
                        Math.round((worstSingle - bestSingle.total) * 100) / 100
                      ),
                    },
                  ]
                : []),
            ],
            results: results.map(({ _rawActive: _ignore, ...rest }) => {
              void _ignore;
              return rest;
            }),
          },
        };
      }

      case "lookup_barcode": {
        const cleanCode = asString(args.code).replace(/[^0-9]/g, "");
        if (cleanCode.length < 6 || cleanCode.length > 14) {
          return { ok: false, error: "Code-barres invalide (entre 6 et 14 chiffres requis)." };
        }
        const postalCode = sanitizePostalCode(asString(args.postalCode) || profile.postalCode);
        const { result, httpStatus } = await lookupBarcodeAndPromos({
          code: cleanCode,
          postalCode,
        });
        if (!result.found && httpStatus >= 500) {
          return { ok: false, error: result.error ?? "Base de codes-barres temporairement indisponible." };
        }
        return {
          ok: true,
          data: {
            found: result.found,
            code: result.code,
            formattedCode: result.formattedCode,
            symbology: result.symbology,
            product: result.product
              ? {
                  name: result.product.name,
                  brand: result.product.brand,
                  quantity: result.product.quantity,
                  isHalalLabeled: result.product.isHalalLabeled,
                  source: result.product.source,
                }
              : null,
            promoVerdict: result.promoVerdict ?? null,
            offers: result.annotatedOffers.slice(0, 10).map((a) => ({
              ...summarizeFlyerItem(a.offer),
              matchLevel: a.matchLevel,
              timingStatus: a.timingStatus,
              caution: a.caution,
            })),
          },
        };
      }

      // ================================================================
      // 3. LISTES D'EPICERIE (MULTI-LISTES CRUD + AUTO-AUBAINES)
      // ================================================================
      case "list_shopping_lists": {
        const lists = profile.shoppingLists ?? [];
        const filterId = asString(args.listId);
        const selected = filterId ? lists.filter((l) => l.id === filterId) : lists;

        return {
          ok: true,
          data: {
            activeListId: profile.activeListId,
            priceMatchStore: profile.priceMatchStore,
            customAisleOrder: normalizeAisleOrder(profile.customAisleOrder),
            aisleOrderByStore: profile.aisleOrderByStore ?? {},
            lists: selected.map((l) => {
              const metrics = computeListMetrics(l.items);
              return {
                id: l.id,
                name: l.name,
                color: l.color,
                hidden: l.hidden,
                isActive: l.id === profile.activeListId,
                metrics,
                items: l.items.map((it) => ({
                  ...it,
                  netPricing: computeItemNetPricing(it),
                })),
              };
            }),
          },
        };
      }

      case "create_shopping_list": {
        const name = asString(args.name);
        if (!name) return { ok: false, error: "Le nom de la liste ('name') est requis." };

        const existing = profile.shoppingLists ?? [];
        const color = asString(args.color) || VALID_LIST_COLORS[existing.length % VALID_LIST_COLORS.length];
        const setActive = asBoolean(args.setActive, true);
        const newList: ShoppingListCollection = {
          id: makeId("list"),
          name: name.slice(0, 60),
          color,
          hidden: false,
          items: [],
          createdAt: new Date().toISOString(),
        };

        const nextLists = [...existing, newList];
        const nextActiveId = setActive ? newList.id : profile.activeListId;
        const activeItems =
          nextLists.find((l) => l.id === nextActiveId)?.items ?? newList.items;

        const saved = await saveMutatedProfile(
          {
            ...profile,
            shoppingLists: nextLists,
            activeListId: nextActiveId,
            shoppingList: activeItems,
          },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `Liste « ${newList.name} » créée${setActive ? " et activée" : ""}.`,
            list: newList,
            totalLists: nextLists.length,
          },
        };
      }

      case "manage_shopping_list": {
        const action = asString(args.action);
        const lists = profile.shoppingLists ?? [];
        const target = findTargetList(
          lists,
          profile.activeListId,
          asString(args.listId) || undefined,
          asString(args.listName) || undefined
        );
        if (!target) {
          return { ok: false, error: "Liste d'épicerie introuvable." };
        }

        let nextLists = [...lists];
        let nextActiveId = profile.activeListId;
        let message = "";

        if (action === "rename") {
          const newName = asString(args.newName);
          if (!newName) return { ok: false, error: "'newName' requis pour action='rename'." };
          const nextColor = asString(args.color) || target.color;
          nextLists = nextLists.map((l) =>
            l.id === target.id ? { ...l, name: newName.slice(0, 60), color: nextColor } : l
          );
          message = `Liste renommée en « ${newName} ».`;
        } else if (action === "set_active") {
          nextLists = nextLists.map((l) => (l.id === target.id ? { ...l, hidden: false } : l));
          nextActiveId = target.id;
          message = `Liste « ${target.name} » activée.`;
        } else if (action === "toggle_hidden") {
          const visibleCount = nextLists.filter((l) => !l.hidden).length;
          if (!target.hidden && visibleCount <= 1) {
            return { ok: false, error: "Impossible de masquer la dernière liste visible." };
          }
          nextLists = nextLists.map((l) =>
            l.id === target.id ? { ...l, hidden: !l.hidden } : l
          );
          if (nextActiveId === target.id && !target.hidden) {
            nextActiveId = nextLists.find((l) => !l.hidden)?.id ?? nextLists[0].id;
          }
          message = `Visibilité de « ${target.name} » mise à jour.`;
        } else if (action === "clear_items") {
          nextLists = nextLists.map((l) => (l.id === target.id ? { ...l, items: [] } : l));
          message = `Tous les articles de « ${target.name} » ont été retirés.`;
        } else if (action === "clear_checked") {
          const before = target.items.length;
          nextLists = nextLists.map((l) =>
            l.id === target.id ? { ...l, items: l.items.filter((i) => !i.checked) } : l
          );
          const after = nextLists.find((l) => l.id === target.id)?.items.length ?? 0;
          message = `${before - after} article(s) coché(s) retiré(s) de « ${target.name} ».`;
        } else if (action === "delete") {
          if (nextLists.length <= 1) {
            return {
              ok: false,
              error: "Impossible de supprimer la dernière liste. Utilise action='clear_items' pour la vider.",
            };
          }
          nextLists = nextLists.filter((l) => l.id !== target.id);
          if (nextActiveId === target.id) {
            nextActiveId = nextLists.find((l) => !l.hidden)?.id ?? nextLists[0].id;
          }
          message = `Liste « ${target.name} » supprimée.`;
        } else {
          return { ok: false, error: `Action de liste inconnue : « ${action} ».` };
        }

        const activeItems =
          nextLists.find((l) => l.id === nextActiveId)?.items ?? nextLists[0].items;
        const saved = await saveMutatedProfile(
          {
            ...profile,
            shoppingLists: nextLists,
            activeListId: nextActiveId,
            shoppingList: activeItems,
          },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: { message, activeListId: saved.activeListId, totalLists: nextLists.length },
        };
      }

      case "add_to_shopping_list": {
        const lists = profile.shoppingLists ?? [];
        const target = findTargetList(
          lists,
          profile.activeListId,
          asString(args.listId) || undefined,
          asString(args.listName) || undefined
        );
        if (!target) return { ok: false, error: "Liste d'épicerie cible introuvable." };

        const quantity = Math.max(1, Math.round(asOptionalNumber(args.quantity) ?? 1));
        const autoFind = asBoolean(args.autoFindBestDeal, false);
        const autoPM = asBoolean(args.autoPriceMatch, true);
        const explicitPM = args.isPriceMatch !== undefined ? asBoolean(args.isPriceMatch) : null;
        const notes = asString(args.notes) || null;
        const couponDiscount = asOptionalNumber(args.couponDiscount);
        const cashbackDiscount = asOptionalNumber(args.cashbackDiscount);
        const loyaltyBonusDollars = asOptionalNumber(args.loyaltyBonusDollars);
        const couponNote = asString(args.couponNote) || null;
        const flyerId = asOptionalNumber(args.flyerId);
        const flyerItemId = asOptionalNumber(args.flyerItemId);
        const nameInput = asString(args.name);

        let entry: ShoppingListItem | null = null;
        let matchedSource: "flyer_exact" | "auto_best_deal" | "manual" = "manual";

        if (flyerId && flyerItemId) {
          const detail = await fetchFlyerDetail(flyerId, profile.postalCode);
          const found = detail.items.find((it) => it.id === flyerItemId);
          if (!found) {
            return { ok: false, error: `Article #${flyerItemId} introuvable dans le circulaire #${flyerId}.` };
          }
          // Audit déc. 2026 (§9.4) : une offre expirée exige la confirmation de l'utilisateur.
          const expiry = resolveOfferTiming(found);
          if (expiry.isExpired && !asBoolean(args.confirmExpired, false)) {
            return {
              ok: false,
              error: `Offre expirée (${expiry.detailLabel}). Demande à l'utilisateur s'il veut l'ajouter quand même comme rappel (hors total), puis relance avec confirmExpired: true.`,
            };
          }
          const isPM =
            explicitPM !== null
              ? explicitPM
              : autoPM && found.merchant.toLowerCase() !== profile.priceMatchStore.toLowerCase();
          entry = flyerItemToShoppingEntry(found, {
            quantity,
            isPriceMatch: isPM,
            targetStore: profile.priceMatchStore,
            notes,
            couponDiscount,
            cashbackDiscount,
            loyaltyBonusDollars,
            couponNote,
          });
          matchedSource = "flyer_exact";
        } else if (autoFind && nameInput) {
          const best = await findBestFlyerOfferForQuery({
            query: nameInput,
            postalCode: profile.postalCode,
            halalOnly: asBoolean(args.halalOnly, profile.halalPreference),
            merchants: asStringArray(args.merchants),
          });
          if (best) {
            const isPM =
              explicitPM !== null
                ? explicitPM
                : autoPM && best.merchant.toLowerCase() !== profile.priceMatchStore.toLowerCase();
            entry = flyerItemToShoppingEntry(best, {
              quantity,
              isPriceMatch: isPM,
              targetStore: profile.priceMatchStore,
              notes,
              couponDiscount,
              cashbackDiscount,
              loyaltyBonusDollars,
              couponNote,
            });
            matchedSource = "auto_best_deal";
          }
        }

        if (!entry) {
          if (!nameInput) {
            return { ok: false, error: "Spécifie 'name' (ou 'flyerId' + 'flyerItemId') pour ajouter un article." };
          }
          const rawAisle = asString(args.aisle);
          const aisle: GroceryAisle = VALID_AISLES.has(rawAisle)
            ? (rawAisle as GroceryAisle)
            : classifyAisle(nameInput, notes);
          const price = asOptionalNumber(args.price);
          const originalPrice = asOptionalNumber(args.originalPrice);
          const merchant = asString(args.merchant) || "Ajout IA";
          const isPM = Boolean(explicitPM);

          entry = {
            id: makeId("item"),
            name: nameInput,
            merchant,
            flyerId: null,
            flyerItemId: null,
            price,
            originalPrice,
            unitBadge: null,
            quantity,
            aisle,
            checked: false,
            isPriceMatch: isPM,
            priceMatchTargetStore: isPM ? profile.priceMatchStore : null,
            cutoutImageUrl: null,
            validFrom: null,
            validTo: null,
            saleStory: null,
            notes,
            couponDiscount,
            cashbackDiscount,
            loyaltyBonusDollars,
            couponNote,
            createdAt: new Date().toISOString(),
          };
          matchedSource = "manual";
        }

        // Merge quantity if same flyerItemId already exists in target list
        const nextItems =
          entry.flyerItemId !== null &&
          target.items.some((i) => i.flyerItemId === entry!.flyerItemId)
            ? target.items.map((i) =>
                i.flyerItemId === entry!.flyerItemId
                  ? { ...i, quantity: i.quantity + entry!.quantity }
                  : i
              )
            : [entry, ...target.items];

        const nextLists = lists.map((l) => (l.id === target.id ? { ...l, items: nextItems } : l));
        const activeItems =
          nextLists.find((l) => l.id === profile.activeListId)?.items ?? nextItems;
        const saved = await saveMutatedProfile(
          {
            ...profile,
            shoppingLists: nextLists,
            shoppingList: activeItems,
          },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `« ${entry.name} » ajouté à « ${target.name} » (${entry.merchant}${
              entry.price !== null ? ` · ${formatCAD(entry.price)}` : ""
            }).`,
            matchedSource,
            listId: target.id,
            listName: target.name,
            item: entry,
            listMetrics: computeListMetrics(nextItems),
          },
        };
      }

      case "bulk_add_to_shopping_list": {
        const rawItems = Array.isArray(args.items) ? args.items.slice(0, 30) : [];
        if (rawItems.length === 0) {
          return { ok: false, error: "Tableau 'items' non vide requis (max 30 articles)." };
        }

        let lists = [...(profile.shoppingLists ?? [])];
        let nextActiveId = profile.activeListId;
        const createListName = asString(args.createListName);
        let target: ShoppingListCollection | null = null;

        if (createListName) {
          target = {
            id: makeId("list"),
            name: createListName.slice(0, 60),
            color: VALID_LIST_COLORS[lists.length % VALID_LIST_COLORS.length],
            hidden: false,
            items: [],
            createdAt: new Date().toISOString(),
          };
          lists = [...lists, target];
          nextActiveId = target.id;
        } else {
          target = findTargetList(
            lists,
            profile.activeListId,
            asString(args.listId) || undefined,
            asString(args.listName) || undefined
          );
        }

        if (!target) return { ok: false, error: "Liste d'épicerie cible introuvable." };

        const autoFind = asBoolean(args.autoFindBestDeal, true);
        const autoPM = asBoolean(args.autoPriceMatch, true);
        const merchants = asStringArray(args.merchants);
        const globalHalal = asBoolean(args.halalOnly, profile.halalPreference);

        const resolvedEntries = await Promise.all(
          rawItems.map(async (raw) => {
            const obj =
              typeof raw === "string"
                ? { name: raw }
                : (raw as Record<string, unknown>);
            const name = asString(obj.name || obj.query);
            if (!name) return null;
            const quantity = Math.max(1, Math.round(asOptionalNumber(obj.quantity) ?? 1));
            const itemHalal =
              obj.halalOnly !== undefined ? asBoolean(obj.halalOnly) : globalHalal;
            const notes = asString(obj.notes) || null;
            const rawAisle = asString(obj.aisle);

            if (autoFind) {
              const best = await findBestFlyerOfferForQuery({
                query: name,
                postalCode: profile.postalCode,
                halalOnly: itemHalal,
                merchants,
              });
              if (best) {
                const isPM =
                  autoPM &&
                  best.merchant.toLowerCase() !== profile.priceMatchStore.toLowerCase();
                return {
                  matchedFlyer: true,
                  requestedName: name,
                  entry: flyerItemToShoppingEntry(best, {
                    quantity,
                    isPriceMatch: isPM,
                    targetStore: profile.priceMatchStore,
                    notes,
                  }),
                };
              }
            }

            const aisle: GroceryAisle = VALID_AISLES.has(rawAisle)
              ? (rawAisle as GroceryAisle)
              : classifyAisle(name, notes);
            return {
              matchedFlyer: false,
              requestedName: name,
              entry: {
                id: makeId("item"),
                name,
                merchant: "Ajout IA",
                flyerId: null,
                flyerItemId: null,
                price: null,
                originalPrice: null,
                unitBadge: null,
                quantity,
                aisle,
                checked: false,
                isPriceMatch: false,
                priceMatchTargetStore: null,
                cutoutImageUrl: null,
                validFrom: null,
                validTo: null,
                saleStory: null,
                notes,
                createdAt: new Date().toISOString(),
              } satisfies ShoppingListItem,
            };
          })
        );

        const validResults = resolvedEntries.filter(
          (r): r is NonNullable<typeof r> => r !== null
        );
        const newEntries = validResults.map((r) => r.entry);
        const nextItems = [...newEntries, ...target.items];
        const nextLists = lists.map((l) => (l.id === target!.id ? { ...l, items: nextItems } : l));
        const activeItems =
          nextLists.find((l) => l.id === nextActiveId)?.items ?? nextItems;

        const saved = await saveMutatedProfile(
          {
            ...profile,
            shoppingLists: nextLists,
            activeListId: nextActiveId,
            shoppingList: activeItems,
          },
          ctx
        );

        const matchedCount = validResults.filter((r) => r.matchedFlyer).length;
        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `${newEntries.length} article(s) ajouté(s) à « ${target.name} » (${matchedCount} avec vrai rabais circulaire QC).`,
            listId: target.id,
            listName: target.name,
            addedCount: newEntries.length,
            matchedFlyerDealsCount: matchedCount,
            listMetrics: computeListMetrics(nextItems),
            addedItems: validResults.map((r) => ({
              requestedName: r.requestedName,
              matchedFlyer: r.matchedFlyer,
              id: r.entry.id,
              name: r.entry.name,
              merchant: r.entry.merchant,
              price: r.entry.price,
              unitBadge: r.entry.unitBadge,
              isPriceMatch: r.entry.isPriceMatch,
              aisle: r.entry.aisle,
              quantity: r.entry.quantity,
            })),
          },
        };
      }

      case "update_shopping_item": {
        const lists = profile.shoppingLists ?? [];
        const sourceList = findTargetList(
          lists,
          profile.activeListId,
          asString(args.listId) || undefined
        );
        if (!sourceList) return { ok: false, error: "Liste introuvable." };

        const itemId = asString(args.itemId);
        const nameMatch = normalizeSearchText(asString(args.nameMatch));
        const found = itemId
          ? sourceList.items.find((i) => i.id === itemId)
          : nameMatch
            ? sourceList.items.find((i) => normalizeSearchText(i.name).includes(nameMatch))
            : null;
        if (!found) {
          return { ok: false, error: "Article introuvable dans cette liste." };
        }

        const updated: ShoppingListItem = { ...found };
        if (args.quantity !== undefined) {
          const q = asOptionalNumber(args.quantity);
          if (q !== null) updated.quantity = Math.max(1, Math.round(q));
        }
        if (args.checked !== undefined) updated.checked = asBoolean(args.checked);
        if (args.name !== undefined && asString(args.name)) updated.name = asString(args.name);
        if (args.merchant !== undefined && asString(args.merchant)) {
          updated.merchant = asString(args.merchant);
        }
        if (args.price !== undefined) updated.price = asOptionalNumber(args.price);
        if (args.aisle !== undefined && VALID_AISLES.has(asString(args.aisle))) {
          updated.aisle = asString(args.aisle) as GroceryAisle;
        }
        if (args.isPriceMatch !== undefined) {
          const pm = asBoolean(args.isPriceMatch);
          updated.isPriceMatch = pm;
          updated.priceMatchTargetStore = pm ? profile.priceMatchStore : null;
        }
        if (args.notes !== undefined) updated.notes = asString(args.notes) || null;
        if (args.couponDiscount !== undefined) {
          updated.couponDiscount = asOptionalNumber(args.couponDiscount);
        }
        if (args.cashbackDiscount !== undefined) {
          updated.cashbackDiscount = asOptionalNumber(args.cashbackDiscount);
        }
        if (args.loyaltyBonusDollars !== undefined) {
          updated.loyaltyBonusDollars = asOptionalNumber(args.loyaltyBonusDollars);
        }
        if (args.couponNote !== undefined) updated.couponNote = asString(args.couponNote) || null;

        const moveToListId = asString(args.moveToListId);
        let nextLists: ShoppingListCollection[];

        if (moveToListId && moveToListId !== sourceList.id) {
          const destList = lists.find((l) => l.id === moveToListId);
          if (!destList) {
            return { ok: false, error: `Liste de destination '${moveToListId}' introuvable.` };
          }
          nextLists = lists.map((l) => {
            if (l.id === sourceList.id) {
              return { ...l, items: l.items.filter((i) => i.id !== found.id) };
            }
            if (l.id === destList.id) {
              return { ...l, items: [updated, ...l.items] };
            }
            return l;
          });
        } else {
          nextLists = lists.map((l) =>
            l.id === sourceList.id
              ? { ...l, items: l.items.map((i) => (i.id === found.id ? updated : i)) }
              : l
          );
        }

        const activeItems =
          nextLists.find((l) => l.id === profile.activeListId)?.items ?? nextLists[0].items;
        const saved = await saveMutatedProfile(
          { ...profile, shoppingLists: nextLists, shoppingList: activeItems },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `Article « ${updated.name} » mis à jour.`,
            item: updated,
            netPricing: computeItemNetPricing(updated),
          },
        };
      }

      case "remove_shopping_item": {
        const lists = profile.shoppingLists ?? [];
        const sourceList = findTargetList(
          lists,
          profile.activeListId,
          asString(args.listId) || undefined
        );
        if (!sourceList) return { ok: false, error: "Liste introuvable." };

        const itemId = asString(args.itemId);
        const nameMatch = normalizeSearchText(asString(args.nameMatch));
        const found = itemId
          ? sourceList.items.find((i) => i.id === itemId)
          : nameMatch
            ? sourceList.items.find((i) => normalizeSearchText(i.name).includes(nameMatch))
            : null;
        if (!found) {
          return { ok: false, error: "Article introuvable dans cette liste." };
        }

        const nextLists = lists.map((l) =>
          l.id === sourceList.id
            ? { ...l, items: l.items.filter((i) => i.id !== found.id) }
            : l
        );
        const activeItems =
          nextLists.find((l) => l.id === profile.activeListId)?.items ?? nextLists[0].items;
        const saved = await saveMutatedProfile(
          { ...profile, shoppingLists: nextLists, shoppingList: activeItems },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `« ${found.name} » retiré de « ${sourceList.name} ».`,
            removedItemId: found.id,
          },
        };
      }

      case "set_custom_aisle_order": {
        const rawOrder = asStringArray(args.aisleOrder).filter((a): a is GroceryAisle =>
          VALID_AISLES.has(a)
        );
        if (rawOrder.length === 0) {
          return {
            ok: false,
            error: `Aucun rayon valide fourni. Rayons supportés : ${ALL_GROCERY_AISLES.join(", ")}.`,
          };
        }
        const normalizedOrder = normalizeAisleOrder(rawOrder);
        const storeName = asString(args.storeName);

        const next: UserProfileState = storeName
          ? {
              ...profile,
              aisleOrderByStore: {
                ...(profile.aisleOrderByStore ?? {}),
                [storeName]: normalizedOrder,
              },
            }
          : {
              ...profile,
              customAisleOrder: normalizedOrder,
            };

        const saved = await saveMutatedProfile(next, ctx);
        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: storeName
              ? `Parcours des rayons enregistré pour ${storeName}.`
              : "Ordre global des rayons mis à jour.",
            storeName: storeName || null,
            aisleOrder: normalizedOrder,
          },
        };
      }

      // ================================================================
      // 4. FAVORIS, ALERTES & LISTES DE MAGASINS FAVORIS
      // ================================================================
      case "get_favorites": {
        return {
          ok: true,
          data: {
            favoriteMerchants: profile.favoriteMerchants,
            favoriteProducts: profile.favoriteProducts,
            customStoreFilters: profile.customStoreFilters ?? [],
          },
        };
      }

      case "manage_favorite_merchant": {
        const action = asString(args.action);
        const merchantName = asString(args.merchantName);
        if (!merchantName) {
          return { ok: false, error: "Paramètre 'merchantName' requis." };
        }
        const normName = normalizeSearchText(merchantName);

        if (action === "remove") {
          const nextMerchants = profile.favoriteMerchants.filter(
            (m) => normalizeSearchText(m.merchantName) !== normName
          );
          const saved = await saveMutatedProfile(
            { ...profile, favoriteMerchants: nextMerchants },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: `« ${merchantName} » retiré des magasins favoris.`,
              favoriteMerchants: nextMerchants,
            },
          };
        }

        if (action !== "add") {
          return { ok: false, error: "action doit être 'add' ou 'remove'." };
        }

        let resolvedId = asOptionalNumber(args.merchantId) ?? 0;
        let resolvedName = merchantName;
        let resolvedLogo: string | null = resolveHighResBannerLogo(merchantName, null);

        if (!resolvedId) {
          try {
            const { flyers } = await fetchFlyersByPostalCode(profile.postalCode);
            const matched = flyers.find(
              (f) =>
                normalizeSearchText(f.merchant) === normName ||
                normalizeSearchText(f.merchant).includes(normName)
            );
            if (matched) {
              resolvedId = matched.merchantId;
              resolvedName = matched.merchant;
              resolvedLogo = resolveHighResBannerLogo(matched.merchant, matched.merchantLogo);
            }
          } catch {
            // fallback to deterministic hash ID if Flipp is unreachable
          }
        }
        if (!resolvedId) {
          // Deterministic positive integer ID from merchantName
          let hash = 0;
          for (let i = 0; i < normName.length; i++) {
            hash = (hash * 31 + normName.charCodeAt(i)) % 900000;
          }
          resolvedId = 100000 + Math.abs(hash);
        }

        const entry: FavoriteMerchant = {
          merchantId: resolvedId,
          merchantName: resolvedName,
          merchantLogo: resolvedLogo,
        };
        const deduped = profile.favoriteMerchants.filter(
          (m) =>
            m.merchantId !== entry.merchantId &&
            normalizeSearchText(m.merchantName) !== normalizeSearchText(entry.merchantName)
        );
        const nextMerchants = [...deduped, entry];
        const saved = await saveMutatedProfile(
          { ...profile, favoriteMerchants: nextMerchants },
          ctx
        );

        return {
          ok: true,
          mutatedProfile: saved,
          data: {
            message: `« ${entry.merchantName} » ajouté aux magasins favoris.`,
            merchant: entry,
            favoriteMerchants: nextMerchants,
          },
        };
      }

      case "manage_favorite_product": {
        const action = asString(args.action);
        const id = asString(args.id);
        const query = asString(args.query);
        const label = asString(args.label) || query;
        const targetPrice =
          args.targetPrice === null ? null : asOptionalNumber(args.targetPrice);
        const rawUnit = asString(args.preferredUnit);
        const preferredUnit: FavoriteProduct["preferredUnit"] =
          rawUnit === "100g" || rawUnit === "lb" ? rawUnit : "item";

        if (action === "add") {
          if (!query) return { ok: false, error: "Paramètre 'query' requis pour ajouter un favori." };
          const entry: FavoriteProduct = {
            id: makeId("fav"),
            query,
            label: label || query,
            targetPrice,
            preferredUnit,
            createdAt: new Date().toISOString(),
          };
          const nextFavs = [
            entry,
            ...profile.favoriteProducts.filter(
              (p) => normalizeSearchText(p.label) !== normalizeSearchText(entry.label)
            ),
          ];
          const saved = await saveMutatedProfile(
            { ...profile, favoriteProducts: nextFavs },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: `Produit favori « ${entry.label} » créé${
                targetPrice !== null ? ` (alerte ≤ ${formatCAD(targetPrice)})` : ""
              }.`,
              favoriteProduct: entry,
              totalFavoriteProducts: nextFavs.length,
            },
          };
        }

        if (action === "update") {
          const matchTarget = id
            ? profile.favoriteProducts.find((p) => p.id === id)
            : profile.favoriteProducts.find(
                (p) =>
                  normalizeSearchText(p.label) === normalizeSearchText(label) ||
                  normalizeSearchText(p.query) === normalizeSearchText(query)
              );
          if (!matchTarget) {
            return { ok: false, error: "Produit favori introuvable à mettre à jour." };
          }
          const updated: FavoriteProduct = {
            ...matchTarget,
            query: query || matchTarget.query,
            label: asString(args.label) || matchTarget.label,
            targetPrice: args.targetPrice !== undefined ? targetPrice : matchTarget.targetPrice,
            preferredUnit: rawUnit ? preferredUnit : matchTarget.preferredUnit,
          };
          const nextFavs = profile.favoriteProducts.map((p) =>
            p.id === matchTarget.id ? updated : p
          );
          const saved = await saveMutatedProfile(
            { ...profile, favoriteProducts: nextFavs },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Favori « ${updated.label} » mis à jour.`, favoriteProduct: updated },
          };
        }

        if (action === "remove") {
          const normLabel = normalizeSearchText(label || query);
          const nextFavs = profile.favoriteProducts.filter((p) => {
            if (id && p.id === id) return false;
            if (!id && normLabel && (normalizeSearchText(p.label) === normLabel || normalizeSearchText(p.query) === normLabel)) {
              return false;
            }
            return true;
          });
          const saved = await saveMutatedProfile(
            { ...profile, favoriteProducts: nextFavs },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: "Produit favori supprimé.",
              removedCount: profile.favoriteProducts.length - nextFavs.length,
              totalFavoriteProducts: nextFavs.length,
            },
          };
        }

        return { ok: false, error: "action doit être 'add', 'update' ou 'remove'." };
      }

      case "manage_custom_store_filter": {
        const action = asString(args.action);
        const existing = profile.customStoreFilters ?? [];
        const id = asString(args.id);
        const name = asString(args.name);
        const emoji = asString(args.emoji) || "⭐";
        const merchants = asStringArray(args.merchants);

        if (action === "create") {
          if (!name) return { ok: false, error: "Paramètre 'name' requis pour créer une liste de magasins favoris." };
          if (merchants.length === 0) {
            return { ok: false, error: "Fournis au moins une bannière dans 'merchants' (ex. ['Maxi', 'Super C'])." };
          }
          const created: CustomStoreFilter = {
            id: makeId("filter"),
            name: name.slice(0, 50),
            emoji,
            merchants,
            createdAt: new Date().toISOString(),
          };
          const nextFilters = [created, ...existing];
          const saved = await saveMutatedProfile(
            { ...profile, customStoreFilters: nextFilters },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: `Liste de magasins favoris « ${created.emoji} ${created.name} » créée (${merchants.join(", ")}).`,
              customStoreFilter: created,
              totalCustomStoreFilters: nextFilters.length,
            },
          };
        }

        if (action === "update") {
          const found = id
            ? existing.find((f) => f.id === id)
            : existing.find((f) => normalizeSearchText(f.name) === normalizeSearchText(name));
          if (!found) return { ok: false, error: "Liste de magasins favoris introuvable." };
          const updated: CustomStoreFilter = {
            ...found,
            name: name || found.name,
            emoji: asString(args.emoji) || found.emoji,
            merchants: merchants.length > 0 ? merchants : found.merchants,
          };
          const nextFilters = existing.map((f) => (f.id === found.id ? updated : f));
          const saved = await saveMutatedProfile(
            { ...profile, customStoreFilters: nextFilters },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Liste « ${updated.name} » mise à jour.`, customStoreFilter: updated },
          };
        }

        if (action === "delete") {
          const normName = normalizeSearchText(name);
          const nextFilters = existing.filter((f) => {
            if (id && f.id === id) return false;
            if (!id && normName && normalizeSearchText(f.name) === normName) return false;
            return true;
          });
          const saved = await saveMutatedProfile(
            { ...profile, customStoreFilters: nextFilters },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: "Liste de magasins favoris supprimée.",
              removedCount: existing.length - nextFilters.length,
              customStoreFilters: nextFilters,
            },
          };
        }

        return { ok: false, error: "action doit être 'create', 'update' ou 'delete'." };
      }

      // ================================================================
      // 5. ESSENTIELS, BUDGET & PORTEFEUILLE FIDELITE
      // ================================================================
      case "manage_staple": {
        const action = asString(args.action);
        if (action === "list") {
          return { ok: true, data: { staples: profile.staples } };
        }
        const id = asString(args.id);
        const query = asString(args.query);
        const label = asString(args.label) || query;

        if (action === "add") {
          if (!query) return { ok: false, error: "Paramètre 'query' requis." };
          const entry: StapleItem = {
            id: makeId("staple"),
            query,
            label: label || query,
            quantity: Math.max(1, Math.round(asOptionalNumber(args.quantity) ?? 1)),
            halalOnly: asBoolean(args.halalOnly, false),
          };
          const nextStaples = [
            entry,
            ...profile.staples.filter(
              (s) => normalizeSearchText(s.query) !== normalizeSearchText(entry.query)
            ),
          ];
          const saved = await saveMutatedProfile({ ...profile, staples: nextStaples }, ctx);
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Essentiel « ${entry.label} » ajouté.`, staple: entry, staples: nextStaples },
          };
        }

        if (action === "update") {
          const found = id
            ? profile.staples.find((s) => s.id === id)
            : profile.staples.find(
                (s) =>
                  normalizeSearchText(s.query) === normalizeSearchText(query) ||
                  normalizeSearchText(s.label) === normalizeSearchText(label)
              );
          if (!found) return { ok: false, error: "Essentiel introuvable." };
          const updated: StapleItem = {
            ...found,
            query: query || found.query,
            label: asString(args.label) || found.label,
            quantity:
              args.quantity !== undefined
                ? Math.max(1, Math.round(asOptionalNumber(args.quantity) ?? found.quantity))
                : found.quantity,
            halalOnly:
              args.halalOnly !== undefined ? asBoolean(args.halalOnly) : found.halalOnly,
          };
          const nextStaples = profile.staples.map((s) => (s.id === found.id ? updated : s));
          const saved = await saveMutatedProfile({ ...profile, staples: nextStaples }, ctx);
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Essentiel « ${updated.label} » mis à jour.`, staple: updated },
          };
        }

        if (action === "remove") {
          const normQ = normalizeSearchText(query || label);
          const nextStaples = profile.staples.filter((s) => {
            if (id && s.id === id) return false;
            if (!id && normQ && (normalizeSearchText(s.query) === normQ || normalizeSearchText(s.label) === normQ)) {
              return false;
            }
            return true;
          });
          const saved = await saveMutatedProfile({ ...profile, staples: nextStaples }, ctx);
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: "Essentiel supprimé.",
              removedCount: profile.staples.length - nextStaples.length,
              staples: nextStaples,
            },
          };
        }

        return { ok: false, error: "action doit être 'list', 'add', 'update' ou 'remove'." };
      }

      case "manage_budget": {
        const action = asString(args.action) || "get";
        if (action === "get") {
          const totalSpentAll = profile.budgetHistory.reduce((s, b) => s + b.totalSpent, 0);
          const totalSavingsAll = profile.budgetHistory.reduce((s, b) => s + b.totalSavings, 0);
          return {
            ok: true,
            data: {
              weeklyBudgetTarget: profile.weeklyBudgetTarget,
              entriesCount: profile.budgetHistory.length,
              cumulativeSpent: Math.round(totalSpentAll * 100) / 100,
              cumulativeSavings: Math.round(totalSavingsAll * 100) / 100,
              entries: profile.budgetHistory,
            },
          };
        }

        if (action === "archive_current_basket") {
          const lists = profile.shoppingLists ?? [];
          const active = lists.find((l) => l.id === profile.activeListId) ?? lists[0];
          if (!active || active.items.length === 0) {
            return { ok: false, error: "La liste active est vide : rien à archiver dans Budget." };
          }
          const metrics = computeListMetrics(active.items);
          const entry: BudgetEntry = {
            id: makeId("b"),
            date: new Date().toISOString(),
            label: asString(args.label) || active.name,
            totalSpent: Math.round(metrics.netTotal * 100) / 100,
            totalSavings: Math.round(metrics.totalSavings * 100) / 100,
            priceMatchCount: metrics.priceMatchCount,
            itemCount: active.items.length,
          };
          const nextHistory = [entry, ...profile.budgetHistory];
          const saved = await saveMutatedProfile(
            { ...profile, budgetHistory: nextHistory },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: `Panier « ${entry.label} » archivé dans Budget (${formatCAD(entry.totalSpent)}, économies ${formatCAD(entry.totalSavings)}).`,
              entry,
            },
          };
        }

        if (action === "add_entry") {
          const totalSpent = asOptionalNumber(args.totalSpent);
          if (totalSpent === null || totalSpent < 0) {
            return { ok: false, error: "Paramètre 'totalSpent' numérique >= 0 requis." };
          }
          const entry: BudgetEntry = {
            id: makeId("b"),
            date: new Date().toISOString(),
            label: asString(args.label) || "Épicerie",
            totalSpent: Math.round(totalSpent * 100) / 100,
            totalSavings: Math.round((asOptionalNumber(args.totalSavings) ?? 0) * 100) / 100,
            priceMatchCount: Math.max(0, Math.round(asOptionalNumber(args.priceMatchCount) ?? 0)),
            itemCount: Math.max(1, Math.round(asOptionalNumber(args.itemCount) ?? 1)),
          };
          const nextHistory = [entry, ...profile.budgetHistory];
          const saved = await saveMutatedProfile(
            { ...profile, budgetHistory: nextHistory },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Entrée budget « ${entry.label} » enregistrée.`, entry },
          };
        }

        if (action === "delete_entry") {
          const entryId = asString(args.entryId);
          if (!entryId) return { ok: false, error: "Paramètre 'entryId' requis." };
          const nextHistory = profile.budgetHistory.filter((b) => b.id !== entryId);
          const saved = await saveMutatedProfile(
            { ...profile, budgetHistory: nextHistory },
            ctx
          );
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: "Entrée budget supprimée.",
              removedCount: profile.budgetHistory.length - nextHistory.length,
            },
          };
        }

        return { ok: false, error: `Action budget inconnue : « ${action} ».` };
      }

      case "manage_loyalty_card": {
        const action = asString(args.action) || "list";
        const cards = profile.loyaltyWallet ?? [];

        if (action === "list") {
          // Audit 16 déc. (4.A5) : « list » est une LECTURE (exemptée du droit d'écriture) —
          // elle ne doit jamais exposer les numéros complets, comme get_profile le fait déjà.
          return { ok: true, data: { cards: cards.map(maskLoyaltyCardForAiOutput) } };
        }

        if (action === "add") {
          const rawProgram = asString(args.programId) as LoyaltyWalletProgramId;
          const programId: LoyaltyWalletProgramId = VALID_WALLET_PROGRAMS.has(rawProgram)
            ? rawProgram
            : "custom";
          const cardNumber = asString(args.cardNumber).replace(/\s+/g, "");
          if (!cardNumber || cardNumber.length < 4) {
            return { ok: false, error: "Paramètre 'cardNumber' valide (min 4 caractères) requis." };
          }
          const rawFormat = asString(args.barcodeFormat).toUpperCase();
          const barcodeFormat: LoyaltyWalletCard["barcodeFormat"] =
            rawFormat === "EAN13" || rawFormat === "QR" ? rawFormat : "CODE128";

          const card: LoyaltyWalletCard = {
            id: makeId("card"),
            programId,
            label: asString(args.label) || programId.replace("_", " ").toUpperCase(),
            cardNumber,
            barcodeFormat,
            color: asString(args.color) || WALLET_DEFAULT_COLORS[programId],
            createdAt: new Date().toISOString(),
          };
          const nextCards = [card, ...cards];
          const saved = await saveMutatedProfile({ ...profile, loyaltyWallet: nextCards }, ctx);
          return {
            ok: true,
            mutatedProfile: saved,
            data: { message: `Carte « ${card.label} » ajoutée au portefeuille.`, card },
          };
        }

        if (action === "remove") {
          const cardId = asString(args.cardId);
          if (!cardId) return { ok: false, error: "Paramètre 'cardId' requis." };
          const nextCards = cards.filter((c) => c.id !== cardId);
          const saved = await saveMutatedProfile({ ...profile, loyaltyWallet: nextCards }, ctx);
          return {
            ok: true,
            mutatedProfile: saved,
            data: {
              message: "Carte retirée du portefeuille.",
              removedCount: cards.length - nextCards.length,
            },
          };
        }

        return { ok: false, error: "action doit être 'list', 'add' ou 'remove'." };
      }

      default:
        return {
          ok: false,
          error: `Outil IA inconnu : « ${toolName} ». Appelle tools/list ou GET /api/ai/execute pour la liste des 24 outils disponibles.`,
        };
    }
  } catch (err) {
    console.error(`[AI Tool ${toolName}]`, err);
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Erreur lors de l'exécution de ${toolName} : ${err.message}`
          : `Erreur interne lors de l'exécution de ${toolName}.`,
    };
  }
}

export const MCP_RESOURCES = [
  {
    uri: "circulaireqc://profile",
    name: "Profil utilisateur CirculaireQC",
    description: "Préférences, code postal QC, magasin Imbattable, budget et résumé des listes.",
    mimeType: "application/json",
  },
  {
    uri: "circulaireqc://lists",
    name: "Listes d'épicerie actives",
    description: "Toutes les listes d'épicerie, articles, coupons, totaux nets et ordre des rayons.",
    mimeType: "application/json",
  },
  {
    uri: "circulaireqc://favorites",
    name: "Favoris & listes de magasins",
    description: "Magasins favoris, produits surveillés avec prix cibles et listes personnalisées de bannières.",
    mimeType: "application/json",
  },
  {
    uri: "circulaireqc://promos",
    name: "Grandes promotions de la semaine (Québec)",
    description: "Palmarès déterministe des meilleures aubaines actuelles et duel des bannières QC.",
    mimeType: "application/json",
  },
] as const;

export async function readMcpResource(
  uri: string,
  profile: UserProfileState
): Promise<{ ok: true; mimeType: string; text: string } | { ok: false; error: string }> {
  if (uri === "circulaireqc://profile") {
    const res = await executeAiTool("get_profile", {}, profile);
    return res.ok
      ? { ok: true, mimeType: "application/json", text: JSON.stringify(res.data, null, 2) }
      : { ok: false, error: res.error ?? "Erreur lecture profil" };
  }
  if (uri === "circulaireqc://lists") {
    const res = await executeAiTool("list_shopping_lists", {}, profile);
    return res.ok
      ? { ok: true, mimeType: "application/json", text: JSON.stringify(res.data, null, 2) }
      : { ok: false, error: res.error ?? "Erreur lecture listes" };
  }
  if (uri === "circulaireqc://favorites") {
    const res = await executeAiTool("get_favorites", {}, profile);
    return res.ok
      ? { ok: true, mimeType: "application/json", text: JSON.stringify(res.data, null, 2) }
      : { ok: false, error: res.error ?? "Erreur lecture favoris" };
  }
  if (uri === "circulaireqc://promos") {
    const res = await executeAiTool("get_weekly_promos", {}, profile);
    return res.ok
      ? { ok: true, mimeType: "application/json", text: JSON.stringify(res.data, null, 2) }
      : { ok: false, error: res.error ?? "Erreur lecture promotions" };
  }
  return { ok: false, error: `Ressource MCP inconnue : ${uri}` };
}

/**
 * Generates an OpenAPI 3.1.0 schema dynamically from AI_TOOLS for ChatGPT Custom GPT Actions,
 * Gemini Function Calling, LangChain, and REST agent SDKs.
 */
export function buildOpenApiSpec(origin: string) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const paths: Record<string, unknown> = {};

  for (const tool of AI_TOOLS) {
    paths[`/api/ai/tools/${tool.name}`] = {
      post: {
        operationId: tool.name,
        summary: tool.title,
        description: `${tool.description}${
          tool.requiresWrite ? " [Nécessite les permissions d'écriture]" : " [Lecture seule]"
        }`,
        tags: [tool.category],
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: tool.inputSchema,
            },
          },
        },
        responses: {
          "200": {
            description: "Résultat structuré de l'outil IA CirculaireQC",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    tool: { type: "string" },
                    data: { type: "object" },
                  },
                },
              },
            },
          },
          "401": { description: "Clé API IA manquante ou invalide" },
          "403": { description: "Accès IA désactivé ou mode lecture seule actif" },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "CirculaireQC — API Complète pour Intelligences Artificielles",
      version: "1.0.0",
      description:
        "Interface officielle dédiée aux agents IA (ChatGPT Actions, Claude MCP, Cursor, Gemini, agents HTTP) pour consulter les circulaires d'épicerie du Québec, comparer les prix au 100g, analyser l'historique Statistique Canada, gérer les favoris, créer des listes de magasins favoris et bâtir des listes d'épicerie optimisées synchronisées en temps réel.",
    },
    servers: [{ url: cleanOrigin, description: "CirculaireQC Production" }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Clé API personnelle générée dans CirculaireQC → Réglages → Connexion IA (format cqc_...)",
        },
        apiKeyHeader: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Alternative à Authorization: Bearer",
        },
      },
    },
    paths,
  };
}

/**
 * Generates `/llms.txt` standard AI agent discovery documentation.
 */
export function buildLlmsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const lines: string[] = [
    "# CirculaireQC — Interface officielle pour Intelligences Artificielles",
    "",
    "> Plateforme québécoise de circulaires d'épicerie, comparaison de prix au 100g/lb, suivi d'historique (Supabase + Statistique Canada Québec 18-10-0245-01), listes d'épicerie multi-listes, preuve Imbattable (Price Match), favoris et budget.",
    "",
    "## Connexion directe sans passer par l'interface humaine",
    `- **Serveur MCP (Streamable HTTP / JSON-RPC 2.0)** : ${cleanOrigin}/api/mcp`,
    `- **Passerelle REST unifiée** : POST ${cleanOrigin}/api/ai/execute (body: { "tool": "...", "arguments": { ... } })`,
    `- **Endpoints REST nommés** : POST ${cleanOrigin}/api/ai/tools/{tool_name}`,
    `- **Schéma OpenAPI 3.1.0 (ChatGPT Actions / Gemini)** : ${cleanOrigin}/api/ai/openapi.json`,
    "",
    "## Authentification",
    "- Génère ta clé personnelle dans **CirculaireQC → Réglages (⚙️) → Connexion IA**.",
    "- Passe l'en-tête `Authorization: Bearer cqc_...` (ou `X-API-Key: cqc_...`). En-têtes uniquement : jamais la clé en paramètre d'URL (?apiKey= est refusé).",
    "- Toutes les modifications (listes, favoris, préférences, budget) sont sauvegardées dans le cloud et apparaissent automatiquement sur l'ordinateur et le téléphone de l'utilisateur en quelques secondes.",
    "",
    `## Les ${AI_TOOLS.length} outils disponibles`,
    "",
  ];

  for (const t of AI_TOOLS) {
    lines.push(
      `- \`${t.name}\` (${t.requiresWrite ? "écriture" : "lecture"}) : ${t.title} — ${t.description}`
    );
  }

  lines.push(
    "",
    "## Ressources MCP en lecture directe",
    ...MCP_RESOURCES.map((r) => `- \`${r.uri}\` : ${r.name} — ${r.description}`)
  );

  return lines.join("\n");
}
