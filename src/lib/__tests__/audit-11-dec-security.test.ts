import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  generateAiApiKey,
  generateSecureSyncCode,
  isMaskedAiApiKey,
  keepStoredAiAccess,
  maskAiApiKey,
  preserveLocalAiKey,
  redactProfileForClient,
} from "../ai-key";
import { reconcileProfileWrite } from "../profile-sync";
import { isRateLimited, recordFailure, resetRateLimits } from "../rate-limit";
import type { AiAccessConfig, UserProfileState } from "../types";

const ai = (apiKey: string): AiAccessConfig => ({
  enabled: true,
  allowWrite: false,
  apiKey,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastUsedAt: null,
  lastAgentName: null,
});

describe("Audit 11 déc. — B2 : code de synchro et clé IA", () => {
  it("génère des codes au bon format, tirés au hasard de façon sûre", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateSecureSyncCode();
      assert.match(c, /^QC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      codes.add(c);
    }
    assert.equal(codes.size, 200);
  });

  it("masque la clé IA dans le profil renvoyé aux appareils", () => {
    const key = generateAiApiKey("QC-ABCD-EFGH");
    const out = redactProfileForClient({ aiAccess: ai(key) });
    assert.notEqual(out.aiAccess?.apiKey, key);
    assert.ok(isMaskedAiApiKey(out.aiAccess?.apiKey));
    assert.ok(!out.aiAccess?.apiKey.includes(key.split("_")[2].slice(0, 20)));
  });

  it("une clé masquée ou absente ne remplace jamais la vraie clé enregistrée", () => {
    const key = generateAiApiKey("QC-ABCD-EFGH");
    const kept = keepStoredAiAccess(ai(key), ai(maskAiApiKey(key)));
    assert.equal(kept?.apiKey, key);
    assert.equal(keepStoredAiAccess(ai(key), undefined)?.apiKey, key);
    const fresh = generateAiApiKey("QC-ABCD-EFGH");
    assert.equal(keepStoredAiAccess(ai(key), ai(fresh))?.apiKey, fresh);
  });

  it("l'écriture du profil garde la clé complète quand l'appareil renvoie la version masquée", () => {
    const key = generateAiApiKey("QC-ABCD-EFGH");
    const base = { syncCode: "QC-ABCD-EFGH", updatedAt: "2026-12-10T00:00:00.000Z" } as UserProfileState;
    const saved = reconcileProfileWrite(
      { ...base, aiAccess: ai(key) },
      { ...base, aiAccess: ai(maskAiApiKey(key)), updatedAt: "2026-12-11T00:00:00.000Z" },
      { clientUpdatedAt: "2026-12-10T00:00:00.000Z" }
    );
    assert.equal(saved.aiAccess?.apiKey, key);
  });

  it("l'appareil qui a créé la clé la garde en entier après une synchro", () => {
    const key = generateAiApiKey("QC-ABCD-EFGH");
    const remote = { aiAccess: ai(maskAiApiKey(key)) };
    assert.equal(preserveLocalAiKey(remote, { aiAccess: ai(key) }).aiAccess?.apiKey, key);
    const other = generateAiApiKey("QC-ABCD-EFGH");
    assert.notEqual(preserveLocalAiKey(remote, { aiAccess: ai(other) }).aiAccess?.apiKey, other);
  });

  it("freine les essais de codes répétés", () => {
    resetRateLimits();
    const t = 1_000_000;
    for (let i = 0; i < 29; i++) recordFailure("profile-miss", "1.2.3.4", t);
    assert.equal(isRateLimited("profile-miss", "1.2.3.4", t), false);
    recordFailure("profile-miss", "1.2.3.4", t);
    assert.equal(isRateLimited("profile-miss", "1.2.3.4", t), true);
    assert.equal(isRateLimited("profile-miss", "5.6.7.8", t), false);
    assert.equal(isRateLimited("profile-miss", "1.2.3.4", t + 16 * 60 * 1000), false);
  });
});
