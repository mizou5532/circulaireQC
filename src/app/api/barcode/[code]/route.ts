import { NextRequest, NextResponse } from "next/server";
import { sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";

export const dynamic = "force-dynamic";

interface OffProductResponse {
  status?: number;
  product?: {
    product_name_fr?: string;
    product_name?: string;
    brands?: string;
    quantity?: string;
    image_front_small_url?: string;
    image_url?: string;
    labels_tags?: string[];
  };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  // V3.5 (P0-1) : tous les chemins (succès ET erreurs) renvoient toujours `offers: []`
  // afin que le client ne plante jamais sur `result.offers.length`.
  let cleanCode = "";
  try {
    const { code } = await context.params;
    cleanCode = String(code ?? "").replace(/[^0-9]/g, "");
    if (cleanCode.length < 8 || cleanCode.length > 14) {
      return NextResponse.json(
        {
          found: false,
          code: cleanCode,
          error: "Code-barres invalide (entre 8 et 14 chiffres requis).",
          offers: [],
        },
        { status: 400 }
      );
    }

    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    // Indice facultatif (ex. libellé des boutons de test « Nutella 725g ») utilisé comme
    // recherche de secours par nom si Open Food Facts est lent, en panne ou ne connaît pas le code.
    const hint = (request.nextUrl.searchParams.get("hint") ?? "").replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim().slice(0, 60);

    const fallbackByHint = async (status: number, error: string) => {
      const offers = hint ? await searchFlyerItems(hint, postalCode).catch(() => []) : [];
      offers.sort((a, b) => (a.price ?? 999) - (b.price ?? 999));
      return NextResponse.json(
        {
          found: false,
          code: cleanCode,
          error: offers.length > 0 ? `${error} Résultats trouvés par nom (« ${hint} »).` : error,
          searchQueryUsed: hint || undefined,
          offers: offers.slice(0, 10),
        },
        { status: offers.length > 0 ? 200 : status }
      );
    };

    let offData: OffProductResponse;
    try {
      const offRes = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
          cleanCode
        )}.json?fields=product_name_fr,product_name,brands,quantity,image_front_small_url,image_url,labels_tags`,
        {
          headers: { "User-Agent": "CirculaireQC/1.0" },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!offRes.ok) {
        return fallbackByHint(
          502,
          "Impossible de joindre la base de codes-barres (Open Food Facts). Réessaie dans un instant."
        );
      }
      offData = (await offRes.json()) as OffProductResponse;
    } catch {
      return fallbackByHint(
        504,
        "La base de codes-barres répond lentement. Réessaie ou cherche le produit par son nom dans Comparer."
      );
    }

    if (offData.status !== 1 || !offData.product) {
      return fallbackByHint(
        404,
        "Produit inconnu dans Open Food Facts. Essaie une recherche par nom dans Comparer."
      );
    }

    const p = offData.product;
    const productName = (p.product_name_fr || p.product_name || "").trim();
    const brand = (p.brands || "").split(",")[0]?.trim() || "";
    const quantity = (p.quantity || "").trim();
    const imageUrl = p.image_front_small_url || p.image_url || null;
    const isHalalLabeled = (p.labels_tags ?? []).some((t) => t.toLowerCase().includes("halal"));

    const searchTerms = [brand, productName.split(/\s+/).slice(0, 3).join(" ")]
      .filter(Boolean)
      .join(" ")
      .trim();

    let offers = searchTerms
      ? await searchFlyerItems(searchTerms, postalCode).catch(() => [])
      : [];

    // Fallback to generic product name if brand+name was too narrow
    if (offers.length === 0 && productName) {
      const genericQuery = productName.split(/\s+/).slice(0, 2).join(" ");
      offers = await searchFlyerItems(genericQuery, postalCode).catch(() => []);
    }

    offers.sort((a, b) => (a.price ?? 999) - (b.price ?? 999));

    return NextResponse.json({
      found: true,
      code: cleanCode,
      product: {
        name: productName || `Produit ${cleanCode}`,
        brand,
        quantity,
        imageUrl,
        isHalalLabeled,
      },
      searchQueryUsed: searchTerms,
      offers: offers.slice(0, 10),
    });
  } catch (error) {
    console.error("[API /barcode/[code]]", error);
    const isTimeout = error instanceof Error && /timeout|abort/i.test(`${error.name} ${error.message}`);
    return NextResponse.json(
      {
        found: false,
        code: cleanCode,
        error: isTimeout
          ? "La base de codes-barres répond lentement. Réessaie ou cherche le produit par son nom dans Comparer."
          : "Erreur lors de l'analyse du code-barres.",
        offers: [],
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
