import type { FlyerItem, FlyerTrapWarning } from "./types";

/**
 * Audit déc. 2026 (§7.2, §7.3) — filtres des Aubaines, partagés par le serveur et l'écran.
 * Ils FILTRENT le même ensemble d'offres (sous-ensemble strict) au lieu de basculer vers un autre
 * jeu de données : les compteurs avec filtre sont toujours ≤ aux compteurs sans filtre.
 */

type DealLike = Pick<FlyerItem, "price"> &
  Partial<
    Pick<FlyerItem, "memberPricing" | "multiBuy" | "unitPriceCheck" | "unitInfo" | "trapWarnings" | "dietaryTags">
  >;

/** 🌙 Halal : seulement les produits qui portent le badge Halal (même règle que le Comparer). */
export function isHalalBadgedDeal(item: Pick<FlyerItem, "dietaryTags">): boolean {
  return (item.dietaryTags ?? []).includes("halal");
}

/**
 * « Sans pièges » : exclut les prix réservés aux membres, les offres groupées (« 3 pour 5 $ »),
 * les offres sans prix et les formats « prix à vérifier » (non comparables).
 */
export function isTrapFreeDeal(item: DealLike): boolean {
  if (item.price === null || item.price === undefined || !(item.price > 0)) return false;
  if (item.memberPricing) return false;
  if (item.multiBuy) return false;
  if (item.unitPriceCheck === "a_verifier" || item.unitInfo?.needsCheck) return false;
  return !(item.trapWarnings ?? []).some(
    (w) => w.type === "member_only" || w.type === "multi_buy_required"
  );
}

/**
 * Ajoute les avertissements « carte membre » / « achat multiple » quand la condition a été lue dans
 * les champs structurés de l'offre (détail Flipp) mais pas dans ses textes.
 */
export function withStructuredTraps(
  traps: FlyerTrapWarning[],
  item: Pick<FlyerItem, "memberPricing" | "multiBuy"> | null | undefined
): FlyerTrapWarning[] {
  if (!item) return traps;
  const out = [...traps];
  if (item.memberPricing && !out.some((w) => w.type === "member_only")) {
    const label = item.memberPricing.programLabel;
    out.push({
      type: "member_only",
      emoji: "💳",
      badge: "💳 Carte membre",
      title: "Prix réservé aux membres",
      detail:
        item.memberPricing.nonMemberPrice !== null
          ? `Ce prix exige la carte ${label === "membre" ? "membre" : label} — sans carte, c'est ${item.memberPricing.nonMemberPrice
              .toFixed(2)
              .replace(".", ",")} $.`
          : `Ce prix exige la carte ${label === "membre" ? "membre" : label} à la caisse.`,
      severity: "warning",
    });
  }
  if (item.multiBuy && !out.some((w) => w.type === "multi_buy_required")) {
    const totalLabel = Number.isInteger(item.multiBuy.total)
      ? `${item.multiBuy.total}`
      : item.multiBuy.total.toFixed(2).replace(".", ",");
    out.push({
      type: "multi_buy_required",
      emoji: "⚠️",
      badge: `⚠️ ${item.multiBuy.quantity} pour ${totalLabel} $`,
      title: "Achat multiple requis",
      detail: `Prix obtenu en achetant ${item.multiBuy.quantity} articles (${totalLabel} $ au total).`,
      severity: "warning",
    });
  }
  return out;
}
