import { estimateQuickDealScore10 } from "./pricing";

/**
 * Audit déc. 2026 (§6.1) — UNE seule note /10 par offre.
 *
 * Toute note affichée, triée ou filtrée passe par `offerScore10` : la carte du circulaire, la fiche,
 * l'inspecteur, l'aperçu d'offre, les Aubaines, le Comparer, les bandeaux et les favoris montrent donc
 * le même chiffre pour la même offre. La note se calcule sur l'offre elle-même (rabais réel, prix
 * unitaire, conditions) : elle ne change ni selon l'écran ni pendant la semaine.
 *
 * Une offre qui porte déjà sa note (`quickScore10`, posée une fois par le moteur des Aubaines ou des
 * bandeaux sur l'offre du circulaire) la garde telle quelle : la fiche ouverte depuis cette carte
 * affiche exactement le chiffre de la carte.
 */
export type ScorableOffer = Parameters<typeof estimateQuickDealScore10>[0] & {
  quickScore10?: number | null;
};

export function offerScore10(item: ScorableOffer): number {
  const carried = item.quickScore10;
  if (typeof carried === "number" && Number.isFinite(carried)) return carried;
  return estimateQuickDealScore10(item);
}

/** « 7,9 » : une décimale, virgule française. */
export function formatScore10(score10: number): string {
  return score10.toFixed(1).replace(".", ",");
}

/** Note de départ quand rien ne permet de juger l'offre (voir estimateQuickDealScore10). */
const NO_EVIDENCE_SCORES = new Set([5.4, 5.0]);

/**
 * Audit 11 déc. 2026 (M4) : beaucoup d'offres affichaient exactement 5,4/10, la note de départ
 * quand on ne sait rien (ni rabais, ni prix de référence, ni points). On ne montre une note que si
 * elle repose sur quelque chose.
 */
export function hasOfferScoreEvidence(item: ScorableOffer): boolean {
  const price = item.price;
  if (price !== null && Number.isFinite(price) && price > 0) {
    if ((item.discountPercent ?? 0) > 0) return true;
    if (item.originalPrice !== null && item.originalPrice > price) return true;
  }
  return !NO_EVIDENCE_SCORES.has(offerScore10(item));
}

/** Texte de la note : « 7,9 », ou « — » quand l'offre ne donne rien pour la noter. */
export function offerScoreText(item: ScorableOffer): string {
  return hasOfferScoreEvidence(item) ? formatScore10(offerScore10(item)) : "—";
}
