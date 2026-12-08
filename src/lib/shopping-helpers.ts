import { resolveOfferTiming } from "./offer-timing";
import type { GroceryAisle, ShoppingListItem } from "./types";

export const ALL_GROCERY_AISLES: readonly GroceryAisle[] = [
  "Fruits & légumes",
  "Boulangerie",
  "Viandes & poissons",
  "Produits laitiers & œufs",
  "Garde-manger",
  "Boissons",
  "Surgelés",
  "Pharmacie & maison",
  "Autres",
];

export interface AisleRoutePreset {
  id: string;
  label: string;
  emoji: string;
  description: string;
  order: GroceryAisle[];
}

export const AISLE_ROUTE_PRESETS: readonly AisleRoutePreset[] = [
  {
    id: "qc_classic",
    label: "Parcours classique QC",
    emoji: "🛒",
    description: "Fruits & légumes → Boulangerie → Viandes → Laitiers → Allées sèches → Surgelés",
    order: [
      "Fruits & légumes",
      "Boulangerie",
      "Viandes & poissons",
      "Produits laitiers & œufs",
      "Garde-manger",
      "Boissons",
      "Surgelés",
      "Pharmacie & maison",
      "Autres",
    ],
  },
  {
    id: "maxi_superc",
    label: "Parcours Maxi / Super C",
    emoji: "🔥",
    description: "Entrée Fruits → Viandes → Laitiers au fond → Allées centrales → Surgelés à la fin",
    order: [
      "Fruits & légumes",
      "Viandes & poissons",
      "Produits laitiers & œufs",
      "Boulangerie",
      "Garde-manger",
      "Boissons",
      "Pharmacie & maison",
      "Surgelés",
      "Autres",
    ],
  },
  {
    id: "costco",
    label: "Parcours Costco",
    emoji: "📦",
    description: "Maison/Pharma au début → Frais & Viandes au fond → Garde-manger → Surgelés avant la caisse",
    order: [
      "Pharmacie & maison",
      "Boulangerie",
      "Fruits & légumes",
      "Viandes & poissons",
      "Produits laitiers & œufs",
      "Garde-manger",
      "Boissons",
      "Surgelés",
      "Autres",
    ],
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function safeNonNegative(v: number | null | undefined): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  return round2(v);
}

export interface ItemNetPricing {
  unitGross: number | null;
  unitCouponStack: number;
  unitNet: number | null;
  lineGross: number;
  lineNet: number;
  lineFlyerSavings: number;
  lineCouponSavings: number;
  lineTotalSavings: number;
  hasCoupons: boolean;
}

/**
 * Computes true net unit & line pricing after stacking paper coupons,
 * cashback apps (Checkout 51 / Caddle / Eclipsa), and personal loyalty point bonuses (#10).
 * Guarantees net price NEVER drops below 0.00 $.
 */
export function computeItemNetPricing(item: ShoppingListItem): ItemNetPricing {
  const qty = Math.max(0, item.quantity);
  const coupon = safeNonNegative(item.couponDiscount);
  const cashback = safeNonNegative(item.cashbackDiscount);
  const loyalty = safeNonNegative(item.loyaltyBonusDollars);
  const unitCouponStack = round2(coupon + cashback + loyalty);
  const hasCoupons = unitCouponStack > 0;

  if (item.price === null || !Number.isFinite(item.price) || item.price < 0) {
    return {
      unitGross: null,
      unitCouponStack,
      unitNet: null,
      lineGross: 0,
      lineNet: 0,
      lineFlyerSavings: 0,
      lineCouponSavings: round2(unitCouponStack * qty),
      lineTotalSavings: round2(unitCouponStack * qty),
      hasCoupons,
    };
  }

  const unitGross = round2(item.price);
  const unitNet = round2(Math.max(0, unitGross - unitCouponStack));
  const lineGross = round2(unitGross * qty);
  const lineNet = round2(unitNet * qty);
  const lineCouponSavings = round2(Math.max(0, lineGross - lineNet));
  const lineFlyerSavings =
    item.originalPrice && item.originalPrice > unitGross
      ? round2((item.originalPrice - unitGross) * qty)
      : 0;
  const lineTotalSavings = round2(lineFlyerSavings + lineCouponSavings);

  return {
    unitGross,
    unitCouponStack,
    unitNet,
    lineGross,
    lineNet,
    lineFlyerSavings,
    lineCouponSavings,
    lineTotalSavings,
    hasCoupons,
  };
}

export interface ShoppingListMetrics {
  grossTotal: number;
  netTotal: number;
  flyerSavings: number;
  couponSavings: number;
  totalSavings: number;
  unchecked: number;
  checkedCount: number;
  priceMatchCount: number;
  /** Audit déc. 2026 (§9.4) : articles dont l'offre est expirée (exclus des totaux et des économies). */
  expiredCount: number;
}

/** L'offre de cet article de liste est-elle expirée ? (un ajout manuel, sans dates, ne l'est jamais) */
export function isExpiredListItem(item: ShoppingListItem, now: Date = new Date()): boolean {
  if (!item.validTo && !item.validFrom) return false;
  return resolveOfferTiming(
    { validFrom: item.validFrom, validTo: item.validTo, saleStory: item.saleStory, name: item.name },
    now
  ).isExpired;
}

export function computeListMetrics(items: ShoppingListItem[], now: Date = new Date()): ShoppingListMetrics {
  let grossTotal = 0;
  let netTotal = 0;
  let flyerSavings = 0;
  let couponSavings = 0;
  let unchecked = 0;
  let checkedCount = 0;
  let priceMatchCount = 0;
  let expiredCount = 0;

  for (const it of items) {
    if (it.checked) checkedCount += 1;
    else unchecked += 1;
    // Audit déc. 2026 (§9.4) : un article expiré reste dans la liste (étiqueté « ⛔ Offre expirée »)
    // mais son prix, ses économies et son Imbattable ne comptent plus.
    if (isExpiredListItem(it, now)) {
      expiredCount += 1;
      continue;
    }
    if (it.isPriceMatch) priceMatchCount += 1;

    const p = computeItemNetPricing(it);
    grossTotal += p.lineGross;
    netTotal += p.lineNet;
    flyerSavings += p.lineFlyerSavings;
    couponSavings += p.lineCouponSavings;
  }

  return {
    grossTotal: round2(grossTotal),
    netTotal: round2(netTotal),
    flyerSavings: round2(flyerSavings),
    couponSavings: round2(couponSavings),
    totalSavings: round2(flyerSavings + couponSavings),
    unchecked,
    checkedCount,
    priceMatchCount,
    expiredCount,
  };
}

/**
 * Normalizes a user's custom aisle order so every valid GroceryAisle appears
 * exactly once — any new or missing aisle is safely appended at the end (#11).
 */
export function normalizeAisleOrder(customOrder?: GroceryAisle[] | null): GroceryAisle[] {
  const validSet = new Set<string>(ALL_GROCERY_AISLES);
  const result: GroceryAisle[] = [];
  const seen = new Set<string>();

  if (Array.isArray(customOrder)) {
    for (const a of customOrder) {
      if (validSet.has(a) && !seen.has(a)) {
        result.push(a);
        seen.add(a);
      }
    }
  }

  for (const a of ALL_GROCERY_AISLES) {
    if (!seen.has(a)) {
      result.push(a);
      seen.add(a);
    }
  }

  return result;
}

export function moveAisleInOrder(
  order: GroceryAisle[],
  aisle: GroceryAisle,
  direction: -1 | 1
): GroceryAisle[] {
  const norm = normalizeAisleOrder(order);
  const idx = norm.indexOf(aisle);
  if (idx === -1) return norm;
  const target = idx + direction;
  if (target < 0 || target >= norm.length) return norm;
  const copy = [...norm];
  [copy[idx], copy[target]] = [copy[target], copy[idx]];
  return copy;
}

export function reorderAisleOrder(
  order: GroceryAisle[],
  fromIdx: number,
  toIdx: number
): GroceryAisle[] {
  const norm = normalizeAisleOrder(order);
  if (
    fromIdx < 0 ||
    fromIdx >= norm.length ||
    toIdx < 0 ||
    toIdx >= norm.length ||
    fromIdx === toIdx
  ) {
    return norm;
  }
  const copy = [...norm];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function sortAisleGroups<T extends { group: string }>(
  groups: T[],
  customOrder?: GroceryAisle[] | null
): T[] {
  const norm = normalizeAisleOrder(customOrder);
  const rankMap = new Map<string, number>(norm.map((a, idx) => [a, idx]));

  return [...groups].sort((a, b) => {
    const ra = rankMap.get(a.group);
    const rb = rankMap.get(b.group);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.group.localeCompare(b.group, "fr-CA");
  });
}

/**
 * V3.6 (QA 1) : libellé unique des compteurs de liste « restants/total ».
 * Partout (navigation, panneau latéral, pastilles), le chiffre affiché = articles NON cochés
 * de la liste nommée, et le total est toujours rappelé dans l'infobulle.
 */
export function listCounterTitle(listName: string, remaining: number, total: number): string {
  const r = Math.max(0, Math.round(remaining));
  const t = Math.max(r, Math.round(total));
  return `« ${listName} » : ${r} article${r > 1 ? "s" : ""} à acheter sur ${t}`;
}

/**
 * Audit déc. 2026 (§9.5) — Phrase de l'optimiseur de tournée. Elle suit EXACTEMENT le compte de
 * l'onglet « Imbattables (N) » : avant, « N || bannières − 1 » annonçait « 1 preuve Imbattable »
 * alors que l'onglet disait 0.
 */
export function tripOptimizerProofText(priceMatchCount: number, store: string): string {
  if (priceMatchCount <= 0) {
    return `Aucun article n'est encore marqué « Imbattable » : marque les offres des autres bannières pour les présenter à la caisse chez ${store}.`;
  }
  const proofs = `${priceMatchCount} ${priceMatchCount > 1 ? "preuves" : "preuve"} Imbattable`;
  return `Présente tes ${proofs} en plein écran à la caisse chez ${store}.`;
}
