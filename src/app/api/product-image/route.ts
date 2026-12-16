import { NextRequest, NextResponse } from "next/server";
import { normalizeHttpsUrl, normalizeSearchText } from "@/lib/pricing";
import { extractBrand } from "@/lib/product-matcher";
import { clientKeyFromRequest, consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export interface ProductPhotoCandidate {
  imageUrl: string;
  label: string;
  brand: string | null;
  source: "openfoodfacts_ca" | "openfoodfacts_world";
}

interface CachedRefImage {
  imageUrl: string | null;
  source: "openfoodfacts" | "none";
  productLabel: string | null;
  candidates: ProductPhotoCandidate[];
  expiresAt: number;
}

const refImageCache = new Map<string, CachedRefImage>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Audit 16 déc. (5.A6) : cache borné à éviction LRU simple (avant : croissance sans plafond). */
export const REF_IMAGE_CACHE_MAX = 500;

export function getCachedRefImage(key: string): CachedRefImage | undefined {
  const entry = refImageCache.get(key);
  if (entry) {
    // LRU : replacer en fin = plus récemment utilisé.
    refImageCache.delete(key);
    setCachedRefImage(key, entry);
  }
  return entry;
}

export function setCachedRefImage(key: string, entry: CachedRefImage): void {
  refImageCache.delete(key);
  refImageCache.set(key, entry);
  while (refImageCache.size > REF_IMAGE_CACHE_MAX) {
    const oldest = refImageCache.keys().next().value;
    if (oldest === undefined) break;
    refImageCache.delete(oldest);
  }
}

/** Pour les tests. */
export function refImageCacheSize(): number {
  return refImageCache.size;
}

interface OffSearchProduct {
  product_name?: string;
  product_name_fr?: string;
  brands?: string;
  image_front_small_url?: string;
  image_front_url?: string;
  image_url?: string;
  completeness?: number;
}

/**
 * Cleans noisy flyer titles like "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L"
 * or "BOISSONS GAZEUSES PEPSI, 24x355 mL" into crisp Open Food Facts search queries
 * (e.g. ["lactantia lait purfiltre", "lait lactantia"]).
 */
export function buildCleanProductPhotoQueries(rawQuery: string): string[] {
  const withoutBilingual = rawQuery.split("|")[0]?.trim() || rawQuery.trim();
  const brand = extractBrand(withoutBilingual);

  const stripped = normalizeSearchText(withoutBilingual)
    .replace(/\b\d+\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg|oz|un)?\b/gi, " ")
    .replace(/\b\d+(?:[.,/-]\d+)*\s*(?:ml|l|g|kg|lb|lbs|oz|un|pk|pack|%)\b/gi, " ")
    .replace(/\b(?:ou|or|et|avec|format|familial|varietes|selectionnees|choisis|chacun)\b/gi, " ")
    .replace(/[^a-z0-9\s'-]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const queries: string[] = [];

  if (stripped.split(/\s+/).length <= 3 && stripped.length >= 2) {
    queries.push(stripped);
  } else if (stripped.length >= 2) {
    const words = stripped.split(/\s+/).filter((w) => w.length >= 2);
    if (brand) {
      const brandNorm = normalizeSearchText(brand.label);
      const nonBrand = words.filter((w) => !brandNorm.includes(w));
      if (nonBrand.length > 0) {
        queries.push(`${brand.label} ${nonBrand.slice(0, 2).join(" ")}`.trim());
      }
      queries.push(brand.label);
    }
    queries.push(words.slice(0, 3).join(" "));
    if (words.length >= 2) {
      queries.push(words.slice(0, 2).join(" "));
    }
  }

  if (queries.length === 0 && rawQuery.trim().length >= 2) {
    queries.push(rawQuery.trim());
  }

  return Array.from(new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 2))).slice(0, 3);
}

async function queryOffHost(
  host: "ca.openfoodfacts.org" | "world.openfoodfacts.org",
  rawQuery: string,
  pageSize: number
): Promise<OffSearchProduct[]> {
  const url = `https://${host}/cgi/search.pl?search_terms=${encodeURIComponent(
    rawQuery
  )}&search_simple=1&action=process&json=1&page_size=${pageSize}&sort_by=unique_scans_n&fields=product_name,product_name_fr,brands,image_front_small_url,image_front_url,image_url,completeness`;

  const res = await fetch(url, {
    headers: {
      "User-Agent": "CirculaireQC/4.2",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { products?: OffSearchProduct[] };
  return data.products ?? [];
}

/**
 * Resolves clean front-facing reference product photos from Open Food Facts Canada
 * (with smart flyer-title cleaning + World fallback when fewer than 6 candidates are returned).
 */
export async function GET(request: NextRequest) {
  // Audit 16 déc. (5.A3) : relais vers Open Food Facts (quota partagé) — limite par IP.
  if (!consumeRateLimit("product-image", clientKeyFromRequest(request), 120, 60 * 1000)) {
    return NextResponse.json(
      { imageUrl: null, source: "none", productLabel: null, candidates: [], error: "Trop de requêtes. Réessaie dans une minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }
  const rawQuery = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const limitParam = Number.parseInt(request.nextUrl.searchParams.get("limit") ?? "12", 10);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(20, limitParam)) : 12;
  const cleanQueries = buildCleanProductPhotoQueries(rawQuery);
  const primaryClean = cleanQueries[0] ?? normalizeSearchText(rawQuery);
  const key = normalizeSearchText(primaryClean);

  if (!key || key.length < 2) {
    return NextResponse.json({
      imageUrl: null,
      source: "none",
      productLabel: null,
      candidates: [],
    });
  }

  const cached = getCachedRefImage(key);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({
      imageUrl: cached.imageUrl,
      source: cached.source,
      productLabel: cached.productLabel,
      candidates: cached.candidates.slice(0, limit),
    });
  }

  try {
    const tokens = key.split(/\s+/).filter((t) => t.length >= 2);
    let caProducts = await queryOffHost("ca.openfoodfacts.org", primaryClean, 18);
    if (caProducts.length < 4 && cleanQueries[1]) {
      const secondary = await queryOffHost("ca.openfoodfacts.org", cleanQueries[1], 14);
      caProducts = [...caProducts, ...secondary];
    }

    const scoreList = (
      products: OffSearchProduct[],
      source: ProductPhotoCandidate["source"]
    ): Array<ProductPhotoCandidate & { score: number }> => {
      const out: Array<ProductPhotoCandidate & { score: number }> = [];
      for (const p of products) {
        const img = normalizeHttpsUrl(
          p.image_front_url || p.image_front_small_url || p.image_url || null
        );
        if (!img) continue;
        const titleRaw = (p.product_name_fr || p.product_name || "").trim();
        const brandRaw = (p.brands || "").split(",")[0]?.trim() || null;
        const titleNorm = normalizeSearchText(`${brandRaw ?? ""} ${titleRaw}`);
        const tokenHits = tokens.filter((t) => titleNorm.includes(t)).length;
        if (tokens.length >= 2 && tokenHits === 0) continue;
        const exactPrefixBonus = titleNorm.startsWith(key) ? 8 : 0;
        const caBonus = source === "openfoodfacts_ca" ? 4 : 0;
        const score =
          tokenHits * 10 +
          exactPrefixBonus +
          caBonus +
          (p.image_front_url ? 4 : p.image_front_small_url ? 3 : 0) +
          (p.completeness ?? 0) * 3;
        out.push({
          imageUrl: img,
          label: titleRaw || brandRaw || primaryClean,
          brand: brandRaw,
          source,
          score,
        });
      }
      return out;
    };

    const scored = scoreList(caProducts, "openfoodfacts_ca");

    // Supplement with Open Food Facts World if Canada returned fewer than 6 unique photos
    if (scored.length < 6) {
      try {
        const worldProducts = await queryOffHost("world.openfoodfacts.org", primaryClean, 14);
        scored.push(...scoreList(worldProducts, "openfoodfacts_world"));
      } catch {
        // optional fallback
      }
    }

    const seenUrls = new Set<string>();
    const candidates: ProductPhotoCandidate[] = scored
      .sort((a, b) => b.score - a.score)
      .filter((c) => {
        if (seenUrls.has(c.imageUrl)) return false;
        seenUrls.add(c.imageUrl);
        return true;
      })
      .slice(0, 16)
      .map(({ imageUrl, label, brand, source }) => ({
        imageUrl,
        label,
        brand,
        source,
      }));

    const best = candidates[0] ?? null;
    const entry: CachedRefImage = {
      imageUrl: best?.imageUrl ?? null,
      source: best ? "openfoodfacts" : "none",
      productLabel: best?.label ?? null,
      candidates,
      expiresAt: Date.now() + (best ? CACHE_TTL_MS : 30 * 60 * 1000),
    };
    setCachedRefImage(key, entry);

    return NextResponse.json({
      imageUrl: entry.imageUrl,
      source: entry.source,
      productLabel: entry.productLabel,
      candidates: entry.candidates.slice(0, limit),
    });
  } catch {
    const fallback: CachedRefImage = {
      imageUrl: null,
      source: "none",
      productLabel: null,
      candidates: [],
      expiresAt: Date.now() + 10 * 60 * 1000,
    };
    setCachedRefImage(key, fallback);
    return NextResponse.json({
      imageUrl: null,
      source: "none",
      productLabel: null,
      candidates: [],
    });
  }
}
