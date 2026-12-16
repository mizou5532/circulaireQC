import { after, NextRequest, NextResponse } from "next/server";
import { singleFlight } from "@/lib/async-tools";
import { sanitizePostalCode } from "@/lib/flipp";
import { cacheHeadersFor } from "@/lib/http-cache";
import { runSearch } from "@/lib/search-runner";
import { recordPriceSnapshotsStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const label = (request.nextUrl.searchParams.get("label") ?? "").trim();
    const broad = request.nextUrl.searchParams.get("broad") === "1";
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q && !label) {
      return NextResponse.json({
        query: "",
        postalCode,
        items: [],
        complete: true,
        incompleteCount: 0,
        truncated: null,
      });
    }

    // Deux visiteurs qui cherchent la même chose en même temps partagent le même calcul.
    const payload = await singleFlight(
      `search:${postalCode}:${broad ? "broad" : "single"}:${q.toLowerCase()}:${label.toLowerCase()}`,
      () => runSearch(q, label, broad, postalCode)
    );

    if (payload.items.length > 0) {
      // L'historique des prix s'enregistre APRÈS l'envoi de la réponse (n'allonge plus l'attente).
      after(() => recordPriceSnapshotsStore(payload.items, postalCode).catch(() => 0));
    }

    return NextResponse.json(payload, { headers: cacheHeadersFor(payload.complete) });
  } catch (error) {
    console.error("[API /search]", error);
    return NextResponse.json(
      { error: "Erreur lors de la recherche multi-magasins." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
