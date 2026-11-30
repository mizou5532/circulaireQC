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
  try {
    const { code } = await context.params;
    const cleanCode = code.replace(/[^0-9]/g, "");
    if (cleanCode.length < 8 || cleanCode.length > 14) {
      return NextResponse.json(
        { error: "Code-barres invalide (entre 8 et 14 chiffres requis)." },
        { status: 400 }
      );
    }

    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    const offRes = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
        cleanCode
      )}.json?fields=product_name_fr,product_name,brands,quantity,image_front_small_url,image_url,labels_tags`,
      {
        headers: { "User-Agent": "CirculaireQC/1.0 (https://github.com/mizou5532/circulaireQC)" },
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!offRes.ok) {
      return NextResponse.json(
        { error: "Impossible de joindre la base de codes-barres." },
        { status: 502 }
      );
    }

    const offData = (await offRes.json()) as OffProductResponse;
    if (offData.status !== 1 || !offData.product) {
      return NextResponse.json(
        {
          found: false,
          code: cleanCode,
          error: "Produit inconnu dans Open Food Facts. Essaie une recherche par nom dans Comparer.",
          offers: [],
        },
        { status: 404 }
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
    return NextResponse.json(
      { error: "Erreur lors de l'analyse du code-barres." },
      { status: 500 }
    );
  }
}
