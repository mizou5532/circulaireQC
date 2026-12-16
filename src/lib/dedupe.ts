import { isNonFoodMerchant } from "./food-guard";
import { formatQuebecFlyerTitle } from "./flyer-title";
import { normalizeSearchText } from "./pricing";
import { canonicalizeQuebecMerchant, merchantCanonicalKey } from "./product-matcher";
import type { FavoriteMerchant, FlyerItem, FlyerPriceVariant, FlyerSummary } from "./types";

/**
 * V3.5 (P1-7) — Déduplication centralisée.
 * - Articles : « Pain La Récolte » 3× identique dans un circulaire, Revlon / Gay Lea / St. Ives
 *   2× (Shoppers Drug Mart + Pharmaprix) → 1 seule ligne par (bannière canonique, nom, prix, format).
 *   Deux prix DIFFÉRENTS pour un même nom (ex. offre membre vs standard) restent visibles.
 * - Circulaires : mêmes bannière + titre + dates → 1 seule entrée (SplitFlyerView).
 * - Favoris : Costco enregistré 2× (id Flipp vs 990000001) → 1 seule bannière canonique.
 */
export function flyerItemDedupKey(
  item: Pick<FlyerItem, "merchant" | "name" | "price" | "unitInfo" | "priceDisplay">
): string {
  return [
    merchantCanonicalKey(item.merchant),
    // Audit 16 déc. 2026 (5.B8) : la ponctuation devient une espace, comme `variantNameKey` —
    // avant, « pain-brun » donnait « painbrun » et échappait à la fusion avec « pain brun ».
    normalizeSearchText(item.name).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(),
    item.price === null ? normalizeSearchText(item.priceDisplay ?? "") : item.price.toFixed(2),
    item.unitInfo?.displayBadge ?? "",
  ].join("|");
}

/**
 * Audit déc. 2026 (§3.1) : ordre stable d'une liste d'offres (circulaire, puis numéro d'article).
 * Flipp renvoie le même lot dans un ordre différent à chaque appel ; sans ordre stable, les
 * regroupements et les coupures (« 200 premières offres ») variaient d'un chargement à l'autre.
 */
export function sortFlyerItemsStable<T extends Pick<FlyerItem, "id" | "flyerId">>(items: T[]): T[] {
  return [...items].sort((a, b) => a.flyerId - b.flyerId || a.id - b.id);
}

/** Rang d'un doublon : le plus petit circulaire, puis le plus petit numéro d'article (ordre reçu ignoré). */
function duplicateRank(
  a: { id?: number; flyerId?: number },
  b: { id?: number; flyerId?: number }
): number {
  return (a.flyerId ?? 0) - (b.flyerId ?? 0) || (a.id ?? 0) - (b.id ?? 0);
}

export function dedupeFlyerItems<
  T extends Pick<FlyerItem, "merchant" | "name" | "price" | "unitInfo" | "priceDisplay"> & {
    id?: number;
    flyerId?: number;
  },
>(items: T[]): T[] {
  // Audit déc. 2026 (§3.1) : le doublon gardé ne dépend plus de l'ordre reçu (Flipp le change à
  // chaque appel) : même lot = mêmes cartes, mêmes numéros.
  const kept = new Map<string, T>();
  const order: string[] = [];
  for (const it of items) {
    const key = flyerItemDedupKey(it);
    const current = kept.get(key);
    if (!current) {
      kept.set(key, it);
      order.push(key);
    } else if (duplicateRank(it, current) < 0) {
      kept.set(key, it);
    }
  }
  return order.map((key) => kept.get(key)!);
}

/**
 * Audit 16 déc. 2026 (5.D6) — vue côte à côte : ne retirer que les VRAIS doublons (même `id`).
 * `dedupeFlyerSummaries` fusionne deux circulaires de même bannière/titre/dates même quand
 * leurs `id` (donc leurs contenus) diffèrent : la seconde devenait inaccessible. Ici, chaque
 * `id` distinct reste offert, et `buildFlyerOptions` différencie les libellés (« circulaire
 * n° 2 ») — différencier AVANT toute déduplication par libellé.
 */
export function dedupeFlyerSummariesById(flyers: FlyerSummary[]): FlyerSummary[] {
  const seen = new Set<number>();
  const out: FlyerSummary[] = [];
  for (const f of flyers) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    out.push(f);
  }
  return out;
}

export function dedupeFlyerSummaries(flyers: FlyerSummary[]): FlyerSummary[] {
  const seen = new Set<string>();
  const out: FlyerSummary[] = [];
  for (const f of flyers) {
    const key = [
      merchantCanonicalKey(f.merchant),
      normalizeSearchText(f.name ?? ""),
      (f.validFrom ?? "").slice(0, 10),
      (f.validTo ?? "").slice(0, 10),
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

/** Garde la PREMIÈRE entrée par bannière canonique (ordre d'ajout de l'utilisateur conservé). */
export function dedupeFavoriteMerchants(list: FavoriteMerchant[]): FavoriteMerchant[] {
  const seen = new Set<string>();
  const out: FavoriteMerchant[] = [];
  for (const m of list) {
    const key = merchantCanonicalKey(m.merchantName || String(m.merchantId));
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

/** Nom normalisé sans ponctuation (clé de regroupement des variantes de prix). */
function variantNameKey(name: string): string {
  return normalizeSearchText(name).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Audit 16 déc. 2026 (5.B4) : format lisible d'un article (« 500 g », « 4 × 250 ml », « 12 œufs »),
 * pour que chaque variante de prix reste distinguable après le regroupement par nom.
 */
function variantFormatLabel(it: Pick<FlyerItem, "unitInfo">): string | null {
  const u = it.unitInfo;
  if (!u) return null;
  if (u.formatSummary) return u.formatSummary;
  if (u.quantity && u.rawUnit) return `${u.quantity} ${u.rawUnit}`;
  return null;
}

/**
 * Au-delà de ce rapport entre deux prix d'un même article au même format, le plus bas est presque
 * toujours un prix « chacun » (ex. mini-concombres 0,50 $ ch. vs 1,99 $ le sac de 6) : son prix
 * unitaire calculé sur le format du sac (0,08 $/u) serait inventé.
 */
const SUSPICIOUS_VARIANT_RATIO = 2.5;

/**
 * V3.6 (QA 3) — Regroupe les variantes de prix d'un même article dans un même circulaire
 * (« Bavette Houston » 7,99 $ et 5,47 $ chez Maxi ; « Mini-concombres » 1,99 $ et 0,50 $).
 * - 1 seule carte par (circulaire, bannière canonique, nom normalisé) : celle au prix le plus bas
 *   (les articles sans prix passent après), les autres prix vont dans `priceVariants`.
 * - Si l'écart de prix est ≥ ×2,5 pour un même format affiché, le prix unitaire de la carte gardée
 *   est retiré (il serait calculé sur le mauvais format).
 * Les zones cliquables du circulaire visuel ne sont PAS concernées (appeler seulement sur les listes).
 */
export function collapsePriceVariants<T extends FlyerItem>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  const order: string[] = [];
  for (const it of items) {
    const key = `${it.flyerId}|${merchantCanonicalKey(it.merchant)}|${variantNameKey(it.name)}`;
    const g = groups.get(key);
    if (g) {
      g.push(it);
    } else {
      groups.set(key, [it]);
      order.push(key);
    }
  }

  const out: T[] = [];
  for (const key of order) {
    const g = groups.get(key)!;
    if (g.length === 1) {
      out.push(g[0]);
      continue;
    }
    const sorted = [...g].sort((a, b) => {
      if (a.price === null && b.price === null) return a.id - b.id;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      return a.price - b.price || a.id - b.id;
    });
    const primary = sorted[0];
    const variants: FlyerPriceVariant[] = [];
    // Audit 16 déc. 2026 (5.B4) : la déduplication des variantes tient compte du format — deux
    // formats au même prix (500 g et 750 g à 9,99 $) sont deux variantes distinctes, pas un doublon.
    const variantKey = (v: T) =>
      `${v.price === null ? v.priceDisplay : v.price.toFixed(2)}|${variantFormatLabel(v) ?? ""}`;
    const seenPrices = new Set<string>([variantKey(primary)]);
    for (const v of sorted.slice(1)) {
      const pk = variantKey(v);
      if (seenPrices.has(pk)) continue; // doublon strict déjà couvert
      seenPrices.add(pk);
      variants.push({ id: v.id, price: v.price, priceDisplay: v.priceDisplay, formatLabel: variantFormatLabel(v) });
    }
    if (variants.length === 0) {
      out.push(primary);
      continue;
    }
    const maxOther = Math.max(...variants.map((v) => v.price ?? 0));
    const sameFormat = sorted
      .slice(1)
      .some(
        (v) =>
          v.unitInfo &&
          primary.unitInfo &&
          v.unitInfo.quantity === primary.unitInfo.quantity &&
          v.unitInfo.rawUnit === primary.unitInfo.rawUnit
      );
    const unitSuspicious =
      primary.price !== null &&
      primary.price > 0 &&
      sameFormat &&
      maxOther / primary.price >= SUSPICIOUS_VARIANT_RATIO;
    out.push({
      ...primary,
      unitInfo: unitSuspicious ? null : primary.unitInfo,
      priceVariants: variants,
    });
  }
  return out;
}

/** « aussi 7,99 $ dans ce circulaire » (ou « aussi 7,99 $ et 8,49 $ »). */
export function priceVariantsLabel(variants: FlyerPriceVariant[] | undefined): string | null {
  // Audit déc. 2026 (§4.5) : une variante sans prix (montant illisible chez Flipp) n'ajoute rien.
  const priced = (variants ?? []).filter((v) => v.price !== null && v.price > 0);
  if (priced.length === 0) return null;
  // Audit 16 déc. 2026 (5.B4) : le format de chaque variante est affiché quand il est connu —
  // « Aussi 9,99 $ (1 kg) » distingue ce que « autre format ou offre » laissait deviner.
  const list = priced.map((v) => (v.formatLabel ? `${v.priceDisplay} (${v.formatLabel})` : v.priceDisplay));
  const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} et ${list[list.length - 1]}`;
  return `Aussi ${joined} dans ce circulaire (autre format ou offre)`;
}

/**
 * Audit 16 déc. 2026 (5.B1) : les articles tels que l'écran les affiche — dédupliqués puis
 * variantes de prix regroupées. C'est LA définition du nombre d'articles d'un circulaire :
 * la route `/api/flyers/[id]` (`recordedCount`) et `FlyerViewer` comptent la même chose.
 */
export function displayedFlyerItems<T extends FlyerItem>(items: T[]): T[] {
  return collapsePriceVariants(dedupeFlyerItems(items));
}

/**
 * V3.6 (QA 1) : message affiché après « Actualiser » quand les compteurs bougent
 * (« Nouveaux (9) » → « (8) » sans explication).
 */
export function describeFlyerRefresh(before: FlyerSummary[], after: FlyerSummary[]): string {
  if (before.length === 0) return `Circulaires actualisés : ${after.length} trouvés.`;
  const beforeIds = new Set(before.map((f) => f.id));
  const afterIds = new Set(after.map((f) => f.id));
  const added = after.filter((f) => !beforeIds.has(f.id)).length;
  const removed = before.filter((f) => !afterIds.has(f.id)).length;
  const beforePreview = new Map(before.filter((f) => f.status === "preview").map((f) => [f.id, f]));
  const nowActive = after.filter((f) => beforePreview.has(f.id) && f.status !== "preview").length;
  const parts: string[] = [];
  if (added > 0) parts.push(`${added} nouveau${added > 1 ? "x" : ""}`);
  if (removed > 0) parts.push(`${removed} expiré${removed > 1 ? "s" : ""} retiré${removed > 1 ? "s" : ""}`);
  if (nowActive > 0) {
    parts.push(`${nowActive} avant-première${nowActive > 1 ? "s" : ""} maintenant en vigueur`);
  }
  return parts.length
    ? `Circulaires actualisés : ${parts.join(", ")}.`
    : `Circulaires à jour : aucun changement (${after.length}).`;
}

/** Libellé distinctif d'une circulaire : bannière — titre (dates) [Avant-première]. */
export function formatFlyerOptionLabel(f: FlyerSummary): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "America/Toronto" });
  };
  const from = fmt(f.validFrom);
  const to = fmt(f.validTo);
  const dates = from && to ? ` (${from} – ${to})` : "";
  const status = f.status === "preview" ? " [Avant-première]" : "";
  return `${f.merchant} — ${formatQuebecFlyerTitle(f.name)}${dates}${status}`;
}

/**
 * V3.6 (QA 3) : libellés d'options garantis distincts. Deux circulaires d'une même bannière peuvent
 * avoir le même titre traduit et les mêmes dates (ex. Jean Coutu « Circulaire de la semaine » ×3 :
 * pharmacie, beauté, cahier spécial). On ajoute alors un rang « n° 2 » aux libellés en double
 * (le nombre de pages n'est pas connu au niveau du sommaire : jamais annoncé).
 * Épiceries alimentaires d'abord, puis le reste ; ordre alphabétique de bannière.
 */
export function buildFlyerOptions(
  flyers: FlyerSummary[]
): Array<{ flyer: FlyerSummary; label: string; group: "Épiceries" | "Autres commerces" }> {
  const sorted = [...flyers].sort((a, b) => {
    const ga = isNonFoodMerchant(a.merchant) ? 1 : 0;
    const gb = isNonFoodMerchant(b.merchant) ? 1 : 0;
    if (ga !== gb) return ga - gb;
    return a.merchant.localeCompare(b.merchant, "fr-CA") || a.id - b.id;
  });
  const base = sorted.map((f) => formatFlyerOptionLabel(f));
  const counts = new Map<string, number>();
  for (const l of base) counts.set(l, (counts.get(l) ?? 0) + 1);
  const seen = new Map<string, number>();
  return sorted.map((f, i) => {
    let label = base[i];
    if ((counts.get(label) ?? 0) > 1) {
      const n = (seen.get(label) ?? 0) + 1;
      seen.set(label, n);
      label = `${label} · circulaire n° ${n}`;
    }
    return {
      flyer: f,
      label,
      group: isNonFoodMerchant(f.merchant) ? "Autres commerces" : "Épiceries",
    };
  });
}

export interface SelectableBanner {
  name: string;
  logo: string | null;
  isMajor: boolean;
}

/**
 * Audit déc. 2026 (§5.4) — Bannières du créateur de filtre magasins (Comparer) : une seule entrée par
 * bannière canonique. Avant, « Club Entrepôt et Wholesale Club » (circulaire) et « Club Entrepôt »
 * (offres, favoris) donnaient 2 cases pour le même magasin (94 entrées = 93 + doublon).
 */
export function buildSelectableBanners(
  flyers: Array<Pick<FlyerSummary, "merchant" | "merchantLogo" | "isMajorQuebecGrocery">>,
  favorites: Array<Pick<FavoriteMerchant, "merchantName" | "merchantLogo">>,
  items: Array<Pick<FlyerItem, "merchant"> & { merchantLogo?: string | null }>
): SelectableBanner[] {
  const map = new Map<string, SelectableBanner>();
  const add = (merchant: string, logo: string | null, isMajor: boolean) => {
    const key = merchantCanonicalKey(merchant);
    const existing = map.get(key);
    if (existing) {
      existing.isMajor ||= isMajor;
      existing.logo ??= logo;
      return;
    }
    map.set(key, { name: canonicalizeQuebecMerchant(merchant), logo, isMajor });
  };
  for (const f of flyers) add(f.merchant, f.merchantLogo ?? null, f.isMajorQuebecGrocery);
  for (const fav of favorites) add(fav.merchantName, fav.merchantLogo ?? null, true);
  for (const it of items) {
    if (isNonFoodMerchant(it.merchant)) continue;
    add(it.merchant, it.merchantLogo ?? null, false);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.isMajor !== b.isMajor) return a.isMajor ? -1 : 1;
    return a.name.localeCompare(b.name, "fr-CA");
  });
}

type HotspotItem = Pick<
  FlyerItem,
  "name" | "price" | "priceDisplay" | "unitInfo" | "left" | "right" | "top" | "bottom"
> & { flyerId?: number };

function nameTokens(name: string): string[] {
  return variantNameKey(name).split(" ").filter(Boolean);
}

/** Deux zones qui se touchent sur la page (côte à côte ou l'une sous l'autre). */
function hotspotsTouch(a: HotspotItem, b: HotspotItem): boolean {
  const boxes = [a, b].map((x) => ({
    x0: Math.min(x.left, x.right),
    x1: Math.max(x.left, x.right),
    y0: Math.min(x.top, x.bottom),
    y1: Math.max(x.top, x.bottom),
  }));
  const [p, q] = boxes;
  if (p.x1 - p.x0 <= 0 || q.x1 - q.x0 <= 0 || p.y1 - p.y0 <= 0 || q.y1 - q.y0 <= 0) return false;
  const overlapX = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
  const overlapY = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
  const minW = Math.min(p.x1 - p.x0, q.x1 - q.x0);
  const minH = Math.min(p.y1 - p.y0, q.y1 - q.y0);
  const tolX = Math.max(8, minW * 0.05);
  const tolY = Math.max(8, minH * 0.05);
  const sideBySide = overlapY >= minH * 0.5 && overlapX >= -tolX;
  const stacked = overlapX >= minW * 0.5 && overlapY >= -tolY;
  return sideBySide || stacked;
}

/**
 * Audit 11 déc. 2026 (M3) : une même offre découpée en deux zones dans le circulaire donnait deux
 * cartes (IGA « MÛRES (170 g) » + « MÛRES (170 g) OU CANNEBERGES… » ; Walmart « Pommes de oignons
 * jaunes » + « Pommes de terre tout usage ou oignons jaunes »). Même circulaire, même prix affiché,
 * zones qui se touchent et nom de l'une compris dans l'autre : on garde la carte au nom complet.
 */
export function mergeSplitHotspots<T extends HotspotItem>(items: T[]): T[] {
  const dropped = new Set<number>();
  const out = items.slice();
  const groups = new Map<string, number[]>();
  items.forEach((it, i) => {
    if (it.flyerId == null || it.price == null || !it.priceDisplay) return;
    const key = `${it.flyerId}|${it.price}|${it.priceDisplay}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  });
  for (const idxs of groups.values()) {
    if (idxs.length < 2) continue;
    for (const i of idxs) {
      if (dropped.has(i)) continue;
      const short = nameTokens(items[i].name);
      if (!short.some((t) => t.length >= 4)) continue;
      for (const j of idxs) {
        if (i === j || dropped.has(j)) continue;
        const long = nameTokens(items[j].name);
        if (long.length <= short.length) continue;
        const longSet = new Set(long);
        if (!short.every((t) => longSet.has(t))) continue;
        if (!hotspotsTouch(items[i], items[j])) continue;
        dropped.add(i);
        // La zone gardée couvre les deux : le circulaire reste cliquable partout.
        const k = out[j];
        const a = items[i];
        const topHigh = k.top >= k.bottom;
        const leftLow = k.left <= k.right;
        out[j] = {
          ...k,
          left: leftLow ? Math.min(k.left, a.left, a.right) : Math.max(k.left, a.left, a.right),
          right: leftLow ? Math.max(k.right, a.left, a.right) : Math.min(k.right, a.left, a.right),
          top: topHigh ? Math.max(k.top, a.top, a.bottom) : Math.min(k.top, a.top, a.bottom),
          bottom: topHigh ? Math.min(k.bottom, a.top, a.bottom) : Math.max(k.bottom, a.top, a.bottom),
          unitInfo: k.unitInfo ?? a.unitInfo,
        };
        break;
      }
    }
  }
  return out.filter((_, i) => !dropped.has(i));
}
