export type FlyerStatus = "preview" | "new" | "active" | "ending_soon";

export type DietaryTag = "halal" | "quebec" | "bio" | "sans_gluten";

export type LoyaltyProgram = "pc_optimum" | "scene_plus" | "moi";

export interface LoyaltyRewardInfo {
  program: LoyaltyProgram;
  programLabel: string;
  points: number;
  dollarValue: number;
  netPrice: number | null;
}

export interface ShrinkflationAlert {
  detected: boolean;
  categoryLabel: string;
  currentAmount: number;
  referenceAmount: number;
  unit: "g" | "ml";
  shrinkPercent: number;
  message: string;
}

export type FlyerTrapType =
  | "multi_buy_required"
  | "member_only"
  | "quantity_limit"
  | "short_duration"
  | "per_100g_illusion";

export interface FlyerTrapWarning {
  type: FlyerTrapType;
  emoji: string;
  badge: string;
  title: string;
  detail: string;
  severity: "warning" | "info";
}

export interface FlyerSummary {
  id: number;
  merchant: string;
  merchantId: number;
  merchantLogo: string | null;
  name: string;
  validFrom: string;
  validTo: string;
  availableFrom: string;
  categories: string[];
  thumbnailUrl: string | null;
  path: string | null;
  width: number;
  height: number;
  resolutions: number[];
  postalCode: string;
  status: FlyerStatus;
  isMajorQuebecGrocery: boolean;
  /**
   * Audit 16 déc. 2026 (5.B3, Costco) : vrai quand la source n'a donné aucune période de validité —
   * `validFrom`/`validTo` valent alors la seule date connue (la publication), pas une durée inventée.
   */
  datesEstimated?: boolean;
}

export interface FlyerPage {
  id: number;
  page: number;
  name: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type WeightDisplayUnit = "100g" | "lb";

export interface NormalizedUnitInfo {
  quantity: number;
  rawUnit: string;
  per100g: number | null;
  perLb: number | null;
  per100ml: number | null;
  perUnit: number | null;
  displayBadge: string | null;
  secondaryBadge: string | null;
  isEstimated?: boolean;
  /** Fourchette de format variable au poids : borne basse en $/100g et $/lb pour conversion fluide. */
  per100gLow?: number | null;
  perLbLow?: number | null;
  /** V4 : décomposition multipack (ex. 4 × 250 ml → packCount=4, 1,75 $/can.) */
  packCount?: number | null;
  containerType?: string | null;
  perContainerPrice?: number | null;
  perContainerBadge?: string | null;
  formatSummary?: string | null;
  /**
   * Audit déc. 2026 (§4.5) : le PRIX est au poids (« 4,77 $/lb », « 1,49 $/100 g »). Absent quand
   * l'article a seulement un format (sac de 100 g à 2,99 $ : prix du sac, pas « 2,99 $/100 g »).
   */
  pricedPer?: "lb" | "kg" | "100g" | null;
  /** Audit déc. 2026 (§4.5) : poids ou volume aberrant → « Prix à vérifier », aucun prix unitaire. */
  needsCheck?: boolean;
}

export interface FlyerItem {
  id: number;
  flyerId: number;
  merchant: string;
  merchantId?: number;
  merchantLogo?: string | null;
  name: string;
  brand: string | null;
  description: string | null;
  saleStory: string | null;
  price: number | null;
  originalPrice: number | null;
  priceDisplay: string;
  prePriceText: string | null;
  postPriceText: string | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  left: number;
  right: number;
  top: number;
  bottom: number;
  pageNumber?: number;
  aisle: GroceryAisle;
  normalizedKey: string;
  unitInfo: NormalizedUnitInfo | null;
  discountPercent: number | null;
  isRebateOnly?: boolean;
  instantRebateAmount?: number | null;
  dietaryTags?: DietaryTag[];
  loyaltyInfo?: LoyaltyRewardInfo | null;
  shrinkflation?: ShrinkflationAlert | null;
  trapWarnings?: FlyerTrapWarning[];
  /**
   * V3.6 (QA 3) : autres prix du MÊME article (même bannière, même nom) dans le même circulaire.
   * La grille n'affiche qu'une carte (prix le plus bas) avec la mention « aussi X $ ».
   */
  priceVariants?: FlyerPriceVariant[];
  /** Audit déc. 2026 (§4.2) : prix réservé aux membres (Scène+, Moi, PC Optimum…) + prix sans carte. */
  memberPricing?: FlyerMemberPricing | null;
  /** Audit déc. 2026 (§4.4) : offre groupée « 3 pour 5 $ » ; `price` est alors le prix d'UNE unité. */
  multiBuy?: FlyerMultiBuy | null;
  /** Audit déc. 2026 (§4.2-4.3) : unité du prix affiché quand il est au poids (« lb », « kg », « 100g »). */
  priceUnit?: "lb" | "kg" | "100g" | null;
  /** Mention légale Flipp (« prix spécial 4.99 », « Sans carte Scène+ 2.49 »…). */
  disclaimerText?: string | null;
  /**
   * Audit déc. 2026 (§4.5) : le prix unitaire calculé n'a pas passé le contrôle « prix unitaire ×
   * quantité ≈ prix total » ou le format déduit est aberrant → afficher « prix à vérifier ».
   */
  unitPriceCheck?: "a_verifier" | null;
  /** Audit déc. 2026 (§3.1) : vrai quand le détail Flipp (conditions, format) a bien été lu. */
  detailChecked?: boolean;
  /** Option C : verdict historique concis calculé d'après les relevés passés vérifiés. */
  historyVerdict?: ProductHistoryVerdict | null;
}

export type ProductHistoryVerdictStatus =
  | "all_time_low"
  | "near_low"
  | "cheaper_before"
  | "below_regular"
  | "above_regular"
  | "building";

export interface ProductHistoryVerdict {
  status: ProductHistoryVerdictStatus;
  /** Nombre de semaines distinctes observées en circulaire (hors relevés réguliers rayon). */
  weeksObserved: number;
  /** Nombre total de relevés vérifiés utilisés. */
  snapshotCount: number;
  /** Échelle utilisée pour comparer le passé au présent ("unit" si formats variés / au poids). */
  basis: "unit" | "price";
  dimension?: "g" | "ml" | "u" | null;
  bestPastPrice: number | null;
  bestPastPer100g?: number | null;
  bestPastPerLb?: number | null;
  bestPastPer100ml?: number | null;
  bestPastMerchant: string | null;
  bestPastDate: string | null;
  bestPastWeek: string | null;
  /** Vrai prix régulier hors-circulaire relevé en rayon (Option D). */
  shelfRegularPrice?: number | null;
  shelfRegularPer100g?: number | null;
  shelfRegularPerLb?: number | null;
  shelfRegularPer100ml?: number | null;
  shelfRegularBasis?: "unit" | "price" | null;
  shelfRegularMerchant?: string | null;
  shelfRegularDate?: string | null;
  /** Écart en % vs le meilleur prix passé (négatif = moins cher aujourd'hui). */
  pctVsBestPast: number | null;
  /** Écart en % vs le prix régulier rayon (négatif = vrai rabais, >= 0 = faux spécial). */
  pctVsShelfRegular?: number | null;
}

export interface RegularPriceObservationInput {
  merchant: string;
  productName: string;
  price: number;
  formatLabel?: string | null;
  brand?: string | null;
  sourceUrl?: string | null;
  observedAt?: string | null;
}

export interface RegularPriceSyncTarget {
  query: string;
  label: string;
  source: "favorite" | "staple";
  halalOnly?: boolean;
}

export interface FlyerMemberPricing {
  programLabel: string;
  nonMemberPrice: number | null;
}

export interface FlyerMultiBuy {
  quantity: number;
  total: number;
  singlePrice: number | null;
}

export interface FlyerPriceVariant {
  id: number;
  price: number | null;
  priceDisplay: string;
  /**
   * Audit 16 déc. 2026 (5.B4) : format de CETTE variante (« 500 g », « 1 kg »…) — avant, seul le
   * prix était conservé et deux formats différents devenaient indistinguables.
   */
  formatLabel?: string | null;
}

export type WeeklyRecordKind = "historical_low" | "rare_discount";

export interface WeeklyRecordItem extends FlyerItem {
  recordKind: WeeklyRecordKind;
  recordLabel: string;
  historicalMin: number | null;
  historicalMedian: number | null;
  historicalWeeksCount: number;
  quickScore10: number;
}

export interface WeeklyRecordsResponse {
  postalCode: string;
  halalOnly: boolean;
  historicalLows: WeeklyRecordItem[];
  rareDiscounts: WeeklyRecordItem[];
  totalAnalyzed: number;
  backend: "supabase" | "sqlite";
}

export interface FlyerDetailResponse {
  flyer: FlyerSummary;
  pages: FlyerPage[];
  items: FlyerItem[];
  recordedCount: number;
  /** Audit 16 déc. 2026 (4.B2) : faux si le détail de certaines offres n'a pas pu être lu. */
  complete?: boolean;
  incompleteCount?: number;
}

export type GroceryAisle =
  | "Fruits & légumes"
  | "Viandes & poissons"
  | "Produits laitiers & œufs"
  | "Boulangerie"
  | "Garde-manger"
  | "Surgelés"
  | "Boissons"
  | "Pharmacie & maison"
  | "Autres";

export type TimeRangeKey = "30d" | "90d" | "180d" | "365d";

export interface PriceHistoryPoint {
  date: string;
  label: string;
  price: number;
  merchant: string;
  isRealSnapshot: boolean;
  sourceType?: "snapshot" | "regular_price" | "shelf_regular" | "statcan_qc";
  /** Option B : prix unitaire normalisé attaché à chaque relevé pour éviter de mélanger $/lb et sacs. */
  per100g?: number | null;
  perLb?: number | null;
  per100ml?: number | null;
  unitBadge?: string | null;
}

export type DealVerdict =
  | "Aubaine exceptionnelle"
  | "Très bon prix"
  | "Prix courant en spécial"
  | "Peu avantageux";

export type AnalyticsViewStyle = "essentiel" | "courbe" | "expert";

export interface ComparableOffer {
  id: number;
  flyerId: number;
  merchant: string;
  merchantLogo: string | null;
  name: string;
  brand?: string | null;
  price: number | null;
  originalPrice: number | null;
  priceDisplay: string;
  saleStory: string | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  unitInfo: NormalizedUnitInfo | null;
  formatLabel?: string | null;
  formatDiffers?: boolean;
  savingsVsCurrent: number | null;
  isCheaper: boolean;
  isExactMatch?: boolean;
  isSameBrand?: boolean;
  isRebateOnly?: boolean;
  instantRebateAmount?: number | null;
  storeUrl?: string | null;
  dietaryTags?: DietaryTag[];
  loyaltyInfo?: LoyaltyRewardInfo | null;
  /** Audit déc. 2026 (§6.1) : note /10 de cette offre, la même que sur sa carte. */
  score10?: number | null;
}

export interface StatCanBenchmarkInfo {
  tableId: string;
  productLabelFr: string;
  unitLabel: string;
  latestPrice: number | null;
  avgPrice: number | null;
  scaledToTargetFormat: boolean;
  points: PriceHistoryPoint[];
}

export interface StoreHistoryStats {
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  regularPrice: number | null;
  realSnapshotCount: number;
}

export interface ProductAnalyticsResponse {
  queryKey: string;
  productName: string;
  detectedBrand?: string | null;
  productFamilyLabel?: string | null;
  isRebateOnly?: boolean;
  currentPrice: number | null;
  regularPrice: number | null;
  merchant: string;
  unitInfo: NormalizedUnitInfo | null;
  dealScore: number; // 0-100
  /** Audit déc. 2026 (§6.1) : LA note /10 de l'offre, la même que sur sa carte (jamais une 2e note). */
  dealScore10: number;
  verdict: DealVerdict;
  verdictSummary: string;
  percentVsMedian: number | null;
  percentVsRegular: number | null;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  /** V3.5 (P1-15) : `null` tant qu'il n'y a pas au moins 4 semaines de vrais relevés. */
  estimatedPromoCycleWeeks: number | null;
  dataSourceMode: "verified" | "statcan_augmented" | "market_snapshot" | "building";
  realSnapshotCount: number;
  rejectedOutlierCount: number;
  history: PriceHistoryPoint[];
  storeHistory?: PriceHistoryPoint[];
  storeStats?: StoreHistoryStats;
  statcanBenchmark?: StatCanBenchmarkInfo | null;
  comparables: ComparableOffer[];
  /**
   * Audit déc. 2026 (§6.3) : l'offre citée par « moins cher chez » dans `verdictSummary` (null si aucune).
   * L'écran vérifie qu'elle est dans la liste qu'il affiche ; sinon il réécrit la phrase.
   */
  verdictOffer?: { id: number; flyerId: number } | null;
  /** Option C : verdict historique synthétique (plus bas historique, déjà vu moins cher, prix rayon). */
  historyVerdict?: ProductHistoryVerdict | null;
  /** Option D : nombre de relevés de prix réguliers hors-circulaire (serveur maison). */
  shelfRegularSnapshotCount?: number;
  shrinkflation?: ShrinkflationAlert | null;
}

export interface FavoriteMerchant {
  merchantId: number;
  merchantName: string;
  merchantLogo: string | null;
}

export type OfferTemporalStatus = "active" | "ending_soon" | "upcoming" | "expired";
export type OfferTimingFilter = "active" | "upcoming" | "all";

export type FavoriteProductCategory =
  | "Boissons"
  | "Protéines"
  | "Essentiels"
  | "Fruits & légumes"
  | "Garde-manger"
  | "Maison"
  | "Autres";

export type FavoriteOfferSort = "unit" | "per_container" | "price" | "score" | "discount";

export interface FavoriteProductFilters {
  /** "general" = toutes les marques compatibles (sauf exclusions); "precise" = critères exacts */
  scope?: "general" | "precise";
  /** Marques retenues en mode précis (vide = toutes) */
  brands?: string[];
  /** Variantes / attributs retenus (ex. "2 %", "Sans lactose", "Bio", "Sans sucre", "Halal") */
  includeVariants?: string[];
  /** Mots / sous-catégories exclus (ex. "chocolat", "évaporé", "pané") */
  excludeTerms?: string[];
  /** Formats autorisés (ex. "single", "pack_small", "pack_medium", "pack_12", "pack_bulk", "weight_lb", "standard") */
  allowedFormats?: Array<
    "single" | "pack_small" | "pack_medium" | "pack_12" | "pack_bulk" | "weight_lb" | "standard"
  >;
  /** Bannières autorisées (vide = toutes) */
  allowedMerchants?: string[];
  /** Exclure les alternatives végétales (avoine, amande, soya, coco, Silk...) — activé auto pour "lait" */
  excludePlantBased?: boolean;
}

export interface FavoriteProduct {
  id: string;
  query: string;
  label: string;
  targetPrice: number | null;
  preferredUnit: "item" | "100g" | "lb";
  createdAt: string;
  /** V4 : Garde-manger intelligent, catégorie et image de référence studio */
  category?: FavoriteProductCategory;
  referenceImageUrl?: string | null;
  /** V4.2 : Verrou explicite quand l'utilisateur a choisi/collé lui-même sa photo (jamais remplacée auto) */
  referenceImageLocked?: boolean;
  /** V4.2 : Photo studio résolue automatiquement mise en cache dans le profil pour éviter tout clignotement au F5 */
  autoImageUrl?: string | null;
  /** V4.2 : Horodatage ISO du dernier choix photo utilisateur (protège contre l'écrasement par un vieil onglet/PC) */
  photoUpdatedAt?: string | null;
  pantryStatus?: "ok" | "low";
  restockIntervalDays?: number | null;
  lastPurchasedAt?: string | null;
  notes?: string | null;
  /** V4.1 : Personnalisation Général/Précis (marques, variantes, exclusions) + tri des offres */
  filters?: FavoriteProductFilters;
  offerSort?: FavoriteOfferSort;
}

export interface ShoppingListItem {
  id: string;
  name: string;
  merchant: string;
  flyerId: number | null;
  flyerItemId: number | null;
  price: number | null;
  originalPrice: number | null;
  unitBadge: string | null;
  quantity: number;
  aisle: GroceryAisle;
  checked: boolean;
  isPriceMatch: boolean;
  priceMatchTargetStore: string | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  saleStory: string | null;
  notes: string | null;
  couponDiscount?: number | null;
  cashbackDiscount?: number | null;
  loyaltyBonusDollars?: number | null;
  couponNote?: string | null;
  /** Prix tel qu'écrit à la circulaire, avec son unité (« 4,99 $/lb »). Absent des anciennes listes. */
  priceDisplay?: string | null;
  createdAt: string;
}

export interface ShoppingListCollection {
  id: string;
  name: string;
  color: string;
  hidden: boolean;
  items: ShoppingListItem[];
  createdAt: string;
}

export interface StapleItem {
  id: string;
  query: string;
  label: string;
  halalOnly?: boolean;
  quantity: number;
}

export interface BudgetEntry {
  id: string;
  date: string;
  label: string;
  totalSpent: number;
  totalSavings: number;
  priceMatchCount: number;
  itemCount: number;
}

export interface CustomStoreFilter {
  id: string;
  name: string;
  emoji: string;
  merchants: string[];
  createdAt: string;
}

export type LoyaltyWalletProgramId =
  | "pc_optimum"
  | "scene_plus"
  | "moi"
  | "costco"
  | "jean_coutu"
  | "adonis"
  | "air_miles"
  | "custom";

export interface LoyaltyWalletCard {
  id: string;
  programId: LoyaltyWalletProgramId;
  label: string;
  cardNumber: string;
  barcodeFormat: "CODE128" | "EAN13" | "QR";
  color: string;
  createdAt: string;
}

export interface AiAccessConfig {
  enabled: boolean;
  allowWrite: boolean;
  apiKey: string;
  createdAt: string;
  lastUsedAt?: string | null;
  lastAgentName?: string | null;
}

export interface UserProfileState {
  syncCode: string;
  postalCode: string;
  priceMatchStore: string; // e.g. "Maxi" or "Walmart"
  loyaltyCards: LoyaltyProgram[];
  loyaltyWallet?: LoyaltyWalletCard[];
  customAisleOrder?: GroceryAisle[];
  aisleOrderByStore?: Record<string, GroceryAisle[]>;
  halalPreference: boolean;
  weeklyBudgetTarget: number;
  familySyncEnabled: boolean;
  analyticsViewStyle?: AnalyticsViewStyle;
  appearance?: import("./appearance").UserAppearanceSettings;
  aiAccess?: AiAccessConfig;
  /**
   * V3.5 (P1-17) : date à laquelle CE profil a réellement été lié à un autre appareil
   * (lien `?sync=`, saisie manuelle d'un code, ou modification reçue d'un autre appareil).
   * `null`/absent = « Profil Cloud prêt · Code à partager » (jamais « Synchro active » mensongère).
   */
  syncLinkedAt?: string | null;
  customStoreFilters?: CustomStoreFilter[];
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  shoppingList: ShoppingListItem[];
  shoppingLists?: ShoppingListCollection[];
  activeListId?: string;
  staples: StapleItem[];
  budgetHistory: BudgetEntry[];
  updatedAt: string;
}

export interface PlannerStapleResult {
  staple: StapleItem;
  bestActive: FlyerItem | null;
  bestPreview: FlyerItem | null;
  timingAdvice: "buy_now" | "wait_next_week" | "neutral";
  timingMessage: string;
  alternativeOffers: FlyerItem[];
  /** V3.5 : unité / format explicite utilisé pour le calcul (« prix au poids : 4,49 $/lb · estimé 1 lb »). */
  unitNote?: string | null;
  /** V3.5 : coût de la ligne (quantité × prix net, ou livres estimées × $/lb). */
  bestLineCost?: number | null;
  /** Audit déc. 2026 (§7.5) : mention halal de la suggestion en Mode Halal (`null` sinon). */
  halalNote?: string | null;
}

export interface TripSimulationOption {
  mode: "single_store" | "two_stores" | "price_match_one_stop";
  title: string;
  stores: string[];
  estimatedTotal: number;
  coveredItems: number;
  totalItems: number;
  priceMatchCount: number;
  savingsVsWorst: number;
}

export interface PlannerResponse {
  postalCode: string;
  results: PlannerStapleResult[];
  simulations: TripSimulationOption[];
  hasPreviewFlyers: boolean;
  estimatedOptimalTotal: number;
  /** V3.5 : économies de points fidélité réellement déduites dans le total optimal. */
  loyaltySavingsApplied?: number;
}
