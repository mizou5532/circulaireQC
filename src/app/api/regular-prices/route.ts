import { NextRequest, NextResponse } from "next/server";
import { authenticateAiRequest } from "@/lib/ai-auth";
import { sanitizePostalCode } from "@/lib/flipp";
import { validateRegularPriceObservations } from "@/lib/regular-prices";
import {
  getRegularPriceStatsStore,
  recordRegularPriceSnapshotsStore,
} from "@/lib/storage";
import { getIsoWeekKey } from "@/lib/week-key";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const stats = await getRegularPriceStatsStore();
    return NextResponse.json(
      { ok: true, ...stats },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[API GET /regular-prices]", error);
    return NextResponse.json(
      { error: "Impossible de lire l'état des prix réguliers." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateAiRequest(request, true, "Serveur maison");
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error, code: auth.code },
        { status: auth.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      observations?: unknown;
      postalCode?: string;
    } | null;

    if (!body || !Array.isArray(body.observations)) {
      return NextResponse.json(
        { error: "Corps JSON invalide : tableau « observations » requis." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { valid, rejected } = validateRegularPriceObservations(body.observations);
    if (valid.length === 0) {
      return NextResponse.json(
        {
          error: "Aucune observation de prix régulier valide dans ce lot.",
          rejectedCount: rejected.length,
          rejected: rejected.slice(0, 10),
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const postalCode = sanitizePostalCode(body.postalCode || auth.profile.postalCode);
    const recordedCount = await recordRegularPriceSnapshotsStore(valid, postalCode);
    const stats = await getRegularPriceStatsStore();

    return NextResponse.json(
      {
        ok: true,
        postalCode,
        recordedCount,
        rejectedCount: rejected.length,
        rejected: rejected.slice(0, 10),
        weekKey: getIsoWeekKey(null),
        stats,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[API POST /regular-prices]", error);
    return NextResponse.json(
      { error: "Erreur lors de l'enregistrement des prix réguliers." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
