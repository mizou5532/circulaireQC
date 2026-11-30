import type { GroceryAisle, NormalizedUnitInfo } from "./types";

const GRAMS_PER_LB = 453.59237;

export function formatCAD(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(2).replace(".", ",")} $`;
}

export function normalizeHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("http://")) return `https://${trimmed.slice(7)}`;
  return trimmed;
}

export function parseNumericPrice(
  price: string | number | null | undefined,
  preText?: string | null,
  saleStory?: string | null
): number | null {
  if (typeof price === "number" && Number.isFinite(price) && price > 0) {
    return Math.round(price * 100) / 100;
  }
  if (typeof price === "string") {
    const cleaned = price.replace(",", ".").replace(/[^0-9.]/g, "");
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      // Handle multi-buy like preText "2/" or "2 pour"
      const multiMatch = `${preText ?? ""} ${saleStory ?? ""}`.match(
        /(\d+)\s*(?:\/|pour|for)\s*/i
      );
      if (multiMatch) {
        const count = Number.parseInt(multiMatch[1], 10);
        if (count > 1 && count <= 12 && parsed >= count * 0.5) {
          return Math.round((parsed / count) * 100) / 100;
        }
      }
      return Math.round(parsed * 100) / 100;
    }
  }
  const combined = `${preText ?? ""} ${saleStory ?? ""}`;
  const multi = combined.match(/(\d+)\s*(?:\/|pour|for)\s*(\d+(?:[.,]\d+)?)\s*\$?/i);
  if (multi) {
    const qty = Number.parseInt(multi[1], 10);
    const total = Number.parseFloat(multi[2].replace(",", "."));
    if (qty > 0 && Number.isFinite(total)) {
      return Math.round((total / qty) * 100) / 100;
    }
  }
  return null;
}

export function formatPriceDisplay(
  price: number | null,
  preText?: string | null,
  postText?: string | null,
  saleStory?: string | null
): string {
  if (price === null) {
    if (saleStory) return saleStory;
    return "Voir circulaire";
  }
  const base = formatCAD(price);
  const rawPost = (postText ?? "").trim();
  if (rawPost) {
    // Normalize verbose suffixes like "/lb - 16,51$/kg" or "LBS" -> "/lb"
    if (/^\/?\s*(?:lb|lbs|livre|livres)\b/i.test(rawPost) || /\/\s*(?:lb|lbs)\b/i.test(rawPost)) {
      return `${base}/lb`;
    }
    if (/^\/?\s*kg\b/i.test(rawPost) || /\/\s*kg\b/i.test(rawPost)) {
      return `${base}/kg`;
    }
    if (/^\/?\s*(?:ch\.?|ea\.?|un\.?|unité)\b/i.test(rawPost)) {
      return `${base}/ch.`;
    }
    if (rawPost.length <= 8) {
      return `${base} ${rawPost}`;
    }
  }
  if (preText && /(\d+)\s*(?:\/|pour)/i.test(preText)) {
    return `${base} / u.`;
  }
  return base;
}

/**
 * Parses Quebec French & English weights/volumes/counts and computes $/100g, $/lb, $/100ml, or $/unité.
 */
export function parseNormalizedUnit(
  price: number | null,
  ...textParts: Array<string | null | undefined>
): NormalizedUnitInfo | null {
  if (price === null || price <= 0) return null;

  const text = textParts
    .filter(Boolean)
    .join(" ")
    .replace(/\u00a0/g, " ")
    .toLowerCase();

  // Direct per-lb pricing (very common for Quebec produce & meat: "3,99 $/lb" or "/lb")
  if (/(?:\/|\bpar\b|\bper\b)\s*(?:lb|livre|livres)\b/.test(text) || /\b(?:la|au)\s*lb\b/.test(text)) {
    const perLb = Math.round(price * 100) / 100;
    const per100g = Math.round((price / (GRAMS_PER_LB / 100)) * 100) / 100;
    return {
      quantity: 1,
      rawUnit: "lb",
      per100g,
      perLb,
      per100ml: null,
      perUnit: null,
      displayBadge: `${formatCAD(perLb)}/lb`,
      secondaryBadge: `${formatCAD(per100g)}/100g`,
    };
  }

  // Direct per-kg pricing ("8,80 $/kg" or "/kg")
  if (/(?:\/|\bpar\b|\bper\b)\s*kg\b/.test(text) || /\bau\s*kg\b/.test(text)) {
    const per100g = Math.round((price / 10) * 100) / 100;
    const perLb = Math.round((price * (GRAMS_PER_LB / 1000)) * 100) / 100;
    return {
      quantity: 1000,
      rawUnit: "g",
      per100g,
      perLb,
      per100ml: null,
      perUnit: null,
      displayBadge: `${formatCAD(per100g)}/100g`,
      secondaryBadge: `${formatCAD(perLb)}/lb`,
    };
  }

  // Direct per-100g pricing
  if (/\/\s*100\s*g\b/.test(text)) {
    const per100g = Math.round(price * 100) / 100;
    const perLb = Math.round((price * (GRAMS_PER_LB / 100)) * 100) / 100;
    return {
      quantity: 100,
      rawUnit: "g",
      per100g,
      perLb,
      per100ml: null,
      perUnit: null,
      displayBadge: `${formatCAD(per100g)}/100g`,
      secondaryBadge: `${formatCAD(perLb)}/lb`,
    };
  }

  // Multipack weight/volume: e.g. "6 x 100 g", "12 x 355 ml", "4x125g"
  const multiMass = text.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|oz)\b/);
  if (multiMass) {
    const mult = Number.parseInt(multiMass[1], 10);
    const val = Number.parseFloat(multiMass[2].replace(",", "."));
    const unit = multiMass[3];
    return buildFromAmount(price, mult * val, unit);
  }

  // Range weight/volume: e.g. "400 à 454 g" or "400-454g" -> take upper/typical value
  const rangeMass = text.match(/(\d+(?:[.,]\d+)?)\s*(?:-|à|a)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|oz)\b/);
  if (rangeMass) {
    const v1 = Number.parseFloat(rangeMass[1].replace(",", "."));
    const v2 = Number.parseFloat(rangeMass[2].replace(",", "."));
    const unit = rangeMass[3];
    return buildFromAmount(price, (v1 + v2) / 2, unit);
  }

  // Standard weight/volume: e.g. "454 g", "1,5 kg", "2 l", "750 ml", "2 lb"
  const singleMass = text.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|livres?|oz)\b/);
  if (singleMass) {
    const val = Number.parseFloat(singleMass[1].replace(",", "."));
    const unit = singleMass[2].startsWith("livre") ? "lb" : singleMass[2];
    if (val > 0) {
      return buildFromAmount(price, val, unit);
    }
  }

  // Unit counts: e.g. "12 rouleaux", "18 un.", "24 canettes", "6 muffins"
  const countMatch = text.match(
    /\b(\d+)\s*(?:un\.?|unités?|roul\.?|rouleaux|sachets?|tranches?|canettes?|bouteilles?|capsules?|dosettes?|œufs?|oeufs?|barres?|emballages?|pk|pack)\b/
  );
  if (countMatch) {
    const count = Number.parseInt(countMatch[1], 10);
    if (count > 1 && count <= 500) {
      const perUnit = Math.round((price / count) * 100) / 100;
      return {
        quantity: count,
        rawUnit: "u.",
        per100g: null,
        perLb: null,
        per100ml: null,
        perUnit,
        displayBadge: `${formatCAD(perUnit)}/u.`,
        secondaryBadge: `${count} unités`,
      };
    }
  }

  return null;
}

function buildFromAmount(price: number, amount: number, unit: string): NormalizedUnitInfo | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;

  if (unit === "g" || unit === "kg" || unit === "lb" || unit === "oz") {
    let grams = amount;
    if (unit === "kg") grams = amount * 1000;
    if (unit === "lb") grams = amount * GRAMS_PER_LB;
    if (unit === "oz") grams = amount * 28.3495;
    if (grams < 10) return null;

    const per100g = Math.round(((price / grams) * 100) * 100) / 100;
    const perLb = Math.round(((price / grams) * GRAMS_PER_LB) * 100) / 100;
    return {
      quantity: Math.round(grams),
      rawUnit: "g",
      per100g,
      perLb,
      per100ml: null,
      perUnit: null,
      displayBadge: `${formatCAD(per100g)}/100g`,
      secondaryBadge: `${formatCAD(perLb)}/lb`,
    };
  }

  if (unit === "ml" || unit === "l") {
    const ml = unit === "l" ? amount * 1000 : amount;
    if (ml < 25) return null;
    const per100ml = Math.round(((price / ml) * 100) * 100) / 100;
    const perL = Math.round(((price / ml) * 1000) * 100) / 100;
    return {
      quantity: Math.round(ml),
      rawUnit: "ml",
      per100g: null,
      perLb: null,
      per100ml,
      perUnit: null,
      displayBadge: `${formatCAD(per100ml)}/100ml`,
      secondaryBadge: `${formatCAD(perL)}/L`,
    };
  }

  return null;
}

export function normalizeProductKey(name: string): string {
  const cleaned = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|lb|oz|un|pk|pack)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(
      /\b(?:de|du|des|la|le|les|ou|et|au|aux|en|avec|sans|format|familial|selection|compliments|irresistibles|sans nom|no name|great value|choisis|variees|varietes|emballage|paquet)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned.split(" ").filter((w) => w.length >= 2).slice(0, 4);
  return words.join("-") || "produit";
}

export function extractSearchQueryFromName(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|lb|oz|un|pk|pack)\b/gi, " ")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.split(" ").filter((w) => w.length >= 2).slice(0, 3).join(" ") || name.slice(0, 24);
}

export function classifyAisle(name: string, description?: string | null): GroceryAisle {
  const t = `${name} ${description ?? ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (
    /\b(pomme|banane|fraise|bleuet|framboise|raisin|orange|clementine|citron|avocat|tomate|laitue|salade|carotte|brocoli|chou|concombre|poivron|oignon|ail|patate|pomme de terre|champignon|celeri|epinard|melon|ananas|mangue|poire|peche|courge|zucchini|legume|fruit)\b/.test(
      t
    )
  ) {
    return "Fruits & légumes";
  }
  if (
    /\b(poulet|boeuf|porc|steak|bifteck|hache|bacon|saucisse|jambon|dinde|agneau|veau|saumon|truite|crevette|poisson|thon|morue|tilapia|viande|cotelette|roti|filet|escalope|charcuterie|pepperoni)\b/.test(
      t
    )
  ) {
    return "Viandes & poissons";
  }
  if (
    /\b(lait|beurre|fromage|yogourt|creme|oeuf|margarine|cheddar|mozzarella|brie|parmesan|kefir|cottage|ricotta)\b/.test(
      t
    )
  ) {
    return "Produits laitiers & œufs";
  }
  if (
    /\b(pain|bagel|croissant|muffin|tortilla|pita|baguette|brioche|gateau|tarte|biscuit|patisserie|boulangerie)\b/.test(
      t
    )
  ) {
    return "Boulangerie";
  }
  if (
    /\b(surgele|congele|glace|creme glacee|pizza|frites|nuggets|pepite|sorbet|legumes surgeles)\b/.test(
      t
    )
  ) {
    return "Surgelés";
  }
  if (
    /\b(jus|eau|cola|pepsi|coca|boisson|cafe|the|tisane|biere|vin|limonade|kombucha|soda|gatorade|energisan|lait d'amande|lait d'avoine)\b/.test(
      t
    )
  ) {
    return "Boissons";
  }
  if (
    /\b(papier|essuie|detergent|savon|shampooing|dentifrice|brosse|couche|mouchoir|nettoyant|lessive|tide|cascade|charmin|royale|scott|vitamine|tylenol|advil|medicament|pharmacie|deodorant|creme hydratante|beaute|maquillage|buckley)\b/.test(
      t
    )
  ) {
    return "Pharmacie & maison";
  }
  if (
    /\b(pate|spaghetti|riz|farine|sucre|huile|sauce|soupe|cereale|avoine|confiture|beurre d'arachide|miel|sirop|croustille|chips|craquelin|chocolat|bonbon|noix|haricot|conserve|mayonnaise|ketchup|moutarde|vinaigre|epice|bouillon|ramen)\b/.test(
      t
    )
  ) {
    return "Garde-manger";
  }
  return "Autres";
}

const HALAL_BRANDS_AND_KEYWORDS = [
  "halal",
  "zabiha",
  "mina halal",
  "al-safa",
  "al safa",
  "saffron road",
  "al-kheir",
  "al kheir",
  "al-amine",
  "al amine",
  "boucherie halal",
  "aures",
  "aurès",
  "soukra",
  "boustan",
  "cedar phoenicia",
  "alwadi",
  "al wadi",
  "cortas",
  "shan ",
  "kashmir",
  "suhoor",
  "ramadan",
];

const HALAL_DEDICATED_STORES = [
  "aures",
  "aurès",
  "al-kheir",
  "al-amine",
  "boucherie halal",
  "marché orient",
  "marche orient",
  "marché istanbul",
  "marche istanbul",
  "berchicci",
];

const PORK_OR_ALCOHOL_EXCLUSION =
  /\b(porc|pork|bacon|jambon|ham|saucisson de porc|lardon|pepperoni de porc|biere|bière|vin |wine|vodka|rhum|whisky|cidre alcoolise|alcool|sake|prosecco|champagne)\b/i;

export function detectDietaryTags(
  name: string,
  merchant?: string | null,
  description?: string | null,
  saleStory?: string | null
): Array<"halal" | "quebec" | "bio" | "sans_gluten"> {
  const tags: Array<"halal" | "quebec" | "bio" | "sans_gluten"> = [];
  const combined = `${name} ${description ?? ""} ${saleStory ?? ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const merchantLow = (merchant ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const hasPorkOrAlcohol = PORK_OR_ALCOHOL_EXCLUSION.test(combined);
  const explicitHalal =
    !hasPorkOrAlcohol &&
    (HALAL_BRANDS_AND_KEYWORDS.some((kw) => combined.includes(kw)) ||
      HALAL_DEDICATED_STORES.some((st) => merchantLow.includes(st)) ||
      (merchantLow.includes("adonis") &&
        /\b(poulet|boeuf|agneau|veau|merguez|kefta|kafta|shawarma|shish|taouk|brochette|viande|hache)\b/.test(
          combined
        )));

  if (explicitHalal) tags.push("halal");

  if (
    /\b(quebec|aliments du quebec|produit du quebec|fait au quebec|du quebec|d'ici|savourez le quebec)\b/.test(
      combined
    )
  ) {
    tags.push("quebec");
  }

  if (/\b(bio|biologique|organic)\b/.test(combined)) {
    tags.push("bio");
  }

  if (/\b(sans gluten|gluten free|gluten-free)\b/.test(combined)) {
    tags.push("sans_gluten");
  }

  return tags;
}

export function detectLoyaltyReward(
  price: number | null,
  merchant: string,
  ...textParts: Array<string | null | undefined>
): {
  program: "pc_optimum" | "scene_plus" | "moi";
  programLabel: string;
  points: number;
  dollarValue: number;
  netPrice: number | null;
} | null {
  const m = merchant.toLowerCase();
  const text = textParts.filter(Boolean).join(" ");
  const ptsMatch = text.match(/(\d[\d\s,]{1,8})\s*(?:pts|points?)\b/i);
  if (!ptsMatch) return null;

  const points = Number.parseInt(ptsMatch[1].replace(/[\s,]/g, ""), 10);
  if (!Number.isFinite(points) || points < 50 || points > 250000) return null;

  // Determine Quebec loyalty program by banner or explicit mention
  let program: "pc_optimum" | "scene_plus" | "moi" | null = null;
  let programLabel = "";
  let dollarValue = 0;

  if (
    /pc\s*optimum|optimum/i.test(text) ||
    m.includes("maxi") ||
    m.includes("provigo") ||
    m.includes("pharmaprix") ||
    m.includes("loblaws")
  ) {
    program = "pc_optimum";
    programLabel = "PC Optimum";
    // 1000 pts = 1.00 $
    dollarValue = Math.round((points / 1000) * 100) / 100;
  } else if (
    /scene\+|scène\+/i.test(text) ||
    m.includes("iga") ||
    m.includes("rachelle") ||
    m.includes("tradition") ||
    m.includes("bonichoix")
  ) {
    program = "scene_plus";
    programLabel = "Scène+";
    // 100 pts = 1.00 $
    dollarValue = Math.round((points / 100) * 100) / 100;
  } else if (
    /\bmoi\b/i.test(text) ||
    m.includes("metro") ||
    m.includes("super c") ||
    m.includes("jean coutu") ||
    m.includes("adonis") ||
    m.includes("brunet")
  ) {
    program = "moi";
    programLabel = "Programme Moi";
    // 125 pts = 1.00 $ (500 pts = 4 $)
    dollarValue = Math.round((points / 125) * 100) / 100;
  }

  if (!program || dollarValue <= 0 || dollarValue > 50) return null;
  const netPrice =
    price !== null ? Math.max(0, Math.round((price - dollarValue) * 100) / 100) : null;

  return { program, programLabel, points, dollarValue, netPrice };
}

interface ShrinkRule {
  pattern: RegExp;
  categoryLabel: string;
  referenceAmount: number;
  unit: "g" | "ml";
  minValid: number;
}

const QUEBEC_SHRINKFLATION_RULES: ShrinkRule[] = [
  { pattern: /\bbeurre\b/, categoryLabel: "Beurre (format standard 454 g)", referenceAmount: 454, unit: "g", minValid: 250 },
  { pattern: /\bbacon\b/, categoryLabel: "Bacon (ancien standard 500 g)", referenceAmount: 500, unit: "g", minValid: 250 },
  { pattern: /\b(cheddar|mozzarella|fromage en bloc|brique de fromage)\b/, categoryLabel: "Bloc de fromage (ancien standard 450 g)", referenceAmount: 450, unit: "g", minValid: 250 },
  { pattern: /\b(pates|spaghetti|macaroni|penne|fusilli)\b/, categoryLabel: "Pâtes sèches (format standard 500 g)", referenceAmount: 500, unit: "g", minValid: 300 },
  { pattern: /\b(croustilles|chips|lays|doritos|ruffles)\b/, categoryLabel: "Croustilles (ancien standard 235 g)", referenceAmount: 235, unit: "g", minValid: 130 },
  { pattern: /\b(creme glacee|crème glacée)\b/, categoryLabel: "Crème glacée (ancien standard 2 L)", referenceAmount: 2000, unit: "ml", minValid: 900 },
  { pattern: /\b(jus d'orange|jus de pomme|tropicana|oasis)\b/, categoryLabel: "Jus réfrigéré (ancien standard 1,75 L)", referenceAmount: 1750, unit: "ml", minValid: 1000 },
  { pattern: /\b(yogourt|yaourt)\b/, categoryLabel: "Yogourt pot (format standard 750 g)", referenceAmount: 750, unit: "g", minValid: 500 },
  { pattern: /\b(beurre d'arachide|kraft)\b/, categoryLabel: "Beurre d'arachide (format 1 kg)", referenceAmount: 1000, unit: "g", minValid: 650 },
  { pattern: /\bcafe\b/, categoryLabel: "Café moulu/grains (format 454 g)", referenceAmount: 454, unit: "g", minValid: 250 },
];

export function detectShrinkflation(
  name: string,
  unitInfo: NormalizedUnitInfo | null
): {
  detected: boolean;
  categoryLabel: string;
  currentAmount: number;
  referenceAmount: number;
  unit: "g" | "ml";
  shrinkPercent: number;
  message: string;
} | null {
  if (!unitInfo) return null;
  if (unitInfo.rawUnit !== "g" && unitInfo.rawUnit !== "ml") return null;

  const low = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  for (const rule of QUEBEC_SHRINKFLATION_RULES) {
    if (rule.unit !== unitInfo.rawUnit) continue;
    if (!rule.pattern.test(low)) continue;
    const current = unitInfo.quantity;
    if (current < rule.minValid || current >= rule.referenceAmount * 0.96) continue;

    const shrinkPercent = Math.round(((rule.referenceAmount - current) / rule.referenceAmount) * 100);
    if (shrinkPercent >= 6 && shrinkPercent <= 40) {
      return {
        detected: true,
        categoryLabel: rule.categoryLabel,
        currentAmount: current,
        referenceAmount: rule.referenceAmount,
        unit: rule.unit,
        shrinkPercent,
        message: `Format réduit détecté : ${current} ${rule.unit} au lieu du format standard québécois de ${rule.referenceAmount} ${rule.unit} (-${shrinkPercent} % de quantité). Compare toujours au ${
          rule.unit === "g" ? "$/100g" : "$/100ml"
        } !`,
      };
    }
  }
  return null;
}

