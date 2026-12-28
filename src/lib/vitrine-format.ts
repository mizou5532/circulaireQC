/**
 * Vitrine : petits textes d'affichage (nom, prix, date, teinte). Rien ici ne change les données :
 * les noms et les prix d'origine restent ceux des recherches, des listes et de l'historique.
 */
import { extractBrand } from "./product-matcher";
import { cleanProductTitle } from "./product-anatomy";
import { resolveOfferTiming, toQuebecCalendarDate, type OfferTimingInput } from "./offer-timing";
import type { FlyerItem } from "./types";

/* ------------------------------- Noms de produits ------------------------------- */

const FRENCH_WORDS =
  /\b(de|du|des|la|le|les|au|aux|et|ou|sans|avec|en|pour|poulet|porc|boeuf|bœuf|dinde|agneau|veau|poisson|saumon|crevettes?|fromage|beurre|lait|creme|crème|oeufs?|œufs?|pain|pomme|pommes|poire|raisins?|fraises?|framboises?|bleuets?|legumes?|fruits?|riz|pates?|jus|eau|cafe|the|biscuits?|craquelins|papier|savon|pied|fesse|cuisse|cuisses|poitrine|cube|foie|cotes?|longe|roti|glacee?|surgeles?|frais|fraiche|concombres?|laitues?|avocats?|sac|melange|patates?|oignons?|tomates?|tranches?|entiers?|ailes?|pilons?)\b/g;
const ENGLISH_WORDS =
  /\b(the|of|and|or|with|without|for|chicken|pork|beef|turkey|lamb|veal|fish|salmon|shrimp|cheese|butter|milk|cream|eggs?|bread|apples?|pears?|grapes?|strawberries|raspberries|blueberries|vegetables?|rice|juice|water|coffee|tea|cookies|crackers|paper|soap|leg|foot|thigh|thighs|breast|drumsticks?|cube|cubes|liver|ribs?|riblets|loin|roast|ice|frozen|fresh|slices?|spread|towels|tissue|boneless|crust|thin|pack|peeled|baby|cucumbers?|lettuce|avocados?|bag|mix|potato(?:es)?|onions?|tomato(?:es)?|whole|wings?|loose)\b/g;

function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

function frenchScore(text: string): number {
  const accents = (text.match(/[àâçéèêëîïôùûœ]/gi) ?? []).length;
  const low = plain(text);
  const fr = (low.match(FRENCH_WORDS) ?? []).length;
  const en = (low.match(ENGLISH_WORDS) ?? []).length;
  return accents * 1.5 + fr - en * 1.4;
}

/** « Pork leg | Fesse de porc » : on garde la partie française, peu importe son rang. */
function frenchSide(name: string): string {
  const parts = name
    .split("|")
    .map((p) => p.trim())
    .filter((p) => p.length >= 3);
  if (parts.length < 2) return name.replace(/\|/g, " ").trim();
  let best = parts[0];
  for (const p of parts.slice(1)) if (frenchScore(p) > frenchScore(best)) best = p;
  return best;
}

const KEEP_CAPS = new Set(["PC", "IGA", "BBQ", "UHT", "XL", "XXL", "TV", "USB", "LED", "BIO", "M&M", "M&M'S", "T&T", "A&W", "DHA", "SPF", "FPS", "QC", "VR", "3D", "4K", "L"]);
const PROPER_WORDS: Record<string, string> = {
  metro: "Metro",
  maxi: "Maxi",
  provigo: "Provigo",
  adonis: "Adonis",
  irresistibles: "Irresistibles",
  selection: "Selection",
  quebec: "Québec",
  canada: "Canada",
  noel: "Noël",
  atlantique: "Atlantique",
  angus: "Angus",
  yukon: "Yukon",
};

function isCapsWord(word: string): boolean {
  const letters = word.replace(/[^\p{L}]/gu, "");
  return letters.length >= 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** Les noms écrits TOUT EN MAJUSCULES deviennent des phrases ; les marques gardent leur forme. */
function softenCaps(text: string, brand: string | null): string {
  const letters = text.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  if (letters.length < 3 || upper / letters.length < 0.5) return text;

  let out = text
    .split(/(\s+)/)
    .map((word) => {
      if (!isCapsWord(word)) return word;
      const bare = word.replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}&'’]+$/gu, "");
      if (KEEP_CAPS.has(bare)) return word;
      const proper = PROPER_WORDS[plain(bare)];
      return proper ? word.replace(bare, proper) : word.toLowerCase();
    })
    .join("");

  if (brand) {
    // Repère la marque sans tenir compte des accents ni des majuscules (une lettre = une lettre).
    const chars = Array.from(out.normalize("NFC"));
    const low = chars.map((c) => plain(c).charAt(0) || c).join("");
    const target = plain(brand.replace(/’/g, "'"));
    const at = low.replace(/’/g, "'").indexOf(target);
    const edge = (c: string | undefined) => !c || !/[a-z0-9]/.test(c);
    if (at >= 0 && edge(low[at - 1]) && edge(low[at + target.length])) {
      out = chars.slice(0, at).join("") + brand + chars.slice(at + target.length).join("");
    }
  }
  return out;
}

const TRAILING_FORMAT =
  /[\s,(–-]+(?:format\s+)?\d[\d\s.,/xX×–-]*\s?(?:g|kg|mg|ml|cl|l|lb|lbs|oz|un\.?|unit[ée]s?|capsules?|sachets?|paquets?|rouleaux)\b\.?\)?\s*$/i;

/**
 * Nom à afficher : partie française, sans mention publicitaire, sans format répété à la fin
 * (le format est écrit juste en dessous) et sans cris en majuscules.
 */
export function displayProductName(
  item: Pick<FlyerItem, "name" | "brand"> & { description?: string | null }
): string {
  const side = frenchSide(cleanProductTitle(item.name))
    .replace(/[®™©*]+/g, "")
    .replace(/(\p{L}{4,})(?:MC|MD)(?![\p{L}])/gu, "$1");
  let text = side.replace(/\s{2,}/g, " ").trim();
  const withoutFormat = text.replace(TRAILING_FORMAT, "").trim();
  if (withoutFormat.replace(/[^\p{L}]/gu, "").length >= 3) text = withoutFormat;
  text = softenCaps(text, extractBrand(item.name, item.brand)?.label ?? null);
  text = text.replace(/^[\s,;.–-]+|[\s,;–-]+$/g, "");
  if (!text) return item.name;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ------------------------------------- Prix ------------------------------------- */

export interface SplitPrice {
  /** Le montant seul, « 3,47 $ », ou le texte complet quand il n'y a pas de montant. */
  main: string;
  /** « /lb », « /450 g », « ch. » : écrit petit, à côté du montant. */
  unit: string | null;
  /** Condition : « prix membre », « 3 pour 9 $ », « plus taxes ». */
  note: string | null;
  /** Vrai quand aucun montant n'a été trouvé (« 2 pour 1 »). */
  textOnly: boolean;
}

const PACK_WORDS: Record<string, string> = {
  pqt: "le paquet",
  paquet: "le paquet",
  sac: "le sac",
  emb: "l’emballage",
  emballage: "l’emballage",
};

/** Sépare « 4,99 $/lb (Scène+) / 6,99 $/lb sans carte » en montant, unité et condition. */
export function splitPriceDisplay(display: string | null | undefined): SplitPrice {
  const text = (display ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { main: "—", unit: null, note: null, textOnly: true };
  const m = /^(\d[\d ]*(?:[.,]\d{1,2})?) ?\$/.exec(text);
  if (!m) return { main: text, unit: null, note: null, textOnly: true };

  const amount = m[1].replace(/\s/g, "").replace(".", ",");
  const main = `${amount}\u00a0$`;
  let rest = text.slice(m[0].length).trim();
  let unit: string | null = null;
  const notes: string[] = [];

  const taxes = /\+ ?(?:tx|taxes?)\b/i;
  if (taxes.test(rest)) {
    notes.push("plus taxes");
    rest = rest.replace(taxes, "").trim();
  }
  const each = /^\/? ?(?:unité|l['’]unit[eé]|ch\.?|chaque|chacun)(?![a-zé])\.?/i;
  const by = /^\/ ?(lb|kg|\d+ ?(?:g|ml|kg|l|un\.?))(?![a-z])/i;
  const pack = /^\/? ?(?:l['’])?(pqt|paquet|sac|emb|emballage|bo[iî]te|caisse)(?![a-z])\.?/i;
  if (each.test(rest)) {
    unit = "ch.";
    rest = rest.replace(each, "").trim();
  } else if (by.test(rest)) {
    unit = `/${by.exec(rest)![1].replace(/(\d) ?([a-z])/i, "$1\u00a0$2")}`;
    rest = rest.replace(by, "").trim();
  } else if (pack.test(rest)) {
    const word = pack.exec(rest)![1].toLowerCase();
    unit = PACK_WORDS[word] ?? `la ${word}`;
    rest = rest.replace(pack, "").trim();
  }

  const paren = /^\(([^)]+)\)/.exec(rest);
  if (paren) {
    const inside = paren[1].trim();
    if (/^membre$/i.test(inside)) notes.unshift("prix membre");
    else if (/pour/i.test(inside)) notes.unshift(inside);
    else notes.unshift(`avec ${inside}`);
    rest = rest.slice(paren[0].length).trim();
  }
  rest = rest.replace(/^[/·,;*‡†\s]+/, "").trim();
  const upTo = /^à (\d[\d ]*(?:[.,]\d{1,2})?) ?\$?$/i.exec(rest);
  if (upTo) notes.push(`jusqu’à ${upTo[1].replace(".", ",")}\u00a0$`);
  else if (rest) notes.push(isCapsWord(rest) ? rest.toLowerCase() : rest);
  return { main, unit, note: notes.length ? notes.join(", ") : null, textOnly: false };
}

/** « 51-70 », « 2,36–7,54 » : deux nombres liés par un tiret restent sur la même ligne. */
export function keepRanges(text: string): string {
  return text.replace(/(\d)([-–])(?=\d)/g, "$1\u2060$2\u2060");
}

/** « 0,97 $/100g » devient « 0,97 $ / 100 g ». */
export function prettyUnitBadge(badge: string | null | undefined): string | null {
  if (!badge) return null;
  return keepRanges(badge)
    .replace(/\s*\/\s*100\s?(g|ml)\b/gi, "\u00a0/\u00a0100\u00a0$1")
    .replace(/\s*\/\s*(lb|kg|L)\b/g, "\u00a0/\u00a0$1")
    .replace(/\s*\/\s*u\.$/i, "\u00a0l’unité")
    .trim();
}

/** Note sur 10 à la française : 9,4 ; 10 reste 10. */
export function formatNote(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return "—";
  return score >= 9.95 ? "10" : score.toFixed(1).replace(".", ",");
}

/** Retire l'emoji qui ouvre un ancien libellé : « 🏆 Record historique » → « Record historique ». */
export function plainLabel(label: string | null | undefined): string {
  return (label ?? "")
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Ancien texte d'aide, sur un ton calme : sans emoji, sans tiret long, sans point d'exclamation. */
export function calmText(text: string | null | undefined): string {
  return plainLabel(text)
    .replace(/\s+[—–]\s+/g, ", ")
    .replace(/\s+·\s+/g, ", ")
    .replace(/\s*!+(?=\s*[)»])/g, "")
    .replace(/\s*!+/g, ".")
    .replace(/(\d)\.(\d+)(?=\s?(?:kg|g|ml|l|lb|\$)(?![\p{L}]))/giu, "$1,$2")
    .replace(/(\d)\.(\d{2})(?![\d.,])/g, "$1,$2")
    .replace(/(\d)\$/g, "$1\u00a0$")
    .replace(/(\d)(kg|ml|lb)\b/gi, "$1\u00a0$2")
    .replace(/\$\s?\/\s?100\s?(g|ml)\b/gi, "$\u00a0/\u00a0100\u00a0$1")
    .replace(/\$\s?\/\s?(lb|kg)\b/gi, "$\u00a0/\u00a0$1")
    // Un guillemet ne reste jamais seul au bout ou au début d'une ligne.
    .replace(/«\s?/g, "«\u00a0")
    .replace(/\s?»/g, "\u00a0»")
    // Au Québec, on dit « une circulaire » ; les anciens textes l'écrivent au masculin.
    .replace(/\b(du|le|ce|au|un|aucun) (circulaire)\b/gi, (_, word: string, noun: string) => {
      const low = word.toLowerCase();
      const she = { du: "de la", le: "la", ce: "cette", au: "à la", un: "une", aucun: "aucune" }[low] ?? low;
      return `${word === low ? she : she.charAt(0).toUpperCase() + she.slice(1)} ${noun}`;
    })
    .replace(/\.{2,}(?!\.)/g, (dots) => (dots.length === 3 ? dots : "."))
    .trim();
}

/**
 * Mention de la circulaire (« FRAÎCHEUR GARANTIE ») en écriture normale. Un simple rabais en % est
 * retiré : il est déjà écrit à côté du prix.
 */
export function saleMention(text: string | null | undefined): string {
  const calm = calmText(text).replace(/(\d)\s?%/g, "$1\u00a0%");
  if (/^(?:rabais de )?-?\d+\u00a0%(?: (?:de )?(?:rabais|off))?\.?$/i.test(calm)) return "";
  const letters = calm.replace(/[^\p{L}]/gu, "");
  if (letters.length < 5 || letters !== letters.toUpperCase()) return calm;
  const low = calm.toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
}

/* ------------------------------------- Dates ------------------------------------- */

const WEEKDAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juill.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function dayNumber(day: number): string {
  return day === 1 ? "1er" : String(day);
}

/** « mer. 30 déc. » (date du Québec), « — » si la date est inconnue. */
export function shortDay(date: string | null | undefined): string {
  const d = toQuebecCalendarDate(date);
  if (!d) return "—";
  // Espaces insécables : une date ne se coupe jamais en fin de ligne.
  return `${WEEKDAYS[d.dayOfWeek]}\u00a0${dayNumber(d.day)}\u00a0${MONTHS_SHORT[d.month - 1]}`;
}

/** « 28 déc. 2026, 11:30 » à l'heure de l'appareil, « — » si le moment est inconnu. */
export function formatMoment(iso: string | null | undefined, timeZone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const of = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${dayNumber(Number(of("day")))}\u00a0${MONTHS_SHORT[Number(of("month")) - 1]}\u00a0${of("year")}, ${of("hour")}:${of("minute")}`;
}

/** « Du 24 au 30 décembre », « Du 28 décembre au 3 janvier » ; `short` : « Du 24 au 30 déc. ». */
export function weekSentence(
  from: string | null | undefined,
  to: string | null | undefined,
  { short = false }: { short?: boolean } = {}
): string | null {
  const names = short ? MONTHS_SHORT : MONTHS;
  const a = toQuebecCalendarDate(from);
  const b = toQuebecCalendarDate(to);
  if (!a || !b) return null;
  if (a.dayNum === b.dayNum) return `Le ${dayNumber(a.day)} ${names[a.month - 1]}`;
  const left = a.month === b.month && a.year === b.year ? dayNumber(a.day) : `${dayNumber(a.day)} ${names[a.month - 1]}`;
  return `Du ${left} au ${dayNumber(b.day)} ${names[b.month - 1]}`;
}

/** Validité écrite sur une preuve : « Valide du 24 au 30 décembre ». */
export function proofValidity(from: string | null | undefined, to: string | null | undefined): string | null {
  const week = weekSentence(from, to);
  if (week) return `Valide ${week.charAt(0).toLowerCase()}${week.slice(1)}`;
  return to ? `Valide jusqu’au ${shortDay(to)}` : null;
}

export interface ValidityLabel {
  text: string;
  tone: "normal" | "soon" | "upcoming" | "over";
}

/** Une seule phrase courte pour la validité, sans emoji. */
export function validityLabel(
  input: OfferTimingInput,
  now: Date | string | number = new Date()
): ValidityLabel | null {
  const t = resolveOfferTiming(input, now);
  const to = t.effectiveValidTo ?? input.validTo;
  const from = t.effectiveValidFrom ?? input.validFrom;
  if (!to && !from) return null;
  if (t.isExpired) return { text: "terminé", tone: "over" };
  if (t.isUpcoming) return { text: from ? `dès ${shortDay(from)}` : "à venir", tone: "upcoming" };
  if (t.daysRemaining === 0) return { text: "dernier jour", tone: "soon" };
  if (t.daysRemaining === 1) return { text: "finit demain", tone: "soon" };
  if (t.isLimitedDays && t.limitedDaysLabel) return { text: t.limitedDaysLabel.toLowerCase(), tone: "soon" };
  return to ? { text: `finit ${shortDay(to)}`, tone: "normal" } : null;
}

/* ------------------------------------ Teintes ------------------------------------ */

const HUE_WORDS: Array<[RegExp, number]> = [
  [/\b(melon d.eau|pasteque)/, 350],
  [/\b(cantaloup|melon|papaye)/, 26],
  [/\b(banane|ananas|citron|mais|moutarde|limonade)/, 50],
  [/\b(orange|clementine|mandarine|mangue|abricot|peche|carotte|courge|citrouille|patate douce)/, 28],
  [/\b(patate|pomme de terre|champignon|noix|amande|arachide)/, 40],
  [/\b(fraise|framboise|cerise|grenade|canneberge|betterave|radis)/, 346],
  [/\b(bleuet|mure|raisin|prune|aubergine|figue)/, 268],
  [/\b(tomate|poivron rouge|ketchup|salsa|pizza|pepperoni)/, 8],
  [/\b(pomme|poire|avocat|lime|kiwi|concombre|laitue|brocoli|chou|epinard|celeri|asperge|haricot|courgette|persil|coriandre|salade|legume|pois)/, 104],
  [/\b(saumon|truite|crevette|homard|crabe|jambon|bacon|saucisse|charcuterie|dinde|agneau|veau|boeuf|steak|porc|bavette|cotes levees|bison)/, 12],
  [/\b(poisson|morue|thon|tilapia|sole|aiglefin|fruits de mer|petoncle|sushi)/, 200],
  [/\b(poulet|volaille|ailes|pilon|oeuf|omelette)/, 38],
  [/\b(beurre|margarine|fromage|cheddar|mozzarella|brie|parmesan|huile|miel|sirop)/, 46],
  [/\b(lait|yogourt|yogurt|creme|kefir)/, 212],
  [/\b(pain|baguette|croissant|bagel|muffin|tortilla|pita|biscuit|craquelin|gateau|tarte|farine|cereale|gruau|riz|pates?|spaghetti|macaroni|nouille)/, 32],
  [/\b(cafe|espresso|the |tisane|chocolat|cacao|nutella)/, 22],
  [/\b(jus|eau|pepsi|coca|coke|boisson|gazeuse|energisante|red bull|perrier|bubly|biere|vin)/, 190],
  [/\b(glace|surgele|frite|sorbet)/, 206],
  [/\b(papier|essuie|mouchoir|savon|detergent|lessive|shampoing|dentifrice|nettoyant|vaisselle|assouplissant)/, 252],
];

const AISLE_HUES: Record<string, number> = {
  "Fruits & légumes": 104,
  "Viandes & poissons": 12,
  "Produits laitiers & œufs": 212,
  Boulangerie: 32,
  "Garde-manger": 38,
  Surgelés: 206,
  Boissons: 190,
  "Pharmacie & maison": 252,
};

/** Teinte de la scène : d'après l'aliment, sinon le rayon. Toujours la même pour un même produit. */
export function productHue(name: string, aisle?: string | null): number {
  const low = plain(name);
  for (const [re, hue] of HUE_WORDS) if (re.test(low)) return hue;
  return (aisle && AISLE_HUES[aisle]) || 222;
}

export function formatPostalCode(code: string): string {
  const compact = code.replace(/\s+/g, "").toUpperCase();
  return compact.length === 6 ? `${compact.slice(0, 3)} ${compact.slice(3)}` : code;
}
