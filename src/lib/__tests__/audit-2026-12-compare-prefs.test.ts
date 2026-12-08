/** Audit déc. 2026 — §7.6 : la « Précision stricte » reste après un rechargement. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readStrictRelevance, writeStrictRelevance } from "../compare-prefs";

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("Audit déc. 2026 (§7.6) — « Précision stricte » gardée", () => {
  it("ON par défaut", () => {
    assert.equal(readStrictRelevance(memoryStorage()), true);
    assert.equal(readStrictRelevance(null), true);
  });
  it("OFF reste OFF après un rechargement, puis ON redevient ON", () => {
    const s = memoryStorage();
    writeStrictRelevance(false, s);
    assert.equal(readStrictRelevance(s), false);
    writeStrictRelevance(true, s);
    assert.equal(readStrictRelevance(s), true);
  });
  it("un stockage bloqué ne fait pas planter", () => {
    const broken = { getItem: () => { throw new Error("bloqué"); }, setItem: () => { throw new Error("plein"); } };
    assert.equal(readStrictRelevance(broken), true);
    assert.doesNotThrow(() => writeStrictRelevance(false, broken));
  });
});
