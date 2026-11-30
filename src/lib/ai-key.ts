import type { AiAccessConfig } from "./types";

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
  if (typeof globalThis !== "undefined" && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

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
