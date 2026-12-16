import { NextRequest, NextResponse } from "next/server";
import {
  generateSyncCode,
  getStorageBackend,
  getUserProfileStore,
  upsertUserProfileStore,
} from "@/lib/storage";
import type { UserProfileState } from "@/lib/types";
import { profileChangedSince } from "@/lib/profile-sync";
import {
  evaluateProfilePutAuthorization,
  isValidSyncCodeFormat,
  redactProfileForClient,
} from "@/lib/ai-key";
import { clientKeyFromRequest, isRateLimited, recordFailure } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function tooManyAttempts() {
  return NextResponse.json(
    { error: "Trop d'essais. Réessaie dans quelques minutes.", exists: false },
    { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "900" } }
  );
}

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
  // Audit 16 déc. (4.A4) : blocage aussi par CODE ciblé (une attaque distribuée sur un
  // même code est freinée même si les IP tournent).
  const who = clientKeyFromRequest(request);
  if (isRateLimited("profile-miss", who) || isRateLimited("profile-target", code)) {
    return tooManyAttempts();
  }

  const profile = await getUserProfileStore(code);
  if (!profile) {
    recordFailure("profile-miss", who);
    recordFailure("profile-target", code);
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

/**
 * Preuve d'écriture (audit 16 déc., 3.1) : la clé IA actuelle complète, reçue par en-tête
 * (`X-Profile-Proof`, `X-API-Key` ou `Authorization: Bearer`) ou, pour une rotation,
 * l'ancienne clé dans le corps (`previousAiKey`). Jamais le code de synchro seul.
 */
function extractProfileProof(request: NextRequest, body: { previousAiKey?: unknown }): string | null {
  const headerProof =
    request.headers.get("x-profile-proof") ??
    request.headers.get("x-api-key") ??
    request.headers.get("x-circulaireqc-key");
  if (headerProof?.trim()) return headerProof.trim();
  const auth = request.headers.get("authorization");
  if (auth) {
    const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (bearer?.[1]?.trim()) return bearer[1].trim();
  }
  if (typeof body.previousAiKey === "string" && body.previousAiKey.trim()) {
    return body.previousAiKey.trim();
  }
  return null;
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<UserProfileState> & {
      clientUpdatedAt?: string | null;
      forceOverwrite?: boolean;
      previousAiKey?: string | null;
    };

    // Audit 16 déc. (4.A4) : la limite s'applique aussi à l'écriture, par IP et par code ciblé.
    const who = clientKeyFromRequest(request);
    const rawCode = typeof body.syncCode === "string" ? body.syncCode.trim().toUpperCase() : "";
    if (isRateLimited("profile-miss", who) || (rawCode && isRateLimited("profile-target", rawCode))) {
      return tooManyAttempts();
    }

    // Audit 16 déc. (3.1) : le format du code est validé — plus de profils squattés sous des
    // codes arbitraires/prévisibles. Sans code : création d'un nouveau profil (code généré).
    if (rawCode && !isValidSyncCodeFormat(rawCode)) {
      return NextResponse.json(
        { error: "Format de code de synchro invalide (attendu : QC-XXXX-XXXX)." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Audit 16 déc. (3.1 — CRITIQUE) : écrire sur un profil existant exige une preuve
    // distincte de l'identifiant (clé IA actuelle ; ancienne clé pour une rotation).
    if (rawCode) {
      const existing = await getUserProfileStore(rawCode);
      const verdict = evaluateProfilePutAuthorization({
        existing,
        incomingAiKey: body.aiAccess?.apiKey ?? null,
        proofKey: extractProfileProof(request, body),
      });
      if (!verdict.allowed) {
        recordFailure("profile-miss", who);
        recordFailure("profile-target", rawCode);
        return NextResponse.json(
          { error: verdict.error },
          { status: verdict.status, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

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
