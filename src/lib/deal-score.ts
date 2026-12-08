import type { DealVerdict } from "./types";

/**
 * Note d'aubaine : paliers et verdicts.
 *
 * V3.5 (P0-6) → audit déc. 2026 (§6.1). Avant, la fiche produit avait SA note : la note de la grille,
 * bonifiée par le prix régulier, la médiane ou Statistique Canada, puis baissée dès qu'un produit jugé
 * comparable était moins cher ailleurs. Résultat : 7,9 sur la carte, 2,6 dans la fiche pour les mêmes
 * poitrines Maxi, et une note qui bougeait pendant la semaine au gré des autres circulaires.
 *
 * Maintenant il n'y a qu'UNE note par offre (`offerScore10`, offer-score.ts). Le palier et le verdict en
 * découlent directement ; la comparaison avec les autres magasins est dite en mots
 * (« 0,20 $ moins cher chez … »), jamais mêlée à la note.
 */
export type DealTier = "exceptional" | "very_good" | "regular" | "weak";

/** Palier d'une note /10 (seuils inchangés : 8,5 · 6,6 · 4,8). */
export function dealTierFromScore10(score10: number): DealTier {
  const s = Math.round(score10 * 10);
  if (s >= 85) return "exceptional";
  if (s >= 66) return "very_good";
  if (s >= 48) return "regular";
  return "weak";
}

/** Verdict affiché à côté de la note : il suit toujours la note. */
export const DEAL_TIER_VERDICT: Record<DealTier, DealVerdict> = {
  exceptional: "Aubaine exceptionnelle",
  very_good: "Très bon prix",
  regular: "Prix courant en spécial",
  weak: "Peu avantageux",
};
