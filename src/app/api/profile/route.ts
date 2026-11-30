import { NextRequest, NextResponse } from "next/server";
import { generateSyncCode, getUserProfile, upsertUserProfile } from "@/lib/db";
import type { UserProfileState } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json({
      syncCode: generateSyncCode(),
      exists: false,
    });
  }

  const profile = getUserProfile(code);
  if (!profile) {
    return NextResponse.json(
      { error: "Aucun profil trouvé pour ce code de synchro.", exists: false },
      { status: 404 }
    );
  }

  return NextResponse.json({ exists: true, profile });
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<UserProfileState>;
    const saved = upsertUserProfile({
      syncCode: body.syncCode || generateSyncCode(),
      postalCode: body.postalCode || "H2X1Y4",
      priceMatchStore: body.priceMatchStore || "Maxi",
      favoriteMerchants: body.favoriteMerchants ?? [],
      favoriteProducts: body.favoriteProducts ?? [],
      shoppingList: body.shoppingList ?? [],
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, profile: saved });
  } catch (error) {
    console.error("[API /profile PUT]", error);
    return NextResponse.json(
      { error: "Impossible de sauvegarder le profil synchronisé." },
      { status: 500 }
    );
  }
}
