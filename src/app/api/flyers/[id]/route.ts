import { after, NextRequest, NextResponse } from "next/server";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import { displayedFlyerItems } from "@/lib/dedupe";
import { fetchFlyerDetailWithDetails, sanitizePostalCode } from "@/lib/flipp";
import { cacheHeadersFor, NO_STORE } from "@/lib/http-cache";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const flyerId = Number.parseInt(id, 10);
    if (!Number.isFinite(flyerId) || flyerId <= 0) {
      return NextResponse.json(
        { error: "Identifiant de circulaire invalide." },
        { status: 400, headers: { "Cache-Control": NO_STORE } }
      );
    }

    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));
    const detail = await fetchFlyerDetailWithDetails(flyerId, postalCode);
    // L'historique des prix s'enregistre après l'envoi de la réponse.
    after(() => recordPriceSnapshotsStore(detail.items, postalCode).catch(() => 0));

    return NextResponse.json(
      {
        ...detail,
        // Audit 16 déc. 2026 (5.B1) : même comptage que l'écran (dedupeFlyerItems +
        // collapsePriceVariants, via `displayedFlyerItems`) — avant, le brut gonflait le nombre
        // dès qu'un circulaire contenait un doublon ou une variante de prix.
        recordedCount: displayedFlyerItems(detail.items).length,
      },
      { headers: cacheHeadersFor(detail.complete) }
    );
  } catch (error) {
    console.error("[API /flyers/[id]]", error);
    return NextResponse.json(
      { error: "Impossible de charger les articles de ce circulaire." },
      { status: 502, headers: { "Cache-Control": NO_STORE } }
    );
  }
}
