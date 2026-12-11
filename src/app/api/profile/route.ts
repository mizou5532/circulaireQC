import { NextRequest, NextResponse } from "next/server";
import {
  generateSyncCode,
  getStorageBackend,
  getUserProfileStore,
  upsertUserProfileStore,
} from "@/lib/storage";
import type { UserProfileState } from "@/lib/types";
import { profileChangedSince } from "@/lib/profile-sync";
import { redactProfileForClient } from "@/lib/ai-key";
import { clientKeyFromRequest, isRateLimited, recordFailure } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json({
      syncCode: generateSyncCode(),
      exists: false,
      backend: getStorageBackend(),
    }, { headers: { "Cache-Control": "no-store" } });
  }

  // Audit 11 déc. (B2) : on freine quiconque essaie des codes au hasard.
  const who = clientKeyFromRequest(request);
  if (isRateLimited("profile-miss", who)) {
    return NextResponse.json(
      { error: "Trop d'essais. Réessaie dans quelques minutes.", exists: false },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "900" } }
    );
  }

  const profile = await getUserProfileStore(code);
  if (!profile) {
    recordFailure("profile-miss", who);
    return NextResponse.json(
      {
        error: "Aucun profil trouvé pour ce code de synchro.",
        exists: false,
        backend: getStorageBackend(),
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Audit déc. 2026 (PERF-9) : l'appareil dit quelle version il a déjà ; si rien n'a changé, on
  // répond en quelques octets au lieu de renvoyer tout le profil.
  const since = request.nextUrl.searchParams.get("since");
  if (since && !profileChangedSince(profile.updatedAt, since)) {
    return NextResponse.json(
      { exists: true, unchanged: true, updatedAt: profile.updatedAt, backend: getStorageBackend() },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { exists: true, profile: redactProfileForClient(profile), backend: getStorageBackend() },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<UserProfileState> & {
      clientUpdatedAt?: string | null;
      forceOverwrite?: boolean;
    };
    const clientUpdatedAt =
      typeof body.clientUpdatedAt === "string"
        ? body.clientUpdatedAt
        : typeof body.updatedAt === "string"
          ? body.updatedAt
          : null;
    const forceOverwrite =
      Boolean(body.forceOverwrite) || request.nextUrl.searchParams.get("force") === "1";

    const saved = await upsertUserProfileStore(
      {
        syncCode: body.syncCode || generateSyncCode(),
        postalCode: body.postalCode || "H2X1Y4",
        priceMatchStore: body.priceMatchStore || "Maxi",
        loyaltyCards: body.loyaltyCards ?? [],
        loyaltyWallet: body.loyaltyWallet ?? [],
        customAisleOrder: body.customAisleOrder,
        aisleOrderByStore: body.aisleOrderByStore,
        halalPreference: Boolean(body.halalPreference),
        weeklyBudgetTarget: Number(body.weeklyBudgetTarget ?? 150),
        familySyncEnabled: body.familySyncEnabled ?? true,
        analyticsViewStyle: body.analyticsViewStyle ?? "courbe",
        appearance: body.appearance,
        aiAccess: body.aiAccess,
        syncLinkedAt: typeof body.syncLinkedAt === "string" ? body.syncLinkedAt : null,
        customStoreFilters: body.customStoreFilters ?? [],
        favoriteMerchants: body.favoriteMerchants ?? [],
        favoriteProducts: body.favoriteProducts ?? [],
        shoppingList: body.shoppingList ?? [],
        shoppingLists: body.shoppingLists,
        activeListId: body.activeListId,
        staples: body.staples ?? [],
        budgetHistory: body.budgetHistory ?? [],
        updatedAt: new Date().toISOString(),
      },
      { clientUpdatedAt, forceOverwrite }
    );

    return NextResponse.json({
      ok: true,
      profile: redactProfileForClient(saved),
      backend: getStorageBackend(),
    });
  } catch (error) {
    console.error("[API /profile PUT]", error);
    return NextResponse.json(
      { error: "Impossible de sauvegarder le profil synchronisé." },
      { status: 500 }
    );
  }
}
