// Audit 16 déc. 2026 — Zone A (sécurité & API) : preuves des correctifs 3.1, 4.A1–4.A5,
// 5.A1, 5.A2, 5.A3, 5.A5, 5.B6, 5.A6. Chaque test échoue sur le code d'avant correctif.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { NextRequest } from "next/server";

import {
  createDefaultAiAccess,
  evaluateProfilePutAuthorization,
  generateAiApiKey,
  isValidSyncCodeFormat,
  keepStoredAiAccess,
  maskAiApiKey,
} from "../ai-key";
import { clientKeyFromRequest, consumeRateLimit, resetRateLimits } from "../rate-limit";
import { executeAiTool, maskLoyaltyCardForAiOutput } from "../ai-tools";
import { GET as imageProxyGET, hostResolvesOnlyToPublicIps, isPublicIpAddress, isSafePublicHttpsImageUrl } from "../../app/api/image-proxy/route";
import { GET as healthGET } from "../../app/api/health/route";
import { GET as mcpGET } from "../../app/api/mcp/route";
import { setProductCacheEntry, productCacheSize, PRODUCT_CACHE_MAX } from "../barcode-service";
import {
  getCachedRefImage,
  refImageCacheSize,
  setCachedRefImage,
  REF_IMAGE_CACHE_MAX,
} from "../../app/api/product-image/route";
import type { AiAccessConfig, UserProfileState } from "../types";

const ai = (apiKey: string): AiAccessConfig => ({
  enabled: true,
  allowWrite: true,
  apiKey,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastUsedAt: null,
  lastAgentName: null,
});

function profileWithKey(syncCode = "QC-AB12-CD34"): UserProfileState {
  return {
    syncCode,
    postalCode: "H2X1Y4",
    priceMatchStore: "Maxi",
    loyaltyCards: [],
    loyaltyWallet: [
      {
        id: "card-1",
        programId: "pc_optimum",
        label: "PC Optimum",
        cardNumber: "6087961234567890",
        barcodeFormat: "CODE128",
        color: "#d22630",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    halalPreference: false,
    weeklyBudgetTarget: 150,
    familySyncEnabled: true,
    aiAccess: createDefaultAiAccess(syncCode, { enabled: true, allowWrite: false }),
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    staples: [],
    budgetHistory: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("3.1 — PUT /api/profile : preuve distincte de l'identifiant", () => {
  const existing = profileWithKey();
  const storedKey = existing.aiAccess!.apiKey;

  it("un PUT avec seulement le code (aucune preuve) est refusé 401", () => {
    const v = evaluateProfilePutAuthorization({ existing, incomingAiKey: null, proofKey: null });
    assert.equal(v.allowed, false);
    if (!v.allowed) assert.equal(v.status, 401);
  });

  it("la clé MASQUÉE (visible via GET avec le code) n'est pas une preuve", () => {
    const masked = maskAiApiKey(storedKey);
    const v = evaluateProfilePutAuthorization({ existing, incomingAiKey: masked, proofKey: masked });
    assert.equal(v.allowed, false);
  });

  it("le propriétaire est accepté : clé actuelle dans le corps ou en en-tête", () => {
    assert.equal(
      evaluateProfilePutAuthorization({ existing, incomingAiKey: storedKey, proofKey: null }).allowed,
      true
    );
    assert.equal(
      evaluateProfilePutAuthorization({ existing, incomingAiKey: maskAiApiKey(storedKey), proofKey: storedKey }).allowed,
      true
    );
  });

  it("rotation sans l'ancienne clé : refusée 403 ; avec l'ancienne clé : acceptée", () => {
    const fresh = generateAiApiKey(existing.syncCode);
    const refused = evaluateProfilePutAuthorization({ existing, incomingAiKey: fresh, proofKey: null });
    assert.equal(refused.allowed, false);
    if (!refused.allowed) assert.equal(refused.status, 403);
    assert.equal(
      evaluateProfilePutAuthorization({ existing, incomingAiKey: fresh, proofKey: storedKey }).allowed,
      true
    );
  });

  it("keepStoredAiAccess avec preuve absente (null) garde l'ancienne clé lors d'une rotation", () => {
    const fresh = generateAiApiKey(existing.syncCode);
    assert.equal(keepStoredAiAccess(ai(storedKey), ai(fresh), null)?.apiKey, storedKey);
    assert.equal(keepStoredAiAccess(ai(storedKey), ai(fresh), storedKey)?.apiKey, fresh);
  });

  it("création et amorçage (pas de clé stockée) restent possibles", () => {
    assert.equal(evaluateProfilePutAuthorization({ existing: null, incomingAiKey: null, proofKey: null }).allowed, true);
    const noKey: UserProfileState = { ...existing, aiAccess: undefined };
    assert.equal(evaluateProfilePutAuthorization({ existing: noKey, incomingAiKey: null, proofKey: null }).allowed, true);
  });

  it("le format du code de synchro est validé", () => {
    assert.equal(isValidSyncCodeFormat("QC-AB12-CD34"), true);
    assert.equal(isValidSyncCodeFormat("qc-ab12-cd34"), true);
    assert.equal(isValidSyncCodeFormat("nimporte-quoi"), false);
    assert.equal(isValidSyncCodeFormat("QC-AB12"), false);
    assert.equal(isValidSyncCodeFormat("QC-AB12-CD34-EXTRA"), false);
    assert.equal(isValidSyncCodeFormat(""), false);
    assert.equal(isValidSyncCodeFormat(null), false);
  });
});

describe("4.A4 — clé client du rate-limit non falsifiable", () => {
  it("prend le DERNIER élément de x-forwarded-for, pas le premier (falsifiable)", () => {
    const req = new Request("https://x.example/api/profile", {
      headers: { "x-forwarded-for": "9.9.9.9, 203.0.113.7" },
    });
    assert.equal(clientKeyFromRequest(req), "203.0.113.7");
  });

  it("l'en-tête plateforme x-vercel-forwarded-for a priorité", () => {
    const req = new Request("https://x.example/api/profile", {
      headers: { "x-forwarded-for": "9.9.9.9", "x-vercel-forwarded-for": "198.51.100.23" },
    });
    assert.equal(clientKeyFromRequest(req), "198.51.100.23");
  });

  it("consumeRateLimit plafonne les tentatives par clé (5.A3)", () => {
    resetRateLimits();
    const t = 1_700_000_000_000;
    assert.equal(consumeRateLimit("test-scope", "ip1", 3, 60_000, t), true);
    assert.equal(consumeRateLimit("test-scope", "ip1", 3, 60_000, t), true);
    assert.equal(consumeRateLimit("test-scope", "ip1", 3, 60_000, t), true);
    assert.equal(consumeRateLimit("test-scope", "ip1", 3, 60_000, t), false);
    assert.equal(consumeRateLimit("test-scope", "ip2", 3, 60_000, t), true);
    assert.equal(consumeRateLimit("test-scope", "ip1", 3, 60_000, t + 61_000), true);
    resetRateLimits();
  });
});

describe("4.A5 — manage_loyalty_card list ne renvoie que des numéros masqués", () => {
  it("masque à 4 derniers caractères", () => {
    const masked = maskLoyaltyCardForAiOutput(profileWithKey().loyaltyWallet![0]);
    assert.equal(masked.cardNumber, "••••7890");
    assert.equal(masked.label, "PC Optimum");
  });

  it("une clé lecture seule (allowWrite: false) ne voit aucun numéro complet", async () => {
    const profile = profileWithKey();
    const res = await executeAiTool("manage_loyalty_card", { action: "list" }, profile);
    assert.equal(res.ok, true);
    const json = JSON.stringify(res.data);
    assert.equal(json.includes("6087961234567890"), false);
    assert.ok(json.includes("••••7890"));
  });
});

describe("4.A1/4.A2/5.A2 — image-proxy : IP, redirections, SVG, taille", () => {
  it("isPublicIpAddress bloque privées, lien-local, réservées et IPv6 non publiques", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "192.168.0.1", "172.16.0.1", "172.31.255.255",
      "169.254.169.254", "100.64.0.1", "0.0.0.0", "198.51.100.1", "240.0.0.1",
      "::1", "::", "fe80::1", "fd00::1", "fc00::1", "::ffff:127.0.0.1", "2001:db8::1",
    ]) {
      assert.equal(isPublicIpAddress(ip), false, ip);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      assert.equal(isPublicIpAddress(ip), true, ip);
    }
  });

  it("isSafePublicHttpsImageUrl refuse les littéraux IPv6 privés", () => {
    assert.equal(isSafePublicHttpsImageUrl("https://[::1]/a.png"), null);
    assert.equal(isSafePublicHttpsImageUrl("https://[fe80::1]/a.png"), null);
    assert.equal(isSafePublicHttpsImageUrl("https://[fd00::1]/a.png"), null);
    assert.equal(isSafePublicHttpsImageUrl("https://[::ffff:127.0.0.1]/a.png"), null);
    assert.ok(isSafePublicHttpsImageUrl("https://images.example.com/a.png"));
  });

  function proxyRequest(ip: string, target: string): NextRequest {
    return new NextRequest(
      `https://circulaire-qc.vercel.app/api/image-proxy?url=${encodeURIComponent(target)}`,
      { headers: { "x-forwarded-for": ip } }
    );
  }

  it("une redirection vers 127.0.0.1 est refusée SANS contacter la cible privée", async () => {
    const fetched: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      return new Response(null, {
        status: 302,
        headers: { location: "https://127.0.0.1/admin-secret" },
      });
    }) as typeof fetch;
    try {
      const res = await imageProxyGET(proxyRequest("203.0.113.10", "https://8.8.8.8/a.png"));
      assert.equal(res.status, 400);
      assert.deepEqual(fetched, ["https://8.8.8.8/a.png"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("un SVG amont est refusé (415), jamais resservi depuis l'origine", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("<svg onload=alert(1)></svg>", {
        status: 200,
        headers: { "content-type": "image/svg+xml" },
      })) as typeof fetch;
    try {
      const res = await imageProxyGET(proxyRequest("203.0.113.11", "https://8.8.8.8/x.svg"));
      assert.equal(res.status, 415);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("un Content-Length > 5 Mo est refusé (413) avant lecture du corps", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("x", {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(6 * 1024 * 1024) },
      })) as typeof fetch;
    try {
      const res = await imageProxyGET(proxyRequest("203.0.113.12", "https://8.8.8.8/big.png"));
      assert.equal(res.status, 413);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("5.A1 — /api/health ne divulgue que { ok }", () => {
  it("la réponse publique ne contient aucun booléen interne ni diagnostic", async () => {
    const res = await healthGET();
    const body = (await res.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ["ok"]);
    assert.equal(typeof body.ok, "boolean");
  });
});

describe("4.A3 — documentation servie : plus de clé en paramètre d'URL", () => {
  it("GET /api/mcp ne documente plus ?apiKey=", async () => {
    const res = await mcpGET(new NextRequest("https://circulaire-qc.vercel.app/api/mcp"));
    const body = (await res.json()) as { authentication: string };
    assert.equal(body.authentication.includes("?apiKey="), false);
    assert.ok(body.authentication.includes("Authorization: Bearer"));
  });
});

describe("5.A6 — caches mémoire bornés (LRU)", () => {
  it("barcode-service : le cache produits ne dépasse jamais le plafond", () => {
    for (let i = 0; i < PRODUCT_CACHE_MAX + 25; i++) {
      setProductCacheEntry(`zone-a-test-${i}`, {
        expiresAt: Date.now() + 60_000,
        product: null,
        networkFailed: false,
      });
    }
    assert.equal(productCacheSize(), PRODUCT_CACHE_MAX);
  });

  it("product-image : le cache d'images de référence est borné et LRU", () => {
    for (let i = 0; i < REF_IMAGE_CACHE_MAX + 25; i++) {
      setCachedRefImage(`zone-a-${i}`, {
        imageUrl: null,
        source: "none",
        productLabel: null,
        candidates: [],
        expiresAt: Date.now() + 60_000,
      });
    }
    assert.equal(refImageCacheSize(), REF_IMAGE_CACHE_MAX);
    assert.equal(getCachedRefImage("zone-a-0"), undefined); // le plus ancien a été évincé
    assert.ok(getCachedRefImage(`zone-a-${REF_IMAGE_CACHE_MAX + 24}`));
  });
});

describe("5.A5/5.B6 — service worker : routes sensibles exclues, âge maximal hors ligne", () => {
  const source = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
  const sandbox: Record<string, unknown> = {
    self: { addEventListener() {}, location: { origin: "https://circulaire-qc.vercel.app" } },
    URL,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const classify = sandbox.classifyRequest as (u: URL, d: string, o: string) => string;
  const tooOld = sandbox.isOfflineApiResponseTooOld as (a: number, n: number) => boolean;
  const O = "https://circulaire-qc.vercel.app";

  it("les routes sensibles sont en bypass (jamais mises en cache)", () => {
    for (const p of [
      "/api/profile?code=QC-AB12-CD34",
      "/api/ai/execute",
      "/api/mcp",
      "/api/regular-prices",
      "/api/regular-prices/targets",
      "/api/health",
    ]) {
      assert.equal(classify(new URL(p, O), "", O), "bypass", p);
    }
    assert.equal(classify(new URL("/api/flyers", O), "", O), "api-swr");
  });

  it("une réponse API de plus de 24 h (ou sans horodatage) n'est pas resservie hors ligne", () => {
    const now = 1_700_000_000_000;
    assert.equal(tooOld(now - 23 * 60 * 60 * 1000, now), false);
    assert.equal(tooOld(now - 25 * 60 * 60 * 1000, now), true);
    assert.equal(tooOld(0, now), true);
  });

  it("CACHE_VERSION a été relevée pour purger les anciens caches au déploiement", () => {
    assert.ok(!source.includes('"circulaireqc-v4.5.0"'));
  });
});

describe("4.A1 (ronde 2, reste) — image-proxy : résolution DNS stricte, fail-closed avec repli DoH", () => {
  const fails = async (): Promise<string[]> => {
    throw new Error("résolution en échec");
  };
  const empty = async (): Promise<string[]> => [];

  it("résolution publique via dns.lookup → OK, sans appeler le repli DoH", async () => {
    let dohCalled = false;
    const ok = await hostResolvesOnlyToPublicIps("images.example.com", {
      lookupAll: async () => ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"],
      doh: async () => {
        dohCalled = true;
        return ["93.184.216.34"];
      },
    });
    assert.equal(ok, true);
    assert.equal(dohCalled, false);
  });

  it("une IP privée parmi les résultats dns.lookup → refus, sans repli", async () => {
    let dohCalled = false;
    const ok = await hostResolvesOnlyToPublicIps("evil.example.com", {
      lookupAll: async () => ["93.184.216.34", "169.254.169.254"],
      doh: async () => {
        dohCalled = true;
        return ["93.184.216.34"];
      },
    });
    assert.equal(ok, false);
    assert.equal(dohCalled, false);
  });

  it("échec dns.lookup + DoH publique → OK", async () => {
    const ok = await hostResolvesOnlyToPublicIps("images.example.com", {
      lookupAll: fails,
      doh: async () => ["1.1.1.1"],
    });
    assert.equal(ok, true);
  });

  it("échec dns.lookup + DoH avec une IP privée → refus", async () => {
    const ok = await hostResolvesOnlyToPublicIps("evil.example.com", {
      lookupAll: fails,
      doh: async () => ["8.8.8.8", "10.0.0.5"],
    });
    assert.equal(ok, false);
  });

  it("double échec (dns + DoH) → refus fail-closed (avant : fail-open, l'hôte passait)", async () => {
    assert.equal(
      await hostResolvesOnlyToPublicIps("images.example.com", { lookupAll: fails, doh: fails }),
      false
    );
    assert.equal(
      await hostResolvesOnlyToPublicIps("images.example.com", { lookupAll: empty, doh: empty }),
      false
    );
  });

  it("un hôte en IP littérale est jugé directement, sans aucune résolution", async () => {
    let called = false;
    const resolvers = {
      lookupAll: async () => {
        called = true;
        return ["1.1.1.1"];
      },
      doh: async () => {
        called = true;
        return ["1.1.1.1"];
      },
    };
    assert.equal(await hostResolvesOnlyToPublicIps("8.8.8.8", resolvers), true);
    assert.equal(await hostResolvesOnlyToPublicIps("192.168.1.1", resolvers), false);
    assert.equal(called, false);
  });
});
