import { classifyFlyerSchedule } from "./offer-timing";
import type { FlyerSummary } from "./types";

export const CORE_QC_BANNERS = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "tigre",
];

/**
 * Circulaires lus : jusqu'à 2 en cours + 2 de la semaine prochaine par grande enseigne (les cahiers
 * secondaires comme le festif de Super C ne bloquent jamais le circulaire principal), 1 par autre
 * épicerie, 24 au plus. Le choix ne dépend que de la liste Flipp : il est le même à chaque chargement.
 */
export function selectTargetFlyers(flyers: FlyerSummary[], allowedMerchants?: string[]): FlyerSummary[] {
  const allowedSet =
    allowedMerchants && allowedMerchants.length > 0
      ? new Set(allowedMerchants.map((m) => m.toLowerCase().trim()))
      : null;

  const rankedFlyers = [...flyers].sort((a, b) => {
    const byRank = classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank;
    if (byRank !== 0) return byRank;
    // Audit 16 déc. 2026 (4.B1) : ordre TOTAL — à rang égal, l'ordre d'entrée (l'ordre brut de
    // Flipp, différent à chaque appel) décidait quels circulaires passaient les quotas.
    const byFrom = a.validFrom.localeCompare(b.validFrom);
    if (byFrom !== 0) return byFrom;
    return a.id - b.id;
  });

  const slotCounts = new Map<string, number>();
  const targetFlyers: FlyerSummary[] = [];

  for (const f of rankedFlyers) {
    const low = f.merchant.toLowerCase().trim();
    if (allowedSet) {
      const matchAllowed = Array.from(allowedSet).some(
        (am) => low.includes(am) || am.includes(low)
      );
      if (!matchAllowed) continue;
    } else {
      const matchedCore = CORE_QC_BANNERS.find((b) => low.includes(b));
      if (!matchedCore && !f.isMajorQuebecGrocery) continue;
    }

    const sched = classifyFlyerSchedule(f);
    // Un circulaire déjà terminé (ex. spécial de fin de semaine d'hier) n'a rien à offrir.
    if (sched.temporalStatus === "expired") continue;
    const slotKey = `${low}::${sched.isUpcoming ? "up" : "act"}`;
    const count = slotCounts.get(slotKey) ?? 0;
    const isTopCore = CORE_QC_BANNERS.some((b) => low.includes(b));
    const maxPerSlot = isTopCore ? 2 : 1;
    if (count >= maxPerSlot) continue;

    slotCounts.set(slotKey, count + 1);
    targetFlyers.push(f);
    if (targetFlyers.length >= 24) break;
  }
  return targetFlyers;
}
