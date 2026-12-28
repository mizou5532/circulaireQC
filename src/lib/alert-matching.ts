import { matchesOfferTimingFilter, resolveOfferTiming } from "./offer-timing";
import { sortPlannerOffers } from "./planner-engine";
import { normalizeSearchText } from "./pricing";
import { classifyProductIdentity } from "./product-matcher";
import { detectQueryIntentLoose, matchesQueryIntent, passesFoodGuard } from "./query-relevance";
import { isStrictlyRelevantToQuery as matchesQueryTokens } from "./search-taxonomy";
import type { FlyerItem, OfferTimingFilter } from "./types";

/**
 * V3.5 (P1-12) — Alertes de prix pertinentes.
 * - « Beurre test QA ≤ 4,99 $ » : le libellé personnel n'est plus envoyé tel quel à Flipp
 *   (0 résultat) → requête nettoyée « beurre » + prix cible 4,99 $ détecté.
 * - « Beurre ≤ 4,99 $ » ne déclenche plus « Objectif atteint ! » sur du beurre à l'ail 125 g
 *   ou du lait de beurre : mêmes garde alimentaire + intention que le Comparateur et le Planificateur.
 */
const PERSONAL_WORDS =
  /\b(test|tests|qa|essai|alerte|alertes|perso|personnel|mon|ma|mes|notre|nos|pour|la maison|semaine|cette|prix|cible|max|maximum|moins de|sous|svp|urgent)\b/g;

/** Le prix écrit avec le nom : « beurre 5 $ », « beurre à 4,99 $ », ou « beurre 3,99 » sans le signe (« lait 3,25 » est un lait entier). */
const TARGET_IN_TEXT =
  /(?:\s(?:≤|<=|<|à|a|max\.?|sous|moins de)|≤|<=|<)?\s*(?:(\d+(?:[.,]\d{1,2})?)\s*\$|((?!3[.,]25$)\d+[.,]\d{2})$)/i;

export interface ParsedAlertInput {
  query: string;
  label: string;
  targetPrice: number | null;
}

export function parseAlertInput(raw: string, explicitTarget?: string | null): ParsedAlertInput {
  const label = raw.replace(/\s+/g, " ").trim();
  let targetPrice: number | null = null;

  const explicit = Number.parseFloat((explicitTarget ?? "").replace(",", ".").replace(/[^0-9.]/g, ""));
  if (Number.isFinite(explicit) && explicit > 0) targetPrice = Math.round(explicit * 100) / 100;

  const priceInText = label.match(TARGET_IN_TEXT);
  if (targetPrice === null && priceInText) {
    const v = Number.parseFloat((priceInText[1] ?? priceInText[2]).replace(",", "."));
    if (Number.isFinite(v) && v > 0) targetPrice = Math.round(v * 100) / 100;
  }

  const product = label.replace(new RegExp(TARGET_IN_TEXT, "gi"), "").replace(/\s+/g, " ").trim();
  const query = normalizeSearchText(product || label)
    .replace(/[≤<>=]/g, " ")
    .replace(PERSONAL_WORDS, " ")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    query: query || normalizeSearchText(label),
    label: product || label,
    targetPrice,
  };
}

/**
 * Audit déc. 2026 (§9.3) — Le produit suivi doit être le produit lui-même, pas une saveur, un
 * ingrédient ni un article d'un lot mêlé : « framboises » ≠ « Bûche pistache framboise »,
 * « Eau pétillante framboise », « Croissant aux framboises », « Citrons, carottes, tomates et framboise ».
 * Un produit « porteur » nommé dans la requête reste permis (« eau pétillante framboise »).
 */
const CARRIER_WORDS =
  /\b(buches?|eaux?|thes? (?:glaces?|verts?|noirs?)|tisanes?|infusions?|jus|cocktails?|limonades?|sodas?|kombuchas?|smoothies?|nectars?|croissants?|muffins?|gateaux?|tartes?|tartelettes?|mousses?|yog(?:h|ou)?urts?|yaourts?|kefirs?|confitures?|gelees?|tartinades?|sirops?|sorbets?|cremes?|cereales?|biscuits?|galettes?|beignes?|beignets?|crepes?|gaufres?|poudings?|compotes?|vinaigrettes?|sauces?|pizzas?|bonbons?|croustilles?|craquelins?|chocolats?|chaussons?|brioches?|pains?|bagels?|scones?|sucettes?|popsicles?)\b/g;
const FLAVOR_CONNECTOR = /(?:^|\s)(?:aux?|a la|a l'|saveurs?|parfums?|gouts?|aromes?|aromatisee?s?)\s*$/;
const QUERY_STOP_WORDS = new Set(["de", "du", "des", "la", "le", "les", "et", "ou", "au", "aux", "a", "en"]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isOnlyMentionedIn(name: string, query: string): boolean {
  // Une marque (« Red Bull », « Tropicana ») se trouve dans « Boisson énergisante Red Bull » : pas une saveur.
  if (classifyProductIdentity({ name: query, price: null }).brand) return false;
  const queryNorm = normalizeSearchText(query).replace(/[’]/g, "'");
  const queryWords = queryNorm.split(/[^a-z0-9']+/).filter((w) => w.length >= 2 && !QUERY_STOP_WORDS.has(w));
  // « framboises » trouve aussi « framboise » (singulier dans le titre).
  const head = queryWords[0]?.length > 4 ? queryWords[0].replace(/[sx]$/, "") : queryWords[0];
  if (!head) return false;
  const headRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(head)}`, "g");
  let found = false;
  // Chaque mention compte : « Tartinade de fromage OU … fromage à la crème » reste du fromage.
  // « Au Pain Doré » est une boulangerie, pas une saveur.
  const nameNorm = normalizeSearchText(name).replace(/[’]/g, "'").replace(/\bau pain dore\b/g, "aupaindore");
  for (const segment of nameNorm.split("|")) {
    for (const match of segment.matchAll(headRe)) {
      found = true;
      const prefix = segment.slice(0, match.index + (match[0].length - head.length));
      if (!isMentionPrefix(prefix, queryNorm)) return false;
    }
  }
  return found;
}

function isMentionPrefix(prefix: string, queryNorm: string): boolean {
  if (!prefix.trim()) return false;
  // « Boisson à l'eau pétillante », « Boisson au café » : la boisson EST le produit.
  if (/(?:^|\s)boissons? (?:aux?|a la|a l'|de|d')\s*$/.test(prefix)) return false;
  // « Croissant fourré aux framboises », « Croustilles saveur ketchup »
  if (FLAVOR_CONNECTOR.test(prefix)) return true;
  // « Bûche pistache framboise », « Eau pétillante framboise », « Thé glacé (framboise/…) ».
  // Seulement dans le même choix : « Bagels OU muffins anglais », « Crème sure …, fromage cottage ».
  const clause = prefix.split(/,|\)|\bou\b/).pop() ?? "";
  for (const carrier of clause.match(CARRIER_WORDS) ?? []) {
    if (!queryNorm.includes(carrier)) return true;
  }
  // Lot mêlé « Citrons, carottes, tomates et framboise » (une liste « A, B ou C » reste un choix).
  return /,[^,]*\bet\s*$/.test(prefix);
}

export function selectAlertMatches(
  items: FlyerItem[],
  query: string,
  limit = 3,
  options?: { timingFilter?: OfferTimingFilter; now?: Date | string | number; includeExpired?: boolean }
): FlyerItem[] {
  const hasIntent = Boolean(detectQueryIntentLoose(query));
  const timingFilter = options?.timingFilter ?? "all";
  const includeExpired = options?.includeExpired ?? false;
  const now = options?.now ?? new Date();

  const relevant = items.filter((it) => {
    if (it.price === null || it.price <= 0 || it.isRebateOnly) return false;
    if (!passesFoodGuard(it, query)) return false;
    if (it.validFrom || it.validTo || it.saleStory) {
      const timing = resolveOfferTiming(it, now);
      if (!matchesOfferTimingFilter(timing, timingFilter, includeExpired)) return false;
    }
    if (isOnlyMentionedIn(it.name, query)) return false;
    if (hasIntent) return matchesQueryIntent(it, query, { loose: true });
    return matchesQueryTokens(it, query);
  });
  return sortPlannerOffers(relevant, new Set()).slice(0, limit);
}
