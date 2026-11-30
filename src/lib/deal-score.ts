/**
 * V3.5 (P0-6) — Note d'aubaine UNIFIÉE (fiche produit ↔ grille ↔ Aubaines).
 *
 * Avant : la fiche (`analytics.ts`) repartait d'une base 56/100 et pénalisait de -6 à -32 points
 * dès qu'un concurrent était 0,20 $ moins cher → Beurre Lactantia 4,97 $ = « 39/100 Peu avantageux »
 * alors que la grille Maxi affichait 9,2/10.
 *
 * Maintenant : on part TOUJOURS de la note rapide `/10` de la grille (`estimateQuickDealScore10`,
 * seuils d'aubaines québécois), on ne fait que la BONIFIER avec le prix régulier / la médiane /
 * Statistique Canada, puis on applique une pénalité PROPORTIONNELLE à l'écart réel avec le
 * concurrent le moins cher (4 % plus cher ≈ -2,5 points, plafonné à « Très bon prix »).
 */
export type DealTier = "exceptional" | "very_good" | "regular" | "weak";

export interface UnifiedDealScoreInput {
  /** Note rapide de la grille (0–10). */
  quickScore10: number;
  /** % vs prix régulier (négatif = rabais). */
  percentVsRegular: number | null;
  /** % vs médiane du marché (négatif = sous la médiane). */
  percentVsMedian: number | null;
  /** % vs moyenne Statistique Canada QC (négatif = sous la moyenne). */
  percentVsStatCan?: number | null;
  /** Surcoût en % par rapport au concurrent comparable le moins cher (null = meilleur prix). */
  overpayPct: number | null;
  /** Nombre de bannières distinctes comparées. */
  distinctBanners: number;
}

export interface UnifiedDealScore {
  dealScore: number; // 15–98
  dealScore10: number; // 1,5–9,8
  tier: DealTier;
}

export function computeUnifiedDealScore(input: UnifiedDealScoreInput): UnifiedDealScore {
  const quick = Math.max(10, Math.min(99, Math.round(input.quickScore10 * 10)));

  const regularDisc = input.percentVsRegular !== null && input.percentVsRegular < 0 ? -input.percentVsRegular : 0;
  const medianDisc = input.percentVsMedian !== null && input.percentVsMedian < 0 ? -input.percentVsMedian : 0;
  const statcanDisc =
    input.percentVsStatCan !== null && input.percentVsStatCan !== undefined && input.percentVsStatCan < 0
      ? -input.percentVsStatCan
      : 0;
  const boost = Math.max(
    Math.min(34, regularDisc * 0.9),
    Math.min(26, medianDisc * 1.15),
    Math.min(24, statcanDisc * 0.8)
  );

  let score = Math.max(quick, 56 + boost);

  const hasCheaper = input.overpayPct !== null && input.overpayPct > 0.5;
  if (!hasCheaper && input.distinctBanners >= 2) {
    score += 4; // meilleur prix observé parmi plusieurs bannières
  }
  if (hasCheaper) {
    const overpay = input.overpayPct as number;
    score -= Math.min(30, overpay * 0.6);
    // Moins cher ailleurs = jamais « exceptionnel » ; gros écart = jamais mieux que « correct »
    score = Math.min(score, overpay <= 8 ? 84 : overpay <= 20 ? 74 : 64);
  }

  const dealScore = Math.max(15, Math.min(98, Math.round(score)));
  const tier: DealTier =
    dealScore >= 85 && !hasCheaper
      ? "exceptional"
      : dealScore >= 66
        ? "very_good"
        : dealScore >= 48
          ? "regular"
          : "weak";

  return { dealScore, dealScore10: Math.round(dealScore) / 10, tier };
}
