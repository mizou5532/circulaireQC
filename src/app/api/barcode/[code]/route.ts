import { NextRequest, NextResponse } from "next/server";
import { lookupBarcodeAndPromos } from "@/lib/barcode-service";
import { normalizeBarcodeForLookup } from "@/lib/barcode-utils";
import { clientKeyFromRequest, consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  let rawCode = "";
  try {
    // Audit 16 déc. (5.A3) : relais vers des quotas tiers partagés — limite par IP.
    if (!consumeRateLimit("barcode", clientKeyFromRequest(request), 120, 60 * 1000)) {
      return NextResponse.json(
        { found: false, error: "Trop de recherches de codes-barres. Réessaie dans une minute." },
        { status: 429, headers: { "Retry-After": "60" } }
      );
    }
    const { code } = await context.params;
    rawCode = String(code ?? "");
    const postalCode = request.nextUrl.searchParams.get("postalCode");
    const hint = request.nextUrl.searchParams.get("hint");
    const customName = request.nextUrl.searchParams.get("customName");

    const { result, httpStatus } = await lookupBarcodeAndPromos({
      code: rawCode,
      postalCode,
      hint,
      customName,
    });

    return NextResponse.json(result, { status: httpStatus });
  } catch (error) {
    console.error("[API /barcode/[code]]", error);
    const norm = normalizeBarcodeForLookup(rawCode);
    const isTimeout =
      error instanceof Error && /timeout|abort/i.test(`${error.name} ${error.message}`);
    return NextResponse.json(
      {
        found: false,
        code: norm.canonicalCode,
        formattedCode: norm.formattedDisplay,
        symbology: norm.symbology,
        checkDigitValid: norm.checkDigitValid,
        error: isTimeout
          ? "La base de codes-barres répond lentement. Réessaie ou cherche le produit par son nom dans Comparer."
          : "Erreur lors de l'analyse du code-barres.",
        annotatedOffers: [],
        offers: [],
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
