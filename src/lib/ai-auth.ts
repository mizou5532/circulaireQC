import { timingSafeEqual } from "node:crypto";
import { parseSyncCodeFromApiKey } from "./ai-key";
import { getUserProfileStore } from "./storage";
import type { UserProfileState } from "./types";

export interface AiAuthSuccess {
  ok: true;
  profile: UserProfileState;
  agentName: string;
}

export interface AiAuthFailure {
  ok: false;
  status: 401 | 403;
  error: string;
  code:
    | "missing_token"
    | "invalid_format"
    | "profile_not_found"
    | "access_disabled"
    | "invalid_key"
    | "write_forbidden";
}

export type AiAuthResult = AiAuthSuccess | AiAuthFailure;

export function extractAiTokenFromRequest(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth) {
    const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (bearer && bearer[1]?.trim()) {
      return bearer[1].trim();
    }
  }

  const headerKey = request.headers.get("x-api-key") ?? request.headers.get("x-circulaireqc-key");
  if (headerKey?.trim()) {
    return headerKey.trim();
  }

  // Audit 16 déc. (4.A3) : la clé n'est PLUS acceptée en paramètre d'URL (?apiKey= / ?token=).
  // Une clé dans une URL finit dans les journaux d'accès, l'historique du navigateur, les
  // en-têtes Referer et les clés de cache du service worker. En-têtes uniquement.
  return null;
}

export function extractAgentNameFromRequest(request: Request, fallback = "Agent IA"): string {
  const explicit =
    request.headers.get("x-agent-name") ??
    request.headers.get("x-mcp-client") ??
    request.headers.get("user-agent");
  if (!explicit) return fallback;
  const cleaned = explicit.trim().slice(0, 64);
  return cleaned || fallback;
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Pure verification of an API key against a loaded UserProfileState.
 * Exported separately so unit tests can exercise every auth branch deterministically.
 */
export function verifyAiKeyAgainstProfile(params: {
  token: string | null;
  profile: UserProfileState | null;
  requiresWrite: boolean;
  agentName?: string;
}): AiAuthResult {
  if (!params.token) {
    return {
      ok: false,
      status: 401,
      code: "missing_token",
      error:
        "Clé API IA manquante. Passe Authorization: Bearer <ta_clé> ou X-API-Key: <ta_clé> (générable dans CirculaireQC → Réglages → Connexion IA).",
    };
  }

  const syncCode = parseSyncCodeFromApiKey(params.token);
  if (!syncCode) {
    return {
      ok: false,
      status: 401,
      code: "invalid_format",
      error:
        "Format de clé API invalide. Attendu : cqc_<CODE_SYNCHRO>_<secret> (copie la clé depuis Réglages → Connexion IA).",
    };
  }

  if (!params.profile) {
    return {
      ok: false,
      status: 401,
      code: "profile_not_found",
      error:
        "Aucun profil synchronisé trouvé pour cette clé. Ouvre CirculaireQC et active la Connexion IA dans Réglages.",
    };
  }

  const cfg = params.profile.aiAccess;
  if (!cfg || !cfg.apiKey) {
    return {
      ok: false,
      status: 403,
      code: "access_disabled",
      error: "L'accès IA n'est pas encore activé pour ce profil CirculaireQC.",
    };
  }

  if (!safeEqualStrings(params.token.trim(), cfg.apiKey.trim())) {
    return {
      ok: false,
      status: 401,
      code: "invalid_key",
      error: "Clé API invalide ou révoquée. Vérifie ta clé active dans Réglages → Connexion IA.",
    };
  }

  if (!cfg.enabled) {
    return {
      ok: false,
      status: 403,
      code: "access_disabled",
      error: "L'accès IA est actuellement désactivé dans Réglages → Connexion IA.",
    };
  }

  if (params.requiresWrite && !cfg.allowWrite) {
    return {
      ok: false,
      status: 403,
      code: "write_forbidden",
      error:
        "Cet accès IA est en mode lecture seule. Active « Autoriser les modifications » dans Réglages → Connexion IA pour créer ou modifier des listes et favoris.",
    };
  }

  return {
    ok: true,
    profile: params.profile,
    agentName: params.agentName || "Agent IA",
  };
}

/**
 * Full server-side request authentication against Supabase / SQLite profile store.
 */
export async function authenticateAiRequest(
  request: Request,
  requiresWrite: boolean,
  explicitAgentName?: string
): Promise<AiAuthResult> {
  const token = extractAiTokenFromRequest(request);
  const agentName = explicitAgentName || extractAgentNameFromRequest(request);

  if (!token) {
    return verifyAiKeyAgainstProfile({ token: null, profile: null, requiresWrite, agentName });
  }

  const syncCode = parseSyncCodeFromApiKey(token);
  if (!syncCode) {
    return verifyAiKeyAgainstProfile({ token, profile: null, requiresWrite, agentName });
  }

  const profile = await getUserProfileStore(syncCode);
  return verifyAiKeyAgainstProfile({ token, profile, requiresWrite, agentName });
}
