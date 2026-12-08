import { offerScore10 } from "./offer-score";
import type { FlyerItem, TimeRangeKey } from "./types";

/**
 * Audit déc. 2026 (§6.1) — la fiche produit, l'inspecteur du circulaire et les favoris partagent le même
 * cache de statistiques. Avant, chacun envoyait sa propre demande (avec ou sans prix régulier, avec ou
 * sans identifiant de l'offre) sous la même clé : le premier écran ouvert décidait de ce que les deux
 * autres affichaient. Ils envoient maintenant exactement la même demande, avec la note de la carte.
 */
export function analyticsCacheKey(itemId: number, postalCode: string, range: TimeRangeKey): string {
  return `analytics:v4:${itemId}:${postalCode}:${range}`;
}

export function analyticsRequestParams(
  item: FlyerItem,
  postalCode: string,
  range: TimeRangeKey
): URLSearchParams {
  const params = new URLSearchParams({ name: item.name, merchant: item.merchant, postalCode, range });
  if (item.id && item.id > 0) params.set("itemId", String(item.id));
  if (item.brand) params.set("brand", item.brand);
  if (item.price !== null) params.set("price", String(item.price));
  if (item.originalPrice !== null) params.set("originalPrice", String(item.originalPrice));
  if (item.description) params.set("description", item.description);
  if (item.postPriceText) params.set("postPriceText", item.postPriceText);
  if (item.saleStory) params.set("saleStory", item.saleStory);
  if (item.isRebateOnly) params.set("isRebateOnly", "1");
  // La fiche reprend tel quel le chiffre de la carte (une seule note par offre).
  params.set("score10", String(offerScore10(item)));
  return params;
}
