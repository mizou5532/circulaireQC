/**
 * Deux circulaires côte à côte : lesquelles ouvrir au départ, et comment les nommer dans le choix.
 */
import { buildFlyerOptions } from "./dedupe";
import { isNonFoodMerchant } from "./food-guard";
import { merchantCanonicalKey } from "./product-matcher";
import type { FavoriteMerchant, FlyerSummary } from "./types";
import { calmText, weekSentence } from "./vitrine-format";

/** V3.5 (P1-M3) : une épicerie alimentaire QC avec tuiles visuelles (jamais Princess Auto par défaut). */
function isGroceryVisualFlyer(f: FlyerSummary): boolean {
  return (
    f.isMajorQuebecGrocery &&
    !isNonFoodMerchant(f.merchant) &&
    f.status !== "preview" &&
    Boolean(f.path && f.resolutions.length)
  );
}

export function pickDefaultLeftFlyer(
  flyers: FlyerSummary[],
  favorites: FavoriteMerchant[]
): FlyerSummary | null {
  const favKeys = new Set(favorites.map((m) => merchantCanonicalKey(m.merchantName)));
  return (
    flyers.find((f) => isGroceryVisualFlyer(f) && favKeys.has(merchantCanonicalKey(f.merchant))) ??
    flyers.find((f) => isGroceryVisualFlyer(f)) ??
    flyers.find((f) => !isNonFoodMerchant(f.merchant)) ??
    flyers[0] ??
    null
  );
}

export function pickDefaultRightFlyer(
  flyers: FlyerSummary[],
  left: FlyerSummary | null,
  favorites: FavoriteMerchant[]
): FlyerSummary | null {
  const candidates = flyers.filter((f) => f.id !== left?.id);
  if (!candidates.length) return left;
  const leftKey = left ? merchantCanonicalKey(left.merchant) : "";

  const favKeys = new Set(favorites.map((m) => merchantCanonicalKey(m.merchantName)));
  // Prefer a favorite grocery banner different from left with visual tiles
  const favVisual = candidates.find(
    (f) =>
      favKeys.has(merchantCanonicalKey(f.merchant)) &&
      merchantCanonicalKey(f.merchant) !== leftKey &&
      isGroceryVisualFlyer(f)
  );
  if (favVisual) return favVisual;

  // Prefer a major Quebec grocery banner different from left with visual tiles
  const majorVisual = candidates.find(
    (f) => isGroceryVisualFlyer(f) && merchantCanonicalKey(f.merchant) !== leftKey
  );
  if (majorVisual) return majorVisual;

  return candidates.find((f) => !isNonFoodMerchant(f.merchant)) ?? candidates[0];
}

/**
 * Choix courts pour un menu : « Maxi » suffit quand Maxi n'a qu'une circulaire ; sinon on ajoute ses
 * dates, puis son titre complet si deux circulaires ont aussi les mêmes dates. Jamais deux choix pareils.
 */
export function shortFlyerChoices(
  flyers: FlyerSummary[]
): Array<{ id: string; label: string; group: "Épiceries" | "Autres commerces" }> {
  const options = buildFlyerOptions(flyers);
  const dated = (f: FlyerSummary) => {
    const week = weekSentence(f.validFrom, f.validTo, { short: true });
    return week ? `${f.merchant}, ${week.charAt(0).toLowerCase()}${week.slice(1)}` : f.merchant;
  };
  const count = (labels: string[]) => {
    const seen = new Map<string, number>();
    for (const l of labels) seen.set(l, (seen.get(l) ?? 0) + 1);
    return seen;
  };
  const names = count(options.map((o) => o.flyer.merchant));
  const weeks = count(options.map((o) => dated(o.flyer)));
  return options.map((o) => ({
    id: String(o.flyer.id),
    group: o.group,
    label:
      names.get(o.flyer.merchant) === 1
        ? o.flyer.merchant
        : weeks.get(dated(o.flyer)) === 1
          ? dated(o.flyer)
          : calmText(o.label.replace(" — ", ", ")),
  }));
}
