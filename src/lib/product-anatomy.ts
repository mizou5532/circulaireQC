import {
  classifyAisle,
  formatCAD,
  formatPackSizeLabel,
  normalizeSearchText,
  parseNormalizedUnit,
} from "./pricing";
import {
  classifyProductIdentity,
  type ProductFamily,
} from "./product-matcher";
import type {
  FavoriteProductCategory,
  FlyerItem,
  GroceryAisle,
  NormalizedUnitInfo,
} from "./types";

export type ProductFormatBucket =
  | "single"
  | "pack_small"
  | "pack_medium"
  | "pack_12"
  | "pack_bulk"
  | "weight_lb"
  | "standard";

export interface ProductAnatomy {
  brand: string | null;
  cleanName: string;
  family: ProductFamily;
  familyLabel: string | null;
  aisle: GroceryAisle;
  favoriteCategory: FavoriteProductCategory;
  packCount: number;
  containerType: string | null;
  perContainerSize: string | null;
  totalSizeLabel: string | null;
  formatBucket: ProductFormatBucket;
  formatBucketLabel: string;
  formatSummary: string | null;
  perContainerPrice: number | null;
  perContainerBadge: string | null;
  unitPriceBadge: string | null;
  variants: string[];
}

const PROMO_NOISE_REGEX =
  /\b(?:vari[ée]t[ée]s?\s+s[ée]lectionn[ée]es?|voir\s+(?:d[ée]tails?\s+)?en\s+magasin|certains?\s+formats?|selon\s+les?\s+disponibilit[ée]s?|jusqu['’][àa]\s+[ée]puisement|en\s+magasin\s+seulement|s[ée]lection\s+vari[ée]e)\b/gi;

export function cleanProductTitle(name: string): string {
  return name
    .replace(PROMO_NOISE_REGEX, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;•·-]+|[\s,;•·-]+$/g, "")
    .trim() || name.trim();
}

export function suggestFavoriteCategory(
  name: string,
  aisle?: GroceryAisle | null
): FavoriteProductCategory {
  const norm = normalizeSearchText(name);
  const resolvedAisle = aisle ?? classifyAisle(name);

  if (
    resolvedAisle === "Boissons" ||
    /\b(red\s*bull|monster|guru|celsius|rockstar|cafe|the\b|bubly|perrier|pepsi|coca|coke|jus|gatorade|eau)\b/.test(
      norm
    )
  ) {
    return "Boissons";
  }
  if (
    resolvedAisle === "Viandes & poissons" ||
    /\b(poulet|boeuf|porc|saumon|crevettes?|bacon|dinde|jambon|oeufs?|tofu)\b/.test(norm)
  ) {
    return "Protéines";
  }
  if (
    resolvedAisle === "Produits laitiers & œufs" ||
    resolvedAisle === "Boulangerie" ||
    /\b(beurre|fromage|cheddar|lait|yogourt|pain|bagel)\b/.test(norm)
  ) {
    return "Essentiels";
  }
  if (resolvedAisle === "Fruits & légumes") {
    return "Fruits & légumes";
  }
  if (resolvedAisle === "Pharmacie & maison") {
    return "Maison";
  }
  if (resolvedAisle === "Garde-manger" || resolvedAisle === "Surgelés") {
    return "Garde-manger";
  }
  return "Autres";
}

function detectContainerType(
  normText: string,
  unitInfo: NormalizedUnitInfo | null,
  family: ProductFamily
): { type: string | null; short: string } {
  if (unitInfo?.containerType) {
    const map: Record<string, string> = {
      canette: "can.",
      bouteille: "bout.",
      rouleau: "roul.",
      capsule: "caps.",
      "œuf": "œuf",
      pot: "pot",
      sachet: "sach.",
      "boîte": "boîte",
      tranche: "tr.",
      barre: "barre",
    };
    return { type: unitInfo.containerType, short: map[unitInfo.containerType] ?? "u." };
  }

  if (
    /\b(canettes?|cannettes?|cans?)\b/.test(normText) ||
    family === "energy_drink" ||
    family === "sparkling_water" ||
    (family === "soft_drink" && unitInfo?.rawUnit === "ml" && unitInfo.quantity <= 473)
  ) {
    return { type: "canette", short: "can." };
  }
  if (/\b(bouteilles?|bout\.?|btl\.?|bottles?)\b/.test(normText) || family === "olive_oil" || family === "vegetable_oil") {
    return { type: "bouteille", short: "bout." };
  }
  if (/\b(capsules?|dosettes?|k[\s-]?cups?|t[\s-]?discs?)\b/.test(normText) || family === "coffee_pods") {
    return { type: "capsule", short: "caps." };
  }
  if (/\b(roul\.?|rouleaux)\b/.test(normText) || family === "toilet_paper" || family === "paper_towels") {
    return { type: "rouleau", short: "roul." };
  }
  if (/\b(briques?|blocs?)\b/.test(normText) || family === "block_cheese" || family === "dairy_butter") {
    return { type: "brique", short: "u." };
  }
  if (/\b(pots?|contenants?)\b/.test(normText) || family === "yogurt" || family === "peanut_butter" || family === "jam_spreads") {
    return { type: "pot", short: "pot" };
  }
  if (/\b(sacs?|sachets?)\b/.test(normText) || family === "chips_snacks") {
    return { type: "sac", short: "sac" };
  }
  if (/\b(boites?)\b/.test(normText) || family === "cereal_breakfast" || family === "cookies_biscuits") {
    return { type: "boîte", short: "boîte" };
  }
  return { type: null, short: "u." };
}

function detectVariantTags(normText: string): string[] {
  const tags: string[] = [];
  if (/\b(sans sucre|sugar\s*free|zero sucre|zero\b|diete|diet\b)\b/.test(normText)) {
    tags.push("Sans sucre");
  }
  if (/\b(bio|biologique|biologiques|organic)\b/.test(normText)) {
    tags.push("Bio");
  }
  if (/\b(halal|zabiha|mina halal|al[\s-]*safa)\b/.test(normText)) {
    tags.push("Halal");
  }
  if (/\b(sans lactose|lactose[\s-]*free)\b/.test(normText)) {
    tags.push("Sans lactose");
  }
  if (/\b(sans gluten|gluten[\s-]*free)\b/.test(normText)) {
    tags.push("Sans gluten");
  }
  if (/\b(format familial|format club|format economique|caisse|vrac|bulk)\b/.test(normText)) {
    tags.push("Format familial");
  }
  if (/\b(surgele|surgelee|surgeles|surgelees|congele|frozen)\b/.test(normText)) {
    tags.push("Surgelé");
  }
  if (/\b(non sale|unsalted|sans sel)\b/.test(normText)) {
    tags.push("Non salé");
  }
  return tags.slice(0, 4);
}

/**
 * Extracts rich, structured product anatomy (brand, clean title, family, pack count,
 * container type, per-container size & price, format bucket, and variant tags) from any FlyerItem.
 */
export function analyzeProductAnatomy(input: {
  name: string;
  brand?: string | null;
  description?: string | null;
  saleStory?: string | null;
  postPriceText?: string | null;
  price: number | null;
  unitInfo?: NormalizedUnitInfo | null;
  aisle?: GroceryAisle;
  merchant?: string | null;
}): ProductAnatomy {
  const combinedRaw = [input.name, input.description, input.saleStory, input.postPriceText]
    .filter(Boolean)
    .join(" ");
  const norm = normalizeSearchText(combinedRaw);

  const unitInfo =
    input.unitInfo ??
    parseNormalizedUnit(
      input.price,
      input.name,
      input.description,
      input.postPriceText,
      input.saleStory
    );

  const identity = classifyProductIdentity({
    name: input.name,
    brand: input.brand,
    description: input.description,
    saleStory: input.saleStory,
    postPriceText: input.postPriceText,
    price: input.price,
    unitInfo,
    aisle: input.aisle,
    merchant: input.merchant,
  });

  const container = detectContainerType(norm, unitInfo, identity.family);

  // Audit déc. 2026 (§4.5) : un format « Prix à vérifier » (« 102 x 120 g » = 12,24 kg) n'est pas relu
  // dans le texte : ni « 102 × 120 g », ni « 0,04 $/u. », ni « 12,24 kg » sur la carte.
  const sizeUnknown = unitInfo?.needsCheck === true;

  // Determine pack count & per-container size
  let packCount = sizeUnknown ? 1 : (unitInfo?.packCount ?? 1);
  if (!sizeUnknown && packCount <= 1) {
    const pkMatch = norm.match(
      /\b(\d{1,3})\s*(?:x|×|canettes?|cannettes?|cans?|bouteilles?|bout\.?|pk|pack|paquets?|roul\.?|rouleaux|capsules?|dosettes?|un\.?|unites?)\b/
    );
    // Audit 11 déc. 2026 (M3) : dans un lot « Festin, 2 L OU Drumsticks, 4 un. », le « 4 un. » est
    // l'autre produit : jamais « 4 × 500 ml ». Le compte ne vaut que s'il est dans la même partie que
    // le format mesuré.
    const lotParts = norm.split(/\bou\b/);
    const countPart = pkMatch ? lotParts.find((part) => part.includes(pkMatch[0])) ?? "" : "";
    const countIsOtherProduct =
      lotParts.length > 1 &&
      (unitInfo?.rawUnit === "g" || unitInfo?.rawUnit === "ml") &&
      !/\d\s*(?:kg|g|ml|l)\b/.test(countPart);
    if (pkMatch && !countIsOtherProduct) {
      const n = Number.parseInt(pkMatch[1], 10);
      if (n >= 2 && n <= 120) packCount = n;
    } else if (!pkMatch) {
      const caisseMatch = norm.match(/\b(?:caisse|paquet|emballage|boite)\s+de\s+(\d{1,3})\b/);
      if (caisseMatch) {
        const n = Number.parseInt(caisseMatch[1], 10);
        if (n >= 2 && n <= 120) packCount = n;
      }
    }
  }

  let perContainerSize: string | null = null;
  if (unitInfo?.rawUnit === "ml" && unitInfo.quantity > 0) {
    const singleMl = Math.round(unitInfo.quantity / Math.max(1, packCount));
    perContainerSize =
      singleMl >= 1000
        ? `${(singleMl / 1000).toFixed(2).replace(/\.?0+$/, "").replace(".", ",")} L`
        : `${singleMl} ml`;
  } else if (unitInfo?.rawUnit === "g" && unitInfo.quantity > 0) {
    const singleG = Math.round(unitInfo.quantity / Math.max(1, packCount));
    perContainerSize =
      singleG >= 1000
        ? `${(singleG / 1000).toFixed(2).replace(/\.?0+$/, "").replace(".", ",")} kg`
        : `${singleG} g`;
  }

  const totalSizeLabel = formatPackSizeLabel(unitInfo);

  // Per-container price (always computed for multipacks AND single cans/bottles when container is countable)
  let perContainerPrice = unitInfo?.perContainerPrice ?? null;
  let perContainerBadge = unitInfo?.perContainerBadge ?? null;

  if (
    !sizeUnknown &&
    perContainerPrice === null &&
    input.price !== null &&
    input.price > 0 &&
    (packCount >= 2 ||
      container.type === "canette" ||
      container.type === "bouteille" ||
      container.type === "capsule")
  ) {
    perContainerPrice = Math.round((input.price / Math.max(1, packCount)) * 100) / 100;
    perContainerBadge = `${formatCAD(perContainerPrice)}/${container.short}`;
  }

  // Format bucket for easy filtering (e.g. Red Bull: Unitaire / Pack 2-4 / Pack 6-8 / Pack 12 / Caisse 18+)
  let formatBucket: ProductFormatBucket = "standard";
  let formatBucketLabel = "Format standard";

  if (unitInfo?.rawUnit === "lb" && unitInfo.quantity === 1) {
    formatBucket = "weight_lb";
    formatBucketLabel = "Au poids (/lb)";
  } else if (packCount >= 18) {
    formatBucket = "pack_bulk";
    formatBucketLabel = `Caisse (${packCount}+)`;
  } else if (packCount >= 10) {
    formatBucket = "pack_12";
    formatBucketLabel = `Pack de ${packCount}`;
  } else if (packCount >= 5) {
    formatBucket = "pack_medium";
    formatBucketLabel = `Pack de ${packCount}`;
  } else if (packCount >= 2) {
    formatBucket = "pack_small";
    formatBucketLabel = `Pack de ${packCount}`;
  } else if (container.type === "canette" || container.type === "bouteille") {
    formatBucket = "single";
    formatBucketLabel = perContainerSize ? `Unitaire (${perContainerSize})` : "Unitaire";
  }

  const formatSummary =
    unitInfo?.formatSummary ??
    (packCount >= 2 && perContainerSize
      ? `${packCount} × ${perContainerSize}`
      : packCount >= 2 && container.type
        ? `${packCount} ${container.type}s`
        : totalSizeLabel);

  return {
    brand: identity.brand?.label ?? null,
    cleanName: cleanProductTitle(input.name),
    family: identity.family,
    familyLabel: identity.familyLabel,
    aisle: identity.aisle,
    favoriteCategory: suggestFavoriteCategory(input.name, identity.aisle),
    packCount,
    containerType: container.type,
    perContainerSize,
    totalSizeLabel,
    formatBucket,
    formatBucketLabel,
    formatSummary,
    perContainerPrice,
    perContainerBadge,
    unitPriceBadge: unitInfo?.displayBadge ?? null,
    variants: detectVariantTags(norm),
  };
}

const AISLE_SHORT_SECTION: Record<GroceryAisle, { label: string; emoji: string }> = {
  "Fruits & légumes": { label: "Fruits & lég.", emoji: "🥬" },
  "Viandes & poissons": { label: "Viandes", emoji: "🥩" },
  "Produits laitiers & œufs": { label: "Laitiers", emoji: "🧀" },
  Boulangerie: { label: "Boulangerie", emoji: "🥖" },
  "Garde-manger": { label: "Épicerie", emoji: "🥫" },
  Surgelés: { label: "Surgelés", emoji: "❄️" },
  Boissons: { label: "Boissons", emoji: "🥤" },
  "Pharmacie & maison": { label: "Maison", emoji: "🧴" },
  Autres: { label: "Spéciaux", emoji: "🏷️" },
};

/**
 * Automatically labels each page of a flyer for the left Studio Rail
 * (e.g. Page 1 -> "⭐ Vedettes", Page 2 -> "🥩 Viandes", Page 4 -> "🥤 Boissons").
 */
export function classifyFlyerPageSection(
  pageNumber: number,
  pageItems: Pick<FlyerItem, "aisle">[]
): { label: string; emoji: string; itemCount: number } {
  if (pageNumber === 1) {
    return { label: "Vedettes", emoji: "⭐", itemCount: pageItems.length };
  }
  if (!pageItems.length) {
    return { label: `Page ${pageNumber}`, emoji: "📄", itemCount: 0 };
  }

  const counts = new Map<GroceryAisle, number>();
  for (const it of pageItems) {
    counts.set(it.aisle, (counts.get(it.aisle) ?? 0) + 1);
  }

  let topAisle: GroceryAisle = "Autres";
  let topCount = 0;
  for (const [aisle, cnt] of counts.entries()) {
    if (aisle === "Autres" && counts.size > 1) continue;
    if (cnt > topCount) {
      topCount = cnt;
      topAisle = aisle;
    }
  }

  const meta = AISLE_SHORT_SECTION[topAisle] ?? { label: `Page ${pageNumber}`, emoji: "📄" };
  return {
    label: meta.label,
    emoji: meta.emoji,
    itemCount: pageItems.length,
  };
}
