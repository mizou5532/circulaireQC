import { NextRequest, NextResponse } from "next/server";
import { normalizeHttpsUrl, normalizeSearchText } from "@/lib/pricing";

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

interface OffSearchProduct {
  product_name?: string;
  product_name_fr?: string;
  brands?: string;
  image_front_small_url?: string;
  image_front_url?: string;
  image_url?: string;
  completeness?: number;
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
      "User-Agent": "CirculaireQC/4.1 (+https://circulaire-qc.vercel.app)",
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
 * (with World fallback when fewer than 6 candidates are returned).
 * Returns both the single best `imageUrl` (backward compat) AND `candidates[]` for the photo picker.
 */
export async function GET(request: NextRequest) {
  const rawQuery = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const limitParam = Number.parseInt(request.nextUrl.searchParams.get("limit") ?? "12", 10);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(20, limitParam)) : 12;
  const key = normalizeSearchText(rawQuery);
  if (!key || key.length < 2) {
    return NextResponse.json({
      imageUrl: null,
      source: "none",
      productLabel: null,
      candidates: [],
    });
  }

  const cached = refImageCache.get(key);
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
    const caProducts = await queryOffHost("ca.openfoodfacts.org", rawQuery, 18);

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
          label: titleRaw || brandRaw || rawQuery,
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
        const worldProducts = await queryOffHost("world.openfoodfacts.org", rawQuery, 14);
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
    refImageCache.set(key, entry);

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
    refImageCache.set(key, fallback);
    return NextResponse.json({
      imageUrl: null,
      source: "none",
      productLabel: null,
      candidates: [],
    });
  }
}
