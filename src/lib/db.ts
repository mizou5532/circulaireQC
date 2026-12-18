import fs from "node:fs";
import { generateSecureSyncCode } from "./ai-key";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { reconcileProfileWrite } from "./profile-sync";
import type {
  FavoriteMerchant,
  FavoriteProduct,
  FlyerItem,
  ShoppingListItem,
  UserProfileState,
} from "./types";
import { getIsoWeekKey } from "./week-key";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import {
  canonicalizeMerchantRows,
  countDistinctMerchants,
  filterRowsByMerchants,
} from "./snapshot-merchants";

const DATA_DIR = process.env.VERCEL ? "/tmp" : path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "circulaireqc.db");

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS price_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flyer_id INTEGER NOT NULL,
      flyer_item_id INTEGER NOT NULL,
      merchant_id INTEGER,
      merchant_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      normalized_key TEXT NOT NULL,
      brand TEXT,
      aisle TEXT,
      price REAL NOT NULL,
      original_price REAL,
      per_100g REAL,
      per_lb REAL,
      per_100ml REAL,
      unit_badge TEXT,
      sale_story TEXT,
      cutout_image_url TEXT,
      valid_from TEXT,
      valid_to TEXT,
      postal_code TEXT NOT NULL,
      observed_week TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      UNIQUE(flyer_item_id, observed_week)
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_key ON price_snapshots(normalized_key);
    CREATE INDEX IF NOT EXISTS idx_snapshots_name ON price_snapshots(product_name);
    CREATE INDEX IF NOT EXISTS idx_snapshots_merchant ON price_snapshots(merchant_name);
    CREATE INDEX IF NOT EXISTS idx_snapshots_observed ON price_snapshots(observed_at);

    CREATE TABLE IF NOT EXISTS user_profiles (
      sync_code TEXT PRIMARY KEY,
      postal_code TEXT NOT NULL DEFAULT 'H2X1Y4',
      price_match_store TEXT NOT NULL DEFAULT 'Maxi',
      favorite_merchants_json TEXT NOT NULL DEFAULT '[]',
      favorite_products_json TEXT NOT NULL DEFAULT '[]',
      shopping_list_json TEXT NOT NULL DEFAULT '[]',
      extras_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migration for existing SQLite databases created in V1
  try {
    db.exec(`ALTER TABLE user_profiles ADD COLUMN extras_json TEXT NOT NULL DEFAULT '{}'`);
  } catch {
    // Column already exists
  }

  dbInstance = db;
  return db;
}

export function recordPriceSnapshots(items: FlyerItem[], postalCode: string): number {
  if (!items.length) return 0;
  const db = getDb();
  const nowIso = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO price_snapshots (
      flyer_id, flyer_item_id, merchant_id, merchant_name,
      product_name, normalized_key, brand, aisle,
      price, original_price, per_100g, per_lb, per_100ml, unit_badge,
      sale_story, cutout_image_url, valid_from, valid_to,
      postal_code, observed_week, observed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(flyer_item_id, observed_week) DO UPDATE SET
      price = CASE WHEN price_snapshots.flyer_id = 0 THEN excluded.price ELSE price_snapshots.price END,
      original_price = CASE
        WHEN price_snapshots.flyer_id = 0 THEN excluded.original_price
        ELSE COALESCE(price_snapshots.original_price, excluded.original_price)
      END,
      per_100g = COALESCE(excluded.per_100g, price_snapshots.per_100g),
      per_lb = COALESCE(excluded.per_lb, price_snapshots.per_lb),
      per_100ml = COALESCE(excluded.per_100ml, price_snapshots.per_100ml),
      unit_badge = COALESCE(excluded.unit_badge, price_snapshots.unit_badge),
      observed_at = excluded.observed_at
    WHERE (price_snapshots.flyer_id = 0 AND price_snapshots.price != excluded.price)
       OR (price_snapshots.original_price IS NULL AND excluded.original_price IS NOT NULL)
       OR (price_snapshots.per_100g IS NULL AND excluded.per_100g IS NOT NULL)
       OR (price_snapshots.per_lb IS NULL AND excluded.per_lb IS NOT NULL)
       OR (price_snapshots.per_100ml IS NULL AND excluded.per_100ml IS NOT NULL)
  `);

  let inserted = 0;
  db.exec("BEGIN");
  try {
    for (const item of items) {
      if (item.price === null || item.price <= 0) continue;
      const mNorm = (item.merchant ?? "").trim().toLowerCase();
      if (!mNorm || mNorm === "circulaire") continue;
      const weekKey = getIsoWeekKey(item.validFrom);
      const res = stmt.run(
        item.flyerId,
        item.id,
        item.merchantId ?? null,
        canonicalizeQuebecMerchant(item.merchant),
        item.name,
        item.normalizedKey,
        item.brand ?? null,
        item.aisle,
        item.price,
        item.originalPrice ?? null,
        item.unitInfo?.per100g ?? null,
        item.unitInfo?.perLb ?? null,
        item.unitInfo?.per100ml ?? null,
        item.unitInfo?.displayBadge ?? null,
        item.saleStory ?? null,
        item.cutoutImageUrl ?? null,
        item.validFrom ?? null,
        item.validTo ?? null,
        postalCode.toUpperCase().replace(/\s+/g, ""),
        weekKey,
        nowIso
      );
      if (res.changes > 0) inserted += 1;
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return inserted;
}

export interface RealSnapshotRow {
  price: number;
  merchant_name: string;
  product_name: string;
  valid_from: string | null;
  observed_at: string;
  observed_week: string;
  per_100g?: number | null;
  per_lb?: number | null;
  per_100ml?: number | null;
  unit_badge?: string | null;
  sale_story?: string | null;
  flyer_id?: number | null;
}

const REAL_SNAPSHOT_COLS =
  "price, merchant_name, product_name, valid_from, observed_at, observed_week, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id";

export function getRealSnapshotsForKey(normalizedKey: string, fallbackKeyword?: string): RealSnapshotRow[] {
  const db = getDb();
  const exact = db
    .prepare(
      `SELECT ${REAL_SNAPSHOT_COLS}
       FROM price_snapshots
       WHERE normalized_key = ?
       ORDER BY COALESCE(valid_from, observed_at) ASC
       LIMIT 160`
    )
    .all(normalizedKey) as unknown as RealSnapshotRow[];

  if (exact.length >= 6 || !fallbackKeyword) {
    return canonicalizeMerchantRows(exact);
  }

  // Require AT LEAST 2 meaningful tokens to prevent matching e.g. "%poulet%" to soup or whole farm chicken
  const tokens = fallbackKeyword
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["les", "des", "pour", "avec", "sans", "ou"].includes(w))
    .slice(0, 3);

  if (tokens.length < 2) return canonicalizeMerchantRows(exact);

  const p1 = `%${tokens[0]}%`;
  const p2 = `%${tokens[1]}%`;
  const broad = db
    .prepare(
      `SELECT ${REAL_SNAPSHOT_COLS}
       FROM price_snapshots
       WHERE lower(product_name) LIKE ? AND lower(product_name) LIKE ?
       ORDER BY COALESCE(valid_from, observed_at) ASC
       LIMIT 160`
    )
    .all(p1, p2) as unknown as RealSnapshotRow[];

  return canonicalizeMerchantRows(broad.length > exact.length ? broad : exact);
}

/** Audit 18 déc. 2026 (B) : magasins distincts comptés sous leur nom officiel (comme Supabase). */
function countDistinctMerchantsWhere(db: DatabaseSync, where: string): number {
  const names = db
    .prepare(`SELECT DISTINCT merchant_name FROM price_snapshots WHERE ${where}`)
    .all() as unknown as Array<{ merchant_name: string }>;
  return countDistinctMerchants(names.map((n) => n.merchant_name));
}

export function getRegularPriceStats(): {
  totalRegularSnapshots: number;
  distinctProducts: number;
  distinctMerchants: number;
  lastObservedAt: string | null;
} {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT
        COUNT(*) as totalRegularSnapshots,
        COUNT(DISTINCT normalized_key) as distinctProducts,
        COUNT(DISTINCT merchant_name) as distinctMerchants,
        MAX(observed_at) as lastObservedAt
       FROM price_snapshots
       WHERE flyer_id = 0`
    )
    .get() as unknown as {
      totalRegularSnapshots: number;
      distinctProducts: number;
      distinctMerchants: number;
      lastObservedAt: string | null;
    };

  return {
    totalRegularSnapshots: Number(row?.totalRegularSnapshots ?? 0),
    distinctProducts: Number(row?.distinctProducts ?? 0),
    distinctMerchants: countDistinctMerchantsWhere(db, "flyer_id = 0"),
    lastObservedAt: row?.lastObservedAt ?? null,
  };
}

export function deleteRegularSnapshotsForKey(normalizedKey: string): number {
  const db = getDb();
  const res = db
    .prepare(`DELETE FROM price_snapshots WHERE normalized_key = ? AND flyer_id = 0`)
    .run(normalizedKey);
  return Number(res.changes ?? 0);
}

export function getDatabaseSummaryStats(): {
  totalSnapshots: number;
  distinctMerchants: number;
  distinctWeeks: number;
  lastObservedAt: string | null;
} {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT
        COUNT(*) as totalSnapshots,
        COUNT(DISTINCT merchant_name) as distinctMerchants,
        COUNT(DISTINCT observed_week) as distinctWeeks,
        MAX(observed_at) as lastObservedAt
       FROM price_snapshots
       WHERE flyer_id > 0`
    )
    .get() as unknown as {
      totalSnapshots: number;
      distinctMerchants: number;
      distinctWeeks: number;
      lastObservedAt: string | null;
    };

  return {
    totalSnapshots: Number(row?.totalSnapshots ?? 0),
    distinctMerchants: countDistinctMerchantsWhere(db, "flyer_id > 0"),
    distinctWeeks: Number(row?.distinctWeeks ?? 0),
    lastObservedAt: row?.lastObservedAt ?? null,
  };
}

export interface SnapshotDealRow {
  flyer_id: number;
  flyer_item_id: number;
  merchant_id: number | null;
  merchant_name: string;
  product_name: string;
  normalized_key: string;
  brand: string | null;
  aisle: string | null;
  price: number;
  original_price: number | null;
  per_100g: number | null;
  per_lb: number | null;
  per_100ml: number | null;
  unit_badge: string | null;
  sale_story: string | null;
  cutout_image_url: string | null;
  valid_from: string | null;
  valid_to: string | null;
}

export function getTopWeeklyDeals(params: {
  postalCode: string;
  aisle?: string;
  limit?: number;
}): SnapshotDealRow[] {
  const db = getDb();
  const cleanPostal = params.postalCode.toUpperCase().replace(/\s+/g, "");
  const limit = Math.min(Math.max(params.limit ?? 36, 1), 100);
  const nowIso = new Date().toISOString();

  const whereAisle = params.aisle && params.aisle !== "Tous" ? "AND aisle = ?" : "";
  const sql = `
    SELECT
      flyer_id, flyer_item_id, merchant_id, merchant_name,
      product_name, normalized_key, brand, aisle,
      price, original_price, per_100g, per_lb, per_100ml, unit_badge,
      sale_story, cutout_image_url, valid_from, valid_to
    FROM price_snapshots
    WHERE postal_code = ?
      AND flyer_id > 0
      AND price >= 0.99 AND price <= 25
      AND cutout_image_url IS NOT NULL
      AND (valid_to IS NULL OR valid_to >= ?)
      ${whereAisle}
    ORDER BY
      CASE WHEN original_price IS NOT NULL AND original_price > price
           THEN ((original_price - price) / original_price)
           ELSE 0 END DESC,
      CASE WHEN unit_badge IS NOT NULL THEN 1 ELSE 0 END DESC,
      CASE WHEN aisle IN ('Viandes & poissons', 'Fruits & légumes', 'Produits laitiers & œufs') THEN 1 ELSE 0 END DESC,
      price ASC
    LIMIT 300
  `;

  const rawRows = canonicalizeMerchantRows(
    (whereAisle
      ? db.prepare(sql).all(cleanPostal, nowIso, params.aisle!)
      : db.prepare(sql).all(cleanPostal, nowIso)) as unknown as SnapshotDealRow[]
  );

  // Diversify across products & stores (max 1 per normalized_key, max 4 per merchant)
  const seenKeys = new Set<string>();
  const storeCounts = new Map<string, number>();
  const diversified: SnapshotDealRow[] = [];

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

export interface RecordHistoryPoint {
  normalized_key: string;
  product_name: string;
  merchant_name: string;
  price: number;
  observed_week: string;
  valid_from?: string | null;
  observed_at?: string | null;
  per_100g?: number | null;
  per_lb?: number | null;
  per_100ml?: number | null;
  unit_badge?: string | null;
  sale_story?: string | null;
  flyer_id?: number | null;
}

export function getWeeklyRecordCandidates(params: {
  postalCode: string;
  merchants?: string[];
  limit?: number;
}): {
  activeRows: SnapshotDealRow[];
  historyByKey: Map<string, RecordHistoryPoint[]>;
} {
  const db = getDb();
  const cleanPostal = params.postalCode.toUpperCase().replace(/\s+/g, "");
  const limit = Math.min(Math.max(params.limit ?? 1400, 100), 1800);
  const nowIso = new Date().toISOString();

  const activeSql = `
    SELECT
      flyer_id, flyer_item_id, merchant_id, merchant_name,
      product_name, normalized_key, brand, aisle,
      price, original_price, per_100g, per_lb, per_100ml, unit_badge,
      sale_story, cutout_image_url, valid_from, valid_to
    FROM price_snapshots
    WHERE postal_code = ?
      AND flyer_id > 0
      AND price >= 0.79 AND price <= 35
      AND cutout_image_url IS NOT NULL
      AND (valid_to IS NULL OR valid_to >= ?)
    ORDER BY
      CASE WHEN aisle IN ('Viandes & poissons', 'Fruits & légumes', 'Produits laitiers & œufs', 'Boissons', 'Garde-manger', 'Boulangerie', 'Surgelés')
           THEN 1 ELSE 0 END DESC,
      CASE WHEN original_price IS NOT NULL AND original_price > price
           THEN ((original_price - price) / original_price)
           ELSE 0 END DESC,
      price ASC,
      flyer_item_id ASC
    LIMIT 2400
  `;

  let rawRows = canonicalizeMerchantRows(
    db.prepare(activeSql).all(cleanPostal, nowIso) as unknown as SnapshotDealRow[]
  );

  if (params.merchants && params.merchants.length > 0) {
    rawRows = filterRowsByMerchants(rawRows, params.merchants);
  }

  // Fair round-robin balancing across banners
  const byBanner = new Map<string, SnapshotDealRow[]>();
  for (const r of rawRows) {
    const mk = r.merchant_name.toLowerCase().trim();
    const arr = byBanner.get(mk) ?? [];
    arr.push(r);
    byBanner.set(mk, arr);
  }
  const bannerNames = Array.from(byBanner.keys()).sort();
  const activeRows: SnapshotDealRow[] = [];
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
  const historyByKey = new Map<string, RecordHistoryPoint[]>();

  if (uniqueKeys.length > 0) {
    const placeholders = uniqueKeys.map(() => "?").join(",");
    const histRows = db
      .prepare(
        `SELECT normalized_key, product_name, merchant_name, price, observed_week, valid_from, observed_at, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id
         FROM price_snapshots
         WHERE normalized_key IN (${placeholders})
           AND flyer_id > 0
           AND price > 0
         ORDER BY observed_week ASC, price ASC
         LIMIT 2500`
      )
      .all(...uniqueKeys) as unknown as RecordHistoryPoint[];
    const histRowsCanon = canonicalizeMerchantRows(histRows);

    for (const h of histRowsCanon) {
      const arr = historyByKey.get(h.normalized_key) ?? [];
      arr.push(h);
      historyByKey.set(h.normalized_key, arr);
    }
  }

  return { activeRows, historyByKey };
}

/**
 * Audit déc. 2026 (§3.1) : historique des prix pour une liste PRÉCISE de produits (ceux des
 * circulaires en direct), par lots. Ordre stable (semaine, prix, magasin) pour un résultat identique
 * d'un appel à l'autre.
 */
export function getPriceHistoryForKeys(
  keys: string[],
  options: { observedBefore?: string; includeShelfRegular?: boolean } = {}
): Map<string, RecordHistoryPoint[]> {
  const historyByKey = new Map<string, RecordHistoryPoint[]>();
  const unique = Array.from(new Set(keys.filter(Boolean))).sort();
  if (unique.length === 0) return historyByKey;
  const db = getDb();
  for (let i = 0; i < unique.length; i += 400) {
    const batch = unique.slice(i, i + 400);
    const placeholders = batch.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT normalized_key, product_name, merchant_name, price, observed_week, valid_from, observed_at, per_100g, per_lb, per_100ml, unit_badge, sale_story, flyer_id
         FROM price_snapshots
         WHERE normalized_key IN (${placeholders})
           AND price > 0
           ${options.includeShelfRegular ? "" : "AND flyer_id > 0"}
           ${
             options.observedBefore
               ? options.includeShelfRegular
                 ? "AND (flyer_id = 0 OR observed_at < ?)"
                 : "AND observed_at < ?"
               : ""
           }
         ORDER BY normalized_key ASC, observed_week ASC, price ASC, merchant_name ASC`
      )
      .all(
        ...batch,
        ...(options.observedBefore ? [options.observedBefore] : [])
      ) as unknown as RecordHistoryPoint[];
    for (const h of canonicalizeMerchantRows(rows)) {
      const arr = historyByKey.get(h.normalized_key) ?? [];
      arr.push(h);
      historyByKey.set(h.normalized_key, arr);
    }
  }
  return historyByKey;
}

export function countSnapshotsForPostalCode(postalCode: string): number {
  const db = getDb();
  const cleanPostal = postalCode.toUpperCase().replace(/\s+/g, "");
  const row = db
    .prepare(`SELECT COUNT(*) as c FROM price_snapshots WHERE postal_code = ? AND flyer_id > 0`)
    .get(cleanPostal) as { c?: number } | undefined;
  return Number(row?.c ?? 0);
}

export function generateSyncCode(): string {
  return generateSecureSyncCode();
}

interface ProfileExtras {
  loyaltyCards?: UserProfileState["loyaltyCards"];
  loyaltyWallet?: UserProfileState["loyaltyWallet"];
  customAisleOrder?: UserProfileState["customAisleOrder"];
  aisleOrderByStore?: UserProfileState["aisleOrderByStore"];
  halalPreference?: boolean;
  weeklyBudgetTarget?: number;
  familySyncEnabled?: boolean;
  analyticsViewStyle?: UserProfileState["analyticsViewStyle"];
  appearance?: UserProfileState["appearance"];
  aiAccess?: UserProfileState["aiAccess"];
  syncLinkedAt?: UserProfileState["syncLinkedAt"];
  customStoreFilters?: UserProfileState["customStoreFilters"];
  shoppingLists?: UserProfileState["shoppingLists"];
  activeListId?: string;
  staples?: UserProfileState["staples"];
  budgetHistory?: UserProfileState["budgetHistory"];
}

export function getUserProfile(syncCode: string): UserProfileState | null {
  const db = getDb();
  const code = syncCode.trim().toUpperCase();
  const row = db
    .prepare(`SELECT * FROM user_profiles WHERE sync_code = ?`)
    .get(code) as
    | {
        sync_code: string;
        postal_code: string;
        price_match_store: string;
        favorite_merchants_json: string;
        favorite_products_json: string;
        shopping_list_json: string;
        extras_json?: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;

  const extras = safeJsonParse<ProfileExtras>(row.extras_json ?? "{}", {});

  return {
    syncCode: row.sync_code,
    postalCode: row.postal_code,
    priceMatchStore: row.price_match_store,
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
    favoriteMerchants: safeJsonParse<FavoriteMerchant[]>(row.favorite_merchants_json, []),
    favoriteProducts: safeJsonParse<FavoriteProduct[]>(row.favorite_products_json, []),
    shoppingList: safeJsonParse<ShoppingListItem[]>(row.shopping_list_json, []),
    shoppingLists: extras.shoppingLists,
    activeListId: extras.activeListId,
    staples: extras.staples ?? [],
    budgetHistory: extras.budgetHistory ?? [],
    updatedAt: row.updated_at,
  };
}

export function upsertUserProfile(
  rawProfile: UserProfileState,
  options?: { clientUpdatedAt?: string | null; forceOverwrite?: boolean }
): UserProfileState {
  const db = getDb();
  const code = (rawProfile.syncCode || generateSyncCode()).trim().toUpperCase();
  const existing = getUserProfile(code);
  const profile = reconcileProfileWrite(existing, { ...rawProfile, syncCode: code }, options);
  const updatedAt = new Date().toISOString();

  const extras: ProfileExtras = {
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
  };

  db.prepare(
    `INSERT INTO user_profiles (
      sync_code, postal_code, price_match_store,
      favorite_merchants_json, favorite_products_json, shopping_list_json, extras_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sync_code) DO UPDATE SET
      postal_code = excluded.postal_code,
      price_match_store = excluded.price_match_store,
      favorite_merchants_json = excluded.favorite_merchants_json,
      favorite_products_json = excluded.favorite_products_json,
      shopping_list_json = excluded.shopping_list_json,
      extras_json = excluded.extras_json,
      updated_at = excluded.updated_at`
  ).run(
    code,
    profile.postalCode.toUpperCase().replace(/\s+/g, "") || "H2X1Y4",
    profile.priceMatchStore || "Maxi",
    JSON.stringify(profile.favoriteMerchants ?? []),
    JSON.stringify(profile.favoriteProducts ?? []),
    JSON.stringify(profile.shoppingList ?? []),
    JSON.stringify(extras),
    updatedAt
  );

  return {
    ...profile,
    syncCode: code,
    updatedAt,
  };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
