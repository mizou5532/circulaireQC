/**
 * Recherche du site (page « Recherche » du style Vitrine) : magasins, aubaines de la semaine et
 * pages du site, trouvés sur l'appareil pendant qu'on écrit. Aucun affichage ici.
 *
 * Un mot cherché doit toujours COMMENCER un mot : « eau » ne trouve pas « couteau ».
 */
import { normalizeSearchText } from "./pricing";
import { classifyProductIdentity } from "./product-matcher";

const SMALL_WORDS = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "en", "et", "ou", "un", "une", "avec", "sans", "pour"]);

function splitWords(text: string): string[] {
  return normalizeSearchText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Les mots utiles d'une recherche ; les petits mots restent seulement s'il n'y a rien d'autre. */
export function searchWords(query: string): string[] {
  const all = splitWords(query);
  const useful = all.filter((w) => !SMALL_WORDS.has(w));
  return useful.length > 0 ? useful : all;
}

/** « clémentines » et « clémentine » sont le même mot. */
const singular = (word: string) => (word.length > 3 ? word.replace(/[sx]$/, "") : word);
const sameWord = (a: string, b: string) => singular(a) === singular(b);
const startsWith = (word: string, typed: string) => word.startsWith(typed) || word.startsWith(singular(typed));

export interface SearchableDeal {
  id: number;
  name: string;
  brand?: string | null;
  merchant: string;
  quickScore10?: number;
}

/** 0 = absent, 1 = commence un mot, 2 = mot entier. */
function wordHit(words: string[], typed: string): 0 | 1 | 2 {
  if (words.some((w) => sameWord(w, typed))) return 2;
  return words.some((w) => startsWith(w, typed)) ? 1 : 0;
}

/**
 * Aubaines qui répondent à la recherche, la plus proche d'abord. Dès que des noms contiennent les
 * mots entiers, ceux qui commencent seulement pareil sont laissés de côté (« lait » sans la laitue).
 */
export function findDeals<T extends SearchableDeal>(query: string, deals: readonly T[]): T[] {
  const typed = searchWords(query);
  if (typed.length === 0) return [];
  // « beurre » veut du beurre avant le beurre d'arachide ; « pommes », des pommes avant les pommes de terre.
  const family = classifyProductIdentity({ name: query, price: null }).family;
  const hits: Array<{ deal: T; whole: boolean; rank: number }> = [];
  for (const deal of deals) {
    const name = splitWords(deal.name);
    const others = splitWords(`${deal.brand ?? ""} ${deal.merchant}`);
    let whole = true;
    let rank = 0;
    let found = true;
    for (const word of typed) {
      const inName = wordHit(name, word);
      const hit = Math.max(inName, wordHit(others, word));
      if (hit === 0) {
        found = false;
        break;
      }
      if (hit < 2) whole = false;
      // Le mot qui ouvre le nom compte plus que celui qui le termine (« lait » avant « chocolat au lait »).
      if (inName > 0) rank += name.findIndex((w) => sameWord(w, word) || startsWith(w, word)) === 0 ? 3 : 1;
    }
    if (!found) continue;
    if (family !== "other" && classifyProductIdentity({ name: deal.name, brand: deal.brand, price: null }).family === family) rank += 4;
    hits.push({ deal, whole, rank });
  }
  const kept = hits.some((h) => h.whole) ? hits.filter((h) => h.whole) : hits;
  return kept.sort((a, b) => b.rank - a.rank || (b.deal.quickScore10 ?? 0) - (a.deal.quickScore10 ?? 0)).map((h) => h.deal);
}

/** Magasins dont le nom commence par la recherche, écrit attaché ou non (« superc », « marches tau »). */
export function findStores<T extends { merchant: string }>(query: string, stores: readonly T[]): T[] {
  const typed = splitWords(query);
  const joined = typed.join("");
  if (joined.length < 2) return [];
  return stores.filter(({ merchant }) => {
    const words = splitWords(merchant);
    const whole = words.join("");
    if (whole.startsWith(joined)) return true;
    // « tau » finit « MarchesTAU » : la coupure se voit seulement aux majuscules.
    const byCapitals = splitWords(merchant.replace(/([a-zà-ÿ])([A-Z])/g, "$1 $2"));
    return typed.every((t) => [...words, ...byCapitals].some((w) => w.startsWith(t)));
  });
}

export type DestinationId = "favoris" | "liste" | "planificateur" | "budget" | "cartes" | "scanner" | "reglages" | "secteur" | "aide";

export interface Destination {
  id: DestinationId;
  label: string;
}

const DESTINATIONS: Array<Destination & { words: string }> = [
  { id: "liste", label: "Ma liste", words: "liste listes imbattable" },
  { id: "favoris", label: "Favoris", words: "favoris alertes surveiller" },
  { id: "planificateur", label: "Planificateur", words: "planificateur panier" },
  { id: "budget", label: "Budget", words: "budget depenses" },
  { id: "cartes", label: "Cartes fidélité", words: "cartes fidelite points optimum scene moi" },
  { id: "scanner", label: "Scanner", words: "scanner code barres cup" },
  { id: "reglages", label: "Réglages", words: "reglages parametres apparence theme mode sombre clair police sauvegarde" },
  { id: "secteur", label: "Mon secteur", words: "secteur code postal synchronisation" },
  { id: "aide", label: "Aide", words: "aide comment" },
];

/** Pages du site : seulement quand tous les mots, assez longs, parlent d'elles. */
export function findDestinations(query: string): Destination[] {
  const typed = searchWords(query);
  if (typed.length === 0 || typed.join("").length < 4) return [];
  return DESTINATIONS.filter(({ words }) => {
    const own = words.split(" ");
    return typed.every((t) => own.some((w) => sameWord(w, t) || (t.length >= 4 && w.startsWith(t))));
  }).map(({ id, label }) => ({ id, label }));
}

/** Nombre de corrections entre deux mots (lettre en trop, manquante, changée ou inversée), arrêté à `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/**
 * « brocolli » : propose « brocoli ». Les mots connus viennent des circulaires de la semaine, donc
 * une proposition mène toujours à quelque chose. `null` si rien n'est assez proche.
 */
export function suggestSpelling(query: string, vocabulary: readonly string[]): string | null {
  /** Mot sans accent → combien de fois il est lu, et comment il s'écrit vraiment. */
  const known = new Map<string, { count: number; written: string }>();
  for (const text of vocabulary) {
    for (const written of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      const w = normalizeSearchText(written);
      if (w.length < 4 || /\d/.test(w)) continue;
      const seen = known.get(w);
      if (seen) seen.count += 1;
      else known.set(w, { count: 1, written });
    }
  }
  let changed = false;
  const fixed = query.trim().split(/\s+/).map((typed) => {
    const word = splitWords(typed).join("");
    if (word.length < 4 || /\d/.test(word) || SMALL_WORDS.has(word)) return typed;
    if ([...known.keys()].some((w) => startsWith(w, word))) return typed;
    const max = word.length >= 8 ? 2 : 1;
    let best: { written: string; distance: number; count: number } | null = null;
    for (const [candidate, { count, written }] of known) {
      const distance = editDistance(word, candidate, max);
      if (distance > max) continue;
      if (!best || distance < best.distance || (distance === best.distance && count > best.count)) best = { written, distance, count };
    }
    if (!best) return typed;
    changed = true;
    return best.written;
  });
  return changed ? fixed.join(" ") : null;
}

const MAX_RECENT = 6;

/** Ajoute une recherche en tête, sans doublon. */
export function pushRecentSearch(list: readonly string[], query: string): string[] {
  const clean = query.trim().replace(/\s+/g, " ");
  if (clean.length < 2) return [...list];
  const key = normalizeSearchText(clean);
  return [clean, ...list.filter((q) => normalizeSearchText(q) !== key)].slice(0, MAX_RECENT);
}
