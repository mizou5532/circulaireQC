import { NextRequest, NextResponse } from "next/server";
import { authenticateAiRequest } from "@/lib/ai-auth";
import { sanitizePostalCode } from "@/lib/flipp";
import { buildRegularPriceTargets } from "@/lib/regular-prices";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateAiRequest(request, false, "Serveur maison");
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error, code: auth.code },
        { status: auth.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const postalCode = sanitizePostalCode(auth.profile.postalCode);
    const targets = buildRegularPriceTargets(auth.profile);

    return NextResponse.json(
      {
        ok: true,
        postalCode,
        targetCount: targets.length,
        targets,
        generatedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[API /regular-prices/targets]", error);
    return NextResponse.json(
      { error: "Impossible de charger la liste des produits à surveiller." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
