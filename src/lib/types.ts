export type FlyerStatus = "preview" | "new" | "active" | "ending_soon";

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

export interface NormalizedUnitInfo {
  quantity: number;
  rawUnit: string;
  per100g: number | null;
  perLb: number | null;
  per100ml: number | null;
  perUnit: number | null;
  displayBadge: string | null;
  secondaryBadge: string | null;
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
}

export interface FlyerDetailResponse {
  flyer: FlyerSummary;
  pages: FlyerPage[];
  items: FlyerItem[];
  recordedCount: number;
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
}

export type DealVerdict =
  | "Aubaine exceptionnelle"
  | "Très bon prix"
  | "Prix courant en spécial"
  | "Peu avantageux";

export interface ComparableOffer {
  id: number;
  flyerId: number;
  merchant: string;
  merchantLogo: string | null;
  name: string;
  price: number | null;
  originalPrice: number | null;
  priceDisplay: string;
  saleStory: string | null;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  unitInfo: NormalizedUnitInfo | null;
  savingsVsCurrent: number | null;
  isCheaper: boolean;
}

export interface ProductAnalyticsResponse {
  queryKey: string;
  productName: string;
  currentPrice: number | null;
  merchant: string;
  unitInfo: NormalizedUnitInfo | null;
  dealScore: number; // 0-100
  verdict: DealVerdict;
  verdictSummary: string;
  percentVsMedian: number | null;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  estimatedPromoCycleWeeks: number;
  dataSourceMode: "verified" | "hybrid";
  realSnapshotCount: number;
  history: PriceHistoryPoint[];
  comparables: ComparableOffer[];
}

export interface FavoriteMerchant {
  merchantId: number;
  merchantName: string;
  merchantLogo: string | null;
}

export interface FavoriteProduct {
  id: string;
  query: string;
  label: string;
  targetPrice: number | null;
  preferredUnit: "item" | "100g" | "lb";
  createdAt: string;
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
  createdAt: string;
}

export interface UserProfileState {
  syncCode: string;
  postalCode: string;
  priceMatchStore: string; // e.g. "Maxi" or "Walmart"
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  shoppingList: ShoppingListItem[];
  updatedAt: string;
}
