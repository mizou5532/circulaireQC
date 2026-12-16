import { formatCAD, normalizeSearchText, parseNormalizedUnit } from "./pricing";

/**
 * Audit du 7 déc. 2026 (§4.1 → §4.5) — Calcul UNIQUE et honnête du prix d'une offre.
 *
 * Flipp fournit les vraies conditions de prix dans le détail d'un article, mais l'ancien code ne
 * les lisait pas (ou pas partout) :
 *  - `pre_price_text = "prix membre"` / `"Prix Membre Scène+"` + `disclaimer_text = "prix spécial 4.99"`
 *    / `"Sans carte Scène+ 2.49"` → prix MEMBRE + prix sans carte (§4.2) ;
 *  - `pre_price_text = "3 POUR"` / `"2/"` → offre groupée « 3 pour 5 $ » (§4.4) ;
 *  - `price_text = "/lb 2,40$/lb"` + `"Prix rég. : 14,99$/kg"` → prix à la livre et prix régulier au
 *    kilo : le rabais doit être calculé dans la MÊME unité (§4.3, Mayrand -83 % → -62 %) ;
 *  - un montant ≤ 0 n'est jamais un prix (§4.1).
 *
 * Ce module ne dépend que de `pricing.ts` (aucun cycle d'import).
 */

const KG_PER_LB = 0.45359237;
const LB_PER_KG = 1 / KG_PER_LB; // 2,20462

export interface OfferPricingInput {
  name: string;
  merchant?: string | null;
  /** Montant affiché par Flipp (`price` du circulaire ou `current_price` de la recherche / du détail). */
  rawPrice: string | number | null | undefined;
  prePriceText?: string | null;
  /** `post_price_text` (recherche) ou `price_text` (détail) : « /lb », « /lb 4,34$/kg », « CHAQUE ». */
  postPriceText?: string | null;
  saleStory?: string | null;
  description?: string | null;
  disclaimerText?: string | null;
  rawOriginalPrice?: string | number | null;
  dollarsOff?: number | null;
  /** `percent_off` du détail ou `discount` du circulaire (calculé par Flipp, parfois faux : $/kg vs $/lb). */
  percentOff?: number | null;
}

export interface MemberPricing {
  /** « membre », « Scène+ », « PC Optimum » ou « Moi » (tel que nommé dans le circulaire). */
  programLabel: string;
  /** Prix payé SANS carte, dans la même unité que le prix membre (null si le circulaire ne le dit pas). */
  nonMemberPrice: number | null;
}

export interface MultiBuyPricing {
  quantity: number;
  total: number;
  /** Prix à l'unité quand on en achète moins (« ou 2,49 $ ch. »), si indiqué. */
  singlePrice: number | null;
}

export type OfferPriceUnit = "lb" | "kg" | "100g";

export interface OfferPricing {
  /** Prix effectif d'UN article (offre groupée divisée), toujours > 0, sinon null. */
  price: number | null;
  priceUnit: OfferPriceUnit | null;
  /** Prix régulier ramené dans la même unité et pour un seul article. */
  originalPrice: number | null;
  discountPercent: number | null;
  member: MemberPricing | null;
  multiBuy: MultiBuyPricing | null;
  priceDisplay: string;
  /**
   * Audit déc. 2026 (§4.5) : vrai quand un montant existait mais a été rejeté (Kim Phat « 2 pour
   * 5088 $ » contre « 3,99/CH ») : le prix du circulaire ne doit pas revenir par la porte arrière.
   */
  priceRejected: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parsePositiveAmount(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? round2(raw) : null;
  }
  const trimmed = raw.trim();
  if (!trimmed || /^-/.test(trimmed)) return null;
  // « 1,299.99 » : la virgule sépare les milliers ; « 4,99 » : c'est la décimale.
  const decimalized = /,\d{3}(?:\.|$)/.test(trimmed) && trimmed.includes(".")
    ? trimmed.replace(/,/g, "")
    : trimmed.replace(",", ".");
  const cleaned = decimalized.replace(/[^0-9.]/g, "");
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : null;
}

/**
 * « Rabais de 4,00 $ à la caisse » : un rabais (Costco, coupon) se dit en toutes lettres, à côté du
 * prix — jamais dans la case du prix (§4.1). Null pour un montant absent, nul ou négatif.
 */
export function formatInstantRebateLabel(amount: number | null | undefined): string | null {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || amount <= 0) return null;
  return `Rabais de ${amount.toFixed(2).replace(".", ",")}\u00A0$ à la caisse`;
}

function toNumber(raw: string): number {
  return Number.parseFloat(raw.replace(",", "."));
}

/** « 5 $ » pour un montant rond, sinon « 4,99 $ » (offres groupées : « 3 pour 5 $ »). */
export function formatCompactCAD(value: number): string {
  if (Math.abs(value - Math.round(value)) < 0.005) return `${Math.round(value)} $`;
  return formatCAD(value);
}

function joinText(parts: Array<string | null | undefined>): string {
  return parts
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(" ")
    .replace(/ /g, " ");
}

const MULTI_BUY_PRE_RE = /(?:^|\s)(\d{1,2})\s*(?:\/|pour\b|for\b|x\b)/i;
const MULTI_BUY_STORY_RE = /\b(\d{1,2})\s*(?:\/|pour|for)\s*(\d+(?:[.,]\d{1,2})?)\s*\$/i;
const SINGLE_PRICE_RE =
  /(?:\bou\b|\bor\b|\bsinon\b)\s*(\d+(?:[.,]\d{1,2})?)\s*\$?\s*(?:ch\.?|chacun|chaque|ea\.?|l'un|un\.?|unit[ée])/i;

export function detectMultiBuy(input: OfferPricingInput, amount: number | null): MultiBuyPricing | null {
  let quantity: number | null = null;
  let total: number | null = amount;

  const pre = (input.prePriceText ?? "").trim();
  const preMatch = pre.match(MULTI_BUY_PRE_RE);
  if (preMatch) quantity = Number.parseInt(preMatch[1], 10);

  if (quantity === null) {
    const storyMatch = joinText([input.saleStory, input.prePriceText]).match(MULTI_BUY_STORY_RE);
    if (storyMatch) {
      const storyQuantity = Number.parseInt(storyMatch[1], 10);
      const storyTotal = toNumber(storyMatch[2]);
      // Relecture déc. 2026 : le prix affiché est soit celui du lot (5 $), soit déjà celui d'une
      // unité (2,50 $ pour « 2 pour 5 $ »). Un prix qui ne colle à aucun des deux : l'histoire
      // parle d'autre chose, on n'invente pas d'offre groupée.
      const matchesLot = total === null || Math.abs(total - storyTotal) < 0.01;
      const matchesUnit =
        total !== null && storyQuantity > 0 && Math.abs(total - storyTotal / storyQuantity) < 0.02;
      if (matchesLot || matchesUnit) {
        quantity = storyQuantity;
        total = storyTotal;
      }
    }
  }

  if (quantity === null || total === null) return null;
  if (quantity < 2 || quantity > 24) return null;
  if (total / quantity < 0.2) return null;

  const singleMatch = joinText([
    input.postPriceText,
    input.saleStory,
    input.description,
    input.disclaimerText,
  ]).match(SINGLE_PRICE_RE);
  const single = singleMatch ? toNumber(singleMatch[1]) : null;
  const unitPrice = total / quantity;
  return {
    quantity,
    total: round2(total),
    singlePrice: single !== null && single > unitPrice && single < unitPrice * 3 ? round2(single) : null,
  };
}

const MEMBER_SIGNAL_RE =
  /\bprix\s+membres?\b|\bmembres?\s+(?:seulement|uniquement|scene\+?|moi|optimum|pc)\b|\bprix\s+(?:moi|scene\+?)\b|\bavec\s+(?:la\s+|ta\s+|votre\s+)?carte\b|\bsans\s+carte\b|\bnon[\s-]?membres?\b|\bmember\s+price\b|\bmembers?\s+only\b/;

function memberProgramLabel(normText: string): string {
  if (/scene\s*\+|scene plus/.test(normText)) return "Scène+";
  if (/pc\s*optimum|\boptimum\b/.test(normText)) return "PC Optimum";
  if (/\bcarte moi\b|\bprix moi\b|\bmembres? moi\b/.test(normText)) return "Moi";
  return "membre";
}

const NON_MEMBER_PRICE_RES: RegExp[] = [
  /\bsans\s+(?:la\s+)?carte(?:\s+(?:scene\s*\+?|moi|pc\s*optimum))?\s*:?\s*(\d+(?:[.,]\d{1,2})?)/,
  /\bnon[\s-]?membres?\s*:?\s*(\d+(?:[.,]\d{1,2})?)/,
  /\bprix\s+special\s*:?\s*(\d+(?:[.,]\d{1,2})?)/,
  /\bwithout\s+(?:the\s+)?card\s*:?\s*\$?(\d+(?:[.,]\d{1,2})?)/,
];

export function detectMemberPricing(
  input: OfferPricingInput,
  price: number | null
): MemberPricing | null {
  const normText = normalizeSearchText(
    joinText([input.prePriceText, input.postPriceText, input.saleStory, input.description, input.disclaimerText])
  );
  if (!normText || !MEMBER_SIGNAL_RE.test(normText)) return null;

  const programLabel = memberProgramLabel(normText);
  let nonMemberPrice: number | null = null;
  const conditionText = normalizeSearchText(
    joinText([input.disclaimerText, input.postPriceText, input.saleStory, input.description])
  );
  for (const re of NON_MEMBER_PRICE_RES) {
    const m = conditionText.match(re);
    if (m) {
      nonMemberPrice = round2(toNumber(m[1]));
      break;
    }
  }

  // IGA : pour un « Prix Membre Scène+ », Flipp range souvent le prix SANS carte dans `original_price`
  // (1,97 $ membre / 2,49 $ sans carte). On ne l'accepte que si l'écart reste celui d'un prix membre.
  if (nonMemberPrice === null && price !== null && programLabel === "Scène+") {
    const orig = parsePositiveAmount(input.rawOriginalPrice);
    if (orig !== null && orig > price && orig <= price * 1.6) nonMemberPrice = orig;
  }

  if (nonMemberPrice !== null && price !== null) {
    if (!(nonMemberPrice > price) || nonMemberPrice > price * 3) nonMemberPrice = null;
  }
  return { programLabel, nonMemberPrice };
}

/** Unité du prix courant (au poids) déduite par le même analyseur que les $/100 g. */
export function detectPriceUnit(
  price: number | null,
  input: OfferPricingInput
): OfferPriceUnit | null {
  if (price === null) return null;
  const info = parseNormalizedUnit(
    price,
    input.name,
    input.description,
    input.postPriceText,
    input.saleStory,
    input.disclaimerText
  );
  // Audit déc. 2026 (§4.5) : seulement quand le PRIX est au poids. Un sac de 100 g à 2,99 $ « /ch »
  // (Pasquier) ou un café de 1 kg est un prix à l'article, pas « 2,99 $/100 g ».
  return info?.pricedPer ?? null;
}

function convertAmount(value: number, from: OfferPriceUnit, to: OfferPriceUnit): number {
  if (from === to) return value;
  const perKg = from === "kg" ? value : from === "lb" ? value * LB_PER_KG : value * 10;
  if (to === "kg") return perKg;
  if (to === "lb") return perKg / LB_PER_KG;
  return perKg / 10;
}

function unitToken(raw: string | undefined): OfferPriceUnit | null {
  if (!raw) return null;
  const t = raw.toLowerCase().replace(/\s+/g, "");
  if (t === "kg") return "kg";
  if (t === "lb" || t === "lbs" || t === "livre" || t === "livres") return "lb";
  if (t === "100g") return "100g";
  return null;
}

interface RegularCandidate {
  value: number;
  unit: OfferPriceUnit | null;
}

/**
 * « Prix rég. : 14,99$/kg », « Rég. 11,19$/kg à 11,99$/kg », « reg. 6,49 $ » → borne BASSE (rabais prudent).
 * Audit déc. 2026 (§4.3) : « reg. 39,90 kg » (sans barre) est un régulier au kilo, et
 * « reg. 13.79/lb - 16.95/kg » donne DEUX écritures du régulier (deux unités), pas une fourchette.
 */
function regularsFromText(text: string): RegularCandidate[] {
  const re =
    /\b(?:prix\s+)?r[ée]g(?:ulier)?\.?\s*:?\s*(\d+(?:[.,]\d{1,2})?)\s*\$?\s*(?:\/\s*(kg|lbs?|livres?|100\s*g)|(kg|lbs?)\b)?(?:\s*(?:à|a|-|–)\s*(\d+(?:[.,]\d{1,2})?)\s*\$?\s*(?:\/\s*(kg|lbs?|livres?|100\s*g)|(kg|lbs?)\b)?)?/i;
  const m = text.match(re);
  if (!m) return [];
  const isAmount = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
  const v1 = toNumber(m[1]);
  const u1 = unitToken(m[2] ?? m[3]);
  const v2 = m[4] ? toNumber(m[4]) : null;
  const u2 = unitToken(m[5] ?? m[6]);
  if (!isAmount(v1)) return [];
  if (isAmount(v2)) {
    if (u1 && u2 && u1 !== u2) return [{ value: v1, unit: u1 }, { value: v2, unit: u2 }];
    return [{ value: Math.min(v1, v2), unit: u1 ?? u2 }];
  }
  return [{ value: v1, unit: u1 }];
}

/**
 * Audit déc. 2026 (§4.3) : au-delà de 75 % de rabais, un prix AU POIDS trahit une confusion d'unités
 * (Adonis : 0,99 $ le 100 g, régulier 10,90 $ = au kilo ; IGA : 2,29 $ le 100 g, régulier 11,29 $ =
 * à la livre ; Mayrand : 0,89 $/lb, régulier 5,29 $ = au kilo). Les vrais rabais au poids observés
 * dans les circulaires du Québec restent sous ce seuil.
 */
const MAX_WEIGHT_DISCOUNT_PCT = 75;
const pctOff = (regular: number, price: number) => ((regular - price) / regular) * 100;

/** Régulier écrit AVEC son unité (déjà converti) : rejeté s'il donnerait un rabais invraisemblable. */
function capWeightRegular(value: number | null, price: number): number | null {
  return value !== null && pctOff(value, price) <= MAX_WEIGHT_DISCOUNT_PCT ? value : null;
}

/**
 * Régulier SANS unité pour un prix au poids : gardé tel quel s'il est vraisemblable ; sinon lu au
 * kilo, à la livre ou au 100 g, en gardant le rabais le plus PRUDENT qui reste un vrai rabais.
 * Aucune lecture possible → pas de régulier (jamais un rabais gonflé).
 */
function plausibleWeightRegular(value: number, price: number, priceUnit: OfferPriceUnit): number | null {
  if (pctOff(value, price) <= MAX_WEIGHT_DISCOUNT_PCT) return value;
  const readings = (["kg", "lb", "100g"] as const)
    .filter((u) => u !== priceUnit)
    .map((u) => convertAmount(value, u, priceUnit))
    .filter((v) => v > price * 1.005 && pctOff(v, price) <= MAX_WEIGHT_DISCOUNT_PCT);
  return readings.length > 0 ? Math.min(...readings) : null;
}

function amountsWithUnit(text: string): Array<{ value: number; unit: OfferPriceUnit }> {
  const out: Array<{ value: number; unit: OfferPriceUnit }> = [];
  for (const m of text.matchAll(/(\d+(?:[.,]\d{1,2})?)\s*\$?\s*\/\s*(kg|lbs?|livres?|100\s*g)\b/gi)) {
    const unit = unitToken(m[2]);
    const value = toNumber(m[1]);
    if (unit && Number.isFinite(value) && value > 0) out.push({ value, unit });
  }
  return out;
}

function storyPercent(text: string): number | null {
  const m =
    text.match(/(\d{1,2})\s*%\s*(?:de\s+)?(?:rabais|d['’]?escompte|off|de r[ée]duction)/i) ??
    text.match(/(?:rabais|[ée]conomisez|save|r[ée]duction)\s*(?:de\s*)?(\d{1,2})\s*%/i);
  if (!m) return null;
  const v = Number.parseInt(m[1], 10);
  return v >= 3 && v <= 90 ? v : null;
}

const DOUBTFUL_UP_TO_PERCENT = 70;
const FLIPP_ONLY_MAX_PCT = 80;

/**
 * Plafond « jusqu'à » écrit par le détaillant : « Jusqu'à 3 $ de rabais » (en dollars, ramené en % du
 * prix courant) ou « Économisez jusqu'à 80 % ». Null s'il n'y en a pas.
 */
function upToCeiling(
  text: string,
  price: number
): { kind: "percent" | "dollars"; maxPercent: number } | null {
  const pct = text.match(/jusqu['’]?\s*(?:à|a)\s*(\d{1,2})\s*%/i);
  if (pct) return { kind: "percent", maxPercent: Number.parseInt(pct[1], 10) };
  const dollars = text.match(
    /jusqu['’]?\s*(?:à|a)\s*(\d+(?:[.,]\d{1,2})?)\s*\$\s*(?:de\s+)?(?:rabais|d['’]?[ée]conomies?|de\s+r[ée]duction|off)/i
  );
  if (dollars) {
    const cap = toNumber(dollars[1]);
    if (Number.isFinite(cap) && cap > 0) return { kind: "dollars", maxPercent: Math.round((cap / (price + cap)) * 100) };
  }
  return null;
}

const near = (a: number, b: number, tol = 0.03) => Math.abs(a - b) / Math.max(a, b) <= tol;

/**
 * Prix régulier dans la MÊME unité que le prix courant. Priorité : mention « rég. » du texte,
 * second montant de même unité dans `price_text` (« /lb 2,40$/lb »), puis `original_price` /
 * `price + dollars_off` de Flipp — ces deux derniers étant convertis $/kg → $/lb quand le texte ou le
 * % annoncé par le détaillant prouvent que Flipp les a calculés au kilo.
 */
function resolveRegularPrice(
  input: OfferPricingInput,
  price: number,
  priceUnit: OfferPriceUnit | null,
  member: MemberPricing | null,
  multiBuy: MultiBuyPricing | null = null
): number | null {
  const allText = joinText([input.postPriceText, input.description, input.saleStory, input.disclaimerText]);
  const declaredPct = storyPercent(joinText([input.saleStory, input.prePriceText, input.postPriceText]));

  const accept = (v: number | null): number | null =>
    v !== null && Number.isFinite(v) && v > price * 1.005 && v <= price * 12 ? round2(v) : null;

  // 1. Mention explicite « Prix rég. » (deux écritures en deux unités : celle du % annoncé, sinon la
  // plus prudente).
  const textRegulars = regularsFromText(allText)
    .map((c) => {
      if (!priceUnit) return c.value;
      if (c.unit) return capWeightRegular(convertAmount(c.value, c.unit, priceUnit), price);
      return plausibleWeightRegular(c.value, price, priceUnit);
    })
    .map(accept)
    .filter((v): v is number => v !== null);
  if (textRegulars.length > 0) {
    if (declaredPct !== null) {
      return textRegulars.reduce((best, v) =>
        Math.abs(pctOff(v, price) - declaredPct) < Math.abs(pctOff(best, price) - declaredPct) ? v : best
      );
    }
    return Math.min(...textRegulars);
  }

  // 2. Second montant de même unité (ou convertible) dans `price_text`, qui n'est pas l'équivalent légal
  if (priceUnit) {
    const equivalents = amountsWithUnit(input.postPriceText ?? "");
    for (const a of equivalents) {
      const inPriceUnit = convertAmount(a.value, a.unit, priceUnit);
      if (near(inPriceUnit, price, 0.02)) continue; // « 4,34 $/kg » = 1,97 $/lb : simple équivalence
      const ok = accept(capWeightRegular(inPriceUnit, price));
      if (ok !== null) return ok;
    }
  }

  // 3. Valeurs Flipp (unité inconnue). Pour une offre groupée, Flipp donne le prix régulier et l'économie
  // du LOT (« 2/5,00 $ », régulier 5,99 $, -17 %) : on les ramène à un seul article (§4.4).
  const flippCandidates: number[] = [];
  const perItem = (v: number) => (multiBuy ? v / multiBuy.quantity : v);
  const orig = parsePositiveAmount(input.rawOriginalPrice);
  if (orig !== null && !(member && member.nonMemberPrice !== null && near(orig, member.nonMemberPrice, 0.005))) {
    flippCandidates.push(perItem(orig));
  }
  if (input.dollarsOff && input.dollarsOff > 0) {
    flippCandidates.push(perItem((multiBuy ? multiBuy.total : price) + input.dollarsOff));
  }

  for (const raw of flippCandidates) {
    let value: number | null = raw;
    if (priceUnit === "kg") value = plausibleWeightRegular(raw, price, priceUnit);
    if (priceUnit === "lb" || priceUnit === "100g") {
      const asLb = raw / LB_PER_KG; // hypothèse : Flipp a calculé au kilo
      const kgMentions = amountsWithUnit(allText).filter((a) => a.unit === "kg").map((a) => a.value);
      const lbMentions = amountsWithUnit(allText)
        .filter((a) => a.unit === "lb")
        .map((a) => a.value)
        .filter((v) => !near(v, price, 0.02));
      const pctRaw = ((raw - price) / raw) * 100;
      const pctLb = ((asLb - price) / asLb) * 100;
      const kgEvidence =
        kgMentions.some((k) => near(k, raw, 0.02)) ||
        lbMentions.some((l) => near(l, asLb, 0.02)) ||
        (declaredPct !== null && Math.abs(pctLb - declaredPct) + 3 < Math.abs(pctRaw - declaredPct));
      if (kgEvidence && priceUnit === "lb") value = asLb;
      if (kgEvidence && priceUnit === "100g") value = raw / 10;
      // Sans preuve écrite, l'unité du régulier se déduit de sa vraisemblance (§4.3, prix « le 100 g »).
      value = kgEvidence ? capWeightRegular(value, price) : plausibleWeightRegular(raw, price, priceUnit);
    }
    const ok = accept(value);
    if (ok !== null) return ok;
  }

  // 4. Prix membre sans prix régulier connu : le prix sans carte sert de référence (rabais « membre »)
  if (member?.nonMemberPrice) return accept(member.nonMemberPrice);
  return null;
}

function unitSuffix(unit: OfferPriceUnit | null): string {
  if (unit === "lb") return "/lb";
  if (unit === "kg") return "/kg";
  if (unit === "100g") return "/100 g";
  return "";
}

export function buildOfferPriceDisplay(
  pricing: Pick<OfferPricing, "price" | "priceUnit" | "member" | "multiBuy">,
  fallback?: string | null
): string {
  const { price, priceUnit, member, multiBuy } = pricing;
  if (price === null || price <= 0) {
    const fb = (fallback ?? "").trim();
    // Jamais un montant de rabais (« -4,00 $ ») ni un montant nul dans la case du prix.
    if (fb && !/^[-–]\s*\d|^0+(?:[.,]0+)?\s*\$?$/.test(fb)) return fb;
    return "Voir circulaire";
  }
  const suffix = unitSuffix(priceUnit);
  if (multiBuy) {
    const per = priceUnit ? `${formatCAD(price)}${suffix}` : `${formatCAD(price)}/unité`;
    return `${per} (${multiBuy.quantity} pour ${formatCompactCAD(multiBuy.total)})`;
  }
  const base = `${formatCAD(price)}${suffix}`;
  if (member) {
    // Audit 16 déc. 2026 (5.C2) : le montant après le « / » est le prix SANS carte — il est
    // libellé comme tel, sinon un montant sur deux n'a aucun rôle lisible sur la carte.
    return member.nonMemberPrice !== null
      ? `${base} (${member.programLabel}) / ${formatCAD(member.nonMemberPrice)}${suffix} sans carte`
      : `${base} (${member.programLabel})`;
  }
  return base;
}

/** Prix à l'unité écrit par le détaillant : « 3,99/CH », « 3,99 $ ch. », « ou 3,99 $ l'unité ». */
const STATED_EACH_RE =
  /(\d+(?:[.,]\d{1,2}))\s*\$?\s*(?:\/\s*(?:ch|ea|un)\b|\b(?:ch\.|chacun|chaque|l'unit[ée]))/i;

/**
 * Audit déc. 2026 (§4.5) : Kim Phat « 2 pour 5088,00 $ » alors que le texte dit « 3,99/CH ». Une offre
 * groupée ne coûte jamais plus de 3 fois le prix à l'unité écrit : c'est un montant mal saisi chez
 * Flipp, pas un prix. On n'affiche alors aucun prix (« Voir circulaire »).
 */
function isAbsurdGroupPrice(input: OfferPricingInput, multiBuy: MultiBuyPricing | null): boolean {
  if (!multiBuy) return false;
  const text = joinText([input.postPriceText, input.saleStory, input.description, input.disclaimerText]);
  const m = text.match(STATED_EACH_RE) ?? text.match(SINGLE_PRICE_RE);
  if (!m) return false;
  const each = toNumber(m[1]);
  return Number.isFinite(each) && each > 0 && multiBuy.total / multiBuy.quantity > each * 3;
}

export function resolveOfferPricing(input: OfferPricingInput): OfferPricing {
  const amount = parsePositiveAmount(input.rawPrice);
  const detectedMultiBuy = detectMultiBuy(input, amount);
  const absurd = isAbsurdGroupPrice(input, detectedMultiBuy);
  const multiBuy = absurd ? null : detectedMultiBuy;
  const price = absurd ? null : multiBuy ? round2(multiBuy.total / multiBuy.quantity) : amount;

  const member = price !== null ? detectMemberPricing(input, price) : null;
  const priceUnit = detectPriceUnit(price, input);

  let originalPrice: number | null = null;
  let discountPercent: number | null = null;
  if (price !== null) {
    originalPrice = resolveRegularPrice(input, price, priceUnit, member, multiBuy);
    const computed =
      originalPrice !== null ? Math.round(((originalPrice - price) / originalPrice) * 100) : null;
    const declared = storyPercent(joinText([input.saleStory, input.prePriceText, input.postPriceText]));
    if (computed !== null && declared !== null && Math.abs(computed - declared) <= 1.5) {
      discountPercent = declared; // même % que le texte du détaillant (badge = fiche)
    } else if (computed !== null) {
      discountPercent = computed;
    } else if (declared !== null) {
      discountPercent = declared;
    } else if (
      input.percentOff !== null &&
      input.percentOff !== undefined &&
      input.percentOff > 0 &&
      // Hors rapport (audit déc. 2026) : « −92 % » sur un jouet à 39,97 $, sans prix régulier ni texte
      // du détaillant : invérifiable. Un % de Flipp seul n'est montré que sous 80 %.
      input.percentOff < FLIPP_ONLY_MAX_PCT &&
      // Au poids, le % de Flipp au-delà de 75 % vient de la même confusion d'unités (§4.3).
      !(priceUnit && input.percentOff > MAX_WEIGHT_DISCOUNT_PCT) &&
      !multiBuy
    ) {
      discountPercent = Math.round(input.percentOff);
    }
    if (discountPercent !== null && (discountPercent <= 0 || discountPercent >= 95)) discountPercent = null;
    // Hors rapport (audit déc. 2026) : « jusqu'à » est un plafond pour toute une gamme, jamais le rabais
    // de l'article. « Jusqu'à 3 $ de rabais » à 6,49 $ ne peut pas faire −76 % (le « prix régulier »
    // était le haut de la gamme) ; « Économisez jusqu'à 80 % » ne dit pas le rabais de ces piles.
    const ceiling = upToCeiling(joinText([input.saleStory, input.prePriceText, input.postPriceText]), price);
    if (ceiling !== null && discountPercent !== null) {
      const fromItsOwnPrices = computed !== null && discountPercent === computed;
      if (discountPercent > ceiling.maxPercent + 1) {
        discountPercent = null;
        originalPrice = null;
      } else if (
        !fromItsOwnPrices &&
        ceiling.kind === "percent" &&
        discountPercent === ceiling.maxPercent &&
        // Un petit « jusqu'à 22 % » (Adonis) reste affiché comme avant ; seul un plafond douteux
        // (70 % et plus) sans prix de l'article pour le prouver est retiré.
        ceiling.maxPercent >= DOUBTFUL_UP_TO_PERCENT
      ) {
        discountPercent = null;
      }
    }
  }

  return {
    price,
    priceUnit,
    originalPrice,
    discountPercent,
    member,
    multiBuy,
    priceDisplay: buildOfferPriceDisplay(
      { price, priceUnit, member, multiBuy },
      input.saleStory
    ),
    priceRejected: absurd,
  };
}

/**
 * Condition d'un prix, en clair, pour les endroits qui n'affichent que le montant (liste d'épicerie,
 * preuve Imbattable) : « Prix membre Scène+ — 2,49 $ sans carte », « 3 pour 5 $ (1,67 $/unité) ».
 */
export function describePriceCondition(item: {
  price: number | null;
  memberPricing?: MemberPricing | null;
  multiBuy?: MultiBuyPricing | null;
}): string | null {
  const parts: string[] = [];
  if (item.multiBuy && item.price !== null) {
    parts.push(
      `${item.multiBuy.quantity} pour ${formatCompactCAD(item.multiBuy.total)} (${formatCAD(item.price)}/unité)`
    );
  }
  if (item.memberPricing) {
    const label = item.memberPricing.programLabel;
    const prefix = label === "membre" ? "Prix membre" : `Prix membre ${label}`;
    parts.push(
      item.memberPricing.nonMemberPrice !== null
        ? `${prefix} — ${formatCAD(item.memberPricing.nonMemberPrice)} sans carte`
        : prefix
    );
  }
  return parts.length ? parts.join(" · ") : null;
}

