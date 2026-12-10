/**
 * Option D — Suivi des prix réguliers hors circulaire (serveur maison / relevés rayon).
 *
 * Module 100 % pur (zéro réseau, zéro BD) :
 * - Identifie les relevés de prix réguliers stockés dans `price_snapshots` (`flyer_id = 0`,
 *   `sale_story = "REGULAR_PRICE_SHELF"`), sans jamais modifier le schéma Supabase.
 * - Valide strictement les entrées externes (sécurité niveau 3 : bornes de prix, URL https
 *   uniquement, plafond de lot, pas de données personnelles).
 * - Extrait les cibles à surveiller depuis le profil utilisateur (favoris + essentiels).
 */
import {
  classifyAisle,
  formatPriceDisplay,
  normalizeProductKey,
  normalizeSearchText,
  parseNormalizedUnit,
} from "./pricing";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import type {
  FlyerItem,
  RegularPriceObservationInput,
  RegularPriceSyncTarget,
  UserProfileState,
} from "./types";

/** Marqueur stable stocké dans `price_snapshots.sale_story` pour les prix réguliers hors circulaire. */
export const SHELF_REGULAR_SALE_STORY = "REGULAR_PRICE_SHELF";
export const MAX_REGULAR_OBSERVATIONS_PER_BATCH = 100;
export const MAX_REGULAR_TARGETS_PER_PROFILE = 50;

export function isRegularShelfSnapshot(row: {
  flyer_id?: number | null;
  sale_story?: string | null;
}): boolean {
  if (typeof row.flyer_id === "number" && row.flyer_id <= 0) return true;
  if (typeof row.sale_story === "string" && row.sale_story.startsWith(SHELF_REGULAR_SALE_STORY)) {
    return true;
  }
  return false;
}

/**
 * Identifiant entier négatif déterministe (`-1_000_000_000` à `-2_073_741_823`) pour dédupliquer
 * chaque produit par `(flyer_item_id, observed_week)` dans `price_snapshots` sans jamais
 * entrer en collision avec un ID Flipp ou Costco (tous positifs).
 */
export function computeRegularSnapshotItemId(
  merchant: string,
  productName: string,
  formatLabel?: string | null
): number {
  const key = normalizeSearchText(`${canonicalizeQuebecMerchant(merchant)}|${productName}|${formatLabel ?? ""}`);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive30 = (hash >>> 0) & 0x3fffffff; // 0 .. 1_073_741_823
  return -(1_000_000_000 + positive30);
}

function isSafeHttpsUrl(raw: string | null | undefined): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    // Empêche tout hôte local, sans point (ex. metadata/intranet) ou réseau privé
    if (
      !host.includes(".") ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
      host.startsWith("[")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseStrictPositiveNumber(val: unknown): number {
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const cleaned = val.trim().replace(",", ".");
    if (/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
      return Number.parseFloat(cleaned);
    }
  }
  return Number.NaN;
}

export interface ValidatedRegularObservationsResult {
  valid: RegularPriceObservationInput[];
  rejected: Array<{ index: number; reason: string }>;
}

/**
 * Validation stricte (sécurité niveau 3) du lot d'observations envoyé par le serveur maison.
 */
export function validateRegularPriceObservations(raw: unknown): ValidatedRegularObservationsResult {
  if (!Array.isArray(raw)) {
    return { valid: [], rejected: [{ index: -1, reason: "Le champ observations doit être un tableau." }] };
  }

  const valid: RegularPriceObservationInput[] = [];
  const rejected: Array<{ index: number; reason: string }> = [];

  const capped = raw.slice(0, MAX_REGULAR_OBSERVATIONS_PER_BATCH);
  if (raw.length > MAX_REGULAR_OBSERVATIONS_PER_BATCH) {
    rejected.push({
      index: MAX_REGULAR_OBSERVATIONS_PER_BATCH,
      reason: `Lot plafonné à ${MAX_REGULAR_OBSERVATIONS_PER_BATCH} relevés par envoi.`,
    });
  }

  const nowMs = Date.now();
  const minObservedMs = nowMs - 35 * 24 * 3600 * 1000;
  const maxObservedMs = nowMs + 24 * 3600 * 1000;

  for (let i = 0; i < capped.length; i += 1) {
    const entry = capped[i];
    if (!entry || typeof entry !== "object") {
      rejected.push({ index: i, reason: "Objet invalide." });
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const merchantRaw = typeof rec.merchant === "string" ? rec.merchant.trim() : "";
    const productNameRaw = typeof rec.productName === "string" ? rec.productName.trim() : "";
    const rawPriceField = rec.price ?? rec.regularPrice;
    const priceRaw = parseStrictPositiveNumber(rawPriceField);
    const formatLabel =
      typeof rec.formatLabel === "string" && rec.formatLabel.trim()
        ? rec.formatLabel.trim().slice(0, 48)
        : null;
    const brand =
      typeof rec.brand === "string" && rec.brand.trim() ? rec.brand.trim().slice(0, 60) : null;
    const sourceUrl =
      typeof rec.sourceUrl === "string" && rec.sourceUrl.trim()
        ? rec.sourceUrl.trim().slice(0, 300)
        : null;
    const observedAtRaw =
      typeof rec.observedAt === "string" && rec.observedAt.trim() ? rec.observedAt.trim() : null;

    if (merchantRaw.length < 2 || merchantRaw.length > 60) {
      rejected.push({ index: i, reason: "Nom de magasin invalide (2 à 60 caractères)." });
      continue;
    }
    if (productNameRaw.length < 2 || productNameRaw.length > 180) {
      rejected.push({ index: i, reason: "Nom de produit invalide (2 à 180 caractères)." });
      continue;
    }
    if (!Number.isFinite(priceRaw) || priceRaw < 0.1 || priceRaw > 500) {
      rejected.push({ index: i, reason: "Prix hors bornes raisonnables (0,10 $ à 500 $)." });
      continue;
    }
    if (!isSafeHttpsUrl(sourceUrl)) {
      rejected.push({ index: i, reason: "URL source refusée (HTTPS public requis)." });
      continue;
    }
    let observedAt: string | null = null;
    if (observedAtRaw) {
      const parsedTs = Date.parse(observedAtRaw);
      if (Number.isNaN(parsedTs) || parsedTs < minObservedMs || parsedTs > maxObservedMs) {
        rejected.push({ index: i, reason: "Date observedAt invalide ou hors fenêtre (-35 j à +24 h)." });
        continue;
      }
      observedAt = new Date(parsedTs).toISOString();
    }

    const canonicalMerchant = canonicalizeQuebecMerchant(merchantRaw);
    if (canonicalMerchant.toLowerCase() === "circulaire") {
      rejected.push({ index: i, reason: "Magasin générique refusé." });
      continue;
    }

    valid.push({
      merchant: canonicalMerchant,
      productName: productNameRaw.replace(/\s+/g, " "),
      price: Math.round(priceRaw * 100) / 100,
      formatLabel,
      brand,
      sourceUrl,
      observedAt,
    });
  }

  return { valid, rejected };
}

/**
 * Convertit des relevés réguliers validés en `FlyerItem[]` prêts pour `recordPriceSnapshotsStore`.
 * `flyerId = 0`, `id < 0`, `saleStory = "REGULAR_PRICE_SHELF"`.
 */
export function regularObservationsToFlyerItems(
  observations: RegularPriceObservationInput[],
  fallbackObservedAt?: string
): FlyerItem[] {
  const nowIso = fallbackObservedAt ?? new Date().toISOString();
  return observations.map((obs) => {
    const merchant = canonicalizeQuebecMerchant(obs.merchant);
    const fullName =
      obs.formatLabel &&
      !normalizeSearchText(obs.productName).includes(normalizeSearchText(obs.formatLabel))
        ? `${obs.productName} ${obs.formatLabel}`
        : obs.productName;
    const isPerWeightFormat = Boolean(obs.formatLabel && /^\/\s*(lb|kg|100\s*g)\b/i.test(obs.formatLabel));
    const postPriceText: string | null = isPerWeightFormat ? (obs.formatLabel ?? null) : null;
    const unitInfo = parseNormalizedUnit(
      obs.price,
      fullName,
      obs.formatLabel ?? null,
      postPriceText
    );
    const ts = obs.observedAt ?? nowIso;
    return {
      id: computeRegularSnapshotItemId(merchant, obs.productName, obs.formatLabel),
      flyerId: 0,
      merchant,
      merchantId: undefined,
      merchantLogo: null,
      name: fullName,
      brand: obs.brand ?? null,
      description: obs.formatLabel ?? null,
      saleStory: SHELF_REGULAR_SALE_STORY,
      price: obs.price,
      originalPrice: obs.price,
      priceDisplay: formatPriceDisplay(obs.price, null, postPriceText),
      prePriceText: null,
      postPriceText,
      cutoutImageUrl: null,
      validFrom: ts,
      validTo: ts,
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      aisle: classifyAisle(fullName, obs.formatLabel ?? null),
      normalizedKey: normalizeProductKey(fullName),
      unitInfo,
      discountPercent: null,
    };
  });
}

/**
 * Extrait les cibles de relevé de prix réguliers depuis le profil utilisateur (favoris + essentiels).
 * Ne renvoie aucune donnée personnelle (jamais de courriel, liste de courses, ni note privée).
 */
export function buildRegularPriceTargets(
  profile: Pick<UserProfileState, "favoriteProducts" | "staples">
): RegularPriceSyncTarget[] {
  const out: RegularPriceSyncTarget[] = [];
  const seen = new Set<string>();

  for (const fav of profile.favoriteProducts ?? []) {
    const query = (fav.query || fav.label || "").trim();
    const label = (fav.label || fav.query || "").trim();
    if (!query || query.length < 2) continue;
    const key = normalizeSearchText(query);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      query: query.slice(0, 100),
      label: label.slice(0, 100),
      source: "favorite",
    });
    if (out.length >= MAX_REGULAR_TARGETS_PER_PROFILE) return out;
  }

  for (const staple of profile.staples ?? []) {
    const query = (staple.query || staple.label || "").trim();
    const label = (staple.label || staple.query || "").trim();
    if (!query || query.length < 2) continue;
    const key = normalizeSearchText(query);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      query: query.slice(0, 100),
      label: label.slice(0, 100),
      source: "staple",
      halalOnly: Boolean(staple.halalOnly),
    });
    if (out.length >= MAX_REGULAR_TARGETS_PER_PROFILE) return out;
  }

  return out;
}
