import crypto from "crypto";
import { classifyFlyerSchedule } from "./offer-timing";
import { getBannerRank } from "./flipp";
import {
  canonicalizeQuebecMerchant,
  merchantCanonicalKey,
  merchantChainKey,
} from "./product-matcher";
import type { FlyerItem, FlyerSummary } from "./types";

const PRIORITY_ENRICH_AISLES = new Set([
  "Viandes & poissons",
  "Fruits & légumes",
  "Produits laitiers & œufs",
  "Garde-manger",
  "Boissons",
  "Surgelés",
  "Boulangerie",
]);

/**
 * Vérifie l'en-tête Bearer avec `SYNC_FLYERS_SECRET` (comparaison à temps constant).
 * Audit 11 déc. (B1) : sur Vercel, un mot de passe absent bloque tout le monde au lieu de
 * laisser passer tout le monde. Sur l'ordinateur (développement), on peut encore s'en passer.
 */
export function isHostedDeployment(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL === "1" || Boolean(env.VERCEL_ENV);
}

export function verifySyncFlyersSecret(
  authHeader: string | null | undefined,
  configuredSecret: string | undefined = process.env.SYNC_FLYERS_SECRET,
  hosted: boolean = isHostedDeployment()
): boolean {
  const expected = configuredSecret?.trim();
  if (!expected) return !hosted;
  if (!authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Choisit les circulaires d'épicerie québécoise à archiver :
 * - Priorise d'abord 1 circulaire par enseigne distincte (en cours puis à venir)
 *   pour qu'une enseigne à plusieurs cahiers n'écrase pas Maxi/Super C/IGA/Metro/Costco ;
 * - Complète ensuite jusqu'à `limit` avec au plus 2 circulaires en cours + 1 à venir par enseigne ;
 * - Ignore les circulaires expirés.
 * Audit 18 déc. 2026 (A) : les grosses bannières (Maxi, Super C, IGA, Metro, Costco…) passent
 * avant les petites (avant : tri par numéro, IGA, Costco et Pharmaprix tombaient hors du plafond),
 * et les bannières sœurs Familiprix (même circulaire) ne prennent qu'une place.
 */
export function selectFlyersForHistorySync(
  flyers: FlyerSummary[],
  limit = 20
): FlyerSummary[] {
  const safeLimit = Math.min(Math.max(Math.round(limit), 1), 30);
  const eligible = flyers
    .filter((f) => f.isMajorQuebecGrocery)
    .map((flyer) => ({ flyer, sched: classifyFlyerSchedule(flyer) }))
    .filter((entry) => entry.sched.temporalStatus !== "expired")
    .map((entry) => ({ ...entry, rank: getBannerRank(canonicalizeQuebecMerchant(entry.flyer.merchant)) }))
    .sort(
      (a, b) =>
        a.rank - b.rank || a.sched.sortRank - b.sched.sortRank || a.flyer.id - b.flyer.id
    );

  const selected: FlyerSummary[] = [];
  const seenIds = new Set<number>();
  const slotCounts = new Map<string, number>();

  // Passe 1 : 1 circulaire principal par enseigne distincte (en cours ou à venir).
  const seenMerchantsPass1 = new Set<string>();
  for (const { flyer, sched } of eligible) {
    if (selected.length >= safeLimit) break;
    const mk = merchantChainKey(flyer.merchant) || flyer.merchant.toLowerCase().trim();
    if (seenMerchantsPass1.has(mk)) continue;
    seenMerchantsPass1.add(mk);
    seenIds.add(flyer.id);
    const slotKey = `${mk}::${sched.isUpcoming ? "up" : "act"}`;
    slotCounts.set(slotKey, (slotCounts.get(slotKey) ?? 0) + 1);
    selected.push(flyer);
  }

  // Passe 2 : compléter avec les cahiers secondaires (max 2 en cours + 1 à venir par enseigne).
  for (const { flyer, sched } of eligible) {
    if (selected.length >= safeLimit) break;
    if (seenIds.has(flyer.id)) continue;
    const mk = merchantChainKey(flyer.merchant) || flyer.merchant.toLowerCase().trim();
    const slotKey = `${mk}::${sched.isUpcoming ? "up" : "act"}`;
    const maxPerSlot = sched.isUpcoming ? 1 : 2;
    const currentCount = slotCounts.get(slotKey) ?? 0;
    if (currentCount >= maxPerSlot) continue;
    slotCounts.set(slotKey, currentCount + 1);
    seenIds.add(flyer.id);
    selected.push(flyer);
  }

  return selected;
}

/**
 * Sélectionne les articles les plus utiles à enrichir (pour capter le format exact `per_100g`/`per_lb`
 * et le `original_price` avant d'enregistrer les captures historiques), en équilibrant les enseignes.
 */
export function pickItemsForDetailEnrichment(
  items: FlyerItem[],
  maxItems = 60
): FlyerItem[] {
  const safeMax = Math.min(Math.max(Math.round(maxItems), 0), 150);
  if (safeMax <= 0 || items.length === 0) return [];

  const candidates = items.filter(
    (it) =>
      it.id > 0 &&
      it.price !== null &&
      it.price >= 0.5 &&
      it.price <= 60 &&
      (!it.unitInfo || it.originalPrice === null)
  );

  const scoreItem = (it: FlyerItem): number => {
    let score = 0;
    if (PRIORITY_ENRICH_AISLES.has(it.aisle)) score += 3;
    if (!it.unitInfo) score += 2;
    if (it.originalPrice === null) score += 1;
    if (it.price !== null && it.price >= 1 && it.price <= 25) score += 1;
    return score;
  };

  const byMerchant = new Map<string, FlyerItem[]>();
  for (const item of candidates) {
    const mk = merchantCanonicalKey(item.merchant) || item.merchant.toLowerCase().trim();
    const arr = byMerchant.get(mk) ?? [];
    arr.push(item);
    byMerchant.set(mk, arr);
  }

  for (const arr of byMerchant.values()) {
    arr.sort((a, b) => scoreItem(b) - scoreItem(a) || a.id - b.id);
  }

  const merchants = Array.from(byMerchant.keys()).sort();
  const picked: FlyerItem[] = [];
  let cursor = 0;
  let added = true;
  while (picked.length < safeMax && added) {
    added = false;
    for (const mk of merchants) {
      const list = byMerchant.get(mk)!;
      if (cursor < list.length) {
        picked.push(list[cursor]);
        added = true;
        if (picked.length >= safeMax) break;
      }
    }
    cursor += 1;
  }

  return picked;
}
