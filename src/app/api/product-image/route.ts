import { NextRequest, NextResponse } from "next/server";
import { normalizeHttpsUrl, normalizeSearchText } from "@/lib/pricing";

export const dynamic = "force-dynamic";

interface CachedRefImage {
  imageUrl: string | null;
  source: "openfoodfacts" | "none";
  productLabel: string | null;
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

/**
 * Resolves a clean front-facing reference product photo from Open Food Facts Canada
 * (e.g. Red Bull can, Lactantia butter, Lavazza coffee) with 24h in-memory caching.
 * Gracefully degrades to `{ imageUrl: null }` if Open Food Facts is slow or unreachable.
 */
export async function GET(request: NextRequest) {
  const rawQuery = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const key = normalizeSearchText(rawQuery);
  if (!key || key.length < 2) {
    return NextResponse.json({ imageUrl: null, source: "none", productLabel: null });
  }

  const cached = refImageCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({
      imageUrl: cached.imageUrl,
      source: cached.source,
      productLabel: cached.productLabel,
    });
  }

  try {
    const url = `https://ca.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      rawQuery
    )}&search_simple=1&action=process&json=1&page_size=8&sort_by=unique_scans_n&fields=product_name,product_name_fr,brands,image_front_small_url,image_front_url,image_url,completeness`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "CirculaireQC/4.0 (+https://circulaire-qc.vercel.app)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(3500),
    });

    if (!res.ok) {
      throw new Error(`OFF HTTP ${res.status}`);
    }

    const data = (await res.json()) as { products?: OffSearchProduct[] };
    const tokens = key.split(/\s+/).filter((t) => t.length >= 2);

    const best = (data.products ?? [])
      .map((p) => {
        const img = normalizeHttpsUrl(
          p.image_front_small_url || p.image_front_url || p.image_url || null
        );
        if (!img) return null;
        const titleNorm = normalizeSearchText(
          `${p.brands ?? ""} ${p.product_name_fr ?? ""} ${p.product_name ?? ""}`
        );
        const tokenHits = tokens.filter((t) => titleNorm.includes(t)).length;
        if (tokens.length >= 2 && tokenHits === 0) return null;
        const score =
          tokenHits * 10 +
          (p.image_front_small_url ? 4 : 0) +
          (p.completeness ?? 0) * 3;
        return {
          img,
          label: (p.product_name_fr || p.product_name || rawQuery).trim(),
          score,
        };
      })
      .filter((x): x is { img: string; label: string; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score)[0];

    const entry: CachedRefImage = {
      imageUrl: best?.img ?? null,
      source: best?.img ? "openfoodfacts" : "none",
      productLabel: best?.label ?? null,
      expiresAt: Date.now() + (best?.img ? CACHE_TTL_MS : 30 * 60 * 1000),
    };
    refImageCache.set(key, entry);

    return NextResponse.json({
      imageUrl: entry.imageUrl,
      source: entry.source,
      productLabel: entry.productLabel,
    });
  } catch {
    const fallback: CachedRefImage = {
      imageUrl: null,
      source: "none",
      productLabel: null,
      expiresAt: Date.now() + 10 * 60 * 1000,
    };
    refImageCache.set(key, fallback);
    return NextResponse.json({ imageUrl: null, source: "none", productLabel: null });
  }
}
