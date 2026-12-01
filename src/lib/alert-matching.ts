import { matchesOfferTimingFilter, resolveOfferTiming } from "./offer-timing";
import { sortPlannerOffers } from "./planner-engine";
import { normalizeSearchText } from "./pricing";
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

  const priceInText = label.match(/(?:≤|<=|<|à|a|max\.?|sous)?\s*(\d+(?:[.,]\d{1,2})?)\s*\$/i);
  if (targetPrice === null && priceInText) {
    const v = Number.parseFloat(priceInText[1].replace(",", "."));
    if (Number.isFinite(v) && v > 0) targetPrice = Math.round(v * 100) / 100;
  }

  const query = normalizeSearchText(label)
    .replace(/(?:≤|<=|<)?\s*\d+(?:[.,]\d{1,2})?\s*\$/g, " ")
    .replace(/[≤<>=]/g, " ")
    .replace(PERSONAL_WORDS, " ")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    query: query || normalizeSearchText(label),
    label: label.replace(/(?:≤|<=|<)?\s*\d+(?:[.,]\d{1,2})?\s*\$/g, "").replace(/\s+/g, " ").trim() || label,
    targetPrice,
  };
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
    if (hasIntent) return matchesQueryIntent(it, query, { loose: true });
    return matchesQueryTokens(it, query);
  });
  return sortPlannerOffers(relevant, new Set()).slice(0, limit);
}
