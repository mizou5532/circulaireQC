import { keepStoredAiAccess, preserveLocalAiKey } from "./ai-key";
import { normalizeSearchText } from "./pricing";
import type { FavoriteProduct, UserProfileState } from "./types";

/**
 * Reconciles a single incoming FavoriteProduct against its existing server-side version
 * so user-chosen photos (`referenceImageLocked` + `photoUpdatedAt`) are NEVER accidentally wiped
 * by an older tab, another computer's stale localStorage, or a partial update.
 */
export function mergeFavoriteProductPreservingPhoto(
  existing: FavoriteProduct | undefined,
  incoming: FavoriteProduct
): FavoriteProduct {
  if (!existing) return incoming;

  const existingTs = existing.photoUpdatedAt ? Date.parse(existing.photoUpdatedAt) : 0;
  const incomingTs = incoming.photoUpdatedAt ? Date.parse(incoming.photoUpdatedAt) : 0;

  // Case 1: Incoming has an explicit newer (or equal) photoUpdatedAt timestamp -> honor incoming (including explicit reset to auto!)
  if (incoming.photoUpdatedAt && (!existing.photoUpdatedAt || incomingTs >= existingTs)) {
    return incoming;
  }

  // Case 2: Existing has a newer explicit photoUpdatedAt (e.g. set on Computer A yesterday),
  // while incoming comes from Computer B with an older or missing photoUpdatedAt -> preserve existing photo!
  if (existing.photoUpdatedAt && (!incoming.photoUpdatedAt || existingTs > incomingTs)) {
    return {
      ...incoming,
      referenceImageUrl: existing.referenceImageUrl ?? null,
      referenceImageLocked: existing.referenceImageLocked,
      autoImageUrl: existing.autoImageUrl ?? incoming.autoImageUrl ?? null,
      photoUpdatedAt: existing.photoUpdatedAt,
    };
  }

  // Case 3: Neither has photoUpdatedAt yet (legacy V4.1 rows), but existing has a non-null custom photo
  // while incoming lost it without an explicit reset timestamp -> preserve existing custom photo!
  if (
    existing.referenceImageUrl &&
    !incoming.referenceImageUrl &&
    incoming.referenceImageLocked !== false
  ) {
    return {
      ...incoming,
      referenceImageUrl: existing.referenceImageUrl,
      referenceImageLocked: existing.referenceImageLocked ?? true,
      autoImageUrl: existing.autoImageUrl ?? incoming.autoImageUrl ?? null,
    };
  }

  // Preserve cached autoImageUrl if incoming doesn't have one yet
  if (!incoming.autoImageUrl && existing.autoImageUrl) {
    return {
      ...incoming,
      autoImageUrl: existing.autoImageUrl,
    };
  }

  return incoming;
}

/**
 * Server-side & client-side safe reconciliation when saving/merging a synchronized profile:
 * 1. Rejects stale full-profile overwrites if `clientUpdatedAt` is older than `existing.updatedAt`
 *    UNLESS `forceOverwrite` is true (e.g. JSON backup restore).
 * 2. Even on valid newer writes, merges per-favorite `photoUpdatedAt` locks so a concurrent edit
 *    to shopping lists on Device B never wipes out custom photos set on Device A.
 */
export function reconcileProfileWrite(
  existing: UserProfileState | null,
  incoming: UserProfileState,
  options?: { clientUpdatedAt?: string | null; forceOverwrite?: boolean }
): UserProfileState {
  if (!existing || options?.forceOverwrite) {
    // Audit 11 déc. (B2) : une clé IA masquée ne remplace jamais la vraie clé enregistrée.
    return { ...incoming, aiAccess: keepStoredAiAccess(existing?.aiAccess, incoming.aiAccess) };
  }

  const existingTime = Date.parse(existing.updatedAt || "");
  const clientBaseTime = options?.clientUpdatedAt ? Date.parse(options.clientUpdatedAt) : NaN;

  // If the client's base state predates what's already stored in the cloud by > 2s,
  // keep existing cloud fields intact while ONLY applying strictly newer explicit photo locks!
  if (
    !Number.isNaN(existingTime) &&
    !Number.isNaN(clientBaseTime) &&
    clientBaseTime + 2000 < existingTime
  ) {
    const mergedFavs = (existing.favoriteProducts ?? []).map((ef) => {
      const match = (incoming.favoriteProducts ?? []).find(
        (inf) =>
          inf.id === ef.id ||
          normalizeSearchText(inf.label) === normalizeSearchText(ef.label)
      );
      if (!match || !match.photoUpdatedAt) return ef;
      const efPhotoTs = ef.photoUpdatedAt ? Date.parse(ef.photoUpdatedAt) : 0;
      const matchPhotoTs = Date.parse(match.photoUpdatedAt);
      if (!Number.isNaN(matchPhotoTs) && matchPhotoTs > efPhotoTs) {
        return {
          ...ef,
          referenceImageUrl: match.referenceImageUrl ?? null,
          referenceImageLocked: match.referenceImageLocked,
          autoImageUrl: match.autoImageUrl ?? ef.autoImageUrl ?? null,
          photoUpdatedAt: match.photoUpdatedAt,
        };
      }
      return ef;
    });
    return {
      ...existing,
      favoriteProducts: mergedFavs,
    };
  }

  // Normal write: preserve per-favorite locked photos whenever existing has a newer photoUpdatedAt
  const existingById = new Map<string, FavoriteProduct>();
  const existingByLabel = new Map<string, FavoriteProduct>();
  for (const ef of existing.favoriteProducts ?? []) {
    existingById.set(ef.id, ef);
    existingByLabel.set(normalizeSearchText(ef.label), ef);
  }

  const reconciledFavorites = (incoming.favoriteProducts ?? []).map((inf) => {
    const match =
      existingById.get(inf.id) ?? existingByLabel.get(normalizeSearchText(inf.label));
    return mergeFavoriteProductPreservingPhoto(match, inf);
  });

  return {
    ...incoming,
    aiAccess: keepStoredAiAccess(existing.aiAccess, incoming.aiAccess),
    favoriteProducts: reconciledFavorites,
  };
}

/**
 * Merges localStorage and cloud profiles during boot hydration so:
 * - Whichever profile has the newer `updatedAt` wins overall, AND
 * - Per-favorite custom photos (`photoUpdatedAt` / `referenceImageLocked`) from either side
 *   are deterministically preserved if strictly newer.
 */
export function mergeHydratedProfiles(
  local: UserProfileState,
  remote: UserProfileState
): UserProfileState {
  const localTime = Date.parse(local.updatedAt || "");
  const remoteTime = Date.parse(remote.updatedAt || "");
  const remoteWins =
    Number.isNaN(localTime) || (!Number.isNaN(remoteTime) && remoteTime >= localTime);

  const winner = remoteWins ? remote : local;
  const runnerUp = remoteWins ? local : remote;

  const runnerById = new Map<string, FavoriteProduct>();
  const runnerByLabel = new Map<string, FavoriteProduct>();
  for (const rf of runnerUp.favoriteProducts ?? []) {
    runnerById.set(rf.id, rf);
    runnerByLabel.set(normalizeSearchText(rf.label), rf);
  }

  const mergedFavorites = (winner.favoriteProducts ?? []).map((wf) => {
    const match =
      runnerById.get(wf.id) ?? runnerByLabel.get(normalizeSearchText(wf.label));
    return mergeFavoriteProductPreservingPhoto(match, wf);
  });

  // Audit 11 déc. (B2) : le serveur renvoie la clé IA masquée ; l'appareil garde sa clé complète.
  const withKey = preserveLocalAiKey(winner, local);
  return {
    ...withKey,
    syncLinkedAt: winner.syncLinkedAt ?? runnerUp.syncLinkedAt ?? null,
    favoriteProducts: mergedFavorites,
  };
}

/**
 * Audit déc. 2026 (PERF-9) : synchro famille plus légère.
 * - Sur « Ma liste » (là où on coche à deux en magasin), on vérifie toujours toutes les 6 s ;
 *   ailleurs, toutes les 30 s, et tout de suite quand on revient dans l'appli.
 * - Le serveur ne renvoie le profil complet que s'il a changé depuis la dernière version connue.
 */
export const FAMILY_SYNC_LIST_MS = 6000;
export const FAMILY_SYNC_IDLE_MS = 30000;

export function familySyncIntervalMs(activeTab: string): number {
  return activeTab === "liste" ? FAMILY_SYNC_LIST_MS : FAMILY_SYNC_IDLE_MS;
}

/** Vrai si le profil enregistré est plus récent que la version `since` que l'appareil connaît déjà. */
export function profileChangedSince(storedUpdatedAt: string | null | undefined, since: string | null | undefined): boolean {
  if (!since) return true;
  const known = Date.parse(since);
  const stored = Date.parse(storedUpdatedAt ?? "");
  if (!Number.isFinite(known) || !Number.isFinite(stored)) return true;
  return stored > known;
}
