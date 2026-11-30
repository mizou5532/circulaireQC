import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  FavoriteMerchant,
  FavoriteProduct,
  FlyerItem,
  ShoppingListItem,
  UserProfileState,
} from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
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
      updated_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

function getIsoWeekKey(dateStr?: string | null): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const days = Math.floor((safe.getTime() - startOfYear.getTime()) / 86400000);
  const week = Math.ceil((days + startOfYear.getUTCDay() + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export function recordPriceSnapshots(items: FlyerItem[], postalCode: string): number {
  if (!items.length) return 0;
  const db = getDb();
  const nowIso = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO price_snapshots (
      flyer_id, flyer_item_id, merchant_id, merchant_name,
      product_name, normalized_key, brand, aisle,
      price, original_price, per_100g, per_lb, per_100ml, unit_badge,
      sale_story, cutout_image_url, valid_from, valid_to,
      postal_code, observed_week, observed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let inserted = 0;
  db.exec("BEGIN");
  try {
    for (const item of items) {
      if (item.price === null || item.price <= 0) continue;
      const weekKey = getIsoWeekKey(item.validFrom);
      const res = stmt.run(
        item.flyerId,
        item.id,
        item.merchantId ?? null,
        item.merchant,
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
}

export function getRealSnapshotsForKey(normalizedKey: string, fallbackKeyword?: string): RealSnapshotRow[] {
  const db = getDb();
  const exact = db
    .prepare(
      `SELECT price, merchant_name, product_name, valid_from, observed_at, observed_week
       FROM price_snapshots
       WHERE normalized_key = ?
       ORDER BY COALESCE(valid_from, observed_at) ASC
       LIMIT 120`
    )
    .all(normalizedKey) as unknown as RealSnapshotRow[];

  if (exact.length >= 3 || !fallbackKeyword) {
    return exact;
  }

  const tokens = fallbackKeyword
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 2);

  if (tokens.length === 0) return exact;

  const pattern = `%${tokens.join("%")}%`;
  const broad = db
    .prepare(
      `SELECT price, merchant_name, product_name, valid_from, observed_at, observed_week
       FROM price_snapshots
       WHERE lower(product_name) LIKE ? OR normalized_key LIKE ?
       ORDER BY COALESCE(valid_from, observed_at) ASC
       LIMIT 120`
    )
    .all(pattern, `%${tokens[0]}%`) as unknown as RealSnapshotRow[];

  return broad.length > exact.length ? broad : exact;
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
       FROM price_snapshots`
    )
    .get() as unknown as {
      totalSnapshots: number;
      distinctMerchants: number;
      distinctWeeks: number;
      lastObservedAt: string | null;
    };

  return {
    totalSnapshots: Number(row?.totalSnapshots ?? 0),
    distinctMerchants: Number(row?.distinctMerchants ?? 0),
    distinctWeeks: Number(row?.distinctWeeks ?? 0),
    lastObservedAt: row?.lastObservedAt ?? null,
  };
}

export function generateSyncCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = (len: number) =>
    Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `QC-${part(4)}-${part(4)}`;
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
        updated_at: string;
      }
    | undefined;

  if (!row) return null;

  return {
    syncCode: row.sync_code,
    postalCode: row.postal_code,
    priceMatchStore: row.price_match_store,
    favoriteMerchants: safeJsonParse<FavoriteMerchant[]>(row.favorite_merchants_json, []),
    favoriteProducts: safeJsonParse<FavoriteProduct[]>(row.favorite_products_json, []),
    shoppingList: safeJsonParse<ShoppingListItem[]>(row.shopping_list_json, []),
    updatedAt: row.updated_at,
  };
}

export function upsertUserProfile(profile: UserProfileState): UserProfileState {
  const db = getDb();
  const code = (profile.syncCode || generateSyncCode()).trim().toUpperCase();
  const updatedAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO user_profiles (
      sync_code, postal_code, price_match_store,
      favorite_merchants_json, favorite_products_json, shopping_list_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sync_code) DO UPDATE SET
      postal_code = excluded.postal_code,
      price_match_store = excluded.price_match_store,
      favorite_merchants_json = excluded.favorite_merchants_json,
      favorite_products_json = excluded.favorite_products_json,
      shopping_list_json = excluded.shopping_list_json,
      updated_at = excluded.updated_at`
  ).run(
    code,
    profile.postalCode.toUpperCase().replace(/\s+/g, "") || "H2X1Y4",
    profile.priceMatchStore || "Maxi",
    JSON.stringify(profile.favoriteMerchants ?? []),
    JSON.stringify(profile.favoriteProducts ?? []),
    JSON.stringify(profile.shoppingList ?? []),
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
