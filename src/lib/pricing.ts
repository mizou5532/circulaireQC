import type {
  FlyerItem,
  FlyerTrapWarning,
  GroceryAisle,
  NormalizedUnitInfo,
  WeightDisplayUnit,
} from "./types";

const GRAMS_PER_LB = 453.59237;
const LB_TO_100G_FACTOR = GRAMS_PER_LB / 100;

/** Vrai si cette information d'unité représente un poids comparable ($/100g ou $/lb). */
export function isWeightUnitInfo(unitInfo: NormalizedUnitInfo | null | undefined): boolean {
  if (!unitInfo || unitInfo.needsCheck) return false;
  return (
    (typeof unitInfo.per100g === "number" && Number.isFinite(unitInfo.per100g) && unitInfo.per100g > 0) ||
    (typeof unitInfo.perLb === "number" && Number.isFinite(unitInfo.perLb) && unitInfo.perLb > 0)
  );
}

/**
 * Valeur numérique comparable au poids dans l'unité choisie (`"100g"` par défaut ou `"lb"`).
 * Convertit automatiquement $/lb ↔ $/100g (facteur exact 4,5359237) quand un seul champ est présent.
 */
export function weightMetricValue(
  unitInfo: NormalizedUnitInfo | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): number | null {
  if (!unitInfo || unitInfo.needsCheck) return null;
  if (weightUnit === "100g") {
    if (typeof unitInfo.per100g === "number" && Number.isFinite(unitInfo.per100g) && unitInfo.per100g > 0) {
      return unitInfo.per100g;
    }
    if (typeof unitInfo.perLb === "number" && Number.isFinite(unitInfo.perLb) && unitInfo.perLb > 0) {
      return Math.round((unitInfo.perLb / LB_TO_100G_FACTOR) * 100) / 100;
    }
    return null;
  }
  if (typeof unitInfo.perLb === "number" && Number.isFinite(unitInfo.perLb) && unitInfo.perLb > 0) {
    return unitInfo.perLb;
  }
  if (typeof unitInfo.per100g === "number" && Number.isFinite(unitInfo.per100g) && unitInfo.per100g > 0) {
    return Math.round(unitInfo.per100g * LB_TO_100G_FACTOR * 100) / 100;
  }
  return null;
}

function formatFrDecimal(n: number): string {
  return n.toFixed(2).replace(".", ",");
}

/**
 * Extrait la borne basse d'une fourchette de prix au poids (ex. « 1,10–1,25 $/100g »)
 * en lisant d'abord per100gLow/perLbLow, puis en secours la chaîne displayBadge des objets déjà en cache.
 */
function resolveWeightRangeLow(
  unitInfo: NormalizedUnitInfo,
  weightUnit: WeightDisplayUnit
): number | null {
  if (weightUnit === "100g") {
    if (typeof unitInfo.per100gLow === "number" && unitInfo.per100gLow > 0) {
      return unitInfo.per100gLow;
    }
    if (typeof unitInfo.perLbLow === "number" && unitInfo.perLbLow > 0) {
      return Math.round((unitInfo.perLbLow / LB_TO_100G_FACTOR) * 100) / 100;
    }
  } else {
    if (typeof unitInfo.perLbLow === "number" && unitInfo.perLbLow > 0) {
      return unitInfo.perLbLow;
    }
    if (typeof unitInfo.per100gLow === "number" && unitInfo.per100gLow > 0) {
      return Math.round(unitInfo.per100gLow * LB_TO_100G_FACTOR * 100) / 100;
    }
  }

  // Compatibilité avec des offres mises en cache avant l'ajout de per100gLow/perLbLow
  const badge = unitInfo.displayBadge ?? "";
  const m = badge.match(/^(\d+[.,]\d{2})\s*[–-]\s*(\d+[.,]\d{2})\s*\$\/(100g|lb)\b/i);
  if (!m) return null;
  const lowParsed = Number.parseFloat(m[1].replace(",", "."));
  if (!Number.isFinite(lowParsed) || lowParsed <= 0) return null;
  const badgeUnit = m[3].toLowerCase();
  if (weightUnit === "100g") {
    return badgeUnit === "100g" ? lowParsed : Math.round((lowParsed / LB_TO_100G_FACTOR) * 100) / 100;
  }
  return badgeUnit === "lb" ? lowParsed : Math.round(lowParsed * LB_TO_100G_FACTOR * 100) / 100;
}

/**
 * Badge unitaire UNIFORME pour tout l'affichage de l'appli :
 * - Tout produit au poids (y compris un article vendu `/lb`!) s'affiche en `$/100g` par défaut,
 *   ou en `$/lb` si l'utilisateur a choisi la livre dans les filtres/réglages.
 * - Les liquides (`$/100ml`), les comptes (`$/u.`) et « Prix à vérifier » ne changent jamais.
 */
export function formatUnitBadge(
  unitInfo: NormalizedUnitInfo | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string | null {
  if (!unitInfo) return null;
  if (unitInfo.needsCheck) return unitInfo.displayBadge ?? "Prix à vérifier";

  const val = weightMetricValue(unitInfo, weightUnit);
  if (val !== null) {
    const suffix = weightUnit === "lb" ? "/lb" : "/100g";
    const low = resolveWeightRangeLow(unitInfo, weightUnit);
    if (low !== null && low < val) {
      return `${formatFrDecimal(low)}–${formatCAD(val)}${suffix}`;
    }
    return `${formatCAD(val)}${suffix}`;
  }

  return unitInfo.displayBadge ?? null;
}

/**
 * Badge secondaire complémentaire pour les vues qui montrent les deux repères (ex. Comparer) :
 * - Pour un poids fixe : l'autre unité de poids (`$/lb` si mode `100g`, `$/100g` si mode `lb`).
 * - Pour un format variable (« format variable 400–454 g ») : conserve la mention de format.
 */
export function formatSecondaryUnitBadge(
  unitInfo: NormalizedUnitInfo | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string | null {
  if (!unitInfo || unitInfo.needsCheck) return null;
  if (unitInfo.secondaryBadge && /^format variable/i.test(unitInfo.secondaryBadge)) {
    return unitInfo.secondaryBadge;
  }
  if (isWeightUnitInfo(unitInfo)) {
    return formatUnitBadge(unitInfo, weightUnit === "100g" ? "lb" : "100g");
  }
  return unitInfo.secondaryBadge ?? null;
}

export function weightUnitShortLabel(weightUnit: WeightDisplayUnit = "100g"): string {
  return weightUnit === "lb" ? "$/lb" : "$/100g";
}

export function weightUnitProseLabel(weightUnit: WeightDisplayUnit = "100g"): string {
  return weightUnit === "lb" ? "à la livre" : "au 100 g";
}

/**
 * Convertit un badge texte déjà enregistré (ex. dans Ma liste : « 1,88 $/lb » ou « 0,21 $/100g »)
 * vers l'unité de poids active. Laisse intacts les badges non-poids (`$/100ml`, `$/u.`, etc.).
 */
export function convertWeightBadgeText(
  badge: string | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string | null {
  if (!badge) return null;
  const trimmed = badge.trim();
  if (!trimmed) return null;

  const rangeMatch = trimmed.match(
    /^(~?)(\d+[.,]\d{2})\s*[–-]\s*(\d+[.,]\d{2})\s*\$\/\s*(100\s*g|lb)\b/i
  );
  if (rangeMatch) {
    const prefix = rangeMatch[1] ?? "";
    const low = Number.parseFloat(rangeMatch[2].replace(",", "."));
    const high = Number.parseFloat(rangeMatch[3].replace(",", "."));
    const srcUnit: WeightDisplayUnit = rangeMatch[4].toLowerCase() === "lb" ? "lb" : "100g";
    if (!Number.isFinite(low) || !Number.isFinite(high)) return trimmed;
    const convert = (v: number) =>
      srcUnit === weightUnit
        ? Math.round(v * 100) / 100
        : weightUnit === "lb"
          ? Math.round(v * LB_TO_100G_FACTOR * 100) / 100
          : Math.round((v / LB_TO_100G_FACTOR) * 100) / 100;
    const cLow = convert(low);
    const cHigh = convert(high);
    const suffix = weightUnit === "lb" ? "/lb" : "/100g";
    return cLow < cHigh
      ? `${prefix}${formatFrDecimal(cLow)}–${formatCAD(cHigh)}${suffix}`
      : `${prefix}${formatCAD(cHigh)}${suffix}`;
  }

  const singleMatch = trimmed.match(/^(~?)(\d+[.,]\d{2})\s*\$\/\s*(100\s*g|lb)\b/i);
  if (singleMatch) {
    const prefix = singleMatch[1] ?? "";
    const val = Number.parseFloat(singleMatch[2].replace(",", "."));
    const srcUnit: WeightDisplayUnit = singleMatch[3].toLowerCase() === "lb" ? "lb" : "100g";
    if (!Number.isFinite(val)) return trimmed;
    const converted =
      srcUnit === weightUnit
        ? Math.round(val * 100) / 100
        : weightUnit === "lb"
          ? Math.round(val * LB_TO_100G_FACTOR * 100) / 100
          : Math.round((val / LB_TO_100G_FACTOR) * 100) / 100;
    const suffix = weightUnit === "lb" ? "/lb" : "/100g";
    return `${prefix}${formatCAD(converted)}${suffix}`;
  }

  return trimmed;
}

/**
 * Adapte les mentions de prix au poids (`$/100g`, `$/lb`, « au 100 g ») à l'intérieur d'une phrase
 * générée côté serveur (verdict, raison d'aubaine, note du planificateur) selon `weightUnit`.
 * Ne touche jamais aux liquides (`$/100ml`, « au 100 ml ») ni aux unités (`$/u.`).
 */
export function adaptWeightTextInSentence(
  text: string | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string {
  if (!text) return "";
  let out = text.replace(
    /(~?)(\d+[.,]\d{2})\s*[–-]\s*(\d+[.,]\d{2})\s*\$\/\s*(100\s*g|lb)\b/gi,
    (match) => convertWeightBadgeText(match, weightUnit) ?? match
  );
  out = out.replace(
    /(~?)(\d+[.,]\d{2})\s*\$\/\s*(100\s*g|lb)\b/gi,
    (match) => convertWeightBadgeText(match, weightUnit) ?? match
  );
  if (weightUnit === "lb") {
    out = out.replace(/\bau\s+100\s*g\b/gi, "à la livre");
  }
  return out;
}

/**
 * V3.6.1 (retest) — Recherche par mots, insensible aux accents ET aux traits d'union / apostrophes :
 * « mini-concombre » trouve « MINI CONCOMBRES », « pomme de terre » trouve « POMMES DE TERRE ».
 * Chaque mot de la requête doit apparaître dans le texte.
 */
export function searchTextMatches(haystack: string, query: string): boolean {
  const clean = (t: string) => normalizeSearchText(t).replace(/[-‐–'’/]/g, " ").replace(/\s+/g, " ").trim();
  const tokens = clean(query).split(" ").filter(Boolean);
  if (!tokens.length) return true;
  const hay = clean(haystack);
  return tokens.every((t) => hay.includes(t));
}

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * V3.5 (P1-14) : espace INSÉCABLE (`\u00A0`) entre le montant et le `$` — « 4,77 » et « $ »
 * ne se retrouvent plus jamais sur deux lignes dans les cartes étroites mobiles.
 */
export function formatCAD(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(2).replace(".", ",")}\u00A0$`;
}

/**
 * V3.5 (P1-11) — Signe d'économies unique partout : toujours POSITIF avec « + » (affiché en vert forêt),
 * jamais « -4,02 $ » en rouge pour une économie.
 */
export function formatSavings(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const abs = Math.abs(value);
  return abs < 0.005 ? formatCAD(0) : `+${formatCAD(abs)}`;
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
  // Audit déc. 2026 (§5.4) : « 2,99 $ |CHQ » recopiait un bout de mise en page du magasin. On retire
  // la barre « | », les renvois de bas de page (†), un « $ » ou un « + » orphelins, et « .lb » vaut « /lb ».
  const rawPost = (postText ?? "")
    .replace(/[|†]/g, " ")
    .trim()
    .replace(/^\$\s*(?=$|\+)/, "")
    .replace(/^\+\s*$/, "")
    .replace(/^\.\s*(?=lbs?\b)/i, "/")
    .trim();
  if (rawPost) {
    // Normalize verbose suffixes like "/lb - 16,51$/kg" or "LBS" -> "/lb"
    if (/^\/?\s*(?:lb|lbs|livre|livres)\b/i.test(rawPost) || /\/\s*(?:lb|lbs)\b/i.test(rawPost)) {
      return `${base}/lb`;
    }
    if (/^\/?\s*kg\b/i.test(rawPost) || /\/\s*kg\b/i.test(rawPost)) {
      return `${base}/kg`;
    }
    if (/^\/?\s*(?:ch\.?|chq\.?|ea\.?|un\.?|unité)(?=$|[\s.])/i.test(rawPost)) {
      return `${base}/ch.`;
    }
    // Audit déc. 2026 (§4.1) : « 9,59 $ -16,80$ » (vins de 9,59 $ à 16,80 $) ressemblait à un prix
    // négatif. Une borne haute s'écrit « 9,59 $ à 16,80 $ » ; un « -montant » n'est jamais recopié.
    const rangeMatch = rawPost.match(/^[-–]\s*(\d+(?:[.,]\d{1,2})?)\s*\$?$/);
    if (rangeMatch) {
      const upper = Number.parseFloat(rangeMatch[1].replace(",", "."));
      return Number.isFinite(upper) && upper > price ? `${base} à ${formatCAD(upper)}` : base;
    }
    if (rawPost.length <= 8 && !/^[-–]\s*\d/.test(rawPost)) {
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
/**
 * V3.6.1 (retest) — Retire les mentions de PRIX RÉGULIER (« Rég. 60,99$/kg à 73,49$/kg »,
 * « reg. 32,99 - 72,73/kg », « Prix régulier 9,90 $/kg ») avant de déterminer l'unité du prix
 * COURANT. Sans ça, quand Flipp omet le « /lb » (endpoint détail d'article), « 15,99 $/lb » était
 * pris pour 15,99 $/kg (1,60 $/100 g au lieu de 3,53 $/100 g ; hauts de cuisse 3,49 $/lb → 0,35 $/100 g).
 */
export function stripRegularPriceMentions(text: string): string {
  const amount = "\\d+(?:[.,]\\d{1,2})?\\s*\\$?";
  const unit = "(?:\\s*(?:\\/|par|per)\\s*(?:kg|lbs?|livres?|100\\s*g|100\\s*ml|l|un\\.?|unit[ée]))?";
  const re = new RegExp(
    `\\b(?:prix\\s+)?(?:r[ée]g(?:ulier)?\\.?|reg\\.?)\\s*:?\\s*${amount}${unit}(?:\\s*(?:à|a|-|–)\\s*${amount}${unit})?`,
    "gi"
  );
  return text.replace(re, " ");
}

export function parseNormalizedUnit(
  price: number | null,
  ...textParts: Array<string | null | undefined>
): NormalizedUnitInfo | null {
  const info = parseNormalizedUnitRaw(price, ...textParts);
  if (!info || price === null) return info;
  return markMixedLotPricing(assessUnitPlausibility(info, price, textParts.filter(Boolean).join(" ")), price, textParts);
}

/**
 * Audit 11 déc. 2026 (M1) : « PRUNES NOIRES OU MÛRES, 170 G » — « 1,99 $/lb » pour les prunes,
 * « 170 g *1,99 $ ch. » pour les mûres. Deux produits vendus de deux façons : aucun prix au 100 g
 * inventé (ni « 1,99 $/lb » pour 170 g de mûres), on affiche les deux prix tels quels.
 */
function markMixedLotPricing(
  info: NormalizedUnitInfo | null,
  price: number,
  textParts: Array<string | null | undefined>
): NormalizedUnitInfo | null {
  if (!info || info.needsCheck) return info;
  const text = normalizeSearchText(textParts.filter(Boolean).join(" ").replace(/\u00a0/g, " "));
  const isLot = /\bou\b/.test(text);
  const byWeight = info.pricedPer === "lb" || info.pricedPer === "kg" || /\$\s*\/\s*(?:lb|kg)\b/.test(text);
  const each = /\$\s*(?:ch\.?|chacun|chacune|l'unite|each|ea\.?)(?=\s|$|[.,;)])/.test(text);
  const packedSize = /\b\d+(?:[.,]\d+)?\s*(?:g|ml)\b/.test(text);
  if (!isLot || !byWeight || !each || !packedSize) return info;
  return {
    ...info,
    per100g: null,
    perLb: null,
    per100ml: null,
    perUnit: null,
    pricedPer: null,
    isEstimated: false,
    displayBadge: `${formatCAD(price)}/lb ou ${formatCAD(price)} ch.`,
    secondaryBadge: "2 produits, 2 façons de vendre",
    formatSummary: null,
  };
}

/**
 * Audit déc. 2026 (§4.5) : un poids déduit de plus de 5 kg (Babybel « 12,24 kg », café « 18,18 kg »)
 * ou un prix au 100 g / 100 ml impossible (jambon « 0,01 $/100 g », lait « 104 L ») n'est jamais
 * affiché comme un vrai prix unitaire : « Prix à vérifier », et aucun chiffre pour trier ou comparer.
 * Les vrais grands formats écrits en toutes lettres (riz 10 kg, patates 50 lb) restent valides.
 */
function assessUnitPlausibility(info: NormalizedUnitInfo, price: number, text: string): NormalizedUnitInfo | null {
  const deducedByMultiplication = (info.packCount ?? 0) >= 2;
  // Un poids obtenu en multipliant (« 102 x 120 g ») n'est suspect que si le prix au 100 g devient
  // impossible : une vraie caisse « 30 x 350 G » à 60 $ (0,57 $/100 g) reste juste.
  const suspect =
    (info.rawUnit === "g" &&
      info.quantity > 5000 &&
      info.per100g !== null &&
      (info.per100g < 0.03 || (deducedByMultiplication && info.per100g < 0.15))) ||
    (info.rawUnit === "ml" &&
      (info.quantity > 30000 || (info.per100ml !== null && info.per100ml < 0.01)));
  if (!suspect) return info;
  // Hors épicerie (treuil « 4500 lb », bac de rangement « 102 L », sable de déglaçage « 20 kg »), le
  // poids ou le volume est une capacité, pas un contenu : aucun prix au 100 g, seulement un prix à
  // l'unité s'il est comptable (« paquet de 10 »). « Prix à vérifier » reste réservé à l'épicerie.
  const aisle = classifyAisle(text);
  if (aisle === "Autres" || aisle === "Pharmacie & maison") {
    return parseCountUnit(price, text.replace(/\u00a0/g, " ").toLowerCase().replace(UNIT_PRICE_AMOUNT_RE, " "));
  }
  return {
    ...info,
    per100g: null,
    perLb: null,
    per100ml: null,
    perUnit: null,
    displayBadge: "Prix à vérifier",
    // Jamais « ~Prix à vérifier » : l'écran ajoute « ~ » devant un prix estimé.
    isEstimated: false,
    secondaryBadge: null,
    packCount: null,
    containerType: null,
    perContainerPrice: null,
    perContainerBadge: null,
    formatSummary: null,
    pricedPer: null,
    needsCheck: true,
  };
}

/** Audit déc. 2026 (§4.5) : valeur du champ `unitPriceCheck` d'une offre. */
export function unitPriceCheckOf(info: NormalizedUnitInfo | null | undefined): "a_verifier" | null {
  return info?.needsCheck ? "a_verifier" : null;
}

/**
 * Montants qui sont des PRIX UNITAIRES (« 6,21/100 g », « 11,19 $/kg », « 6,76$ / lb ») : jamais un
 * format. Un prix a des cents ou un « $ » : « 2/100 g » (2 paquets de 100 g) et « 20 PAR LB »
 * (calibre de crevettes) n'en sont pas.
 */
const UNIT_PRICE_AMOUNT_RE =
  /(?:\d+[.,]\d{1,2}\s*\$?|\d+\s*\$)\s*(?:\/|par|per)\s*(?:kg|lbs?|livres?|100\s*(?:g|ml))\b/g;

/**
 * « 102/120 g », « 100g / 199g », « 250 ou 300 g », « 1,77/1,89 L », « 1,5/2 kg » : deux formats
 * possibles, jamais 102 × 120 g ni 77 × 1,89 L.
 */
function isAlternativeFormats(first: number, second: number, unit: string): boolean {
  const lo = Math.min(first, second);
  const hi = Math.max(first, second);
  if (unit === "g" || unit === "ml") return lo >= 10 && lo >= hi * 0.25;
  if (unit === "kg" || unit === "l") return lo >= 0.1 && lo >= hi * 0.25;
  return false;
}

/** Fourchette de format : vrai prix unitaire min–max, tri sur le cas le moins favorable (V3.6, QA 2). */
function buildRangeInfo(price: number, v1: number, v2: number, unit: string): NormalizedUnitInfo | null {
  const lo = Math.min(v1, v2);
  const hi = Math.max(v1, v2);
  const worst = buildFromAmount(price, lo, unit);
  const best = buildFromAmount(price, hi, unit);
  if (!worst) return null;
  if (!best || lo === hi) return { ...worst, isEstimated: true };
  const unitWord = worst.rawUnit === "ml" ? "100ml" : "100g";
  const bestVal = worst.rawUnit === "ml" ? best.per100ml : best.per100g;
  const worstVal = worst.rawUnit === "ml" ? worst.per100ml : worst.per100g;
  const fmtNum = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", ","));
  const fmtFormat = (n: number) => String(n).replace(".", ",");
  return {
    ...worst,
    isEstimated: true,
    ...(worst.rawUnit === "g"
      ? {
          per100gLow: best.per100g,
          perLbLow: best.perLb,
        }
      : {}),
    // « 510/515 ml » : 0,68 $ aux deux bouts, on n'écrit pas « 0,68–0,68 ».
    displayBadge:
      bestVal === worstVal
        ? `${formatCAD(worstVal ?? 0)}/${unitWord}`
        : `${fmtNum(bestVal)}–${formatCAD(worstVal ?? 0)}/${unitWord}`,
    secondaryBadge: `format variable ${fmtFormat(lo)}–${fmtFormat(hi)} ${unit === "l" ? "L" : unit}`,
    // La carte montre « 📦 102–120 g », jamais le seul petit format (« 102 g »).
    formatSummary: `${fmtFormat(lo)}–${fmtFormat(hi)} ${unit === "l" ? "L" : unit}`,
  };
}

function parseNormalizedUnitRaw(
  price: number | null,
  ...textParts: Array<string | null | undefined>
): NormalizedUnitInfo | null {
  if (price === null || price <= 0) return null;

  const text = stripRegularPriceMentions(
    textParts
      .filter(Boolean)
      .join(" ")
      .replace(/\u00a0/g, " ")
      .toLowerCase()
  );

  // V3.5 (P1-9) : jamais de $/100 g ni de $/100 ml sur le non-alimentaire (friteuse « 3,5 L »,
  // poêle, papier hygiénique, gobelets, cosmétiques) — seulement un prix à l'unité s'il est comptable.
  if (NON_FOOD_UNIT_GUARD.test(normalizeSearchText(text))) {
    return parseCountUnit(price, text);
  }

  // V3.5 (P0-4) — Arbitrage /lb vs /kg par la VALEUR quand le texte contient l'équivalent légal
  // québécois (« 2,85 $ LB — 6,28 $/kg ») : si le montant /kg ≈ prix × 2,2046, le prix est à la livre.
  const amountPer = (unitRe: string): number[] =>
    Array.from(
      text.matchAll(new RegExp(`(\\d+(?:[.,]\\d{1,2})?)\\s*\\$?\\s*(?:\\/|par|per)\\s*${unitRe}\\b`, "g"))
    )
      .map((m) => Number.parseFloat(m[1].replace(",", ".")))
      .filter((n) => Number.isFinite(n) && n > 0);
  // Audit déc. 2026 (§4.2, §4.5) : tolérance d'ARRONDI seulement (1,5 ¢ ou 0,6 %). À 4 %, « 1,95 $/kg »
  // passait pour l'équivalent d'un prix de 1,97 $ : le porc haché IGA à 1,97 $/lb devenait 1,97 $/kg.
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.015, 0.006 * Math.max(a, b));
  const kgAmounts = amountPer("kg");
  const lbAmounts = amountPer("(?:lbs?|livres?)");
  // Audit déc. 2026 (hors rapport) : « oranges en sac 1,32 $ CH. — 3 lb, 0.29/100 g » : 0,29 $/100 g est
  // exactement 1,32 $/lb, donc le prix est à la livre malgré « CH. ». Écart d'arrondi seulement (½ ¢),
  // et jamais pour un emballage d'une livre (là, « l'unité » et « la livre » donnent le même prix).
  const statedPer100g = Array.from(
    text.matchAll(/(\d+[.,]\d{2})\s*\$?\s*(?:\/|par|per)\s*100\s*g\b/g)
  ).map((m) => Number.parseFloat(m[1].replace(",", ".")));
  const onePoundPack = /(?:^|[^\d.,])(?:1\s*(?:lb|livre)|45[0-9]\s*g)\b/.test(text);
  const per100gSaysPerLb =
    !onePoundPack &&
    statedPer100g.some((a) => Math.abs(a - price * (100 / GRAMS_PER_LB)) <= 0.006);
  const priceIsPerLbByValue =
    kgAmounts.some((k) => near(k, price * (1000 / GRAMS_PER_LB))) ||
    lbAmounts.some((l) => near(l, price)) ||
    per100gSaysPerLb;
  const priceIsPerKgByValue =
    !priceIsPerLbByValue &&
    (kgAmounts.some((k) => near(k, price)) || lbAmounts.some((l) => near(l * (1000 / GRAMS_PER_LB), price)));
  // Comptoir (charcuterie, fromages, poissons fumés) : « 4,19 $ le 100 g — 19,01 $/lb ».
  // Audit déc. 2026 (§4.5) : « 1,10 $ 100G » + « 11.00kg » (jambon Fletcher) = 1,10 $ le 100 g.
  // « 2/100 g » = 2 paquets de 100 g, pas « 2 $ le 100 g » : un prix au 100 g a des cents ou un « $ ».
  const per100gAmounts = Array.from(
    text.matchAll(/(\d+[.,]\d{1,2}|\d+(?=\s*\$))\s*\$?\s*(?:\/|par|per)\s*100\s*g\b/g)
  )
    .map((m) => Number.parseFloat(m[1].replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const kgLabels = Array.from(text.matchAll(/(\d+(?:[.,]\d{1,2})?)\s*\$?\s*kg\b/g))
    .map((m) => Number.parseFloat(m[1].replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const hundredGramsLabel = /(?:^|[^\d.,])100\s*g\b/.test(text);
  const priceIsPer100gByValue =
    !priceIsPerLbByValue &&
    !priceIsPerKgByValue &&
    (per100gAmounts.some((a) => near(a, price)) ||
      lbAmounts.some((l) => near(l, price * (GRAMS_PER_LB / 100))) ||
      kgAmounts.some((k) => near(k, price * 10)) ||
      (hundredGramsLabel && kgLabels.some((k) => near(k, price * 10))));
  if (priceIsPer100gByValue) {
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
      pricedPer: "100g",
    };
  }
  // Un montant « 11,19 $/kg » qui n'est ni le prix ni son équivalent légal parle d'autre chose (autre
  // format, prix régulier mal saisi) : il ne dit rien de l'unité du prix courant. Seuls les jetons
  // d'unité SANS montant (« /lb », « LB », « au kg ») ou les montants qui correspondent comptent.
  // Audit déc. 2026 (§4.5) : idem pour « 2.57-6.21/100 g » (prix unitaire calculé par le détaillant).
  const unitText = (
    priceIsPerLbByValue || priceIsPerKgByValue
      ? text
      : text.replace(/\d+(?:[.,]\d{1,2})?\s*\$?\s*(?:\/|par|per)\s*(?:kg|lbs?|livres?)\b/g, " ")
  ).replace(/\d+(?:[.,]\d{1,2})?\s*\$?\s*(?:\/|par|per)\s*100\s*g\b/g, " ");
  // Les formats (poids, volume, nombre) se lisent sans les prix unitaires : « 6.21/100 g » n'est pas
  // une caisse de 21 × 100 g.
  // Le montant retiré laisse une coupure : « 16 - 20 PAR LB 1,36 KG » (crevettes) ne devient jamais
  // une fourchette « 16 – 1,36 kg ».
  const formatText = text.replace(UNIT_PRICE_AMOUNT_RE, " ; ");

  // Direct per-lb pricing (very common for Quebec produce & meat: "3,99 $/lb" or "/lb").
  // V3.5 (P0-4) : Flipp envoie souvent `post_price_text = "LB"` / `"LBS"` SANS barre oblique ;
  // un jeton « lb » isolé (non précédé d'un nombre, ex. « 2 lb » = poids du sac) signifie « prix à la livre ».
  const standaloneLb = /(?<![\d.,]\s*)\b(?:lbs?|livres?)\b/.test(unitText);
  if (
    priceIsPerLbByValue ||
    (!priceIsPerKgByValue &&
      (/(?:\/|\bpar\b|\bper\b)\s*(?:lbs?|livres?)\b/.test(unitText) ||
        /\b(?:la|au)\s*lb\b/.test(unitText) ||
        standaloneLb))
  ) {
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
      pricedPer: "lb",
    };
  }

  // Direct per-kg pricing ("8,80 $/kg" or "/kg")
  if (priceIsPerKgByValue || /(?:\/|\bpar\b|\bper\b)\s*kg\b/.test(unitText) || /\bau\s*kg\b/.test(unitText)) {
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
      pricedPer: "kg",
    };
  }

  // Direct per-100g pricing (« /100 g », « le 100 g », « les 100 g »)
  if (/(?:\/|\ble\b|\bles\b|\bpar\b|\bper\b)\s*100\s*g\b/.test(unitText)) {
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
      pricedPer: "100g",
    };
  }

  // Audit 11 déc. 2026 (I3) : « 12 × 341/355 ml » (bière) = 12 contenants de 341 ou 355 ml, pas
  // un seul format de 341 ml (prix au 100 ml 12 fois trop cher).
  const multiRange = formatText.match(
    /(?<![\d.,])\b(\d{1,3})\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)\s*(?:kg|g|ml|l)?\s*(?:\/|\bou\b|-|à)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/
  );
  if (multiRange) {
    const mult = Number.parseInt(multiRange[1], 10);
    const v1 = Number.parseFloat(multiRange[2].replace(",", "."));
    const v2 = Number.parseFloat(multiRange[3].replace(",", "."));
    const unit = multiRange[4];
    if (mult >= 2 && mult <= 120 && v1 > 0 && v2 > 0 && isAlternativeFormats(v1, v2, unit)) {
      const range = buildRangeInfo(price, mult * v1, mult * v2, unit);
      if (range) {
        const perContainerPrice = Math.round((price / mult) * 100) / 100;
        const isCan = /\b(?:canettes?|cannettes?|cans?|biere|bieres|beer|seltzer)\b/.test(normalizeSearchText(text));
        const fmt = (n: number) => String(n).replace(".", ",");
        const unitStr = unit === "l" ? "L" : unit;
        const summary = `${mult} × ${fmt(Math.min(v1, v2))}–${fmt(Math.max(v1, v2))} ${unitStr}`;
        return {
          ...range,
          packCount: mult,
          containerType: isCan ? "canette" : "unité",
          perContainerPrice,
          perContainerBadge: `${formatCAD(perContainerPrice)}/${isCan ? "can." : "u."}`,
          secondaryBadge: `format variable ${summary}`,
          formatSummary: summary,
        };
      }
    }
  }

  // Multipack weight/volume: "6 x 100 g", "12 x 355 ml", "4x125g", "24/355 ml", "24 canettes de 355 ml",
  // "12 bout. 341 ml", "caisse de 24 (355 ml)" — V3.5 (P1-9) + V4 (packCount & $/can. préservés!)
  const multiMass =
    formatText.match(
      /(?<![\d.,])\b(\d{1,3})\s*(x|×|\/|canettes?|cannettes?|cans?|bouteilles?|bout\.?|btl\.?|bottles?|pk|pack|paquets?|emballages?|sachets?|boites?|boîtes?|contenants?|pots?|un\.?)\s*(?:de\s*|of\s*|x\s*|×\s*)?\(?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|oz)\b/
    ) ??
    formatText.match(/\b(caisse|paquet|emballage|boite|boîte)\s*de\s*(\d{1,3})\b[^\d]{0,24}?(\d+(?:[.,]\d+)?)\s*(ml|l|g|kg|oz)\b/);
  if (multiMass) {
    const isCaissePattern = /^(caisse|paquet|emballage|boite|boîte)$/i.test(multiMass[1]);
    const mult = Number.parseInt(isCaissePattern ? multiMass[2] : multiMass[1], 10);
    const sepToken = isCaissePattern ? multiMass[1] : multiMass[2];
    const val = Number.parseFloat((isCaissePattern ? multiMass[3] : multiMass[3]).replace(",", "."));
    const unit = isCaissePattern ? multiMass[4] : multiMass[4];
    // Audit déc. 2026 (§4.5) : « 102/120 g » (Babybel) = 102 g ou 120 g, pas 102 × 120 g = 12,24 kg.
    // Un entier avant « / » suivi de litres ou de kilos reste un nombre de contenants (« 6/1,5 L »).
    const alternativeFormats = sepToken === "/" && (unit === "g" || unit === "ml") && isAlternativeFormats(mult, val, unit);
    if (!alternativeFormats && mult >= 2 && mult <= 120 && val > 0) {
      const built = guardBeveragePlausibility(buildFromAmount(price, mult * val, unit), text);
      if (!built) return null;
      const perContainerPrice = Math.round((price / mult) * 100) / 100;
      const normText = normalizeSearchText(text);
      let containerType = "unité";
      let shortContainer = "u.";
      // Audit déc. 2026 (§4.5) : des mots entiers seulement. « entrepôt » (Costco) n'est pas un pot,
      // « bout de côtes » n'est pas une bouteille, « pacanes » n'est pas une canette.
      const containerText = `${sepToken} ${normText}`;
      if (
        // Mots entiers pour « canette » (jamais « pacanes »), début de mot pour les marques (« PepsiCo »).
        (/\b(?:canettes?|cannettes?|cans?)\b/.test(normText) ||
          /\b(?:red bull|monster|rockstar|guru|celsius|bubly|pepsi|coca|coke|sprite|7up|biere|seltzer)/.test(normText)) &&
        (unit === "ml" || unit === "l")
      ) {
        containerType = "canette";
        shortContainer = "can.";
      } else if (
        /^bout/.test(sepToken) ||
        // « bout 12/341 ml » (abréviation suivie d'un nombre) est une bouteille ; « bout de côtes » non.
        /\b(?:bouteilles?|btl|bottles?)\b|\bbout\b\.?(?=\s*\d)/.test(containerText)
      ) {
        containerType = "bouteille";
        shortContainer = "bout.";
      } else if (/\b(?:pots?|yogourts?|yaourts?|compotes?)\b/.test(containerText)) {
        containerType = "pot";
        shortContainer = "pot";
      } else if (/\b(?:sachets?|barres?|biscuits?|granola)\b/.test(containerText)) {
        containerType = "sachet";
        shortContainer = "sach.";
      } else if (/\bbo[iî]tes?\b/.test(containerText)) {
        containerType = "boîte";
        shortContainer = "boîte";
      }
      const valStr = Number.isInteger(val) ? String(val) : String(val).replace(".", ",");
      const unitStr = unit === "l" ? "L" : unit;
      return {
        ...built,
        packCount: mult,
        containerType,
        perContainerPrice,
        perContainerBadge: `${formatCAD(perContainerPrice)}/${shortContainer}`,
        formatSummary: `${mult} × ${valStr} ${unitStr}`,
      };
    }
  }

  // Range weight/volume: e.g. "400 à 454 g" or "400-454g" -> take upper/typical value
  // V3.6 (QA 2) : plus de point milieu inventé (« 162–212 g » ≠ 187 g). On affiche la VRAIE
  // fourchette de prix unitaire (« 1,65–2,15 $/100g ») et on trie sur le cas le moins favorable
  // (plus petit format = prix unitaire le plus élevé) : l'article n'est jamais avantagé à tort.
  const rangeMass = formatText.match(/(\d+(?:[.,]\d+)?)\s*(?:-|à|a)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|oz)\b/);
  if (rangeMass) {
    const v1 = Number.parseFloat(rangeMass[1].replace(",", "."));
    const v2 = Number.parseFloat(rangeMass[2].replace(",", "."));
    // Audit déc. 2026 (§4.5) : « Emb. de 6 à 342 g » = 6 muffins pour 342 g. Un format de moins de
    // 10 g n'existe pas : ce n'est pas une fourchette, on lit le format suivant (342 g).
    const range = buildRangeInfo(price, v1, v2, rangeMass[3]);
    if (range) return range;
  }

  // Audit déc. 2026 (§4.5) : « 102/120 G », « 100g / 199g », « 250 ou 300 g », « 1,52/2 L » = deux formats.
  const altMass = formatText.match(
    /(?<![\d.,])\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)?\s*(?:\/|\bou\b)\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/
  );
  // Lot de produits différents (« CHOCOLAT 400 G OU MERCI 210/250 G ») : le premier format écrit
  // reste celui qu'on calcule, comme avant ; la paire « a/b » ne compte que si elle vient en premier.
  const firstSingleIndex = formatText.search(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|lb|livres?|oz)\b/);
  const altComesFirst = altMass !== null && (firstSingleIndex < 0 || (altMass.index ?? 0) <= firstSingleIndex);
  if (altMass && altComesFirst && (!altMass[2] || altMass[2] === altMass[4])) {
    const v1 = Number.parseFloat(altMass[1].replace(",", "."));
    const v2 = Number.parseFloat(altMass[3].replace(",", "."));
    if (isAlternativeFormats(v1, v2, altMass[4])) return buildRangeInfo(price, v1, v2, altMass[4]);
  }

  // Audit 11 déc. 2026 (M2) : lot de produits différents « PÂTE DE TOMATES 156 ML OU FÈVES 398 ML » :
  // le prix au 100 ml n'est plus celui du seul premier format, c'est la fourchette des deux.
  const lotMass = formatText.match(
    /\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b(?:(?!\d)[^|]){0,60}?\bou\b(?:(?!\d)[^|]){0,60}?(\d+(?:[.,]\d+)?)\s*(?:(?:kg|g|ml|l)\s*)?(?:\/\s*\d+(?:[.,]\d+)?\s*)?(kg|g|ml|l)\b/
  );
  if (lotMass && lotMass[2] === lotMass[4]) {
    const v1 = Number.parseFloat(lotMass[1].replace(",", "."));
    const v2 = Number.parseFloat(lotMass[3].replace(",", "."));
    if (v1 !== v2 && isAlternativeFormats(v1, v2, lotMass[2])) {
      const range = buildRangeInfo(price, v1, v2, lotMass[2]);
      if (range) return range;
    }
  }

  // Standard weight/volume: e.g. "454 g", "1,5 kg", "2 l", "750 ml", "2 lb"
  const singleMass = formatText.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb|livres?|oz)\b/);
  if (singleMass) {
    const val = Number.parseFloat(singleMass[1].replace(",", "."));
    const unit = singleMass[2].startsWith("livre") ? "lb" : singleMass[2];
    if (val > 0) {
      return guardBeveragePlausibility(buildFromAmount(price, val, unit), text);
    }
  }

  return parseCountUnit(price, formatText);
}

/** Mots non alimentaires pour lesquels un $/100 g ou $/100 ml n'a aucun sens. */
const NON_FOOD_UNIT_GUARD =
  /\b(friteuses?|poeles? (?:a frire|antiadhesives?|en fonte)|chaudrons?|casseroles? (?:en|antiadhesive)|mijoteuses?|bouilloires?|cafetieres?|grille[\s-]?pain|melangeurs?|robots? culinaires?|aspirateurs?|papier hygienique|essuie[\s-]?tout|mouchoirs?|gobelets?|assiettes?|sacs? a (?:ordures|dechets|sandwich)|contenants? (?:alimentaires|hermetiques)|papier aluminium|pellicule plastique|revlon|rimmel|maybelline|l'?oreal|nivea|aveeno|lotions?|shampo?o?ings?|revitalisant|gel douche|savons?|dentifrice|deodorants?|maquillage|cosmetiques?|levres|vernis|parfums? (?:pour|eau de)|eau de (?:toilette|cologne|parfum)|bougies?|guitares?|jouets?|lego|rangement|poubelles?|glacieres?|treuils?|crics?|sangles?|arrimage|paracordes?|cordes? de (?:remorquage|recuperation)|chariots?|ridoirs?|aimants?|laveuses? a pression|nettoyeurs? de surface|etageres?|cuves? a lavage|bacs? a (?:loquets|fumier)|sapins? (?:artificiels?|floques?|pre[\s-]?illumines?)|sable et sel|deglacants?|lbs?\/po|charge (?:maximale|de travail)|capacite|plaques? de poids|halteres?)\b/;

/** Une bière/boisson à plus de 15 $/100 ml = volume de caisse manquant : on refuse le prix unitaire. */
function guardBeveragePlausibility(
  info: NormalizedUnitInfo | null,
  text: string
): NormalizedUnitInfo | null {
  if (!info || info.per100ml === null) return info;
  if (info.per100ml > 15 && /\b(bieres?|beer|canettes?|cans?|bouteilles?|boissons?|biere|cidre|seltzer|vins?)\b/.test(normalizeSearchText(text))) {
    return null;
  }
  return info;
}

const COUNT_TOKENS =
  "un\\.?|unités?|roul\\.?|rouleaux|sachets?|tranches?|canettes?|cannettes?|cans?|bouteilles?|bout\\.?|capsules?|dosettes?|t[\\s-]?discs?|œufs?|oeufs?|barres?|emballages?|pk|pack|gobelets?|assiettes?|feuilles|mouchoirs|couches|lingettes|sacs|serviettes|brosses|piles|cartouches?";

function containerForCountToken(token: string): { containerType: string; shortContainer: string; pluralWord: string } {
  if (/^can/.test(token)) return { containerType: "canette", shortContainer: "can.", pluralWord: "canettes" };
  if (/^bout/.test(token)) return { containerType: "bouteille", shortContainer: "bout.", pluralWord: "bouteilles" };
  if (/^roul/.test(token)) return { containerType: "rouleau", shortContainer: "roul.", pluralWord: "rouleaux" };
  if (/^(capsule|dosette|disque)/.test(token)) return { containerType: "capsule", shortContainer: "caps.", pluralWord: "capsules" };
  if (/^oeuf/.test(token)) return { containerType: "œuf", shortContainer: "œuf", pluralWord: "œufs" };
  if (/^tranche/.test(token)) return { containerType: "tranche", shortContainer: "tr.", pluralWord: "tranches" };
  if (/^sachet/.test(token)) return { containerType: "sachet", shortContainer: "sach.", pluralWord: "sachets" };
  if (/^barre/.test(token)) return { containerType: "barre", shortContainer: "barre", pluralWord: "barres" };
  return { containerType: "unité", shortContainer: "u.", pluralWord: "unités" };
}

function parseCountUnit(price: number, text: string): NormalizedUnitInfo | null {
  // Audit déc. 2026 (§4.5) : « T-Disc 8-16 un. », « 8 / 16 unités » = deux formats. Le prix par
  // capsule va de 0,37 $ à 0,75 $ (jamais « 5,96 $/caps. » ni le seul cas favorable) ; on trie sur
  // le cas le moins favorable, comme pour les poids.
  const countRange = text.match(
    new RegExp(`\\b(\\d{1,3})\\s*(?:-|–|à|a|\\/|ou)\\s*(\\d{1,3})\\s*(${COUNT_TOKENS})(?![\\p{L}])`, "u")
  );
  // Le premier compte écrit l'emporte : « 12 rouleaux doubles … 88-126 feuilles » = 12 rouleaux,
  // pas 88 à 126 feuilles.
  const firstCount = text.match(new RegExp(`\\b\\d+\\s*(?:${COUNT_TOKENS})(?![\\p{L}])`, "u"));
  const rangeComesFirst = countRange !== null && (firstCount?.index ?? Infinity) >= (countRange.index ?? 0);
  if (countRange && rangeComesFirst) {
    const lo = Math.min(Number.parseInt(countRange[1], 10), Number.parseInt(countRange[2], 10));
    const hi = Math.max(Number.parseInt(countRange[1], 10), Number.parseInt(countRange[2], 10));
    if (lo >= 2 && hi <= 500 && lo < hi) {
      const worst = Math.round((price / lo) * 100) / 100;
      const best = Math.round((price / hi) * 100) / 100;
      const { containerType, shortContainer, pluralWord } = containerForCountToken(
        normalizeSearchText(countRange[3] ?? "")
      );
      const fmtNum = (n: number) => n.toFixed(2).replace(".", ",");
      return {
        quantity: lo,
        rawUnit: "u.",
        per100g: null,
        perLb: null,
        per100ml: null,
        perUnit: worst,
        displayBadge: `${fmtNum(best)}–${formatCAD(worst)}/u.`,
        secondaryBadge: `format variable ${lo}–${hi} ${pluralWord}`,
        isEstimated: true,
        packCount: lo,
        containerType,
        perContainerPrice: worst,
        perContainerBadge: `${fmtNum(best)}–${formatCAD(worst)}/${shortContainer}`,
        formatSummary: `${lo} à ${hi} ${pluralWord}`,
      };
    }
  }

  // Unit counts: e.g. "12 rouleaux", "18 un.", "24 canettes", "6 muffins", "50 gobelets"
  // Audit déc. 2026 (§4.5) : « paquet de 18 » (rasoirs Gillette Costco : 51,99 $ / 18 = 2,89 $/u.) ;
  // « 2 x 25 unités » = 50 unités. Un « paquet de N » proposé comme autre choix (« rôtissoire ou
  // paq. de 6 moules ») ne donne pas de prix à l'unité : le prix vaut aussi pour l'autre article.
  const packOfCount = text.match(
    new RegExp(`(?<![\\d.,])\\b(\\d{1,2})\\s*[x×]\\s*(\\d{1,3})\\s*(${COUNT_TOKENS})(?![\\p{L}])`, "u")
  );
  // Viandes, poissons, fruits et légumes se vendent souvent au poids : « Paq. de 3 poitrines de poulet »
  // à 6,34 $ = 6,34 $/lb (Walmart), jamais 2,11 $ la poitrine.
  const soldByWeightAisle = /^(?:Viandes|Fruits)/.test(classifyAisle(text));
  const countMatch =
    text.match(new RegExp(`\\b(\\d+)\\s*(${COUNT_TOKENS})(?![\\p{L}])`, "u")) ??
    (soldByWeightAisle
      ? null
      : text.match(
          /(?<!\bou\s{1,3})\b(?:paquets?|paq\.?|emballages?)\s+de\s+(\d{1,3})\b(?!\s*(?:[.,]\d+)?\s*(?:kg|g|mg|ml|l|lb|oz|%))/
        ));
  if (packOfCount || countMatch) {
    // « rouleaux Jumbo, 30 × 185 feuilles » = 30 rouleaux de 185 feuilles : on compte les rouleaux.
    const rollsOfSheets =
      packOfCount !== null &&
      /^feuille/.test(normalizeSearchText(packOfCount[3] ?? "")) &&
      /\b(?:rouleaux|roul)\b/.test(normalizeSearchText(text));
    const count = packOfCount
      ? rollsOfSheets
        ? Number.parseInt(packOfCount[1], 10)
        : Number.parseInt(packOfCount[1], 10) * Number.parseInt(packOfCount[2], 10)
      : Number.parseInt(countMatch![1], 10);
    const token = rollsOfSheets
      ? "rouleaux"
      : normalizeSearchText((packOfCount ? packOfCount[3] : countMatch![2]) ?? "");
    if (count > 1 && count <= 500) {
      const perUnit = Math.round((price / count) * 100) / 100;
      let containerType = "unité";
      let shortContainer = "u.";
      let pluralWord = "unités";
      if (/^can/.test(token)) {
        containerType = "canette";
        shortContainer = "can.";
        pluralWord = "canettes";
      } else if (/^bout/.test(token)) {
        containerType = "bouteille";
        shortContainer = "bout.";
        pluralWord = "bouteilles";
      } else if (/^roul/.test(token)) {
        containerType = "rouleau";
        shortContainer = "roul.";
        pluralWord = "rouleaux";
      } else if (/^(capsule|dosette|disque)/.test(token)) {
        containerType = "capsule";
        shortContainer = "caps.";
        pluralWord = "capsules";
      } else if (/^oeuf/.test(token)) {
        containerType = "œuf";
        shortContainer = "œuf";
        pluralWord = "œufs";
      } else if (/^tranche/.test(token)) {
        containerType = "tranche";
        shortContainer = "tr.";
        pluralWord = "tranches";
      } else if (/^sachet/.test(token)) {
        containerType = "sachet";
        shortContainer = "sach.";
        pluralWord = "sachets";
      } else if (/^barre/.test(token)) {
        containerType = "barre";
        shortContainer = "barre";
        pluralWord = "barres";
      }
      return {
        quantity: count,
        rawUnit: "u.",
        per100g: null,
        perLb: null,
        per100ml: null,
        perUnit,
        displayBadge: `${formatCAD(perUnit)}/u.`,
        secondaryBadge: `${count} ${pluralWord}`,
        packCount: count,
        containerType,
        perContainerPrice: perUnit,
        perContainerBadge: `${formatCAD(perUnit)}/${shortContainer}`,
        formatSummary: `${count} ${pluralWord}`,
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

export function formatPackSizeLabel(unitInfo: NormalizedUnitInfo | null): string | null {
  // Audit déc. 2026 (§4.5) : jamais le poids aberrant d'un « Prix à vérifier » (« 12,24 kg »).
  if (!unitInfo || unitInfo.needsCheck) return null;
  if (unitInfo.rawUnit === "lb" && unitInfo.quantity === 1) return "/lb";
  if (unitInfo.rawUnit === "g") {
    if (unitInfo.quantity >= 1000) {
      const kg = unitInfo.quantity / 1000;
      const formatted = Number.isInteger(kg) ? String(kg) : kg.toFixed(2).replace(/0$/, "").replace(".", ",");
      return `${formatted} kg`;
    }
    return `${unitInfo.quantity} g`;
  }
  if (unitInfo.rawUnit === "ml") {
    if (unitInfo.quantity >= 1000) {
      const l = unitInfo.quantity / 1000;
      const formatted = Number.isInteger(l) ? String(l) : l.toFixed(2).replace(/0$/, "").replace(".", ",");
      return `${formatted} L`;
    }
    return `${unitInfo.quantity} ml`;
  }
  if (unitInfo.rawUnit === "u.") {
    return `${unitInfo.quantity} un.`;
  }
  return null;
}

/**
 * Garde locale (sans import, pour éviter tout cycle avec `food-guard.ts`) : mots qui interdisent
 * toute inférence de format alimentaire standard.
 */
const NON_FOOD_INFERENCE_GUARD =
  /\b(revlon|rimmel|maybelline|l'?oreal|covergirl|st\.? ?ives|nivea|aveeno|levres|lipstick|baume|lotions?|karite|savons?|shampo?o?ings?|cosmetiques?|maquillage|guitares?|gibson|les paul|fender|plumeurs?|suif|oiseaux|gobelets?|jouets?|lego)\b/;

/**
 * Last-resort fallback ONLY when Flipp search + Flipp /items/{id} detail BOTH omit the package size.
 * Strictly limited to unmistakable standardized Quebec staples so we never fabricate misleading $/100g.
 */
export function inferStandardQuebecUnitInfo(
  price: number | null,
  ...textParts: Array<string | null | undefined>
): NormalizedUnitInfo | null {
  if (price === null || !Number.isFinite(price) || price <= 0) return null;
  const existing = parseNormalizedUnit(price, ...textParts);
  if (existing) return existing;

  const norm = normalizeSearchText(textParts.filter(Boolean).join(" "));
  if (!norm) return null;

  // V3.5 (P0-3) : ne JAMAIS fabriquer un format alimentaire sur un article non alimentaire
  // (rouge à lèvres Revlon « beurre », savon au beurre de karité, guitare « crème au beurre »…).
  if (NON_FOOD_INFERENCE_GUARD.test(norm)) return null;

  // 1. Conventional Quebec dairy butter block is universally 454 g (1 lb)
  // Exclude garlic/herb/flavored, nut butters, vegan/plant, organic/whipped/half-blocks, baked goods
  if (
    /\bbeurre\b/.test(norm) &&
    !/\b(arachide|amande|noisette|noix|cajou|tournesol|sesame|tahini|erable|pomme|citrouille|karite|cacao|corps|ail|herbes|compose|aromatise|vegetal|vegetalien|vegan|plantes|margarine|bio|biologique|organic|fouette|tartinable|demi|batonnet|biscuit|croissant|brioche|caramel|poulet|sauce|mais|popcorn|porc|filet|lait de beurre|babeurre|buttermilk|levres|savon|lotion|creme au beurre|guitare|gibson|revlon|rimmel|cosmetique|baume)\b/.test(
      norm
    ) &&
    price >= 3.0 &&
    price <= 9.99
  ) {
    const inferred = buildFromAmount(price, 454, "g");
    if (inferred) {
      return {
        ...inferred,
        isEstimated: true,
      };
    }
  }

  // 2. Audit déc. 2026 (§4.5) : œufs dont le nombre est écrit (« Calibre gros 18 » chez Bonichoix,
  // 5,99 $ → 0,33 $/œuf, et non 0,50 $ calculé sur une douzaine supposée).
  const isFreshEggs =
    /\boeufs?\b/.test(norm) &&
    !/\b(chocolat|nouilles|pates|salade|liquide|blancs d|paques|kinder|cadbury|rouleaux|egg roll)\b/.test(norm);
  const eggCount = isFreshEggs
    ? norm.match(/\b(6|12|15|18|24|30)\b(?!\s*(?:[.,]\d|g\b|kg\b|ml\b|l\b|lb\b|oz\b|%|\$|x\b))/)
    : null;
  if (eggCount && price >= 1.49 && price <= 15) {
    const count = Number.parseInt(eggCount[1], 10);
    const perUnit = Math.round((price / count) * 100) / 100;
    return {
      quantity: count,
      rawUnit: "u.",
      per100g: null,
      perLb: null,
      per100ml: null,
      perUnit,
      displayBadge: `${formatCAD(perUnit)}/u.`,
      secondaryBadge: `${count} œufs`,
      packCount: count,
      containerType: "œuf",
      perContainerPrice: perUnit,
      perContainerBadge: `${formatCAD(perUnit)}/œuf`,
      formatSummary: `${count} œufs`,
    };
  }

  // 3. Fresh carton of eggs (standard Quebec dozen when neither 6/18/24/30 nor egg-based product is mentioned)
  if (
    /\boeufs?\b/.test(norm) &&
    !/\b(chocolat|nouilles|pates|salade|liquide|blancs d|paques|kinder|cadbury|rouleaux|egg roll|6|18|24|30)\b/.test(
      norm
    ) &&
    price >= 1.99 &&
    price <= 7.49
  ) {
    const perUnit = Math.round((price / 12) * 100) / 100;
    return {
      quantity: 12,
      rawUnit: "u.",
      per100g: null,
      perLb: null,
      per100ml: null,
      perUnit,
      displayBadge: `${formatCAD(perUnit)}/u.`,
      secondaryBadge: "12 unités (std)",
      isEstimated: true,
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

/**
 * V3.5 (P1-8) — Rayons par ordre de priorité rigoureux (normalisation `œ → oe` incluse) :
 * 1. Non-alimentaire / Maison & pharmacie  2. Surgelés explicites  3. Garde-manger (sauces, condiments,
 * barres, croustilles)  4. Boissons  5. Produits laitiers & œufs  6. Boulangerie  7. Viandes & poissons
 * 8. Fruits & légumes frais (en dernier : « ail », « tomates », « pommes », « orange » apparaissent
 * dans des pizzas, ketchups, beurres, sauces et… chaussettes orange !).
 */
const AISLE_NON_FOOD =
  /\b(papier (?:hygienique|essuie|mouchoir)|essuie[\s-]?tout|mouchoirs?|detergents?|lessive|assouplissant|javellisant|savons?|shampo?o?ings?|revitalisant|dentifrice|brosses? a dents|couches?|lingettes|nettoyants?|tide|cascade|charmin|cashmere|royale|vitamines?|tylenol|advil|medicaments?|pharmacie|deodorants?|antisudorifique|eau de javel|eau de toilette|eau de cologne|creme hydratante|creme ceramique|tirtir|serums?|lotions?|beaute|maquillage|cosmetiques?|levres|rouge a levres|vernis|buckley|rasoirs?|serviettes? (?:hygieniques|sanitaires)|tampons|piles|ampoules?|sacs? a (?:ordures|dechets)|papier aluminium|pellicule plastique|gobelets?|assiettes? (?:en papier|jetables?)|ustensiles|chaussettes|pyjamas?|t-shirts?|chandails?|manteaux?|tuques?|bottes|lego|duplo|play[\s-]?doh|pate a modeler|jouets?|figurines?(?! (?:en|de|au) chocolat)|funko|jeux? de societe|poupees?|peluches?|casse[\s-]?tetes?|moulins? a (?:cafe|epices|poivre)|cafetieres?|machines? a (?:cafe|espresso)|friteuses?|poeles? (?:a frire|antiadhesives?)|chaudrons?|mijoteuses?|grille[\s-]?pain|bouilloires?|melangeurs?|litiere|nourriture pour (?:chats?|chiens?)|bougies?|guitares?|outils?|perceuses?|chaines? zinguees?)\b/;
const AISLE_FROZEN =
  /\b(surgelee?s?|congelee?s?|frozen|ice cream|creme glacee|creme glacees|sorbets?|cornets? glaces?|batonnets? glaces?|frites|pizza|pizzas|pepites|nuggets|legumes surgeles|gaufres surgelees|pogos?|repas surgeles)\b/;
const AISLE_ICED_DRINK = /\b(cafe glace|the glace|boissons? glacees?|cafe froid|latte glace)\b/;
const AISLE_PANTRY =
  // Audit 11 déc. 2026 (M2) : pâte de tomates et fèves en boîte sont au garde-manger, pas aux fruits et légumes.
  /\b(pates? de tomates?|tomates? (?:en des|broyees|etuvees|en conserve)|passata|feves(?: au lard)?|pois chiches|lentilles|laits? de coco|cremes? de coco|laits? concentre|ketchup|moutarde|mayonnaise|relish|vinaigrettes?|vinaigre|sauces?|soupes?|bouillons?|pates alimentaires|pates|spaghettis?|macaronis?|riz|farine|sucre|huiles?|cereales?|gruau|avoine|confitures?|beurre d'?arachides?|tartinades?|nutella|miel|sirops?|croustilles?|chips|craquelins?|biscuits?|barres? (?:granola|tendres|de cereales|proteinees?)|granola|chocolats?|bonbons?|noix|amandes|arachides|haricots?|conserves?|en conserve|epices?|assaisonnements?|ramen|nouilles|salsa|olives|cornichons|thon en conserve|mais souffle|popcorn|pouding|jell-?o|melange a gateau)\b/;
const AISLE_DRINKS =
  /\b(jus|eau|eaux|cola|pepsi|coca|boissons?|cafe|cafes|the (?:vert|noir|glace|chai|earl grey|orange pekoe|en sachets)|thes|tisanes?|red rose|lipton|salada|tetley|bieres?|vins?|limonade|kombucha|soda|gatorade|energisante?s?|lait d'amande|lait d'avoine|boisson vegetale|oasis|tropicana|red bull|capsules? de cafe|k-cup)\b/;
const AISLE_DAIRY =
  /\b(lait|beurres?|fromages?|yogourts?|yaourts?|cremes?|oeufs?|margarine|cheddar|mozzarella|brie|parmesan|kefir|cottage|ricotta|bocconcini|creme sure|babeurre)\b/;
const AISLE_BAKERY =
  /\b(pains?|bagels?|croissants?|muffins?|tortillas?|pitas?|baguettes?|brioches?|gateaux?|tartes?|patisseries?|boulangerie|beignes?|chocolatines?|naans?)\b/;
const AISLE_MEAT =
  /\b(poulets?|boeuf|porc|steaks?|biftecks?|hachee?s?|bacon|saucisses?|jambons?|dindes?|dindons?|agneaux?|veau|saumons?|truites?|crevettes?|poissons?|thon|morue|tilapia|aiglefin|viandes?|cotelettes?|rotis?|filets?|escalopes?|charcuteries?|pepperoni|salami|pilons?|cuisses?|ailes?|poitrines?|bavettes?|surlonge|contre-filet|cubes? a ragout|merguez|homard|petoncles)\b/;
const AISLE_PRODUCE =
  /\b(pommes?|bananes?|fraises?|bleuets?|framboises?|mures?|prunes?|plums?|raisins?|oranges?|clementines?|mandarines?|citrons?|limes?|avocats?|tomates?|laitues?|salades?|carottes?|brocolis?|choux?|chou-fleur|concombres?|mini-concombres?|poivrons?|oignons?|ail|patates?|pommes? de terre|champignons?|celeris?|epinards?|melons?|cantaloups?|ananas|mangues?|poires?|peches?|nectarines?|courges?|courgettes?|zucchinis?|legumes?|fruits?|kiwis?|cerises?|asperges|haricots verts|raspberries|blackberries|strawberries|blueberries)\b/;

export function classifyAisle(name: string, description?: string | null): GroceryAisle {
  // Audit déc. 2026 (§5.4) : « veau de lait » n'est pas du lait ; « melon d'eau » n'est pas de l'eau.
  const t = normalizeSearchText(`${name} ${description ?? ""}`)
    .replace(/[’]/g, "'")
    .replace(/\b(veau|agneau|cochon|porcelet) de lait\b/g, "$1")
    .replace(/\bmelons? d'eau\b/g, "melon");
  if (!t) return "Autres";

  if (AISLE_NON_FOOD.test(t)) return "Pharmacie & maison";
  if (AISLE_ICED_DRINK.test(t)) return "Boissons";
  // Bûche de Noël : dessert de boulangerie (glacée : surgelés), jamais « Fruits & légumes ».
  if (/\bbuch(?:e|ette)s?\b/.test(t) && !/\bbuches? (?:de bois|d'allumage|ecologiques?)\b/.test(t)) {
    return /\bbuch(?:e|ette)s? glacee?s?\b|\bcreme glacee\b/.test(t) || AISLE_FROZEN.test(t) ? "Surgelés" : "Boulangerie";
  }
  if (AISLE_FROZEN.test(t) && !/\b(jus|cafe|the)\b/.test(t)) return "Surgelés";
  // Quiche fraîche : plat préparé, pas « Fruits & légumes » même « aux épinards ».
  if (/\bquiches?\b/.test(t)) return "Autres";
  // Lait (y compris au chocolat) : rayon laitier, pas garde-manger ; « chocolat au lait » reste une friandise.
  if (/^(?:[a-z'-]+ )?laits?\b(?! (?:de coco|d'amande|d'avoine|de soya|de riz|vegetal|concentre))/.test(t)) {
    return "Produits laitiers & œufs";
  }
  // Beurre (y compris beurre à l'ail) avant le garde-manger, sauf beurre d'arachide / biscuits au beurre…
  if (
    /\bbeurres?\b/.test(t) &&
    !/\bbeurres? d'?(arachides?|amandes?|noix|cajou)\b/.test(t) &&
    !/\b(biscuits?|croissants?|craquelins?|sables?|popcorn|mais souffle|poulet au beurre|butter chicken)\b/.test(t)
  ) {
    return "Produits laitiers & œufs";
  }
  if (/\bcremes? (?:a cafe|sure|a fouetter|champetre|a cuisson|\d+ ?%)/.test(t)) return "Produits laitiers & œufs";
  if (AISLE_PANTRY.test(t)) return "Garde-manger";
  if (AISLE_DRINKS.test(t) && !/\bau jus\b/.test(t)) return "Boissons";
  // Audit 11 déc. 2026 : « poitrines de poulet panées babeurre » restent de la viande.
  if (AISLE_DAIRY.test(AISLE_MEAT.test(t) ? t.replace(/\b(babeurre|buttermilk)\b/g, " ") : t)) return "Produits laitiers & œufs";
  if (AISLE_BAKERY.test(t)) return "Boulangerie";
  if (AISLE_MEAT.test(t)) return "Viandes & poissons";
  if (AISLE_PRODUCE.test(t)) return "Fruits & légumes";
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

export function containsPorkOrAlcohol(text: string): boolean {
  return PORK_OR_ALCOHOL_EXCLUSION.test(normalizeSearchText(text));
}

export function detectDietaryTags(
  name: string,
  merchant?: string | null,
  description?: string | null,
  saleStory?: string | null,
  // Audit 11 déc. 2026 (M5) : la marque (ex. « Zabiha Halal ») compte aussi.
  brand?: string | null
): Array<"halal" | "quebec" | "bio" | "sans_gluten"> {
  const tags: Array<"halal" | "quebec" | "bio" | "sans_gluten"> = [];
  const combined = `${name} ${brand ?? ""} ${description ?? ""} ${saleStory ?? ""}`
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

/**
 * Instant (0 ms, client/server-safe) Glouton-inspired deal score out of 10.
 * Evaluates verified discount %, Quebec grocery staple price benchmarks (chicken, butter,
 * cheddar, eggs, strawberries, ground beef, salmon, coffee, pasta, toilet paper, etc.),
 * loyalty points net boost, and shrinkflation penalty.
 *
 * Audit déc. 2026 (§6.1) : la note ne dépend que de l'offre elle-même (prix, rabais réel, prix
 * unitaire, conditions). Pour l'afficher, passer par `offerScore10` (offer-score.ts) : une seule
 * note par offre, la même sur la carte, la fiche, l'inspecteur, les Aubaines et le Comparer.
 */
export function estimateQuickDealScore10(
  item: Pick<
    FlyerItem,
    | "name"
    | "price"
    | "originalPrice"
    | "discountPercent"
    | "unitInfo"
    | "description"
    | "saleStory"
    | "postPriceText"
    | "loyaltyInfo"
    | "shrinkflation"
    | "aisle"
  > & { isRebateOnly?: boolean }
): number {
  const price = item.price;
  if (item.isRebateOnly || price === null || !Number.isFinite(price) || price <= 0) {
    return 5.0;
  }

  let score = 5.4;

  // 1. Discount percentage vs regular price
  const computedPct =
    item.discountPercent !== null && item.discountPercent > 0
      ? item.discountPercent
      : item.originalPrice !== null && item.originalPrice > price
        ? ((item.originalPrice - price) / item.originalPrice) * 100
        : null;

  if (computedPct !== null) {
    if (computedPct >= 50) score += 3.6;
    else if (computedPct >= 40) score += 3.1;
    else if (computedPct >= 30) score += 2.5;
    else if (computedPct >= 20) score += 1.7;
    else if (computedPct >= 12) score += 0.9;
    else if (computedPct > 0 && computedPct <= 8) score -= 0.9;
  }

  // 2. Quebec grocery staple benchmarks (detects great deals even without originalPrice)
  const text = normalizeSearchText(
    `${item.name} ${item.description ?? ""} ${item.saleStory ?? ""} ${item.postPriceText ?? ""}`
  );
  const unit = item.unitInfo;
  const perLb = unit?.perLb ?? null;
  const per100g = unit?.per100g ?? null;
  const per100ml = unit?.per100ml ?? null;
  const perUnit = unit?.perUnit ?? null;

  let stapleFloor = 0;

  // Raw unpackaged meat/produce in Flipp's circular feed (e.g. Super C / Maxi) often omits "/lb"
  // in item.name when no fixed package weight (g/kg/ml/un.) is present. Use price as /lb ONLY for score estimation!
  const isUnpackagedWeightCandidate =
    !unit &&
    !/\b(sac|sacs|caisse|boite|paquet|plateau|pot|bouteille|conserve|\d+\s*(?:g|kg|ml|l|oz|un))\b/.test(
      text
    );
  const inferLbForScore = (maxReasonableLb: number): number | null => {
    if (perLb !== null) return perLb;
    if (/\b(lb|lbs|livre|livres)\b/.test(text)) return price;
    if (isUnpackagedWeightCandidate && price >= 0.79 && price <= maxReasonableLb) return price;
    return null;
  };

  // Poitrine de poulet désossée (exclut pané/surgelé/charcuterie/bouillon)
  const isNonRawPoultry =
    /\b(pane|panes|panee|panees|breaded|pepite|pepites|nugget|nuggets|croquette|croquettes|tranche|tranches|charcuterie|deli|roti|rotie|bouillon|soupe|broth)\b/.test(
      text
    );
  if (!isNonRawPoultry && /\bpoitrines?\b/.test(text) && /\b(poulet|chicken)\b/.test(text)) {
    const isBoneless = /\b(desossee?s?|sans os|boneless)\b/.test(text);
    const lbVal = inferLbForScore(9.99);
    if (lbVal !== null) {
      if (isBoneless) {
        if (lbVal <= 4.49) stapleFloor = 9.5;
        else if (lbVal <= 4.99) stapleFloor = 9.0;
        else if (lbVal <= 5.99) stapleFloor = 8.2;
        else if (lbVal <= 6.79) stapleFloor = 7.5;
      } else {
        if (lbVal <= 2.49) stapleFloor = 9.0;
        else if (lbVal <= 2.99) stapleFloor = 8.3;
      }
    }
  } else if (
    !isNonRawPoultry &&
    /\b(cuisses?|pilons?|hauts? de cuisse|poulet entier|poulet frais)\b/.test(text) &&
    /\b(poulet|chicken)\b/.test(text)
  ) {
    const lbVal = inferLbForScore(4.99);
    if (lbVal !== null) {
      if (lbVal <= 1.99) stapleFloor = 9.2;
      else if (lbVal <= 2.49) stapleFloor = 8.5;
      else if (lbVal <= 2.99) stapleFloor = 7.9;
    }
  }

  // Ailes de poulet & poulet pané surgelé (La Cage, St-Hubert, Flamingo, Pinty's)
  if (/\b(ailes? de poulet|chicken wings)\b/.test(text)) {
    if (price <= 6.99) stapleFloor = Math.max(stapleFloor, 9.0);
    else if (price <= 8.49) stapleFloor = Math.max(stapleFloor, 8.4);
    else if (price <= 9.99) stapleFloor = Math.max(stapleFloor, 7.8);
  } else if (
    /\b(pepites?|lanieres?|languettes?|croquettes?|popcorn)\b/.test(text) &&
    /\b(poulet|chicken)\b/.test(text)
  ) {
    if (price <= 6.99) stapleFloor = Math.max(stapleFloor, 8.9);
    else if (price <= 8.49) stapleFloor = Math.max(stapleFloor, 8.2);
  }

  // Bœuf haché
  if (/\bboeuf\b/.test(text) && /\bhachee?s?\b/.test(text)) {
    const lbVal = inferLbForScore(7.99);
    if (lbVal !== null) {
      if (lbVal <= 3.99) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (lbVal <= 4.99) stapleFloor = Math.max(stapleFloor, 8.6);
      else if (lbVal <= 5.79) stapleFloor = Math.max(stapleFloor, 7.8);
    }
  }

  // Saumon / truite
  if (/\b(saumon|truite)\b/.test(text) && !/\b(fume|boite|conserve|chat|poke)\b/.test(text)) {
    const lbVal = inferLbForScore(12.99);
    if (lbVal !== null) {
      if (lbVal <= 7.99) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (lbVal <= 9.99) stapleFloor = Math.max(stapleFloor, 8.4);
    }
  }

  // Beurre (454 g)
  if (/\bbeurre\b/.test(text) && !/\b(arachide|amande|noisette|corps|karite|biscuits?|croissants?|buches?|tartes?)\b/.test(text)) {
    const isStandardPack =
      (unit?.rawUnit === "g" && unit.quantity >= 400) ||
      /\b454\s*g\b/.test(text) ||
      (!unit && price >= 3.29 && price <= 5.99);
    if (isStandardPack) {
      if (price <= 4.49) stapleFloor = Math.max(stapleFloor, 9.6);
      else if (price <= 4.99) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (price <= 5.49) stapleFloor = Math.max(stapleFloor, 8.3);
      else if (price <= 5.99) stapleFloor = Math.max(stapleFloor, 7.6);
    } else if (per100g !== null) {
      if (per100g <= 1.1) stapleFloor = Math.max(stapleFloor, 9.1);
      else if (per100g <= 1.25) stapleFloor = Math.max(stapleFloor, 8.2);
    }
  }

  // Margarine (427–907 g)
  if (/\bmargarine\b/.test(text)) {
    if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 8.7);
    else if (price <= 5.99 && (/\b(850|907)\s*g\b/.test(text) || !unit)) {
      stapleFloor = Math.max(stapleFloor, 8.1);
    }
  }

  // Fromage cheddar / mozzarella / fromage à la crème
  if (/\b(fromage|cheddar|mozzarella|brie|camembert|bocconcini)\b/.test(text) && !/\b(pizza|croustille|craquelin|sauce|macaroni|gateau)\b/.test(text)) {
    if (per100g !== null) {
      if (per100g <= 1.1) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (per100g <= 1.25) stapleFloor = Math.max(stapleFloor, 8.6);
      else if (per100g <= 1.45) stapleFloor = Math.max(stapleFloor, 7.9);
    } else if (price <= 4.99 && /\b(400|450|500)\s*g\b/.test(text)) {
      stapleFloor = Math.max(stapleFloor, 9.0);
    } else if (price <= 3.99) {
      stapleFloor = Math.max(stapleFloor, 8.1);
    }
  }

  // Œufs (douzaine)
  if (/\boeufs?\b/.test(text) && !/\b(chocolat|nouilles|pates|salade)\b/.test(text)) {
    if (perUnit !== null) {
      if (perUnit <= 0.25) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (perUnit <= 0.29) stapleFloor = Math.max(stapleFloor, 8.6);
      else if (perUnit <= 0.33) stapleFloor = Math.max(stapleFloor, 7.8);
    } else if (/\b12\b/.test(text) || (!unit && price >= 2.29 && price <= 3.79)) {
      if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 9.2);
      else if (price <= 3.49) stapleFloor = Math.max(stapleFloor, 8.5);
      else stapleFloor = Math.max(stapleFloor, 7.9);
    }
  }

  // Petits fruits (fraises, bleuets, framboises, mûres)
  if (/\b(fraises?|bleuets?|framboises?|mures?)\b/.test(text) && !/\b(yogourt|confiture|sirop|cereal|biscuit|gateau|boisson|jus)\b/.test(text)) {
    if (price <= 1.99) stapleFloor = Math.max(stapleFloor, 9.4);
    else if (price <= 2.49) stapleFloor = Math.max(stapleFloor, 8.9);
    else if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 8.3);
    else if (price <= 3.49) stapleFloor = Math.max(stapleFloor, 7.7);
  }

  // Café moulu / grains / capsules
  if (/\bcafe\b/.test(text) && !/\b(creme|cremier|biscuit|gateau|glace)\b/.test(text)) {
    if (per100g !== null) {
      if (per100g <= 1.75) stapleFloor = Math.max(stapleFloor, 9.0);
      else if (per100g <= 2.15) stapleFloor = Math.max(stapleFloor, 8.2);
    } else if (/\b(capsules?|tassimo|k-?cup|nespresso|dosettes?)\b/.test(text) && price <= 6.99) {
      stapleFloor = Math.max(stapleFloor, 8.5);
    } else if (price <= 6.99) {
      stapleFloor = Math.max(stapleFloor, 8.2);
    }
  }

  // Huile d'olive & huile végétale
  if (/\bhuile d['’ ]?olive\b/.test(text)) {
    if (per100ml !== null) {
      if (per100ml <= 0.99) stapleFloor = Math.max(stapleFloor, 9.1);
      else if (per100ml <= 1.25) stapleFloor = Math.max(stapleFloor, 8.3);
    } else if (price <= 8.99) {
      stapleFloor = Math.max(stapleFloor, 8.3);
    }
  }

  // Pâtes sèches, sauces pâtes, soupes & bouillons, légumineuses/conserves
  if (/\b(pates|spaghetti|penne|macaroni|fusilli|rigatoni)\b/.test(text) && !/\b(sauce|salade|repas|surgele)\b/.test(text)) {
    if (price <= 1.29) stapleFloor = Math.max(stapleFloor, 9.1);
    else if (price <= 1.79) stapleFloor = Math.max(stapleFloor, 8.3);
  } else if (/\b(sauce (?:pates|tomate|spaghetti|marinara)|classico)\b/.test(text) && price <= 2.79) {
    stapleFloor = Math.max(stapleFloor, 8.2);
  } else if (/\b(bouillon|soupe)\b/.test(text) && !/\bnouille\b/.test(text) && price <= 1.99) {
    stapleFloor = Math.max(stapleFloor, 8.1);
  }

  // Papier hygiénique & essuie-tout
  if (/\bpapier hygienique\b/.test(text)) {
    if (perUnit !== null) {
      if (perUnit <= 0.42) stapleFloor = Math.max(stapleFloor, 9.0);
      else if (perUnit <= 0.55) stapleFloor = Math.max(stapleFloor, 8.2);
    } else if (price <= 6.99) {
      stapleFloor = Math.max(stapleFloor, 8.2);
    }
  }

  // Porc frais (côtelettes, filet, rôti, porc haché) & Saucisses / Jambon
  if (
    /\bporc\b/.test(text) &&
    !/\b(saucisse|bacon|jambon|charcuterie|bouillon)\b/.test(text)
  ) {
    const lbVal = inferLbForScore(5.49);
    if (lbVal !== null) {
      if (lbVal <= 2.49) stapleFloor = Math.max(stapleFloor, 9.1);
      else if (lbVal <= 2.99) stapleFloor = Math.max(stapleFloor, 8.6);
      else if (lbVal <= 3.99) stapleFloor = Math.max(stapleFloor, 8.0);
    }
  } else if (/\bsaucisses?\b/.test(text) && price <= 4.49) {
    stapleFloor = Math.max(stapleFloor, 8.3);
  } else if (/\b(jambon|charcuterie|dinde tranchee|poulet tranche)\b/.test(text) && price <= 4.99) {
    stapleFloor = Math.max(stapleFloor, 8.0);
  }

  // Bœuf (steak, rôti, cubes) & Veau
  if (
    /\b(boeuf|bifteck|steak|roti de boeuf|roti de palette|contre-filet|haut de surlonge)\b/.test(text) &&
    !/\b(hache|bouillon|soupe|sauce|epice|chat|chien)\b/.test(text)
  ) {
    const lbVal = inferLbForScore(11.99);
    if (lbVal !== null) {
      if (lbVal <= 6.99) stapleFloor = Math.max(stapleFloor, 9.1);
      else if (lbVal <= 8.99) stapleFloor = Math.max(stapleFloor, 8.4);
      else if (lbVal <= 9.99) stapleFloor = Math.max(stapleFloor, 7.8);
    }
  }

  // Bacon (375–500 g)
  if (/\bbacon\b/.test(text) && !/\b(saveur|croustille|craquelin|trempette|salade|soupe)\b/.test(text)) {
    if (price <= 3.99) stapleFloor = Math.max(stapleFloor, 9.1);
    else if (price <= 4.99) stapleFloor = Math.max(stapleFloor, 8.4);
    else if (price <= 5.49) stapleFloor = Math.max(stapleFloor, 7.8);
  }

  // Crevettes & thon en boîte
  if (/\bcrevettes?\b/.test(text) && !/\b(saveur|nouille|ramen|croustille)\b/.test(text)) {
    if (price <= 6.99) stapleFloor = Math.max(stapleFloor, 8.8);
    else if (price <= 8.99) stapleFloor = Math.max(stapleFloor, 8.2);
  } else if (/\bthon\b/.test(text) && !/\b(chat|salade preparee)\b/.test(text) && price <= 1.49) {
    stapleFloor = Math.max(stapleFloor, 8.5);
  }

  // Lait (2 L / 4 L / PurFiltre / Sans lactose)
  if (
    /\blait\b/.test(text) &&
    !/\b(chocolat|laitue|corporel|demaquillant|evapore|condense|coco|nutella|tartinade|poule)\b/.test(text)
  ) {
    if (per100ml !== null) {
      if (per100ml <= 0.19) stapleFloor = Math.max(stapleFloor, 8.7);
      else if (per100ml <= 0.24) stapleFloor = Math.max(stapleFloor, 8.1);
    } else if (/\b(pur\s*filtre|sans lactose|microfiltre)\b/.test(text) && price <= 4.99) {
      stapleFloor = Math.max(stapleFloor, 8.5);
    } else if (/\b2\s*l\b/.test(text) && price <= 4.49) {
      stapleFloor = Math.max(stapleFloor, 8.2);
    } else if (/\b4\s*l\b/.test(text) && price <= 7.79) {
      stapleFloor = Math.max(stapleFloor, 8.3);
    }
  }

  // Yogourt (pot 650–750 g ou multipack)
  if (/\b(yogourt|yaourt)\b/.test(text) && !/\b(glace|barre|biscuit)\b/.test(text)) {
    if (per100g !== null) {
      if (per100g <= 0.42) stapleFloor = Math.max(stapleFloor, 8.8);
      else if (per100g <= 0.55) stapleFloor = Math.max(stapleFloor, 8.1);
    } else if (price <= 3.49) {
      stapleFloor = Math.max(stapleFloor, 8.3);
    }
  }

  // Fruits & légumes populaires au Québec
  if (item.aisle === "Fruits & légumes") {
    if (/\b(pommes?|poires?|raisins?|clementines?|mandarines?|oranges?|peches?|nectarines?|prunes?|cerises?)\b/.test(text)) {
      const lbVal = inferLbForScore(3.49);
      if (lbVal !== null && lbVal <= 1.49) stapleFloor = Math.max(stapleFloor, 9.0);
      else if (lbVal !== null && lbVal <= 1.99) stapleFloor = Math.max(stapleFloor, 8.6);
      else if (lbVal !== null && lbVal <= 2.49) stapleFloor = Math.max(stapleFloor, 8.1);
      else if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 8.2);
    } else if (
      /\b(avocats?|brocoli|chou-?fleur|concombres?|laitue|romaine|coeurs? de laitue|epinards?|tomates?|poivrons?|celeri|cantaloup|melon|ananas|mangues?|carottes?|oignons?|patates?|pommes? de terre|champignons?|courges?|courgettes?)\b/.test(
        text
      )
    ) {
      if (price <= 1.49) stapleFloor = Math.max(stapleFloor, 9.0);
      else if (price <= 1.99) stapleFloor = Math.max(stapleFloor, 8.5);
      else if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 8.0);
    }
  }

  // Boissons populaires (Red Bull, Monster, caisse boissons gazeuses / eau pétillante, jus)
  if (/\b(red\s*bull|monster)\b/.test(text) && !/\b(monster\s+jam|vehicule)\b/.test(text)) {
    const canPrice = unit?.perContainerPrice ?? (/\b4\s*[x×]/.test(text) ? price / 4 : null);
    if (canPrice !== null && canPrice <= 1.85) stapleFloor = Math.max(stapleFloor, 8.9);
    else if (canPrice !== null && canPrice <= 2.15) stapleFloor = Math.max(stapleFloor, 8.2);
    else if (price <= 2.29) stapleFloor = Math.max(stapleFloor, 8.0);
  } else if (
    /\b(coca-?cola|pepsi|7\s*up|sprite|ginger ale|canada dry|montellier|perrier|bubly|aha|eau petillante|boissons? gazeuses?)\b/.test(text)
  ) {
    if (/\b24\b/.test(text) && price <= 10.99) stapleFloor = Math.max(stapleFloor, 8.8);
    else if (/\b12\b/.test(text) && price <= 5.99) stapleFloor = Math.max(stapleFloor, 8.6);
    else if (/\b12\b/.test(text) && price <= 6.79) stapleFloor = Math.max(stapleFloor, 8.0);
    else if (/\b2\s*l\b/.test(text) && price <= 1.99) stapleFloor = Math.max(stapleFloor, 8.4);
  } else if (/\b(jus d'orange|jus de pomme|oasis|tropicana|simply)\b/.test(text)) {
    if (price <= 2.49) stapleFloor = Math.max(stapleFloor, 8.7);
    else if (price <= 3.49) stapleFloor = Math.max(stapleFloor, 8.1);
  }

  // Pain, bagels, céréales, beurre d'arachide, croustilles, biscuits/craquelins, crème glacée, pizza surgelée
  if (/\b(pain tranche|pain blanc|pain ble|bagels?|tortillas?|muffins? anglais)\b/.test(text) && price <= 2.79) {
    stapleFloor = Math.max(stapleFloor, 8.4);
  } else if (/\b(cereales?|gruau|barres? tendres?)\b/.test(text) && price <= 2.99) {
    stapleFloor = Math.max(stapleFloor, 8.5);
  } else if (/\bbeurre d'?arachide\b/.test(text) && price <= 5.49) {
    stapleFloor = Math.max(stapleFloor, 8.6);
  } else if (/\b(croustilles|chips|doritos|lays|ruffles|tostitos|miss vickie)\b/.test(text)) {
    if (price <= 2.49) stapleFloor = Math.max(stapleFloor, 8.6);
    else if (price <= 2.99) stapleFloor = Math.max(stapleFloor, 8.0);
  } else if (/\b(biscuits?|craquelins?|oreo|leclerc|christie|ritz|breton|triscuit)\b/.test(text) && !/\b(chien|chat)\b/.test(text) && price <= 2.99) {
    stapleFloor = Math.max(stapleFloor, 8.2);
  } else if (/\b(creme glacee|gelato|sorbet|haagen-?dazs|coaticook|chapman)\b/.test(text) && price <= 4.49) {
    stapleFloor = Math.max(stapleFloor, 8.5);
  } else if (/\bpizza\b/.test(text) && item.aisle === "Surgelés") {
    if (price <= 3.99) stapleFloor = Math.max(stapleFloor, 8.8);
    else if (price <= 4.99) stapleFloor = Math.max(stapleFloor, 8.1);
  }

  if (stapleFloor > 0) {
    score = Math.max(score, stapleFloor);
  }

  // Audit déc. 2026 (§6.1) : plus de note plancher de 7,9 pour la page 1. La place dans le circulaire
  // n'est pas un prix, et le Comparer ne la connaît pas : la même offre y avait une autre note.
  // La page 1 reste un signal à part dans les Aubaines (« ⭐ Vedette Page 1 », voir promos-engine).

  // 3. Loyalty reward boost
  if (item.loyaltyInfo && item.loyaltyInfo.dollarValue >= 1) {
    const loyaltyPct = item.loyaltyInfo.dollarValue / price;
    score += Math.min(1.1, loyaltyPct * 3.2);
  }

  // 4. Shrinkflation penalty
  if (item.shrinkflation?.detected) {
    score -= 0.5;
  }

  return Math.round(Math.max(1.0, Math.min(9.9, score)) * 10) / 10;
}

export interface FlyerTrapInput {
  name: string;
  price: number | null;
  prePriceText?: string | null;
  postPriceText?: string | null;
  saleStory?: string | null;
  description?: string | null;
  disclaimerText?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
}

/**
 * Detects classic Quebec grocery circular traps (#5):
 * 1. multi_buy_required ("2/9 $ ou 5,49 $ ch.", "à l'achat de 3")
 * 2. member_only ("Prix membre Scène+", "Carte Moi requise")
 * 3. quantity_limit ("Limite de 2 par client")
 * 4. short_duration ("Vendredi fou", "3 jours seulement", or validTo - validFrom <= 3 days)
 * 5. per_100g_illusion ("2,99 $/100g" = "13,56 $/lb"!)
 */
export function detectFlyerTraps(input: FlyerTrapInput): FlyerTrapWarning[] {
  const warnings: FlyerTrapWarning[] = [];
  const rawCombined = [
    input.prePriceText,
    input.postPriceText,
    input.saleStory,
    input.description,
    input.disclaimerText,
  ]
    .filter(Boolean)
    .join(" ");
  const fullWithTitle = `${input.name} ${rawCombined}`;
  const normMeta = normalizeSearchText(rawCombined);
  const normFull = normalizeSearchText(fullWithTitle);

  // 1. Multi-buy required (ex. "2 pour 8 $", "2/9 $ ou 5,49 $ ch.", "à l'achat de 2")
  const multiPreMatch = (input.prePriceText ?? "").match(/\b([2-9]|1[0-2])\s*(?:\/|pour|for)\b/i);
  const multiStoryMatch = normMeta.match(
    /\b([2-9]|1[0-2])\s*(?:\/|pour|for)\s*(\d+(?:[.,]\d+)?)\s*\$|\ba l['’]achat de\s*([2-9]|1[0-2])\b|\bachat min(?:imum|\.?)\s*(?:de\s*)?([2-9]|1[0-2])\b|\b([2-9]|1[0-2])\s+ou plus\b|\bwhen you buy\s*([2-9]|1[0-2])\b/i
  );
  const singleFallbackMatch = rawCombined.match(
    /(?:ou|or|sinon)\s*(\d+(?:[.,]\d+)?)\s*\$\s*(?:ch\.?|chacun|ea\.?|un\.?|l'un)?/i
  );

  if (multiPreMatch || multiStoryMatch) {
    const qtyStr =
      multiPreMatch?.[1] ??
      multiStoryMatch?.[1] ??
      multiStoryMatch?.[3] ??
      multiStoryMatch?.[4] ??
      multiStoryMatch?.[5] ??
      multiStoryMatch?.[6] ??
      "2";
    const qty = Number.parseInt(qtyStr, 10);
    const totalStr = multiStoryMatch?.[2];
    const singleFallback = singleFallbackMatch
      ? Number.parseFloat(singleFallbackMatch[1].replace(",", "."))
      : null;

    const badge =
      totalStr && qty >= 2
        ? `⚠️ ${qty} pour ${totalStr.replace(".", ",")}\u00A0$`
        : `⚠️ Achat de ${qty} requis`;

    const detail = singleFallback
      ? `Il faut acheter ${qty} articles pour obtenir ce rabais (sinon ${formatCAD(
          singleFallback
        )} chacun à l'unité).`
      : `Condition d'achat multiple : tu dois en prendre au moins ${qty} pour profiter du prix annoncé.`;

    warnings.push({
      type: "multi_buy_required",
      emoji: "⚠️",
      badge,
      title: "Achat multiple requis",
      detail,
      severity: "warning",
    });
  }

  // 2. Member-only price (Scène+, Moi, PC Optimum required for the flyer price)
  const memberOnlyRe =
    /\b(prix membre|membres? seulement|avec la carte|avec carte|carte membre|carte moi|prix moi|membre moi|prix scene\+|membres? scene\+|scene\+ requis|pc optimum requis|prix pc optimum|membres? optimum|membre requis|membres? uniquement|member price|members? only)\b/i;
  if (memberOnlyRe.test(normFull)) {
    let programHint = "carte de fidélité";
    if (/scene\+/.test(normFull)) programHint = "carte Scène+ (IGA)";
    else if (/\bmoi\b/.test(normFull)) programHint = "carte Moi (Metro / Super C / Jean Coutu)";
    else if (/optimum/.test(normFull)) programHint = "carte PC Optimum (Maxi / Provigo / Pharmaprix)";

    warnings.push({
      type: "member_only",
      emoji: "💳",
      badge: "💳 Carte membre",
      title: "Prix réservé aux membres",
      detail: `Ce tarif exige de scanner ta ${programHint} à la caisse — sinon tu paies le prix régulier plus élevé.`,
      severity: "warning",
    });
  }

  // 3. Quantity limit per customer/household
  const limitMatch = normFull.match(
    /\b(?:limite|lim\.?|limit)\s*(?:de\s*)?(\d{1,2})\b|\b(?:max\.?|maximum)\s*(?:de\s*)?(\d{1,2})\s*(?:par|\/|articles?|un\.?|emballages?|boites?|caisses?|client|famille|transaction)\b/i
  );
  if (limitMatch) {
    const limitNum = Number.parseInt(limitMatch[1] ?? limitMatch[2] ?? "0", 10);
    if (limitNum >= 1 && limitNum <= 24) {
      warnings.push({
        type: "quantity_limit",
        emoji: "✋",
        badge: `✋ Limite de ${limitNum}`,
        title: `Limite de ${limitNum} par client`,
        detail: `Le magasin limite cet achat à ${limitNum} article${
          limitNum > 1 ? "s" : ""
        } par client / transaction au prix spécial.`,
        severity: "info",
      });
    }
  }

  // 4. Short-duration flash offer (keywords OR validTo - validFrom <= 3 days)
  const shortKeywordMatch = normFull.match(
    /\b(vendredi fou|1 jour seulement|2 jours seulement|3 jours seulement|samedi seulement|dimanche seulement|jeudi seulement|fin de semaine seulement|vendredi au dimanche|jeudi au samedi|offre eclair|choc 3 jours|special 3 jours|3 jours seulement|2 jours|3 jours)\b/i
  );
  let durationDays: number | null = null;
  if (input.validFrom && input.validTo) {
    const vf = Date.parse(input.validFrom);
    const vt = Date.parse(input.validTo);
    if (!Number.isNaN(vf) && !Number.isNaN(vt) && vt >= vf) {
      const diffDays = (vt - vf) / 86400000;
      // Only treat exact date windows <= 3.2 days as short-duration (typical weekly QC flyer is 6-7 days)
      if (diffDays <= 3.2) {
        durationDays = Math.max(1, Math.round(diffDays));
      }
    }
  }

  if (shortKeywordMatch || durationDays !== null) {
    const labelDays = durationDays !== null ? `${durationDays} j` : "courte";
    warnings.push({
      type: "short_duration",
      emoji: "⏱️",
      badge: durationDays !== null ? `⏱️ Offre ${labelDays}` : "⏱️ Offre courte",
      title: "Offre très courte (1 à 3 jours)",
      detail:
        durationDays !== null
          ? `Attention aux dates : ce rabais n'est valide que ${durationDays} jour${
              durationDays > 1 ? "s" : ""
            } au lieu de toute la semaine.`
          : "Rabais éclair ou fin de semaine seulement : vérifie bien les journées de validité avant de te déplacer.",
      severity: "info",
    });
  }

  // 5. Prix affiché au 100 g (charcuteries, fromages, noix/vrac) : conversion ÉDUCATIVE à la livre.
  // V3.5 (P0-4) : jamais sur le non-alimentaire (savon, cosmétiques), et formulation neutre « équivaut à ».
  const per100gText = normalizeSearchText(`${input.postPriceText ?? ""} ${input.saleStory ?? ""} ${input.name}`);
  const isPricedPer100g = /(?:\/|\bpar\b|\bau\b|\bper\b)\s*100\s*g\b/.test(per100gText);
  const trapAisle = classifyAisle(input.name, input.description);
  const isFoodSoldByWeight =
    !NON_FOOD_INFERENCE_GUARD.test(normFull) &&
    trapAisle !== "Pharmacie & maison" &&
    trapAisle !== "Boissons";
  if (isPricedPer100g && isFoodSoldByWeight && input.price !== null && input.price >= 0.99) {
    const equivLb = Math.round(input.price * (GRAMS_PER_LB / 100) * 100) / 100;
    const equivKg = Math.round(input.price * 10 * 100) / 100;
    warnings.push({
      type: "per_100g_illusion",
      emoji: "⚖️",
      badge: `⚖️ ${formatCAD(equivLb)}/lb`,
      title: "Prix affiché au 100 g",
      detail: `Prix au 100 g : ${formatCAD(input.price)}/100g équivaut à ${formatCAD(
        equivLb
      )}/lb (${formatCAD(equivKg)}/kg). Compare à la livre avec les autres magasins.`,
      severity: "info",
    });
  }

  return warnings;
}



