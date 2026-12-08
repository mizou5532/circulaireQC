import { normalizeSearchText } from "./pricing";
import { classifyProductIdentity, type ProductFamily } from "./product-matcher";
import type {
  NormalizedUnitInfo,
  PriceHistoryPoint,
  StatCanBenchmarkInfo,
  TimeRangeKey,
} from "./types";

const STATCAN_WDS_URL =
  "https://www150.statcan.gc.ca/t1/wds/rest/getDataFromCubePidCoordAndLatestNPeriods";
const STATCAN_PRODUCT_ID = 18100245; // Table 18-10-0245-01 (Monthly average retail prices)
const STATCAN_TABLE_LABEL = "18-10-0245-01";
const QUEBEC_GEO_ID = 5; // 5 = Québec in cube 18-10-0245-01

const GRAMS_PER_LB = 453.59237;

export interface StatCanSeriesDef {
  memberId: number;
  labelFr: string;
  unitLabel: string;
  refAmount: number;
  refUnit: "g" | "ml" | "u.";
}

const FAMILY_TO_STATCAN: Partial<Record<ProductFamily, StatCanSeriesDef>> = {
  dairy_butter: {
    memberId: 17,
    labelFr: "Beurre, 454 g (moy. Québec)",
    unitLabel: "454 g",
    refAmount: 454,
    refUnit: "g",
  },
  margarine: {
    memberId: 83,
    labelFr: "Margarine, 907 g (moy. Québec)",
    unitLabel: "907 g",
    refAmount: 907,
    refUnit: "g",
  },
  chicken_breast_raw: {
    memberId: 8,
    labelFr: "Poitrines de poulet, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  chicken_whole_raw: {
    memberId: 7,
    labelFr: "Poulet entier, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  chicken_dark_raw: {
    memberId: 9,
    labelFr: "Hauts de cuisse de poulet, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  ground_beef: {
    memberId: 4,
    labelFr: "Bœuf haché, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  bacon: {
    memberId: 10,
    labelFr: "Bacon, 500 g (moy. Québec)",
    unitLabel: "500 g",
    refAmount: 500,
    refUnit: "g",
  },
  salmon_fresh: {
    memberId: 78,
    labelFr: "Saumon, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  block_cheese: {
    memberId: 18,
    labelFr: "Fromage en bloc, 500 g (moy. Québec)",
    unitLabel: "500 g",
    refAmount: 500,
    refUnit: "g",
  },
  yogurt: {
    memberId: 19,
    labelFr: "Yogourt, 500 g (moy. Québec)",
    unitLabel: "500 g",
    refAmount: 500,
    refUnit: "g",
  },
  eggs: {
    memberId: 20,
    labelFr: "Œufs, 1 douzaine (moy. Québec)",
    unitLabel: "12 un.",
    refAmount: 12,
    refUnit: "u.",
  },
  orange_juice: {
    memberId: 62,
    labelFr: "Jus d'orange, 2 L (moy. Québec)",
    unitLabel: "2 L",
    refAmount: 2000,
    refUnit: "ml",
  },
  apple_juice: {
    memberId: 61,
    labelFr: "Jus de pomme, 2 L (moy. Québec)",
    unitLabel: "2 L",
    refAmount: 2000,
    refUnit: "ml",
  },
  coffee_ground_beans: {
    memberId: 63,
    labelFr: "Café moulu ou rôti, 340 g (moy. Québec)",
    unitLabel: "340 g",
    refAmount: 340,
    refUnit: "g",
  },
  olive_oil: {
    memberId: 96,
    labelFr: "Huile d'olive, 1 L (moy. Québec)",
    unitLabel: "1 L",
    refAmount: 1000,
    refUnit: "ml",
  },
  vegetable_oil: {
    memberId: 66,
    labelFr: "Huile végétale, 3 L (moy. Québec)",
    unitLabel: "3 L",
    refAmount: 3000,
    refUnit: "ml",
  },
  peanut_butter: {
    memberId: 68,
    labelFr: "Beurre d'arachide, 1 kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  dry_pasta: {
    memberId: 57,
    labelFr: "Pâtes sèches, 500 g (moy. Québec)",
    unitLabel: "500 g",
    refAmount: 500,
    refUnit: "g",
  },
  pasta_sauce: {
    memberId: 105,
    labelFr: "Sauce pour pâtes, 650 ml (moy. Québec)",
    unitLabel: "650 ml",
    refAmount: 650,
    refUnit: "ml",
  },
  frozen_pizza: {
    memberId: 87,
    labelFr: "Pizza surgelée, 390 g (moy. Québec)",
    unitLabel: "390 g",
    refAmount: 390,
    refUnit: "g",
  },
  bread_sliced: {
    memberId: 56,
    labelFr: "Pain blanc, 675 g (moy. Québec)",
    unitLabel: "675 g",
    refAmount: 675,
    refUnit: "g",
  },
  laundry_detergent: {
    memberId: 110,
    labelFr: "Détergent à lessive, 4,43 L (moy. Québec)",
    unitLabel: "4,43 L",
    refAmount: 4430,
    refUnit: "ml",
  },
  strawberries_fresh: {
    memberId: 84,
    labelFr: "Fraises, 454 g (moy. Québec)",
    unitLabel: "454 g",
    refAmount: 454,
    refUnit: "g",
  },
  apples_fresh: {
    memberId: 21,
    labelFr: "Pommes, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  bananas_fresh: {
    memberId: 24,
    labelFr: "Bananes, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  tomatoes_fresh: {
    memberId: 31,
    labelFr: "Tomates, par kg (moy. Québec)",
    unitLabel: "1 kg",
    refAmount: 1000,
    refUnit: "g",
  },
  avocados_fresh: {
    memberId: 29,
    labelFr: "Avocat, à l'unité (moy. Québec)",
    unitLabel: "1 un.",
    refAmount: 1,
    refUnit: "u.",
  },
  potatoes_fresh: {
    memberId: 30,
    labelFr: "Pommes de terre, 4,54 kg (moy. Québec)",
    unitLabel: "4,54 kg",
    refAmount: 4540,
    refUnit: "g",
  },
};

const EXTRA_PATTERN_SERIES: Array<{
  include: RegExp;
  exclude?: RegExp;
  series: StatCanSeriesDef;
}> = [
  {
    include: /\bpilons?\b.*\bpoulet\b|\bpoulet\b.*\bpilons?\b/,
    exclude: /\b(pane|surgele|bouillon|soupe)\b/,
    series: {
      memberId: 43,
      labelFr: "Pilons de poulet, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\b(longe|cotelette)s?\b.*\bporc\b/,
    series: {
      memberId: 5,
      labelFr: "Longes de porc, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\bcotes?\b.*\bporc\b/,
    series: {
      memberId: 6,
      labelFr: "Côtes de porc, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\bcrevettes?\b/,
    // Audit déc. 2026 : rouleaux impériaux, dim sum, nouilles… aux crevettes ne sont pas des crevettes.
    exclude:
      /\b(croustilles?|chips|soupes?|ramens?|sauces?|rouleaux?|printemps|imperiaux|dim sum|dumplings?|wontons?|har gow|shao mai|siu mai|nouilles?|riz|pates?|pad thai|sushis?|salades?|pizzas?|craquelins?|crackers?|sechee?s?|seches?|tempura|panee?s?)\b/,
    series: {
      memberId: 79,
      labelFr: "Crevettes, 300 g (moy. Québec)",
      unitLabel: "300 g",
      refAmount: 300,
      refUnit: "g",
    },
  },
  {
    include: /\bthon\b/,
    exclude: /\b(chat|salade|sandwich|sushi)\b/,
    series: {
      memberId: 12,
      labelFr: "Thon en conserve, 170 g (moy. Québec)",
      unitLabel: "170 g",
      refAmount: 170,
      refUnit: "g",
    },
  },
  {
    include: /\b(carottes?)\b/,
    exclude: /\b(gateau|soupe|jus|muffin|bebe)\b/,
    series: {
      memberId: 33,
      labelFr: "Carottes, 1,36 kg (moy. Québec)",
      unitLabel: "1,36 kg",
      refAmount: 1360,
      refUnit: "g",
    },
  },
  {
    include: /\boignons?\b/,
    exclude: /\b(soupe|trempette|croustille|chips|poudre|rondelle|surgele)\b/,
    series: {
      memberId: 34,
      labelFr: "Oignons, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\bchampignons?\b/,
    exclude: /\b(soupe|sauce|pizza|conserve)\b/,
    series: {
      memberId: 38,
      labelFr: "Champignons, 227 g (moy. Québec)",
      unitLabel: "227 g",
      refAmount: 227,
      refUnit: "g",
    },
  },
  {
    include: /\b(brocoli|brocolis)\b/,
    exclude: /\b(soupe|surgele|salade)\b/,
    series: {
      memberId: 39,
      labelFr: "Brocoli, à l'unité (moy. Québec)",
      unitLabel: "1 un.",
      refAmount: 1,
      refUnit: "u.",
    },
  },
  {
    include: /\bconcombres?\b/,
    exclude: /\b(salade|marin|cornichon)\b/,
    series: {
      memberId: 37,
      labelFr: "Concombre, à l'unité (moy. Québec)",
      unitLabel: "1 un.",
      refAmount: 1,
      refUnit: "u.",
    },
  },
  {
    include: /\bceleri\b/,
    exclude: /\b(sel|soupe)\b/,
    series: {
      memberId: 36,
      labelFr: "Céleri, à l'unité (moy. Québec)",
      unitLabel: "1 un.",
      refAmount: 1,
      refUnit: "u.",
    },
  },
  {
    include: /\bpoivrons?\b/,
    exclude: /\b(sauce|salsa|croustille|farci)\b/,
    series: {
      memberId: 40,
      labelFr: "Poivrons, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\boranges?\b/,
    exclude: /\b(jus|boisson|marmelade|chocolat|soda|crush|fanta|pop)\b/,
    series: {
      memberId: 22,
      labelFr: "Oranges, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\braisins?\b/,
    exclude: /\b(sec|secs|jus|vin|pain|cereal|biscuit|son)\b/,
    series: {
      memberId: 27,
      labelFr: "Raisins, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    },
  },
  {
    include: /\bfarine\b/,
    // Audit déc. 2026 (§5.1) : la série « farine blanche » ne vaut pas pour la farine de maïs, de manioc…
    exclude:
      /\b(tortilla|pate|melange|gateau|biscuit|mais|masa|masarica|manioc|cassava|tapioca|riz|amandes?|pois chiches?|coco|sarrasin|seigle|epeautre|avoine|sans gluten|ble entier)\b/,
    series: {
      memberId: 59,
      labelFr: "Farine blanche, 2,5 kg (moy. Québec)",
      unitLabel: "2,5 kg",
      refAmount: 2500,
      refUnit: "g",
    },
  },
  {
    include: /\bsucre\b/,
    exclude: /\b(sans sucre|cereale|boisson|biscuit|chocolat|yogourt|sirop)\b/,
    series: {
      memberId: 60,
      labelFr: "Sucre blanc, 2 kg (moy. Québec)",
      unitLabel: "2 kg",
      refAmount: 2000,
      refUnit: "g",
    },
  },
  {
    include: /\briz\b/,
    // Audit déc. 2026 : riz à cuire seulement (ni cuiseur, ni vermicelles ou bâtonnets de riz, ni riz frit,
    // ni « légumes en riz », ni plat « poulet et riz ») ; pluriels acceptés.
    exclude:
      /\b(galettes?|croustilles?|gateaux?|poudings?|puddings?|vinaigres?|nouilles?|boissons?|lait|crisps?|krispies|cuiseurs?|autocuiseurs?|vermicelles?|batonnets?|frits?|legumes|poulet|boeuf|porc|crevettes?|croutes?|assiettes?|brochettes?)\b/,
    series: {
      memberId: 94,
      labelFr: "Riz blanc, 2 kg (moy. Québec)",
      unitLabel: "2 kg",
      refAmount: 2000,
      refUnit: "g",
    },
  },
  {
    include: /\bketchup\b/,
    exclude: /\b(croustille|chips)\b/,
    series: {
      memberId: 65,
      labelFr: "Ketchup, 1 L (moy. Québec)",
      unitLabel: "1 L",
      refAmount: 1000,
      refUnit: "ml",
    },
  },
  {
    include: /\bmayonnaise\b/,
    series: {
      memberId: 69,
      labelFr: "Mayonnaise, 890 ml (moy. Québec)",
      unitLabel: "890 ml",
      refAmount: 890,
      refUnit: "ml",
    },
  },
  {
    include: /\btofu\b/,
    series: {
      memberId: 102,
      labelFr: "Tofu, 350 g (moy. Québec)",
      unitLabel: "350 g",
      refAmount: 350,
      refUnit: "g",
    },
  },
  {
    include: /\b(houmous|hummus)\b/,
    series: {
      memberId: 103,
      labelFr: "Houmous, 227 g (moy. Québec)",
      unitLabel: "227 g",
      refAmount: 227,
      refUnit: "g",
    },
  },
];

export function matchStatCanQuebecSeries(params: {
  name: string;
  description?: string | null;
  saleStory?: string | null;
  postPriceText?: string | null;
  unitInfo?: NormalizedUnitInfo | null;
}): StatCanSeriesDef | null {
  const identity = classifyProductIdentity({
    name: params.name,
    description: params.description,
    saleStory: params.saleStory,
    postPriceText: params.postPriceText,
    price: null,
    unitInfo: params.unitInfo,
  });

  // Audit déc. 2026 (§5.1) : un lot « A OU B » de natures différentes n'a pas de moyenne officielle.
  if (identity.isMixedLot) return null;

  // Special case: milk size selector (1L vs 2L vs 4L)
  if (identity.family === "milk_dairy") {
    const ml = params.unitInfo?.rawUnit === "ml" ? params.unitInfo.quantity : 2000;
    if (ml >= 3500) {
      return {
        memberId: 15,
        labelFr: "Lait, 4 L (moy. Québec)",
        unitLabel: "4 L",
        refAmount: 4000,
        refUnit: "ml",
      };
    }
    if (ml <= 1250) {
      return {
        memberId: 13,
        labelFr: "Lait, 1 L (moy. Québec)",
        unitLabel: "1 L",
        refAmount: 1000,
        refUnit: "ml",
      };
    }
    return {
      memberId: 14,
      labelFr: "Lait, 2 L (moy. Québec)",
      unitLabel: "2 L",
      refAmount: 2000,
      refUnit: "ml",
    };
  }

  // Special case: drumsticks use member 43 instead of thighs member 9
  const norm = normalizeSearchText(`${params.name} ${params.description ?? ""}`);
  if (identity.family === "chicken_dark_raw" && /\bpilons?\b/.test(norm)) {
    return {
      memberId: 43,
      labelFr: "Pilons de poulet, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    };
  }

  // Special case: per-lb potatoes use per-kg series (member 46) instead of 4.54 kg bag (member 30)
  if (identity.family === "potatoes_fresh" && params.unitInfo?.rawUnit === "lb") {
    return {
      memberId: 46,
      labelFr: "Pommes de terre, par kg (moy. Québec)",
      unitLabel: "1 kg",
      refAmount: 1000,
      refUnit: "g",
    };
  }

  // Audit déc. 2026 (§5.1) : la série « fromage en bloc » est celle des fromages de tous les jours
  // (cheddar, mozzarella, marbré…), pas du brie, de la feta ni de la raclette.
  if (identity.family === "block_cheese" && !identity.kinds.includes("everyday")) return null;

  // Familles fines ajoutées en déc. 2026 (farine, poisson en conserve, légumineuses) : elles gardent
  // les séries par mots-clés qu'elles avaient quand elles étaient classées « other ».
  const PATTERN_FAMILIES: ProductFamily[] = ["other", "flour", "canned_fish", "canned_legumes"];
  if (!PATTERN_FAMILIES.includes(identity.family)) {
    return FAMILY_TO_STATCAN[identity.family] ?? null;
  }

  // Audit déc. 2026 : les séries par mots-clés visent des denrées de base, jamais un plat préparé
  // (« salade grecque … oignons », « rouleaux impériaux aux crevettes », « plateau de sandwichs »).
  if (
    /\b(salades?|plateaux?|portions?|sandwichs?|rouleaux?|repas|assiettes?|pizzas?|soupes?|tartes?|quiches?|muffins?|gateaux?|raviolis?|boulettes?|dumplings?|wontons?|gyozas?|bouchees?)\b/.test(
      normalizeSearchText(params.name)
    )
  ) {
    return null;
  }

  // Fallback extra patterns only when product didn't land in an incompatible known family
  for (const rule of EXTRA_PATTERN_SERIES) {
    if (!rule.include.test(norm)) continue;
    if (rule.exclude && rule.exclude.test(norm)) continue;
    return rule.series;
  }

  return null;
}

/**
 * Scales a StatCan official reference price (e.g. $/kg or $/2L) to match the exact format of the
 * product the user is inspecting (e.g. $/lb or 1,36 L). Returns `null` if the target format ratio
 * is too far from StatCan's reference pack (e.g., 325 ml single-serve vs 2 L family carton).
 */
export function scaleStatCanPriceToTarget(
  rawStatCanPrice: number,
  series: StatCanSeriesDef,
  targetUnitInfo: NormalizedUnitInfo | null | undefined,
  currentPrice: number | null
): { price: number; scaled: boolean; displayUnit: string } | null {
  if (!Number.isFinite(rawStatCanPrice) || rawStatCanPrice <= 0) return null;

  // Case 1: Target is priced per lb ("/lb") and StatCan series is in grams (e.g. 1000 g = 1 kg)
  if (targetUnitInfo?.rawUnit === "lb" && series.refUnit === "g") {
    const perLb = Math.round(((rawStatCanPrice / series.refAmount) * GRAMS_PER_LB) * 100) / 100;
    return { price: perLb, scaled: true, displayUnit: "/lb (converti de /kg)" };
  }

  // Case 2: Target and StatCan share the exact same unit dimension (g, ml, or u.)
  if (targetUnitInfo && targetUnitInfo.rawUnit === series.refUnit && targetUnitInfo.quantity > 0) {
    const ratio = targetUnitInfo.quantity / series.refAmount;
    // Don't distort single-serve minis vs huge bulk packs (e.g. 325ml vs 2000ml -> ratio 0.16)
    if (ratio < 0.35 || ratio > 2.6) {
      return null;
    }
    const scaledPrice = Math.round(rawStatCanPrice * ratio * 100) / 100;
    const isNearExact = Math.abs(ratio - 1) <= 0.06;
    return {
      price: isNearExact ? Math.round(rawStatCanPrice * 100) / 100 : scaledPrice,
      scaled: !isNearExact,
      displayUnit: isNearExact
        ? series.unitLabel
        : `ajusté au format (${targetUnitInfo.quantity} ${targetUnitInfo.rawUnit})`,
    };
  }

  // Case 3: Target has no unitInfo — only show raw StatCan price if it's in the same ballpark as currentPrice
  if (currentPrice !== null && currentPrice > 0) {
    const ratio = rawStatCanPrice / currentPrice;
    if (ratio < 0.45 || ratio > 2.35) {
      return null;
    }
  }

  return {
    price: Math.round(rawStatCanPrice * 100) / 100,
    scaled: false,
    displayUnit: series.unitLabel,
  };
}

interface StatCanVectorPoint {
  refPer?: string;
  value?: number | null;
}

interface StatCanWdsResponseItem {
  status?: string;
  object?: {
    vectorDataPoint?: StatCanVectorPoint[];
  };
}

interface CachedStatCanRaw {
  expiresAt: number;
  points: Array<{ refPer: string; value: number }>;
}

const statcanCache = new Map<string, CachedStatCanRaw>();
const STATCAN_TTL_MS = 24 * 60 * 60 * 1000;

function formatStatCanMonthFr(refPer: string): string {
  // refPer is "YYYY-MM-DD" (first of month)
  const parts = refPer.split("-");
  if (parts.length < 2) return refPer;
  const year = Number.parseInt(parts[0], 10);
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const d = new Date(Date.UTC(year, monthIdx, 15));
  if (Number.isNaN(d.getTime())) return refPer;
  const monthShort = d.toLocaleDateString("fr-CA", { month: "short", timeZone: "UTC" });
  const yy = String(year).slice(-2);
  return `${monthShort} ${yy}`;
}

async function fetchRawStatCanSeries(
  memberId: number,
  latestN: number
): Promise<Array<{ refPer: string; value: number }>> {
  const cacheKey = `${memberId}:${latestN}`;
  const cached = statcanCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.points;
  }

  const coordinate = `${QUEBEC_GEO_ID}.${memberId}.0.0.0.0.0.0.0.0`;
  const res = await fetch(STATCAN_WDS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) CirculaireQC/3.3",
    },
    body: JSON.stringify([
      {
        productId: STATCAN_PRODUCT_ID,
        coordinate,
        latestN,
      },
    ]),
    signal: AbortSignal.timeout(3500),
    next: { revalidate: 86400 },
  });

  if (!res.ok) {
    throw new Error(`StatCan WDS HTTP ${res.status}`);
  }

  const data = (await res.json()) as StatCanWdsResponseItem[];
  const rawPoints = data?.[0]?.object?.vectorDataPoint ?? [];
  const cleanPoints = rawPoints
    .filter(
      (p): p is { refPer: string; value: number } =>
        Boolean(p.refPer) && typeof p.value === "number" && Number.isFinite(p.value) && p.value > 0
    )
    .sort((a, b) => a.refPer.localeCompare(b.refPer));

  statcanCache.set(cacheKey, {
    expiresAt: Date.now() + STATCAN_TTL_MS,
    points: cleanPoints,
  });

  return cleanPoints;
}

// V3.5 (P1-15) : l'onglet « 3 mois » ne montre plus 5–6 mois de repères StatCan.
// (30 j = 3 derniers mois publiés : StatCan publie avec ~2 mois de décalage, 1 seul point serait inutile.)
export const RANGE_TO_MONTHS: Record<TimeRangeKey, number> = {
  "30d": 3,
  "90d": 3,
  "180d": 6,
  "365d": 12,
};

/**
 * Fetches official Statistics Canada Quebec monthly average retail price history (Table 18-10-0245-01)
 * for staple grocery items so users get real, authoritative Quebec market context immediately.
 */
export async function fetchStatCanQuebecBenchmark(params: {
  name: string;
  description?: string | null;
  saleStory?: string | null;
  postPriceText?: string | null;
  unitInfo?: NormalizedUnitInfo | null;
  currentPrice: number | null;
  range: TimeRangeKey;
}): Promise<StatCanBenchmarkInfo | null> {
  const series = matchStatCanQuebecSeries(params);
  if (!series) return null;

  try {
    const months = RANGE_TO_MONTHS[params.range] ?? 6;
    const rawPoints = await fetchRawStatCanSeries(series.memberId, months);
    if (!rawPoints.length) return null;

    let scaledToTargetFormat = false;
    let displayUnit = series.unitLabel;
    const points: PriceHistoryPoint[] = [];

    for (const pt of rawPoints) {
      const scaled = scaleStatCanPriceToTarget(
        pt.value,
        series,
        params.unitInfo,
        params.currentPrice
      );
      if (!scaled) return null; // Incompatible format ratio — skip cleanly
      scaledToTargetFormat = scaled.scaled;
      displayUnit = scaled.displayUnit;

      const iso = `${pt.refPer}T12:00:00.000Z`;
      points.push({
        date: iso,
        label: formatStatCanMonthFr(pt.refPer),
        price: scaled.price,
        merchant: "Statistique Canada · Moy. Québec",
        isRealSnapshot: true,
        sourceType: "statcan_qc",
      });
    }

    if (!points.length) return null;
    const latestPrice = points[points.length - 1].price;
    const avgPrice =
      Math.round((points.reduce((acc, p) => acc + p.price, 0) / points.length) * 100) / 100;

    return {
      tableId: STATCAN_TABLE_LABEL,
      productLabelFr: series.labelFr,
      unitLabel: displayUnit,
      latestPrice,
      avgPrice,
      scaledToTargetFormat,
      points,
    };
  } catch {
    return null;
  }
}
