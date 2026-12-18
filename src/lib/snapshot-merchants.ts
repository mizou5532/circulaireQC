import { canonicalizeQuebecMerchant, merchantCanonicalKey } from "./product-matcher";

/**
 * Audit 18 déc. 2026 (B) : l'historique contient d'anciens noms de magasin écrits de plusieurs
 * façons (« Marche C & T » / « Marché C&T », « Supermarche PA » / « Supermarché PA »,
 * « Club Entrepôt et Wholesale Club » / « Club Entrepôt »). On les lit sous un seul nom, et les
 * nouveaux prix sont enregistrés directement sous ce nom.
 */
export function canonicalizeMerchantRows<T extends { merchant_name: string }>(rows: T[]): T[] {
  return rows.map((row) => {
    const name = canonicalizeQuebecMerchant(row.merchant_name ?? "");
    return name === row.merchant_name ? row : { ...row, merchant_name: name };
  });
}

/** Garde les lignes des magasins demandés, quelle que soit l'orthographe du nom enregistré. */
export function filterRowsByMerchants<T extends { merchant_name: string }>(
  rows: T[],
  merchants: string[]
): T[] {
  const allowed = new Set(merchants.map((m) => merchantCanonicalKey(m)).filter(Boolean));
  return rows.filter((r) => allowed.has(merchantCanonicalKey(r.merchant_name ?? "")));
}

/** Nombre de magasins distincts (une bannière écrite de deux façons compte une fois). */
export function countDistinctMerchants(names: string[]): number {
  return new Set(names.map((n) => merchantCanonicalKey(n ?? "")).filter(Boolean)).size;
}
