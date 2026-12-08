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
