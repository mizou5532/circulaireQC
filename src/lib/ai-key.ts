import type { AiAccessConfig, UserProfileState } from "./types";

/**
 * Generates a cryptographically strong per-profile AI API key embedding the user's
 * canonical syncCode so server lookups stay O(1) without scanning all profiles.
 *
 * Format: cqc_<SYNC_CLEAN>_<32_hex_chars>
 * Example: cqc_QCA7K29P4M_4e8f9a1c3d2b7e6f0a5c8d9e1f2a3b4c
 *
 * Uses Web Crypto (`globalThis.crypto.getRandomValues`), safe in both Browser and Node.js 22+.
 */
export function generateAiApiKey(syncCode: string): string {
  const cleanSync = syncCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const syncPart = cleanSync.length >= 6 ? cleanSync : `QC${cleanSync || "00000000"}`;

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  const secretHex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `cqc_${syncPart}_${secretHex}`;
}

export function createDefaultAiAccess(
  syncCode: string,
  options?: { enabled?: boolean; allowWrite?: boolean }
): AiAccessConfig {
  return {
    enabled: options?.enabled ?? true,
    allowWrite: options?.allowWrite ?? true,
    apiKey: generateAiApiKey(syncCode),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    lastAgentName: null,
  };
}

/**
 * Extracts the canonical sync code (`QC-XXXX-XXXX`) from an API key.
 * Returns null if the token does not match the expected CirculaireQC key format.
 */
export function parseSyncCodeFromApiKey(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  const match = /^cqc_([A-Z0-9]{6,16})_([a-f0-9]{24,64})$/i.exec(trimmed);
  if (!match) return null;

  const rawSync = match[1].toUpperCase();
  if (rawSync.startsWith("QC") && rawSync.length === 10) {
    return `QC-${rawSync.slice(2, 6)}-${rawSync.slice(6, 10)}`;
  }
  return rawSync;
}

export function isValidAiApiKeyFormat(apiKey: string): boolean {
  return parseSyncCodeFromApiKey(apiKey) !== null;
}

/**
 * Masks the secret portion of an API key for safe display in UI.
 */
export function maskAiApiKey(apiKey: string): string {
  const parts = apiKey.trim().split("_");
  if (parts.length !== 3) return "cqc_••••••••••••";
  const secret = parts[2];
  const tail = secret.slice(-4);
  return `${parts[0]}_${parts[1]}_${"•".repeat(16)}${tail}`;
}

/** Vrai si la clé reçue est la version masquée (« •••• ») envoyée aux appareils. */
export function isMaskedAiApiKey(apiKey: string | null | undefined): boolean {
  return typeof apiKey === "string" && apiKey.includes("•");
}

/**
 * Audit 11 déc. (B2) : le profil renvoyé par GET /api/profile ne contient plus la clé IA complète.
 * Seul l'appareil qui a créé la clé la garde en entier ; les autres voient la version masquée.
 */
export function redactProfileForClient<T extends Pick<UserProfileState, "aiAccess">>(profile: T): T {
  const ai = profile.aiAccess;
  if (!ai?.apiKey || isMaskedAiApiKey(ai.apiKey)) return profile;
  return { ...profile, aiAccess: { ...ai, apiKey: maskAiApiKey(ai.apiKey) } };
}

/**
 * Audit 11 déc. (B2) : à l'écriture, une clé masquée ou absente ne remplace jamais la vraie clé
 * déjà enregistrée. Une nouvelle clé complète (régénérée dans Réglages) est acceptée.
 *
 * Audit 16 déc. (3.1) : si l'appelant fournit une preuve (`proofKey`, 3e paramètre — la route
 * PUT /api/profile la fournit toujours, possiblement `null`), une ROTATION (nouvelle clé
 * complète différente de l'ancienne) n'est acceptée que si la preuve est l'ANCIENNE clé
 * complète. Sans ce paramètre (appelants internes déjà authentifiés, ex. outils IA via
 * profile-sync), le comportement historique est conservé.
 */
export function keepStoredAiAccess(
  existing: AiAccessConfig | undefined,
  incoming: AiAccessConfig | undefined,
  proofKey?: string | null
): AiAccessConfig | undefined {
  if (!incoming) return existing;
  if (!existing?.apiKey) {
    return isMaskedAiApiKey(incoming.apiKey) ? { ...incoming, apiKey: "" } : incoming;
  }
  if (!incoming.apiKey || isMaskedAiApiKey(incoming.apiKey)) {
    return { ...incoming, apiKey: existing.apiKey };
  }
  if (incoming.apiKey !== existing.apiKey && proofKey !== undefined && proofKey !== existing.apiKey) {
    // Rotation sans preuve de l'ancienne clé : on garde l'ancienne clé.
    return { ...incoming, apiKey: existing.apiKey };
  }
  return incoming;
}

/**
 * Format officiel d'un code de synchro : `QC-XXXX-XXXX`.
 * Structure seulement (alphabet complet A-Z0-9) : les codes générés n'utilisent ni I/O/0/1,
 * mais on n'exclut aucun caractère pour ne jamais verrouiller un profil hérité légitime —
 * le but est d'empêcher les codes arbitraires/prévisibles (squattage), pas de filtrer
 * l'alphabet du générateur.
 */
export function isValidSyncCodeFormat(code: string | null | undefined): boolean {
  if (typeof code !== "string") return false;
  return /^QC-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code.trim().toUpperCase());
}

export type ProfilePutAuthorization =
  | { allowed: true; kind: "create" | "bootstrap" | "owner" | "rotation" }
  | { allowed: false; status: 401 | 403; error: string };

/**
 * Audit 16 déc. (3.1 — CRITIQUE) : autorisation d'un PUT /api/profile.
 *
 * Le code de synchro est un IDENTIFIANT partagé (~40 bits, dicté pour lier un appareil),
 * pas une preuve. Pour écrire sur un profil existant qui possède une clé IA complète,
 * il faut une preuve distincte : la clé IA ACTUELLE complète, fournie en en-tête
 * (Authorization Bearer / X-API-Key / X-Profile-Proof) ou, pour une rotation, l'ANCIENNE
 * clé (en-tête ou champ `previousAiKey` du corps).
 *
 * - Profil inexistant : création autorisée (rien à prendre en otage).
 * - Profil sans clé IA stockée : amorçage autorisé (aucun accès IA à détourner) ;
 *   la route applique quand même sa limite de débit.
 * - Clé entrante absente/masquée/identique : autorisé seulement avec la preuve (clé actuelle).
 * - Nouvelle clé complète différente (rotation) : autorisé seulement avec l'ancienne clé
 *   comme preuve, sinon 403.
 */
export function evaluateProfilePutAuthorization(params: {
  existing: Pick<UserProfileState, "aiAccess"> | null | undefined;
  incomingAiKey?: string | null;
  proofKey?: string | null;
}): ProfilePutAuthorization {
  const storedKey = params.existing?.aiAccess?.apiKey?.trim() ?? "";
  if (!params.existing) return { allowed: true, kind: "create" };
  if (!storedKey || isMaskedAiApiKey(storedKey)) return { allowed: true, kind: "bootstrap" };

  const proof = (params.proofKey ?? "").trim();
  const incoming = (params.incomingAiKey ?? "").trim();
  const hasProof = proof.length > 0 && proof === storedKey;

  if (incoming && !isMaskedAiApiKey(incoming) && incoming !== storedKey) {
    // Rotation de la clé IA.
    if (hasProof) return { allowed: true, kind: "rotation" };
    return {
      allowed: false,
      status: 403,
      error:
        "Rotation de la clé IA refusée : fournis l'ancienne clé (en-tête X-Profile-Proof ou champ previousAiKey) pour la remplacer.",
    };
  }

  if (hasProof || incoming === storedKey) return { allowed: true, kind: "owner" };
  return {
    allowed: false,
    status: 401,
    error:
      "Écriture du profil refusée : la clé IA actuelle est requise comme preuve (en-tête X-Profile-Proof, X-API-Key ou Authorization: Bearer). Le code de synchro seul ne suffit pas.",
  };
}

/**
 * Côté appareil : si le serveur renvoie la clé masquée et que l'appareil a déjà la même clé en
 * entier, on garde la clé complète locale (pour pouvoir la copier dans Réglages).
 */
export function preserveLocalAiKey<T extends Pick<UserProfileState, "aiAccess">>(
  remote: T,
  local: Pick<UserProfileState, "aiAccess"> | null | undefined
): T {
  const r = remote.aiAccess;
  const l = local?.aiAccess;
  if (!r?.apiKey || !isMaskedAiApiKey(r.apiKey)) return remote;
  if (!l?.apiKey || isMaskedAiApiKey(l.apiKey)) return remote;
  if (maskAiApiKey(l.apiKey) !== r.apiKey) return remote;
  return { ...remote, aiAccess: { ...r, apiKey: l.apiKey } };
}

const SYNC_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Audit 11 déc. (B2) : code de synchro tiré au hasard de façon sûre (Web Crypto), plus Math.random.
 * 32 caractères possibles : l'octet modulo 32 ne crée aucun biais.
 */
export function generateSecureSyncCode(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => SYNC_CODE_CHARS[b % SYNC_CODE_CHARS.length]).join("");
  return `QC-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}
