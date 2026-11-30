import { NextRequest, NextResponse } from "next/server";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import { fetchFlyerDetail, sanitizePostalCode } from "@/lib/flipp";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const flyerId = Number.parseInt(id, 10);
    if (!Number.isFinite(flyerId) || flyerId <= 0) {
      return NextResponse.json({ error: "Identifiant de circulaire invalide." }, { status: 400 });
    }

    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));
    const detail = await fetchFlyerDetail(flyerId, postalCode);
    const recordedCount = await recordPriceSnapshotsStore(detail.items, postalCode);

    return NextResponse.json({
      ...detail,
      recordedCount,
    });
  } catch (error) {
    console.error("[API /flyers/[id]]", error);
    return NextResponse.json(
      { error: "Impossible de charger les articles de ce circulaire." },
      { status: 502 }
    );
  }
}
