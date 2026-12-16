import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractAgentNameFromRequest,
  extractAiTokenFromRequest,
  verifyAiKeyAgainstProfile,
} from "../ai-auth";
import {
  createDefaultAiAccess,
  generateAiApiKey,
  isValidAiApiKeyFormat,
  maskAiApiKey,
  parseSyncCodeFromApiKey,
} from "../ai-key";
import type { UserProfileState } from "../types";

function makeProfile(syncCode = "QC-AB12-CD34"): UserProfileState {
  return {
    syncCode,
    postalCode: "H2X1Y4",
    priceMatchStore: "Maxi",
    loyaltyCards: ["pc_optimum", "scene_plus", "moi"],
    halalPreference: false,
    weeklyBudgetTarget: 150,
    familySyncEnabled: true,
    aiAccess: createDefaultAiAccess(syncCode, { enabled: true, allowWrite: true }),
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    staples: [],
    budgetHistory: [],
    updatedAt: new Date().toISOString(),
  };
}

describe("ai-key & ai-auth (per-profile secure AI access)", () => {
  it("generates strong API keys embedding canonical syncCode and round-trips cleanly", () => {
    const key = generateAiApiKey("QC-A7K2-9P4M");
    assert.ok(key.startsWith("cqc_QCA7K29P4M_"), `unexpected prefix: ${key}`);
    assert.equal(key.length, "cqc_QCA7K29P4M_".length + 32);
    assert.equal(isValidAiApiKeyFormat(key), true);
    assert.equal(parseSyncCodeFromApiKey(key), "QC-A7K2-9P4M");

    const masked = maskAiApiKey(key);
    assert.ok(masked.includes("QCA7K29P4M"));
    assert.ok(masked.includes("••••"));
    assert.ok(masked.endsWith(key.slice(-4)));
  });

  it("rejects malformed keys when parsing syncCode", () => {
    assert.equal(parseSyncCodeFromApiKey("not-a-key"), null);
    assert.equal(parseSyncCodeFromApiKey("cqc_SHORT_123"), null);
    assert.equal(isValidAiApiKeyFormat(""), false);
  });

  it("extracts tokens from Authorization Bearer and X-API-Key headers only (4.A3: query params refused)", () => {
    const key = generateAiApiKey("QC-1111-2222");

    const reqBearer = new Request("https://circulaire-qc.vercel.app/api/mcp", {
      headers: { Authorization: `Bearer ${key}`, "X-Agent-Name": "Claude Desktop" },
    });
    assert.equal(extractAiTokenFromRequest(reqBearer), key);
    assert.equal(extractAgentNameFromRequest(reqBearer), "Claude Desktop");

    const reqHeader = new Request("https://circulaire-qc.vercel.app/api/ai/execute", {
      headers: { "X-API-Key": key },
    });
    assert.equal(extractAiTokenFromRequest(reqHeader), key);

    // Audit 16 déc. (4.A3) : une clé en paramètre d'URL n'est plus acceptée.
    const reqQuery = new Request(
      `https://circulaire-qc.vercel.app/api/mcp?apiKey=${encodeURIComponent(key)}`
    );
    assert.equal(extractAiTokenFromRequest(reqQuery), null);
    const reqToken = new Request(
      `https://circulaire-qc.vercel.app/api/mcp?token=${encodeURIComponent(key)}`
    );
    assert.equal(extractAiTokenFromRequest(reqToken), null);
  });

  it("enforces enabled flag, constant-time key match, and read-only vs write permissions", () => {
    const profile = makeProfile("QC-TEST-9999");
    const validKey = profile.aiAccess!.apiKey;

    // 1. Valid key with read+write allowed
    const okWrite = verifyAiKeyAgainstProfile({
      token: validKey,
      profile,
      requiresWrite: true,
      agentName: "Cursor",
    });
    assert.equal(okWrite.ok, true);
    if (okWrite.ok) {
      assert.equal(okWrite.profile.syncCode, "QC-TEST-9999");
      assert.equal(okWrite.agentName, "Cursor");
    }

    // 2. Wrong secret rejected (401)
    const wrongKey = generateAiApiKey("QC-TEST-9999");
    const badKey = verifyAiKeyAgainstProfile({
      token: wrongKey,
      profile,
      requiresWrite: false,
    });
    assert.equal(badKey.ok, false);
    if (!badKey.ok) {
      assert.equal(badKey.status, 401);
      assert.equal(badKey.code, "invalid_key");
    }

    // 3. Read-only mode permits read tools, forbids write tools (403)
    const readOnlyProfile: UserProfileState = {
      ...profile,
      aiAccess: { ...profile.aiAccess!, allowWrite: false },
    };
    const okRead = verifyAiKeyAgainstProfile({
      token: validKey,
      profile: readOnlyProfile,
      requiresWrite: false,
    });
    assert.equal(okRead.ok, true);

    const forbiddenWrite = verifyAiKeyAgainstProfile({
      token: validKey,
      profile: readOnlyProfile,
      requiresWrite: true,
    });
    assert.equal(forbiddenWrite.ok, false);
    if (!forbiddenWrite.ok) {
      assert.equal(forbiddenWrite.status, 403);
      assert.equal(forbiddenWrite.code, "write_forbidden");
    }

    // 4. Disabled access rejects all calls (403)
    const disabledProfile: UserProfileState = {
      ...profile,
      aiAccess: { ...profile.aiAccess!, enabled: false },
    };
    const disabled = verifyAiKeyAgainstProfile({
      token: validKey,
      profile: disabledProfile,
      requiresWrite: false,
    });
    assert.equal(disabled.ok, false);
    if (!disabled.ok) {
      assert.equal(disabled.status, 403);
      assert.equal(disabled.code, "access_disabled");
    }
  });
});
