import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as sqlite from "./db";
import { reconcileProfileWrite } from "./profile-sync";
import type { FlyerItem, RegularPriceObservationInput, UserProfileState } from "./types";
import { mapWithConcurrency } from "./async-tools";
import { regularObservationsToFlyerItems } from "./regular-prices";
import { getIsoWeekKey } from "./week-key";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import {
  canonicalizeMerchantRows,
  countDistinctMerchants,
  filterRowsByMerchants,
} from "./snapshot-merchants";

let supabaseClient: SupabaseClient | null = null;

function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";
  return { url, serviceKey, anonKey };
}

export function isSupabaseConfigured(): boolean {
  const { url, serviceKey, anonKey } = getSupabaseEnv();
  return Boolean(url && (serviceKey || anonKey));
}

export function getStorageBackend(): "supabase" | "sqlite" {
  return isSupabaseConfigured() ? "supabase" : "sqlite";
}

function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (supabaseClient) return supabaseClient;

  const { url, serviceKey, anonKey } = getSupabaseEnv();
  supabaseClient = createClient(url, serviceKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return supabaseClient;
}

export async function checkStorageHealth(): Promise<{
  backend: "supabase" | "sqlite";
  hasUrl: boolean;
  hasServiceKey: boolean;
  hasAnonKey: boolean;
  tablesReady: boolean;
  diagnostic: string;
}> {
  const { url, serviceKey, anonKey } = getSupabaseEnv();
  const sb = getSupabase();
  if (!sb) {
    return {
      backend: "sqlite",
      hasUrl: Boolean(url),
      hasServiceKey: Boolean(serviceKey),
      hasAnonKey: Boolean(anonKey),
      tablesReady: true,
      diagnostic: "Mode SQLite local actif (variables Supabase absentes).",
    };
  }

  const [snapCheck, profCheck] = await Promise.all([
    sb.from("price_snapshots").select("id").limit(1),
    sb.from("user_profiles").select("sync_code").limit(1),
  ]);

  if (snapCheck.error || profCheck.error) {
    const err = snapCheck.error || profCheck.error;
    const status = snapCheck.error ? snapCheck.status : profCheck.status;
    const statusText = snapCheck.error ? snapCheck.statusText : profCheck.statusText;
    const detail = [
      status ? `HTTP ${status}` : "",
      statusText || "",
      err?.code || "",
      err?.message || "",
      err?.details || "",
    ]
      .filter(Boolean)
      .join(" | ");
    return {
      backend: "supabase",
      hasUrl: Boolean(url),
      hasServiceKey: Boolean(serviceKey),
      hasAnonKey: Boolean(anonKey),
      tablesReady: false,
      diagnostic: `Erreur Supabase (${detail || "inconnue"}).`,
    };
  }

  if (!serviceKey) {
    return {
      backend: "supabase",
      hasUrl: Boolean(url),
      hasServiceKey: false,
      hasAnonKey: Boolean(anonKey),
      tablesReady: true,
      diagnostic:
        "Clé SUPABASE_SERVICE_ROLE_KEY manquante : avec RLS activé, les écritures (synchro liste & historique) seront bloquées tant que SUPABASE_SERVICE_ROLE_KEY n'est pas ajoutée sur Vercel.",
    };
  }

  return {
    backend: "supabase",
    hasUrl: true,
    hasServiceKey: true,
    hasAnonKey: Boolean(anonKey),
    tablesReady: true,
    diagnostic: "Supabase PostgreSQL connecté et prêt en lecture/écriture.",
  };
}

export async function recordPriceSnapshotsStore(
  items: FlyerItem[],
  postalCode: string,
  options: { allowUpdate?: boolean } = {}
): Promise<number> {
  if (!items.length) return 0;
  const sb = getSupabase();
  if (!sb) {
    return sqlite.recordPriceSnapshots(items, postalCode);
  }

  const nowIso = new Date().toISOString();
  const cleanPostal = postalCode.toUpperCase().replace(/\s+/g, "");
  const rows = items
    .filter(
      (it) =>
        it.price !== null &&
        it.price > 0 &&
        it.merchant.trim().toLowerCase() !== "circulaire"
    )
    .map((it) => ({
      flyer_id: it.flyerId,
      flyer_item_id: it.id,
      merchant_id: it.merchantId ?? null,
      merchant_name: canonicalizeQuebecMerchant(it.merchant),
      product_name: it.name,
      normalized_key: it.normalizedKey,
      brand: it.brand ?? null,
      aisle: it.aisle,
      price: it.price!,
      original_price: it.originalPrice ?? null,
      per_100g: it.unitInfo?.per100g ?? null,
      per_lb: it.unitInfo?.perLb ?? null,
      per_100ml: it.unitInfo?.per100ml ?? null,
      unit_badge: it.unitInfo?.displayBadge ?? null,
      sale_story: it.saleStory ?? null,
      cutout_image_url: it.cutoutImageUrl ?? null,
      valid_from: it.validFrom ?? null,
      valid_to: it.validTo ?? null,
      postal_code: cleanPostal,
      observed_week: getIsoWeekKey(it.validFrom),
      observed_at: nowIso,
    }));

  if (!rows.length) return 0;

  // Deduplicate by (flyer_item_id, observed_week) in batch
  const dedup = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    dedup.set(`${r.flyer_item_id}:${r.observed_week}`, r);
  }
  const uniqueRows = Array.from(dedup.values());

  const { data, error } = await sb
    .from("price_snapshots")
    .upsert(uniqueRows, {
      onConflict: "flyer_item_id,observed_week",
      ignoreDuplicates: !options.allowUpdate,
    })
    .select("id");

  if (error) {
    console.error("[Supabase recordPriceSnapshots]", error.message);
    return sqlite.recordPriceSnapshots(items, postalCode);
  }
  return Array.isArray(data) ? data.length : uniqueRows.length;
}

const REAL_SNAPSHOT_SELECT =
  "price, merchant_name, product_name, valid_from, observed_at, observed_week, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id";

export async function recordRegularPriceSnapshotsStore(
  observations: RegularPriceObservationInput[],
  postalCode: string
): Promise<number> {
  if (!observations.length) return 0;
  const items = regularObservationsToFlyerItems(observations);
  return recordPriceSnapshotsStore(items, postalCode, { allowUpdate: true });
}

export async function getRegularPriceStatsStore(): Promise<{
  totalRegularSnapshots: number;
  distinctProducts: number;
  distinctMerchants: number;
  lastObservedAt: string | null;
  backend: "supabase" | "sqlite";
}> {
  const sb = getSupabase();
  if (!sb) {
    return { ...sqlite.getRegularPriceStats(), backend: "sqlite" };
  }

  const [{ count, error: countError }, { data: sample, error: sampleError }] = await Promise.all([
    sb
      .from("price_snapshots")
      .select("*", { count: "exact", head: true })
      .eq("flyer_id", 0),
    sb
      .from("price_snapshots")
      .select("normalized_key, merchant_name, observed_at")
      .eq("flyer_id", 0)
      .order("observed_at", { ascending: false })
      .limit(1000),
  ]);

  if (countError || sampleError) {
    console.error(
      "[Supabase getRegularPriceStats]",
      countError?.message ?? sampleError?.message
    );
    return { ...sqlite.getRegularPriceStats(), backend: "sqlite" };
  }

  const rows = (sample ?? []) as Array<{
    normalized_key: string;
    merchant_name: string;
    observed_at: string;
  }>;

  return {
    totalRegularSnapshots: count ?? rows.length,
    distinctProducts: new Set(rows.map((r) => r.normalized_key)).size,
    distinctMerchants: countDistinctMerchants(rows.map((r) => r.merchant_name)),
    lastObservedAt: rows[0]?.observed_at ?? null,
    backend: "supabase",
  };
}

export async function getRealSnapshotsForKeyStore(
  normalizedKey: string,
  fallbackKeyword?: string
): Promise<sqlite.RealSnapshotRow[]> {
  const sb = getSupabase();
  if (!sb) {
    return sqlite.getRealSnapshotsForKey(normalizedKey, fallbackKeyword);
  }

  const { data: exact, error } = await sb
    .from("price_snapshots")
    .select(REAL_SNAPSHOT_SELECT)
    .eq("normalized_key", normalizedKey)
    .order("observed_at", { ascending: true })
    .limit(160);

  if (error) {
    console.error("[Supabase getRealSnapshotsForKey]", error.message);
    return sqlite.getRealSnapshotsForKey(normalizedKey, fallbackKeyword);
  }

  const exactRows = canonicalizeMerchantRows((exact ?? []) as sqlite.RealSnapshotRow[]);
  if (exactRows.length >= 6 || !fallbackKeyword) return exactRows;

  // Require at least 2 meaningful tokens (never match a single generic word like "poulet"!)
  const tokens = fallbackKeyword
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["les", "des", "pour", "avec", "sans", "ou"].includes(w))
    .slice(0, 3);
  if (tokens.length < 2) return exactRows;

  const { data: broad } = await sb
    .from("price_snapshots")
    .select(REAL_SNAPSHOT_SELECT)
    .ilike("product_name", `%${tokens[0]}%`)
    .ilike("product_name", `%${tokens[1]}%`)
    .order("observed_at", { ascending: true })
    .limit(160);

  const broadRows = canonicalizeMerchantRows((broad ?? []) as sqlite.RealSnapshotRow[]);
  return broadRows.length > exactRows.length ? broadRows : exactRows;
}

export async function getDatabaseSummaryStatsStore(): Promise<{
  totalSnapshots: number;
  distinctMerchants: number;
  distinctWeeks: number;
  lastObservedAt: string | null;
  backend: "supabase" | "sqlite";
}> {
  const sb = getSupabase();
  if (!sb) {
    return { ...sqlite.getDatabaseSummaryStats(), backend: "sqlite" };
  }

  const [{ count }, { data: sample }] = await Promise.all([
    sb
      .from("price_snapshots")
      .select("*", { count: "exact", head: true })
      .gt("flyer_id", 0),
    sb
      .from("price_snapshots")
      .select("merchant_name, observed_week, observed_at")
      .gt("flyer_id", 0)
      .order("observed_at", { ascending: false })
      .limit(1000),
  ]);

  const rows = (sample ?? []) as Array<{
    merchant_name: string;
    observed_week: string;
    observed_at: string;
  }>;

  return {
    totalSnapshots: count ?? rows.length,
    distinctMerchants: countDistinctMerchants(rows.map((r) => r.merchant_name)),
    distinctWeeks: new Set(rows.map((r) => r.observed_week)).size,
    lastObservedAt: rows[0]?.observed_at ?? null,
    backend: "supabase",
  };
}

export async function countSnapshotsForPostalCodeStore(postalCode: string): Promise<number> {
  const sb = getSupabase();
  if (!sb) return sqlite.countSnapshotsForPostalCode(postalCode);

  const cleanPostal = postalCode.toUpperCase().replace(/\s+/g, "");
  const { count, error } = await sb
    .from("price_snapshots")
    .select("*", { count: "exact", head: true })
    .eq("postal_code", cleanPostal)
    .gt("flyer_id", 0);

  if (error) return sqlite.countSnapshotsForPostalCode(postalCode);
  return count ?? 0;
}

const FRESH_AISLES = new Set(["Viandes & poissons", "Fruits & légumes", "Produits laitiers & œufs"]);

/** Ordre des candidats Vedettes, identique au `ORDER BY` SQLite de `getTopWeeklyDeals`. */
export function sortSnapshotDealCandidates<
  T extends Pick<sqlite.SnapshotDealRow, "price" | "original_price" | "unit_badge" | "aisle" | "flyer_item_id">,
>(rows: T[]): T[] {
  const discount = (r: T) =>
    r.original_price !== null && r.original_price > r.price ? (r.original_price - r.price) / r.original_price : 0;
  return [...rows].sort(
    (a, b) =>
      discount(b) - discount(a) ||
      Number(Boolean(b.unit_badge)) - Number(Boolean(a.unit_badge)) ||
      Number(FRESH_AISLES.has(b.aisle ?? "")) - Number(FRESH_AISLES.has(a.aisle ?? "")) ||
      a.price - b.price ||
      a.flyer_item_id - b.flyer_item_id
  );
}

export async function getTopWeeklyDealsStore(params: {
  postalCode: string;
  aisle?: string;
  limit?: number;
}): Promise<sqlite.SnapshotDealRow[]> {
  const sb = getSupabase();
  if (!sb) return sqlite.getTopWeeklyDeals(params);

  const cleanPostal = params.postalCode.toUpperCase().replace(/\s+/g, "");
  const limit = Math.min(Math.max(params.limit ?? 36, 1), 100);
  const nowIso = new Date().toISOString();

  let query = sb
    .from("price_snapshots")
    .select(
      "flyer_id, flyer_item_id, merchant_id, merchant_name, product_name, normalized_key, brand, aisle, price, original_price, per_100g, per_lb, per_100ml, unit_badge, sale_story, cutout_image_url, valid_from, valid_to"
    )
    .gt("flyer_id", 0)
    .eq("postal_code", cleanPostal)
    .gte("price", 0.99)
    .lte("price", 25)
    .not("cutout_image_url", "is", null)
    .or(`valid_to.is.null,valid_to.gte.${nowIso}`)
    // V3.6 (QA 4) : ne plus présélectionner les 250 articles LES MOINS CHERS (« Vedettes » toutes à
    // 0,99 $, chaîne zinguée incluse). Bassin large et déterministe, puis même ordre que SQLite :
    // rabais réel % ↓, format connu, rayons frais, prix ↑.
    .order("flyer_item_id", { ascending: true })
    .limit(1200);

  if (params.aisle && params.aisle !== "Tous") {
    query = query.eq("aisle", params.aisle);
  }

  const { data, error } = await query;
  if (error || !data) {
    return sqlite.getTopWeeklyDeals(params);
  }

  const rawRows = sortSnapshotDealCandidates(
    canonicalizeMerchantRows(data as sqlite.SnapshotDealRow[])
  );
  const seenKeys = new Set<string>();
  const storeCounts = new Map<string, number>();
  const diversified: sqlite.SnapshotDealRow[] = [];

  for (const row of rawRows) {
    if (seenKeys.has(row.normalized_key)) continue;
    const sc = storeCounts.get(row.merchant_name) ?? 0;
    if (sc >= 4 && rawRows.length > limit * 2) continue;
    seenKeys.add(row.normalized_key);
    storeCounts.set(row.merchant_name, sc + 1);
    diversified.push(row);
    if (diversified.length >= limit) break;
  }

  return diversified;
}

export async function getWeeklyRecordCandidatesStore(params: {
  postalCode: string;
  merchants?: string[];
  limit?: number;
}): Promise<{
  activeRows: sqlite.SnapshotDealRow[];
  historyByKey: Map<string, sqlite.RecordHistoryPoint[]>;
}> {
  const sb = getSupabase();
  if (!sb) return sqlite.getWeeklyRecordCandidates(params);

  const cleanPostal = params.postalCode.toUpperCase().replace(/\s+/g, "");
  const limit = Math.min(Math.max(params.limit ?? 1400, 100), 1800);
  const nowIso = new Date().toISOString();

  const selectCols =
    "flyer_id, flyer_item_id, merchant_id, merchant_name, product_name, normalized_key, brand, aisle, price, original_price, per_100g, per_lb, per_100ml, unit_badge, sale_story, cutout_image_url, valid_from, valid_to";

  // V4.1 Dual-query pattern (each <= 950 rows, respecting Supabase PostgREST's 1000-row default cap):
  // - Query A: Affordable discounted items with verified original_price (ordered by price ASC, not $40 hardware!)
  // - Query B: Core Quebec grocery aisles even when Flipp omits original_price (Maxi, Super C, IGA, Metro front-page deals!)
  const [discountedRes, groceryRes] = await Promise.all([
    sb
      .from("price_snapshots")
      .select(selectCols)
      .gt("flyer_id", 0)
      .eq("postal_code", cleanPostal)
      .gte("price", 0.79)
      .lte("price", 35)
      .not("cutout_image_url", "is", null)
      .not("original_price", "is", null)
      .or(`valid_to.is.null,valid_to.gte.${nowIso}`)
      .order("price", { ascending: true })
      .order("flyer_item_id", { ascending: true })
      .limit(950),
    sb
      .from("price_snapshots")
      .select(selectCols)
      .gt("flyer_id", 0)
      .eq("postal_code", cleanPostal)
      .gte("price", 0.79)
      .lte("price", 35)
      .not("cutout_image_url", "is", null)
      .in("aisle", [
        "Viandes & poissons",
        "Fruits & légumes",
        "Produits laitiers & œufs",
        "Boissons",
        "Garde-manger",
        "Boulangerie",
        "Surgelés",
      ])
      .or(`valid_to.is.null,valid_to.gte.${nowIso}`)
      .order("price", { ascending: true })
      .order("flyer_item_id", { ascending: true })
      .limit(950),
  ]);

  if (discountedRes.error && groceryRes.error) {
    console.error(
      "[Supabase getWeeklyRecordCandidates]",
      discountedRes.error?.message ?? groceryRes.error?.message
    );
    return sqlite.getWeeklyRecordCandidates(params);
  }

  const seenIds = new Set<number>();
  let rawRows: sqlite.SnapshotDealRow[] = [];
  for (const row of [
    ...((discountedRes.data ?? []) as sqlite.SnapshotDealRow[]),
    ...((groceryRes.data ?? []) as sqlite.SnapshotDealRow[]),
  ]) {
    if (seenIds.has(row.flyer_item_id)) continue;
    seenIds.add(row.flyer_item_id);
    rawRows.push(row);
  }
  rawRows = canonicalizeMerchantRows(rawRows);

  if (params.merchants && params.merchants.length > 0) {
    rawRows = filterRowsByMerchants(rawRows, params.merchants);
  }

  // Fair round-robin balancing across banners so NO single 400-item banner pushes out Maxi/Super C/IGA/Metro
  const byBanner = new Map<string, sqlite.SnapshotDealRow[]>();
  for (const r of rawRows) {
    const mk = r.merchant_name.toLowerCase().trim();
    const arr = byBanner.get(mk) ?? [];
    arr.push(r);
    byBanner.set(mk, arr);
  }
  const bannerNames = Array.from(byBanner.keys()).sort();
  const activeRows: sqlite.SnapshotDealRow[] = [];
  let cursor = 0;
  let addedAny = true;
  while (activeRows.length < limit && addedAny) {
    addedAny = false;
    for (const bk of bannerNames) {
      const list = byBanner.get(bk)!;
      if (cursor < list.length) {
        activeRows.push(list[cursor]);
        addedAny = true;
        if (activeRows.length >= limit) break;
      }
    }
    cursor += 1;
  }

  const uniqueKeys = Array.from(new Set(activeRows.map((r) => r.normalized_key)))
    .sort()
    .slice(0, 220);
  const historyByKey = new Map<string, sqlite.RecordHistoryPoint[]>();

  if (uniqueKeys.length > 0) {
    const { data: histData, error: histError } = await sb
      .from("price_snapshots")
      .select(
        "normalized_key, product_name, merchant_name, price, observed_week, valid_from, observed_at, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id"
      )
      .in("normalized_key", uniqueKeys)
      .gt("price", 0)
      .gt("flyer_id", 0)
      .order("observed_week", { ascending: true })
      .order("price", { ascending: true })
      .limit(2500);

    if (!histError && histData) {
      for (const h of canonicalizeMerchantRows(histData as sqlite.RecordHistoryPoint[])) {
        const arr = historyByKey.get(h.normalized_key) ?? [];
        arr.push(h);
        historyByKey.set(h.normalized_key, arr);
      }
    }
  }

  return { activeRows, historyByKey };
}

/**
 * Audit déc. 2026 (§3.1) : historique des prix des produits des circulaires EN DIRECT (Aubaines).
 * - `observedBefore` : seuls les prix enregistrés AVANT cette date comptent. Les prix enregistrés
 *   aujourd'hui par la navigation des visiteurs ne changent donc pas les « records » de la journée.
 * - Lots de 25 produits (sous la limite de 1 000 lignes par requête Supabase), 4 lots à la fois. Un
 *   lot qui atteint la limite est coupé en deux et relu : l'historique n'est jamais tronqué en silence.
 * - Une erreur rend `complete: false` : l'écran le dit au lieu de montrer des records à moitié lus.
 */
export async function getPriceHistoryForKeysStore(
  keys: string[],
  options: { observedBefore?: string; includeShelfRegular?: boolean } = {}
): Promise<{ historyByKey: Map<string, sqlite.RecordHistoryPoint[]>; complete: boolean }> {
  const sb = getSupabase();
  if (!sb) {
    try {
      return {
        historyByKey: sqlite.getPriceHistoryForKeys(keys, options),
        complete: true,
      };
    } catch {
      return { historyByKey: new Map(), complete: false };
    }
  }

  const unique = Array.from(new Set(keys.filter(Boolean))).sort();
  const historyByKey = new Map<string, sqlite.RecordHistoryPoint[]>();
  if (unique.length === 0) return { historyByKey, complete: true };

  const ROW_LIMIT = 1000;
  const loadBatch = async (batch: string[]): Promise<sqlite.RecordHistoryPoint[] | null> => {
    let query = sb
      .from("price_snapshots")
      .select(
        "normalized_key, product_name, merchant_name, price, observed_week, valid_from, observed_at, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id"
      )
      .in("normalized_key", batch)
      .gt("price", 0);
    if (!options.includeShelfRegular) query = query.gt("flyer_id", 0);
    if (options.observedBefore) {
      if (options.includeShelfRegular) {
        query = query.or(`flyer_id.eq.0,observed_at.lt.${options.observedBefore}`);
      } else {
        query = query.lt("observed_at", options.observedBefore);
      }
    }
    const { data, error } = await query
      .order("normalized_key", { ascending: true })
      .order("observed_week", { ascending: true })
      .order("price", { ascending: true })
      .order("merchant_name", { ascending: true })
      .limit(ROW_LIMIT);
    if (error) return null;
    const rows = canonicalizeMerchantRows((data ?? []) as sqlite.RecordHistoryPoint[]);
    if (rows.length >= ROW_LIMIT && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      const [left, right] = await Promise.all([
        loadBatch(batch.slice(0, mid)),
        loadBatch(batch.slice(mid)),
      ]);
      if (!left || !right) return null;
      return [...left, ...right];
    }
    return rows;
  };

  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += 25) batches.push(unique.slice(i, i + 25));

  const results = await mapWithConcurrency(batches, 4, loadBatch);
  if (results.some((rows) => rows === null)) return { historyByKey: new Map(), complete: false };

  for (const rows of results) {
    for (const h of rows ?? []) {
      const arr = historyByKey.get(h.normalized_key) ?? [];
      arr.push(h);
      historyByKey.set(h.normalized_key, arr);
    }
  }
  return { historyByKey, complete: true };
}

export async function getUserProfileStore(syncCode: string): Promise<UserProfileState | null> {
  const sb = getSupabase();
  if (!sb) return sqlite.getUserProfile(syncCode);

  const code = syncCode.trim().toUpperCase();
  const { data, error } = await sb
    .from("user_profiles")
    .select("*")
    .eq("sync_code", code)
    .maybeSingle();

  if (error || !data) return null;

  const extras = (data.extras_json ?? {}) as Partial<UserProfileState>;
  return {
    syncCode: data.sync_code,
    postalCode: data.postal_code,
    priceMatchStore: data.price_match_store,
    loyaltyCards: extras.loyaltyCards ?? [],
    loyaltyWallet: extras.loyaltyWallet ?? [],
    customAisleOrder: extras.customAisleOrder,
    aisleOrderByStore: extras.aisleOrderByStore,
    halalPreference: Boolean(extras.halalPreference),
    weeklyBudgetTarget: Number(extras.weeklyBudgetTarget ?? 150),
    familySyncEnabled: extras.familySyncEnabled ?? true,
    analyticsViewStyle: extras.analyticsViewStyle ?? "courbe",
    appearance: extras.appearance,
    aiAccess: extras.aiAccess,
    syncLinkedAt: extras.syncLinkedAt ?? null,
    customStoreFilters: extras.customStoreFilters ?? [],
    favoriteMerchants: data.favorite_merchants_json ?? [],
    favoriteProducts: data.favorite_products_json ?? [],
    shoppingList: data.shopping_list_json ?? [],
    shoppingLists: extras.shoppingLists,
    activeListId: extras.activeListId,
    staples: extras.staples ?? [],
    budgetHistory: extras.budgetHistory ?? [],
    updatedAt: data.updated_at,
  };
}

export async function upsertUserProfileStore(
  rawProfile: UserProfileState,
  options?: { clientUpdatedAt?: string | null; forceOverwrite?: boolean }
): Promise<UserProfileState> {
  const sb = getSupabase();
  if (!sb) return sqlite.upsertUserProfile(rawProfile, options);

  const code = (rawProfile.syncCode || sqlite.generateSyncCode()).trim().toUpperCase();
  const existing = await getUserProfileStore(code).catch(() => null);
  const profile = reconcileProfileWrite(existing, { ...rawProfile, syncCode: code }, options);
  const updatedAt = new Date().toISOString();

  const { error } = await sb.from("user_profiles").upsert(
    {
      sync_code: code,
      postal_code: profile.postalCode.toUpperCase().replace(/\s+/g, "") || "H2X1Y4",
      price_match_store: profile.priceMatchStore || "Maxi",
      favorite_merchants_json: profile.favoriteMerchants ?? [],
      favorite_products_json: profile.favoriteProducts ?? [],
      shopping_list_json: profile.shoppingList ?? [],
      extras_json: {
        loyaltyCards: profile.loyaltyCards ?? [],
        loyaltyWallet: profile.loyaltyWallet ?? [],
        customAisleOrder: profile.customAisleOrder,
        aisleOrderByStore: profile.aisleOrderByStore,
        halalPreference: Boolean(profile.halalPreference),
        weeklyBudgetTarget: Number(profile.weeklyBudgetTarget ?? 150),
        familySyncEnabled: profile.familySyncEnabled ?? true,
        analyticsViewStyle: profile.analyticsViewStyle ?? "courbe",
        appearance: profile.appearance,
        aiAccess: profile.aiAccess,
        syncLinkedAt: profile.syncLinkedAt ?? null,
        customStoreFilters: profile.customStoreFilters ?? [],
        shoppingLists: profile.shoppingLists,
        activeListId: profile.activeListId,
        staples: profile.staples ?? [],
        budgetHistory: profile.budgetHistory ?? [],
      },
      updated_at: updatedAt,
    },
    { onConflict: "sync_code" }
  );

  if (error) {
    console.error("[Supabase upsertUserProfile]", error.message);
    return sqlite.upsertUserProfile(rawProfile, options);
  }

  return {
    ...profile,
    syncCode: code,
    updatedAt,
  };
}

export { generateSyncCode } from "./db";
