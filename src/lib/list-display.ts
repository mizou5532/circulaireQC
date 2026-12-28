/** Un article de Ma liste en mots simples : nom, format, prix, condition et validité. */
import { convertWeightBadgeText, formatCAD } from "./pricing";
import { analyzeProductAnatomy } from "./product-anatomy";
import { isManualItem } from "./list-trip";
import { calmText, displayProductName, keepRanges, prettyUnitBadge, saleMention, splitPriceDisplay, validityLabel, type ValidityLabel } from "./vitrine-format";
import type { ShoppingListItem, WeightDisplayUnit } from "./types";

export interface ListItemDisplay {
  name: string;
  format: string | null;
  /** « 4,99 $ » et son unité « /lb » ; `null` quand le prix est à vérifier. */
  price: string | null;
  priceUnit: string | null;
  /** Prix comparable : « 1,10 $ / 100 g ». */
  unit: string | null;
  /** Prix au poids : le total dépend de la pesée. */
  byWeight: boolean;
  /** « 2 pour 5 $ », « Prix membre Scène+, 6,99 $ sans carte ». */
  condition: string | null;
  /** Ce que la circulaire dit de plus (« Fraîcheur garantie »). */
  mention: string | null;
  validity: ValidityLabel | null;
}

const CONDITION = /^(?:\d+ pour |prix membre)/i;

export function describeListItem(item: ShoppingListItem, weightUnit: WeightDisplayUnit, now: Date = new Date()): ListItemDisplay {
  if (isManualItem(item)) {
    return { name: item.name, format: null, price: null, priceUnit: null, unit: null, byWeight: false, condition: null, mention: null, validity: null };
  }
  const anatomy = analyzeProductAnatomy({ name: item.name, price: item.price, aisle: item.aisle, merchant: item.merchant });
  const shown = item.price === null ? null : splitPriceDisplay(item.priceDisplay ?? formatCAD(item.price));
  // Un texte sans montant (« 2 pour 1 ») n'est pas un prix : celui de l'article reste la référence.
  const price = shown && !shown.textOnly ? shown.main : item.price === null ? null : formatCAD(item.price);
  const parts = (item.saleStory ?? "").split(" · ").map((t) => t.trim()).filter(Boolean);
  const conditions = parts.filter((t) => CONDITION.test(t)).map((t) => calmText(t.replace(/\s*\([^)]*\/unité\)/i, "")));
  const mention = saleMention(parts.filter((t) => !CONDITION.test(t)).join(" · "));
  const unit = shown && !shown.textOnly ? shown.unit : null;
  return {
    name: keepRanges(displayProductName({ name: item.name, brand: null })),
    format: anatomy.formatSummary && !anatomy.formatSummary.startsWith("/") ? anatomy.formatSummary : null,
    price,
    priceUnit: unit,
    unit: prettyUnitBadge(convertWeightBadgeText(item.unitBadge, weightUnit)),
    byWeight: unit !== null && /^\/(?:lb|kg|100)/.test(unit),
    condition: conditions.length ? conditions.join(", ") : null,
    mention: mention || null,
    validity: validityLabel({ validFrom: item.validFrom, validTo: item.validTo, saleStory: item.saleStory, name: item.name }, now),
  };
}
