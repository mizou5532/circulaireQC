import { NextRequest, NextResponse } from "next/server";
import {
  generateSyncCode,
  getStorageBackend,
  getUserProfileStore,
  upsertUserProfileStore,
} from "@/lib/storage";
import type { UserProfileState } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json({
      syncCode: generateSyncCode(),
      exists: false,
      backend: getStorageBackend(),
    });
  }

  const profile = await getUserProfileStore(code);
  if (!profile) {
    return NextResponse.json(
      {
        error: "Aucun profil trouvé pour ce code de synchro.",
        exists: false,
        backend: getStorageBackend(),
      },
      { status: 404 }
    );
  }

  return NextResponse.json({ exists: true, profile, backend: getStorageBackend() });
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

    return NextResponse.json({ ok: true, profile: saved, backend: getStorageBackend() });
  } catch (error) {
    console.error("[API /profile PUT]", error);
    return NextResponse.json(
      { error: "Impossible de sauvegarder le profil synchronisé." },
      { status: 500 }
    );
  }
}
