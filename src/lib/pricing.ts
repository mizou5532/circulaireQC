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
  const post = (postText ?? "").trim();
  if (post && post.length <= 16) {
    return `${base} ${post}`;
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
