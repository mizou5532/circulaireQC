import { formatScore10 } from "./offer-score";
import { formatCAD } from "./pricing";

export type RadarSignal = "buy" | "ok" | "wait" | "none";

export interface FavoriteSignalInput {
  targetPrice: number | null;
  bestPrice: number;
  /** Prix par contenant (canette, bouteille) de la meilleure offre, si connu. */
  perContainerPrice: number | null;
  score10: number;
  merchant: string;
}

export interface FavoriteSignal {
  signal: Exclude<RadarSignal, "none">;
  badge: string;
  reason: string;
  hitTarget: boolean;
}

/**
 * Signal d'un favori suivi (Mes Favoris, Radar Prix).
 * Audit déc. 2026 (§9.3) : quand tu as fixé une cible, un prix au-dessus n'est jamais « Fais le
 * plein ! » ni compté « En aubaine », même si le rabais est excellent.
 */
export function favoriteSignal(input: FavoriteSignalInput): FavoriteSignal {
  const { targetPrice, bestPrice, perContainerPrice, score10, merchant } = input;
  const hitTarget =
    targetPrice !== null &&
    (bestPrice <= targetPrice || (perContainerPrice !== null && targetPrice <= 4 && perContainerPrice <= targetPrice));

  if (hitTarget) {
    return {
      signal: "buy",
      badge: "🟢 Objectif atteint !",
      reason: `Sous ta cible de ${formatCAD(targetPrice)} chez ${merchant}.`,
      hitTarget,
    };
  }
  if (score10 >= 8.2) {
    if (targetPrice === null) {
      return {
        signal: "buy",
        badge: "🟢 Fais le plein !",
        reason: `Excellente aubaine (${formatScore10(score10)}/10) chez ${merchant}.`,
        hitTarget,
      };
    }
    return {
      signal: "ok",
      badge: "🟡 Bon rabais",
      reason: `Excellente aubaine (${formatScore10(score10)}/10) chez ${merchant}, mais au-dessus de ta cible (${formatCAD(targetPrice)}).`,
      hitTarget,
    };
  }
  const nearTarget = targetPrice !== null && bestPrice <= targetPrice * 1.15;
  if (score10 >= 6.8 || nearTarget) {
    return {
      signal: "ok",
      badge: "🟡 Prix correct",
      reason:
        targetPrice === null
          ? `Bon prix courant (${formatScore10(score10)}/10).`
          : nearTarget
            ? `Légèrement au-dessus de ta cible (${formatCAD(targetPrice)}).`
            : `Bon prix courant (${formatScore10(score10)}/10), mais au-dessus de ta cible (${formatCAD(targetPrice)}).`,
      hitTarget,
    };
  }
  return {
    signal: "wait",
    badge: "🔴 Attends",
    reason:
      targetPrice !== null
        ? `Encore loin de ta cible (${formatCAD(targetPrice)}) — patiente un peu.`
        : "Rabais modeste cette semaine — mieux vaut attendre un vrai spécial.",
    hitTarget,
  };
}

/**
 * Audit 11 déc. 2026 (M6) : la mini-jauge d'une ligne de Favoris est juste à côté du statut.
 * Elle suit donc le même verdict (vert = Achète, jaune = correct, rouge = Attends) au lieu de la
 * position parmi les offres listées, qui met toujours la moins chère dans le vert.
 */
export function signalGaugePct(signal: RadarSignal, fallbackPct: number): number {
  if (signal === "buy") return 14;
  if (signal === "ok") return 46;
  if (signal === "wait") return 82;
  return fallbackPct;
}
