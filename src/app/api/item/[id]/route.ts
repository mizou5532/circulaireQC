import { NextRequest, NextResponse } from "next/server";
import { fetchItemDetail, sanitizePostalCode } from "@/lib/flipp";
import { publicCacheControl, NO_STORE } from "@/lib/http-cache";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const itemId = Number.parseInt(id, 10);
    if (!Number.isFinite(itemId) || itemId <= 0) {
      return NextResponse.json({ error: "Identifiant d'article invalide." }, { status: 400 });
    }

    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));
    const detail = await fetchItemDetail(itemId, postalCode);
    if (!detail) {
      return NextResponse.json({ error: "Article introuvable." }, { status: 404 });
    }

    return NextResponse.json(
      { item: detail },
      { headers: { "Cache-Control": publicCacheControl({ sMaxAge: 900 }) } }
    );
  } catch (error) {
    console.error("[API /item/[id]]", error);
    return NextResponse.json(
      { error: "Impossible de charger le détail de cet article." },
      { status: 502, headers: { "Cache-Control": NO_STORE } }
    );
  }
}
